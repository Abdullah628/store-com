import axios from 'axios';

export const TOKEN_KEY = 'brainybox-token';

// ── Multi-tenant URL helpers ────────────────────────────────────
// When VITE_TENANT_BASE_DOMAIN is set in the build, the frontend
// behaves like a tenant-aware app:
//   · Any subdomain of that base counts as a tenant slug.
//   · The API base is rewritten to the same subdomain (acme.→ acme-api.)
//     so requests carry the right Host header for the backend's
//     host-based tenancy resolution.
//   · The apex domain renders the master picker.
//
// Reserved slugs (`www`, `admin`, etc.) are NOT treated as tenants —
// they fall through to apex behaviour. The list mirrors the backend's
// default. Override via VITE_RESERVED_SLUGS if you need to.
const RESERVED = new Set(
  (import.meta.env.VITE_RESERVED_SLUGS || 'www,admin,api,app,assets,static,cdn,help,docs,status,mail,ftp')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
);

const BASE_DOMAIN = (import.meta.env.VITE_TENANT_BASE_DOMAIN || '')
  .toLowerCase()
  .trim();

export function getTenantSlugFromHostname(hostname = '') {
  if (!BASE_DOMAIN) return null;
  const host = hostname.toLowerCase().split(':')[0];
  if (!host) return null;
  if (host === BASE_DOMAIN) return null;
  const suffix = `.${BASE_DOMAIN}`;
  if (!host.endsWith(suffix)) return null;
  const prefix = host.slice(0, -suffix.length);
  if (prefix.includes('.')) return null;
  if (RESERVED.has(prefix)) return null;
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(prefix)) return null;
  return prefix;
}

// The current tenant slug (or null on apex / when host-based tenancy
// is disabled at build time). Exposed so pages can render a "you are
// in <slug>" badge or the master picker, depending on context.
export const CURRENT_TENANT_SLUG =
  typeof window !== 'undefined'
    ? getTenantSlugFromHostname(window.location.hostname)
    : null;

// Resolve the API base. Priority:
//   1. Explicit VITE_API_BASE (for dev tunnels / overrides).
//   2. When BASE_DOMAIN is set AND we're on a tenant subdomain, send
//      requests to https://api.<base>/api so the backend's host
//      lookup runs against the tenant subdomain through the proxy.
//      Set VITE_API_HOST_PATTERN to customise (e.g. "{slug}-api" for
//      acme-api.brainybox.app) — defaults to a single api.<base>.
//   3. http://localhost:4000/api for local dev.
function resolveApiBase() {
  if (import.meta.env.VITE_API_BASE) return import.meta.env.VITE_API_BASE;
  if (BASE_DOMAIN && typeof window !== 'undefined') {
    const protocol = window.location.protocol;
    const pattern = import.meta.env.VITE_API_HOST_PATTERN || 'api';
    const slug = CURRENT_TENANT_SLUG;
    const apiHost = slug
      ? pattern.replace('{slug}', slug).replace('{base}', BASE_DOMAIN)
      : pattern.includes('{slug}')
        ? pattern.replace('{slug}', '').replace(/^[-.]/, '').replace('{base}', BASE_DOMAIN)
        : `${pattern}.${BASE_DOMAIN}`;
    // Single shared api.<base> is fine — backend identifies the tenant
    // from the X-Tenant-Slug header below (sent on every request).
    return `${protocol}//${apiHost.includes('.') ? apiHost : `${apiHost}.${BASE_DOMAIN}`}/api`;
  }
  return 'http://localhost:4000/api';
}

export const api = axios.create({
  baseURL: resolveApiBase(),
  timeout: 60000,
});

api.interceptors.request.use((cfg) => {
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) cfg.headers.Authorization = `Bearer ${token}`;
  // Forward the SPA's current tenant slug so a SHARED api backend
  // can still resolve the tenant when the API isn't on the same
  // subdomain. The backend reads this only when host-based tenancy
  // didn't already resolve from the Host header — host wins when
  // both exist, which matches the "subdomain wins" rule.
  if (CURRENT_TENANT_SLUG) {
    cfg.headers['X-Tenant-Slug'] = CURRENT_TENANT_SLUG;
  }
  return cfg;
});

// Only treat a 401 as "log out" when our own backend rejects the JWT —
// i.e. the response body contains one of the auth-middleware messages.
// Random upstream 401s (WooCommerce, Pathao, etc.) are translated by the
// backend to 502, but we keep this safety net.
const JWT_REJECTED_MESSAGES = new Set([
  'Auth required',
  'Invalid or expired token',
  'User no longer exists',
]);

api.interceptors.response.use(
  (r) => r,
  (err) => {
    const status = err.response?.status;
    const message = err.response?.data?.error;
    if (status === 401 && JWT_REJECTED_MESSAGES.has(message)) {
      localStorage.removeItem(TOKEN_KEY);
      if (!window.location.pathname.startsWith('/login')) {
        window.location.href = '/login';
      }
    }
    return Promise.reject(err);
  },
);

export const login = (email, password) =>
  api.post('/auth/login', { email, password }).then((r) => r.data);

export const fetchSelf = () => api.get('/auth/me').then((r) => r.data);
export const logout = () =>
  api.post('/auth/logout').then((r) => r.data);
// Activity log — paginated read of the audit trail. Owners/masters
// see the whole tenant; everyone else sees only their own rows.
export const fetchActivityLog = (params = {}) =>
  api.get('/activity-log', { params }).then((r) => r.data);
export const fetchActivityLogEntry = (id) =>
  api.get(`/activity-log/${id}`).then((r) => r.data);
export const fetchActivityLogFilters = () =>
  api.get('/activity-log/filters').then((r) => r.data);
// Owner-only bulk delete by date range. Passcode is required by the
// backend; the UI collects it in a confirmation modal.
export const purgeActivityLog = ({ from, to, passcode }) =>
  api
    .post('/activity-log/purge', { from, to, passcode })
    .then((r) => r.data);
// Download the date-range CSV as a blob so we can save it client-side
// while still going through axios (auth header travels automatically).
export const exportActivityLogCsv = ({ from, to }) =>
  api
    .get('/activity-log/export.csv', {
      params: { from, to },
      responseType: 'blob',
    })
    .then((r) => r.data);

export const changePassword = (currentPassword, newPassword) =>
  api
    .post('/auth/change-password', { currentPassword, newPassword })
    .then((r) => r.data);

// ─── Multi-tenant (master-only auth helpers) ───
export const switchCompany = (companyId) =>
  api.post(`/auth/switch-company/${companyId}`).then((r) => r.data);

