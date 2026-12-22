import { useState, type FormEvent } from 'react';
import { Alert, Button, Input, Modal, Select } from './ui';
import { expenseErrorMessage } from './BusinessExpenseForms';
import businessExpensesApi, { type ExpenseDirectory } from '../services/businessExpensesApi';

export function BusinessExpenseDirectory({ directory, onClose, onChange }: {
  directory: ExpenseDirectory;
  onClose: () => void;
  onChange: () => Promise<void>;
}) {
  const [itemId, setItemId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [parentId, setParentId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await businessExpensesApi.saveCategory(name, parentId, itemId ?? undefined);
      await onChange();
      setItemId(null);
      setParentId(null);
      setName('');
    } catch (failure) {
      setError(expenseErrorMessage(failure));
    } finally {
      setBusy(false);
    }
  };
  const roots = directory.categories.filter(({ parentId: parent }) => parent === null);
  return (
    <Modal isOpen onClose={() => { if (!busy) onClose(); }} title="Категории и статьи">
      <form onSubmit={(event) => void submit(event)} className="space-y-4">
        {error && <Alert variant="error">{error}</Alert>}
        <Select label="Действие" value={itemId ?? ''} onChange={(event) => {
          const selected = directory.categories.find(({ id }) => id === Number(event.target.value));
          setItemId(selected?.id ?? null);
          setName(selected?.name ?? '');
          setParentId(selected?.parentId ?? null);
        }}>
          <option value="">Создать категорию или статью</option>
          {roots.map((category) => (
            <optgroup key={category.id} label={category.name}>
              <option value={category.id}>{category.name}</option>
              {directory.categories.filter(({ parentId: parent }) => parent === category.id)
                .map((article) => <option key={article.id} value={article.id}>{article.name}</option>)}
            </optgroup>
          ))}
        </Select>
        {!itemId && (
          <Select label="Родительская категория" value={parentId ?? ''} onChange={(event) => setParentId(Number(event.target.value) || null)}>
            <option value="">Нет — создать категорию</option>
            {roots.map(({ id, name: label }) => <option key={id} value={id}>{label}</option>)}
          </Select>
        )}
        <Input label="Название" required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} />
        <div className="flex justify-end">
          <Button type="submit" loading={busy}>{itemId ? 'Переименовать' : 'Создать'}</Button>
        </div>
      </form>
    </Modal>
  );
}
