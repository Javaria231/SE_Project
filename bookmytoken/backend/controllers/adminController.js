const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const supabase = require('../supabaseClient');
const {
  fetchAdminAppointments,
  fetchQueueBoard,
  fetchDoctor,
  getQueueRow,
  getBookedCountForDoctorDate,
  syncQueueAfterBookedSetChange,
  updateQueueAndCalculate,
  normalizeDateString,
  normalizeTime,
  getNextBookedTokenNumber,
} = require('../utils/queueHelpers');
const { attachEstimatedWaits: attachEstimatedWaitsByTime } = require('../utils/tokenHelper');
const {
  sendCancellationEmail,
  sendEmergencyCancellationEmail,
} = require('../utils/mailer');
const { sendQueueMilestoneNotifications } = require('../utils/queueNotification');

const SLOT_INTERVAL_MINUTES = 15;
const WORKDAY_START_MINUTES = 9 * 60;
const WORKDAY_END_MINUTES = 16 * 60 + 45;

const parseTimeToMinutes = (value) => {
  const normalized = normalizeTime(String(value || '').trim());
  if (!normalized) {
    return null;
  }

  const [hours, minutes] = normalized.split(':').map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) {
    return null;
  }

  return hours * 60 + minutes;
};

const sortAppointmentsByTime = (appointments) =>
  [...appointments].sort((left, right) => {
    const leftMinutes = parseTimeToMinutes(left.time);
    const rightMinutes = parseTimeToMinutes(right.time);

    if (!Number.isFinite(leftMinutes) && !Number.isFinite(rightMinutes)) {
      return 0;
    }

    if (!Number.isFinite(leftMinutes)) {
      return 1;
    }

    if (!Number.isFinite(rightMinutes)) {
      return -1;
    }

    if (leftMinutes === rightMinutes) {
      return Number(left.token_number || 0) - Number(right.token_number || 0);
    }

    return leftMinutes - rightMinutes;
  });

const applyTimeBasedWaits = (appointments, activeTokenNumber = 0) => {
  const sorted = sortAppointmentsByTime(appointments);
  const booked = sorted.filter((entry) => entry.status === 'Booked');
  let startIndex = 0;

  if (activeTokenNumber > 0) {
    const activeIndex = booked.findIndex(
      (entry) => Number(entry.token_number) === Number(activeTokenNumber)
    );
    if (activeIndex >= 0) {
      startIndex = activeIndex + 1;
    }
  }

  const waitById = new Map();
  booked.forEach((entry, index) => {
    const position = Math.max(index - startIndex, 0);
    waitById.set(entry.id, position * SLOT_INTERVAL_MINUTES);
  });

  return sorted.map((entry) => ({
    ...entry,
    estimated_wait_minutes: entry.status === 'Booked' ? (waitById.get(entry.id) ?? 0) : 0,
  }));
};

const isValidSlotTime = (value) => {
  const minutes = parseTimeToMinutes(value);
  if (!Number.isFinite(minutes)) {
    return false;
  }

  if (minutes < WORKDAY_START_MINUTES || minutes > WORKDAY_END_MINUTES) {
    return false;
  }

  return minutes % SLOT_INTERVAL_MINUTES === 0;
};

const isAtLeastMinutesAway = (date, time, minutesAway) => {
  const normalizedTime = normalizeTime(String(time || ''));
  if (!normalizedTime) {
    return false;
  }

  const appointmentDateTime = new Date(`${date}T${normalizedTime}:00`);
  return appointmentDateTime.getTime() - Date.now() >= minutesAway * 60 * 1000;
};

const buildToken = (admin) =>
  jwt.sign(
    {
      id: admin.id,
      email: admin.email,
      role: 'admin',
    },
    process.env.JWT_SECRET,
    { expiresIn: '7d' }
  );

const login = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'email and password are required' });
    }

    const { data: admin, error } = await supabase
      .from('admins')
      .select('id, name, email, password')
      .eq('email', String(email).trim().toLowerCase())
      .maybeSingle();

    if (error) {
      return res.status(500).json({ error: 'Failed to login' });
    }

    if (!admin) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const matches = await bcrypt.compare(password, admin.password);
    if (!matches) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const payload = { id: admin.id, name: admin.name, email: admin.email };
    const token = buildToken(payload);
    return res.status(200).json({ token, user: payload });
  } catch (error) {
    return res.status(500).json({ error: 'Internal server error' });
  }
};

