const express = require('express');
const doctorAuth = require('../middleware/doctorAuth');
const { login, getAppointments, getPatientHistory, getStats, updateAppointment } = require('../controllers/doctorPortalController');

const router = express.Router();

router.post('/login', login);

router.use(doctorAuth);
router.get('/appointments', getAppointments);
router.get('/patient/:patient_id/history', getPatientHistory);
router.get('/stats', getStats);
router.patch('/appointments/:id', updateAppointment);

module.exports = router;
