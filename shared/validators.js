import config from './config.js';

class ValidationMiddleware {
  static validateFile(req, res, next) {
    try {
      if (!req.file) {
        return res.status(400).json({
          error: true,
          code: 'VALIDATION_ERROR',
          message: 'No file provided',
          timestamp: new Date().toISOString()
        });
      }

      const file = req.file;
      const maxSize = config.getLimit('max_request_size_mb') * 1024 * 1024;

      // File size validation
      if (file.size > maxSize) {
        return res.status(400).json({
          error: true,
          code: 'VALIDATION_ERROR',
          message: `File size exceeds maximum limit of ${maxSize / 1024 / 1024}MB`,
          timestamp: new Date().toISOString()
        });
      }

      // File type validation based on MIME type
      const allowedTypes = this.getAllowedTypes(file.mimetype);
      if (!allowedTypes.includes(file.mimetype)) {
        return res.status(400).json({
          error: true,
          code: 'VALIDATION_ERROR',
          message: `Unsupported file type: ${file.mimetype}. Allowed types: ${allowedTypes.join(', ')}`,
          timestamp: new Date().toISOString()
        });
      }

      // Filename validation
      if (!file.originalname || file.originalname.length > 255) {
        return res.status(400).json({
          error: true,
          code: 'VALIDATION_ERROR',
          message: 'Invalid filename',
          timestamp: new Date().toISOString()
        });
      }

      next();
    } catch (error) {
      res.status(500).json({
        error: true,
        code: 'VALIDATION_ERROR',
        message: 'File validation failed',
        timestamp: new Date().toISOString()
      });
    }
  }

  static validateText(req, res, next) {
    try {
      const { text } = req.body;

      if (!text || typeof text !== 'string') {
        return res.status(400).json({
          error: true,
          code: 'VALIDATION_ERROR',
          message: 'Text field is required and must be a string',
          timestamp: new Date().toISOString()
        });
      }

      const trimmedText = text.trim();
      
      if (!trimmedText) {
        return res.status(400).json({
          error: true,
          code: 'VALIDATION_ERROR',
          message: 'Text cannot be empty',
          timestamp: new Date().toISOString()
        });
      }

      const textConfig = config.getModel('text');
      
      if (trimmedText.length < textConfig.min_text_length) {
        return res.status(400).json({
          error: true,
          code: 'VALIDATION_ERROR',
          message: `Text is too short (minimum ${textConfig.min_text_length} characters)`,
          timestamp: new Date().toISOString()
        });
      }

      if (trimmedText.length > textConfig.max_text_length) {
        return res.status(400).json({
          error: true,
          code: 'VALIDATION_ERROR',
          message: `Text is too long (maximum ${textConfig.max_text_length} characters)`,
          timestamp: new Date().toISOString()
        });
      }

      // Check for meaningful content
      if (trimmedText.replace(/\s/g, '').length < 10) {
        return res.status(400).json({
          error: true,
          code: 'VALIDATION_ERROR',
          message: 'Text contains insufficient meaningful content',
          timestamp: new Date().toISOString()
        });
      }

      req.body.text = trimmedText; // Store trimmed version
      next();
    } catch (error) {
      res.status(500).json({
        error: true,
        code: 'VALIDATION_ERROR',
        message: 'Text validation failed',
        timestamp: new Date().toISOString()
      });
    }
  }

  static validateImage(req, res, next) {
    try {
      if (!req.file) {
        return res.status(400).json({
          error: true,
          code: 'VALIDATION_ERROR',
          message: 'No image file provided',
          timestamp: new Date().toISOString()
        });
      }

      const file = req.file;
      const imageConfig = config.getModel('vision');

      // Check if it's actually an image
      if (!file.mimetype.startsWith('image/')) {
        return res.status(400).json({
          error: true,
          code: 'VALIDATION_ERROR',
          message: 'File is not an image',
          timestamp: new Date().toISOString()
        });
      }

      // File size validation for images
      const maxSize = imageConfig.max_file_size_mb * 1024 * 1024;
      if (file.size > maxSize) {
        return res.status(400).json({
          error: true,
          code: 'VALIDATION_ERROR',
          message: `Image file size exceeds maximum limit of ${imageConfig.max_file_size_mb}MB`,
          timestamp: new Date().toISOString()
        });
      }

      // Supported image formats
      const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
      if (!allowedTypes.includes(file.mimetype)) {
        return res.status(400).json({
          error: true,
          code: 'VALIDATION_ERROR',
          message: `Unsupported image format. Allowed types: ${allowedTypes.join(', ')}`,
          timestamp: new Date().toISOString()
        });
      }

      next();
    } catch (error) {
      res.status(500).json({
        error: true,
        code: 'VALIDATION_ERROR',
        message: 'Image validation failed',
        timestamp: new Date().toISOString()
      });
    }
  }

