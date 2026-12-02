const { createHash, timingSafeEqual } = require('node:crypto');
const express = require('express');
const { Op } = require('sequelize');
const { Product, ProductDumping, ProductMarketplaceListing, SupplierResponseNotification } = require('../models');

const digest = (value) => createHash('sha256').update(value).digest();

async function findKaspiProductFlags(sku) {
  const canonical = String.raw`^[[:space:]]*https?://(www\.)?kaspi\.kz/shop/p/([^/?#]+-)?${sku}/?([?#].*)?[[:space:]]*$`;
  const listings = await ProductMarketplaceListing.findAll({
    where: {
      marketplace: 'kaspi',
      [Op.or]: [{ url: { [Op.iRegexp]: canonical } }, { productCode: sku }],
    },
    attributes: ['productId', 'url', 'productCode'],
    include: [{ model: Product, as: 'product', attributes: [], where: { isActive: true }, required: true }],
    raw: true,
  });
  const matches = listings.filter(({ url, productCode }) => {
    if (!url) return false;
    try {
      const link = new URL(url);
      if (!['http:', 'https:'].includes(link.protocol) || link.username || link.password || link.port) return false;
      if (['kaspi.kz', 'www.kaspi.kz'].includes(link.hostname)) {
        return link.pathname.match(/^\/shop\/p\/(?:[^/]+-)?([0-9]+)\/?$/)?.[1] === sku;
      }
      return link.hostname === 'l.kaspi.kz' && link.pathname !== '/' && productCode === sku;
    } catch {
      return false;
    }
  });

  if (matches.length === 0) return { status: 'not_linked' };
  if (matches.length > 1) return { status: 'ambiguous' };

  const dumping = await ProductDumping.findOne({
    where: { productId: matches[0].productId }, attributes: ['connectedAt'], raw: true,
  });
  return { status: 'matched', dumpingConnected: Boolean(dumping?.connectedAt) };
}

async function startNotificationApi({ token, port, clientUrl = process.env.CLIENT_URL }) {
  const frontend = new URL(clientUrl);
  if (!['http:', 'https:'].includes(frontend.protocol) || frontend.username || frontend.password) {
    throw new Error('CLIENT_URL must be an HTTP(S) frontend URL');
  }
  if (!token || !Number.isSafeInteger(port) || port < 0 || port > 65535) {
    throw new Error('Invalid KaspiBot service token or port');
  }
  const app = express();
  const expected = digest(`Bearer ${token}`);
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!timingSafeEqual(digest(req.get('Authorization') || ''), expected)) return res.sendStatus(401);
    next();
  });
  app.use(express.json({ limit: '1kb' }));

  app.get('/kaspi-products/:sku/flags', async (req, res, next) => {
    const { sku } = req.params;
    if (!/^[0-9]{1,20}$/.test(sku)) return res.sendStatus(400);
    try {
      res.json(await findKaspiProductFlags(sku));
    } catch (error) {
      next(error);
    }
  });

  app.get('/supplier-responses', async (_req, res, next) => {
    try {
      const rows = await SupplierResponseNotification.findAll({
        where: { deliveredAt: null, availableAt: { [Op.lte]: new Date() } },
        order: [['availableAt', 'ASC'], ['id', 'ASC']],
        limit: 10,
      });
      res.json({
        notifications: rows.map(({ id, payload }) => ({
          id,
          ...payload,
          orderUrl: new URL(`/orders/${payload.orderId}`, frontend).href,
        })),
      });
    } catch (error) {
      next(error);
    }
  });

  app.post('/supplier-responses/:id/result', async (req, res, next) => {
    const { id } = req.params;
    const { retryAfterSeconds } = req.body || {};
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)
      || !req.is('application/json') || !req.body || Array.isArray(req.body)
      || (retryAfterSeconds !== undefined && (!Number.isInteger(retryAfterSeconds)
        || retryAfterSeconds < 10 || retryAfterSeconds > 3600))) {
      return res.sendStatus(400);
    }

    try {
      const changes = retryAfterSeconds === undefined
        ? { deliveredAt: new Date() }
        : { availableAt: new Date(Date.now() + retryAfterSeconds * 1000) };
      await SupplierResponseNotification.update(changes, { where: { id, deliveredAt: null } });
      res.sendStatus(204);
    } catch (error) {
      next(error);
    }
  });

  app.use((error, _req, res, _next) => {
    if (!error.status || error.status >= 500) console.error('KaspiBot notification API:', error.message);
    res.sendStatus(error.status || 500);
  });

  return new Promise((resolve, reject) => {
    const server = app.listen(port, '127.0.0.1', () => resolve(server));
    server.once('error', reject);
  });
}

module.exports = { startNotificationApi };
