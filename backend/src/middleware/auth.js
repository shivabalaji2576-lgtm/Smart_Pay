const jwt = require('jsonwebtoken');
const env = require('../config/env');
const User = require('../models/User');
const ApiError = require('../utils/ApiError');

async function authenticate(req, _res, next) {
  try {
    let token = null;
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.slice(7).trim();
    } else if (req.cookies && req.cookies.accessToken) {
      token = req.cookies.accessToken;
    }

    if (!token) {
      throw new ApiError(401, 'Authentication required.', 'UNAUTHORIZED');
    }

    let decoded;
    try {
      decoded = jwt.verify(token, env.jwtAccessSecret);
    } catch (err) {
      const msg = err.name === 'TokenExpiredError' ? 'Access token expired.' : 'Invalid access token.';
      throw new ApiError(401, msg, 'TOKEN_INVALID');
    }

    const user = await User.findById(decoded.sub);
    if (!user || user.status === 'DELETED' || user.status === 'SUSPENDED') {
      throw new ApiError(401, 'Account unavailable or suspended.', 'ACCOUNT_UNAVAILABLE');
    }

    req.user = user;
    req.authSessionId = decoded.sid || null;
    next();
  } catch (err) {
    next(err);
  }
}

function authorize(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new ApiError(401, 'Authentication required.', 'UNAUTHORIZED'));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(new ApiError(403, 'You do not have permission to perform this action.', 'FORBIDDEN'));
    }
    next();
  };
}

module.exports = {
  authenticate,
  authorize,
};
