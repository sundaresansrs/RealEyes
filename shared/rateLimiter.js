import databaseManager from './database.js';
import { gatewayLogger } from './logger.js';
import config from './config.js';

class RateLimiter {
  constructor(options = {}) {
    this.defaultLimits = {
      windowMs: 60 * 1000, // 1 minute
      max: 60, // 60 requests per minute
      message: 'Too many requests, please try again later',
      standardHeaders: true, // Return rate limit info in headers
      legacyHeaders: false, // Disable `X-RateLimit-*` headers
      ...options
    };
  }

  // Create rate limiting middleware
  create(options = {}) {
    const settings = { ...this.defaultLimits, ...options };

    return async (req, res, next) => {
      try {
        // Get identifier for rate limiting
        const identifier = this.getIdentifier(req, settings.keyGenerator);

        // Check rate limit
        const result = await databaseManager.checkRateLimit(
          identifier, 
          settings.max, 
          settings.windowMs
        );

        // Set rate limit headers
        if (settings.standardHeaders) {
          res.set({
            'RateLimit-Limit': settings.max,
            'RateLimit-Remaining': Math.max(0, result.remaining),
            'RateLimit-Reset': new Date(result.resetTime).toISOString()
          });
        }

        if (!result.allowed) {
          gatewayLogger.logSecurityEvent('rate_limit_exceeded', {
            identifier: identifier,
            ip: req.ip,
            userAgent: req.get('User-Agent'),
            url: req.url,
            method: req.method
          });

          return res.status(429).json({
            error: true,
            code: 'RATE_LIMIT_EXCEEDED',
            message: settings.message,
            retryAfter: Math.ceil((result.resetTime - Date.now()) / 1000),
            timestamp: new Date().toISOString()
          });
        }

        next();

      } catch (error) {
        gatewayLogger.error('Rate limiting error', { error: error.message });
        // Fail open - allow request if rate limiting fails
        next();
      }
    };
  }

  // Get identifier for rate limiting
  getIdentifier(req, keyGenerator) {
    if (keyGenerator && typeof keyGenerator === 'function') {
      return keyGenerator(req);
    }

    // Default: use user ID if authenticated, otherwise IP
    if (req.user && req.user.userId) {
      return `user:${req.user.userId}`;
    }

    return `ip:${req.ip || req.connection.remoteAddress}`;
  }

  // Rate limit by user ID
  byUser(options = {}) {
    return this.create({
      ...options,
      keyGenerator: (req) => {
        if (!req.user || !req.user.userId) {
          throw new Error('User authentication required for user-based rate limiting');
        }
        return `user:${req.user.userId}`;
      }
    });
  }

  // Rate limit by IP address
  byIP(options = {}) {
    return this.create({
      ...options,
      keyGenerator: (req) => `ip:${req.ip || req.connection.remoteAddress}`
    });
  }

  // Rate limit by API key
  byApiKey(options = {}) {
    return this.create({
      ...options,
      keyGenerator: (req) => {
        if (req.user && req.user.authMethod === 'api_key') {
          return `apikey:${req.user.apiKey}`;
        }
        return `ip:${req.ip || req.connection.remoteAddress}`;
      }
    });
  }

  // Different limits for different user roles
  byRole(roleLimits = {}) {
    return async (req, res, next) => {
      try {
        const userRole = req.user?.role || 'guest';
        const limits = roleLimits[userRole] || roleLimits.default || this.defaultLimits;

        const limiter = this.create(limits);
        return limiter(req, res, next);

      } catch (error) {
        gatewayLogger.error('Role-based rate limiting error', { error: error.message });
        next();
      }
    };
  }

  // Rate limit specific endpoints
  byEndpoint(endpointLimits = {}) {
    return async (req, res, next) => {
      try {
        const endpoint = `${req.method}:${req.route?.path || req.path}`;
        const limits = endpointLimits[endpoint] || this.defaultLimits;

        const limiter = this.create({
          ...limits,
          keyGenerator: (req) => {
            const identifier = this.getIdentifier(req);
            return `${identifier}:${endpoint}`;
          }
        });

        return limiter(req, res, next);

      } catch (error) {
        gatewayLogger.error('Endpoint-based rate limiting error', { error: error.message });
        next();
      }
    };
  }

