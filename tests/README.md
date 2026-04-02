# RealEyes Test Suite

This directory contains a comprehensive test suite for the RealEyes deepfake detection system.

## Test Structure

```
tests/
├── unit/           # Unit tests for individual components
├── integration/   # Integration tests for API endpoints
├── e2e/           # End-to-end workflow tests
├── performance/   # Performance and load tests
├── fixtures/       # Test data and mock files
├── setup.js       # Global test setup
└── jest.config.js # Jest configuration
```

## Running Tests

### Prerequisites

```bash
# Install dependencies
npm install

# Ensure test environment is set
export NODE_ENV=test
export JWT_SECRET=test-jwt-secret
```

### Test Commands

```bash
# Run all tests
npm test

# Run tests with coverage
npm run test:coverage

# Run specific test suites
npm run test:unit          # Unit tests only
npm run test:integration    # Integration tests only
npm run test:e2e           # End-to-end tests only
npm run test:performance   # Performance tests only

# Watch mode for development
npm run test:watch

# Lint code
npm run lint
npm run lint:fix
```

## Test Categories

### Unit Tests (`tests/unit/`)

Test individual components and functions in isolation:

- **Authentication**: JWT tokens, password hashing, API keys
- **Caching**: Redis operations, model result caching
- **Database**: User management, analysis history
- **Validation**: Input validation, error handling
- **Configuration**: Service discovery, environment variables

### Integration Tests (`tests/integration/`)

Test API endpoints and service interactions:

- **Authentication Flow**: Login, registration, token refresh
- **Protected Endpoints**: Profile, analysis endpoints
- **Admin Functions**: Cache management, user administration
- **Error Handling**: Invalid requests, rate limiting
- **Data Validation**: File uploads, text analysis

### End-to-End Tests (`tests/e2e/`)

Test complete user workflows using Puppeteer:

- **User Registration & Login**
- **Text Analysis Workflow**
- **Image Analysis Workflow**
- **Profile Management**
- **Responsive Design**
- **Accessibility**
- **Performance**

### Performance Tests (`tests/performance/`)

Test system performance under various conditions:

- **Response Times**: API endpoint performance
- **Load Testing**: Concurrent request handling
- **Stress Testing**: Sustained load handling
- **Memory Usage**: Memory leak detection
- **Resource Usage**: CPU and memory efficiency

## Test Configuration

### Environment Variables

```bash
NODE_ENV=test                    # Test environment
JWT_SECRET=test-jwt-secret       # Test JWT secret
REDIS_HOST=localhost             # Redis host
REDIS_PORT=6379                  # Redis port
REDIS_DB=1                       # Test Redis database
```

### Jest Configuration

- **Coverage Threshold**: 80% for branches, functions, lines, statements
- **Test Timeout**: 30 seconds
- **Environment**: Node.js test environment
- **Setup**: Global test setup in `setup.js`

## Test Data

### Fixtures (`tests/fixtures/`)

Test files and data:

- `test-image.jpg` - Sample image for upload tests
- `test-audio.wav` - Sample audio for analysis tests
- `test-text.txt` - Sample text for analysis tests
- `mock-responses/` - Mock API responses

### Mock Services

External services are mocked for testing:

- **Redis**: Mocked Redis client for unit tests
- **Database**: In-memory SQLite for tests
- **External APIs**: Mocked HTTP responses
- **File System**: Mocked file operations

## Coverage Reports

Coverage reports are generated in `coverage/`:

- **HTML Report**: `coverage/lcov-report/index.html`
- **LCOV Report**: `coverage/lcov.info`
- **Text Summary**: Console output

Coverage includes:
- Source files in `JavaScriptServer/` and `shared/`
- Excludes test files and node_modules
- Branch, function, line, and statement coverage

## CI/CD Integration

### GitHub Actions

```yaml
# .github/workflows/test.yml
name: Tests
on: [push, pull_request]
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v2
      - uses: actions/setup-node@v2
        with:
          node-version: '18'
      - run: npm ci
      - run: npm run test:coverage
      - uses: codecov/codecov-action@v1
```

### Docker Testing

```bash
# Run tests in Docker
docker build -t realeyes-test .
docker run --rm realeyes-test npm test
```

## Best Practices

### Writing Tests

1. **Arrange, Act, Assert** pattern
2. **Descriptive test names** that explain what is being tested
3. **Test one thing** per test
4. **Use meaningful assertions** with clear expectations
5. **Mock external dependencies** for isolated testing

### Test Data

1. **Use fixtures** for consistent test data
2. **Clean up** after each test
3. **Use factories** for creating test objects
4. **Validate edge cases** and error conditions

### Performance Testing

1. **Measure actual response times**
2. **Test under realistic load**
3. **Monitor resource usage**
4. **Test recovery scenarios**

## Troubleshooting

### Common Issues

1. **Port Conflicts**: Ensure test ports are available
2. **Database Locks**: Clean up database connections
3. **Memory Leaks**: Check for unclosed resources
4. **Timeout Issues**: Increase test timeout if needed

### Debug Mode

```bash
# Run tests with debug output
DEBUG=* npm test

# Run specific test file
npm test -- --testNamePattern="auth.test.js"

# Run tests with coverage for specific file
npm run test:coverage -- --collectCoverageFrom="auth.js"
```

## Contributing

When adding new tests:

1. **Follow existing patterns** and conventions
2. **Add appropriate fixtures** if needed
3. **Update documentation** for new test types
4. **Ensure coverage** remains above threshold
5. **Test both success and failure** scenarios

## Security Testing

The test suite includes security-focused tests:

- **Input Validation**: Malicious input handling
- **Authentication**: Token manipulation, brute force
- **Authorization**: Permission bypass attempts
- **Rate Limiting**: Abuse prevention
- **Data Exposure**: Information leakage tests
