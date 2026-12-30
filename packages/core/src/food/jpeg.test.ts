import { describe, expect, it } from 'vitest';
import { cleanJpeg } from './jpeg';

const text = (value: string) => [...value].map((char) => char.charCodeAt(0));
const segment = (marker: number, data: number[]) => [
  0xff,
  marker,
  (data.length + 2) >> 8,
  (data.length + 2) & 0xff,
  ...data,
];
const SOI = [0xff, 0xd8];
const EOI = [0xff, 0xd9];
const JFIF = segment(0xe0, [...text('JFIF\0'), 1, 1, 0, 0, 1, 0, 1, 0, 0]);
const EXIF = segment(0xe1, [...text('Exif\0\0'), ...text('GPS 40.4168 -3.7038')]);
const XMP = segment(0xe1, text('http://ns.adobe.com/xap/1.0/\0<x/>'));
const ICC = segment(0xe2, [...text('ICC_PROFILE\0'), 1, 1, 9]);
const MPF = segment(0xe2, text('MPF\0'));
const ADOBE = segment(0xee, [...text('Adobe'), 0, 100, 0, 0, 0, 0, 1]);
const COMMENT = segment(0xfe, text('Casa de Ana'));
/** 768 high, 1024 wide. */
const FRAME = (marker = 0xc0) => segment(marker, [8, 3, 0, 4, 0, 1, 1, 0x11, 0]);
const SCAN = [...segment(0xda, [1, 1, 0, 0, 63, 0]), 1, 2, 0xff, 0, 3, 0xff, 0xd0, 4];
const file = (...parts: number[][]) => Uint8Array.from(parts.flat());

describe('cleanJpeg (spec 043 AC5)', () => {
  it('removes the location, the other metadata and the comments, and keeps the picture', () => {
    const cleaned = cleanJpeg(
      file(SOI, JFIF, EXIF, XMP, ICC, MPF, ADOBE, COMMENT, FRAME(), SCAN, EOI),
    );
    expect(cleaned).toEqual({
      bytes: file(SOI, JFIF, ICC, ADOBE, FRAME(), SCAN, EOI),
      width: 1024,
      height: 768,
    });
  });

  it('leaves a clean photo as it is', () => {
    const photo = file(SOI, JFIF, FRAME(), SCAN, EOI);
    expect(cleanJpeg(photo)?.bytes).toEqual(photo);
  });

  it('reads a progressive photo, with metadata between its scans', () => {
    const cleaned = cleanJpeg(file(SOI, FRAME(0xc2), SCAN, EXIF, SCAN, EOI));
    expect(cleaned?.bytes).toEqual(file(SOI, FRAME(0xc2), SCAN, SCAN, EOI));
  });

  it('drops what comes after the image, such as a second picture with its own location', () => {
    const cleaned = cleanJpeg(file(SOI, FRAME(), SCAN, EOI, SOI, EXIF, FRAME(), SCAN, EOI));
    expect(cleaned?.bytes).toEqual(file(SOI, FRAME(), SCAN, EOI));
  });

  it('skips the fill bytes before a marker', () => {
    expect(cleanJpeg(file(SOI, [0xff], EXIF, FRAME(), SCAN, EOI))?.bytes).toEqual(
      file(SOI, FRAME(), SCAN, EOI),
    );
  });

  it.each([
    ['nothing', file()],
    ['a PNG', Uint8Array.from([0x89, 0x50, 0x4e, 0x47])],
    ['a cut photo', file(SOI, FRAME(), SCAN)],
    ['a segment longer than the file', file(SOI, [0xff, 0xe1, 0xff, 0xff, 1])],
    ['a photo without a picture', file(SOI, FRAME(), EOI)],
    ['a photo without a size', file(SOI, SCAN, EOI)],
    ['a size of zero', file(SOI, segment(0xc0, [8, 0, 0, 4, 0, 1]), SCAN, EOI)],
    ['bytes that are not a segment', file(SOI, [1, 2, 3], EOI)],
  ])('refuses %s', (_, bytes) => {
    expect(cleanJpeg(bytes)).toBeNull();
  });
});
