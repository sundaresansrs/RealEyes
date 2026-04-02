import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

class ConfigManager {
  constructor() {
    this.config = null;
    this.loadConfig();
  }

  loadConfig() {
    try {
      const configPath = path.join(__dirname, '..', 'config', 'services.json');
      const configData = fs.readFileSync(configPath, 'utf8');
      this.config = JSON.parse(configData);
      console.log('[Config] Configuration loaded successfully');
    } catch (error) {
      console.error('[Config] Failed to load configuration:', error.message);
      throw new Error(`Configuration loading failed: ${error.message}`);
    }
  }

  getService(serviceName) {
    if (!this.config || !this.config.services || !this.config.services[serviceName]) {
      throw new Error(`Service configuration not found: ${serviceName}`);
    }
    return this.config.services[serviceName];
  }

  getModel(modelName) {
    if (!this.config || !this.config.models || !this.config.models[modelName]) {
      throw new Error(`Model configuration not found: ${modelName}`);
    }
    return this.config.models[modelName];
  }

  getServiceUrl(serviceName, endpoint = null) {
    const service = this.getService(serviceName);
    const baseUrl = `${service.protocol}://${service.host}:${service.port}`;
    
    if (endpoint && service.endpoints && service.endpoints[endpoint]) {
      return baseUrl + service.endpoints[endpoint];
    }
    
    return baseUrl;
  }

  getLimit(limitName) {
    if (!this.config || !this.config.limits || !this.config.limits[limitName]) {
      throw new Error(`Limit configuration not found: ${limitName}`);
    }
    return this.config.limits[limitName];
  }

  getSecurity(setting) {
    if (!this.config || !this.config.security || !this.config.security[setting]) {
      throw new Error(`Security configuration not found: ${setting}`);
    }
    return this.config.security[setting];
  }

  getLogging(setting) {
    if (!this.config || !this.config.logging || !this.config.logging[setting]) {
      throw new Error(`Logging configuration not found: ${setting}`);
    }
    return this.config.logging[setting];
  }

  getAll() {
    if (!this.config) {
      throw new Error('Configuration not loaded');
    }
    return this.config;
  }

  reload() {
    this.loadConfig();
  }

  // Environment-specific overrides
  getEnvVar(key, defaultValue = null) {
    return process.env[key] || defaultValue;
  }

  isDevelopment() {
    return this.getEnvVar('NODE_ENV', 'development') === 'development';
  }

  isProduction() {
    return this.getEnvVar('NODE_ENV', 'development') === 'production';
  }
}

// Singleton instance
const configManager = new ConfigManager();

export default configManager;
