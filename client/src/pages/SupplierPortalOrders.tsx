import React, { useEffect, useState } from 'react';
import { ArrowDownLeft, ArrowRight, ChevronRight, FileText, RefreshCw } from 'lucide-react';
import { SupplierPortalLayout } from '../components/SupplierPortalLayout';
import { SupplierPortalStatusBadge } from '../components/SupplierPortalStatusBadge';
import { Alert, Button, EmptyState, Pagination, Select } from '../components/ui';
import supplierPortalApi from '../services/supplierPortalApi';
import { useSupplierPortalAuth } from '../context/SupplierPortalAuthContext';
import { supplierRequestLabels } from '../types/supplierPortal';
import { cn } from '../utils/cn';

const filters = [
  { value: '', label: 'Все заявки' },
  { value: 'awaiting_supplier', label: 'Требуют ответа' },
  { value: 'awaiting_buyer', label: 'На согласовании' },
  { value: 'accepted', label: 'Согласованные' },
];

export const SupplierPortalOrders: React.FC = () => {
  const { account } = useSupplierPortalAuth();
  const [data, setData] = useState<Awaited<ReturnType<typeof supplierPortalApi.orders>> | null>(null);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  useEffect(() => {
    if (!account) return;
    let cancelled = false;
    setBusy(true); setError('');
    supplierPortalApi.orders(page, status)
      .then((result) => { if (!cancelled) setData(result); })
      .catch((err: Error) => { if (!cancelled) setError(err.message); })
      .finally(() => { if (!cancelled) setBusy(false); });
    return () => { cancelled = true; };
  }, [account, page, status, refreshKey]);
  const filter = (value: string) => { setStatus(value); setPage(1); };

  return <SupplierPortalLayout>
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div><p className="mb-2 flex items-center gap-1.5 text-caption font-medium text-text-muted"><ArrowDownLeft className="h-3.5 w-3.5" aria-hidden />Входящие от Plastkrep</p><h1 className="text-page-title sm:text-display">Заявки на закуп</h1><p className="mt-2 max-w-xl text-body leading-relaxed text-text-muted">Проверьте наличие, уточните цены и отправьте ответ закупщику.</p></div>
      <Button variant="outline" leftIcon={RefreshCw} onClick={() => setRefreshKey((key) => key + 1)} disabled={busy}>Обновить</Button>
    </div>
    <div className="rounded-card border border-border-subtle bg-brand-white shadow-sm">
      <div className="flex flex-col gap-4 border-b border-border-subtle p-4 sm:p-5 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex flex-wrap gap-1 rounded-xl bg-surface-inset p-1" role="group" aria-label="Фильтры заявок">{filters.map(({ value, label }) => <button key={value} type="button" aria-pressed={status === value} onClick={() => filter(value)} className={cn('min-h-[2.5rem] flex-1 whitespace-nowrap rounded-lg px-3 text-caption font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-yellow sm:flex-none', status === value ? 'bg-brand-white text-brand-black shadow-sm' : 'text-text-muted hover:text-brand-black')}>{label}</button>)}</div>
        <div className="w-full xl:w-52"><Select aria-label="Состояние заявки" value={status} onChange={(event) => filter(event.target.value)} className="!min-h-[2.5rem] !py-2 !text-caption"><option value="">Все состояния</option>{Object.entries(supplierRequestLabels).filter(([key]) => !['superseded', 'manual_internal'].includes(key)).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</Select></div>
      </div>
      {busy ? <div role="status" aria-label="Загрузка заявок" className="divide-y divide-border-subtle motion-safe:animate-pulse">{[0, 1, 2].map((key) => <div className="flex items-center gap-5 px-5 py-7" key={key}><div className="h-11 w-11 shrink-0 rounded-xl bg-surface-inset" /><div className="flex-1 space-y-3"><div className="h-3 w-1/3 rounded bg-surface-inset" /><div className="h-3 w-2/3 rounded bg-surface-inset" /></div></div>)}</div>
        : error ? <div className="p-5"><Alert variant="error" title="Не удалось загрузить заявки"><p>{error}</p><Button variant="outline" size="sm" className="mt-3" onClick={() => setRefreshKey((key) => key + 1)}>Повторить</Button></Alert></div>
          : data && <>
            <div className="flex items-center justify-between gap-3 px-5 py-4"><p className="text-caption text-text-muted">{status ? 'По выбранному состоянию' : 'Все опубликованные заявки'}</p><span className="text-caption font-semibold tabular-nums">Найдено: {data.pagination.total}</span></div>
            {!data.orders.length ? <EmptyState icon={FileText} title={status ? 'Заявок в этом состоянии нет' : 'Новых заявок пока нет'} description={status ? 'Выберите другой фильтр или вернитесь ко всем заявкам.' : 'Когда закупщик отправит заявку, она появится здесь. Вы сможете уточнить наличие, цены и предложить замену.'} action={status ? <Button variant="outline" onClick={() => filter('')}>Все заявки</Button> : undefined} />
              : <>
                <div aria-hidden="true" className="hidden grid-cols-[minmax(0,1.2fr)_minmax(0,1.4fr)_minmax(0,1fr)_6rem] gap-4 border-y border-border-subtle bg-surface-page px-5 py-3 text-[11px] font-medium text-text-muted lg:grid"><span>Заявка / позиции</span><span>Состояние</span><span>Получена</span><span /></div>
                <ul className="divide-y divide-border-subtle">{data.orders.map((order) => <li key={order.id}>
                  <a href={`/supplier/orders/${order.id}`} className="group grid gap-3 p-5 transition-colors hover:bg-surface-page focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-yellow lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1.4fr)_minmax(0,1fr)_6rem] lg:items-center lg:gap-4">
                    <div className="flex min-w-0 items-center gap-3"><span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', order.status === 'awaiting_supplier' ? 'bg-brand-yellow/[0.15] text-brand-yellow-dark' : 'bg-surface-inset text-text-muted')}><FileText className="h-5 w-5" strokeWidth={1.75} aria-hidden /></span><div className="min-w-0"><p className="break-words text-body font-semibold">{order.orderNumber}</p><p className="mt-1 text-caption text-text-muted">Позиций: {order.itemCount} · ред. {order.revision}</p></div></div>
                    <div><SupplierPortalStatusBadge status={order.status} /></div>
                    <time dateTime={order.createdAt} className="text-caption text-text-muted lg:text-body">{new Date(order.createdAt).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' })}</time>
                    <span className="flex items-center gap-1 text-caption font-semibold text-brand-black max-lg:justify-end">{order.status === 'awaiting_supplier' ? 'Ответить' : 'Открыть'}<ChevronRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden /></span>
                  </a>
                </li>)}</ul>
              </>}
            <Pagination currentPage={page} totalPages={data.pagination.pages} totalItems={data.pagination.total} itemsPerPage={20} onPageChange={setPage} />
          </>}
    </div>
    <a href="/supplier/help" className="inline-flex min-h-11 items-center gap-2 text-caption text-text-muted hover:text-brand-black">Впервые в кабинете? Как согласовать заявку<ArrowRight className="h-3.5 w-3.5" aria-hidden /></a>
  </SupplierPortalLayout>;
};
