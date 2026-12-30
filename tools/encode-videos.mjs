// Transcodes the original renders in MEDIA/ into web-ready video.
//
// For every clip it writes:
//   assets/video/<slug>.mp4          full piece for the project viewer (with audio)
//   assets/video/<slug>-preview.mp4  small muted loop for the helix card
//   .work/posters/<slug>.png         poster frame, turned into AVIF/WebP by optimize-images.mjs
//
// Usage:  node tools/encode-videos.mjs
// Needs ffmpeg on PATH, or FFMPEG=C:\path\to\ffmpeg.exe in the environment.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { placed } from './sign.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const MEDIA = join(root, 'MEDIA');
const OUT = join(root, 'assets', 'video');
const POSTERS = join(root, '.work', 'posters');
const FFMPEG = process.env.FFMPEG || 'ffmpeg';

// size: square output edge; width: 16:9 output width.
// preview.crossfade blends the excerpt's tail into its head so a cut from the
// middle of a long piece still loops without a visible jump.
// sign: true puts the SHADER JAY signature in the corner, for a film that arrives without it.
const clips = [
  {
    src: 'Hard_Surface_Modeling_ioi_award_design_yr_1_Turntable_2023.mp4', slug: 'ioi-award-1', size: 1080, fps: 30, crf: 23,
    preview: { start: 0, duration: 3.3 }, poster: 1,
  },
  {
    src: 'Hard_Surface_Modeling_ioi_award_design_yr_5_Turntable_2023.mp4', slug: 'ioi-award-5', size: 1080, fps: 30, crf: 23,
    preview: { start: 0, duration: 3.3 }, poster: 1,
  },
  {
    src: 'Hard_Surface_Modeling_ioi_award_design_10_Turntable_2023.mp4', slug: 'ioi-award-10', size: 1080, fps: 30, crf: 23,
    preview: { start: 0, duration: 3.3 }, poster: 1,
  },
  {
    src: 'Hard_Surface_Modeling_ioi_award_design_yr_15_Turntable_2023.mp4', slug: 'ioi-award-15', size: 1080, fps: 30, crf: 23,
    preview: { start: 0, duration: 3.3 }, poster: 1,
  },
  {
    src: 'Hard_Surface_Modeling_ioi_award_design_20_Turntable_2023.mp4', slug: 'ioi-award-20', size: 1080, fps: 30, crf: 23,
    preview: { start: 0, duration: 3.3 }, poster: 1,
  },
  {
    src: 'Hard_Surface_Modeling_MK1_Promotional_Medalion_WB_2023.mp4', slug: 'mk1-medallion', size: 1080, fps: 30, crf: 23,
    preview: { start: 0, duration: 3.3 }, poster: 1.5,
  },
  {
    src: 'Terra_Lime_No_Fluid_Video_Slogan.mp4', slug: 'terra-animation', size: 1080, fps: 24, crf: 23,
    // This advert and the three after it are seamless loops, so the card plays the whole piece.
    preview: { start: 0, duration: 10 }, poster: 6.12,
  },
  {
    src: 'ZeiZee_Video_Slogan_v002.mp4', slug: 'zest-zing-animation', size: 1080, fps: 24, crf: 23,
    preview: { start: 0, duration: 12 }, poster: 0,
  },
  {
    src: 'Aurevia_Face_Cream_Advert_With_Slogan.mp4', slug: 'aurevia-animation', size: 1080, fps: 30, crf: 23,
    preview: { start: 0, duration: 12 }, poster: 6.5,
  },
  {
    src: 'Silk_Lotus_Face_Serum_Video_Slogan.mp4', slug: 'silk-lotus-animation', size: 1080, fps: 24, crf: 23,
    preview: { start: 0, duration: 12 }, poster: 0,
  },
  {
    src: 'Haute_Blink_Video_Animation.mp4', slug: 'haute-blink-animation', size: 1080, fps: 24, crf: 23,
    // Unlike the four adverts above, this one is a four-shot film rather than a loop: it
    // opens dark, cuts to the splash, then the dressed set, then the opened box. Its first
    // and last frames share almost nothing, so the card takes a crossfaded excerpt from
    // inside the splash shot (3.50s to 7.50s) rather than the whole piece.
    preview: { start: 3.7, duration: 3.3, crossfade: 0.4 }, poster: 5,
  },
  {
    src: 'Sozen_Garrison_Without_Slogan.mp4', slug: 'sozen-garrison-animation', size: 1080, fps: 24, crf: 23,
    // Loops like the first four adverts: the bottle glides in at the start and out at the
    // end, so the last frame runs straight into the first.
    preview: { start: 0, duration: 10 }, poster: 8.8,
  },
  {
    src: 'GBA_SP_Turntable_1920.mp4', slug: 'game-boy-advance-sp-turntable', size: 1080, fps: 30, crf: 23, sign: true,
    // One full turn that runs straight back into its first frame, so the card plays it whole.
    preview: { start: 0, duration: 12 }, poster: 0,
  },
  {
    src: 'GBA_SP_Animation_1920_Fish_Game.mp4', slug: 'game-boy-advance-sp-animation', size: 1080, fps: 30, crf: 23, sign: true,
    // An eleven-shot film that ends with the console playing, nothing like its dark opening,
    // so its excerpt is crossfaded, from the last shot. The card plays the turntable instead.
    preview: { start: 20.1, duration: 3.3, crossfade: 0.4 }, poster: 21,
  },
  {
    src: 'Hard_Surface_Modeling_VFB_Stuttgart_Champions_League_Roblox_UGC_Clothing_2024.mp4', slug: 'vfb-stuttgart-roblox-ugc', size: 1080, fps: 30, crf: 23,
    preview: { start: 0, duration: 3.3 }, poster: 0.3,
  },
  {
    src: 'environments_art_Vigil_animation_2026.mp4', slug: 'vigil-02', size: 1080, fps: 24, crf: 28,
    // Rain and spray cost far more bits than the turntables do: at the usual crf 23 this
    // one clip weighed 11 MB. The rain texture hides the loss, so 28 holds up on a dark
    // gradient pushed hard in review and more than halves the file.
    // The excerpt runs from the calm before the lightning through the surge that follows it.
    preview: { start: 4.4, duration: 3.3, crossfade: 0.4 }, poster: 5.2,
  },
  {
    src: 'Antibody_Animation_1920x1080.mp4', slug: 'antibody', width: 1920, fps: 25, crf: 26,
    // The one widescreen film, so it is published wider than the square ones. At 26 it
    // matches the original side by side and weighs about 6 MB; the usual 23 goes past 8.
    // The excerpt is the antibody's second arm locking onto its spike.
    preview: { start: 8.5, duration: 3.3, crossfade: 0.4 }, poster: 12,
  },
];

