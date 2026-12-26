import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Plus, Settings2, Wallet } from 'lucide-react';
import { Layout } from '../components/Layout';
import { Alert, Badge, Button, Input, Select, Spinner } from '../components/ui';
import { BusinessExpenseDetails, ExpenseBadges, expenseDate, expenseTitle } from '../components/BusinessExpenseDetails';
import { BusinessExpenseDirectory } from '../components/BusinessExpenseDirectory';
import { PackagingPanel, SalaryAdjustmentForm, SalaryProfiles } from '../components/BusinessExpenseOperations';
import { ExpenseCancellation, ExpenseEditor, ExpensePaymentForm, expenseErrorMessage, expenseMoney } from '../components/BusinessExpenseForms';
import { useAuth } from '../context/AuthContext';
import businessExpensesApi, {
  deliveryLabels, type ExpenseDetail, type ExpenseDirectory, type ExpenseKind, type ExpenseList, type ExpenseRange,
  type ExpenseReport, type ExpenseRow, type ExpenseSection, type PlannedSalary,
} from '../services/businessExpensesApi';
import { currentWorkday } from '../utils/collectorWorkday';
import { cn } from '../utils/cn';

type ExpenseTab = ExpenseSection | 'overview' | 'packaging' | 'procurement';
const tabs: { value: ExpenseTab; label: string }[] = [
  { value: 'overview', label: 'Общая' }, { value: 'salary', label: 'Зарплаты' }, { value: 'warehouse', label: 'Склад' },
  { value: 'packaging', label: 'Упаковка' }, { value: 'services', label: 'Онлайн-сервисы' },
  { value: 'delivery', label: 'Доставка' }, { value: 'other', label: 'Прочие' }, { value: 'procurement', label: 'Закуп' },
];
const views = [{ value: 'list', label: 'Обязательства' }, { value: 'calendar', label: 'Календарь' }, { value: 'report', label: 'Отчёт' }] as const;
const selectorClass = (selected: boolean) => cn('min-h-11 rounded-lg px-3 text-sm font-medium',
  selected ? 'bg-brand-yellow/20 text-brand-black' : 'text-text-muted hover:bg-surface-inset');
const panelClass = 'rounded-xl border border-border-subtle bg-brand-white p-4 sm:p-5';
const monthLabel = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const shiftDay = (day: string, offset: number) => new Date(Date.parse(day + 'T00:00:00Z') + offset * 86400000).toISOString().slice(0, 10);
const shiftMonth = (month: string, offset: number) => {
  const date = new Date(month + '-01T00:00:00Z');
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
};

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
              <span className="block break-words text-xs text-text-muted">{item.deliveryType ? deliveryLabels[item.deliveryType]
                : item.recipient || item.category?.name || item.period?.slice(0, 7) || 'Зарплата'} · {expenseDate(item.dueDate)}</span>
              {item.kind === 'salary' && <span className="block text-xs text-text-muted">
                Оклад {expenseMoney(item.salaryBase ?? item.amount)} · Премии {expenseMoney(item.bonus)} · Удержания {expenseMoney(item.deduction)}
              </span>}
              <ExpenseBadges expense={item} />
            </span>
            <span className="flex shrink-0 items-center gap-2 text-sm">
              <span className="text-right">
                <span className="block font-semibold tabular-nums">{expenseMoney(item.amount)}</span>
                {item.kind === 'salary' && <span className="block text-xs text-text-muted">Выплачено {expenseMoney(item.paid)}</span>}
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

function PlannedSalaryItems({ rows, showDate }: { rows: PlannedSalary[]; showDate?: boolean }) {
  return (
    <ul className="divide-y divide-border-subtle">
      {rows.map((salary) => (
        <li key={salary.profileId} className="flex items-start justify-between gap-3 px-2 py-3">
          <div className="min-w-0 space-y-1">
            <p className="break-words font-medium">{salary.name}</p>
            {showDate && <p className="text-xs text-text-muted">{expenseDate(salary.dueDate)}</p>}
            <Badge variant="info">Запланировано</Badge>
          </div>
          <p className="shrink-0 text-right text-sm font-semibold tabular-nums">{expenseMoney(salary.amount)}</p>
        </li>
      ))}
    </ul>
  );
}

