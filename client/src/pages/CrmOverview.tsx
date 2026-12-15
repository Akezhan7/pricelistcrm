import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  Banknote, BarChart3, ChevronRight, ClipboardList, ListChecks, ListTodo, MessageSquare, PackageSearch,
  RefreshCw, Warehouse, type LucideIcon,
} from 'lucide-react';
import { Layout } from '../components/Layout';
import { CrmActivityPanel } from '../components/CrmActivityPanel';
import { Alert, IconButton } from '../components/ui';
import { useSupplierResponseInbox } from '../context/SupplierResponseInbox';
import { useAuth } from '../context/AuthContext';
import { getProductLifecycleLabel } from '../constants/productLifecycle';
import analyticsApi, { type ProcurementOverviewData, type WorkflowCounts } from '../services/analyticsApi';
import collectorApi, { type CollectorCashSummaryData } from '../services/collectorApi';
import supplierSearchApi from '../services/supplierSearchApi';
import tasksApi from '../services/tasksApi';
import type { EmployeeTasksResponse, ProductLifecycleStatus } from '../types';
import { currentWorkday } from '../utils/collectorWorkday';
import { cn } from '../utils/cn';
import { formatPriceKZT } from '../utils/format';

type Snapshot = {
  day: string;
  overview?: ProcurementOverviewData;
  activeCollection?: number;
  urgentSearch?: number;
  cash?: CollectorCashSummaryData['totals'];
  tasks?: EmployeeTasksResponse['stats'];
  overdueTasks?: number;
  queue?: WorkflowCounts;
  hasErrors: boolean;
};

const numberFormat = new Intl.NumberFormat('ru-RU');
const dateFormat = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Asia/Qyzylorda', weekday: 'long', day: 'numeric', month: 'long',
});
const formatCount = (value?: number) => value === undefined ? '—' : numberFormat.format(value);
const formatCash = (value?: number) => value === undefined ? '—' : formatPriceKZT(value, { minimumFractionDigits: 0 });
const rowClass = 'flex min-h-14 w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left hover:bg-surface-inset focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-yellow sm:px-3';
const workingStages: ProductLifecycleStatus[] = [
  'new', 'assigned_to_designer', 'content_created', 'review', 'revision', 'marketplace', 'purchase', 'warehouse', 'dumping',
];

function Section({ id, title, icon: Icon, children }: { id: string; title: string; icon: LucideIcon; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="min-w-0 rounded-xl border border-border-subtle bg-brand-white p-3 sm:p-4">
      <h2 id={id} className="mb-3 flex items-center gap-2 px-1 text-base font-semibold text-brand-black">
        <Icon className="h-[18px] w-[18px] text-text-muted" aria-hidden />
        {title}
      </h2>
      {children}
    </section>
  );
}

function Metric({ label, value, highlight = false }: { label: string; value?: number; highlight?: boolean }) {
  return (
    <>
      <span className="min-w-0 flex-1 text-sm font-medium text-brand-black">{label}</span>
      <span className={cn(
        'min-w-9 shrink-0 rounded-md px-2 py-0.5 text-center text-lg font-semibold tabular-nums',
        highlight && value ? 'bg-brand-yellow/25 text-brand-black' : 'bg-surface-inset text-brand-black',
      )}>{formatCount(value)}</span>
      <ChevronRight className="h-4 w-4 shrink-0 text-text-muted" aria-hidden />
    </>
  );
}

