import json
import os
from pathlib import Path
from typing import Dict, Any, Optional

class ConfigManager:
    def __init__(self):
        self.config = None
        self.config_path = None
        self.load_config()

    def load_config(self) -> None:
        """Load configuration from JSON file"""
        try:
            # Get the directory of this file
            current_dir = Path(__file__).parent
            config_path = current_dir.parent / 'config' / 'services.json'
            
            if not config_path.exists():
                raise FileNotFoundError(f"Configuration file not found: {config_path}")
            
            with open(config_path, 'r', encoding='utf-8') as f:
                self.config = json.load(f)
            
            self.config_path = config_path
            print(f"[Config] Configuration loaded successfully from {config_path}")
            
        except Exception as e:
            print(f"[Config] Failed to load configuration: {str(e)}")
            raise Exception(f"Configuration loading failed: {str(e)}")

    def get_service(self, service_name: str) -> Dict[str, Any]:
        """Get service configuration"""
        if not self.config or 'services' not in self.config or service_name not in self.config['services']:
            raise ValueError(f"Service configuration not found: {service_name}")
        return self.config['services'][service_name]

    def get_model(self, model_name: str) -> Dict[str, Any]:
        """Get model configuration"""
        if not self.config or 'models' not in self.config or model_name not in self.config['models']:
            raise ValueError(f"Model configuration not found: {model_name}")
        return self.config['models'][model_name]

    def get_service_url(self, service_name: str, endpoint: Optional[str] = None) -> str:
        """Get full service URL"""
        service = self.get_service(service_name)
        base_url = f"{service['protocol']}://{service['host']}:{service['port']}"
        
        if endpoint and 'endpoints' in service and endpoint in service['endpoints']:
            return base_url + service['endpoints'][endpoint]
        
        return base_url

    def get_limit(self, limit_name: str) -> Any:
        """Get limit configuration"""
        if not self.config or 'limits' not in self.config or limit_name not in self.config['limits']:
            raise ValueError(f"Limit configuration not found: {limit_name}")
        return self.config['limits'][limit_name]

    def get_security(self, setting: str) -> Any:
        """Get security configuration"""
        if not self.config or 'security' not in self.config or setting not in self.config['security']:
            raise ValueError(f"Security configuration not found: {setting}")
        return self.config['security'][setting]

    def get_logging(self, setting: str) -> Any:
        """Get logging configuration"""
        if not self.config or 'logging' not in self.config or setting not in self.config['logging']:
            raise ValueError(f"Logging configuration not found: {setting}")
        return self.config['logging'][setting]

    def get_all(self) -> Dict[str, Any]:
        """Get entire configuration"""
        if not self.config:
            raise ValueError("Configuration not loaded")
        return self.config

    def reload(self) -> None:
        """Reload configuration"""
        self.load_config()

    def get_env_var(self, key: str, default: Any = None) -> Any:
        """Get environment variable with default"""
        return os.getenv(key, default)

    def is_development(self) -> bool:
        """Check if running in development mode"""
        return self.get_env_var('FLASK_ENV', 'development') == 'development'

    def is_production(self) -> bool:
        """Check if running in production mode"""
        return self.get_env_var('FLASK_ENV', 'development') == 'production'

    def get_model_path(self, model_name: str) -> str:
        """Get absolute model path"""
        model_config = self.get_model(model_name)
        model_path = model_config['path']
        
        # Convert relative path to absolute
        if not os.path.isabs(model_path):
            current_dir = Path(__file__).parent
            model_path = str(current_dir.parent / model_path)
        
        return model_path

# Singleton instance
config_manager = ConfigManager()
