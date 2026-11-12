const assert = require('assert/strict');
const jwt = require('jsonwebtoken');
const { SupplierPortalAccount, Supplier, User } = require('../models');
const { auth } = require('../middleware/auth');
const { createSupplierAccessToken, getSupplierAccessUrl, authenticateSupplierLink, getSupplierSession } = require('../services/supplierPortalService');

async function main() {
  process.env.JWT_SECRET = 'permanent-supplier-link-test-secret';
  process.env.CLIENT_URL = 'https://crm.example.test';
  assert.equal(typeof createSupplierAccessToken, 'function', 'Permanent supplier access is not implemented');
  const account = { id: 41, supplierId: 7, login: null, passwordHash: null, isActive: true, authVersion: 1 };
  const supplier = { id: 7, name: 'Поставщик', isActive: true };
  const original = [SupplierPortalAccount.findByPk, Supplier.findByPk, User.findByPk];
  SupplierPortalAccount.findByPk = async (id) => id === account.id ? account : null;
  Supplier.findByPk = async (id) => id === supplier.id ? supplier : null;
  User.findByPk = async () => { throw new Error('Supplier link must not look up employees'); };
  try {
    const token = createSupplierAccessToken(account);
    assert.equal(token, createSupplierAccessToken(account));
    const decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'], clockTimestamp: 4102444800 });
    assert.equal(decoded.purpose, 'supplier_portal_link');
    assert.equal(decoded.exp, undefined);
    assert.equal(decoded.iat, undefined);
    assert.equal((await authenticateSupplierLink(token)).account.supplierName, supplier.name);
    assert.equal((await getSupplierSession(token)).supplierId, supplier.id);
    account.authVersion++;
    assert.equal((await getSupplierSession(token)).supplierId, supplier.id);
    const url = new URL(getSupplierAccessUrl(account, 12));
    assert.equal(url.origin, process.env.CLIENT_URL);
    assert.equal(url.pathname, '/supplier/access');
    assert.equal(url.search, '');
    assert.equal(new URLSearchParams(url.hash.slice(1)).get('key'), token);
    assert.equal(new URLSearchParams(url.hash.slice(1)).get('order'), '12');
    assert.equal(new URLSearchParams(new URL(getSupplierAccessUrl(account)).hash.slice(1)).get('order'), null);
    await assert.rejects(authenticateSupplierLink(token.slice(0, -8) + 'tampered'), { statusCode: 401 });
    await assert.rejects(authenticateSupplierLink(jwt.sign({ id: 41 }, process.env.JWT_SECRET)), { statusCode: 401 });
    await assert.rejects(getSupplierSession(jwt.sign('unexpected', process.env.JWT_SECRET)), { statusCode: 401 });
    await assert.rejects(getSupplierSession(jwt.sign({ purpose: 'supplier_portal_link', supplierAccountId: 41, supplierId: 8 }, process.env.JWT_SECRET)), { statusCode: 401 });
    await assert.rejects(getSupplierSession(jwt.sign({ purpose: 'supplier_portal_link', supplierAccountId: 42, supplierId: 7 }, process.env.JWT_SECRET)), { statusCode: 401 });
    let status;
    await auth({ header: () => `Bearer ${token}` }, { status(code) { status = code; return this; }, json() {} }, () => { throw new Error('Employee access granted'); });
    assert.equal(status, 401);
    account.isActive = false;
    await assert.rejects(authenticateSupplierLink(token), { statusCode: 401 });
    account.isActive = true;
    supplier.isActive = false;
    await assert.rejects(authenticateSupplierLink(token), { statusCode: 401 });
  } finally {
    [SupplierPortalAccount.findByPk, Supplier.findByPk, User.findByPk] = original;
  }
  console.log('Permanent supplier link tests passed');
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