const getStats = async (req, res) => {
  try {
    const [patientsResult, doctorsResult, appointmentsResult, walkinsResult, todayAppointmentsResult, todayWalkinsResult] = await Promise.all([
      supabase.from('patients').select('id', { count: 'exact', head: true }),
      supabase.from('doctors').select('id', { count: 'exact', head: true }),
      supabase.from('appointments').select('id, status', { count: 'exact' }),
      supabase.from('walkin_appointments').select('id, status', { count: 'exact' }),
      supabase.from('appointments').select('id', { count: 'exact', head: true }).eq('date', new Date().toISOString().slice(0, 10)),
      supabase.from('walkin_appointments').select('id', { count: 'exact', head: true }).eq('date', new Date().toISOString().slice(0, 10)),
    ]);

    const error = patientsResult.error || doctorsResult.error || appointmentsResult.error || walkinsResult.error || todayAppointmentsResult.error || todayWalkinsResult.error;
    if (error) {
      return res.status(500).json({ error: 'Failed to fetch admin stats' });
    }

    const allStatuses = [...(appointmentsResult.data || []), ...(walkinsResult.data || [])].reduce(
      (acc, row) => {
        const status = row.status || 'Booked';
        acc[status] = (acc[status] || 0) + 1;
        return acc;
      },
      { Booked: 0, Cancelled: 0, Completed: 0 }
    );

    return res.status(200).json({
      totalPatients: patientsResult.count || 0,
      totalAppointments: (appointmentsResult.count || 0) + (walkinsResult.count || 0),
      appointmentsToday: (todayAppointmentsResult.count || 0) + (todayWalkinsResult.count || 0),
      byStatus: {
        Booked: allStatuses.Booked || 0,
        Cancelled: allStatuses.Cancelled || 0,
        Completed: allStatuses.Completed || 0,
      },
      totalDoctors: doctorsResult.count || 0,
    });
  } catch (error) {
    return res.status(500).json({ error: 'Internal server error' });
  }
};

const attachQueueWaits = async (appointments) => {
  const queueKeys = [...new Set(appointments.map((item) => `${item.doctor_id}:${item.date}`))];
  const waitMap = new Map();

  await Promise.all(
    queueKeys.map(async (key) => {
      const [doctorId, date] = key.split(':');
      const groupAppointments = appointments.filter(
        (appointment) => appointment.doctor_id === doctorId && appointment.date === date
      );
      const withWaits = await attachEstimatedWaitsByTime(supabase, doctorId, date, groupAppointments);
      withWaits.forEach((entry) => {
        waitMap.set(entry.id, entry.estimated_wait_minutes);
      });
    })
  );

  return appointments.map((appointment) => {
    return {
      ...appointment,
      estimated_wait_minutes: waitMap.has(appointment.id) ? waitMap.get(appointment.id) : null,
    };
  });
};

const getAppointments = async (req, res) => {
  try {
    const { appointments, error } = await fetchAdminAppointments(0);
    if (error) {
      return res.status(500).json({ error: 'Failed to fetch appointments' });
    }

    const withWaits = await attachQueueWaits(appointments);
    return res.status(200).json(withWaits);
  } catch (error) {
    return res.status(500).json({ error: 'Internal server error' });
  }
};

const updateAppointment = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!['Booked', 'Cancelled', 'Completed'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status' });
    }

    const { data: existing, error: existingError } = await supabase
      .from('appointments')
      .select(
        `
          id,
          patient_id,
          doctor_id,
          date,
          time,
          status,
          token_number,
          patient:patients(id, name, email, phone),
          doctor:doctors(id, name, specialization)
        `
      )
      .eq('id', id)
      .single();

    if (existingError || !existing) {
      return res.status(404).json({ error: 'Appointment not found' });
    }

    const previousState = await fetchQueueBoard(existing.doctor_id, existing.date, { includeEmails: true });
    if (previousState.error) {
      return res.status(500).json({ error: 'Failed to fetch queue board' });
    }

    const { data, error } = await supabase
      .from('appointments')
      .update({ status })
      .eq('id', id)
      .select(
        `
          id,
          patient_id,
          doctor_id,
          date,
          time,
          status,
          token_number,
          created_at,
          patient:patients(id, name, email, phone),
          doctor:doctors(id, name, specialization)
        `
      )
      .single();

    if (error) {
      return res.status(500).json({ error: 'Failed to update appointment' });
    }

    if (existing.status === 'Booked' || status === 'Booked') {
      const keepActiveOnEmpty = status === 'Cancelled' && existing.status !== 'Cancelled';
      const syncResult = await syncQueueAfterBookedSetChange(
        existing.doctor_id,
        existing.date,
        previousState,
        { keepActiveOnEmpty }
      );
      if (syncResult.error) {
        return res.status(500).json({ error: 'Failed to recalculate queue' });
      }
      void sendQueueMilestoneNotifications(
        syncResult.previousBoard.appointments,
        syncResult.appointments,
        syncResult.queue?.active_token_number || 0
      );
    }

    if (status === 'Cancelled' && existing.status !== 'Cancelled' && data?.patient?.email) {
      sendCancellationEmail(data.patient.email, {
        patientName: data.patient.name,
        doctorName: data.doctor?.name || 'Doctor',
        date: data.date,
        time: data.time,
        tokenNumber: data.token_number,
      });
    }

    return res.status(200).json(data);
  } catch (error) {
    return res.status(500).json({ error: 'Internal server error' });
  }
};

