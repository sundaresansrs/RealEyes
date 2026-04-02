import sqlite3 from 'sqlite3';
import { open } from 'sqlite';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import { authManager } from './auth.js';
import { gatewayLogger } from './logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

class DatabaseManager {
  constructor() {
    this.dbPath = path.join(__dirname, '..', 'data', 'realeyes.db');
    this.db = null;
    this.initialized = false;
  }

  async initialize() {
    try {
      // Ensure data directory exists
      const dataDir = path.dirname(this.dbPath);
      if (!fs.existsSync(dataDir)) {
        fs.mkdirSync(dataDir, { recursive: true });
      }

      // Open database connection
      this.db = await open({
        filename: this.dbPath,
        driver: sqlite3.Database
      });

      // Enable foreign keys
      await this.db.exec('PRAGMA foreign_keys = ON');

      // Create tables
      await this.createTables();

      this.initialized = true;
      gatewayLogger.info('Database initialized successfully', { dbPath: this.dbPath });

    } catch (error) {
      gatewayLogger.error('Database initialization failed', { error: error.message });
      throw error;
    }
  }

  async createTables() {
    try {
      // Users table
      await this.db.exec(`
        CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY,
          email TEXT UNIQUE NOT NULL,
          password_hash TEXT,
          role TEXT DEFAULT 'user',
          permissions TEXT DEFAULT '[]',
          api_quota INTEGER DEFAULT 100,
          api_used INTEGER DEFAULT 0,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          last_login DATETIME,
          is_active BOOLEAN DEFAULT 1
        )
      `);

      // API Keys table
      await this.db.exec(`
        CREATE TABLE IF NOT EXISTS api_keys (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          api_key TEXT UNIQUE NOT NULL,
          api_key_secret TEXT NOT NULL,
          name TEXT,
          permissions TEXT DEFAULT '[]',
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          last_used DATETIME,
          is_active BOOLEAN DEFAULT 1,
          FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        )
      `);

      // Refresh Tokens table
      await this.db.exec(`
        CREATE TABLE IF NOT EXISTS refresh_tokens (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          token_hash TEXT NOT NULL,
          expires_at DATETIME NOT NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          is_revoked BOOLEAN DEFAULT 0,
          FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        )
      `);

      // Analysis History table
      await this.db.exec(`
        CREATE TABLE IF NOT EXISTS analysis_history (
          id TEXT PRIMARY KEY,
          user_id TEXT,
          media_type TEXT NOT NULL,
          file_name TEXT,
          file_size INTEGER,
          result TEXT,
          confidence REAL,
          processing_time INTEGER,
          model_version TEXT,
          ip_address TEXT,
          user_agent TEXT,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
        )
      `);

      // Rate Limiting table
      await this.db.exec(`
        CREATE TABLE IF NOT EXISTS rate_limits (
          id TEXT PRIMARY KEY,
          identifier TEXT NOT NULL,
          window_start DATETIME NOT NULL,
          request_count INTEGER DEFAULT 0,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
      `);

      // Create indexes for better performance
      await this.db.exec(`
        CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
        CREATE INDEX IF NOT EXISTS idx_api_keys_key ON api_keys(api_key);
        CREATE INDEX IF NOT EXISTS idx_api_keys_user ON api_keys(user_id);
        CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user ON refresh_tokens(user_id);
        CREATE INDEX IF NOT EXISTS idx_analysis_history_user ON analysis_history(user_id);
        CREATE INDEX IF NOT EXISTS idx_analysis_history_created ON analysis_history(created_at);
        CREATE INDEX IF NOT EXISTS idx_rate_limits_identifier ON rate_limits(identifier);
        CREATE INDEX IF NOT EXISTS idx_rate_limits_window ON rate_limits(window_start);
      `);

      gatewayLogger.info('Database tables created successfully');

    } catch (error) {
      gatewayLogger.error('Failed to create database tables', { error: error.message });
      throw error;
    }
  }

