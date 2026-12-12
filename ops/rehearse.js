import { randomBytes, timingSafeEqual } from "node:crypto";
import { isIPv4 } from "node:net";
import { networkInterfaces } from "node:os";
import { pathToFileURL } from "node:url";
import { createApp } from "../src/server.js";
import { readBody } from "../src/security.js";

export const rehearsalEmails = Object.freeze([
  "family@example.org", "caretaker@example.org", "successor@example.org",
]);

export function privateLan(host) {
  if (!isIPv4(host)) return false;
  const [a,b] = host.split(".").map(Number);
  return a===10 || (a===172 && b>=16 && b<=31) || (a===192 && b===168);
}

function gate(app,origin,pass) {
  const listener = app.server.listeners("request")[0];
  const host = new URL(origin).host;
  const cookie = "memora_rehearsal_access";
  const browserKey = randomBytes(24).toString("hex");
  const valid = (value,expected) => typeof value==="string" && value.length===expected.length &&
    /^[a-f0-9]+$/.test(value) && timingSafeEqual(Buffer.from(value),Buffer.from(expected));
  app.server.removeListener("request",listener);
  app.server.on("request",async(req,res)=>{
    if (req.headers.host!==host) { res.writeHead(421,{"Cache-Control":"no-store"}); return res.end(); }
    if ((req.headers.cookie||"").split(/;\s*/).some(part=>part.startsWith(cookie+"=") && valid(part.slice(cookie.length+1),browserKey))) {
      return listener(req,res);
    }
    const headers = {"Cache-Control":"no-store","X-Robots-Tag":"noindex, nofollow","Referrer-Policy":"no-referrer",
      "Content-Security-Policy":"default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'","Content-Type":"text/html; charset=utf-8"};
    const path = req.url || "/";
    const destination = value => /^\/i\/[A-Za-z\d_-]{32}$/.test(value) ? value : "/";
    let next = destination(path);
    let failed = false;
    if (req.method==="POST" && path==="/rehearsal-entry") {
      if (req.headers.origin!==origin) { res.writeHead(403,headers); return res.end(); }
      try {
        const form = new URLSearchParams((await readBody(req,1024)).toString("utf8"));
        next = destination(form.get("next")||"");
        if (valid(form.get("pass"),pass)) {
          res.writeHead(303,{...headers,Location:next,
            "Set-Cookie":cookie+"="+browserKey+"; Path=/; HttpOnly; SameSite=Strict; Max-Age=3600"});
          return res.end();
        }
      } catch { /* Keep the entry page generic. */ }
      failed = true;
    } else if (req.method!=="GET" && req.method!=="HEAD") { res.writeHead(403,headers); return res.end(); }
    res.writeHead(failed?403:401,headers);
    res.end('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>念归 · 私有验收</title><main><h1>念归 · 私有验收</h1><p>此处只使用虚构资料。请向验收主持人索取临时入场码。</p>'+(failed?'<p role="alert">入场码未通过，请重新输入。</p>':'')+'<form method="post" action="/rehearsal-entry"><input type="hidden" name="next" value="'+next+'"><p><label>临时入场码 <input name="pass" required maxlength="32" autocomplete="off" autocapitalize="none" spellcheck="false"></label></p><button type="submit">进入验收</button></form></main></html>');
  });
}

export function createRehearsal({port, sendCode, browserCodes = false, host = "127.0.0.1"}) {
  if (!Number.isInteger(port) || port<1024 || port>65535) throw new Error("Set REHEARSAL_PORT to 1024 through 65535.");
  const lan = host!=="127.0.0.1";
  if (lan && !privateLan(host)) throw new Error("The rehearsal requires a private IPv4 interface.");
  const origin = "http://"+host+":"+port;
  const latest = new Map();
  const app = createApp({origin, secret:randomBytes(32).toString("hex"), stage:"pilot",
    pilotOrganizers:new Set(rehearsalEmails), development:true, rehearsal:true,
    rehearsalCode:browserCodes && !lan ? address=>latest.get(address) : undefined,
    async sendCode(address,value) {
      await sendCode?.(address,value);
      if (browserCodes) latest.set(address,value);
    }});
  const pass = lan ? randomBytes(16).toString("hex") : undefined;
  if (lan) gate(app,origin,pass);
  return {...app, origin, pass};
}

if (import.meta.url===pathToFileURL(process.argv[1]||".").href) {
  if (process.env.NODE_ENV==="production") throw new Error("Private rehearsal cannot run in production mode.");
  const flags = process.argv.slice(2);
  if (flags.length>1 || (flags.length && !["--browser-codes","--lan"].includes(flags[0]))) throw new Error("Usage: npm run rehearse -- [--browser-codes | --lan]");
  const port = Number(process.env.REHEARSAL_PORT||4187);
  const lan = flags.includes("--lan");
  const host = lan ? process.env.REHEARSAL_LAN_HOST : "127.0.0.1";
  if (lan && (!privateLan(host) || !Object.values(networkInterfaces()).flat().some(entry=>entry.address===host && !entry.internal))) {
    throw new Error("Set REHEARSAL_LAN_HOST to your local private IPv4 address. Use a trusted network only.");
  }
  const app = createRehearsal({port,host,browserCodes:flags.includes("--browser-codes"),sendCode:(email,code)=>console.log("验收验证码："+code+"（"+email+"）")});
  app.server.listen(port,host,()=>{
    console.log("念归私有验收："+app.origin);
    console.log("允许的合成账号："+rehearsalEmails.join(", "));
    if (lan) console.log("仅限可信同网设备，一小时后停止。临时入场码："+app.pass);
  });
  const stop = ()=>{app.server.close(()=>app.close());app.server.closeAllConnections();};
  if (lan) setTimeout(stop,3600000).unref();
  for (const signal of ["SIGINT","SIGTERM"]) process.once(signal,stop);
}
