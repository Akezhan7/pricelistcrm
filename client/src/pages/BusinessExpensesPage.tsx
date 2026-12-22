import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronRight, Plus, Settings2, Wallet } from 'lucide-react';
import { Layout } from '../components/Layout';
import { Alert, Button, Input, Select, Spinner } from '../components/ui';
import { BusinessExpenseDetails, ExpenseBadges, expenseDate, expenseTitle } from '../components/BusinessExpenseDetails';
import { BusinessExpenseDirectory } from '../components/BusinessExpenseDirectory';
import { ExpenseCancellation, ExpenseEditor, ExpensePaymentForm, expenseErrorMessage, expenseMoney } from '../components/BusinessExpenseForms';
import { useAuth } from '../context/AuthContext';
import businessExpensesApi, {
  type ExpenseDetail, type ExpenseDirectory, type ExpenseKind, type ExpenseList, type ExpenseReport, type ExpenseRow,
} from '../services/businessExpensesApi';
import { currentWorkday } from '../utils/collectorWorkday';
import { cn } from '../utils/cn';

const tabs: { value: ExpenseKind | ''; label: string }[] = [
  { value: '', label: 'Все расходы' }, { value: 'salary', label: 'Зарплаты' }, { value: 'expense', label: 'Прочие расходы' },
];
const views = [{ value: 'list', label: 'Обязательства' }, { value: 'calendar', label: 'Календарь' }, { value: 'report', label: 'Отчёт' }] as const;
const selectorClass = (selected: boolean) => cn('min-h-11 rounded-lg px-3 text-sm font-medium',
  selected ? 'bg-brand-yellow/20 text-brand-black' : 'text-text-muted hover:bg-surface-inset');
const panelClass = 'rounded-xl border border-border-subtle bg-brand-white p-4 sm:p-5';

