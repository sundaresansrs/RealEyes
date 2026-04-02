from flask import Flask, request, jsonify
import cv2
import numpy as np
from tensorflow.keras.models import load_model
from tensorflow.keras.applications.efficientnet import preprocess_input
from mtcnn.mtcnn import MTCNN
from cv2 import dnn
from flask_cors import CORS
import random
import logging
import os
import traceback
from datetime import datetime
import tempfile

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s',
    handlers=[
        logging.FileHandler('vision_service.log'),
        logging.StreamHandler()
    ]
)
logger = logging.getLogger(__name__)

# Initialize Flask app
app = Flask(__name__)
CORS(app)

# Custom error handlers
class VisionError(Exception):
    """Custom exception for vision service errors"""
    def __init__(self, message, status_code=500, error_code='VISION_ERROR'):
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.error_code = error_code

class ValidationError(VisionError):
    """Exception for validation errors"""
    def __init__(self, message):
        super().__init__(message, 400, 'VALIDATION_ERROR')

class ModelError(VisionError):
    """Exception for model-related errors"""
    def __init__(self, message):
        super().__init__(message, 500, 'MODEL_ERROR')

@app.errorhandler(VisionError)
def handle_vision_error(error):
    """Handle custom vision errors"""
    logger.error(f"Vision Error: {error.message}")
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

# Load the deepfake detection model
model_path = 'Deepfake2d.h5'
try:
    if not os.path.exists(model_path):
        raise ModelError(f"Model file not found: {model_path}")
    
    logger.info(f"Loading model from {model_path}")
    model = load_model(model_path)
    logger.info("Model loaded successfully")
except Exception as e:
    logger.error(f"Failed to load model: {str(e)}")
    raise ModelError(f"Failed to load model: {str(e)}")

# Load face detection model (MTCNN and SSD options)
def load_face_detection_model(method, model_paths=None):
    """Load face detection model with error handling"""
    try:
        if method == 'MTCNN':
            logger.info("Loading MTCNN face detector")
            return MTCNN()
        elif method == 'SSD':
            if not model_paths or 'prototxt' not in model_paths or 'caffemodel' not in model_paths:
                raise ValidationError("SSD model paths not provided")
            
            if not os.path.exists(model_paths['prototxt']) or not os.path.exists(model_paths['caffemodel']):
                raise ValidationError("SSD model files not found")
            
            logger.info("Loading SSD face detector")
            net = dnn.readNetFromCaffe(model_paths['prototxt'], model_paths['caffemodel'])
            return net
        else:
            raise ValidationError(f"Unsupported face detection method: {method}")
    except Exception as e:
        logger.error(f"Failed to load face detection model: {str(e)}")
        raise ModelError(f"Failed to load face detection model: {str(e)}")

# Extract frames from video (randomly select a few)
def extract_frames_rand(video_path, num_frames_to_select):
    """Extract frames from video with error handling"""
    try:
        if not os.path.exists(video_path):
            raise ValidationError(f"Video file not found: {video_path}")
        
        capture = cv2.VideoCapture(video_path)
        if not capture.isOpened():
            raise ValidationError("Failed to open video file")
        
        total_frames = int(capture.get(cv2.CAP_PROP_FRAME_COUNT))
        if total_frames == 0:
            raise ValidationError("Video contains no frames")
        
        if num_frames_to_select > total_frames:
            num_frames_to_select = min(num_frames_to_select, total_frames)
            logger.warning(f"Reducing frame selection to {num_frames_to_select} due to video length")
        
        selected_frame_indices = random.sample(range(total_frames), num_frames_to_select)
        selected_frames = []
        
        for frame_idx in selected_frame_indices:
            capture.set(cv2.CAP_PROP_POS_FRAMES, frame_idx)
            ret, frame = capture.read()
            if ret and frame is not None:
                selected_frames.append(frame)
            else:
                logger.warning(f"Failed to read frame at index {frame_idx}")
        
        capture.release()
        
        if not selected_frames:
            raise ValidationError("No valid frames could be extracted from video")
        
        logger.info(f"Successfully extracted {len(selected_frames)} frames from video")
        return selected_frames
        
    except Exception as e:
        if isinstance(e, VisionError):
            raise
        logger.error(f"Frame extraction failed: {str(e)}")
        raise ModelError(f"Frame extraction failed: {str(e)}")


