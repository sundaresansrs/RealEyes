import crypto from 'crypto';
import cacheManager from './cache.js';
import { gatewayLogger } from './logger.js';

class CacheMiddleware {
  constructor(options = {}) {
    this.defaultTTL = options.ttl || 300; // 5 minutes default
    this.keyGenerator = options.keyGenerator || this.defaultKeyGenerator;
    this.cacheableStatusCodes = options.cacheableStatusCodes || [200];
    this.skipCache = options.skipCache || this.defaultSkipCache;
  }

  // Response caching middleware
  cache(options = {}) {
    const settings = { ttl: this.defaultTTL, ...options };

    return async (req, res, next) => {
      // Skip cache if conditions met
      if (this.skipCache(req, res)) {
        return next();
      }

      try {
        // Generate cache key
        const cacheKey = this.keyGenerator(req, settings.keyPrefix);
        
        // Try to get cached response
        const cached = await cacheManager.get(cacheKey);
        if (cached) {
          gatewayLogger.debug('Cache hit', { key: cacheKey });
          
          // Set cache headers
          res.set('X-Cache', 'HIT');
          res.set('X-Cache-Key', cacheKey);
          
          return res.json(cached);
        }

        // Cache miss - intercept response
        gatewayLogger.debug('Cache miss', { key: cacheKey });
        res.set('X-Cache', 'MISS');
        res.set('X-Cache-Key', cacheKey);

        // Store original res.json
        const originalJson = res.json;
        
        // Override res.json to cache response
        res.json = function(data) {
          // Only cache successful responses
          if (settings.cacheableStatusCodes.includes(res.statusCode)) {
            cacheManager.set(cacheKey, data, settings.ttl).catch(error => {
              gatewayLogger.error('Failed to cache response', { 
                key: cacheKey, 
                error: error.message 
              });
            });
          }
          
          return originalJson.call(this, data);
        };

        next();

      } catch (error) {
        gatewayLogger.error('Cache middleware error', { error: error.message });
        next(); // Fail open
      }
    };
  }

  // Model inference caching
  cacheModelResult(modelType, options = {}) {
    const settings = { ttl: 3600, ...options }; // 1 hour default for model results

    return async (req, res, next) => {
      try {
        // Generate input hash
        const inputHash = this.generateInputHash(req);
        const cacheKey = `model:${modelType}:${inputHash}`;

        // Try to get cached result
        const cached = await cacheManager.get(cacheKey);
        if (cached) {
          gatewayLogger.info('Model result cache hit', { 
            modelType, 
            inputHash: inputHash.substring(0, 8) 
          });
          
          res.set('X-Model-Cache', 'HIT');
          res.set('X-Model-Cache-Key', cacheKey);
          
          return res.json({
            success: true,
            data: cached,
            cached: true,
            timestamp: new Date().toISOString()
          });
        }

        // Cache miss - intercept response
        res.set('X-Model-Cache', 'MISS');
        res.set('X-Model-Cache-Key', cacheKey);

        const originalJson = res.json;
        res.json = function(data) {
          // Cache successful model results
          if (res.statusCode === 200 && data.success && data.data) {
            cacheManager.set(cacheKey, data.data, settings.tTL).catch(error => {
              gatewayLogger.error('Failed to cache model result', { 
                key: cacheKey, 
                error: error.message 
              });
            });
          }
          
          return originalJson.call(this, data);
        };

        next();

      } catch (error) {
        gatewayLogger.error('Model cache middleware error', { error: error.message });
        next();
      }
    };
  }

  // User session caching
  cacheUserSession(options = {}) {
    const settings = { ttl: 86400, ...options }; // 24 hours default

    return async (req, res, next) => {
      if (!req.user || !req.user.userId) {
        return next();
      }

      try {
        const cacheKey = `session:${req.user.userId}`;
        
        // Update session cache with last activity
        const sessionData = {
          userId: req.user.userId,
          email: req.user.email,
          role: req.user.role,
          lastActivity: new Date().toISOString(),
          ip: req.ip,
          userAgent: req.get('User-Agent')
        };

        cacheManager.set(cacheKey, sessionData, settings.ttl).catch(error => {
          gatewayLogger.error('Failed to cache user session', { 
            key: cacheKey, 
            error: error.message 
          });
        });

        next();

      } catch (error) {
        gatewayLogger.error('Session cache middleware error', { error: error.message });
        next();
      }
    };
  }

