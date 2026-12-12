import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { access, chmod, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { createApp } from "../src/server.js";
import { runtimeConfig } from "../src/runtime.js";

const exec = promisify(execFile);
const production = {
  NODE_ENV:"production", RELEASE_STAGE:"pilot", APP_ORIGIN:"https://memora.example.com",
  APP_SECRET:"a-synthetic-test-secret-of-at-least-32-characters", MAIL_API_KEY:"mock-mail-credential",
  MAIL_FROM:"Memora <sender@example.com>", SUPPORT_EMAIL:"support@example.com",
  SERVICE_OPERATOR:"Synthetic Operator & Family", BACKUP_MAX_RETENTION_DAYS:"30",
  PILOT_ORGANIZERS:"owner@example.com, another@example.com", TRUST_PROXY:"1",
  FRIENDEN_CLIENT_ID:"memora-test", DATABASE_PATH:"/tmp/memora-unused.sqlite",
};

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
  ];
  for (const [override, message] of cases) assert.throws(()=>runtimeConfig({...production,...override}),message);
  assert.equal(runtimeConfig({...production,RELEASE_STAGE:"public",PILOT_ORGANIZERS:""}).release.stage,"public");
  assert.deepEqual(runtimeConfig(production).policy,{operator:"Synthetic Operator & Family",backupDays:30});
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
