import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bell, ChevronRight, Volume2, VolumeX } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { Modal } from '../components/ui/Modal';
import ordersApi from '../services/ordersApi';
import type { PendingSupplierResponse } from '../types/supplierPortal';
import { cn } from '../utils/cn';
import { formatPriceKZT } from '../utils/format';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';

const POLL_INTERVAL = 20_000;
const SOUND_URL = `${process.env.PUBLIC_URL || ''}/sounds/supplier-response.wav`;

interface InboxContextValue {
  pending: PendingSupplierResponse[] | null;
  open: () => void;
  refresh: () => void;
}

const InboxContext = createContext<InboxContextValue | null>(null);
export const useSupplierResponseInbox = () => useContext(InboxContext);

const orderPath = (orderId: number) => `/orders/${orderId}#supplier-approval`;
const responseTitle = (response: PendingSupplierResponse) => response.status === 'manual_review'
  ? 'Расхождение с ручным согласованием'
  : 'Ответ поставщика';
const priceText = ({ name, from, to }: PendingSupplierResponse['priceChanges'][number]) =>
  `${name}: ${formatPriceKZT(from)} → ${formatPriceKZT(to)}`;

export function SupplierResponseInboxProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  if (user?.role !== 'admin' && user?.role !== 'purchase_manager') return <>{children}</>;
  return <SupplierInbox key={user.id} userId={user.id}>{children}</SupplierInbox>;
}

