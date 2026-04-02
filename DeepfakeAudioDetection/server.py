import os
import torch
import librosa
import numpy as np
import logging
import traceback
import tempfile
from datetime import datetime
from flask import Flask, request, jsonify
from flask_cors import CORS
from transformers import AutoFeatureExtractor, AutoModelForAudioClassification

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s',
    handlers=[
        logging.FileHandler('audio_service.log'),
        logging.StreamHandler()
    ]
)
logger = logging.getLogger(__name__)

# Custom error classes
class AudioError(Exception):
    """Custom exception for audio service errors"""
    def __init__(self, message, status_code=500, error_code='AUDIO_ERROR'):
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.error_code = error_code

class ValidationError(AudioError):
    """Exception for validation errors"""
    def __init__(self, message):
        super().__init__(message, 400, 'VALIDATION_ERROR')

class ModelError(AudioError):
    """Exception for model-related errors"""
    def __init__(self, message):
        super().__init__(message, 500, 'MODEL_ERROR')

# Initialize Flask application
app = Flask(__name__)
CORS(app)

# Custom error handlers
@app.errorhandler(AudioError)
def handle_audio_error(error):
    """Handle custom audio errors"""
    logger.error(f"Audio Error: {error.message}")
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

# Load the model and feature extractor
model_checkpoint = "wav2vec2-base-finetuned-ks/checkpoint-841"
feature_extractor = None
model = None
device = None

try:
    if not os.path.exists(model_checkpoint):
        raise ModelError(f"Model checkpoint not found: {model_checkpoint}")
    
    logger.info(f"Loading feature extractor from {model_checkpoint}")
    feature_extractor = AutoFeatureExtractor.from_pretrained(model_checkpoint)
    
    logger.info(f"Loading model from {model_checkpoint}")
    model = AutoModelForAudioClassification.from_pretrained(model_checkpoint)
    
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    model.to(device)
    
    logger.info(f"Model loaded successfully on device: {device}")
    
except Exception as e:
    logger.error(f"Failed to load model: {str(e)}")
    raise ModelError(f"Failed to load model: {str(e)}")

def validate_audio_file(file_path):
    """Validate audio file format and properties"""
    try:
        # Check file size (50MB limit)
        file_size = os.path.getsize(file_path)
        if file_size > 50 * 1024 * 1024:
            raise ValidationError('Audio file size exceeds maximum limit of 50MB')
        
        # Check if file can be loaded with librosa
        try:
            audio, sr = librosa.load(file_path, sr=None)
            
            # Check audio duration (max 5 minutes)
            duration = librosa.get_duration(y=audio, sr=sr)
            if duration > 300:  # 5 minutes
                raise ValidationError('Audio duration exceeds maximum limit of 5 minutes')
            
            # Check if audio has content
            if len(audio) == 0:
                raise ValidationError('Audio file is empty or corrupted')
            
            logger.info(f"Audio validation passed: {duration:.2f}s, {sr}Hz, {file_size/1024/1024:.2f}MB")
            return True
            
        except Exception as e:
            if isinstance(e, ValidationError):
                raise
            raise ValidationError(f'Invalid audio file: {str(e)}')
            
    except ValidationError:
        raise
    except Exception as e:
        logger.error(f"Audio validation failed: {str(e)}")
        raise ValidationError(f'Audio validation failed: {str(e)}')

def process_audio(audio_file_path):
    """Process audio file with comprehensive error handling"""
    try:
        if not os.path.exists(audio_file_path):
            raise ValidationError(f"Audio file not found: {audio_file_path}")
        
        # Validate audio file
        validate_audio_file(audio_file_path)
        
        # Load and resample the audio
        try:
            logger.info(f"Loading audio from {audio_file_path}")
            audio, sr = librosa.load(audio_file_path, sr=16000)
            
            if len(audio) == 0:
                raise ValidationError('No audio data found after loading')
                
        except Exception as e:
            if isinstance(e, ValidationError):
                raise
            raise ModelError(f'Failed to load audio: {str(e)}')
        
        # Extract features
        try:
            inputs = feature_extractor(audio, sampling_rate=16000, return_tensors="pt", padding=True)
            inputs = {k: v.to(device) for k, v in inputs.items()}
            logger.info("Audio features extracted successfully")
            
        except Exception as e:
            raise ModelError(f'Feature extraction failed: {str(e)}')
        
        # Make prediction
        try:
            with torch.no_grad():
                outputs = model(**inputs)
                predictions = torch.nn.functional.softmax(outputs.logits, dim=-1)
            
            predicted_class_id = predictions.argmax().item()
            predicted_label = model.config.id2label[predicted_class_id]
            confidence = predictions[0][predicted_class_id].item()
            
            # Validate prediction results
            if not isinstance(predicted_label, str) or not isinstance(confidence, (int, float)):
                raise ModelError('Invalid prediction format')
            
            confidence = max(0.0, min(1.0, confidence))  # Ensure confidence is between 0 and 1
            
            logger.info(f"Prediction completed: {predicted_label} ({confidence:.4f})")
            return predicted_label, confidence
            
        except Exception as e:
            raise ModelError(f'Prediction failed: {str(e)}')
            
    except Exception as e:
        if isinstance(e, AudioError):
            raise
        logger.error(f"Audio processing failed: {str(e)}")
        raise ModelError(f'Audio processing failed: {str(e)}')

