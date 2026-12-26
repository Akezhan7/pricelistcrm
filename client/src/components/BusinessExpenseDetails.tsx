import { useState } from 'react';
import { ArrowLeft, Download, FilePlus2, Pencil, Plus } from 'lucide-react';
import { Alert, Badge, Button, Input } from './ui';
import { expenseErrorMessage, expenseMoney } from './BusinessExpenseForms';
import businessExpensesApi, { deliveryLabels, type ExpenseDetail, type ExpenseFile, type ExpenseRow } from '../services/businessExpensesApi';

const dateFormatter = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Asia/Qyzylorda', dateStyle: 'medium' });
const timeFormatter = new Intl.DateTimeFormat('ru-RU', { timeZone: 'Asia/Qyzylorda', dateStyle: 'medium', timeStyle: 'short' });
export const expenseDate = (date: string) => dateFormatter.format(new Date(`${date}T00:00:00+05:00`));
export const expenseTitle = (expense: ExpenseRow) => expense.kind === 'salary'
  ? expense.salaryProfile?.name ?? expense.employee?.name ?? 'Зарплата' : expense.title;

const statusLabels = { unpaid: 'Не оплачено', partial: 'Частично оплачено', paid: 'Оплачено', cancelled: 'Отменено' };
const paymentLabels = { payment: 'Оплата', advance: 'Аванс', final: 'Окончательная выплата', other: 'Другая выплата' };
const eventLabels: Record<string, string> = {
  created: 'Создано обязательство', updated: 'Изменено обязательство', repeated: 'Создано на следующий месяц',
  payment_added: 'Добавлена оплата', payment_cancelled: 'Отменена оплата', cancelled: 'Отменено обязательство', file_added: 'Добавлен документ',
};

export function ExpenseBadges({ expense }: { expense: ExpenseRow }) {
  return (
    <span className="flex flex-wrap gap-1">
      <Badge variant={expense.status === 'paid' ? 'success' : expense.status === 'partial' ? 'warning' : 'outline'}>
        {statusLabels[expense.status]}
      </Badge>
      {expense.overdue && <Badge variant="danger">Просрочено</Badge>}
      {expense.advancedBy && expense.status !== 'cancelled' && (
        <Badge variant={expense.status === 'paid' ? 'success' : 'info'}>
          {expense.status === 'paid' ? 'Возмещено' : 'К возмещению'}
        </Badge>
      )}
    </span>
  );
}

