import React from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, FileCheck2, FolderOpen, HelpCircle, Package, PackageCheck } from 'lucide-react';
import { SupplierPortalLayout } from '../components/SupplierPortalLayout';

const upcomingSections = {
  catalog: { title: 'Каталог товаров', icon: Package, description: 'Здесь появится работа с вашим ассортиментом, наличием и ценами.', detail: 'Сейчас уточнять наличие и предлагать замены можно прямо в заявках на закуп.' },
  documents: { title: 'Документы', icon: FolderOpen, description: 'Здесь появится раздел документов по вашим поставкам.', detail: 'Сейчас состав и согласованные условия поставки доступны в соответствующей заявке.' },
};

export const SupplierPortalInfoPage: React.FC<{ section: 'help' | 'catalog' | 'documents' }> = ({ section }) => {
  if (section !== 'help') {
    const { title, icon: Icon, description, detail } = upcomingSections[section];
    return <SupplierPortalLayout>
      <div><p className="mb-2 text-caption text-text-muted">Кабинет поставщика</p><h1 className="text-page-title sm:text-display">{title}</h1></div>
      <section className="flex min-h-[26rem] flex-col items-center justify-center rounded-card border border-border-subtle bg-brand-white px-6 py-14 text-center shadow-sm">
        <span className="flex h-20 w-20 items-center justify-center rounded-2xl border border-brand-yellow/20 bg-brand-yellow/10"><Icon className="h-9 w-9" strokeWidth={1.5} aria-hidden /></span>
        <span className="mt-7 rounded-md bg-surface-inset px-2.5 py-1 text-caption font-medium text-text-muted">Скоро в кабинете</span>
        <h2 className="mt-4 text-page-title">Раздел в разработке</h2><p className="mt-3 max-w-md text-body leading-relaxed text-text-muted">{description}</p><p className="mt-2 max-w-md text-body leading-relaxed text-text-muted">{detail}</p>
        <a href="/supplier/orders" className="mt-7 inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand-yellow px-5 text-body font-semibold transition-colors hover:bg-brand-yellow-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-yellow focus-visible:ring-offset-2">Перейти к заявкам<ArrowRight className="h-4 w-4" aria-hidden /></a>
      </section>
    </SupplierPortalLayout>;
  }
  return <SupplierPortalLayout>
    <div><p className="mb-2 flex items-center gap-1.5 text-caption text-text-muted"><HelpCircle className="h-3.5 w-3.5" aria-hidden />Помощь поставщику</p><h1 className="text-page-title sm:text-display">Как согласовать заявку</h1><p className="mt-2 max-w-2xl text-body leading-relaxed text-text-muted">Проверьте товары и отправьте фактические условия. Закупщик увидит все изменения в CRM.</p></div>
    <div className="grid gap-4 lg:grid-cols-3">{[
      { icon: PackageCheck, title: 'Проверьте товары', text: 'Откройте заявку и сверьте позиции. Выберите «Есть», «Нет» или «Замена». Количество можно уменьшить до доступного остатка.' },
      { icon: FileCheck2, title: 'Уточните условия', text: 'Укажите актуальную цену. Для замены напишите, какой товар предлагаете. При необходимости добавьте комментарий к позиции.' },
      { icon: CheckCircle2, title: 'Отправьте ответ', text: 'Проверьте итоговую сумму и подтвердите ответ. Закупщик примет предложение или вернёт его на пересогласование.' },
    ].map(({ icon: Icon, title, text }, index) => <section key={title} className="rounded-card border border-border-subtle bg-brand-white p-5 shadow-sm"><div className="mb-5 flex items-center justify-between"><span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-yellow/[0.15]"><Icon className="h-5 w-5" strokeWidth={1.75} aria-hidden /></span><span className="text-caption text-text-muted">Шаг {index + 1}</span></div><h2 className="text-section-title">{title}</h2><p className="mt-2 text-body leading-relaxed text-text-muted">{text}</p></section>)}</div>
    <section className="rounded-card border border-border-subtle bg-brand-white p-5 sm:p-6"><h2 className="text-section-title">Полезно знать</h2><dl className="mt-5 grid gap-6 lg:grid-cols-2"><div><dt className="text-body font-semibold">Можно изменить отправленный ответ?</dt><dd className="mt-2 text-body leading-relaxed text-text-muted">Обратитесь к закупщику. Он вернёт ответ и отправит новую редакцию заявки для согласования.</dd></div><div><dt className="text-body font-semibold">Что делать, если нет подходящего товара?</dt><dd className="mt-2 text-body leading-relaxed text-text-muted">Выберите «Нет». Если есть аналог, выберите «Замена» и опишите его. Окончательное решение принимает закупщик.</dd></div><div><dt className="text-body font-semibold">Когда поставка согласована?</dt><dd className="mt-2 text-body leading-relaxed text-text-muted">После принятия ответа закупщиком появится статус «Согласовано». Откройте заявку, чтобы проверить итоговый состав и сумму.</dd></div><div><dt className="text-body font-semibold">Как получить ссылку на кабинет?</dt><dd className="mt-2 text-body leading-relaxed text-text-muted">Попросите вашего закупщика прислать персональную ссылку. Логин и пароль для входа не нужны.</dd></div></dl></section>
    <a href="/supplier/orders" className="inline-flex min-h-11 items-center gap-2 text-body font-medium hover:underline"><ArrowLeft className="h-4 w-4" aria-hidden />Вернуться к заявкам</a>
  </SupplierPortalLayout>;
};
