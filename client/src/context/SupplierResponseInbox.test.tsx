import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';
import { SupplierResponseInboxProvider, SupplierResponseInboxButton } from './SupplierResponseInbox';
import ordersApi from '../services/ordersApi';
import type { PendingSupplierResponse } from '../types/supplierPortal';

// CRA's Jest resolver predates the conditional exports used by React Router 7.
jest.mock('react-router-dom', () => {
  Object.assign(global, { TextEncoder: require('util').TextEncoder, TextDecoder: require('util').TextDecoder });
  return jest.requireActual('../../node_modules/react-router-dom/dist/index.js');
}, { virtual: true });
jest.mock('react-router', () => jest.requireActual('../../node_modules/react-router/dist/development/index.js'), { virtual: true });
jest.mock('react-router/dom', () => jest.requireActual('../../node_modules/react-router/dist/development/dom-export.js'), { virtual: true });
jest.mock('./AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('./ToastContext', () => ({ useToast: jest.fn() }));
jest.mock('../services/ordersApi', () => ({ __esModule: true, default: {} }));

const show = jest.fn(() => 'supplier-toast');
const dismiss = jest.fn();
const getPending = jest.fn();
const response: PendingSupplierResponse = {
  requestId: 5, orderId: 9, orderNumber: 'ORD-9', supplierName: 'Спарк Люкс',
  status: 'awaiting_buyer', respondedAt: '2026-12-01T10:00:00Z',
  counts: { price: 1, quantity: 0, replacement: 0, unavailable: 0 },
  priceChanges: [{ name: 'Хомут', from: '200.00', to: '250.00' }],
};

function Screen() {
  const location = useLocation();
  return <><SupplierResponseInboxButton /><span>{location.pathname}{location.hash}</span></>;
}

async function mount() {
  const view = render(<MemoryRouter initialEntries={['/dashboard']}><SupplierResponseInboxProvider><Screen /></SupplierResponseInboxProvider></MemoryRouter>);
  await act(async () => {});
  return view;
}

beforeEach(() => {
  jest.useFakeTimers();
  localStorage.clear();
  getPending.mockReset();
  show.mockReturnValue('supplier-toast');
  dismiss.mockClear();
  jest.spyOn(document, 'hasFocus').mockReturnValue(true);
  (useAuth as jest.Mock).mockReturnValue({ user: { id: 4, role: 'purchase_manager' } });
  (useToast as jest.Mock).mockReturnValue({ show, dismiss });
  ordersApi.getPendingSupplierResponses = getPending;
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test('shows existing answers silently and opens the exact order', async () => {
  getPending.mockResolvedValue([response]);
  await mount();
  expect(show).not.toHaveBeenCalled();
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Ответы поставщиков: 1' })); });
  expect(screen.getByText(/Хомут/)).toHaveTextContent('200,00 ₸ → 250,00 ₸');
  fireEvent.click(screen.getByRole('link', { name: /Спарк Люкс/ }));
  expect(screen.getByText('/orders/9#supplier-approval')).toBeInTheDocument();
});

test('announces a new late answer once across polling and remounts', async () => {
  getPending.mockResolvedValueOnce([]);
  const view = await mount();
  getPending.mockResolvedValue([{ ...response, status: 'manual_review' }]);
  await act(async () => { jest.advanceTimersByTime(30_000); });
  expect(show).toHaveBeenCalledWith(expect.objectContaining({
    message: expect.stringMatching(/Расхождение.*Спарк Люкс.*Хомут/),
    action: expect.objectContaining({ label: 'Открыть заявку' }),
  }));
  view.unmount();
  expect(dismiss).toHaveBeenCalledWith('supplier-toast');
  await mount();
  expect(show).toHaveBeenCalledTimes(1);
});

test('does not expose manager notifications to a collector', async () => {
  (useAuth as jest.Mock).mockReturnValue({ user: { id: 6, role: 'collector' } });
  await mount();
  expect(getPending).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: /Ответы поставщиков/ })).not.toBeInTheDocument();
});

test('enabling sound plays the preview through the same media element as new events', async () => {
  const play = jest.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  jest.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  getPending.mockResolvedValue([]);
  const view = await mount();
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Ответы поставщиков' })); });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Включить звук' })); });
  expect(screen.getByRole('button', { name: 'Выключить звук' })).toBeInTheDocument();
  getPending.mockResolvedValue([response]);
  await act(async () => { jest.advanceTimersByTime(30_000); });
  expect(play).toHaveBeenCalledTimes(2);
  expect(play.mock.instances[0]).toBe(play.mock.instances[1]);
  view.unmount();
});

test('a playback error leaves the option to turn off sound', async () => {
  const play = jest.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('Blocked'));
  jest.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  getPending.mockResolvedValue([]);
  const view = await mount();
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Ответы поставщиков' })); });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Включить звук' })); });
  getPending.mockResolvedValue([response]);
  await act(async () => { jest.advanceTimersByTime(30_000); });
  expect(screen.getByRole('alert')).toHaveTextContent('Браузер не воспроизвёл звук');
  fireEvent.click(screen.getByRole('button', { name: 'Выключить звук' }));
  expect(screen.getByRole('button', { name: 'Включить звук' })).toBeInTheDocument();
  expect(play).toHaveBeenCalledTimes(2);
  view.unmount();
});
