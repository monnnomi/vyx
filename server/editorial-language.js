import { AsyncLocalStorage } from "node:async_hooks";

const language = new AsyncLocalStorage();
const routes = /^\/(?:news|reviews|guides|tools|categories|api-access|forum|search|privacy|terms|about|disclosure|feed\.xml|llms\.txt)(?:[/?#]|$)/;
export function isReaderPath(path) {
  return typeof path === "string" && (routes.test(path) || /^\/(?:[?#]|$)/.test(path));
}
export function withLanguage(locale, fn, options = {}) {
  return language.run({ ...options, locale }, fn);
}
export const isEnglish = () => language.getStore()?.locale === "en";
export const tr = (ru, en) => isEnglish() ? en : ru;
export const languageLinks = () => language.getStore()?.links ?? null;
export function localPath(path) {
  if (!isEnglish() || !isReaderPath(path)) return path;
  const pathname = path.split(/[?#]/, 1)[0].replace(/\/+$/, "");
  const available = language.getStore().available;
  if (available && /^\/(?:news|reviews|guides|tools|categories)\//.test(pathname) && !available.has(pathname)) return path;
  return "/en" + path;
}
