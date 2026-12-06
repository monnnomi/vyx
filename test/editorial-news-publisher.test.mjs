import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { createEditorialStore } from "../server/editorial-store.js";
import { createEditorialHandler } from "../server/editorial.js";
import { createStandaloneServer } from "../server/standalone.js";
import { fail } from "../server/http.js";

function png() {
  function chunk(type, data) {
    const body = Buffer.concat([Buffer.from(type), data]);
    let crc = ~0;
    for (const byte of body) {
      crc ^= byte;
      for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    const length = Buffer.alloc(4), checksum = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    checksum.writeUInt32BE((~crc) >>> 0);
    return Buffer.concat([length, body, checksum]);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(600);
  header.writeUInt32BE(300, 4);
  header[8] = 8;
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a","hex"),
    chunk("IHDR",header), chunk("IDAT",deflateSync(Buffer.alloc(300*601))),
    chunk("IEND",Buffer.alloc(0)),
  ]);
}

test("VYX machine publisher is off by default, scoped, idempotent and serves cover and news", async t => {
  const directory = await mkdtemp(join(tmpdir(),"vyx-publisher-"));
  const store = createEditorialStore(directory);
  const prev = process.env.VYX_NEWS_PUBLISH_TOKEN;
  delete process.env.VYX_NEWS_PUBLISH_TOKEN;
  const handler = createEditorialHandler({
    directory, store, authenticate: async () => fail(401,"Войдите"),
  });
  const server = createStandaloneServer({ editorial:handler, handlers:{} });
  await new Promise(resolve => server.listen(0,"127.0.0.1",resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    store.close();
    if (prev === undefined) delete process.env.VYX_NEWS_PUBLISH_TOKEN;
    else process.env.VYX_NEWS_PUBLISH_TOKEN = prev;
    await rm(directory,{ recursive:true, force:true });
  });
  const base = "http://127.0.0.1:" + server.address().port;
  const key = "a".repeat(64), bytes = png();
  const record = {
    title:"Тестовая новость VYX", summary:"Пример краткого описания.",
    body:"Текст проверяемой новости.\n\n## Что изменилось\n\nТолько тест.",
    focusQuery:"тест VYX", searchQueries:"пример новости\nтест автопубликации",
    seoTitle:"Тест автопубликации в VYX", seoDescription:"Описание тестовой новости редакции.",
    category:"api", coverAlt:"Графика для тестовой новости", coverPng:bytes.toString("base64"),
    eventKey:"publisher-integration-test", sourceUrl:"https://openai.com/index/autopublisher-integration-test/",
    sourcePublishedAt:new Date().toISOString(),
  };
  const publish = (payload=record, bearer=key, action="autopublish") =>
    fetch(base+"/api/editorial?action="+action, {
      method:"POST", headers:{ "Content-Type":"application/json", Authorization:"Bearer "+bearer },
      body:JSON.stringify(payload),
    });
  assert.equal((await publish()).status,404);
  process.env.VYX_NEWS_PUBLISH_TOKEN = key;
  assert.equal((await publish(record,"b".repeat(64))).status,401);
  assert.equal((await publish(record,key,"save")).status,401);
  assert.equal((await publish({...record,sourceUrl:"https://example.com/false"})).status,400);
  assert.equal((await publish({...record,sourcePublishedAt:"2020-01-01T00:00:00Z"})).status,400);
  assert.equal((await publish({...record,coverPng:"AAAA"})).status,400);
  const first = await publish();
  assert.equal(first.status,201,await first.clone().text());
  const {url} = await first.json();
  assert.equal(url,"/news/publisher-integration-test");
  const second = await publish({...record,sourceUrl:record.sourceUrl+"?utm_source=x"});
  assert.equal(second.status,200);
  assert.deepEqual(await second.json(),{duplicate:true,url});
  const news = store.all().filter(r=>r.kind==="news");
  assert.equal(news.length,1);
  const page = await fetch(base+url);
  assert.equal(page.status,200);
  assert.match(await page.text(),/Тестовая новость VYX/);
  const cover = await fetch(base+news[0].data.cover);
  assert.equal(cover.status,200);
  assert.equal(cover.headers.get("content-type"),"image/png");
  assert.deepEqual(Buffer.from(await cover.arrayBuffer()),bytes);
  for (const feed of ["/news","/sitemap.xml","/feed.xml"])
    assert.match(await (await fetch(base+feed)).text(),/publisher-integration-test/);
});
