// The Vercel function (spec 018 AC2). vercel.json sends every path here; the handler is the bundle
// that tsup builds from src/vercel.ts (the app with its workspace packages), whose default export
// has the Web-standard `fetch` that Vercel calls.
export { default } from '../dist/vercel.js';
