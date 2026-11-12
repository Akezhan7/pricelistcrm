import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import supplierPortalApi from '../services/supplierPortalApi';
import type { SupplierPortalAccount } from '../types/supplierPortal';

interface Session {
  account: SupplierPortalAccount | null; ready: boolean; error: string;
  loginWithLink: (key: string) => Promise<void>; logout: () => void; retry: () => void;
}
const Context = createContext<Session | null>(null);
export const SupplierPortalAuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [account, setAccount] = useState<SupplierPortalAccount | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const version = useRef(0);
  const logout = useCallback(() => {
    version.current++;
    localStorage.removeItem('supplierPortalToken'); setAccount(null); setError(''); setReady(true);
  }, []);
  const check = useCallback(async () => {
    const attempt = ++version.current;
    setError(''); setReady(false);
    if (!localStorage.getItem('supplierPortalToken')) { setAccount(null); setReady(true); return; }
    try {
      const checked = await supplierPortalApi.me();
      if (attempt === version.current) setAccount(checked);
    }
    catch (err) { if (attempt === version.current && localStorage.getItem('supplierPortalToken')) setError((err as Error).message); }
    finally { if (attempt === version.current) setReady(true); }
  }, []);
  useEffect(() => {
    // A direct access page starts its link login in the child mount effect first.
    if (version.current === 0) void check();
    window.addEventListener('supplier-portal-session-ended', logout);
    return () => window.removeEventListener('supplier-portal-session-ended', logout); }, [check, logout]);
  const loginWithLink = useCallback(async (key: string) => {
    const attempt = ++version.current;
    localStorage.removeItem('supplierPortalToken');
    setAccount(null); setError(''); setReady(false);
    try {
      const result = await supplierPortalApi.loginWithLink(key);
      if (attempt !== version.current) throw new Error('Вход отменён. Откройте ссылку ещё раз');
      localStorage.setItem('supplierPortalToken', result.token);
      setAccount(result.account);
    } finally { if (attempt === version.current) setReady(true); }
  }, []);
  return <Context.Provider value={{ account, ready, error, loginWithLink, logout, retry: () => { void check(); } }}>{children}</Context.Provider>;
};
export function useSupplierPortalAuth() {
  const context = useContext(Context);
  if (!context) throw new Error('SupplierPortalAuthProvider is required');
  return context;
}
