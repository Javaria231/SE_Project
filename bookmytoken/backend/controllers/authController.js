const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const supabase = require('../supabaseClient');

const buildToken = (user) =>
  jwt.sign(
    {
      id: user.id,
      email: user.email,
      role: 'patient',
    },
    process.env.JWT_SECRET,
    { expiresIn: '7d' }
  );

const register = async (req, res) => {
  try {
    const { name, email, phone, password } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({ error: 'name, email, and password are required' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const { data, error } = await supabase
      .from('patients')
      .insert([
        {
          name: name.trim(),
          email: email.trim().toLowerCase(),
          phone: phone || null,
          password: hashedPassword,
        },
      ])
      .select('id, name, email')
      .single();

    if (error) {
      if (error.code === '23505' || `${error.message}`.toLowerCase().includes('duplicate')) {
        return res.status(400).json({ error: 'Email already in use' });
      }

      return res.status(500).json({ error: 'Failed to register user' });
    }

    const token = buildToken(data);

    return res.status(201).json({ token, user: data });
  } catch (error) {
    return res.status(500).json({ error: 'Internal server error' });
  }
};

const login = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'email and password are required' });
    }

    const { data: patient, error } = await supabase
      .from('patients')
      .select('id, name, email, password')
      .eq('email', email.trim().toLowerCase())
      .maybeSingle();

    if (error) {
      return res.status(500).json({ error: 'Failed to login' });
    }

    if (!patient) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const passwordMatches = await bcrypt.compare(password, patient.password);

    if (!passwordMatches) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const user = {
      id: patient.id,
      name: patient.name,
      email: patient.email,
    };

    const token = buildToken(user);

    return res.status(200).json({ token, user });
  } catch (error) {
    return res.status(500).json({ error: 'Internal server error' });
  }
};

module.exports = {
  register,
  login,
};
