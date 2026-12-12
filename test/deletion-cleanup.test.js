import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { chmod, mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";
import { setImmediate as tick } from "node:timers/promises";
import { createApp } from "../src/server.js";
import { cleanDeletedSpaces, deletionCleanupStatus, openStore } from "../src/store.js";

const run = promisify(execFile);

test("a busy WAL checkpoint is recorded across restart and cleanup does not reactivate deleted spaces",async t=>{
  const dir = await mkdtemp(join(tmpdir(),"memora-cleanup-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const path = join(dir,"cleanup.sqlite"), journal = path+"-wal";
  const now = Date.now();
  const marker = "synthetic-delete-marker-4b792c17";
  const writer = openStore(path);
  let writerClosed = false, readerClosed = false, app;
  const reader = new DatabaseSync(path,{readOnly:true});
  t.after(()=>{
    if (!readerClosed) reader.close();
    if (!writerClosed) writer.close();
    app?.close();
  });
  writer.run("UPDATE installation SET stage='public' WHERE slot=1");
  reader.exec("BEGIN");
  reader.prepare("SELECT count(*) FROM spaces").get();
  for (const [id,age] of [["oldest",90],["older",20],["recent",1],["kept",null]]) {
    writer.run("INSERT INTO spaces(id,owner,name,years,story,visibility,created,deleted_at) VALUES(?,?,?,'',?,'private',?,?)",
      id,"synthetic-owner@example.org","Synthetic fixture",age===null?"Keep this":marker,now,age===null?null:now-age*60000);
  }
  writer.run("INSERT INTO photos(id,space,caption,image,created) VALUES('fixture-photo','oldest',?,?,?)",marker,Buffer.from(marker),now);
  assert.ok((await readFile(journal)).includes(Buffer.from(marker)));
  assert.deepEqual(cleanDeletedSpaces(writer),{purged:2,journalPending:true});
  assert.equal(writer.get("SELECT count(*) n FROM photos").n,0);
  assert.equal(writer.get("SELECT id FROM active_spaces").id,"kept");
  assert.deepEqual(deletionCleanupStatus(writer,now),{healthy:false,pending:1,oldestMinutes:1,journalMinutes:90});
  await chmod(path,0o600);
  const env = {DATABASE_PATH:path,RELEASE_STAGE:"public"};
  await assert.rejects(run(process.execPath,["ops/check-deletions.js"],{env}),error=>{
    assert.equal(error.code,1);
    const {healthy,pending,oldestMinutes,journalMinutes}=JSON.parse(error.stdout);
    assert.equal(healthy,false);
    assert.equal(pending,1);
    assert.ok(oldestMinutes>=1 && journalMinutes>=90);
    assert.doesNotMatch(error.stdout+error.stderr,/fixture|@|\.sqlite|oldest"|recent|cleanup-/);
    return true;
  });
  assert.equal(writer.get("SELECT count(*) n FROM spaces").n,2,"the operator probe is read-only");
  await assert.rejects(run(process.execPath,["ops/check-deletions.js"],{env:{...env,RELEASE_STAGE:"pilot"}}),/different or unassigned/);
  writer.close();
  writerClosed = true;
  const restarted = openStore(path);
  try {
    assert.equal(restarted.get("SELECT pending_since FROM cleanup_checkpoint").pending_since,now-90*60000);
    assert.deepEqual(cleanDeletedSpaces(restarted),{purged:1,journalPending:true});
    assert.ok((await stat(journal)).size>0);
    reader.close();
    readerClosed = true;
    assert.deepEqual(cleanDeletedSpaces(restarted),{purged:0,journalPending:false});
    assert.ok(!(await readFile(journal)).includes(Buffer.from(marker)));
    assert.ok(!(await readFile(path)).includes(Buffer.from(marker)));
    assert.deepEqual(deletionCleanupStatus(restarted,now),{healthy:true,pending:0,oldestMinutes:null,journalMinutes:null});
    restarted.run("UPDATE spaces SET deleted_at=? WHERE id='kept'",now);
  } finally { restarted.close(); }
  app = createApp({dbPath:path,origin:"https://memora.example.org",secret:"synthetic-secret",stage:"public"});
  await tick();
  const check = await run(process.execPath,["ops/check-deletions.js"],{env});
  assert.deepEqual(JSON.parse(check.stdout),{healthy:true,pending:0,oldestMinutes:null,journalMinutes:null});
  const final = new DatabaseSync(path,{readOnly:true});
  try { assert.equal(final.prepare("SELECT count(*) n FROM spaces").get().n,0); }
  finally { final.close(); }
});
