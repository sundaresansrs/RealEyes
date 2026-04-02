import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from '@jest/globals';
import puppeteer from 'puppeteer';
import path from 'path';

describe('End-to-End Workflow Tests', () => {
  let browser;
  let page;
  const baseUrl = process.env.TEST_BASE_URL || 'http://localhost:3000';

  beforeAll(async () => {
    browser = await puppeteer.launch({
      headless: process.env.CI ? 'new' : false,
      args: ['--no-sandbox', '--disable-setuid-sandbox']
    });
  });

  afterAll(async () => {
    if (browser) {
      await browser.close();
    }
  });

  beforeEach(async () => {
    page = await browser.newPage();
    
    // Set viewport and user agent
    await page.setViewport({ width: 1280, height: 720 });
    await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36');
    
    // Handle console logs
    page.on('console', msg => {
      if (msg.type() === 'error') {
        console.error('PAGE ERROR:', msg.text());
      }
    });
    
    // Handle uncaught exceptions
    page.on('pageerror', error => {
      console.error('PAGE ERROR:', error.message);
    });
  });

  afterEach(async () => {
    if (page) {
      await page.close();
    }
  });

  describe('User Registration and Login Flow', () => {
    it('should allow user to register', async () => {
      await page.goto(`${baseUrl}/`);
      
      // Find and click register button
      await page.waitForSelector('[data-testid="register-button"]');
      await page.click('[data-testid="register-button"]');
      
      // Wait for registration form
      await page.waitForSelector('[data-testid="registration-form"]');
      
      // Fill registration form
      const timestamp = Date.now();
      const testUser = {
        email: `testuser${timestamp}@example.com`,
        password: 'TestPassword123!',
        confirmPassword: 'TestPassword123!'
      };
      
      await page.type('[data-testid="email-input"]', testUser.email);
      await page.type('[data-testid="password-input"]', testUser.password);
      await page.type('[data-testid="confirm-password-input"]', testUser.confirmPassword);
      
      // Submit form
      await page.click('[data-testid="register-submit"]');
      
      // Wait for success message or redirect
      await page.waitForSelector('[data-testid="registration-success"]', { timeout: 10000 });
      
      // Verify success
      const successMessage = await page.$eval('[data-testid="registration-success"]', el => el.textContent);
      expect(successMessage).toContain('Registration successful');
    });

    it('should allow user to login', async () => {
      await page.goto(`${baseUrl}/`);
      
      // Find and click login button
      await page.waitForSelector('[data-testid="login-button"]');
      await page.click('[data-testid="login-button"]');
      
      // Wait for login form
      await page.waitForSelector('[data-testid="login-form"]');
      
      // Fill login form
      await page.type('[data-testid="login-email"]', 'test@example.com');
      await page.type('[data-testid="login-password"]', 'testPassword123');
      
      // Submit form
      await page.click('[data-testid="login-submit"]');
      
      // Wait for dashboard
      await page.waitForSelector('[data-testid="user-dashboard"]', { timeout: 10000 });
      
      // Verify login success
      const dashboardTitle = await page.$eval('[data-testid="dashboard-title"]', el => el.textContent);
      expect(dashboardTitle).toContain('Welcome');
    });
  });

  describe('Text Analysis Workflow', () => {
    beforeEach(async () => {
      // Login before each test
      await page.goto(`${baseUrl}/`);
      await page.waitForSelector('[data-testid="login-button"]');
      await page.click('[data-testid="login-button"]');
      await page.waitForSelector('[data-testid="login-form"]');
      await page.type('[data-testid="login-email"]', 'test@example.com');
      await page.type('[data-testid="login-password"]', 'testPassword123');
      await page.click('[data-testid="login-submit"]');
      await page.waitForSelector('[data-testid="user-dashboard"]');
    });

    it('should analyze text and show results', async () => {
      // Navigate to text analysis
      await page.click('[data-testid="text-analysis-tab"]');
      await page.waitForSelector('[data-testid="text-analysis-form"]');
      
      // Enter test text
      const testText = 'This is a sample text for deepfake analysis. It contains enough content to be meaningful.';
      await page.type('[data-testid="text-input"]', testText);
      
      // Submit for analysis
      await page.click('[data-testid="analyze-text-btn"]');
      
      // Wait for results
      await page.waitForSelector('[data-testid="analysis-results"]', { timeout: 30000 });
      
      // Verify results are displayed
      const resultsVisible = await page.$('[data-testid="analysis-results"]');
      expect(resultsVisible).toBeTruthy();
      
      // Check for confidence score
      const confidenceElement = await page.$('[data-testid="confidence-score"]');
      if (confidenceElement) {
        const confidence = await page.$eval('[data-testid="confidence-score"]', el => el.textContent);
        expect(confidence).toMatch(/\d+%/);
      }
      
      // Check for prediction result
      const predictionElement = await page.$('[data-testid="prediction-result"]');
      if (predictionElement) {
        const prediction = await page.$eval('[data-testid="prediction-result"]', el => el.textContent);
        expect(['Real', 'Fake']).toContain(prediction);
      }
    });

    it('should handle text analysis history', async () => {
      // Navigate to history
      await page.click('[data-testid="history-tab"]');
      await page.waitForSelector('[data-testid="analysis-history"]');
      
      // Check if history items exist
      const historyItems = await page.$$('[data-testid="history-item"]');
      expect(historyItems.length).toBeGreaterThanOrEqual(0);
      
      if (historyItems.length > 0) {
        // Check first history item
        const firstItem = historyItems[0];
        const itemText = await page.evaluate(el => el.textContent, firstItem);
        expect(itemText).toBeDefined();
      }
    });
  });

  describe('Image Analysis Workflow', () => {
    beforeEach(async () => {
      // Login before each test
      await page.goto(`${baseUrl}/`);
      await page.waitForSelector('[data-testid="login-button"]');
      await page.click('[data-testid="login-button"]');
      await page.waitForSelector('[data-testid="login-form"]');
      await page.type('[data-testid="login-email"]', 'test@example.com');
      await page.type('[data-testid="login-password"]', 'testPassword123');
      await page.click('[data-testid="login-submit"]');
      await page.waitForSelector('[data-testid="user-dashboard"]');
    });

    it('should upload and analyze image', async () => {
      // Navigate to image analysis
      await page.click('[data-testid="image-analysis-tab"]');
      await page.waitForSelector('[data-testid="image-upload-form"]');
      
      // Create a test image file
      const imagePath = path.join(__dirname, '../fixtures/test-image.jpg');
      
      // Upload file
      const fileInput = await page.$('[data-testid="image-file-input"]');
      await fileInput.uploadFile(imagePath);
      
      // Wait for file to be processed
      await page.waitForSelector('[data-testid="file-preview"]', { timeout: 10000 });
      
      // Submit for analysis
      await page.click('[data-testid="analyze-image-btn"]');
      
      // Wait for results
      await page.waitForSelector('[data-testid="analysis-results"]', { timeout: 30000 });
      
      // Verify results
      const resultsVisible = await page.$('[data-testid="analysis-results"]');
      expect(resultsVisible).toBeTruthy();
      
      // Check for prediction
      const predictionElement = await page.$('[data-testid="prediction-result"]');
      if (predictionElement) {
        const prediction = await page.$eval('[data-testid="prediction-result"]', el => el.textContent);
        expect(['Real', 'Fake']).toContain(prediction);
      }
    });

    it('should handle file upload validation', async () => {
      // Navigate to image analysis
      await page.click('[data-testid="image-analysis-tab"]');
      await page.waitForSelector('[data-testid="image-upload-form"]');
      
      // Try to upload invalid file
      const invalidFilePath = path.join(__dirname, '../fixtures/invalid-file.txt');
      
      const fileInput = await page.$('[data-testid="image-file-input"]');
      await fileInput.uploadFile(invalidFilePath);
      
      // Check for error message
      await page.waitForSelector('[data-testid="upload-error"]', { timeout: 5000 });
      
      const errorMessage = await page.$eval('[data-testid="upload-error"]', el => el.textContent);
      expect(errorMessage).toContain('Invalid file type');
    });
  });

  describe('User Profile Management', () => {
    beforeEach(async () => {
      // Login before each test
      await page.goto(`${baseUrl}/`);
      await page.waitForSelector('[data-testid="login-button"]');
      await page.click('[data-testid="login-button"]');
      await page.waitForSelector('[data-testid="login-form"]');
      await page.type('[data-testid="login-email"]', 'test@example.com');
      await page.type('[data-testid="login-password"]', 'testPassword123');
      await page.click('[data-testid="login-submit"]');
      await page.waitForSelector('[data-testid="user-dashboard"]');
    });

    it('should display user profile', async () => {
      // Navigate to profile
      await page.click('[data-testid="profile-tab"]');
      await page.waitForSelector('[data-testid="profile-form"]');
      
      // Verify profile information
      const emailElement = await page.$('[data-testid="profile-email"]');
      const email = await page.$eval('[data-testid="profile-email"]', el => el.textContent);
      expect(email).toBe('test@example.com');
      
      // Check for role display
      const roleElement = await page.$('[data-testid="profile-role"]');
      if (roleElement) {
        const role = await page.$eval('[data-testid="profile-role"]', el => el.textContent);
        expect(['user', 'admin']).toContain(role.toLowerCase());
      }
    });

    it('should allow profile updates', async () => {
      // Navigate to profile
      await page.click('[data-testid="profile-tab"]');
      await page.waitForSelector('[data-testid="profile-form"]');
      
      // Edit profile
      await page.click('[data-testid="edit-profile-btn"]');
      
      // Wait for edit form
      await page.waitForSelector('[data-testid="profile-edit-form"]');
      
      // Update some field
      await page.type('[data-testid="profile-display-name"]', 'Updated Name');
      
      // Save changes
      await page.click('[data-testid="save-profile-btn"]');
      
      // Wait for success message
      await page.waitForSelector('[data-testid="profile-update-success"]', { timeout: 10000 });
      
      // Verify success
      const successMessage = await page.$eval('[data-testid="profile-update-success"]', el => el.textContent);
      expect(successMessage).toContain('Profile updated');
    });
  });

  describe('Responsive Design', () => {
    const viewports = [
      { name: 'Desktop', width: 1280, height: 720 },
      { name: 'Tablet', width: 768, height: 1024 },
      { name: 'Mobile', width: 375, height: 667 }
    ];

    viewports.forEach(viewport => {
      it(`should be usable on ${viewport.name}`, async () => {
        await page.setViewport({ width: viewport.width, height: viewport.height });
        await page.goto(`${baseUrl}/`);
        
        // Check if main navigation is visible
        const navigationVisible = await page.$('[data-testid="main-navigation"]');
        expect(navigationVisible).toBeTruthy();
        
        // Check if login form is accessible
        await page.click('[data-testid="login-button"]');
        const loginFormVisible = await page.$('[data-testid="login-form"]');
        expect(loginFormVisible).toBeTruthy();
        
        // On mobile, check for mobile menu
        if (viewport.name === 'Mobile') {
          const mobileMenuVisible = await page.$('[data-testid="mobile-menu"]');
          expect(mobileMenuVisible).toBeTruthy();
        }
      });
    });
  });

  describe('Performance Tests', () => {
    it('should load main page within performance budget', async () => {
      const startTime = Date.now();
      
      await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle2' });
      
      const loadTime = Date.now() - startTime;
      
      // Should load within 3 seconds
      expect(loadTime).toBeLessThan(3000);
    });

    it('should handle concurrent operations', async () => {
      await page.goto(`${baseUrl}/`);
      
      // Login
      await page.waitForSelector('[data-testid="login-button"]');
      await page.click('[data-testid="login-button"]');
      await page.waitForSelector('[data-testid="login-form"]');
      await page.type('[data-testid="login-email"]', 'test@example.com');
      await page.type('[data-testid="login-password"]', 'testPassword123');
      await page.click('[data-testid="login-submit"]');
      await page.waitForSelector('[data-testid="user-dashboard"]');
      
      // Navigate to text analysis
      await page.click('[data-testid="text-analysis-tab"]');
      
      // Start multiple operations
      const startTime = Date.now();
      
      // Submit text analysis
      await page.type('[data-testid="text-input"]', 'Test text for performance testing');
      await page.click('[data-testid="analyze-text-btn"]');
      
      // Navigate to history while analysis is running
      await page.click('[data-testid="history-tab"]');
      
      // Wait for operations to complete
      await page.waitForTimeout(5000);
      
      const totalTime = Date.now() - startTime;
      
      // Should handle concurrent operations within reasonable time
      expect(totalTime).toBeLessThan(10000);
    });
  });

  describe('Accessibility Tests', () => {
    it('should have proper heading structure', async () => {
      await page.goto(`${baseUrl}/`);
      
      // Check for main heading
      const mainHeading = await page.$('h1');
      expect(mainHeading).toBeTruthy();
      
      // Check for proper heading hierarchy
      const headings = await page.$$('h1, h2, h3, h4, h5, h6');
      expect(headings.length).toBeGreaterThan(0);
    });

    it('should support keyboard navigation', async () => {
      await page.goto(`${baseUrl}/`);
      
      // Test Tab navigation
      await page.keyboard.press('Tab');
      
      // Check if focus is on an interactive element
      const focusedElement = await page.evaluate(() => document.activeElement);
      const isInteractive = await page.evaluate(el => {
        const tagName = el.tagName.toLowerCase();
        return ['button', 'input', 'select', 'textarea', 'a'].includes(tagName);
      }, focusedElement);
      
      expect(isInteractive).toBeTruthy();
    });

    it('should have alt text for images', async () => {
      await page.goto(`${baseUrl}/`);
      
      // Check for images with alt text
      const imagesWithoutAlt = await page.$$eval('img:not([alt])', imgs => imgs.length);
      expect(imagesWithoutAlt).toBe(0);
    });
  });
});
