const express = require('express');
const authMiddleware = require('../middleware/auth');
const { createPrognosis } = require('../controllers/prognosisController');

const router = express.Router();

router.use(authMiddleware);
router.post('/', createPrognosis);

module.exports = router;
