import { createApiApp } from '../server';

// Reuse a single Express app instance across warm Vercel serverless invocations.
// Handles /api/health, /api/resolve-stream, /api/stream-proxy, and /api/audio-proxy.
const app = createApiApp();

export default app;
