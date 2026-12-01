import User from '../models/User.js'
import Product from '../models/Product.js'
import Order from '../models/Order.js'
import logger from '../utils/logger.js'
import {
  storeProductImage,
  ImageStorageNotConfiguredError,
} from '../services/imageStorage.js'
import { sendServerError } from '../utils/httpErrors.js'
import { LOW_STOCK_THRESHOLD } from '../config/inventory.js'
import { ALLOWED_UPLOAD_MIME_TYPES } from '../validators/adminValidators.js'
import { naira, fieldChanges, describeProductChanges } from '../utils/activityText.js'
import { setStockCount, recordInitialStock, StockError } from '../services/stock.js'
import { assignSku } from '../services/barcodes.js'
import { checkProductCategory } from '../services/categories.js'
import { applyVariants, checkVariantList, VariantError } from '../services/variants.js'
import { shownEmail } from '../utils/customerContact.js'

const MIME_TO_EXTENSION = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
}

// @desc   Get dashboard stats
// @route  GET /api/admin/stats
export const getDashboardStats = async (req, res) => {
  try {
    const totalProducts = await Product.countDocuments()
    const totalOrders = await Order.countDocuments()
    const totalUsers = await User.countDocuments()

    // Cancelled paid orders are refunded, so they aren't revenue.
    const revenueData = await Order.aggregate([
      { $match: { isPaid: true, status: { $ne: 'cancelled' } } },
      { $group: { _id: null, total: { $sum: '$totalPrice' } } }
    ])

    const totalRevenue = revenueData[0]?.total || 0

    const recentOrders = await Order.find()
      .populate('user', 'name email')
      .sort({ createdAt: -1 })
      .limit(5)

    // Low stock: 1..LOW_STOCK_THRESHOLD units. Out of stock: 0 or no count.
    const [lowStock, outOfStockCount] = await Promise.all([
      Product.find({ stock: { $gt: 0, $lte: LOW_STOCK_THRESHOLD } })
        .select('name stock category')
        .sort({ stock: 1, name: 1 })
        .lean(),
      Product.countDocuments({ $or: [{ stock: { $lte: 0 } }, { stock: null }] }),
    ])

    res.json({
      totalProducts,
      totalOrders,
      totalUsers,
      totalRevenue,
      recentOrders,
      lowStockThreshold: LOW_STOCK_THRESHOLD,
      lowStock,
      outOfStockCount,
    })
  } catch (error) {
    return sendServerError(res, error, "adminController error");
  }
}

// @desc   Get all orders
// @route  GET /api/admin/orders
export const getAllOrders = async (req, res) => {
  try {
    const orders = await Order.find()
      .populate('user', 'name email')
      .sort({ createdAt: -1 })
    res.json(orders)
  } catch (error) {
    return sendServerError(res, error, "adminController error");
  }
}

// @desc   Get all products (admin)
// @route  GET /api/admin/products
export const getAllProducts = async (req, res) => {
  try {
    const products = await Product.find().sort({ createdAt: -1 })
    res.json(products)
  } catch (error) {
    return sendServerError(res, error, "adminController error");
  }
}