# Extract face from frame using either MTCNN or SSD
def extract_face(frame, method='MTCNN', margin=0):
    """Extract face from frame with comprehensive error handling"""
    try:
        if frame is None or frame.size == 0:
            raise ValidationError("Invalid frame provided")
        
        detector = None
        net = None
        
        if method == 'MTCNN':
            detector = load_face_detection_model(method)
            faces = detector.detect_faces(frame)
            
            if not faces:
                logger.warning("No faces detected with MTCNN")
                return None
            
            # Use the first detected face
            face_data = faces[0]
            if 'box' not in face_data:
                logger.warning("No bounding box found in face detection result")
                return None
            
            x, y, w, h = face_data['box']
            x -= margin
            y -= margin
            w += 2 * margin
            h += 2 * margin
            x, y, w, h = max(0, x), max(0, y), w, h
            
            # Ensure coordinates are within frame bounds
            frame_h, frame_w = frame.shape[:2]
            x = min(x, frame_w - 1)
            y = min(y, frame_h - 1)
            w = min(w, frame_w - x)
            h = min(h, frame_h - y)
            
            if w <= 0 or h <= 0:
                logger.warning("Invalid face dimensions after margin adjustment")
                return None
            
            face = frame[y:y + h, x:x + w]
            
        elif method == 'SSD':
            model_paths = {'prototxt': 'deploy.prototxt.txt', 'caffemodel': 'res10_300x300_ssd_iter_140000.caffemodel'}
            net = load_face_detection_model(method, model_paths)
            
            (h, w) = frame.shape[:2]
            blob = dnn.blobFromImage(cv2.resize(frame, (300, 300)), 1.0, (300, 300), (104.0, 177.0, 123.0))
            net.setInput(blob)
            detections = net.forward()
            
            face_found = False
            for i in range(0, detections.shape[2]):
                confidence = detections[0, 0, i, 2]
                if confidence > 0.5:
                    box = detections[0, 0, i, 3:7] * np.array([w, h, w, h])
                    (startX, startY, endX, endY) = box.astype("int")
                    
                    # Ensure coordinates are within bounds
                    startX = max(0, startX)
                    startY = max(0, startY)
                    endX = min(w - 1, endX)
                    endY = min(h - 1, endY)
                    
                    if endX > startX and endY > startY:
                        face = frame[startY:endY, startX:endX]
                        face_found = True
                        break
            
            if not face_found:
                logger.warning("No faces detected with SSD")
                return None
        else:
            raise ValidationError(f"Unsupported face detection method: {method}")
        
        # Resize face to required dimensions
        try:
            resized_face = cv2.resize(face, (224, 224))
            logger.debug(f"Successfully extracted and resized face to (224, 224)")
            return resized_face
        except Exception as e:
            logger.error(f"Failed to resize face: {str(e)}")
            raise ModelError(f"Failed to resize extracted face: {str(e)}")
            
    except Exception as e:
        if isinstance(e, VisionError):
            raise
        logger.error(f"Face extraction failed: {str(e)}")
        raise ModelError(f"Face extraction failed: {str(e)}")