export const exitCompany = () =>
  api.post('/auth/exit-company').then((r) => r.data);

// ─── Impersonation ───
export const impersonateUser = (userId) =>
  api.post(`/auth/impersonate/${userId}`).then((r) => r.data);

export const stopImpersonating = () =>
  api.post('/auth/stop-impersonating').then((r) => r.data);

// ─── User management ───
export const fetchUsers = (params = {}) =>
  api.get('/users', { params }).then((r) => r.data);

export const createUser = (payload) =>
  api.post('/users', payload).then((r) => r.data);

export const updateUser = (id, payload) =>
  api.put(`/users/${id}`, payload).then((r) => r.data);

export const resetUserPassword = (id, newPassword) =>
  api
    .post(`/users/${id}/reset-password`, { newPassword })
    .then((r) => r.data);

export const deleteUser = (id) =>
  api.delete(`/users/${id}`).then((r) => r.data);

export const fetchUserActivity = (id, params = {}) =>
  api.get(`/users/${id}/activity`, { params }).then((r) => r.data);

// ─── Companies CRUD (master-only) ───
export const fetchCompanies = () =>
  api.get('/companies').then((r) => r.data);

export const fetchCompany = (id) =>
  api.get(`/companies/${id}`).then((r) => r.data);

export const createCompany = (payload) =>
  api.post('/companies', payload).then((r) => r.data);

export const updateCompany = (id, payload) =>
  api.put(`/companies/${id}`, payload).then((r) => r.data);

export const deleteCompany = (id) =>
  api.delete(`/companies/${id}`).then((r) => r.data);

