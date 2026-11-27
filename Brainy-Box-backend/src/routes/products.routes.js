import { Router } from 'express';
import multer from 'multer';
import {
  listProducts,
  getProduct,
  patchProduct,
  postProduct,
  removeProduct,
  postMedia,
  postMediaFromUrl,
  postVideo,
  deleteProductMedia,
  getProductEngagementStats,
  setProductFakeSettings,
  listCategories,
  postCategory,
  patchCategory,
  removeCategory,
  listAttributes,
  listTags,
  postTag,
} from '../controllers/products.controller.js';
import {
  listProductReviews,
  addProductReview,
  updateProductReview,
  deleteProductReview,
} from '../controllers/productReviews.controller.js';
import {
  getProductSeo,
  upsertProductSeo,
  deleteProductSeo,
  listProductSeo,
  suggestProductSeo,
} from '../controllers/productSeo.controller.js';
import { rebindTenant } from '../middleware/requireAuth.js';

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB
});
// Product videos are much larger than images — allow up to 50 MB.
const uploadVideo = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 }, // 50 MB
});

router.get('/', listProducts);
router.post('/', postProduct);
router.post('/media', upload.single('file'), rebindTenant, postMedia);
// Import an image from a Google Drive / public URL (server fetches bytes).
router.post('/media/from-url', rebindTenant, postMediaFromUrl);
// Upload a product video (mp4/webm/mov). Stored in the media library like
// images; the URL is saved on the product's meta_data as _bb_product_video.
router.post('/media/video', uploadVideo.single('file'), rebindTenant, postVideo);
// Delete a product image/video we stored on our own server (no-op for a
// WordPress media URL). Called when a video is removed or replaced.
router.delete('/media', deleteProductMedia);
router.get('/categories', listCategories);
router.post('/categories', postCategory);
// Rename / re-parent (sub-categories) / delete.
router.patch('/categories/:id', patchCategory);
router.delete('/categories/:id', removeCategory);
router.get('/attributes', listAttributes);
router.get('/tags', listTags);
router.post('/tags', postTag);
// Per-product SEO overrides. /seo (list + lookup by slug)
// /seo/:wooProductId for write + delete. Defined BEFORE /:id so the
// router doesn't treat "seo" as a numeric WC product id.
router.get('/seo', getProductSeo);
router.get('/seo/all', listProductSeo);
router.post('/seo/:wooProductId/suggest', suggestProductSeo);
router.put('/seo/:wooProductId', upsertProductSeo);
router.delete('/seo/:wooProductId', deleteProductSeo);
// Storefront engagement stats (views + reactions) for the product drawer.
router.get('/:id/engagement', getProductEngagementStats);
router.put('/:id/engagement/fake', setProductFakeSettings);
// Product review management (list / add / edit / delete).
router.get('/:id/reviews', listProductReviews);
router.post('/:id/reviews', addProductReview);
router.put('/:id/reviews/:reviewId', updateProductReview);
router.delete('/:id/reviews/:reviewId', deleteProductReview);
router.get('/:id', getProduct);
router.put('/:id', patchProduct);
router.delete('/:id', removeProduct);

export default router;
