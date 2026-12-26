import api from '../utils/api';
import type { ApiResponse } from '../types';

export type ExpenseKind = 'salary' | 'expense';
export type ExpenseSection = 'salary' | 'warehouse' | 'services' | 'delivery' | 'other';
export type DeliveryType = 'supplier' | 'customer' | 'express' | 'exchange';
export const deliveryLabels: Record<DeliveryType, string> = {
  supplier: 'Поставщик → склад', customer: 'Склад → клиент', express: 'Экспресс с Байсата', exchange: 'Обмен или замена',
};
export type ExpenseRange = { from: string; to: string };
export type PaymentKind = 'payment' | 'advance' | 'final' | 'other';
export type ExpenseStatus = 'unpaid' | 'partial' | 'paid' | 'cancelled';
export type ExpenseCategory = { id: number; name: string; parentId: number | null };
export type ExpensePerson = { id: number; name: string };

export interface ExpenseInput {
  kind: ExpenseKind;
  section: ExpenseSection;
  title: string;
  employeeId: number | null;
  payerId: number | null;
  categoryId: number | null;
  articleId: number | null;
  period: string | null;
  dueDate: string;
  amount: string;
  note: string;
  repeating: boolean;
  recipient: string;
  deliveryType: DeliveryType;
  deliveryRoute: string;
  advancedBy: number | null;
  paymentRequestId?: string;
}

export interface ExpenseRow {
  id: number;
  kind: ExpenseKind;
  section: ExpenseSection;
  title: string;
  employeeId: number | null;
  payerId: number | null;
  categoryId: number | null;
  articleId: number | null;
  period: string | null;
  dueDate: string;
  amount: string;
  note: string | null;
  seriesId: string | null;
  recurrenceEnabled: boolean;
  salaryProfile: ExpensePerson | null;
  salaryBase: string | null;
  bonus: string;
  deduction: string;
  recipient: string | null;
  deliveryType: DeliveryType | null;
  deliveryRoute: string | null;
  advancedBy: number | null;
  advancePayer: ExpensePerson | null;
  employee: ExpensePerson | null;
  payer: ExpensePerson | null;
  category: ExpenseCategory | null;
  article: ExpenseCategory | null;
  status: ExpenseStatus;
  overdue: boolean;
  paid: string;
  remaining: string;
  overpaid: string;
}

export interface ExpensePayment {
  id: number;
  kind: PaymentKind;
  amount: string;
  paidAt: string;
  note: string | null;
  cancelledAt: string | null;
}

export interface ExpenseFile {
  id: number;
  paymentId: number | null;
  originalName: string;
}

export interface ExpenseEvent {
  id: number;
  actorName: string;
  action: string;
  note: string | null;
  createdAt: string;
  details: {
    before?: { amount?: string; dueDate?: string };
    after?: { amount?: string; dueDate?: string };
    amount?: string;
    kind?: 'bonus' | 'deduction';
  } | null;
}

export type ExpenseDetail = ExpenseRow & {
  payments: ExpensePayment[];
  files: ExpenseFile[];
  events: ExpenseEvent[];
};

export type ExpenseDirectory = { categories: ExpenseCategory[]; employees: ExpensePerson[] };
export type PlannedSalary = { profileId: number; name: string; userId: number | null; amount: string; dueDate: string };
export type ExpenseList = {
  today: string;
  items: ExpenseRow[];
  plannedSalaries: PlannedSalary[];
  calendar: ExpenseRow[];
  upcoming: ExpenseRow[];
  overdue: ExpenseRow[];
  sections: { key: ExpenseSection; paid: string; remaining: string; overdue: string }[];
  deliveries: { key: DeliveryType; count: number; amount: string; reimbursement: string }[];
  summaries: { accrued: string; paid: string; remaining: string; overdue: string };
};
export type ExpenseReport = {
  months: { month: string; paid: string }[];
  categories: { id: number | null; name: string; paid: string }[];
  payments: { id: number; amount: string; paidAt: string; expense: {
    id: number; kind: ExpenseKind; title: string; categoryId: number | null; employee: Pick<ExpensePerson, 'name'> | null;
    salaryProfile: Pick<ExpensePerson, 'name'> | null;
  } }[];
};
export type SalaryProfileInput = { name: string; userId: number | null; baseAmount: string; startMonth: string; payDay: number };
export type SalaryProfile = SalaryProfileInput & { id: number };
export type PackagingUnit = 'piece' | 'meter' | 'roll';
export type MaterialInput = { productId: number; unit: PackagingUnit; unitCost: string; active: boolean };
export type PackagingMaterial = MaterialInput & {
  id: number; product: { id: number; name: string; internalName?: string; article: string };
};
export type PackagingHistory = {
  total: string; materials: PackagingMaterial[];
  issues: { id: number; materialName: string; unit: PackagingUnit; quantity: string; unitCost: string;
    cost: string; actorName: string; createdAt: string; cancelledAt: string | null; cancelReason: string | null }[];
};

