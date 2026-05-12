/*
  Automated smoke test for BookMyToken backend.
  Usage:
    node backend/scripts/smokeTest.js

  Requires a running backend on PORT (default 5000) and valid seeds/Supabase.
  It reads `API_BASE` from env or defaults to http://localhost:5000.
*/

const fetch = global.fetch || require('node-fetch');
const API_BASE = process.env.API_BASE || 'http://localhost:5000';

const adminCredentials = { email: 'admin@bookmytoken.com', password: 'Admin@123' };

async function postJson(url, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (e) { json = text; }
  return { status: res.status, body: json };
}

const findFirstAvailableSlot = async (doctorId, token) => {
  const today = new Date();
  for (let offset = 0; offset < 14; offset += 1) {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
    const dateString = date.toISOString().slice(0, 10);
    const availability = await getJson(
      `${API_BASE}/api/appointments/availability?doctor_id=${doctorId}&date=${dateString}`,
      token
    );

    if (availability.status !== 200) {
      continue;
    }

    const slot = (availability.body.slots || []).find((item) => item.status === 'available');
    if (slot) {
      return { date: dateString, time: slot.time, availability: availability.body };
    }
  }
  return null;
};

async function getJson(url, token) {
  const headers = {};
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(url, { headers });
  const text = await res.text();
  try { return { status: res.status, body: JSON.parse(text) }; } catch (e) { return { status: res.status, body: text }; }
}

async function run() {
  console.log('Smoke test starting against', API_BASE);

  const root = await getJson(API_BASE + '/');
  console.log('Root:', root.status, root.body);

  console.log('Attempting admin login...');
  const login = await postJson(API_BASE + '/api/admin/login', adminCredentials);
  console.log('Admin login status:', login.status);
  if (login.status !== 200) {
    console.log('Admin login failed — ensure Supabase is seeded and `backend/.env` is configured.');
  }

  const token = login.body && login.body.token;

  if (token) {
    console.log('Calling /api/prognosis...');
    const prog = await postJson(API_BASE + '/api/prognosis', { symptoms: ['fever', 'cough'] }, token);
    console.log('/api/prognosis', prog.status, prog.body);
  }

  console.log('Fetching doctors...');
  const doctors = await getJson(API_BASE + '/api/doctors');
  if (doctors.status !== 200 || !Array.isArray(doctors.body) || doctors.body.length === 0) {
    console.log('No doctors found. Ensure seed data exists.');
    return;
  }

  const doctor = doctors.body[0];
  console.log('Using doctor:', doctor.name, doctor.id);

  console.log('Fetching public queue for doctor...');
  const q = await getJson(`${API_BASE}/api/queue/${doctor.id}`);
  console.log(`/api/queue/${doctor.id}`, q.status, q.body);

  console.log('Registering patient...');
  const email = `smoke_${Date.now()}@bookmytoken.com`;
  const register = await postJson(API_BASE + '/api/auth/register', {
    name: 'Smoke Test',
    email,
    phone: '0000000000',
    password: 'Patient@123',
  });
  if (register.status !== 201) {
    console.log('Register failed:', register.status, register.body);
    return;
  }

  const patientToken = register.body.token;
  console.log('Searching for first available slot...');
  const available = await findFirstAvailableSlot(doctor.id, patientToken);
  if (!available) {
    console.log('No available slots to book.');
    return;
  }

  console.log('Booking appointment...');
  const booking = await postJson(
    API_BASE + '/api/appointments',
    { doctor_id: doctor.id, date: available.date, time: available.time },
    patientToken
  );
  console.log('Booking result:', booking.status, booking.body);

  console.log('Smoke test complete. If any step failed, ensure `backend/.env` and Supabase seeds are configured.');
}

run().catch((err) => { console.error('Smoke test error:', err.message || err); process.exit(1); });
