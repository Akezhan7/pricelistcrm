import axios from 'axios';
import type { ApiResponse } from '../types';
import type { SupplierPortalAccount, SupplierRequest, SupplierRequestStatus, SupplierResponseItem, SupplierResponsePhotos } from '../types/supplierPortal';

export const supplierPortalHttp = axios.create({ baseURL: `${process.env.REACT_APP_API_URL || '/api'}/supplier-portal`, timeout: 15000 });
supplierPortalHttp.interceptors.request.use((config) => {
  const token = localStorage.getItem('supplierPortalToken');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});
supplierPortalHttp.interceptors.response.use((response) => response, (error) => {
  const currentToken = localStorage.getItem('supplierPortalToken');
  if (error.response?.status === 401 && currentToken && error.config?.headers?.Authorization === `Bearer ${currentToken}`) {
    localStorage.removeItem('supplierPortalToken');
    window.dispatchEvent(new Event('supplier-portal-session-ended'));
  }
  return Promise.reject(new Error(error.response?.data?.message || 'Не удалось связаться с сервером. Проверьте соединение'));
});

async function data<T>(promise: Promise<{ data: ApiResponse<T> }>): Promise<T> {
  const response = await promise;
  if (!response.data.success || response.data.data === undefined) throw new Error(response.data.message || 'Не удалось выполнить запрос');
  return response.data.data;
}
const supplierPortalApi = {
  loginWithLink: (key: string) => data<{ token: string; account: SupplierPortalAccount }>(supplierPortalHttp.post('/auth/link', { key })),
  me: () => data<SupplierPortalAccount>(supplierPortalHttp.get('/me')),
  orders: (page = 1, status = '') => data<{
    orders: { id: number; orderNumber: string; revision: number; status: SupplierRequestStatus; createdAt: string; itemCount: number }[];
    pagination: { page: number; pages: number; total: number };
  }>(supplierPortalHttp.get('/orders', { params: { page, status: status || undefined } })),
  details: (orderId: number) => data<{ requests: SupplierRequest[] }>(supplierPortalHttp.get(`/orders/${orderId}`)),
  respond: (orderId: number, requestId: number, items: SupplierResponseItem[], photos?: SupplierResponsePhotos) => {
    const url = `/orders/${orderId}/responses`;
    const attachments = items.flatMap(({ availability, orderItemId }) => {
      const photo = photos?.[orderItemId];
      return availability === 'replacement' && photo ? [{ orderItemId, photo }] : [];
    });
    if (!attachments.length) return data<SupplierRequest>(supplierPortalHttp.post(url, { requestId, items }));
    const form = new FormData();
    form.append('payload', JSON.stringify({ requestId, items, photoItemIds: attachments.map(({ orderItemId }) => orderItemId) }));
    attachments.forEach(({ photo }) => form.append('photos', photo));
    return data<SupplierRequest>(supplierPortalHttp.post(url, form));
  },
};
export default supplierPortalApi;
