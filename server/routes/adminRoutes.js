import express from 'express'
import {
  getDashboardStats,
  getAllOrders,
  getAllProducts,
  createProduct,
  updateProduct,
  deleteProduct,
  getAllUsers,
  uploadImage,
  bulkUpdateStock
} from '../controllers/adminController.js'
import { getAdminCategories, createCategory, updateCategory, deleteCategory, reorderCategories, assignCategory } from '../controllers/categoryController.js'
import { createCategorySchema, updateCategorySchema, reorderCategoriesSchema, assignCategorySchema } from '../validators/categoryValidators.js'
import { getSalesReport, exportOrdersCsv, exportShopSalesCsv } from '../controllers/reportController.js'
import { updateOrderStatus, bulkUpdateOrderStatus, cancelOrderHandler, markRefundedHandler } from '../controllers/orderController.js'
import { getOverview } from '../controllers/adminOverviewController.js'
import { getCustomers, getCustomerDetail, postCustomerNote, removeCustomerNote } from '../controllers/customerController.js'
import { getBookingOptions, getBookings, postBooking, putBooking, removeBooking } from '../controllers/bookingController.js'
import { customerNoteSchema } from '../validators/customerValidators.js'
import { createBookingSchema, updateBookingSchema } from '../validators/bookingValidators.js'
import {
  listVouchers,
  createVoucher,
  updateVoucher,
  deleteVoucher
} from '../controllers/voucherController.js'
import { createVoucherSchema, updateVoucherSchema } from '../validators/voucherValidators.js'
import protect from '../middleware/authMiddleware.js'
import { portal, can } from '../middleware/portalMiddleware.js'
import { listStaff, addStaff, resendInvite, removeStaff } from '../controllers/staffController.js'
import { addStaffSchema } from '../validators/staffValidators.js'
import { postMovement, getMovements, getStockSummary } from '../controllers/stockController.js'
import { stockMovementSchema } from '../validators/stockValidators.js'
import { getSaleOptions, postSale, getSales, getSalesSummary, getSale, postVoidSale, getTillCustomers, postTillCustomer } from '../controllers/storeSaleController.js'
import { createSaleSchema, voidSaleSchema, tillCustomerSchema } from '../validators/storeSaleValidators.js'
import { lookupProduct, setProductBarcode } from '../controllers/barcodeController.js'
import { listSuppliers, postSupplier, putSupplier, postPurchase, listPurchases, getCosting, putCosting, getReorder, getProfit } from '../controllers/costingController.js'
import { supplierSchema, updateSupplierSchema, purchaseSchema, costingSchema } from '../validators/costingValidators.js'
import { getCurrent, listStockTakes, getStockTake, postStockTake, postScan, putLine, deleteLine, postComplete, postCancel } from '../controllers/stockTakeController.js'
import { startStockTakeSchema, scanSchema, completeStockTakeSchema, setCountSchema, addCountSchema } from '../validators/stockTakeValidators.js'
import activityLog from '../middleware/activityLog.js'
import { getActivity } from '../controllers/activityController.js'
import validate from '../middleware/validate.js'
import {
  createProductSchema,
  updateProductSchema,
  uploadImageSchema,
  bulkStockSchema,
} from '../validators/adminValidators.js'
import { updateOrderStatusSchema, cancelOrderSchema, markRefundedSchema, bulkOrderStatusSchema } from '../validators/orderValidators.js'

const router = express.Router()

// A count line: { counted } (exact) or { by } (+1 / −1 taps).
const validateCountBody = (req, res, next) =>
  validate(typeof req.body?.by === 'number' ? addCountSchema : setCountSchema)(req, res, next)

// The admin portal: the owner and staff (8-hour sessions). Each route names
// the permission it needs (config/permissions.js); the owner has them all.
router.use(protect, portal)
// Every successful change below is recorded in the activity log.
router.use(activityLog)

// Cancelling through the status route needs the cancel permission too.
const cancelNeedsPermission = (req, res, next) =>
  req.body?.status === 'cancelled' ? can('orders.cancel')(req, res, next) : next()

router.get('/activity', can('activity.view'), getActivity)

// Staff (owner only)
router.get('/staff', can('staff.manage'), listStaff)
router.post('/staff', can('staff.manage'), validate(addStaffSchema), addStaff)
router.post('/staff/:id/resend-invite', can('staff.manage'), resendInvite)
router.delete('/staff/:id', can('staff.manage'), removeStaff)

