import React, { createContext, useContext, useEffect, useState } from 'react';
import api from '../utils/api';
import type { UserRole } from '../constants/userRoles';

export type { UserRole } from '../constants/userRoles';

export type User = {
  id: number;
  name: string;
  email: string;
  role: UserRole;
  canManageUsers?: boolean;
  canManageKpiWeights?: boolean;
  canViewManagerReports?: boolean;
  canAdjustSupplierBalance?: boolean;
};

type AuthContextType = {
  user: User | null;
  token: string | null;
  /** false до чтения сессии из localStorage (чтобы не редиректить при F5) */
  isAuthReady: boolean;
  canAccessBusinessExpenses: boolean;
  businessExpensesAccessReady: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => void;
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [expenseAccess, setExpenseAccess] = useState<{ userId: number; allowed: boolean } | null>(null);
  const userId = user?.id;
  const role = user?.role;

  useEffect(() => {
    if (!userId || role !== 'admin') return;
    const controller = new AbortController();
    const refreshAccess = () => {
      void api.get<{ data: { allowed: boolean } }>('/business-expenses/access', { signal: controller.signal })
        .then(({ data }) => { if (!controller.signal.aborted) setExpenseAccess({ userId, allowed: data.data.allowed }); })
        .catch(() => { if (!controller.signal.aborted) setExpenseAccess({ userId, allowed: false }); });
    };
    refreshAccess();
    window.addEventListener('focus', refreshAccess);
    return () => { controller.abort(); window.removeEventListener('focus', refreshAccess); };
  }, [userId, role]);

  useEffect(() => {
    try {
      const storedToken = localStorage.getItem('token');
      const storedUser = localStorage.getItem('user');
      if (storedToken) setToken(storedToken);
      if (storedUser) setUser(JSON.parse(storedUser));
    } catch {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
    } finally {
      setIsAuthReady(true);
    }
  }, []);

  const login = async (email: string, password: string) => {
    const res = await api.post('/auth/login', { email, password });
    const { user, token } = res.data.data;
    setUser(user);
    setToken(token);
    localStorage.setItem('user', JSON.stringify(user));
    localStorage.setItem('token', token);
  };

  const register = async (name: string, email: string, password: string) => {
    const res = await api.post('/auth/register', { name, email, password });
    const { user, token } = res.data.data;
    setUser(user);
    setToken(token);
    localStorage.setItem('user', JSON.stringify(user));
    localStorage.setItem('token', token);
  };

  const logout = () => {
    setExpenseAccess(null);
    setUser(null);
    setToken(null);
    localStorage.removeItem('user');
    localStorage.removeItem('token');
  };

  return (
    <AuthContext.Provider value={{
      user, token, isAuthReady,
      canAccessBusinessExpenses: role === 'admin' && expenseAccess?.userId === userId && expenseAccess?.allowed === true,
      businessExpensesAccessReady: role !== 'admin' || expenseAccess?.userId === userId,
      login, register, logout,
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
};