const getPatients = async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('patients')
      .select('id, name, email, phone, created_at')
      .order('created_at', { ascending: false });

    if (error) {
      return res.status(500).json({ error: 'Failed to fetch patients' });
    }

    return res.status(200).json(data);
  } catch (error) {
    return res.status(500).json({ error: 'Internal server error' });
  }
};

const getDoctors = async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('doctors')
      .select('id, name, specialization, available_slots')
      .order('name', { ascending: true });

    if (error) {
      return res.status(500).json({ error: 'Failed to fetch doctors' });
    }

    return res.status(200).json(data);
  } catch (error) {
    return res.status(500).json({ error: 'Internal server error' });
  }
};

const createDoctor = async (req, res) => {
  try {
    const { name, specialization, available_slots, email, password } = req.body;

    if (!name || !specialization || !Array.isArray(available_slots) || !email || !password) {
      return res.status(400).json({ error: 'name, specialization, available_slots, email, and password are required' });
    }

    if (String(password).length < 8) {
      return res.status(400).json({ error: 'Doctor password must be at least 8 characters.' });
    }

    const hashedPassword = await bcrypt.hash(String(password), 10);
    const normalizedEmail = String(email).trim().toLowerCase();

    const { data, error } = await supabase
      .from('doctors')
      .insert([{ name, specialization, available_slots, email: normalizedEmail, password: hashedPassword }])
      .select('id, name, specialization, available_slots, email')
      .single();

    if (error) {
      if (error.code === '23505') {
        return res.status(400).json({ error: 'Doctor email already exists.' });
      }
      return res.status(500).json({ error: 'Failed to create doctor' });
    }

    return res.status(201).json(data);
  } catch (error) {
    return res.status(500).json({ error: 'Internal server error' });
  }
};

const updateDoctor = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, specialization, available_slots } = req.body;

    if (!name || !specialization || !Array.isArray(available_slots)) {
      return res.status(400).json({ error: 'name, specialization, and available_slots are required' });
    }

    const { data, error } = await supabase
      .from('doctors')
      .update({ name, specialization, available_slots })
      .eq('id', id)
      .select('id, name, specialization, available_slots')
      .single();

    if (error) {
      return res.status(500).json({ error: 'Failed to update doctor' });
    }

    return res.status(200).json(data);
  } catch (error) {
    return res.status(500).json({ error: 'Internal server error' });
  }
};

const deleteDoctor = async (req, res) => {
  try {
    const { id } = req.params;

    const today = new Date().toISOString().slice(0, 10);
    const [onlineResult, walkinResult] = await Promise.all([
      supabase
        .from('appointments')
        .select('id', { count: 'exact', head: true })
        .eq('doctor_id', id)
        .eq('status', 'Booked')
        .gte('date', today),
      supabase
        .from('walkin_appointments')
        .select('id', { count: 'exact', head: true })
        .eq('doctor_id', id)
        .eq('status', 'Booked')
        .gte('date', today),
    ]);

    if (onlineResult.error || walkinResult.error) {
      return res.status(500).json({ error: 'Failed to validate doctor bookings' });
    }

    const upcomingCount = (onlineResult.count || 0) + (walkinResult.count || 0);
    if (upcomingCount > 0) {
      return res.status(400).json({ error: 'Cannot delete doctor with upcoming bookings.' });
    }

    const { error } = await supabase.from('doctors').delete().eq('id', id);
    if (error) {
      return res.status(500).json({ error: 'Failed to delete doctor' });
    }

    return res.status(200).json({ message: 'Doctor deleted' });
  } catch (error) {
    return res.status(500).json({ error: 'Internal server error' });
  }
};

