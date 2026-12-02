import React, { useEffect, useState } from 'react';
import { isAxiosError } from 'axios';
import { Banknote, Check, ChevronDown, ClipboardList, MapPin, MessageCircle, Phone, RefreshCw } from 'lucide-react';
import { Layout } from '../components/Layout';
import { CollectorCashSummary } from '../components/CollectorCashSummary';
import { ProcurementProductThumbnail } from '../components/ProcurementProductThumbnail';
import { SupplierSearchPanel } from '../components/SupplierSearchPanel';
import { Badge, Button, EmptyState, Pagination, Spinner } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useConfirmDialog } from '../context/ConfirmDialogContext';
import { useToast } from '../context/ToastContext';
import collectorApi from '../services/collectorApi';
import type { CollectorTask, CollectorTaskBucket, CollectorTasksResponse } from '../types';
import { cn } from '../utils/cn';
import { formatPriceKZT } from '../utils/format';

const workdayFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Qyzylorda', year: 'numeric', month: '2-digit', day: '2-digit',
});
const collectionTimeFormatter = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Asia/Qyzylorda', hour: '2-digit', minute: '2-digit',
});

function workday() {
  const parts = Object.fromEntries(workdayFormatter.formatToParts(new Date()).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

const statusLabels = { pending: 'К забору', in_progress: 'В работе', completed: 'Забрано' } as const;
const contactStyles = 'flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border-subtle px-2 text-body font-medium hover:bg-surface-inset focus-visible:ring-2 focus-visible:ring-brand-yellow';

function CollectionCard({ task, canAct, showAssignee, onUpdate }: {
  task: CollectorTask;
  canAct: boolean;
  showAssignee: boolean;
  onUpdate: () => void;
}) {
  const toast = useToast();
  const { confirm } = useConfirmDialog();
  const [reporting, setReporting] = useState(false);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState<'start' | 'complete' | 'report' | 'pay' | null>(null);
  const { order } = task;
  if (!order) return null;

  const { supplier, items, paymentStatus, amountDue } = order;
  const sector = supplier?.sectorInfo?.name || supplier?.sector;
  const row = supplier?.rowInfo?.name || supplier?.row;
  const place = [
    supplier?.market?.name,
    sector,
    row && `Ряд ${row}`,
    supplier?.container && `Контейнер ${supplier.container}`,
  ].filter(Boolean).join(' · ');
  const address = supplier?.address || order.deliveryLocation;
  const phone = supplier?.phone?.replace(/[^+\d]/g, '');
  const whatsapp = (supplier?.whatsapp || supplier?.phone)?.replace(/\D/g, '');
  const consignment = order.settlementType === 'consignment';
  const canPay = canAct && task.status !== 'pending' && order.canRecordPayment && amountDue > 0;

  const act = async (action: NonNullable<typeof busy>) => {
    setBusy(action);
    try {
      if (action === 'report') {
        await collectorApi.reportDiscrepancy(task.id, comment.trim());
        setComment('');
        setReporting(false);
        toast.success('Расхождение записано в историю заявки');
      } else if (action === 'pay') {
        const confirmed = await confirm({
          title: 'Отметить оплату наличными?',
          message: `Поставщик уже получил ${formatPriceKZT(amountDue)} по этой заявке.`,
          confirmLabel: 'Подтвердить оплату',
        });
        if (!confirmed) return;
        await collectorApi.markPaid(task.id, amountDue);
        toast.success('Оплата отмечена');
        onUpdate();
      } else {
        await (action === 'start' ? collectorApi.startTask(task.id) : collectorApi.completeTask(task.id));
        toast.success(action === 'start' ? 'Заявка принята в работу' : 'Забор отмечен');
        onUpdate();
      }
    } catch (error) {
      toast.error(isAxiosError<{ message?: string }>(error)
        ? error.response?.data?.message || 'Не удалось сохранить действие'
        : 'Не удалось сохранить действие');
      if (action === 'pay') onUpdate();
    } finally {
      setBusy(null);
    }
  };

  return (
    <article className="min-w-0 rounded-card border border-border-subtle bg-brand-white">
      <div className="space-y-3 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="break-words text-section-title text-brand-black">{supplier?.name || order.orderNumber}</h2>
            <p className="mt-0.5 break-words text-caption text-text-muted">
              {order.orderNumber}{showAssignee && task.collector ? ` · ${task.collector.name}` : ''}
              {task.collectedAt ? ` · ${collectionTimeFormatter.format(new Date(task.collectedAt))}` : ''}
            </p>
          </div>
          <Badge variant={task.status === 'completed' ? 'success' : task.status === 'in_progress' ? 'warning' : 'default'}>
            {statusLabels[task.status]}
          </Badge>
        </div>
        {(address || place) && (
          <div className="flex items-start gap-2 text-body">
            <MapPin size={17} className="mt-0.5 shrink-0 text-text-muted" aria-hidden />
            <div className="min-w-0 break-words">
              {place && <p className="font-medium">{place}</p>}
              {address && address !== place && <p className="text-text-muted">{address}</p>}
            </div>
          </div>
        )}
        {(phone || whatsapp) && (
          <div className={cn('grid gap-2', phone && whatsapp && 'grid-cols-2')}>
            {phone && <a href={`tel:${phone}`} className={cn(contactStyles, 'border-info/20 bg-info-light text-info-dark hover:bg-info/15')}><Phone size={16} aria-hidden /> Позвонить</a>}
            {whatsapp && (
              <a href={`https://wa.me/${whatsapp}`} target="_blank" rel="noreferrer" className={cn(contactStyles, 'border-success/20 bg-success-light text-success-dark hover:bg-success/15')}>
                <MessageCircle size={16} aria-hidden /> WhatsApp
              </a>
            )}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-lg bg-surface-inset px-3 py-2.5">
          <div>
            <p className="text-caption text-text-muted">{consignment ? 'К оплате при заборе' : 'Остаток к оплате'}</p>
            <p className="text-lg font-semibold tabular-nums">{formatPriceKZT(amountDue)}</p>
          </div>
          <div className="text-caption sm:text-right">
            <p className="font-medium">{consignment ? 'Консигнация' : 'При получении'}</p>
            <p className="mt-0.5 text-text-muted">{paymentStatus}</p>
          </div>
        </div>
        {task.notes && <p className="whitespace-pre-wrap break-words text-body text-text-muted">{task.notes}</p>}
      </div>
      <details className="group border-t border-border-subtle">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between bg-warning-light px-4 text-body font-medium text-warning-dark focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-yellow sm:px-5 [&::-webkit-details-marker]:hidden">
          Товары · {items.length}
          <ChevronDown size={17} className="text-text-muted group-open:rotate-180" aria-hidden />
        </summary>
        <ul className="divide-y divide-border-subtle px-4 pb-2 sm:px-5">
          {items.map(({ id, product, productId, quantity, variation }) => (
            <li key={id} className="flex items-center gap-3 py-2">
              {product && <ProcurementProductThumbnail key={product.image} product={product} />}
              <div className="min-w-0 flex-1 break-words">
                <p className="text-body font-medium">{product?.internalName || product?.name || `Товар №${productId}`}</p>
                {variation && <p className="text-caption text-text-muted">{variation.name}: {variation.value}</p>}
                {(variation?.sku || product?.article) && (
                  <p className="break-all text-caption text-text-muted">{variation?.sku || product?.article}</p>
                )}
              </div>
              <span className="shrink-0 text-body font-semibold tabular-nums">{quantity} шт.</span>
            </li>
          ))}
        </ul>
      </details>
      {canAct && task.status !== 'completed' && (
        <div className="space-y-3 border-t border-border-subtle p-4 sm:p-5">
          <div className="flex flex-col gap-2 min-[370px]:flex-row">
            <Button
              size="lg"
              className="flex-1"
              leftIcon={task.status === 'in_progress' ? Check : undefined}
              disabled={busy !== null || reporting}
              loading={busy === 'start' || busy === 'complete'}
              onClick={() => void act(task.status === 'pending' ? 'start' : 'complete')}
            >
              {task.status === 'pending' ? 'Принять' : 'Отметить забор'}
            </Button>
            <Button size="lg" variant="outline" className="flex-1" disabled={busy !== null} onClick={() => setReporting(!reporting)}>
              {reporting ? 'Закрыть' : 'Сообщить о проблеме'}
            </Button>
          </div>
          {reporting && (
            <form className="space-y-2" onSubmit={(event) => {
              event.preventDefault();
              if (comment.trim() && !busy) void act('report');
            }}>
              <label className="block text-body font-medium" htmlFor={`discrepancy-${task.id}`}>Что отличается от заявки?</label>
              <textarea
                id={`discrepancy-${task.id}`}
                className="block w-full rounded-lg border border-border-subtle p-3 text-base focus:border-brand-yellow focus:outline-none"
                rows={3}
                required
                maxLength={500}
                value={comment}
                onChange={(event) => setComment(event.target.value)}
              />
              <Button type="submit" size="lg" loading={busy === 'report'} disabled={!comment.trim() || busy !== null}>Отправить</Button>
            </form>
          )}
        </div>
      )}
      {canPay && (
        <div className="border-t border-border-subtle px-4 py-3 sm:px-5">
          <Button size="lg" fullWidth variant="outline" leftIcon={Banknote} disabled={busy !== null || reporting}
            loading={busy === 'pay'} onClick={() => void act('pay')}>Отметить оплату</Button>
        </div>
      )}
    </article>
  );
}

export function CollectorTasks() {
  const { user } = useAuth();
  const [bucket, setBucket] = useState<CollectorTaskBucket>('active');
  const [selectedDay, setSelectedDay] = useState('');
  const [today, setToday] = useState(workday);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ key: string; data: CollectorTasksResponse }>();
  const [failedKey, setFailedKey] = useState('');
  const day = selectedDay || today;
  const queryKey = `${day}-${bucket}-${page}`;
  const data = result?.key === queryKey ? result.data : undefined;
  const stats = result?.key.startsWith(day) ? result.data.stats : undefined;
  const failed = failedKey === queryKey;
  const refresh = () => setRevision((value) => value + 1);

  useEffect(() => {
    const controller = new AbortController();
    let pending = false;
    const load = async () => {
      if (pending || document.visibilityState === 'hidden') return;
      setToday(workday());
      pending = true;
      try {
        const response = await collectorApi.getMyTasks({ day, bucket, page }, controller.signal);
        if (controller.signal.aborted) return;
        if (response.pagination && page > Math.max(1, response.pagination.pages)) {
          setPage(Math.max(1, response.pagination.pages));
          return;
        }
        setResult({ key: queryKey, data: response });
        setFailedKey('');
      } catch {
        if (!controller.signal.aborted) setFailedKey(queryKey);
      } finally {
        pending = false;
      }
    };
    const refreshVisible = () => void load();
    refreshVisible();
    const interval = window.setInterval(refreshVisible, 8000);
    document.addEventListener('visibilitychange', refreshVisible);
    window.addEventListener('focus', refreshVisible);
    return () => {
      controller.abort();
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', refreshVisible);
      window.removeEventListener('focus', refreshVisible);
    };
  }, [day, bucket, page, queryKey, revision]);

  const tabs = [
    { value: 'active', label: 'Нужно забрать', count: stats ? stats.pending + stats.inProgress : undefined },
    { value: 'completed', label: 'Забрано', count: stats?.completed },
  ] as const;
  const manager = user?.role === 'admin' || user?.role === 'purchase_manager';
  return (
    <Layout footer={manager || user?.role === 'collector' ? <SupplierSearchPanel manager={manager} /> : undefined}>
      <section className="mx-auto max-w-5xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="flex min-w-0 items-center gap-2 text-body font-medium">
            Дата
            <input
              type="date"
              value={day}
              max={today}
              onChange={(event) => {
                const value = event.target.value;
                setSelectedDay(value === today ? '' : value);
                setPage(1);
              }}
              className="min-h-11 min-w-0 rounded-lg border border-border-subtle bg-brand-white px-2 text-base focus:border-brand-yellow focus:outline-none"
            />
          </label>
          <Button size="lg" variant="outline" leftIcon={RefreshCw} onClick={refresh} aria-label="Обновить заявки">
            <span className="hidden sm:inline">Обновить</span>
          </Button>
        </div>
        {manager && <CollectorCashSummary day={day} refreshKey={revision} />}
        <div className="grid grid-cols-2 gap-1 rounded-xl border border-border-subtle bg-brand-white p-1" role="group" aria-label="Статус сбора">
          {tabs.map(({ value, label, count }) => (
            <button
              key={value}
              type="button"
              aria-pressed={bucket === value}
              onClick={() => { setBucket(value); setPage(1); }}
              className={cn(
                'flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-2 text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-brand-yellow sm:text-base',
                bucket === value ? 'bg-brand-yellow text-brand-black' : 'text-text-muted hover:bg-surface-inset',
              )}
            >
              {label}
              {count !== undefined && <span className="rounded-md bg-brand-black/5 px-1.5 text-xs tabular-nums">{count}</span>}
            </button>
          ))}
        </div>
        {failed && (
          <p role="status" className="rounded-lg border border-border-subtle bg-brand-white p-3 text-body text-danger">
            {data ? 'Не удалось обновить список. Показаны последние данные.' : 'Не удалось загрузить заявки. Нажмите «Обновить».'}
          </p>
        )}
        {!data && !failed && <div className="flex justify-center py-12"><Spinner color="brand" /></div>}
        {data?.tasks.length === 0 && (
          <EmptyState icon={ClipboardList} title={bucket === 'active' ? 'Нет заявок к забору' : 'За эту дату ничего не забрали'} />
        )}
        {data && data.tasks.length > 0 && (
          <div className="grid items-start gap-3 lg:grid-cols-2">
            {data.tasks.map((task) => (
              <CollectionCard
                key={task.id}
                task={task}
                canAct={user?.id === task.assignedTo}
                showAssignee={user?.role !== 'collector'}
                onUpdate={refresh}
              />
            ))}
          </div>
        )}
        {data?.pagination && data.pagination.pages > 1 && (
          <Pagination
            currentPage={page}
            totalPages={data.pagination.pages}
            totalItems={data.pagination.total}
            itemsPerPage={data.pagination.limit}
            onPageChange={setPage}
          />
        )}
      </section>
    </Layout>
  );
}
