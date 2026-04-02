#!/bin/bash

# RealEyes Deployment Script
# This script sets up and deploys the RealEyes deepfake detection system

set -e

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Configuration
PROJECT_NAME="realeyes"
COMPOSE_FILE="docker-compose.yml"
ENV_FILE=".env"

# Functions
log_info() {
    echo -e "${BLUE}[INFO]${NC} $1"
}

log_success() {
    echo -e "${GREEN}[SUCCESS]${NC} $1"
}

log_warning() {
    echo -e "${YELLOW}[WARNING]${NC} $1"
}

log_error() {
    echo -e "${RED}[ERROR]${NC} $1"
}

check_dependencies() {
    log_info "Checking dependencies..."
    
    # Check Docker
    if ! command -v docker &> /dev/null; then
        log_error "Docker is not installed. Please install Docker first."
        exit 1
    fi
    
    # Check Docker Compose
    if ! command -v docker-compose &> /dev/null && ! docker compose version &> /dev/null; then
        log_error "Docker Compose is not installed. Please install Docker Compose first."
        exit 1
    fi
    
    log_success "Dependencies check passed"
}

setup_environment() {
    log_info "Setting up environment..."
    
    # Create .env file if it doesn't exist
    if [ ! -f "$ENV_FILE" ]; then
        log_warning ".env file not found. Creating a default one..."
        cat > "$ENV_FILE" << EOF
# RealEyes Environment Configuration
NODE_ENV=production
PORT=3000

# JWT Configuration
JWT_SECRET=$(openssl rand -hex 64)
JWT_EXPIRES_IN=24h
REFRESH_TOKEN_EXPIRES_IN=7d

# Redis Configuration
REDIS_HOST=redis
REDIS_PORT=6379
REDIS_DB=0
REDIS_PASSWORD=

# Database Configuration
DATABASE_PATH=./data/realeyes.db

# Logging Configuration
LOG_LEVEL=INFO
LOG_FILE_PATH=./logs

# Model Configuration
MODEL_PATH=./Model/Deepfake2d.h5
AUDIO_MODEL_PATH=./DeepfakeAudioDetection/wav2vec2-base-finetuned-ks/checkpoint-841
TEXT_MODEL_PATH=./text_detection/final_model

# Rate Limiting
RATE_LIMIT_WINDOW_MS=60000
RATE_LIMIT_MAX_REQUESTS=100

# File Upload Limits
MAX_FILE_SIZE_MB=100
MAX_VIDEO_SIZE_MB=500
MAX_AUDIO_SIZE_MB=50

# CORS Configuration
ALLOWED_ORIGINS=http://localhost:3000,chrome-extension://*
EOF
        log_success ".env file created with random JWT secret"
    else
        log_info ".env file already exists"
    fi
    
    # Create necessary directories
    log_info "Creating necessary directories..."
    mkdir -p data logs uploads
    
    log_success "Environment setup completed"
}

build_images() {
    log_info "Building Docker images..."
    
    # Build all services
    if command -v docker-compose &> /dev/null; then
        docker-compose build
    else
        docker compose build
    fi
    
    log_success "Docker images built successfully"
}

start_services() {
    log_info "Starting RealEyes services..."
    
    # Start services in detached mode
    if command -v docker-compose &> /dev/null; then
        docker-compose up -d
    else
        docker compose up -d
    fi
    
    log_success "Services started in detached mode"
}

check_services() {
    log_info "Checking service health..."
    
    # Wait for services to be ready
    sleep 10
    
    # Check each service
    services=("gateway:3000" "vision:5000" "audio:8080" "text:8000")
    
    for service in "${services[@]}"; do
        service_name=$(echo $service | cut -d':' -f1)
        port=$(echo $service | cut -d':' -f2)
        
        log_info "Checking $service_name service..."
        
        # Try to connect to the service
        for i in {1..30}; do
            if curl -f "http://localhost:$port/health" &> /dev/null; then
                log_success "$service_name is healthy"
                break
            elif [ $i -eq 30 ]; then
                log_error "$service_name failed to start"
                return 1
            else
                log_warning "$service_name not ready yet, waiting... ($i/30)"
                sleep 2
            fi
        done
    done
    
    log_success "All services are healthy"
}

show_status() {
    log_info "Service Status:"
    echo ""
    
    if command -v docker-compose &> /dev/null; then
        docker-compose ps
    else
        docker compose ps
    fi
    
    echo ""
    log_info "Access URLs:"
    echo "  Gateway: http://localhost:3000"
    echo "  Vision Service: http://localhost:5000"
    echo "  Audio Service: http://localhost:8080"
    echo "  Text Service: http://localhost:8000"
    echo ""
    log_info "Health Checks:"
    echo "  Gateway Health: http://localhost:3000/health"
    echo "  Vision Health: http://localhost:5000/health"
    echo "  Audio Health: http://localhost:8080/health"
    echo "  Text Health: http://localhost:8000/health"
}

stop_services() {
    log_info "Stopping RealEyes services..."
    
    if command -v docker-compose &> /dev/null; then
        docker-compose down
    else
        docker compose down
    fi
    
    log_success "Services stopped"
}

cleanup() {
    log_info "Cleaning up Docker resources..."
    
    # Remove stopped containers
    docker container prune -f
    
    # Remove unused images
    docker image prune -f
    
    # Remove unused volumes (excluding named volumes)
    docker volume prune -f
    
    log_success "Cleanup completed"
}

show_logs() {
    service=$1
    
    if [ -z "$service" ]; then
        log_info "Showing logs for all services..."
        if command -v docker-compose &> /dev/null; then
            docker-compose logs -f
        else
            docker compose logs -f
        fi
    else
        log_info "Showing logs for $service service..."
        if command -v docker-compose &> /dev/null; then
            docker-compose logs -f $service
        else
            docker compose logs -f $service
        fi
    fi
}

# Main script logic
case "${1:-deploy}" in
    "deploy")
        check_dependencies
        setup_environment
        build_images
        start_services
        check_services
        show_status
        ;;
    "start")
        start_services
        check_services
        show_status
        ;;
    "stop")
        stop_services
        ;;
    "restart")
        stop_services
        start_services
        check_services
        show_status
        ;;
    "status")
        show_status
        ;;
    "logs")
        show_logs "${2:-}"
        ;;
    "cleanup")
        stop_services
        cleanup
        ;;
    "build")
        build_images
        ;;
    "help")
        echo "Usage: $0 [COMMAND]"
        echo ""
        echo "Commands:"
        echo "  deploy    - Full deployment (default)"
        echo "  start     - Start services"
        echo "  stop      - Stop services"
        echo "  restart   - Restart services"
        echo "  status    - Show service status"
        echo "  logs      - Show logs (optional: service name)"
        echo "  cleanup   - Stop services and cleanup"
        echo "  build     - Build Docker images"
        echo "  help      - Show this help message"
        ;;
    *)
        log_error "Unknown command: $1"
        echo "Use '$0 help' for available commands"
        exit 1
        ;;
esac
