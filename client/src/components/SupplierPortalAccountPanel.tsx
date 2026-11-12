import React, { useCallback, useEffect, useState } from 'react';
import { Copy, ExternalLink } from 'lucide-react';
import { Button, Spinner } from './ui';
import { supplierPortalAccountsApi } from '../services/supplierPortalAccountsApi';
import type { SupplierPortalAccount } from '../types/supplierPortal';

export const SupplierPortalAccountPanel: React.FC<{ supplierId: number }> = ({ supplierId }) => {
  const [account, setAccount] = useState<SupplierPortalAccount | null>(null);
  const [active, setActive] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const load = useCallback(async () => {
    setLoaded(false); setError('');
    try { const result = await supplierPortalAccountsApi.get(supplierId); setAccount(result); setActive(result?.isActive ?? true); setLoaded(true); }
    catch (err) { setError((err as Error).message); }
  }, [supplierId]);
  useEffect(() => { void load(); }, [load]);
  return <details className="mt-4 rounded-xl border border-border-subtle bg-brand-white p-4">
    <summary className="cursor-pointer text-body-medium">Доступ в кабинет поставщика</summary>
    {!loaded ? <div className="mt-4">{error ? <><p role="alert" className="text-danger">{error}</p><Button variant="outline" onClick={() => void load()}>Повторить</Button></> : <Spinner />}</div> :
      <form className="mt-4 space-y-4" onSubmit={async (event) => {
        event.preventDefault(); if (busy) return; setBusy(true); setError(''); setMessage('');
        try { const result = await supplierPortalAccountsApi.save(supplierId, { isActive: active }); setAccount(result); setMessage(account ? 'Доступ сохранён' : 'Ссылка создана'); }
        catch (err) { setError((err as Error).message); } finally { setBusy(false); }
      }}>
        <p className="text-caption text-text-muted">Вход по постоянной ссылке, без логина и пароля.</p>
        {account?.accessUrl && <>
          <input aria-label="Персональная ссылка поставщика" className="w-full rounded-lg border border-border-subtle p-2 text-caption" readOnly value={account.accessUrl} onFocus={(event) => event.target.select()} />
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" leftIcon={Copy} onClick={async () => { try { await navigator.clipboard.writeText(account.accessUrl!); setMessage('Ссылка скопирована'); } catch { setError('Не удалось скопировать ссылку. Выделите и скопируйте её из поля выше'); } }}>Скопировать</Button>
            <a href={account.accessUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-8 items-center gap-1.5 text-caption underline">Открыть кабинет<ExternalLink className="h-3.5 w-3.5" aria-hidden /></a>
          </div>
        </>}
        <label className="flex items-center gap-3 text-body"><input type="checkbox" checked={active} disabled={busy} onChange={(event) => setActive(event.target.checked)} />Доступ включён</label>
        {error && <p role="alert" className="text-caption text-danger">{error}</p>}{message && <p role="status" className="text-caption text-success-dark">{message}</p>}
        <Button type="submit" fullWidth loading={busy}>{account ? 'Сохранить доступ' : 'Создать ссылку'}</Button>
      </form>}
  </details>;
};
