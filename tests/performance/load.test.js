import { describe, it, expect, beforeAll, afterAll } from '@jest/globals';
import request from 'supertest';
import { performance } from 'perf_hooks';

// Import your app
// import app from '../../JavaScriptServer/index.js';

describe('Performance Tests', () => {
  let server;
  const baseUrl = 'http://localhost:3000';

  beforeAll(async () => {
    // Start test server or use existing one
    // server = app.listen(3000);
  });

  afterAll(async () => {
    if (server) {
      server.close();
    }
  });

  describe('Response Time Tests', () => {
    it('should respond to health check within 100ms', async () => {
      const start = performance.now();
      
      const response = await request(baseUrl)
        .get('/health')
        .expect(200);
      
      const duration = performance.now() - start;
      
      expect(duration).toBeLessThan(100);
      expect(response.body.status).toBe('healthy');
    });

    it('should handle authentication within 500ms', async () => {
      const start = performance.now();
      
      const response = await request(baseUrl)
        .post('/api/auth/login')
        .send({
          email: 'test@example.com',
          password: 'testPassword123'
        })
        .expect(200);
      
      const duration = performance.now() - start;
      
      expect(duration).toBeLessThan(500);
      expect(response.body.success).toBe(true);
    });

    it('should handle text analysis within 10s', async () => {
      const start = performance.now();
      
      const response = await request(baseUrl)
        .post('/api/text')
        .set('Authorization', 'Bearer valid-test-token')
        .send({
          text: 'This is a test text for performance analysis. It should be processed efficiently.'
        })
        .expect(200);
      
      const duration = performance.now() - start;
      
      expect(duration).toBeLessThan(10000); // 10 seconds for ML processing
      expect(response.body.success).toBe(true);
    });
  });

  describe('Load Tests', () => {
    it('should handle 10 concurrent requests', async () => {
      const concurrentRequests = 10;
      const promises = [];
      
      const start = performance.now();
      
      for (let i = 0; i < concurrentRequests; i++) {
        promises.push(
          request(baseUrl)
            .get('/health')
            .expect(200)
        );
      }
      
      const results = await Promise.all(promises);
      const duration = performance.now() - start;
      
      // All requests should succeed
      results.forEach(response => {
        expect(response.body.status).toBe('healthy');
      });
      
      // Should handle concurrent requests efficiently
      expect(duration).toBeLessThan(1000);
    });

    it('should handle 50 concurrent requests', async () => {
      const concurrentRequests = 50;
      const promises = [];
      
      const start = performance.now();
      
      for (let i = 0; i < concurrentRequests; i++) {
        promises.push(
          request(baseUrl)
            .get('/health')
            .expect(200)
        );
      }
      
      const results = await Promise.allSettled(promises);
      const duration = performance.now() - start;
      
      // Most requests should succeed
      const successfulRequests = results.filter(r => r.status === 'fulfilled').length;
      expect(successfulRequests).toBeGreaterThan(40);
      
      // Should handle load within reasonable time
      expect(duration).toBeLessThan(5000);
    });

    it('should handle rate limiting properly', async () => {
      const requestsPerMinute = 100;
      const promises = [];
      
      // Send requests rapidly to trigger rate limiting
      for (let i = 0; i < requestsPerMinute; i++) {
        promises.push(
          request(baseUrl)
            .get('/health')
        );
      }
      
      const results = await Promise.allSettled(promises);
      
      // Some requests should be rate limited
      const rateLimitedRequests = results.filter(r => 
        r.status === 'fulfilled' && r.value.status === 429
      ).length;
      
      expect(rateLimitedRequests).toBeGreaterThan(0);
    });
  });

  describe('Memory Usage Tests', () => {
    it('should not leak memory during repeated requests', async () => {
      const initialMemory = process.memoryUsage();
      const iterations = 100;
      
      for (let i = 0; i < iterations; i++) {
        await request(baseUrl)
          .get('/health')
          .expect(200);
      }
      
      // Force garbage collection if available
      if (global.gc) {
        global.gc();
      }
      
      const finalMemory = process.memoryUsage();
      const memoryIncrease = finalMemory.heapUsed - initialMemory.heapUsed;
      
      // Memory increase should be minimal (< 50MB)
      expect(memoryIncrease).toBeLessThan(50 * 1024 * 1024);
    });

    it('should handle large file uploads efficiently', async () => {
      const largeText = 'x'.repeat(10000); // 10KB text
      
      const start = performance.now();
      
      const response = await request(baseUrl)
        .post('/api/text')
        .set('Authorization', 'Bearer valid-test-token')
        .send({
          text: largeText
        })
        .expect(200);
      
      const duration = performance.now() - start;
      
      expect(duration).toBeLessThan(5000);
      expect(response.body.success).toBe(true);
    });
  });

  describe('Stress Tests', () => {
    it('should handle sustained load', async () => {
      const duration = 30000; // 30 seconds
      const requestsPerSecond = 10;
      const interval = 1000 / requestsPerSecond;
      
      let totalRequests = 0;
      let successfulRequests = 0;
      let failedRequests = 0;
      
      const startTime = performance.now();
      const endTime = startTime + duration;
      
      const sendRequest = async () => {
        try {
          await request(baseUrl)
            .get('/health')
            .expect(200);
          successfulRequests++;
        } catch (error) {
          failedRequests++;
        }
        totalRequests++;
      };
      
      // Send requests continuously
      const intervalId = setInterval(sendRequest, interval);
      
      // Wait for test duration
      await new Promise(resolve => setTimeout(resolve, duration));
      
      clearInterval(intervalId);
      
      const actualDuration = performance.now() - startTime;
      const actualRPS = totalRequests / (actualDuration / 1000);
      
      expect(totalRequests).toBeGreaterThan(200);
      expect(successfulRequests / totalRequests).toBeGreaterThan(0.95); // 95% success rate
      expect(actualRPS).toBeGreaterThan(5); // At least 5 RPS sustained
    });

    it('should recover from temporary failures', async () => {
      // Simulate temporary failure by sending invalid requests
      const invalidRequests = 20;
      
      for (let i = 0; i < invalidRequests; i++) {
        await request(baseUrl)
          .get('/invalid-endpoint')
          .expect(404);
      }
      
      // Verify service recovers
      const recoveryTime = performance.now();
      
      const response = await request(baseUrl)
        .get('/health')
        .expect(200);
      
      const recoveryDuration = performance.now() - recoveryTime;
      
      expect(recoveryDuration).toBeLessThan(1000);
      expect(response.body.status).toBe('healthy');
    });
  });

  describe('Resource Usage Tests', () => {
    it('should have reasonable CPU usage during normal operation', async () => {
      const startCPU = process.cpuUsage();
      
      // Perform normal operations
      for (let i = 0; i < 50; i++) {
        await request(baseUrl)
          .get('/health')
          .expect(200);
      }
      
      const endCPU = process.cpuUsage(startCPU);
      const cpuPercent = (endCPU.user + endCPU.system) / 1000000; // Convert to seconds
      
      // CPU usage should be reasonable (< 50% of one core)
      expect(cpuPercent).toBeLessThan(0.5);
    });

    it('should maintain response times under load', async () => {
      const loadLevels = [1, 5, 10, 20];
      const results = {};
      
      for (const load of loadLevels) {
        const promises = [];
        const startTimes = [];
        
        // Send concurrent requests
        for (let i = 0; i < load; i++) {
          const requestStart = performance.now();
          startTimes.push(requestStart);
          
          promises.push(
            request(baseUrl)
              .get('/health')
              .then(response => {
                const duration = performance.now() - requestStart;
                return { status: response.status, duration };
              })
          );
        }
        
        const loadResults = await Promise.all(promises);
        
        // Calculate statistics
        const durations = loadResults.map(r => r.duration);
        const avgDuration = durations.reduce((a, b) => a + b, 0) / durations.length;
        const maxDuration = Math.max(...durations);
        const minDuration = Math.min(...durations);
        
        results[load] = {
          avg: avgDuration,
          max: maxDuration,
          min: minDuration,
          successRate: loadResults.filter(r => r.status === 200).length / load
        };
      }
      
      // Response times should remain reasonable even under load
      expect(results[1].avg).toBeLessThan(100); // Single request: < 100ms
      expect(results[5].avg).toBeLessThan(200); // 5 concurrent: < 200ms avg
      expect(results[10].avg).toBeLessThan(500); // 10 concurrent: < 500ms avg
      expect(results[20].avg).toBeLessThan(1000); // 20 concurrent: < 1s avg
      
      // Success rates should remain high
      Object.values(results).forEach(result => {
        expect(result.successRate).toBeGreaterThan(0.95); // 95% success rate
      });
    });
  });
});
