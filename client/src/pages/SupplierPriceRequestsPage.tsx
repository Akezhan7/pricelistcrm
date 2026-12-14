import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Layout } from '../components/Layout';
import { ProcurementProductThumbnail } from '../components/ProcurementProductThumbnail';
import { SupplierPriceRequestList } from '../components/SupplierPriceRequestList';
import { SupplierReplacementPhoto } from '../components/SupplierReplacementPhoto';
import { Alert, Badge, Button, Input, Spinner } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useConfirmDialog } from '../context/ConfirmDialogContext';
import { useToast } from '../context/ToastContext';
import { useProductCatalogSearch } from '../hooks/useProductCatalogSearch';
import categoryApi from '../services/categoryApi';
import { supplierPriceRequestsApi } from '../services/supplierPriceRequestsApi';
import type { Category, Product, Supplier } from '../types';
import { priceRequestLabels, type PriceRequestsPage, type SupplierPriceRequest } from '../types/supplierPriceRequests';
import { formatPriceKZT } from '../utils/format';

function message(error: unknown) {
  const value = error as { response?: { data?: { message?: string } }; message?: string };
  return value.response?.data?.message || value.message || 'Не удалось выполнить действие';
}

function PriceRequestComposer({ supplierId, onCreated, onCancel }: {
  supplierId: number;
  onCreated: (request: SupplierPriceRequest) => void;
  onCancel: () => void;
}) {
  const [search, setSearch] = useState('');
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoryIds, setCategoryIds] = useState<number[]>([]);
  const [selected, setSelected] = useState<Product[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [categoriesError, setCategoriesError] = useState('');
  const catalog = useProductCatalogSearch({ enabled: true, search, categoryIds });
  const { confirm } = useConfirmDialog();
  useEffect(() => {
    let active = true;
    categoryApi.getCategories({ isActive: true }).then((data) => { if (active) setCategories(data); })
      .catch((failure) => { if (active) setCategoriesError(message(failure)); });
    return () => { active = false; };
  }, []);

  const create = async () => {
    if (!selected.length || busy) return;
    if (!(await confirm({ title: 'Отправить запрос цен?', message: `Поставщик увидит в кабинете выбранные позиции (${selected.length}).`, confirmLabel: 'Отправить' }))) return;
    setBusy(true);
    setError('');
    try { onCreated(await supplierPriceRequestsApi.create(supplierId, selected.map(({ id }) => id))); }
    catch (failure) { setError(message(failure)); }
    finally { setBusy(false); }
  };

  const toggle = (product: Product) => setSelected((current) => current.some(({ id }) => id === product.id)
    ? current.filter(({ id }) => id !== product.id)
    : [...current, product]);

  return <section className="space-y-4 rounded-card border border-border-subtle bg-brand-white p-4 sm:p-5">
    <h2 className="text-section-title">Новый запрос цен</h2>
    <Input label="Найти товар" value={search} onChange={(event) => setSearch(event.target.value)} />
    {categoriesError && <Alert variant="error">{categoriesError}</Alert>}
    {categories.length > 0 && <details className="rounded-lg border border-border-subtle p-3">
      <summary className="cursor-pointer font-medium">Категории{categoryIds.length > 0 && ` · ${categoryIds.length}`}</summary>
      <div className="mt-2 grid max-h-56 overflow-y-auto sm:grid-cols-2">
        {categories.map(({ id, name }) => <label key={id} className="flex min-h-11 items-center gap-2 text-body">
          <input type="checkbox" checked={categoryIds.includes(id)} onChange={(event) => {
            const checked = event.target.checked;
            setCategoryIds((current) => checked ? [...current, id] : current.filter((value) => value !== id));
          }} />
          {name}
        </label>)}
      </div>
    </details>}
    {selected.length > 0 && <details className="rounded-lg border border-border-subtle p-3">
      <summary className="cursor-pointer font-medium">Выбрано {selected.length} из 100</summary>
      <ul className="mt-2 divide-y divide-border-subtle">
        {selected.map((product) => <li key={product.id} className="flex items-center justify-between gap-2 py-1.5">
          <span className="min-w-0 break-words text-body">{product.name} · {product.article}</span>
          <Button size="sm" variant="ghost" onClick={() => toggle(product)} aria-label={`Убрать ${product.name}`}>Убрать</Button>
        </li>)}
      </ul>
    </details>}
    {catalog.error && <Alert variant="error">{catalog.error}</Alert>}
    {catalog.loading ? <Spinner /> : <ul className="divide-y divide-border-subtle">
      {catalog.products.map((product) => {
        const checked = selected.some(({ id }) => id === product.id);
        return <li key={product.id}><label className="flex min-h-14 cursor-pointer items-center gap-3 py-2">
          <input type="checkbox" checked={checked} disabled={busy || (!checked && selected.length === 100)} onChange={() => toggle(product)} />
          <ProcurementProductThumbnail product={product} />
          <span className="min-w-0 break-words text-body">{product.name}<span className="block text-caption text-text-muted">{product.article}</span></span>
        </label></li>;
      })}
    </ul>}
    {!catalog.loading && !catalog.error && !catalog.products.length && <p className="text-body text-text-muted">Товары не найдены</p>}
    {catalog.hasMore && <Button variant="outline" loading={catalog.loadingMore} onClick={() => void catalog.loadMore()}>Показать ещё</Button>}
    {error && <Alert variant="error">{error}</Alert>}
    <div className="flex flex-wrap gap-2"><Button loading={busy} disabled={!selected.length} onClick={() => void create()}>Отправить запрос</Button><Button variant="outline" disabled={busy} onClick={onCancel}>Отмена</Button></div>
  </section>;
}