const base = '/business-expenses';
const dataOf = <T>(response: { data: ApiResponse<T> }) => {
  if (!response.data.success || response.data.data === undefined) throw new Error(response.data.message || 'Не удалось загрузить данные');
  return response.data.data;
};

const businessExpensesApi = {
  list: async (month: string, section: ExpenseSection | undefined, days: number, signal: AbortSignal, range?: ExpenseRange) =>
    dataOf(await api.get<ApiResponse<ExpenseList>>(base, { params: { month, section, days, ...range }, signal })),
  directory: async (signal?: AbortSignal) => dataOf(await api.get<ApiResponse<ExpenseDirectory>>(`${base}/directory`, { signal })),
  report: async (month: string, section: ExpenseSection | undefined, signal: AbortSignal) =>
    dataOf(await api.get<ApiResponse<ExpenseReport>>(`${base}/report`, { params: { month, section }, signal })),
  profiles: async () => dataOf(await api.get<ApiResponse<SalaryProfile[]>>(`${base}/salary-profiles`)),
  saveProfile: async (input: SalaryProfileInput, id?: number) => id
    ? api.patch(`${base}/salary-profiles/${id}`, input)
    : api.post(`${base}/salary-profiles`, input),
  salaryAdjustment: async (id: number, kind: 'bonus' | 'deduction', amount: string, note: string, requestId: string) =>
    api.post(`${base}/${id}/salary-adjustments`, { kind, amount, note, requestId }),
  packaging: async (month: string, range?: ExpenseRange, signal?: AbortSignal) =>
    dataOf(await api.get<ApiResponse<PackagingHistory>>(`${base}/packaging`, { params: { month, ...range }, signal })),
  saveMaterial: async (input: MaterialInput, id?: number) => id
    ? api.patch(`${base}/packaging/materials/${id}`, input)
    : api.post(`${base}/packaging/materials`, input),
  issuePackaging: async (requestId: string, lines: { materialId: number; quantity: string }[]) =>
    api.post(`${base}/packaging/issues`, { requestId, lines }),
  cancelIssue: async (id: number, reason: string) => api.post(`${base}/packaging/issues/${id}/cancel`, { reason }),
  detail: async (id: number, signal?: AbortSignal) => dataOf(await api.get<ApiResponse<ExpenseDetail>>(`${base}/${id}`, { signal })),
  save: async (input: ExpenseInput, id?: number) => dataOf(id
    ? await api.patch<ApiResponse<{ id: number }>>(`${base}/${id}`, input)
    : await api.post<ApiResponse<{ id: number }>>(base, input)),
  addPayment: async (id: number, form: FormData) => api.post(`${base}/${id}/payments`, form, { headers: { 'Content-Type': 'multipart/form-data' } }),
  cancel: async (id: number, reason: string, paymentId?: number) =>
    api.post(`${base}/${id}${paymentId ? `/payments/${paymentId}` : ''}/cancel`, { reason }),
  repeat: async (id: number) => dataOf(await api.post<ApiResponse<{ id: number }>>(`${base}/${id}/repeat-next`)),
  saveCategory: async (name: string, parentId: number | null, id?: number) => id
    ? api.patch(`${base}/categories/${id}`, { name })
    : api.post(`${base}/categories`, { name, parentId }),
  addFile: async (id: number, file: File) => {
    const body = new FormData();
    body.set('file', file);
    await api.post(`${base}/${id}/files`, body, { headers: { 'Content-Type': 'multipart/form-data' } });
  },
  download: async (id: number, file: ExpenseFile) => {
    const response = await api.get<Blob>(`${base}/${id}/files/${file.id}`, { responseType: 'blob' });
    const url = URL.createObjectURL(response.data);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = file.originalName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};

export default businessExpensesApi;
