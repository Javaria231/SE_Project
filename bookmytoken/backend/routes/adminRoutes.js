const express = require('express');
const adminAuth = require('../middleware/adminAuth');
const {
  login,
  getStats,
  getAppointments,
  updateAppointment,
  getPatients,
  getDoctors,
  createDoctor,
  updateDoctor,
  deleteDoctor,
  getQueue,
  startQueue,
  pauseQueue,
  advanceQueue,
  completeQueue,
  noShowQueue,
  cancelRemainingQueue,
  createWalkin,
  updateWalkin,
} = require('../controllers/adminController');

const router = express.Router();

router.post('/login', login);

router.use(adminAuth);
router.get('/stats', getStats);
router.get('/appointments', getAppointments);
router.patch('/appointments/:id', updateAppointment);
router.get('/patients', getPatients);
router.get('/doctors', getDoctors);
router.post('/doctors', createDoctor);
router.patch('/doctors/:id', updateDoctor);
router.delete('/doctors/:id', deleteDoctor);
router.get('/queue/:doctor_id', getQueue);
router.post('/queue/start', startQueue);
router.post('/queue/pause', pauseQueue);
router.patch('/queue/advance', advanceQueue);
router.patch('/queue/complete', completeQueue);
router.patch('/queue/no-show', noShowQueue);
router.patch('/queue/skip', noShowQueue);
router.post('/queue/cancel-remaining', cancelRemainingQueue);
router.post('/walkin', createWalkin);
router.patch('/walkin/:id', updateWalkin);

module.exports = router;
