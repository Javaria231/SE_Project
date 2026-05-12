const supabase = require('../supabaseClient');

const getNotifications = async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('notifications')
      .select('id, type, title, message, read, created_at')
      .eq('patient_id', req.user.id)
      .order('created_at', { ascending: false });

    if (error) {
      return res.status(500).json({ error: 'Failed to fetch notifications' });
    }

    return res.status(200).json(data || []);
  } catch (error) {
    return res.status(500).json({ error: 'Internal server error' });
  }
};

const markNotificationRead = async (req, res) => {
  try {
    const { id } = req.params;

    const { data, error } = await supabase
      .from('notifications')
      .update({ read: true })
      .eq('id', id)
      .eq('patient_id', req.user.id)
      .select('id, read')
      .maybeSingle();

    if (error) {
      return res.status(500).json({ error: 'Failed to update notification' });
    }

    if (!data) {
      return res.status(404).json({ error: 'Notification not found' });
    }

    return res.status(200).json(data);
  } catch (error) {
    return res.status(500).json({ error: 'Internal server error' });
  }
};

module.exports = {
  getNotifications,
  markNotificationRead,
};
