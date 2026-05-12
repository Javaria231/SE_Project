const supabase = require('../supabaseClient');
const { sendQueueUpdateEmail } = require('./mailer');

const MILESTONES = [30, 15];

const milestoneType = (minutes) => `queue_wait_${minutes}_minutes`;

const shouldSendMilestone = (previousWait, nextWait, milestone) =>
  Number.isFinite(previousWait) &&
  Number.isFinite(nextWait) &&
  previousWait > milestone &&
  nextWait <= milestone;

const buildMilestoneMessage = (entry, minutes) => {
  const timeLabel = entry.time ? String(entry.time).slice(0, 5) : 'time TBD';
  const doctorName = entry.doctor_name || 'Doctor';
  return `Your estimated wait is now ${minutes} minutes for your appointment with Dr. ${doctorName} on ${entry.date} at ${timeLabel}.`;
};

const hasMilestoneBeenSent = async (patientId, minutes, message) => {
  const { data, error } = await supabase
    .from('notifications')
    .select('id')
    .eq('patient_id', patientId)
    .eq('type', milestoneType(minutes))
    .eq('message', message)
    .limit(1)
    .maybeSingle();

  if (error) {
    return false;
  }

  return Boolean(data);
};

const markMilestoneSent = async (entry, minutes, message) => {
  await supabase.from('notifications').insert([
    {
      patient_id: entry.patient_id,
      type: milestoneType(minutes),
      title: 'Queue Update',
      message,
      read: true,
    },
  ]);
};

const sendQueueMilestoneNotifications = async (previousAppointments, nextAppointments, activeTokenNumber) => {
  const previousById = new Map((previousAppointments || []).map((entry) => [entry.id, entry]));

  for (const entry of nextAppointments || []) {
    if (!entry.patient_email || entry.source === 'Walk-in' || entry.status !== 'Booked') {
      continue;
    }

    const previous = previousById.get(entry.id);
    if (!previous) {
      continue;
    }

    const previousWait = Number(previous.estimated_wait_minutes ?? 0);
    const nextWait = Number(entry.estimated_wait_minutes ?? 0);

    for (const milestone of MILESTONES) {
      if (!shouldSendMilestone(previousWait, nextWait, milestone)) {
        continue;
      }

      const message = buildMilestoneMessage(entry, milestone);
      const sentAlready = await hasMilestoneBeenSent(entry.patient_id, milestone, message);
      if (sentAlready) {
        continue;
      }

      sendQueueUpdateEmail(entry.patient_email, {
        patientName: entry.patient_name,
        doctorName: entry.doctor_name || 'Doctor',
        estimatedWait: milestone,
        tokenNumber: entry.token_number,
        activeTokenNumber: activeTokenNumber || 0,
      });

      await markMilestoneSent(entry, milestone, message);
    }
  }
};

module.exports = {
  sendQueueMilestoneNotifications,
};
