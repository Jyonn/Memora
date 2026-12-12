import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { access, chmod, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { DatabaseSync } from "node:sqlite";
import { createApp } from "../src/server.js";
import { runtimeConfig } from "../src/runtime.js";
import { databaseVersion, openStore } from "../src/store.js";

const exec = promisify(execFile);
const production = {
  NODE_ENV:"production", RELEASE_STAGE:"pilot", APP_ORIGIN:"https://memora.example.com",
  APP_SECRET:"a-synthetic-test-secret-of-at-least-32-characters", MAIL_API_KEY:"mock-mail-credential",
  MAIL_FROM:"Memora <sender@example.com>", SUPPORT_EMAIL:"support@example.com",
  SERVICE_OPERATOR:"Synthetic Operator & Family", BACKUP_MAX_RETENTION_DAYS:"30",
  PILOT_ORGANIZERS:"owner@example.com, another@example.com", TRUST_PROXY:"1",
  FRIENDEN_CLIENT_ID:"memora-test", DATABASE_PATH:"/tmp/memora-unused.sqlite",
};

test("only an explicitly enabled Frienden-only site may omit delivery credentials",()=>{
  const noMail={...production,MAIL_API_KEY:"",MAIL_FROM:"",FRIENDEN_ONLY:"1"};
  assert.equal(runtimeConfig(noMail).friendenOnly,true);
  assert.throws(()=>runtimeConfig({...noMail,FRIENDEN_CLIENT_ID:""}),/FRIENDEN_CLIENT_ID/);
  assert.throws(()=>runtimeConfig({...noMail,FRIENDEN_ONLY:"0"}),/MAIL_API_KEY/);
  assert.throws(()=>runtimeConfig({...noMail,FRIENDEN_ONLY:"yes"}),/FRIENDEN_ONLY/);
  assert.throws(()=>runtimeConfig({...noMail,SUPPORT_EMAIL:""}),/SUPPORT_EMAIL/);
});

test("single-copy operation is explicit and rejects conflicting retention claims",()=>{
  const config={...production,BACKUP_MODE:"none",BACKUP_MAX_RETENTION_DAYS:""};
  assert.equal(runtimeConfig(config).policy.backupDays,0);
  assert.throws(()=>runtimeConfig({...config,BACKUP_RECIPIENT:"unexpected"}),/conflicts/);
  assert.throws(()=>runtimeConfig({...production,BACKUP_MODE:"none"}),/conflicts/);
  assert.throws(()=>runtimeConfig({...config,BACKUP_MODE:"no"}),/BACKUP_MODE/);
});

test("production config rejects invalid settings without echoing the supplied values",()=>{
  const cases = [
    [{HOST:"0.0.0.0"},/HOST/], [{PORT:"65536"},/PORT/],
    [{APP_ORIGIN:"https://user:private@example.com"},/APP_ORIGIN/],
    [{APP_ORIGIN:"http://example.com"},/HTTPS/], [{RELEASE_STAGE:""},/RELEASE_STAGE/],
    [{RELEASE_STAGE:"public"},/PILOT_ORGANIZERS/], [{PILOT_ORGANIZERS:""},/approved organizer/],
    [{DATABASE_PATH:"relative.sqlite"},/absolute/],
    [{APP_SECRET:"replace-with-a-random-secret-at-least-32-characters"},/APP_SECRET/],
    [{MAIL_API_KEY:"mock-mail-key with newline\n"},/MAIL_API_KEY/],
    [{MAIL_FROM:"Memora\r\n<sender@example.com>"},/MAIL_FROM/],
    [{SUPPORT_EMAIL:"private-placeholder"},/SUPPORT_EMAIL/],
    [{SERVICE_OPERATOR:""},/SERVICE_OPERATOR/], [{SERVICE_OPERATOR:"replace-me"},/SERVICE_OPERATOR/], [{SERVICE_OPERATOR:"待填写运营者"},/SERVICE_OPERATOR/],
    [{SERVICE_OPERATOR:"unsafe\nlabel"},/SERVICE_OPERATOR/], [{BACKUP_MAX_RETENTION_DAYS:""},/BACKUP_MAX_RETENTION_DAYS/],
    [{BACKUP_MAX_RETENTION_DAYS:"366"},/BACKUP_MAX_RETENTION_DAYS/], [{BACKUP_MAX_RETENTION_DAYS:"30.5"},/BACKUP_MAX_RETENTION_DAYS/],
    [{TRUST_PROXY:"true"},/TRUST_PROXY/], [{FRIENDEN_CLIENT_ID:"<invalid>"},/FRIENDEN_CLIENT_ID/],
    [{WEB_INVITE_READING:"true"},/WEB_INVITE_READING/], [{WEB_INVITE_READING:"1"},/requires WEB_ORIGIN/],
  ];
  for (const [override, message] of cases) assert.throws(()=>runtimeConfig({...production,...override}),message);
  assert.equal(runtimeConfig({...production,RELEASE_STAGE:"public",PILOT_ORGANIZERS:""}).release.stage,"public");
  assert.deepEqual(runtimeConfig(production).policy,{operator:"Synthetic Operator & Family",backupDays:30});
  const split={...production,APP_ORIGIN:"https://api.memora.jyonn.space",WEB_ORIGIN:"https://memora.jyonn.space"};
  assert.equal(runtimeConfig(split).webInviteReading,false);
  assert.equal(runtimeConfig({...split,WEB_INVITE_READING:"1"}).webInviteReading,true);
});

test("offline config check does not disclose values, create a database, or open a listener", async t=>{
  const dir = await mkdtemp(join(tmpdir(),"memora-config-"));
  t.after(()=>rm(dir,{force:true,recursive:true}));
  const dbPath = join(dir,"pilot.sqlite");
  const env = {...production,DATABASE_PATH:dbPath};
  const check = (override = {})=>exec(process.execPath,["ops/check-config.js"],{env:{...env,...override},timeout:3000});
  const {stdout,stderr} = await check();
  assert.deepEqual(JSON.parse(stdout),{
    configuration:"ok",stage:"pilot",origin:production.APP_ORIGIN,database:"new",organizerCount:2,
    friendenConfigured:true,trustedProxy:true,networkChecksRun:false,
  });
  for (const privateValue of [env.APP_SECRET,env.MAIL_API_KEY,"@example.com",dbPath,env.SERVICE_OPERATOR]) {
    assert.ok(!(stdout+stderr).includes(privateValue));
  }
  await assert.rejects(access(dbPath),{code:"ENOENT"});
  const config = runtimeConfig(env);
  const app = createApp({dbPath,origin:config.origin,secret:env.APP_SECRET,...config.release});
  app.close();
  await chmod(dbPath,0o600);
  assert.equal(JSON.parse((await check()).stdout).database,"matching");
  await assert.rejects(check({RELEASE_STAGE:"public",PILOT_ORGANIZERS:""}),{stderr:/another or unassigned release stage/});
  const link = join(dir,"link.sqlite");
  await symlink(dbPath,link);
  await assert.rejects(check({DATABASE_PATH:link}),{stderr:/not a link/});
  await chmod(dbPath,0o640);
  await assert.rejects(check(),{stderr:/permissions/});
  await assert.rejects(check({NODE_ENV:"development"}),{stderr:/NODE_ENV=production/});
});

test("an older runtime and its offline check cannot modify a database with a newer version",async t=>{
  const dir = await mkdtemp(join(tmpdir(),"memora-version-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const path = join(dir,"future.sqlite");
  createApp({dbPath:path,origin:production.APP_ORIGIN,secret:production.APP_SECRET,stage:"public"}).close();
  await chmod(path,0o600);
  const future = databaseVersion+1;
  const db = new DatabaseSync(path);
  assert.equal(db.prepare("PRAGMA user_version").get().user_version,databaseVersion);
  db.exec("PRAGMA journal_mode=DELETE; PRAGMA user_version="+future);
  db.close();
  assert.throws(()=>openStore(path),/requires a newer Memora release/);
  await assert.rejects(exec(process.execPath,["ops/check-config.js"],{env:{...production,RELEASE_STAGE:"public",PILOT_ORGANIZERS:"",DATABASE_PATH:path}}),{stderr:/requires a newer Memora release/});
  const after = new DatabaseSync(path,{readOnly:true});
  try {
    assert.equal(after.prepare("PRAGMA user_version").get().user_version,future);
    assert.equal(after.prepare("PRAGMA journal_mode").get().journal_mode,"delete");
  } finally { after.close(); }
});
