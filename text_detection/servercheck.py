import torch
import os
import logging
import traceback
from datetime import datetime
from transformers import BertTokenizer, BertForSequenceClassification, BertConfig
from flask import Flask, request, jsonify
import time

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s',
    handlers=[
        logging.FileHandler('text_service.log'),
        logging.StreamHandler()
    ]
)
logger = logging.getLogger(__name__)

# Custom error classes
class TextError(Exception):
    """Custom exception for text service errors"""
    def __init__(self, message, status_code=500, error_code='TEXT_ERROR'):
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.error_code = error_code

class ValidationError(TextError):
    """Exception for validation errors"""
    def __init__(self, message):
        super().__init__(message, 400, 'VALIDATION_ERROR')

class ModelError(TextError):
    """Exception for model-related errors"""
    def __init__(self, message):
        super().__init__(message, 500, 'MODEL_ERROR')

app = Flask(__name__)

# Custom error handlers
@app.errorhandler(TextError)
def handle_text_error(error):
    """Handle custom text errors"""
    logger.error(f"Text Error: {error.message}")
    return jsonify({
        'error': True,
        'code': error.error_code,
        'message': error.message,
        'timestamp': datetime.utcnow().isoformat()
    }), error.status_code

@app.errorhandler(Exception)
def handle_general_error(error):
    """Handle general exceptions"""
    logger.error(f"Unexpected error: {str(error)}\n{traceback.format_exc()}")
    return jsonify({
        'error': True,
        'code': 'INTERNAL_ERROR',
        'message': 'Internal server error',
        'timestamp': datetime.utcnow().isoformat()
    }), 500

# Load model components
model_dir = './final_model'
tokenizer = None
model = None
device = None

try:
    # Validate model directory
    if not os.path.exists(model_dir):
        raise ModelError(f"Model directory not found: {model_dir}")
    
    config_path = os.path.join(model_dir, 'config.json')
    model_path = os.path.join(model_dir, 'model.safetensors')
    
    if not os.path.exists(config_path):
        raise ModelError(f"Config file not found: {config_path}")
    
    if not os.path.exists(model_path):
        raise ModelError(f"Model file not found: {model_path}")
    
    logger.info(f"Loading BERT config from {config_path}")
    config = BertConfig.from_pretrained(config_path)
    
    logger.info("Loading BERT tokenizer")
    tokenizer = BertTokenizer.from_pretrained('bert-base-uncased')
    
    logger.info("Loading BERT model")
    model = BertForSequenceClassification(config=config)
    
    logger.info(f"Loading model weights from {model_path}")
    try:
        state_dict = torch.load(model_path, weights_only=True)
        model.load_state_dict(state_dict)
        logger.info("Model weights loaded successfully")
    except Exception as e:
        logger.error(f"Error loading model state dict: {e}")
        raise ModelError(f"Failed to load model weights: {str(e)}")
    
    device = torch.device("cpu")
    model.to(device)
    model.eval()  # Set to evaluation mode
    
    logger.info(f"Text detection model loaded successfully on device: {device}")
    
except Exception as e:
    logger.error(f"Failed to initialize text service: {str(e)}")
    raise ModelError(f"Failed to initialize text service: {str(e)}")


def validate_text_input(text):
    """Validate text input"""
    try:
        if not text or not isinstance(text, str):
            raise ValidationError('Text must be a non-empty string')
        
        text = text.strip()
        if not text:
            raise ValidationError('Text cannot be empty or whitespace only')
        
        if len(text) < 10:
            raise ValidationError('Text is too short for meaningful analysis (minimum 10 characters)')
        
        if len(text) > 10000:
            raise ValidationError('Text is too long (maximum 10000 characters)')
        
        # Check for meaningful content (not just special characters)
        if len(text.strip(' \t\n\r\f\v')) < 10:
            raise ValidationError('Text contains insufficient meaningful content')
        
        logger.info(f"Text validation passed: {len(text)} characters")
        return True
        
    except ValidationError:
        raise
    except Exception as e:
        logger.error(f"Text validation failed: {str(e)}")
        raise ValidationError(f'Text validation failed: {str(e)}')

