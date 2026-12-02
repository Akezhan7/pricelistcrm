import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { SupplierOrderApprovalPanel } from './SupplierOrderApprovalPanel';
import ordersApi from '../services/ordersApi';
import { ConfirmDialogProvider } from '../context/ConfirmDialogContext';
import type { Order } from '../types';
import { useProductCatalogSearch } from '../hooks/useProductCatalogSearch';
import productsApi from '../services/productsApi';
import supplierSearchApi from '../services/supplierSearchApi';

jest.mock('../services/ordersApi', () => ({
  __esModule: true, default: { getSupplierRequests: jest.fn(), decideSupplierRequest: jest.fn(), getManualSupplierDraft: jest.fn(), confirmSupplierManually: jest.fn() },
}));
jest.mock('../hooks/useProductCatalogSearch', () => ({ useProductCatalogSearch: jest.fn(() => ({ products: [], loading: false, error: null, hasMore: false })) }));
jest.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: { role: 'purchase_manager' } }) }));
jest.mock('../services/productsApi', () => ({ __esModule: true, default: { getProductById: jest.fn(), getProductVariations: jest.fn() } }));
jest.mock('../services/supplierSearchApi', () => ({ __esModule: true, default: { createFromResponse: jest.fn() } }));

beforeEach(() => {
  (useProductCatalogSearch as jest.Mock).mockReturnValue({ products: [], loading: false, error: null, hasMore: false });
  (productsApi.getProductVariations as jest.Mock).mockResolvedValue([]);
});

