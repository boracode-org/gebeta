/*
 * Optional asset enhancement for Gebeta.
 *
 * Everything is procedural by default (canvas textures + WebAudio synth), so
 * the game is complete and offline as shipped. If a request in
 * assets/requests/ is filled, the file lands in assets/out/ and is listed in
 * assets/out/manifest.json — this module is the only place that looks there.
 * The manifest is the single source of truth for "what exists": we never
 * probe for unlisted paths, so the shipped empty manifest costs one request
 * that always succeeds and produces no 404 noise.
 */

/* The list of fulfilled assets: [{ name, kind, file? }, ...]. Empty by default. */
export async function fetchManifest() {
  try {
    const res = await fetch('assets/out/manifest.json', { cache: 'no-store' });
    if (!res.ok) return [];
    const j = await res.json();
    return Array.isArray(j && j.assets) ? j.assets : [];
  } catch (e) {
    return []; // unreadable manifest → stay fully procedural
  }
}

/* Resolve to the decoded image, or null if it cannot be loaded. */
export function loadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/* Default file name for a manifest entry (entries may override with .file). */
export function assetPath(a) {
  if (a.file) return `assets/out/${a.file}`;
  const ext = (a.kind === 'sfx' || a.kind === 'music') ? 'wav' : 'png';
  return `assets/out/${a.name}.${ext}`;
}

/*
 * Replace a procedural CanvasTexture's image with a provided one. The image
 * is drawn into a canvas of the original size so any aspect ratio in the
 * request is normalised — the board, walls and baskets never distort.
 */
export function swapTextureImage(tex, img) {
  const src = tex && tex.image;
  const w = (src && src.width) || 1024;
  const h = (src && src.height) || 1024;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.getContext('2d').drawImage(img, 0, 0, w, h);
  tex.image = c;
  tex.needsUpdate = true;
}