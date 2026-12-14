import React from 'react';
import { Link } from 'react-router-dom';
import { Badge, Pagination } from './ui';
import { priceRequestLabels, type PriceRequestsPage } from '../types/supplierPriceRequests';

export function SupplierPriceRequestList({ data, linkFor, onPage }: {
  data: PriceRequestsPage;
  linkFor: (id: number) => string;
  onPage: (page: number) => void;
}) {
  if (!data.requests.length) return <p className="rounded-card border border-border-subtle bg-brand-white p-4 text-body text-text-muted">Запросов цен пока нет</p>;
  return <div className="space-y-3">
    <ul className="divide-y divide-border-subtle rounded-card border border-border-subtle bg-brand-white">
      {data.requests.map((request) => <li key={request.id}>
        <Link to={linkFor(request.id)} className="flex min-h-14 flex-wrap items-center justify-between gap-2 rounded-card px-4 py-3 hover:bg-surface-inset focus-visible:ring-2 focus-visible:ring-brand-yellow">
          <div><p className="text-body-medium">Запрос №{request.id}</p><p className="text-caption text-text-muted">{new Date(request.createdAt).toLocaleDateString('ru-RU')} · позиций {request.itemCount}</p></div>
          <Badge variant={request.status === 'awaiting_review' ? 'warning' : request.status === 'reviewed' ? 'success' : 'default'}>{priceRequestLabels[request.status]}</Badge>
        </Link>
      </li>)}
    </ul>
    {data.pagination.pages > 1 && <Pagination
      currentPage={data.pagination.page} totalPages={data.pagination.pages}
      totalItems={data.pagination.total} itemsPerPage={20} onPageChange={onPage}
    />}
  </div>;
}
