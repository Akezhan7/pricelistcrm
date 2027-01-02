import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { SupplierPortalOrderDetails, SupplierResponseForm } from './SupplierPortalOrderDetails';
import supplierPortalApi from '../services/supplierPortalApi';
import { ConfirmDialogProvider } from '../context/ConfirmDialogContext';
import type { SupplierRequest } from '../types/supplierPortal';

jest.mock('react-router-dom', () => ({ useParams: () => ({ id: '1' }) }), { virtual: true });
jest.mock('../components/SupplierPortalLayout', () => ({ SupplierPortalLayout: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
jest.mock('../context/SupplierPortalAuthContext', () => {
  const account = { id: 1 };
  return { useSupplierPortalAuth: () => ({ account }) };
});
jest.mock('../services/supplierPortalApi', () => ({ __esModule: true, default: { details: jest.fn() } }));

test('supplier submits unavailable and replacement rows without changing the original request', async () => {
  const request = { id: 1, status: 'awaiting_supplier', requestSnapshot: { items: [
    { orderItemId: 11, name: 'Картон', article: 'A', image: '/uploads/carton.jpg', quantity: 5, unitPrice: '10.00' },
    { orderItemId: 12, name: 'Хомут 4×300', article: 'B', quantity: 3, unitPrice: '20.00' },
  ] } } as SupplierRequest;
  const submit = jest.fn().mockResolvedValue(undefined);
  render(<ConfirmDialogProvider><SupplierResponseForm request={request} onSubmit={submit} /></ConfirmDialogProvider>);
  expect(screen.getByRole('img', { name: 'Картон' })).toHaveAttribute('src', expect.stringContaining('/uploads/carton.jpg'));
  fireEvent.click(screen.getByRole('radio', { name: 'Нет: Картон' }));
  fireEvent.click(screen.getByRole('radio', { name: 'Замена: Хомут 4×300' }));
  fireEvent.change(screen.getByLabelText('Описание замены: Хомут 4×300'), { target: { value: 'Хомут 4×350' } });
  const photo = new File(['image'], 'replacement.png', { type: 'image/png' });
  fireEvent.change(screen.getByLabelText('Фото аналога'), { target: { files: [photo] } });
  fireEvent.click(screen.getByRole('button', { name: 'Подтвердить ответ' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Отправить ответ' }));
  await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
  expect(submit.mock.calls[0][0][0]).toMatchObject({ orderItemId: 11, availability: 'unavailable', quantity: 0 });
  expect(submit.mock.calls[0][0][1]).toMatchObject({ orderItemId: 12, availability: 'replacement', replacementDescription: 'Хомут 4×350' });
  expect(submit.mock.calls[0][1]).toEqual({ 12: photo });
  expect(request.requestSnapshot.items[0].quantity).toBe(5);
});

test('a reopened offer prefills the previous answer and lets the supplier correct its price', async () => {
  const request = { id: 2, status: 'awaiting_supplier', requestSnapshot: { items: [
    { orderItemId: 21, name: 'Скотч', article: 'TAPE', quantity: 20, unitPrice: '420.00' },
  ] }, draftResponse: [{ orderItemId: 21, availability: 'replacement', quantity: 12, unitPrice: '450.00',
    comment: 'В наличии 12 штук', replacementDescription: 'Скотч 48 мм', replacementPhoto: { url: '/uploads/tape.jpg' } }],
  } as SupplierRequest;
  const submit = jest.fn().mockResolvedValue(undefined);
  render(<ConfirmDialogProvider><SupplierResponseForm request={request} onSubmit={submit} /></ConfirmDialogProvider>);
  expect(screen.getByLabelText('Количество: Скотч')).toHaveValue(12);
  expect(screen.getByLabelText('Цена: Скотч')).toHaveValue(450);
  expect(screen.getByRole('link', { name: 'Открыть фото аналога' })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Цена: Скотч'), { target: { value: '440' } });
  fireEvent.click(screen.getByRole('button', { name: 'Подтвердить ответ' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Отправить ответ' }));
  await waitFor(() => expect(submit).toHaveBeenCalledWith([{
    orderItemId: 21, availability: 'replacement', quantity: 12, unitPrice: '440',
    comment: 'В наличии 12 штук', replacementDescription: 'Скотч 48 мм', retainReplacementPhoto: true,
  }], {}));
});

test('optional comments and failed submission preserve edited quantities and prices', async () => {
  const request = { id: 2, status: 'awaiting_supplier', requestSnapshot: { items: [
    { orderItemId: 21, name: 'Скотч', article: 'TAPE', quantity: 20, unitPrice: '420.00' },
  ] } } as SupplierRequest;
  const submit = jest.fn().mockRejectedValue(new Error('Соединение прервано'));
  render(<ConfirmDialogProvider><SupplierResponseForm request={request} onSubmit={submit} /></ConfirmDialogProvider>);
  expect(screen.queryByLabelText('Комментарий: Скотч')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Количество: Скотч'), { target: { value: '12' } });
  fireEvent.change(screen.getByLabelText('Цена: Скотч'), { target: { value: '450' } });
  fireEvent.click(screen.getByRole('button', { name: 'Добавить комментарий: Скотч' }));
  fireEvent.change(screen.getByLabelText('Комментарий: Скотч'), { target: { value: 'В наличии 12 штук' } });
  fireEvent.click(screen.getByRole('button', { name: 'Скрыть комментарий: Скотч' }));
  fireEvent.click(screen.getByRole('button', { name: 'Подтвердить ответ' }));
  expect(await screen.findByText(/Итог предложения: 5\s?400/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Отправить ответ' }));
  expect(await screen.findByText('Соединение прервано')).toBeInTheDocument();
  expect(screen.getByLabelText('Количество: Скотч')).toHaveValue(12);
  expect(screen.getByLabelText('Цена: Скотч')).toHaveValue(450);
  expect(submit.mock.calls[0][0][0]).toMatchObject({ quantity: 12, unitPrice: '450', comment: 'В наличии 12 штук' });
});

test('accepted replacement without a variation never inherits the original variation', async () => {
  const request = { id: 3, status: 'accepted', revision: 1, createdAt: '2026-11-10T10:00:00Z',
    requestSnapshot: { orderNumber: 'REPLACEMENT', items: [{ orderItemId: 31, name: 'Хомут', article: 'OLD', image: '/uploads/original.jpg', variationName: 'Размер', variationValue: '300', variationSku: 'OLD-300', quantity: 5, unitPrice: '8.00' }] },
    responseSnapshot: [{ orderItemId: 31, availability: 'replacement', quantity: 5, unitPrice: '9.00', replacementDescription: '4×350' }],
    acceptedSnapshot: { totalAmount: '45.00', items: [{ id: 31, name: 'Хомут 4×350', article: 'NEW-350', image: '/uploads/replacement.jpg', variationName: '', variationValue: '', variationSku: '', quantity: 5, priceAtPurchase: '9.00' }] },
  } as SupplierRequest;
  (supplierPortalApi.details as jest.Mock).mockResolvedValue({ requests: [request] });
  render(<SupplierPortalOrderDetails />);
  expect(await screen.findByRole('heading', { name: 'Хомут 4×350' })).toBeInTheDocument();
  expect(screen.getByText('NEW-350')).toBeInTheDocument();
  expect(screen.getByRole('img', { name: 'Хомут 4×350' })).toHaveAttribute('src', expect.stringContaining('/uploads/replacement.jpg'));
});