# Predict deepfake or real from extracted frames
def predict_from_frames(frames, face_detection_method='MTCNN'):
    """Predict from frames with comprehensive error handling"""
    try:
        if not frames:
            raise ValidationError("No frames provided for prediction")
        
        faces = []
        for i, frame in enumerate(frames):
            try:
                face = extract_face(frame, method=face_detection_method)
                if face is not None:
                    faces.append(face)
                else:
                    logger.warning(f"No face detected in frame {i+1}")
            except Exception as e:
                logger.warning(f"Failed to extract face from frame {i+1}: {str(e)}")
        
        if not faces:
            raise ValidationError("No faces detected in any frames")
        
        logger.info(f"Successfully extracted {len(faces)} faces from {len(frames)} frames")
        
        faces = np.array(faces)
        
        # Validate face array
        if len(faces.shape) != 4 or faces.shape[1:] != (224, 224, 3):
            raise ValidationError(f"Invalid face array shape: {faces.shape}")
        
        # Preprocess faces
        try:
            faces_processed = preprocess_input(faces)
        except Exception as e:
            raise ModelError(f"Failed to preprocess faces: {str(e)}")
        
        # Perform prediction
        try:
            predictions = model.predict(faces_processed, verbose=0)
            logger.info(f"Model prediction completed for {len(faces)} faces")
            return predictions, predictions
        except Exception as e:
            raise ModelError(f"Model prediction failed: {str(e)}")
            
    except Exception as e:
        if isinstance(e, VisionError):
            raise
        logger.error(f"Frame prediction failed: {str(e)}")
        raise ModelError(f"Frame prediction failed: {str(e)}")

# Simulate deepfake detection from a video
def predict_from_video(video_path, num_frames=3, face_detection_method='MTCNN'):
    """Predict from video with comprehensive error handling"""
    try:
        if not video_path:
            raise ValidationError("Video path is required")
        
        if num_frames < 1 or num_frames > 10:
            raise ValidationError("Number of frames must be between 1 and 10")
        
        frames = extract_frames_rand(video_path, num_frames)
        predictions, probs = predict_from_frames(frames, face_detection_method)
        
        if len(predictions) == 0:
            raise ValidationError("No faces detected in video")
        
        result = format_predictions(predictions, probs)
        logger.info(f"Video analysis completed: {len(result)} predictions")
        return result
        
    except Exception as e:
        if isinstance(e, VisionError):
            raise
        logger.error(f"Video prediction failed: {str(e)}")
        raise ModelError(f"Video prediction failed: {str(e)}")

# Format predictions to be more readable
def format_predictions(predictions, probs):
    """Format predictions with validation"""
    try:
        if not predictions or not probs:
            raise ValidationError("No predictions to format")
        
        if len(predictions) != len(probs):
            raise ValidationError("Predictions and probabilities length mismatch")
        
        formatted_predictions = []
        for i, (prediction, prob) in enumerate(zip(predictions, probs)):
            try:
                # Handle both single predictions and arrays
                pred_value = float(prediction[0]) if hasattr(prediction, '__len__') else float(prediction)
                prob_value = float(prob[0]) if hasattr(prob, '__len__') else float(prob)
                
                label = "Fake" if pred_value > 0.5 else "Real"
                probability = prob_value if label == "Fake" else 1 - prob_value
                
                # Ensure probability is between 0 and 1
                probability = max(0.0, min(1.0, probability))
                
                formatted_predictions.append({
                    "prediction": label,
                    "probability": round(probability, 4),
                    "confidence": round(abs(probability - 0.5) * 2, 4)  # Distance from 0.5
                })
            except Exception as e:
                logger.warning(f"Failed to format prediction {i}: {str(e)}")
                continue
        
        if not formatted_predictions:
            raise ValidationError("No valid predictions could be formatted")
        
        return formatted_predictions
        
    except Exception as e:
        if isinstance(e, VisionError):
            raise
        logger.error(f"Prediction formatting failed: {str(e)}")
        raise ModelError(f"Prediction formatting failed: {str(e)}")

