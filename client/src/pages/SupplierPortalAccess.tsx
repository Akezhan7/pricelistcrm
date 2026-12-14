import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { SupplierPortalBrand } from '../components/SupplierPortalLayout';
import { Button, Spinner } from '../components/ui';
import { useSupplierPortalAuth } from '../context/SupplierPortalAuthContext';

function readLink() {
  const params = new URLSearchParams(window.location.hash.slice(1));
  return { key: params.get('key') || '', order: params.get('order') || '', priceRequest: params.get('priceRequest') || '' };
}

export const SupplierPortalAccess: React.FC = () => {
  const { loginWithLink } = useSupplierPortalAuth();
  const navigate = useNavigate();
  const [link, setLink] = useState(readLink);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const changed = () => setLink(readLink());
    window.addEventListener('hashchange', changed);
    return () => window.removeEventListener('hashchange', changed);
  }, []);

  useEffect(() => {
    let cancelled = false;
    window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
    setError(''); setBusy(true);
    if (!link.key) {
      setError('В ссылке отсутствует ключ доступа'); setBusy(false);
      return;
    }
    loginWithLink(link.key).then(() => {
      const orderId = Number(link.order);
      const priceId = Number(link.priceRequest);
      const target = /^\d+$/.test(link.priceRequest) && Number.isSafeInteger(priceId) && priceId > 0
        ? `/supplier/price-requests/${priceId}`
        : /^\d+$/.test(link.order) && Number.isSafeInteger(orderId) && orderId > 0
          ? `/supplier/orders/${orderId}` : '/supplier/orders';
      if (!cancelled) navigate(target, { replace: true });
    }).catch((err: Error) => { if (!cancelled) setError(err.message); })
      .finally(() => { if (!cancelled) setBusy(false); });
    return () => { cancelled = true; };
  }, [link.key, link.order, link.priceRequest, attempt, loginWithLink, navigate]);

  return <main className="flex min-h-screen items-center justify-center bg-surface-page px-4 py-8">
    <div className="w-full max-w-sm">
      <div className="mb-6 flex justify-center"><SupplierPortalBrand /></div>
      <section className="rounded-card border border-border-subtle bg-brand-white p-6 sm:p-8">
        {busy ? <div className="flex items-center gap-3 text-body" role="status"><Spinner />Открываем кабинет…</div> : <>
          <h1 className="text-section-title">Не удалось открыть кабинет</h1>
          <p role="alert" className="mt-3 text-body text-danger">{error}</p>
          <p className="mt-3 text-body leading-relaxed text-text-muted">Попросите закупщика прислать вашу персональную ссылку.</p>
          {link.key && <Button variant="outline" className="mt-5" fullWidth onClick={() => setAttempt((value) => value + 1)}>Повторить</Button>}
        </>}
      </section>
    </div>
  </main>;
};
