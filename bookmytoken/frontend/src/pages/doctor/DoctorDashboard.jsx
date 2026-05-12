import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../../api/axios';
import { useDoctorAuth } from '../../context/DoctorAuthContext';

const DoctorDashboard = () => {
  const navigate = useNavigate();
  const { doctor, doctorLogout } = useDoctorAuth();
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [stats, setStats] = useState(null);
  const [appointments, setAppointments] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [queueSummary, setQueueSummary] = useState(null);
  const [patientHistory, setPatientHistory] = useState([]);
  const [historyPatient, setHistoryPatient] = useState(null);
  const [busyId, setBusyId] = useState('');

  const loadData = async () => {
    try {
      setLoading(true);
      setError('');
      const [statsResponse, appointmentsResponse] = await Promise.all([
        api.get('/doctor/stats'),
        api.get('/doctor/appointments', { params: { date } }),
      ]);
      setStats(statsResponse.data);
      setAppointments(appointmentsResponse.data?.appointments || []);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Failed to load doctor dashboard.');
    } finally {
      setLoading(false);
    }
  };

  const loadQueueStatus = async () => {
    if (!doctor?.id) {
      return;
    }

    try {
      const { data } = await api.get(`/queue/${doctor.id}`, { params: { date } });
      setQueueSummary({
        status: data.queue?.status || 'Paused',
        activeToken: data.queue?.active_token_number || 0,
      });
    } catch (requestError) {
      setQueueSummary(null);
    }
  };

  useEffect(() => {
    if (!doctor?.id) {
      return;
    }

    loadData();
    loadQueueStatus();
  }, [date, doctor?.id]);

  const openHistory = async (patient) => {
    if (!patient?.id) {
      return;
    }

    setHistoryPatient(patient);
    try {
      const { data } = await api.get(`/doctor/patient/${patient.id}/history`);
      setPatientHistory(data || []);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Failed to load patient history.');
    }
  };

  const handleStatusChange = async (appointment, status) => {
    if (!appointment || appointment.source === 'Walk-in' || status === appointment.status) {
      return;
    }

    setBusyId(appointment.id);
    setError('');
    try {
      await api.patch(`/doctor/appointments/${appointment.id}`, { status });
      await loadData();
      await loadQueueStatus();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Failed to update appointment status.');
    } finally {
      setBusyId('');
    }
  };

  const handleLogout = () => {
    doctorLogout();
    navigate('/doctor/login', { replace: true });
  };


  return (
    <div className="dashboard-page doctor-dashboard">
      <div className="dashboard-container">
        <div className="dashboard-header">
          <div>
            <h1>BookMyToken</h1>
            <p className="welcome-text">
              Welcome, Dr. {doctor?.name || 'Doctor'} - {doctor?.specialization || ''}
            </p>
          </div>
          <button type="button" className="outline-btn" onClick={handleLogout}>Logout</button>
        </div>

        {error && <p className="error-text">{error}</p>}
        {loading && <p className="info-text">Loading dashboard...</p>}

        {stats && (
          <div className="stats-grid">
            <div className="stat-card"><span>Today's Appointments</span><strong>{stats.todayCount}</strong></div>
            <div className="stat-card"><span>Total Completed</span><strong>{stats.totalCompleted}</strong></div>
            <div className="stat-card"><span>Total Cancelled</span><strong>{stats.totalCancelled}</strong></div>
          </div>
        )}

        {queueSummary && (
          <div className="queue-summary patient-queue-summary">
            <div>
              <span className={`status-pill ${queueSummary.status === 'Running' ? 'status-running' : 'status-paused'}`}>
                {queueSummary.status}
              </span>
              <p className="info-text">Queue status for selected date</p>
            </div>
            <div className="queue-active-token">
              {queueSummary.activeToken > 0 ? `Currently serving token #${queueSummary.activeToken}` : 'Queue not started yet'}
            </div>
          </div>
        )}

        <div className="toolbar-grid">
          <div>
            <label>Date</label>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
        </div>

        <div className="table-wrapper">
          <table>
            <thead>
              <tr>
                <th>Token #</th>
                <th>Patient Name</th>
                <th>Patient Phone</th>
                <th>Time</th>
                <th>Est. Wait</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {appointments.map((appointment) => (
                <tr key={appointment.id}>
                  <td>{appointment.token_number}</td>
                  <td>
                    {appointment.patient?.id ? (
                      <button type="button" className="link-button" onClick={() => openHistory(appointment.patient)}>
                        {appointment.patient?.name || '-'}
                      </button>
                    ) : (
                      appointment.patient_name || '-'
                    )}
                  </td>
                  <td>{appointment.patient?.phone || appointment.patient_phone || '-'}</td>
                  <td>{appointment.time?.slice(0, 5) || '-'}</td>
                  <td>{appointment.estimated_wait_minutes} min</td>
                  <td>
                    {appointment.source === 'Walk-in' ? (
                      appointment.status
                    ) : (
                      <select
                        value={appointment.status}
                        disabled={busyId === appointment.id}
                        onChange={(e) => handleStatusChange(appointment, e.target.value)}
                      >
                        <option value="Booked">Booked</option>
                        <option value="Completed">Completed</option>
                        <option value="Cancelled">Cancelled</option>
                      </select>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {historyPatient && (
        <div className="modal-backdrop" onClick={() => setHistoryPatient(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h2>{historyPatient.name}'s History</h2>
            <div className="table-wrapper">
              <table>
                <thead>
                  <tr><th>Doctor</th><th>Date</th><th>Status</th></tr>
                </thead>
                <tbody>
                  {patientHistory.map((item) => (
                    <tr key={item.id}>
                      <td>{item.doctor?.name || '-'}</td>
                      <td>{item.date}</td>
                      <td>{item.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button type="button" className="outline-btn" onClick={() => setHistoryPatient(null)}>Close</button>
          </div>
        </div>
      )}
    </div>
  );
};

export default DoctorDashboard;
