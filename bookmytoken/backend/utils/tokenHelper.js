const attachEstimatedWaits = async (supabase, doctorId, date, appointmentsToReturn) => {
  const { data: onlineBooked, error: onlineError } = await supabase
    .from('appointments')
    .select('id, time')
    .eq('doctor_id', doctorId)
    .eq('date', date)
    .eq('status', 'Booked');

  if (onlineError) {
    throw onlineError;
  }

  const { data: walkinBooked, error: walkinError } = await supabase
    .from('walkin_appointments')
    .select('id, time')
    .eq('doctor_id', doctorId)
    .eq('date', date)
    .eq('status', 'Booked');

  if (walkinError) {
    throw walkinError;
  }

  const allBooked = [...(onlineBooked || []), ...(walkinBooked || [])].sort((left, right) =>
    String(left.time || '').localeCompare(String(right.time || ''))
  );

  const waitMap = new Map();
  allBooked.forEach((appointment, index) => {
    waitMap.set(appointment.id, index * 15);
  });

  return (appointmentsToReturn || []).map((appointment) => ({
    ...appointment,
    estimated_wait_minutes: waitMap.has(appointment.id) ? waitMap.get(appointment.id) : null,
  }));
};

module.exports = {
  attachEstimatedWaits,
};
