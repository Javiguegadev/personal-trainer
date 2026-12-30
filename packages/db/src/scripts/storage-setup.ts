/**
 * Creates the private bucket of the meal photos (spec 043), or brings its limits up to date, in the
 * Supabase project of `SUPABASE_URL` (or `EXPO_PUBLIC_SUPABASE_URL`) and `SUPABASE_SERVICE_ROLE_KEY`:
 * the dev one from `.env`, or production when the human sets both for this command. Safe to repeat.
 *
 *   pnpm --filter @pt/db storage:setup
 *
 * No policy is added: the app never talks to Storage, only the API with its server key does.
 */
import { MEAL_PHOTO_LIMITS } from '@pt/contracts';
import { MEAL_PHOTO_BUCKET } from '../schema';

async function main(): Promise<void> {
  const url = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set');
  const base = `${url.replace(/\/+$/, '')}/storage/v1/bucket`;
  const headers = {
    apikey: key,
    authorization: `Bearer ${key}`,
    'content-type': 'application/json',
  };
  const settings = {
    public: false,
    file_size_limit: MEAL_PHOTO_LIMITS.imageBytesMax,
    allowed_mime_types: ['image/jpeg'],
  };

  const list = await fetch(base, { headers });
  if (!list.ok) throw new Error(`Storage answered HTTP ${list.status} to the bucket list`);
  const exists = ((await list.json()) as { id: string }[]).some((b) => b.id === MEAL_PHOTO_BUCKET);
  const res = exists
    ? await fetch(`${base}/${MEAL_PHOTO_BUCKET}`, {
        method: 'PUT',
        headers,
        body: JSON.stringify(settings),
      })
    : await fetch(base, {
        method: 'POST',
        headers,
        body: JSON.stringify({ id: MEAL_PHOTO_BUCKET, name: MEAL_PHOTO_BUCKET, ...settings }),
      });
  if (!res.ok) throw new Error(`Storage answered HTTP ${res.status}: ${await res.text()}`);
  console.log(`${MEAL_PHOTO_BUCKET} ${exists ? 'updated' : 'created'} in ${new URL(url).host}`);
}

await main();