  // User management methods
  async createUser(userData) {
    try {
      const userId = this.generateId();
      const passwordHash = userData.password ? 
        await authManager.hashPassword(userData.password) : null;

      const user = await this.db.get(`
        INSERT INTO users (
          id, email, password_hash, role, permissions, api_quota
        ) VALUES (?, ?, ?, ?, ?, ?)
        RETURNING *
      `, [
        userId,
        userData.email,
        passwordHash,
        userData.role || 'user',
        JSON.stringify(userData.permissions || []),
        userData.api_quota || 100
      ]);

      gatewayLogger.info('User created successfully', { 
        userId: user.id, 
        email: user.email,
        role: user.role 
      });

      return user;

    } catch (error) {
      if (error.message.includes('UNIQUE constraint failed')) {
        throw new Error('Email already exists');
      }
      gatewayLogger.error('Failed to create user', { error: error.message });
      throw error;
    }
  }

  async getUserByEmail(email) {
    try {
      const user = await this.db.get(`
        SELECT * FROM users WHERE email = ? AND is_active = 1
      `, [email]);

      if (user) {
        user.permissions = JSON.parse(user.permissions || '[]');
      }

      return user;

    } catch (error) {
      gatewayLogger.error('Failed to get user by email', { error: error.message });
      throw error;
    }
  }

  async getUserById(userId) {
    try {
      const user = await this.db.get(`
        SELECT * FROM users WHERE id = ? AND is_active = 1
      `, [userId]);

      if (user) {
        user.permissions = JSON.parse(user.permissions || '[]');
      }

      return user;

    } catch (error) {
      gatewayLogger.error('Failed to get user by ID', { error: error.message });
      throw error;
    }
  }

  async updateUserLastLogin(userId) {
    try {
      await this.db.run(`
        UPDATE users SET last_login = CURRENT_TIMESTAMP WHERE id = ?
      `, [userId]);

    } catch (error) {
      gatewayLogger.error('Failed to update user last login', { error: error.message });
      throw error;
    }
  }

  // API Key management
  async createApiKey(userId, keyData) {
    try {
      const keyId = this.generateId();
      const apiKey = authManager.generateApiKey();
      const apiKeySecret = authManager.generateApiKeySecret();

      const apiKeyRecord = await this.db.get(`
        INSERT INTO api_keys (
          id, user_id, api_key, api_key_secret, name, permissions
        ) VALUES (?, ?, ?, ?, ?, ?)
        RETURNING *
      `, [
        keyId,
        userId,
        apiKey,
        apiKeySecret,
        keyData.name || 'API Key',
        JSON.stringify(keyData.permissions || [])
      ]);

      gatewayLogger.info('API key created successfully', { 
        keyId: apiKeyRecord.id, 
        userId: userId,
        name: apiKeyRecord.name 
      });

      return {
        ...apiKeyRecord,
        api_key: apiKey,
        api_key_secret: apiKeySecret
      };

    } catch (error) {
      gatewayLogger.error('Failed to create API key', { error: error.message });
      throw error;
    }
  }

  async getApiKeyByKey(apiKey) {
    try {
      const keyRecord = await this.db.get(`
        SELECT ak.*, u.email, u.role 
        FROM api_keys ak
        JOIN users u ON ak.user_id = u.id
        WHERE ak.api_key = ? AND ak.is_active = 1 AND u.is_active = 1
      `, [apiKey]);

      if (keyRecord) {
        keyRecord.permissions = JSON.parse(keyRecord.permissions || '[]');
      }

      return keyRecord;

    } catch (error) {
      gatewayLogger.error('Failed to get API key', { error: error.message });
      throw error;
    }
  }

  async updateApiKeyLastUsed(keyId) {
    try {
      await this.db.run(`
        UPDATE api_keys SET last_used = CURRENT_TIMESTAMP WHERE id = ?
      `, [keyId]);

    } catch (error) {
      gatewayLogger.error('Failed to update API key last used', { error: error.message });
      throw error;
    }
  }

  // Refresh Token management
  async createRefreshToken(userId, token, expiresAt) {
    try {
      const tokenId = this.generateId();
      const tokenHash = await authManager.hashPassword(token);

      await this.db.run(`
        INSERT INTO refresh_tokens (id, user_id, token_hash, expires_at)
        VALUES (?, ?, ?, ?)
      `, [tokenId, userId, tokenHash, expiresAt]);

      return tokenId;

    } catch (error) {
      gatewayLogger.error('Failed to create refresh token', { error: error.message });
      throw error;
    }
  }

