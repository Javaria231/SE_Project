import { createContext, useContext, useEffect, useMemo, useState } from 'react';

const DoctorAuthContext = createContext(null);

export const DoctorAuthProvider = ({ children }) => {
  const [doctor, setDoctor] = useState(null);
  const [token, setToken] = useState('');

  useEffect(() => {
    const savedToken = localStorage.getItem('bmt_doctor_token');
    const savedDoctor = localStorage.getItem('bmt_doctor_user');

    if (savedToken) {
      setToken(savedToken);
    }

    if (savedDoctor) {
      try {
        setDoctor(JSON.parse(savedDoctor));
      } catch (error) {
        localStorage.removeItem('bmt_doctor_user');
      }
    }
  }, []);

  const doctorLogin = (incomingToken, incomingDoctor) => {
    setToken(incomingToken);
    setDoctor(incomingDoctor);
    localStorage.setItem('bmt_doctor_token', incomingToken);
    localStorage.setItem('bmt_doctor_user', JSON.stringify(incomingDoctor));
  };

  const doctorLogout = () => {
    setToken('');
    setDoctor(null);
    localStorage.removeItem('bmt_doctor_token');
    localStorage.removeItem('bmt_doctor_user');
  };

  const value = useMemo(
    () => ({ doctor, token, doctorLogin, doctorLogout }),
    [doctor, token]
  );

  return <DoctorAuthContext.Provider value={value}>{children}</DoctorAuthContext.Provider>;
};

export const useDoctorAuth = () => {
  const context = useContext(DoctorAuthContext);
  if (!context) {
    throw new Error('useDoctorAuth must be used inside DoctorAuthProvider');
  }
  return context;
};
