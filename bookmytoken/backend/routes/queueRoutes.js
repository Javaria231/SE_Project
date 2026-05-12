const express = require('express');
const authMiddleware = require('../middleware/auth');
const { getPublicQueue } = require('../controllers/queueController');

const router = express.Router();

router.use(authMiddleware);
router.get('/:doctor_id', getPublicQueue);

module.exports = router;
