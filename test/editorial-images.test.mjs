import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, mkdir, writeFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import sharp from "sharp";
import { createEditorialStore } from "../server/editorial-store.js";
import { createEditorialHandler } from "../server/editorial.js";
import { createStandaloneServer } from "../server/standalone.js";
import { markdown } from "../server/editorial-markdown.js";
import { responsiveImage, parseVariant, imageWidths } from "../server/editorial-images.js";

const id = "0b8f3c2a-1d4e-4f5a-9b6c-7d8e9f0a1b2c";

test("editorial uploads get WebP srcset; external and animated images keep their src", () => {
  const own = responsiveImage(`/editorial-media/${id}.png`, "160px");
  assert.equal(own.src, `/editorial-media/w960/${id}.webp`);
  assert.equal(own.srcset, imageWidths.map((w) => `/editorial-media/w${w}/${id}.webp ${w}w`).join(", "));
  assert.equal(own.sizes, "160px");
  for (const src of [`/editorial-media/${id}.gif`, "https://example.com/a.png", `/editorial-media/${id}.mp4`, ""])
    assert.deepEqual(responsiveImage(src, "1px"), { src });
  assert.deepEqual(parseVariant(`/editorial-media/w640/${id}.webp`), { width: 640, id });
  for (const path of [`/editorial-media/w641/${id}.webp`, `/editorial-media/w640/${id}.png`, `/editorial-media/w640/../${id}.webp`])
    assert.equal(parseVariant(path), null);
  assert.match(markdown(`![Схема](/editorial-media/${id}.jpg)`).html, new RegExp(`srcset="/editorial-media/w160/${id}.webp 160w`));
});

test("a smaller WebP copy is made once from the original, cached for a year and falls back to the original", async (t) => {
  const folder = await mkdtemp(join(tmpdir(), "vyx-images-test-"));
  const store = createEditorialStore(folder);
  t.after(async () => { store.close(); await rm(folder, { recursive: true, force: true }); });
  const png = await sharp({ create: { width: 1672, height: 941, channels: 3, background: "#704aa0" } })
    .composite([{ input: Buffer.from('<svg width="1672" height="941"><circle cx="600" cy="400" r="300" fill="#f0c060"/></svg>') }])
    .png({ compressionLevel: 0 }).toBuffer();
  await mkdir(join(folder, "media"), { recursive: true });
  await writeFile(join(folder, "media", `${id}.png`), png);

  let encodes = 0, broken = false;
  const editorial = createEditorialHandler({
    directory: folder, store,
    authenticate: async () => ({ id: "editor" }),
    imageOptions: { encode: async (file, width) => {
      encodes++;
      if (broken) throw new Error("cannot encode");
      return sharp(file).resize({ width, withoutEnlargement: true }).webp({ quality: 78 }).toBuffer();
    } },
  });
  const server = createStandaloneServer({ editorial, handlers: {} });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = "http://127.0.0.1:" + server.address().port;

  const [first, second] = await Promise.all([fetch(`${base}/editorial-media/w640/${id}.webp`), fetch(`${base}/editorial-media/w640/${id}.webp`)]);
  assert.equal(first.status, 200);
  assert.equal(first.headers.get("content-type"), "image/webp");
  assert.equal(first.headers.get("cache-control"), "public,max-age=31536000,immutable");
  const bytes = Buffer.from(await first.arrayBuffer());
  assert.deepEqual(Buffer.from(await second.arrayBuffer()), bytes);
  const meta = await sharp(bytes).metadata();
  assert.equal(meta.format, "webp");
  assert.equal(meta.width, 640);
  assert.ok(bytes.length * 10 < png.length, `${bytes.length} should be far below ${png.length}`);
  assert.equal(encodes, 1, "two parallel requests share one encode");
  assert.equal((await fetch(`${base}/editorial-media/w640/${id}.webp`)).status, 200);
  assert.equal(encodes, 1, "the stored copy is reused");
  assert.deepEqual(await readdir(join(folder, "media-variants", "w640")), [`${id}.webp`]);

  // The original keeps working and is cached the same way.
  const original = await fetch(`${base}/editorial-media/${id}.png`);
  assert.equal(original.status, 200);
  assert.equal(original.headers.get("cache-control"), "public,max-age=31536000,immutable");
  await original.arrayBuffer();

  // Unknown widths, unknown uploads and path tricks are not served.
  for (const path of [`/editorial-media/w700/${id}.webp`, "/editorial-media/w640/11111111-2222-3333-4444-555555555555.webp", `/editorial-media/w640/..%2Fmedia%2F${id}.png`])
    assert.equal((await fetch(base + path)).status, 404, path);

  // If a copy cannot be made, the reader still gets the original image.
  broken = true;
  const fallback = await fetch(`${base}/editorial-media/w320/${id}.webp`);
  assert.equal(fallback.status, 200);
  assert.equal(fallback.headers.get("content-type"), "image/png");
  assert.equal(Buffer.from(await fallback.arrayBuffer()).length, png.length);
});
