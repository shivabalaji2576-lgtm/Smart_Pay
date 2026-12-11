const ApiError = require('../utils/ApiError');
const { logger } = require('../config/logger');
const env = require('../config/env');

/**
 * Module 5: Middleware, Security Enforcement, Error Handling & Logging
 * Pure Express custom middleware (zero external helmet/rate-limit dependencies).
 */

function securityHeaders(_req, res, next) {
  res.removeHeader('X-Powered-By');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  next();
}

function stripDangerousKeysAndXss(value) {
  if (typeof value === 'string') {
    return value
      .replace(/<\s*script[^>]*>.*?<\s*\/\s*script\s*>/gis, '')
      .replace(/javascript:/gi, '');
  }
  if (Array.isArray(value)) {
    return value.map(stripDangerousKeysAndXss);
  }
  if (value && typeof value === 'object') {
    const clean = {};
    for (const [key, val] of Object.entries(value)) {
      if (key.startsWith('$') || key.includes('.')) {
        continue;
      }
      clean[key] = stripDangerousKeysAndXss(val);
    }
    return clean;
  }
  return value;
}

function sanitizeRequest(req, _res, next) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    req.body = stripDangerousKeysAndXss(req.body);
  }
  if (req.params && typeof req.params === 'object') {
    for (const key of Object.keys(req.params)) {
      req.params[key] = stripDangerousKeysAndXss(req.params[key]);
    }
  }
  if (req.query && typeof req.query === 'object') {
    for (const key of Object.keys(req.query)) {
      if (key.startsWith('$') || key.includes('.')) {
        delete req.query[key];
      } else {
        req.query[key] = stripDangerousKeysAndXss(req.query[key]);
      }
    }
  }
  next();
}

function createRateLimiter({ windowMs, max, code, message }) {
  const hits = new Map();

  return (req, res, next) => {
    const now = Date.now();
    const key = req.ip || req.socket?.remoteAddress || 'global';
    const record = hits.get(key);

    if (!record || record.resetAt <= now) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }

    record.count += 1;
    if (record.count > max) {
      res.setHeader('Retry-After', String(Math.ceil((record.resetAt - now) / 1000)));
      return res.status(429).json({
        success: false,
        code,
        message,
      });
    }

    if (hits.size > 5000) {
      for (const [k, entry] of hits.entries()) {
        if (entry.resetAt <= now) hits.delete(k);
      }
    }
    next();
  };
}

const apiRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: env.nodeEnv === 'test' ? 2000 : 300,
  code: 'RATE_LIMIT_EXCEEDED',
  message: 'Too many requests. Please try again later.',
});

const authRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: env.nodeEnv === 'test' ? 500 : 30,
  code: 'AUTH_RATE_LIMIT_EXCEEDED',
  message: 'Too many authentication attempts. Please wait before trying again.',
});

const pinRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: env.nodeEnv === 'test' ? 500 : 25,
  code: 'PIN_RATE_LIMIT_EXCEEDED',
  message: 'Too many transaction PIN attempts. Please wait before trying again.',
});

function notFoundHandler(req, _res, next) {
  next(new ApiError(404, `Route not found: ${req.method} ${req.originalUrl}`, 'NOT_FOUND'));
}

function errorHandler(err, req, res, _next) {
  let statusCode = err.statusCode || 500;
  let code = err.code || 'INTERNAL_ERROR';
  let message = err.message || 'An unexpected error occurred.';
  let details = err.details || null;

  if (err.name === 'ValidationError') {
    statusCode = 400;
    code = 'VALIDATION_ERROR';
    message = 'Database validation failed.';
    details = Object.values(err.errors || {}).map((e) => e.message);
  } else if (err.code === 11000) {
    statusCode = 409;
    code = 'DUPLICATE_RESOURCE';
    const fields = Object.keys(err.keyPattern || {});
    message = `Duplicate value for ${fields.join(', ') || 'resource'}.`;
  } else if (err.name === 'CastError') {
    statusCode = 400;
    code = 'INVALID_ID';
    message = 'Invalid resource identifier format.';
  }

  if (statusCode >= 500) {
    logger.error('Unhandled server error', {
      path: req.originalUrl,
      method: req.method,
      error: err.message,
      stack: env.nodeEnv === 'development' ? err.stack : undefined,
    });
    if (env.nodeEnv === 'production') {
      message = 'Internal server error.';
      details = null;
    }
  }

  res.status(statusCode).json({
    success: false,
    code,
    message,
    ...(details ? { details } : {}),
  });
}

module.exports = {
  securityHeaders,
  sanitizeRequest,
  createRateLimiter,
  apiRateLimiter,
  authRateLimiter,
  pinRateLimiter,
  notFoundHandler,
  errorHandler,
};
