import Redis from 'ioredis';
import { gatewayLogger } from './logger.js';
import config from './config.js';

class CacheManager {
  constructor(options = {}) {
    this.redis = null;
    this.connected = false;
    this.defaultTTL = 3600; // 1 hour
    this.keyPrefix = config.getEnvVar('CACHE_PREFIX', 'realeyes:');
    
    // Redis configuration
    this.redisConfig = {
      host: config.getEnvVar('REDIS_HOST', 'localhost'),
      port: parseInt(config.getEnvVar('REDIS_PORT', '6379')),
      password: config.getEnvVar('REDIS_PASSWORD', undefined),
      db: parseInt(config.getEnvVar('REDIS_DB', '0')),
      retryDelayOnFailover: 100,
      maxRetriesPerRequest: 3,
      lazyConnect: true,
      ...options
    };
  }

  async connect() {
    try {
      this.redis = new Redis(this.redisConfig);

      // Event handlers
      this.redis.on('connect', () => {
        this.connected = true;
        gatewayLogger.info('Redis connected successfully');
      });

      this.redis.on('error', (error) => {
        this.connected = false;
        gatewayLogger.error('Redis connection error', { error: error.message });
      });

      this.redis.on('close', () => {
        this.connected = false;
        gatewayLogger.warn('Redis connection closed');
      });

      this.redis.on('reconnecting', () => {
        gatewayLogger.info('Redis reconnecting...');
      });

      // Test connection
      await this.redis.ping();
      
      gatewayLogger.info('Cache manager initialized', {
        host: this.redisConfig.host,
        port: this.redisConfig.port,
        db: this.redisConfig.db
      });

    } catch (error) {
      gatewayLogger.error('Failed to connect to Redis', { error: error.message });
      // Don't throw error - allow application to run without cache
      this.connected = false;
    }
  }

  async disconnect() {
    if (this.redis) {
      await this.redis.quit();
      this.redis = null;
      this.connected = false;
    }
  }

  // Basic cache operations
  async set(key, value, ttl = this.defaultTTL) {
    if (!this.connected) {
      gatewayLogger.debug('Cache not connected, skipping set operation', { key });
      return false;
    }

    try {
      const serializedValue = JSON.stringify(value);
      const cacheKey = this.keyPrefix + key;
      
      if (ttl > 0) {
        await this.redis.setex(cacheKey, ttl, serializedValue);
      } else {
        await this.redis.set(cacheKey, serializedValue);
      }
      
      gatewayLogger.debug('Cache set successful', { key, ttl });
      return true;

    } catch (error) {
      gatewayLogger.error('Cache set failed', { key, error: error.message });
      return false;
    }
  }

  async get(key) {
    if (!this.connected) {
      gatewayLogger.debug('Cache not connected, skipping get operation', { key });
      return null;
    }

    try {
      const cacheKey = this.keyPrefix + key;
      const value = await this.redis.get(cacheKey);
      
      if (value === null) {
        gatewayLogger.debug('Cache miss', { key });
        return null;
      }

      const parsedValue = JSON.parse(value);
      gatewayLogger.debug('Cache hit', { key });
      return parsedValue;

    } catch (error) {
      gatewayLogger.error('Cache get failed', { key, error: error.message });
      return null;
    }
  }

  async del(key) {
    if (!this.connected) {
      return false;
    }

    try {
      const cacheKey = this.keyPrefix + key;
      const result = await this.redis.del(cacheKey);
      
      gatewayLogger.debug('Cache delete', { key, deleted: result > 0 });
      return result > 0;

    } catch (error) {
      gatewayLogger.error('Cache delete failed', { key, error: error.message });
      return false;
    }
  }

  async exists(key) {
    if (!this.connected) {
      return false;
    }

    try {
      const cacheKey = this.keyPrefix + key;
      const result = await this.redis.exists(cacheKey);
      return result > 0;

    } catch (error) {
      gatewayLogger.error('Cache exists check failed', { key, error: error.message });
      return false;
    }
  }

  async expire(key, ttl) {
    if (!this.connected) {
      return false;
    }

    try {
      const cacheKey = this.keyPrefix + key;
      const result = await this.redis.expire(cacheKey, ttl);
      return result;

    } catch (error) {
      gatewayLogger.error('Cache expire failed', { key, error: error.message });
      return false;
    }
  }

  // Advanced cache operations
  async getOrSet(key, fetchFn, ttl = this.defaultTTL) {
    try {
      // Try to get from cache first
      let cached = await this.get(key);
      if (cached !== null) {
        return cached;
      }

      // Cache miss, fetch data
      gatewayLogger.debug('Cache miss, fetching data', { key });
      const data = await fetchFn();

      // Set in cache
      await this.set(key, data, ttl);

      return data;

    } catch (error) {
      gatewayLogger.error('Cache getOrSet failed', { key, error: error.message });
      throw error;
    }
  }

  // Batch operations
  async mget(keys) {
    if (!this.connected || keys.length === 0) {
      return [];
    }

    try {
      const cacheKeys = keys.map(key => this.keyPrefix + key);
      const values = await this.redis.mget(cacheKeys);
      
      const results = [];
      for (let i = 0; i < values.length; i++) {
        if (values[i] === null) {
          results.push(null);
        } else {
          try {
            results.push(JSON.parse(values[i]));
          } catch (parseError) {
            gatewayLogger.error('Failed to parse cached value', { 
              key: keys[i], 
              error: parseError.message 
            });
            results.push(null);
          }
        }
      }

      return results;

    } catch (error) {
      gatewayLogger.error('Cache mget failed', { keys, error: error.message });
      return new Array(keys.length).fill(null);
    }
  }

