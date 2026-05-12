const { predictPrognosis } = require('../utils/prognosisModel');

const createPrognosis = async (req, res) => {
  try {
    const { symptoms } = req.body;

    if (!Array.isArray(symptoms) || symptoms.length === 0) {
      return res.status(400).json({ error: 'symptoms array is required' });
    }

    const result = predictPrognosis(symptoms);
    return res.status(200).json(result);
  } catch (error) {
    return res.status(500).json({ error: 'Internal server error' });
  }
};

module.exports = {
  createPrognosis,
};