function ExpenseItems({ rows, onOpen }: { rows: ExpenseRow[]; onOpen: (id: number) => void }) {
  if (!rows.length) return <p className="py-4 text-sm text-text-muted">По выбранным условиям записей нет.</p>;
  return (
    <ul className="divide-y divide-border-subtle">
      {rows.map((item) => (
        <li key={item.id}>
          <button type="button" className="flex min-h-16 w-full items-center justify-between gap-3 rounded-lg px-2 py-2 text-left hover:bg-surface-inset focus-visible:ring-2 focus-visible:ring-brand-yellow"
            onClick={() => onOpen(item.id)}>
            <span className="min-w-0 space-y-1">
              <span className="block break-words font-medium">{expenseTitle(item)}</span>
              <span className="block break-words text-xs text-text-muted">{item.category?.name ?? 'Зарплата'} · {expenseDate(item.dueDate)}</span>
              <ExpenseBadges expense={item} />
            </span>
            <span className="flex shrink-0 items-center gap-2 text-sm">
              <span className="text-right">
                <span className="block font-semibold tabular-nums">{expenseMoney(item.amount)}</span>
                <span className="block text-xs text-text-muted">Остаток {expenseMoney(item.remaining)}</span>
              </span>
              <ChevronRight size={16} aria-hidden />
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function ExpenseCalendar({ rows, onOpen }: { rows: ExpenseRow[]; onOpen: (id: number) => void }) {
  const days = new Map<string, ExpenseRow[]>();
  for (const item of rows) {
    const list = days.get(item.dueDate) ?? [];
    list.push(item);
    days.set(item.dueDate, list);
  }
  return days.size ? (
    <div className="space-y-3">
      {Array.from(days, ([day, items]) => (
        <section key={day} className={panelClass}>
          <h3 className="font-semibold">{expenseDate(day)}</h3>
          <ExpenseItems rows={items} onOpen={onOpen} />
        </section>
      ))}
    </div>
  ) : <p className={panelClass}>На этот месяц платежи не запланированы.</p>;
}

const paymentDate = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Asia/Qyzylorda', dateStyle: 'medium' });

function ExpensesReport({ month, kind, onOpen }: { month: string; kind: ExpenseKind | ''; onOpen: (id: number) => void }) {
  const [report, setReport] = useState<ExpenseReport>();
  const [failure, setFailure] = useState('');
  const [category, setCategory] = useState<number | null>();
  useEffect(() => {
    const controller = new AbortController();
    void businessExpensesApi.report(month, kind, controller.signal).then(setReport)
      .catch((error) => { if (!controller.signal.aborted) setFailure(expenseErrorMessage(error)); });
    return () => controller.abort();
  }, [month, kind]);
  if (failure) return <Alert variant="error">{failure}</Alert>;
  if (!report) return <Spinner />;
  const peak = Math.max(1, ...report.months.map(({ paid }) => Number(paid)));
  const payments = report.payments.filter((item) => category === undefined || item.expense.categoryId === category);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className={panelClass}>
        <h2 className="mb-3 font-semibold">Оплаты по категориям за месяц</h2>
        {!report.categories.length && <p className="text-sm text-text-muted">За этот месяц оплат пока нет.</p>}
        <ul className="divide-y divide-border-subtle">
          {report.categories.map((item) => <li key={item.id ?? 'salary'}>
            <button type="button" aria-pressed={category === item.id}
              className={cn('flex w-full items-center justify-between gap-3 px-2 text-left', selectorClass(category === item.id))}
              onClick={() => setCategory(category === item.id ? undefined : item.id)}>
              <span>{item.name}</span><span className="shrink-0 font-semibold tabular-nums">{expenseMoney(item.paid)}</span>
            </button>
          </li>)}
        </ul>
      </section>
      <section className={cn(panelClass, 'lg:col-span-2')}>
        <h2 className="mb-3 font-semibold">Платежи за месяц</h2>
        {!payments.length && <p className="text-sm text-text-muted">За этот месяц оплат пока нет.</p>}
        <ul className="divide-y divide-border-subtle">
          {payments.map((item) => <li key={item.id}>
            <button type="button" className="flex min-h-12 w-full flex-wrap items-center justify-between gap-2 rounded-lg px-2 text-left text-sm hover:bg-surface-inset"
              onClick={() => onOpen(item.expense.id)}>
              <span>{item.expense.employee?.name ?? item.expense.title} · {paymentDate.format(new Date(item.paidAt))}</span>
              <span className="flex items-center gap-1 font-semibold tabular-nums">{expenseMoney(item.amount)} <ChevronRight size={15} aria-hidden /></span>
            </button>
          </li>)}
        </ul>
      </section>
      <section className={panelClass}>
        <h2 className="mb-3 font-semibold">Фактические оплаты за 12 месяцев</h2>
        <ul className="space-y-2">
          {report.months.map((item) => <li key={item.month} className="grid grid-cols-[5rem_1fr_auto] items-center gap-2 text-xs sm:text-sm">
            <time dateTime={item.month}>{item.month}</time>
            <span aria-hidden className="h-2 rounded-full bg-surface-inset">
              <span className="block h-2 rounded-full bg-brand-yellow" style={{ width: `${Number(item.paid) / peak * 100}%` }} />
            </span>
            <span className="font-semibold tabular-nums">{expenseMoney(item.paid)}</span>
          </li>)}
        </ul>
      </section>
    </div>
  );
}

export function BusinessExpensesPage() {
  const { user } = useAuth();
  const manager = user?.role === 'admin';
  const [searchParams, setSearchParams] = useSearchParams();
  const id = Number(searchParams.get('expense')) || null;
  const [month, setMonth] = useState(currentWorkday().slice(0, 7));
  const [kind, setKind] = useState<ExpenseKind | ''>('');
  const [view, setView] = useState<(typeof views)[number]['value']>('list');
  const [days, setDays] = useState(7);
  const [status, setStatus] = useState('');
  const [category, setCategory] = useState('');
  const [employee, setEmployee] = useState('');
  const [list, setList] = useState<ExpenseList>();
  const [detail, setDetail] = useState<ExpenseDetail>();
  const [directory, setDirectory] = useState<ExpenseDirectory>();
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [editor, setEditor] = useState<{ kind: ExpenseKind; item?: ExpenseDetail }>();
  const [payment, setPayment] = useState(false);
  const [cancellation, setCancellation] = useState<{ paymentId?: number }>();
  const [showDirectory, setShowDirectory] = useState(false);
  const start = useRef<HTMLDivElement>(null);
  const open = (value: number) => setSearchParams({ expense: String(value) });
  const refresh = () => setRevision((value) => value + 1);

  useEffect(() => {
    if (!manager) return;
    const controller = new AbortController();
    void businessExpensesApi.directory(controller.signal).then(setDirectory)
      .catch((failure) => { if (!controller.signal.aborted) setError(expenseErrorMessage(failure)); });
    return () => controller.abort();
  }, [manager]);

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    if (id) {
      setDetail(undefined);
      void businessExpensesApi.detail(id, controller.signal).then(setDetail)
        .catch((failure) => { if (!controller.signal.aborted) setError(expenseErrorMessage(failure)); });
    } else {
      setList(undefined);
      void businessExpensesApi.list(month, kind, days, controller.signal).then(setList)
        .catch((failure) => { if (!controller.signal.aborted) setError(expenseErrorMessage(failure)); });
    }
    return () => controller.abort();
  }, [id, month, kind, days, revision]);

  useEffect(() => { start.current?.scrollIntoView({ block: 'start' }); }, [id]);

  const filters = (item: ExpenseRow) => (!status || (status === 'overdue' ? item.overdue : status === item.status))
    && (!category || Number(category) === item.categoryId) && (!employee || Number(employee) === item.employeeId);
  const metrics = list && [
    ['Начислено за месяц', list.summaries.accrued],
    ['Фактически оплачено за месяц', list.summaries.paid],
    ['Остаток по начислениям', list.summaries.remaining],
    ['Просрочено по начислениям', list.summaries.overdue],
  ];
  const listBusy = !list && !error;
  const shown = detail?.id === id ? detail : undefined;
  return (
    <Layout>
      <div ref={start} className="space-y-4">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="flex items-center gap-2 text-2xl font-bold sm:text-3xl"><Wallet aria-hidden /> Расходы бизнеса</h1>
          {manager && directory && !id && <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" leftIcon={Settings2} onClick={() => setShowDirectory(true)}>Категории</Button>
            <Button type="button" variant="secondary" leftIcon={Plus} onClick={() => setEditor({ kind: 'salary' })}>Начислить зарплату</Button>
            <Button type="button" leftIcon={Plus} onClick={() => setEditor({ kind: 'expense' })}>Добавить расход</Button>
          </div>}
        </header>
        {error && <Alert variant="error">
          {error} <button type="button" className="underline" onClick={refresh}>Повторить</button>
          {id && <button type="button" className="ml-2 underline" onClick={() => setSearchParams({})}>К расходам</button>}
        </Alert>}
        {id ? (
          shown ? <BusinessExpenseDetails key={shown.id} expense={shown} manager={manager}
            onBack={() => setSearchParams({})} onEdit={() => setEditor({ kind: shown.kind, item: shown })}
            onPay={() => setPayment(true)} onCancel={(paymentId) => setCancellation({ paymentId })}
            onRefresh={refresh} onRepeat={open} /> : !error && <Spinner />
        ) : (
          <>
            <section className={panelClass}>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div role="group" aria-label="Раздел расходов" className="flex flex-wrap gap-1">
                  {tabs.map((tab) => <button key={tab.value} type="button" aria-pressed={kind === tab.value}
                    className={selectorClass(kind === tab.value)} onClick={() => { setKind(tab.value); setCategory(''); setEmployee(''); }}>{tab.label}</button>)}
                </div>
                <div className="w-48">
                  <Input label="Месяц" type="month" value={month} onChange={(event) => { if (event.target.value) setMonth(event.target.value); }} />
                </div>
              </div>
              {metrics && (
                <dl className="mt-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
                  {metrics.map(([label, value]) => <div key={label} className="min-w-0 rounded-lg bg-surface-inset p-3">
                    <dt className="text-xs text-text-muted sm:text-sm">{label}</dt>
                    <dd className="break-words text-lg font-bold tabular-nums sm:text-xl">{expenseMoney(value)}</dd>
                    {label === 'Просрочено по начислениям' && Number(value) > 0 &&
                      <dd><button type="button" className="min-h-8 text-xs font-medium underline"
                        onClick={() => { setStatus('overdue'); setView('list'); }}>Показать просрочки</button></dd>}
                  </div>)}
                </dl>
              )}
            </section>
            <div className="flex flex-wrap gap-1" role="group" aria-label="Представление">
              {views.filter((entry) => entry.value !== 'report' || manager).map((entry) => (
                <button type="button" key={entry.value} className={selectorClass(view === entry.value)} aria-pressed={view === entry.value}
                  onClick={() => setView(entry.value)}>{entry.label}</button>
              ))}
            </div>
            {view !== 'report' && <div className="grid gap-3 sm:grid-cols-3">
              <Select label="Статус" value={status} onChange={(event) => setStatus(event.target.value)}>
                <option value="">Все статусы</option><option value="unpaid">Не оплачено</option><option value="partial">Частично оплачено</option>
                <option value="paid">Оплачено</option><option value="overdue">Просрочено</option><option value="cancelled">Отменено</option>
              </Select>
              {directory && <>
                <Select label="Категория" value={category} onChange={(event) => setCategory(event.target.value)}>
                  <option value="">Все категории</option>
                  {directory.categories.filter(({ parentId }) => parentId === null).map(({ id: categoryId, name }) => <option value={categoryId} key={categoryId}>{name}</option>)}
                </Select>
                <Select label="Сотрудник" value={employee} onChange={(event) => setEmployee(event.target.value)}>
                  <option value="">Все сотрудники</option>
                  {directory.employees.map(({ id: employeeId, name }) => <option value={employeeId} key={employeeId}>{name}</option>)}
                </Select>
              </>}
            </div>}
            {view === 'report' && manager && <ExpensesReport key={`${month}-${kind}-${revision}`} month={month} kind={kind} onOpen={open} />}
            {view !== 'report' && listBusy && <Spinner />}
            {view === 'calendar' && list && <ExpenseCalendar rows={list.calendar.filter(filters)} onOpen={open} />}
            {view === 'list' && list && (
              <div className="grid items-start gap-4 xl:grid-cols-3">
                <section className={cn(panelClass, 'xl:col-span-2')}>
                  <h2 className="font-semibold">Обязательства за месяц</h2>
                  <ExpenseItems rows={list.items.filter(filters)} onOpen={open} />
                </section>
                <section className={panelClass}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-semibold">Ближайшие платежи</h2>
                    <div role="group" aria-label="Период ближайших платежей">
                      {[7, 30].map((range) => <button key={range} type="button" aria-pressed={range === days}
                        className={selectorClass(range === days)} onClick={() => setDays(range)}>{range} дней</button>)}
                    </div>
                  </div>
                  <ExpenseItems rows={list.upcoming.filter(filters)} onOpen={open} />
                </section>
              </div>
            )}
          </>
        )}
      </div>
      {editor && directory && <ExpenseEditor kind={editor.kind} expense={editor.item} directory={directory} month={month} onClose={() => setEditor(undefined)}
        onSaved={(savedId) => { setEditor(undefined); refresh(); open(savedId); }} />}
      {payment && shown && <ExpensePaymentForm expense={shown} isManager={manager} onClose={() => setPayment(false)}
        onSaved={() => { setPayment(false); refresh(); }} />}
      {cancellation && shown && <ExpenseCancellation onClose={() => setCancellation(undefined)} onSave={async (reason) => {
        await businessExpensesApi.cancel(shown.id, reason, cancellation.paymentId);
        setCancellation(undefined);
        refresh();
      }} />}
      {showDirectory && directory && <BusinessExpenseDirectory directory={directory} onClose={() => setShowDirectory(false)}
        onChange={async () => { setDirectory(await businessExpensesApi.directory()); refresh(); }} />}
    </Layout>
  );
}
