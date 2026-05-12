const supabase = require('../supabaseClient');
const { MINUTES_PER_TOKEN } = require('./waiting');

const normalizeDateString = (value) => {
  if (!value || typeof value !== 'string') {
    return null;
  }

  const parsed = new Date(`${value}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }

  return value;
};

const normalizeTime = (value) => {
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

const firstNameOnly = (fullName) => String(fullName || '').trim().split(/\s+/)[0] || 'Patient';

const safeSelect = async (promise, fallback = []) => {
  const { data, error } = await promise;
  if (error) {
    return { data: fallback, error };
  }
  return { data: data || fallback, error: null };
};

const ensureQueueRow = async (doctorId, date) => {
  const normalizedDate = normalizeDateString(date);
  if (!normalizedDate) {
    return { queue: null, error: new Error('Invalid date') };
  }

  const existing = await supabase
    .from('queues')
    .select('*')
    .eq('doctor_id', doctorId)
    .eq('date', normalizedDate)
    .maybeSingle();

  if (existing.error) {
    return { queue: null, error: existing.error };
  }

  if (existing.data) {
    return { queue: existing.data, error: null };
  }

  const { data, error } = await supabase
    .from('queues')
    .insert([
      {
        doctor_id: doctorId,
        date: normalizedDate,
        active_token_number: 0,
        status: 'Paused',
      },
    ])
    .select('*')
    .single();

  if (error) {
    return { queue: null, error };
  }

  return { queue: data, error: null };
};

const getQueueRow = async (doctorId, date) => {
  const normalizedDate = normalizeDateString(date);
  if (!normalizedDate) {
    return { queue: null, error: new Error('Invalid date') };
  }

  const { data, error } = await supabase
    .from('queues')
    .select('*')
    .eq('doctor_id', doctorId)
    .eq('date', normalizedDate)
    .maybeSingle();

  if (error) {
    return { queue: null, error };
  }

  if (!data) {
    return ensureQueueRow(doctorId, normalizedDate);
  }

  return { queue: data, error: null };
};

const getBookedCountForDoctorDate = async (doctorId, date) => {
  const normalizedDate = normalizeDateString(date);
  const [onlineResult, walkinResult] = await Promise.all([
    supabase
      .from('appointments')
      .select('id', { count: 'exact', head: true })
      .eq('doctor_id', doctorId)
      .eq('date', normalizedDate),
    supabase
      .from('walkin_appointments')
      .select('id', { count: 'exact', head: true })
      .eq('doctor_id', doctorId)
      .eq('date', normalizedDate),
  ]);

  const error = onlineResult.error || walkinResult.error;
  if (error) {
    return { count: 0, error };
  }

  return { count: (onlineResult.count || 0) + (walkinResult.count || 0), error: null };
};

const fetchDoctor = async (doctorId) => {
  const { data, error } = await supabase
    .from('doctors')
    .select('id, name, specialization, available_slots')
    .eq('id', doctorId)
    .maybeSingle();

  return { doctor: data, error };
};

const fetchOnlineAppointments = async (doctorId, date) => {
  const { data, error } = await supabase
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
        created_at,
        patient:patients(id, name, email, phone),
        doctor:doctors(id, name, specialization)
      `
    )
    .eq('doctor_id', doctorId)
    .eq('date', date)
    .order('token_number', { ascending: true });

  return { data: data || [], error };
};

const fetchWalkins = async (doctorId, date) => {
  const { data, error } = await supabase
    .from('walkin_appointments')
    .select('*')
    .eq('doctor_id', doctorId)
    .eq('date', date)
    .order('token_number', { ascending: true });

  return { data: data || [], error };
};

const getNextBookedTokenNumber = (appointments = [], currentToken = 0) => {
  const tokens = appointments
    .map((entry) => Number(entry.token_number))
    .filter((token) => Number.isFinite(token) && token > currentToken)
    .sort((a, b) => a - b);

  return tokens.length ? tokens[0] : null;
};

const applyBookedWaits = (entries, activeTokenNumber = 0) => {
  const bookedTokens = entries
    .filter((entry) => entry.status === 'Booked')
    .map((entry) => Number(entry.token_number))
    .filter((token) => Number.isFinite(token))
    .sort((a, b) => a - b);

  const aheadCountByToken = new Map();
  let seen = 0;

  bookedTokens.forEach((token) => {
    if (!aheadCountByToken.has(token)) {
      aheadCountByToken.set(token, seen);
    }
    seen += 1;
  });

  return entries.map((entry) => {
    if (entry.status !== 'Booked') {
      return { ...entry, estimated_wait_minutes: 0 };
    }

    const token = Number(entry.token_number || 0);
    if (!Number.isFinite(token)) {
      return { ...entry, estimated_wait_minutes: 0 };
    }

    const aheadCount = aheadCountByToken.get(token) ?? 0;
    return { ...entry, estimated_wait_minutes: aheadCount * MINUTES_PER_TOKEN };
  });
};

