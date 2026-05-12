const PROGNOSIS_MODELS = [
  {
    symptoms: ['chest pain', 'shortness of breath', 'irregular heartbeat'],
    predicted_condition: 'Heart Disease',
    recommended_specialization: 'Cardiologist',
    confidence: 0.94,
  },
  {
    symptoms: ['rash', 'itching', 'skin redness'],
    predicted_condition: 'Dermatitis',
    recommended_specialization: 'Dermatologist',
    confidence: 0.96,
  },
  {
    symptoms: ['headache', 'dizziness', 'nausea'],
    predicted_condition: 'Migraine',
    recommended_specialization: 'Neurologist',
    confidence: 0.92,
  },
  {
    symptoms: ['fever', 'cough', 'fatigue'],
    predicted_condition: 'Viral Infection',
    recommended_specialization: 'General Physician',
    confidence: 0.89,
  },
  {
    symptoms: ['joint pain', 'swelling', 'stiffness'],
    predicted_condition: 'Arthritis',
    recommended_specialization: 'Orthopedic',
    confidence: 0.93,
  },
  {
    symptoms: ['back pain', 'stiffness', 'numbness'],
    predicted_condition: 'Spinal Strain',
    recommended_specialization: 'Orthopedic',
    confidence: 0.82,
  },
  {
    symptoms: ['blurred vision', 'headache', 'nausea'],
    predicted_condition: 'Ocular Migraine',
    recommended_specialization: 'Neurologist',
    confidence: 0.87,
  },
  {
    symptoms: ['memory loss', 'dizziness', 'numbness'],
    predicted_condition: 'Neurological Disorder',
    recommended_specialization: 'Neurologist',
    confidence: 0.86,
  },
  {
    symptoms: ['vomiting', 'fever', 'fatigue'],
    predicted_condition: 'Acute Infection',
    recommended_specialization: 'General Physician',
    confidence: 0.83,
  },
  {
    symptoms: ['cough', 'shortness of breath', 'fatigue'],
    predicted_condition: 'Respiratory Infection',
    recommended_specialization: 'General Physician',
    confidence: 0.84,
  },
  {
    symptoms: ['rash', 'skin redness', 'swelling'],
    predicted_condition: 'Allergic Reaction',
    recommended_specialization: 'Dermatologist',
    confidence: 0.85,
  },
  {
    symptoms: ['itching', 'skin redness', 'fever'],
    predicted_condition: 'Skin Infection',
    recommended_specialization: 'Dermatologist',
    confidence: 0.8,
  },
  {
    symptoms: ['joint pain', 'back pain', 'stiffness'],
    predicted_condition: 'Musculoskeletal Pain',
    recommended_specialization: 'Orthopedic',
    confidence: 0.81,
  },
  {
    symptoms: ['shortness of breath', 'fatigue', 'swelling'],
    predicted_condition: 'Possible Cardiac Issue',
    recommended_specialization: 'Cardiologist',
    confidence: 0.88,
  },
  {
    symptoms: ['chest pain', 'fatigue', 'dizziness'],
    predicted_condition: 'Angina Risk',
    recommended_specialization: 'Cardiologist',
    confidence: 0.9,
  },
  {
    symptoms: ['nausea', 'vomiting', 'fever'],
    predicted_condition: 'Gastrointestinal Infection',
    recommended_specialization: 'General Physician',
    confidence: 0.79,
  },
  {
    symptoms: ['memory loss', 'headache', 'blurred vision'],
    predicted_condition: 'Cognitive Concern',
    recommended_specialization: 'Neurologist',
    confidence: 0.8,
  },
  {
    symptoms: ['dizziness', 'numbness', 'shortness of breath'],
    predicted_condition: 'Circulatory Concern',
    recommended_specialization: 'Cardiologist',
    confidence: 0.77,
  },
  {
    symptoms: ['back pain', 'swelling', 'joint pain'],
    predicted_condition: 'Postural Injury',
    recommended_specialization: 'Orthopedic',
    confidence: 0.78,
  },
  {
    symptoms: ['fatigue', 'fever', 'nausea'],
    predicted_condition: 'Systemic Viral Illness',
    recommended_specialization: 'General Physician',
    confidence: 0.81,
  },
  {
    symptoms: ['itching', 'rash', 'vomiting'],
    predicted_condition: 'Severe Allergic Reaction',
    recommended_specialization: 'Dermatologist',
    confidence: 0.76,
  },
];

const normalizeSymptom = (value) => String(value || '').trim().toLowerCase();

const predictPrognosis = (symptoms = []) => {
  const selectedSymptoms = symptoms.map(normalizeSymptom).filter(Boolean);

  if (selectedSymptoms.length < 2) {
    return {
      predicted_condition: 'General Health Concern',
      recommended_specialization: 'General Physician',
      confidence: 0.4,
    };
  }

  let bestMatch = null;

  for (const model of PROGNOSIS_MODELS) {
    const matchCount = model.symptoms.reduce(
      (count, symptom) => (selectedSymptoms.includes(symptom) ? count + 1 : count),
      0
    );

    if (matchCount < 2) {
      continue;
    }

    const confidence = Math.min(0.99, Number((matchCount / model.symptoms.length + 0.45).toFixed(2)));

    if (!bestMatch || matchCount > bestMatch.matchCount || (matchCount === bestMatch.matchCount && confidence > bestMatch.confidence)) {
      bestMatch = {
        matchCount,
        confidence,
        predicted_condition: model.predicted_condition,
        recommended_specialization: model.recommended_specialization,
      };
    }
  }

  if (!bestMatch) {
    return {
      predicted_condition: 'General Health Concern',
      recommended_specialization: 'General Physician',
      confidence: 0.45,
    };
  }

  return {
    predicted_condition: bestMatch.predicted_condition,
    recommended_specialization: bestMatch.recommended_specialization,
    confidence: bestMatch.confidence,
  };
};

module.exports = {
  PROGNOSIS_MODELS,
  predictPrognosis,
};
