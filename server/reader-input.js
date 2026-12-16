import { fail, sameOrigin } from "./http.js";

export function readerText(value, { min = 1, max = 2000, error, source = "комментария" } = {}) {
  const text = typeof value === "string" ? value.trim().normalize("NFC").replace(/\r\n?/g, "\n") : "";
  if (text.length < min || text.length > max || !/[\p{L}\p{N}\p{P}\p{S}]/u.test(text) ||
      /[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(text))
    fail(400, error || "Напишите комментарий длиной до 2 000 символов.");
  // Programming discussions often mention frameworks whose names look like domains.
  const clean = text.normalize("NFKC").replace(/\p{Cf}/gu, "")
    .replace(/(?<![\p{L}\p{N}_.@/])(?:ASP|ML|VB)\.NET(?=$|[\s!?,;»)\]]|\.(?:\s|$))/giu, "");
  if (/(?:https?|ftp):|www\.|(?:^|[^\p{L}\p{N}_])[\p{L}\p{N}-]{1,63}\.(?:com|ru|рф|me|net|org|io|app|dev|pro|xyz|shop|online|ai|link|co|site|click|top)(?![\p{L}\p{N}_])/iu.test(clean))
    fail(400, "Уберите ссылки из " + source + ".");
  return text;
}

export async function readerAction(req, throttle, input, bucket, limit) {
  sameOrigin(req);
  if (req.headers["sec-fetch-site"] && req.headers["sec-fetch-site"] !== "same-origin")
    fail(403, "Отправьте запрос с сайта VYX.");
  throttle(req, bucket, 45);
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"] || "")) fail(415, "Ожидается JSON.");
  const body = await input(req, limit);
  if (!body || typeof body !== "object" || Array.isArray(body)) fail(400, "Проверьте запрос.");
  return body;
}
