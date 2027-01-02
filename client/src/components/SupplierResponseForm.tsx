import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, MessageSquarePlus, ShieldCheck } from 'lucide-react';
import { Alert, Button, Input, Textarea } from './ui';
import { ProcurementProductThumbnail } from './ProcurementProductThumbnail';
import { SupplierReplacementPhoto } from './SupplierReplacementPhoto';
import { useConfirmDialog } from '../context/ConfirmDialogContext';
import { formatPriceKZT } from '../utils/format';
import { cn } from '../utils/cn';
import type { SupplierRequest, SupplierResponseItem, SupplierResponsePhotos } from '../types/supplierPortal';

const MAX_ORDER_ITEM_QUANTITY = 2147483647;

const availabilityOptions = [
  { value: 'available', label: 'Есть' },
  { value: 'unavailable', label: 'Нет' },
  { value: 'replacement', label: 'Замена' },
] as const;

export const SupplierResponseForm: React.FC<{ request: SupplierRequest; onSubmit: (items: SupplierResponseItem[], photos?: SupplierResponsePhotos) => Promise<void> }> = ({ request, onSubmit }) => {
  const { confirm } = useConfirmDialog();
  const [rows, setRows] = useState<SupplierResponseItem[]>(() => {
    const previous = new Map(request.draftResponse?.map((item) => [item.orderItemId, item]));
    return request.requestSnapshot.items.map((item) => previous.get(item.orderItemId) ?? {
      orderItemId: item.orderItemId, availability: 'available', quantity: item.quantity,
      unitPrice: item.unitPrice, comment: '', replacementDescription: '',
    });
  });
  const [commentsOpen, setCommentsOpen] = useState<number[]>([]);
  const [photos, setPhotos] = useState<SupplierResponsePhotos>({});
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submitting = useRef(false);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const change = (index: number, patch: Partial<SupplierResponseItem>) => {
    setDirty(true);
    setRows((current) => current.map((row, i) => i === index ? { ...row, ...patch } : row));
  };
  const total = rows.reduce((sum, row) => sum + (row.availability === 'unavailable' ? 0 : Math.round(Number(row.unitPrice || 0) * 100) * (Number.isFinite(row.quantity) ? row.quantity : 0)), 0) / 100;
  const available = rows.filter((row) => row.availability !== 'unavailable').length;
  const replacements = rows.filter((row) => row.availability === 'replacement').length;
  const absentCount = rows.length - available;

  return <form className="grid items-start gap-6 pb-28 2xl:grid-cols-[minmax(0,1fr)_17rem] 2xl:pb-0" onSubmit={async (event) => {
    event.preventDefault(); if (submitting.current) return;
    submitting.current = true;
    const valid = rows.every((row) => row.availability === 'unavailable' || (Number.isInteger(row.quantity) && row.quantity > 0 && row.quantity <= MAX_ORDER_ITEM_QUANTITY && /^\d+(?:\.\d{1,2})?$/.test(row.unitPrice) && (row.availability !== 'replacement' || row.replacementDescription.trim())));
    if (!valid) { setError('Проверьте количество, цену и описание каждой замены'); submitting.current = false; return; }
    if (!(await confirm({ title: 'Отправить ответ закупщику?', message: `Итог предложения: ${formatPriceKZT(total)}. После отправки изменение ответа возможно через пересогласование.`, confirmLabel: 'Отправить ответ' }))) { submitting.current = false; return; }
    setBusy(true); setError('');
    try {
      await onSubmit(rows.map(({ replacementPhoto, ...row }) => ({
        ...row, ...(row.availability === 'replacement' && replacementPhoto && { retainReplacementPhoto: true }),
      })), photos);
      setDirty(false);
    } catch (err) { setError((err as Error).message); }
    finally { submitting.current = false; setBusy(false); }
  }}>
    <div className="min-w-0 space-y-4">
      <div className="overflow-hidden rounded-card border border-border-subtle bg-brand-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-4 py-4 sm:px-5"><h2 className="text-section-title">Состав заявки <span className="ml-1 text-body font-normal text-text-muted">{rows.length}</span></h2><span className="text-caption text-text-muted">Укажите фактические условия</span></div>
        <div aria-hidden="true" className="hidden grid-cols-[minmax(0,1fr)_11rem_6rem_7rem_6rem] gap-3 border-b border-border-subtle bg-surface-page px-5 py-3 text-[11px] font-medium text-text-muted lg:grid"><span>Товар / запрос</span><span>Наличие</span><span>Количество</span><span>Цена, ₸</span><span className="text-right">Сумма</span></div>
        <div className="divide-y divide-border-subtle">{request.requestSnapshot.items.map((item, index) => {
          const row = rows[index];
          const absent = row.availability === 'unavailable';
          const changed = absent || row.availability === 'replacement' || row.quantity !== item.quantity || Number(row.unitPrice) !== Number(item.unitPrice);
          const commentOpen = commentsOpen.includes(item.orderItemId);
          const lineTotal = absent ? 0 : row.quantity * Number(row.unitPrice);
          return <section key={item.orderItemId} aria-label={`Позиция ${index + 1}: ${item.name}`} className={cn('grid grid-cols-2 items-start gap-3 px-4 py-5 sm:px-5 lg:grid-cols-[minmax(0,1fr)_11rem_6rem_7rem_6rem]', changed && 'bg-surface-accent/40')}>
            <div className="col-span-2 flex min-w-0 items-start gap-2.5 lg:col-span-1"><ProcurementProductThumbnail product={{ name: item.name, image: item.image ?? undefined }} /><div className="min-w-0"><h3 className="break-words text-body font-semibold leading-snug">{item.name}</h3>{item.variationName && <p className="mt-0.5 text-caption text-text-muted">{item.variationName}: {item.variationValue}</p>}<p className="mt-1 break-all text-[11px] text-text-muted">{item.variationSku || item.article}</p><p className="mt-1.5 text-caption text-text-muted">Запрошено: <span className="tabular-nums text-brand-black">{item.quantity} × {formatPriceKZT(Number(item.unitPrice))}</span></p>{changed && <span className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-warning-dark"><span className="h-1 w-1 rounded-full bg-warning" aria-hidden />Условия изменены</span>}</div></div>
            <div className="col-span-2 lg:col-span-1"><p className="mb-1.5 text-caption font-medium lg:hidden">Наличие</p><div role="radiogroup" aria-label={`Наличие: ${item.name}`} className="grid grid-cols-3 gap-0.5 rounded-lg border border-border-subtle bg-surface-page p-0.5">{availabilityOptions.map(({ value, label }) => <label key={value} className="min-w-0 cursor-pointer">
              <input type="radio" name={`availability-${item.orderItemId}`} aria-label={`${label}: ${item.name}`} value={value} checked={row.availability === value} disabled={busy} className="peer sr-only" onChange={() => change(index, {
                availability: value, quantity: value === 'unavailable' ? 0 : row.quantity || item.quantity,
                ...(absent && value !== 'unavailable' && Number(row.unitPrice) === 0 && { unitPrice: item.unitPrice }),
              })} />
              <span className={cn('flex min-h-11 items-center justify-center rounded-md px-1 text-caption font-medium transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-brand-yellow peer-disabled:cursor-not-allowed peer-disabled:opacity-50', row.availability === value ? value === 'available' ? 'bg-brand-white text-brand-black shadow-sm' : value === 'unavailable' ? 'bg-danger-light text-danger-dark shadow-sm' : 'bg-brand-yellow/20 text-brand-black shadow-sm' : 'text-text-muted hover:bg-brand-white')}>{label}</span>
            </label>)}</div></div>
            {!absent ? <>
              <div><label htmlFor={`quantity-${item.orderItemId}`} className="mb-1.5 block text-caption font-medium lg:sr-only">Количество</label><Input aria-label={`Количество: ${item.name}`} id={`quantity-${item.orderItemId}`} type="number" inputMode="numeric" required min={1} max={MAX_ORDER_ITEM_QUANTITY} step={1} disabled={busy} className={cn('tabular-nums', row.quantity !== item.quantity && 'border-warning/50')} value={Number.isFinite(row.quantity) ? row.quantity : ''} onChange={(event) => change(index, { quantity: event.target.value === '' ? NaN : Number(event.target.value) })} /></div>
              <div><label htmlFor={`price-${item.orderItemId}`} className="mb-1.5 block text-caption font-medium lg:sr-only">Цена, ₸</label><Input aria-label={`Цена: ${item.name}`} id={`price-${item.orderItemId}`} type="number" inputMode="decimal" required min={0} step="0.01" disabled={busy} className={cn('tabular-nums', Number(row.unitPrice) !== Number(item.unitPrice) && 'border-warning/50')} value={row.unitPrice} onChange={(event) => change(index, { unitPrice: event.target.value })} /></div>
            </> : <div className="col-span-2 flex min-h-11 items-center text-caption text-text-muted">Позиция не войдёт в поставку</div>}
            <div className="col-span-2 flex items-center justify-between lg:col-span-1 lg:min-h-11 lg:justify-end"><span className="text-caption text-text-muted lg:hidden">Сумма по позиции</span><span className={cn('text-body font-semibold tabular-nums', absent && 'text-text-muted')}>{Number.isFinite(lineTotal) ? formatPriceKZT(lineTotal) : '—'}</span></div>
            {row.availability === 'replacement' && <div className="col-span-2 grid gap-3 sm:grid-cols-2 lg:col-span-5">
              <Input label="Что предлагаете взамен" aria-label={`Описание замены: ${item.name}`} id={`replacement-${item.orderItemId}`} placeholder="Например: хомут 4×350 вместо 4×300" required maxLength={1000} disabled={busy} value={row.replacementDescription} onChange={(event) => change(index, { replacementDescription: event.target.value })} />
              {photos[item.orderItemId] ? (
                <div className="min-w-0 space-y-1">
                  <p className="break-words text-caption">{photos[item.orderItemId].name}</p>
                  <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => {
                    setPhotos((current) => {
                      const next = { ...current };
                      delete next[item.orderItemId];
                      return next;
                    });
                  }}>Убрать фото</Button>
                </div>
              ) : <div className="min-w-0 space-y-2">
                {row.replacementPhoto && <div className="flex flex-wrap items-center gap-2">
                  <SupplierReplacementPhoto path={row.replacementPhoto.url} />
                  <Button type="button" variant="ghost" size="sm" disabled={busy}
                    onClick={() => change(index, { replacementPhoto: undefined })}>Убрать фото</Button>
                </div>}
                <Input label={row.replacementPhoto ? 'Заменить фото аналога' : 'Фото аналога'}
                  id={`replacement-photo-${item.orderItemId}`} type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (!file) return;
                    change(index, { replacementPhoto: undefined });
                    setPhotos((current) => ({ ...current, [item.orderItemId]: file }));
                  }} />
              </div>}
            </div>}
            <div className="col-span-2 lg:col-span-5"><button type="button" disabled={busy} aria-label={`${commentOpen ? 'Скрыть' : row.comment ? 'Изменить' : 'Добавить'} комментарий: ${item.name}`} aria-expanded={commentOpen} aria-controls={`comment-panel-${item.orderItemId}`} onClick={() => setCommentsOpen((current) => commentOpen ? current.filter((id) => id !== item.orderItemId) : [...current, item.orderItemId])} className="inline-flex min-h-[2.25rem] items-center gap-1.5 rounded-md text-caption text-text-muted hover:text-brand-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-yellow"><MessageSquarePlus className="h-3.5 w-3.5" aria-hidden />{commentOpen ? 'Скрыть комментарий' : row.comment ? 'Комментарий добавлен' : 'Добавить комментарий'}</button>{commentOpen && <div id={`comment-panel-${item.orderItemId}`} className="mt-2"><Textarea aria-label={`Комментарий: ${item.name}`} id={`comment-${item.orderItemId}`} placeholder="Уточнение для закупщика" maxLength={2000} rows={2} disabled={busy} value={row.comment} onChange={(event) => change(index, { comment: event.target.value })} /></div>}</div>
          </section>;
        })}</div>
      </div>
      {error && <Alert variant="error" title="Ответ не отправлен">{error}</Alert>}
    </div>
    <aside className="2xl:sticky 2xl:top-6">
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border-subtle bg-brand-white px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-4px_20px_rgba(0,0,0,0.04)] md:left-64 sm:px-6 2xl:static 2xl:rounded-card 2xl:border 2xl:p-5 2xl:shadow-sm">
        <h2 className="hidden text-section-title 2xl:block">Ваше предложение</h2>
        <div className="hidden space-y-3 border-b border-border-subtle py-5 2xl:block"><div className="flex justify-between text-body"><span className="text-text-muted">К поставке</span><span className="font-medium tabular-nums">{available} из {rows.length}</span></div><div className="flex justify-between text-body"><span className="text-text-muted">На замену</span><span className="font-medium tabular-nums">{replacements}</span></div><div className="flex justify-between text-body"><span className="text-text-muted">Нет в наличии</span><span className="font-medium tabular-nums">{absentCount}</span></div></div>
        <div className="flex items-center justify-between gap-3 2xl:block"><div className="min-w-0 2xl:py-5"><p className="text-[11px] text-text-muted">Итого к поставке</p><p className="mt-0.5 break-words text-lg font-bold tabular-nums tracking-tight sm:text-2xl">{Number.isFinite(total) ? formatPriceKZT(total) : '—'}</p><p className="mt-0.5 hidden text-caption text-text-muted sm:block 2xl:hidden">Позиций: {available} из {rows.length} · замен: {replacements}</p></div><Button type="submit" aria-label="Подтвердить ответ" size="lg" loading={busy} rightIcon={ArrowRight} className="shrink-0 2xl:w-full"><span className="sm:hidden">Отправить</span><span className="hidden sm:inline">Подтвердить ответ</span></Button></div>
        <p className="mt-4 hidden items-start gap-2 text-caption leading-relaxed text-text-muted 2xl:flex"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />Закупщик проверит ваши изменения и согласует итоговую поставку.</p>
      </div>
      <p className="hidden items-center gap-1.5 px-1 pt-3 text-caption text-text-muted 2xl:flex"><Check className="h-3.5 w-3.5" aria-hidden />Ответ отправляется после подтверждения</p>
    </aside>
  </form>;
};
