import { Navigate, Route, Routes } from 'react-router-dom';
import AdminProtectedRoute from './components/AdminProtectedRoute';
import DoctorProtectedRoute from './components/DoctorProtectedRoute';
import ProtectedRoute from './components/ProtectedRoute';
import { useAdminAuth } from './context/AdminAuthContext';
import { useDoctorAuth } from './context/DoctorAuthContext';
import { useAuth } from './context/AuthContext';
import BookAppointment from './pages/BookAppointment';
import Dashboard from './pages/Dashboard';
import LoginPage from './pages/LoginPage';
import RegisterPage from './pages/RegisterPage';
import Prognosis from './pages/Prognosis';
import QueueStatus from './pages/QueueStatus';
import AdminLogin from './pages/admin/AdminLogin';
import AdminDashboard from './pages/admin/AdminDashboard';
import DoctorLogin from './pages/doctor/DoctorLogin';
import DoctorDashboard from './pages/doctor/DoctorDashboard';

const LoginRoute = () => {
  const { token } = useAuth();

  if (token) {
    return <Navigate to="/dashboard" replace />;
  }

  return <LoginPage />;
};

const AdminLoginRoute = () => {
  const { token } = useAdminAuth();

  if (token) {
    return <Navigate to="/admin/dashboard" replace />;
  }

  return <AdminLogin />;
};

const DoctorLoginRoute = () => {
  const { token } = useDoctorAuth();

  if (token) {
    return <Navigate to="/doctor/dashboard" replace />;
  }

  return <DoctorLogin />;
};

const App = () => {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/dashboard" replace />} />
      <Route path="/login" element={<LoginRoute />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/admin/login" element={<AdminLoginRoute />} />
      <Route path="/doctor/login" element={<DoctorLoginRoute />} />
      <Route path="/queue" element={<QueueStatus />} />
      <Route path="/prognosis" element={<ProtectedRoute><Prognosis /></ProtectedRoute>} />
      <Route
        path="/dashboard"
        element={
          <ProtectedRoute>
            <Dashboard />
          </ProtectedRoute>
        }
      />
      <Route
        path="/book"
        element={
          <ProtectedRoute>
            <BookAppointment />
          </ProtectedRoute>
        }
      />
      <Route
        path="/admin/dashboard"
        element={
          <AdminProtectedRoute>
            <AdminDashboard />
          </AdminProtectedRoute>
        }
      />
      <Route
        path="/doctor/dashboard"
        element={
          <DoctorProtectedRoute>
            <DoctorDashboard />
          </DoctorProtectedRoute>
        }
      />
    </Routes>
  );
};

export default App;
