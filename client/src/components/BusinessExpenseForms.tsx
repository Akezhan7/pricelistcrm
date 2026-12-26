import { useState, type FormEvent } from 'react';
import { isAxiosError } from 'axios';
import { Alert, Button, Input, Modal, Select, Textarea } from './ui';
import businessExpensesApi, { deliveryLabels, type DeliveryType, type ExpenseDetail, type ExpenseDirectory, type ExpenseInput, type ExpenseKind, type ExpenseSection } from '../services/businessExpensesApi';
import { currentWorkday } from '../utils/collectorWorkday';
import { formatPriceKZT } from '../utils/format';

export const expenseMoney = (amount: string) => formatPriceKZT(amount, { minimumFractionDigits: 0 });
const normalizeAmount = (value: string) => value.trim().replace(/\s/g, '').replace(',', '.');
const fileTypes = 'image/jpeg,image/png,image/webp,application/pdf';
const monthNames = [
  'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
  'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь',
];
const errorResponse = (error: unknown) => isAxiosError<{ message?: string; code?: string; remaining?: string }>(error)
  ? error.response?.data : undefined;
export const expenseErrorMessage = (error: unknown) => errorResponse(error)?.message || 'Не удалось выполнить действие. Попробуйте ещё раз.';

export function ExpenseMonthField({ label, month, year, required, onMonthChange, onYearChange }: {
  label: string; month: string; year: string; required: boolean;
  onMonthChange: (value: string) => void; onYearChange: (value: string) => void;
}) {
  return (
    <fieldset className="grid grid-cols-[minmax(0,1fr)_5.5rem] gap-2">
      <legend className="mb-1.5 text-caption font-medium">{label}</legend>
      <Select aria-label={label} required={required} value={month} onChange={(event) => onMonthChange(event.target.value)}>
        <option value="" disabled={required}>Выбрать месяц</option>
        {monthNames.map((name, index) => <option key={name} value={String(index + 1).padStart(2, '0')}>{name}</option>)}
      </Select>
      <Input aria-label="Год" type="number" min={2000} max={9999} required={Boolean(month)}
        disabled={!month} value={month ? year : ''} onChange={(event) => onYearChange(event.target.value)} />
    </fieldset>
  );
}

const localTime = () => {
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Qyzylorda', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}`;
};

