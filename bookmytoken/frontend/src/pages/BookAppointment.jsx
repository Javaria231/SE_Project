import { Link, useLocation } from 'react-router-dom';
import { useEffect, useMemo, useState } from 'react';
import api from '../api/axios';

const BookAppointment = () => {
  const location = useLocation();
  const specializationFilter = location.state?.specialization || '';

  const [doctors, setDoctors] = useState([]);
  const [specialization, setSpecialization] = useState(specializationFilter);
  const [doctorId, setDoctorId] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLoadingDoctors, setIsLoadingDoctors] = useState(true);
  const [isLoadingSlots, setIsLoadingSlots] = useState(false);
  const [slotAvailability, setSlotAvailability] = useState(null);
  const [confirmation, setConfirmation] = useState(null);
  const [filterNotice, setFilterNotice] = useState('');

  const today = useMemo(() => new Date().toISOString().split('T')[0], []);
  const specializationOptions = useMemo(() => {
    const options = new Set();
    doctors.forEach((doctor) => {
      if (doctor.specialization) {
        options.add(doctor.specialization);
      }
    });
    return Array.from(options).sort();
  }, [doctors]);

  const filteredDoctors = useMemo(() => {
    if (!specialization) {
      return doctors;
    }

    return doctors.filter((doctor) => doctor.specialization === specialization);
  }, [doctors, specialization]);

  const selectedDoctor = useMemo(
    () => filteredDoctors.find((doctor) => doctor.id === doctorId),
    [filteredDoctors, doctorId]
  );

  useEffect(() => {
    const fetchDoctors = async () => {
      try {
        const { data } = await api.get('/doctors');
        setDoctors(data);
        if (specializationFilter && !data.some((doctor) => doctor.specialization === specializationFilter)) {
          setSpecialization('');
          setFilterNotice(`No doctors match ${specializationFilter}. Showing all doctors instead.`);
        }
      } catch (requestError) {
        const message = requestError.response?.data?.error || 'Failed to load doctors list.';
        setError(message);
      } finally {
        setIsLoadingDoctors(false);
      }
    };

    fetchDoctors();
  }, [specializationFilter]);

  useEffect(() => {
    if (specializationFilter && doctors.length > 0 && !doctors.some((doctor) => doctor.specialization === specializationFilter)) {
      setSpecialization('');
      setFilterNotice(`No doctors match ${specializationFilter}. Showing all doctors instead.`);
      return;
    }

    setSpecialization(specializationFilter);
    setFilterNotice('');
  }, [specializationFilter, doctors]);

  useEffect(() => {
    if (specialization && filteredDoctors.length > 0 && !doctorId) {
      setDoctorId(filteredDoctors[0].id);
    }
    if (specialization && filteredDoctors.length === 0) {
      setDoctorId('');
    }
  }, [specialization, filteredDoctors, doctorId]);

  useEffect(() => {
    const fetchAvailability = async () => {
      if (!doctorId || !date) {
        setSlotAvailability(null);
        return;
      }

      setIsLoadingSlots(true);
      setError('');

      try {
        const { data } = await api.get('/appointments/availability', {
          params: {
            doctor_id: doctorId,
            date,
          },
        });

        setSlotAvailability(data);
      } catch (requestError) {
        const message = requestError.response?.data?.error || 'Failed to load slot availability.';
        setError(message);
        setSlotAvailability(null);
      } finally {
        setIsLoadingSlots(false);
      }
    };

    fetchAvailability();
  }, [doctorId, date]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');

    if (!doctorId || !date || !time) {
      setError('Please select doctor, date, and an available time slot');
      return;
    }

    setIsSubmitting(true);

    try {
      const { data } = await api.post('/appointments', {
        doctor_id: doctorId,
        date,
        time,
      });

      setConfirmation({
        doctorName: selectedDoctor?.name || data.doctor?.name || 'Doctor',
        specialization: selectedDoctor?.specialization || data.doctor?.specialization || '',
        date: data.date,
        time: data.time,
        tokenNumber: data.token_number,
        estimatedWait: data.estimated_wait_minutes ?? 0,
      });

      const { data: refreshedAvailability } = await api.get('/appointments/availability', {
        params: {
          doctor_id: doctorId,
          date,
        },
      });

      setSlotAvailability(refreshedAvailability);
      setTime('');
    } catch (requestError) {
      const message = requestError.response?.data?.error || 'Failed to book appointment.';
      setError(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="form-page">
      <div className="form-card wide-form-card">
        <h1>Book Appointment</h1>
        {specializationFilter && specialization === specializationFilter && (
          <p className="info-text">
            Showing doctors for <strong>{specializationFilter}</strong> based on your symptoms.{' '}
            <Link to="/book" replace state={null}>
              Show all doctors
            </Link>
          </p>
        )}
        {filterNotice && <p className="info-text">{filterNotice}</p>}

        {error && <p className="error-text">{error}</p>}
        {isLoadingDoctors && <p className="info-text">Loading doctors...</p>}

        {!isLoadingDoctors && filteredDoctors.length === 0 && specializationFilter && (
          <p className="error-text">No doctors found for {specializationFilter}.</p>
        )}

        {!isLoadingDoctors && (
          <form onSubmit={handleSubmit}>
            <label htmlFor="specialization">Filter by Specialization</label>
            <select
              id="specialization"
              value={specialization}
              onChange={(event) => {
                setSpecialization(event.target.value);
                setDoctorId('');
                setTime('');
                setConfirmation(null);
              }}
            >
              <option value="">All specializations</option>
              {specializationOptions.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>

            <label htmlFor="doctor">Select Doctor</label>
            <select
              id="doctor"
              value={doctorId}
              onChange={(event) => {
                setDoctorId(event.target.value);
                setTime('');
                setConfirmation(null);
              }}
              required
            >
              <option value="">Choose a doctor</option>
              {filteredDoctors.map((doctor) => (
                <option key={doctor.id} value={doctor.id}>
                  {doctor.name} - {doctor.specialization}
                </option>
              ))}
            </select>

            <label htmlFor="date">Date</label>
            <input
              id="date"
              type="date"
              min={today}
              value={date}
              onChange={(event) => {
                setDate(event.target.value);
                setTime('');
                setConfirmation(null);
              }}
              required
            />

            <label htmlFor="time">Time</label>
            <input
              id="time"
              type="time"
              step="900"
              value={time}
              onChange={(event) => setTime(event.target.value)}
              required
            />

            <div className="slot-section">
              <label>Available Slots</label>

              {selectedDoctor?.available_slots?.length > 0 && (
                <p className="info-text small-text">
                  Available days: {selectedDoctor.available_slots.join(', ')}
                </p>
              )}

              {!doctorId || !date ? <p className="info-text small-text">Select doctor and date to load slots.</p> : null}
              {doctorId && date && isLoadingSlots ? <p className="info-text small-text">Loading slots...</p> : null}

              {doctorId && date && !isLoadingSlots && slotAvailability && !slotAvailability.is_available_day ? (
                <p className="error-text small-text">Doctor is not available on the selected date.</p>
              ) : null}

              {doctorId && date && !isLoadingSlots && slotAvailability?.is_available_day ? (
                <>
                  <div className="slot-legend">
                    <span className="legend-item">
                      <span className="legend-chip slot-available" /> Available
                    </span>
                    <span className="legend-item">
                      <span className="legend-chip slot-booked" /> Booked
                    </span>
                  </div>

                  <div className="slot-grid">
                    {slotAvailability.slots.map((slot) => (
                      <button
                        key={slot.time}
                        type="button"
                        className={`slot-btn ${slot.status === 'booked' ? 'slot-booked' : 'slot-available'} ${time === slot.time ? 'slot-selected' : ''}`}
                        onClick={() => setTime(slot.time)}
                        disabled={slot.status !== 'available' || isSubmitting}
                      >
                        {slot.time}
                      </button>
                    ))}
                  </div>

                  {!slotAvailability.slots.some((slot) => slot.status === 'available') && (
                    <p className="info-text small-text">All slots are booked for this date.</p>
                  )}
                </>
              ) : null}

              {time && <p className="info-text small-text">Selected slot: {time}</p>}
            </div>

            <button type="submit" disabled={isSubmitting || !doctorId || !date || !time}>
              {isSubmitting ? 'Booking...' : 'Book Appointment'}
            </button>
          </form>
        )}

        {confirmation && (
          <div className="confirmation-box">
            <h2>Appointment Confirmed</h2>
            <p>
              Doctor: {confirmation.doctorName}
              {confirmation.specialization ? ` (${confirmation.specialization})` : ''}
            </p>
            <p>Date: {confirmation.date}</p>
            <p>Time: {confirmation.time ? confirmation.time.slice(0, 5) : '-'}</p>
            <p className="token-label">Your Token Number</p>
            <p className="token-number">{confirmation.tokenNumber}</p>
            <p className="token-label">Estimated Waiting Time</p>
            <p className="token-number">{confirmation.estimatedWait} minutes</p>
            <p className="info-text">A confirmation email has been sent to your registered email address.</p>
            <Link to="/queue" className="secondary-btn">
              View your place in queue
            </Link>
            <Link to="/dashboard" className="secondary-btn">
              Go to Dashboard
            </Link>
          </div>
        )}

        {!confirmation && (
          <p className="helper-text">
            Want to see existing bookings? <Link to="/dashboard">Go to Dashboard</Link>
          </p>
        )}
      </div>
    </div>
  );
};

export default BookAppointment;
