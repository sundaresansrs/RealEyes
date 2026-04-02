import logging
import logging.handlers
import json
import os
import sys
import traceback
from datetime import datetime
from pathlib import Path
from typing import Dict, Any, Optional
from .config import config_manager

class StructuredFormatter(logging.Formatter):
    """Custom formatter for structured JSON logging"""
    
    def format(self, record):
        log_entry = {
            'timestamp': datetime.utcnow().isoformat(),
            'level': record.levelname,
            'service': getattr(record, 'service', 'unknown'),
            'message': record.getMessage(),
        }
        
        # Add extra fields if present
        if hasattr(record, 'extra_fields'):
            log_entry.update(record.extra_fields)
        
        # Add exception info if present
        if record.exc_info:
            log_entry['exception'] = {
                'type': record.exc_info[0].__name__,
                'message': str(record.exc_info[1]),
                'traceback': traceback.format_exception(*record.exc_info)
            }
        
        return json.dumps(log_entry)

class Logger:
    """Centralized logging system for RealEyes services"""
    
    def __init__(self, service_name: str):
        self.service_name = service_name
        self.logger = self._create_logger()
    
    def _create_logger(self) -> logging.Logger:
        """Create and configure logger"""
        try:
            # Get logging configuration
            log_config = config_manager.get_logging('level')
            log_level = getattr(logging, log_config.upper(), logging.INFO)
            log_format = config_manager.get_logging('format')
            file_rotation = config_manager.get_logging('file_rotation')
            max_file_size = config_manager.get_logging('max_file_size_mb') * 1024 * 1024
            backup_count = config_manager.get_logging('backup_count')
            
            # Create logger
            logger = logging.getLogger(self.service_name)
            logger.setLevel(log_level)
            
            # Clear existing handlers
            logger.handlers.clear()
            
            # Create logs directory
            current_dir = Path(__file__).parent
            logs_dir = current_dir.parent / 'logs'
            logs_dir.mkdir(exist_ok=True)
            
            # Structured formatter
            structured_formatter = StructuredFormatter()
            
            # Console formatter for development
            console_formatter = logging.Formatter(
                fmt='[%(asctime)s] %(levelname)s: %(service)s - %(message)s',
                datefmt='%H:%M:%S'
            )
            
            # File handlers
            if file_rotation:
                # Main log file with rotation
                file_handler = logging.handlers.RotatingFileHandler(
                    filename=logs_dir / f'{self.service_name}.log',
                    maxBytes=max_file_size,
                    backupCount=backup_count,
                    encoding='utf-8'
                )
                file_handler.setLevel(log_level)
                file_handler.setFormatter(structured_formatter)
                logger.addHandler(file_handler)
                
                # Separate error log file
                error_handler = logging.handlers.RotatingFileHandler(
                    filename=logs_dir / f'{self.service_name}-error.log',
                    maxBytes=max_file_size,
                    backupCount=backup_count,
                    encoding='utf-8'
                )
                error_handler.setLevel(logging.ERROR)
                error_handler.setFormatter(structured_formatter)
                logger.addHandler(error_handler)
            else:
                # Simple file handler
                file_handler = logging.FileHandler(
                    filename=logs_dir / f'{self.service_name}.log',
                    encoding='utf-8'
                )
                file_handler.setLevel(log_level)
                file_handler.setFormatter(structured_formatter)
                logger.addHandler(file_handler)
            
            # Console handler for development
            if config_manager.is_development():
                console_handler = logging.StreamHandler(sys.stdout)
                console_handler.setLevel(log_level)
                console_handler.setFormatter(console_formatter)
                logger.addHandler(console_handler)
            
            # Prevent propagation to root logger
            logger.propagate = False
            
            return logger
            
        except Exception as e:
            print(f"Failed to create logger for {self.service_name}: {e}")
            # Fallback to basic logging
            fallback_logger = logging.getLogger(self.service_name)
            fallback_logger.setLevel(logging.INFO)
            handler = logging.StreamHandler()
            handler.setFormatter(logging.Formatter('%(levelname)s: %(message)s'))
            fallback_logger.addHandler(handler)
            return fallback_logger
    
    def _log(self, level: int, message: str, extra_fields: Optional[Dict[str, Any]] = None):
        """Internal logging method"""
        extra = {'service': self.service_name}
        if extra_fields:
            extra['extra_fields'] = extra_fields
        
        self.logger.log(level, message, extra=extra)
    
    # Standard logging methods
    def debug(self, message: str, **kwargs):
        """Log debug message"""
        self._log(logging.DEBUG, message, kwargs)
    
    def info(self, message: str, **kwargs):
        """Log info message"""
        self._log(logging.INFO, message, kwargs)
    
    def warning(self, message: str, **kwargs):
        """Log warning message"""
        self._log(logging.WARNING, message, kwargs)
    
    def error(self, message: str, **kwargs):
        """Log error message"""
        self._log(logging.ERROR, message, kwargs)
    
    def critical(self, message: str, **kwargs):
        """Log critical message"""
        self._log(logging.CRITICAL, message, kwargs)
    
    # Structured logging methods
    def log_request(self, method: str, url: str, status_code: int, 
                   response_time: float, user_agent: str = None, ip: str = None):
        """Log HTTP request"""
        self.info('HTTP Request',
                 method=method,
                 url=url,
                 status_code=status_code,
                 response_time_ms=response_time,
                 user_agent=user_agent,
                 ip=ip)
    
    def log_error(self, error: Exception, request_info: Optional[Dict] = None):
        """Log application error"""
        error_data = {
            'error_type': type(error).__name__,
            'error_message': str(error),
            'error_details': getattr(error, 'details', None)
        }
        
        if request_info:
            error_data['request'] = request_info
        
        self.error('Application Error', **error_data)
    
    def log_model_prediction(self, model_type: str, input_data: Any, 
                            result: Dict, processing_time: float):
        """Log model prediction"""
        prediction_data = {
            'model_type': model_type,
            'input_size': self._get_input_size(input_data),
            'prediction': result.get('prediction', result.get('result')),
            'confidence': result.get('confidence', result.get('confidence_score')),
            'processing_time_ms': processing_time
        }
        
        self.info('Model Prediction', **prediction_data)
    
    def log_service_health(self, service_name: str, status: str, **details):
        """Log service health check"""
        health_data = {
            'service_name': service_name,
            'status': status,
            **details
        }
        
        self.info('Service Health Check', **health_data)
    
    def log_security_event(self, event_type: str, **details):
        """Log security event"""
        security_data = {
            'event_type': event_type,
            **details
        }
        
        self.warning('Security Event', **security_data)
    
    def log_performance(self, operation: str, duration: float, **details):
        """Log performance metric"""
        perf_data = {
            'operation': operation,
            'duration_ms': duration,
            **details
        }
        
        self.info('Performance Metric', **perf_data)
    
    def _get_input_size(self, input_data: Any) -> str:
        """Get human-readable input size"""
        if isinstance(input_data, str):
            return f"{len(input_data)} characters"
        elif hasattr(input_data, 'size'):
            return f"{input_data.size} bytes"
        elif isinstance(input_data, (list, tuple)):
            return f"{len(input_data)} items"
        elif isinstance(input_data, dict):
            return f"{len(json.dumps(input_data))} bytes"
        else:
            return "unknown"
    
    def create_child(self, **context):
        """Create child logger with additional context"""
        return ChildLogger(self, context)

class ChildLogger:
    """Child logger with additional context"""
    
    def __init__(self, parent_logger: Logger, context: Dict[str, Any]):
        self.parent = parent_logger
        self.context = context
    
    def _log_with_context(self, level: int, message: str, **kwargs):
        """Log with parent context"""
        combined_context = {**self.context, **kwargs}
        self.parent._log(level, message, combined_context)
    
    def debug(self, message: str, **kwargs):
        self._log_with_context(logging.DEBUG, message, **kwargs)
    
    def info(self, message: str, **kwargs):
        self._log_with_context(logging.INFO, message, **kwargs)
    
    def warning(self, message: str, **kwargs):
        self._log_with_context(logging.WARNING, message, **kwargs)
    
    def error(self, message: str, **kwargs):
        self._log_with_context(logging.ERROR, message, **kwargs)
    
    def critical(self, message: str, **kwargs):
        self._log_with_context(logging.CRITICAL, message, **kwargs)

# Create logger instances for each service
vision_logger = Logger('vision')
audio_logger = Logger('audio')
text_logger = Logger('text')

# Export for use in services
__all__ = ['Logger', 'vision_logger', 'audio_logger', 'text_logger']
