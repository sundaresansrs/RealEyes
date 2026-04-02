import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { authManager, authMiddleware } from '../../shared/auth.js';

describe('Authentication Manager', () => {
  describe('Password Management', () => {
    it('should hash password correctly', async () => {
      const password = 'testPassword123';
      const hash = await authManager.hashPassword(password);
      
      expect(hash).toBeDefined();
      expect(hash).not.toBe(password);
      expect(hash.length).toBeGreaterThan(50);
    });

    it('should verify correct password', async () => {
      const password = 'testPassword123';
      const hash = await authManager.hashPassword(password);
      const isValid = await authManager.verifyPassword(password, hash);
      
      expect(isValid).toBe(true);
    });

    it('should reject incorrect password', async () => {
      const password = 'testPassword123';
      const wrongPassword = 'wrongPassword';
      const hash = await authManager.hashPassword(password);
      const isValid = await authManager.verifyPassword(wrongPassword, hash);
      
      expect(isValid).toBe(false);
    });
  });

  describe('JWT Token Management', () => {
    it('should generate access token', () => {
      const payload = {
        userId: 'test-user',
        email: 'test@example.com',
        role: 'user'
      };
      
      const token = authManager.generateAccessToken(payload);
      
      expect(token).toBeDefined();
      expect(typeof token).toBe('string');
      expect(token.split('.')).toHaveLength(3); // JWT has 3 parts
    });

    it('should verify valid access token', () => {
      const payload = {
        userId: 'test-user',
        email: 'test@example.com',
        role: 'user'
      };
      
      const token = authManager.generateAccessToken(payload);
      const decoded = authManager.verifyAccessToken(token);
      
      expect(decoded).toBeDefined();
      expect(decoded.userId).toBe(payload.userId);
      expect(decoded.email).toBe(payload.email);
      expect(decoded.role).toBe(payload.role);
    });

    it('should reject invalid token', () => {
      const invalidToken = 'invalid.token.here';
      
      expect(() => {
        authManager.verifyAccessToken(invalidToken);
      }).toThrow('Invalid token');
    });

    it('should generate token pair', () => {
      const user = {
        id: 'test-user-id',
        email: 'test@example.com',
        role: 'user',
        permissions: ['read', 'write']
      };
      
      const tokens = authManager.generateTokenPair(user);
      
      expect(tokens).toBeDefined();
      expect(tokens.accessToken).toBeDefined();
      expect(tokens.refreshToken).toBeDefined();
      expect(tokens.expiresIn).toBeDefined();
      expect(typeof tokens.expiresIn).toBe('number');
    });
  });

  describe('API Key Management', () => {
    it('should generate API key', () => {
      const apiKey = authManager.generateApiKey();
      
      expect(apiKey).toBeDefined();
      expect(apiKey).toMatch(/^rk_[a-f0-9]{64}$/);
      expect(apiKey.length).toBe(67); // rk_ + 64 hex chars
    });

    it('should generate API key secret', () => {
      const secret = authManager.generateApiKeySecret();
      
      expect(secret).toBeDefined();
      expect(secret.length).toBe(128); // 64 bytes = 128 hex chars
      expect(secret).toMatch(/^[a-f0-9]+$/);
    });
  });

  describe('Permission System', () => {
    it('should check user permissions correctly', () => {
      const userPermissions = ['read', 'write', 'delete'];
      
      expect(authManager.hasPermission(userPermissions, 'read')).toBe(true);
      expect(authManager.hasPermission(userPermissions, 'write')).toBe(true);
      expect(authManager.hasPermission(userPermissions, 'delete')).toBe(true);
      expect(authManager.hasPermission(userPermissions, 'admin')).toBe(false);
    });

    it('should grant all permissions to admin', () => {
      const adminPermissions = ['admin'];
      
      expect(authManager.hasPermission(adminPermissions, 'any-permission')).toBe(true);
      expect(authManager.hasPermission(adminPermissions, 'super-admin')).toBe(true);
    });

    it('should handle empty permissions', () => {
      const emptyPermissions = [];
      
      expect(authManager.hasPermission(emptyPermissions, 'read')).toBe(false);
      expect(authManager.hasPermission(null, 'read')).toBe(false);
    });
  });

  describe('Role System', () => {
    it('should check role hierarchy correctly', () => {
      expect(authManager.hasRole('admin', 'admin')).toBe(true);
      expect(authManager.hasRole('admin', 'user')).toBe(true);
      expect(authManager.hasRole('admin', 'guest')).toBe(true);
      
      expect(authManager.hasRole('user', 'admin')).toBe(false);
      expect(authManager.hasRole('user', 'user')).toBe(true);
      expect(authManager.hasRole('user', 'guest')).toBe(true);
      
      expect(authManager.hasRole('guest', 'admin')).toBe(false);
      expect(authManager.hasRole('guest', 'user')).toBe(false);
      expect(authManager.hasRole('guest', 'guest')).toBe(true);
    });
  });
});

