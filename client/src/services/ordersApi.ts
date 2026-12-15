import api from '../utils/api';
import type { ManualSupplierDraft, ManualSupplierInput, PendingSupplierResponse, SupplierApprovalHistory, SupplierDecision, SupplierRequest } from '../types/supplierPortal';
import type {
  Order,
  OrdersResponse,
  CreateOrderDto,
  UpdateOrderDto,
  ChangeOrderStatusDto,
  AssignCollectorDto,
  OrderStatusOptions,
  OrderFilters,
  OrderSettlementHistory,
  OrderSettlementType,
  ApiResponse
} from '../types';

class OrdersApi {
  private baseUrl = '/orders';

  async getPendingSupplierResponses(signal?: AbortSignal): Promise<PendingSupplierResponse[]> {
    const { data } = await api.get<ApiResponse<PendingSupplierResponse[]>>(`${this.baseUrl}/supplier-responses/pending`, { signal });
    if (!data.success || !data.data) throw new Error(data.message || 'Не удалось загрузить ответы поставщиков');
    return data.data;
  }

  async getManualSupplierDraft(id: number): Promise<ManualSupplierDraft> {
    const { data } = await api.get<ApiResponse<ManualSupplierDraft>>(`${this.baseUrl}/${id}/supplier-manual`);
    if (!data.data) throw new Error(data.message || 'Не удалось открыть ручное согласование');
    return data.data;
  }

  async confirmSupplierManually(id: number, input: ManualSupplierInput): Promise<void> {
    await api.post(`${this.baseUrl}/${id}/supplier-manual`, input);
  }
  async getSupplierRequests(id: number): Promise<SupplierApprovalHistory> {
    const response = await api.get<ApiResponse<SupplierApprovalHistory>>(`${this.baseUrl}/${id}/supplier-requests`);
    if (!response.data.success || !response.data.data) throw new Error(response.data.message || 'Не удалось загрузить согласование');
    return response.data.data;
  }

  async publishSupplierRequest(id: number, publicComment: string): Promise<SupplierRequest> {
    const response = await api.post<ApiResponse<SupplierRequest>>(`${this.baseUrl}/${id}/supplier-requests`, { publicComment });
    if (!response.data.success || !response.data.data) throw new Error(response.data.message || 'Не удалось опубликовать заявку');
    return response.data.data;
  }

  async decideSupplierRequest(id: number, requestId: number, decision: SupplierDecision): Promise<SupplierRequest> {
    const response = await api.post<ApiResponse<SupplierRequest>>(`${this.baseUrl}/${id}/supplier-requests/${requestId}/decision`, decision);
    if (!response.data.success || !response.data.data) throw new Error(response.data.message || 'Не удалось сохранить решение');
    return response.data.data;
  }

  async getOrders(filters?: OrderFilters): Promise<OrdersResponse> {
    const params = new URLSearchParams();

    if (filters) {
      if (filters.page) params.append('page', filters.page.toString());
      if (filters.limit) params.append('limit', filters.limit.toString());
      if (filters.status) params.append('status', filters.status);
      if (filters.paymentStatus) params.append('paymentStatus', filters.paymentStatus);
      if (filters.supplierId) params.append('supplierId', filters.supplierId.toString());
      if (filters.dateFrom) params.append('dateFrom', filters.dateFrom);
      if (filters.dateTo) params.append('dateTo', filters.dateTo);
      if (filters.search) params.append('search', filters.search);
      if (filters.type) params.append('type', filters.type);
      if (filters.queue) params.append('queue', filters.queue);
    }

    const url = params.toString() ? `${this.baseUrl}?${params}` : this.baseUrl;
    const response = await api.get<ApiResponse<OrdersResponse>>(url);

    if (!response.data.success || !response.data.data) {
      throw new Error(response.data.message || 'Ошибка получения заявок');
    }

    return response.data.data;
  }

  async getOrderById(id: number): Promise<Order> {
    const response = await api.get<ApiResponse<Order>>(`${this.baseUrl}/${id}`);

    if (!response.data.success || !response.data.data) {
      throw new Error(response.data.message || 'Ошибка получения заявки');
    }

    return response.data.data;
  }

  async createOrder(data: CreateOrderDto): Promise<Order> {
    const response = await api.post<ApiResponse<Order>>(this.baseUrl, data);

    if (!response.data.success || !response.data.data) {
      throw new Error(response.data.message || 'Ошибка создания заявки');
    }

    return response.data.data;
  }

  async updateOrder(id: number, data: UpdateOrderDto): Promise<Order> {
    const response = await api.put<ApiResponse<Order>>(`${this.baseUrl}/${id}`, data);

    if (!response.data.success || !response.data.data) {
      throw new Error(response.data.message || 'Ошибка обновления заявки');
    }

    return response.data.data;
  }

  async changeOrderStatus(id: number, data: ChangeOrderStatusDto): Promise<{
    order: Order;
    statusHistory: any;
  }> {
    const response = await api.patch<ApiResponse<{
      order: Order;
      statusHistory: any;
    }>>(`${this.baseUrl}/${id}/status`, data);

    if (!response.data.success || !response.data.data) {
      throw new Error(response.data.message || 'Ошибка изменения статуса');
    }

    return response.data.data;
  }

