import { isAxiosError } from 'axios';
import type { ApiResponse, Market, Product } from '../types';
import api from '../utils/api';

export type SearchPriority = 'urgent' | 'regular';
export type SearchProduct = Pick<Product, 'id' | 'name' | 'internalName' | 'article' | 'image'>;
export type SearchTask = {
  id: number;
  product: SearchProduct;
  createdAt: string;
  promotedAt: string | null;
  closedAt: string | null;
};
export type SearchSupplier = {
  id: number;
  name: string;
  phone: string;
  address: string;
  price?: string | number;
};
type SearchOrder = { id: number; orderNumber: string; status: string };
export type SearchTaskDetails = SearchTask & {
  images: string[];
  variation: { name: string; value: string; sku?: string } | null;
  suppliers: SearchSupplier[];
  lastPurchase?: { supplier: string; price: string | number } | null;
  requestedQuantity?: number | null;
  purchaseOrder?: SearchOrder | null;
};
export type SearchTasks = {
  tasks: SearchTask[];
  counts: Record<SearchPriority, number>;
  pagination: { total: number; page: number; pages: number; limit: number };
};
type SupplierOffer = { price: string } & ({
  supplierId: number;
} | {
  name: string;
  phone: string;
  marketId: number;
  sectorId?: number;
  row: string;
  container: string;
});

const baseUrl = '/collector/supplier-search';

function responseData<T>(response: ApiResponse<T>): T {
  if (!response.success || response.data == null) {
    throw new Error(response.message || 'Не удалось получить данные поиска');
  }
  return response.data;
}

export function getSearchError(error: unknown, fallback: string) {
  return (isAxiosError<{ message?: string }>(error) && error.response?.data?.message) || fallback;
}

const supplierSearchApi = {
  async list(priority: SearchPriority, closed: boolean, page: number, signal: AbortSignal) {
    const { data } = await api.get<ApiResponse<SearchTasks>>(baseUrl, { params: { priority, closed, page }, signal });
    return responseData(data);
  },
  async details(id: number, signal?: AbortSignal) {
    const { data } = await api.get<ApiResponse<SearchTaskDetails>>(`${baseUrl}/${id}`, { signal });
    return responseData(data);
  },
  async create(productId: number, procurementListItemId?: number) {
    await api.post(baseUrl, { productId, procurementListItemId });
  },
  async createFromResponse(productId: number, supplierRequestId: number, orderItemId: number) {
    await api.post(baseUrl, { productId, supplierRequestId, orderItemId });
  },
  async markets(signal: AbortSignal) {
    const { data } = await api.get<ApiResponse<{ markets: Market[] }>>('/markets', { signal });
    return responseData(data).markets;
  },
  async matchSuppliers(phone: string, signal: AbortSignal) {
    const { data } = await api.get<ApiResponse<SearchSupplier[]>>(`${baseUrl}/supplier-matches`, { params: { phone }, signal });
    return responseData(data);
  },
  async saveSupplier(id: number, offer: SupplierOffer) {
    await api.post(`${baseUrl}/${id}/suppliers`, offer);
  },
  async purchase(id: number, input: { supplierId: number; quantity: number; price: string }) {
    const { data } = await api.post<ApiResponse<{ order: SearchOrder }>>(`${baseUrl}/${id}/purchase`, input);
    return responseData(data).order;
  },
  async close(id: number) {
    await api.post(`${baseUrl}/${id}/close`);
  },
};

export default supplierSearchApi;
