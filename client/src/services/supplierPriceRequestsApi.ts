import api from '../utils/api';
import { supplierPortalHttp } from './supplierPortalApi';
import type { ApiResponse, Supplier } from '../types';
import type { PriceProposal, PriceRequestDecision, PriceRequestsPage, SupplierPriceRequest } from '../types/supplierPriceRequests';
import type { SupplierResponsePhotos } from '../types/supplierPortal';

async function unwrap<T>(request: Promise<{ data: ApiResponse<T> }>): Promise<T> {
  const { data } = await request;
  if (!data.success || data.data === undefined) throw new Error(data.message || 'Не удалось обработать запрос цен');
  return data.data;
}

const staffPath = (supplierId: number) => `/suppliers/${supplierId}/price-requests`;
const portalPath = '/price-requests';

export const supplierPriceRequestsApi = {
  supplier: (id: number) => unwrap<{ supplier: Supplier }>(api.get(`/suppliers/${id}`)),
  list: (id: number, page: number) => unwrap<PriceRequestsPage>(api.get(staffPath(id), { params: { page } })),
  detail: (id: number, requestId: number) => unwrap<SupplierPriceRequest>(api.get(`${staffPath(id)}/${requestId}`)),
  create: (id: number, productIds: number[]) => unwrap<SupplierPriceRequest>(api.post(staffPath(id), { productIds })),
  approve: (id: number, requestId: number, selections: PriceRequestDecision[]) =>
    unwrap<SupplierPriceRequest>(api.post(`${staffPath(id)}/${requestId}/approve`, { selections })),
  portalList: (page: number) => unwrap<PriceRequestsPage>(supplierPortalHttp.get(portalPath, { params: { page } })),
  portalDetail: (id: number) => unwrap<SupplierPriceRequest>(supplierPortalHttp.get(`${portalPath}/${id}`)),
  respond: (id: number, items: PriceProposal[], photos: SupplierResponsePhotos) => {
    const url = `${portalPath}/${id}/response`;
    const attachments = items.flatMap(({ kind, productId }) => {
      const photo = photos[productId];
      return kind === 'replacement' && photo ? [{ productId, photo }] : [];
    });
    if (!attachments.length) return unwrap<SupplierPriceRequest>(supplierPortalHttp.post(url, { items }));

    const form = new FormData();
    form.append('payload', JSON.stringify({ items, photoItemIds: attachments.map(({ productId }) => productId) }));
    attachments.forEach(({ photo }) => form.append('photos', photo));
    return unwrap<SupplierPriceRequest>(supplierPortalHttp.post(url, form));
  },
};
