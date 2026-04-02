import express from 'express';
import { authManager, authMiddleware } from '../shared/auth.js';
import databaseManager from '../shared/database.js';
import { gatewayLogger } from '../shared/logger.js';
import ValidationMiddleware from '../shared/validators.js';

const router = express.Router();

// Register new user
router.post('/register', ValidationMiddleware.validateContentType(['application/json']), async (req, res, next) => {
  try {
    const { email, password, role = 'user', permissions = [] } = req.body;

    // Validate input
    if (!email || !password) {
      return res.status(400).json({
        error: true,
        code: 'VALIDATION_ERROR',
        message: 'Email and password are required',
        timestamp: new Date().toISOString()
      });
    }

    // Email validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return res.status(400).json({
        error: true,
        code: 'VALIDATION_ERROR',
        message: 'Invalid email format',
        timestamp: new Date().toISOString()
      });
    }

    // Password validation
    if (password.length < 8) {
      return res.status(400).json({
        error: true,
        code: 'VALIDATION_ERROR',
        message: 'Password must be at least 8 characters long',
        timestamp: new Date().toISOString()
      });
    }

    // Create user
    const user = await databaseManager.createUser({
      email: email.toLowerCase(),
      password,
      role,
      permissions
    });

    // Generate tokens
    const tokens = authManager.generateTokenPair(user);

    gatewayLogger.info('User registered successfully', { 
      userId: user.id, 
      email: user.email 
    });

    res.status(201).json({
      success: true,
      message: 'User registered successfully',
      data: {
        user: {
          id: user.id,
          email: user.email,
          role: user.role,
          permissions: user.permissions,
          api_quota: user.api_quota,
          api_used: user.api_used,
          created_at: user.created_at
        },
        tokens
      },
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    if (error.message === 'Email already exists') {
      return res.status(409).json({
        error: true,
        code: 'EMAIL_EXISTS',
        message: 'Email already registered',
        timestamp: new Date().toISOString()
      });
    }
    next(error);
  }
});