const buildBookedEntries = (onlineAppointments, walkinAppointments) => {
  const onlineEntries = onlineAppointments.map((appointment) => ({
    source: 'Online',
    id: appointment.id,
    time: appointment.time,
    time_minutes: parseTimeToMinutes(appointment.time),
    token_number: appointment.token_number,
    status: appointment.status,
  }));

  const walkinEntries = walkinAppointments.map((appointment) => ({
    source: 'Walk-in',
    id: appointment.id,
    time: appointment.time,
    time_minutes: parseTimeToMinutes(appointment.time),
    token_number: appointment.token_number,
    status: appointment.status,
  }));

  return [...onlineEntries, ...walkinEntries]
    .filter((entry) => entry.status === 'Booked')
    .filter((entry) => Number.isFinite(entry.time_minutes))
    .sort((a, b) => a.time_minutes - b.time_minutes);
};

const reindexBookedTokens = async (doctorId, date) => {
  const normalizedDate = normalizeDateString(date);
  if (!normalizedDate) {
    return { entries: [], error: new Error('Invalid date') };
  }

  const [onlineResult, walkinResult] = await Promise.all([
    supabase
      .from('appointments')
      .select('id, time, token_number, status')
      .eq('doctor_id', doctorId)
      .eq('date', normalizedDate)
      .eq('status', 'Booked'),
    supabase
      .from('walkin_appointments')
      .select('id, time, token_number, status')
      .eq('doctor_id', doctorId)
      .eq('date', normalizedDate)
      .eq('status', 'Booked'),
  ]);

  if (onlineResult.error || walkinResult.error) {
    return { entries: [], error: onlineResult.error || walkinResult.error };
  }

  const ordered = buildBookedEntries(onlineResult.data || [], walkinResult.data || [])
    .sort((a, b) => Number(a.token_number || 0) - Number(b.token_number || 0));

  return { entries: ordered, error: null };
};

const resolveActiveToken = ({ entries, activeTimeMinutes, allowEqual = true }) => {
  if (!entries || entries.length === 0) {
    return 0;
  }

  if (!Number.isFinite(activeTimeMinutes)) {
    return entries[0].token_number || 1;
  }

  const match = entries.find((entry) =>
    allowEqual ? entry.time_minutes >= activeTimeMinutes : entry.time_minutes > activeTimeMinutes
  );

  return match ? match.token_number : 0;
};

const buildQueueEntries = ({
  onlineAppointments = [],
  walkinAppointments = [],
  activeTokenNumber = 0,
  includeEmails = false,
  statusFilter = null,
}) => {
  const onlineEntries = onlineAppointments.map((appointment) => {
    const patient = appointment.patient || {};
    const doctor = appointment.doctor || {};

    return {
      id: appointment.id,
      source: 'Online',
      patient_id: appointment.patient_id,
      patient_name: patient.name || 'Patient',
      patient_first_name: firstNameOnly(patient.name),
      patient_email: includeEmails ? patient.email || null : undefined,
      patient_phone: patient.phone || null,
      doctor_id: appointment.doctor_id,
      doctor_name: doctor.name || null,
      specialization: doctor.specialization || null,
      date: appointment.date,
      time: appointment.time,
      status: appointment.status,
      token_number: appointment.token_number,
      time_minutes: parseTimeToMinutes(appointment.time),
      estimated_wait_minutes: 0,
      created_at: appointment.created_at,
    };
  });

  const walkinEntries = walkinAppointments.map((appointment) => {
    return {
      id: appointment.id,
      source: 'Walk-in',
      patient_id: null,
      patient_name: appointment.patient_name,
      patient_first_name: firstNameOnly(appointment.patient_name),
      patient_email: null,
      patient_phone: appointment.patient_phone || null,
      doctor_id: appointment.doctor_id,
      doctor_name: null,
      specialization: null,
      date: appointment.date,
      time: appointment.time,
      status: appointment.status,
      token_number: appointment.token_number,
      time_minutes: parseTimeToMinutes(appointment.time),
      estimated_wait_minutes: 0,
      created_at: appointment.created_at,
    };
  });

  const entries = [...onlineEntries, ...walkinEntries]
    .filter((entry) => !statusFilter || statusFilter.includes(entry.status))
    .filter((entry) => Number.isFinite(entry.time_minutes))
    .sort((a, b) => a.time_minutes - b.time_minutes);

  return applyBookedWaits(entries, activeTokenNumber).map((entry) => {
    const { time_minutes, ...rest } = entry;
    return rest;
  });
};