# API endpoint for deepfake detection from image
@app.route('/predict', methods=['POST'])
def predict_deepfake():
    """Image deepfake detection endpoint with comprehensive error handling"""
    try:
        # Validate request
        if 'file' not in request.files:
            raise ValidationError('No file provided in request')
        
        file = request.files['file']
        if file.filename == '':
            raise ValidationError('No file selected')
        
        # Validate file type
        allowed_extensions = {'jpg', 'jpeg', 'png', 'webp'}
        file_ext = file.filename.rsplit('.', 1)[1].lower() if '.' in file.filename else ''
        if file_ext not in allowed_extensions:
            raise ValidationError(f'Unsupported file type. Allowed types: {", ".join(allowed_extensions)}')
        
        # Validate file size (10MB limit for images)
        file.seek(0, os.SEEK_END)
        file_size = file.tell()
        file.seek(0)
        
        if file_size > 10 * 1024 * 1024:
            raise ValidationError('Image file size exceeds maximum limit of 10MB')
        
        logger.info(f"Processing image: {file.filename} ({file_size} bytes)")
        
        # Read and decode image
        try:
            file_bytes = file.read()
            if not file_bytes:
                raise ValidationError('Empty file provided')
            
            # Convert bytes to numpy array
            img_array = np.frombuffer(file_bytes, np.uint8)
            frame = cv2.imdecode(img_array, cv2.IMREAD_COLOR)
            
            if frame is None:
                raise ValidationError('Failed to decode image file')
            
            logger.info(f"Image decoded successfully: {frame.shape}")
            
        except Exception as e:
            if isinstance(e, VisionError):
                raise
            raise ValidationError(f'Invalid image file: {str(e)}')
        
        # Extract face
        try:
            face = extract_face(frame, method='MTCNN')
            if face is None:
                raise ValidationError('No face detected in the image')
            
            logger.info("Face extracted successfully")
            
        except Exception as e:
            if isinstance(e, VisionError):
                raise
            raise ModelError(f'Face extraction failed: {str(e)}')
        
        # Preprocess and predict
        try:
            face = np.expand_dims(face, axis=0)
            face_processed = preprocess_input(face)
            
            predictions = model.predict(face_processed, verbose=0)
            logger.info("Model prediction completed")
            
        except Exception as e:
            raise ModelError(f'Model prediction failed: {str(e)}')
        
        # Format results
        try:
            formatted_predictions = format_predictions(predictions, predictions)
            
            response_data = {
                'success': True,
                'predictions': formatted_predictions,
                'metadata': {
                    'filename': file.filename,
                    'file_size': file_size,
                    'image_shape': frame.shape,
                    'face_detected': True,
                    'model_version': '2.0.0',
                    'processing_time': datetime.utcnow().isoformat()
                },
                'timestamp': datetime.utcnow().isoformat()
            }
            
            logger.info(f"Image analysis completed successfully: {file.filename}")
            return jsonify(response_data), 200
            
        except Exception as e:
            if isinstance(e, VisionError):
                raise
            raise ModelError(f'Result formatting failed: {str(e)}')
        
    except VisionError as e:
        raise  # Re-raise custom errors to be handled by error handlers
    except Exception as e:
        logger.error(f"Unexpected error in image prediction: {str(e)}\n{traceback.format_exc()}")
        raise ModelError(f'Unexpected error: {str(e)}')