  static validateVideo(req, res, next) {
    try {
      if (!req.file) {
        return res.status(400).json({
          error: true,
          code: 'VALIDATION_ERROR',
          message: 'No video file provided',
          timestamp: new Date().toISOString()
        });
      }

      const file = req.file;
      const videoConfig = config.getModel('vision');

      // Check if it's actually a video
      if (!file.mimetype.startsWith('video/')) {
        return res.status(400).json({
          error: true,
          code: 'VALIDATION_ERROR',
          message: 'File is not a video',
          timestamp: new Date().toISOString()
        });
      }

      // File size validation for videos
      const maxSize = videoConfig.max_video_size_mb * 1024 * 1024;
      if (file.size > maxSize) {
        return res.status(400).json({
          error: true,
          code: 'VALIDATION_ERROR',
          message: `Video file size exceeds maximum limit of ${videoConfig.max_video_size_mb}MB`,
          timestamp: new Date().toISOString()
        });
      }

      // Supported video formats
      const allowedTypes = ['video/mp4', 'video/avi', 'video/mov', 'video/mkv', 'video/wmv'];
      if (!allowedTypes.includes(file.mimetype)) {
        return res.status(400).json({
          error: true,
          code: 'VALIDATION_ERROR',
          message: `Unsupported video format. Allowed types: ${allowedTypes.join(', ')}`,
          timestamp: new Date().toISOString()
        });
      }

      // Validate number of frames parameter
      const numFrames = parseInt(req.body.num_frames) || 3;
      if (numFrames < 1 || numFrames > videoConfig.max_frames) {
        return res.status(400).json({
          error: true,
          code: 'VALIDATION_ERROR',
          message: `Number of frames must be between 1 and ${videoConfig.max_frames}`,
          timestamp: new Date().toISOString()
        });
      }

      req.body.num_frames = numFrames;
      next();
    } catch (error) {
      res.status(500).json({
        error: true,
        code: 'VALIDATION_ERROR',
        message: 'Video validation failed',
        timestamp: new Date().toISOString()
      });
    }
  }

  static validateAudio(req, res, next) {
    try {
      if (!req.file) {
        return res.status(400).json({
          error: true,
          code: 'VALIDATION_ERROR',
          message: 'No audio file provided',
          timestamp: new Date().toISOString()
        });
      }

      const file = req.file;
      const audioConfig = config.getModel('audio');

      // Check if it's actually audio
      if (!file.mimetype.startsWith('audio/')) {
        return res.status(400).json({
          error: true,
          code: 'VALIDATION_ERROR',
          message: 'File is not audio',
          timestamp: new Date().toISOString()
        });
      }

      // File size validation for audio
      const maxSize = audioConfig.max_file_size_mb * 1024 * 1024;
      if (file.size > maxSize) {
        return res.status(400).json({
          error: true,
          code: 'VALIDATION_ERROR',
          message: `Audio file size exceeds maximum limit of ${audioConfig.max_file_size_mb}MB`,
          timestamp: new Date().toISOString()
        });
      }

      // Supported audio formats
      const allowedTypes = ['audio/wav', 'audio/mp3', 'audio/flac', 'audio/m4a', 'audio/aac', 'audio/ogg'];
      if (!allowedTypes.includes(file.mimetype)) {
        return res.status(400).json({
          error: true,
          code: 'VALIDATION_ERROR',
          message: `Unsupported audio format. Allowed types: ${allowedTypes.join(', ')}`,
          timestamp: new Date().toISOString()
        });
      }

      next();
    } catch (error) {
      res.status(500).json({
        error: true,
        code: 'VALIDATION_ERROR',
        message: 'Audio validation failed',
        timestamp: new Date().toISOString()
      });
    }
  }

  static sanitizeInput(req, res, next) {
    try {
      // Sanitize all string inputs in request body
      if (req.body && typeof req.body === 'object') {
        for (const key in req.body) {
          if (typeof req.body[key] === 'string') {
            // Basic XSS protection
            req.body[key] = req.body[key]
              .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
              .replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, '')
              .trim();
          }
        }
      }

      // Validate request size
      const contentLength = parseInt(req.get('Content-Length') || '0');
      const maxRequestSize = config.getLimit('max_request_size_mb') * 1024 * 1024;
      
      if (contentLength > maxRequestSize) {
        return res.status(413).json({
          error: true,
          code: 'VALIDATION_ERROR',
          message: `Request size exceeds maximum limit of ${maxRequestSize / 1024 / 1024}MB`,
          timestamp: new Date().toISOString()
        });
      }

      next();
    } catch (error) {
      res.status(500).json({
        error: true,
        code: 'VALIDATION_ERROR',
        message: 'Input sanitization failed',
        timestamp: new Date().toISOString()
      });
    }
  }

  static validateContentType(allowedTypes) {
    return (req, res, next) => {
      const contentType = req.get('Content-Type');
      
      if (!allowedTypes.some(type => contentType && contentType.includes(type))) {
        return res.status(400).json({
          error: true,
          code: 'VALIDATION_ERROR',
          message: `Unsupported content type. Expected: ${allowedTypes.join(', ')}`,
          timestamp: new Date().toISOString()
        });
      }

      next();
    };
  }

  static getAllowedTypes(mimetype) {
    if (mimetype.startsWith('image/')) {
      return ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    } else if (mimetype.startsWith('video/')) {
      return ['video/mp4', 'video/avi', 'video/mov', 'video/mkv', 'video/wmv'];
    } else if (mimetype.startsWith('audio/')) {
      return ['audio/wav', 'audio/mp3', 'audio/flac', 'audio/m4a', 'audio/aac', 'audio/ogg'];
    }
    return [];
  }
}

export default ValidationMiddleware;
