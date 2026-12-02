import React, { useEffect, useState } from 'react';
import { Card, CardBody, Input } from './ui';
import api from '../utils/api';
import type { ApiResponse } from '../types';

type Stats = { manual: number; portal: number };
const dayFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Qyzylorda' });

export function SupplierApprovalStats({ supplierId }: { supplierId: number }) {
  const [dateFrom, setDateFrom] = useState(() => dayFormat.format(Date.now() - 29 * 86400000));
  const [dateTo, setDateTo] = useState(() => dayFormat.format(Date.now()));
  const [counts, setCounts] = useState<Stats | null>(null);
  const [error, setError] = useState(false);
  const validDates = Boolean(dateFrom && dateTo && dateFrom <= dateTo);

  useEffect(() => {
    if (!validDates) return;
    const controller = new AbortController();
    setCounts(null);
    setError(false);
    void api.get<ApiResponse<Stats>>(`/suppliers/${supplierId}/approval-stats`, {
      params: { dateFrom, dateTo }, signal: controller.signal,
    }).then(({ data }) => {
      if (!controller.signal.aborted) {
        if (data.data) setCounts(data.data);
        else setError(true);
      }
    }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [supplierId, dateFrom, dateTo, validDates]);

  return <Card className="mt-4">
    <CardBody className="space-y-3 p-4">
      <h2 className="text-body-medium">Обработка заявок</h2>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-1">
        <Input id="approval-date-from" label="С" type="date" max={dateTo || undefined} value={dateFrom}
          onChange={(event) => setDateFrom(event.target.value)} />
        <Input id="approval-date-to" label="По" type="date" min={dateFrom || undefined} value={dateTo}
          onChange={(event) => setDateTo(event.target.value)} />
      </div>
      {!validDates ? <p role="status" className="text-caption text-text-muted">Укажите корректный период</p>
        : error ? <p role="alert" className="text-caption text-danger-dark">Не удалось загрузить статистику</p>
          : <dl className="space-y-1 text-caption">
            <div className="flex justify-between gap-2"><dt>Через кабинет</dt><dd className="tabular-nums">{counts?.portal ?? '—'}</dd></div>
            <div className="flex justify-between gap-2"><dt>Вручную</dt><dd className="tabular-nums">{counts?.manual ?? '—'}</dd></div>
          </dl>}
    </CardBody>
  </Card>;
}
