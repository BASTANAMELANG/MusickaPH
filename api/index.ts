import type { IncomingMessage, ServerResponse } from 'http';

type ApiHandler = (req: IncomingMessage, res: ServerResponse) => void;

let apiHandlerPromise: Promise<ApiHandler> | undefined;

function getApiHandler(): Promise<ApiHandler> {
  if (!apiHandlerPromise) {
    apiHandlerPromise = import('../server').then(({ createApiApp }) =>
      createApiApp() as unknown as ApiHandler
    );
  }
  return apiHandlerPromise;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    const apiHandler = await getApiHandler();
    apiHandler(req, res);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[api] Failed to initialize API handler: ${message}`);
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'API initialization failed' }));
  }
}