const getQueue = async (req, res) => {
  try {
    const { doctor_id } = req.params;
    const date = normalizeDateString(req.query.date || new Date().toISOString().slice(0, 10));

    if (!doctor_id || !date) {
      return res.status(400).json({ error: 'doctor_id and date are required' });
    }

    const { queue, error } = await getQueueRow(doctor_id, date);
    if (error) {
      return res.status(500).json({ error: 'Failed to fetch queue' });
    }

    const { appointments, error: boardError } = await fetchQueueBoard(doctor_id, date, { includeEmails: true });
    if (boardError) {
      return res.status(500).json({ error: 'Failed to fetch queue board' });
    }

    const appointmentsWithWaits = await attachEstimatedWaitsByTime(supabase, doctor_id, date, appointments);
    return res.status(200).json({ queue, appointments: appointmentsWithWaits });
  } catch (error) {
    return res.status(500).json({ error: 'Internal server error' });
  }
};

const startQueue = async (req, res) => {
  try {
    const { doctor_id, date } = req.body;
    const normalizedDate = normalizeDateString(date);

    if (!doctor_id || !normalizedDate) {
      return res.status(400).json({ error: 'doctor_id and date are required' });
    }

    const { queue } = await getQueueRow(doctor_id, normalizedDate);
    const { appointments } = await fetchQueueBoard(doctor_id, normalizedDate);
    const firstToken = getNextBookedTokenNumber(appointments, 0);

    if (!firstToken) {
      return res.status(400).json({ error: 'No booked appointments to start the queue.' });
    }

    const activeToken = queue?.active_token_number && queue.active_token_number > 0
      ? queue.active_token_number
      : firstToken;

    const { data, error } = await supabase
      .from('queues')
      .update({ status: 'Running', active_token_number: activeToken })
      .eq('doctor_id', doctor_id)
      .eq('date', normalizedDate)
      .select('*')
      .single();

    if (error) {
      return res.status(500).json({ error: 'Failed to start queue' });
    }

    return res.status(200).json(data);
  } catch (error) {
    return res.status(500).json({ error: 'Internal server error' });
  }
};

const pauseQueue = async (req, res) => {
  try {
    const { doctor_id, date } = req.body;
    const normalizedDate = normalizeDateString(date);

    if (!doctor_id || !normalizedDate) {
      return res.status(400).json({ error: 'doctor_id and date are required' });
    }

    await getQueueRow(doctor_id, normalizedDate);
    const { data, error } = await supabase
      .from('queues')
      .update({ status: 'Paused' })
      .eq('doctor_id', doctor_id)
      .eq('date', normalizedDate)
      .select('*')
      .single();

    if (error) {
      return res.status(500).json({ error: 'Failed to pause queue' });
    }

    return res.status(200).json(data);
  } catch (error) {
    return res.status(500).json({ error: 'Internal server error' });
  }
};

const advanceQueue = async (req, res) => {
  try {
    const { doctor_id, date } = req.body;
    const normalizedDate = normalizeDateString(date);

    if (!doctor_id || !normalizedDate) {
      return res.status(400).json({ error: 'doctor_id and date are required' });
    }

    const { queue, error: queueFetchError } = await getQueueRow(doctor_id, normalizedDate);
    if (queueFetchError) {
      return res.status(500).json({ error: 'Failed to fetch queue' });
    }

    if (queue?.status !== 'Running') {
      return res.status(400).json({ error: 'Queue is paused. Start the queue before advancing.' });
    }

    const previousState = await fetchQueueBoard(doctor_id, normalizedDate, { includeEmails: true });
    if (previousState.error) {
      return res.status(500).json({ error: 'Failed to fetch queue board' });
    }

    if (!previousState.appointments.length) {
      return res.status(200).json({
        message: 'Queue complete',
        queue: { ...(queue || {}), active_token_number: 0, status: 'Paused' },
        appointments: [],
      });
    }

    const currentActive = Number(queue?.active_token_number || 0);
    const nextActiveToken = getNextBookedTokenNumber(previousState.appointments, currentActive);

    if (!nextActiveToken) {
      const { data: completedQueue, error: completeError } = await supabase
        .from('queues')
        .update({ active_token_number: 0, status: 'Paused' })
        .eq('doctor_id', doctor_id)
        .eq('date', normalizedDate)
        .select('*')
        .single();

      if (completeError) {
        return res.status(500).json({ error: 'Failed to complete queue' });
      }

      return res.status(200).json({
        message: 'Queue complete',
        queue: completedQueue,
        appointments: [],
      });
    }

    const updateResult = await updateQueueAndCalculate(doctor_id, normalizedDate, nextActiveToken);
    if (updateResult.error) {
      return res.status(500).json({ error: 'Failed to advance queue' });
    }

    void sendQueueMilestoneNotifications(
      updateResult.previousAppointments || [],
      applyTimeBasedWaits(updateResult.appointments || [], updateResult.queue?.active_token_number || 0),
      nextActiveToken
    );

    const appointmentsWithWaits = applyTimeBasedWaits(
      updateResult.appointments || [],
      updateResult.queue?.active_token_number || 0
    );
    return res.status(200).json({
      message: 'Queue advanced',
      queue: updateResult.queue,
      appointments: appointmentsWithWaits,
    });
  } catch (error) {
    return res.status(500).json({ error: 'Internal server error' });
  }
};

