import axios from 'axios';

const api = axios.create({
  baseURL: 'http://localhost:5000/api',
});

api.interceptors.request.use(
  (config) => {
    const token =
      localStorage.getItem('bmt_admin_token') ||
      localStorage.getItem('bmt_doctor_token') ||
      localStorage.getItem('bmt_token');

    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }

    return config;
  },
  (error) => Promise.reject(error)
);

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      const authPages = ['/login', '/admin/login', '/doctor/login'];
      if (typeof window !== 'undefined' && authPages.includes(window.location.pathname)) {
        return Promise.reject(error);
      }

      const isAdmin = Boolean(localStorage.getItem('bmt_admin_token'));
      const isDoctor = Boolean(localStorage.getItem('bmt_doctor_token'));

      localStorage.removeItem('bmt_admin_token');
      localStorage.removeItem('bmt_admin_user');
      localStorage.removeItem('bmt_doctor_token');
      localStorage.removeItem('bmt_doctor_user');
      localStorage.removeItem('bmt_token');
      localStorage.removeItem('bmt_user');

      if (typeof window !== 'undefined') {
        const target = isAdmin ? '/admin/login' : isDoctor ? '/doctor/login' : '/login';
        if (window.location.pathname !== target) {
          window.location.href = target;
        }
      }
    }

    return Promise.reject(error);
  }
);

export default api;
