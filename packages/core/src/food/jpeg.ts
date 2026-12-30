/** A photo ready to store: only the picture, with its size read from the file. */
export interface CleanJpeg {
  bytes: Uint8Array;
  width: number;
  height: number;
}

const SOI = 0xd8;
const EOI = 0xd9;
const SOS = 0xda;
const APP0 = 0xe0;
const APP2 = 0xe2;
const APP14 = 0xee;
const APP15 = 0xef;
const COM = 0xfe;

/** Markers that stand alone, without a length: TEM and the restart markers. */
const standalone = (marker: number) => marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7);

/** A frame header, which holds the size: SOF0–SOF15 without DHT, JPG and DAC. */
const isFrame = (marker: number) =>
  marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;

const startsWith = (bytes: Uint8Array, at: number, text: string) =>
  [...text].every((char, i) => bytes[at + i] === char.charCodeAt(0));

/**
 * What a decoder needs to show the right colours stays: JFIF, the ICC profile and Adobe's marker. Every
 * other application segment (EXIF with the location, XMP, maker notes) and the comments go.
 */
function keeps(marker: number, bytes: Uint8Array, data: number): boolean {
  if (marker === COM) return false;
  if (marker < APP0 || marker > APP15) return true;
  if (marker === APP0) return startsWith(bytes, data, 'JFIF\0');
  if (marker === APP2) return startsWith(bytes, data, 'ICC_PROFILE\0');
  return marker === APP14 && startsWith(bytes, data, 'Adobe');
}

/**
 * The JPEG without its metadata (spec 043 AC5), or null when it is not a whole JPEG. It walks the file's
 * segments and copies the ones that are the picture; anything after the end of the image goes too
 * (some phones put a second picture or a video there).
 */
export function cleanJpeg(bytes: Uint8Array): CleanJpeg | null {
  if (bytes[0] !== 0xff || bytes[1] !== SOI) return null;
  const parts: Uint8Array[] = [bytes.subarray(0, 2)];
  let size: { width: number; height: number } | null = null;
  let scanned = false;
  let at = 2;

  while (at < bytes.length) {
    if (bytes[at] !== 0xff) return null;
    // Fill bytes may come before a marker.
    while (bytes[at + 1] === 0xff) at += 1;
    const marker = bytes[at + 1];
    if (marker === undefined || marker === 0 || marker === SOI) return null;
    if (marker === EOI) {
      if (!size || !scanned) return null;
      parts.push(bytes.subarray(at, at + 2));
      const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
      let offset = 0;
      for (const part of parts) {
        out.set(part, offset);
        offset += part.length;
      }
      return { bytes: out, ...size };
    }
    if (standalone(marker)) {
      parts.push(bytes.subarray(at, at + 2));
      at += 2;
      continue;
    }

    const high = bytes[at + 2];
    const low = bytes[at + 3];
    if (high === undefined || low === undefined) return null;
    const length = high * 256 + low;
    let end = at + 2 + length;
    if (length < 2 || end > bytes.length) return null;
    if (isFrame(marker)) {
      if (length < 8) return null;
      const height = bytes[at + 5]! * 256 + bytes[at + 6]!;
      const width = bytes[at + 7]! * 256 + bytes[at + 8]!;
      if (width === 0 || height === 0) return null;
      size = { width, height };
    }
    if (marker === SOS) {
      scanned = true;
      // The compressed picture goes on until the next marker that is not a stuffed 0 or a restart.
      while (end < bytes.length) {
        const next = bytes[end + 1];
        if (bytes[end] === 0xff && next !== undefined && next !== 0 && !standalone(next)) break;
        end += 1;
      }
    }
    if (keeps(marker, bytes, at + 4)) parts.push(bytes.subarray(at, end));
    at = end;
  }
  return null;
}
