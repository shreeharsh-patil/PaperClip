import { randomUUID } from 'node:crypto';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { openapi } from './openapi.mjs';

type RequestLog = {
  event: 'api_response';
  requestId: string;
  endpoint: string;
  status: number;
  elapsedMs: number;
};

type Options = {
  isReady?: () => boolean;
  log?: (entry: RequestLog) => void;
  maxRequestsPerMinute?: number;
  trustProxy?: false | 1;
};

const apiBase = '/api';
const activePaths = new Set(Object.keys(openapi.paths).map((path) => apiBase + path));

export function createApp({
  isReady = () => true,
  log = (entry) => console.info(JSON.stringify(entry)),
  maxRequestsPerMinute = 120,
  trustProxy = false,
}: Options = {}) {
  const app = express();
  app.disable('x-powered-by');
  // Do not trust client-provided forwarding headers by default.
  app.set('trust proxy', trustProxy);
  app.use(helmet());
  app.use((req, res, next) => {
    const requestId = randomUUID();
    const started = performance.now();
    const endpoint = activePaths.has(req.path) ? req.path : 'unmatched';
    res.setHeader('X-Request-Id', requestId);
    res.setHeader('Cache-Control', 'no-store');
    res.once('finish', () => {
      log({
        event: 'api_response',
        requestId,
        endpoint,
        status: res.statusCode,
        elapsedMs: Math.round(performance.now() - started),
      });
    });
    next();
  });

  app.use(rateLimit({
    windowMs: 60_000,
    limit: maxRequestsPerMinute,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'rate_limited' },
  }));

  app.get(apiBase + '/health/live', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.get(apiBase + '/health/ready', (_req, res) => {
    if (!isReady()) {
      res.status(503).json({ status: 'not_ready' });
      return;
    }
    res.json({ status: 'ready' });
  });

  app.get(apiBase + '/openapi.json', (_req, res) => {
    res.json({ ...openapi, servers: [{ url: apiBase }] });
  });

  // No body parser or data endpoints: this service never consumes document uploads.
  app.use((req, res) => {
    if (activePaths.has(req.path)) {
      res.setHeader('Allow', 'GET, HEAD');
      res.status(405).json({ error: 'method_not_allowed' });
      return;
    }
    res.status(404).json({ error: 'not_found' });
  });
  app.use((_: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (res.headersSent) return next(new Error('response_already_started'));
    res.status(500).json({ error: 'internal_error' });
  });
  return app;
}

// Vercel handles HTTP listening; server.ts is the standalone entrypoint.
// Trust only the nearest Vercel ingress, which sets X-Forwarded-For.
export default createApp({ trustProxy: 1 });
