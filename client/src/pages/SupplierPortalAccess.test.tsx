import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { SupplierPortalAccess } from './SupplierPortalAccess';

const mockNavigate = jest.fn();
const mockLoginWithLink = jest.fn();
jest.mock('react-router-dom', () => ({ useNavigate: () => mockNavigate }), { virtual: true });
jest.mock('../context/SupplierPortalAuthContext', () => ({ useSupplierPortalAuth: () => ({ loginWithLink: mockLoginWithLink }) }));
jest.mock('../components/SupplierPortalLayout', () => ({ SupplierPortalBrand: () => <span>Plastkrep</span> }));

beforeEach(() => { mockNavigate.mockReset(); mockLoginWithLink.mockReset(); });
afterEach(() => { window.history.replaceState({}, '', '/'); });

test('permanent link opens its order without credentials and removes the key from the address', async () => {
  window.history.replaceState({}, '', '/supplier/access#key=personal-key&order=12');
  mockLoginWithLink.mockResolvedValue(undefined);
  render(<SupplierPortalAccess />);
  await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/supplier/orders/12', { replace: true }));
  expect(mockLoginWithLink).toHaveBeenCalledWith('personal-key');
  expect(window.location.hash).toBe('');
  expect(screen.queryByLabelText('Пароль')).not.toBeInTheDocument();
});

test('invalid link stays on the error page instead of opening a previous supplier session', async () => {
  window.history.replaceState({}, '', '/supplier/access#key=invalid&order=12');
  mockLoginWithLink.mockRejectedValue(new Error('Ссылка недействительна'));
  render(<SupplierPortalAccess />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Ссылка недействительна');
  expect(mockNavigate).not.toHaveBeenCalled();
  expect(window.location.hash).toBe('');
});
