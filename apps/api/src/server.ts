import { createApp } from './app.mjs';
import { readConfig } from './config.js';

const { HOST, PORT } = readConfig();
let ready = false;
let stopping = false;

const server = createApp({ isReady: () => ready }).listen(PORT, HOST, () => {
  if (stopping) return;
  ready = true;
  console.info(JSON.stringify({ event: 'api_listening', host: HOST, port: PORT }));
});
server.requestTimeout = 15_000;
server.headersTimeout = 10_000;
server.on('error', () => {
  ready = false;
  console.error(JSON.stringify({ event: 'api_listener_error' }));
  process.exitCode = 1;
});

function shutdown() {
  if (stopping) return;
  stopping = true;
  ready = false;
  const timeout = setTimeout(() => server.closeAllConnections(), 5_000);
  timeout.unref();
  server.close((error) => {
    clearTimeout(timeout);
    if (error) process.exitCode = 1;
  });
}

process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