const completeQueue = async (req, res) => {
  try {
    const { doctor_id, date, appointment_id } = req.body;
    const normalizedDate = normalizeDateString(date);

    if (!doctor_id || !normalizedDate || !appointment_id) {
      return res.status(400).json({ error: 'doctor_id, date, and appointment_id are required' });
    }

    const { queue } = await getQueueRow(doctor_id, normalizedDate);
    const previousState = await fetchQueueBoard(doctor_id, normalizedDate, { includeEmails: true });
    if (previousState.error) {
      return res.status(500).json({ error: 'Failed to fetch queue board' });
    }

    const previousEntry = previousState.appointments.find((entry) => entry.id === appointment_id);
    if (!previousEntry) {
      return res.status(404).json({ error: 'Appointment not found in queue' });
    }

    const currentActiveToken = Number(queue?.active_token_number || 0);

    const updateResult = previousEntry.source === 'Walk-in'
      ? await supabase.from('walkin_appointments').update({ status: 'Completed' }).eq('id', appointment_id)
      : await supabase.from('appointments').update({ status: 'Completed' }).eq('id', appointment_id);

    if (updateResult.error) {
      return res.status(500).json({ error: 'Failed to complete appointment' });
    }

    const nextState = await fetchQueueBoard(doctor_id, normalizedDate, { includeEmails: true });
    if (nextState.error) {
      return res.status(500).json({ error: 'Failed to fetch queue board' });
    }

    let nextActiveToken = currentActiveToken;
    let nextStatus = queue?.status || 'Paused';

    if (!nextState.appointments.length) {
      nextActiveToken = 0;
      nextStatus = 'Paused';
    } else if (nextStatus === 'Running') {
      const activeStillBooked = nextState.appointments.some(
        (entry) => Number(entry.token_number) === currentActiveToken
      );

      if (!activeStillBooked) {
        const nextToken = getNextBookedTokenNumber(nextState.appointments, currentActiveToken);
        if (nextToken) {
          nextActiveToken = nextToken;
        } else {
          nextActiveToken = 0;
          nextStatus = 'Paused';
        }
      }

      if (!nextActiveToken) {
        nextActiveToken = getNextBookedTokenNumber(nextState.appointments, 0) || 0;
      }
    }

    const { data: updatedQueue, error: queueError } = await supabase
      .from('queues')
      .update({ active_token_number: nextActiveToken, status: nextStatus })
      .eq('doctor_id', doctor_id)
      .eq('date', normalizedDate)
      .select('*')
      .single();

    if (queueError) {
      return res.status(500).json({ error: 'Failed to update queue' });
    }

    const appointmentsWithWaits = applyTimeBasedWaits(nextState.appointments, updatedQueue.active_token_number || 0);
    void sendQueueMilestoneNotifications(previousState.appointments, appointmentsWithWaits, nextActiveToken);

    return res.status(200).json({ queue: updatedQueue, appointments: appointmentsWithWaits });
  } catch (error) {
    return res.status(500).json({ error: 'Internal server error' });
  }
};

