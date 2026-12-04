import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import vercelApp, { createApp } from './app.mjs';
import { readConfig } from './config.js';

const quiet = () => {};

describe('Paperclip operations API', () => {
  it('exports a Vercel handler that receives the original /api path', async () => {
    expect(vercelApp.get('trust proxy')).toBe(1);
    expect(createApp().get('trust proxy')).toBe(false);
    await request(vercelApp).get('/api/health/live').expect(200, { status: 'ok' });
    await request(vercelApp).get('/api/health/ready').expect(200, { status: 'ready' });
    await request(vercelApp).get('/health/live').expect(404);
    await request(vercelApp).get('/api').expect(404, { error: 'not_found' });
  });

  it('separates liveness from dynamic readiness', async () => {
    let ready = false;
    const app = createApp({ isReady: () => ready, log: quiet });
    await request(app).get('/api/health/live').expect(200, { status: 'ok' });
    await request(app).get('/api/health/ready').expect(503, { status: 'not_ready' });
    ready = true;
    await request(app).get('/api/health/ready').expect(200, { status: 'ready' });
    await request(app).head('/api/health/live').expect(200);
  });

  it('documents only operational endpoints and applies security/cache headers', async () => {
    const app = createApp({ log: quiet });
    const response = await request(app).get('/api/openapi.json')
      .expect(200)
      .expect('Content-Type', /json/)
      .expect('Cache-Control', 'no-store')
      .expect('X-Content-Type-Options', 'nosniff')
      .expect('X-Frame-Options', 'SAMEORIGIN');
    expect(response.body.openapi).toBe('3.1.0');
    expect(response.body.servers).toEqual([{ url: '/api' }]);
    expect(Object.keys(response.body.paths)).toEqual(['/health/live', '/health/ready', '/openapi.json']);
    expect(response.headers['x-powered-by']).toBeUndefined();
  });

  it('rejects unsupported bodies and methods with no document endpoint', async () => {
    const app = createApp({ log: quiet });
    await request(app).post('/api/health/live').send({ private: 'fixture' })
      .expect('Allow', 'GET, HEAD').expect(405, { error: 'method_not_allowed' });
    await request(app).post('/api/documents').send({ private: 'fixture' })
      .expect(404, { error: 'not_found' });
  });

  it('returns 429 with a retry instruction', async () => {
    const app = createApp({ log: quiet, maxRequestsPerMinute: 1 });
    await request(app).get('/api/health/live').expect(200);
    await request(app).get('/api/openapi.json')
      .expect('Retry-After', /\d+/)
      .expect(429, { error: 'rate_limited' });
  });

  it('logs generated request IDs and known paths, not raw queries, headers or incoming paths', async () => {
    const log = vi.fn();
    const app = createApp({ log });
    const response = await request(app).get('/private-label?title=private-fixture')
      .set('Authorization', 'Bearer secret-fixture')
      .set('X-Request-Id', 'client-controlled')
      .expect(404);
    expect(log).toHaveBeenCalledExactlyOnceWith({
      event: 'api_response',
      requestId: response.headers['x-request-id'],
      endpoint: 'unmatched',
      status: 404,
      elapsedMs: expect.any(Number),
    });
    expect(response.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/(?:secret-fixture|private|client-controlled)/);
  });

  it('returns a generic error when the readiness predicate fails', async () => {
    const app = createApp({ log: quiet, isReady: () => { throw new Error('private fixture'); } });
    await request(app).get('/api/health/ready').expect(500, { error: 'internal_error' });
  });

  it('validates environmental port configuration and uses local defaults', () => {
    expect(readConfig({})).toEqual({ HOST: '127.0.0.1', PORT: 3001 });
    expect(readConfig({ PORT: '4500' }).PORT).toBe(4500);
    for (const PORT of ['', '0', '65536', '3001.5', '3e3']) {
      expect(() => readConfig({ PORT })).toThrow();
    }
  });
});
