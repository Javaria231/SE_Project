import { createContext, useContext, useEffect, useMemo, useState } from 'react';

const AdminAuthContext = createContext(null);

export const AdminAuthProvider = ({ children }) => {
  const [admin, setAdmin] = useState(null);
  const [token, setToken] = useState('');

  useEffect(() => {
    const savedToken = localStorage.getItem('bmt_admin_token');
    const savedAdmin = localStorage.getItem('bmt_admin_user');

    if (savedToken) {
      setToken(savedToken);
    }

    if (savedAdmin) {
      try {
        setAdmin(JSON.parse(savedAdmin));
      } catch (error) {
        localStorage.removeItem('bmt_admin_user');
      }
    }
  }, []);

  const adminLogin = (incomingToken, incomingAdmin) => {
    setToken(incomingToken);
    setAdmin(incomingAdmin);
    localStorage.setItem('bmt_admin_token', incomingToken);
    localStorage.setItem('bmt_admin_user', JSON.stringify(incomingAdmin));
  };

  const adminLogout = () => {
    setToken('');
    setAdmin(null);
    localStorage.removeItem('bmt_admin_token');
    localStorage.removeItem('bmt_admin_user');
  };

  const value = useMemo(
    () => ({ admin, token, adminLogin, adminLogout }),
    [admin, token]
  );

  return <AdminAuthContext.Provider value={value}>{children}</AdminAuthContext.Provider>;
};

export const useAdminAuth = () => {
  const context = useContext(AdminAuthContext);
  if (!context) {
    throw new Error('useAdminAuth must be used inside AdminAuthProvider');
  }
  return context;
};
