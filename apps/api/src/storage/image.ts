import sharp from 'sharp';
import { AppError } from '../common/app-error.js';

// How an uploaded image is checked and stored again (docs/architecture/api.md, 이미지).

export const maxImageBytes = 10 * 1024 * 1024;
// About 8000 × 5000. Decoding a larger picture would hold hundreds of megabytes at once.
const maxInputPixels = 40_000_000;

export type ImageKind = 'poster' | 'photo';
const longestSide: Record<ImageKind, number> = { poster: 2000, photo: 1200 };

export interface PreparedImage {
  data: Buffer;
  contentType: 'image/jpeg' | 'image/png';
  extension: 'jpg' | 'png';
  width: number;
  height: number;
}

// The file signatures of the formats taken. The type is read from the bytes, not from Content-Type,
// so an SVG, HEIC or anything else named image/jpeg goes no further.
export function sniffImage(data: Buffer): 'jpeg' | 'png' | 'webp' | undefined {
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'jpeg';
  if (data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'png';
  }
  if (data.length >= 12 && data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP') {
    return 'webp';
  }
  return undefined;
}

// Decodes the upload, turns it upright by its EXIF orientation, fits it inside the longest side for
// its kind and encodes it again. sharp writes no metadata unless asked, so GPS and camera details from
// a phone photo are not stored. A picture with transparent parts stays PNG; the rest become JPEG,
// which every link preview reads (docs/adr/0009-image-upload.md).
export async function prepareImage(data: Buffer, kind: ImageKind): Promise<PreparedImage> {
  if (data.length > maxImageBytes) throw new AppError('IMAGE_TOO_LARGE');
  if (!sniffImage(data)) throw new AppError('IMAGE_TYPE_UNSUPPORTED');
  try {
    const open = () => sharp(data, { limitInputPixels: maxInputPixels, failOn: 'error', animated: false });
    const { isOpaque } = await open().stats();
    const side = longestSide[kind];
    const resized = open().rotate().resize({ width: side, height: side, fit: 'inside', withoutEnlargement: true });
    const encoded = isOpaque
      ? resized.flatten().jpeg({ quality: 85, mozjpeg: true })
      : resized.png({ compressionLevel: 9 });
    const { data: output, info } = await encoded.toBuffer({ resolveWithObject: true });
    return isOpaque
      ? { data: output, contentType: 'image/jpeg', extension: 'jpg', width: info.width, height: info.height }
      : { data: output, contentType: 'image/png', extension: 'png', width: info.width, height: info.height };
  } catch {
    // A broken file, a picture past the pixel limit or one libvips cannot read.
    throw new AppError('IMAGE_INVALID');
  }
}

// A small RGB copy of an image, for picking the poster color.
export async function samplePixels(image: PreparedImage): Promise<Uint8Array> {
  const { data } = await sharp(image.data)
    .resize({ width: 64, height: 64, fit: 'inside' })
    .flatten({ background: '#000000' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return new Uint8Array(data.buffer, data.byteOffset, data.length);
}
