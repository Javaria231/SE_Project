const express = require('express');
const {
  getDoctorAvailability,
  createAppointment,
  getMyAppointments,
  cancelAppointment,
} = require('../controllers/appointmentController');
const authMiddleware = require('../middleware/auth');

const router = express.Router();

router.use(authMiddleware);
router.get('/availability', getDoctorAvailability);
router.post('/', createAppointment);
router.get('/', getMyAppointments);
router.patch('/:id/cancel', cancelAppointment);

module.exports = router;
