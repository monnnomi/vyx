import {execFileSync} from "node:child_process";
import {existsSync, readFileSync, renameSync, writeFileSync} from "node:fs";
import {join} from "node:path";
import {parseEnv} from "node:util";

const credential = "/etc/vyx/news-telegram.json";
const botEnvFiles = ["/opt/ai-underground-bot/.env"];
for (const unit of ["ai-underground.service", "ai-underground-bot.service"]) {
  try {
    const value = property => execFileSync("systemctl", ["show", unit, "-p", property, "--value"], {
      encoding: "utf8", stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    const cwd = value("WorkingDirectory");
    if (cwd.startsWith("/") && cwd !== "/") botEnvFiles.unshift(join(cwd, ".env"));
    for (const match of value("EnvironmentFiles").matchAll(/(\/[^\s]+) \(ignore_errors=(?:yes|no)\)/g)) {
      botEnvFiles.unshift(match[1]);
    }
  } catch {
    // The bot may use the standard deployment directory without a registered unit.
  }
}

for (const file of new Set(botEnvFiles)) {
  if (!existsSync(file)) continue;
  const env = parseEnv(readFileSync(file, "utf8"));
  const token = env.TELEGRAM_BOT_TOKEN;
  const chatId = env.MODERATION_CHAT_ID;
  if (!/^\d+:[\w-]+$/.test(token || "") || !/^[1-9]\d*$/.test(chatId || "")) continue;
  if (!env.ADMIN_USER_IDS?.split(",").map(id => id.trim()).includes(chatId)) continue;
  const next = credential + ".next";
  writeFileSync(next, JSON.stringify({token, chatId}), {mode: 0o600, flag: "wx"});
  renameSync(next, credential);
  break;
}
if (!existsSync(credential)) process.exitCode = 1;
