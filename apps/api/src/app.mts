import { createApp } from './create-app.js';

export { createApp };

// Vercel handles HTTP listening; server.ts is the standalone entrypoint.
// Trust only the nearest Vercel ingress, which sets X-Forwarded-For.
export default createApp({ trustProxy: 1 });