// @desc   Create product
// @route  POST /api/admin/products
export const createProduct = async (req, res) => {
  try {
    const {
      name, description, price, image, secondaryImage, images,
      category, subcategory, brand, stock,
      tags, isFeatured, variants
    } = req.body

    const categoryErrors = await checkProductCategory({ category, subcategory })
    if (categoryErrors) return res.status(400).json({ message: 'Validation failed', errors: categoryErrors })
    // Colours are checked before anything is saved, so a refused list never
    // leaves a half-made product behind.
    if (variants?.length) checkVariantList(variants)

    const product = await Product.create({
      name,
      description,
      price,
      image,
      secondaryImage,
      images: images || [],
      category,
      subcategory: subcategory || null,
      brand,
      stock,
      tags: tags || [],
      isFeatured: isFeatured || false,
      suitableFor: {}
    })
    await recordInitialStock(product, req.user)
    // Its shop code (GF-000123), which is also its barcode until a
    // manufacturer barcode is set.
    const coded = await assignSku(product._id)
    // Colours after the code, so theirs follow it (GF-000012-1, -2…). Any
    // starting stock goes to the first colour.
    const withColours = variants?.length ? await applyVariants(product._id, variants, req.user) : null

    res.locals.activity = {
      targetId: String(product._id),
      summary: `Added "${product.name}" (${coded?.sku}) at ${naira(product.price)}, stock ${product.stock}${withColours ? `, colours: ${withColours.variants.map((v) => v.name).join(", ")}` : ""}`,
      changes: { name: product.name, price: product.price, stock: product.stock, category: product.category, subcategory: product.subcategory, sku: coded?.sku, ...(withColours ? { colours: withColours.variants.map((v) => v.name) } : {}) },
    }
    res.status(201).json(withColours ? withColours.toObject() : { ...product.toObject(), sku: coded?.sku, barcode: coded?.barcode })
  } catch (error) {
    if (error instanceof VariantError) return res.status(error.status).json({ message: error.message })
    return sendServerError(res, error, "adminController error");
  }
}

// @desc   Update product
// @route  PUT /api/admin/products/:id
export const updateProduct = async (req, res) => {
  try {
    const product = await Product.findById(req.params.id)
    if (!product) {
      return res.status(404).json({ message: 'Product not found' })
    }
    const before = product.toObject()

    const {
      name, description, price, image, secondaryImage, images,
      category, subcategory, brand, stock,
      tags, isFeatured, variants
    } = req.body

    // Moving to another department drops a category that belonged to the old one.
    const nextCategory = category || product.category
    const nextSub = subcategory !== undefined
      ? subcategory
      : (nextCategory !== product.category ? null : product.subcategory)
    if (category !== undefined || subcategory !== undefined) {
      const categoryErrors = await checkProductCategory({ category: nextCategory, subcategory: nextSub })
      if (categoryErrors) return res.status(400).json({ message: 'Validation failed', errors: categoryErrors })
    }

    product.name = name || product.name
    product.description = description || product.description
    product.price = price ?? product.price
product.image = image ?? product.image
    product.secondaryImage = secondaryImage ?? product.secondaryImage
    if (images !== undefined) product.images = images
    product.category = nextCategory
    product.subcategory = nextSub || null
    product.brand = brand || product.brand
    // Stock isn't saved here: it changes through the stock service below so
    // the change is recorded in the stock history.
    product.tags = tags || product.tags
    product.isFeatured = isFeatured ?? product.isFeatured

    // Before/after for the activity log, read before saving.
    const changes = fieldChanges(before, product, ['name', 'price', 'category', 'subcategory', 'brand', 'isFeatured', 'image', 'secondaryImage', 'description'])
    const photosBefore = before.images || []
    if (images !== undefined && JSON.stringify(photosBefore) !== JSON.stringify(images)) {
      changes.morePhotos = { from: `${photosBefore.length} photo(s)`, to: `${images.length} photo(s)` }
    }

    let updatedProduct = await product.save()
    if (variants !== undefined) {
      const beforeNames = (before.variants || []).map((v) => v.name)
      updatedProduct = await applyVariants(product._id, variants, req.user)
      const afterNames = updatedProduct.variants.map((v) => v.name)
      if (beforeNames.join("|") !== afterNames.join("|")) changes.colours = { from: beforeNames.join(", ") || "none", to: afterNames.join(", ") || "none" }
    }
    // A product with colours keeps its stock per colour (Inventory); its
    // total here isn't editable.
    const hasColours = (updatedProduct.variants || []).length > 0
    if (!hasColours && stock !== undefined && stock !== null && Number(stock) !== (Number(before.stock) || 0)) {
      const result = await setStockCount({ productId: product._id, count: Number(stock), reason: 'count', note: 'Edited on the product', actor: req.user })
      changes.stock = { from: Number(before.stock) || 0, to: Number(stock) }
      updatedProduct = await Product.findById(product._id)
      if (!result) return res.status(404).json({ message: 'Product not found' })
    }
    res.locals.activity = { changes, summary: describeProductChanges(updatedProduct.name, changes) }
    res.json(updatedProduct)
  } catch (error) {
    if (error instanceof StockError || error instanceof VariantError) return res.status(error.status).json({ message: error.message })
    return sendServerError(res, error, "adminController error");
  }
}

