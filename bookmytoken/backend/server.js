const cors = require('cors');
const dotenv = require('dotenv');
const express = require('express');

dotenv.config();

const authRoutes = require('./routes/authRoutes');
const doctorRoutes = require('./routes/doctorRoutes');
const appointmentRoutes = require('./routes/appointmentRoutes');
const prognosisRoutes = require('./routes/prognosisRoutes');
const queueRoutes = require('./routes/queueRoutes');
const adminRoutes = require('./routes/adminRoutes');
const doctorPortalRoutes = require('./routes/doctorPortalRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const { startReminderJob } = require('./jobs/reminderJob');

const app = express();

app.use(
  cors({
    origin: 'http://localhost:5173',
  })
);
app.use(express.json());

app.get('/', (req, res) => {
  return res.status(200).json({ message: 'BookMyToken API is running' });
});

app.use('/api/auth', authRoutes);
app.use('/api', doctorRoutes);
app.use('/api/appointments', appointmentRoutes);
app.use('/api/prognosis', prognosisRoutes);
app.use('/api/queue', queueRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/doctor', doctorPortalRoutes);
app.use('/api/notifications', notificationRoutes);

app.use((req, res) => {
  return res.status(404).json({ error: 'Route not found' });
});

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});

startReminderJob();
