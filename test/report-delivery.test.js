import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../src/store.js";
import { reportDelivery, reportRetryWindow } from "../src/report-delivery.js";

const exec = promisify(execFile);

test("unconfirmed notifications survive a restart and retry without reusing visitor content", async t=>{
  const dir = await mkdtemp(join(tmpdir(),"memora-report-delivery-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const path = join(dir,"state.sqlite");
  let db = openStore(path);
  t.after(()=>db.close());
  const now = Date.now(), id = "fixture-report01", space = "fixture-space001";
  let time = now;
  db.run("INSERT INTO spaces(id,owner,name,years,story,visibility,created) VALUES(?,?,?,?,?,'private',?)",space,"owner@example.org","Private name","","",now);
  function prepare(report,firstAttempt=null) {
    db.run("INSERT INTO reports VALUES(?,?,?,?)",report,space,"private reason",now);
    db.run("INSERT INTO report_delivery(report,next_at,first_attempt) VALUES(?,?,?)",report,0,firstAttempt);
  }
  prepare(id);
  const calls = [];
  let worker = reportDelivery(db,async (...fields)=>{
    calls.push(fields);
    throw new Error("the provider accepted but the response was lost");
  },()=>time);
  await Promise.all([worker.kick(),worker.kick()]);
  assert.deepEqual(calls,[[id,space,"memora-report/"+id]]);
  assert.equal(db.get("SELECT accepted FROM report_delivery").accepted,null);
  worker.stop();
  db.close();
  db = openStore(path);
  worker = reportDelivery(db,async (...fields)=>calls.push(fields),()=>time);
  await worker.kick();
  assert.equal(calls.length,1);
  time+=60001;
  prepare("expired-report01",now-reportRetryWindow-60000);
  prepare("reviewed-report1");
  db.run("INSERT INTO report_reviews VALUES(?,?)","reviewed-report1",now);
  await worker.kick();
  assert.deepEqual(calls,[calls[0],calls[0]]);
  assert.equal(db.get("SELECT accepted FROM report_delivery WHERE report=?",id).accepted,time);
  await assert.rejects(exec(process.execPath,["ops/reports.js","delivery-status"],{env:{DATABASE_PATH:path}}),error=>{
    assert.equal(error.code,1);
    assert.deepEqual(JSON.parse(error.stdout),{accepted:1,pending:0,needsReview:1,notQueued:0});
    assert.doesNotMatch(error.stdout,/private reason|Private name|expired-report/);
    return true;
  });
  prepare("deleted-report01");
  db.run("UPDATE spaces SET deleted_at=? WHERE id=?",time,space);
  await worker.kick();
  assert.equal(calls.length,2);
  worker.stop();
});
