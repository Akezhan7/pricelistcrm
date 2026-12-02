import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Badge, Button, Input, Select, Spinner, Textarea } from './ui';
import { useAuth } from '../context/AuthContext';
import { useConfirmDialog } from '../context/ConfirmDialogContext';
import { toast } from '../context/ToastContext';
import { useProductCatalogSearch } from '../hooks/useProductCatalogSearch';
import ordersApi from '../services/ordersApi';
import productsApi from '../services/productsApi';
import supplierSearchApi from '../services/supplierSearchApi';
import type { Order, Product } from '../types';
import type { SupplierApprovalHistory, SupplierDecision } from '../types/supplierPortal';
import { supplierRequestLabels } from '../types/supplierPortal';
import { formatPriceKZT } from '../utils/format';
import { cn } from '../utils/cn';

export interface SupplierApprovalGate { editBlocked: boolean; advanceBlocked: boolean; whatsappBlocked: boolean }
const apiMessage = (error: unknown) => {
  const value = error as { response?: { data?: { message?: string } }; message?: string };
  return value.response?.data?.message || value.message || 'Не удалось выполнить операцию';
};

function changeTone(delta: number, higherIsBetter: boolean) {
  if (delta === 0) return 'text-brand-black';
  return (delta > 0) === higherIsBetter
    ? 'bg-success-light text-success-dark'
    : 'bg-danger-light text-danger-dark';
}

const ReplacementPicker: React.FC<{ itemId: number; disabled: boolean; onChange: (value: { productId: number; productVariationId: number | null } | null) => void }> = ({ itemId, disabled, onChange }) => {
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Product | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const catalog = useProductCatalogSearch({ enabled: !selected && !disabled && search.trim().length > 0, search });
  return <div className="space-y-3">
    <Input label="Карточка фактического товара" id={`replacement-search-${itemId}`} placeholder="Название или артикул" value={selected ? `${selected.name} · ${selected.article}` : search} disabled={disabled || busy} onChange={(e) => { setSearch(e.target.value); setSelected(null); onChange(null); }} />
    {(error || catalog.error) && <p role="alert" className="text-danger">{error || catalog.error}</p>}
    {catalog.loading && <Spinner />}
    {!selected && catalog.products.map((product) => <button type="button" key={product.id} disabled={busy || disabled} className="block w-full rounded-lg border border-border-subtle px-3 py-3 text-left text-body hover:bg-surface-inset" onClick={async () => {
      setBusy(true); setError('');
      try {
        const [full, variations] = await Promise.all([productsApi.getProductById(product.id), productsApi.getProductVariations(product.id)]);
        setSelected({ ...full, variations }); onChange({ productId: full.id, productVariationId: null });
      }
      catch (err) { setError(apiMessage(err)); } finally { setBusy(false); }
    }}>{product.name} · {product.article}</button>)}
    {!selected && search.trim() && !catalog.loading && !catalog.error && !catalog.products.length && <p className="text-caption text-text-muted">Товар не найден. Создайте карточку обычным способом, затем повторите поиск.</p>}
    {!selected && catalog.hasMore && <Button variant="outline" loading={catalog.loadingMore} onClick={() => void catalog.loadMore()}>Показать ещё</Button>}
    {selected?.variations?.some((variation) => variation.isActive) && <Select label="Вариация замены" id={`replacement-variation-${itemId}`} disabled={disabled} onChange={(e) => onChange({ productId: selected.id, productVariationId: e.target.value ? Number(e.target.value) : null })}>
      <option value="">Основной товар</option>{selected.variations.filter((variation) => variation.isActive).map((variation) => <option key={variation.id} value={variation.id}>{variation.name} · {variation.value}</option>)}
    </Select>}
  </div>;
};

