const { portalError } = require('./supplierPortalService');

function buildPriceRequestItems(products) {
  return products.map(({ id, name, article, image }) => ({ productId: id, name, article, image }));
}

function normalizePriceRequestResponse(items, submitted, photos = new Map()) {
  if (!Array.isArray(submitted) || submitted.length === 0 || submitted.length > items.length) {
    throw portalError(400, 'Ответьте хотя бы на одну позицию из запроса');
  }

  const requestedIds = new Set(items.map(({ productId }) => productId));
  const alternatives = new Set(submitted.filter((row) => row?.kind === 'replacement').map(({ productId }) => productId));
  for (const productId of photos.keys()) {
    if (!alternatives.has(productId)) throw portalError(400, 'Фото можно приложить к предлагаемому аналогу');
  }
  const seen = new Set();
  return submitted.map((row) => {
    const { productId, kind, price } = row || {};
    if (!requestedIds.has(productId) || seen.has(productId)) {
      throw portalError(400, 'Ответ содержит лишние или повторные позиции');
    }
    seen.add(productId);
    if (kind === 'unavailable') return { productId, kind, price: null, description: '' };
    if (kind !== 'price' && kind !== 'replacement') throw portalError(400, 'Укажите тип предложения');
    if (!['number', 'string'].includes(typeof price) || !/^\d+(?:\.\d{1,2})?$/.test(String(price))
      || Number(price) <= 0 || Number(price) > 99999999.99) {
      throw portalError(400, 'Укажите цену больше нуля с точностью до двух знаков');
    }

    const description = kind === 'replacement' && typeof row.description === 'string' ? row.description.trim() : '';
    if (kind === 'replacement' && (!description || description.length > 1000)) {
      throw portalError(400, 'Опишите аналог. Максимум 1000 символов');
    }
    const photo = photos.get(productId);
    return { productId, kind, price: Number(price).toFixed(2), description,
      ...(photo && { replacementPhoto: photo }) };
  });
}

function planPriceRequestApproval(response, selected) {
  if (!Array.isArray(selected) || selected.length === 0 || selected.length > response.length) {
    throw portalError(400, 'Выберите хотя бы одно предложение с ценой');
  }

  const offered = new Map(response.map((row) => [row.productId, row]));
  const approvedRequests = new Set();
  const approvedProducts = new Set();
  return selected.map((selection) => {
    const { productId: requestedProductId, replacementProductId } = selection || {};
    const row = offered.get(requestedProductId);
    if (!row?.price || approvedRequests.has(requestedProductId)) {
      throw portalError(400, 'Позиция без цены или уже выбрана');
    }

    let productId = requestedProductId;
    if (row.kind === 'replacement') {
      if (!Number.isInteger(replacementProductId) || replacementProductId < 1
        || replacementProductId > 2147483647 || replacementProductId === requestedProductId) {
        throw portalError(400, 'Выберите карточку предложенного аналога');
      }
      productId = replacementProductId;
    }
    if (approvedProducts.has(productId)) {
      throw portalError(400, 'Для одной карточки можно утвердить одну цену');
    }
    approvedRequests.add(requestedProductId);
    approvedProducts.add(productId);
    return { requestedProductId, productId, price: row.price };
  });
}

module.exports = { buildPriceRequestItems, normalizePriceRequestResponse, planPriceRequestApproval };