@app.route('/predict/video', methods=['POST'])
def predict_deepfake_video():
    """Video deepfake detection endpoint with comprehensive error handling"""
    temp_video_path = None
    try:
        # Validate request
        if 'file' not in request.files:
            raise ValidationError('No file provided in request')
        
        file = request.files['file']
        if file.filename == '':
            raise ValidationError('No file selected')
        
        # Validate file type
        allowed_extensions = {'mp4', 'avi', 'mov', 'mkv', 'wmv', 'flv'}
        file_ext = file.filename.rsplit('.', 1)[1].lower() if '.' in file.filename else ''
        if file_ext not in allowed_extensions:
            raise ValidationError(f'Unsupported video format. Allowed types: {", ".join(allowed_extensions)}')
        
        # Validate file size (100MB limit for videos)
        file.seek(0, os.SEEK_END)
        file_size = file.tell()
        file.seek(0)
        
        if file_size > 100 * 1024 * 1024:
            raise ValidationError('Video file size exceeds maximum limit of 100MB')
        
        logger.info(f"Processing video: {file.filename} ({file_size} bytes)")
        
        # Save video temporarily
        try:
            with tempfile.NamedTemporaryFile(delete=False, suffix=f'.{file_ext}') as temp_file:
                file.save(temp_file.name)
                temp_video_path = temp_file.name
                
            logger.info(f"Video saved temporarily: {temp_video_path}")
            
        except Exception as e:
            raise ValidationError(f'Failed to save video file: {str(e)}')
        
        # Get number of frames from request (default 3, max 10)
        try:
            num_frames = int(request.form.get('num_frames', 3))
            num_frames = max(1, min(10, num_frames))  # Clamp between 1 and 10
        except (ValueError, TypeError):
            num_frames = 3
        
        # Get face detection method (default MTCNN)
        face_detection_method = request.form.get('face_detection_method', 'MTCNN')
        if face_detection_method not in ['MTCNN', 'SSD']:
            face_detection_method = 'MTCNN'
        
        # Run deepfake detection on the video
        try:
            predictions = predict_from_video(
                temp_video_path, 
                num_frames=num_frames, 
                face_detection_method=face_detection_method
            )
            
            logger.info(f"Video analysis completed: {len(predictions)} predictions")
            
        except Exception as e:
            if isinstance(e, VisionError):
                raise
            raise ModelError(f'Video analysis failed: {str(e)}')
        
        # Prepare response
        response_data = {
            'success': True,
            'predictions': predictions,
            'metadata': {
                'filename': file.filename,
                'file_size': file_size,
                'num_frames_analyzed': num_frames,
                'face_detection_method': face_detection_method,
                'model_version': '2.0.0',
                'processing_time': datetime.utcnow().isoformat()
            },
            'timestamp': datetime.utcnow().isoformat()
        }
        
        return jsonify(response_data), 200
        
    except VisionError as e:
        raise  # Re-raise custom errors to be handled by error handlers
    except Exception as e:
        logger.error(f"Unexpected error in video prediction: {str(e)}\n{traceback.format_exc()}")
        raise ModelError(f'Unexpected error: {str(e)}')
    finally:
        # Clean up temporary file
        if temp_video_path and os.path.exists(temp_video_path):
            try:
                os.unlink(temp_video_path)
                logger.info(f"Temporary video file cleaned up: {temp_video_path}")
            except Exception as e:
                logger.warning(f"Failed to clean up temporary file: {str(e)}")

# Health check endpoint
@app.route('/health', methods=['GET'])
def health_check():
    """Health check endpoint"""
    try:
        # Check if model is loaded
        model_status = 'loaded' if 'model' in globals() and model is not None else 'not_loaded'
        
        # Basic model info
        model_info = {}
        if model_status == 'loaded':
            try:
                # Get model input shape (without making predictions)
                input_shape = model.input_shape if hasattr(model, 'input_shape') else 'unknown'
                model_info = {
                    'input_shape': str(input_shape),
                    'status': 'operational'
                }
            except Exception as e:
                model_info = {'status': f'error: {str(e)}'}
        
        return jsonify({
            'status': 'healthy',
            'service': 'RealEyes Vision Service',
            'version': '2.0.0',
            'model_status': model_status,
            'model_info': model_info,
            'timestamp': datetime.utcnow().isoformat(),
            'uptime': 'N/A'  # Could be implemented with process start time
        }), 200
        
    except Exception as e:
        logger.error(f"Health check failed: {str(e)}")
        return jsonify({
            'status': 'unhealthy',
            'error': str(e),
            'timestamp': datetime.utcnow().isoformat()
        }), 500

if __name__ == "__main__":
    logger.info("Starting RealEyes Vision Service")
    app.run(host='0.0.0.0', port=5000, debug=False)