// @desc   Set stock counts for many products at once (Inventory tab: inline
//         edits and CSV uploads)
// @route  PUT /api/admin/products/stock
export const bulkUpdateStock = async (req, res) => {
  try {
    const { updates } = req.body

    // Each count goes through the stock service, so every change is in the
    // stock history ("count") with who entered it.
    const changed = []
    const notFound = [] // e.g. a stale CSV row
    let updated = 0
    for (const { id, variantId, stock } of updates) {
      const result = await setStockCount({ productId: id, variantId, count: stock, reason: 'count', actor: req.user })
      if (!result) { notFound.push(id); continue }
      updated++
      const name = result.variant ? `${result.product.name} (${result.variant.name})` : result.product.name
      if (!result.unchanged) changed.push({ product: id, ...(variantId ? { variant: variantId } : {}), name, from: result.before, to: stock })
    }
    res.locals.activity = {
      targetId: changed.length === 1 ? changed[0].product : undefined,
      summary: changed.length === 1
        ? `Stock of "${changed[0].name}" ${changed[0].from} → ${changed[0].to}`
        : `Stock counts changed for ${changed.length} product(s)`,
      changes: { stock: changed },
    }
    res.json({ updated, notFound })
  } catch (error) {
    if (error instanceof StockError) return res.status(error.status).json({ message: error.message })
    return sendServerError(res, error, "adminController error");
  }
}

// @desc   Delete product
// @route  DELETE /api/admin/products/:id
export const deleteProduct = async (req, res) => {
  try {
    const product = await Product.findById(req.params.id)
    if (!product) {
      return res.status(404).json({ message: 'Product not found' })
    }
    await product.deleteOne()
    res.locals.activity = {
      summary: `Deleted "${product.name}" (${naira(product.price)}, stock ${product.stock ?? 0})`,
      changes: { name: product.name, price: product.price, stock: product.stock },
    }
    res.json({ message: 'Product deleted successfully' })
  } catch (error) {
    return sendServerError(res, error, "adminController error");
  }
}

// @desc   Get all users
// @route  GET /api/admin/users
export const getAllUsers = async (req, res) => {
  try {
    // Never send password or login-code hashes to the browser.
    const users = await User.find().select('-password -otpCodeHash -otpExpiresAt -otpAttempts -inviteTokenHash -inviteExpiresAt')
      .sort({ createdAt: -1 })
      .lean()
    // Walk-in customers with no email have a stand-in address: don't show it.
    res.json(users.map((u) => ({ ...u, email: shownEmail(u.email) })))
  } catch (error) {
    return sendServerError(res, error, "adminController error");
  }
}

// @desc   Upload product image
// @route  POST /api/admin/upload
export const uploadImage = async (req, res) => {
  try {
    const { imageBase64, mimeType } = req.body

    // mimeType is already restricted to ALLOWED_UPLOAD_MIME_TYPES by
    // uploadImageSchema, so this lookup can't produce an attacker-chosen
    // extension (e.g. .svg, which could embed a script and serve as
    // stored XSS when the uploaded file's URL is opened directly).
    const extension = MIME_TO_EXTENSION[mimeType]
    if (!extension) {
      return res.status(400).json({ message: 'Unsupported image type' })
    }

    // Cloudinary in production (Render's disk is wiped on every deploy);
    // local disk only in development. See services/imageStorage.js.
    const { url, storage } = await storeProductImage({
      imageBase64,
      mimeType,
      extension,
      req,
    })

    logger.info({ url, storage }, 'Image uploaded')

    res.status(201).json({ success: true, url })
  } catch (error) {
    if (error instanceof ImageStorageNotConfiguredError) {
      logger.error('Image upload refused: Cloudinary is not configured')
      return res.status(503).json({ message: error.message })
    }
    logger.error({ err: error }, 'uploadImage error')
    res.status(500).json({ message: 'Image upload failed. Please try again.' })
  }
}