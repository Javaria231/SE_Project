import { Link, useNavigate } from 'react-router-dom';
import { useState } from 'react';
import api from '../../api/axios';
import { useDoctorAuth } from '../../context/DoctorAuthContext';

const DoctorLogin = () => {
  const navigate = useNavigate();
  const { doctorLogin } = useDoctorAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setLoading(true);

    try {
      const { data } = await api.post('/doctor/login', { email, password });
      doctorLogin(data.token, data.user);
      navigate('/doctor/dashboard', { replace: true });
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Doctor login failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="form-page">
      <div className="form-card">
        <h1>BookMyToken</h1>
        <h2>Doctor Login</h2>
        {error && <p className="error-text">{error}</p>}
        <form onSubmit={handleSubmit}>
          <label htmlFor="doctor-email">Email</label>
          <input id="doctor-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          <label htmlFor="doctor-password">Password</label>
          <input id="doctor-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          <button type="submit" disabled={loading}>{loading ? 'Signing in...' : 'Login'}</button>
        </form>
        <p className="helper-text"><Link to="/login">Patient login</Link></p>
      </div>
    </div>
  );
};

export default DoctorLogin;
