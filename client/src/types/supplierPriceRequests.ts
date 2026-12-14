export type PriceRequestStatus = 'awaiting_supplier' | 'awaiting_review' | 'reviewed';

export const priceRequestLabels: Record<PriceRequestStatus, string> = {
  awaiting_supplier: 'Ждём цены',
  awaiting_review: 'Ответ получен',
  reviewed: 'Рассмотрен',
};

export interface PriceRequestSummary {
  id: number;
  status: PriceRequestStatus;
  itemCount: number;
  createdAt: string;
}

export interface PriceRequestItem {
  productId: number;
  name: string;
  article: string;
  image: string | null;
}

export interface PriceProposal {
  productId: number;
  kind: 'price' | 'unavailable' | 'replacement';
  price: string | null;
  description: string;
  replacementPhoto?: { url: string };
}

export interface PriceRequestDecision {
  productId: number;
  replacementProductId?: number;
}

export interface SupplierPriceRequest extends PriceRequestSummary {
  items: PriceRequestItem[];
  response: PriceProposal[] | null;
  approvedItems: Array<{ requestedProductId: number; productId: number; price: string }> | null;
  respondedAt: string | null;
  approvedAt: string | null;
  accessUrl?: string | null;
}

export interface PriceRequestsPage {
  requests: PriceRequestSummary[];
  pagination: { page: number; pages: number; total: number };
}