  async mset(keyValuePairs, ttl = this.defaultTTL) {
    if (!this.connected || keyValuePairs.length === 0) {
      return false;
    }

    try {
      const pipeline = this.redis.pipeline();
      
      for (const [key, value] of keyValuePairs) {
        const cacheKey = this.keyPrefix + key;
        const serializedValue = JSON.stringify(value);
        
        if (ttl > 0) {
          pipeline.setex(cacheKey, ttl, serializedValue);
        } else {
          pipeline.set(cacheKey, serializedValue);
        }
      }

      const results = await pipeline.exec();
      const success = results.every(([err]) => !err);
      
      gatewayLogger.debug('Cache mset completed', { 
        pairs: keyValuePairs.length, 
        success 
      });
      
      return success;

    } catch (error) {
      gatewayLogger.error('Cache mset failed', { 
        pairs: keyValuePairs.length, 
        error: error.message 
      });
      return false;
    }
  }

  // Cache utilities
  async increment(key, amount = 1) {
    if (!this.connected) {
      return 0;
    }

    try {
      const cacheKey = this.keyPrefix + key;
      const result = await this.redis.incrby(cacheKey, amount);
      return result;

    } catch (error) {
      gatewayLogger.error('Cache increment failed', { key, error: error.message });
      return 0;
    }
  }

  async decrement(key, amount = 1) {
    if (!this.connected) {
      return 0;
    }

    try {
      const cacheKey = this.keyPrefix + key;
      const result = await this.redis.decrby(cacheKey, amount);
      return result;

    } catch (error) {
      gatewayLogger.error('Cache decrement failed', { key, error: error.message });
      return 0;
    }
  }

  // Pattern-based operations
  async keys(pattern) {
    if (!this.connected) {
      return [];
    }

    try {
      const cachePattern = this.keyPrefix + pattern;
      const keys = await this.redis.keys(cachePattern);
      
      // Remove prefix from returned keys
      return keys.map(key => key.substring(this.keyPrefix.length));

    } catch (error) {
      gatewayLogger.error('Cache keys failed', { pattern, error: error.message });
      return [];
    }
  }

  async clearPattern(pattern) {
    if (!this.connected) {
      return 0;
    }

    try {
      const cachePattern = this.keyPrefix + pattern;
      const keys = await this.redis.keys(cachePattern);
      
      if (keys.length === 0) {
        return 0;
      }

      const result = await this.redis.del(...keys);
      gatewayLogger.info('Cache pattern cleared', { pattern, deleted: result });
      
      return result;

    } catch (error) {
      gatewayLogger.error('Cache clear pattern failed', { pattern, error: error.message });
      return 0;
    }
  }

  // Health check
  async healthCheck() {
    try {
      if (!this.connected || !this.redis) {
        return { status: 'unhealthy', connected: false };
      }

      const start = Date.now();
      await this.redis.ping();
      const latency = Date.now() - start;

      const info = await this.redis.info('memory');
      const memoryUsed = this.parseMemoryInfo(info);

      return {
        status: 'healthy',
        connected: true,
        latency: `${latency}ms`,
        memory: memoryUsed,
        config: {
          host: this.redisConfig.host,
          port: this.redisConfig.port,
          db: this.redisConfig.db
        }
      };

    } catch (error) {
      return {
        status: 'unhealthy',
        connected: false,
        error: error.message
      };
    }
  }

  parseMemoryInfo(info) {
    try {
      const lines = info.split('\r\n');
      const memoryData = {};
      
      for (const line of lines) {
        if (line.startsWith('used_memory_human:')) {
          memoryData.used = line.split(':')[1];
        } else if (line.startsWith('used_memory_peak_human:')) {
          memoryData.peak = line.split(':')[1];
        }
      }
      
      return memoryData;

    } catch (error) {
      return { used: 'unknown', peak: 'unknown' };
    }
  }

  // Model result caching
  async cacheModelResult(modelType, inputHash, result, ttl = 3600) {
    const key = `model:${modelType}:${inputHash}`;
    return await this.set(key, result, ttl);
  }

  async getModelResult(modelType, inputHash) {
    const key = `model:${modelType}:${inputHash}`;
    return await this.get(key);
  }

  // User session caching
  async cacheUserSession(userId, sessionData, ttl = 86400) {
    const key = `session:${userId}`;
    return await this.set(key, sessionData, ttl);
  }

  async getUserSession(userId) {
    const key = `session:${userId}`;
    return await this.get(key);
  }

  async clearUserSession(userId) {
    const key = `session:${userId}`;
    return await this.del(key);
  }

  // API response caching
  async cacheApiResponse(endpoint, params, response, ttl = 300) {
    const paramsHash = this.hashParams(params);
    const key = `api:${endpoint}:${paramsHash}`;
    return await this.set(key, response, ttl);
  }

  async getApiResponse(endpoint, params) {
    const paramsHash = this.hashParams(params);
    const key = `api:${endpoint}:${paramsHash}`;
    return await this.get(key);
  }

  hashParams(params) {
    // Simple hash function for parameters
    const str = JSON.stringify(params, Object.keys(params).sort());
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash; // Convert to 32-bit integer
    }
    return Math.abs(hash).toString(36);
  }
}

// Create singleton instance
const cacheManager = new CacheManager();

export {
  CacheManager,
  cacheManager
};

export default cacheManager;
