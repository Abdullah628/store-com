import { logger } from '../utils/logger.js';

export function notFound(req, res, next) {
  res.status(404).json({ error: 'Not Found', path: req.originalUrl });
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  // If this came from an upstream API failure (axios), don't blindly
  // forward the upstream status — translate auth-style upstream failures
  // (401/403) to a gateway error so our own auth layer doesn't trip the
  // frontend's "logout on 401" behaviour. Other upstream codes pass
  // through so 404s, 422s, etc. surface as expected.
  const upstream = err.response?.status;
  let status;
  if (err.status) {
    status = err.status;
  } else if (upstream === 401 || upstream === 403) {
    status = 502; // Bad Gateway — upstream auth problem, not ours
  } else if (upstream) {
    status = upstream;
  } else {
    status = 500;
  }

  const upstreamData = err.response?.data;
  const upstreamMessage = upstreamData?.message || upstreamData?.error;
  // Pathao (and other Laravel-style APIs) return field-level validation
  // failures under `errors`. Forward them so the client can see which
  // field is invalid instead of a bare "Request failed with status 422".
  const upstreamErrors = upstreamData?.errors;
  let message = err.message || 'Internal Server Error';
  if (upstream === 401 || upstream === 403) {
    message = `Upstream authentication failed (${upstream}): ${upstreamMessage || 'check credentials'}`;
  } else if (upstreamMessage) {
    message = upstreamMessage;
  }

  logger.error(`[${status}] ${req.method} ${req.originalUrl} - ${message}`);
  if (upstreamData) logger.error('upstream payload:', JSON.stringify(upstreamData));
  res.status(status).json({
    error: message,
    ...(upstream && { upstreamStatus: upstream }),
    ...(upstreamErrors && { upstreamErrors }),
    ...(process.env.NODE_ENV !== 'production' && { stack: err.stack }),
  });
}
