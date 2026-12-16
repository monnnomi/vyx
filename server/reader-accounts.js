import { argon2, randomBytes, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { cookie, fail, hash, setCookie, token } from "./http.js";

const derive = promisify(argon2);
const accountCookie = "__Host-vyx-reader";
const guestCookie = "__Host-vyx-guest";
const lifetime = 30 * 86400;
const dummySalt = randomBytes(16);
let computing = 0;

// Bound simultaneous memory use on the shared web server. The parameters for v1
// are fixed so later versions can upgrade an account when its owner signs in.
async function digest(password, salt) {
  if (computing >= 3) fail(503, "Сейчас много входов. Повторите через минуту.");
  computing++;
  try {
    return await derive("argon2id", {
      message: Buffer.from(password), nonce: salt, parallelism: 1,
      tagLength: 32, memory: 24576, passes: 2,
    });
  } finally { computing--; }
}

function validCredentials(body) {
  const login = typeof body.login === "string" ? body.login.normalize("NFC").trim() : "";
  if (!/^(?:[а-яё][а-яё0-9_-]{2,23}|[a-z][a-z0-9_-]{2,23})$/i.test(login))
    fail(400, "Логин от 3 до 24 знаков. Начните с буквы, используйте один алфавит, цифры, дефис или подчёркивание.");
  const key = login.toLowerCase();
  if (/^(гость|guest|админ|admin|moderator|модератор|редактор|редакц|support|поддержка|vyx|joinvyx|викс)/.test(key.replace(/[-_0-9]/g, "")))
    fail(400, "Этот логин зарезервирован. Выберите другой.");
  const { password } = body;
  if (typeof password !== "string" || password.length < 10 || password.length > 128 ||
      !password.trim() || /[\u0000-\u001f]/.test(password))
    fail(400, "Введите пароль длиной от 10 до 128 символов.");
  return { login, key, password };
}

function sessionHash(req, name) {
  const secret = cookie(req, name);
  return /^[\w-]{43}$/.test(secret) ? hash(secret) : "";
}

export function createReaderAccounts(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS reader_accounts(
      id INTEGER PRIMARY KEY, login TEXT NOT NULL, login_key TEXT UNIQUE NOT NULL,
      salt BLOB NOT NULL, digest_v1 BLOB NOT NULL, created INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS reader_sessions(
      key TEXT PRIMARY KEY, account INTEGER REFERENCES reader_accounts(id) ON DELETE CASCADE,
      expires INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS reader_expiry ON reader_sessions(expires);
    CREATE INDEX IF NOT EXISTS reader_login_sessions ON reader_sessions(account,expires);
  `);
  const member = db.prepare(`SELECT a.id,a.login FROM reader_sessions s
    JOIN reader_accounts a ON a.id=s.account WHERE s.key=? AND s.expires>?`);
  const guest = db.prepare("SELECT key FROM reader_sessions WHERE key=? AND account IS NULL AND expires>?");
  function identify(req) {
    const row = member.get(sessionHash(req, accountCookie), Date.now());
    if (row) return { user: { login: row.login }, owner: "u:" + row.id };
    const g = guest.get(sessionHash(req, guestCookie), Date.now());
    return { user: null, owner: g ? "g:" + g.key : null };
  }
  function forget(req) {
    db.prepare("DELETE FROM reader_sessions WHERE key=? AND account IS NOT NULL").run(sessionHash(req, accountCookie));
  }
  function issue(res, account) {
    const secret = token(), key = hash(secret), now = Date.now();
    db.prepare("DELETE FROM reader_sessions WHERE expires<=?").run(now);
    db.prepare("INSERT INTO reader_sessions VALUES(?,?,?)").run(key, account, now + lifetime * 1000);
    setCookie(res, account ? accountCookie : guestCookie, secret, lifetime);
    return key;
  }
  // Only an explicit comment, report or like can start a guest session.
  function writer(req, res, identity) {
    if (identity.user) return identity.owner;
    if (!identity.owner) return "g:" + issue(res, null);
    db.prepare("UPDATE reader_sessions SET expires=? WHERE key=? AND account IS NULL")
      .run(Date.now() + lifetime * 1000, sessionHash(req, guestCookie));
    setCookie(res, guestCookie, cookie(req, guestCookie), lifetime);
    return identity.owner;
  }
  async function authenticate(req, res, body, throttle) {
    if (body.action === "logout") {
      if ("asLogin" in body && body.asLogin !== (identify(req).user?.login ?? null))
        fail(409, "Аккаунт изменился. Закройте окно и проверьте имя.");
      forget(req);
      setCookie(res, accountCookie, "", 0);
      return { user: null };
    }
    const register = body.action === "register";
    throttle(req, register ? "reader-register" : "reader-login", register ? 5 : 10, 900);
    const { login, key, password } = validCredentials(body);
    const existing = db.prepare("SELECT * FROM reader_accounts WHERE login_key=?").get(key);
    const salt = register ? randomBytes(16) : existing?.salt || dummySalt;
    const proof = await digest(password, salt);
    if (!register && (!existing || !timingSafeEqual(existing.digest_v1, proof)))
      fail(401, "Неверный логин или пароль.");
    db.exec("BEGIN IMMEDIATE");
    try {
      const account = register ? db.prepare(`INSERT INTO reader_accounts(login,login_key,salt,digest_v1,created)
        VALUES(?,?,?,?,?) ON CONFLICT(login_key) DO NOTHING RETURNING id, login`)
        .get(login, key, salt, proof, Date.now()) : existing;
      if (!account) fail(409, "Логин уже занят. Выберите другой или войдите.");
      forget(req);
      issue(res, account.id);
      db.exec("COMMIT");
      return { user: { login: account.login } };
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  return { identify, writer, authenticate };
}
