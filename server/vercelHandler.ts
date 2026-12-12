import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApiApp } from './app';

export const config = {
  api: {
    bodyParser: false,
  },
};

const app = createApiApp();

export default function handler(req: IncomingMessage, res: ServerResponse) {
  const rawUrl = req.url || '/';
  const parsed = new URL(rawUrl, 'http://localhost');
  const vercelPath = parsed.searchParams.get('__vercel_path');

  if (vercelPath !== null) {
    parsed.searchParams.delete('__vercel_path');
    const cleanSubPath = vercelPath.replace(/^\/+/, '');
    const remainingQuery = parsed.searchParams.toString();
    req.url = `/api/${cleanSubPath}${remainingQuery ? `?${remainingQuery}` : ''}`;
  } else if (!rawUrl.startsWith('/api/')) {
    req.url = rawUrl.startsWith('/') ? `/api${rawUrl}` : `/api/${rawUrl}`;
  }

  return app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
}
