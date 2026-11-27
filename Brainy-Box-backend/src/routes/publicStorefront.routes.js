import { Router } from 'express';
import {
  getStorefrontInfo,
  listStorefrontProducts,
  getStorefrontProductBySlug,
  getStorefrontFacets,
  getStorefrontTopSelling,
  getStorefrontShowcase,
  notifyStorefrontRestock,
  listStorefrontCategories,
  getStorefrontCategoryBySlug,
  searchStorefront,
  suggestStorefront,
  getStorefrontSitemap,
  getStorefrontProductReviews,
  postStorefrontProductReview,
  getStorefrontProductVideoReviews,
  postStorefrontProductVideoReview,
  viewStorefrontProduct,
  reactStorefrontProduct,
  getStorefrontProductStats,
  impressStorefrontProducts,
  getStorefrontOrderByToken,
  getStorefrontOrdersByTokens,
  syncStorefrontCart,
  listStorefrontBlogPosts,
  listStorefrontBlogCategories,
  getStorefrontBlogPostBySlug,
  postStorefrontBlogComment,
  viewStorefrontBlogPost,
  impressStorefrontBlogPosts,
  reactStorefrontBlogPost,
  postStorefrontContactMessage,
  getStorefrontPolicy,
  listStorefrontPolicies,
  getStorefrontAgePackages,
  listStorefrontAgeParents,
  getStorefrontPageContent,
} from '../controllers/publicStorefront.controller.js';
import { captureLead, getCustomerSession } from '../controllers/leadCapture.controller.js';

// Storefront read API. Mounted under /api/public/storefront/* BEFORE
// `requireAuth` so unauthenticated visitors (i.e. customers browsing
// the Next.js storefront on acme.brainybox.com) can hit it.
//
// Tenant is resolved from `req.hostCompany` (set by `resolveTenantFromHost`).
// Endpoints refuse to serve anything when `storefrontEnabled` is false on
// the active company.

const router = Router();

router.get('/info', getStorefrontInfo);
router.get('/products', listStorefrontProducts);
// Batch product-card impressions — literal path BEFORE /products/:slug.
router.post('/products/impressions', impressStorefrontProducts);
router.get('/products/:slug', getStorefrontProductBySlug);
router.get('/products/:slug/reviews', getStorefrontProductReviews);
router.post('/products/:slug/reviews', postStorefrontProductReview);
router.get('/products/:slug/video-reviews', getStorefrontProductVideoReviews);
router.post('/products/:slug/video-reviews', postStorefrontProductVideoReview);
router.post('/products/:slug/notify-restock', notifyStorefrontRestock);
router.get('/products/:slug/stats', getStorefrontProductStats);
// Customer "My Account" order lookup — keyed by the checkout token(s).
router.post('/orders', getStorefrontOrdersByTokens);
router.post('/cart/sync', syncStorefrontCart);
router.post('/lead-capture', captureLead);
router.get('/session/me', getCustomerSession);
router.get('/order/:token', getStorefrontOrderByToken);
router.post('/products/:slug/view', viewStorefrontProduct);
router.post('/products/:slug/react', reactStorefrontProduct);
router.get('/facets', getStorefrontFacets);
router.get('/top-selling', getStorefrontTopSelling);
router.get('/showcase', getStorefrontShowcase);
router.get('/blog', listStorefrontBlogPosts);
router.get('/blog/categories', listStorefrontBlogCategories);
router.post('/blog/impressions', impressStorefrontBlogPosts);
router.get('/blog/:slug', getStorefrontBlogPostBySlug);
router.post('/blog/:slug/comments', postStorefrontBlogComment);
router.post('/blog/:slug/view', viewStorefrontBlogPost);
router.post('/blog/:slug/react', reactStorefrontBlogPost);
router.post('/contact', postStorefrontContactMessage);
router.get('/policies', listStorefrontPolicies);
router.get('/policies/:slug', getStorefrontPolicy);
router.get('/shop-by-age', listStorefrontAgeParents);
router.get('/shop-by-age/:year', getStorefrontAgePackages);
router.get('/pages/:slug', getStorefrontPageContent);
router.get('/categories', listStorefrontCategories);
router.get('/categories/:slug', getStorefrontCategoryBySlug);
// Literal path BEFORE /search's own handler isn't required (different
// path), but keep suggest registered close to search for discoverability.
router.get('/search/suggest', suggestStorefront);
router.get('/search', searchStorefront);
router.get('/sitemap', getStorefrontSitemap);

export default router;
