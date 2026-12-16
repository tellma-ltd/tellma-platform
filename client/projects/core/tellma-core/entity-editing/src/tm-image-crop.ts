// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

import type { TmBlobKindPolicy } from '@tellma/core';
import type { TmImageFit } from '@tellma/core-ui/image';

// The cover-square crop (spec 0029 §16): a `cover-square` kind is cropped on
// the client, to the square the user framed, since the server never
// re-crops. It runs only when an image is picked, in edit mode, so it sits
// beside the value editor rather than on the search and details routes.

/**
 * Crops a picked image to the square the user framed, scaled down to the
 * kind's largest edge and encoded in the kind's format, for a
 * `cover-square` kind; any other image is returned as picked. The fit is
 * in the image's display orientation, which the decode applies. Internal:
 * the value editor uploads what it returns.
 *
 * @param blob - The picked image.
 * @param fit - The framed crop, as fractions of the oriented image.
 * @param image - The kind's image rules.
 * @returns The image to upload.
 * @throws Error when the browser cannot decode or encode the image.
 */
export async function tmCropCoverSquare(
  blob: Blob,
  fit: TmImageFit,
  image: NonNullable<TmBlobKindPolicy['image']>,
): Promise<Blob> {
  if (image.fit !== 'cover-square') {
    return blob;
  }

  // --- The framed square in the oriented image's pixels ---
  const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  try {
    const side = Math.max(1, Math.round(Math.min(fit.rect.width * bitmap.width, fit.rect.height * bitmap.height)));
    const x = Math.min(Math.max(0, Math.round(fit.rect.x * bitmap.width)), bitmap.width - side);
    const y = Math.min(Math.max(0, Math.round(fit.rect.y * bitmap.height)), bitmap.height - side);
    const edge = Math.min(side, image.maxDimension);

    // --- Drawn at the largest edge, then encoded in the kind's format ---
    // A document canvas, not an OffscreenCanvas, which some WebKit builds lack: the crop runs on the
    // page's thread either way, and every engine encodes a document canvas.
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = edge;
    // A new canvas has no other context, so it always offers a 2D one.
    const context = canvas.getContext('2d')!;
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, x, y, side, side, 0, 0, edge, edge);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (encoded) =>
          encoded ? resolve(encoded) : reject(new Error('The browser could not encode the image.')),
        `image/${image.format}`,
        0.9,
      ),
    );
  } finally {
    bitmap.close();
  }
}
