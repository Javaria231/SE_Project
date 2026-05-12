const cron = require('node-cron');
const supabase = require('../supabaseClient');
const { sendReminderEmail } = require('../utils/mailer');

const pad = (value) => String(value).padStart(2, '0');

const toTimeString = (date) => `${pad(date.getHours())}:${pad(date.getMinutes())}`;

const startReminderJob = () => {
  cron.schedule('* * * * *', async () => {
    try {
      const now = new Date();
      const today = now.toISOString().slice(0, 10);
      const lower = new Date(now.getTime() + 19 * 60 * 1000);
      const upper = new Date(now.getTime() + 21 * 60 * 1000);

      const { data, error } = await supabase
        .from('appointments')
        .select(
          `
            id,
            date,
            time,
            token_number,
            reminder_sent,
            patient:patients(name, email),
            doctor:doctors(name)
          `
        )
        .eq('date', today)
        .eq('status', 'Booked')
        .eq('reminder_sent', false)
        .gte('time', toTimeString(lower))
        .lte('time', toTimeString(upper));

      if (error || !data || data.length === 0) {
        return;
      }

      const sentIds = [];

      data.forEach((appointment) => {
        if (appointment.patient?.email) {
          sendReminderEmail(appointment.patient.email, {
            patientName: appointment.patient.name,
            doctorName: appointment.doctor?.name || 'Doctor',
            time: appointment.time,
            tokenNumber: appointment.token_number,
          });
          sentIds.push(appointment.id);
        }
      });

      if (sentIds.length > 0) {
        await supabase
          .from('appointments')
          .update({ reminder_sent: true })
          .in('id', sentIds);
      }
    } catch (error) {
      console.error('[reminderJob] Failed to send reminders:', error.message);
    }
  });
};

module.exports = {
  startReminderJob,
};
