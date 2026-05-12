import { Navigate } from 'react-router-dom';
import { useDoctorAuth } from '../context/DoctorAuthContext';

const DoctorProtectedRoute = ({ children }) => {
  const { token } = useDoctorAuth();

  if (!token) {
    return <Navigate to="/doctor/login" replace />;
  }

  return children;
};

export default DoctorProtectedRoute;