const noShowQueue = async (req, res) => {
  try {
    const { doctor_id, date, appointment_id } = req.body;
    const normalizedDate = normalizeDateString(date);

    if (!doctor_id || !normalizedDate || !appointment_id) {
      return res.status(400).json({ error: 'doctor_id, date, and appointment_id are required' });
    }

    const { queue } = await getQueueRow(doctor_id, normalizedDate);
    const previousState = await fetchQueueBoard(doctor_id, normalizedDate, { includeEmails: true });
    if (previousState.error) {
      return res.status(500).json({ error: 'Failed to fetch queue board' });
    }

    const previousEntry = previousState.appointments.find((entry) => entry.id === appointment_id);
    if (!previousEntry) {
      return res.status(404).json({ error: 'Appointment not found in queue' });
    }

    const currentActiveToken = Number(queue?.active_token_number || 0);

    const updateResult = previousEntry.source === 'Walk-in'
      ? await supabase.from('walkin_appointments').update({ status: 'Cancelled' }).eq('id', appointment_id)
      : await supabase.from('appointments').update({ status: 'Cancelled' }).eq('id', appointment_id);

    if (updateResult.error) {
      return res.status(500).json({ error: 'Failed to mark no-show' });
    }

    if (previousEntry.source !== 'Walk-in' && previousEntry.patient_email) {
      sendCancellationEmail(previousEntry.patient_email, {
        patientName: previousEntry.patient_name,
        doctorName: previousEntry.doctor_name || 'Doctor',
        date: previousEntry.date,
        time: previousEntry.time,
        tokenNumber: previousEntry.token_number,
      });
    }

    const nextState = await fetchQueueBoard(doctor_id, normalizedDate, { includeEmails: true });
    if (nextState.error) {
      return res.status(500).json({ error: 'Failed to fetch queue board' });
    }

    let nextActiveToken = currentActiveToken;
    let nextStatus = queue?.status || 'Paused';
    let queueMessage = null;

    if (queue?.status === 'Running' && currentActiveToken > 0) {
      const activeStillBooked = nextState.appointments.some(
        (entry) => Number(entry.token_number) === currentActiveToken
      );

      if (!activeStillBooked) {
        const nextToken = getNextBookedTokenNumber(nextState.appointments, currentActiveToken);
        if (nextToken) {
          nextActiveToken = nextToken;
        } else {
          queueMessage = 'No more patients in queue.';
        }
      }
    }

    const { data: updatedQueue, error: queueError } = await supabase
      .from('queues')
      .update({ active_token_number: nextActiveToken, status: nextStatus })
      .eq('doctor_id', doctor_id)
      .eq('date', normalizedDate)
      .select('*')
      .single();

    if (queueError) {
      return res.status(500).json({ error: 'Failed to update queue' });
    }

    const appointmentsWithWaits = applyTimeBasedWaits(nextState.appointments, updatedQueue.active_token_number || 0);
    void sendQueueMilestoneNotifications(previousState.appointments, appointmentsWithWaits, nextActiveToken);

    return res.status(200).json({
      message: queueMessage || 'Patient marked as no-show.',
      queue: updatedQueue,
      appointments: appointmentsWithWaits,
    });
  } catch (error) {
    return res.status(500).json({ error: 'Internal server error' });
  }
};

const cancelRemainingQueue = async (req, res) => {
  try {
    const { doctor_id, date, reason } = req.body;
    const normalizedDate = normalizeDateString(date);

    if (!doctor_id || !normalizedDate) {
      return res.status(400).json({ error: 'doctor_id and date are required' });
    }

    const { queue } = await getQueueRow(doctor_id, normalizedDate);
    const previousState = await fetchQueueBoard(doctor_id, normalizedDate, { includeEmails: true });
    if (previousState.error) {
      return res.status(500).json({ error: 'Failed to fetch queue board' });
    }

    const activeTokenNumber = Number(queue?.active_token_number || 0);
    const threshold = activeTokenNumber > 0 ? activeTokenNumber : 1;
    const toCancel = previousState.appointments.filter(
      (entry) => Number(entry.token_number || 0) >= threshold
    );

    if (!toCancel.length) {
      const { data: pausedQueue, error: pauseError } = await supabase
        .from('queues')
        .update({ status: 'Paused', active_token_number: previousState.appointments.length ? queue?.active_token_number || 0 : 0 })
        .eq('doctor_id', doctor_id)
        .eq('date', normalizedDate)
        .select('*')
        .single();

      if (pauseError) {
        return res.status(500).json({ error: 'Failed to update queue' });
      }

      return res.status(200).json({ queue: pausedQueue, appointments: previousState.appointments });
    }

    const onlineEntries = toCancel.filter((entry) => entry.source !== 'Walk-in');
    const onlineIds = onlineEntries.map((entry) => entry.id);
    const walkinIds = toCancel.filter((entry) => entry.source === 'Walk-in').map((entry) => entry.id);

    const updates = [];
    if (onlineIds.length) {
      updates.push(supabase.from('appointments').update({ status: 'Cancelled' }).in('id', onlineIds));
    }
    if (walkinIds.length) {
      updates.push(supabase.from('walkin_appointments').update({ status: 'Cancelled' }).in('id', walkinIds));
    }

    const results = await Promise.all(updates);
    const updateError = results.find((result) => result.error)?.error;
    if (updateError) {
      return res.status(500).json({ error: 'Failed to cancel remaining appointments' });
    }

    const notificationRows = onlineEntries
      .filter((entry) => entry.patient_id)
      .map((entry) => {
        const timeLabel = entry.time ? String(entry.time).slice(0, 5) : entry.time;
        return {
          patient_id: entry.patient_id,
          type: 'error',
          title: 'Appointment Cancelled',
          message: `We are sorry, but your appointment with Dr. ${entry.doctor_name || 'Doctor'} on ${entry.date} at ${timeLabel} was cancelled due to an emergency. Please book another appointment on a different day.`,
          read: false,
        };
      });

    if (notificationRows.length > 0) {
      const { error: notificationError } = await supabase.from('notifications').insert(notificationRows);
      if (notificationError) {
        return res.status(500).json({ error: 'Failed to create notifications' });
      }
    }

    onlineEntries.forEach((entry) => {
      if (entry.patient_email) {
        sendEmergencyCancellationEmail(entry.patient_email, {
          patientName: entry.patient_name,
          doctorName: entry.doctor_name || 'Doctor',
          date: entry.date,
          time: entry.time,
          tokenNumber: entry.token_number,
        });
      }
    });

    const { data: updatedQueue, error: queueError } = await supabase
      .from('queues')
      .update({ active_token_number: 0, status: 'Paused' })
      .eq('doctor_id', doctor_id)
      .eq('date', normalizedDate)
      .select('*')
      .single();

    if (queueError) {
      return res.status(500).json({ error: 'Failed to update queue' });
    }

    const nextState = await fetchQueueBoard(doctor_id, normalizedDate, { includeEmails: true });
    if (nextState.error) {
      return res.status(500).json({ error: 'Failed to fetch queue board' });
    }

    const appointmentsWithWaits = applyTimeBasedWaits(nextState.appointments, updatedQueue.active_token_number || 0);
    return res.status(200).json({ queue: updatedQueue, appointments: appointmentsWithWaits });
  } catch (error) {
    return res.status(500).json({ error: 'Internal server error' });
  }
};

