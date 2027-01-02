export type SupplierRequestStatus = 'awaiting_supplier' | 'awaiting_buyer' | 'accepted' | 'rejected' | 'withdrawn' | 'superseded' | 'cancelled' | 'manual' | 'manual_internal' | 'manual_review';
export const supplierRequestLabels: Record<SupplierRequestStatus, string> = {
  awaiting_supplier: 'Ожидает ответа поставщика', awaiting_buyer: 'Ответ на согласовании', accepted: 'Согласовано',
  rejected: 'Нужно пересогласовать', withdrawn: 'Согласование отозвано', superseded: 'Предыдущая редакция',
  cancelled: 'Отменена: нет в наличии',
  manual: 'Обработано вручную', manual_internal: 'Обработано вручную', manual_review: 'Поздний ответ: есть расхождение',
};
export interface SupplierPortalAccount { id: number; supplierId: number; login: string | null; isActive: boolean; supplierName?: string; accessUrl?: string }
export interface SupplierRequestItem {
  orderItemId: number; productId: number; productVariationId: number | null; name: string; article: string;
  variationName: string; variationValue: string; variationSku: string; quantity: number; unitPrice: string;
  image?: string | null;
}
export interface SupplierResponseItem {
  orderItemId: number; availability: 'available' | 'unavailable' | 'replacement'; quantity: number;
  unitPrice: string; comment: string; replacementDescription: string;
  replacementPhoto?: { url: string };
  retainReplacementPhoto?: boolean;
}
export type SupplierResponsePhotos = Record<number, File>;
export interface SupplierAcceptedItem {
  id: number; productId: number; productVariationId: number | null; quantity: number; priceAtPurchase: string;
  name?: string; article?: string; variationName?: string; variationValue?: string; variationSku?: string;
  image?: string | null;
}
export interface SupplierRequest {
  id: number; orderId: number; revision: number; status: SupplierRequestStatus;
  requestSnapshot: { orderId: number; orderNumber: string; supplierId: number; publicComment: string; items: SupplierRequestItem[]; reopenedFromRequestId?: number };
  responseSnapshot: SupplierResponseItem[] | null;
  draftResponse?: SupplierResponseItem[];
  acceptedSnapshot: { items: SupplierAcceptedItem[]; totalAmount: string; status: string; manualResponse?: SupplierResponseItem[] } | null;
  createdAt: string; respondedAt: string | null; decidedAt: string | null; decisionReason: string | null;
  decisionHistory?: { action: string; actorId: number; actorName: string; at: string; reason: string | null }[];
  publisher?: { id: number; name: string }; respondent?: { id: number; login: string | null };
}
export interface SupplierApprovalHistory { requests: SupplierRequest[]; accessUrl?: string | null; lifecycleItemIds: number[]; linkedProcurementItemIds: number[] }
export interface PendingSupplierResponse {
  requestId: number;
  orderId: number;
  orderNumber: string;
  supplierName: string;
  status: 'awaiting_buyer' | 'manual_review';
  respondedAt: string;
  counts: { price: number; quantity: number; replacement: number; unavailable: number };
  priceChanges: { name: string; from: string; to: string }[];
}
export interface SupplierDecision {
  action: 'accept' | 'reject' | 'withdraw' | 'cancel_unavailable' | 'ack_manual'; reason?: string;
  replacements?: Record<number, { productId: number; productVariationId: number | null }>;
  rememberSupplierPrices?: number[];
}
export interface ManualSupplierDraft { basis: string; snapshot: SupplierRequest['requestSnapshot'] }
export interface ManualSupplierInput {
  basis: string; reason: string; items: SupplierResponseItem[]; replacements: NonNullable<SupplierDecision['replacements']>;
}
