import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, PackageSearch, Plus, Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ProcurementProductThumbnail } from './ProcurementProductThumbnail';
import { SupplierSearchOfferForm } from './SupplierSearchOfferForm';
import { Alert, Badge, Button, EmptyState, Input, Modal, Pagination, Select, Spinner } from './ui';
import { useConfirmDialog } from '../context/ConfirmDialogContext';
import { useToast } from '../context/ToastContext';
import productsApi from '../services/productsApi';
import supplierSearchApi, {
  getSearchError, type SearchPriority, type SearchProduct, type SearchTask, type SearchTaskDetails, type SearchTasks,
} from '../services/supplierSearchApi';
import { cn } from '../utils/cn';
import { formatPriceKZT } from '../utils/format';
import getImageUrl from '../utils/image';

const priorities = [
  { value: 'urgent', label: 'Срочно сегодня' },
  { value: 'regular', label: 'Несрочно' },
] as const;
const dateFormatter = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Asia/Qyzylorda', year: 'numeric', month: 'short', day: 'numeric',
});
const formatDate = (date: string) => dateFormatter.format(new Date(date));

function SearchTaskCreate({ onCreated }: { onCreated: () => void }) {
  const toast = useToast();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<{ query: string; products: SearchProduct[] }>();
  const [error, setError] = useState('');
  const [savingId, setSavingId] = useState<number | null>(null);
  const search = query.trim();
  const visible = results?.query === search ? results.products : null;

  useEffect(() => {
    if (search.length < 2) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const products = await productsApi.getProducts({ search, limit: 12, isActive: true });
        if (active) setResults({ query: search, products });
      } catch {
        if (active) setError('Не удалось найти товары');
      }
    }, 280);
    return () => { active = false; window.clearTimeout(timer); };
  }, [search]);

  const add = async (productId: number) => {
    setSavingId(productId);
    try {
      await supplierSearchApi.create(productId);
      toast.success('Задача поиска сохранена');
      onCreated();
    } catch (saveError) {
      setError(getSearchError(saveError, 'Не удалось добавить задачу'));
    } finally {
      setSavingId(null);
    }
  };

  return (
    <section className="space-y-2 rounded-lg border border-border-subtle p-3">
      <Input id="supplier-search-product" label="Товар из CRM" leftIcon={Search}
        placeholder="Название или артикул" value={query}
        onChange={(event) => { setQuery(event.target.value); setError(''); }} />
      {error && <Alert variant="error">{error}</Alert>}
      {search.length >= 2 && !error && !visible && <p role="status" className="text-caption text-text-muted">Поиск товаров…</p>}
      {visible?.length === 0 && <p className="text-caption text-text-muted">Товары не найдены</p>}
      {!!visible?.length && (
        <ul className="max-h-72 divide-y divide-border-subtle overflow-y-auto">
          {visible.map((product) => (
            <li className="flex items-center gap-2 py-2" key={product.id}>
              <ProcurementProductThumbnail product={product} />
              <div className="min-w-0 flex-1 break-words">
                <p className="text-body font-medium">{product.internalName || product.name}</p>
                <p className="text-caption text-text-muted">{product.article}</p>
              </div>
              <Button variant="outline" size="lg" loading={savingId === product.id} disabled={savingId !== null}
                aria-label={`Добавить задачу для ${product.internalName || product.name}`} onClick={() => void add(product.id)}>
                <Plus size={18} aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function SearchPhotos({ images, name }: { images: string[]; name: string }) {
  const [index, setIndex] = useState(0);
  const slide = getImageUrl(images[index]);
  if (!slide) return null;
  return (
    <div className="space-y-2">
      <a href={slide} target="_blank" rel="noreferrer" className="flex h-40 justify-center overflow-hidden rounded-lg bg-surface-inset sm:h-56">
        <img className="h-full max-w-full object-contain" src={slide} alt={`${name}, фото ${index + 1}`} />
      </a>
      {images.length > 1 && (
        <div className="flex items-center justify-center gap-3">
          <Button variant="outline" size="lg" aria-label="Предыдущее фото" onClick={() => setIndex((index + images.length - 1) % images.length)}>
            <ChevronLeft size={18} aria-hidden />
          </Button>
          <span className="text-caption tabular-nums text-text-muted">{index + 1} из {images.length}</span>
          <Button variant="outline" size="lg" aria-label="Следующее фото" onClick={() => setIndex((index + 1) % images.length)}>
            <ChevronRight size={18} aria-hidden />
          </Button>
        </div>
      )}
    </div>
  );
}

function SearchPurchase({ task, onOrder }: { task: SearchTaskDetails; onOrder: () => void }) {
  const toast = useToast();
  const [supplierId, setSupplierId] = useState('');
  const [quantity, setQuantity] = useState(String(task.requestedQuantity || 1));
  const [price, setPrice] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!supplierId || busy) return;
    setBusy(true);
    setError('');
    try {
      const order = await supplierSearchApi.purchase(task.id, { supplierId: Number(supplierId), quantity: Number(quantity), price });
      toast.success(`Заявка ${order.orderNumber} оформлена`);
      onOrder();
    } catch (failure) {
      setError(getSearchError(failure, 'Не удалось оформить закупку'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3 rounded-lg border border-border-subtle p-3">
      <Select label="Поставщик для закупа" required value={supplierId} onChange={(event) => {
        const id = event.target.value;
        setSupplierId(id);
        setPrice(String(task.suppliers.find((supplier) => supplier.id === Number(id))?.price ?? ''));
      }}>
        <option value="">Выберите поставщика</option>
        {task.suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
      </Select>
      <div className="grid grid-cols-2 gap-2">
        <Input id="search-purchase-quantity" label="Количество, шт." type="number" inputMode="numeric"
          min="1" step="1" required value={quantity} onChange={(event) => setQuantity(event.target.value)} />
        <Input id="search-purchase-price" label="Цена за единицу, ₸" type="number" inputMode="decimal" min="0"
          max="99999999.99" step="0.01" required value={price} onChange={(event) => setPrice(event.target.value)} />
      </div>
      {error && <Alert variant="error">{error}</Alert>}
      <Button type="submit" size="lg" disabled={!supplierId} loading={busy}>Закупить</Button>
    </form>
  );
}

function SearchDetails({ id, manager, onBack, onChanged }: {
  id: number;
  manager: boolean;
  onBack: () => void;
  onChanged: () => void;
}) {
  const { confirm } = useConfirmDialog();
  const toast = useToast();
  const [task, setTask] = useState<SearchTaskDetails>();
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [adding, setAdding] = useState(false);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    supplierSearchApi.details(id, controller.signal).then((value) => {
      if (!controller.signal.aborted) { setTask(value); setError(''); }
    }).catch((failure) => {
      if (!controller.signal.aborted) setError(getSearchError(failure, 'Не удалось открыть задачу'));
    });
    return () => controller.abort();
  }, [id, revision]);

  const refresh = () => setRevision((current) => current + 1);
  const close = async () => {
    if (!await confirm({ title: 'Закрыть задачу поиска?', message: 'Она останется в истории.', confirmLabel: 'Готово' })) return;
    setClosing(true);
    try {
      await supplierSearchApi.close(id);
      toast.success('Задача закрыта');
      onChanged();
      onBack();
    } catch (failure) {
      toast.error(getSearchError(failure, 'Не удалось закрыть задачу'));
    } finally {
      setClosing(false);
    }
  };

  return (
    <div className="space-y-4">
      <Button variant="ghost" leftIcon={ChevronLeft} onClick={onBack}>К списку</Button>
      {error && (
        <Alert variant="error">
          {error} <button type="button" className="font-medium underline" onClick={refresh}>Повторить</button>
        </Alert>
      )}
      {!task && !error && <div className="flex justify-center py-8"><Spinner color="brand" /></div>}
      {task && (
        <>
          <div>
            <h3 className="break-words text-section-title">{task.product.internalName || task.product.name}</h3>
            <p className="mt-1 break-words text-caption text-text-muted">{task.product.article}</p>
            {task.variation && <p className="mt-1 text-body">{task.variation.name} · {task.variation.value}</p>}
            <p className="mt-1 text-caption text-text-muted">
              Создана {formatDate(task.createdAt)}
              {task.promotedAt && ` · Срочная с ${formatDate(task.promotedAt)}`}
              {task.closedAt && ` · Закрыта ${formatDate(task.closedAt)}`}
            </p>
          </div>
          <SearchPhotos images={task.images} name={task.product.name} />
          {task.lastPurchase && (
            <p className="rounded-lg bg-surface-inset p-3 text-body">
              Последний закуп у {task.lastPurchase.supplier} · {formatPriceKZT(Number(task.lastPurchase.price))}
            </p>
          )}
          <div className="space-y-2">
            <h4 className="text-body font-semibold">Поставщики товара</h4>
            {!task.suppliers.length && <p className="text-caption text-text-muted">Поставщики пока отсутствуют</p>}
            {task.suppliers.length > 0 && (
              <ul className="divide-y divide-border-subtle rounded-lg border border-border-subtle px-3">
                {task.suppliers.map((supplier) => (
                  <li className="flex flex-wrap items-start justify-between gap-2 py-2.5" key={supplier.id}>
                    <div className="min-w-0 break-words">
                      <p className="text-body font-medium">{supplier.name}</p>
                      <p className="text-caption text-text-muted">{supplier.address}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 text-caption">
                      {supplier.price != null && <span className="font-semibold">{formatPriceKZT(Number(supplier.price))}</span>}
                      <a className="inline-flex min-h-8 items-center underline"
                        href={`tel:${supplier.phone.replace(/[^+\d]/g, '')}`}>{supplier.phone}</a>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {!task.closedAt && (adding ? (
            <SupplierSearchOfferForm taskId={task.id} onCancel={() => setAdding(false)} onSaved={() => {
              setAdding(false); refresh(); toast.success('Поставщик привязан к товару');
            }} />
          ) : <Button variant="outline" size="lg" leftIcon={Plus} onClick={() => setAdding(true)}>Добавить поставщика</Button>)}
          {task.purchaseOrder && (
            <Link to={`/orders/${task.purchaseOrder.id}`} className="block text-body font-medium underline">
              Заявка {task.purchaseOrder.orderNumber}
            </Link>
          )}
          {!task.closedAt && manager && (
            <div className="space-y-3">
              {!task.purchaseOrder && task.suppliers.length > 0 && <SearchPurchase task={task} onOrder={refresh} />}
              <Button variant="outline" size="lg" loading={closing} onClick={() => void close()}>Готово</Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function SupplierSearchPanel({ manager, defaultOpen = false, onClose }: {
  manager: boolean;
  defaultOpen?: boolean;
  onClose?: () => void;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [priority, setPriority] = useState<SearchPriority>('urgent');
  const [closed, setClosed] = useState(false);
  const [creating, setCreating] = useState(false);
  const [selectedId, setSelectedId] = useState<number>();
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ key: string; data: SearchTasks }>();
  const [failedKey, setFailedKey] = useState('');
  const key = `${priority}-${closed}-${page}`;
  const data = result?.key === key ? result.data : undefined;
  const refresh = () => setRevision((current) => current + 1);

  useEffect(() => {
    const controller = new AbortController();
    let loading = false;
    const fetchTasks = async () => {
      if (loading || document.visibilityState === 'hidden') return;
      loading = true;
      try {
        const value = await supplierSearchApi.list(priority, closed, page, controller.signal);
        if (controller.signal.aborted) return;
        if (page > Math.max(1, value.pagination.pages)) { setPage(Math.max(1, value.pagination.pages)); return; }
        setResult({ key, data: value });
        setFailedKey('');
      } catch {
        if (!controller.signal.aborted) setFailedKey(key);
      } finally {
        loading = false;
      }
    };
    const reload = () => void fetchTasks();
    reload();
    const timer = window.setInterval(reload, 15000);
    document.addEventListener('visibilitychange', reload);
    return () => { controller.abort(); window.clearInterval(timer); document.removeEventListener('visibilitychange', reload); };
  }, [key, priority, closed, page, revision]);

  const choose = (value: SearchPriority) => {
    setPriority(value);
    setPage(1);
    setSelectedId(undefined);
  };
  const close = () => {
    setOpen(false);
    setSelectedId(undefined);
    setCreating(false);
    setClosed(false);
    setPage(1);
    onClose?.();
  };
  const tabs = (inDialog: boolean) => (
    <div className="grid grid-cols-2 gap-2" role="group" aria-label="Срочность поиска">
      {priorities.map(({ value, label }) => (
        <button type="button" key={value} onClick={() => { choose(value); if (!inDialog) setOpen(true); }}
          aria-pressed={inDialog ? priority === value : undefined}
          className={cn('flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-2 text-caption font-semibold focus-visible:ring-2 focus-visible:ring-brand-yellow sm:text-sm',
            inDialog && priority === value ? 'border-brand-yellow bg-brand-yellow' : 'border-border-subtle bg-brand-white hover:bg-surface-inset')}>
          {label}
          {result && <span className="rounded-md bg-brand-black/5 px-1.5 text-xs tabular-nums">{result.data.counts[value]}</span>}
        </button>
      ))}
    </div>
  );

  return (
    <aside className="shrink-0 border-t border-border-subtle bg-brand-white px-4 py-2 sm:px-6" aria-label="Поиск поставщиков">
      <div className="mx-auto max-w-5xl space-y-1.5">
        <h2 className="flex items-center gap-1.5 text-body font-semibold"><PackageSearch size={16} aria-hidden /> Поиск поставщиков</h2>
        {tabs(false)}
      </div>
      <Modal isOpen={open} title="Поиск поставщиков" size="lg" onClose={close}>
        {selectedId ? (
          <SearchDetails key={selectedId} id={selectedId} manager={manager} onBack={() => setSelectedId(undefined)} onChanged={refresh} />
        ) : (
          <div className="space-y-3">
            {tabs(true)}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex min-h-11 items-center gap-2 text-body">
                <input type="checkbox" className="h-4 w-4 accent-brand-yellow" checked={closed}
                  onChange={(event) => { setClosed(event.target.checked); setPage(1); }} />
                Закрытые задачи
              </label>
              {manager && <Button size="lg" variant="outline" leftIcon={creating ? undefined : Plus}
                onClick={() => setCreating(!creating)}>{creating ? 'Скрыть поиск товара' : 'Добавить товар'}</Button>}
            </div>
            {creating && <SearchTaskCreate onCreated={() => { setCreating(false); setClosed(false); choose('regular'); refresh(); }} />}
            {failedKey === key && <Alert variant="error">
              Не удалось обновить задачи. <button type="button" className="font-medium underline" onClick={refresh}>Повторить</button>
            </Alert>}
            {!data && failedKey !== key && <div className="flex justify-center py-8"><Spinner color="brand" /></div>}
            {data?.tasks.length === 0 && <EmptyState icon={PackageSearch} title="Задач пока нет" />}
            {data && data.tasks.length > 0 && (
              <ul className="space-y-2">
                {data.tasks.map((task: SearchTask) => (
                  <li key={task.id}>
                    <button type="button" onClick={() => setSelectedId(task.id)}
                      className="flex w-full items-center gap-3 rounded-lg border border-border-subtle p-2.5 text-left hover:bg-surface-inset focus-visible:ring-2 focus-visible:ring-brand-yellow">
                      <ProcurementProductThumbnail product={task.product} />
                      <div className="min-w-0 flex-1 break-words">
                        <p className="text-body font-semibold">{task.product.internalName || task.product.name}</p>
                        <p className="text-caption text-text-muted">{task.product.article} · {formatDate(task.createdAt)}</p>
                      </div>
                      {task.closedAt && <Badge variant="success">Готово</Badge>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {data && data.pagination.pages > 1 && <Pagination currentPage={page}
              totalPages={data.pagination.pages} totalItems={data.pagination.total}
              itemsPerPage={data.pagination.limit} onPageChange={setPage} />}
          </div>
        )}
      </Modal>
    </aside>
  );
}