function SupplierInbox({ userId, children }: { userId: number; children: React.ReactNode }) {
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  useEffect(() => { navigateRef.current = navigate; }, [navigate]);
  const { show, dismiss } = useToast();
  const storageKey = `crm:supplier-responses:${userId}`;
  const soundKey = `${storageKey}:sound`;
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState<PendingSupplierResponse[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(() => localStorage.getItem(soundKey) === 'on');
  const [soundError, setSoundError] = useState(false);
  const audio = useRef<HTMLAudioElement | null>(null);
  const refresh = useRef<() => void>(() => {});
  const playSound = useCallback(async () => {
    const player = audio.current ?? new Audio(SOUND_URL);
    audio.current = player;
    player.currentTime = 0;
    await player.play();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let loading = false;
    let refreshQueued = false;
    let activeToast: { id: string; requestId: number } | null = null;

    function dismissActiveToast() {
      if (!activeToast) return;
      dismiss(activeToast.id);
      activeToast = null;
    }

    function announce(next: PendingSupplierResponse[]) {
      if (controller.signal.aborted || !document.hasFocus() || document.visibilityState === 'hidden') return;
      const snapshot = localStorage.getItem(storageKey);
      const seen = new Set(snapshot ? snapshot.split(',').map(Number) : []);
      const newlyArrived = next.filter(({ requestId }) => !seen.has(requestId));
      // Preserve all current IDs and the most recent history, including across tabs and reloads.
      localStorage.setItem(storageKey, Array.from(new Set([
        ...next.map(({ requestId }) => requestId), ...Array.from(seen).slice(0, 200),
      ])).join(','));
      if (snapshot === null || !newlyArrived.length) return;

      const latest = newlyArrived.find(({ status }) => status === 'manual_review') ?? newlyArrived[0];
      const otherCount = newlyArrived.length - 1;
      const price = latest.priceChanges[0];
      dismissActiveToast();
      const id = show({
        message: `${responseTitle(latest)} · ${latest.supplierName}${price ? `. ${priceText(price)}` : ''}${otherCount ? ` · Других ответов: ${otherCount}` : ''}`,
        variant: latest.status === 'manual_review' ? 'warning' : 'info',
        duration: 10_000,
        action: { label: 'Открыть заявку', onClick: () => navigateRef.current(orderPath(latest.orderId)) },
      });
      activeToast = { id, requestId: latest.requestId };
      if (localStorage.getItem(soundKey) === 'on') {
        void playSound().then(() => setSoundError(false), () => setSoundError(true));
      }
    }

    async function poll(onDemand = false) {
      if (document.visibilityState === 'hidden') return;
      if (loading) {
        if (onDemand) refreshQueued = true;
        return;
      }
      loading = true;
      try {
        const next = await ordersApi.getPendingSupplierResponses(controller.signal);
        if (controller.signal.aborted) return;
        if (activeToast && !next.some(({ requestId }) => requestId === activeToast?.requestId)) dismissActiveToast();
        setPending(next);
        setFailed(false);
        if (navigator.locks) await navigator.locks.request(storageKey, () => announce(next));
        else announce(next);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      } finally {
        loading = false;
        if (refreshQueued && !controller.signal.aborted) {
          refreshQueued = false;
          void poll();
        }
      }
    }

    refresh.current = () => { void poll(true); };
    const onFocus = () => { void poll(); };
    void poll();
    const timer = window.setInterval(onFocus, POLL_INTERVAL);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
      refresh.current = () => {};
      dismissActiveToast();
    };
  }, [dismiss, playSound, show, soundKey, storageKey]);

  useEffect(() => {
    function syncSettings(event: StorageEvent) {
      if (event.key !== soundKey) return;
      setSoundEnabled(event.newValue === 'on');
      setSoundError(false);
      if (event.newValue !== 'on') audio.current?.pause();
    }
    window.addEventListener('storage', syncSettings);
    return () => {
      window.removeEventListener('storage', syncSettings);
      audio.current?.pause();
      audio.current = null;
    };
  }, [soundKey]);

  async function enableSound() {
    setSoundError(false);
    try {
      await playSound();
      localStorage.setItem(soundKey, 'on');
      setSoundEnabled(true);
    } catch {
      setSoundError(true);
    }
  }

  function toggleSound() {
    if (!soundEnabled) {
      void enableSound();
      return;
    }
    localStorage.removeItem(soundKey);
    setSoundEnabled(false);
    setSoundError(false);
    audio.current?.pause();
  }

  return (
    <InboxContext.Provider value={{
      pending, refresh: () => refresh.current(),
      open: () => { setOpen(true); refresh.current(); },
    }}>
      {children}
      <Modal isOpen={open} onClose={() => setOpen(false)} title="Ответы поставщиков">
        <div className="flex items-center justify-between gap-3 pb-3">
          <span className="text-sm text-text-muted">Ожидают решения</span>
          <Button variant="secondary" size="sm" onClick={toggleSound}>
            {soundEnabled ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            {soundEnabled ? 'Выключить звук' : 'Включить звук'}
          </Button>
        </div>
        {soundError && <p role="alert" className="pb-2 text-sm text-danger">
          Браузер не воспроизвёл звук.
          {soundEnabled && <button type="button" className="ml-1 underline" onClick={() => void enableSound()}>Повторить</button>}
        </p>}
        {failed && <p role="status" className="pb-2 text-sm text-danger">
          Не удалось обновить ответы. <button className="underline" type="button" onClick={() => refresh.current()}>Повторить</button>
        </p>}
        {pending === null && !failed && <p className="py-4 text-sm text-text-muted">Загрузка…</p>}
        {pending?.length === 0 && !failed && <p className="py-4 text-sm text-text-muted">Нет ответов, ожидающих решения.</p>}
        <ul className="divide-y divide-border-subtle rounded-lg border-border-subtle empty:hidden">
          {pending?.map((response) => (
            <li key={response.requestId}>
              <Link to={orderPath(response.orderId)} onClick={() => setOpen(false)} className="flex items-start justify-between gap-3 rounded-lg px-2 py-3 hover:bg-surface-inset">
                <div className="min-w-0 break-words">
                  <p className="text-sm font-semibold">{response.supplierName} <span className="font-normal text-text-muted">· {response.orderNumber}</span></p>
                  <p className={cn('mt-0.5 text-sm', response.status === 'manual_review' ? 'text-warning' : 'text-text-muted')}>{responseTitle(response)}</p>
                  {response.priceChanges.slice(0, 2).map((price, index) => <p key={index} className="mt-1 text-sm">{priceText(price)}</p>)}
                  {response.priceChanges.length > 2 && <p className="text-sm text-text-muted">Ещё изменений цены: {response.priceChanges.length - 2}</p>}
                </div>
                <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-text-muted" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      </Modal>
    </InboxContext.Provider>
  );
}

export function SupplierResponseInboxButton({ compact = false }: { compact?: boolean }) {
  const inbox = useSupplierResponseInbox();
  if (!inbox) return null;
  const count = inbox.pending?.length ?? 0;
  const label = count ? `Ответы поставщиков: ${count}` : 'Ответы поставщиков';
  return (
    <button type="button" onClick={inbox.open} aria-label={label} title={label} aria-haspopup="dialog"
      className={cn('relative flex min-h-11 items-center gap-3 rounded-lg text-sm font-medium hover:bg-surface-inset', compact ? 'w-11 justify-center' : 'w-full px-3 text-left')}>
      <Bell className="h-5 w-5 shrink-0 text-text-muted" aria-hidden="true" />
      {!compact && <span className="flex-1 truncate">Ответы поставщиков</span>}
      {count > 0 && <span aria-hidden="true"
        className={cn('rounded-full bg-brand-yellow px-1.5 text-xs font-semibold text-brand-black', compact && 'absolute right-0 top-0')}>
        {count > 99 ? '99+' : count}
      </span>}
    </button>
  );
}
