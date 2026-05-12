const supabase = require('../supabaseClient');
const { fetchQueueBoard, getQueueRow, normalizeDateString, parseTimeToMinutes } = require('../utils/queueHelpers');
const { attachEstimatedWaits: attachEstimatedWaitsByTime } = require('../utils/tokenHelper');

const canAccessQueue = async (user, doctorId, date) => {
  if (!user) {
    return { allowed: false, error: { status: 401, message: 'Unauthorized' } };
  }

  if (user.role === 'admin') {
    return { allowed: true, error: null };
  }

  if (user.role === 'doctor') {
    if (user.id !== doctorId) {
      return { allowed: false, error: { status: 403, message: 'Forbidden' } };
    }
    return { allowed: true, error: null };
  }

  const { data, error } = await supabase
    .from('appointments')
    .select('id')
    .eq('patient_id', user.id)
    .eq('doctor_id', doctorId)
    .eq('date', date)
    .limit(1)
    .maybeSingle();

  if (error) {
    return { allowed: false, error: { status: 500, message: 'Failed to validate appointment access' } };
  }

  if (!data) {
    return { allowed: false, error: { status: 403, message: 'You do not have an appointment with this doctor on the selected date.' } };
  }

  return { allowed: true, error: null };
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
    waitById.set(entry.id, position * 15);
  });

  return sorted.map((entry) => ({
    ...entry,
    estimated_wait_minutes: entry.status === 'Booked' ? (waitById.get(entry.id) ?? 0) : 0,
  }));
};

const getPublicQueue = async (req, res) => {
  try {
    const { doctor_id } = req.params;
    const date = normalizeDateString(req.query.date || new Date().toISOString().slice(0, 10));

    if (!doctor_id || !date) {
      return res.status(400).json({ error: 'doctor_id and date are required' });
    }

    const accessCheck = await canAccessQueue(req.user, doctor_id, date);
    if (!accessCheck.allowed) {
      return res.status(accessCheck.error.status).json({ error: accessCheck.error.message });
    }

    const { queue, appointments, error } = await fetchQueueBoard(doctor_id, date, { statusFilter: null });
    if (error) {
      return res.status(500).json({ error: 'Failed to fetch queue board' });
    }

    const appointmentsWithWaits = await attachEstimatedWaitsByTime(
      supabase,
      doctor_id,
      date,
      appointments || []
    );
    return res.status(200).json({
      queue: {
        active_token_number: queue.active_token_number || 0,
        status: queue.status || 'Paused',
      },
      appointments: appointmentsWithWaits.map((entry) => ({
        id: entry.id,
        source: entry.source,
        token_number: entry.token_number,
        patient_first_name: entry.patient_first_name,
        estimated_wait_minutes: entry.estimated_wait_minutes,
        status: entry.status,
      })),
    });
  } catch (error) {
    return res.status(500).json({ error: 'Internal server error' });
  }
};

module.exports = {
  getPublicQueue,
};
