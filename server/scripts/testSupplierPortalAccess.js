const assert = require('assert/strict');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { authenticateSupplier, getSupplierSession } = require('../services/supplierPortalService');
const { auth } = require('../middleware/auth');
const { SupplierPortalAccount, Supplier, User, SupplierOrderRequest, Product } = require('../models');
const { orderDetails } = require('../controllers/supplierPortalController');
const { Op } = require('sequelize');

async function main() {
  process.env.JWT_SECRET = 'supplier-portal-test-secret';
  const account = { id: 42, supplierId: 7, login: 'supplier', isActive: true, authVersion: 1,
    passwordHash: await bcrypt.hash('password123', 4) };
  const original = [SupplierPortalAccount.findOne, SupplierPortalAccount.findByPk, Supplier.findByPk, User.findByPk, SupplierOrderRequest.findAll, Product.findAll];
  let employeeLookups = 0;
  SupplierPortalAccount.findOne = async ({ where }) => where.login === 'supplier' ? account : null;
  SupplierPortalAccount.findByPk = async (id) => Number(id) === 42 ? account : null;
  const supplier = { id: 7, name: 'Поставщик', isActive: true };
  Supplier.findByPk = async () => supplier;
  User.findByPk = async () => { employeeLookups++; return { id: 42, isActive: true }; };
  try {
    const session = await authenticateSupplier({ login: ' SUPPLIER ', password: 'password123' });
    assert.equal(session.account.supplierId, 7);
    assert.equal(JSON.stringify(session).includes('passwordHash'), false);
    assert.equal(jwt.verify(session.token, process.env.JWT_SECRET).id, undefined);
    assert.equal((await getSupplierSession(session.token)).supplierAccountId, 42);
    await assert.rejects(authenticateSupplier({ login: 'supplier', password: 'wrong' }), { statusCode: 401 });
    await assert.rejects(getSupplierSession(jwt.sign({ id: 42 }, process.env.JWT_SECRET)), { statusCode: 401 });
    let status;
    let next = false;
    await auth({ header: () => `Bearer ${session.token}` }, {
      status(code) { status = code; return this; }, json() {},
    }, () => { next = true; });
    assert.equal(status, 401);
    assert.equal(next, false);
    assert.equal(employeeLookups, 0);
    account.authVersion++;
    await assert.rejects(getSupplierSession(session.token), { statusCode: 401 });
    account.authVersion--;
    account.isActive = false;
    await assert.rejects(getSupplierSession(session.token), { statusCode: 401 });
    account.isActive = true;
    supplier.isActive = false;
    await assert.rejects(getSupplierSession(session.token), { statusCode: 401 });
    await assert.rejects(authenticateSupplier({ login: 'supplier', password: 'password123' }), { statusCode: 401 });
    const requests = [{ id: 1, orderId: 9, requestSnapshot: { items: [{ productId: 10 }, { productId: 11 }] },
      acceptedSnapshot: { items: [{ id: 1, productId: 12, name: 'Замена', internalCost: 'private' }], totalAmount: '45.00', status: 'Подтверждена' } }];
    const snapshotBefore = JSON.stringify(requests);
    SupplierOrderRequest.findAll = async ({ where }) => where.supplierId === 7 ? requests : [];
    let imageQueries = 0;
    Product.findAll = async (options) => {
      imageQueries++;
      assert.deepEqual(options.attributes, ['id', 'image']);
      assert.deepEqual([...options.where.id[Op.in]].sort((a, b) => a - b), [10, 11, 12]);
      return [{ id: 10, image: '/uploads/original.jpg' }, { id: 12, image: '/uploads/replacement.jpg' }];
    };
    let payload;
    const res = { status(code) { status = code; return this; }, json(value) { payload = value; } };
    await orderDetails({ params: { orderId: '9' }, supplierSession: { supplierId: 7 } }, res);
    assert.equal(payload.success, true);
    assert.equal(payload.data.requests[0].requestSnapshot.items[0].image, '/uploads/original.jpg');
    assert.equal(payload.data.requests[0].requestSnapshot.items[1].image, null);
    assert.equal(payload.data.requests[0].acceptedSnapshot.items[0].image, '/uploads/replacement.jpg');
    assert.equal(JSON.stringify(payload).includes('private'), false);
    assert.equal(JSON.stringify(requests), snapshotBefore);
    assert.equal(imageQueries, 1);
    await orderDetails({ params: { orderId: '9' }, supplierSession: { supplierId: 8 } }, res);
    assert.equal(status, 404);
    assert.equal(imageQueries, 1);
  } finally {
    [SupplierPortalAccount.findOne, SupplierPortalAccount.findByPk, Supplier.findByPk, User.findByPk, SupplierOrderRequest.findAll, Product.findAll] = original;
  }
  console.log('Supplier portal access tests passed');
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
