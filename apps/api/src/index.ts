import { serve } from '@hono/node-server';
import { appFromEnv } from './runtime';

/** The local server (`pnpm dev`, `pnpm start`). Vercel runs `vercel.ts` instead. */
const { app, config } = appFromEnv(process.env);

serve({ fetch: app.fetch, port: config.port }, (info) => {
  console.log(`API listening on http://localhost:${info.port}`);
});
