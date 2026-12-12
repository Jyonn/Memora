import { randomBytes } from "node:crypto";
import { pathToFileURL } from "node:url";
import { createApp } from "../src/server.js";

export const rehearsalEmails = Object.freeze([
  "family@example.org", "caretaker@example.org", "successor@example.org",
]);

export function createRehearsal({port, sendCode, browserCodes = false}) {
  if (!Number.isInteger(port) || port<1024 || port>65535) throw new Error("Set REHEARSAL_PORT to 1024 through 65535.");
  const origin = "http://127.0.0.1:"+port;
  const latest = new Map();
  const app = createApp({origin, secret:randomBytes(32).toString("hex"), stage:"pilot",
    pilotOrganizers:new Set(rehearsalEmails), development:true, rehearsal:true,
    rehearsalCode:browserCodes ? address=>latest.get(address) : undefined,
    async sendCode(address,value) {
      await sendCode?.(address,value);
      if (browserCodes) latest.set(address,value);
    }});
  return {...app, origin};
}

if (import.meta.url===pathToFileURL(process.argv[1]||".").href) {
  if (process.env.NODE_ENV==="production") throw new Error("Private rehearsal cannot run in production mode.");
  const flags = process.argv.slice(2);
  if (flags.length>1 || (flags.length && flags[0]!=="--browser-codes")) throw new Error("Usage: npm run rehearse -- [--browser-codes]");
  const port = Number(process.env.REHEARSAL_PORT||4187);
  const app = createRehearsal({port,browserCodes:flags.includes("--browser-codes"),sendCode:(email,code)=>console.log("验收验证码："+code+"（"+email+"）")});
  app.server.listen(port,"127.0.0.1",()=>{
    console.log("念归私有验收："+app.origin);
    console.log("允许的合成账号："+rehearsalEmails.join(", "));
  });
  for (const signal of ["SIGINT","SIGTERM"]) process.once(signal,()=>app.server.close(()=>app.close()));
}