const fetchQueueBoard = async (doctorId, date, options = {}) => {
  const normalizedDate = normalizeDateString(date);
  if (!normalizedDate) {
    return { queue: null, appointments: [], error: new Error('Invalid date') };
  }

  const { queue, error: queueError } = await getQueueRow(doctorId, normalizedDate);
  if (queueError) {
    return { queue: null, appointments: [], error: queueError };
  }

  const [onlineResult, walkinResult] = await Promise.all([
    fetchOnlineAppointments(doctorId, normalizedDate),
    fetchWalkins(doctorId, normalizedDate),
  ]);

  if (onlineResult.error || walkinResult.error) {
    return { queue, appointments: [], error: onlineResult.error || walkinResult.error };
  }

  const appointments = buildQueueEntries({
    onlineAppointments: onlineResult.data,
    walkinAppointments: walkinResult.data,
    activeTokenNumber: queue.active_token_number || 0,
    includeEmails: Boolean(options.includeEmails),
    statusFilter: options.statusFilter === undefined ? ['Booked'] : options.statusFilter,
  });

  return { queue, appointments, error: null };
};

const sameQueueEntry = (left, right) =>
  Boolean(left && right && left.id === right.id && left.source === right.source);

const syncQueueAfterBookedSetChange = async (doctorId, date, previousBoard = null, options = {}) => {
  const normalizedDate = normalizeDateString(date);
  if (!normalizedDate) {
    return { queue: null, appointments: [], previousBoard: previousBoard || { appointments: [] }, error: new Error('Invalid date') };
  }

  const { queue, error: queueError } = await getQueueRow(doctorId, normalizedDate);
  if (queueError) {
    return { queue: null, appointments: [], previousBoard: previousBoard || { appointments: [] }, error: queueError };
  }

  const previousState = previousBoard || (await fetchQueueBoard(doctorId, normalizedDate, { includeEmails: true }));
  if (previousState.error) {
    return { queue, appointments: [], previousBoard: previousState, error: previousState.error };
  }

  const nextState = await fetchQueueBoard(doctorId, normalizedDate, { includeEmails: true });
  if (nextState.error) {
    return { queue, appointments: [], previousBoard: previousState, error: nextState.error };
  }

  const keepActiveOnEmpty = Boolean(options.keepActiveOnEmpty);
  const currentActiveToken = Number(queue?.active_token_number || 0);
  let nextActiveToken = currentActiveToken;
  let nextStatus = queue?.status || 'Paused';

  if (!nextState.appointments.length) {
    if (!keepActiveOnEmpty) {
      nextActiveToken = 0;
      nextStatus = 'Paused';
    }
  } else if (nextStatus === 'Running') {
    const activeStillBooked = nextState.appointments.some(
      (entry) => Number(entry.token_number) === currentActiveToken
    );

    if (!activeStillBooked) {
      const nextToken = getNextBookedTokenNumber(nextState.appointments, currentActiveToken);
      if (nextToken) {
        nextActiveToken = nextToken;
      } else if (!keepActiveOnEmpty) {
        nextActiveToken = 0;
        nextStatus = 'Paused';
      }
    }

    if (!nextActiveToken) {
      nextActiveToken = getNextBookedTokenNumber(nextState.appointments, 0) || 0;
    }
  }

  const { data: updatedQueue, error: updateError } = await supabase
    .from('queues')
    .update({ active_token_number: nextActiveToken, status: nextStatus })
    .eq('doctor_id', doctorId)
    .eq('date', normalizedDate)
    .select('*')
    .single();

  if (updateError) {
    return { queue, appointments: [], previousBoard: previousState, error: updateError };
  }

  return {
    queue: updatedQueue,
    appointments: nextState.appointments,
    previousBoard: previousState,
    error: null,
  };
};

