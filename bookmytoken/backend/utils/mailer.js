const nodemailer = require('nodemailer');

const toBoolean = (value, fallback = false) => {
  if (typeof value !== 'string') {
    return fallback;
  }

  const normalized = value.trim().toLowerCase();
  if (['true', '1', 'yes', 'y'].includes(normalized)) {
    return true;
  }
  if (['false', '0', 'no', 'n'].includes(normalized)) {
    return false;
  }

  return fallback;
};

const hasSmtpConfig =
  process.env.SMTP_HOST &&
  process.env.SMTP_PORT &&
  process.env.SMTP_USER &&
  process.env.SMTP_PASS &&
  process.env.SMTP_FROM;

const transporter = hasSmtpConfig
  ? nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT),
      secure: toBoolean(process.env.SMTP_SECURE, Number(process.env.SMTP_PORT) === 465),
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    })
  : null;

const sendEmail = async (to, subject, html) => {
  if (!transporter || !process.env.SMTP_FROM) {
    console.log(`[mailer] Skipping email to ${to}: SMTP not configured`);
    return;
  }

  try {
    await transporter.sendMail({
      from: process.env.SMTP_FROM,
      to,
      subject,
      html,
    });
  } catch (error) {
    console.error('[mailer] Email send failed:', error.message);
  }
};

const htmlLayout = (title, bodyHtml) => `
  <div style="font-family:Arial,Helvetica,sans-serif;background:#f8fafc;padding:24px;">
    <div style="max-width:640px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:24px;">
      <h2 style="margin:0 0 16px;color:#2563eb;">${title}</h2>
      ${bodyHtml}
    </div>
  </div>
`;

const sendBookingConfirmation = (to, { patientName, doctorName, specialization, date, time, tokenNumber, estimatedWait }) => {
  const body = htmlLayout(
    'Appointment Confirmed — BookMyToken',
    `
      <p>Hello <strong>${patientName}</strong>,</p>
      <p>Your appointment has been confirmed.</p>
      <ul style="line-height:1.7;padding-left:20px;">
        <li><strong>Doctor:</strong> ${doctorName}</li>
        <li><strong>Specialization:</strong> ${specialization}</li>
        <li><strong>Date:</strong> ${date}</li>
        <li><strong>Time:</strong> ${time}</li>
        <li><strong>Token #:</strong> ${tokenNumber}</li>
        <li><strong>Estimated Wait:</strong> ${estimatedWait} minutes</li>
      </ul>
      <p>Please keep this email for your reference.</p>
    `
  );

  void sendEmail(to, 'Appointment Confirmed — BookMyToken', body);
};

const sendCancellationEmail = (to, { patientName, doctorName, date, time, tokenNumber }) => {
  const body = htmlLayout(
    'Appointment Cancelled — BookMyToken',
    `
      <p>Hello <strong>${patientName}</strong>,</p>
      <p>Your appointment has been cancelled.</p>
      <ul style="line-height:1.7;padding-left:20px;">
        <li><strong>Doctor:</strong> ${doctorName}</li>
        <li><strong>Date:</strong> ${date}</li>
        <li><strong>Time:</strong> ${time}</li>
        <li><strong>Token #:</strong> ${tokenNumber}</li>
      </ul>
      <p>If this was unexpected, please contact the clinic.</p>
    `
  );

  void sendEmail(to, 'Appointment Cancelled — BookMyToken', body);
};

const sendQueueUpdateEmail = (to, { patientName, doctorName, estimatedWait, tokenNumber, activeTokenNumber }) => {
  const body = htmlLayout(
    'Queue Update — BookMyToken',
    `
      <p>Hello <strong>${patientName}</strong>,</p>
      <p>The queue has been updated.</p>
      <ul style="line-height:1.7;padding-left:20px;">
        <li><strong>Doctor:</strong> ${doctorName}</li>
        <li><strong>Current Token Being Served:</strong> ${activeTokenNumber}</li>
        <li><strong>Your Token #:</strong> ${tokenNumber}</li>
        <li><strong>Estimated Waiting Time:</strong> ${estimatedWait} minutes</li>
      </ul>
    `
  );

  void sendEmail(to, 'Queue Update — BookMyToken', body);
};

const sendReminderEmail = (to, { patientName, doctorName, time, tokenNumber }) => {
  const body = htmlLayout(
    'Your Appointment is in 20 Minutes — BookMyToken',
    `
      <p>Hello <strong>${patientName}</strong>,</p>
      <p>This is a reminder that your appointment is coming up soon.</p>
      <ul style="line-height:1.7;padding-left:20px;">
        <li><strong>Doctor:</strong> ${doctorName}</li>
        <li><strong>Time:</strong> ${time}</li>
        <li><strong>Token #:</strong> ${tokenNumber}</li>
      </ul>
      <p>Please proceed to the clinic.</p>
    `
  );

  void sendEmail(to, 'Your Appointment is in 20 Minutes — BookMyToken', body);
};

const sendEmergencyCancellationEmail = (to, { patientName, doctorName, date, time, tokenNumber }) => {
  const body = htmlLayout(
    'Appointment Cancelled Due to Emergency — BookMyToken',
    `
      <p>Hello <strong>${patientName}</strong>,</p>
      <p>We sincerely apologize, but your appointment was cancelled because the doctor became unexpectedly unavailable due to an emergency.</p>
      <ul style="line-height:1.7;padding-left:20px;">
        <li><strong>Doctor:</strong> ${doctorName}</li>
        <li><strong>Date:</strong> ${date}</li>
        <li><strong>Time:</strong> ${time}</li>
        <li><strong>Token #:</strong> ${tokenNumber}</li>
      </ul>
      <p>Please log in to BookMyToken and schedule another appointment on a different day.</p>
    `
  );

  void sendEmail(to, 'Appointment Cancelled Due to Emergency — BookMyToken', body);
};

module.exports = {
  sendBookingConfirmation,
  sendCancellationEmail,
  sendQueueUpdateEmail,
  sendReminderEmail,
  sendEmergencyCancellationEmail,
};