// Logo / favicon upload — kind ∈ 'logo' | 'favicon'.
export const uploadCompanyBranding = (id, kind, file) => {
  const fd = new FormData();
  fd.append('file', file);
  return api
    .post(`/companies/${id}/branding/${kind}`, fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
    .then((r) => r.data);
};

// ─── Current user's own company (profile dropdown) ───
// Tenant-scoped — anyone with an active company can read; owner/manager/
// master can write. Backs the Company Profile + Settings modals.
export const fetchMyCompany = () =>
  api.get('/company/me').then((r) => r.data);

export const updateMyCompany = (payload) =>
  api.put('/company/me', payload).then((r) => r.data);

export const fetchMyAppearance = () =>
  api.get('/company/me/appearance').then((r) => r.data);

export const updateMyAppearance = (payload) =>
  api.put('/company/me/appearance', payload).then((r) => r.data);

export const uploadMyCompanyBranding = (kind, file) => {
  const fd = new FormData();
  fd.append('file', file);
  return api
    .post(`/company/me/branding/${kind}`, fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
    .then((r) => r.data);
};

// Resolves a stored asset URL (relative `/api/uploads/...` or absolute)
// to a full URL the browser can load. Strips the trailing `/api` from the
// axios baseURL so the absolute path lines up with the static mount point.
export function resolveAssetUrl(url) {
  if (!url) return '';
  if (/^https?:\/\//i.test(url)) return url;
  const base = api.defaults.baseURL || '';
  const origin = base.replace(/\/api\/?$/, '');
  return `${origin}${url.startsWith('/') ? '' : '/'}${url}`;
}

// ─── Portal order statuses (per-company workflow) ───
export const fetchOrderStatuses = () =>
  api.get('/order-statuses').then((r) => r.data);

export const createOrderStatus = (payload) =>
  api.post('/order-statuses', payload).then((r) => r.data);

export const updateOrderStatusApi = (id, payload) =>
  api.put(`/order-statuses/${id}`, payload).then((r) => r.data);

export const deleteOrderStatusApi = (id) =>
  api.delete(`/order-statuses/${id}`).then((r) => r.data);

export const reorderOrderStatuses = (ids) =>
  api.post('/order-statuses/reorder', { ids }).then((r) => r.data);

export const setOrderPortalStatus = (orderId, statusId) =>
  api
    .put(`/orders/${orderId}/portal-status`, { statusId })
    .then((r) => r.data);

export const clearOrderPortalStatus = (orderId) =>
  api.delete(`/orders/${orderId}/portal-status`).then((r) => r.data);

export const fetchMeta = () => api.get('/meta').then((r) => r.data);

export const fetchNotifications = () =>
  api.get('/notifications').then((r) => r.data);

export const fetchDashboard = ({ refresh = false, ...params } = {}) =>
  api
    .get('/dashboard', { params: refresh ? { ...params, refresh: 1 } : params })
    .then((r) => r.data);

// Facebook Ads for the dashboard's ad section — same date range as the rest
// of the page. `refresh` skips the server's 15-minute Facebook cache.
export const fetchFacebookAdsDashboard = ({ refresh = false, ...params } = {}) =>
  api
    .get('/facebook-ads/dashboard', { params: refresh ? { ...params, refresh: 1 } : params })
    .then((r) => r.data);

// { fxRate?, countAsExpense? } — how ad spend enters the dashboard's expenses.
export const updateFacebookAdsSettings = (payload) =>
  api.post('/facebook-ads/settings', payload).then((r) => r.data);

// Marketing dashboard — ad spend joined to the portal's own order data,
// so every sales figure is a real order rather than Meta's attribution.
export const fetchMarketingDashboard = ({ refresh = false, ...params } = {}) =>
  api
    .get('/marketing/dashboard', { params: refresh ? { ...params, refresh: 1 } : params })
    .then((r) => r.data);

// The full daily-performance report for one date range: KPIs, P&L,
// funnel, per-ad, product margins, orders, and what to do next. Each
// section of the page can ask for its own range; React Query dedupes the
// sections that share one.
export const fetchMarketingReport = ({ refresh = false, ...params } = {}) =>
  api
    .get('/marketing/report', { params: refresh ? { ...params, refresh: 1 } : params })
    .then((r) => r.data);

export const fetchProducts = ({ refresh = false } = {}) =>
  api
    .get('/products', { params: refresh ? { refresh: 1 } : {} })
    .then((r) => r.data);

export const updateProduct = (id, payload) =>
  api.put(`/products/${id}`, payload).then((r) => r.data);

export const createProduct = (payload) =>
  api.post('/products', payload).then((r) => r.data);

export const deleteProduct = (id) =>
  api.delete(`/products/${id}`).then((r) => r.data);

// ── Per-product engagement stats (storefront views + reactions) ──
export const fetchProductEngagement = (productId) =>
  api.get(`/products/${productId}/engagement`).then((r) => r.data);
// Update a product's fake / social-proof numbers.
export const setProductFakeMetrics = (productId, patch) =>
  api.put(`/products/${productId}/engagement/fake`, patch).then((r) => r.data);
// Product reviews management.
export const fetchProductReviews = (productId) =>
  api.get(`/products/${productId}/reviews`).then((r) => r.data);
export const addProductReview = (productId, payload) =>
  api.post(`/products/${productId}/reviews`, payload).then((r) => r.data);
export const updateProductReview = (productId, reviewId, payload) =>
  api.put(`/products/${productId}/reviews/${reviewId}`, payload).then((r) => r.data);
export const deleteProductReview = (productId, reviewId) =>
  api.delete(`/products/${productId}/reviews/${reviewId}`).then((r) => r.data);
// Blog fake / social-proof numbers.
export const fetchBlogFakeMetrics = (postId) =>
  api.get(`/blog-posts/${postId}/fake`).then((r) => r.data);
export const setBlogFakeMetrics = (postId, patch) =>
  api.put(`/blog-posts/${postId}/fake`, patch).then((r) => r.data);

// ── Per-product SEO overrides ──
export const fetchProductSeo = ({ slug, wooProductId } = {}) =>
  api
    .get('/products/seo', { params: { slug, wooProductId } })
    .then((r) => r.data);

export const upsertProductSeo = (wooProductId, payload) =>
  api.put(`/products/seo/${wooProductId}`, payload).then((r) => r.data);

export const deleteProductSeo = (wooProductId) =>
  api.delete(`/products/seo/${wooProductId}`).then((r) => r.data);

export const listProductSeo = () =>
  api.get('/products/seo/all').then((r) => r.data);
// AI-generate all product SEO fields from the product's own data.
export const suggestProductSeo = (wooProductId, instruction) =>
  api
    .post(`/products/seo/${wooProductId}/suggest`, { instruction })
    .then((r) => r.data);

export const uploadProductImage = (file) => {
  const fd = new FormData();
  fd.append('file', file);
  return api
    .post('/products/media', fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
    .then((r) => r.data);
};
// Import a product image from a Google Drive / public URL (the server
// fetches the bytes and uploads them to the WP media library).
export const uploadProductImageFromUrl = (url) =>
  api.post('/products/media/from-url', { url }).then((r) => r.data);

// Upload a product video (mp4/webm/mov). Larger size limit than images;
// `onUploadProgress` lets the drawer show a progress bar for big files.
export const uploadProductVideo = (file, onUploadProgress) => {
  const fd = new FormData();
  fd.append('file', file);
  return api
    .post('/products/media/video', fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
      onUploadProgress,
    })
    .then((r) => r.data);
};

// Delete a product image/video we stored on our own server (no-op for a
// WordPress media URL — that's WP's own media library). Call this with the
// OLD url once a replacement/removal has actually been saved, so orphaned
// files don't pile up on disk.
export const deleteProductMedia = (url) =>
  api.delete('/products/media', { params: { url } }).then((r) => r.data);

// Product packages — bundle/group product stock managed by the portal.
export const fetchProductPackages = () =>
  api.get('/product-packages').then((r) => r.data);
export const fetchProductPackage = (productId) =>
  api.get(`/product-packages/${productId}`).then((r) => r.data);
export const saveProductPackage = (productId, payload) =>
  api.put(`/product-packages/${productId}`, payload).then((r) => r.data);
export const deleteProductPackage = (productId) =>
  api.delete(`/product-packages/${productId}`).then((r) => r.data);
export const recomputeProductPackage = (productId) =>
  api.post(`/product-packages/${productId}/recompute`).then((r) => r.data);
export const previewProductPackage = (productId) =>
  api.get(`/product-packages/${productId}/preview`).then((r) => r.data);

// Cost lots
export const fetchCostLots = (productId) =>
  api.get('/cost-lots', { params: { productId } }).then((r) => r.data);
export const fetchAllCostLots = () =>
  api.get('/cost-lots').then((r) => r.data);
export const fetchCurrentStock = () =>
  api.get('/cost-lots/current-stock').then((r) => r.data);
export const createCostLot = (payload) =>
  api.post('/cost-lots', payload).then((r) => r.data);
export const updateCostLot = (id, payload) =>
  api.put(`/cost-lots/${id}`, payload).then((r) => r.data);
export const deleteCostLot = (id) =>
  api.delete(`/cost-lots/${id}`).then((r) => r.data);
export const migrateCostLots = () =>
  api.post('/cost-lots/migrate').then((r) => r.data);
export const fetchProductVariations = (productId) =>
  api.get(`/cost-lots/variations/${productId}`).then((r) => r.data);

// ─── Stock adjustments + movement timeline ──────────────────────────────
export const fetchStockAdjustmentReasons = () =>
  api.get('/stock-adjustments/reasons').then((r) => r.data);
export const fetchProductMovements = (productId, params = {}) =>
  api
    .get(`/stock-adjustments/movements/${productId}`, { params })
    .then((r) => r.data);
export const createStockAdjustment = (payload) =>
  api.post('/stock-adjustments', payload).then((r) => r.data);
export const deleteStockAdjustment = (id) =>
  api.delete(`/stock-adjustments/${id}`).then((r) => r.data);

export const fetchProductCategories = () =>
  api.get('/products/categories').then((r) => r.data);
export const createProductCategory = (payload) =>
  api.post('/products/categories', payload).then((r) => r.data);
// Rename / re-parent (make it a sub-category) / remove.
export const updateProductCategory = (id, payload) =>
  api.patch(`/products/categories/${id}`, payload).then((r) => r.data);
export const deleteProductCategory = (id) =>
  api.delete(`/products/categories/${id}`).then((r) => r.data);
// Filter sections already used across the catalogue (Type, Material, …)
// with the values seen on products — suggestions for the product drawer.
export const fetchProductAttributes = () =>
  api.get('/products/attributes').then((r) => r.data);
export const fetchProductTags = () =>
  api.get('/products/tags').then((r) => r.data);
export const createProductTag = (payload) =>
  api.post('/products/tags', payload).then((r) => r.data);

export const fetchOrders = ({ refresh = false, ...params } = {}) =>
  api
    .get('/orders', { params: refresh ? { ...params, refresh: 1 } : params })
    .then((r) => r.data);

export const fetchOrder = (id) =>
  api.get(`/orders/${id}`).then((r) => r.data);

export const updateOrder = (id, payload) =>
  api.put(`/orders/${id}`, payload).then((r) => r.data);

export const createWcOrder = (payload) =>
  api.post('/orders', payload).then((r) => r.data);

export const fetchOrderNotes = (id) =>
  api.get(`/orders/${id}/notes`).then((r) => r.data);

// Soft-delete — hides from active list, still on Woo, reversible via
// unarchive. Backend manager-gated.
export const archiveOrder = (id) =>
  api.post(`/orders/${id}/archive`).then((r) => r.data);
export const unarchiveOrder = (id) =>
  api.post(`/orders/${id}/unarchive`).then((r) => r.data);

export const addOrderNote = (id, note, customer_note = false) =>
  api.post(`/orders/${id}/notes`, { note, customer_note }).then((r) => r.data);

export const syncPathaoStatuses = (params = {}) =>
  api.post('/orders/sync-pathao', null, { params }).then((r) => r.data);

// Bulk-import Pathao "archived orders" CSV exported from
// merchant.pathao.com. Streams the file as multipart/form-data and
// returns a summary report (matched / updated / unmatched / failed).
export const importPathaoCsv = (file) => {
  const fd = new FormData();
  fd.append('file', file);
  return api
    .post('/orders/import-pathao-csv', fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
      // CSV imports can take a while if there are many rows (1 PUT per
      // changed order, capped at 3 concurrent). 5 minutes gives a
      // generous ceiling without hanging the browser indefinitely.
      timeout: 5 * 60 * 1000,
    })
    .then((r) => r.data);
};

export const fetchDeliveries = ({ refresh = false, ...params } = {}) =>
  api
    .get('/deliveries', {
      params: refresh ? { ...params, refresh: 1 } : params,
    })
    .then((r) => r.data);

// Pathao
export const fetchPathaoStores = () =>
  api.get('/pathao/stores').then((r) => r.data);
export const fetchPathaoCities = () =>
  api.get('/pathao/cities').then((r) => r.data);
export const fetchPathaoZones = (cityId) =>
  api.get(`/pathao/cities/${cityId}/zones`).then((r) => r.data);
export const fetchPathaoAreas = (zoneId) =>
  api.get(`/pathao/zones/${zoneId}/areas`).then((r) => r.data);
export const calcPathaoPrice = (payload) =>
  api.post('/pathao/price', payload).then((r) => r.data);
export const shipOrder = (orderId, payload) =>
  api.post(`/pathao/ship/${orderId}`, payload).then((r) => r.data);
export const trackConsignment = (id) =>
  api.get(`/pathao/track/${id}`).then((r) => r.data);
// Granular timeline (every pickup/transit/delivery event with
// timestamps). Returns `{ events: [...], source: '/path' | null }`.
// Empty events array means Pathao didn't expose the log for this
// consignment via any of the candidate endpoints — frontend should
// fall back to the basic info view.
export const trackConsignmentTimeline = (id) =>
  api.get(`/pathao/track/${id}/timeline`).then((r) => r.data);
export const pathaoDiagnostic = () =>
  api.get('/pathao/diagnostic').then((r) => r.data);
// Per-order Pathao detection dump — dumps the raw meta_data WooCommerce
// REST returned for an order so we can see whether the tracking ID is
// missing entirely (WP protected meta) or just unmatched by the auto-
// detect rules.
export const diagnoseOrderPathao = (orderId) =>
  api.get(`/orders/${orderId}/diagnose-pathao`).then((r) => r.data);

// Pathao invoices
export const fetchInvoiceStats = (params = {}) =>
  api.get('/pathao/invoices/stats', { params }).then((r) => r.data);
export const fetchInvoices = (params = {}) =>
  api.get('/pathao/invoices', { params }).then((r) => r.data);
export const fetchAllInvoices = (params = {}) =>
  api.get('/pathao/invoices/all', { params }).then((r) => r.data);
export const fetchInvoiceDetail = (id) =>
  api.get(`/pathao/invoices/${id}`).then((r) => r.data);
// Returns the absolute URL for the invoice PDF (we open it via window.open with token query param NOT possible — use a fetch+blob workaround instead).
export const invoicePdfBlob = (id) =>
  api
    .get(`/pathao/invoices/${id}/pdf`, { responseType: 'blob' })
    .then((r) => r.data);

// Pathao merchant orders / deliveries
export const fetchOrderStats = (type = 'active') =>
  api.get('/pathao/orders/stats', { params: { type } }).then((r) => r.data);
export const fetchOrderStatsByDate = (params = {}) =>
  api
    .get('/pathao/orders/stats-by-date', { params })
    .then((r) => r.data);
// Pathao's merchant-dashboard roll-up (Delivered / Processing /
// Returned / Paid Return / Total). Returned in the flat OrderStatsCards
// shape so the dashboard can render it without a layout change.
export const fetchOrderSummary = (params = {}) =>
  api.get('/pathao/orders/summary', { params }).then((r) => r.data);
export const fetchAllMerchantOrders = (params = {}) =>
  api.get('/pathao/orders/all', { params }).then((r) => r.data);
export const fetchMerchantOrderDetail = (id) =>
  api.get(`/pathao/orders/${id}`).then((r) => r.data);
export const cancelMerchantOrder = (id) =>
  api.post(`/pathao/orders/${id}/cancel`).then((r) => r.data);
export const updateMerchantOrder = (id, payload) =>
  api.put(`/pathao/orders/${id}`, payload).then((r) => r.data);
export const calcMerchantPrice = (payload) =>
  api.post('/pathao/merchant-price', payload).then((r) => r.data);
export const merchantOrderPodBlob = (id) =>
  api
    .get(`/pathao/orders/${id}/pod`, { responseType: 'blob' })
    .then((r) => r.data);

// Steadfast — no city/zone/area lookups needed, it takes a flat address
// string rather than a cascading location picker.
export const shipOrderSteadfast = (orderId, payload) =>
  api.post(`/steadfast/ship/${orderId}`, payload).then((r) => r.data);
export const trackSteadfastConsignment = (id) =>
  api.get(`/steadfast/track/${id}`).then((r) => r.data);
export const steadfastBalance = () =>
  api.get('/steadfast/balance').then((r) => r.data);
export const steadfastDiagnostic = () =>
  api.get('/steadfast/diagnostic').then((r) => r.data);

// Automations
export const fetchAutomations = (params = {}) =>
  api.get('/automations', { params }).then((r) => r.data);
export const fetchAutomation = (id) =>
  api.get(`/automations/${id}`).then((r) => r.data);
export const createAutomation = (payload) =>
  api.post('/automations', payload).then((r) => r.data);
export const updateAutomation = (id, payload) =>
  api.put(`/automations/${id}`, payload).then((r) => r.data);
export const deleteAutomation = (id) =>
  api.delete(`/automations/${id}`).then((r) => r.data);
export const toggleAutomation = (id, isActive) =>
  api.post(`/automations/${id}/toggle`, { isActive }).then((r) => r.data);
export const previewAutomationAudience = (id) =>
  api.get(`/automations/${id}/audience-preview`).then((r) => r.data);
export const testFireAutomation = (id, customerId) =>
  api.post(`/automations/${id}/test`, { customerId }).then((r) => r.data);
// Test fire using the in-flight automation payload (current edits, no
// save required). Works on draft / inactive automations.
export const testFireDraftAutomation = (automation, customerId) =>
  api.post('/automations/test', { automation, customerId }).then((r) => r.data);
export const fireAutomationForAll = (id) =>
  api.post(`/automations/${id}/fire-all`).then((r) => r.data);
export const fetchAutomationLogs = (id, params = {}) =>
  api.get(`/automations/${id}/logs`, { params }).then((r) => r.data);
export const fetchAllAutomationLogs = (params = {}) =>
  api.get('/automations/logs', { params }).then((r) => r.data);
export const fetchAutomationAnalytics = (id, params = {}) =>
  api.get(`/automations/${id}/analytics`, { params }).then((r) => r.data);
export const fetchAutomationLiveStats = (id) =>
  api.get(`/automations/${id}/live-stats`).then((r) => r.data);
export const fetchHolidays = (params = {}) =>
  api.get('/automations/holidays', { params }).then((r) => r.data);
export const fetchHolidayCountries = () =>
  api.get('/automations/holiday-countries').then((r) => r.data);

// Customers
export const fetchCustomers = (params = {}) =>
  api.get('/customers', { params }).then((r) => r.data);
export const fetchCustomer = (id) =>
  api.get(`/customers/${id}`).then((r) => r.data);
export const createCustomer = (payload) =>
  api.post('/customers', payload).then((r) => r.data);
export const updateCustomer = (id, payload) =>
  api.put(`/customers/${id}`, payload).then((r) => r.data);
export const deleteCustomerApi = (id) =>
  api.delete(`/customers/${id}`).then((r) => r.data);
export const restoreCustomerApi = (id) =>
  api.post(`/customers/${id}/restore`).then((r) => r.data);
export const fetchCustomerSettings = () =>
  api.get('/customers/settings').then((r) => r.data);
export const updateCustomerSettings = (payload) =>
  api.put('/customers/settings', payload).then((r) => r.data);

// Customer export. A POST starts a background job on the API and returns
// a jobId; the dialog polls status for a real progress bar, then pulls
// the finished .xlsx as a blob. See customerExport.controller.js.
export const fetchCustomerExportFields = () =>
  api.get('/customers/export/fields').then((r) => r.data);
export const fetchCustomerExportCount = (params = {}) =>
  api.get('/customers/export/count', { params }).then((r) => r.data);
export const startCustomerExport = (payload) =>
  api.post('/customers/export', payload).then((r) => r.data);
export const fetchCustomerExportStatus = (jobId) =>
  api.get(`/customers/export/${jobId}`).then((r) => r.data);
export const downloadCustomerExportBlob = (jobId) =>
  api
    .get(`/customers/export/${jobId}/download`, { responseType: 'blob' })
    .then((r) => r.data);

// Coupons
export const fetchCoupons = (params = {}) =>
  api.get('/coupons', { params }).then((r) => r.data);
export const fetchCoupon = (id) =>
  api.get(`/coupons/${id}`).then((r) => r.data);
export const createCoupon = (payload) =>
  api.post('/coupons', payload).then((r) => r.data);
export const updateCoupon = (id, payload) =>
  api.put(`/coupons/${id}`, payload).then((r) => r.data);
export const toggleCoupon = (id, isActive) =>
  api.post(`/coupons/${id}/toggle`, { isActive }).then((r) => r.data);
export const deleteCoupon = (id) =>
  api.delete(`/coupons/${id}`).then((r) => r.data);
// Who actually used this coupon, on which orders, and the aggregate
// summary (total spent, total discount given, average order value).
export const fetchCouponRedemptions = (id) =>
  api.get(`/coupons/${id}/redemptions`).then((r) => r.data);
// Every disposable per-customer code a 'unique'-mode popup coupon has
// spawned — nested under the template instead of cluttering the main list.
export const fetchCouponGeneratedCodes = (id) =>
  api.get(`/coupons/${id}/generated-codes`).then((r) => r.data);
// Trusted-operator validate — used by OrderEditor.jsx's manual "apply a
// coupon to this order" field. Eligibility mismatches come back as a
// warning rather than a hard block.
export const validateCouponForOrder = (payload) =>
  api.post('/coupons/validate', payload).then((r) => r.data);

export const fetchPopupCampaigns = (params = {}) =>
  api.get('/popup-campaigns', { params }).then((r) => r.data);
export const fetchPopupCampaign = (id) =>
  api.get(`/popup-campaigns/${id}`).then((r) => r.data);
export const createPopupCampaign = (payload) =>
  api.post('/popup-campaigns', payload).then((r) => r.data);
export const updatePopupCampaign = (id, payload) =>
  api.put(`/popup-campaigns/${id}`, payload).then((r) => r.data);
export const togglePopupCampaign = (id, isActive) =>
  api.post(`/popup-campaigns/${id}/toggle`, { isActive }).then((r) => r.data);
export const deletePopupCampaign = (id) =>
  api.delete(`/popup-campaigns/${id}`).then((r) => r.data);

// Carts — live/abandoned shopper cart visibility
export const fetchCarts = (params = {}) =>
  api.get('/carts', { params }).then((r) => r.data);
// Cart follow-up — manual "nudge this shopper" from the Carts page.
// Distinct from the scheduled cart_abandoned automation.
export const fetchCartFollowUpSettings = () =>
  api.get('/carts/follow-up-settings').then((r) => r.data);
export const updateCartFollowUpSettings = (payload) =>
  api.put('/carts/follow-up-settings', payload).then((r) => r.data);
export const previewCartFollowUp = (id) =>
  api.get(`/carts/${id}/follow-up/preview`).then((r) => r.data);
export const sendCartFollowUpEmail = (id) =>
  api.post(`/carts/${id}/follow-up/email`).then((r) => r.data);
export const recordCartFollowUp = (id, channel) =>
  api.post(`/carts/${id}/follow-up/record`, { channel }).then((r) => r.data);
export const issueCartCoupon = (id, couponTemplateId) =>
  api.post(`/carts/${id}/issue-coupon`, { couponTemplateId }).then((r) => r.data);

export const fetchCart = (id) =>
  api.get(`/carts/${id}`).then((r) => r.data);
export const deleteCartApi = (id) =>
  api.delete(`/carts/${id}`).then((r) => r.data);
export const restoreCartApi = (id) =>
  api.post(`/carts/${id}/restore`).then((r) => r.data);
export const addCustomerChild = (id, payload) =>
  api.post(`/customers/${id}/children`, payload).then((r) => r.data);
export const updateCustomerChild = (id, childId, payload) =>
  api.put(`/customers/${id}/children/${childId}`, payload).then((r) => r.data);
export const deleteCustomerChild = (id, childId) =>
  api.delete(`/customers/${id}/children/${childId}`).then((r) => r.data);
export const fetchAllChildren = () =>
  api.get('/customers/children').then((r) => r.data);
export const syncCustomersFromOrders = (payload = {}) =>
  api.post('/customers/sync', payload).then((r) => r.data);
export const lookupCustomersByPhones = (phones) =>
  api.post('/customers/lookup', { phones }).then((r) => r.data);

// Vendors
export const fetchVendors = (params = {}) =>
  api.get('/vendors', { params }).then((r) => r.data);
export const createVendor = (payload) =>
  api.post('/vendors', payload).then((r) => r.data);
export const updateVendor = (id, payload) =>
  api.put(`/vendors/${id}`, payload).then((r) => r.data);
export const deleteVendor = (id) =>
  api.delete(`/vendors/${id}`).then((r) => r.data);

// Purchase Orders
export const fetchPurchaseOrders = (params = {}) =>
  api.get('/purchase-orders', { params }).then((r) => r.data);
export const fetchPurchaseOrder = (id) =>
  api.get(`/purchase-orders/${id}`).then((r) => r.data);
export const createPurchaseOrder = (payload) =>
  api.post('/purchase-orders', payload).then((r) => r.data);
export const updatePurchaseOrder = (id, payload) =>
  api.put(`/purchase-orders/${id}`, payload).then((r) => r.data);
export const submitPurchaseOrder = (id) =>
  api.post(`/purchase-orders/${id}/submit`).then((r) => r.data);
export const approvePurchaseOrder = (id, payload) =>
  api.post(`/purchase-orders/${id}/approve`, payload).then((r) => r.data);
export const rejectPurchaseOrder = (id, payload) =>
  api.post(`/purchase-orders/${id}/reject`, payload).then((r) => r.data);
export const deletePurchaseOrder = (id) =>
  api.delete(`/purchase-orders/${id}`).then((r) => r.data);
export const uploadPurchaseOrderDoc = (id, file) => {
  const fd = new FormData();
  fd.append('file', file);
  return api
    .post(`/purchase-orders/${id}/documents`, fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
    .then((r) => r.data);
};
export const deletePurchaseOrderDoc = (id, docId) =>
  api
    .delete(`/purchase-orders/${id}/documents/${docId}`)
    .then((r) => r.data);
export const purchaseOrderDocBlob = (id, docId) =>
  api
    .get(`/purchase-orders/${id}/documents/${docId}`, { responseType: 'blob' })
    .then((r) => r.data);
// Capital-entry attachments — same shape as PO docs so the modal can
// reuse the same upload/delete flow. Backend route lives under
// /capital/:id/documents.
export const uploadCapitalEntryDoc = (id, file) => {
  const fd = new FormData();
  fd.append('file', file);
  return api
    .post(`/capital/${id}/documents`, fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
    .then((r) => r.data);
};
export const deleteCapitalEntryDoc = (id, docId) =>
  api.delete(`/capital/${id}/documents/${docId}`).then((r) => r.data);
export const capitalEntryDocBlob = (id, docId) =>
  api
    .get(`/capital/${id}/documents/${docId}`, { responseType: 'blob' })
    .then((r) => r.data);
export const updatePurchaseOrderTracking = (id, payload) =>
  api.post(`/purchase-orders/${id}/tracking`, payload).then((r) => r.data);
export const receivePurchaseOrder = (id, payload) =>
  api.post(`/purchase-orders/${id}/receive`, payload).then((r) => r.data);

// ─── Email (settings, templates, log, compose) ───
export const fetchEmailSettings = () =>
  api.get('/email/settings').then((r) => r.data);
export const updateEmailSettings = (payload) =>
  api.put('/email/settings', payload).then((r) => r.data);
export const verifyEmailSmtp = () =>
  api.post('/email/settings/verify').then((r) => r.data);
export const sendTestEmail = (to) =>
  api.post('/email/settings/test-send', { to }).then((r) => r.data);
// Extra sender emails, picked per automation email step. Returns
// { items, main } — `main` is the default From for labelling pickers.
export const fetchEmailSenders = () =>
  api.get('/email/senders').then((r) => r.data);
export const createEmailSender = (payload) =>
  api.post('/email/senders', payload).then((r) => r.data);
export const updateEmailSender = (id, payload) =>
  api.put(`/email/senders/${id}`, payload).then((r) => r.data);
export const deleteEmailSender = (id) =>
  api.delete(`/email/senders/${id}`).then((r) => r.data);
export const verifyEmailSender = (id) =>
  api.post(`/email/senders/${id}/verify`).then((r) => r.data);
export const sendTestFromEmailSender = (id, to) =>
  api.post(`/email/senders/${id}/test-send`, { to }).then((r) => r.data);
// Live {{topProducts}} HTML (real best-sellers) for the editor preview.
export const fetchTopProductsPreview = () =>
  api.get('/email/preview-top-products').then((r) => r.data);
// Validate the email's Gmail structured data (JSON-LD) right in the portal.
export const validateEmailMarkup = (body, subject) =>
  api.post('/email/validate-markup', { body, subject }).then((r) => r.data);

export const fetchEmailTemplates = (params = {}) =>
  api.get('/email/templates', { params }).then((r) => r.data);
// Per-tenant catalog of template kinds. Drives the kind dropdown +
// inline add / rename / delete UI on the Templates page.
export const fetchEmailTemplateKinds = () =>
  api.get('/email/template-kinds').then((r) => r.data);
export const createEmailTemplateKind = (label) =>
  api.post('/email/template-kinds', { label }).then((r) => r.data);
export const renameEmailTemplateKind = (id, label) =>
  api.put(`/email/template-kinds/${id}`, { label }).then((r) => r.data);
export const deleteEmailTemplateKind = (id) =>
  api.delete(`/email/template-kinds/${id}`).then((r) => r.data);
export const fetchEmailTemplate = (id) =>
  api.get(`/email/templates/${id}`).then((r) => r.data);
export const createEmailTemplate = (payload) =>
  api.post('/email/templates', payload).then((r) => r.data);
export const updateEmailTemplate = (id, payload) =>
  api.put(`/email/templates/${id}`, payload).then((r) => r.data);
export const deleteEmailTemplate = (id) =>
  api.delete(`/email/templates/${id}`).then((r) => r.data);
export const generateDefaultEmailTemplates = () =>
  api.post('/email/templates/generate-defaults').then((r) => r.data);
// Bulk import — `file` is a File object from an <input type="file">.
// Server accepts .csv or .json (both with the same column set).
export const importEmailTemplates = (file) => {
  const fd = new FormData();
  fd.append('file', file);
  return api
    .post('/email/templates/import', fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
    .then((r) => r.data);
};
// Format = 'csv' | 'json'. Fetches the example file via axios (so the
// auth header travels) then returns a Blob the UI can save. The
// download dance lives in the caller so the helper stays focused.
export const downloadEmailImportTemplate = (format) =>
  api
    .get(`/email/templates/import-template/${format}`, {
      responseType: 'blob',
    })
    .then((r) => r.data);
export const testSendEmailTemplate = (id, to) =>
  api.post(`/email/templates/${id}/test-send`, { to }).then((r) => r.data);

export const sendEmailManual = (payload) =>
  api.post('/email/send', payload).then((r) => r.data);
export const fetchEmailLog = (params = {}) =>
  api.get('/email/log', { params }).then((r) => r.data);
// What sent each email, grouped (automation / cart / order / …) — the
// catalog comes from the backend so the filter can't drift from the query.
export const fetchEmailLogCategories = () =>
  api.get('/email/log/categories').then((r) => r.data);
export const fetchEmailLogEntry = (id) =>
  api.get(`/email/log/${id}`).then((r) => r.data);
export const resendEmailLog = (id, payload = {}) =>
  api.post(`/email/log/${id}/resend`, payload).then((r) => r.data);
// Email suppression list (blacklist / whitelist).
export const fetchEmailSuppressions = (params = {}) =>
  api.get('/email/suppressions', { params }).then((r) => r.data);
export const addEmailSuppression = (payload) =>
  api.post('/email/suppressions', payload).then((r) => r.data);
export const updateEmailSuppression = (id, payload) =>
  api.patch(`/email/suppressions/${id}`, payload).then((r) => r.data);
export const deleteEmailSuppression = (id) =>
  api.delete(`/email/suppressions/${id}`).then((r) => r.data);

// ─── Messaging (SMS / WhatsApp / Facebook / Instagram) ───
export const fetchMessagingSettings = () =>
  api.get('/messaging/settings').then((r) => r.data);
export const updateMessagingSettings = (payload) =>
  api.put('/messaging/settings', payload).then((r) => r.data);
export const probeMessagingChannel = (channel) =>
  api.post(`/messaging/settings/${channel}/probe`).then((r) => r.data);

export const fetchMessageTemplates = (params = {}) =>
  api.get('/messaging/templates', { params }).then((r) => r.data);
export const fetchMessageTemplate = (id) =>
  api.get(`/messaging/templates/${id}`).then((r) => r.data);
export const createMessageTemplate = (payload) =>
  api.post('/messaging/templates', payload).then((r) => r.data);
export const updateMessageTemplate = (id, payload) =>
  api.put(`/messaging/templates/${id}`, payload).then((r) => r.data);
export const deleteMessageTemplate = (id) =>
  api.delete(`/messaging/templates/${id}`).then((r) => r.data);
export const generateDefaultMessageTemplates = () =>
  api.post('/messaging/templates/generate-defaults').then((r) => r.data);
export const testSendMessageTemplate = (id, payload) =>
  api.post(`/messaging/templates/${id}/test-send`, payload).then((r) => r.data);

export const sendMessageManual = (payload) =>
  api.post('/messaging/send', payload).then((r) => r.data);
export const fetchMessageLog = (params = {}) =>
  api.get('/messaging/log', { params }).then((r) => r.data);
export const fetchMessageLogEntry = (id) =>
  api.get(`/messaging/log/${id}`).then((r) => r.data);
export const resendMessageLog = (id, payload = {}) =>
  api.post(`/messaging/log/${id}/resend`, payload).then((r) => r.data);

// Capital ledger (Finance)
export const fetchCapitalEntries = (params = {}) =>
  api.get('/capital', { params }).then((r) => r.data);
export const fetchCapitalBalance = () =>
  api.get('/capital/balance').then((r) => r.data);
export const fetchBusinessValue = (params = {}) =>
  api.get('/capital/business-value', { params }).then((r) => r.data);
export const createCapitalEntry = (payload) =>
  api.post('/capital', payload).then((r) => r.data);
export const updateCapitalEntry = (id, payload) =>
  api.put(`/capital/${id}`, payload).then((r) => r.data);
export const deleteCapitalEntry = (id) =>
  api.delete(`/capital/${id}`).then((r) => r.data);

// Expenses
export const fetchExpenses = (params = {}) =>
  api.get('/expenses', { params }).then((r) => r.data);
export const fetchExpenseSummary = (params = {}) =>
  api.get('/expenses/summary', { params }).then((r) => r.data);
export const fetchExpenseCategories = () =>
  api.get('/expenses/categories').then((r) => r.data);
export const createExpense = (payload) =>
  api.post('/expenses', payload).then((r) => r.data);
export const updateExpense = (id, payload) =>
  api.put(`/expenses/${id}`, payload).then((r) => r.data);
export const deleteExpense = (id) =>
  api.delete(`/expenses/${id}`).then((r) => r.data);
export const seedHistoricalExpenses = (payload) =>
  api.post('/expenses/seed-historical', payload).then((r) => r.data);
export const previewSeedHistoricalExpenses = (payload) =>
  api
    .post('/expenses/seed-historical/preview', payload)
    .then((r) => r.data);

// ─── Data mirror (WooCommerce + Pathao → our DB) ──────────────────
export const triggerMirrorSync = (entities) =>
  api.post('/mirror/sync', entities ? { entities } : {}).then((r) => r.data);
export const fetchMirrorStatus = () =>
  api.get('/mirror/status').then((r) => r.data);
export const setMirrorEnabled = (enabled) =>
  api.put('/mirror/enabled', { enabled }).then((r) => r.data);
// Sync only product + category images (downloads any missing files to our
// server). Reuses the entities-scoped sync.
export const syncMirrorImages = () =>
  api
    .post('/mirror/sync', { entities: ['woo:products', 'woo:categories'] })
    .then((r) => r.data);
// Choose where images are served from: 'server' (our copies) or 'wordpress'.
export const setImageSource = (source) =>
  api.put('/mirror/image-source', { source }).then((r) => r.data);
// Master switch for the WooCommerce/WordPress integration. true = fully
// standalone (DB is the sole source of truth; no live Woo/WP calls).
export const setWooDisconnected = (disconnected) =>
  api.put('/mirror/woo-disconnected', { disconnected }).then((r) => r.data);

// ─── Custom domains (connect your own domain to the storefront) ───
export const fetchCustomDomains = () =>
  api.get('/domains').then((r) => r.data);
export const addCustomDomain = (hostname) =>
  api.post('/domains', { hostname }).then((r) => r.data);
export const verifyCustomDomain = (id) =>
  api.post(`/domains/${id}/verify`).then((r) => r.data);
export const removeCustomDomain = (id) =>
  api.delete(`/domains/${id}`).then((r) => r.data);

// DB-first write-back queue (changes waiting to be pushed to Woo).
export const fetchWritebackStatus = () =>
  api.get('/mirror/writeback/status').then((r) => r.data);
export const retryWriteback = () =>
  api.post('/mirror/writeback/retry').then((r) => r.data);
export const drainWriteback = () =>
  api.post('/mirror/writeback/drain').then((r) => r.data);

// ─── Storefront page content ──────────────────────────────────────
export const listStorefrontPages = () =>
  api.get('/page-content').then((r) => r.data);
export const fetchStorefrontPage = (slug) =>
  api.get(`/page-content/${encodeURIComponent(slug)}`).then((r) => r.data);
// All page schemas — used by the editor to find which other pages
// share a section (for "Copy from another page").
export const fetchStorefrontPageSchemas = () =>
  api.get('/page-content/_schemas').then((r) => r.data);
// The merchant's age "pages" (parent age categories), for the
// per-age banner picker on the Shop by Age editor.
export const fetchAgePages = () =>
  api.get('/page-content/_age-pages').then((r) => r.data);

// ── SEO dashboard + AI ──────────────────────────────────────────
export const fetchSeoOverview = () => api.get('/seo').then((r) => r.data);
export const savePageSeo = (slug, seo) =>
  api.put(`/seo/${encodeURIComponent(slug)}`, { seo }).then((r) => r.data);
export const suggestPageSeo = (slug) =>
  api.post(`/seo/${encodeURIComponent(slug)}/suggest`).then((r) => r.data);
export const fetchSeoSpeed = (payload = {}) =>
  api.post('/seo/speed', payload).then((r) => r.data);
export const analyzeSeoSpeed = (result) =>
  api.post('/seo/speed/analyze', { result }).then((r) => r.data);
// Generate / improve copy for one page-editor field with AI.
export const writePageCopy = (payload) =>
  api.post('/seo/write', payload).then((r) => r.data);
// AI-generate SEO-friendly Bangla content for a field from its English source.
export const translateFieldToBangla = (payload) =>
  api.post('/seo/translate-bn', payload).then((r) => r.data);
// AI-generate the store-wide SEO defaults (title/description/keywords).
export const suggestStoreSeoDefaults = () =>
  api.post('/seo/defaults/suggest').then((r) => r.data);

// ── Tracking & Analytics setup assistant ─────────────────────────
// Pulls tracking IDs/secrets out of a pasted script/snippet (regex
// first, AI fallback). Returns only the fields it actually found.
export const extractTrackingKeys = (text) =>
  api.post('/tracking-setup/extract', { text }).then((r) => r.data);
// Free-form "ask anything" tracking setup helper.
export const askTrackingAssistant = (question, history) =>
  api.post('/tracking-setup/ask', { question, history }).then((r) => r.data);

// ── AI business analysis (button-triggered) ─────────────────────
export const fetchAnalysisContext = () =>
  api.get('/ai-analysis/context').then((r) => r.data);
export const runAiAnalysis = (kind) =>
  api.post(`/ai-analysis/${kind}`).then((r) => r.data);
export const savePageContent = (slug, payload) =>
  api.put(`/page-content/${encodeURIComponent(slug)}`, payload).then((r) => r.data);
export const createCustomPage = (payload) =>
  api.post('/page-content', payload).then((r) => r.data);
export const deleteCustomPage = (slug) =>
  api.delete(`/page-content/${encodeURIComponent(slug)}`).then((r) => r.data);
// Uploads a page image to our own server, returns { url }.
export const uploadPageImage = (file) => {
  const fd = new FormData();
  fd.append('file', file);
  return api
    .post('/page-content/_upload-image', fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
    .then((r) => r.data);
};
// Imports an image from a remote link (direct URL or a Google Drive /
// Dropbox / OneDrive share link) and re-hosts it on our server.
// `token` + `fileId` are supplied by the Google Drive picker for
// private files. Returns { url }.
export const importPageImage = ({ url, token, fileId } = {}) =>
  api
    .post('/page-content/_import-image', { url, token, fileId })
    .then((r) => r.data);
// Deletes a stored page image from our server (no-op for external URLs).
export const deletePageImage = (url) =>
  api
    .delete('/page-content/_image', { params: { url } })
    .then((r) => r.data);

// ── Blog (portal CRUD + comment moderation) ─────────────────────
export const listBlogPosts = (params = {}) =>
  api.get('/blog-posts', { params }).then((r) => r.data);
export const getBlogPost = (id) =>
  api.get(`/blog-posts/${id}`).then((r) => r.data);
export const createBlogPost = (payload) =>
  api.post('/blog-posts', payload).then((r) => r.data);
export const generateBlogPost = (payload) =>
  api.post('/blog-posts/generate', payload).then((r) => r.data);
export const updateBlogPost = (id, payload) =>
  api.put(`/blog-posts/${id}`, payload).then((r) => r.data);
export const deleteBlogPost = (id) =>
  api.delete(`/blog-posts/${id}`).then((r) => r.data);
export const listBlogCategories = () =>
  api.get('/blog-posts/categories').then((r) => r.data);
// Comment moderation
export const listBlogComments = (params = {}) =>
  api.get('/blog-posts/comments', { params }).then((r) => r.data);
export const moderateBlogComment = (id, status) =>
  api.put(`/blog-posts/comments/${id}`, { status }).then((r) => r.data);
export const deleteBlogComment = (id) =>
  api.delete(`/blog-posts/comments/${id}`).then((r) => r.data);