def process_texts(texts, tokenizer, model, device):
    """Process texts with comprehensive error handling"""
    try:
        if not texts or not isinstance(texts, list):
            raise ValidationError('Texts must be provided as a list')
        
        if not texts:
            raise ValidationError('No texts provided for processing')
        
        start_time = time.time()
        
        # Validate each text
        for i, text in enumerate(texts):
            validate_text_input(text)
        
        try:
            # Tokenize texts
            logger.info(f"Tokenizing {len(texts)} texts")
            inputs = tokenizer(
                texts, 
                padding=True, 
                truncation=True, 
                return_tensors="pt", 
                max_length=512
            )
            
            # Move inputs to device
            inputs = {key: val.to(device) for key, val in inputs.items()}
            
        except Exception as e:
            raise ModelError(f'Tokenization failed: {str(e)}')
        
        try:
            # Make predictions
            with torch.no_grad():
                outputs = model(**inputs)
                logits = outputs.logits
                
                # Calculate probabilities and predictions
                probabilities = torch.softmax(logits, dim=-1)
                confidence, predictions = torch.max(probabilities, dim=-1)
                
        except Exception as e:
            raise ModelError(f'Model inference failed: {str(e)}')
        
        end_time = time.time()
        processing_time = end_time - start_time
        
        # Validate results
        if predictions.numel() == 0 or confidence.numel() == 0:
            raise ModelError('Model produced empty results')
        
        # Convert to standard Python types
        result = "Real" if predictions.item() == 0 else "Fake"
        confidence_score = float(confidence.item())
        
        # Ensure confidence is between 0 and 1
        confidence_score = max(0.0, min(1.0, confidence_score))
        
        logger.info(f"Text processing completed in {processing_time:.3f}s: {result} ({confidence_score:.4f})")
        
        return result, confidence_score, processing_time
        
    except Exception as e:
        if isinstance(e, TextError):
            raise
        logger.error(f"Text processing failed: {str(e)}")
        raise ModelError(f'Text processing failed: {str(e)}')

@app.route('/classify', methods=['POST'])
def classify_text():
    """Text AI detection endpoint with comprehensive error handling"""
    try:
        # Validate request format
        if not request.is_json:
            raise ValidationError('Request must be JSON')
        
        data = request.get_json()
        if not data:
            raise ValidationError('Request body is empty')
        
        # Validate text input
        if 'text' not in data:
            raise ValidationError('Text field is required in request')
        
        user_input = data['text']
        validate_text_input(user_input)
        
        logger.info(f"Processing text classification: {len(user_input)} characters")
        
        # Process the text
        try:
            result, confidence_score, processing_time = process_texts(
                [user_input], tokenizer, model, device
            )
            
            # Convert confidence to percentage
            confidence_percentage = round(confidence_score * 100, 2)
            
            response_data = {
                'success': True,
                'result': result,
                'confidence': confidence_percentage,
                'confidence_score': round(confidence_score, 4),
                'metadata': {
                    'text_length': len(user_input),
                    'model_version': '2.0.0',
                    'device': str(device),
                    'processing_time_seconds': round(processing_time, 3),
                    'max_sequence_length': 512
                },
                'timestamp': datetime.utcnow().isoformat()
            }
            
            logger.info(f"Text classification completed: {result} ({confidence_percentage}% confidence)")
            return jsonify(response_data), 200
            
        except Exception as e:
            if isinstance(e, TextError):
                raise
            raise ModelError(f'Text classification failed: {str(e)}')
            
    except TextError as e:
        raise  # Re-raise custom errors to be handled by error handlers
    except Exception as e:
        logger.error(f"Unexpected error in text classification: {str(e)}\n{traceback.format_exc()}")
        raise ModelError(f'Unexpected error: {str(e)}')

# Health check endpoint
@app.route('/health', methods=['GET'])
def health_check():
    """Health check endpoint"""
    try:
        # Check if model is loaded
        model_status = 'loaded' if model is not None else 'not_loaded'
        tokenizer_status = 'loaded' if tokenizer is not None else 'not_loaded'
        
        # Model info
        model_info = {}
        if model_status == 'loaded' and tokenizer_status == 'loaded':
            try:
                model_info = {
                    'device': str(device),
                    'model_type': 'BertForSequenceClassification',
                    'max_sequence_length': 512,
                    'vocab_size': tokenizer.vocab_size if hasattr(tokenizer, 'vocab_size') else 'unknown',
                    'status': 'operational'
                }
            except Exception as e:
                model_info = {'status': f'error: {str(e)}'}
        
        return jsonify({
            'status': 'healthy',
            'service': 'RealEyes Text Service',
            'version': '2.0.0',
            'model_status': model_status,
            'tokenizer_status': tokenizer_status,
            'model_info': model_info,
            'timestamp': datetime.utcnow().isoformat()
        }), 200
        
    except Exception as e:
        logger.error(f"Health check failed: {str(e)}")
        return jsonify({
            'status': 'unhealthy',
            'error': str(e),
            'timestamp': datetime.utcnow().isoformat()
        }), 500


if __name__ == '__main__':
    logger.info("Starting RealEyes Text Service")
    app.run(host='0.0.0.0', port=8000, debug=False)