test('a manager can record an agreement before publishing to the portal', async () => {
  (ordersApi.getSupplierRequests as jest.Mock).mockResolvedValue({ requests: [], lifecycleItemIds: [], linkedProcurementItemIds: [] });
  (ordersApi.getManualSupplierDraft as jest.Mock).mockResolvedValue({
    basis: 'draft-check',
    snapshot: { items: [{ orderItemId: 11, productId: 3, quantity: 5, unitPrice: '10.00', name: 'Товар' }] },
  });
  (ordersApi.confirmSupplierManually as jest.Mock).mockResolvedValue(undefined);
  const onChanged = jest.fn();
  render(<ConfirmDialogProvider><SupplierOrderApprovalPanel
    order={{ id: 1, supplierId: 2, status: 'Создана', type: 'purchase', paidAmount: 0 } as Order}
    onChanged={onChanged} onStateChange={jest.fn()}
  /></ConfirmDialogProvider>);
  fireEvent.click(await screen.findByRole('button', { name: 'Обработать вручную' }));
  fireEvent.change(await screen.findByLabelText('Количество · Товар'), { target: { value: '7' } });
  fireEvent.change(screen.getByLabelText('Как согласовали'), { target: { value: 'По телефону' } });
  fireEvent.click(screen.getByRole('button', { name: 'Подтвердить вручную' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Подтвердить' }));
  await waitFor(() => expect(onChanged).toHaveBeenCalled());
  expect(ordersApi.confirmSupplierManually).toHaveBeenCalledWith(1, expect.objectContaining({
    basis: 'draft-check', reason: 'По телефону', items: [expect.objectContaining({ orderItemId: 11, quantity: 7 })],
  }));
});

test('an unresolved replacement cannot be accepted and is shown beside the original request', async () => {
  (ordersApi.getSupplierRequests as jest.Mock).mockResolvedValue({ requests: [{ id: 1, revision: 1, status: 'awaiting_buyer',
    requestSnapshot: { items: [{ orderItemId: 11, productId: 1, quantity: 5, unitPrice: '10.00', name: '4×300', article: 'A' }] },
    responseSnapshot: [{ orderItemId: 11, availability: 'replacement', quantity: 4, unitPrice: '12.00', replacementDescription: '4×350' }],
  }], lifecycleItemIds: [], linkedProcurementItemIds: [] });
  render(<ConfirmDialogProvider><SupplierOrderApprovalPanel order={{ id: 1, supplierId: 2, status: 'Отправлена поставщику', type: 'purchase', paidAmount: 0 } as Order} onChanged={jest.fn()} onStateChange={jest.fn()} /></ConfirmDialogProvider>);
  expect(await screen.findByText('4×350')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Принять ответ' })).toBeDisabled();
  expect(screen.getByText('5 → 4')).toHaveClass('text-danger-dark');
  expect(screen.getByText('Аналог')).toHaveClass('text-warning-dark');
});

test('compares a late response with the manually agreed price and quantity', async () => {
  (ordersApi.getSupplierRequests as jest.Mock).mockResolvedValue({ requests: [{
    id: 1, revision: 1, status: 'manual_review',
    requestSnapshot: { items: [{ orderItemId: 11, productId: 1, quantity: 5, unitPrice: '10.00', name: 'Хомут' }] },
    acceptedSnapshot: { totalAmount: '28.00', items: [{ id: 11, name: 'Хомут', quantity: 2, priceAtPurchase: '14.00' }],
      manualResponse: [{ orderItemId: 11, availability: 'available', quantity: 2, unitPrice: '14.00' }] },
    responseSnapshot: [{ orderItemId: 11, availability: 'available', quantity: 5, unitPrice: '10.00' }],
  }], lifecycleItemIds: [], linkedProcurementItemIds: [] });
  render(<ConfirmDialogProvider><SupplierOrderApprovalPanel
    order={{ id: 1, supplierId: 2, status: 'В сборе', type: 'purchase', paidAmount: 0 } as Order}
    onChanged={jest.fn()} onStateChange={jest.fn()}
  /></ConfirmDialogProvider>);
  const item = within(await screen.findByRole('article', { name: 'Хомут' }));
  expect(item.getByText('2 → 5')).toHaveClass('text-success-dark');
  expect(item.getByText(/14,00.*→.*10,00/)).toHaveClass('text-success-dark');
  expect(screen.getByText(/Согласованная сумма.*28,00/)).toBeInTheDocument();
});

test('starts an urgent search only by explicit action on an accepted unavailable item', async () => {
  const history = (status: string) => ({ requests: [{
    id: 7, revision: 1, status,
    requestSnapshot: { items: [{ orderItemId: 11, productId: 3, quantity: 5, unitPrice: '10.00', name: 'Нет товара' }] },
    responseSnapshot: [{ orderItemId: 11, availability: 'unavailable', quantity: 0, unitPrice: '10.00' }],
  }], lifecycleItemIds: [], linkedProcurementItemIds: [] });
  (ordersApi.getSupplierRequests as jest.Mock).mockResolvedValueOnce(history('awaiting_buyer')).mockResolvedValueOnce(history('accepted'));
  (supplierSearchApi.createFromResponse as jest.Mock).mockResolvedValue(undefined);
  render(<ConfirmDialogProvider><SupplierOrderApprovalPanel
    order={{ id: 1, supplierId: 2, status: 'Подтверждена', type: 'purchase', paidAmount: 0 } as Order}
    onChanged={jest.fn()} onStateChange={jest.fn()}
  /></ConfirmDialogProvider>);
  expect(await screen.findByText('Нет в наличии')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Найти поставщика' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Обновить' }));
  const search = await screen.findByRole('button', { name: 'Найти поставщика' });
  expect(supplierSearchApi.createFromResponse).not.toHaveBeenCalled();
  fireEvent.click(search);
  await waitFor(() => expect(search).toBeEnabled());
  expect(supplierSearchApi.createFromResponse).toHaveBeenCalledWith(3, 7, 11);
});

test('offers explicit cancellation when every item is unavailable', async () => {
  (ordersApi.getSupplierRequests as jest.Mock).mockResolvedValue({
    requests: [{ id: 9, revision: 1, status: 'awaiting_buyer',
      requestSnapshot: { items: [{ orderItemId: 11, productId: 3, quantity: 5, unitPrice: '10.00', name: 'Товар' }] },
      responseSnapshot: [{ orderItemId: 11, availability: 'unavailable', quantity: 0, unitPrice: '0.00' }],
    }], lifecycleItemIds: [], linkedProcurementItemIds: [11],
  });
  (ordersApi.decideSupplierRequest as jest.Mock).mockResolvedValue({});
  render(<ConfirmDialogProvider><SupplierOrderApprovalPanel
    order={{ id: 1, supplierId: 2, status: 'Отправлена поставщику', type: 'purchase', paidAmount: 0 } as Order}
    onChanged={jest.fn()} onStateChange={jest.fn()}
  /></ConfirmDialogProvider>);
  fireEvent.click(await screen.findByRole('button', { name: 'Отменить: нет в наличии' }));
  expect(screen.queryByRole('button', { name: 'Принять ответ' })).not.toBeInTheDocument();
  fireEvent.click(await screen.findByRole('button', { name: 'Подтвердить' }));
  await waitFor(() => expect(ordersApi.decideSupplierRequest).toHaveBeenCalledWith(
    1, 9, expect.objectContaining({ action: 'cancel_unavailable' }),
  ));
});

test('shows price changes and remembers changed base product prices unless the buyer opts out', async () => {
  const items = [
    { orderItemId: 11, productId: 1, name: 'Подорожал', productVariationId: null },
    { orderItemId: 12, productId: 2, name: 'Подешевел', productVariationId: null },
    { orderItemId: 13, productId: 3, name: 'Вариация', productVariationId: 19 },
    { orderItemId: 14, productId: 4, name: 'Без изменения', productVariationId: null },
    { orderItemId: 15, productId: 5, name: 'Один товар, первое предложение', productVariationId: null },
    { orderItemId: 16, productId: 5, name: 'Один товар, второе предложение', productVariationId: null },
  ];
  (ordersApi.getSupplierRequests as jest.Mock).mockResolvedValue({
    requests: [{ id: 1, revision: 1, status: 'awaiting_buyer',
      requestSnapshot: { items: items.map((item) => ({ ...item, quantity: 5, unitPrice: '10.00' })) },
      responseSnapshot: items.map((item, i) => ({
        orderItemId: item.orderItemId, availability: 'available', quantity: i === 1 ? 4 : 5,
        unitPrice: ['12.00', '8.00', '12.00', '10.00', '8.00', '9.00'][i],
      })),
    }], lifecycleItemIds: [], linkedProcurementItemIds: [],
  });
  (ordersApi.decideSupplierRequest as jest.Mock).mockResolvedValue({});
  render(<ConfirmDialogProvider><SupplierOrderApprovalPanel order={{ id: 1, supplierId: 2, status: 'Отправлена поставщику', type: 'purchase', paidAmount: 0 } as Order} onChanged={jest.fn()} onStateChange={jest.fn()} /></ConfirmDialogProvider>);
  const increased = within(await screen.findByRole('article', { name: 'Подорожал' }));
  const decreased = within(screen.getByRole('article', { name: 'Подешевел' }));
  const remember = { name: 'Запомнить принятую цену у поставщика' };
  expect(increased.getByText(/10.*→.*12/)).toHaveClass('text-danger-dark');
  expect(decreased.getByText(/10.*→.*8/)).toHaveClass('text-success-dark');
  expect(increased.getByRole('checkbox', remember)).toBeChecked();
  expect(decreased.getByRole('checkbox', remember)).toBeChecked();
  expect(within(screen.getByRole('article', { name: 'Вариация' })).queryByRole('checkbox', remember)).not.toBeInTheDocument();
  expect(within(screen.getByRole('article', { name: 'Без изменения' })).getByRole('checkbox', remember)).not.toBeChecked();
  const firstOffer = within(screen.getByRole('article', { name: 'Один товар, первое предложение' })).getByRole('checkbox', remember);
  const secondOffer = within(screen.getByRole('article', { name: 'Один товар, второе предложение' })).getByRole('checkbox', remember);
  expect(firstOffer).not.toBeChecked();
  expect(secondOffer).not.toBeChecked();
  fireEvent.click(firstOffer);
  fireEvent.click(secondOffer);
  expect(firstOffer).not.toBeChecked();
  fireEvent.click(decreased.getByRole('checkbox', remember));
  fireEvent.click(screen.getByRole('button', { name: 'Принять ответ' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Подтвердить' }));
  await waitFor(() => expect(ordersApi.decideSupplierRequest).toHaveBeenCalledWith(
    1, 1, expect.objectContaining({ action: 'accept', rememberSupplierPrices: [11, 16] }),
  ));
});

test('refreshing a new revision clears the replacement selected for the previous response', async () => {
  const history = (id: number) => ({ requests: [{ id, revision: id, status: 'awaiting_buyer', createdAt: '2026-11-09T00:00:00Z',
    requestSnapshot: { items: [{ orderItemId: 11, productId: 1, quantity: 5, unitPrice: '10.00', name: 'Original', article: 'A' }] },
    responseSnapshot: [{ orderItemId: 11, availability: 'replacement', quantity: 4, unitPrice: '12.00', replacementDescription: `Offer ${id}` }],
  }], lifecycleItemIds: [], linkedProcurementItemIds: [] });
  (ordersApi.getSupplierRequests as jest.Mock).mockResolvedValueOnce(history(1)).mockResolvedValueOnce(history(2));
  (useProductCatalogSearch as jest.Mock).mockReturnValue({ products: [{ id: 9, name: 'Replacement X', article: 'X' }], loading: false, error: null, hasMore: false });
  (productsApi.getProductById as jest.Mock).mockResolvedValue({ id: 9, name: 'Replacement X', article: 'X' });
  (productsApi.getProductVariations as jest.Mock).mockResolvedValue([{ id: 19, name: 'Размер', value: '4×350', isActive: true }]);
  render(<ConfirmDialogProvider><SupplierOrderApprovalPanel order={{ id: 2, supplierId: 2, status: 'Отправлена поставщику', type: 'purchase', paidAmount: 0 } as Order} onChanged={jest.fn()} onStateChange={jest.fn()} /></ConfirmDialogProvider>);
  fireEvent.click(await screen.findByRole('button', { name: 'Replacement X · X' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Принять ответ' })).toBeEnabled());
  expect(await screen.findByRole('option', { name: 'Размер · 4×350' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Обновить' }));
  await screen.findByText('Offer 2');
  expect(screen.getByRole('button', { name: 'Принять ответ' })).toBeDisabled();
});

test('reconsiders the default price when a conflicting replacement is mapped to a variation', async () => {
  (ordersApi.getSupplierRequests as jest.Mock).mockResolvedValue({
    requests: [{ id: 1, revision: 1, status: 'awaiting_buyer',
      requestSnapshot: { items: [
        { orderItemId: 11, productId: 9, name: 'Основной товар', quantity: 5, unitPrice: '10.00' },
        { orderItemId: 12, productId: 2, name: 'Товар на замену', quantity: 5, unitPrice: '10.00' },
      ] },
      responseSnapshot: [
        { orderItemId: 11, availability: 'available', quantity: 5, unitPrice: '12.00' },
        { orderItemId: 12, availability: 'replacement', quantity: 5, unitPrice: '8.00', replacementDescription: 'Аналог' },
      ],
    }], lifecycleItemIds: [], linkedProcurementItemIds: [],
  });
  (useProductCatalogSearch as jest.Mock).mockReturnValue({ products: [{ id: 9, name: 'Основной товар', article: 'X' }], loading: false, error: null, hasMore: false });
  (productsApi.getProductById as jest.Mock).mockResolvedValue({ id: 9, name: 'Основной товар', article: 'X' });
  (productsApi.getProductVariations as jest.Mock).mockResolvedValue([{ id: 19, name: 'Размер', value: '4×350', isActive: true }]);
  render(<ConfirmDialogProvider><SupplierOrderApprovalPanel order={{ id: 1, supplierId: 2, status: 'Отправлена поставщику', type: 'purchase', paidAmount: 0 } as Order} onChanged={jest.fn()} onStateChange={jest.fn()} /></ConfirmDialogProvider>);
  const direct = within(await screen.findByRole('article', { name: 'Основной товар' })).getByRole('checkbox');
  expect(direct).toBeChecked();
  const replacement = within(screen.getByRole('article', { name: 'Товар на замену' }));
  fireEvent.click(replacement.getByRole('button', { name: 'Основной товар · X' }));
  const replacementPrice = await replacement.findByRole('checkbox');
  expect(direct).not.toBeChecked();
  fireEvent.click(replacementPrice);
  fireEvent.change(replacement.getByRole('combobox', { name: 'Вариация замены' }), { target: { value: '19' } });
  expect(direct).toBeChecked();
  expect(replacement.queryByRole('checkbox')).not.toBeInTheDocument();
});
