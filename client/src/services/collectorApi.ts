import api from '../utils/api';
import type { ApiResponse, CollectorTaskBucket, CollectorTasksResponse } from '../types';

const tasksUrl = '/collector/tasks';
const cashUrl = '/collector/cash';

export type CollectorCashMovementType = 'issue' | 'return';
export type CollectorCashSummaryData = {
  totals: {
    purchases: number;
    plannedCash: number;
    remainingAtPickup: number;
    consignmentOutstanding: number;
    issued: number;
    paid: number;
    returned: number;
    balance: number;
  };
  collectors: Array<{ id: number; name: string }>;
  movements: Array<{ id: number; collectorId: number; amount: string; type: CollectorCashMovementType; createdAt: string }>;
};
export type CollectorCashMovementInput = {
  collectorId: number; day: string; type: CollectorCashMovementType; amount: string; requestId: string;
};

const collectorApi = {
  async getMyTasks(
    params: { bucket: CollectorTaskBucket; day: string },
    signal: AbortSignal,
  ): Promise<CollectorTasksResponse> {
    const { data } = await api.get<ApiResponse<CollectorTasksResponse>>(tasksUrl, {
      params: { ...params, all: true },
      signal,
    });
    if (!data.success || !data.data) {
      throw new Error(data.message || 'Не удалось загрузить заявки');
    }
    return data.data;
  },

  async startTask(taskId: number): Promise<void> {
    await api.put(`${tasksUrl}/${taskId}/start`, {});
  },

  async completeTask(taskId: number): Promise<void> {
    await api.put(`${tasksUrl}/${taskId}/complete`, {});
  },

  async reportDiscrepancy(taskId: number, comment: string): Promise<void> {
    await api.post(`${tasksUrl}/${taskId}/discrepancies`, { comment });
  },

  async markPaid(taskId: number, expectedAmount: number): Promise<void> {
    await api.post(`${tasksUrl}/${taskId}/payment`, { expectedAmount });
  },

  async getCashSummary(day: string, collectorId: number | undefined, signal: AbortSignal): Promise<CollectorCashSummaryData> {
    const { data } = await api.get<ApiResponse<CollectorCashSummaryData>>(cashUrl, { params: { day, collectorId }, signal });
    if (!data.data) throw new Error(data.message || 'Не удалось загрузить сводку');
    return data.data;
  },

  async recordCashMovement(input: CollectorCashMovementInput): Promise<void> {
    await api.post(cashUrl, input);
  },
};

export default collectorApi;
