import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { DeliveryError, makeMailer } from "../src/mail.js";

const sampleId = "37e4414c-5e25-4dbc-a071-43552a4bd53b";
const from = "Memora <sender@example.org>";

test("mail delivery requires a provider receipt and never follows redirects",async()=>{
  const keys = [];
  const mailer = makeMailer({key:"mock-key",from,async request(url,options) {
    assert.equal(url,"https://api.resend.com/emails");
    assert.equal(options.redirect,"error");
    assert.equal(options.method,"POST");
    assert.equal(options.headers.Authorization,"Bearer mock-key");
    assert.deepEqual(JSON.parse(options.body),{from,to:["test@example.org"],subject:"Subject",text:"Message"});
    keys.push(options.headers["Idempotency-Key"]);
    return Response.json({id:sampleId});
  }});
  for (let i=0;i<2;i++) assert.equal(await mailer("test@example.org","Subject","Message"),sampleId);
  assert.equal(new Set(keys).size,2);
  assert.ok(keys.every(key=>key.length===36));
});

test("mail delivery classifies uncertainty without disclosing upstream payloads",async()=>{
  for (const [status,category] of [[400,"refused"],[403,"refused"],[429,"rate-limited"],[500,"unconfirmed"],[200,"unconfirmed"]]) {
    const mailer = makeMailer({key:"mock-key",from,request:async()=>Response.json({detail:"private payload"},{status})});
    await assert.rejects(mailer("test@example.org","Subject","Message"),error=>{
      return error instanceof DeliveryError && error.category===category && !error.message.includes("private");
    });
  }
  const unavailable = makeMailer({key:"mock-key",from,request:async()=>{ throw new Error("private details"); }});
  await assert.rejects(unavailable("test@example.org","Subject","Message"),{category:"unconfirmed"});
});

test("mail probe is opt-in and will not contact an unenrolled pilot mailbox",async()=>{
  const run = promisify(execFile);
  const env = {NODE_ENV:"production",RELEASE_STAGE:"pilot",APP_ORIGIN:"https://memora.example.org",DATABASE_PATH:"/unused.sqlite",
    APP_SECRET:"this-is-only-a-synthetic-long-secret",MAIL_API_KEY:"mock-key",MAIL_FROM:from,SUPPORT_EMAIL:"support@example.org",
    SERVICE_OPERATOR:"Synthetic Operator",BACKUP_MAX_RETENTION_DAYS:"30",
    PILOT_ORGANIZERS:"allowed@example.org",MAIL_PROBE_TO:"different@example.org"};
  await assert.rejects(run(process.execPath,["ops/check-mail.js"],{env}),{stderr:/confirm sending one real test message/});
  await assert.rejects(run(process.execPath,["ops/check-mail.js","--send-test"],{env}),{stderr:/must be an enrolled pilot organizer/});
});
