// Smaller WebP copies of editorial images.
//
// Editors upload full-size PNG/JPEG covers (often 1.5–2 MB). Pages now ask for
// /editorial-media/w<width>/<uuid>.webp; the first request makes that copy from
// the original upload and stores it next to the media folder, later requests
// stream the stored file. Only a fixed set of widths exists, so the number of
// copies per upload is bounded. GIFs (may be animated) and videos keep their
// original file. If a copy cannot be made, the original is served instead.
import { mkdir, rename, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

export const imageWidths = Object.freeze([160, 320, 640, 960, 1600]);
const sources = ["png", "jpg", "webp", "avif"];
const ownMedia = /^\/editorial-media\/([a-f0-9-]{36})\.(png|jpg|webp|avif)$/;
const variantPath = /^\/editorial-media\/w(\d+)\/([a-f0-9-]{36})\.webp$/;

// Attributes for an <img> that points at an editorial upload. External and
// animated images keep their plain src. `sizes` follows the CSS layout slot.
export function responsiveImage(src, sizes) {
  const match = ownMedia.exec(String(src || ""));
  if (!match) return { src };
  const [, id] = match,
    at = (w) => `/editorial-media/w${w}/${id}.webp`;
  return {
    src: at(960),
    srcset: imageWidths.map((w) => `${at(w)} ${w}w`).join(", "),
    sizes,
  };
}

// Parses /editorial-media/w640/<uuid>.webp. null for any other path.
export function parseVariant(path) {
  const match = variantPath.exec(path);
  if (!match || !imageWidths.includes(Number(match[1]))) return null;
  return { width: Number(match[1]), id: match[2] };
}

let sharpModule;
async function loadSharp() {
  sharpModule ??= import("sharp").then((m) => m.default);
  return sharpModule;
}

export function createImageVariants(root, { encode } = {}) {
  const media = join(root, "media"),
    variants = join(root, "media-variants"),
    running = new Map();
  encode ??= async (file, width) =>
    (await loadSharp())(file, { limitInputPixels: 80_000_000 })
      .rotate()
      .resize({ width, withoutEnlargement: true })
      .webp({ quality: 78, effort: 4 })
      .toBuffer();

  async function original(id) {
    for (const ext of sources) {
      const file = join(media, `${id}.${ext}`);
      if (await stat(file).then((s) => s.isFile(), () => false))
        return { file, ext };
    }
    return null;
  }

  // Returns {file, type} to stream, or null when the upload does not exist.
  async function resolve({ width, id }) {
    const target = join(variants, `w${width}`, `${id}.webp`);
    if (await stat(target).then((s) => s.isFile(), () => false))
      return { file: target, type: "image/webp" };
    const source = await original(id);
    if (!source) return null;
    const key = `${width}/${id}`;
    if (!running.has(key))
      running.set(
        key,
        (async () => {
          const bytes = await encode(source.file, width);
          await mkdir(join(variants, `w${width}`), { recursive: true, mode: 0o700 });
          const temp = `${target}.${randomUUID()}.tmp`;
          await writeFile(temp, bytes, { mode: 0o600 });
          await rename(temp, target);
        })().finally(() => running.delete(key)),
      );
    try {
      await running.get(key);
      return { file: target, type: "image/webp" };
    } catch {
      const types = { png: "image/png", jpg: "image/jpeg", webp: "image/webp", avif: "image/avif" };
      return { file: source.file, type: types[source.ext] };
    }
  }
  return { resolve };
}
