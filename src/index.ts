// Server entrypoint. Validates config, opens the app, listens, and shuts down
// cleanly (drains the DB pool + provider sessions).

import { assertLiveCredentials, config } from './config.ts';
import { buildDefaultApp } from './app.ts';
import { closePool } from './db.ts';

assertLiveCredentials();

const { app, deps } = buildDefaultApp();

// Bound the rate-limiter maps periodically.
const sweep = setInterval(() => {
  deps.notifyLimiter.sweep();
  deps.enrollLimiter.sweep();
}, 60_000);
sweep.unref();

const server = Bun.serve({
  fetch: app.fetch,
  port: config.port,
  // Seconds, the most Bun takes. Its default of 10 can cut a slow request, and
  // is below the 2 minutes that Caddy keeps an idle connection to us: Caddy
  // could send on one we just closed.
  idleTimeout: 255,
});
console.log(`mantle-push listening on :${server.port} — provider: ${deps.dispatcher.describe()}`);

async function shutdown(signal: string): Promise<void> {
  console.log(`\n${signal} — shutting down`);
  clearInterval(sweep);
  void server.stop();
  await deps.dispatcher.close();
  await closePool();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
