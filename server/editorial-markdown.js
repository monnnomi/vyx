import { safeURL } from "./editorial-store.js";
import { responsiveImage } from "./editorial-images.js";
import { localPath, tr } from "./editorial-language.js";
export const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
function url(value) {
  try {
    return safeURL(value);
  } catch {
    return "";
  }
}

// Only rewrite validated page links. Media and partner redirects are shared.
function articleLink(href) {
  if (href.startsWith("/")) return localPath(href);
  const site = href.match(/^https:\/\/(?:www\.)?joinvyx\.com(?=\/)/);
  return site ? site[0] + localPath(href.slice(site[0].length)) : href;
}

function inline(raw, partnerLink = () => null) {
  const tokens = String(raw).split(
    /(`[^`\n]+`|!\[[^\]\n]*\]\([^\s)]+\)|\[[^\]\n]+\]\([^\s)]+\)|\*\*[^*\n]+\*\*)/g,
  );
  return tokens
    .map((token) => {
      if (token.startsWith("`") && token.endsWith("`"))
        return "<code>" + esc(token.slice(1, -1)) + "</code>";
      if (token.startsWith("**") && token.endsWith("**"))
        return "<strong>" + esc(token.slice(2, -2)) + "</strong>";
      const match = token.match(/^(!?)\[([^\]]*)\]\(([^)]+)\)$/);
      if (match) {
        const special = match[3].startsWith("partner:")
          ? partnerLink(match[3].slice(8))
          : null;
        const href = special?.href || url(match[3]);
        if (!href) return esc(match[2]);
        if (match[1]) return bodyImage(href, match[2]);
        const target = special ? href : articleLink(href);
        return `<a href="${esc(target)}" ${special ? 'rel="sponsored nofollow noopener"' : href.startsWith("https:") ? 'rel="noopener noreferrer"' : ""}>${esc(match[2])}</a>`;
      }
      return esc(token);
    })
    .join("");
}
function highlight(source, language) {
  if (
    !["js", "javascript", "json", "bash", "sh", "python", "py"].includes(
      language,
    )
  )
    return esc(source);
  return source
    .split(
      /("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\b(?:const|let|async|await|function|return|import|from|if|else|true|false|null|def|print|for|in)\b|\b\d+\b)/g,
    )
    .map((token, i) =>
      i % 2 ? `<span class="syntax-token">${esc(token)}</span>` : esc(token),
    )
    .join("");
}
export function markdown(
  source,
  { partner = () => "", partnerLink = () => null, prefix = "section" } = {},
) {
  const renderInline = (value) => inline(value, partnerLink);
  const lines = String(source || "")
      .replace(/\r/g, "")
      .split("\n"),
    out = [],
    toc = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    const code = line.match(/^```([\w-]*)\s*$/);
    if (code) {
      const contents = [];
      while (++i < lines.length && !/^```\s*$/.test(lines[i]))
        contents.push(lines[i]);
      out.push(
        `<div class="code-block"><button type="button" data-copy-code>${tr("Копировать", "Copy code")}</button><pre><code>${highlight(contents.join("\n"), code[1])}</code></pre></div>`,
      );
      continue;
    }
    const heading = line.match(/^(#{1,4})\s+(.+)$/);
    if (heading) {
      const level = Math.max(2, heading[1].length),
        id = prefix + "-" + (toc.length + 1);
      toc.push({ id, title: heading[2], level });
      out.push(`<h${level} id="${id}">${renderInline(heading[2])}</h${level}>`);
      continue;
    }
    const affiliate = line.match(/^\[partner:([a-z0-9-]+)\]$/);
    if (affiliate) {
      out.push(partner(affiliate[1]));
      continue;
    }
    const video = line.match(/^\[video\]\(([^)]+)\)$/);
    if (video) {
      const src = url(video[1]);
      if (src)
        out.push(
          `<video controls playsinline preload="metadata" src="${esc(src)}" aria-label="${tr("Видео к материалу", "Article video")}"></video>`,
        );
      continue;
    }
    if (line.startsWith("> ")) {
      const quote = [];
      while (i < lines.length && lines[i].startsWith("> "))
        quote.push(lines[i++].slice(2));
      i--;
      const warning = quote[0].startsWith("[!WARNING]"),
        note = warning || quote[0].startsWith("[!NOTE]");
      out.push(
        `<${note ? "aside" : "blockquote"} class="${warning ? "callout warning" : "callout"}">${renderInline(quote.join("\n").replace(/^\[!(?:NOTE|WARNING)\]\s*/, ""))}</${note ? "aside" : "blockquote"}>`,
      );
      continue;
    }
    if (/^\s*[-*]\s+/.test(line) || /^\d+\.\s+/.test(line)) {
      const ordered = /^\d+\./.test(line),
        items = [];
      const pattern = ordered ? /^\d+\.\s+/ : /^\s*[-*]\s+/;
      while (i < lines.length && pattern.test(lines[i]))
        items.push(
          "<li>" + renderInline(lines[i++].replace(pattern, "")) + "</li>",
        );
      i--;
      out.push(
        `<${ordered ? "ol" : "ul"}>${items.join("")}</${ordered ? "ol" : "ul"}>`,
      );
      continue;
    }
    if (
      line.includes("|") &&
      i + 1 < lines.length &&
      /^\s*\|?\s*:?-{3}/.test(lines[i + 1])
    ) {
      const cells = (value) =>
        value
          .trim()
          .replace(/^\||\|$/g, "")
          .split("|")
          .slice(0, 12);
      const header = cells(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].includes("|"))
        rows.push(
          "<tr>" +
            cells(lines[i++])
              .map((c) => "<td>" + renderInline(c.trim()) + "</td>")
              .join("") +
            "</tr>",
        );
      i--;
      out.push(
        `<div class="table-scroll" tabindex="0" role="region" aria-label="${tr("Таблица", "Table")}"><table><thead><tr>` +
          header
            .map((c) => "<th>" + renderInline(c.trim()) + "</th>")
            .join("") +
          "</tr></thead><tbody>" +
          rows.join("") +
          "</tbody></table></div>",
      );
      continue;
    }
    out.push("<p>" + renderInline(line) + "</p>");
  }
  return { html: out.join("\n"), toc };
}

// Images inside an article: a smaller WebP copy for editorial uploads, the text column is 760px wide.
function bodyImage(href, alt) {
  const i = responsiveImage(href, "(max-width: 800px) 100vw, 760px");
  return `<img src="${esc(i.src)}"${i.srcset ? ` srcset="${esc(i.srcset)}" sizes="${esc(i.sizes)}"` : ""} alt="${esc(alt)}" loading="lazy" decoding="async">`;
}
