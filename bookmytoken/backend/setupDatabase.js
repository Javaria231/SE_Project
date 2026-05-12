require('dotenv').config();
const fs = require('fs');
const path = require('path');

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseServiceRoleKey) {
  console.error('❌ SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set.');
  process.exit(1);
}

// Extract project ref from URL
const projectRef = supabaseUrl.match(/https:\/\/([^.]+)\.supabase\.co/)?.[1];
if (!projectRef) {
  console.error('❌ Could not extract project reference from SUPABASE_URL');
  process.exit(1);
}

const schemaPath = path.join(__dirname, 'schema.sql');
if (!fs.existsSync(schemaPath)) {
  console.error('❌ schema.sql not found');
  process.exit(1);
}

const sqlContent = fs.readFileSync(schemaPath, 'utf-8');

(async () => {
  try {
    console.log('🔄 Attempting to execute SQL via Supabase...');
    console.log(`📍 Project: ${projectRef}`);
    console.log(`🔑 Using service role key (${supabaseServiceRoleKey.substring(0, 20)}...)`);
    console.log('');

    // Try using Supabase's REST API with a special endpoint
    const response = await fetch(`${supabaseUrl}/rest/v1/`, {
      method: 'OPTIONS',
      headers: {
        'Authorization': `Bearer ${supabaseServiceRoleKey}`,
        'apikey': supabaseServiceRoleKey
      }
    });

    if (!response.ok) {
      throw new Error(`Authentication failed: ${response.status}`);
    }

    console.log('✅ Authentication successful!');
    console.log('');
    console.log('⚠️  SQL execution requires direct database access.');
    console.log('');
    console.log('Please run the SQL manually using one of these methods:');
    console.log('');
    console.log('1️⃣  Via Supabase Dashboard (recommended):');
    console.log(`   • Go to: https://app.supabase.com/project/${projectRef}/sql/new`);
    console.log('   • Copy and paste the content of: backend/schema.sql');
    console.log('   • Click "Run"');
    console.log('');
    console.log('2️⃣  Via SQL Editor in Supabase Dashboard:');
    console.log(`   • Navigate to your project at https://app.supabase.com`);
    console.log('   • Go to SQL Editor');
    console.log('   • Click "New query"');
    console.log('   • Paste the SQL from backend/schema.sql');
    console.log('   • Execute');
    console.log('');
    console.log('📋 SQL content ready in: backend/schema.sql');
    console.log('');

    process.exit(0);
  } catch (error) {
    console.error('❌ Error:', error.message);
    console.log('');
    console.log('Unable to execute SQL automatically.');
    console.log('Please run the SQL manually in the Supabase dashboard.');
    process.exit(1);
  }
})();
