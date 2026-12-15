import api from '../utils/api';
import type {
  StockAnalytics,
  PurchaseSuggestions,
  ApiResponse,
  DesignerKpiReport,
  ManagerActivityReport,
  ProductLifecycleStatus,
} from '../types';

export interface ProcurementOverviewData {
  day: string;
  awaitingSupplier: number;
  receivedToday: number;
  paidToSuppliers: number;
  criticalStock: number;
  lowStock: number;
  activeProducts: number;
}

export type CrmActivityPeriod = '1' | '7' | '30';
export type CrmActivityPoint = {
  day: string;
  orders: number;
  receipts: number;
  payments: number;
  tasks: number;
  launches?: number;
};
export type WorkflowCounts = Partial<Record<ProductLifecycleStatus, number>>;

class AnalyticsApi {
  private baseUrl = '/analytics';

  async getProcurementOverview(signal: AbortSignal): Promise<ProcurementOverviewData> {
    const { data } = await api.get<ApiResponse<ProcurementOverviewData>>(`${this.baseUrl}/procurement-overview`, { signal });
    if (!data.success || !data.data) throw new Error(data.message || 'Не удалось загрузить сводку закупок');
    return data.data;
  }

  async getCrmActivity(period: CrmActivityPeriod, signal: AbortSignal): Promise<CrmActivityPoint[]> {
    const { data } = await api.get<ApiResponse<CrmActivityPoint[]>>(`${this.baseUrl}/crm-activity`, { params: { period }, signal });
    if (!data.success || !data.data) throw new Error(data.message || 'Не удалось загрузить аналитику CRM');
    return data.data;
  }

  async getWorkflowCounts(signal: AbortSignal): Promise<WorkflowCounts> {
    const { data } = await api.get<ApiResponse<{ statusCounts: WorkflowCounts }>>('/products/workflow', {
      params: { limit: 1 }, signal,
    });
    if (!data.success || !data.data) throw new Error(data.message || 'Не удалось загрузить очередь товаров');
    return data.data.statusCounts;
  }

  async getStockAnalytics(params?: {
    categoryId?: number;
    supplierId?: number;
    page?: number;
    limit?: number;
  }): Promise<StockAnalytics> {
    const queryParams = new URLSearchParams();

    if (params?.categoryId) queryParams.append('categoryId', params.categoryId.toString());
    if (params?.supplierId) queryParams.append('supplierId', params.supplierId.toString());
    if (params?.page) queryParams.append('page', params.page.toString());
    if (params?.limit) queryParams.append('limit', params.limit.toString());

    const url = queryParams.toString()
      ? `${this.baseUrl}/stock-analytics?${queryParams}`
      : `${this.baseUrl}/stock-analytics`;

    const response = await api.get<ApiResponse<any>>(url);

    if (!response.data.success || !response.data.data) {
      throw new Error(response.data.message || 'Ошибка получения аналитики остатков');
    }

    const data = response.data.data;

    return {
      critical: data.critical || [],
      low: data.low || [],
      medium: data.medium || [],
      good: data.good || [],
      stats: {
        totalProducts: data.statistics?.total || 0,
        criticalCount: data.statistics?.critical || 0,
        lowCount: data.statistics?.low || 0,
        mediumCount: data.statistics?.medium || 0,
        goodCount: data.statistics?.good || 0,
      },
    } as StockAnalytics;
  }

  async getPurchaseSuggestions(params?: {
    minPriority?: 'critical' | 'high' | 'medium';
    categoryId?: number;
  }): Promise<PurchaseSuggestions> {
    const queryParams = new URLSearchParams();

    if (params?.minPriority) queryParams.append('minPriority', params.minPriority);
    if (params?.categoryId) queryParams.append('categoryId', params.categoryId.toString());

    const url = queryParams.toString()
      ? `${this.baseUrl}/purchase-suggestions?${queryParams}`
      : `${this.baseUrl}/purchase-suggestions`;

    const response = await api.get<ApiResponse<PurchaseSuggestions>>(url);

    if (!response.data.success || !response.data.data) {
      throw new Error(response.data.message || 'Ошибка получения рекомендаций по закупке');
    }

    return response.data.data;
  }

  async getLowStockProducts(params?: {
    categoryId?: number;
    supplierId?: number;
    limit?: number;
  }): Promise<any> {
    const queryParams = new URLSearchParams();

    if (params?.categoryId) queryParams.append('categoryId', params.categoryId.toString());
    if (params?.supplierId) queryParams.append('supplierId', params.supplierId.toString());
    if (params?.limit) queryParams.append('limit', params.limit.toString());

    const url = queryParams.toString()
      ? `/products/low-stock?${queryParams}`
      : `/products/low-stock`;

    const response = await api.get<ApiResponse<any>>(url);

    if (!response.data.success || !response.data.data) {
      throw new Error(response.data.message || 'Ошибка получения товаров с низким остатком');
    }

    return response.data.data;
  }

  async getDesignerKpiReport(params?: {
    from?: string;
    to?: string;
    designerId?: number;
  }): Promise<DesignerKpiReport> {
    const queryParams = new URLSearchParams();

    if (params?.from) queryParams.append('from', params.from);
    if (params?.to) queryParams.append('to', params.to);
    if (params?.designerId) queryParams.append('designerId', String(params.designerId));

    const url = queryParams.toString()
      ? `${this.baseUrl}/designer-kpi?${queryParams}`
      : `${this.baseUrl}/designer-kpi`;

    const response = await api.get<ApiResponse<DesignerKpiReport>>(url);

    if (!response.data.success || !response.data.data) {
      throw new Error(response.data.message || 'Ошибка получения KPI дизайнеров');
    }

    return response.data.data;
  }

  async getManagerActivityReport(params?: {
    from?: string;
    to?: string;
  }): Promise<ManagerActivityReport> {
    const queryParams = new URLSearchParams();

    if (params?.from) queryParams.append('from', params.from);
    if (params?.to) queryParams.append('to', params.to);

    const url = queryParams.toString()
      ? `${this.baseUrl}/manager-activity?${queryParams}`
      : `${this.baseUrl}/manager-activity`;

    const response = await api.get<ApiResponse<ManagerActivityReport>>(url);

    if (!response.data.success || !response.data.data) {
      throw new Error(response.data.message || 'Ошибка получения отчёта по менеджерам');
    }

    return response.data.data;
  }
}

const analyticsApi = new AnalyticsApi();
export default analyticsApi;
