import {existsSync, readFileSync, writeFileSync} from "node:fs";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {DatabaseSync} from "node:sqlite";

const origin = "https://joinvyx.com";

export async function notifyNews({source, state, now, isPublic, send}) {
  state.exec("CREATE TABLE IF NOT EXISTS sent (id TEXT PRIMARY KEY); CREATE TABLE IF NOT EXISTS initialized (id INTEGER PRIMARY KEY)");
  const news = source.prepare(`
    SELECT id, slug, json_extract(data, '$.title') AS title
    FROM records
    WHERE kind = 'news' AND published_at <= ?
      AND status IN ('published', 'scheduled')
    ORDER BY published_at, id
  `).all(now);
  const save = state.prepare("INSERT OR IGNORE INTO sent VALUES (?)");
  if (!state.prepare("SELECT 1 FROM initialized").get()) {
    state.exec("BEGIN IMMEDIATE");
    try {
      for (const article of news) save.run(article.id);
      state.exec("INSERT INTO initialized VALUES (1); COMMIT");
    } catch (error) {
      state.exec("ROLLBACK");
      throw error;
    }
    return 0;
  }

  const seen = state.prepare("SELECT 1 FROM sent WHERE id = ?");
  let delivered = 0;
  for (const article of news) {
    if (seen.get(article.id)) continue;
    const path = "/news/" + encodeURIComponent(article.slug);
    if (!await isPublic(path)) continue;
    await send(`Новая новость на VYX\n\n${article.title}\n${origin}${path}`);
    save.run(article.id);
    if (++delivered === 4) break;
  }
  return delivered;
}

async function main() {
  const {token, chatId} = JSON.parse(readFileSync(join(process.env.CREDENTIALS_DIRECTORY, "telegram.json"), "utf8"));
  const readyPath = join(process.env.STATE_DIRECTORY, "ready");
  async function telegram(method, data) {
    const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: {"content-type": "application/json"},
      body: JSON.stringify({chat_id: chatId, ...data}),
      redirect: "error", signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw Error("Telegram request failed");
    const message = await response.json();
    if (!message.ok) throw Error("Telegram request failed");
    return message.result;
  }
  if (!existsSync(readyPath)) {
    const chat = await telegram("getChat");
    if (chat.type !== "private" || String(chat.id) !== chatId) throw Error("Private notification chat unavailable");
  }
  const source = new DatabaseSync(join(process.env.VYX_EDITORIAL_DIR || "/var/lib/vyx/editorial", "content.sqlite"), {readOnly: true});
  const state = new DatabaseSync(join(process.env.STATE_DIRECTORY, "notifications.sqlite"));
  try {
    const count = await notifyNews({
      source, state, now: new Date().toISOString(),
      async isPublic(path) {
        const response = await fetch("http://127.0.0.1:4173" + path, {
          headers: {host: "joinvyx.com"}, redirect: "manual", signal: AbortSignal.timeout(3000),
        });
        await response.body?.cancel();
        return response.status === 200;
      },
      send: text => telegram("sendMessage", {text, link_preview_options: {is_disabled: true}}),
    });
    writeFileSync(readyPath, "", {mode: 0o600});
    if (count) console.log(`VYX Telegram news notifications sent: ${count}`);
  } finally {
    state.close();
    source.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => {
    console.error("VYX Telegram notifications will retry on the next timer run.");
    process.exitCode = 1;
  });
}
