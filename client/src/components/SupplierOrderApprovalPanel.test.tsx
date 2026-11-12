import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { SupplierOrderApprovalPanel } from './SupplierOrderApprovalPanel';
import ordersApi from '../services/ordersApi';
import { ConfirmDialogProvider } from '../context/ConfirmDialogContext';
import type { Order } from '../types';
import { useProductCatalogSearch } from '../hooks/useProductCatalogSearch';
import productsApi from '../services/productsApi';

jest.mock('../services/ordersApi', () => ({ __esModule: true, default: { getSupplierRequests: jest.fn() } }));
jest.mock('../hooks/useProductCatalogSearch', () => ({ useProductCatalogSearch: jest.fn(() => ({ products: [], loading: false, error: null, hasMore: false })) }));
jest.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: { role: 'purchase_manager' } }) }));
jest.mock('../services/productsApi', () => ({ __esModule: true, default: { getProductById: jest.fn(), getProductVariations: jest.fn() } }));

beforeEach(() => {
  (useProductCatalogSearch as jest.Mock).mockReturnValue({ products: [], loading: false, error: null, hasMore: false });
  (productsApi.getProductVariations as jest.Mock).mockResolvedValue([]);
});

test('an unresolved replacement cannot be accepted and is shown beside the original request', async () => {
  (ordersApi.getSupplierRequests as jest.Mock).mockResolvedValue({ requests: [{ id: 1, revision: 1, status: 'awaiting_buyer',
    requestSnapshot: { items: [{ orderItemId: 11, productId: 1, quantity: 5, unitPrice: '10.00', name: '4×300', article: 'A' }] },
    responseSnapshot: [{ orderItemId: 11, availability: 'replacement', quantity: 4, unitPrice: '12.00', replacementDescription: '4×350' }],
  }], lifecycleItemIds: [], linkedProcurementItemIds: [] });
  render(<ConfirmDialogProvider><SupplierOrderApprovalPanel order={{ id: 1, supplierId: 2, status: 'Отправлена поставщику', type: 'purchase', paidAmount: 0 } as Order} onChanged={jest.fn()} onStateChange={jest.fn()} /></ConfirmDialogProvider>);
  expect(await screen.findByText('4×350')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Принять ответ' })).toBeDisabled();
  expect(screen.getByText(/Заказано: 5 ×/)).toBeInTheDocument();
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
