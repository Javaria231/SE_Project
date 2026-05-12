const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const supabase = require('../supabaseClient');
const {
  fetchDoctorAppointments,
  fetchQueueBoard,
  normalizeDateString,
  normalizeTime,
  syncQueueAfterBookedSetChange,
  parseTimeToMinutes,
} = require('../utils/queueHelpers');
const { attachEstimatedWaits: attachEstimatedWaitsByTime } = require('../utils/tokenHelper');
const { sendCancellationEmail } = require('../utils/mailer');
const { sendQueueMilestoneNotifications } = require('../utils/queueNotification');

const buildToken = (doctor) =>
  jwt.sign(
    {
      id: doctor.id,
      email: doctor.email,
      role: 'doctor',
    },
    process.env.JWT_SECRET,
    { expiresIn: '7d' }
  );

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
    waitById.set(entry.id, position * 15);
  });

  return sorted.map((entry) => ({
    ...entry,
    estimated_wait_minutes: entry.status === 'Booked' ? (waitById.get(entry.id) ?? 0) : 0,
  }));
};

const login = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'email and password are required' });
    }

    const { data: doctor, error } = await supabase
      .from('doctors')
      .select('id, name, email, password, specialization')
      .eq('email', String(email).trim().toLowerCase())
      .maybeSingle();

    if (error) {
      return res.status(500).json({ error: 'Failed to login' });
    }

    if (!doctor || !doctor.password) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const matches = await bcrypt.compare(password, doctor.password);
    if (!matches) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const payload = {
      id: doctor.id,
      name: doctor.name,
      email: doctor.email,
      specialization: doctor.specialization,
    };

    const token = buildToken(payload);
    return res.status(200).json({ token, user: payload });
  } catch (error) {
    return res.status(500).json({ error: 'Internal server error' });
  }
};

const getAppointments = async (req, res) => {
  try {
    const date = normalizeDateString(req.query.date || new Date().toISOString().slice(0, 10));
    const { queue, appointments, error } = await fetchDoctorAppointments(req.doctor.id, date);

    if (error) {
      return res.status(500).json({ error: 'Failed to fetch doctor appointments' });
    }

    const appointmentsWithWaits = await attachEstimatedWaitsByTime(
      supabase,
      req.doctor.id,
      date,
      appointments || []
    );
    return res.status(200).json({ date, appointments: appointmentsWithWaits });
  } catch (error) {
    return res.status(500).json({ error: 'Internal server error' });
  }
};

const getPatientHistory = async (req, res) => {
  try {
    const { patient_id } = req.params;

    const { data, error } = await supabase
      .from('appointments')
      .select(
        `
          id,
          date,
          time,
          status,
          token_number,
          created_at,
          doctor:doctors(name, specialization)
        `
      )
      .eq('patient_id', patient_id)
      .eq('status', 'Completed')
      .order('date', { ascending: false });

    if (error) {
      return res.status(500).json({ error: 'Failed to fetch patient history' });
    }

    return res.status(200).json(data);
  } catch (error) {
    return res.status(500).json({ error: 'Internal server error' });
  }
};

const getStats = async (req, res) => {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const [todayAppointments, completedAppointments, cancelledAppointments, todayWalkins, completedWalkins, cancelledWalkins] = await Promise.all([
      supabase.from('appointments').select('id', { count: 'exact', head: true }).eq('doctor_id', req.doctor.id).eq('date', today),
      supabase.from('appointments').select('id', { count: 'exact', head: true }).eq('doctor_id', req.doctor.id).eq('status', 'Completed'),
      supabase.from('appointments').select('id', { count: 'exact', head: true }).eq('doctor_id', req.doctor.id).eq('status', 'Cancelled'),
      supabase.from('walkin_appointments').select('id', { count: 'exact', head: true }).eq('doctor_id', req.doctor.id).eq('date', today),
      supabase.from('walkin_appointments').select('id', { count: 'exact', head: true }).eq('doctor_id', req.doctor.id).eq('status', 'Completed'),
      supabase.from('walkin_appointments').select('id', { count: 'exact', head: true }).eq('doctor_id', req.doctor.id).eq('status', 'Cancelled'),
    ]);

    const error = todayAppointments.error || completedAppointments.error || cancelledAppointments.error || todayWalkins.error || completedWalkins.error || cancelledWalkins.error;
    if (error) {
      return res.status(500).json({ error: 'Failed to fetch doctor stats' });
    }

    return res.status(200).json({
      todayCount: (todayAppointments.count || 0) + (todayWalkins.count || 0),
      totalCompleted: (completedAppointments.count || 0) + (completedWalkins.count || 0),
      totalCancelled: (cancelledAppointments.count || 0) + (cancelledWalkins.count || 0),
    });
  } catch (error) {
    return res.status(500).json({ error: 'Internal server error' });
  }
};

const updateAppointment = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!['Completed', 'Cancelled'].includes(status)) {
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

    if (existing.doctor_id !== req.doctor.id) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    if (status === 'Completed') {
      const normalizedTime = normalizeTime(existing.time);
      const appointmentDateTime = new Date(`${existing.date}T${normalizedTime}:00`);
      if (appointmentDateTime.getTime() > Date.now()) {
        return res.status(400).json({ error: 'Future appointments cannot be marked Completed.' });
      }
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
          patient:patients(id, name, email, phone),
          doctor:doctors(id, name, specialization)
        `
      )
      .single();

    if (error) {
      return res.status(500).json({ error: 'Failed to update appointment' });
    }

    if (existing.status === 'Booked') {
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

module.exports = {
  login,
  getAppointments,
  getPatientHistory,
  getStats,
  updateAppointment,
};
