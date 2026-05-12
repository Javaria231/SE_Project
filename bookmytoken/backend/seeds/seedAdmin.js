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

const run = async () => {
  const admins = [
    {
      name: 'Admin',
      email: 'admin@bookmytoken.com',
      password: '$2b$10$iUd.W0zn6vA0KGN2awI5Lel24JjMMBvjNA7wuVEZDXJ4sEKMrZjum',
    },
    {
      name: 'Admin Two',
      email: 'admin2@bookmytoken.com',
      password: '$2b$10$iUd.W0zn6vA0KGN2awI5Lel24JjMMBvjNA7wuVEZDXJ4sEKMrZjum',
    },
    {
      name: 'Admin Three',
      email: 'admin3@bookmytoken.com',
      password: '$2b$10$iUd.W0zn6vA0KGN2awI5Lel24JjMMBvjNA7wuVEZDXJ4sEKMrZjum',
    },
  ];

  const { error } = await supabase.from('admins').upsert(admins, { onConflict: 'email' });
  if (error) {
    console.error('Admin seed failed:', error.message || error);
    process.exit(1);
  }

  console.log('Admins seeded: admin@bookmytoken.com, admin2@bookmytoken.com, admin3@bookmytoken.com / Admin@123');
};

run();
