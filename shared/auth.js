import jwt from 'jsonwebtoken';
import bcrypt from 'bcrypt';
import crypto from 'crypto';
import config from './config.js';

class AuthManager {
  constructor() {
    this.jwtSecret = config.getEnvVar('JWT_SECRET', this.generateSecret());
    this.jwtExpiresIn = config.getEnvVar('JWT_EXPIRES_IN', '24h');
    this.refreshTokenExpiresIn = config.getEnvVar('REFRESH_TOKEN_EXPIRES_IN', '7d');
    this.bcryptRounds = 12;
  }

  generateSecret() {
    return crypto.randomBytes(64).toString('hex');
  }

  // Password hashing
  async hashPassword(password) {
    try {
      return await bcrypt.hash(password, this.bcryptRounds);
    } catch (error) {
      throw new Error('Password hashing failed');
    }
  }

  async verifyPassword(password, hashedPassword) {
    try {
      return await bcrypt.compare(password, hashedPassword);
    } catch (error) {
      throw new Error('Password verification failed');
    }
  }

  // JWT token generation
  generateAccessToken(payload) {
    try {
      return jwt.sign(payload, this.jwtSecret, {
        expiresIn: this.jwtExpiresIn,
        issuer: 'realeyes-api',
        audience: 'realeyes-clients'
      });
    } catch (error) {
      throw new Error('Access token generation failed');
    }
  }

  generateRefreshToken() {
    return crypto.randomBytes(32).toString('hex');
  }

  generateTokenPair(user) {
    const payload = {
      userId: user.id,
      email: user.email,
      role: user.role || 'user',
      permissions: user.permissions || []
    };

    const accessToken = this.generateAccessToken(payload);
    const refreshToken = this.generateRefreshToken();

    return {
      accessToken,
      refreshToken,
      expiresIn: this.parseExpiration(this.jwtExpiresIn)
    };
  }

  parseExpiration(expiresIn) {
    const unit = expiresIn.slice(-1);
    const value = parseInt(expiresIn.slice(0, -1));
    
    switch (unit) {
      case 's': return value * 1000;
      case 'm': return value * 60 * 1000;
      case 'h': return value * 60 * 60 * 1000;
      case 'd': return value * 24 * 60 * 60 * 1000;
      default: return 24 * 60 * 60 * 1000; // Default to 24 hours
    }
  }

  // Token verification
  verifyAccessToken(token) {
    try {
      return jwt.verify(token, this.jwtSecret, {
        issuer: 'realeyes-api',
        audience: 'realeyes-clients'
      });
    } catch (error) {
      if (error.name === 'TokenExpiredError') {
        throw new Error('Token expired');
      } else if (error.name === 'JsonWebTokenError') {
        throw new Error('Invalid token');
      } else {
        throw new Error('Token verification failed');
      }
    }
  }

  // API Key generation
  generateApiKey() {
    const prefix = 'rk_';
    const randomPart = crypto.randomBytes(32).toString('hex');
    return prefix + randomPart;
  }

  generateApiKeySecret() {
    return crypto.randomBytes(64).toString('hex');
  }

  // Permission checking
  hasPermission(userPermissions, requiredPermission) {
    if (!userPermissions || !Array.isArray(userPermissions)) {
      return false;
    }

    // Admin has all permissions
    if (userPermissions.includes('admin')) {
      return true;
    }

    return userPermissions.includes(requiredPermission);
  }

  hasRole(userRole, requiredRole) {
    const roleHierarchy = {
      'admin': 3,
      'moderator': 2,
      'user': 1,
      'guest': 0
    };

    const userLevel = roleHierarchy[userRole] || 0;
    const requiredLevel = roleHierarchy[requiredRole] || 0;

    return userLevel >= requiredLevel;
  }
}

class AuthMiddleware {
  constructor(authManager) {
    this.auth = authManager;
  }

