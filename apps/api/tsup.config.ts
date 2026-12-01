import { defineConfig } from 'tsup';

export default defineConfig({
  // The local server and the Vercel function (spec 018 AC2).
  entry: ['src/index.ts', 'src/vercel.ts'],
  format: ['esm'],
  target: 'node22',
  platform: 'node',
  clean: true,
  sourcemap: true,
  // Internal workspace packages ship TypeScript source, so bundle them.
  noExternal: [/^@pt\//],
});
