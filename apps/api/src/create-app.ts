import { randomUUID } from 'node:crypto';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { openapi } from './openapi.mjs';
import { readSaasConfig, type SaasConfig } from './saas-config.js';
import { createSaasRouter } from './saas-routes.js';
import { MemorySaasStore, PostgresSaasStore, seedBootstrapAdmin, type SaasStore } from './store.js';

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
  store?: SaasStore;
  saasConfig?: SaasConfig;
};

const apiBase = '/api';
const activePaths = new Set(Object.keys(openapi.paths).map((path) => apiBase + path));

export function createApp({
  isReady = () => true,
  log = (entry) => console.info(JSON.stringify(entry)),
  maxRequestsPerMinute = 120,
  trustProxy = false,
  store,
  saasConfig = readSaasConfig(),
}: Options = {}) {
  const activeStore: SaasStore = store ?? (
    saasConfig.databaseUrl ? new PostgresSaasStore(saasConfig.databaseUrl) : new MemorySaasStore()
  );
  for (const message of saasConfig.warnings) console.warn(JSON.stringify({ event: 'api_config_warning', message }));
  void seedBootstrapAdmin(activeStore, saasConfig).catch(() => {
    console.error(JSON.stringify({ event: 'admin_seed_failed' }));
  });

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

  // Operational paths remain strictly GET/HEAD only.
  app.use((req, res, next) => {
    if (activePaths.has(req.path)) {
      res.setHeader('Allow', 'GET, HEAD');
      res.status(405).json({ error: 'method_not_allowed' });
      return;
    }
    next();
  });

  app.use(apiBase, createSaasRouter(activeStore, saasConfig));

  app.use((_req, res) => {
    res.status(404).json({ error: 'not_found' });
  });
  app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (res.headersSent) return next(new Error('response_already_started'));
    // Body-parser failures are the caller's fault, not a server fault.
    const type = (err as { type?: unknown } | null)?.type;
    if (type === 'entity.too.large') {
      res.status(413).json({ error: 'payload_too_large' });
      return;
    }
    if (typeof type === 'string' && /^(entity|encoding|charset|request)\./.test(type)) {
      res.status(400).json({ error: 'invalid_body' });
      return;
    }
    res.status(500).json({ error: 'internal_error' });
  });
  return app;
}
