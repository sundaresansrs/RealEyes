import winston from 'winston';
import path from 'path';
import { fileURLToPath } from 'url';
import config from './config.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

class Logger {
  constructor(serviceName) {
    this.serviceName = serviceName;
    this.logger = this.createLogger();
  }

  createLogger() {
    try {
      // Get logging configuration
      const logLevel = config.getLogging('level');
      const logFormat = config.getLogging('format');
      const fileRotation = config.getLogging('file_rotation');
      const maxFileSize = config.getLogging('max_file_size_mb') * 1024 * 1024;
      const backupCount = config.getLogging('backup_count');

      // Create logs directory if it doesn't exist
      const logsDir = path.join(__dirname, '..', 'logs');
      
      // Custom format for structured logging
      const customFormat = winston.format.combine(
        winston.format.timestamp({
          format: 'YYYY-MM-DD HH:mm:ss'
        }),
        winston.format.errors({ stack: true }),
        winston.format.json(),
        winston.format.printf(({ timestamp, level, message, service, ...meta }) => {
          const logEntry = {
            timestamp,
            level: level.toUpperCase(),
            service: service || this.serviceName,
            message,
            ...meta
          };
          return JSON.stringify(logEntry);
        })
      );

      // Console format for development
      const consoleFormat = winston.format.combine(
        winston.format.colorize(),
        winston.format.timestamp({
          format: 'HH:mm:ss'
        }),
        winston.format.printf(({ timestamp, level, message, service, ...meta }) => {
          const metaStr = Object.keys(meta).length ? JSON.stringify(meta, null, 2) : '';
          return `[${timestamp}] ${level}: ${service || this.serviceName} - ${message} ${metaStr}`;
        })
      );

      // Transports
      const transports = [];

      // File transport for all logs
      if (fileRotation) {
        transports.push(
          new winston.transports.File({
            filename: path.join(logsDir, `${this.serviceName}.log`),
            level: logLevel,
            format: customFormat,
            maxsize: maxFileSize,
            maxFiles: backupCount,
            tailable: true
          })
        );

        // Separate error file
        transports.push(
          new winston.transports.File({
            filename: path.join(logsDir, `${this.serviceName}-error.log`),
            level: 'error',
            format: customFormat,
            maxsize: maxFileSize,
            maxFiles: backupCount,
            tailable: true
          })
        );
      } else {
        transports.push(
          new winston.transports.File({
            filename: path.join(logsDir, `${this.serviceName}.log`),
            level: logLevel,
            format: customFormat
          })
        );
      }

      // Console transport for development
      if (config.isDevelopment()) {
        transports.push(
          new winston.transports.Console({
            level: logLevel,
            format: consoleFormat
          })
        );
      }

      const logger = winston.createLogger({
        level: logLevel,
        format: customFormat,
        defaultMeta: { service: this.serviceName },
        transports,
        exitOnError: false
      });

      // Handle uncaught exceptions
      logger.exceptions.handle(
        new winston.transports.File({
          filename: path.join(logsDir, 'exceptions.log'),
          format: customFormat
        })
      );

      // Handle unhandled promise rejections
      logger.rejections.handle(
        new winston.transports.File({
          filename: path.join(logsDir, 'rejections.log'),
          format: customFormat
        })
      );

      return logger;
    } catch (error) {
      console.error(`Failed to create logger for ${this.serviceName}:`, error);
      // Fallback to basic console logging
      return winston.createLogger({
        level: 'info',
        format: winston.format.simple(),
        transports: [new winston.transports.Console()]
      });
    }
  }

  // Standard logging methods
  debug(message, meta = {}) {
    this.logger.debug(message, meta);
  }

  info(message, meta = {}) {
    this.logger.info(message, meta);
  }

  warn(message, meta = {}) {
    this.logger.warn(message, meta);
  }

  error(message, meta = {}) {
    this.logger.error(message, meta);
  }

  // Structured logging methods
  logRequest(req, res, responseTime) {
    this.info('HTTP Request', {
      method: req.method,
      url: req.url,
      userAgent: req.get('User-Agent'),
      ip: req.ip || req.connection.remoteAddress,
      statusCode: res.statusCode,
      responseTime: `${responseTime}ms`,
      contentLength: res.get('Content-Length') || 0
    });
  }

  logError(error, req = null) {
    const errorMeta = {
      name: error.name,
      message: error.message,
      stack: error.stack
    };

    if (req) {
      errorMeta.request = {
        method: req.method,
        url: req.url,
        headers: req.headers,
        body: req.body
      };
    }

    this.error('Application Error', errorMeta);
  }

  logModelPrediction(modelType, inputData, result, processingTime) {
    this.info('Model Prediction', {
      modelType,
      inputSize: this.getInputSize(inputData),
      prediction: result.prediction || result.result,
      confidence: result.confidence || result.confidence_score,
      processingTime: `${processingTime}ms`,
      timestamp: new Date().toISOString()
    });
  }

  logServiceHealth(serviceName, status, details = {}) {
    this.info('Service Health Check', {
      serviceName,
      status,
      ...details,
      timestamp: new Date().toISOString()
    });
  }

  logSecurityEvent(eventType, details = {}) {
    this.warn('Security Event', {
      eventType,
      ...details,
      timestamp: new Date().toISOString()
    });
  }

  logPerformance(operation, duration, details = {}) {
    this.info('Performance Metric', {
      operation,
      duration: `${duration}ms`,
      ...details,
      timestamp: new Date().toISOString()
    });
  }

  // Utility methods
  getInputSize(inputData) {
    if (typeof inputData === 'string') {
      return `${inputData.length} characters`;
    } else if (inputData && inputData.size) {
      return `${inputData.size} bytes`;
    } else if (Array.isArray(inputData)) {
      return `${inputData.length} items`;
    } else if (inputData && typeof inputData === 'object') {
      return `${JSON.stringify(inputData).length} bytes`;
    }
    return 'unknown';
  }

  // Create child logger with additional context
  child(context) {
    return {
      debug: (message, meta = {}) => this.debug(message, { ...context, ...meta }),
      info: (message, meta = {}) => this.info(message, { ...context, ...meta }),
      warn: (message, meta = {}) => this.warn(message, { ...context, ...meta }),
      error: (message, meta = {}) => this.error(message, { ...context, ...meta })
    };
  }

  // Get raw winston logger for advanced usage
  getWinstonLogger() {
    return this.logger;
  }
}

// Create and export logger instances for each service
const gatewayLogger = new Logger('gateway');
const visionLogger = new Logger('vision');
const audioLogger = new Logger('audio');
const textLogger = new Logger('text');

export {
  Logger,
  gatewayLogger,
  visionLogger,
  audioLogger,
  textLogger
};

export default Logger;