describe('Authentication Middleware', () => {
  let mockReq, mockRes, mockNext;

  beforeEach(() => {
    mockReq = {
      headers: {},
      ip: '127.0.0.1'
    };
    mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
      set: jest.fn()
    };
    mockNext = jest.fn();
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('Token Authentication', () => {
    it('should authenticate valid Bearer token', async () => {
      const token = authManager.generateAccessToken(testUtils.generateTestUser());
      mockReq.headers.authorization = `Bearer ${token}`;
      
      await authMiddleware.authenticateToken(mockReq, mockRes, mockNext);
      
      expect(mockNext).toHaveBeenCalled();
      expect(mockReq.user).toBeDefined();
      expect(mockReq.user.userId).toBe('test-user-id');
    });

    it('should reject missing authorization header', async () => {
      await authMiddleware.authenticateToken(mockReq, mockRes, mockNext);
      
      expect(mockNext).not.toHaveBeenCalled();
      expect(mockRes.status).toHaveBeenCalledWith(401);
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({
          error: true,
          code: 'AUTH_REQUIRED'
        })
      );
    });

    it('should reject malformed token', async () => {
      mockReq.headers.authorization = 'InvalidToken';
      
      await authMiddleware.authenticateToken(mockReq, mockRes, mockNext);
      
      expect(mockNext).not.toHaveBeenCalled();
      expect(mockRes.status).toHaveBeenCalledWith(401);
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({
          error: true,
          code: 'INVALID_TOKEN_FORMAT'
        })
      );
    });

    it('should reject expired token', async () => {
      const expiredToken = authManager.generateAccessToken(
        testUtils.generateTestUser(),
        { expiresIn: '-1h' } // Expired
      );
      mockReq.headers.authorization = `Bearer ${expiredToken}`;
      
      await authMiddleware.authenticateToken(mockReq, mockRes, mockNext);
      
      expect(mockNext).not.toHaveBeenCalled();
      expect(mockRes.status).toHaveBeenCalledWith(401);
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({
          error: true,
          code: 'TOKEN_EXPIRED'
        })
      );
    });
  });

  describe('API Key Authentication', () => {
    it('should authenticate valid API key', async () => {
      mockReq.headers['x-api-key'] = 'rk_' + 'a'.repeat(64);
      
      await authMiddleware.authenticateApiKey(mockReq, mockRes, mockNext);
      
      expect(mockNext).toHaveBeenCalled();
      expect(mockReq.user).toBeDefined();
      expect(mockReq.user.authMethod).toBe('api_key');
    });

    it('should reject missing API key', async () => {
      await authMiddleware.authenticateApiKey(mockReq, mockRes, mockNext);
      
      expect(mockNext).not.toHaveBeenCalled();
      expect(mockRes.status).toHaveBeenCalledWith(401);
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({
          error: true,
          code: 'API_KEY_REQUIRED'
        })
      );
    });

    it('should reject invalid API key format', async () => {
      mockReq.headers['x-api-key'] = 'invalid-key';
      
      await authMiddleware.authenticateApiKey(mockReq, mockRes, mockNext);
      
      expect(mockNext).not.toHaveBeenCalled();
      expect(mockRes.status).toHaveBeenCalledWith(401);
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({
          error: true,
          code: 'INVALID_API_KEY'
        })
      );
    });
  });

  describe('Flexible Authentication', () => {
    it('should prefer JWT over API key when both present', async () => {
      const token = authManager.generateAccessToken(testUtils.generateTestUser());
      mockReq.headers.authorization = `Bearer ${token}`;
      mockReq.headers['x-api-key'] = 'rk_' + 'a'.repeat(64);
      
      await authMiddleware.authenticate(mockReq, mockRes, mockNext);
      
      expect(mockNext).toHaveBeenCalled();
      expect(mockReq.user).toBeDefined();
      expect(mockReq.user.userId).toBe('test-user-id');
    });

    it('should use API key when JWT not present', async () => {
      mockReq.headers['x-api-key'] = 'rk_' + 'a'.repeat(64);
      
      await authMiddleware.authenticate(mockReq, mockRes, mockNext);
      
      expect(mockNext).toHaveBeenCalled();
      expect(mockReq.user).toBeDefined();
      expect(mockReq.user.authMethod).toBe('api_key');
    });
  });

  describe('Authorization', () => {
    it('should allow access with correct permission', async () => {
      mockReq.user = testUtils.generateTestUser();
      mockReq.user.permissions = ['read', 'write'];
      
      const middleware = authMiddleware.requirePermission('read');
      await middleware(mockReq, mockRes, mockNext);
      
      expect(mockNext).toHaveBeenCalled();
    });

    it('should deny access without permission', async () => {
      mockReq.user = testUtils.generateTestUser();
      mockReq.user.permissions = ['read'];
      
      const middleware = authMiddleware.requirePermission('write');
      await middleware(mockReq, mockRes, mockNext);
      
      expect(mockNext).not.toHaveBeenCalled();
      expect(mockRes.status).toHaveBeenCalledWith(403);
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({
          error: true,
          code: 'INSUFFICIENT_PERMISSIONS'
        })
      );
    });

    it('should allow access with correct role', async () => {
      mockReq.user = testUtils.generateTestUser();
      mockReq.user.role = 'admin';
      
      const middleware = authMiddleware.requireRole('user');
      await middleware(mockReq, mockRes, mockNext);
      
      expect(mockNext).toHaveBeenCalled();
    });

    it('should deny access without sufficient role', async () => {
      mockReq.user = testUtils.generateTestUser();
      mockReq.user.role = 'user';
      
      const middleware = authMiddleware.requireRole('admin');
      await middleware(mockReq, mockRes, mockNext);
      
      expect(mockNext).not.toHaveBeenCalled();
      expect(mockRes.status).toHaveBeenCalledWith(403);
      expect(mockRes.json).toHaveBeenCalledWith(
        expect.objectContaining({
          error: true,
          code: 'INSUFFICIENT_ROLE'
        })
      );
    });
  });
});
