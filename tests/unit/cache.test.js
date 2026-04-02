import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import cacheManager from '../../shared/cache.js';

// Mock Redis
jest.mock('ioredis', () => {
  return jest.fn().mockImplementation(() => ({
    on: jest.fn(),
    ping: jest.fn().mockResolvedValue('PONG'),
    get: jest.fn(),
    set: jest.fn(),
    setex: jest.fn(),
    del: jest.fn(),
    exists: jest.fn(),
    expire: jest.fn(),
    mget: jest.fn(),
    pipeline: jest.fn().mockReturnValue({
      exec: jest.fn().mockResolvedValue([]),
      setex: jest.fn(),
      set: jest.fn()
    }),
    keys: jest.fn(),
    incrby: jest.fn(),
    decrby: jest.fn(),
    info: jest.fn().mockResolvedValue('used_memory_human:1.5M\r\nused_memory_peak_human:2M\r\n')
  }));
});

describe('Cache Manager', () => {
  beforeEach(() => {
    cacheManager.connected = true;
    cacheManager.redis = {
      get: jest.fn(),
      set: jest.fn(),
      setex: jest.fn(),
      del: jest.fn(),
      exists: jest.fn(),
      expire: jest.fn(),
      mget: jest.fn(),
      pipeline: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue([]),
        setex: jest.fn(),
        set: jest.fn()
      }),
      keys: jest.fn(),
      incrby: jest.fn(),
      decrby: jest.fn(),
      info: jest.fn().mockResolvedValue('used_memory_human:1.5M\r\nused_memory_peak_human:2M\r\n')
    };
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('Basic Operations', () => {
    it('should set value with default TTL', async () => {
      const key = 'test-key';
      const value = { test: 'data' };
      
      const result = await cacheManager.set(key, value);
      
      expect(result).toBe(true);
      expect(cacheManager.redis.setex).toHaveBeenCalledWith(
        'realeyes:test-key',
        3600,
        JSON.stringify(value)
      );
    });

    it('should set value with custom TTL', async () => {
      const key = 'test-key';
      const value = { test: 'data' };
      const ttl = 1800;
      
      const result = await cacheManager.set(key, value, ttl);
      
      expect(result).toBe(true);
      expect(cacheManager.redis.setex).toHaveBeenCalledWith(
        'realeyes:test-key',
        ttl,
        JSON.stringify(value)
      );
    });

    it('should get existing value', async () => {
      const key = 'test-key';
      const value = { test: 'data' };
      
      cacheManager.redis.get.mockResolvedValue(JSON.stringify(value));
      
      const result = await cacheManager.get(key);
      
      expect(result).toEqual(value);
      expect(cacheManager.redis.get).toHaveBeenCalledWith('realeyes:test-key');
    });

    it('should return null for non-existing key', async () => {
      const key = 'non-existing-key';
      
      cacheManager.redis.get.mockResolvedValue(null);
      
      const result = await cacheManager.get(key);
      
      expect(result).toBeNull();
      expect(cacheManager.redis.get).toHaveBeenCalledWith('realeyes:non-existing-key');
    });

    it('should delete existing key', async () => {
      const key = 'test-key';
      
      cacheManager.redis.del.mockResolvedValue(1);
      
      const result = await cacheManager.del(key);
      
      expect(result).toBe(true);
      expect(cacheManager.redis.del).toHaveBeenCalledWith('realeyes:test-key');
    });

    it('should check key existence', async () => {
      const key = 'test-key';
      
      cacheManager.redis.exists.mockResolvedValue(1);
      
      const result = await cacheManager.exists(key);
      
      expect(result).toBe(true);
      expect(cacheManager.redis.exists).toHaveBeenCalledWith('realeyes:test-key');
    });
  });

  describe('Advanced Operations', () => {
    it('should get or set value', async () => {
      const key = 'test-key';
      const value = { test: 'data' };
      const fetchFn = jest.fn().mockResolvedValue(value);
      
      // Mock cache miss
      cacheManager.redis.get.mockResolvedValue(null);
      
      const result = await cacheManager.getOrSet(key, fetchFn);
      
      expect(fetchFn).toHaveBeenCalled();
      expect(result).toEqual(value);
      expect(cacheManager.redis.setex).toHaveBeenCalled();
    });

    it('should return cached value on hit', async () => {
      const key = 'test-key';
      const cachedValue = { test: 'cached' };
      const fetchFn = jest.fn();
      
      // Mock cache hit
      cacheManager.redis.get.mockResolvedValue(JSON.stringify(cachedValue));
      
      const result = await cacheManager.getOrSet(key, fetchFn);
      
      expect(fetchFn).not.toHaveBeenCalled();
      expect(result).toEqual(cachedValue);
    });

    it('should handle batch get operations', async () => {
      const keys = ['key1', 'key2', 'key3'];
      const values = ['value1', 'value2', null];
      
      cacheManager.redis.mget.mockResolvedValue(
        keys.map(k => `realeyes:${k}`)
      );
      
      // Mock JSON.parse for existing values
      const originalParse = JSON.parse;
      JSON.parse = jest.fn((str) => {
        if (str === 'value1') return 'value1';
        if (str === 'value2') return 'value2';
        if (str === null) return null;
        return originalParse(str);
      });
      
      const result = await cacheManager.mget(keys);
      
      expect(result).toHaveLength(3);
      expect(cacheManager.redis.mget).toHaveBeenCalledWith(
        keys.map(k => `realeyes:${k}`)
      );
      
      JSON.parse = originalParse;
    });

    it('should handle batch set operations', async () => {
      const keyValuePairs = [
        ['key1', 'value1'],
        ['key2', 'value2']
      ];
      
      const mockPipeline = {
        exec: jest.fn().mockResolvedValue([[null, 'OK'], [null, 'OK']]),
        setex: jest.fn()
      };
      cacheManager.redis.pipeline.mockReturnValue(mockPipeline);
      
      const result = await cacheManager.mset(keyValuePairs);
      
      expect(result).toBe(true);
      expect(mockPipeline.setex).toHaveBeenCalledTimes(2);
    });

    it('should increment counter', async () => {
      const key = 'counter-key';
      const amount = 5;
      
      cacheManager.redis.incrby.mockResolvedValue(10);
      
      const result = await cacheManager.increment(key, amount);
      
      expect(result).toBe(10);
      expect(cacheManager.redis.incrby).toHaveBeenCalledWith(
        'realeyes:counter-key',
        amount
      );
    });

    it('should decrement counter', async () => {
      const key = 'counter-key';
      const amount = 3;
      
      cacheManager.redis.decrby.mockResolvedValue(7);
      
      const result = await cacheManager.decrement(key, amount);
      
      expect(result).toBe(7);
      expect(cacheManager.redis.decrby).toHaveBeenCalledWith(
        'realeyes:counter-key',
        amount
      );
    });
  });

  describe('Model Result Caching', () => {
    it('should cache model result', async () => {
      const modelType = 'vision';
      const inputHash = 'abc123';
      const result = { prediction: 'fake', confidence: 0.95 };
      
      const cacheResult = await cacheManager.cacheModelResult(
        modelType,
        inputHash,
        result
      );
      
      expect(cacheResult).toBe(true);
      expect(cacheManager.redis.setex).toHaveBeenCalledWith(
        `realeyes:model:vision:abc123`,
        3600,
        JSON.stringify(result)
      );
    });

    it('should get model result', async () => {
      const modelType = 'vision';
      const inputHash = 'abc123';
      const result = { prediction: 'fake', confidence: 0.95 };
      
      cacheManager.redis.get.mockResolvedValue(JSON.stringify(result));
      
      const cacheResult = await cacheManager.getModelResult(modelType, inputHash);
      
      expect(cacheResult).toEqual(result);
      expect(cacheManager.redis.get).toHaveBeenCalledWith(
        `realeyes:model:vision:abc123`
      );
    });
  });

  describe('User Session Caching', () => {
    it('should cache user session', async () => {
      const userId = 'user123';
      const sessionData = { email: 'test@example.com', role: 'user' };
      
      const result = await cacheManager.cacheUserSession(userId, sessionData);
      
      expect(result).toBe(true);
      expect(cacheManager.redis.setex).toHaveBeenCalledWith(
        `realeyes:session:user123`,
        86400,
        JSON.stringify(sessionData)
      );
    });

    it('should get user session', async () => {
      const userId = 'user123';
      const sessionData = { email: 'test@example.com', role: 'user' };
      
      cacheManager.redis.get.mockResolvedValue(JSON.stringify(sessionData));
      
      const result = await cacheManager.getUserSession(userId);
      
      expect(result).toEqual(sessionData);
      expect(cacheManager.redis.get).toHaveBeenCalledWith(
        `realeyes:session:user123`
      );
    });

    it('should clear user session', async () => {
      const userId = 'user123';
      
      cacheManager.redis.del.mockResolvedValue(1);
      
      const result = await cacheManager.clearUserSession(userId);
      
      expect(result).toBe(true);
      expect(cacheManager.redis.del).toHaveBeenCalledWith(
        `realeyes:session:user123`
      );
    });
  });

  describe('Health Check', () => {
    it('should return healthy status when connected', async () => {
      cacheManager.connected = true;
      
      const health = await cacheManager.healthCheck();
      
      expect(health.status).toBe('healthy');
      expect(health.connected).toBe(true);
      expect(health.memory).toBeDefined();
    });

    it('should return unhealthy status when disconnected', async () => {
      cacheManager.connected = false;
      
      const health = await cacheManager.healthCheck();
      
      expect(health.status).toBe('unhealthy');
      expect(health.connected).toBe(false);
    });
  });

  describe('Error Handling', () => {
    it('should handle Redis connection errors gracefully', async () => {
      cacheManager.connected = false;
      
      const result = await cacheManager.set('test-key', 'test-value');
      
      expect(result).toBe(false);
    });

    it('should handle JSON parsing errors', async () => {
      cacheManager.redis.get.mockResolvedValue('invalid-json');
      
      const result = await cacheManager.get('test-key');
      
      expect(result).toBeNull();
    });

    it('should handle Redis operation failures', async () => {
      cacheManager.redis.set.mockRejectedValue(new Error('Redis error'));
      
      const result = await cacheManager.set('test-key', 'test-value');
      
      expect(result).toBe(false);
    });
  });
});