export function ExpenseEditor({ kind, section, expense, directory, month, onClose, onSaved }: {
  kind: ExpenseKind;
  section: ExpenseSection;
  expense?: ExpenseDetail;
  directory: ExpenseDirectory;
  month: string;
  onClose: () => void;
  onSaved: (id: number) => void;
}) {
  const quickPayment = section === 'other' && !expense;
  const [draft, setDraft] = useState<ExpenseInput>(() => ({
    kind, section, title: expense?.title ?? '', employeeId: expense?.employeeId ?? null, payerId: expense?.payerId ?? null,
    categoryId: expense?.categoryId ?? directory.categories.find((item) => item.parentId === null &&
      item.name === ({ salary: '', warehouse: 'Аренда склада и офиса', services: 'Подписки и сервисы', delivery: 'Доставка', other: 'Прочие расходы' }[section]))?.id ?? null,
    articleId: expense?.articleId ?? null,
    period: expense?.period ?? (kind === 'salary' ? `${month}-01` : null),
    dueDate: expense?.dueDate ?? (month === currentWorkday().slice(0, 7) ? currentWorkday() : `${month}-01`),
    amount: expense?.salaryBase ?? expense?.amount ?? '', note: expense?.note ?? '', repeating: Boolean(expense?.recurrenceEnabled),
    recipient: expense?.recipient ?? '', deliveryType: expense?.deliveryType ?? 'supplier',
    deliveryRoute: expense?.deliveryRoute ?? '', advancedBy: expense?.advancedBy ?? null,
    ...(quickPayment && { paymentRequestId: crypto.randomUUID() }),
  }));
  const [year, setYear] = useState((expense?.period ?? month).slice(0, 4));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = <Key extends keyof ExpenseInput>(key: Key, value: ExpenseInput[Key]) => setDraft((old) => ({ ...old, [key]: value }));
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const period = draft.period ? `${year}-${draft.period.slice(5)}` : null;
      const title = quickPayment ? 'Прочий расход' : draft.title;
      const { id } = await businessExpensesApi.save({ ...draft, title, period, amount: normalizeAmount(draft.amount) }, expense?.id);
      onSaved(id);
    } catch (failure) {
      setError(expenseErrorMessage(failure));
    } finally {
      setBusy(false);
    }
  };

  const employeeIsAvailable = directory.employees.some(({ id }) => id === draft.employeeId);
  if (quickPayment) return (
    <Modal isOpen onClose={() => { if (!busy) onClose(); }} title="Добавить платёж">
      <form onSubmit={(event) => void save(event)} className="space-y-4">
        {error && <Alert variant="error">{error}</Alert>}
        {!draft.categoryId && <Select label="Категория" required value="" onChange={(event) => set('categoryId', Number(event.target.value) || null)}>
          <option value="">Выберите категорию</option>
          {directory.categories.filter((item) => item.parentId === null)
            .map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </Select>}
        <Input label="Сумма, ₸" inputMode="decimal" required value={draft.amount} onChange={(event) => set('amount', event.target.value)} />
        <Input type="date" label="Дата оплаты" max={currentWorkday()} required value={draft.dueDate}
          onChange={(event) => set('dueDate', event.target.value)} />
        <Textarea label="Комментарий" maxLength={2000} value={draft.note} onChange={(event) => set('note', event.target.value)} />
        <Button type="submit" fullWidth loading={busy}>Сохранить платёж</Button>
      </form>
    </Modal>
  );
  return (
    <Modal isOpen onClose={() => { if (!busy) onClose(); }} title={expense ? 'Редактировать обязательство' : kind === 'salary' ? 'Начислить зарплату' : 'Добавить расход'}>
      <form onSubmit={(event) => void save(event)} className="space-y-4">
        {error && <Alert variant="error">{error}</Alert>}
        {kind === 'salary' ? expense?.salaryProfile ? (
          <p className="font-medium">{expense.salaryProfile.name}</p>
        ) : (
          <Select id="expense-editor-employee" label="Сотрудник" required value={draft.employeeId ?? ''} onChange={(event) => set('employeeId', Number(event.target.value) || null)}>
            <option value="">Выберите сотрудника</option>
            {!employeeIsAvailable && expense?.employee && <option value={expense.employee.id}>{expense.employee.name}</option>}
            {directory.employees.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </Select>
        ) : (
          <>
            {section === 'warehouse' && !expense && (
              <Button type="button" variant="secondary" onClick={() => setDraft((old) => ({
                ...old, title: 'Аренда склада', amount: '450000', repeating: true, period: old.period ?? `${month}-01`,
                categoryId: directory.categories.find((item) => item.parentId === null && item.name === 'Аренда склада и офиса')?.id ?? old.categoryId,
                articleId: null,
              }))}>Заполнить аренду склада</Button>
            )}
            <Input label="Название расхода" required maxLength={160} value={draft.title} onChange={(event) => set('title', event.target.value)} />
            {section === 'services' && <Input label="Для кого или для чего" required maxLength={160} value={draft.recipient}
              onChange={(event) => set('recipient', event.target.value)} />}
            {section === 'delivery' && <>
              <Select label="Тип доставки" value={draft.deliveryType} onChange={(event) => set('deliveryType', event.target.value as DeliveryType)}>
                {Object.entries(deliveryLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </Select>
              <Input label="Маршрут" required maxLength={200} value={draft.deliveryRoute} onChange={(event) => set('deliveryRoute', event.target.value)} />
              <Select label="Кто оплатил своими деньгами" value={draft.advancedBy ?? ''} onChange={(event) => set('advancedBy', Number(event.target.value) || null)}>
                <option value="">Сотрудник не оплачивал</option>
                {directory.employees.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
              </Select>
            </>}
            <div className="grid gap-3 sm:grid-cols-2">
              <Select id="expense-editor-category" label="Категория" required value={draft.categoryId ?? ''} onChange={(event) => {
                setDraft((old) => ({ ...old, categoryId: Number(event.target.value) || null, articleId: null }));
              }}>
                <option value="">Выберите категорию</option>
                {directory.categories.filter((item) => item.parentId === null).map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
              </Select>
              <Select label="Статья" value={draft.articleId ?? ''} onChange={(event) => set('articleId', Number(event.target.value) || null)}>
                <option value="">Без статьи</option>
                {directory.categories.filter((item) => item.parentId !== null && item.parentId === draft.categoryId)
                  .map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
              </Select>
            </div>
            {section !== 'delivery' && <label className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" checked={draft.repeating} onChange={(event) => {
                const checked = event.target.checked;
                setDraft((old) => ({ ...old, repeating: checked, period: old.period ?? (checked ? `${month}-01` : null) }));
              }} />
              Ежемесячный
            </label>}
          </>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <ExpenseMonthField label="Расчётный месяц" required={kind === 'salary' || draft.repeating}
            month={draft.period?.slice(5, 7) ?? ''} year={year} onYearChange={setYear}
            onMonthChange={(value) => set('period', value ? `${month.slice(0, 4)}-${value}-01` : null)} />
          <Input type="date" label="Плановая дата оплаты" required value={draft.dueDate} onChange={(event) => set('dueDate', event.target.value)} />
        </div>
        <Input label={kind === 'salary' ? 'Оклад, ₸' : 'Утверждённая сумма, ₸'} inputMode="decimal" required value={draft.amount} onChange={(event) => set('amount', event.target.value)} />
        <Textarea label={section === 'delivery' ? 'Описание или причина' : 'Комментарий'} maxLength={2000} value={draft.note} onChange={(event) => set('note', event.target.value)} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Назад</Button>
          <Button type="submit" loading={busy}>Сохранить</Button>
        </div>
      </form>
    </Modal>
  );
}

export function ExpensePaymentForm({ expense, isManager, onClose, onSaved }: {
  expense: ExpenseDetail;
  isManager: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(localTime);
  const [kind, setKind] = useState(expense.kind === 'salary' ? 'advance' : 'payment');
  const [note, setNote] = useState('');
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [warning, setWarning] = useState<string>();
  const [error, setError] = useState('');
  const [requestId] = useState(() => crypto.randomUUID());
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    const body = new FormData();
    body.set('amount', normalizeAmount(amount));
    body.set('paidAt', `${date}:00+05:00`);
    body.set('kind', kind);
    body.set('note', note);
    body.set('requestId', requestId);
    if (file) body.set('file', file);
    if (warning !== undefined) body.set('confirmedRemaining', warning);
    try {
      await businessExpensesApi.addPayment(expense.id, body);
      onSaved();
    } catch (failure) {
      const response = errorResponse(failure);
      if (isManager && response?.code === 'OVERPAYMENT') setWarning(response.remaining);
      else setError(expenseErrorMessage(failure));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal isOpen onClose={() => { if (!busy) onClose(); }} title="Добавить оплату">
      <form onSubmit={(event) => void save(event)} className="space-y-4">
        {error && <Alert variant="error">{error}</Alert>}
        {warning !== undefined && <Alert variant="warning">Остаток {expenseMoney(warning)}. Подтвердите переплату.</Alert>}
        <Input label="Сумма оплаты, ₸" inputMode="decimal" required value={amount} onChange={(event) => { setAmount(event.target.value); setWarning(undefined); }} />
        <Input label="Дата и время оплаты" type="datetime-local" required value={date} onChange={(event) => setDate(event.target.value)} />
        {expense.kind === 'salary' && (
          <Select label="Тип выплаты" value={kind} onChange={(event) => setKind(event.target.value)}>
            <option value="advance">Аванс</option><option value="final">Окончательная выплата</option><option value="other">Другая выплата</option>
          </Select>
        )}
        <Textarea label="Комментарий" maxLength={2000} value={note} onChange={(event) => setNote(event.target.value)} />
        <Input label="Чек или скриншот" type="file" accept={fileTypes} onChange={(event) => setFile(event.target.files?.[0])} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Назад</Button>
          <Button type="submit" loading={busy}>{warning === undefined ? 'Сохранить оплату' : 'Подтвердить переплату'}</Button>
        </div>
      </form>
    </Modal>
  );
}

export function ExpenseCancellation({ title, description, onClose, onSave }: {
  title: string; description?: string; onClose: () => void; onSave: (reason: string) => Promise<void>;
}) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try { await onSave(reason); }
    catch (failure) { setError(expenseErrorMessage(failure)); }
    finally { setBusy(false); }
  };
  return (
    <Modal isOpen onClose={() => { if (!busy) onClose(); }} title={title}>
      <form onSubmit={(event) => void save(event)} className="space-y-4">
        {error && <Alert variant="error">{error}</Alert>}
        {description && <p className="text-sm text-text-muted">{description}</p>}
        <Textarea label="Причина отмены (необязательно)" maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} />
        <div className="flex justify-end gap-2">
          <Button type="button" disabled={busy} variant="secondary" onClick={onClose}>Назад</Button>
          <Button type="submit" variant="destructive" loading={busy}>Подтвердить отмену</Button>
        </div>
      </form>
    </Modal>
  );
}
