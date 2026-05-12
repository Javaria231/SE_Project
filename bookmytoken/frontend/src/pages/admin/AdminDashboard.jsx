import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../../api/axios';
import { useAdminAuth } from '../../context/AdminAuthContext';

const blankWalkin = {
  patient_name: '',
  patient_phone: '',
  doctor_id: '',
  date: new Date().toISOString().slice(0, 10),
  time: '09:00',
};

const blankDoctor = {
  name: '',
  specialization: 'General Physician',
  available_slots: 'Mon,Tue,Wed,Thu,Fri',
  email: '',
  password: '',
};

const sections = ['Overview', 'Appointments', 'Queue', 'Patients', 'Doctors'];

const AdminDashboard = () => {
  const navigate = useNavigate();
  const { admin, adminLogout } = useAdminAuth();

  const [section, setSection] = useState('Overview');
  const [stats, setStats] = useState(null);
  const [appointments, setAppointments] = useState([]);
  const [patients, setPatients] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState({ doctorId: '', date: '', status: '' });

  const [queueDoctorId, setQueueDoctorId] = useState('');
  const [queueDate, setQueueDate] = useState(new Date().toISOString().slice(0, 10));
  const [queue, setQueue] = useState(null);
  const [queueAppointments, setQueueAppointments] = useState([]);
  const [queueBusyId, setQueueBusyId] = useState('');
  const [queueMessage, setQueueMessage] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [showCancelModal, setShowCancelModal] = useState(false);

  const [showWalkinModal, setShowWalkinModal] = useState(false);
  const [walkinForm, setWalkinForm] = useState(blankWalkin);
  const [walkinResult, setWalkinResult] = useState('');

  const [doctorForm, setDoctorForm] = useState(blankDoctor);
  const [doctorMessage, setDoctorMessage] = useState('');
  const [editingDoctorId, setEditingDoctorId] = useState('');
  const [editingDoctorForm, setEditingDoctorForm] = useState(blankDoctor);

  const [busyId, setBusyId] = useState('');

  const filteredAppointments = useMemo(() => {
    return appointments.filter((appointment) => {
      if (filters.doctorId && appointment.doctor_id !== filters.doctorId) {
        return false;
      }

      if (filters.date && appointment.date !== filters.date) {
        return false;
      }

      if (filters.status && appointment.status !== filters.status) {
        return false;
      }

      return true;
    });
  }, [appointments, filters]);

  const loadDashboard = async () => {
    try {
      setLoading(true);
      setError('');
      const [statsResponse, appointmentsResponse, patientsResponse, doctorsResponse] = await Promise.all([
        api.get('/admin/stats'),
        api.get('/admin/appointments'),
        api.get('/admin/patients'),
        api.get('/admin/doctors'),
      ]);

      setStats(statsResponse.data);
      setAppointments(appointmentsResponse.data || []);
      setPatients(patientsResponse.data || []);
      setDoctors(doctorsResponse.data || []);

      if (!queueDoctorId && doctorsResponse.data?.length > 0) {
        setQueueDoctorId(doctorsResponse.data[0].id);
      }
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Failed to load admin dashboard.');
    } finally {
      setLoading(false);
    }
  };

  const loadQueue = async () => {
    if (!queueDoctorId || !queueDate) {
      return;
    }

    try {
      const { data } = await api.get(`/admin/queue/${queueDoctorId}`, { params: { date: queueDate } });
      setQueue(data.queue);
      setQueueAppointments(data.appointments || []);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Failed to load queue.');
    }
  };

  useEffect(() => {
    loadDashboard();
  }, []);

  useEffect(() => {
    loadQueue();
    const timer = setInterval(loadQueue, 30000);
    return () => clearInterval(timer);
  }, [queueDoctorId, queueDate]);

  const handleLogout = () => {
    adminLogout();
    navigate('/admin/login', { replace: true });
  };

  const handleAppointmentStatusChange = async (appointment, status) => {
    setBusyId(appointment.id);
    try {
      if (appointment.source === 'Walk-in') {
        await api.patch(`/admin/walkin/${appointment.id}`, { status });
      } else {
        await api.patch(`/admin/appointments/${appointment.id}`, { status });
      }
      await loadDashboard();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Failed to update appointment.');
    } finally {
      setBusyId('');
    }
  };

  const handleQueueAction = async (path, body) => {
    try {
      setQueueMessage('');
      const { data } = await api[path.startsWith('patch') ? 'patch' : 'post'](path.replace(/^(patch|post):/, ''), body);
      if (data?.message) {
        setQueueMessage(data.message);
      }
      await loadQueue();
      await loadDashboard();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Queue update failed.');
    }
  };

  const handleStart = async () => {
    await handleQueueAction('post:/admin/queue/start', { doctor_id: queueDoctorId, date: queueDate });
  };

  const handlePause = async () => {
    await handleQueueAction('post:/admin/queue/pause', { doctor_id: queueDoctorId, date: queueDate });
  };

  const handleAdvance = async () => {
    await handleQueueAction('patch:/admin/queue/advance', { doctor_id: queueDoctorId, date: queueDate });
  };

  const handleComplete = async (appointment) => {
    setQueueBusyId(appointment.id);
    await handleQueueAction('patch:/admin/queue/complete', {
      doctor_id: queueDoctorId,
      date: queueDate,
      appointment_id: appointment.id,
    });
    setQueueBusyId('');
  };

  const handleNoShow = async (appointment) => {
    setQueueBusyId(appointment.id);
    await handleQueueAction('patch:/admin/queue/no-show', {
      doctor_id: queueDoctorId,
      date: queueDate,
      appointment_id: appointment.id,
    });
    setQueueBusyId('');
  };

  const handleCancelRemaining = async () => {
    await handleQueueAction('post:/admin/queue/cancel-remaining', {
      doctor_id: queueDoctorId,
      date: queueDate,
      reason: cancelReason.trim() || undefined,
    });
    setCancelReason('');
    setShowCancelModal(false);
  };

  const handleWalkinSubmit = async (event) => {
    event.preventDefault();
    setWalkinResult('');
    try {
      const { data } = await api.post('/admin/walkin', walkinForm);
      setWalkinResult(`Token #${data.token_number} assigned. Est. wait: ${data.estimated_wait_minutes} minutes.`);
      setWalkinForm(blankWalkin);
      await loadDashboard();
      await loadQueue();
    } catch (requestError) {
      setWalkinResult(requestError.response?.data?.error || 'Failed to register walk-in.');
    }
  };

  const handleDoctorSubmit = async (event) => {
    event.preventDefault();
    setDoctorMessage('');
    try {
      const payload = {
        ...doctorForm,
        available_slots: doctorForm.available_slots.split(',').map((slot) => slot.trim()).filter(Boolean),
      };
      await api.post('/admin/doctors', payload);
      setDoctorMessage('Doctor added successfully.');
      setDoctorForm(blankDoctor);
      await loadDashboard();
    } catch (requestError) {
      setDoctorMessage(requestError.response?.data?.error || 'Failed to add doctor.');
    }
  };

  const handleDoctorUpdate = async (doctorId) => {
    if (!doctorId) {
      return;
    }

    setDoctorMessage('');
    try {
      const payload = {
        ...editingDoctorForm,
        available_slots: editingDoctorForm.available_slots
          .split(',')
          .map((slot) => slot.trim())
          .filter(Boolean),
      };
      await api.patch(`/admin/doctors/${doctorId}`, payload);
      setDoctorMessage('Doctor updated successfully.');
      setEditingDoctorId('');
      setEditingDoctorForm(blankDoctor);
      await loadDashboard();
    } catch (requestError) {
      setDoctorMessage(requestError.response?.data?.error || 'Failed to update doctor.');
    }
  };

  const startDoctorEdit = (doctor) => {
    setEditingDoctorId(doctor.id);
    setEditingDoctorForm({
      name: doctor.name || '',
      specialization: doctor.specialization || 'General Physician',
      available_slots: Array.isArray(doctor.available_slots) ? doctor.available_slots.join(',') : '',
    });
    setDoctorMessage('');
  };

  const cancelDoctorEdit = () => {
    setEditingDoctorId('');
    setEditingDoctorForm(blankDoctor);
  };

  const handleDeleteDoctor = async (doctorId) => {
    try {
      await api.delete(`/admin/doctors/${doctorId}`);
      await loadDashboard();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Failed to delete doctor.');
    }
  };

  return (
    <div className="dashboard-page admin-dashboard">
      <aside className="sidebar">
        <h1>BookMyToken</h1>
        <p className="welcome-text">Admin: {admin?.name || 'Admin'}</p>
        <nav className="sidebar-nav">
          {sections.map((item) => (
            <button key={item} type="button" className={section === item ? 'sidebar-link active' : 'sidebar-link'} onClick={() => setSection(item)}>
              {item}
            </button>
          ))}
        </nav>
        <button type="button" className="outline-btn" onClick={handleLogout}>Logout</button>
      </aside>

      <main className="dashboard-main">
        {error && <p className="error-text">{error}</p>}
        {loading && <p className="info-text">Loading admin dashboard...</p>}

        {section === 'Overview' && stats && (
          <div className="stats-grid">
            <div className="stat-card"><span>Total Patients</span><strong>{stats.totalPatients}</strong></div>
            <div className="stat-card"><span>Total Appointments</span><strong>{stats.totalAppointments}</strong></div>
            <div className="stat-card"><span>Today's Appointments</span><strong>{stats.appointmentsToday}</strong></div>
            <div className="stat-card"><span>Booked</span><strong>{stats.byStatus.Booked}</strong></div>
            <div className="stat-card"><span>Cancelled</span><strong>{stats.byStatus.Cancelled}</strong></div>
            <div className="stat-card"><span>Completed</span><strong>{stats.byStatus.Completed}</strong></div>
            <div className="stat-card"><span>Total Doctors</span><strong>{stats.totalDoctors}</strong></div>
          </div>
        )}

        {section === 'Appointments' && (
          <>
            <div className="toolbar-grid">
              <div>
                <label>Doctor</label>
                <select value={filters.doctorId} onChange={(e) => setFilters({ ...filters, doctorId: e.target.value })}>
                  <option value="">All doctors</option>
                  {doctors.map((doctor) => <option key={doctor.id} value={doctor.id}>{doctor.name}</option>)}
                </select>
              </div>
              <div>
                <label>Date</label>
                <input type="date" value={filters.date} onChange={(e) => setFilters({ ...filters, date: e.target.value })} />
              </div>
              <div>
                <label>Status</label>
                <select value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })}>
                  <option value="">All statuses</option>
                  <option value="Booked">Booked</option>
                  <option value="Cancelled">Cancelled</option>
                  <option value="Completed">Completed</option>
                </select>
              </div>
            </div>

            <div className="table-wrapper">
              <table>
                <thead>
                  <tr>
                    <th>Source</th>
                    <th>Patient Name</th>
                    <th>Doctor</th>
                    <th>Specialization</th>
                    <th>Date</th>
                    <th>Time</th>
                    <th>Token #</th>
                    <th>Est. Wait</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredAppointments.map((appointment) => (
                    <tr key={`${appointment.source}-${appointment.id}`}>
                      <td>{appointment.source}</td>
                      <td>{appointment.patient_name || appointment.patient?.name || '-'}</td>
                      <td>{appointment.doctor_name || appointment.doctor?.name || '-'}</td>
                      <td>{appointment.specialization || appointment.doctor?.specialization || '-'}</td>
                      <td>{appointment.date}</td>
                      <td>{appointment.time?.slice(0, 5) || '-'}</td>
                      <td>{appointment.token_number}</td>
                      <td>{appointment.estimated_wait_minutes} min</td>
                      <td>
                        <select
                          value={appointment.status}
                          disabled={busyId === appointment.id}
                          onChange={(e) => handleAppointmentStatusChange(appointment, e.target.value)}
                        >
                          <option value="Booked">Booked</option>
                          <option value="Cancelled">Cancelled</option>
                          <option value="Completed">Completed</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {section === 'Queue' && (
          <>
            <div className="toolbar-grid">
              <div>
                <label>Doctor</label>
                <select value={queueDoctorId} onChange={(e) => setQueueDoctorId(e.target.value)}>
                  <option value="">Select doctor</option>
                  {doctors.map((doctor) => <option key={doctor.id} value={doctor.id}>{doctor.name} - {doctor.specialization}</option>)}
                </select>
              </div>
              <div>
                <label>Date</label>
                <input type="date" value={queueDate} onChange={(e) => setQueueDate(e.target.value)} />
              </div>
              <div className="queue-actions">
                <button type="button" onClick={handleStart}>Start Queue</button>
                <button type="button" className="secondary-btn" onClick={handlePause}>Pause Queue</button>
                <button type="button" className="secondary-btn" onClick={handleAdvance}>Advance Token</button>
                <button type="button" className="secondary-btn" onClick={() => setShowCancelModal(true)}>Cancel Remaining Queue</button>
              </div>
            </div>

            {queue && (
              <div className="queue-summary">
                <span className={`status-pill ${queue.status === 'Running' ? 'status-running' : 'status-paused'}`}>{queue.status}</span>
                <div className="queue-active-token">
                  Active Token Number: <strong>{queue.active_token_number}</strong>
                </div>
              </div>
            )}
            {queueMessage && <p className="info-text">{queueMessage}</p>}

            <div className="queue-topbar">
              <button type="button" className="secondary-btn" onClick={() => setShowWalkinModal(true)}>Add Walk-in Patient</button>
            </div>

            <div className="table-wrapper">
              <table>
                <thead>
                  <tr>
                    <th>Token #</th>
                    <th>Patient</th>
                    <th>Time</th>
                    <th>Est. Wait</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {queueAppointments.map((appointment) => (
                    <tr key={`${appointment.source}-${appointment.id}`}>
                      <td>{appointment.token_number}</td>
                      <td>{appointment.patient_name}</td>
                      <td>{appointment.time?.slice(0, 5) || '-'}</td>
                      <td>{appointment.estimated_wait_minutes} min</td>
                      <td><span className={`status-pill status-${String(appointment.status).toLowerCase()}`}>{appointment.status}</span></td>
                      <td>
                        {appointment.status === 'Booked' ? (
                          <>
                            <button
                              type="button"
                              className="secondary-btn"
                              disabled={queueBusyId === appointment.id}
                              onClick={() => handleComplete(appointment)}
                            >
                              Mark Completed
                            </button>
                            <button
                              type="button"
                              className="secondary-btn"
                              disabled={queueBusyId === appointment.id}
                              onClick={() => handleNoShow(appointment)}
                            >
                              Mark No-Show
                            </button>
                          </>
                        ) : (
                          '-'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {showCancelModal && (
              <div className="modal-backdrop" onClick={() => setShowCancelModal(false)}>
                <div className="modal-card" onClick={(e) => e.stopPropagation()}>
                  <h2>Cancel Remaining Queue</h2>
                  <p>Are you sure you want to cancel all remaining appointments for this doctor today? This action cannot be undone.</p>
                  <label htmlFor="cancel-reason">Reason (optional)</label>
                  <textarea
                    id="cancel-reason"
                    rows="3"
                    placeholder="Reason for cancelling remaining appointments"
                    value={cancelReason}
                    onChange={(e) => setCancelReason(e.target.value)}
                  />
                  <div className="modal-actions">
                    <button type="button" onClick={handleCancelRemaining}>Confirm Cancel</button>
                    <button type="button" className="secondary-btn" onClick={() => setShowCancelModal(false)}>Close</button>
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {section === 'Patients' && (
          <div className="table-wrapper">
            <table>
              <thead>
                <tr><th>Name</th><th>Email</th><th>Phone</th><th>Registered Date</th></tr>
              </thead>
              <tbody>
                {patients.map((patient) => (
                  <tr key={patient.id}>
                    <td>{patient.name}</td>
                    <td>{patient.email}</td>
                    <td>{patient.phone || '-'}</td>
                    <td>{patient.created_at?.slice(0, 10) || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {section === 'Doctors' && (
          <>
            <form className="inline-form" onSubmit={handleDoctorSubmit}>
              <input placeholder="Doctor name" value={doctorForm.name} onChange={(e) => setDoctorForm({ ...doctorForm, name: e.target.value })} required />
              <input type="email" placeholder="Doctor email" value={doctorForm.email} onChange={(e) => setDoctorForm({ ...doctorForm, email: e.target.value })} required />
              <input type="password" placeholder="Doctor password" value={doctorForm.password} onChange={(e) => setDoctorForm({ ...doctorForm, password: e.target.value })} required />
              <select value={doctorForm.specialization} onChange={(e) => setDoctorForm({ ...doctorForm, specialization: e.target.value })}>
                <option>Cardiologist</option>
                <option>Dermatologist</option>
                <option>General Physician</option>
                <option>Neurologist</option>
                <option>Orthopedic</option>
              </select>
              <input placeholder="Available days e.g. Mon,Wed,Fri" value={doctorForm.available_slots} onChange={(e) => setDoctorForm({ ...doctorForm, available_slots: e.target.value })} required />
              <button type="submit">Add Doctor</button>
            </form>
            {doctorMessage && <p className={doctorMessage.includes('successfully') ? 'info-text' : 'error-text'}>{doctorMessage}</p>}
            <div className="table-wrapper">
              <table>
                <thead>
                  <tr><th>Name</th><th>Specialization</th><th>Available Days</th><th>Edit</th><th>Delete</th></tr>
                </thead>
                <tbody>
                  {doctors.map((doctor) => (
                    <tr key={doctor.id}>
                      {editingDoctorId === doctor.id ? (
                        <>
                          <td>
                            <input
                              value={editingDoctorForm.name}
                              onChange={(e) => setEditingDoctorForm({ ...editingDoctorForm, name: e.target.value })}
                              required
                            />
                          </td>
                          <td>
                            <select
                              value={editingDoctorForm.specialization}
                              onChange={(e) => setEditingDoctorForm({ ...editingDoctorForm, specialization: e.target.value })}
                            >
                              <option>Cardiologist</option>
                              <option>Dermatologist</option>
                              <option>General Physician</option>
                              <option>Neurologist</option>
                              <option>Orthopedic</option>
                            </select>
                          </td>
                          <td>
                            <input
                              value={editingDoctorForm.available_slots}
                              onChange={(e) => setEditingDoctorForm({ ...editingDoctorForm, available_slots: e.target.value })}
                              required
                            />
                          </td>
                          <td>
                            <button type="button" onClick={() => handleDoctorUpdate(doctor.id)}>Save</button>
                            <button type="button" className="secondary-btn" onClick={cancelDoctorEdit}>Cancel</button>
                          </td>
                          <td>-</td>
                        </>
                      ) : (
                        <>
                          <td>{doctor.name}</td>
                          <td>{doctor.specialization}</td>
                          <td>{Array.isArray(doctor.available_slots) ? doctor.available_slots.join(', ') : '-'}</td>
                          <td>
                            <button type="button" className="secondary-btn" onClick={() => startDoctorEdit(doctor)}>Edit</button>
                          </td>
                          <td>
                            <button type="button" className="secondary-btn" onClick={() => handleDeleteDoctor(doctor.id)}>Delete</button>
                          </td>
                        </>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {showWalkinModal && (
          <div className="modal-backdrop" onClick={() => setShowWalkinModal(false)}>
            <div className="modal-card" onClick={(e) => e.stopPropagation()}>
              <h2>Add Walk-in Patient</h2>
              <form onSubmit={handleWalkinSubmit}>
                <input placeholder="Patient name" value={walkinForm.patient_name} onChange={(e) => setWalkinForm({ ...walkinForm, patient_name: e.target.value })} required />
                <input placeholder="Patient phone" value={walkinForm.patient_phone} onChange={(e) => setWalkinForm({ ...walkinForm, patient_phone: e.target.value })} />
                <select value={walkinForm.doctor_id} onChange={(e) => setWalkinForm({ ...walkinForm, doctor_id: e.target.value })} required>
                  <option value="">Select doctor</option>
                  {doctors.map((doctor) => <option key={doctor.id} value={doctor.id}>{doctor.name}</option>)}
                </select>
                <input type="date" value={walkinForm.date} onChange={(e) => setWalkinForm({ ...walkinForm, date: e.target.value })} required />
                <input
                  type="time"
                  step="900"
                  value={walkinForm.time}
                  onChange={(e) => setWalkinForm({ ...walkinForm, time: e.target.value })}
                  required
                />
                <button type="submit">Save Walk-in</button>
              </form>
              {walkinResult && <p className="info-text">{walkinResult}</p>}
              <button type="button" className="outline-btn" onClick={() => setShowWalkinModal(false)}>Close</button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};

export default AdminDashboard;
