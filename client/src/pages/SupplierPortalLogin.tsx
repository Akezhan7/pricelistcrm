import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useSupplierPortalAuth } from '../context/SupplierPortalAuthContext';
import { Spinner } from '../components/ui';
import { SupplierPortalBrand } from '../components/SupplierPortalLayout';

export const SupplierPortalLogin: React.FC = () => {
  const auth = useSupplierPortalAuth();
  const location = useLocation();
  if (!auth.ready) return <div className="flex min-h-screen items-center justify-center bg-surface-page" role="status" aria-label="Проверка входа"><Spinner /></div>;
  const from = (location.state as { from?: string } | null)?.from;
  if (auth.account) return <Navigate to={from?.startsWith('/supplier/') && from !== '/supplier/login' ? from : '/supplier/orders'} replace />;
  return <main className="flex min-h-screen items-center justify-center bg-surface-page px-4 py-8">
    <div className="w-full max-w-sm">
      <div className="mb-6 flex justify-center"><SupplierPortalBrand /></div>
      <section className="rounded-card border border-border-subtle bg-brand-white p-6 sm:p-8">
        <h1 className="text-2xl font-semibold tracking-tight">Вход для поставщика</h1>
        <p className="mt-4 text-body leading-relaxed text-text-muted">Откройте кабинет по персональной ссылке из сообщения WhatsApp. Если ссылки нет, обратитесь к вашему закупщику.</p>
      </section>
    </div>
  </main>;
};
