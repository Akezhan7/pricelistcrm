import React, { useEffect, useState } from 'react';
import { Banknote, ChevronDown } from 'lucide-react';
import { isAxiosError } from 'axios';
import { Alert, Button, Input, Select, Spinner } from './ui';
import { useToast } from '../context/ToastContext';
import collectorApi, { type CollectorCashMovementType, type CollectorCashSummaryData } from '../services/collectorApi';
import { formatPriceKZT } from '../utils/format';
import { cn } from '../utils/cn';

const metrics = [
  ['purchases', 'Итог закупа'],
  ['plannedCash', 'План наличных'],
  ['issued', 'Выдано'],
  ['paid', 'Оплачено'],
  ['returned', 'Возвращено'],
  ['balance', 'Остаток'],
] as const;

const movementNames: Record<CollectorCashMovementType, string> = { issue: 'Выдача', return: 'Возврат' };
const currency = (amount: number | string) => formatPriceKZT(amount, { maximumFractionDigits: 2 });
const timeFormatter = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Asia/Qyzylorda', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit',
});

function newRequestId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function CashMovementForm({ collectorId, day, type, onSaved, onCancel }: {
  collectorId: number;
  day: string;
  type: CollectorCashMovementType;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [amount, setAmount] = useState('');
  const [requestId, setRequestId] = useState(newRequestId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await collectorApi.recordCashMovement({ collectorId, day, type, amount, requestId });
      onSaved();
    } catch (failure) {
      setError((isAxiosError<{ message?: string }>(failure) && failure.response?.data?.message) || 'Не удалось сохранить движение');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-2 rounded-lg bg-surface-inset p-3">
      <Input label={type === 'issue' ? 'Сумма выдачи, ₸' : 'Сумма возврата, ₸'} type="number" inputMode="decimal"
        min="0.01" max="9999999999.99" step="0.01" required value={amount} disabled={busy}
        onChange={(event) => { setAmount(event.target.value); setRequestId(newRequestId()); }} />
      {error && <Alert variant="error">{error}</Alert>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="lg" loading={busy}>Сохранить</Button>
        <Button variant="outline" size="lg" onClick={onCancel} disabled={busy}>Отмена</Button>
      </div>
    </form>
  );
}

export function CollectorCashSummary({ day, refreshKey, defaultExpanded = false }: {
  day: string;
  refreshKey: number;
  defaultExpanded?: boolean;
}) {
  const toast = useToast();
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [collectorId, setCollectorId] = useState('');
  const [action, setAction] = useState<CollectorCashMovementType>();
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ key: string; summary: CollectorCashSummaryData }>();
  const [failedKey, setFailedKey] = useState('');
  const key = `${day}-${collectorId}`;
  const summary = result?.key === key ? result.summary : undefined;
  const collectors = result?.summary.collectors ?? [];
  const refresh = () => setRevision((value) => value + 1);

  useEffect(() => {
    if (!expanded) return;
    const controller = new AbortController();
    let pending = false;
    const fetchSummary = async () => {
      if (pending || document.visibilityState === 'hidden') return;
      pending = true;
      try {
        const value = await collectorApi.getCashSummary(day, Number(collectorId) || undefined, controller.signal);
        if (!controller.signal.aborted) {
          setResult({ key, summary: value });
          setFailedKey('');
        }
      } catch {
        if (!controller.signal.aborted) setFailedKey(key);
      } finally {
        pending = false;
      }
    };
    const reload = () => void fetchSummary();
    reload();
    const timer = window.setInterval(reload, 15000);
    document.addEventListener('visibilitychange', reload);
    return () => { controller.abort(); window.clearInterval(timer); document.removeEventListener('visibilitychange', reload); };
  }, [collectorId, day, expanded, key, refreshKey, revision]);

  return (
    <section aria-label="Наличные сборщиков" className="rounded-card border border-border-subtle bg-brand-white">
      <button type="button" aria-expanded={expanded} onClick={() => { setExpanded(!expanded); setAction(undefined); }}
        className="flex min-h-12 w-full items-center gap-2 rounded-card px-3 text-left text-body font-semibold focus-visible:ring-2 focus-visible:ring-brand-yellow">
        <Banknote size={19} aria-hidden />
        <span className="flex-1">Наличные сборщиков</span>
        <ChevronDown size={17} aria-hidden className={cn('text-text-muted', expanded && 'rotate-180')} />
      </button>
      {expanded && (
        <div className="space-y-3 border-t border-border-subtle p-3 sm:p-4">
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[12rem] flex-1">
              <Select id="cash-collector" label="Сборщик" value={collectorId} onChange={(event) => {
                setCollectorId(event.target.value); setAction(undefined);
              }}>
                <option value="">Вся команда</option>
                {collectors.map((collector) => <option key={collector.id} value={collector.id}>{collector.name}</option>)}
              </Select>
            </div>
            {collectorId && (
              <div className="flex flex-wrap gap-2">
                <Button size="lg" variant="outline" onClick={() => setAction('issue')}>Выдать</Button>
                <Button size="lg" variant="outline" onClick={() => setAction('return')}>Принять возврат</Button>
              </div>
            )}
          </div>
          {collectorId && action && (
            <CashMovementForm key={`${key}-${action}`} collectorId={Number(collectorId)} day={day} type={action}
              onCancel={() => setAction(undefined)} onSaved={() => {
                setAction(undefined); refresh(); toast.success(action === 'issue' ? 'Выдача наличных сохранена' : 'Возврат наличных сохранён');
              }} />
          )}
          {failedKey === key && <Alert variant="error">
            Не удалось обновить сводку. <button type="button" className="font-medium underline" onClick={refresh}>Повторить</button>
          </Alert>}
          {!summary && failedKey !== key && <div className="flex justify-center py-3"><Spinner color="brand" /></div>}
          {summary && (
            <>
              <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {metrics.map(([field, label]) => (
                  <div key={field} className={cn('min-w-0 rounded-lg bg-surface-inset p-2.5',
                    field === 'balance' && 'bg-brand-yellow/20')}>
                    <dt className="text-caption text-text-muted">{label}</dt>
                    <dd className={cn('break-words text-body font-semibold tabular-nums',
                      field === 'balance' && summary.totals.balance < 0 && 'text-danger')}>
                      {currency(summary.totals[field])}
                    </dd>
                  </div>
                ))}
              </dl>
              {summary.movements.length > 0 && (
                <details className="rounded-lg border border-border-subtle px-3">
                  <summary className="cursor-pointer py-2.5 text-body font-medium">История выдачи и возвратов</summary>
                  <ul className="divide-y divide-border-subtle">
                    {summary.movements.map((movement) => (
                      <li key={movement.id} className="flex flex-wrap justify-between gap-2 py-2 text-caption">
                        <div>
                          <p className="font-medium">{movementNames[movement.type]} · {summary.collectors.find((item) => item.id === movement.collectorId)?.name || 'Сборщик'}</p>
                          <p className="text-text-muted">{timeFormatter.format(new Date(movement.createdAt))}</p>
                        </div>
                        <span className="font-semibold tabular-nums">{currency(movement.amount)}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
