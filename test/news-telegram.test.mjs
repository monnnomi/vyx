import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import test from "node:test";
import {notifyNews} from "../scripts/news-telegram.mjs";

test("sends a new public news item once, including a scheduled publication", async () => {
  const source = new DatabaseSync(":memory:");
  const state = new DatabaseSync(":memory:");
  try {
    source.exec("CREATE TABLE records (id TEXT, slug TEXT, data TEXT, kind TEXT, status TEXT, published_at TEXT)");
    const insert = source.prepare("INSERT INTO records VALUES (?,?,?, 'news',?,?)");
    const early = "2026-12-20T10:00:00.000Z";
    const now = "2026-12-20T10:01:00.000Z";
    const data = JSON.stringify({title: "Новая модель"});
    insert.run("old", "old-news", data, "published", early);
    insert.run("new", "new-model", data, "scheduled", now);
    insert.run("draft", "draft", data, "draft", early);
    insert.run("archived", "archived", data, "archived", early);
    source.exec("INSERT INTO records VALUES ('guide','guide','{}','guide','published','2026-12-20T10:01:00.000Z')");
    const messages = [];
    let publicPage = false;
    let unavailable = true;
    const config = {
      source, state, now: early,
      isPublic: async path => {
        assert.equal(path, "/news/new-model");
        return publicPage;
      },
      send: async text => {
        if (unavailable) throw Error("Telegram timeout");
        messages.push(text);
      },
    };
    assert.equal(await notifyNews(config), 0);
    config.now = now;
    assert.equal(await notifyNews(config), 0);
    publicPage = true;
    await assert.rejects(notifyNews(config), /Telegram timeout/);
    unavailable = false;
    assert.equal(await notifyNews(config), 1);
    source.prepare("UPDATE records SET slug = ? WHERE id = 'new'").run("renamed");
    assert.equal(await notifyNews(config), 0);
    assert.deepEqual(messages, ["Новая новость на VYX\n\nНовая модель\nhttps://joinvyx.com/news/new-model"]);
  } finally {
    source.close();
    state.close();
  }
});
