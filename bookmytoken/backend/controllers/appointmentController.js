const supabase = require('../supabaseClient');
const {
  getBookedCountForDoctorDate,
  fetchQueueBoard,
  getQueueRow,
  getNextBookedTokenNumber,
} = require('../utils/queueHelpers');
const { attachEstimatedWaits: attachEstimatedWaitsByTime } = require('../utils/tokenHelper');
const { sendBookingConfirmation, sendCancellationEmail } = require('../utils/mailer');
const { sendQueueMilestoneNotifications } = require('../utils/queueNotification');

const SLOT_INTERVAL_MINUTES = 15;
const WORKDAY_START_MINUTES = 9 * 60;
const WORKDAY_END_MINUTES = 16 * 60 + 45;
const DAILY_TIME_SLOTS = Array.from(
  { length: Math.floor((WORKDAY_END_MINUTES - WORKDAY_START_MINUTES) / SLOT_INTERVAL_MINUTES) + 1 },
  (_, index) => {
    const minutes = WORKDAY_START_MINUTES + index * SLOT_INTERVAL_MINUTES;
    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;
    return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
  }
);
const WEEKDAY_SHORT_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const EMERGENCY_CANCEL_TITLE = 'Appointment Cancelled';
const EMERGENCY_CANCEL_TYPE = 'error';

const extractEmergencyDate = (message) => {
  const match = String(message || '').match(/on (\d{4}-\d{2}-\d{2}) at (\d{2}:\d{2})/);
  if (!match) {
    return null;
  }

  return { date: match[1], time: match[2] };
};

const hasEmergencyCancellationForDate = async (patientId, date) => {
  const { data, error } = await supabase
    .from('notifications')
    .select('message')
    .eq('patient_id', patientId)
    .eq('type', EMERGENCY_CANCEL_TYPE)
    .eq('title', EMERGENCY_CANCEL_TITLE);

  if (error) {
    return { blocked: false, error };
  }

  const blocked = (data || []).some((note) => {
    const parsed = extractEmergencyDate(note.message);
    return parsed?.date === date;
  });

  return { blocked, error: null };
};

const normalizeTimeToMinutes = (value) => {
  if (!value || typeof value !== 'string') {
    return null;
  }

  const match = value.match(/^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/);

  if (!match) {
    return null;
  }

  return `${match[1]}:${match[2]}`;
};

const parseTimeToMinutes = (value) => {
  const normalized = normalizeTimeToMinutes(String(value || '').trim());
  if (!normalized) {
    return null;
  }

  const [hours, minutes] = normalized.split(':').map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) {
    return null;
  }

  return hours * 60 + minutes;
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

const getDoctorById = async (doctorId) => {
  const { data, error } = await supabase
    .from('doctors')
    .select('id, name, available_slots')
    .eq('id', doctorId)
    .maybeSingle();

  return { data, error };
};

const getBookedSlotsForDoctorDate = async (doctorId, date) => {
  const [onlineResult, walkinResult] = await Promise.all([
    supabase
      .from('appointments')
      .select('time')
      .eq('doctor_id', doctorId)
      .eq('date', date)
      .eq('status', 'Booked'),
    supabase
      .from('walkin_appointments')
      .select('time')
      .eq('doctor_id', doctorId)
      .eq('date', date)
      .eq('status', 'Booked'),
  ]);

  const error = onlineResult.error || walkinResult.error;
  if (error) {
    return { bookedTimes: null, error };
  }

  const bookedTimes = new Set(
    [...(onlineResult.data || []), ...(walkinResult.data || [])]
      .map((item) => normalizeTimeToMinutes(item.time))
      .filter((timeValue) => Boolean(timeValue))
  );

  return { bookedTimes, error: null };
};

const buildSlotStatusList = (bookedTimes, canBookDay) =>
  DAILY_TIME_SLOTS.map((slotTime) => {
    if (!canBookDay) {
      return {
        time: slotTime,
        status: 'unavailable',
      };
    }

    return {
      time: slotTime,
      status: bookedTimes.has(slotTime) ? 'booked' : 'available',
    };
  });

