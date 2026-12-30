import { schema } from '@pt/db';
import type { PhotoFiles } from '../deps';

/** Storage deletes at most 1000 files per call. */
const REMOVE_MAX = 1000;
const TIMEOUT_MS = 20_000;

/**
 * The photo files in the private Supabase Storage bucket (spec 043), with the service-role key (server
 * only). No user token goes with an upload, so the file has no owner in Storage: an owner would block
 * the deletion of the account. Errors carry only the status, never a path or a link.
 */
export function createSupabasePhotoFiles(options: {
  supabaseUrl: string;
  serviceRoleKey: string;
  fetchImpl?: typeof fetch;
}): PhotoFiles {
  const base = `${options.supabaseUrl.replace(/\/+$/, '')}/storage/v1`;
  const bucket = schema.MEAL_PHOTO_BUCKET;
  const fetchImpl = options.fetchImpl ?? fetch;
  const auth = {
    apikey: options.serviceRoleKey,
    authorization: `Bearer ${options.serviceRoleKey}`,
  };

  async function request(what: string, path: string, init: RequestInit): Promise<Response> {
    const res = await fetchImpl(`${base}${path}`, {
      ...init,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`Supabase Storage ${what} failed with HTTP ${res.status}`);
    return res;
  }
  const json = (body: unknown) => ({
    headers: { ...auth, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

  return {
    async put(path, bytes) {
      await request('upload', `/object/${bucket}/${path}`, {
        method: 'POST',
        headers: { ...auth, 'content-type': 'image/jpeg', 'x-upsert': 'true' },
        body: new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' }),
      });
    },

    async sign(paths, seconds) {
      if (paths.length === 0) return new Map();
      const res = await request('sign', `/object/sign/${bucket}`, {
        method: 'POST',
        ...json({ expiresIn: seconds, paths }),
      });
      const rows = (await res.json()) as { path: string | null; signedURL: string | null }[];
      return new Map(
        rows.flatMap((r) => (r.path && r.signedURL ? [[r.path, `${base}${r.signedURL}`]] : [])),
      );
    },

    async remove(paths) {
      for (let i = 0; i < paths.length; i += REMOVE_MAX) {
        await request('delete', `/object/${bucket}`, {
          method: 'DELETE',
          ...json({ prefixes: paths.slice(i, i + REMOVE_MAX) }),
        });
      }
    },
  };
}
