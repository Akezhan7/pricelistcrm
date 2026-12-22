import { useState, type FormEvent } from 'react';
import { isAxiosError } from 'axios';
import { Alert, Button, Input, Modal, Select, Textarea } from './ui';
import businessExpensesApi, { type ExpenseDetail, type ExpenseDirectory, type ExpenseInput, type ExpenseKind } from '../services/businessExpensesApi';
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

const localTime = () => {
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Qyzylorda', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}`;
};

export function ExpenseEditor({ kind, expense, directory, month, onClose, onSaved }: {
  kind: ExpenseKind;
  expense?: ExpenseDetail;
  directory: ExpenseDirectory;
  month: string;
  onClose: () => void;
  onSaved: (id: number) => void;
}) {
  const [draft, setDraft] = useState<ExpenseInput>(() => ({
    kind, title: expense?.title ?? '', employeeId: expense?.employeeId ?? null, payerId: expense?.payerId ?? null,
    categoryId: expense?.categoryId ?? null, articleId: expense?.articleId ?? null,
    period: expense?.period ?? (kind === 'salary' ? `${month}-01` : null),
    dueDate: expense?.dueDate ?? (month === currentWorkday().slice(0, 7) ? currentWorkday() : `${month}-01`),
    amount: expense?.amount ?? '', note: expense?.note ?? '', repeating: Boolean(expense?.seriesId),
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
      const { id } = await businessExpensesApi.save({ ...draft, period, amount: normalizeAmount(draft.amount) }, expense?.id);
      onSaved(id);
    } catch (failure) {
      setError(expenseErrorMessage(failure));
    } finally {
      setBusy(false);
    }
  };

  const employeeIsAvailable = directory.employees.some(({ id }) => id === draft.employeeId);
  return (
    <Modal isOpen onClose={() => { if (!busy) onClose(); }} title={expense ? 'Редактировать обязательство' : kind === 'salary' ? 'Начислить зарплату' : 'Добавить расход'}>
      <form onSubmit={(event) => void save(event)} className="space-y-4">
        {error && <Alert variant="error">{error}</Alert>}
        {kind === 'salary' ? (
          <Select id="expense-editor-employee" label="Сотрудник" required value={draft.employeeId ?? ''} onChange={(event) => set('employeeId', Number(event.target.value) || null)}>
            <option value="">Выберите сотрудника</option>
            {!employeeIsAvailable && expense?.employee && <option value={expense.employee.id}>{expense.employee.name}</option>}
            {directory.employees.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </Select>
        ) : (
          <>
            <Input label="Название расхода" required maxLength={160} value={draft.title} onChange={(event) => set('title', event.target.value)} />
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
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" checked={draft.repeating} onChange={(event) => {
                const checked = event.target.checked;
                setDraft((old) => ({ ...old, repeating: checked, period: old.period ?? (checked ? `${month}-01` : null) }));
              }} />
              Повторяющийся расход
            </label>
          </>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <fieldset className="grid grid-cols-[minmax(0,1fr)_5.5rem] gap-2">
            <legend className="mb-1.5 text-caption font-medium">Расчётный месяц</legend>
            <Select aria-label="Расчётный месяц" required={kind === 'salary' || draft.repeating} value={draft.period?.slice(5, 7) ?? ''}
              onChange={(event) => set('period', event.target.value
                ? `${draft.period?.slice(0, 4) ?? month.slice(0, 4)}-${event.target.value}-01` : null)}>
              <option value="">Выбрать</option>
              {monthNames.map((name, index) => <option key={name} value={String(index + 1).padStart(2, '0')}>{name}</option>)}
            </Select>
            <Input aria-label="Расчётный год" type="number" min={2000} max={9999} required={Boolean(draft.period)}
              disabled={!draft.period} value={draft.period ? year : ''}
              onChange={(event) => setYear(event.target.value)} />
          </fieldset>
          <Input type="date" label="Плановая дата оплаты" required value={draft.dueDate} onChange={(event) => set('dueDate', event.target.value)} />
        </div>
        <Input label="Утверждённая сумма, ₸" inputMode="decimal" required value={draft.amount} onChange={(event) => set('amount', event.target.value)} />
        <Textarea label="Комментарий" maxLength={2000} value={draft.note} onChange={(event) => set('note', event.target.value)} />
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

export function ExpenseCancellation({ onClose, onSave }: { onClose: () => void; onSave: (reason: string) => Promise<void> }) {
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
    <Modal isOpen onClose={() => { if (!busy) onClose(); }} title="Отмена записи">
      <form onSubmit={(event) => void save(event)} className="space-y-4">
        {error && <Alert variant="error">{error}</Alert>}
        <Textarea label="Причина отмены" required maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} />
        <div className="flex justify-end gap-2">
          <Button type="button" disabled={busy} variant="secondary" onClick={onClose}>Назад</Button>
          <Button type="submit" variant="destructive" loading={busy}>Подтвердить отмену</Button>
        </div>
      </form>
    </Modal>
  );
}