// Login user
router.post('/login', ValidationMiddleware.validateContentType(['application/json']), async (req, res, next) => {
  try {
    const { email, password } = req.body;

    // Validate input
    if (!email || !password) {
      return res.status(400).json({
        error: true,
        code: 'VALIDATION_ERROR',
        message: 'Email and password are required',
        timestamp: new Date().toISOString()
      });
    }

    // Get user
    const user = await databaseManager.getUserByEmail(email.toLowerCase());
    if (!user) {
      return res.status(401).json({
        error: true,
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password',
        timestamp: new Date().toISOString()
      });
    }

    // Verify password
    const isValidPassword = await authManager.verifyPassword(password, user.password_hash);
    if (!isValidPassword) {
      return res.status(401).json({
        error: true,
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password',
        timestamp: new Date().toISOString()
      });
    }

    // Update last login
    await databaseManager.updateUserLastLogin(user.id);

    // Generate tokens
    const tokens = authManager.generateTokenPair(user);

    // Store refresh token
    const expiresAt = new Date(Date.now() + tokens.expiresIn);
    await databaseManager.createRefreshToken(user.id, tokens.refreshToken, expiresAt);

    gatewayLogger.info('User logged in successfully', { 
      userId: user.id, 
      email: user.email 
    });

    res.json({
      success: true,
      message: 'Login successful',
      data: {
        user: {
          id: user.id,
          email: user.email,
          role: user.role,
          permissions: user.permissions,
          api_quota: user.api_quota,
          api_used: user.api_used,
          last_login: user.last_login
        },
        tokens
      },
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    next(error);
  }
});

// Refresh access token
router.post('/refresh', ValidationMiddleware.validateContentType(['application/json']), async (req, res, next) => {
  try {
    const { refreshToken } = req.body;

    if (!refreshToken) {
      return res.status(400).json({
        error: true,
        code: 'VALIDATION_ERROR',
        message: 'Refresh token is required',
        timestamp: new Date().toISOString()
      });
    }

    // Verify refresh token
    const tokenRecord = await databaseManager.getRefreshToken(refreshToken);
    if (!tokenRecord) {
      return res.status(401).json({
        error: true,
        code: 'INVALID_REFRESH_TOKEN',
        message: 'Invalid or expired refresh token',
        timestamp: new Date().toISOString()
      });
    }

    // Get user
    const user = await databaseManager.getUserById(tokenRecord.user_id);
    if (!user) {
      return res.status(401).json({
        error: true,
        code: 'USER_NOT_FOUND',
        message: 'User not found',
        timestamp: new Date().toISOString()
      });
    }

    // Generate new tokens
    const tokens = authManager.generateTokenPair(user);

    // Revoke old refresh token
    await databaseManager.revokeRefreshToken(tokenRecord.id);

    // Store new refresh token
    const expiresAt = new Date(Date.now() + tokens.expiresIn);
    await databaseManager.createRefreshToken(user.id, tokens.refreshToken, expiresAt);

    gatewayLogger.info('Token refreshed successfully', { 
      userId: user.id 
    });

    res.json({
      success: true,
      message: 'Token refreshed successfully',
      data: {
        tokens
      },
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    next(error);
  }
});

// Logout user
router.post('/logout', authMiddleware.authenticateToken, async (req, res, next) => {
  try {
    const { refreshToken } = req.body;

    if (refreshToken) {
      // Revoke refresh token
      const tokenRecord = await databaseManager.getRefreshToken(refreshToken);
      if (tokenRecord) {
        await databaseManager.revokeRefreshToken(tokenRecord.id);
      }
    }

    gatewayLogger.info('User logged out successfully', { 
      userId: req.user.userId 
    });

    res.json({
      success: true,
      message: 'Logout successful',
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    next(error);
  }
});

// Get current user profile
router.get('/profile', authMiddleware.authenticateToken, async (req, res, next) => {
  try {
    const user = await databaseManager.getUserById(req.user.userId);
    if (!user) {
      return res.status(404).json({
        error: true,
        code: 'USER_NOT_FOUND',
        message: 'User not found',
        timestamp: new Date().toISOString()
      });
    }

    res.json({
      success: true,
      data: {
        user: {
          id: user.id,
          email: user.email,
          role: user.role,
          permissions: user.permissions,
          api_quota: user.api_quota,
          api_used: user.api_used,
          created_at: user.created_at,
          updated_at: user.updated_at,
          last_login: user.last_login
        }
      },
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    next(error);
  }
});

// Create API key
router.post('/api-keys', authMiddleware.authenticateToken, authMiddleware.requirePermission('api_keys:create'), async (req, res, next) => {
  try {
    const { name, permissions = [] } = req.body;

    if (!name) {
      return res.status(400).json({
        error: true,
        code: 'VALIDATION_ERROR',
        message: 'API key name is required',
        timestamp: new Date().toISOString()
      });
    }

    const apiKeyRecord = await databaseManager.createApiKey(req.user.userId, {
      name,
      permissions
    });

    // Don't return the secret in the response
    const { api_key_secret, ...apiKeyResponse } = apiKeyRecord;

    gatewayLogger.info('API key created', { 
      userId: req.user.userId,
      keyId: apiKeyRecord.id,
      name: name 
    });

    res.status(201).json({
      success: true,
      message: 'API key created successfully',
      data: {
        apiKey: apiKeyResponse,
        // Include secret only once during creation
        api_key_secret: api_key_secret
      },
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    next(error);
  }
});

// Get user's API keys
router.get('/api-keys', authMiddleware.authenticateToken, authMiddleware.requirePermission('api_keys:read'), async (req, res, next) => {
  try {
    // This would require adding a method to get user's API keys
    // For now, return empty array
    res.json({
      success: true,
      data: {
        apiKeys: []
      },
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    next(error);
  }
});

// Get analysis history
router.get('/history', authMiddleware.authenticateToken, authMiddleware.requirePermission('history:read'), async (req, res, next) => {
  try {
    const limit = parseInt(req.query.limit) || 50;
    const offset = parseInt(req.query.offset) || 0;

    const history = await databaseManager.getUserAnalysisHistory(req.user.userId, limit, offset);

    res.json({
      success: true,
      data: {
        history,
        pagination: {
          limit,
          offset,
          total: history.length
        }
      },
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    next(error);
  }
});

export default router;