# Initialize Flask application
app = Flask(__name__)
CORS(app)

# Define a route for audio processing
@app.route('/predict', methods=['POST'])
def predict():
    """Audio deepfake detection endpoint with comprehensive error handling"""
    temp_file_path = None
    try:
        # Validate request
        if 'audio_file' not in request.files:
            raise ValidationError('No audio file provided in request')
        
        audio_file = request.files['audio_file']
        if audio_file.filename == '':
            raise ValidationError('No audio file selected')
        
        # Validate file type
        allowed_extensions = {'wav', 'mp3', 'flac', 'm4a', 'aac', 'ogg'}
        file_ext = audio_file.filename.rsplit('.', 1)[1].lower() if '.' in audio_file.filename else ''
        if file_ext not in allowed_extensions:
            raise ValidationError(f'Unsupported audio format. Allowed types: {", ".join(allowed_extensions)}')
        
        logger.info(f"Processing audio file: {audio_file.filename}")
        
        # Save the uploaded file temporarily
        try:
            with tempfile.NamedTemporaryFile(delete=False, suffix=f'.{file_ext}') as temp_file:
                audio_file.save(temp_file.name)
                temp_file_path = temp_file.name
                
            logger.info(f"Audio file saved temporarily: {temp_file_path}")
            
        except Exception as e:
            raise ValidationError(f'Failed to save audio file: {str(e)}')
        
        # Process the audio file
        try:
            predicted_label, confidence = process_audio(temp_file_path)
            
            # Convert confidence to percentage
            confidence_percentage = round(confidence * 100, 2)
            
            # Determine if real or fake based on label
            is_fake = 'fake' in predicted_label.lower()
            
            response_data = {
                'success': True,
                'prediction': 'Fake' if is_fake else 'Real',
                'confidence': confidence_percentage,
                'raw_label': predicted_label,
                'metadata': {
                    'filename': audio_file.filename,
                    'file_extension': file_ext,
                    'model_version': '2.0.0',
                    'device': str(device),
                    'processing_time': datetime.utcnow().isoformat()
                },
                'timestamp': datetime.utcnow().isoformat()
            }
            
            logger.info(f"Audio analysis completed: {audio_file.filename} -> {predicted_label} ({confidence_percentage}%)")
            return jsonify(response_data), 200
            
        except Exception as e:
            if isinstance(e, AudioError):
                raise
            raise ModelError(f'Audio analysis failed: {str(e)}')
            
    except AudioError as e:
        raise  # Re-raise custom errors to be handled by error handlers
    except Exception as e:
        logger.error(f"Unexpected error in audio prediction: {str(e)}\n{traceback.format_exc()}")
        raise ModelError(f'Unexpected error: {str(e)}')
    finally:
        # Clean up temporary file
        if temp_file_path and os.path.exists(temp_file_path):
            try:
                os.unlink(temp_file_path)
                logger.info(f"Temporary audio file cleaned up: {temp_file_path}")
            except Exception as e:
                logger.warning(f"Failed to clean up temporary file: {str(e)}")

# Health check endpoint
@app.route('/health', methods=['GET'])
def health_check():
    """Health check endpoint"""
    try:
        # Check if model is loaded
        model_status = 'loaded' if model is not None else 'not_loaded'
        feature_extractor_status = 'loaded' if feature_extractor is not None else 'not_loaded'
        
        # Model info
        model_info = {}
        if model_status == 'loaded' and feature_extractor_status == 'loaded':
            try:
                model_info = {
                    'device': str(device),
                    'model_checkpoint': model_checkpoint,
                    'num_labels': len(model.config.id2label) if hasattr(model.config, 'id2label') else 'unknown',
                    'status': 'operational'
                }
            except Exception as e:
                model_info = {'status': f'error: {str(e)}'}
        
        return jsonify({
            'status': 'healthy',
            'service': 'RealEyes Audio Service',
            'version': '2.0.0',
            'model_status': model_status,
            'feature_extractor_status': feature_extractor_status,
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
    # Create the uploads directory if it doesn't exist
    os.makedirs('uploads', exist_ok=True)
    
    logger.info("Starting RealEyes Audio Service")
    
    # Run the Flask server
    app.run(host='0.0.0.0', port=8080, debug=False)
