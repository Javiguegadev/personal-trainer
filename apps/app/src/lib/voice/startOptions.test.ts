import { describe, expect, it } from 'vitest';
import { startOptions } from './startOptions';

describe('startOptions (spec 016 AC8)', () => {
  it('keeps recognition on the device and writes no audio file', () => {
    const options = startOptions('available', 'es-ES');
    expect(options).toMatchObject({
      lang: 'es-ES',
      requiresOnDeviceRecognition: true,
      interimResults: true,
    });
    expect(options).not.toHaveProperty('recordingOptions');
    expect(options).not.toHaveProperty('audioSource');
  });

  it('never starts without confirmed on-device support or a locale', () => {
    expect(startOptions('hidden', 'es-ES')).toBeNull();
    expect(startOptions('needs_download', 'es-ES')).toBeNull();
    expect(startOptions('available', null)).toBeNull();
  });
});
