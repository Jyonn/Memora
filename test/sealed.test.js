import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { chmod, copyFile, link, mkdir, mkdtemp, readFile, readdir, rm, stat, statfs, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { DatabaseSync } from "node:sqlite";
import { auditArchives, pruneArchives, seal, restoreSealed } from "../ops/sealed.js";
import { openStore } from "../src/store.js";

const exec = promisify(execFile);

test("backup audit mistakes neither repeated copies nor malformed files for independent daily backups",async t=>{
  const destination = await mkdtemp(join(tmpdir(),"memora-audit-"));
  t.after(()=>rm(destination,{recursive:true,force:true}));
  const settings = {destination,stage:"pilot",keepDays:7,maxAgeHours:30,minCopies:2,now:Date.parse("2026-12-12T12:00:00Z")};
  const empty = await auditArchives(settings);
  assert.deepEqual(empty.issues,["no-recent-archive","too-few-backup-days"]);
  const file = (stamp,stage = "pilot") => join(destination,"memora-"+stage+"-"+stamp+".sqlite.age");
  const valid = "age-encryption.org/v1\n"+"f".repeat(140);
  for (const stamp of ["20261212T030000000Z","20261212T040000000Z"]) await writeFile(file(stamp),valid,{mode:0o600});
  await writeFile(file("20261211T040000000Z","public"),valid,{mode:0o600});
  assert.deepEqual((await auditArchives(settings)).issues,["too-few-backup-days"]);
  await writeFile(file("20261211T040000000Z"),valid,{mode:0o600});
  const healthy = await auditArchives(settings);
  assert.equal(healthy.healthy,true);
  assert.equal(healthy.inWindow,3);
  assert.equal(healthy.backupDays,2);
  assert.equal(healthy.latestAgeHours,8);
  assert.equal(healthy.decryptionVerified,false);
  await writeFile(file("20261210T040000000Z"),"age-encryption.org/v1\n",{mode:0o600});
  await writeFile(file("20261201T040000000Z"),valid,{mode:0o600});
  assert.deepEqual((await auditArchives(settings)).issues,["expired-archives-remain","unrecognized-archives"]);
  assert.deepEqual((await auditArchives({...settings,now:Date.parse("2026-12-14T12:00:00Z")})).issues,["no-recent-archive","expired-archives-remain","unrecognized-archives"]);
  assert.equal((await readdir(destination)).length,6);
  const env = {BACKUP_DIRECTORY:destination,BACKUP_KEEP_DAYS:"7",RELEASE_STAGE:"pilot"};
  await assert.rejects(exec(process.execPath,["ops/audit-backups.js"],{env}),error=>{
    assert.equal(error.code,1);
    assert.equal(JSON.parse(error.stdout).healthy,false);
    assert.ok(!error.stdout.includes(destination));
    return true;
  });
});

test("archive expiry runs even without a new backup and cannot delete unrelated files",async t=>{
  const destination = await mkdtemp(join(tmpdir(),"memora-prune-"));
  t.after(()=>rm(destination,{recursive:true,force:true}));
  const names = [
    "memora-pilot-20261201T000000000Z.sqlite.age",
    "memora-pilot-20261211T000000000Z.sqlite.age",
    "memora-public-20261201T000000000Z.sqlite.age",
    "memora-pilot-20261130T000000000Z.sqlite.age",
    "memora-pilot-20261129T000000000Z.sqlite.age",
    "memora-pilot-20261128T000000000Z.sqlite.age",
    "memora-pilot-20261131T000000000Z.sqlite.age",
    "notes.txt",
  ].map(name=>join(destination,name));
  const [expired,fresh,other,plain,alias,soft,invalid,notes] = names;
  for (const file of [expired,fresh,other,invalid]) await writeFile(file,"age-encryption.org/v1\nfixture",{mode:0o600});
  await writeFile(plain,"Not encrypted",{mode:0o600});
  await writeFile(notes,"Keep these notes",{mode:0o600});
  await link(notes,alias);
  await symlink(fresh,soft);
  const settings = {destination,stage:"pilot",keepDays:7,now:Date.parse("2026-12-12T00:00:00Z")};
  assert.deepEqual(await pruneArchives({...settings,dryRun:true}),{stage:"pilot",dryRun:true,expired:1,skipped:4,remaining:1});
  assert.equal((await readdir(destination)).length,8);
  assert.deepEqual(await pruneArchives(settings),{stage:"pilot",dryRun:false,expired:1,skipped:4,remaining:1});
  await assert.rejects(stat(expired),{code:"ENOENT"});
  assert.equal((await readdir(destination)).length,7);
});

test("encrypted backup requires a private working directory and will not fall back to disk", async t=>{
  const dir = await mkdtemp(join(tmpdir(),"memora-seal-refuse-"));
  t.after(()=>rm(dir,{force:true,recursive:true}));
  const loose = join(dir,"loose");
  await mkdir(loose, {mode:0o700});
  await chmod(loose,0o755);
  const config = {source:join(dir,"missing.sqlite"),destination:dir,stage:"pilot",keepDays:7,recipient:"age1"+"q".repeat(58)};
  await assert.rejects(seal({...config,scratch:loose}),/operator/);
  if (![0x01021994,0x858458f6].includes((await statfs(dir)).type >>> 0)) {
    await assert.rejects(seal({...config,scratch:dir}),/tmpfs or ramfs/);
  }
  assert.deepEqual(await readdir(dir),["loose"]);
});

test("backup expiry CLI does not mutate data unless explicitly asked",async t=>{
  const destination = await mkdtemp(join(tmpdir(),"memora-prune-cli-"));
  t.after(()=>rm(destination,{recursive:true,force:true}));
  const archive = join(destination,"memora-pilot-20000101T000000000Z.sqlite.age");
  await writeFile(archive,"age-encryption.org/v1\nfixture",{mode:0o600});
  const run = (...args)=>exec(process.execPath,["ops/prune-backups.js",...args],{
    env:{BACKUP_DIRECTORY:destination,BACKUP_KEEP_DAYS:"30",RELEASE_STAGE:"pilot"},
  });
  await assert.rejects(run(),{stderr:/Use --dry-run/});
  const simulated = await run("--dry-run");
  assert.equal(JSON.parse(simulated.stdout).expired,1);
  await stat(archive);
  const cleaned = await run("--prune");
  assert.equal(JSON.parse(cleaned.stdout).expired,1);
  await assert.rejects(stat(archive),{code:"ENOENT"});
});

test("age archives recover privately and tampering never publishes plaintext",{
  skip:process.env.MEMORA_TEST_AGE!=="1",timeout:25000,
},async t=>{
  const binary = process.env.AGE || "age";
  const temp = await mkdtemp(join(tmpdir(),"memora-age-data-"));
  const scratch = await mkdtemp(join(process.env.MEMORA_AGE_TEST_SCRATCH||"/dev/shm","memora-age-clear-"));
  t.after(async()=>{ await rm(temp,{force:true,recursive:true}); await rm(scratch,{force:true,recursive:true}); });
  const destination = join(temp,"archives");
  await mkdir(destination,{mode:0o700});
  const identity = join(temp,"identity.txt");
  await exec(process.env.AGE_KEYGEN||"age-keygen",["-o",identity]);
  const {stdout} = await exec(process.env.AGE_KEYGEN||"age-keygen",["-y",identity]);
  const recipient = stdout.trim();
  const source = join(temp,"input.sqlite");
  const db = openStore(source);
  t.after(()=>db.close());
  db.run("UPDATE installation SET stage='pilot' WHERE slot=1");
  db.run("INSERT INTO spaces(id,owner,name,years,story,visibility,created) VALUES('keep','family@example.org','Fixture A','','First story','public',?)",Date.now());
  db.run("INSERT INTO spaces(id,owner,name,years,story,visibility,created) VALUES('remove','family@example.org','Fixture B','','Second story','private',?)",Date.now());
  const settings = {source,destination,scratch,recipient,stage:"pilot",keepDays:7,binary};
  const timestamp = Date.now();
  const historical = join(destination,(await seal({...settings,now:timestamp})).archive);
  assert.equal((await stat(historical)).mode & 0o777,0o600);
  assert.match((await readFile(historical)).subarray(0,22).toString(),/^age-encryption.org\/v1/);
  assert.ok(!(await readFile(historical)).includes(Buffer.from("First story")));
  assert.deepEqual(await readdir(scratch),[]);
  await assert.rejects(seal({...settings,now:timestamp}),{code:"EEXIST"});
  await assert.rejects(seal({...settings,stage:"public"}),/different or unassigned release stage/);
  const aged = new Date(timestamp-9*86400000);
  const expired = join(destination,"memora-pilot-20000101T000000000Z.sqlite.age");
  const other = join(destination,"memora-public-20000101T000000000Z.sqlite.age");
  for (const path of [expired,other]) {
    await copyFile(historical,path);
    await utimes(path,aged,aged);
  }
  await assert.rejects(seal({...settings,binary:"/unavailable-age"}),/no backup was published or expired/);
  assert.equal((await readdir(destination)).length,3);
  assert.deepEqual(await readdir(scratch),[]);
  db.run("UPDATE spaces SET deleted_at=? WHERE id='remove'",Date.now());
  db.run("INSERT INTO cleanup_checkpoint VALUES(1,?)",Date.now());
  db.run("UPDATE spaces SET story='Latest story' WHERE id='keep'");
  const latest = await seal({...settings,now:timestamp+1});
  assert.equal(latest.expired,1);
  assert.ok((await readdir(destination)).some(name=>name.startsWith("memora-public-")));
  const current = join(destination,latest.archive);
  const {stdout:clear} = await exec(binary,["--decrypt","--identity",identity,current],{encoding:"buffer"});
  assert.ok(!clear.includes(Buffer.from("Second story")));
  assert.ok(db.get("SELECT 1 FROM spaces WHERE id='remove'"));
  assert.ok(db.get("SELECT 1 FROM cleanup_checkpoint"));
  const output = join(temp,"recovered.sqlite");
  const recovery = {snapshot:historical,current,output,scratch,identity,stage:"pilot",binary};
  await assert.rejects(restoreSealed({...recovery,current:historical}),/same snapshot/);
  await chmod(identity,0o644);
  await assert.rejects(restoreSealed(recovery),/private file/);
  await chmod(identity,0o600);
  const tampered = join(temp,"tampered.age");
  const bytes = await readFile(current);
  bytes[bytes.length-1] ^= 1;
  await writeFile(tampered,bytes);
  await assert.rejects(restoreSealed({...recovery,current:tampered}),/Unable to authenticate and decrypt/);
  assert.deepEqual(await readdir(scratch),[]);
  await assert.rejects(stat(output),{code:"ENOENT"});
  assert.equal((await restoreSealed(recovery)).spaces,1);
  await assert.rejects(restoreSealed(recovery),{code:"EEXIST"});
  assert.equal((await stat(output)).mode & 0o777,0o600);
  const restored = new DatabaseSync(output,{readOnly:true});
  try {
    assert.deepEqual(restored.prepare("SELECT id,story,visibility FROM spaces").all().map(row=>({...row})),
      [{id:"keep",story:"Latest story",visibility:"private"}]);
    assert.equal(restored.prepare("SELECT count(*) n FROM cleanup_checkpoint").get().n,0);
  } finally { restored.close(); }
  assert.deepEqual(await readdir(scratch),[]);
});
