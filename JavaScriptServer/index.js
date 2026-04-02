import express from 'express';
import multer from 'multer';
import path from 'path';
import bodyParser from 'body-parser';
import fs from 'fs';
import axios from 'axios';
import { dirname } from 'path';
import { fileURLToPath } from 'url';
import FormData from 'form-data';
import config from '../shared/config.js';
import ValidationMiddleware from '../shared/validators.js';
import { gatewayLogger } from '../shared/logger.js';
import { authMiddleware } from '../shared/auth.js';
import databaseManager from '../shared/database.js';
import { RateLimiter, rateLimiters } from '../shared/rateLimiter.js';
import cacheManager from '../shared/cache.js';
import { CacheMiddleware, cacheMiddleware } from '../shared/cacheMiddleware.js';
import authRoutes from './routes/auth.js';

// Custom error classes
class RealEyesError extends Error {
  constructor(message, statusCode = 500, code = 'INTERNAL_ERROR') {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.name = 'RealEyesError';
  }
}

class ValidationError extends RealEyesError {
  constructor(message) {
    super(message, 400, 'VALIDATION_ERROR');
    this.name = 'ValidationError';
  }
}

class ServiceUnavailableError extends RealEyesError {
  constructor(service) {
    super(`${service} service is unavailable`, 503, 'SERVICE_UNAVAILABLE');
    this.name = 'ServiceUnavailableError';
  }
}

// Middleware for error handling
const errorHandler = (err, req, res, next) => {
  gatewayLogger.logError(err, req);

  if (err instanceof RealEyesError) {
    return res.status(err.statusCode).json({
      error: true,
      code: err.code,
      message: err.message,
      timestamp: new Date().toISOString()
    });
  }

  // Default error response
  res.status(500).json({
    error: true,
    code: 'INTERNAL_ERROR',
    message: 'Internal server error',
    timestamp: new Date().toISOString()
  });
};

// Middleware for async error handling
const asyncHandler = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};

// Request validation middleware
const validateRequest = (req, res, next) => {
  if (req.method === 'POST' && !req.body && !req.file) {
    throw new ValidationError('Request body or file is required');
  }
  next();
};

// Request logging middleware
const requestLogger = (req, res, next) => {
  const startTime = Date.now();
  
  res.on('finish', () => {
    const responseTime = Date.now() - startTime;
    gatewayLogger.logRequest(req, res, responseTime);
  });
  
  next();
};

const app = express();
const port = process.env.PORT || config.getService('gateway').port;
const __dirname = dirname(fileURLToPath(import.meta.url));

// Initialize database
let dbInitialized = false;

async function initializeApp() {
  try {
    // Initialize database
    await databaseManager.initialize();
    dbInitialized = true;
    
    // Initialize cache
    await cacheManager.connect();
    
    gatewayLogger.info('Application initialized successfully', {
      database: dbInitialized,
      cache: cacheManager.connected
    });
  } catch (error) {
    gatewayLogger.error('Failed to initialize application', { error: error.message });
    process.exit(1);
  }
}

app.use(requestLogger);
app.use(express.static("public"));
app.use(bodyParser.urlencoded({extended:true}));
app.use(bodyParser.json({limit: '10mb'}));
app.use(ValidationMiddleware.sanitizeInput);

// Apply rate limiting
app.use(rateLimiters.general.create());

// Authentication routes (no auth required)
app.use('/api/auth', authRoutes);

// API routes with authentication
app.use('/api', authMiddleware.authenticate);

const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, 'uploads/');
    },
    filename: (req, file, cb) => {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, uniqueSuffix + path.extname(file.originalname));
    }
});

const upload = multer({ storage: storage });

const uploadDir = './uploads';
if (!fs.existsSync(uploadDir)){
    fs.mkdirSync(uploadDir);
}

app.get("/",(req,res)=>{
  res.render("index.ejs");
})

app.get("/text" , (req,res)=>{
    res.render("text.ejs");
})

app.get("/audio",(req,res)=>{
    res.render("audio.ejs");
})

app.get("/visualmedia",(req,res)=>{
    res.render("image.ejs");
})

app.post("/api/text", 
  rateLimiters.inference.create(),
  cacheMiddleware.model.cacheModelResult('text'),
  ValidationMiddleware.validateContentType(['application/json']), 
  ValidationMiddleware.validateText, 
  asyncHandler(async (req, res) => {
    const { text } = req.body;
    
    try {
      // Check if result is already cached (handled by middleware)
      if (res.locals.cached) {
        return;
      }
      
      let response = await axios.post(config.getServiceUrl('text', 'classify'), {
        text: text
      }, {
        timeout: config.getLimit('request_timeout_ms'),
        headers: {
          'Content-Type': 'application/json'
        }
      });
      
      let confidence = response.data.confidence;
      confidence = parseInt(parseFloat(confidence * 100));
      response.data.confidence = confidence;
      
      // Store analysis history
      await databaseManager.createAnalysisRecord({
        user_id: req.user.userId,
        media_type: 'text',
        result: response.data,
        confidence: confidence,
        processing_time: 0,
        model_version: '2.0.0',
        ip_address: req.ip,
        user_agent: req.get('User-Agent')
      });
      
      res.json({
        success: true,
        data: response.data,
        cached: false,
        timestamp: new Date().toISOString()
      });
    } catch (error) {
      if (error.code === 'ECONNREFUSED') {
        throw new RealEyesError('Text detection service unavailable');
      }
      throw new RealEyesError(`Text analysis failed: ${error.message}`);
    }
  }));

