// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmBlobKindPolicy } from '@tellma/core';

import { ɵtmByteSize, tmCheckBlobFile } from './tm-blob-check';

// The client blob-kind check, over real files in the browser, and a file's
// size as a person reads it.

/** A customer image's policy, as the entity model carries it. */
const IMAGE: TmBlobKindPolicy = {
  kind: 'customer-image',
  accept: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
  maxSize: 1024,
  image: { maxDimension: 64, fit: 'cover-square', format: 'webp' },
  thumbnail: true,
  readAccess: 'owner-read',
};

/**
 * A file of a size and a type.
 *
 * @param size - Its size in bytes.
 * @param type - Its content type.
 * @returns The file.
 */
function file(size: number, type: string): File {
  return new File([new Uint8Array(size)], 'picked', { type });
}

describe('tmCheckBlobFile', () => {
  it('passes a file of an accepted type within the size', () => {
    expect(tmCheckBlobFile(IMAGE, file(1024, 'image/png'))).toBe('ok');
    expect(tmCheckBlobFile(IMAGE, file(10, 'IMAGE/JPEG'))).toBe('ok');
  });

  it('refuses a file larger than the policy allows', () => {
    expect(tmCheckBlobFile(IMAGE, file(1025, 'image/png'))).toBe('size');
  });

  it('refuses a typed file the kind does not accept', () => {
    expect(tmCheckBlobFile(IMAGE, file(10, 'image/avif'))).toBe('type');
    expect(tmCheckBlobFile(IMAGE, file(10, 'application/pdf'))).toBe('type');
  });

  it('matches a wildcard entry, and leaves an untyped file to the server', () => {
    const any = { ...IMAGE, accept: ['image/*'] };
    expect(tmCheckBlobFile(any, file(10, 'image/avif'))).toBe('ok');
    expect(tmCheckBlobFile(any, file(10, 'text/plain'))).toBe('type');
    expect(tmCheckBlobFile(IMAGE, file(10, ''))).toBe('ok');
  });
});

describe('a file size', () => {
  it('takes the largest binary unit the size fills, with one fraction digit at most', () => {
    expect(ɵtmByteSize(0, 'en')).toBe('0 byte');
    expect(ɵtmByteSize(1023, 'en')).toBe('1,023 byte');
    expect(ɵtmByteSize(1024, 'en')).toBe('1 kB');
    expect(ɵtmByteSize(1536, 'en')).toBe('1.5 kB');
    expect(ɵtmByteSize(1024 * 1024 - 1, 'en')).toBe('1,024 kB');
    expect(ɵtmByteSize(10 * 1024 * 1024, 'en')).toBe('10 MB');
    expect(ɵtmByteSize(5 * 1024 ** 3, 'en')).toBe('5 GB');
    // Gigabytes are the largest unit.
    expect(ɵtmByteSize(2 * 1024 ** 4, 'en')).toBe('2,048 GB');
  });

  it("reads a long's decimal text, and says nothing for a size that is not one", () => {
    expect(ɵtmByteSize('2048', 'en')).toBe('2 kB');
    expect(ɵtmByteSize('', 'en')).toBe('0 byte');
    expect(ɵtmByteSize('large', 'en')).toBe('');
    expect(ɵtmByteSize(-1, 'en')).toBe('');
  });

  it("writes the locale's digits and separators", () => {
    expect(ɵtmByteSize(1536, 'ar')).toContain('كيلوبايت');
    const arabicDigits = ɵtmByteSize(1536, 'ar-u-nu-arab');
    expect(arabicDigits).toContain('١٫٥');
    expect(arabicDigits).not.toMatch(/[0-9]/);
    expect(ɵtmByteSize(1536, 'de')).toContain('1,5');
  });
});
