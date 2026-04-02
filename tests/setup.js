// Test setup file
import { beforeAll, afterAll, beforeEach, afterEach } from '@jest/globals';

// Mock environment variables
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-key';
process.env.REDIS_HOST = 'localhost';
process.env.REDIS_PORT = '6379';
process.env.REDIS_DB = '1'; // Use test database

// Global test setup
beforeAll(async () => {
  console.log('🧪 Starting test suite...');
  
  // Setup test database
  // Setup test Redis
  // Mock external services
});

afterAll(async () => {
  console.log('🧪 Cleaning up test suite...');
  
  // Cleanup test database
  // Cleanup test Redis
  // Restore mocks
});

beforeEach(() => {
  // Reset mocks before each test
  jest.clearAllMocks();
});

afterEach(() => {
  // Cleanup after each test
});

// Global test utilities
global.testUtils = {
  generateTestUser: () => ({
    id: 'test-user-id',
    email: 'test@example.com',
    role: 'user',
    permissions: ['read', 'write']
  }),
  
  generateTestToken: (user) => {
    const jwt = require('jsonwebtoken');
    return jwt.sign(user, process.env.JWT_SECRET, { expiresIn: '1h' });
  },
  
  generateTestFile: () => ({
    fieldname: 'file',
    originalname: 'test.jpg',
    encoding: '7bit',
    mimetype: 'image/jpeg',
    size: 1024,
    buffer: Buffer.from('test image content')
  }),
  
  sleep: (ms) => new Promise(resolve => setTimeout(resolve, ms))
};