export const SupplierOrderApprovalPanel: React.FC<{ order: Order; onChanged: () => void | Promise<void>; onStateChange: (state: SupplierApprovalGate) => void }> = ({ order, onChanged, onStateChange }) => {
  const { user } = useAuth();
  const { confirm } = useConfirmDialog();
  const canManage = user?.role === 'admin' || user?.role === 'purchase_manager';
  const [history, setHistory] = useState<SupplierApprovalHistory | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [comment, setComment] = useState('');
  const [reason, setReason] = useState('');
  const [replacements, setReplacements] = useState<NonNullable<SupplierDecision['replacements']>>({});
  const [rememberOverrides, setRememberOverrides] = useState<Record<number, number | null>>({});
  const [copied, setCopied] = useState(false);
  const [findingSupplierItem, setFindingSupplierItem] = useState<number>();
  const loadedRequestId = useRef<number | null>(null);
  const request = history?.requests[0];
  const preReceipt = !['Принята на складе', 'Закрыта'].includes(order.status);
  const load = useCallback(async () => {
    setError('');
    try {
      const next = await ordersApi.getSupplierRequests(order.id);
      const nextId = next.requests[0]?.id ?? null;
      if (loadedRequestId.current !== nextId) { setReplacements({}); setRememberOverrides({}); setReason(''); setCopied(false); }
      loadedRequestId.current = nextId;
      setHistory(next);
    }
    catch (err) { setError(apiMessage(err)); }
  }, [order.id]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const active = Boolean(request && ['awaiting_supplier', 'awaiting_buyer', 'rejected'].includes(request.status) && preReceipt);
    const confirmed = request && ['accepted', 'manual', 'manual_internal', 'manual_review'].includes(request.status);
    const editBlocked = active || Boolean(confirmed && preReceipt);
    onStateChange({ editBlocked, advanceBlocked: active, whatsappBlocked: editBlocked && request?.status !== 'awaiting_supplier' });
  }, [request, preReceipt, onStateChange]);
  const publishable = order.type !== 'return' && Boolean(order.supplierId) && Number(order.paidAmount) === 0 && ['Создана', 'Отправлена поставщику', 'Подтверждена', 'Частично подтверждена'].includes(order.status);
  const replacementRows = request?.responseSnapshot?.filter((row) => row.availability === 'replacement') || [];
  const cannotReplace = replacementRows.some((row) => history?.lifecycleItemIds.includes(row.orderItemId));
  const canAccept = !cannotReplace && replacementRows.every((row) => replacements[row.orderItemId]);
  const released = request?.responseSnapshot?.filter((row) => row.availability === 'unavailable' && (history?.linkedProcurementItemIds.includes(row.orderItemId) || history?.lifecycleItemIds.includes(row.orderItemId))) || [];
  const proposedTotal = request?.responseSnapshot?.reduce((sum, row) => sum + (row.availability === 'unavailable' ? 0 : Math.round(Number(row.unitPrice) * 100) * row.quantity), 0);
  const accessUrl = request?.orderId === order.id && request.requestSnapshot.supplierId === order.supplierId ? history?.accessUrl : null;
  const proposals = new Map(request?.responseSnapshot?.map((row) => [row.orderItemId, row]));
  const responseRows = request?.requestSnapshot.items.flatMap((item) => {
    const proposed = proposals.get(item.orderItemId);
    if (!proposed) return [];
    const absent = proposed.availability === 'unavailable';
    const isReplacement = proposed.availability === 'replacement';
    const replacement = replacements[item.orderItemId];
    const proposedPrice = Number(proposed.unitPrice);
    const priceDelta = absent ? 0 : proposedPrice - Number(item.unitPrice);
    const acceptedProduct = isReplacement ? replacement : item;
    const priceProductId = !absent && acceptedProduct && !acceptedProduct.productVariationId
      ? acceptedProduct.productId
      : null;
    return [{
      item, proposed, absent, isReplacement, priceDelta, proposedPrice, priceProductId,
      quantityDelta: proposed.quantity - item.quantity,
    }];
  }) || [];
  const priceOptions = new Map<number, typeof responseRows>();
  for (const row of responseRows) {
    if (row.priceProductId === null) continue;
    const options = priceOptions.get(row.priceProductId) || [];
    options.push(row);
    priceOptions.set(row.priceProductId, options);
  }
  const comparedRows = responseRows.map((row) => {
    const options = row.priceProductId === null ? [] : priceOptions.get(row.priceProductId) || [];
    const conflictingPrices = options.some((option) => option.proposedPrice !== row.proposedPrice);
    const storedOverride = row.priceProductId === null ? undefined : rememberOverrides[row.priceProductId];
    const override = storedOverride === null || options.some((option) => option.item.orderItemId === storedOverride)
      ? storedOverride
      : undefined;
    // The supplier catalog can store only one price per product.
    const selected = override === undefined && !conflictingPrices
      ? options.find((option) => option.priceDelta !== 0)?.item.orderItemId
      : override;
    return { ...row, conflictingPrices, rememberPrice: selected === row.item.orderItemId };
  });
  const rememberSupplierPrices = comparedRows
    .filter(({ rememberPrice }) => rememberPrice)
    .map(({ item }) => item.orderItemId);
  const run = async (action: () => Promise<unknown>) => {
    if (busy) return; setBusy(true); setError('');
    try { await action(); setReplacements({}); setRememberOverrides({}); setReason(''); await load(); await onChanged(); }
    catch (err) { await load(); setError(apiMessage(err)); }
    finally { setBusy(false); }
  };
  const decide = async (action: SupplierDecision['action']) => {
    if (!request) return;
    if (action !== 'accept' && !reason.trim()) { setError('Укажите причину решения'); return; }
    if (!(await confirm({ title: action === 'accept' ? 'Принять ответ поставщика?' : action === 'reject' ? 'Вернуть на пересогласование?' : 'Отозвать согласование?',
      message: action === 'accept'
        ? [
          'Будут изменены состав и сумма заявки.',
          rememberSupplierPrices.length > 0 && 'Отмеченные цены будут сохранены у поставщика.',
          released.length > 0 && 'Исключённые связанные потребности вернутся в закупочный лист.',
        ].filter(Boolean).join(' ')
        : 'Решение и причина сохранятся в истории.',
      confirmLabel: 'Подтвердить',
    }))) return;
    await run(() => ordersApi.decideSupplierRequest(order.id, request.id, {
      action, reason, replacements, rememberSupplierPrices: action === 'accept' ? rememberSupplierPrices : [],
    }));
  };
  return <section className="space-y-4 rounded-xl border border-border-subtle bg-brand-white p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-body-medium">Согласование с поставщиком</h2><Button variant="ghost" size="sm" disabled={busy} onClick={() => void load()}>Обновить</Button></div>
    {error && <p role="alert" className="text-danger">{error}</p>}
    {!history && !error && <Spinner />}
    {history && !request && <p className="text-body text-text-muted">Заявка ещё не опубликована в кабинете поставщика.</p>}
    {request && <>
      <p className="text-body">{supplierRequestLabels[request.status]} · Редакция {request.revision}</p>
      {accessUrl && <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" variant="outline" onClick={async () => { try { await navigator.clipboard.writeText(accessUrl); setCopied(true); } catch { setError('Не удалось скопировать ссылку. Скопируйте адрес из поля ниже'); } }}>{copied ? 'Ссылка скопирована' : 'Скопировать ссылку поставщику'}</Button>
        <input aria-label="Ссылка поставщику" className="min-w-0 flex-1 rounded-lg border border-border-subtle p-2 text-caption" readOnly value={accessUrl} onFocus={(event) => event.target.select()} />
      </div>}
      {request.responseSnapshot && <div className="space-y-3">
        {comparedRows.map(({ item, proposed, absent, isReplacement, priceDelta, quantityDelta, priceProductId, conflictingPrices, rememberPrice }) => {
          const valueStyle = 'inline-block rounded px-1.5 py-0.5 text-body font-medium tabular-nums';
          return <article key={item.orderItemId} aria-label={item.name} className={cn(
            'space-y-3 rounded-lg border p-4', isReplacement ? 'border-warning' : 'border-border-subtle',
          )}>
            <div className="flex flex-wrap items-center gap-2">
              <p className="min-w-0 break-words text-body-medium">{item.name}{item.variationName ? ` · ${item.variationName}: ${item.variationValue || ''}` : ''}</p>
              {isReplacement && <Badge variant="warning">Аналог</Badge>}
              {absent && <Badge variant="danger">Нет в наличии</Badge>}
            </div>
            <dl className="flex flex-wrap gap-x-6 gap-y-2">
              <div>
                <dt className="px-1.5 text-caption text-text-muted">Количество</dt>
                <dd className={cn(valueStyle, changeTone(quantityDelta, true))}>
                  {quantityDelta ? `${item.quantity} → ${proposed.quantity}` : item.quantity}
                </dd>
              </div>
              <div>
                <dt className="px-1.5 text-caption text-text-muted">{absent ? 'Запрошенная цена' : 'Цена за единицу'}</dt>
                <dd className={cn(valueStyle, changeTone(priceDelta, false))}>
                  {priceDelta
                    ? `${formatPriceKZT(Number(item.unitPrice))} → ${formatPriceKZT(Number(proposed.unitPrice))}`
                    : formatPriceKZT(Number(item.unitPrice))}
                </dd>
              </div>
            </dl>
            {proposed.replacementDescription && <p className="break-words text-body-medium text-warning-dark">{proposed.replacementDescription}</p>}
            {proposed.comment && <p className="whitespace-pre-wrap text-body text-text-muted">{proposed.comment}</p>}
            {canManage && absent && request.status === 'accepted' && (
              <Button size="sm" variant="outline" disabled={findingSupplierItem !== undefined}
                loading={findingSupplierItem === item.orderItemId} onClick={async () => {
                  setFindingSupplierItem(item.orderItemId);
                  try {
                    await supplierSearchApi.createFromResponse(item.productId, request.id, item.orderItemId);
                    toast.success('Товар добавлен в срочный поиск поставщиков');
                  } catch (failure) {
                    toast.error(apiMessage(failure));
                  } finally {
                    setFindingSupplierItem(undefined);
                  }
                }}>Найти поставщика</Button>
            )}
            {canManage && request.status === 'awaiting_buyer' && proposed.availability === 'replacement' && (history.lifecycleItemIds.includes(item.orderItemId) ? <p className="text-caption text-danger">Это первичный закуп товара. Отзовите согласование, оформите замену штатным редактированием заявки и опубликуйте новую редакцию.</p> : <ReplacementPicker key={`${request.id}-${item.orderItemId}`} itemId={item.orderItemId} disabled={busy} onChange={(value) => setReplacements((current) => { const next = { ...current }; if (value) next[item.orderItemId] = value; else delete next[item.orderItemId]; return next; })} />)}
            {canManage && request.status === 'awaiting_buyer' && priceProductId !== null && (
              <div className="space-y-1">
                <label className="flex items-center gap-3 text-caption">
                  <input
                    type="checkbox"
                    checked={rememberPrice}
                    disabled={busy}
                    onChange={({ target: { checked } }) => setRememberOverrides((current) => ({
                      ...current, [priceProductId]: checked ? item.orderItemId : null,
                    }))}
                  />
                  Запомнить принятую цену у поставщика
                </label>
                {conflictingPrices && <p className="text-caption text-text-muted">
                  В заявке есть разные цены на этот товар. Выберите одну для сохранения.
                </p>}
              </div>
            )}
          </article>;
        })}
        <div className="flex flex-wrap justify-between gap-3 text-body-medium"><span>Исходная сумма: {formatPriceKZT(request.requestSnapshot.items.reduce((sum, row) => sum + Math.round(Number(row.unitPrice) * 100) * row.quantity, 0) / 100)}</span><span>Предложение: {formatPriceKZT((proposedTotal || 0) / 100)}</span></div>
        {released.length > 0 && <p className="text-caption text-warning-dark">Исключённые связанные позиции ({released.length}) вернутся в закуп. Проверьте оставшуюся потребность.</p>}
      </div>}
      {request.decisionReason && <p className="whitespace-pre-wrap text-body text-text-muted">Причина решения: {request.decisionReason}</p>}
      {canManage && publishable && ['awaiting_supplier', 'awaiting_buyer', 'accepted', 'rejected'].includes(request.status) && <>
        <Textarea label="Причина возврата или отзыва" maxLength={2000} rows={2} disabled={busy} value={reason} onChange={(e) => setReason(e.target.value)} />
        <div className="flex flex-wrap gap-3">{request.status === 'awaiting_buyer' && <><Button loading={busy} disabled={!canAccept} onClick={() => void decide('accept')}>Принять ответ</Button><Button variant="outline" disabled={busy} onClick={() => void decide('reject')}>Вернуть на пересогласование</Button></>}<Button variant="ghost" disabled={busy} onClick={() => void decide('withdraw')}>Отозвать согласование</Button></div>
      </>}
    </>}
    {canManage && publishable && (!request || ['withdrawn', 'rejected', 'superseded'].includes(request.status)) && <div className="space-y-3 border-t border-border-subtle pt-4">
      <Textarea label="Комментарий для поставщика" helperText="Внутренние заметки заявки не отправляются" maxLength={2000} rows={2} value={comment} disabled={busy} onChange={(e) => setComment(e.target.value)} />
      <Button loading={busy} onClick={() => void run(() => ordersApi.publishSupplierRequest(order.id, comment))}>Отправить в кабинет поставщика</Button>
    </div>}
    {!publishable && canManage && <p className="text-caption text-text-muted">Новый раунд доступен только до оплаты, начала сбора и приёмки закупочной заявки с поставщиком.</p>}
    {history && history.requests.length > 0 && <details className="border-t border-border-subtle pt-3">
      <summary className="cursor-pointer text-caption text-text-muted">История согласований</summary>
      <div className="mt-3 space-y-3">{history.requests.map((row) => <div key={row.id} className="space-y-2 rounded-lg bg-surface-inset p-3 text-caption">
        <p>Редакция {row.revision} · {supplierRequestLabels[row.status]}</p>
        <p>Опубликовано: {new Date(row.createdAt).toLocaleString('ru-RU')}{row.publisher ? ` · ${row.publisher.name}` : ''}</p>
        {row.respondedAt && <p>Ответ: {new Date(row.respondedAt).toLocaleString('ru-RU')}{row.respondent ? ` · ${row.respondent.login || 'Поставщик'}` : ''}</p>}
        {row.decisionHistory?.map((event, index) => <p key={index}>
          {{ accept: 'Ответ принят', reject: 'Возвращено на пересогласование', withdraw: 'Согласование отозвано', superseded: 'Опубликована новая редакция' }[event.action] || event.action}
          {' · '}{event.actorName}{' · '}{new Date(event.at).toLocaleString('ru-RU')}{event.reason ? ` · ${event.reason}` : ''}
        </p>)}
        <details><summary className="cursor-pointer">Исходные позиции, ответ и принятый результат</summary>
          {row.requestSnapshot.items.map((item) => {
            const proposed = row.responseSnapshot?.find((answer) => answer.orderItemId === item.orderItemId);
            const accepted = row.acceptedSnapshot?.items.find((answer) => answer.id === item.orderItemId);
            return <div className="mt-3 space-y-1" key={item.orderItemId}>
              <p>{item.name}{item.variationValue ? ` · ${item.variationName}: ${item.variationValue}` : ''} · {item.variationSku || item.article}: {item.quantity} × {item.unitPrice}</p>
              {proposed && <p>Ответ: {proposed.availability === 'unavailable' ? 'нет в наличии' : `${proposed.quantity} × ${proposed.unitPrice}`}{proposed.replacementDescription ? ` · ${proposed.replacementDescription}` : ''}{proposed.comment ? ` · ${proposed.comment}` : ''}</p>}
              {accepted && <p>Принято: {accepted.name}{accepted.variationValue ? ` · ${accepted.variationName}: ${accepted.variationValue}` : ''} · {accepted.variationSku || accepted.article} · {accepted.quantity} × {accepted.priceAtPurchase}</p>}
            </div>;
          })}
          {row.acceptedSnapshot && <p className="mt-3 font-medium">Принятая сумма: {formatPriceKZT(Number(row.acceptedSnapshot.totalAmount))}</p>}
        </details>
      </div>)}</div>
    </details>}
  </section>;
};
