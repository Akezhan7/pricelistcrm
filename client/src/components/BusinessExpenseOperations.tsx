import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { PackagePlus, Plus } from 'lucide-react';
import { Alert, Badge, Button, Input, Modal, Select, Spinner, Textarea } from './ui';
import { ExpenseCancellation, ExpenseMonthField, expenseErrorMessage, expenseMoney } from './BusinessExpenseForms';
import api, { type ExpenseDirectory, type ExpenseRange, type PackagingHistory, type PackagingMaterial,
  type PackagingUnit, type SalaryProfile, type SalaryProfileInput } from '../services/businessExpensesApi';
import productsApi from '../services/productsApi';
import type { Product } from '../types';
import { currentWorkday } from '../utils/collectorWorkday';

const unitLabels: Record<PackagingUnit, string> = { piece: 'шт.', meter: 'м', roll: 'рул.' };
const amountInput = (amount: string) => amount.trim().replace(/\s/g, '').replace(',', '.');
const localDateTime = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Asia/Qyzylorda', dateStyle: 'medium', timeStyle: 'short' });
const surface = 'rounded-xl border border-border-subtle bg-brand-white p-4 sm:p-5';

export function SalaryProfiles({ directory, onClose, onChanged }: {
  directory: ExpenseDirectory; onClose: () => void; onChanged: () => void;
}) {
  const empty = (): SalaryProfileInput => ({ name: '', userId: null, baseAmount: '', startMonth: currentWorkday().slice(0, 7) + '-01', payDay: 10 });
  const [profiles, setProfiles] = useState<SalaryProfile[]>();
  const [id, setId] = useState<number>();
  const [draft, setDraft] = useState(empty);
  const [year, setYear] = useState(() => currentWorkday().slice(0, 4));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void api.profiles().then((items) => { if (active) setProfiles(items); })
      .catch((failure) => { if (active) setError(expenseErrorMessage(failure)); });
    return () => { active = false; };
  }, []);
  const set = <K extends keyof SalaryProfileInput>(key: K, value: SalaryProfileInput[K]) => setDraft((old) => ({ ...old, [key]: value }));
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await api.saveProfile({
        ...draft, startMonth: year + draft.startMonth.slice(4), baseAmount: amountInput(draft.baseAmount),
      }, id);
      onChanged();
      onClose();
    } catch (failure) { setError(expenseErrorMessage(failure)); }
    finally { setBusy(false); }
  };
  return (
    <Modal isOpen onClose={() => { if (!busy) onClose(); }} title="Сотрудники и оклады">
      {error && <Alert variant="error">{error}</Alert>}
      {profiles ? <form className="space-y-4" onSubmit={(event) => void submit(event)}>
        <Select label="Профиль начисления" value={id ?? ''} onChange={(event) => {
          const profile = profiles.find((item) => item.id === Number(event.target.value));
          setId(profile?.id);
          const next = profile ?? empty();
          setDraft(next);
          setYear(next.startMonth.slice(0, 4));
        }}>
          <option value="">Добавить сотрудника</option>
          {profiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.name}</option>)}
        </Select>
        <Input label="Имя сотрудника" required maxLength={120} value={draft.name} onChange={(event) => set('name', event.target.value)} />
        <Select label="Аккаунт CRM" value={draft.userId ?? ''} onChange={(event) => set('userId', Number(event.target.value) || null)}>
          <option value="">Без привязки к аккаунту</option>
          {directory.employees.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </Select>
        <Input label="Оклад, ₸" required inputMode="decimal" value={draft.baseAmount} onChange={(event) => set('baseAmount', event.target.value)} />
        <div className="grid gap-3 sm:grid-cols-2">
          <ExpenseMonthField label="Месяц начала начислений" required month={draft.startMonth.slice(5, 7)}
            year={year} onYearChange={setYear}
            onMonthChange={(value) => set('startMonth', `${draft.startMonth.slice(0, 4)}-${value}-01`)} />
          <Input type="number" label="День выплаты" min={1} max={31} required value={draft.payDay || ''}
            onChange={(event) => set('payDay', Number(event.target.value))} />
        </div>
        <Button type="submit" fullWidth loading={busy}>Сохранить профиль</Button>
      </form> : !error && <Spinner />}
    </Modal>
  );
}

