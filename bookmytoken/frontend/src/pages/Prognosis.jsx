import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../api/axios';

const SYMPTOMS = [
  'chest pain',
  'shortness of breath',
  'rash',
  'itching',
  'headache',
  'dizziness',
  'nausea',
  'fever',
  'cough',
  'fatigue',
  'joint pain',
  'swelling',
  'stiffness',
  'back pain',
  'blurred vision',
  'memory loss',
  'numbness',
  'skin redness',
  'irregular heartbeat',
  'vomiting',
];

const Prognosis = () => {
  const navigate = useNavigate();
  const [selectedSymptoms, setSelectedSymptoms] = useState([]);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const toggleSymptom = (symptom) => {
    setSelectedSymptoms((current) =>
      current.includes(symptom) ? current.filter((item) => item !== symptom) : [...current, symptom]
    );
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setLoading(true);

    try {
      const { data } = await api.post('/prognosis', { symptoms: selectedSymptoms });
      setResult(data);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Failed to predict prognosis.');
      setResult(null);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="page-shell">
      <div className="page-card wide-card">
        <div className="page-header">
          <h1>Symptom Checker</h1>
          <p>Choose symptoms and get a suggested specialty before booking.</p>
        </div>

        {error && <p className="error-text">{error}</p>}

        <form onSubmit={handleSubmit} className="checkbox-grid">
          {SYMPTOMS.map((symptom) => (
            <label key={symptom} className="checkbox-item">
              <input
                type="checkbox"
                checked={selectedSymptoms.includes(symptom)}
                onChange={() => toggleSymptom(symptom)}
              />
              <span>{symptom}</span>
            </label>
          ))}

          <button type="submit" disabled={loading || selectedSymptoms.length === 0}>
            {loading ? 'Checking...' : 'Check Symptoms'}
          </button>
        </form>

        {result && (
          <div className="result-card">
            <p className="result-label">Predicted Condition</p>
            <h2>{result.predicted_condition}</h2>
            <p>
              <strong>Recommended Specialization:</strong> {result.recommended_specialization}
            </p>
            <p>
              <strong>Confidence:</strong> {Math.round((result.confidence || 0) * 100)}%
            </p>
            <button
              type="button"
              onClick={() =>
                navigate('/book', {
                  state: { specialization: result.recommended_specialization },
                })
              }
            >
              Book with this Doctor
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default Prognosis;
