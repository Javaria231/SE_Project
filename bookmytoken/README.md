# BookMyToken

BookMyToken is a hospital appointment booking system with patient booking, token assignment, time-based waiting estimates, prognosis-based doctor filtering, admin queue management, doctor dashboard, walk-in appointments, and SMTP notifications.

## Tech Stack

- Frontend: React (Vite), React Router v6, Axios, plain CSS
- Backend: Node.js, Express.js
- Database: Supabase PostgreSQL via `@supabase/supabase-js`
- Auth: JWT + bcrypt
- Notifications: Nodemailer + node-cron

## Environment

Create `backend/.env` from `backend/.env.example`.

```env
SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=
SUPABASE_DB_PASSWORD=
SUPABASE_DB_CONNECTION_STRING=
JWT_SECRET=
PORT=5000
SMTP_HOST=
SMTP_PORT=
SMTP_USER=
SMTP_PASS=
SMTP_FROM=
PROGNOSIS_API_URL=
PROGNOSIS_API_KEY=
```

SMTP works with Gmail App Passwords or Mailtrap for development. The reminder job runs every minute, so the backend must stay awake for reminder emails to send.

## Install And Run

```bash
cd backend
npm install
npm run dev
```

```bash
cd frontend
npm install
npm run dev
```

Backend: `http://localhost:5000`
Frontend: `http://localhost:5173`

## Supabase SQL Order

Run this order in Supabase, or run the complete script in `backend/sql/seed.sql`.

```sql
ALTER TABLE doctors ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE doctors ADD COLUMN IF NOT EXISTS password TEXT;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS reminder_sent BOOLEAN DEFAULT false;

DELETE FROM appointments a
USING appointments b
WHERE a.id > b.id
  AND a.doctor_id = b.doctor_id
  AND a.date = b.date
  AND a.time = b.time;

DO $$
BEGIN
  ALTER TABLE appointments
    ADD CONSTRAINT unique_doctor_date_time UNIQUE (doctor_id, date, time);
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS admins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS queues (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  doctor_id UUID REFERENCES doctors(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  active_token_number INTEGER DEFAULT 0,
  status TEXT DEFAULT 'Paused' CHECK (status IN ('Running', 'Paused')),
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(doctor_id, date)
);

CREATE TABLE IF NOT EXISTS walkin_appointments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_name TEXT NOT NULL,
  patient_phone TEXT,
  doctor_id UUID REFERENCES doctors(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  time TIME NOT NULL,
  status TEXT DEFAULT 'Booked' CHECK (status IN ('Booked','Cancelled','Completed')),
  token_number INTEGER NOT NULL,
  estimated_wait_minutes INTEGER,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  doctor_id UUID REFERENCES doctors(id) ON DELETE SET NULL,
  date DATE NOT NULL,
  total_appointments INTEGER DEFAULT 0,
  completed INTEGER DEFAULT 0,
  cancelled INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(doctor_id, date)
);
```

Then run:

```bash
cd backend
npm run seed:admin
npm run seed:doctors
```

## Default Credentials

- Admin: `admin@bookmytoken.com` / `Admin@123`
- Doctors: `ahmed@bmt.com`, `sara@bmt.com`, `bilal@bmt.com`, `nadia@bmt.com`, `usman@bmt.com` / `Doctor@123`

## Frontend Routes

- Patient: `/login`, `/register`, `/dashboard`, `/book`, `/prognosis`, `/queue`
- Admin: `/admin/login`, `/admin/dashboard`
- Doctor: `/doctor/login`, `/doctor/dashboard`

## Backend API Summary

- `GET /api/doctors?specialization=&name=&date=`
- `GET /api/appointments/availability`
- `POST /api/appointments`
- `GET /api/appointments`
- `PATCH /api/appointments/:id/cancel`
- `POST /api/prognosis`
- `GET /api/queue/:doctor_id`
- `POST /api/admin/login`
- `GET /api/admin/stats`
- `GET /api/admin/appointments`
- `PATCH /api/admin/appointments/:id`
- `GET /api/admin/doctors`
- `POST /api/admin/doctors`
- `PATCH /api/admin/doctors/:id`
- `DELETE /api/admin/doctors/:id`
- `GET /api/admin/queue/:doctor_id`
- `POST /api/admin/queue/start`
- `POST /api/admin/queue/pause`
- `PATCH /api/admin/queue/advance`
- `PATCH /api/admin/queue/skip`
- `PATCH /api/admin/queue/complete`
- `PATCH /api/admin/queue/no-show`
- `POST /api/admin/walkin`
- `PATCH /api/admin/walkin/:id`
- `POST /api/doctor/login`
- `GET /api/doctor/appointments`
- `GET /api/doctor/patient/:patient_id/history`
- `GET /api/doctor/stats`
- `PATCH /api/doctor/appointments/:id`

## Prognosis Test

```bash
curl -X POST http://localhost:5000/api/prognosis \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{"symptoms":["fever","cough","fatigue"]}'
```
