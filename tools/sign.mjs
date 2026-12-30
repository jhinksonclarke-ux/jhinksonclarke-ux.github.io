// Puts the SHADER JAY signature in the bottom-right corner, at the size and position
// it has on Jordan's own signed pieces. Writes <name>_Signed.png beside the original
// and never touches the original.
//
// Usage:  node tools/sign.mjs <picture in MEDIA> [...more pictures]
// Films are signed by encode-videos.mjs instead, for any clip marked `sign: true`.
import sharp from 'sharp';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const MEDIA = join(dirname(fileURLToPath(import.meta.url)), '..', 'MEDIA');
const LOGO = join(MEDIA, 'My_personal_Brand_Shader Jay.png');
// Measured on The Last Memory, Ascension, Limbo, Temple of Mind and Fractured World,
// as shares of the picture's width: the lettering alone, without its shadow.
const LETTERING = 0.259, RIGHT = 0.049, BOTTOM = 0.051;

let cut;
export async function signature() {
  if (cut) return cut;
  const { data, info } = await sharp(LOGO).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: W, height: H } = info;
  const px = (x, y) => (y * W + x) * 3;
  const art = (x, y) => { const i = px(x, y); return Math.abs(data[i] - 3) + Math.abs(data[i + 1] - 39) + Math.abs(data[i + 2] - 63) > 34; };
  const grey = (x, y) => { const i = px(x, y); return Math.min(data[i], data[i + 1], data[i + 2]) > 135; };
  const box = (test) => { let a = W, b = 0, c = H, d = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (test(x, y)) { if (x < a) a = x; if (x > b) b = x; if (y < c) c = y; if (y > d) d = y; } return { left: a, top: c, right: b, bottom: d }; };
  const letters = box(grey);
  // Grow from the lettering until a clear row or column, which leaves the thin frame out.
  const area = { ...letters };
  const col = (x) => { for (let y = area.top; y <= area.bottom; y++) if (art(x, y)) return true; return false; };
  const row = (y) => { for (let x = area.left; x <= area.right; x++) if (art(x, y)) return true; return false; };
  for (let moved = true; moved;) { moved = false; while (col(area.left - 1)) { area.left--; moved = true; } while (col(area.right + 1)) { area.right++; moved = true; } while (row(area.top - 1)) { area.top--; moved = true; } while (row(area.bottom + 1)) { area.bottom++; moved = true; } }
  const w = area.right - area.left + 1, h = area.bottom - area.top + 1;
  if (w > 3600) throw new Error('the frame was picked up with the lettering');
  const rgba = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = px(area.left + x, area.top + y), o = (y * w + x) * 4; rgba[o] = data[i]; rgba[o + 1] = data[i + 1]; rgba[o + 2] = data[i + 2]; rgba[o + 3] = art(area.left + x, area.top + y) ? 255 : 0; }
  return (cut = { rgba, w, h, lettersW: letters.right - letters.left + 1, padRight: area.right - letters.right, padBottom: area.bottom - letters.bottom });
}

export async function placed(width, height) {
  const s = await signature();
  const k = (width * LETTERING) / s.lettersW;
  const input = await sharp(s.rgba, { raw: { width: s.w, height: s.h, channels: 4 } }).resize(Math.round(s.w * k), Math.round(s.h * k), { kernel: 'lanczos3' }).png().toBuffer();
  return { input, left: Math.round(width * (1 - RIGHT) + s.padRight * k - s.w * k), top: Math.round(height - width * BOTTOM + s.padBottom * k - s.h * k) };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await Promise.all(process.argv.slice(2).map(async (name) => {
    const src = join(MEDIA, name), out = src.replace(/\.\w+$/, '_Signed.png');
    const { width, height } = await sharp(src).metadata();
    await sharp(src).composite([await placed(width, height)]).keepIccProfile().png().toFile(out);
    console.log('signed', out.split(/[\\/]/).pop());
  }));
}
