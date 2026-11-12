import api from '../utils/api';
import type { ApiResponse } from '../types';
import type { SupplierPortalAccount } from '../types/supplierPortal';

export const supplierPortalAccountsApi = {
  async get(supplierId: number) {
    const response = await api.get<ApiResponse<SupplierPortalAccount | null>>(`/suppliers/${supplierId}/portal-account`);
    if (!response.data.success || response.data.data === undefined) throw new Error(response.data.message || 'Не удалось загрузить доступ');
    return response.data.data;
  },
  async save(supplierId: number, payload: { isActive: boolean }) {
    const response = await api.put<ApiResponse<SupplierPortalAccount>>(`/suppliers/${supplierId}/portal-account`, payload);
    if (!response.data.success || !response.data.data) throw new Error(response.data.message || 'Не удалось сохранить доступ');
    return response.data.data;
  },
};
