import { closeSync, copyFileSync, fstatSync, mkdirSync, openSync, readSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_IMAGE_BYTES = 1048576;
const MAX_IMAGE_WIDTH = 1024;
const MAX_IMAGE_HEIGHT = 1024;
const ENTRY_FILENAME = 'entry.png';

function readHeader(filePath: string): { size: number; head: Buffer } {
  const fd = openSync(filePath, 'r');
  try {
    const size = fstatSync(fd).size;
    const buf = Buffer.alloc(Math.min(size, 65536));
    const bytesRead = readSync(fd, buf, 0, buf.length, 0);
    return { size, head: buf.subarray(0, bytesRead) };
  } finally {
    closeSync(fd);
  }
}

function inspectDimensions(buf: Buffer): { format: 'png' | 'jpeg'; width: number; height: number } | null {
  if (
    buf.length >= 24 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf.subarray(12, 16).toString('ascii') === 'IHDR'
  ) {
    return {
      format: 'png',
      width: buf.readUInt32BE(16),
      height: buf.readUInt32BE(20),
    };
  }
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    let offset = 2;
    while (offset + 9 <= buf.length && buf[offset] === 0xff) {
      const marker = buf[offset + 1];
      if (marker === 0xff) {
        offset += 1;
      } else if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
        offset += 2;
      } else if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return {
          format: 'jpeg',
          width: buf.readUInt16BE(offset + 7),
          height: buf.readUInt16BE(offset + 5),
        };
      } else if (marker === 0xd9 || marker === 0xda) {
        return null;
      } else {
        offset += 2 + buf.readUInt16BE(offset + 2);
      }
    }
  }
  return null;
}

function hasValidFooter(filePath: string, size: number, format: 'png' | 'jpeg'): boolean {
  const tailLen = Math.min(size, 64);
  const tail = Buffer.alloc(tailLen);
  const fd = openSync(filePath, 'r');
  try {
    readSync(fd, tail, 0, tailLen, size - tailLen);
  } finally {
    closeSync(fd);
  }
  if (format === 'png') {
    const iend = Buffer.from([0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
    return tail.includes(iend);
  }
  return tail.length >= 2 && tail[tail.length - 2] === 0xff && tail[tail.length - 1] === 0xd9;
}

function main(): void {
  const rootDir = dirname(fileURLToPath(import.meta.url));
  const sourceImage = join(rootDir, ENTRY_FILENAME);
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  mkdirSync(outputDir, { recursive: true });
  const targetImage = join(outputDir, ENTRY_FILENAME);

  copyFileSync(sourceImage, targetImage);

  const { size, head } = readHeader(sourceImage);
  const info = inspectDimensions(head);
  if (size <= 0 || size > MAX_IMAGE_BYTES) {
    console.error(`Gate warning: entry.png size ${size} exceeds ${MAX_IMAGE_BYTES} bytes`);
  }
  if (
    !info ||
    info.width <= 0 ||
    info.height <= 0 ||
    info.width > MAX_IMAGE_WIDTH ||
    info.height > MAX_IMAGE_HEIGHT ||
    !hasValidFooter(sourceImage, size, info.format)
  ) {
    console.error(`Gate warning: invalid image metadata or truncated stream for ${sourceImage}`);
  }
}

main();