  // JWT Authentication Middleware
  authenticateToken(req, res, next) {
    try {
      const authHeader = req.headers.authorization;
      
      if (!authHeader) {
        return res.status(401).json({
          error: true,
          code: 'AUTH_REQUIRED',
          message: 'Authorization header required',
          timestamp: new Date().toISOString()
        });
      }

      const token = authHeader.startsWith('Bearer ') 
        ? authHeader.slice(7) 
        : authHeader;

      if (!token) {
        return res.status(401).json({
          error: true,
          code: 'INVALID_TOKEN_FORMAT',
          message: 'Invalid token format. Expected: Bearer <token>',
          timestamp: new Date().toISOString()
        });
      }

      const decoded = this.auth.verifyAccessToken(token);
      req.user = decoded;
      next();

    } catch (error) {
      let statusCode = 401;
      let errorCode = 'AUTH_FAILED';

      if (error.message === 'Token expired') {
        errorCode = 'TOKEN_EXPIRED';
      } else if (error.message === 'Invalid token') {
        errorCode = 'INVALID_TOKEN';
      }

      return res.status(statusCode).json({
        error: true,
        code: errorCode,
        message: error.message,
        timestamp: new Date().toISOString()
      });
    }
  }

  // API Key Authentication Middleware
  authenticateApiKey(req, res, next) {
    try {
      const apiKey = req.headers['x-api-key'];
      
      if (!apiKey) {
        return res.status(401).json({
          error: true,
          code: 'API_KEY_REQUIRED',
          message: 'API key required in X-API-Key header',
          timestamp: new Date().toISOString()
        });
      }

      // TODO: Verify API key against database
      // For now, we'll use a simple validation
      if (!apiKey.startsWith('rk_') || apiKey.length !== 65) {
        return res.status(401).json({
          error: true,
          code: 'INVALID_API_KEY',
          message: 'Invalid API key format',
          timestamp: new Date().toISOString()
        });
      }

      // TODO: Load user from API key
      req.user = {
        id: 'api-user',
        role: 'user',
        authMethod: 'api_key',
        apiKey: apiKey
      };

      next();

    } catch (error) {
      return res.status(401).json({
        error: true,
        code: 'API_KEY_AUTH_FAILED',
        message: 'API key authentication failed',
        timestamp: new Date().toISOString()
      });
    }
  }

  // Flexible authentication (JWT or API Key)
  authenticate(req, res, next) {
    const authHeader = req.headers.authorization;
    const apiKey = req.headers['x-api-key'];

    if (authHeader && authHeader.startsWith('Bearer ')) {
      return this.authenticateToken(req, res, next);
    } else if (apiKey) {
      return this.authenticateApiKey(req, res, next);
    } else {
      return res.status(401).json({
        error: true,
        code: 'AUTH_REQUIRED',
        message: 'Authentication required. Provide Bearer token or API key',
        timestamp: new Date().toISOString()
      });
    }
  }

  // Permission-based authorization
  requirePermission(permission) {
    return (req, res, next) => {
      if (!req.user) {
        return res.status(401).json({
          error: true,
          code: 'AUTH_REQUIRED',
          message: 'Authentication required',
          timestamp: new Date().toISOString()
        });
      }

      if (!this.auth.hasPermission(req.user.permissions, permission)) {
        return res.status(403).json({
          error: true,
          code: 'INSUFFICIENT_PERMISSIONS',
          message: `Permission required: ${permission}`,
          timestamp: new Date().toISOString()
        });
      }

      next();
    };
  }

  // Role-based authorization
  requireRole(role) {
    return (req, res, next) => {
      if (!req.user) {
        return res.status(401).json({
          error: true,
          code: 'AUTH_REQUIRED',
          message: 'Authentication required',
          timestamp: new Date().toISOString()
        });
      }

      if (!this.auth.hasRole(req.user.role, role)) {
        return res.status(403).json({
          error: true,
          code: 'INSUFFICIENT_ROLE',
          message: `Role required: ${role}`,
          timestamp: new Date().toISOString()
        });
      }

      next();
    };
  }

  // Optional authentication (doesn't fail if no auth)
  optionalAuth(req, res, next) {
    const authHeader = req.headers.authorization;
    const apiKey = req.headers['x-api-key'];

    if (authHeader && authHeader.startsWith('Bearer ')) {
      try {
        const token = authHeader.slice(7);
        const decoded = this.auth.verifyAccessToken(token);
        req.user = decoded;
      } catch (error) {
        // Ignore auth errors for optional auth
      }
    } else if (apiKey) {
      try {
        // TODO: Verify API key
        req.user = {
          id: 'api-user',
          role: 'user',
          authMethod: 'api_key',
          apiKey: apiKey
        };
      } catch (error) {
        // Ignore auth errors for optional auth
      }
    }

    next();
  }
}

// Create instances
const authManager = new AuthManager();
const authMiddleware = new AuthMiddleware(authManager);

export {
  AuthManager,
  AuthMiddleware,
  authManager,
  authMiddleware
};

export default authManager;
