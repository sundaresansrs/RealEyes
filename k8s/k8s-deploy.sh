#!/bin/bash

# RealEyes Kubernetes Deployment Script
# This script deploys the RealEyes deepfake detection system to Kubernetes

set -e

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Configuration
NAMESPACE="realeyes"
KUBECTL_CMD="kubectl"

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
    
    # Check kubectl
    if ! command -v kubectl &> /dev/null; then
        log_error "kubectl is not installed. Please install kubectl first."
        exit 1
    fi
    
    # Check cluster connection
    if ! kubectl cluster-info &> /dev/null; then
        log_error "Cannot connect to Kubernetes cluster. Please check your kubeconfig."
        exit 1
    fi
    
    log_success "Dependencies check passed"
}

create_namespace() {
    log_info "Creating namespace..."
    
    kubectl apply -f namespace.yaml
    
    log_success "Namespace created"
}

apply_configs() {
    log_info "Applying configurations..."
    
    # Apply ConfigMaps and Secrets
    kubectl apply -f configmap.yaml
    kubectl apply -f secrets.yaml
    
    log_success "Configurations applied"
}

deploy_infrastructure() {
    log_info "Deploying infrastructure..."
    
    # Deploy Redis first
    kubectl apply -f redis-deployment.yaml
    
    # Wait for Redis to be ready
    log_info "Waiting for Redis to be ready..."
    kubectl wait --for=condition=ready pod -l app=redis -n $NAMESPACE --timeout=300s
    
    log_success "Infrastructure deployed"
}

deploy_services() {
    log_info "Deploying ML services..."
    
    # Deploy services in order
    services=("vision-deployment.yaml" "audio-deployment.yaml" "text-deployment.yaml" "gateway-deployment.yaml")
    
    for service in "${services[@]}"; do
        log_info "Deploying $service..."
        kubectl apply -f $service
        
        # Wait a bit for the service to start
        sleep 10
    done
    
    log_success "ML services deployed"
}

deploy_ingress() {
    log_info "Deploying ingress..."
    
    kubectl apply -f ingress.yaml
    
    log_success "Ingress deployed"
}

check_deployment() {
    log_info "Checking deployment status..."
    
    # Wait for all deployments to be ready
    deployments=("gateway" "vision" "audio" "text")
    
    for deployment in "${deployments[@]}"; do
        log_info "Waiting for $deployment deployment to be ready..."
        kubectl wait --for=condition=available deployment/$deployment-deployment -n $NAMESPACE --timeout=600s
    done
    
    log_success "All deployments are ready"
}

show_status() {
    log_info "Deployment Status:"
    echo ""
    
    # Show pods
    echo "=== Pods ==="
    kubectl get pods -n $NAMESPACE
    
    echo ""
    echo "=== Services ==="
    kubectl get services -n $NAMESPACE
    
    echo ""
    echo "=== Deployments ==="
    kubectl get deployments -n $NAMESPACE
    
    echo ""
    echo "=== Ingress ==="
    kubectl get ingress -n $NAMESPACE
    
    echo ""
    log_info "Access Information:"
    echo "  External IP: $(kubectl get ingress realeyes-ingress -n $NAMESPACE -o jsonpath='{.status.loadBalancer.ingress[0].ip}' 2>/dev/null || echo 'Pending')"
    echo "  Ingress Host: $(kubectl get ingress realeyes-ingress -n $NAMESPACE -o jsonpath='{.spec.rules[0].host}' 2>/dev/null || echo 'Not configured')"
    echo ""
    log_info "To get the external IP, run:"
    echo "  kubectl get ingress realeyes-ingress -n $NAMESPACE"
}

scale_deployment() {
    service=$1
    replicas=$2
    
    if [ -z "$service" ] || [ -z "$replicas" ]; then
        log_error "Usage: $0 scale <service> <replicas>"
        echo "Services: gateway, vision, audio, text"
        exit 1
    fi
    
    log_info "Scaling $service to $replicas replicas..."
    kubectl scale deployment $service-deployment --replicas=$replicas -n $NAMESPACE
    
    log_success "Scaling initiated"
}

get_logs() {
    service=$1
    follow=${2:-false}
    
    if [ -z "$service" ]; then
        log_error "Usage: $0 logs <service> [follow]"
        echo "Services: gateway, vision, audio, text, redis"
        exit 1
    fi
    
    if [ "$follow" = "true" ]; then
        kubectl logs -f deployment/$service-deployment -n $NAMESPACE
    else
        kubectl logs deployment/$service-deployment -n $NAMESPACE
    fi
}

delete_deployment() {
    log_warning "This will delete the entire RealEyes deployment from Kubernetes"
    read -p "Are you sure? (y/N): " -n 1 -r
    echo
    
    if [[ $REPLY =~ ^[Yy]$ ]]; then
        log_info "Deleting deployment..."
        
        # Delete all resources
        kubectl delete -f ingress.yaml --ignore-not-found=true
        kubectl delete -f gateway-deployment.yaml --ignore-not-found=true
        kubectl delete -f text-deployment.yaml --ignore-not-found=true
        kubectl delete -f audio-deployment.yaml --ignore-not-found=true
        kubectl delete -f vision-deployment.yaml --ignore-not-found=true
        kubectl delete -f redis-deployment.yaml --ignore-not-found=true
        kubectl delete -f configmap.yaml --ignore-not-found=true
        kubectl delete -f secrets.yaml --ignore-not-found=true
        kubectl delete -f namespace.yaml --ignore-not-found=true
        
        log_success "Deployment deleted"
    else
        log_info "Deletion cancelled"
    fi
}

# Main script logic
case "${1:-deploy}" in
    "deploy")
        check_dependencies
        create_namespace
        apply_configs
        deploy_infrastructure
        deploy_services
        deploy_ingress
        check_deployment
        show_status
        ;;
    "status")
        show_status
        ;;
    "logs")
        get_logs "${2:-}" "${3:-false}"
        ;;
    "scale")
        scale_deployment "${2:-}" "${3:-}"
        ;;
    "delete")
        delete_deployment
        ;;
    "update")
        log_info "Updating deployment..."
        apply_configs
        deploy_services
        check_deployment
        show_status
        ;;
    "help")
        echo "Usage: $0 [COMMAND] [OPTIONS]"
        echo ""
        echo "Commands:"
        echo "  deploy           - Full deployment (default)"
        echo "  status           - Show deployment status"
        echo "  logs <service>   - Show logs for service"
        echo "  scale <svc> <n>  - Scale service to n replicas"
        echo "  update           - Update existing deployment"
        echo "  delete           - Delete entire deployment"
        echo "  help             - Show this help message"
        echo ""
        echo "Services: gateway, vision, audio, text, redis"
        echo ""
        echo "Examples:"
        echo "  $0 deploy                    # Deploy everything"
        echo "  $0 logs gateway              # Show gateway logs"
        echo "  $0 logs vision true          # Follow vision logs"
        echo "  $0 scale gateway 5           # Scale gateway to 5 replicas"
        ;;
    *)
        log_error "Unknown command: $1"
        echo "Use '$0 help' for available commands"
        exit 1
        ;;
esac
