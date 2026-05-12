import { Link, useNavigate } from 'react-router-dom';
import { useEffect, useMemo, useState } from 'react';
import api from '../api/axios';
import { useAuth } from '../context/AuthContext';

const Dashboard = () => {
  const navigate = useNavigate();
  const { user, logout } = useAuth();

  const [appointments, setAppointments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [queueSummary, setQueueSummary] = useState(null);
  const [cancelingId, setCancelingId] = useState('');
  const [notifications, setNotifications] = useState([]);
  const [notificationError, setNotificationError] = useState('');

  const today = new Date().toISOString().slice(0, 10);
  const todaysAppointments = useMemo(
    () => appointments.filter((appointment) => appointment.date === today),
    [appointments]
  );

  const loadAppointments = async () => {
    try {
      setError('');
      const { data } = await api.get('/appointments');
      setAppointments(data);
    } catch (requestError) {
      const message = requestError.response?.data?.error || 'Failed to load appointments.';
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  const loadNotifications = async () => {
    try {
      setNotificationError('');
      const { data } = await api.get('/notifications');
      setNotifications(data || []);
    } catch (requestError) {
      const message = requestError.response?.data?.error || 'Failed to load notifications.';
      setNotificationError(message);
    }
  };

  useEffect(() => {
    loadAppointments();
    loadNotifications();
  }, []);

  const unreadNotifications = useMemo(
    () => notifications.filter((note) => !note.read),
    [notifications]
  );

  const emergencyCancelledKeys = useMemo(() => {
    const keys = new Set();
    notifications.forEach((note) => {
      if (note.title !== 'Appointment Cancelled') {
        return;
      }
      const match = String(note.message || '').match(/on (\d{4}-\d{2}-\d{2}) at (\d{2}:\d{2})/);
      if (match) {
        keys.add(`${match[1]}|${match[2]}`);
      }
    });
    return keys;
  }, [notifications]);

  useEffect(() => {
    const loadQueueSummary = async () => {
      if (todaysAppointments.length === 0) {
        setQueueSummary(null);
        return;
      }

      const current = todaysAppointments[0];
      try {
        const { data } = await api.get(`/queue/${current.doctor_id}`, { params: { date: today } });
        const myEntry = data.appointments.find((entry) => entry.id === current.id);
        setQueueSummary({
          activeToken: data.queue?.active_token_number || 0,
          status: data.queue?.status || 'Paused',
          estimatedWait: myEntry?.estimated_wait_minutes ?? current.estimated_wait_minutes ?? 0,
          token: current.token_number,
          doctorName: current.doctor?.name || 'Doctor',
        });
      } catch (requestError) {
        setQueueSummary(null);
      }
    };

    loadQueueSummary();
    let intervalId = null;

    if (todaysAppointments.length > 0) {
      intervalId = setInterval(loadQueueSummary, 30000);
    }

    return () => {
      if (intervalId) {
        clearInterval(intervalId);
      }
    };
  }, [todaysAppointments]);

  const handleLogout = () => {
    logout();
    navigate('/login', { replace: true });
  };

  const canCancelAppointment = (appointment) => {
    if (!appointment || appointment.status !== 'Booked') {
      return false;
    }

    const timeValue = appointment.time ? appointment.time.slice(0, 5) : null;
    if (!appointment.date || !timeValue) {
      return false;
    }

    const appointmentTime = new Date(`${appointment.date}T${timeValue}:00`);
    return appointmentTime.getTime() - Date.now() >= 60 * 60 * 1000;
  };

  const handleCancelAppointment = async (appointment) => {
    if (!appointment) {
      return;
    }

    const confirmed = window.confirm('Cancel this appointment?');
    if (!confirmed) {
      return;
    }

    setCancelingId(appointment.id);
    setStatusMessage('');
    setError('');

    try {
      await api.patch(`/appointments/${appointment.id}/cancel`);
      setStatusMessage('Appointment cancelled successfully.');
      await loadAppointments();
      await loadNotifications();
    } catch (requestError) {
      const message = requestError.response?.data?.error || 'Failed to cancel appointment.';
      setError(message);
    } finally {
      setCancelingId('');
    }
  };

  const dismissNotification = async (id) => {
    try {
      await api.patch(`/notifications/${id}/read`);
      setNotifications((prev) => prev.map((note) => (note.id === id ? { ...note, read: true } : note)));
    } catch (requestError) {
      const message = requestError.response?.data?.error || 'Failed to dismiss notification.';
      setNotificationError(message);
    }
  };

  return (
    <div className="dashboard-page">
      <div className="dashboard-container">
        <div className="dashboard-header">
          <div>
            <h1>BookMyToken</h1>
            <p className="welcome-text">Welcome, {user?.name || 'Patient'}</p>
          </div>
          <div className="action-group">
            <Link to="/book" className="secondary-btn">
              Book Appointment
            </Link>
            <Link to="/prognosis" className="secondary-btn">
              Check Symptoms
            </Link>
            <Link to="/queue" className="secondary-btn">
              View Queue
            </Link>
            <button type="button" onClick={handleLogout} className="outline-btn">
              Logout
            </button>
          </div>
        </div>

        {queueSummary && todaysAppointments.length > 0 && (
          <div className="queue-summary patient-queue-summary">
            <div>
              <span className={`status-pill ${queueSummary.status === 'Running' ? 'status-running' : 'status-paused'}`}>
                {queueSummary.status}
              </span>
              <p className="info-text">Today's active token number for {queueSummary.doctorName}</p>
            </div>
            <div className="queue-active-token">{queueSummary.activeToken > 0 ? `Serving Token #${queueSummary.activeToken}` : 'Queue not started yet'}</div>
            <div className="queue-active-token small">
              Your estimated wait: <strong>{queueSummary.estimatedWait} minutes</strong>
            </div>
          </div>
        )}

        {notificationError && <p className="error-text">{notificationError}</p>}

        {unreadNotifications.length > 0 && (
          <div className="notification-list">
            {unreadNotifications.map((note) => (
              <div key={note.id} className={`notification-card ${note.type === 'error' ? 'notification-error' : ''}`}>
                <div>
                  <strong>{note.title}</strong>
                  <p>{note.message}</p>
                </div>
                <button type="button" className="secondary-btn" onClick={() => dismissNotification(note.id)}>
                  Dismiss
                </button>
              </div>
            ))}
          </div>
        )}

        {loading && <p className="info-text">Loading appointments...</p>}
        {error && <p className="error-text">{error}</p>}
        {statusMessage && <p className="info-text">{statusMessage}</p>}

        {!loading && !error && appointments.length === 0 && (
          <div className="empty-state">
            <p>No appointments yet.</p>
            <Link to="/book" className="secondary-btn">
              Book your first appointment
            </Link>
          </div>
        )}

        {!loading && !error && appointments.length > 0 && (
          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th>Doctor Name</th>
                  <th>Specialization</th>
                  <th>Date</th>
                  <th>Time</th>
                  <th>Token #</th>
                  <th>Est. Wait</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {appointments.map((appointment) => (
                  <tr key={appointment.id}>
                    <td>{appointment.doctor?.name || '-'}</td>
                    <td>{appointment.doctor?.specialization || '-'}</td>
                    <td>{appointment.date}</td>
                    <td>{appointment.time ? appointment.time.slice(0, 5) : '-'}</td>
                    <td>{appointment.token_number}</td>
                    <td>{appointment.estimated_wait_minutes ?? 0} min</td>
                    <td>
                      {appointment.status}
                      {appointment.status === 'Cancelled' && emergencyCancelledKeys.has(`${appointment.date}|${appointment.time?.slice(0, 5)}`) && (
                        <div className="error-text small-text">Cancelled due to emergency. Please rebook.</div>
                      )}
                    </td>
                    <td>
                      {canCancelAppointment(appointment) ? (
                        <button
                          type="button"
                          className="secondary-btn"
                          disabled={cancelingId === appointment.id}
                          onClick={() => handleCancelAppointment(appointment)}
                        >
                          Cancel
                        </button>
                      ) : (
                        '-'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default Dashboard;
