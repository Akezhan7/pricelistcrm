import supplierPortalApi, { supplierPortalHttp } from './supplierPortalApi';

// CRA/Jest loads CommonJS; use the package's real CommonJS build.
jest.mock('axios', () => jest.requireActual('../../node_modules/axios/dist/node/axios.cjs'));

test('supplier requests use their own token and a 401 preserves the employee session', async () => {
  localStorage.setItem('token', 'employee-token');
  localStorage.setItem('user', 'employee-user');
  localStorage.setItem('supplierPortalToken', 'supplier-token');
  supplierPortalHttp.defaults.adapter = async (config) => {
    expect(config.headers?.Authorization).toBe('Bearer supplier-token');
    return Promise.reject({ config, response: { status: 401, data: { message: 'Сессия завершена' } } });
  };
  await expect(supplierPortalApi.me()).rejects.toThrow('Сессия завершена');
  expect(localStorage.getItem('token')).toBe('employee-token');
  expect(localStorage.getItem('user')).toBe('employee-user');
  expect(localStorage.getItem('supplierPortalToken')).toBeNull();
  localStorage.clear();
});

test('a delayed 401 from a previous account cannot clear the new supplier session', async () => {
  localStorage.setItem('supplierPortalToken', 'previous-supplier');
  supplierPortalHttp.defaults.adapter = async (config) => {
    expect(config.headers?.Authorization).toBe('Bearer previous-supplier');
    localStorage.setItem('supplierPortalToken', 'new-supplier');
    return Promise.reject({ config, response: { status: 401, data: { message: 'Старая сессия завершена' } } });
  };
  await expect(supplierPortalApi.me()).rejects.toThrow('Старая сессия завершена');
  expect(localStorage.getItem('supplierPortalToken')).toBe('new-supplier');
  localStorage.clear();
});