  // API rate limiting with cache
  cacheRateLimit(identifier, limit, windowMs) {
    return async (req, res, next) => {
      try {
        const key = `ratelimit:${identifier}`;
        const current = await cacheManager.get(key);
        const now = Date.now();
        const windowStart = now - windowMs;

        let requestCount = 0;
        
        if (current && current.windowStart > windowStart) {
          requestCount = current.count;
        }

        if (requestCount >= limit) {
          return res.status(429).json({
            error: true,
            code: 'RATE_LIMIT_EXCEEDED',
            message: 'Rate limit exceeded',
            retryAfter: Math.ceil(windowMs / 1000),
            timestamp: new Date().toISOString()
          });
        }

        // Update counter
        const newCount = requestCount + 1;
        await cacheManager.set(key, {
          count: newCount,
          windowStart: now
        }, Math.ceil(windowMs / 1000));

        // Set rate limit headers
        res.set({
          'X-RateLimit-Limit': limit,
          'X-RateLimit-Remaining': Math.max(0, limit - newCount),
          'X-RateLimit-Reset': new Date(now + windowMs).toISOString()
        });

        next();

      } catch (error) {
        gatewayLogger.error('Rate limit cache error', { error: error.message });
        next();
      }
    };
  }

  // Cache invalidation middleware
  invalidateCache(pattern) {
    return async (req, res, next) => {
      try {
        const deleted = await cacheManager.clearPattern(pattern);
        gatewayLogger.info('Cache invalidated', { pattern, deleted });
        
        res.set('X-Cache-Invalidated', pattern);
        next();

      } catch (error) {
        gatewayLogger.error('Cache invalidation error', { pattern, error: error.message });
        next();
      }
    };
  }

  // Default key generator
  defaultKeyGenerator(req, prefix = '') {
    const method = req.method;
    const url = req.originalUrl || req.url;
    const queryParams = JSON.stringify(req.query, Object.keys(req.query).sort());
    const userId = req.user?.userId || 'anonymous';
    
    const keyData = `${method}:${url}:${queryParams}:${userId}`;
    const hash = crypto.createHash('md5').update(keyData).digest('hex');
    
    return prefix ? `${prefix}:${hash}` : hash;
  }

  // Generate input hash for model caching
  generateInputHash(req) {
    let inputData = '';
    
    if (req.file) {
      // For file uploads, use file metadata
      inputData = `${req.file.originalname}:${req.file.size}:${req.file.mimetype}`;
    } else if (req.body && req.body.text) {
      // For text input
      inputData = req.body.text;
    } else if (req.body) {
      // For other JSON inputs
      inputData = JSON.stringify(req.body, Object.keys(req.body).sort());
    }
    
    return crypto.createHash('sha256').update(inputData).digest('hex');
  }

  // Default skip cache function
  defaultSkipCache(req, res) {
    // Skip caching for non-GET requests
    if (req.method !== 'GET') {
      return true;
    }

    // Skip if authorization header is present (authenticated requests)
    if (req.headers.authorization) {
      return true;
    }

    // Skip if no-cache header is present
    if (req.headers['cache-control'] === 'no-cache') {
      return true;
    }

    // Skip if response has cache-control: no-store
    const cacheControl = res.get('Cache-Control');
    if (cacheControl && cacheControl.includes('no-store')) {
      return true;
    }

    return false;
  }
}

// Predefined cache middleware instances
const cacheMiddleware = {
  // General response caching (5 minutes)
  short: new CacheMiddleware({ ttl: 300 }),
  
  // Longer caching for static data (1 hour)
  long: new CacheMiddleware({ ttl: 3600 }),
  
  // Model result caching (1 hour)
  model: new CacheMiddleware({ ttl: 3600 }),
  
  // User session caching (24 hours)
  session: new CacheMiddleware({ ttl: 86400 }),
  
  // API response caching (15 minutes)
  api: new CacheMiddleware({ ttl: 900 })
};

export {
  CacheMiddleware,
  cacheMiddleware
};

export default CacheMiddleware;