export function SalaryAdjustmentForm({ id, kind, onClose, onSaved }: {
  id: number; kind: 'bonus' | 'deduction'; onClose: () => void; onSaved: () => void;
}) {
  const [requestId] = useState(() => crypto.randomUUID());
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <Modal isOpen onClose={() => { if (!busy) onClose(); }} title={kind === 'bonus' ? 'Добавить премию' : 'Добавить удержание'}>
      <form className="space-y-4" onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        setError('');
        try { await api.salaryAdjustment(id, kind, amountInput(amount), note, requestId); onSaved(); }
        catch (failure) { setError(expenseErrorMessage(failure)); }
        finally { setBusy(false); }
      }}>
        {error && <Alert variant="error">{error}</Alert>}
        <Input label="Сумма, ₸" inputMode="decimal" required value={amount} onChange={(event) => setAmount(event.target.value)} />
        <Textarea label="Комментарий" required={kind === 'deduction'} maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} />
        <Button type="submit" fullWidth loading={busy}>Сохранить</Button>
      </form>
    </Modal>
  );
}

function MaterialEditor({ item, onClose, onSaved }: { item?: PackagingMaterial; onClose: () => void; onSaved: () => void }) {
  const [search, setSearch] = useState('');
  const [results, setResults] = useState<Product[]>([]);
  const [selected, setSelected] = useState<Product>();
  const [unit, setUnit] = useState<PackagingUnit>(item?.unit ?? 'piece');
  const [unitCost, setUnitCost] = useState(item?.unitCost ?? '');
  const [active, setActive] = useState(item?.active ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  return (
    <Modal isOpen onClose={() => { if (!busy) onClose(); }} title={item ? 'Настроить материал' : 'Добавить материал'}>
      <form className="space-y-3" onSubmit={async (event) => {
        event.preventDefault();
        const productId = item?.productId ?? selected?.id;
        if (!productId || busy) return;
        setBusy(true);
        setError('');
        try { await api.saveMaterial({ productId, unit, unitCost: amountInput(unitCost), active }, item?.id); onSaved(); }
        catch (failure) { setError(expenseErrorMessage(failure)); }
        finally { setBusy(false); }
      }}>
        {error && <Alert variant="error">{error}</Alert>}
        {!item && <div className="flex items-end gap-2">
          <Input label="Товар из каталога CRM" value={search} onChange={(event) => setSearch(event.target.value)} />
          <Button type="button" variant="secondary" loading={searching} disabled={!search.trim()} onClick={async () => {
            setError('');
            setSearching(true);
            try {
              setResults(await productsApi.getProducts({ search: search.trim(), isActive: true, limit: 12 }));
              setSearched(true);
            } catch (failure) { setError(expenseErrorMessage(failure)); }
            finally { setSearching(false); }
          }}>Найти</Button>
        </div>}
        {searched && !results.length && <p className="text-sm text-text-muted">Товары не найдены.</p>}
        {!item && results.length > 0 && <ul className="max-h-48 divide-y divide-border-subtle overflow-y-auto">
          {results.map((result) => <li key={result.id}><button type="button" className="min-h-11 w-full px-2 text-left hover:bg-surface-inset"
            aria-pressed={selected?.id === result.id} onClick={() => {
              setSelected(result);
              setResults([]);
              setSearched(false);
              setUnitCost(String(result.costPrice ?? ''));
            }}>{result.internalName || result.name} · {result.article}</button></li>)}
        </ul>}
        {(item?.product || selected) && <p className="font-semibold">{(item?.product || selected)?.internalName || (item?.product || selected)?.name}</p>}
        <Select label="Единица измерения" value={unit} disabled={Boolean(item)} onChange={(event) => setUnit(event.target.value as PackagingUnit)}>
          <option value="piece">Штуки</option><option value="meter">Метры</option><option value="roll">Рулоны</option>
        </Select>
        <Input label="Себестоимость единицы, ₸" required inputMode="decimal" value={unitCost} onChange={(event) => setUnitCost(event.target.value)} />
        {item && <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} /> Доступен для выдачи
        </label>}
        <Button type="submit" fullWidth disabled={!item && !selected} loading={busy}>Сохранить материал</Button>
      </form>
    </Modal>
  );
}

