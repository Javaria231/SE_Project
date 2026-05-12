const express = require('express');
const authMiddleware = require('../middleware/auth');
const { getNotifications, markNotificationRead } = require('../controllers/notificationController');

const router = express.Router();

router.use(authMiddleware);
router.get('/', getNotifications);
router.patch('/:id/read', markNotificationRead);

module.exports = router;