const H264 = ['-c:v', 'libx264', '-preset', 'slow', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-movflags', '+faststart'];

function scaleFilter(clip, preview) {
  if (clip.size) {
    const edge = preview ? 540 : clip.size;
    return `scale=${edge}:${edge}:flags=lanczos`;
  }
  const w = preview ? 640 : clip.width;
  return `scale=${w}:-2:flags=lanczos`;
}

// The extra ffmpeg input and the closing filter that sign a clip, or neither.
async function signing(clip, preview) {
  if (!clip.sign) return { input: [], filter: 'null' };
  if (!clip.size) throw new Error(`${clip.slug}: only square films can be signed`);
  const edge = preview ? 540 : clip.size;
  const { input, left, top } = await placed(edge, edge);
  const file = join(root, '.work', `signature-${edge}.png`);
  writeFileSync(file, input);
  return { input: ['-i', file], filter: `null[plain];[plain][1:v]overlay=${left}:${top}` };
}

function ffmpeg(args) {
  const run = spawnSync(FFMPEG, ['-hide_banner', '-v', 'error', '-y', ...args], { stdio: 'inherit' });
  if (run.status !== 0) throw new Error(`ffmpeg failed (${run.status}): ${args.join(' ')}`);
}

function mb(file) {
  return (statSync(file).size / 1024 / 1024).toFixed(2) + ' MB';
}

mkdirSync(OUT, { recursive: true });
mkdirSync(POSTERS, { recursive: true });

const isFresh = (out, src) => existsSync(out) && statSync(out).mtimeMs >= statSync(src).mtimeMs;

for (const clip of clips) {
  const input = join(MEDIA, clip.src);
  const full = join(OUT, `${clip.slug}.mp4`);
  const preview = join(OUT, `${clip.slug}-preview.mp4`);
  const poster = join(POSTERS, `${clip.slug}.png`);

  if ([full, preview, poster].every((out) => isFresh(out, input))) {
    console.log(`${clip.slug}: unchanged`);
    continue;
  }

  const signed = await signing(clip, false);
  const signedPreview = await signing(clip, true);

  ffmpeg([
    '-i', input, ...signed.input,
    '-filter_complex', `[0:v:0]${scaleFilter(clip, false)},fps=${clip.fps},${signed.filter}[v]`,
    '-map', '[v]', '-map', '0:a:0?',
    ...H264, '-crf', String(clip.crf),
    '-c:a', 'aac', '-b:a', '128k', full,
  ]);

  const { start, duration, crossfade } = clip.preview;
  const scale = `${scaleFilter(clip, true)},fps=${clip.fps}`;
  const filter = crossfade
    ? `[0:v]trim=start=${start}:duration=${duration + crossfade},setpts=PTS-STARTPTS,${scale},split[a][b];` +
      `[a]trim=start=${crossfade},setpts=PTS-STARTPTS[body];` +
      `[b]trim=duration=${crossfade},setpts=PTS-STARTPTS[head];` +
      `[body][head]xfade=transition=fade:duration=${crossfade}:offset=${duration - crossfade},${signedPreview.filter}[v]`
    : `[0:v]trim=start=${start}:duration=${duration},setpts=PTS-STARTPTS,${scale},${signedPreview.filter}[v]`;
  ffmpeg(['-i', input, ...signedPreview.input, '-filter_complex', filter, '-map', '[v]', '-an', ...H264, '-crf', '30', preview]);

  ffmpeg(['-ss', String(clip.poster), '-i', input, ...signed.input, '-filter_complex', `[0:v:0]${scaleFilter(clip, false)},${signed.filter}[v]`, '-map', '[v]', '-frames:v', '1', poster]);

  console.log(`${clip.slug}: full ${mb(full)}, preview ${mb(preview)}`);
}
