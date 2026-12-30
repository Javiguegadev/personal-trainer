import { describe, expect, it } from 'vitest';
import { createSupabasePhotoFiles } from './photo-files';

function setup(answer: () => Response) {
  const calls: { url: string; init: RequestInit }[] = [];
  const files = createSupabasePhotoFiles({
    supabaseUrl: 'https://x.supabase.co/',
    serviceRoleKey: 'key',
    fetchImpl: (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return answer();
    }) as typeof fetch,
  });
  return { calls, files };
}

describe('the photo files in Storage (spec 043)', () => {
  it('signs links with their whole address, and none for a missing file', async () => {
    const { calls, files } = setup(() =>
      Response.json([
        { path: 'u/a.jpg', signedURL: '/object/sign/meal-photos/u/a.jpg?token=t', error: null },
        { path: 'u/b.jpg', signedURL: null, error: 'Either the object does not exist' },
      ]),
    );
    expect([...(await files.sign(['u/a.jpg', 'u/b.jpg'], 3600))]).toEqual([
      ['u/a.jpg', 'https://x.supabase.co/storage/v1/object/sign/meal-photos/u/a.jpg?token=t'],
    ]);
    expect(JSON.parse(calls[0]!.init.body as string)).toEqual({
      expiresIn: 3600,
      paths: ['u/a.jpg', 'u/b.jpg'],
    });
  });

  it('deletes 1000 files a call and asks nothing for none', async () => {
    const { calls, files } = setup(() => Response.json([]));
    await files.remove([]);
    await files.sign([], 60);
    expect(calls).toHaveLength(0);
    await files.remove(Array.from({ length: 1001 }, (_, i) => `u/${i}.jpg`));
    expect(calls).toHaveLength(2);
  });

  it('fails without the path in the message (AC16)', async () => {
    const { files } = setup(() => new Response('u/a.jpg', { status: 500 }));
    await expect(files.put('u/a.jpg', new Uint8Array([1]))).rejects.toThrow(
      'Supabase Storage upload failed with HTTP 500',
    );
  });
});
