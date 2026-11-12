const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

function portalError(statusCode, message) {
  return Object.assign(new Error(message), { statusCode });
}

function publicAccount(account) {
  return { id: account.id, supplierId: account.supplierId, login: account.login, isActive: account.isActive };
}

function createSupplierAccessToken(account) {
  return jwt.sign({ purpose: 'supplier_portal_link', supplierAccountId: Number(account.id), supplierId: Number(account.supplierId) },
    process.env.JWT_SECRET, { algorithm: 'HS256', noTimestamp: true });
}

function getSupplierAccessUrl(account, orderId) {
  let url;
  try { url = new URL('/supplier/access', process.env.CLIENT_URL); }
  catch { throw portalError(500, 'Настройте CLIENT_URL для создания ссылки поставщика'); }
  if (!['http:', 'https:'].includes(url.protocol)) throw portalError(500, 'Некорректный CLIENT_URL');
  const params = new URLSearchParams({ key: createSupplierAccessToken(account) });
  if (orderId !== undefined) {
    if (!Number.isSafeInteger(Number(orderId)) || Number(orderId) < 1) throw portalError(400, 'Некорректный номер заявки');
    params.set('order', String(orderId));
  }
  // Keep the permanent credential out of HTTP request URLs and referrer headers.
  url.hash = params.toString();
  return url.toString();
}

async function authenticateSupplierLink(token) {
  const session = await getSupplierSession(token, 'supplier_portal_link');
  return { token, account: session.account };
}

async function authenticateSupplier({ login, password }) {
  const { SupplierPortalAccount, Supplier } = require('../models');
  if (typeof login !== 'string' || typeof password !== 'string' || password.length > 100) {
    throw portalError(401, 'Неверный логин или пароль');
  }
  const account = await SupplierPortalAccount.findOne({ where: { login: login.trim().toLowerCase() } });
  const supplier = account && await Supplier.findByPk(account.supplierId);
  if (!account?.isActive || !supplier?.isActive || !account.passwordHash || !(await bcrypt.compare(password, account.passwordHash))) {
    throw portalError(401, 'Неверный логин или пароль');
  }
  const token = jwt.sign({ purpose: 'supplier_portal', supplierAccountId: account.id, authVersion: account.authVersion },
    process.env.JWT_SECRET, { expiresIn: '7d' });
  return { token, account: { ...publicAccount(account), supplierName: supplier.name } };
}

async function getSupplierSession(token, expectedPurpose) {
  const { SupplierPortalAccount, Supplier } = require('../models');
  let decoded;
  try { decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] }); } catch { throw portalError(401, 'Войдите в кабинет поставщика'); }
  if (!decoded || !['supplier_portal', 'supplier_portal_link'].includes(decoded.purpose) ||
      (expectedPurpose && decoded.purpose !== expectedPurpose) || !Number.isSafeInteger(decoded.supplierAccountId) || decoded.supplierAccountId < 1) {
    throw portalError(401, 'Войдите в кабинет поставщика');
  }
  const account = await SupplierPortalAccount.findByPk(decoded.supplierAccountId);
  const supplier = account && await Supplier.findByPk(account.supplierId);
  const permanentLink = decoded.purpose === 'supplier_portal_link';
  if (!account?.isActive || !supplier?.isActive || (permanentLink
    ? decoded.supplierId !== Number(account.supplierId)
    : account.authVersion !== decoded.authVersion)) {
    throw portalError(401, 'Доступ отключён или сессия завершена');
  }
  return { supplierAccountId: account.id, supplierId: account.supplierId,
    account: { ...publicAccount(account), supplierName: supplier.name } };
}

async function savePortalAccount({ supplierId, actorId, payload, transaction }) {
  const { sequelize, Supplier, SupplierPortalAccount } = require('../models');
  const login = payload.login === undefined ? undefined : typeof payload.login === 'string' ? payload.login.trim().toLowerCase() : '';
  if (login !== undefined && !/^[a-z0-9._-]{3,64}$/.test(login)) throw portalError(400, 'Логин: 3–64 символа, латиница, цифры, точка, дефис или подчёркивание');
  if (payload.isActive !== undefined && typeof payload.isActive !== 'boolean') throw portalError(400, 'Некорректный статус доступа');
  if (payload.password !== undefined && payload.password !== '' &&
      (typeof payload.password !== 'string' || payload.password.length < 8 || Buffer.byteLength(payload.password) > 72)) {
    throw portalError(400, 'Пароль: минимум 8 символов, максимум 72 байта');
  }
  try {
    const save = async (transaction) => {
      const supplier = await Supplier.findByPk(supplierId, { transaction, lock: true });
      if (!supplier) throw portalError(404, 'Поставщик не найден');
      const account = await SupplierPortalAccount.findOne({ where: { supplierId }, transaction, lock: true });
      if (!account && login && !payload.password) throw portalError(400, 'Задайте пароль для входа по логину');
      if (payload.password && !(login ?? account?.login)) throw portalError(400, 'Укажите логин для входа по паролю');
      const changes = { ...(login !== undefined ? { login } : {}), isActive: payload.isActive ?? account?.isActive ?? true, updatedBy: actorId };
      if (payload.password) changes.passwordHash = await bcrypt.hash(payload.password, 10);
      if (account) {
        if (payload.password || changes.isActive !== account.isActive || (login !== undefined && login !== account.login)) changes.authVersion = account.authVersion + 1;
        await account.update(changes, { transaction });
        return publicAccount(account);
      }
      return publicAccount(await SupplierPortalAccount.create({ login: null, passwordHash: null, ...changes, supplierId, createdBy: actorId }, { transaction }));
    };
    return transaction ? await save(transaction) : await sequelize.transaction(save);
  } catch (error) {
    if (error.name === 'SequelizeUniqueConstraintError') throw portalError(409, 'Этот логин уже используется');
    throw error;
  }
}

async function ensurePortalAccount({ supplierId, actorId, transaction }) {
  const { SupplierPortalAccount } = require('../models');
  const account = await SupplierPortalAccount.findOne({ where: { supplierId }, transaction, ...(transaction ? { lock: true } : {}) });
  if (account) {
    if (!account.isActive) throw portalError(409, 'Доступ поставщика к кабинету отключён');
    return publicAccount(account);
  }
  const created = await savePortalAccount({ supplierId, actorId, payload: {}, transaction });
  if (!created.isActive) throw portalError(409, 'Доступ поставщика к кабинету отключён');
  return created;
}

module.exports = { authenticateSupplier, authenticateSupplierLink, createSupplierAccessToken, getSupplierAccessUrl,
  getSupplierSession, savePortalAccount, ensurePortalAccount, publicAccount, portalError };