app.post('/api/detect', 
  rateLimiters.upload.create(),
  upload.single('file'), 
  ValidationMiddleware.validateFile, 
  asyncHandler(async (req, res) => {
    let filePath;
    try {
      filePath = path.join(__dirname, 'uploads', req.file.filename);
      
      // Verify file exists
      if (!fs.existsSync(filePath)) {
        throw new RealEyesError('Uploaded file not found');
      }
      
      const formData = new FormData();
      formData.append('file', fs.createReadStream(filePath));
      
      let apiUrl;
      if (req.file.mimetype.startsWith('image/')) {
        apiUrl = config.getServiceUrl('vision', 'predict');
      } else if (req.file.mimetype.startsWith('video/')) {
        apiUrl = config.getServiceUrl('vision', 'predict_video');
      } else {
        throw new ValidationError('Unsupported file type');
      }
      
      const response = await axios.post(apiUrl, formData, {
        headers: {
          ...formData.getHeaders()
        },
        timeout: config.getLimit('request_timeout_ms')
      });
      
      let result;
      if (req.file.mimetype.startsWith('video/')) {
        const consolidatedResponse = {
          predictions: response.data.map(pred => ({
            prediction: pred.prediction,
            probability: pred.probability
          }))
        };
        result = consolidatedResponse;
      } else {
        result = response.data;
      }
      
      // Store analysis history
      await databaseManager.createAnalysisRecord({
        user_id: req.user.userId,
        media_type: req.file.mimetype.startsWith('image/') ? 'image' : 'video',
        file_name: req.file.originalname,
        file_size: req.file.size,
        result: result,
        confidence: result.confidence || 0,
        processing_time: 0, // Would be calculated
        model_version: '2.0.0',
        ip_address: req.ip,
        user_agent: req.get('User-Agent')
      });
      
      res.json({
        success: true,
        data: result,
        fileInfo: {
          name: req.file.originalname,
          size: req.file.size,
          type: req.file.mimetype
        },
        timestamp: new Date().toISOString()
      });
      
    } catch (error) {
      if (error.code === 'ECONNREFUSED') {
        throw new RealEyesError('Vision detection service unavailable');
      }
      throw error;
    } finally {
      // Clean up uploaded file
      if (filePath && fs.existsSync(filePath)) {
        fs.unlink(filePath, (err) => {
          if (err) {
            console.error('Error deleting file:', err.message);
          } else {
            console.log('File deleted successfully:', req.file.filename);
          }
        });
      }
    }
  }));

// Enhanced health check
app.get('/health', async (req, res) => {
    try {
        const dbHealth = await databaseManager.healthCheck();
        const cacheHealth = await cacheManager.healthCheck();
        
        res.json({
            status: 'healthy',
            service: 'RealEyes Gateway',
            version: '2.0.0',
            database: dbHealth,
            cache: cacheHealth,
            timestamp: new Date().toISOString(),
            uptime: process.uptime(),
            memory: process.memoryUsage(),
            environment: config.isDevelopment() ? 'development' : 'production'
        });
    } catch (error) {
        res.status(500).json({
            status: 'unhealthy',
            error: error.message,
            timestamp: new Date().toISOString()
        });
    }
});

// Cache management endpoint (admin only)
app.delete('/api/cache', 
  authMiddleware.requireRole('admin'),
  asyncHandler(async (req, res) => {
    try {
      const pattern = req.query.pattern || '*';
      const deleted = await cacheManager.clearPattern(pattern);
      
      gatewayLogger.info('Cache cleared by admin', { 
        userId: req.user.userId,
        pattern,
        deleted 
      });
      
      res.json({
        success: true,
        message: `Cache cleared: ${deleted} keys deleted`,
        pattern,
        deleted,
        timestamp: new Date().toISOString()
      });
    } catch (error) {
      throw new RealEyesError(`Failed to clear cache: ${error.message}`);
    }
  }));

// Cache statistics endpoint (admin only)
app.get('/api/cache/stats', 
  authMiddleware.requireRole('admin'),
  asyncHandler(async (req, res) => {
    try {
      const health = await cacheManager.healthCheck();
      
      res.json({
        success: true,
        data: health,
        timestamp: new Date().toISOString()
      });
    } catch (error) {
      throw new RealEyesError(`Failed to get cache stats: ${error.message}`);
    }
  }));

// 404 handler
app.use('*', (req, res) => {
    res.status(404).json({
        error: true,
        code: 'NOT_FOUND',
        message: 'Endpoint not found',
        timestamp: new Date().toISOString()
    });
});

// Error handling middleware (must be last)
app.use(errorHandler);

app.listen(port, async () => {
    await initializeApp();
    
    gatewayLogger.info('RealEyes Gateway server started', {
        port: port,
        environment: config.isDevelopment() ? 'development' : 'production',
        node_version: process.version,
        database_connected: dbInitialized
    });
});
