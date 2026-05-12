import { useEffect, useMemo, useState } from 'react';
import api from '../api/axios';

const today = new Date().toISOString().slice(0, 10);

const QueueStatus = () => {
  const [patientAppointments, setPatientAppointments] = useState([]);
  const [doctorId, setDoctorId] = useState('');
  const [date, setDate] = useState(today);
  const [queue, setQueue] = useState(null);
  const [queueAppointments, setQueueAppointments] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [loadingAppointments, setLoadingAppointments] = useState(true);

  const doctorOptions = useMemo(() => {
    const map = new Map();
    patientAppointments.forEach((appointment) => {
      if (!appointment.doctor_id) {
        return;
      }

      const existing = map.get(appointment.doctor_id) || {
        id: appointment.doctor_id,
        name: appointment.doctor?.name || 'Doctor',
        specialization: appointment.doctor?.specialization || '',
        dates: new Set(),
      };

      existing.dates.add(appointment.date);
      map.set(appointment.doctor_id, existing);
    });

    return Array.from(map.values());
  }, [patientAppointments]);

  const availableDoctors = useMemo(
    () => doctorOptions.filter((doctor) => doctor.dates.has(date)),
    [doctorOptions, date]
  );

  const selectedDoctor = useMemo(
    () => availableDoctors.find((doctor) => doctor.id === doctorId),
    [availableDoctors, doctorId]
  );

  useEffect(() => {
    const loadAppointments = async () => {
      try {
        const { data } = await api.get('/appointments');
        setPatientAppointments(data || []);
      } catch (requestError) {
        setError(requestError.response?.data?.error || 'Failed to load appointments.');
      } finally {
        setLoadingAppointments(false);
      }
    };

    loadAppointments();
  }, []);

  useEffect(() => {
    if (availableDoctors.length === 0) {
      setDoctorId('');
      setQueue(null);
      setQueueAppointments([]);
      return;
    }

    if (!availableDoctors.some((doctor) => doctor.id === doctorId)) {
      setDoctorId(availableDoctors[0].id);
    }
  }, [availableDoctors, doctorId]);

  useEffect(() => {
    const loadQueue = async () => {
      if (!doctorId || !date) {
        return;
      }

      setLoading(true);
      setError('');

      try {
        const { data } = await api.get(`/queue/${doctorId}`, { params: { date } });
        setQueue(data.queue);
        setQueueAppointments(data.appointments || []);
      } catch (requestError) {
        setError(requestError.response?.data?.error || 'Failed to load queue.');
        setQueue(null);
        setQueueAppointments([]);
      } finally {
        setLoading(false);
      }
    };

    loadQueue();
    const interval = setInterval(loadQueue, 30000);
    return () => clearInterval(interval);
  }, [doctorId, date]);

  return (
    <div className="page-shell">
      <div className="page-card wide-card">
        <div className="page-header">
          <h1>Queue Status Board</h1>
          <p>Live queue view with automatic refresh every 30 seconds.</p>
        </div>

        {error && <p className="error-text">{error}</p>}

        <div className="toolbar-grid">
          <div>
            <label htmlFor="queue-doctor">Doctor</label>
            <select id="queue-doctor" value={doctorId} onChange={(e) => setDoctorId(e.target.value)}>
              <option value="">Select doctor</option>
              {availableDoctors.map((doctor) => (
                <option key={doctor.id} value={doctor.id}>
                  {doctor.name} - {doctor.specialization}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="queue-date">Date</label>
            <input id="queue-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
        </div>

        {selectedDoctor && <p className="info-text">Showing queue for {selectedDoctor.name}.</p>}

        {!loadingAppointments && availableDoctors.length === 0 && (
          <p className="info-text">You do not have any appointments for the selected date.</p>
        )}

        {loading && <p className="info-text">Loading queue...</p>}

        {queue && (
          <div className="queue-summary">
            <span className={`status-pill ${queue.status === 'Running' ? 'status-running' : 'status-paused'}`}>
              {queue.status}
            </span>
            <div className="queue-active-token">
              {queue.active_token_number > 0 ? `Currently serving token #${queue.active_token_number}` : 'Queue not started yet'}
            </div>
          </div>
        )}

        {queueAppointments.length > 0 && (
          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th>Token #</th>
                  <th>Patient</th>
                  <th>Est. Wait</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {queueAppointments.map((appointment) => (
                  <tr key={`${appointment.source}-${appointment.id}`}>
                    <td>{appointment.token_number}</td>
                    <td>{appointment.patient_first_name}</td>
                    <td>{appointment.estimated_wait_minutes} min</td>
                    <td>
                      <span className={`status-pill status-${String(appointment.status || '').toLowerCase()}`}>
                        {appointment.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {!loading && queue && queue.status === 'Paused' && queue.active_token_number === 0 && (
          <p className="info-text">Queue not started yet.</p>
        )}

        {!loading && queue && queueAppointments.length === 0 && (
          <p className="info-text">No appointments found for this doctor and date.</p>
        )}
      </div>
    </div>
  );
};

export default QueueStatus;
