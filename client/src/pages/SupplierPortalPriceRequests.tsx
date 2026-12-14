import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ProcurementProductThumbnail } from '../components/ProcurementProductThumbnail';
import { SupplierPortalLayout } from '../components/SupplierPortalLayout';
import { SupplierPriceRequestList } from '../components/SupplierPriceRequestList';
import { SupplierReplacementPhoto } from '../components/SupplierReplacementPhoto';
import { Alert, Badge, Button, Input, Select, Spinner, Textarea } from '../components/ui';
import { useConfirmDialog } from '../context/ConfirmDialogContext';
import { useSupplierPortalAuth } from '../context/SupplierPortalAuthContext';
import { supplierPriceRequestsApi } from '../services/supplierPriceRequestsApi';
import type { SupplierResponsePhotos } from '../types/supplierPortal';
import { priceRequestLabels, type PriceProposal, type PriceRequestsPage, type SupplierPriceRequest } from '../types/supplierPriceRequests';
import { formatPriceKZT } from '../utils/format';

const portalPath = '/supplier/price-requests';

function PriceRequestResponse({ request, onSent }: { request: SupplierPriceRequest; onSent: (updated: SupplierPriceRequest) => void }) {
  const [rows, setRows] = useState<Partial<Record<number, PriceProposal>>>({});
  const [photos, setPhotos] = useState<SupplierResponsePhotos>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { confirm } = useConfirmDialog();
  const saved = new Map(request.response?.map((row) => [row.productId, row]));
  const editable = request.status === 'awaiting_supplier';
  const update = (id: number, patch: Partial<PriceProposal>) => setRows((current) => ({
    ...current, [id]: { ...(current[id] ?? { productId: id, kind: 'price', price: '', description: '' }), ...patch },
  }));

  const submit = async () => {
    if (busy) return;
    const items = Object.values(rows).flatMap((row) => row ? [{
      ...row, price: row.kind === 'unavailable' ? null : (row.price || '').trim().replace(',', '.'),
    }] : []);
    const valid = items.length > 0 && items.every((row) => row.kind === 'unavailable' || (
      /^\d+(?:\.\d{1,2})?$/.test(row.price || '') && Number(row.price) > 0
      && Number(row.price) <= 99999999.99 && (row.kind !== 'replacement' || row.description.trim())
    ));
    if (!valid) { setError('Укажите цену или наличие хотя бы по одной позиции. Для аналога добавьте характеристики.'); return; }
    const attachments = items.filter((row) => row.kind === 'replacement' && photos[row.productId]);
    if (attachments.length > 20 || attachments.some((row) => photos[row.productId].size > 5 * 1024 * 1024)) {
      setError('Можно отправить до 20 фото, каждое до 5 МБ');
      return;
    }
    if (!(await confirm({ title: 'Отправить ответ?', message: 'В ответ войдут только заполненные позиции.', confirmLabel: 'Отправить ответ' }))) return;
    setBusy(true);
    setError('');
    try { onSent(await supplierPriceRequestsApi.respond(request.id, items, photos)); }
    catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  };

  return <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
    <div className="flex flex-wrap items-center gap-2"><h1 className="text-h1">Запрос цен №{request.id}</h1><Badge>{priceRequestLabels[request.status]}</Badge></div>
    {editable && <p className="text-body text-text-muted">Ответьте по тем позициям, по которым можете дать предложение.</p>}
    <ul className="divide-y divide-border-subtle rounded-card border border-border-subtle bg-brand-white">
      {request.items.map((item) => {
        const row = rows[item.productId];
        const answer = saved.get(item.productId);
        return <li key={item.productId} className="space-y-3 p-4 sm:p-5">
          <div className="flex items-center gap-3">
            <ProcurementProductThumbnail product={{ name: item.name, image: item.image ?? undefined }} />
            <div className="min-w-0 break-words"><p className="text-body-medium">{item.name}</p><p className="text-caption text-text-muted">{item.article}</p></div>
          </div>
          {editable ? <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Select label="Предложение" aria-label={'Предложение по товару ' + item.name} value={row?.kind || ''} disabled={busy}
                onChange={(event) => {
                  const kind = event.target.value as PriceProposal['kind'] | '';
                  if (kind) update(item.productId, { kind });
                  else setRows((current) => { const next = { ...current }; delete next[item.productId]; return next; });
                }}>
                <option value="">Пропустить позицию</option>
                <option value="price">Предложить цену</option>
                <option value="unavailable">Нет в наличии</option>
                <option value="replacement">Предложить аналог</option>
              </Select>
              {row && row.kind !== 'unavailable' && <Input label="Цена за единицу, ₸" inputMode="decimal" value={row.price ?? ''} disabled={busy}
                onChange={(event) => update(item.productId, { price: event.target.value })} />}
            </div>
            {row?.kind === 'replacement' && <div className="space-y-3">
              <Textarea label="Название и характеристики аналога" maxLength={1000} value={row.description} disabled={busy}
                onChange={(event) => update(item.productId, { description: event.target.value })} />
              {photos[item.productId] ? <div className="flex flex-wrap items-center gap-2">
                <p className="break-words text-caption">{photos[item.productId].name}</p>
                <Button type="button" variant="ghost" disabled={busy} onClick={() => {
                  setPhotos((current) => { const next = { ...current }; delete next[item.productId]; return next; });
                }}>Убрать фото</Button>
              </div> : <Input label="Фото аналога" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy}
                onChange={(event) => { const file = event.target.files?.[0]; if (file) setPhotos((current) => ({ ...current, [item.productId]: file })); }} />}
            </div>}
          </> : <div className="space-y-2">
            <p className="text-body">{answer?.price ? formatPriceKZT(Number(answer.price)) : answer?.kind === 'unavailable' ? 'Нет в наличии' : 'Без ответа'}</p>
            {answer?.description && <p className="break-words text-body text-text-muted">{answer.description}</p>}
            <SupplierReplacementPhoto path={answer?.replacementPhoto?.url} />
          </div>}
        </li>;
      })}
    </ul>
    {error && <Alert variant="error">{error}</Alert>}
    {editable && <Button type="submit" loading={busy}>Отправить ответ</Button>}
  </form>;
}

export function SupplierPortalPriceRequests() {
  const { id } = useParams();
  const { account } = useSupplierPortalAuth();
  const accountId = account?.id;
  const [page, setPage] = useState(1);
  const [list, setList] = useState<PriceRequestsPage>();
  const [request, setRequest] = useState<SupplierPriceRequest>();
  const [error, setError] = useState('');
  useEffect(() => {
    if (!accountId) return;
    let active = true;
    setList(undefined);
    setRequest(undefined);
    setError('');
    const pending = id ? supplierPriceRequestsApi.portalDetail(Number(id)) : supplierPriceRequestsApi.portalList(page);
    pending.then((data) => {
      if (!active) return;
      if ('requests' in data) setList(data);
      else setRequest(data);
    }).catch((failure) => { if (active) setError((failure as Error).message); });
    return () => { active = false; };
  }, [accountId, id, page]);

  return <SupplierPortalLayout>
    {id ? <Link to={portalPath} className="inline-flex min-h-11 items-center text-body font-medium hover:underline">К запросам цен</Link> : <h1 className="text-h1">Запросы цен</h1>}
    {error && <Alert variant="error">{error}</Alert>}
    {!error && !list && !request && <Spinner />}
    {list && <SupplierPriceRequestList data={list} linkFor={(value) => portalPath + '/' + value} onPage={setPage} />}
    {request && <PriceRequestResponse key={request.id} request={request} onSent={setRequest} />}
  </SupplierPortalLayout>;
}
