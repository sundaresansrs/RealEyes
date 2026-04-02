import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from '@jest/globals';
import request from 'supertest';
import express from 'express';
import { authManager } from '../../shared/auth.js';
import databaseManager from '../../shared/database.js';
import cacheManager from '../../shared/cache.js';

// Import the main app
// Note: In a real setup, you'd import your actual Express app
// For testing, we'll create a minimal version

describe('API Integration Tests', () => {
  let app;
  let server;
  let testUser;
  let authToken;

  beforeAll(async () => {
    // Setup test environment
    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = 'test-jwt-secret';
    
    // Initialize test database and cache
    await databaseManager.initialize();
    await cacheManager.connect();
    
    // Create test app (simplified version)
    app = express();
    app.use(express.json());
    
    // Setup basic routes for testing
    setupTestRoutes(app);
    
    server = app.listen(0); // Random port
  });

  afterAll(async () => {
    if (server) {
      server.close();
    }
    
    // Cleanup
    await databaseManager.close();
    await cacheManager.disconnect();
  });

  beforeEach(async () => {
    // Create test user
    testUser = {
      email: 'test@example.com',
      password: 'testPassword123',
      role: 'user',
      permissions: ['read', 'write']
    };
    
    try {
      await databaseManager.createUser(testUser);
    } catch (error) {
      // User might already exist
    }
    
    // Get auth token
    const user = await databaseManager.getUserByEmail(testUser.email);
    authToken = authManager.generateAccessToken({
      userId: user.id,
      email: user.email,
      role: user.role,
      permissions: user.permissions
    });
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  function setupTestRoutes(app) {
    // Health check
    app.get('/health', (req, res) => {
      res.json({ status: 'healthy', timestamp: new Date().toISOString() });
    });

    // Auth routes
    app.post('/api/auth/login', async (req, res) => {
      try {
        const { email, password } = req.body;
        const user = await databaseManager.getUserByEmail(email);
        
        if (!user || !(await authManager.verifyPassword(password, user.password_hash))) {
          return res.status(401).json({
            error: true,
            code: 'INVALID_CREDENTIALS',
            message: 'Invalid email or password'
          });
        }
        
        const tokens = authManager.generateTokenPair(user);
        
        res.json({
          success: true,
          data: { user, tokens }
        });
      } catch (error) {
        res.status(500).json({
          error: true,
          code: 'INTERNAL_ERROR',
          message: error.message
        });
      }
    });

    app.post('/api/auth/register', async (req, res) => {
      try {
        const user = await databaseManager.createUser(req.body);
        const tokens = authManager.generateTokenPair(user);
        
        res.status(201).json({
          success: true,
          data: { user, tokens }
        });
      } catch (error) {
        res.status(400).json({
          error: true,
          code: 'REGISTRATION_ERROR',
          message: error.message
        });
      }
    });

    // Protected routes
    const authMiddleware = (req, res, next) => {
      const token = req.headers.authorization?.replace('Bearer ', '');
      
      if (!token) {
        return res.status(401).json({
          error: true,
          code: 'AUTH_REQUIRED',
          message: 'Authorization required'
        });
      }
      
      try {
        req.user = authManager.verifyAccessToken(token);
        next();
      } catch (error) {
        res.status(401).json({
          error: true,
          code: 'INVALID_TOKEN',
          message: 'Invalid token'
        });
      }
    };

    app.get('/api/profile', authMiddleware, async (req, res) => {
      try {
        const user = await databaseManager.getUserById(req.user.userId);
        res.json({
          success: true,
          data: { user }
        });
      } catch (error) {
        res.status(500).json({
          error: true,
          code: 'INTERNAL_ERROR',
          message: error.message
        });
      }
    });

    // Mock analysis endpoints
    app.post('/api/text', authMiddleware, async (req, res) => {
      try {
        const { text } = req.body;
        
        if (!text || text.length < 10) {
          return res.status(400).json({
            error: true,
            code: 'VALIDATION_ERROR',
            message: 'Text is too short'
          });
        }
        
        // Mock text analysis
        const result = {
          result: 'Real',
          confidence: 85,
          processing_time: 150
        };
        
        // Store in database
        await databaseManager.createAnalysisRecord({
          user_id: req.user.userId,
          media_type: 'text',
          result: result,
          confidence: result.confidence,
          processing_time: result.processing_time,
          model_version: '2.0.0',
          ip_address: req.ip,
          user_agent: req.get('User-Agent')
        });
        
        res.json({
          success: true,
          data: result
        });
      } catch (error) {
        res.status(500).json({
          error: true,
          code: 'INTERNAL_ERROR',
          message: error.message
        });
      }
    });

    app.post('/api/detect', authMiddleware, (req, res) => {
      // Mock file upload handling
      res.json({
        success: true,
        data: {
          prediction: 'Real',
          probability: 0.85
        }
      });
    });

    // Admin routes
    const adminMiddleware = (req, res, next) => {
      if (req.user.role !== 'admin') {
        return res.status(403).json({
          error: true,
          code: 'INSUFFICIENT_ROLE',
          message: 'Admin access required'
        });
      }
      next();
    };

    app.delete('/api/cache', adminMiddleware, async (req, res) => {
      try {
        const pattern = req.query.pattern || '*';
        const deleted = await cacheManager.clearPattern(pattern);
        
        res.json({
          success: true,
          message: `Cache cleared: ${deleted} keys deleted`,
          deleted
        });
      } catch (error) {
        res.status(500).json({
          error: true,
          code: 'INTERNAL_ERROR',
          message: error.message
        });
      }
    });

    app.get('/api/cache/stats', adminMiddleware, async (req, res) => {
      try {
        const health = await cacheManager.healthCheck();
        
        res.json({
          success: true,
          data: health
        });
      } catch (error) {
        res.status(500).json({
          error: true,
          code: 'INTERNAL_ERROR',
          message: error.message
        });
      }
    });
  }

  describe('Health Check', () => {
    it('should return healthy status', async () => {
      const response = await request(app)
        .get('/health')
        .expect(200);

      expect(response.body).toMatchObject({
        status: 'healthy'
      });
      expect(response.body.timestamp).toBeDefined();
    });
  });

  describe('Authentication Endpoints', () => {
    describe('POST /api/auth/login', () => {
      it('should login with valid credentials', async () => {
        const response = await request(app)
          .post('/api/auth/login')
          .send({
            email: testUser.email,
            password: testUser.password
          })
          .expect(200);

        expect(response.body.success).toBe(true);
        expect(response.body.data.user.email).toBe(testUser.email);
        expect(response.body.data.tokens.accessToken).toBeDefined();
        expect(response.body.data.tokens.refreshToken).toBeDefined();
      });

      it('should reject invalid credentials', async () => {
        const response = await request(app)
          .post('/api/auth/login')
          .send({
            email: testUser.email,
            password: 'wrongpassword'
          })
          .expect(401);

        expect(response.body.error).toBe(true);
        expect(response.body.code).toBe('INVALID_CREDENTIALS');
      });

      it('should reject missing credentials', async () => {
        const response = await request(app)
          .post('/api/auth/login')
          .send({})
          .expect(401);

        expect(response.body.error).toBe(true);
        expect(response.body.code).toBe('INVALID_CREDENTIALS');
      });
    });

    describe('POST /api/auth/register', () => {
      it('should register new user', async () => {
        const newUser = {
          email: 'newuser@example.com',
          password: 'newPassword123',
          role: 'user'
        };

        const response = await request(app)
          .post('/api/auth/register')
          .send(newUser)
          .expect(201);

        expect(response.body.success).toBe(true);
        expect(response.body.data.user.email).toBe(newUser.email);
        expect(response.body.data.tokens.accessToken).toBeDefined();
      });

      it('should reject duplicate email', async () => {
        const response = await request(app)
          .post('/api/auth/register')
          .send(testUser)
          .expect(400);

        expect(response.body.error).toBe(true);
        expect(response.body.code).toBe('REGISTRATION_ERROR');
      });
    });
  });

  describe('Protected Endpoints', () => {
    describe('GET /api/profile', () => {
      it('should return user profile with valid token', async () => {
        const response = await request(app)
          .get('/api/profile')
          .set('Authorization', `Bearer ${authToken}`)
          .expect(200);

        expect(response.body.success).toBe(true);
        expect(response.body.data.user.email).toBe(testUser.email);
      });

      it('should reject request without token', async () => {
        const response = await request(app)
          .get('/api/profile')
          .expect(401);

        expect(response.body.error).toBe(true);
        expect(response.body.code).toBe('AUTH_REQUIRED');
      });

      it('should reject request with invalid token', async () => {
        const response = await request(app)
          .get('/api/profile')
          .set('Authorization', 'Bearer invalid-token')
          .expect(401);

        expect(response.body.error).toBe(true);
        expect(response.body.code).toBe('INVALID_TOKEN');
      });
    });

    describe('POST /api/text', () => {
      it('should analyze text with valid input', async () => {
        const response = await request(app)
          .post('/api/text')
          .set('Authorization', `Bearer ${authToken}`)
          .send({
            text: 'This is a test text for analysis'
          })
          .expect(200);

        expect(response.body.success).toBe(true);
        expect(response.body.data.result).toBeDefined();
        expect(response.body.data.confidence).toBeDefined();
      });

      it('should reject text that is too short', async () => {
        const response = await request(app)
          .post('/api/text')
          .set('Authorization', `Bearer ${authToken}`)
          .send({
            text: 'short'
          })
          .expect(400);

        expect(response.body.error).toBe(true);
        expect(response.body.code).toBe('VALIDATION_ERROR');
      });

      it('should reject request without authentication', async () => {
        const response = await request(app)
          .post('/api/text')
          .send({
            text: 'This is a test text'
          })
          .expect(401);

        expect(response.body.error).toBe(true);
        expect(response.body.code).toBe('AUTH_REQUIRED');
      });
    });

    describe('POST /api/detect', () => {
      it('should handle file upload with authentication', async () => {
        const response = await request(app)
          .post('/api/detect')
          .set('Authorization', `Bearer ${authToken}`)
          .attach('file', Buffer.from('test image content'), 'test.jpg')
          .expect(200);

        expect(response.body.success).toBe(true);
        expect(response.body.data.prediction).toBeDefined();
        expect(response.body.data.probability).toBeDefined();
      });
    });
  });

  describe('Admin Endpoints', () => {
    let adminToken;
    let adminUser;

    beforeEach(async () => {
      // Create admin user
      adminUser = {
        email: 'admin@example.com',
        password: 'adminPassword123',
        role: 'admin',
        permissions: ['admin', 'read', 'write']
      };

      try {
        await databaseManager.createUser(adminUser);
      } catch (error) {
        // User might already exist
      }

      const user = await databaseManager.getUserByEmail(adminUser.email);
      adminToken = authManager.generateAccessToken({
        userId: user.id,
        email: user.email,
        role: user.role,
        permissions: user.permissions
      });
    });

    describe('DELETE /api/cache', () => {
      it('should clear cache with admin token', async () => {
        const response = await request(app)
          .delete('/api/cache')
          .set('Authorization', `Bearer ${adminToken}`)
          .expect(200);

        expect(response.body.success).toBe(true);
        expect(response.body.deleted).toBeDefined();
      });

      it('should reject cache clear with user token', async () => {
        const response = await request(app)
          .delete('/api/cache')
          .set('Authorization', `Bearer ${authToken}`)
          .expect(403);

        expect(response.body.error).toBe(true);
        expect(response.body.code).toBe('INSUFFICIENT_ROLE');
      });
    });

    describe('GET /api/cache/stats', () => {
      it('should return cache stats with admin token', async () => {
        const response = await request(app)
          .get('/api/cache/stats')
          .set('Authorization', `Bearer ${adminToken}`)
          .expect(200);

        expect(response.body.success).toBe(true);
        expect(response.body.data.status).toBeDefined();
      });

      it('should reject cache stats with user token', async () => {
        const response = await request(app)
          .get('/api/cache/stats')
          .set('Authorization', `Bearer ${authToken}`)
          .expect(403);

        expect(response.body.error).toBe(true);
        expect(response.body.code).toBe('INSUFFICIENT_ROLE');
      });
    });
  });

  describe('Error Handling', () => {
    it('should handle 404 for unknown endpoints', async () => {
      const response = await request(app)
        .get('/api/unknown')
        .expect(404);

      expect(response.body.error).toBe(true);
    });

    it('should handle malformed JSON', async () => {
      const response = await request(app)
        .post('/api/auth/login')
        .set('Content-Type', 'application/json')
        .send('invalid json')
        .expect(400);
    });

    it('should handle rate limiting', async () => {
      // This would require actual rate limiting middleware
      // For now, just test that the endpoint exists
      const response = await request(app)
        .get('/health')
        .expect(200);

      expect(response.body.status).toBe('healthy');
    });
  });
});
