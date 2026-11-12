const router = require('express').Router();
const supplierPortalAuth = require('../middleware/supplierPortalAuth');
const controller = require('../controllers/supplierPortalController');

router.post('/auth/login', controller.login);
router.post('/auth/link', controller.loginWithLink);
router.use(supplierPortalAuth);
router.get('/me', controller.me);
router.get('/orders', controller.listOrders);
router.get('/orders/:orderId', controller.orderDetails);
router.post('/orders/:orderId/responses', controller.submitResponse);
module.exports = router;
