import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, ChevronDown, Clock3, FileText, MessageSquare, PackageCheck } from 'lucide-react';
import { SupplierPortalLayout } from '../components/SupplierPortalLayout';
import { SupplierPortalStatusBadge } from '../components/SupplierPortalStatusBadge';
import { SupplierResponseForm } from '../components/SupplierResponseForm';
import { SupplierReplacementPhoto } from '../components/SupplierReplacementPhoto';
import { ProcurementProductThumbnail } from '../components/ProcurementProductThumbnail';
import { Alert, Button, Select } from '../components/ui';
import { useSupplierPortalAuth } from '../context/SupplierPortalAuthContext';
import supplierPortalApi from '../services/supplierPortalApi';
import { formatPriceKZT } from '../utils/format';
import { SupplierRequest } from '../types/supplierPortal';
import { cn } from '../utils/cn';

export { SupplierResponseForm } from '../components/SupplierResponseForm';

export const SupplierPortalOrderDetails: React.FC = () => {
  const { id } = useParams();
  const { account } = useSupplierPortalAuth();
  const [requests, setRequests] = useState<SupplierRequest[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    if (!account) return;
    setBusy(true); setError('');
    try { setRequests((await supplierPortalApi.details(Number(id))).requests); }
    catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  }, [account, id]);
  useEffect(() => { void load(); }, [load]);
  const latest = requests[0];
  const request = requests.find((row) => row.id === selected) || latest;
  const lateReply = request?.status === 'manual' && !request.responseSnapshot;
  const editable = request && request.id === latest?.id && (request.status === 'awaiting_supplier' || lateReply);
  const reopened = editable && Boolean(request.requestSnapshot.reopenedFromRequestId);
  const isHistorical = request && request.id !== latest?.id;
  const originalTotal = request?.requestSnapshot.items.reduce((sum, item) => sum + Math.round(Number(item.unitPrice) * 100) * item.quantity, 0) || 0;
  const offeredTotal = request?.responseSnapshot?.reduce((sum, item) => sum + (item.availability === 'unavailable' ? 0 : Math.round(Number(item.unitPrice) * 100) * item.quantity), 0);

  return <SupplierPortalLayout>
    <a href="/supplier/orders" className="inline-flex min-h-[2.25rem] items-center gap-2 rounded-md text-caption text-text-muted hover:text-brand-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-yellow"><ArrowLeft className="h-4 w-4" aria-hidden />Все заявки</a>
    {busy && <div role="status" aria-label="Загрузка заявки" className="space-y-4 motion-safe:animate-pulse"><div className="h-9 w-48 rounded-lg bg-surface-inset" /><div className="h-20 rounded-xl bg-surface-inset" /><div className="h-72 rounded-xl border border-border-subtle bg-brand-white" /></div>}
    {error && <Alert variant="error" title="Не удалось загрузить заявку"><p>{error}</p><Button variant="outline" size="sm" className="mt-3" onClick={() => void load()}>Повторить</Button></Alert>}
    {!busy && !error && request && <>
      <div className="flex flex-wrap items-start justify-between gap-4"><div className="min-w-0"><div className="mb-2 flex items-center gap-1.5 text-caption text-text-muted"><FileText className="h-3.5 w-3.5" aria-hidden />Заявка на закуп</div><h1 className="break-words text-page-title sm:text-display">{request.requestSnapshot.orderNumber}</h1><p className="mt-2 text-caption text-text-muted">Позиций: {request.requestSnapshot.items.length} <span className="mx-1">·</span>Редакция {request.revision} <span className="mx-1">·</span>{new Date(request.createdAt).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })}</p></div><SupplierPortalStatusBadge status={request.status} /></div>
      <div className="hidden flex-wrap gap-x-6 gap-y-2 rounded-xl border border-border-subtle bg-brand-white px-4 py-3 text-caption sm:flex sm:px-5">
        <span className="inline-flex items-center gap-2 font-medium"><span className="flex h-5 w-5 items-center justify-center rounded-full bg-brand-yellow/20"><CheckCircle2 className="h-3.5 w-3.5" aria-hidden /></span>Запрос получен</span>
        <span className={cn('inline-flex items-center gap-2', request.responseSnapshot ? 'font-medium' : 'text-text-muted')}><MessageSquare className="h-3.5 w-3.5" aria-hidden />{request.responseSnapshot ? 'Ответ отправлен' : 'Ваш ответ'}</span>
        <span className={cn('inline-flex items-center gap-2', request.status === 'accepted' ? 'font-medium text-success-dark' : 'text-text-muted')}><PackageCheck className="h-3.5 w-3.5" aria-hidden />{request.status === 'accepted' ? 'Поставка согласована' : 'Согласование закупщиком'}</span>
      </div>
      {requests.length > 1 && !editable && <div className="max-w-sm"><Select label="История редакций" value={request.id} onChange={(event) => setSelected(Number(event.target.value))}>{requests.map((row) => <option value={row.id} key={row.id}>Редакция {row.revision} · {new Date(row.createdAt).toLocaleDateString('ru-RU')}</option>)}</Select></div>}
      {isHistorical && <Alert variant="warning" title="Вы просматриваете предыдущую редакцию"><Button variant="outline" size="sm" onClick={() => setSelected(latest.id)}>Открыть актуальную редакцию</Button></Alert>}
      {reopened && <Alert variant="warning" title="Уточните ответ">
        <p className="whitespace-pre-wrap break-words">{request.requestSnapshot.publicComment}</p>
        <p className="mt-2">Предыдущие ответы уже подставлены. Исправьте нужные позиции и отправьте ответ.</p>
      </Alert>}
      {!reopened && request.requestSnapshot.publicComment && <details className="group rounded-xl border border-border-subtle border-l-[3px] border-l-brand-yellow bg-brand-white p-4"><summary className="flex cursor-pointer list-none items-start gap-3 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-yellow [&::-webkit-details-marker]:hidden"><MessageSquare className="mt-0.5 h-4 w-4 shrink-0 text-text-muted" aria-hidden /><span className="min-w-0 flex-1"><span className="block text-caption font-semibold">Комментарий закупщика</span><span className="mt-1 block truncate text-caption text-text-muted group-open:hidden">{request.requestSnapshot.publicComment}</span></span><ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-text-muted transition-transform group-open:rotate-180" aria-hidden /></summary><p className="mt-2 whitespace-pre-wrap break-words pl-7 text-body leading-relaxed text-text-muted">{request.requestSnapshot.publicComment}</p></details>}
      {request.decisionReason && <Alert variant="warning" title="Решение закупщика"><p className="whitespace-pre-wrap break-words">{request.decisionReason}</p></Alert>}
      {lateReply && editable && <p className="text-body text-text-muted">Менеджер уже зафиксировал условия. Ваш ответ сохранится для сверки.</p>}
      {editable ? <SupplierResponseForm key={request.id} request={request} onSubmit={async (items, photos) => {
        try { await supplierPortalApi.respond(Number(id), request.id, items, photos); }
        catch (err) {
          // Resolve an ambiguous network result before permitting another submission.
          try {
            const fresh = (await supplierPortalApi.details(Number(id))).requests;
            const saved = fresh.find((row) => row.id === request.id);
            if (saved?.responseSnapshot) { setRequests(fresh); return; }
          } catch { /* Keep the original submission error visible and preserve the local form. */ }
          throw err;
        }
        await load();
      }} /> : <>
        {!isHistorical && request.status === 'awaiting_buyer' && <Alert variant="success" title="Ваш ответ отправлен"><p>Закупщик проверит наличие, цены и предложенные замены. Результат согласования появится в этой заявке.</p></Alert>}
        {!isHistorical && request.status === 'accepted' && <Alert variant="success" title="Поставка согласована"><p>Закупщик принял ваше предложение. Согласованные условия указаны ниже.</p></Alert>}
        {request.status === 'rejected' && !isHistorical && <Alert variant="warning" title="Ответ возвращён на пересогласование">
          <p>Когда будет доступна новая редакция, в ней можно будет исправить ответ.</p>
          <Button variant="outline" size="sm" className="mt-3" onClick={() => { setSelected(null); void load(); }}>Проверить новую редакцию</Button>
        </Alert>}
        {request.status === 'withdrawn' && <Alert variant="info" title="Согласование отозвано"><p>Ответ по этой редакции больше не требуется.</p></Alert>}
        <div className="overflow-hidden rounded-card border border-border-subtle bg-brand-white shadow-sm"><div className="border-b border-border-subtle px-4 py-4 sm:px-5"><h2 className="text-section-title">{request.acceptedSnapshot ? 'Согласованный состав' : 'Состав заявки'}</h2><p className="mt-1 text-caption text-text-muted">{request.responseSnapshot ? 'Ваш ответ и исходные условия закупщика' : 'Исходные условия закупщика'}</p></div>
          <div className="divide-y divide-border-subtle">{request.requestSnapshot.items.map((item, index) => {
            const response = request.responseSnapshot?.find((row) => row.orderItemId === item.orderItemId);
            const accepted = request.acceptedSnapshot?.items.find((row) => row.id === item.orderItemId);
            const variationName = accepted?.variationName ?? item.variationName;
            const variationValue = accepted?.variationValue ?? item.variationValue;
            const absent = response?.availability === 'unavailable';
            const quantity = accepted?.quantity ?? response?.quantity ?? item.quantity;
            const price = accepted?.priceAtPurchase ?? response?.unitPrice ?? item.unitPrice;
            return <section key={item.orderItemId} className="grid gap-3 px-4 py-5 sm:px-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start">
              <div className="flex min-w-0 gap-3"><ProcurementProductThumbnail key={accepted?.productId ?? item.productId} product={{ name: accepted?.name || item.name, image: (accepted ? accepted.image : item.image) ?? undefined }} /><div className="min-w-0"><h3 className="break-words text-body font-semibold">{accepted?.name || item.name}{variationName ? ` · ${variationName}: ${variationValue || ''}` : ''}</h3><p className="mt-1 break-all text-caption text-text-muted">{accepted?.variationSku || accepted?.article || item.variationSku || item.article}</p><p className="mt-1.5 text-caption text-text-muted">Запрошено: {item.quantity} × {formatPriceKZT(Number(item.unitPrice))}</p>{response?.availability === 'replacement' && <p className="mt-2 break-words text-body text-warning-dark">Предложена замена: {response.replacementDescription}</p>}{response?.comment && <p className="mt-2 whitespace-pre-wrap break-words text-body text-text-muted">{response.comment}</p>}</div></div>
              <div className="pl-[3.75rem] lg:pl-0 lg:text-right">{absent ? <span className="text-caption font-medium text-danger-dark">Нет в наличии</span> : <><p className="text-body font-semibold tabular-nums">{quantity} × {formatPriceKZT(Number(price))}</p><p className="mt-1 text-caption text-text-muted">{formatPriceKZT(quantity * Number(price))}</p></>}</div>
              <SupplierReplacementPhoto path={response?.replacementPhoto?.url} />
            </section>;
          })}</div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle bg-surface-page px-5 py-5"><span className="text-body font-medium">{request.acceptedSnapshot ? 'Согласовано к поставке' : request.responseSnapshot ? 'Итого в вашем ответе' : 'Итого по запросу'}</span><span className="text-2xl font-bold tabular-nums tracking-tight">{formatPriceKZT(request.acceptedSnapshot ? Number(request.acceptedSnapshot.totalAmount) : (offeredTotal ?? originalTotal) / 100)}</span></div>
        </div>
        <p className="flex items-start gap-2 text-caption leading-relaxed text-text-muted"><Clock3 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />Для изменения отправленного ответа обратитесь к закупщику. Он вернёт заявку на пересогласование.</p>
      </>}
    </>}
  </SupplierPortalLayout>;
};
