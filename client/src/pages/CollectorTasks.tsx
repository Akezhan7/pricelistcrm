import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { isAxiosError } from 'axios';
import { Banknote, Check, ChevronDown, ClipboardList, MapPin, MessageCircle, Phone, RefreshCw } from 'lucide-react';
import { Layout } from '../components/Layout';
import { CollectorCashSummary } from '../components/CollectorCashSummary';
import { ProcurementProductThumbnail } from '../components/ProcurementProductThumbnail';
import { SupplierSearchPanel } from '../components/SupplierSearchPanel';
import { Badge, Button, EmptyState, Spinner } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useConfirmDialog } from '../context/ConfirmDialogContext';
import { useToast } from '../context/ToastContext';
import collectorApi from '../services/collectorApi';
import type { CollectorTask, CollectorTaskBucket, CollectorTasksResponse } from '../types';
import { cn } from '../utils/cn';
import { formatPriceKZT } from '../utils/format';
import { currentWorkday } from '../utils/collectorWorkday';

const collectionTimeFormatter = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Asia/Qyzylorda', hour: '2-digit', minute: '2-digit',
});
const orderPlural = new Intl.PluralRules('ru-RU');

const statusLabels = { pending: 'К забору', in_progress: 'В работе', completed: 'Забрано' } as const;
const contactStyles = 'flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border-subtle px-2 text-body font-medium hover:bg-surface-inset focus-visible:ring-2 focus-visible:ring-brand-yellow';

type CollectionGroup = {
  key: string;
  supplier: NonNullable<CollectorTask['order']>['supplier'];
  tasks: CollectorTask[];
};

function groupBySupplier(tasks: CollectorTask[]): CollectionGroup[] {
  const groups = new Map<string, CollectionGroup>();
  for (const task of tasks) {
    if (!task.order) continue;
    const { supplier } = task.order;
    const key = supplier ? `supplier-${supplier.id}` : `order-${task.orderId}`;
    const group = groups.get(key);
    if (group) group.tasks.push(task);
    else groups.set(key, { key, supplier, tasks: [task] });
  }
  return Array.from(groups.values());
}

function CollectionCard({ task, canAct, showAssignee, supplierDetails, showDeliveryLocation, onUpdate }: {
  task: CollectorTask;
  canAct: boolean;
  showAssignee: boolean;
  supplierDetails: React.ReactNode;
  showDeliveryLocation: boolean;
  onUpdate: () => void;
}) {
  const toast = useToast();
  const { confirm } = useConfirmDialog();
  const [reporting, setReporting] = useState(false);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState<'start' | 'complete' | 'report' | 'pay' | null>(null);
  const { order } = task;
  if (!order) return null;

  const { items, paymentStatus, amountDue } = order;
  const orderDetails = [
    showAssignee && task.collector?.name,
    task.collectedAt && collectionTimeFormatter.format(new Date(task.collectedAt)),
  ].filter(Boolean).join(' · ');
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
    <details className="group min-w-0 rounded-card border border-border-subtle bg-brand-white">
      <summary className="grid min-h-14 cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto_1rem] items-center gap-2 rounded-card px-3 py-2 hover:bg-surface-inset focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-yellow sm:px-4 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="block break-words text-body font-semibold text-brand-black">{order.orderNumber}</span>
          <span className="flex flex-wrap items-baseline gap-x-2 text-caption text-text-muted">
            <span>Позиций {items.length}</span>
            <span className="min-w-0 break-words font-medium tabular-nums text-brand-black">{formatPriceKZT(amountDue)} к оплате</span>
            {consignment && <span>Консигнация</span>}
          </span>
        </span>
        <span className="justify-self-end">
          <Badge variant={task.status === 'completed' ? 'success' : task.status === 'in_progress' ? 'warning' : 'default'}>
            {statusLabels[task.status]}
          </Badge>
        </span>
        <ChevronDown size={16} className="text-text-muted transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="space-y-3 border-t border-border-subtle p-4 sm:px-5">
        {orderDetails && <p className="break-words text-caption text-text-muted">{orderDetails}</p>}
        {supplierDetails}
        {showDeliveryLocation && order.deliveryLocation && (
          <div className="flex items-start gap-2 text-body">
            <MapPin size={17} className="mt-0.5 shrink-0 text-text-muted" aria-hidden />
            <p className="min-w-0 break-words text-text-muted">{order.deliveryLocation}</p>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-inset px-3 py-2 text-caption">
          <span className="font-medium">{consignment ? 'Консигнация' : 'Оплата при получении'}</span>
          <span className="text-text-muted">{paymentStatus}</span>
        </div>
        {task.notes && <p className="whitespace-pre-wrap break-words text-body text-text-muted">{task.notes}</p>}
      </div>
      <div className="border-t border-border-subtle">
        <h3 className="bg-warning-light px-4 py-2 text-body font-medium text-warning-dark sm:px-5">Товары · {items.length}</h3>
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
      </div>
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
    </details>
  );
}

function CollectionSupplierGroup({ group, userId, showAssignee, onUpdate }: {
  group: CollectionGroup;
  userId: number | undefined;
  showAssignee: boolean;
  onUpdate: () => void;
}) {
  const { key, supplier, tasks } = group;
  const row = supplier?.rowInfo?.name || supplier?.row;
  const place = [
    supplier?.market?.name,
    supplier?.sectorInfo?.name || supplier?.sector,
    row && `Ряд ${row}`,
    supplier?.container && `Контейнер ${supplier.container}`,
  ].filter(Boolean).join(' · ');
  const firstDeliveryLocation = tasks[0].order?.deliveryLocation;
  const sharedDeliveryLocation = firstDeliveryLocation
    && tasks.every((task) => task.order?.deliveryLocation === firstDeliveryLocation)
    ? firstDeliveryLocation
    : null;
  const address = supplier?.address || sharedDeliveryLocation;
  const phone = supplier?.phone?.replace(/[^+\d]/g, '');
  const whatsapp = (supplier?.whatsapp || supplier?.phone)?.replace(/\D/g, '');
  const plural = orderPlural.select(tasks.length);
  const orderLabel = plural === 'one' ? 'заявка' : plural === 'few' ? 'заявки' : 'заявок';
  const headingId = `collection-${key}`;

  const supplierDetails = <>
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
      <div className={cn('grid gap-2 sm:max-w-sm', phone && whatsapp && 'grid-cols-2')}>
        {phone && <a href={`tel:${phone}`} className={cn(contactStyles, 'border-info/20 bg-info-light text-info-dark hover:bg-info/15')}><Phone size={16} aria-hidden /> Позвонить</a>}
        {whatsapp && (
          <a href={`https://wa.me/${whatsapp}`} target="_blank" rel="noreferrer" className={cn(contactStyles, 'border-success/20 bg-success-light text-success-dark hover:bg-success/15')}>
            <MessageCircle size={16} aria-hidden /> WhatsApp
          </a>
        )}
      </div>
    )}
  </>;

  return (
    <section aria-labelledby={headingId} className="min-w-0 space-y-2 rounded-card border border-border-subtle bg-surface-inset p-3 sm:p-4">
      <header className="flex flex-wrap items-center gap-2">
        <h2 id={headingId} className="min-w-0 break-words text-section-title text-brand-black">{supplier?.name || 'Без поставщика'}</h2>
        <Badge variant="default">{tasks.length} {orderLabel}</Badge>
      </header>
      <div className="space-y-2">
        {tasks.map((task) => (
          <CollectionCard
            key={task.id}
            task={task}
            canAct={userId === task.assignedTo}
            showAssignee={showAssignee}
            supplierDetails={supplierDetails}
            showDeliveryLocation={!address}
            onUpdate={onUpdate}
          />
        ))}
      </div>
    </section>
  );
}