const createWalkin = async (req, res) => {
  try {
    const { patient_name, patient_phone, doctor_id, date, time } = req.body;
    const normalizedDate = normalizeDateString(date);
    const normalizedTime = normalizeTime(time);

    if (!patient_name || !doctor_id || !normalizedDate || !normalizedTime) {
      return res.status(400).json({ error: 'patient_name, doctor_id, date, and time are required' });
    }

    if (!isValidSlotTime(normalizedTime)) {
      return res.status(400).json({
        error: 'Invalid appointment time. Please select a valid 15-minute slot between 9:00 AM and 5:00 PM.',
      });
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const selectedDate = new Date(`${normalizedDate}T00:00:00`);
    if (selectedDate < today) {
      return res.status(400).json({ error: 'Date must not be in the past' });
    }

    if (normalizedDate === new Date().toISOString().slice(0, 10) && !isAtLeastMinutesAway(normalizedDate, normalizedTime, 30)) {
      return res.status(400).json({ error: 'Please book at least 30 minutes in advance.' });
    }

    const { doctor, error: doctorError } = await fetchDoctor(doctor_id);
    if (doctorError) {
      return res.status(500).json({ error: 'Failed to validate doctor availability' });
    }

    if (!doctor) {
      return res.status(404).json({ error: 'Doctor not found' });
    }

    const availableDays = Array.isArray(doctor.available_slots) ? doctor.available_slots : [];
    const dayName = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][selectedDate.getDay()];
    if (!availableDays.includes(dayName)) {
      const daysLabel = availableDays.length > 0 ? availableDays.join(', ') : 'No available days listed';
      return res.status(400).json({
        error: `Dr. ${doctor.name || 'Doctor'} is not available on ${dayName}. Available days: ${daysLabel}.`,
      });
    }

    const normalizedPhone = String(patient_phone || '').trim();
    if (normalizedPhone) {
      const [onlineSameDay, walkinSameDay] = await Promise.all([
        supabase
          .from('appointments')
          .select('id, doctor_id, patient:patients(phone)')
          .eq('date', normalizedDate)
          .eq('status', 'Booked'),
        supabase
          .from('walkin_appointments')
          .select('id, doctor_id')
          .eq('patient_phone', normalizedPhone)
          .eq('date', normalizedDate)
          .eq('status', 'Booked'),
      ]);

      if (onlineSameDay.error || walkinSameDay.error) {
        return res.status(500).json({ error: 'Failed to validate existing appointments' });
      }

      const matchingOnline = (onlineSameDay.data || []).filter((appointment) =>
        String(appointment.patient?.phone || '').trim() === normalizedPhone
      );
      const matchingSameDay = [...matchingOnline, ...(walkinSameDay.data || [])];

      if (matchingSameDay.some((appointment) => appointment.doctor_id === doctor_id)) {
        return res.status(400).json({ error: 'You already have an appointment with this doctor today.' });
      }

      if (matchingSameDay.length > 0) {
        return res.status(400).json({
          error: 'You already have an appointment on this date. Please cancel your existing appointment before booking a new one.',
        });
      }
    }

    const [onlineSlot, walkinSlot] = await Promise.all([
      supabase
        .from('appointments')
        .select('id')
        .eq('doctor_id', doctor_id)
        .eq('date', normalizedDate)
        .eq('time', normalizedTime)
        .eq('status', 'Booked')
        .maybeSingle(),
      supabase
        .from('walkin_appointments')
        .select('id')
        .eq('doctor_id', doctor_id)
        .eq('date', normalizedDate)
        .eq('time', normalizedTime)
        .eq('status', 'Booked')
        .maybeSingle(),
    ]);

    if (onlineSlot.error || walkinSlot.error) {
      return res.status(500).json({ error: 'Failed to validate appointment slot' });
    }

    if (onlineSlot.data || walkinSlot.data) {
      return res.status(400).json({ error: 'This time slot is already booked. Please choose a different time.' });
    }

    const { count, error: countError } = await getBookedCountForDoctorDate(doctor_id, normalizedDate);
    if (countError) {
      return res.status(500).json({ error: 'Failed to generate token number' });
    }

    const tokenNumber = (count || 0) + 1;

    const { data, error: insertError } = await supabase
      .from('walkin_appointments')
      .insert([
        {
          patient_name,
          patient_phone: normalizedPhone || null,
          doctor_id,
          date: normalizedDate,
          time: normalizedTime,
          status: 'Booked',
          token_number: tokenNumber,
        },
      ])
      .select('*')
      .single();

    if (insertError) {
      if (insertError.code === '23505') {
        return res.status(400).json({ error: 'This time slot was just booked. Please choose a different time.' });
      }

      return res.status(500).json({ error: 'Failed to create walk-in appointment' });
    }

    const [withWaits] = await attachEstimatedWaitsByTime(supabase, doctor_id, normalizedDate, [data]);
    const estimated_wait_minutes = withWaits?.estimated_wait_minutes ?? null;

    return res.status(201).json({
      ...data,
      token_number: data.token_number,
      estimated_wait_minutes,
    });
  } catch (error) {
    return res.status(500).json({ error: 'Internal server error' });
  }
};