export function PackagingPanel({ month, range, historyFilters }: { month: string; range?: ExpenseRange; historyFilters: ReactNode }) {
  const [data, setData] = useState<PackagingHistory>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [editor, setEditor] = useState<{ item?: PackagingMaterial }>();
  const [cancelId, setCancelId] = useState<number>();
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [quantities, setQuantities] = useState<Record<number, string>>({});
  const from = range?.from;
  const to = range?.to;
  const refresh = () => setRevision((value) => value + 1);
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    void api.packaging(month, from && to ? { from, to } : undefined, controller.signal)
      .then(setData).catch((failure) => { if (!controller.signal.aborted) setError(expenseErrorMessage(failure)); });
    return () => controller.abort();
  }, [month, from, to, revision]);
  const active = data?.materials.filter((item) => item.active) ?? [];
  const lines = active.filter(({ id }) => quantities[id]?.trim()).map(({ id }) => ({ materialId: id, quantity: amountInput(quantities[id]) }));
  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <section className={surface}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Выдача материалов</h2>
          <Button type="button" variant="secondary" leftIcon={PackagePlus} onClick={() => setEditor({})}>Добавить материал</Button>
        </div>
        {error && <Alert variant="error">{error} <button type="button" onClick={refresh} className="underline">Повторить</button></Alert>}
        {notice && <Alert variant="success">{notice}</Alert>}
        {!data && !error && <Spinner />}
        {data && !active.length && <p className="py-3 text-sm text-text-muted">Добавьте первый материал из каталога CRM.</p>}
        <form onSubmit={async (event) => {
          event.preventDefault();
          if (!lines.length || busy) return;
          setBusy(true);
          setError('');
          setNotice('');
          try {
            await api.issuePackaging(requestId, lines);
            setQuantities({});
            setRequestId(crypto.randomUUID());
            setNotice('Выдача сохранена');
            refresh();
          } catch (failure) { setError(expenseErrorMessage(failure)); }
          finally { setBusy(false); }
        }}>
          <ul className="divide-y divide-border-subtle">
            {active.map((item) => (
              <li className="grid grid-cols-[minmax(0,1fr)_6rem] items-center gap-3 py-3" key={item.id}>
                <div className="min-w-0">
                  <p className="break-words font-medium">{item.product.internalName || item.product.name}</p>
                  <button onClick={() => setEditor({ item })} type="button" className="min-h-9 text-sm text-text-muted underline">
                    {expenseMoney(item.unitCost)} за {unitLabels[item.unit]} · Настроить
                  </button>
                </div>
                <Input type="text" inputMode={item.unit === 'meter' ? 'decimal' : 'numeric'} aria-label={`Количество · ${item.product.name}`}
                  disabled={busy} value={quantities[item.id] ?? ''} placeholder={unitLabels[item.unit]} onChange={(event) => {
                    setQuantities((previous) => ({ ...previous, [item.id]: event.target.value }));
                  }} />
              </li>
            ))}
          </ul>
          {active.length > 0 && <Button className="mt-3" type="submit" fullWidth leftIcon={Plus} loading={busy} disabled={!lines.length}>Подтвердить выдачу</Button>}
        </form>
        {data?.materials.some((item) => !item.active) && <details className="mt-3 border-t border-border-subtle pt-3">
          <summary className="cursor-pointer text-sm font-medium">Отключённые материалы</summary>
          {data.materials.filter((item) => !item.active).map((item) =>
            <Button type="button" key={item.id} variant="ghost" onClick={() => setEditor({ item })}>{item.product.name}</Button>)}
        </details>}
      </section>
      <section className={surface}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">История выдач</h2>
          {data && <span className="font-semibold tabular-nums">{expenseMoney(data.total)}</span>}
        </div>
        <div className="mb-3 border-b border-border-subtle pb-3">{historyFilters}</div>
        {data && !data.issues.length && <p className="py-3 text-sm text-text-muted">За выбранный период выдач нет.</p>}
        <ul className="divide-y divide-border-subtle">
          {data?.issues.map((row) => <li key={row.id} className="space-y-1 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="break-words font-medium">{row.materialName}</p>
              <p className="shrink-0 font-semibold tabular-nums">{expenseMoney(row.cost)}</p>
            </div>
            <p className="text-sm text-text-muted">{Number(row.quantity).toLocaleString('ru-RU')} {unitLabels[row.unit]} × {expenseMoney(row.unitCost)}</p>
            <p className="text-sm text-text-muted">{row.actorName} · {localDateTime.format(new Date(row.createdAt))}</p>
            {row.cancelledAt ? <div className="space-y-1"><Badge variant="outline">Отменена</Badge><p className="text-sm">{row.cancelReason}</p></div>
              : <Button type="button" variant="ghost" size="sm" onClick={() => setCancelId(row.id)}>Отменить выдачу</Button>}
          </li>)}
        </ul>
      </section>
      {editor && <MaterialEditor item={editor.item} onClose={() => setEditor(undefined)} onSaved={() => { setEditor(undefined); refresh(); }} />}
      {cancelId && <ExpenseCancellation title="Отмена выдачи" onClose={() => setCancelId(undefined)} onSave={async (reason) => {
        await api.cancelIssue(cancelId, reason);
        setCancelId(undefined);
        refresh();
      }} />}
    </div>
  );
}
