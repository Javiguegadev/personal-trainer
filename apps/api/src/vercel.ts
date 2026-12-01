import { appFromEnv } from './runtime';

/**
 * The Vercel function (Node, `fra1`; spec 018 AC2): the same app and dependencies as the local server.
 * Vercel calls the default export's `fetch` with a Web `Request`.
 */
const { app } = appFromEnv(process.env);

export default app;