router.get('/stats', can('reports'), getDashboardStats)
router.get('/overview', can('reports'), getOverview)
router.get('/reports/sales', can('reports'), getSalesReport)
router.get('/reports/shop-sales/export', can('reports'), exportShopSalesCsv)
router.get('/orders', can('orders.view'), getAllOrders)
router.get('/orders/export', can('customers.export'), exportOrdersCsv)
// Must come before /orders/:id so "status" isn't read as an order id.
router.put('/orders/status', can('orders.fulfil'), validate(bulkOrderStatusSchema), bulkUpdateOrderStatus)
router.put('/orders/:id/cancel', can('orders.cancel'), validate(cancelOrderSchema), cancelOrderHandler)
router.put('/orders/:id/refund', can('orders.cancel'), validate(markRefundedSchema), markRefundedHandler)
router.put('/orders/:id', can('orders.fulfil'), cancelNeedsPermission, validate(updateOrderStatusSchema), updateOrderStatus)
// Categories: staff see them (product names and filters), only the owner changes them.
// /reorder and /assign come before /:id.
router.get('/categories', can('products.view'), getAdminCategories)
router.post('/categories', can('products.edit'), validate(createCategorySchema), createCategory)
router.post('/categories/reorder', can('products.edit'), validate(reorderCategoriesSchema), reorderCategories)
router.post('/categories/assign', can('products.edit'), validate(assignCategorySchema), assignCategory)
router.put('/categories/:id', can('products.edit'), validate(updateCategorySchema), updateCategory)
router.delete('/categories/:id', can('products.edit'), deleteCategory)
router.get('/products', can('products.view'), getAllProducts)
router.post('/products', can('products.edit'), validate(createProductSchema), createProduct)
router.post('/upload', can('products.edit'), validate(uploadImageSchema), uploadImage)
// Must come before /products/:id so "stock" isn't read as a product id.
router.put('/products/stock', can('stock.count'), validate(bulkStockSchema), bulkUpdateStock)
// In-store till. Staff see only their own sales from today; /options and
// /summary before /:id.
router.get('/sales/options', can('store.sell'), getSaleOptions)
router.get('/sales/summary', can('store.sell'), getSalesSummary)
router.get('/sales/customers', can('store.sell'), getTillCustomers)
router.post('/sales/customers', can('store.sell'), validate(tillCustomerSchema), postTillCustomer)
router.get('/sales', can('store.sell'), getSales)
router.post('/sales', can('store.sell'), validate(createSaleSchema), postSale)
router.get('/sales/:id', can('store.sell'), getSale)
router.post('/sales/:id/void', can('store.void'), validate(voidSaleSchema), postVoidSale)

// Stock take: staff count, the owner approves. /current before /:id.
router.get('/stocktakes/current', can('stock.count'), getCurrent)
router.get('/stocktakes', can('stock.count'), listStockTakes)
router.post('/stocktakes', can('stock.count'), validate(startStockTakeSchema), postStockTake)
router.get('/stocktakes/:id', can('stock.count'), getStockTake)
router.post('/stocktakes/:id/scan', can('stock.count'), validate(scanSchema), postScan)
router.put('/stocktakes/:id/lines/:productId', can('stock.count'), validateCountBody, putLine)
router.delete('/stocktakes/:id/lines/:productId', can('stock.count'), deleteLine)
router.post('/stocktakes/:id/complete', can('stocktake.approve'), validate(completeStockTakeSchema), postComplete)
router.post('/stocktakes/:id/cancel', can('stocktake.approve'), postCancel)

// Suppliers, deliveries with costs, cost prices, reorder list, profit (owner).
router.get('/suppliers', can('costs'), listSuppliers)
router.post('/suppliers', can('costs'), validate(supplierSchema), postSupplier)
router.put('/suppliers/:id', can('costs'), validate(updateSupplierSchema), putSupplier)
router.get('/purchases', can('costs'), listPurchases)
router.post('/purchases', can('costs'), validate(purchaseSchema), postPurchase)
router.get('/costing/products', can('costs'), getCosting)
router.put('/costing/products/:id', can('costs'), validate(costingSchema), putCosting)
router.get('/costing/reorder', can('costs'), getReorder)
router.get('/reports/profit', can('costs'), getProfit)

// Stock history: deliveries, returns, write-offs; every change is listed.
router.get('/stock/movements', can('stock.count'), getMovements)
router.post('/stock/movements', can('stock.count'), validate(stockMovementSchema), postMovement)
router.get('/stock/summary', can('stock.count'), getStockSummary)
// Barcodes: find a product by a scanned code; set a manufacturer barcode.
router.get('/products/lookup', can('products.view'), lookupProduct)
router.put('/products/:id/barcode', can('products.edit'), setProductBarcode)
router.put('/products/:id', can('products.edit'), validate(updateProductSchema), updateProduct)
router.delete('/products/:id', can('products.edit'), deleteProduct)
router.get('/users', can('customers.export'), getAllUsers)
// Customers (redesign stage 2)
router.get('/customers', can('customers.view'), getCustomers)
router.get('/customers/:id', can('customers.view'), getCustomerDetail)
router.post('/customers/:id/notes', can('customers.notes'), validate(customerNoteSchema), postCustomerNote)
router.delete('/customers/:id/notes/:noteId', can('customers.export'), removeCustomerNote)
// Bookings calendar (redesign stage 3). /options before /:id.
router.get('/bookings/options', can('bookings'), getBookingOptions)
router.get('/bookings', can('bookings'), getBookings)
router.post('/bookings', can('bookings'), validate(createBookingSchema), postBooking)
router.put('/bookings/:id', can('bookings'), validate(updateBookingSchema), putBooking)
router.delete('/bookings/:id', can('bookings'), removeBooking)
router.get('/vouchers', can('vouchers'), listVouchers)
router.post('/vouchers', can('vouchers'), validate(createVoucherSchema), createVoucher)
router.put('/vouchers/:id', can('vouchers'), validate(updateVoucherSchema), updateVoucher)
router.delete('/vouchers/:id', can('vouchers'), deleteVoucher)

export default router