function ReplacementPicker({ originalId, onSelect }: { originalId: number; onSelect: (product: Product) => void }) {
  const [search, setSearch] = useState('');
  const catalog = useProductCatalogSearch({ enabled: Boolean(search.trim()), search, limit: 10 });
  return <div className="space-y-2">
    <Input label="Найти карточку аналога" value={search} onChange={(event) => setSearch(event.target.value)} />
    {catalog.loading && <Spinner />}
    {catalog.error && <Alert variant="error">{catalog.error}</Alert>}
    {catalog.products.filter(({ id }) => id !== originalId).map((product) => <button key={product.id} type="button"
      className="block min-h-11 w-full rounded-lg border border-border-subtle px-3 text-left text-body hover:bg-surface-inset"
      onClick={() => onSelect(product)}>{product.name} · {product.article}</button>)}
    {catalog.hasMore && <Button size="sm" variant="outline" loading={catalog.loadingMore} onClick={() => void catalog.loadMore()}>Показать ещё</Button>}
  </div>;
}

function PriceRequestReview({ supplier, request, onReviewed }: {
  supplier: Supplier;
  request: SupplierPriceRequest;
  onReviewed: (request: SupplierPriceRequest) => void;
}) {
  const [selected, setSelected] = useState<number[]>([]);
  const [replacements, setReplacements] = useState<Partial<Record<number, Product>>>({});
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const { confirm } = useConfirmDialog();
  const answers = new Map(request.response?.map((row) => [row.productId, row]));
  const accepted = new Map(request.approvedItems?.map((row) => [row.requestedProductId, row]));
  const reviewing = request.status === 'awaiting_review';
  const mediaPhone = (supplier.whatsapp || supplier.phone || '').replace(/\D/g, '');

  const review = async (closeOnly = false) => {
    if (busy) return;
    const selections = closeOnly ? [] : selected.map((productId) => ({
      productId, replacementProductId: replacements[productId]?.id,
    }));
    const label = closeOnly ? 'Закрыть без утверждения' : 'Утвердить отмеченные цены';
    if (!(await confirm({ title: `${label}?`, message: closeOnly ? 'Ответ останется в истории запроса.' : `Сохранятся предложения по ${selections.length} позициям.`, confirmLabel: label }))) return;
    setBusy(true);
    try {
      const updated = await supplierPriceRequestsApi.approve(supplier.id, request.id, selections);
      onReviewed({ ...updated, accessUrl: request.accessUrl });
      toast.success(closeOnly ? 'Запрос закрыт' : 'Цены утверждены');
    } catch (failure) { toast.error(message(failure)); }
    finally { setBusy(false); }
  };

  return <section className="space-y-4">
    <div className="flex flex-wrap items-center gap-2"><h2 className="text-section-title">Запрос №{request.id}</h2><Badge>{priceRequestLabels[request.status]}</Badge></div>
    {request.status === 'awaiting_supplier' && request.accessUrl && <div className="space-y-2 rounded-card border border-border-subtle bg-brand-white p-4">
      <Input label="Ссылка поставщику" value={request.accessUrl} readOnly onFocus={(event) => event.target.select()} />
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={async () => {
          try { await navigator.clipboard.writeText(request.accessUrl!); toast.success('Ссылка скопирована'); }
          catch { toast.warning('Скопируйте ссылку из поля'); }
        }}>Скопировать ссылку</Button>
        {mediaPhone && <a className="inline-flex min-h-11 items-center rounded-lg border border-border-subtle px-4 text-body font-medium"
          href={`https://wa.me/${mediaPhone}?text=${encodeURIComponent('Здравствуйте! Просим указать цены по подборке товаров: ' + request.accessUrl)}`}
          target="_blank" rel="noreferrer">Открыть WhatsApp</a>}
      </div>
    </div>}
    <ul className="divide-y divide-border-subtle rounded-card border border-border-subtle bg-brand-white">
      {request.items.map((item) => {
        const answer = answers.get(item.productId);
        const approved = accepted.get(item.productId);
        const checked = selected.includes(item.productId);
        const replacement = replacements[item.productId];
        return <li key={item.productId} className="space-y-3 p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex min-w-0 items-center gap-3">
              <ProcurementProductThumbnail product={{ name: item.name, image: item.image ?? undefined }} />
              <div className="min-w-0 break-words"><p className="text-body-medium">{item.name}</p><p className="text-caption text-text-muted">{item.article}</p></div>
            </div>
            <div className="text-body">{answer?.price ? formatPriceKZT(Number(answer.price)) : answer?.kind === 'unavailable' ? 'Нет в наличии' : 'Нет ответа'}</div>
          </div>
          {answer?.kind === 'replacement' && <div className="space-y-1">
            <p className="break-words text-body text-warning-dark">{answer.description}</p>
            <SupplierReplacementPhoto path={answer.replacementPhoto?.url} />
          </div>}
          {approved && <Badge variant="success">Утверждена цена{approved.productId !== item.productId && ' для аналога'}</Badge>}
          {reviewing && answer?.price && <>
            <label className="flex min-h-11 items-center gap-2 text-body">
              <input type="checkbox" checked={checked} disabled={busy} onChange={(event) => {
                const enabled = event.target.checked;
                setSelected((current) => enabled ? [...current, item.productId] : current.filter((id) => id !== item.productId));
              }} />
              Утвердить {item.name}
            </label>
            {checked && answer.kind === 'replacement' && (replacement ? (
              <div className="flex flex-wrap items-center gap-2 text-body">{replacement.name} · {replacement.article}
                <Button size="sm" variant="outline" onClick={() => setReplacements((current) => ({ ...current, [item.productId]: undefined }))}>Изменить карточку</Button>
              </div>
            ) : <ReplacementPicker originalId={item.productId} onSelect={(product) => setReplacements((current) => ({ ...current, [item.productId]: product }))} />)}
          </>}
        </li>;
      })}
    </ul>
    {reviewing && <div className="flex flex-wrap gap-2">
      <Button loading={busy} disabled={!selected.length || selected.some((id) => answers.get(id)?.kind === 'replacement' && !replacements[id])}
        onClick={() => void review()}>Утвердить выбранные ({selected.length})</Button>
      <Button variant="outline" disabled={busy} onClick={() => void review(true)}>Закрыть без утверждения</Button>
    </div>}
  </section>;
}

