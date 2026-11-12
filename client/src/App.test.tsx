import React from 'react';
import { render, screen } from '@testing-library/react';
import App from './App';
import { supplierPortalHttp } from './services/supplierPortalApi';

// CRA's Jest resolver predates the conditional exports used by React Router 7.
jest.mock('react-router-dom', () => {
  Object.assign(global, { TextEncoder: require('util').TextEncoder, TextDecoder: require('util').TextDecoder });
  return jest.requireActual('../node_modules/react-router-dom/dist/index.js');
}, { virtual: true });
jest.mock('react-router', () => jest.requireActual('../node_modules/react-router/dist/development/index.js'), { virtual: true });
jest.mock('react-router/dom', () => jest.requireActual('../node_modules/react-router/dist/development/dom-export.js'), { virtual: true });
jest.mock('axios', () => jest.requireActual('../node_modules/axios/dist/node/axios.cjs'));

beforeEach(() => {
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) });
});

test('supplier entry is separate from the signed-in employee workspace', async () => {
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: jest.fn().mockReturnValue({ matches: false, addEventListener: jest.fn(), removeEventListener: jest.fn() }) });
  window.history.replaceState({}, '', '/supplier/login');
  localStorage.setItem('token', 'employee-token');
  localStorage.setItem('user', JSON.stringify({ id: 1, name: 'Employee', role: 'admin' }));
  render(<App />);
  expect(await screen.findByRole('heading', { name: 'Вход для поставщика' })).toBeInTheDocument();
  expect(screen.getByText(/персональной ссылке/i)).toBeInTheDocument();
  expect(screen.queryByLabelText('Пароль')).not.toBeInTheDocument();
  expect(screen.queryByText('Создать заявку')).not.toBeInTheDocument();
  expect(localStorage.getItem('token')).toBe('employee-token');
  localStorage.clear();
  window.history.replaceState({}, '', '/');
});

test('opening a permanent link directly completes login through the real auth provider', async () => {
  const originalAdapter = supplierPortalHttp.defaults.adapter;
  localStorage.setItem('token', 'employee-token');
  window.history.replaceState({}, '', '/supplier/access#key=direct-test-key');
  supplierPortalHttp.defaults.adapter = async (config) => {
    const data = config.url === '/auth/link'
      ? { token: 'supplier-link-token', account: { id: 2, supplierId: 2, login: null, isActive: true, supplierName: 'Поставщик по ссылке' } }
      : { orders: [], pagination: { page: 1, total: 0, pages: 0 } };
    return { data: { success: true, data }, status: 200, statusText: 'OK', headers: {}, config };
  };
  try {
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Заявки на закуп' })).toBeInTheDocument();
    expect(localStorage.getItem('supplierPortalToken')).toBe('supplier-link-token');
    expect(localStorage.getItem('token')).toBe('employee-token');
    expect(window.location.hash).toBe('');
  } finally {
    supplierPortalHttp.defaults.adapter = originalAdapter;
    localStorage.clear();
    window.history.replaceState({}, '', '/');
  }
});