const validateDateString = (date) => {
  const parsedDate = new Date(`${date}T00:00:00`);

  if (Number.isNaN(parsedDate.getTime())) {
    return null;
  }

  return parsedDate;
};

const getDoctorAvailability = async (req, res) => {
  try {
    const { doctor_id, date } = req.query;

    if (!doctor_id || !date) {
      return res.status(400).json({ error: 'doctor_id and date are required' });
    }

    const selectedDate = validateDateString(date);

    if (!selectedDate) {
      return res.status(400).json({ error: 'Invalid date' });
    }

    const { data: doctor, error: doctorError } = await getDoctorById(doctor_id);

    if (doctorError) {
      return res.status(500).json({ error: 'Failed to fetch doctor availability' });
    }

    if (!doctor) {
      return res.status(404).json({ error: 'Doctor not found' });
    }

    const availableDays = Array.isArray(doctor.available_slots) ? doctor.available_slots : [];
    const dayName = WEEKDAY_SHORT_NAMES[selectedDate.getDay()];
    const canBookDay = availableDays.includes(dayName);

    const { bookedTimes, error: bookedTimesError } = await getBookedSlotsForDoctorDate(doctor_id, date);

    if (bookedTimesError) {
      return res.status(500).json({ error: 'Failed to fetch slot availability' });
    }

    const slots = buildSlotStatusList(bookedTimes, canBookDay);

    return res.status(200).json({
      doctor_id,
      date,
      is_available_day: canBookDay,
      slots,
    });
  } catch (error) {
    return res.status(500).json({ error: 'Internal server error' });
  }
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

const attachEstimatedWaits = async (appointments) => {
  const queueKeys = [...new Set(appointments.map((appointment) => `${appointment.doctor_id}:${appointment.date}`))];
  const waitMap = new Map();

  await Promise.all(
    queueKeys.map(async (key) => {
      const [doctorId, date] = key.split(':');
      const withWaits = await attachEstimatedWaitsByTime(supabase, doctorId, date, appointments.filter(
        (appointment) => appointment.doctor_id === doctorId && appointment.date === date
      ));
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

const createAppointment = async (req, res) => {
  try {
    const { doctor_id, date, time } = req.body;

    if (!doctor_id || !date || !time) {
      return res.status(400).json({ error: 'doctor_id, date, and time are required' });
    }

    const selectedDate = validateDateString(date);

    if (!selectedDate) {
      return res.status(400).json({ error: 'Invalid date' });
    }

    const normalizedTime = normalizeTimeToMinutes(time);

    if (!normalizedTime) {
      return res.status(400).json({ error: 'Invalid time format. Use HH:MM' });
    }

    if (!isValidSlotTime(normalizedTime)) {
      return res.status(400).json({
        error: 'Invalid appointment time. Please select a valid 15-minute slot between 9:00 AM and 5:00 PM.',
      });
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    if (selectedDate < today) {
      return res.status(400).json({ error: 'Date must not be in the past' });
    }

    const { data: doctor, error: doctorError } = await getDoctorById(doctor_id);

    if (doctorError) {
      return res.status(500).json({ error: 'Failed to validate doctor availability' });
    }

    if (!doctor) {
      return res.status(404).json({ error: 'Doctor not found' });
    }

    const availableDays = Array.isArray(doctor.available_slots) ? doctor.available_slots : [];
    const dayName = WEEKDAY_SHORT_NAMES[selectedDate.getDay()];

    if (!availableDays.includes(dayName)) {
      const daysLabel = availableDays.length > 0 ? availableDays.join(', ') : 'No available days listed';
      return res.status(400).json({
        error: `Dr. ${doctor.name || 'Doctor'} is not available on ${dayName}. Available days: ${daysLabel}.`,
      });
    }

    if (selectedDate.toISOString().slice(0, 10) === today.toISOString().slice(0, 10)) {
      const now = new Date();
      const appointmentDateTime = new Date(`${selectedDate.toISOString().slice(0, 10)}T${normalizedTime}:00`);
      if (appointmentDateTime.getTime() - now.getTime() < 30 * 60 * 1000) {
        return res.status(400).json({ error: 'Please book at least 30 minutes in advance.' });
      }
    }

    const { blocked, error: emergencyError } = await hasEmergencyCancellationForDate(req.user.id, date);
    if (emergencyError) {
      return res.status(500).json({ error: 'Failed to validate emergency cancellations' });
    }

    if (blocked) {
      return res.status(400).json({
        error: 'Your appointment on this date was cancelled due to an emergency. Please book another day.',
      });
    }

    const { data: sameDoctorAppointment, error: sameDoctorError } = await supabase
      .from('appointments')
      .select('id')
      .eq('patient_id', req.user.id)
      .eq('doctor_id', doctor_id)
      .eq('date', date)
      .eq('status', 'Booked')
      .maybeSingle();

    if (sameDoctorError) {
      return res.status(500).json({ error: 'Failed to validate existing appointments' });
    }

    if (sameDoctorAppointment) {
      return res.status(400).json({ error: 'You already have an appointment with this doctor on this date.' });
    }

    const { data: sameTimeAppointment, error: sameTimeError } = await supabase
      .from('appointments')
      .select('id')
      .eq('patient_id', req.user.id)
      .eq('date', date)
      .eq('time', normalizedTime)
      .eq('status', 'Booked')
      .maybeSingle();

    if (sameTimeError) {
      return res.status(500).json({ error: 'Failed to validate existing appointments' });
    }

    if (sameTimeAppointment) {
      return res.status(400).json({
        error: 'You already have an appointment at this time. Please choose a different time slot.',
      });
    }

    const { data: patientRecord, error: patientError } = await supabase
      .from('patients')
      .select('phone')
      .eq('id', req.user.id)
      .maybeSingle();

    if (patientError) {
      return res.status(500).json({ error: 'Failed to validate existing appointments' });
    }

    const patientPhone = String(patientRecord?.phone || '').trim();
    if (patientPhone) {
      const { data: walkinSameDay, error: walkinSameDayError } = await supabase
        .from('walkin_appointments')
        .select('id, doctor_id')
        .eq('patient_phone', patientPhone)
        .eq('date', date)
        .eq('status', 'Booked');

      if (walkinSameDayError) {
        return res.status(500).json({ error: 'Failed to validate existing appointments' });
      }

      if ((walkinSameDay || []).some((appointment) => appointment.doctor_id === doctor_id)) {
        return res.status(400).json({ error: 'You already have an appointment with this doctor on this date.' });
      }
    }

    const { data: existingAppointment, error: existingError } = await supabase
      .from('appointments')
      .select('id')
      .eq('doctor_id', doctor_id)
      .eq('date', date)
      .eq('time', normalizedTime)
      .eq('status', 'Booked')
      .maybeSingle();

    if (existingError) {
      return res.status(500).json({ error: 'Failed to validate appointment slot' });
    }

    if (existingAppointment) {
      return res.status(400).json({ error: 'This time slot is already booked. Please choose a different time.' });
    }

    const { count, error: countError } = await getBookedCountForDoctorDate(doctor_id, date);

    if (countError) {
      return res.status(500).json({ error: 'Failed to generate token number' });
    }

    const token_number = (count || 0) + 1;

    const { data, error } = await supabase
      .from('appointments')
      .insert([
        {
          patient_id: req.user.id,
          doctor_id,
          date,
          time: normalizedTime,
          status: 'Booked',
          token_number,
        },
      ])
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
      if (error.code === '23505') {
        return res.status(400).json({ error: 'This time slot was just booked. Please choose a different time.' });
      }

      return res.status(500).json({ error: 'Failed to book appointment' });
    }

    const [withWaits] = await attachEstimatedWaitsByTime(supabase, doctor_id, date, [data]);
    const estimated_wait_minutes = withWaits?.estimated_wait_minutes ?? null;
    const response = {
      ...data,
      token_number: data.token_number,
      estimated_wait_minutes,
    };

    if (data?.patient?.email) {
      sendBookingConfirmation(data.patient.email, {
        patientName: data.patient.name,
        doctorName: data.doctor?.name || 'Doctor',
        specialization: data.doctor?.specialization || '',
        date,
        time: normalizedTime,
        tokenNumber: data.token_number,
        estimatedWait: estimated_wait_minutes,
      });
    }

    return res.status(201).json(response);
  } catch (error) {
    return res.status(500).json({ error: 'Internal server error' });
  }
};

const getMyAppointments = async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('appointments')
      .select(
        `
          id,
          doctor_id,
          date,
          time,
          status,
          token_number,
          created_at,
          doctor:doctors(name, specialization)
        `
      )
      .eq('patient_id', req.user.id)
      .order('date', { ascending: true })
      .order('time', { ascending: true });

    if (error) {
      return res.status(500).json({ error: 'Failed to fetch appointments' });
    }

    const withWaits = await attachEstimatedWaits(data || []);
    return res.status(200).json(withWaits);
  } catch (error) {
    return res.status(500).json({ error: 'Internal server error' });
  }
};

const cancelAppointment = async (req, res) => {
  try {
    const { id } = req.params;

    const { data: appointment, error } = await supabase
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
          patient:patients(id, name, email),
          doctor:doctors(id, name)
        `
      )
      .eq('id', id)
      .single();

    if (error || !appointment) {
      return res.status(404).json({ error: 'Appointment not found' });
    }

    if (appointment.patient_id !== req.user.id) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    if (appointment.status !== 'Booked') {
      return res.status(400).json({ error: 'Only booked appointments can be cancelled.' });
    }

    const appointmentDateTime = new Date(`${appointment.date}T${normalizeTimeToMinutes(appointment.time)}:00`);
    const now = new Date();
    if (appointmentDateTime.getTime() - now.getTime() < 60 * 60 * 1000) {
      return res.status(400).json({
        error: 'Appointments cannot be cancelled less than 1 hour before the scheduled time.',
      });
    }

    const { queue } = await getQueueRow(appointment.doctor_id, appointment.date);
    const previousBoard = await fetchQueueBoard(appointment.doctor_id, appointment.date, { includeEmails: true });
    const currentActiveToken = Number(queue?.active_token_number || 0);

    const { data: updated, error: updateError } = await supabase
      .from('appointments')
      .update({ status: 'Cancelled' })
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
          patient:patients(id, name, email),
          doctor:doctors(id, name)
        `
      )
      .single();

    if (updateError) {
      return res.status(500).json({ error: 'Failed to cancel appointment' });
    }

    const nextBoard = await fetchQueueBoard(appointment.doctor_id, appointment.date, { includeEmails: true });
    let nextActiveToken = currentActiveToken;
    let queueMessage = null;

    if (queue?.status === 'Running' && currentActiveToken > 0) {
      const activeStillBooked = nextBoard.appointments.some(
        (entry) => Number(entry.token_number) === currentActiveToken
      );

      if (!activeStillBooked) {
        const nextToken = getNextBookedTokenNumber(nextBoard.appointments, currentActiveToken);
        if (nextToken) {
          nextActiveToken = nextToken;
        } else {
          queueMessage = 'No more patients in queue.';
        }
      }
    }

    await supabase
      .from('queues')
      .update({ active_token_number: nextActiveToken })
      .eq('doctor_id', appointment.doctor_id)
      .eq('date', appointment.date);

    void sendQueueMilestoneNotifications(previousBoard.appointments, nextBoard.appointments, nextActiveToken);

    if (updated?.patient?.email) {
      sendCancellationEmail(updated.patient.email, {
        patientName: updated.patient.name,
        doctorName: updated.doctor?.name || 'Doctor',
        date: updated.date,
        time: updated.time,
        tokenNumber: updated.token_number,
      });
    }

    return res.status(200).json({ message: queueMessage || 'Appointment cancelled successfully.' });
  } catch (error) {
    return res.status(500).json({ error: 'Internal server error' });
  }
};

module.exports = {
  getDoctorAvailability,
  createAppointment,
  getMyAppointments,
  cancelAppointment,
};
