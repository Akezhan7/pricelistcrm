const assert = require('node:assert/strict');
const {
  buildPriceRequestItems,
  normalizePriceRequestResponse,
  planPriceRequestApproval,
} = require('../services/supplierPriceRequestRules');

const products = Array.from({ length: 20 }, (_, index) => ({
  id: index + 1,
  name: `Товар ${index + 1}`,
  article: `SKU-${index + 1}`,
  image: null,
  costPrice: '19.00',
  sellingPrice: '31.00',
  currentStock: 10,
}));
const items = buildPriceRequestItems(products);
assert.equal(items.length, 20);
assert.deepEqual(items[0], { productId: 1, name: 'Товар 1', article: 'SKU-1', image: null });

const submitted = Array.from({ length: 18 }, (_, index) => ({
  productId: index + 1, kind: 'price', price: '21.5',
}));
const response = normalizePriceRequestResponse(items, submitted);
assert.equal(response.length, 18);
assert.equal(response[0].price, '21.50');
const approved = planPriceRequestApproval(response, submitted.map(({ productId }) => ({ productId })));
assert.deepEqual(approved.map(({ productId }) => productId), Array.from({ length: 18 }, (_, index) => index + 1));
assert.throws(() => planPriceRequestApproval(response, [{ productId: 19 }]), { statusCode: 400 });
assert.throws(() => normalizePriceRequestResponse(items, [...submitted, submitted[0]]), { statusCode: 400 });
assert.throws(() => normalizePriceRequestResponse(items, [{ productId: 21, kind: 'price', price: '10' }]), { statusCode: 400 });
assert.throws(() => normalizePriceRequestResponse(items, [{ productId: 1, kind: 'price', price: '0' }]), { statusCode: 400 });

const alternativeResponse = normalizePriceRequestResponse(items, [
  { productId: 1, kind: 'replacement', price: '25.90', description: '  Хомут 4×350  ' },
  { productId: 2, kind: 'unavailable' },
  { productId: 3, kind: 'price', price: '10.00' },
]);
assert.equal(alternativeResponse[0].description, 'Хомут 4×350');
assert.deepEqual(planPriceRequestApproval(alternativeResponse, [{ productId: 1, replacementProductId: 3 }]), [
  { requestedProductId: 1, productId: 3, price: '25.90' },
]);
assert.throws(() => planPriceRequestApproval(alternativeResponse, [{ productId: 1 }]), { statusCode: 400 });
assert.throws(() => planPriceRequestApproval(alternativeResponse, [{ productId: 1, replacementProductId: 1 }]), { statusCode: 400 });
assert.throws(() => planPriceRequestApproval(alternativeResponse, [{ productId: 2 }]), { statusCode: 400 });
assert.throws(() => planPriceRequestApproval(alternativeResponse, [{ productId: 1, replacementProductId: 3 }, { productId: 3 }]), { statusCode: 400 });

console.log('Supplier price request rules passed');