export function CrmOverview() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const inbox = useSupplierResponseInbox();
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let loadingNow = false;
    const reload = async () => {
      if (loadingNow || document.visibilityState === 'hidden') return;
      loadingNow = true;
      setLoading(true);
      const day = currentWorkday();
      const { signal } = controller;
      try {
        const [overview, collection, search, cash, tasks, queue] = await Promise.allSettled([
          analyticsApi.getProcurementOverview(signal),
          collectorApi.getMyTasks({ bucket: 'active', day }, signal),
          supplierSearchApi.list('urgent', false, 1, signal),
          collectorApi.getCashSummary(day, undefined, signal),
          tasksApi.getTasks({ scope: isAdmin ? 'all' : 'assigned', overdue: true, limit: 1 }, signal),
          analyticsApi.getWorkflowCounts(signal),
        ]);
        if (signal.aborted) return;

        setSnapshot({
          day,
          overview: overview.status === 'fulfilled' && overview.value.day === day ? overview.value : undefined,
          activeCollection: collection.status === 'fulfilled'
            ? collection.value.stats.pending + collection.value.stats.inProgress : undefined,
          urgentSearch: search.status === 'fulfilled' ? search.value.counts.urgent : undefined,
          cash: cash.status === 'fulfilled' ? cash.value.totals : undefined,
          tasks: tasks.status === 'fulfilled' ? tasks.value.stats : undefined,
          overdueTasks: tasks.status === 'fulfilled' ? tasks.value.pagination.total : undefined,
          queue: queue.status === 'fulfilled' ? queue.value : undefined,
          hasErrors: [overview, collection, search, cash, tasks, queue].some((result) => result.status === 'rejected')
            || (overview.status === 'fulfilled' && overview.value.day !== day),
        });
      } finally {
        loadingNow = false;
        if (!signal.aborted) setLoading(false);
      }
    };

    const refreshVisible = () => void reload();
    refreshVisible();
    const timer = window.setInterval(refreshVisible, 60_000);
    document.addEventListener('visibilitychange', refreshVisible);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshVisible);
    };
  }, [isAdmin, revision]);

  const day = snapshot?.day ?? currentWorkday();
  const cash = snapshot?.cash;
  const overview = snapshot?.overview;
  const tasks = snapshot?.tasks;
  const queue = snapshot?.queue;
  const queueStages = isAdmin ? workingStages : workingStages.filter((stage) => (queue?.[stage] ?? 0) > 0);
  const maxQueue = Math.max(1, ...queueStages.map((stage) => queue?.[stage] ?? 0));
  const taskMetrics = [
    { status: 'new', label: 'Новые' },
    { status: 'in_progress', label: 'В работе' },
    { status: 'review', label: 'На проверке' },
    { status: 'returned', label: 'На доработке' },
  ] as const;
  const money = [
    { label: 'К оплате при получении', value: cash?.remainingAtPickup },
    { label: 'Выдано сборщикам', value: cash?.issued },
    { label: 'Оплачено поставщикам за день', value: overview?.paidToSuppliers },
    { label: 'Остаток у сборщиков', value: cash?.balance },
  ];

  return (
    <Layout>
      <div className="space-y-4 sm:space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-brand-black sm:text-3xl">Обзор CRM</h1>
            <time dateTime={day} className="mt-0.5 block text-sm text-text-muted first-letter:uppercase">
              {dateFormat.format(new Date(`${day}T12:00:00+05:00`))}
            </time>
          </div>
          <div className="flex items-center gap-2">
            <Link to="/procurement-selection"
              className="hidden min-h-11 items-center gap-2 rounded-lg border border-border-subtle bg-brand-white px-3 text-sm font-medium hover:bg-surface-inset focus-visible:ring-2 focus-visible:ring-brand-yellow sm:inline-flex">
              <PackageSearch className="h-4 w-4" aria-hidden /> Подбор поставщика
            </Link>
            <IconButton icon={RefreshCw} variant="default" title="Обновить сводку" disabled={loading}
              onClick={() => { inbox?.refresh(); setRevision((value) => value + 1); }} />
          </div>
        </header>
        {loading && !snapshot && <p role="status" className="sr-only">Загрузка показателей</p>}
        {snapshot?.hasErrors && <Alert variant="error">Часть показателей недоступна. Обновите сводку.</Alert>}

        <Section id="overview-attention" title="Требует внимания" icon={MessageSquare}>
          <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-4">
            <Link to="/tasks?overdue=true" className={cn(rowClass, 'border border-border-subtle')}>
              <Metric label="Просроченные задачи" value={snapshot?.overdueTasks} highlight />
            </Link>
            <Link to={isAdmin ? '/workflow?status=review' : '/tasks?status=review'} className={cn(rowClass, 'border border-border-subtle')}>
              <Metric label={isAdmin ? 'Карточки на проверке' : 'Мои задачи на проверке'}
                value={isAdmin ? queue && (queue.review ?? 0) : tasks && (tasks.review ?? 0)} highlight />
            </Link>
            <button type="button" className={cn(rowClass, 'border border-border-subtle')} onClick={inbox?.open}>
              <Metric label="Ответы поставщиков на проверку" value={inbox?.pending?.length} highlight />
            </button>
            <Link to="/collector/tasks?search=urgent" className={cn(rowClass, 'border border-border-subtle')}>
              <Metric label="Товары в срочном поиске" value={snapshot?.urgentSearch} highlight />
            </Link>
          </div>
        </Section>

        <div className="grid items-start gap-4 xl:grid-cols-5 xl:gap-5">
          <div className="min-w-0 xl:col-span-3">
            <CrmActivityPanel isAdmin={isAdmin} refreshKey={revision} />
          </div>
          <div className="min-w-0 xl:col-span-2">
            <Section id="overview-queue" title="Очередь товаров" icon={ListChecks}>
              {queue ? (
                queueStages.length > 0 ? (
                  <ul className="grid gap-x-4 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
                    {queueStages.map((stage) => {
                      const count = queue[stage] ?? 0;
                      return (
                        <li key={stage} className="min-w-0">
                          <Link to={isAdmin ? `/workflow?status=${stage}` : '/workflow'}
                            className="block min-h-11 rounded-md px-2 py-1.5 hover:bg-surface-inset focus-visible:ring-2 focus-visible:ring-brand-yellow">
                            <div className="mb-1 flex justify-between gap-2 text-sm">
                              <span>{getProductLifecycleLabel(stage)}</span>
                              <span className="font-semibold tabular-nums">{formatCount(count)}</span>
                            </div>
                            <div aria-hidden className="h-1 rounded-full bg-surface-inset">
                              <div className="h-full rounded-full bg-brand-yellow" style={{ width: `${count / maxQueue * 100}%` }} />
                            </div>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                ) : <p className="px-2 py-3 text-sm text-text-muted">В вашей очереди пока нет товаров.</p>
              ) : <p className="px-2 py-3 text-sm text-text-muted">{loading ? 'Загрузка очереди…' : 'Очередь недоступна.'}</p>}
              <Link to="/workflow" className="inline-flex min-h-11 items-center gap-1 rounded-md px-2 text-sm font-semibold hover:underline focus-visible:ring-2 focus-visible:ring-brand-yellow">
                Открыть очередь <ChevronRight className="h-4 w-4" aria-hidden />
              </Link>
            </Section>
          </div>
        </div>

        <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-4 xl:gap-5">
          <Section id="overview-tasks" title={isAdmin ? 'Задачи команды' : 'Мои задачи'} icon={ListTodo}>
            <div className="divide-y divide-border-subtle">
              {taskMetrics.map(({ status, label }) => (
                <Link key={status} to={`/tasks?status=${status}`} className={rowClass}>
                  <Metric label={label} value={tasks && (tasks[status] ?? 0)} />
                </Link>
              ))}
            </div>
          </Section>

          <Section id="overview-orders" title="Закупки и сбор" icon={ClipboardList}>
            <div className="divide-y divide-border-subtle">
              <Link to="/orders?queue=awaiting-supplier" className={rowClass}>
                <Metric label="Ждут ответа поставщика" value={overview?.awaitingSupplier} />
              </Link>
              <Link to="/collector/tasks" className={rowClass}>
                <Metric label="Нужно забрать" value={snapshot?.activeCollection} />
              </Link>
              <Link to="/orders?queue=received-today" className={rowClass}>
                <Metric label="Приняты на склад сегодня" value={overview?.receivedToday} />
              </Link>
            </div>
          </Section>

          <Section id="overview-money" title="Деньги на закуп" icon={Banknote}>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 px-1 sm:gap-y-4">
              {money.map(({ label, value }) => (
                <div className="min-w-0" key={label}>
                  <dt className="text-sm text-text-muted">{label}</dt>
                  <dd className={cn('break-words text-base font-semibold tabular-nums sm:text-lg',
                    label === 'Остаток у сборщиков' && value !== undefined && value < 0 && 'text-danger')}>{formatCash(value)}</dd>
                </div>
              ))}
              <div className="col-span-2 flex flex-wrap justify-between gap-x-3 gap-y-1 border-t border-border-subtle pt-2 text-sm">
                <dt className="text-text-muted">К оплате по консигнации в сборе</dt>
                <dd className="font-semibold tabular-nums">{formatCash(cash?.consignmentOutstanding)}</dd>
              </div>
            </dl>
            <Link to="/collector/tasks?cash=1" className="mt-2 inline-flex min-h-11 items-center gap-1 rounded-md px-1 text-sm font-semibold hover:underline focus-visible:ring-2 focus-visible:ring-brand-yellow">
              Наличные сборщиков <ChevronRight className="h-4 w-4" aria-hidden />
            </Link>
          </Section>

          <Section id="overview-stock" title="Остатки на складе" icon={Warehouse}>
            <div className="divide-y divide-border-subtle">
              <Link to="/stock?status=critical" className={rowClass}>
                <Metric label="Критический остаток" value={overview?.criticalStock} highlight />
              </Link>
              <Link to="/stock?status=low" className={rowClass}>
                <Metric label="Низкий остаток" value={overview?.lowStock} />
              </Link>
              <Link to="/stock" className={rowClass}>
                <Metric label="Активные товары" value={overview?.activeProducts} />
              </Link>
            </div>
          </Section>
        </div>

        <Section id="overview-reports" title="Отчёты" icon={BarChart3}>
          <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
            <Link to="/stock" className={cn(rowClass, 'border border-border-subtle')}>Аналитика остатков <ChevronRight className="ml-auto h-4 w-4 shrink-0 text-text-muted" aria-hidden /></Link>
            {isAdmin && <Link to="/reports/designer-kpi" className={cn(rowClass, 'border border-border-subtle')}>KPI дизайнеров <ChevronRight className="ml-auto h-4 w-4 shrink-0 text-text-muted" aria-hidden /></Link>}
            {isAdmin && user?.canViewManagerReports && (
              <Link to="/reports/manager-activity" className={cn(rowClass, 'border border-border-subtle')}>Активность менеджеров <ChevronRight className="ml-auto h-4 w-4 shrink-0 text-text-muted" aria-hidden /></Link>
            )}
            <Link to="/procurement-selection" className={cn(rowClass, 'border border-border-subtle sm:hidden')}>Подбор поставщика <ChevronRight className="ml-auto h-4 w-4 shrink-0 text-text-muted" aria-hidden /></Link>
          </div>
        </Section>
      </div>
    </Layout>
  );
}