function ExpenseCalendar({ rows, planned, onOpen }: {
  rows: ExpenseRow[]; planned: PlannedSalary[]; onOpen: (id: number) => void;
}) {
  const days = new Map<string, { items: ExpenseRow[]; plans: PlannedSalary[] }>();
  function group(date: string) {
    const existing = days.get(date);
    if (existing) return existing;
    const day: { items: ExpenseRow[]; plans: PlannedSalary[] } = { items: [], plans: [] };
    days.set(date, day);
    return day;
  }
  for (const item of rows) group(item.dueDate).items.push(item);
  for (const salary of planned) group(salary.dueDate).plans.push(salary);
  return days.size ? (
    <div className="space-y-3">
      {Array.from(days).sort(([left], [right]) => left.localeCompare(right)).map(([day, { items, plans }]) => (
        <section key={day} className={panelClass}>
          <h3 className="font-semibold">{expenseDate(day)}</h3>
          {items.length > 0 && <ExpenseItems rows={items} onOpen={onOpen} />}
          {plans.length > 0 && <PlannedSalaryItems rows={plans} />}
        </section>
      ))}
    </div>
  ) : <p className={panelClass}>На этот месяц платежи не запланированы.</p>;
}

const paymentDate = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Asia/Qyzylorda', dateStyle: 'medium' });