  // Progressive rate limiting (stricter limits for repeated violations)
  progressive(options = {}) {
    const baseOptions = { ...this.defaultLimits, ...options };
    
    return async (req, res, next) => {
      try {
        const identifier = this.getIdentifier(req);
        
        // Check if user has recent violations
        const hasRecentViolations = await this.checkRecentViolations(identifier);
        
        let limits = baseOptions;
        if (hasRecentViolations) {
          // Apply stricter limits for violators
          limits = {
            ...baseOptions,
            max: Math.floor(baseOptions.max * 0.5), // 50% of normal limit
            windowMs: baseOptions.windowMs * 2 // Double the window
          };
        }

        const limiter = this.create(limits);
        return limiter(req, res, next);

      } catch (error) {
        gatewayLogger.error('Progressive rate limiting error', { error: error.message });
        next();
      }
    };
  }

  // Check for recent violations (would need additional database table)
  async checkRecentViolations(identifier) {
    try {
      // This would check a violations table in the database
      // For now, return false
      return false;
    } catch (error) {
      gatewayLogger.error('Error checking recent violations', { error: error.message });
      return false;
    }
  }

  // Rate limit for expensive operations (like model inference)
  forExpensiveOperations(options = {}) {
    const expensiveLimits = {
      windowMs: 60 * 1000, // 1 minute
      max: 10, // 10 expensive operations per minute
      ...options
    };

    return this.create({
      ...expensiveLimits,
      keyGenerator: (req) => {
        const identifier = this.getIdentifier(req);
        const operation = this.getOperationType(req);
        return `${identifier}:expensive:${operation}`;
      }
    });
  }

  // Determine operation type from request
  getOperationType(req) {
    if (req.path.includes('/predict') || req.path.includes('/classify')) {
      return 'inference';
    } else if (req.path.includes('/upload')) {
      return 'upload';
    } else if (req.path.includes('/analyze')) {
      return 'analysis';
    }
    return 'general';
  }

  // Rate limit for different media types
  byMediaType(mediaTypeLimits = {}) {
    return async (req, res, next) => {
      try {
        const mediaType = this.getMediaType(req);
        const limits = mediaTypeLimits[mediaType] || this.defaultLimits;

        const limiter = this.create({
          ...limits,
          keyGenerator: (req) => {
            const identifier = this.getIdentifier(req);
            return `${identifier}:media:${mediaType}`;
          }
        });

        return limiter(req, res, next);

      } catch (error) {
        gatewayLogger.error('Media type rate limiting error', { error: error.message });
        next();
      }
    };
  }

  // Get media type from request
  getMediaType(req) {
    if (req.file) {
      if (req.file.mimetype.startsWith('image/')) return 'image';
      if (req.file.mimetype.startsWith('video/')) return 'video';
      if (req.file.mimetype.startsWith('audio/')) return 'audio';
    }
    if (req.body && req.body.text) return 'text';
    return 'unknown';
  }
}

// Predefined rate limiters for different use cases
const rateLimiters = {
  // General API rate limiting
  general: new RateLimiter({
    windowMs: 60 * 1000, // 1 minute
    max: 100, // 100 requests per minute
    message: 'Rate limit exceeded. Please wait before making more requests.'
  }),

  // Authentication endpoints (stricter)
  auth: new RateLimiter({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 5, // 5 auth attempts per 15 minutes
    message: 'Too many authentication attempts. Please try again later.'
  }),

  // Model inference (expensive operations)
  inference: new RateLimiter({
    windowMs: 60 * 1000, // 1 minute
    max: 20, // 20 inferences per minute
    message: 'Rate limit exceeded for model inference. Please upgrade your plan for higher limits.'
  }),

  // File uploads
  upload: new RateLimiter({
    windowMs: 60 * 1000, // 1 minute
    max: 10, // 10 uploads per minute
    message: 'Upload rate limit exceeded. Please wait before uploading more files.'
  }),

  // API key usage
  apiKey: new RateLimiter({
    windowMs: 60 * 1000, // 1 minute
    max: 200, // 200 requests per minute for API keys
    message: 'API key rate limit exceeded.'
  })
};

export {
  RateLimiter,
  rateLimiters
};

export default RateLimiter;
