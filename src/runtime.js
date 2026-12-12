import { lstatSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { releaseConfig } from "./release.js";
import { emailField, InputError } from "./security.js";
import { friendenEndpoints, validFriendenClientId } from "./frienden.js";

const loopback = new Set(["127.0.0.1","::1","localhost"]);

export function privateDatabaseFile(path) {
  try {
    const info = lstatSync(path);
    if (!info.isFile()) throw new Error("DATABASE_PATH must be a regular file, not a link.");
    if ((info.mode & 0o077)!==0) throw new Error("Database permissions must not allow group or other access.");
    if (process.getuid && info.uid!==process.getuid()) throw new Error("The database must belong to the service user.");
    return true;
  } catch (error) {
    if (error.code==="ENOENT") return false;
    throw error;
  }
}

function mailAddress(value,label) {
  if (typeof value!=="string" || /[\r\n]/.test(value)) throw new Error(label+" must be a valid email address.");
  try { return emailField(new URLSearchParams({email:value})); }
  catch (err) {
    if (err instanceof InputError) throw new Error(label+" must be a valid email address.");
    throw err;
  }
}

export function runtimeConfig(env) {
  const production = env.NODE_ENV==="production";
  const rawPort = env.PORT || "4173";
  const port = Number(rawPort);
  if (!/^\d{1,5}$/.test(rawPort) || !(port>0 && port<=65535)) throw new Error("PORT must be between 1 and 65535.");
  const host = env.HOST || "127.0.0.1";
  if (!loopback.has(host)) throw new Error("HOST must be loopback. Expose production only through its HTTPS reverse proxy.");
  const origin = env.APP_ORIGIN || "http://localhost:"+port;
  let canonical;
  try { canonical = new URL(origin); }
  catch { throw new Error("APP_ORIGIN must be a canonical origin."); }
  if (canonical.origin!==origin || !["https:","http:"].includes(canonical.protocol)) throw new Error("APP_ORIGIN must be a canonical origin with no path.");
  const webOrigin = env.WEB_ORIGIN || "";
  if (webOrigin) {
    let web;
    try { web = new URL(webOrigin); } catch { throw new Error("WEB_ORIGIN must be one canonical origin."); }
    if (web.origin!==webOrigin || webOrigin===origin ||
        (web.protocol!=="https:" && (production || web.protocol!=="http:" || !loopback.has(web.hostname)))) {
      throw new Error("WEB_ORIGIN must be one separate canonical HTTPS origin in production.");
    }
    if (production && (origin!=="https://api.memora.jyonn.space" || webOrigin!=="https://memora.jyonn.space")) {
      throw new Error("Use the dedicated Memora web and API domains together in production.");
    }
  }
  if (env.WEB_INVITE_READING && !["0","1"].includes(env.WEB_INVITE_READING)) throw new Error("WEB_INVITE_READING must be 0 or 1.");
  const webInviteReading = env.WEB_INVITE_READING==="1";
  if (webInviteReading && !webOrigin) throw new Error("WEB_INVITE_READING requires WEB_ORIGIN.");
  const release = releaseConfig(env,canonical);
  const friendenId = env.FRIENDEN_CLIENT_ID;
  if (friendenId && !validFriendenClientId(friendenId)) throw new Error("Invalid FRIENDEN_CLIENT_ID.");
  const frienden = friendenId ? {...friendenEndpoints,clientId:friendenId} : undefined;
  if (env.FRIENDEN_ONLY && !["0","1"].includes(env.FRIENDEN_ONLY)) throw new Error("FRIENDEN_ONLY must be 0 or 1.");
  const friendenOnly = env.FRIENDEN_ONLY==="1";
  if (friendenOnly && !frienden) throw new Error("FRIENDEN_ONLY requires FRIENDEN_CLIENT_ID.");
  if (env.TRUST_PROXY && !["0","1"].includes(env.TRUST_PROXY)) throw new Error("TRUST_PROXY must be 0 or 1.");
  let support = env.SUPPORT_EMAIL || "";
  let policy;
  if (production) {
    if (!isAbsolute(env.DATABASE_PATH)) throw new Error("Production DATABASE_PATH must be absolute.");
    if ((env.APP_SECRET||"").length<32 || /^replace[-_ ]/i.test(env.APP_SECRET)) throw new Error("Set a randomly generated APP_SECRET of at least 32 characters.");
    if (!friendenOnly) {
      if (!env.MAIL_API_KEY || /\s/.test(env.MAIL_API_KEY)) throw new Error("Set MAIL_API_KEY to the mail provider key.");
      const from = env.MAIL_FROM || "";
      const wrapped = from.match(/^[^<>\r\n]+<([^<>\r\n]+)>$/);
      mailAddress(wrapped?.[1] || from,"MAIL_FROM");
    }
    support = mailAddress(support,"SUPPORT_EMAIL");
    const operator = (env.SERVICE_OPERATOR || "").trim();
    if (!operator || operator.length>100 || /[\p{Cc}\p{Cf}<>]/u.test(env.SERVICE_OPERATOR) || /^(?:(?:replace|example|placeholder|todo)\b|待填写|待定)/i.test(operator)) {
      throw new Error("Set SERVICE_OPERATOR to the public name of the actual service operator.");
    }
    const retention = env.BACKUP_MAX_RETENTION_DAYS || "";
    if (env.BACKUP_MODE==="none") {
      if (retention || env.BACKUP_RECIPIENT) throw new Error("BACKUP_MODE=none conflicts with a retention period or backup recipient.");
    } else {
      if (env.BACKUP_MODE) throw new Error("Unknown BACKUP_MODE.");
      if (!/^[1-9]\d{0,2}$/.test(retention) || Number(retention)>365) throw new Error("Set BACKUP_MAX_RETENTION_DAYS to the verified maximum across all backup copies (1–365 days).");
    }
    policy = {operator,backupDays:Number(retention)};
  }
  return {production,port,host,origin,webOrigin,webInviteReading,release,frienden,friendenOnly,support,policy,
    dbPath:resolve(env.DATABASE_PATH || "data/memora.sqlite"),trustProxy:production && env.TRUST_PROXY==="1"};
}
