const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { logger } = require('../config/logger');

let ioInstance = null;

function initSocketServer(httpServer) {
  ioInstance = new Server(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (env.isCorsOriginAllowed(origin)) {
          return callback(null, true);
        }
        return callback(new Error(`Socket CORS origin denied: ${origin}`));
      },
      credentials: true,
    },
  });

  // Authenticate every socket connection via JWT before allowing room subscription
  ioInstance.use((socket, next) => {
    try {
      const token =
        socket.handshake.auth?.token ||
        (socket.handshake.headers?.authorization || '').replace(/^Bearer\s+/i, '');
      if (!token) {
        return next(new Error('Authentication token required for WebSocket connection'));
      }
      const decoded = jwt.verify(token, env.jwtAccessSecret);
      socket.userId = String(decoded.sub);
      socket.userRole = decoded.role;
      next();
    } catch {
      next(new Error('Invalid or expired WebSocket token'));
    }
  });

  ioInstance.on('connection', (socket) => {
    const privateRoom = `user:${socket.userId}`;
    socket.join(privateRoom);
    logger.debug('Authenticated socket joined private room', { userId: socket.userId });

    socket.on('disconnect', () => {
      logger.debug('Socket disconnected', { userId: socket.userId });
    });
  });

  return ioInstance;
}

function getIO() {
  return ioInstance;
}

/**
 * Emits a private event ONLY to the specific user's room.
 * Never broadcasts private financial notifications globally.
 */
function emitToUser(userId, eventName, payload) {
  if (!ioInstance || !userId) return false;
  ioInstance.to(`user:${String(userId)}`).emit(eventName, payload);
  return true;
}

module.exports = {
  initSocketServer,
  getIO,
  emitToUser,
};
