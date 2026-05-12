const path = require('path');
const { createClient } = require('@supabase/supabase-js');

require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const supabaseUrl = process.env.SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !serviceKey) {
  console.log('Supabase env not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
const password = '$2b$10$XeNVAYU5crFbPFeUrE8M3enzYE3i5oUSCxZTTwA6j9oRF46I9cFp.';

const doctors = [
  { name: 'Dr. Ahmed Raza', specialization: 'Cardiologist', available_slots: ['Mon', 'Wed', 'Fri'], email: 'ahmed@bmt.com', password },
  { name: 'Dr. Sara Khan', specialization: 'Dermatologist', available_slots: ['Tue', 'Thu'], email: 'sara@bmt.com', password },
  { name: 'Dr. Bilal Qureshi', specialization: 'General Physician', available_slots: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], email: 'bilal@bmt.com', password },
  { name: 'Dr. Nadia Hussain', specialization: 'Neurologist', available_slots: ['Wed', 'Fri'], email: 'nadia@bmt.com', password },
  { name: 'Dr. Usman Malik', specialization: 'Orthopedic', available_slots: ['Mon', 'Thu', 'Sat'], email: 'usman@bmt.com', password },
];

const run = async () => {
  for (const doctor of doctors) {
    const { error } = await supabase.from('doctors').upsert(doctor, { onConflict: 'email' });
    if (error) {
      console.error(`Doctor seed failed for ${doctor.email}:`, error.message || error);
      process.exit(1);
    }
  }

  console.log('Doctors seeded. Password for all seeded doctors: Doctor@123');
};

run();