export function SupplierPriceRequestsPage() {
  const { id, requestId } = useParams();
  const supplierId = Number(id);
  const base = `/suppliers/${id}/price-requests`;
  const navigate = useNavigate();
  const { user } = useAuth();
  const allowed = user?.role === 'admin' || user?.role === 'purchase_manager';
  const [supplier, setSupplier] = useState<Supplier>();
  const [list, setList] = useState<PriceRequestsPage>();
  const [detail, setDetail] = useState<SupplierPriceRequest>();
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!allowed) return;
    let active = true;
    setError('');
    setDetail(undefined);
    setList(undefined);
    Promise.all([
      supplierPriceRequestsApi.supplier(supplierId),
      requestId ? supplierPriceRequestsApi.detail(supplierId, Number(requestId)) : supplierPriceRequestsApi.list(supplierId, page),
    ]).then(([result, view]) => {
      if (!active) return;
      setSupplier(result.supplier);
      if ('requests' in view) setList(view);
      else setDetail(view);
    }).catch((failure) => { if (active) setError(message(failure)); });
    return () => { active = false; };
  }, [allowed, supplierId, requestId, page]);

  return <Layout><section className="mx-auto max-w-4xl space-y-4">
    <Link to={requestId ? base : `/suppliers/${id}`} className="inline-flex min-h-11 items-center text-body font-medium hover:underline">{requestId ? 'К запросам цен' : 'К поставщику'}</Link>
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h1 className="text-h1">Запросы цен</h1>{supplier && <p className="text-body text-text-muted">{supplier.name}</p>}</div>
      {allowed && supplier && !requestId && !creating && <Button onClick={() => setCreating(true)}>Новый запрос</Button>}
    </div>
    {!allowed && <Alert variant="error">Запросы цен доступны закупщику и администратору</Alert>}
    {error && <Alert variant="error">{error}</Alert>}
    {allowed && !error && !detail && !list && <Spinner />}
    {list && creating && <PriceRequestComposer supplierId={supplierId} onCreated={(request) => {
      setCreating(false);
      setPage(1);
      navigate(`${base}/${request.id}`);
    }} onCancel={() => setCreating(false)} />}
    {list && !creating && <SupplierPriceRequestList data={list} linkFor={(value) => `${base}/${value}`} onPage={setPage} />}
    {detail && supplier && <PriceRequestReview key={detail.id} request={detail} supplier={supplier} onReviewed={setDetail} />}
  </section></Layout>;
}