const updateWalkin = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!['Booked', 'Cancelled', 'Completed'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status' });
    }

    const { data: existing, error: existingError } = await supabase
      .from('walkin_appointments')
      .select('*')
      .eq('id', id)
      .single();

    if (existingError || !existing) {
      return res.status(404).json({ error: 'Walk-in appointment not found' });
    }

    const previousState = await fetchQueueBoard(existing.doctor_id, existing.date, { includeEmails: true });
    if (previousState.error) {
      return res.status(500).json({ error: 'Failed to fetch queue board' });
    }

    const { data, error } = await supabase
      .from('walkin_appointments')
      .update({ status })
      .eq('id', id)
      .select('*')
      .single();

    if (error) {
      return res.status(500).json({ error: 'Failed to update walk-in appointment' });
    }

    if (existing.status === 'Booked' || status === 'Booked') {
      const keepActiveOnEmpty = status === 'Cancelled' && existing.status !== 'Cancelled';
      const syncResult = await syncQueueAfterBookedSetChange(
        existing.doctor_id,
        existing.date,
        previousState,
        { keepActiveOnEmpty }
      );
      if (syncResult.error) {
        return res.status(500).json({ error: 'Failed to recalculate queue' });
      }
      void sendQueueMilestoneNotifications(
        syncResult.previousBoard.appointments,
        syncResult.appointments,
        syncResult.queue?.active_token_number || 0
      );
    }

    return res.status(200).json(data);
  } catch (error) {
    return res.status(500).json({ error: 'Internal server error' });
  }
};

module.exports = {
  login,
  getStats,
  getAppointments,
  updateAppointment,
  getPatients,
  getDoctors,
  createDoctor,
  updateDoctor,
  deleteDoctor,
  getQueue,
  startQueue,
  pauseQueue,
  advanceQueue,
  completeQueue,
  noShowQueue,
  cancelRemainingQueue,
  createWalkin,
  updateWalkin,
};
