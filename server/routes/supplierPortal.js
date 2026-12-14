const router = require('express').Router();
const supplierPortalAuth = require('../middleware/supplierPortalAuth');
const { uploadSupplierResponsePhotos } = require('../middleware/supplierResponsePhotos');
const controller = require('../controllers/supplierPortalController');
const priceRequests = require('../controllers/supplierPriceRequestsController');

router.post('/auth/login', controller.login);
router.post('/auth/link', controller.loginWithLink);
router.use(supplierPortalAuth);
router.get('/me', controller.me);
router.get('/price-requests', priceRequests.listForSupplier);
router.get('/price-requests/:requestId', priceRequests.detailForSupplier);
router.post('/price-requests/:requestId/response', uploadSupplierResponsePhotos, priceRequests.respond);
router.get('/orders', controller.listOrders);
router.get('/orders/:orderId', controller.orderDetails);
router.post('/orders/:orderId/responses', uploadSupplierResponsePhotos, controller.submitResponse);
module.exports = router;
