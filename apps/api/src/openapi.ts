const jsonResponse = (description: string, schema: object) => ({
  description,
  content: { 'application/json': { schema } },
});

const statusSchema = (value: string) => ({
  type: 'object',
  properties: { status: { const: value } },
  required: ['status'],
  additionalProperties: false,
});

const rateLimit = jsonResponse('Request limit reached. Try again after Retry-After.', {
  type: 'object',
  properties: { error: { const: 'rate_limited' } },
  required: ['error'],
  additionalProperties: false,
});

export const openapi = {
  openapi: '3.1.0',
  info: {
    title: 'Paperclip API',
    version: '0.1.0',
    description: 'Operational endpoints only. Documents are processed in the browser.',
  },
  paths: {
    '/health/live': {
      get: {
        operationId: 'getLiveness',
        summary: 'Check that the API is running',
        responses: { 200: jsonResponse('API is running.', statusSchema('ok')), 429: rateLimit },
      },
    },
    '/health/ready': {
      get: {
        operationId: 'getReadiness',
        summary: 'Check readiness to serve requests',
        responses: {
          200: jsonResponse('API is ready.', statusSchema('ready')),
          503: jsonResponse('API is shutting down.', statusSchema('not_ready')),
          429: rateLimit,
        },
      },
    },
    '/openapi.json': {
      get: {
        operationId: 'getOpenApi',
        summary: 'Get this OpenAPI description',
        responses: {
          200: jsonResponse('An OpenAPI description.', { type: 'object' }),
          429: rateLimit,
        },
      },
    },
  },
} as const;
