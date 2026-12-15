import { useEffect, useState } from 'react';
import { BarChart3 } from 'lucide-react';
import { Alert } from './ui';
import analyticsApi, { type CrmActivityPeriod, type CrmActivityPoint } from '../services/analyticsApi';
import { formatPriceKZT } from '../utils/format';
import { cn } from '../utils/cn';

const periods: { value: CrmActivityPeriod; label: string }[] = [
  { value: '1', label: 'Сегодня' }, { value: '7', label: '7 дней' }, { value: '30', label: '30 дней' },
];
const metrics = [
  { key: 'orders', label: 'Новые заявки' },
  { key: 'receipts', label: 'Приёмки' },
  { key: 'payments', label: 'Оплаты' },
  { key: 'tasks', label: 'Выполненные задачи' },
  { key: 'launches', label: 'Товары запущены' },
] as const;
type MetricKey = (typeof metrics)[number]['key'];

const date = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const tick = new Intl.DateTimeFormat('ru-RU', { day: '2-digit', month: '2-digit', timeZone: 'UTC' });
const formatDate = (day: string, formatter = date) => formatter.format(new Date(`${day}T00:00:00Z`));
const display = (value: number, metric: MetricKey) => metric === 'payments'
  ? formatPriceKZT(value, { minimumFractionDigits: 0 }) : value.toLocaleString('ru-RU');

export function CrmActivityPanel({ isAdmin, refreshKey }: { isAdmin: boolean; refreshKey: number }) {
  const [period, setPeriod] = useState<CrmActivityPeriod>('7');
  const [metric, setMetric] = useState<MetricKey>('orders');
  const [selectedDay, setSelectedDay] = useState<string>();
  const [result, setResult] = useState<{ period: CrmActivityPeriod; points: CrmActivityPoint[] }>();
  const [failed, setFailed] = useState<CrmActivityPeriod>();
  const points = result?.period === period ? result.points : undefined;
  const series = points?.map((point) => ({ day: point.day, value: point[metric] ?? 0 }));
  const max = Math.max(1, ...(series?.map(({ value }) => value) ?? []));
  const total = series?.reduce((sum, { value }) => sum + value, 0) ?? 0;
  const selectedPoint = series?.find(({ day }) => day === selectedDay);

  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      try {
        const points = await analyticsApi.getCrmActivity(period, controller.signal);
        if (controller.signal.aborted) return;
        setResult({ period, points });
        setFailed(undefined);
      } catch {
        if (!controller.signal.aborted) setFailed(period);
      }
    };
    void load();
    return () => controller.abort();
  }, [period, refreshKey]);

  return (
    <section aria-labelledby="crm-activity-title" className="min-w-0 rounded-xl border border-border-subtle bg-brand-white p-4 md:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="crm-activity-title" className="flex items-center gap-2 text-base font-semibold text-brand-black">
          <BarChart3 className="h-[18px] w-[18px] text-text-muted" aria-hidden /> Аналитика за период
        </h2>
        <div className="flex rounded-lg bg-surface-inset p-0.5" role="group" aria-label="Период аналитики">
          {periods.map(({ value, label }) => (
            <button key={value} type="button" className={cn('inline-flex min-h-[44px] items-center rounded-md px-2.5 text-sm font-medium focus-visible:ring-2 focus-visible:ring-brand-yellow',
              period === value ? 'bg-brand-white text-brand-black shadow-sm' : 'text-text-muted hover:text-brand-black')}
              aria-pressed={period === value} onClick={() => { setPeriod(value); setSelectedDay(undefined); }}>{label}</button>
          ))}
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-1.5" role="group" aria-label="Показатель аналитики">
        {metrics.filter(({ key }) => isAdmin || key !== 'launches').map(({ key, label }) => (
          <button type="button" key={key} aria-pressed={metric === key} onClick={() => setMetric(key)}
            className={cn('inline-flex min-h-[44px] items-center rounded-lg border px-2.5 text-sm focus-visible:ring-2 focus-visible:ring-brand-yellow',
              metric === key ? 'border-brand-yellow bg-brand-yellow/20 font-semibold' : 'border-border-subtle text-text-muted hover:bg-surface-inset')}>
            {!isAdmin && key === 'tasks' ? 'Мои выполненные задачи' : label}
          </button>
        ))}
      </div>
      {failed === period && <div className="mt-3"><Alert variant="error">Не удалось обновить аналитику.</Alert></div>}
      {series && (
        <>
          <div className="my-4 flex flex-wrap items-end justify-between gap-1">
            <p className="text-2xl font-bold tabular-nums text-brand-black">{display(total, metric)}</p>
            <p className="text-sm text-text-muted" aria-live="polite">
              {selectedPoint ? `${formatDate(selectedPoint.day)} · ${display(selectedPoint.value, metric)}`
                : period === '1' ? formatDate(series[0].day)
                  : `${formatDate(series[0].day)} – ${formatDate(series[series.length - 1].day)}`}
            </p>
          </div>
          {period !== '1' && (
            <ul aria-label="Значения по дням" className="flex h-40 items-stretch gap-0.5 sm:h-48 sm:gap-1.5">
              {series.map(({ day, value }, index) => (
                <li key={day} className="flex min-w-0 flex-1 flex-col">
                  <button type="button" aria-label={`${formatDate(day)} · ${display(value, metric)}`} aria-pressed={selectedDay === day}
                    onClick={() => setSelectedDay(selectedDay === day ? undefined : day)}
                    className="flex min-h-0 flex-1 items-end justify-center rounded-t-sm border-b border-border-subtle hover:bg-surface-inset focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-yellow">
                    <span aria-hidden style={{ height: value > 0 ? `${value / max * 100}%` : '2px' }}
                      className={cn('w-3/4 max-w-10 rounded-t-sm', value > 0 ? 'min-h-[3px] bg-brand-yellow' : 'bg-border-subtle',
                        selectedDay === day && 'bg-brand-black')} />
                  </button>
                  <div aria-hidden className="relative h-5">
                    {(period === '7' || index % 7 === 0 || index === series.length - 1) && (
                      <span className={cn('absolute top-1 whitespace-nowrap text-[10px] tabular-nums text-text-muted',
                        period === '30' && index === 0 ? 'left-0' : period === '30' && index === series.length - 1
                          ? 'right-0' : 'left-1/2 -translate-x-1/2')}>
                        {formatDate(day, tick)}
                      </span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {!series && failed !== period && <p role="status" className="py-12 text-sm text-text-muted">Загрузка аналитики…</p>}
    </section>
  );
}