  async getOrderStatusOptions(id: number): Promise<OrderStatusOptions> {
    const response = await api.get<ApiResponse<OrderStatusOptions>>(
      `${this.baseUrl}/${id}/status-options`
    );

    if (!response.data.success || !response.data.data) {
      throw new Error(response.data.message || 'Ошибка получения доступных действий');
    }

    return response.data.data;
  }

  async changeSettlementType(id: number, settlementType: OrderSettlementType, comment?: string): Promise<{
    order: Order;
    history: OrderSettlementHistory;
  }> {
    const response = await api.patch<ApiResponse<{
      order: Order;
      history: OrderSettlementHistory;
    }>>(`${this.baseUrl}/${id}/settlement`, { settlementType, comment });

    if (!response.data.success || !response.data.data) {
      throw new Error(response.data.message || 'Ошибка изменения условия расчёта');
    }

    return response.data.data;
  }

  async updateOrderPayment(id: number, amount: number, comment?: string, receipt?: File): Promise<{
    order: Order;
    payment: {
      amount: string;
      newPaidAmount: string;
      remainingAmount: string;
      statusChanged: boolean;
      oldStatus: string;
      newStatus: string;
      receiptUrl?: string | null;
    };
  }> {
    const payload = receipt ? new FormData() : { amount, comment };
    if (payload instanceof FormData) {
      payload.append('amount', String(amount));
      if (comment) payload.append('comment', comment);
      payload.append('receipt', receipt as File);
    }

    const response = await api.patch<ApiResponse<{
      order: Order;
      payment: {
        amount: string;
        newPaidAmount: string;
        remainingAmount: string;
        statusChanged: boolean;
        oldStatus: string;
        newStatus: string;
        receiptUrl?: string | null;
      };
    }>>(`${this.baseUrl}/${id}/payment`, payload, receipt ? {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 60000,
    } : undefined);

    if (!response.data.success || !response.data.data) {
      throw new Error(response.data.message || 'Ошибка регистрации оплаты');
    }

    return response.data.data;
  }

  async getOrderPayments(id: number): Promise<{
    order: Order;
    payments: any[];
  }> {
    const response = await api.get<ApiResponse<{
      order: Order;
      payments: any[];
    }>>(`${this.baseUrl}/${id}/payments`);

    if (!response.data.success || !response.data.data) {
      throw new Error(response.data.message || 'Ошибка получения истории платежей');
    }

    return response.data.data;
  }

  async deleteOrder(id: number): Promise<void> {
    const response = await api.delete<ApiResponse<void>>(`${this.baseUrl}/${id}`);

    if (!response.data.success) {
      throw new Error(response.data.message || 'Ошибка удаления заявки');
    }
  }

  async getWhatsAppMessage(id: number): Promise<{
    message: string;
    deepLink: string;
    supplier: { name: string; whatsapp: string };
  }> {
    const response = await api.get<ApiResponse<{
      message: string;
      deepLink: string;
      supplier: { name: string; whatsapp: string };
    }>>(`${this.baseUrl}/${id}/whatsapp-message`);

    if (!response.data.success || !response.data.data) {
      throw new Error(response.data.message || 'Ошибка генерации WhatsApp сообщения');
    }

    return response.data.data;
  }

  async sendToWhatsApp(id: number): Promise<{
    deepLink: string;
    message: string;
    supplier: { id: number; name: string; whatsapp: string };
  }> {
    const response = await api.post<ApiResponse<{
      deepLink: string;
      message: string;
      supplier: { id: number; name: string; whatsapp: string };
    }>>(`${this.baseUrl}/${id}/send-whatsapp`);
    
    if (!response.data.success || !response.data.data) {
      throw new Error(response.data.message || 'Ошибка отправки в WhatsApp');
    }

    return response.data.data;
  }

  async confirmOrder(id: number): Promise<Order> {
    const response = await api.post<ApiResponse<Order>>(`${this.baseUrl}/${id}/confirm`);

    if (!response.data.success || !response.data.data) {
      throw new Error(response.data.message || 'Ошибка подтверждения заявки');
    }

    return response.data.data;
  }

  async partialConfirm(id: number, data: {
    items: Array<{
      productId: number;
      confirmedQuantity: number;
      isAvailable: boolean;
      supplierComment?: string;
    }>;
  }): Promise<{
    order: Order;
    confirmations: any[];
  }> {
    const response = await api.post<ApiResponse<{
      order: Order;
      confirmations: any[];
    }>>(`${this.baseUrl}/${id}/partial-confirm`, data);

    if (!response.data.success || !response.data.data) {
      throw new Error(response.data.message || 'Ошибка частичного подтверждения');
    }

    return response.data.data;
  }

  async assignCollector(id: number, data: AssignCollectorDto): Promise<{
    order: Order;
    task: any;
  }> {
    const response = await api.post<ApiResponse<{
      order: Order;
      task: any;
    }>>(`${this.baseUrl}/${id}/assign-collector`, data);

    if (!response.data.success || !response.data.data) {
      throw new Error(response.data.message || 'Ошибка назначения сборщика');
    }

    return response.data.data;
  }

  async markAsCollected(id: number, notes?: string): Promise<Order> {
    const response = await api.put<ApiResponse<Order>>(
      `${this.baseUrl}/${id}/collect`,
      { notes }
    );

    if (!response.data.success || !response.data.data) {
      throw new Error(response.data.message || 'Ошибка отметки сбора');
    }

    return response.data.data;
  }
}

const ordersApi = new OrdersApi();
export default ordersApi;
