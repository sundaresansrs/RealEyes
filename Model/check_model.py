#!/usr/bin/env python3
"""
Model verification script for RealEyes vision service
"""

import os
import sys
import numpy as np
from tensorflow.keras.models import load_model
from tensorflow.keras.preprocessing import image
import cv2
import logging

# Configure logging
logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)

def check_model_file():
    """Check if model file exists and is valid"""
    model_path = 'Deepfake2d.h5'
    
    if not os.path.exists(model_path):
        logger.error(f"Model file not found: {model_path}")
        return False
    
    file_size = os.path.getsize(model_path)
    logger.info(f"Model file found: {model_path}")
    logger.info(f"Model file size: {file_size / (1024*1024):.2f} MB")
    
    return True

def load_and_test_model():
    """Load model and test with dummy input"""
    try:
        logger.info("Loading model...")
        model = load_model('Deepfake2d.h5')
        
        # Get model summary
        logger.info("Model loaded successfully!")
        logger.info("Model architecture:")
        model.summary()
        
        # Test with dummy input
        input_shape = model.input_shape
        logger.info(f"Expected input shape: {input_shape}")
        
        # Create dummy input
        if len(input_shape) == 4:
            # Batch size, height, width, channels
            dummy_input = np.random.random((1, input_shape[1], input_shape[2], input_shape[3]))
        else:
            dummy_input = np.random.random(input_shape)
        
        # Test prediction
        logger.info("Testing model prediction...")
        prediction = model.predict(dummy_input)
        logger.info(f"Prediction shape: {prediction.shape}")
        logger.info(f"Prediction output: {prediction}")
        
        return True
        
    except Exception as e:
        logger.error(f"Error loading/testing model: {str(e)}")
        return False

def test_face_detection():
    """Test face detection functionality"""
    try:
        logger.info("Testing face detection...")
        
        # Create a simple test image
        test_image = np.random.randint(0, 255, (224, 224, 3), dtype=np.uint8)
        
        # Try to import and test face extraction
        from app import extract_face
        
        face = extract_face(test_image, method='MTCNN')
        
        if face is not None:
            logger.info(f"Face extraction successful. Face shape: {face.shape}")
        else:
            logger.warning("No face detected in test image (this is normal for random noise)")
        
        return True
        
    except Exception as e:
        logger.error(f"Error testing face detection: {str(e)}")
        return False

def test_end_to_end():
    """Test end-to-end prediction pipeline"""
    try:
        logger.info("Testing end-to-end pipeline...")
        
        # Import the main prediction functions
        from app import predict_deepfake, format_predictions
        
        # Create a test image file path
        test_image_path = "test_image.jpg"
        
        # Create a simple test image
        test_image = np.random.randint(0, 255, (224, 224, 3), dtype=np.uint8)
        cv2.imwrite(test_image_path, test_image)
        
        try:
            # Test the prediction pipeline
            result = predict_deepfake(test_image_path)
            logger.info(f"Prediction result: {result}")
            
            if result and 'predictions' in result:
                formatted = format_predictions(
                    result['predictions'], 
                    [p.get('probability', 0) for p in result['predictions']]
                )
                logger.info(f"Formatted predictions: {formatted}")
            
            return True
            
        finally:
            # Clean up test image
            if os.path.exists(test_image_path):
                os.remove(test_image_path)
        
    except Exception as e:
        logger.error(f"Error in end-to-end test: {str(e)}")
        return False

def main():
    """Main verification function"""
    logger.info("=== RealEyes Model Verification ===")
    
    checks = [
        ("Model File", check_model_file),
        ("Model Loading", load_and_test_model),
        ("Face Detection", test_face_detection),
        ("End-to-End Pipeline", test_end_to_end)
    ]
    
    results = []
    for check_name, check_func in checks:
        logger.info(f"\n--- Testing {check_name} ---")
        try:
            result = check_func()
            results.append((check_name, result))
            status = "✅ PASS" if result else "❌ FAIL"
            logger.info(f"{check_name}: {status}")
        except Exception as e:
            logger.error(f"{check_name}: ❌ ERROR - {str(e)}")
            results.append((check_name, False))
    
    # Summary
    logger.info("\n=== Verification Summary ===")
    passed = sum(1 for _, result in results if result)
    total = len(results)
    
    for check_name, result in results:
        status = "✅ PASS" if result else "❌ FAIL"
        logger.info(f"{check_name}: {status}")
    
    logger.info(f"\nOverall: {passed}/{total} checks passed")
    
    if passed == total:
        logger.info("🎉 All checks passed! Model is ready for use.")
        return True
    else:
        logger.error(f"❌ {total - passed} checks failed. Please check the issues above.")
        return False

if __name__ == "__main__":
    success = main()
    sys.exit(0 if success else 1)
