import { randomUUID } from 'node:crypto';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { openapi } from './openapi.js';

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
};

const activePaths = new Set(Object.keys(openapi.paths));

export function createApp({
  isReady = () => true,
  log = (entry) => console.info(JSON.stringify(entry)),
  maxRequestsPerMinute = 120,
}: Options = {}) {
  const app = express();
  app.disable('x-powered-by');
  // Do not trust client-provided forwarding headers by default.
  app.set('trust proxy', false);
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

  app.get('/health/live', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.get('/health/ready', (_req, res) => {
    if (!isReady()) {
      res.status(503).json({ status: 'not_ready' });
      return;
    }
    res.json({ status: 'ready' });
  });

  app.get('/openapi.json', (_req, res) => {
    res.json(openapi);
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
