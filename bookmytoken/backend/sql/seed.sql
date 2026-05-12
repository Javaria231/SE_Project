-- Seed and schema for BookMyToken
-- Run this in Supabase SQL Editor in the order provided by README

CREATE TABLE IF NOT EXISTS patients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  phone TEXT,
  password TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS doctors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  specialization TEXT NOT NULL,
  available_slots JSONB,
  email TEXT UNIQUE,
  password TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- Ensure legacy schemas get the new columns
ALTER TABLE doctors ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE doctors ADD COLUMN IF NOT EXISTS password TEXT;

-- Remove duplicate doctors by name, then enforce unique names for seeding
DELETE FROM doctors a
USING doctors b
WHERE a.id > b.id AND a.name = b.name;

CREATE UNIQUE INDEX IF NOT EXISTS doctors_name_key ON doctors(name);

CREATE TABLE IF NOT EXISTS appointments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID REFERENCES patients(id) ON DELETE CASCADE,
  doctor_id UUID REFERENCES doctors(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  time TIME NOT NULL,
  status TEXT DEFAULT 'Booked' CHECK (status IN ('Booked','Cancelled','Completed')),
  token_number INTEGER NOT NULL,
  reminder_sent BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE appointments ADD COLUMN IF NOT EXISTS token_number INTEGER;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS reminder_sent BOOLEAN DEFAULT FALSE;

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

CREATE UNIQUE INDEX IF NOT EXISTS appointments_doctor_date_time_key
  ON appointments(doctor_id, date, time);

CREATE TABLE IF NOT EXISTS admins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);

DELETE FROM admins a
USING admins b
WHERE a.id > b.id AND a.email = b.email;

CREATE UNIQUE INDEX IF NOT EXISTS admins_email_key ON admins(email);

CREATE TABLE IF NOT EXISTS queues (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  doctor_id UUID REFERENCES doctors(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  active_token_number INTEGER DEFAULT 0,
  status TEXT DEFAULT 'Paused' CHECK (status IN ('Running', 'Paused')),
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(doctor_id, date)
);

ALTER TABLE queues ADD COLUMN IF NOT EXISTS active_token_number INTEGER;
ALTER TABLE queues ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'Paused';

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

ALTER TABLE walkin_appointments ADD COLUMN IF NOT EXISTS estimated_wait_minutes INTEGER;

DELETE FROM walkin_appointments a
USING walkin_appointments b
WHERE a.id > b.id
  AND a.doctor_id = b.doctor_id
  AND a.date = b.date
  AND a.time = b.time;

CREATE UNIQUE INDEX IF NOT EXISTS walkins_doctor_date_time_key
  ON walkin_appointments(doctor_id, date, time);

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID REFERENCES patients(id) ON DELETE CASCADE,
  appointment_id UUID REFERENCES appointments(id) ON DELETE SET NULL,
  type TEXT NOT NULL,
  message TEXT NOT NULL,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS notifications_patient_idx ON notifications(patient_id);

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

-- Seed doctors
INSERT INTO doctors (name, specialization, available_slots) VALUES
('Dr. Ahmed Raza', 'Cardiologist', '["Mon","Wed","Fri"]'),
('Dr. Sara Khan', 'Dermatologist', '["Tue","Thu"]'),
('Dr. Bilal Qureshi', 'General Physician', '["Mon","Tue","Wed","Thu","Fri"]'),
('Dr. Nadia Hussain', 'Neurologist', '["Wed","Fri"]'),
('Dr. Usman Malik', 'Orthopedic', '["Mon","Thu","Sat"]')
ON CONFLICT (name) DO NOTHING;

-- Seed admin (password hash for Admin@123)
INSERT INTO admins (name, email, password) VALUES
('Admin', 'admin@bookmytoken.com', '$2b$10$iUd.W0zn6vA0KGN2awI5Lel24JjMMBvjNA7wuVEZDXJ4sEKMrZjum')
ON CONFLICT (email) DO NOTHING;

-- Update seeded doctors with emails and hashed password (Doctor@123)
UPDATE doctors SET email = 'ahmed@bmt.com', password = '$2b$10$XeNVAYU5crFbPFeUrE8M3enzYE3i5oUSCxZTTwA6j9oRF46I9cFp.' WHERE name = 'Dr. Ahmed Raza';
UPDATE doctors SET email = 'sara@bmt.com', password = '$2b$10$XeNVAYU5crFbPFeUrE8M3enzYE3i5oUSCxZTTwA6j9oRF46I9cFp.' WHERE name = 'Dr. Sara Khan';
UPDATE doctors SET email = 'bilal@bmt.com', password = '$2b$10$XeNVAYU5crFbPFeUrE8M3enzYE3i5oUSCxZTTwA6j9oRF46I9cFp.' WHERE name = 'Dr. Bilal Qureshi';
UPDATE doctors SET email = 'nadia@bmt.com', password = '$2b$10$XeNVAYU5crFbPFeUrE8M3enzYE3i5oUSCxZTTwA6j9oRF46I9cFp.' WHERE name = 'Dr. Nadia Hussain';
UPDATE doctors SET email = 'usman@bmt.com', password = '$2b$10$XeNVAYU5crFbPFeUrE8M3enzYE3i5oUSCxZTTwA6j9oRF46I9cFp.' WHERE name = 'Dr. Usman Malik';

DELETE FROM doctors a
USING doctors b
WHERE a.id > b.id AND a.email IS NOT NULL AND a.email = b.email;

CREATE UNIQUE INDEX IF NOT EXISTS doctors_email_key ON doctors(email);