export function BusinessExpenseDetails({ expense, manager, onBack, onEdit, onPay, onCancel, onRefresh, onRepeat, onAdjust }: {
  expense: ExpenseDetail;
  manager: boolean;
  onBack: () => void;
  onEdit: () => void;
  onPay: () => void;
  onCancel: (id?: number) => void;
  onRefresh: () => void;
  onRepeat: (id: number) => void;
  onAdjust: (kind: 'bonus' | 'deduction') => void;
}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showFile, setShowFile] = useState(false);
  const [file, setFile] = useState<File>();
  const active = expense.status !== 'cancelled';
  const hasPayments = expense.payments.some(({ cancelledAt }) => !cancelledAt);
  const run = async (handler: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try { await handler(); }
    catch (failure) { setError(expenseErrorMessage(failure)); }
    finally { setBusy(false); }
  };
  const fileButton = (item: ExpenseFile) => (
    <Button key={item.id} type="button" size="sm" variant="secondary" leftIcon={Download} disabled={busy}
      className="max-w-full break-all" onClick={() => void run(() => businessExpensesApi.download(expense.id, item))}>
      {item.originalName}
    </Button>
  );

  return (
    <div className="space-y-4">
      <Button type="button" variant="ghost" leftIcon={ArrowLeft} onClick={onBack}>К расходам</Button>
      {error && <Alert variant="error">{error}</Alert>}
      <section className="space-y-4 rounded-xl border border-border-subtle bg-brand-white p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-2">
            <h2 className="break-words text-2xl font-semibold">{expenseTitle(expense)}</h2>
            <p className="text-sm text-text-muted">
              {expense.category?.name ?? 'Заработная плата'}{expense.article && ` · ${expense.article.name}`}
              {expense.period && ` · ${expense.period.slice(0, 7)}`}
            </p>
            <ExpenseBadges expense={expense} />
          </div>
          {active && (
            <div className="flex flex-wrap gap-2">
              {manager && <Button type="button" variant="secondary" leftIcon={Pencil} onClick={onEdit}>Редактировать</Button>}
              {(manager || expense.status !== 'paid') && <Button type="button" leftIcon={Plus} onClick={onPay}>
                {expense.advancedBy ? 'Внести возмещение' : 'Добавить оплату'}
              </Button>}
            </div>
          )}
        </div>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {([['Начислено', expenseMoney(expense.amount)], ['Оплачено', expenseMoney(expense.paid)],
            ['Остаток', expenseMoney(expense.remaining)], ['Срок оплаты', expenseDate(expense.dueDate)]]).map(([label, value]) => (
            <div key={label} className="rounded-lg bg-surface-inset p-3">
              <dt className="text-sm text-text-muted">{label}</dt><dd className="break-words font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        {expense.kind === 'salary' && <dl className="grid grid-cols-3 gap-3 border-t border-border-subtle pt-3 text-sm">
          {[['Оклад', expense.salaryBase ?? expense.amount], ['Премии', expense.bonus], ['Удержания', expense.deduction]]
            .map(([label, amount]) => <div key={label}><dt className="text-text-muted">{label}</dt><dd className="font-semibold">{expenseMoney(amount)}</dd></div>)}
        </dl>}
        {expense.recipient && <p className="text-sm">Для кого или для чего · {expense.recipient}</p>}
        {expense.deliveryType && <p className="text-sm">{deliveryLabels[expense.deliveryType]} · {expense.deliveryRoute}</p>}
        {expense.advancePayer && <p className="text-sm">Оплатил сотрудник · {expense.advancePayer.name}</p>}
        {Number(expense.overpaid) > 0 && <Alert variant="warning">Переплата {expenseMoney(expense.overpaid)}</Alert>}
        {expense.payer && <p className="text-sm">Ответственный за оплату · {expense.payer.name}</p>}
        {expense.note && <p className="whitespace-pre-wrap break-words text-sm">{expense.note}</p>}
        {manager && active && (
          <div className="flex flex-wrap gap-2">
            {expense.kind === 'salary' && <>
              <Button type="button" variant="outline" onClick={() => onAdjust('bonus')}>Добавить премию</Button>
              <Button type="button" variant="outline" onClick={() => onAdjust('deduction')}>Добавить удержание</Button>
            </>}
            {expense.seriesId && expense.recurrenceEnabled && (
              <Button type="button" variant="outline" disabled={busy} onClick={() => void run(async () => {
                const result = await businessExpensesApi.repeat(expense.id);
                onRepeat(result.id);
              })}>Создать на следующий месяц</Button>
            )}
            {!hasPayments && <Button type="button" variant="ghost" onClick={() => onCancel()}>Отменить начисление</Button>}
          </div>
        )}
        {manager && active && hasPayments && (
          <p className="text-sm text-text-muted">
            У начисления есть оплаты, поэтому оно остаётся в учёте. Ошибочную запись можно исправить в истории оплат.
          </p>
        )}
      </section>
      <section className="space-y-3 rounded-xl border border-border-subtle bg-brand-white p-4 sm:p-6">
        <h2 className="text-lg font-semibold">История оплат</h2>
        {expense.payments.length === 0 && <p className="text-sm text-text-muted">Оплат пока нет.</p>}
        <ul className="divide-y divide-border-subtle">
          {expense.payments.map((payment) => (
            <li key={payment.id} className="space-y-2 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-1">
                  <p className="font-semibold">{expenseMoney(payment.amount)} · {paymentLabels[payment.kind]}</p>
                  <p className="text-sm text-text-muted">{timeFormatter.format(new Date(payment.paidAt))}</p>
                </div>
                {payment.cancelledAt ? <Badge variant="outline">Отменена</Badge> : manager &&
                  <Button type="button" size="sm" variant="ghost" onClick={() => onCancel(payment.id)}>Отменить оплату</Button>}
              </div>
              {payment.note && <p className="whitespace-pre-wrap break-words text-sm">{payment.note}</p>}
              <div className="flex flex-wrap gap-2">{expense.files.filter(({ paymentId }) => paymentId === payment.id).map(fileButton)}</div>
            </li>
          ))}
        </ul>
      </section>
      <section className="space-y-3 rounded-xl border border-border-subtle bg-brand-white p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Документы обязательства</h2>
          {manager && active && <Button type="button" variant="secondary" leftIcon={FilePlus2} onClick={() => setShowFile(!showFile)}>Добавить документ</Button>}
        </div>
        <div className="flex flex-wrap gap-2">{expense.files.filter(({ paymentId }) => paymentId === null).map(fileButton)}</div>
        {showFile && (
          <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
            event.preventDefault();
            if (!file) return;
            void run(async () => {
              await businessExpensesApi.addFile(expense.id, file);
              setShowFile(false);
              setFile(undefined);
              onRefresh();
            });
          }}>
            <Input label="Документ" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" required onChange={(event) => setFile(event.target.files?.[0])} />
            <Button loading={busy} type="submit">Загрузить</Button>
          </form>
        )}
      </section>
      <details className="rounded-xl border border-border-subtle bg-brand-white p-4 sm:p-6">
        <summary className="cursor-pointer font-semibold">История изменений</summary>
        <ul className="mt-2 divide-y divide-border-subtle">
          {expense.events.map((event) => (
            <li key={event.id} className="space-y-1 py-2 text-sm">
              <p className="font-medium">{event.action === 'salary_adjustment'
                ? event.details?.kind === 'bonus' ? 'Добавлена премия' : 'Добавлено удержание'
                : eventLabels[event.action] ?? event.action}</p>
              <p className="text-text-muted">{event.actorName} · {timeFormatter.format(new Date(event.createdAt))}</p>
              {event.details?.amount && <p>{expenseMoney(event.details.amount)}</p>}
              {event.details?.before?.amount && event.details.after?.amount && event.details.before.amount !== event.details.after.amount &&
                <p>Сумма изменена с {expenseMoney(event.details.before.amount)} на {expenseMoney(event.details.after.amount)}</p>}
              {event.details?.before?.dueDate && event.details.after?.dueDate && event.details.before.dueDate !== event.details.after.dueDate &&
                <p>Срок изменён с {expenseDate(event.details.before.dueDate)} на {expenseDate(event.details.after.dueDate)}</p>}
              {event.note && <p className="break-words">{event.note}</p>}
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
