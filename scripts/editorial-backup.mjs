import { DatabaseSync, backup } from "node:sqlite";
import { mkdir, chmod } from "node:fs/promises";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
const source = resolve(
  process.env.VYX_EDITORIAL_DIR || "/var/lib/vyx/editorial",
);
if (!process.argv[2])
  throw Error("Pass an empty destination directory outside the release.");
const destination = resolve(process.argv[2]);
await mkdir(destination, { mode: 0o700 });
const db = new DatabaseSync(join(source, "content.sqlite"), { readOnly: true });
try {
  await backup(db, join(destination, "content.sqlite"));
} finally {
  db.close();
}
await chmod(join(destination, "content.sqlite"), 0o600);
const result = spawnSync(
  "tar",
  [
    "-czf",
    join(destination, "editorial-media.tar.gz"),
    "-C",
    source,
    "--exclude=content.sqlite",
    "--exclude=content.sqlite-wal",
    "--exclude=content.sqlite-shm",
    // Smaller WebP copies are rebuilt from media/ on demand.
    "--exclude=media-variants",
    ".",
  ],
  { stdio: ["ignore", "ignore", "inherit"], timeout: 300000 },
);
if (result.status !== 0) throw Error("Editorial media backup failed.");
console.log("Editorial content and media backup completed.");
