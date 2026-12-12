import test from "node:test";
import assert from "node:assert/strict";
import { alertConfig, sendBackupAlert } from "../ops/backup-alert.js";
import { makeMailer } from "../src/mail.js";

const env = {RELEASE_STAGE:"pilot",BACKUP_ALERT_SITE:"memora-pilot",BACKUP_ALERT_KEY:"synthetic-key",
  BACKUP_ALERT_FROM:"念归 <sender@example.org>",BACKUP_ALERT_TO:"oncall@example.org"};

test("backup alert retries use an identical message and provider idempotency key",async()=>{
  const config = alertConfig(env);
  const requests = [];
  const send = makeMailer({...config,request:async(_url, options)=>{
    requests.push({key:options.headers["Idempotency-Key"],body:options.body});
    if (requests.length===1) throw new Error("response was lost");
    return Response.json({id:"37e4414c-5e25-4dbc-a071-43552a4bd53b"});
  }});
  const job = "memora-backup-audit.service", now = Date.parse("2026-12-12T01:00:00Z");
  await assert.rejects(sendBackupAlert({job,config,now,send}),{category:"unconfirmed"});
  const result = await sendBackupAlert({job,config,now:now+3600000,send});
  assert.deepEqual(result,{providerAccepted:true,inboxVerified:false,test:false});
  assert.deepEqual(requests[0],requests[1]);
  assert.doesNotMatch(requests[1].body,/synthetic-key|\.sqlite|日志/);
  await sendBackupAlert({job,config,now:now+21600000,send});
  await sendBackupAlert({job:"memora-backup-prune.service",config,now,send});
  assert.notEqual(requests[0].key,requests[2].key);
  assert.notEqual(requests[0].key,requests[3].key);
});

test("only known unit names trigger a message; an explicit test does not claim a failure",async()=>{
  const config = alertConfig(env);
  const messages = [];
  const send = async (...args)=>messages.push(args);
  await assert.rejects(sendBackupAlert({job:"external.service",config,send}),/Unknown backup alert/);
  assert.equal(messages.length,0);
  await sendBackupAlert({job:"--test-alert",config,send});
  await sendBackupAlert({job:"--test-alert",config,send});
  await sendBackupAlert({job:"memora-deletion-check.service",config,send});
  assert.match(messages[0][2],/不表示备份失败/);
  assert.notEqual(messages[0][3].idempotencyKey,messages[1][3].idempotencyKey);
  assert.match(messages[2][1],/删除清理检查/);
  assert.doesNotMatch(messages[2][2],/\.sqlite|@example.org|synthetic-key/);
  assert.throws(()=>alertConfig({...env,BACKUP_ALERT_FROM:"Name\n<sender@example.org>"}),/BACKUP_ALERT_FROM/);
  assert.throws(()=>alertConfig({...env,BACKUP_ALERT_TO:"one@example.org,two@example.org"}),/on-call mailbox/);
});
