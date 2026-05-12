const supabase = require('../supabaseClient');

const WEEKDAY_SHORT_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const getDoctors = async (req, res) => {
  try {
    const { specialization, name, date } = req.query;
    let query = supabase
      .from('doctors')
      .select('id, name, specialization, available_slots')
      .order('name', { ascending: true });

    if (specialization) {
      query = query.eq('specialization', specialization);
    }

    if (name) {
      query = query.ilike('name', `%${name}%`);
    }

    const { data, error } = await query;

    if (error) {
      return res.status(500).json({ error: 'Failed to fetch doctors' });
    }

    let doctors = data || [];
    if (date) {
      const selectedDate = new Date(`${date}T00:00:00`);
      if (Number.isNaN(selectedDate.getTime())) {
        return res.status(400).json({ error: 'Invalid date' });
      }

      const dayName = WEEKDAY_SHORT_NAMES[selectedDate.getDay()];
      doctors = doctors.filter((doctor) =>
        Array.isArray(doctor.available_slots) && doctor.available_slots.includes(dayName)
      );
    }

    return res.status(200).json(doctors);
  } catch (error) {
    return res.status(500).json({ error: 'Internal server error' });
  }
};

module.exports = {
  getDoctors,
};