export function CollectorTasks() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [bucket, setBucket] = useState<CollectorTaskBucket>('active');
  const [selectedDay, setSelectedDay] = useState('');
  const [today, setToday] = useState(currentWorkday);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ key: string; data: CollectorTasksResponse }>();
  const [failedKey, setFailedKey] = useState('');
  const day = selectedDay || today;
  const queryKey = `${day}-${bucket}`;
  const data = result?.key === queryKey ? result.data : undefined;
  const stats = result?.key.startsWith(day) ? result.data.stats : undefined;
  const groups = data ? groupBySupplier(data.tasks) : [];
  const failed = failedKey === queryKey;
  const refresh = () => setRevision((value) => value + 1);

  useEffect(() => {
    const controller = new AbortController();
    let pending = false;
    const load = async () => {
      if (pending || document.visibilityState === 'hidden') return;
      setToday(currentWorkday());
      pending = true;
      try {
        const response = await collectorApi.getMyTasks({ day, bucket }, controller.signal);
        if (controller.signal.aborted) return;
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
  }, [day, bucket, queryKey, revision]);

  const tabs = [
    { value: 'active', label: 'Нужно забрать', count: stats ? stats.pending + stats.inProgress : undefined },
    { value: 'completed', label: 'Забрано', count: stats?.completed },
  ] as const;
  const manager = user?.role === 'admin' || user?.role === 'purchase_manager';
  const openSearch = searchParams.get('search') === 'urgent';
  const openCash = searchParams.get('cash') === '1';
  return (
    <Layout footer={manager || user?.role === 'collector' ? (
      <SupplierSearchPanel manager={manager} key={openSearch ? 'urgent' : 'default'} defaultOpen={openSearch}
        onClose={() => { if (openSearch) setSearchParams({}, { replace: true }); }} />
    ) : undefined}>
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
              }}
              className="min-h-11 min-w-0 rounded-lg border border-border-subtle bg-brand-white px-2 text-base focus:border-brand-yellow focus:outline-none"
            />
          </label>
          <Button size="lg" variant="outline" leftIcon={RefreshCw} onClick={refresh} aria-label="Обновить заявки">
            <span className="hidden sm:inline">Обновить</span>
          </Button>
        </div>
        {manager && <CollectorCashSummary key={openCash ? 'open' : 'default'} day={day} refreshKey={revision} defaultExpanded={openCash} />}
        <div className="grid grid-cols-2 gap-1 rounded-xl border border-border-subtle bg-brand-white p-1" role="group" aria-label="Статус сбора">
          {tabs.map(({ value, label, count }) => (
            <button
              key={value}
              type="button"
              aria-pressed={bucket === value}
              onClick={() => setBucket(value)}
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
        {data && groups.length === 0 && (
          <EmptyState icon={ClipboardList} title={bucket === 'active' ? 'Нет заявок к забору' : 'За эту дату ничего не забрали'} />
        )}
        {groups.length > 0 && (
          <div className="space-y-3">
            {groups.map((group) => (
              <CollectionSupplierGroup
                key={group.key}
                group={group}
                userId={user?.id}
                showAssignee={user?.role !== 'collector'}
                onUpdate={refresh}
              />
            ))}
          </div>
        )}
      </section>
    </Layout>
  );
}
