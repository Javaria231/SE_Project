import { createContext, useContext, useEffect, useMemo, useState } from 'react';

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState('');

  useEffect(() => {
    const savedToken = localStorage.getItem('bmt_token');
    const savedUser = localStorage.getItem('bmt_user');

    if (savedToken) {
      setToken(savedToken);
    }

    if (savedUser) {
      try {
        setUser(JSON.parse(savedUser));
      } catch (error) {
        localStorage.removeItem('bmt_user');
      }
    }
  }, []);

  const login = (incomingToken, incomingUser) => {
    setToken(incomingToken);
    setUser(incomingUser);
    localStorage.setItem('bmt_token', incomingToken);
    localStorage.setItem('bmt_user', JSON.stringify(incomingUser));
  };

  const logout = () => {
    setToken('');
    setUser(null);
    localStorage.removeItem('bmt_token');
    localStorage.removeItem('bmt_user');
  };

  const value = useMemo(
    () => ({
      user,
      token,
      login,
      logout,
    }),
    [user, token]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error('useAuth must be used inside AuthProvider');
  }

  return context;
};
