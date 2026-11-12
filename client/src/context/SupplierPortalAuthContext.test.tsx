import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { SupplierPortalAuthProvider, useSupplierPortalAuth } from './SupplierPortalAuthContext';
import supplierPortalApi from '../services/supplierPortalApi';

jest.mock('../services/supplierPortalApi', () => ({ __esModule: true, default: { me: jest.fn(), loginWithLink: jest.fn() } }));

const SessionProbe = () => {
  const session = useSupplierPortalAuth();
  return <><p>{session.account?.supplierName || 'Нет сессии'}</p><button onClick={() => session.loginWithLink('new-key')}>Войти по ссылке</button></>;
};

test('a pending check of the old account never overwrites a successful link login', async () => {
  localStorage.setItem('supplierPortalToken', 'old-token');
  let resolveOld: (value: unknown) => void = () => {};
  (supplierPortalApi.me as jest.Mock).mockReturnValue(new Promise((resolve) => { resolveOld = resolve; }));
  (supplierPortalApi.loginWithLink as jest.Mock).mockResolvedValue({ token: 'new-token', account: { id: 2, supplierId: 2, login: null, isActive: true, supplierName: 'Новый поставщик' } });
  render(<SupplierPortalAuthProvider><SessionProbe /></SupplierPortalAuthProvider>);
  fireEvent.click(screen.getByRole('button', { name: 'Войти по ссылке' }));
  expect(await screen.findByText('Новый поставщик')).toBeInTheDocument();
  await act(async () => { resolveOld({ id: 1, supplierName: 'Прежний поставщик' }); });
  expect(screen.getByText('Новый поставщик')).toBeInTheDocument();
  expect(localStorage.getItem('supplierPortalToken')).toBe('new-token');
  localStorage.clear();
});
