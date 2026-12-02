import React from 'react';
import { CheckCircle2, Clock3, MessageSquare, RotateCcw, XCircle } from 'lucide-react';
import { Badge, BadgeVariant } from './ui';
import { SupplierRequestStatus, supplierRequestLabels } from '../types/supplierPortal';

const appearances: Record<SupplierRequestStatus, { variant: BadgeVariant; icon: typeof Clock3 }> = {
  awaiting_supplier: { variant: 'warning', icon: Clock3 },
  awaiting_buyer: { variant: 'info', icon: MessageSquare },
  accepted: { variant: 'success', icon: CheckCircle2 },
  rejected: { variant: 'warning', icon: RotateCcw },
  withdrawn: { variant: 'default', icon: XCircle },
  superseded: { variant: 'default', icon: RotateCcw },
  cancelled: { variant: 'danger', icon: XCircle },
  manual: { variant: 'success', icon: CheckCircle2 },
  manual_internal: { variant: 'success', icon: CheckCircle2 },
  manual_review: { variant: 'warning', icon: MessageSquare },
};
export const SupplierPortalStatusBadge: React.FC<{ status: SupplierRequestStatus }> = ({ status }) => {
  const { variant, icon: Icon } = appearances[status];
  return <Badge variant={variant} className="max-w-full gap-1.5 !rounded-md !py-1 !whitespace-normal"><Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />{supplierRequestLabels[status]}</Badge>;
};