  async getRefreshToken(token) {
    try {
      // Get all non-revoked tokens for the user and verify
      const tokens = await this.db.all(`
        SELECT * FROM refresh_tokens 
        WHERE expires_at > CURRENT_TIMESTAMP AND is_revoked = 0
      `);

      for (const tokenRecord of tokens) {
        const isValid = await authManager.verifyPassword(token, tokenRecord.token_hash);
        if (isValid) {
          return tokenRecord;
        }
      }

      return null;

    } catch (error) {
      gatewayLogger.error('Failed to get refresh token', { error: error.message });
      throw error;
    }
  }

  async revokeRefreshToken(tokenId) {
    try {
      await this.db.run(`
        UPDATE refresh_tokens SET is_revoked = 1 WHERE id = ?
      `, [tokenId]);

    } catch (error) {
      gatewayLogger.error('Failed to revoke refresh token', { error: error.message });
      throw error;
    }
  }

  // Analysis History
  async createAnalysisRecord(record) {
    try {
      const recordId = this.generateId();

      await this.db.run(`
        INSERT INTO analysis_history (
          id, user_id, media_type, file_name, file_size, result, 
          confidence, processing_time, model_version, ip_address, user_agent
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [
        recordId,
        record.user_id,
        record.media_type,
        record.file_name,
        record.file_size,
        JSON.stringify(record.result),
        record.confidence,
        record.processing_time,
        record.model_version,
        record.ip_address,
        record.user_agent
      ]);

      gatewayLogger.info('Analysis record created', { 
        recordId: recordId,
        mediaType: record.media_type,
        userId: record.user_id 
      });

      return recordId;

    } catch (error) {
      gatewayLogger.error('Failed to create analysis record', { error: error.message });
      throw error;
    }
  }

  async getUserAnalysisHistory(userId, limit = 50, offset = 0) {
    try {
      const records = await this.db.all(`
        SELECT * FROM analysis_history 
        WHERE user_id = ? 
        ORDER BY created_at DESC 
        LIMIT ? OFFSET ?
      `, [userId, limit, offset]);

      // Parse JSON result field
      return records.map(record => ({
        ...record,
        result: JSON.parse(record.result || '{}')
      }));

    } catch (error) {
      gatewayLogger.error('Failed to get analysis history', { error: error.message });
      throw error;
    }
  }

  // Rate Limiting
  async checkRateLimit(identifier, limit, windowMs) {
    try {
      const windowStart = new Date(Date.now() - windowMs);
      
      // Clean up old records
      await this.db.run(`
        DELETE FROM rate_limits WHERE window_start < ?
      `, [windowStart]);

      // Get current count
      const current = await this.db.get(`
        SELECT request_count FROM rate_limits 
        WHERE identifier = ? AND window_start > ?
        ORDER BY window_start DESC LIMIT 1
      `, [identifier, windowStart]);

      const currentCount = current ? current.request_count : 0;

      if (currentCount >= limit) {
        return { allowed: false, remaining: 0, resetTime: windowStart.getTime() + windowMs };
      }

      // Update or create record
      const newCount = currentCount + 1;
      if (current) {
        await this.db.run(`
          UPDATE rate_limits SET request_count = ? WHERE identifier = ? AND window_start > ?
        `, [newCount, identifier, windowStart]);
      } else {
        const recordId = this.generateId();
        await this.db.run(`
          INSERT INTO rate_limits (id, identifier, window_start, request_count)
          VALUES (?, ?, ?, ?)
        `, [recordId, identifier, new Date(), newCount]);
      }

      return { 
        allowed: true, 
        remaining: limit - newCount, 
        resetTime: new Date().getTime() + windowMs 
      };

    } catch (error) {
      gatewayLogger.error('Failed to check rate limit', { error: error.message });
      throw error;
    }
  }

  // Utility methods
  generateId() {
    return crypto.randomBytes(16).toString('hex');
  }

  async close() {
    if (this.db) {
      await this.db.close();
      this.db = null;
      this.initialized = false;
    }
  }

  async healthCheck() {
    try {
      if (!this.initialized || !this.db) {
        throw new Error('Database not initialized');
      }

      await this.db.get('SELECT 1');
      return { status: 'healthy', connected: true };

    } catch (error) {
      return { status: 'unhealthy', connected: false, error: error.message };
    }
  }
}

// Create singleton instance
const databaseManager = new DatabaseManager();

export { DatabaseManager, databaseManager };
export default databaseManager;