const fetchAdminAppointments = async (activeTokenNumber = 0) => {
  const [onlineResult, walkinResult] = await Promise.all([
    supabase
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
          created_at,
          patient:patients(id, name, email, phone),
          doctor:doctors(id, name, specialization)
        `
      )
      .order('date', { ascending: true })
      .order('token_number', { ascending: true }),
    supabase
      .from('walkin_appointments')
      .select('*')
      .order('date', { ascending: true })
      .order('token_number', { ascending: true }),
  ]);

  if (onlineResult.error) {
    return { appointments: [], error: onlineResult.error };
  }

  if (walkinResult.error) {
    return { appointments: [], error: walkinResult.error };
  }

  const appointments = buildQueueEntries({
    onlineAppointments: onlineResult.data || [],
    walkinAppointments: walkinResult.data || [],
    activeTokenNumber,
    includeEmails: true,
  });

  return { appointments, error: null };
};

const fetchDoctorAppointments = async (doctorId, date) => {
  const normalizedDate = normalizeDateString(date || new Date().toISOString().slice(0, 10));
  const { queue, error: queueError } = await getQueueRow(doctorId, normalizedDate);
  if (queueError) {
    return { queue: null, appointments: [], error: queueError };
  }

  const [onlineResult, walkinResult] = await Promise.all([
    supabase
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
          created_at,
          patient:patients(id, name, phone),
          doctor:doctors(id, name, specialization)
        `
      )
      .eq('doctor_id', doctorId)
      .eq('date', normalizedDate)
      .order('token_number', { ascending: true }),
    supabase
      .from('walkin_appointments')
      .select('*')
      .eq('doctor_id', doctorId)
      .eq('date', normalizedDate)
      .order('token_number', { ascending: true }),
  ]);

  if (onlineResult.error) {
    return { queue, appointments: [], error: onlineResult.error };
  }

  if (walkinResult.error) {
    return { queue, appointments: [], error: walkinResult.error };
  }

  const appointments = buildQueueEntries({
    onlineAppointments: onlineResult.data || [],
    walkinAppointments: walkinResult.data || [],
    activeTokenNumber: queue.active_token_number || 0,
  });

  return { queue, appointments, error: null };
};

const updateQueueAndCalculate = async (doctorId, date, nextActiveTokenNumber) => {
  const normalizedDate = normalizeDateString(date);
  if (!normalizedDate) {
    return { queue: null, appointments: [], error: new Error('Invalid date') };
  }

  const { queue } = await getQueueRow(doctorId, normalizedDate);
  if (!queue) {
    return { queue: null, appointments: [], error: new Error('Queue not found') };
  }

  const previousState = await fetchQueueBoard(doctorId, normalizedDate);
  if (previousState.error) {
    return { queue: null, appointments: [], error: previousState.error };
  }

  const { data: updatedQueue, error } = await supabase
    .from('queues')
    .update({ active_token_number: nextActiveTokenNumber, status: 'Running' })
    .eq('doctor_id', doctorId)
    .eq('date', normalizedDate)
    .select('*')
    .single();

  if (error) {
    return { queue: null, appointments: [], error };
  }

  const nextState = await fetchQueueBoard(doctorId, normalizedDate, { includeEmails: true });
  if (nextState.error) {
    return { queue: updatedQueue, appointments: [], error: nextState.error };
  }

  const previousById = new Map(previousState.appointments.map((entry) => [entry.id, entry]));
  const delayedRecipients = [];

  nextState.appointments.forEach((entry) => {
    const previous = previousById.get(entry.id);
    if (!previous || !entry.patient_email) {
      return;
    }

    if (entry.estimated_wait_minutes > (previous.estimated_wait_minutes || 0) + 15) {
      delayedRecipients.push({ previous, entry });
    }
  });

  return {
    queue: updatedQueue,
    appointments: nextState.appointments,
    previousAppointments: previousState.appointments,
    delayedRecipients,
    error: null,
  };
};

const getNextTokenNumber = async (doctorId, date) => {
  const { count, error } = await getBookedCountForDoctorDate(doctorId, date);
  return { tokenNumber: count + 1, error };
};

module.exports = {
  normalizeDateString,
  normalizeTime,
  firstNameOnly,
  ensureQueueRow,
  getQueueRow,
  getBookedCountForDoctorDate,
  fetchDoctor,
  fetchQueueBoard,
  fetchAdminAppointments,
  fetchDoctorAppointments,
  reindexBookedTokens,
  resolveActiveToken,
  syncQueueAfterBookedSetChange,
  updateQueueAndCalculate,
  getNextTokenNumber,
  getNextBookedTokenNumber,
  parseTimeToMinutes,
};
