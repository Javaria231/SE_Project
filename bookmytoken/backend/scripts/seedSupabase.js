/**
 * Seed Supabase programmatically using SERVICE_ROLE key.
 * Usage: node backend/scripts/seedSupabase.js
 * Requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in env.
 */

const path = require('path');
const { createClient } = require('@supabase/supabase-js');

require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.log('Supabase env not configured. Skipping seeding. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to run.');
  process.exit(0);
}

const supabase = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

async function run() {
  try {
    console.log('Seeding doctors...');
    const adminPasswordHash = '$2b$10$iUd.W0zn6vA0KGN2awI5Lel24JjMMBvjNA7wuVEZDXJ4sEKMrZjum';
    const doctorPasswordHash = '$2b$10$XeNVAYU5crFbPFeUrE8M3enzYE3i5oUSCxZTTwA6j9oRF46I9cFp.';
    const doctors = [
      { name: 'Dr. Ahmed Raza', specialization: 'Cardiologist', available_slots: ['Mon','Wed','Fri'], email: 'ahmed@bmt.com', password: doctorPasswordHash },
      { name: 'Dr. Sara Khan', specialization: 'Dermatologist', available_slots: ['Tue','Thu'], email: 'sara@bmt.com', password: doctorPasswordHash },
      { name: 'Dr. Bilal Qureshi', specialization: 'General Physician', available_slots: ['Mon','Tue','Wed','Thu','Fri'], email: 'bilal@bmt.com', password: doctorPasswordHash },
      { name: 'Dr. Nadia Hussain', specialization: 'Neurologist', available_slots: ['Wed','Fri'], email: 'nadia@bmt.com', password: doctorPasswordHash },
      { name: 'Dr. Usman Malik', specialization: 'Orthopedic', available_slots: ['Mon','Thu','Sat'], email: 'usman@bmt.com', password: doctorPasswordHash },
    ];

    for (const d of doctors) {
      await supabase
        .from('doctors')
        .update({ email: d.email, password: d.password })
        .eq('name', d.name)
        .is('email', null);

      const { error } = await supabase.from('doctors').upsert(d, { onConflict: 'email' }).select();
      if (error) console.error('Doctor upsert error:', error.message || error);
      else console.log('Upserted doctor:', d.name);
    }

    console.log('Seeding admin...');
    const admin = { name: 'Admin', email: 'admin@bookmytoken.com', password: adminPasswordHash };
    const { error: ae } = await supabase.from('admins').upsert(admin, { onConflict: 'email' }).select();
    if (ae) console.error('Admin upsert error:', ae.message || ae);
    else console.log('Upserted admin');

    console.log('Seed complete.');
    process.exit(0);
  } catch (err) {
    console.error('Seeding failed:', err.message || err);
    process.exit(1);
  }
}

run();