function ExpensesReport({ month, section, onOpen }: { month: string; section?: ExpenseSection; onOpen: (id: number) => void }) {
  const [report, setReport] = useState<ExpenseReport>();
  const [failure, setFailure] = useState('');
  const [category, setCategory] = useState<number | null>();
  useEffect(() => {
    const controller = new AbortController();
    void businessExpensesApi.report(month, section, controller.signal).then(setReport)
      .catch((error) => { if (!controller.signal.aborted) setFailure(expenseErrorMessage(error)); });
    return () => controller.abort();
  }, [month, section]);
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
              <span>{item.expense.salaryProfile?.name ?? item.expense.employee?.name ?? item.expense.title} · {paymentDate.format(new Date(item.paidAt))}</span>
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
  const tab = tabs.find(({ value }) => value === searchParams.get('section'))?.value ?? 'overview';
  const section = tab === 'overview' || tab === 'packaging' || tab === 'procurement' ? undefined : tab;
  const [mode, setMode] = useState<'month' | 'day' | 'week' | 'custom'>('month');
  const [customFrom, setCustomFrom] = useState(currentWorkday);
  const [customTo, setCustomTo] = useState(currentWorkday);
  const [customRange, setCustomRange] = useState<ExpenseRange>();
  const today = currentWorkday();
  const range = mode === 'custom' ? customRange : mode === 'day' ? { from: today, to: today }
    : mode === 'week' ? { from: shiftDay(today, -6), to: today } : undefined;
  const from = range?.from;
  const to = range?.to;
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
  const [editor, setEditor] = useState<{ kind: ExpenseKind; section: ExpenseSection; item?: ExpenseDetail }>();
  const [payment, setPayment] = useState(false);
  const [cancellation, setCancellation] = useState<{ paymentId?: number }>();
  const [showDirectory, setShowDirectory] = useState(false);
  const [showProfiles, setShowProfiles] = useState(false);
  const [adjustment, setAdjustment] = useState<'bonus' | 'deduction'>();
  const [packagingTotal, setPackagingTotal] = useState<string>();
  const start = useRef<HTMLDivElement>(null);
  const open = (value: number) => setSearchParams({ section: tab, expense: String(value) });
  const back = () => setSearchParams({ section: tab });
  const chooseTab = (value: ExpenseTab) => {
    setSearchParams({ section: value });
    setCategory('');
    setEmployee('');
    setStatus('');
    setView('list');
  };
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
      if (tab === 'packaging' || tab === 'procurement') return () => controller.abort();
      void businessExpensesApi.list(month, section, days, controller.signal, from && to ? { from, to } : undefined).then(setList)
        .catch((failure) => { if (!controller.signal.aborted) setError(expenseErrorMessage(failure)); });
    }
    return () => controller.abort();
  }, [id, month, section, tab, days, revision, from, to]);

  useEffect(() => {
    if (tab !== 'overview' || id) return;
    const controller = new AbortController();
    setPackagingTotal(undefined);
    void businessExpensesApi.packaging(month, from && to ? { from, to } : undefined, controller.signal)
      .then((data) => setPackagingTotal(data.total))
      .catch(() => { if (!controller.signal.aborted) setPackagingTotal(undefined); });
    return () => controller.abort();
  }, [tab, id, month, from, to, revision]);

  useEffect(() => { start.current?.scrollIntoView({ block: 'start' }); }, [id]);

  const filters = (item: ExpenseRow) => (!status || (status === 'overdue' ? item.overdue : status === item.status))
    && (!category || Number(category) === item.categoryId) && (!employee || Number(employee) === item.employeeId);
  const obligations = (status === 'overdue' ? list?.overdue : list?.items)?.filter(filters) ?? [];
  const planned = !category && (!status || status === 'planned')
    ? (list?.plannedSalaries ?? []).filter((salary) => !employee || Number(employee) === salary.userId) : [];
  const metrics = list && [
    ['Фактически оплачено', list.summaries.paid],
    ['Осталось оплатить за период', list.summaries.remaining],
    ['Просрочено всего', list.summaries.overdue],
    ['Начислено за период', list.summaries.accrued],
  ];
  const listBusy = !list && !error;
  const shown = detail?.id === id ? detail : undefined;
  const dueSoon = list?.upcoming.filter((row) => ['salary', 'warehouse', 'services'].includes(row.section)
    && row.dueDate <= shiftDay(today, 3)) ?? [];
  const periodControls = (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="group" aria-label="Период" className="flex flex-wrap gap-1">
          {([{ value: 'day', title: 'Сегодня' }, { value: 'week', title: '7 дней' }, { value: 'month', title: 'Месяц' },
            { value: 'custom', title: 'Свои даты' }] as const).map(({ value, title }) => (
            <button key={value} type="button" aria-pressed={mode === value}
              className={cn(selectorClass(mode === value), 'max-sm:px-2')}
              onClick={() => { setMode(value); if (value !== 'month') setView('list'); }}>{title}</button>
          ))}
        </div>
        {mode === 'month' && <div className="flex items-center gap-1">
          <Button type="button" variant="ghost" leftIcon={ChevronLeft} aria-label="Предыдущий месяц" onClick={() => setMonth(shiftMonth(month, -1))} />
          <span className="min-w-28 text-center text-sm font-semibold first-letter:uppercase">{monthLabel.format(new Date(month + '-01T00:00:00Z'))}</span>
          <Button type="button" variant="ghost" leftIcon={ChevronRight} aria-label="Следующий месяц" onClick={() => setMonth(shiftMonth(month, 1))} />
        </div>}
      </div>
      {mode === 'custom' && <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(event) => {
        event.preventDefault(); setCustomRange({ from: customFrom, to: customTo });
      }}>
        <div><Input label="С даты" type="date" value={customFrom} max={customTo || undefined} required onChange={(event) => setCustomFrom(event.target.value)} /></div>
        <div><Input label="По дату" type="date" value={customTo} min={customFrom || undefined} required onChange={(event) => setCustomTo(event.target.value)} /></div>
        <Button type="submit" variant="secondary">Применить</Button>
      </form>}
    </>
  );
  return (
    <Layout>
      <div ref={start} className="space-y-4">
        <h1 className="hidden items-center gap-2 text-3xl font-bold md:flex"><Wallet aria-hidden /> Расходы бизнеса</h1>
        {error && <Alert variant="error">
          {error} <button type="button" className="underline" onClick={refresh}>Повторить</button>
          {id && <button type="button" className="ml-2 underline" onClick={back}>К расходам</button>}
        </Alert>}
        {id ? (
          shown ? <BusinessExpenseDetails key={shown.id} expense={shown} manager={manager}
            onBack={back} onEdit={() => setEditor({ kind: shown.kind, section: shown.section, item: shown })}
            onPay={() => setPayment(true)} onCancel={(paymentId) => setCancellation({ paymentId })}
            onRefresh={refresh} onRepeat={open} onAdjust={setAdjustment} /> : !error && <Spinner />
        ) : (
          <>
            <nav aria-label="Разделы расходов" className="grid grid-cols-2 gap-1 rounded-xl border border-border-subtle bg-brand-white p-1.5 sm:grid-cols-4 xl:grid-cols-8">
              {tabs.map((entry) => <button key={entry.value} type="button" aria-current={tab === entry.value ? 'page' : undefined}
                className={cn(selectorClass(tab === entry.value), 'text-left focus-visible:ring-2 focus-visible:ring-brand-yellow sm:text-center')}
                onClick={() => chooseTab(entry.value)}>{entry.label}</button>)}
            </nav>
            {manager && directory && section && <div className="flex flex-wrap gap-2 md:justify-end">
              <Button type="button" leftIcon={Plus} onClick={() => setEditor({ kind: section === 'salary' ? 'salary' : 'expense', section })}>
                {{ salary: 'Начислить вручную', warehouse: 'Добавить расход', services: 'Добавить сервис',
                  delivery: 'Добавить доставку', other: 'Добавить платёж' }[section]}
              </Button>
              {section === 'salary'
                ? <Button type="button" variant="secondary" leftIcon={Settings2} onClick={() => setShowProfiles(true)}>Сотрудники и оклады</Button>
                : <Button type="button" variant="secondary" leftIcon={Settings2} onClick={() => setShowDirectory(true)}>Категории</Button>}
            </div>}
            {tab !== 'procurement' && tab !== 'packaging' && <section className={panelClass}>
              {periodControls}
              {metrics && (
                <dl className="mt-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
                  {metrics.map(([label, value]) => <div key={label} className="min-w-0 rounded-lg bg-surface-inset p-3">
                    <dt className="text-xs text-text-muted sm:text-sm">{label}</dt>
                    <dd className="break-words text-lg font-bold tabular-nums sm:text-xl">{expenseMoney(value)}</dd>
                    {label === 'Просрочено всего' && Number(value) > 0 &&
                      <dd><button type="button" className="min-h-8 text-xs font-medium underline"
                        onClick={() => { setStatus('overdue'); setView('list'); }}>Показать просрочки</button></dd>}
                  </div>)}
                </dl>
              )}
            </section>}
            {tab === 'packaging' && <PackagingPanel month={month} range={range} historyFilters={periodControls} />}
            {tab === 'procurement' && <section className={panelClass}>
              <h2 className="text-lg font-semibold">Закуп</h2>
              <p className="my-3 text-sm text-text-muted">Оплаты поставщикам и приёмки пока доступны в заявках.</p>
              <Link className="inline-flex min-h-11 items-center gap-2 font-medium underline" to="/orders">Перейти к заявкам <ChevronRight size={15} aria-hidden /></Link>
            </section>}
            {tab === 'overview' && list && <section className={panelClass}>
              <h2 className="mb-3 text-lg font-semibold">Расходы по разделам</h2>
              <div className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
                {tabs.filter(({ value }) => value !== 'overview').map(({ value, label }) => {
                  const summary = list.sections.find((item) => item.key === value);
                  return <button type="button" key={value} onClick={() => chooseTab(value)}
                    className="flex min-h-16 items-center justify-between gap-2 rounded-lg px-3 text-left hover:bg-surface-inset focus-visible:ring-2 focus-visible:ring-brand-yellow">
                    <span><span className="block font-medium">{label}</span>
                      <span className="block text-xs text-text-muted">{value === 'packaging'
                        ? `Стоимость выдачи · ${packagingTotal === undefined ? '—' : expenseMoney(packagingTotal)}`
                        : summary ? `Оплачено · ${expenseMoney(summary.paid)}` : 'Перейти к заявкам'}</span></span>
                    <ChevronRight size={16} aria-hidden />
                  </button>;
                })}
              </div>
            </section>}
            {dueSoon.length > 0 && <section className={panelClass}>
              <h2 className="font-semibold">Срок оплаты в ближайшие 3 дня</h2>
              <ExpenseItems rows={dueSoon} onOpen={open} />
            </section>}
            {tab === 'delivery' && list && <section className={cn(panelClass, 'grid grid-cols-2 gap-3 lg:grid-cols-4')}>
              {list.deliveries.map((row) => <div key={row.key} className="min-w-0 border-l border-border-subtle pl-3">
                <p className="text-sm font-medium">{deliveryLabels[row.key]}</p>
                <p className="text-sm tabular-nums">{row.count} · {expenseMoney(row.amount)}</p>
                {Number(row.reimbursement) > 0 && <p className="text-xs text-text-muted">К возмещению {expenseMoney(row.reimbursement)}</p>}
              </div>)}
            </section>}
            {tab !== 'packaging' && tab !== 'procurement' && <>
            <div className="flex flex-wrap gap-1" role="group" aria-label="Представление">
              {views.filter((entry) => entry.value !== 'report' || (manager && mode === 'month')).map((entry) => (
                <button type="button" key={entry.value} className={selectorClass(view === entry.value)} aria-pressed={view === entry.value}
                  onClick={() => setView(entry.value)}>{entry.label}</button>
              ))}
            </div>
            {view !== 'report' && <div className="grid gap-3 sm:grid-cols-3">
              <Select label="Статус" value={status} onChange={(event) => setStatus(event.target.value)}>
                <option value="">Все статусы</option><option value="unpaid">Не оплачено</option><option value="partial">Частично оплачено</option>
                <option value="paid">Оплачено</option><option value="overdue">Просрочено</option><option value="cancelled">Отменено</option>
                {section === 'salary' && <option value="planned">Запланировано</option>}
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
            {view === 'report' && manager && <ExpensesReport key={`${month}-${tab}-${revision}`} month={month} section={section} onOpen={open} />}
            {view !== 'report' && listBusy && <Spinner />}
            {view === 'calendar' && list && <ExpenseCalendar rows={list.calendar.filter(filters)} planned={planned} onOpen={open} />}
            {view === 'list' && list && (
              <div className="grid items-start gap-4 xl:grid-cols-3">
                <section className={cn(panelClass, 'xl:col-span-2')}>
                  {(obligations.length > 0 || !planned.length) && <>
                    <h2 className="font-semibold">{status === 'overdue' ? 'Просроченные обязательства' : 'Обязательства за период'}</h2>
                    <ExpenseItems rows={obligations} onOpen={open} />
                  </>}
                  {planned.length > 0 && <div className={cn(obligations.length > 0 && 'mt-4 border-t border-border-subtle pt-4')}>
                    <h2 className="font-semibold">Запланированные зарплаты</h2>
                    <p className="mt-1 text-sm text-text-muted">После автоматического начисления здесь появятся карточки для оплаты.</p>
                    <PlannedSalaryItems rows={planned} showDate />
                  </div>}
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
            </>}
          </>
        )}
      </div>
      {editor && directory && <ExpenseEditor kind={editor.kind} section={editor.section} expense={editor.item} directory={directory} month={month} onClose={() => setEditor(undefined)}
        onSaved={(savedId) => { setEditor(undefined); refresh(); open(savedId); }} />}
      {payment && shown && <ExpensePaymentForm expense={shown} isManager={manager} onClose={() => setPayment(false)}
        onSaved={() => { setPayment(false); refresh(); }} />}
      {cancellation && shown && <ExpenseCancellation
        title={cancellation.paymentId ? 'Отмена записи об оплате' : 'Отмена начисления'}
        description={cancellation.paymentId ? 'Запись исключится из суммы выплат в CRM. Фактический перевод денег останется в силе.' : undefined}
        onClose={() => setCancellation(undefined)} onSave={async (reason) => {
        await businessExpensesApi.cancel(shown.id, reason, cancellation.paymentId);
        setCancellation(undefined);
        refresh();
      }} />}
      {showDirectory && directory && <BusinessExpenseDirectory directory={directory} onClose={() => setShowDirectory(false)}
        onChange={async () => { setDirectory(await businessExpensesApi.directory()); refresh(); }} />}
      {showProfiles && directory && <SalaryProfiles directory={directory} onClose={() => setShowProfiles(false)} onChanged={refresh} />}
      {adjustment && shown && <SalaryAdjustmentForm id={shown.id} kind={adjustment} onClose={() => setAdjustment(undefined)}
        onSaved={() => { setAdjustment(undefined); refresh(); }} />}
    </Layout>
  );
}
