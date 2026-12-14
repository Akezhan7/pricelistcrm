import React, { useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { ArrowUpRight, ChevronRight, FileText, HelpCircle, ListChecks, LogOut, UserRound } from 'lucide-react';
import { useSupplierPortalAuth } from '../context/SupplierPortalAuthContext';
import { Button, Modal, Spinner } from './ui';
import { cn } from '../utils/cn';

const navigation = [
  { path: '/supplier/orders', label: 'Заявки', icon: FileText },
  { path: '/supplier/price-requests', label: 'Запросы цен', icon: ListChecks },
  { path: '/supplier/help', label: 'Помощь', icon: HelpCircle },
];

export const SupplierPortalBrand: React.FC = () => (
  <a href="/supplier/orders" className="inline-flex items-center gap-3 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-yellow" aria-label="Plastkrep — кабинет поставщика">
    <span className="h-10 w-1 shrink-0 rounded-full bg-brand-yellow" aria-hidden />
    <span><span className="block text-lg font-bold tracking-tight text-brand-black">Plastkrep <span className="font-semibold text-gray-400">CRM</span></span><span className="block text-[11px] font-medium text-text-muted">Кабинет поставщика</span></span>
  </a>
);

export const SupplierPortalLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { account, ready, error, logout, retry } = useSupplierPortalAuth();
  const location = useLocation();
  const [profileOpen, setProfileOpen] = useState(false);
  const activeItem = navigation.find((item) => location.pathname.startsWith(item.path));
  const isOrderDetails = /^\/supplier\/orders\/[^/]+/.test(location.pathname);
  const title = isOrderDetails ? 'Согласование заявки' : activeItem?.label || 'Кабинет поставщика';
  useEffect(() => {
    const previousTitle = document.title;
    document.title = `${title} · Plastkrep`;
    return () => { document.title = previousTitle; };
  }, [title]);
  if (!ready) return <div className="flex min-h-screen items-center justify-center bg-surface-page" role="status" aria-label="Загрузка кабинета"><Spinner size="lg" /></div>;
  if (error) return <div className="flex min-h-screen items-center justify-center bg-surface-page p-6"><div className="max-w-md space-y-4 rounded-card border border-border-subtle bg-brand-white p-6"><h1 className="text-section-title">Не удалось открыть кабинет</h1><p role="alert" className="text-body text-text-muted">{error}</p><Button onClick={retry}>Повторить</Button></div></div>;
  if (!account) return <Navigate to="/supplier/login" state={{ from: location.pathname }} replace />;
  return <div className="min-h-screen bg-surface-page text-brand-black">
    <a href="#supplier-content" className="sr-only z-50 rounded-lg bg-brand-yellow p-3 focus:not-sr-only focus:fixed focus:left-4 focus:top-4">Перейти к содержимому</a>
    <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col border-r border-border-subtle bg-brand-white md:flex">
      <div className="flex h-24 shrink-0 items-center border-b border-border-subtle px-5"><SupplierPortalBrand /></div>
      <nav aria-label="Навигация поставщика" className="flex-1 px-3 py-6">
        <p className="mb-3 px-3 text-[10px] font-semibold uppercase tracking-widest text-gray-400">Рабочий кабинет</p>
        <ul className="space-y-1.5">{navigation.map(({ path, label, icon: Icon }) => <li key={path}>
          <a href={path} aria-current={activeItem?.path === path ? 'page' : undefined} className={cn('flex min-h-[3rem] items-center gap-3 rounded-lg border-l-[3px] px-3 text-body transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-yellow', activeItem?.path === path ? 'border-brand-yellow bg-brand-yellow/10 font-semibold' : 'border-transparent text-gray-600 hover:bg-surface-inset hover:text-brand-black')}>
            <Icon className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden /><span className="flex-1">{label}</span>
          </a>
        </li>)}</ul>
      </nav>
      <div className="mx-4 mb-5 rounded-xl bg-surface-page p-4"><p className="text-body-medium">Всё по одной заявке</p><p className="mt-1.5 text-caption leading-relaxed text-text-muted">Наличие, цены и замены — сразу вашему закупщику.</p><a href="/supplier/help" className="mt-3 inline-flex min-h-8 items-center gap-1 text-caption font-semibold hover:underline">Как согласовать поставку <ArrowUpRight className="h-3.5 w-3.5" aria-hidden /></a></div>
      <button type="button" onClick={() => setProfileOpen(true)} className="flex w-full items-center gap-3 border-t border-border-subtle px-5 py-4 text-left transition-colors hover:bg-surface-inset focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-yellow">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-yellow/20"><UserRound className="h-5 w-5" aria-hidden /></span><span className="min-w-0 flex-1"><span className="block truncate text-body-medium">{account.supplierName}</span><span className="block text-caption text-text-muted">Поставщик</span></span><ChevronRight className="h-4 w-4 shrink-0 text-text-muted" aria-hidden />
      </button>
    </aside>
    <div className="md:ml-64">
      <header className="border-b border-border-subtle bg-brand-white"><div className="mx-auto flex min-h-[4rem] max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-6 md:min-h-[5rem] lg:px-8">
        <div className="md:hidden"><SupplierPortalBrand /></div><div className="hidden items-center gap-2 text-body text-text-muted md:flex"><span>Кабинет поставщика</span><ChevronRight className="h-3.5 w-3.5" aria-hidden /><span className="font-medium text-brand-black">{title}</span></div>
        <button type="button" onClick={() => setProfileOpen(true)} className="flex min-h-11 items-center gap-2.5 rounded-lg px-2 text-left hover:bg-surface-inset focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-yellow" aria-label="Профиль поставщика"><span className="hidden max-w-52 truncate text-body text-text-muted lg:block">{account.supplierName}</span><span className="flex h-9 w-9 items-center justify-center rounded-full border border-brand-yellow/30 bg-brand-yellow/[0.15]"><UserRound className="h-4 w-4" aria-hidden /></span></button>
      </div></header>
      <main id="supplier-content" className={cn('mx-auto w-full max-w-[1440px] space-y-4 px-4 py-4 sm:space-y-6 sm:px-6 sm:py-6 lg:px-8 lg:py-8', !isOrderDetails && 'max-md:pb-[calc(6rem+env(safe-area-inset-bottom))]')}>{children}</main>
    </div>
    {!isOrderDetails && <nav aria-label="Мобильная навигация поставщика" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-3 border-t border-border-subtle bg-brand-white pb-[env(safe-area-inset-bottom)] md:hidden">
      {navigation.map(({ path, label, icon: Icon }) => <a key={path} href={path} aria-current={activeItem?.path === path ? 'page' : undefined} className={cn('relative flex min-h-[4rem] flex-col items-center justify-center gap-1 text-[11px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-yellow', activeItem?.path === path ? 'bg-brand-yellow/10 text-brand-black' : 'text-text-muted')}><Icon className="h-5 w-5" strokeWidth={1.75} aria-hidden />{label}</a>)}
    </nav>}
    <Modal isOpen={profileOpen} onClose={() => setProfileOpen(false)} title="Профиль поставщика" size="sm"><div className="space-y-5"><div className="rounded-xl bg-surface-page p-4"><p className="text-caption text-text-muted">Поставщик</p><p className="mt-1 break-words text-section-title">{account.supplierName}</p></div><p className="text-body leading-relaxed text-text-muted">Для изменения данных обратитесь к вашему закупщику.</p><Button variant="outline" leftIcon={LogOut} fullWidth onClick={logout}>Выйти из кабинета</Button></div></Modal>
  </div>;
};
