import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { constants, createReadStream } from "node:fs";
import { DatabaseSync, backup } from "node:sqlite";
import { chmod, copyFile, lstat, statfs, link, mkdir, mkdtemp, open, readdir, rm } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { promisify } from "node:util";
import { recover } from "./recovery.js";

const exec = promisify(execFile);
const archiveName = /^memora-(pilot|public)-\d{8}T\d{9}Z\.sqlite\.age$/;
const day = 86400000;
const validStage = stage => stage === "pilot" || stage === "public";

async function privateDirectory(path, { memory = false } = {}) {
  if (!path || !isAbsolute(path)) throw new Error("An absolute directory path is required.");
  const entry = await lstat(path);
  if (!entry.isDirectory() || (entry.mode & 0o077) || (process.getuid && entry.uid!==process.getuid())) {
    throw new Error("Working directories must belong to the operator and allow no group or other access (0700).");
  }
  // Linux tmpfs or ramfs. Do not fall back to disk when RAM staging is unavailable.
  if (memory && ![0x01021994,0x858458f6].includes((await statfs(path)).type >>> 0)) {
    throw new Error("Plaintext staging requires a tmpfs or ramfs directory.");
  }
  return path;
}

function verify(path, stage) {
  const db = new DatabaseSync(path,{readOnly:true});
  try {
    const rows = db.prepare("PRAGMA integrity_check").all();
    if (rows.length!==1 || rows[0].integrity_check!=="ok" || db.prepare("PRAGMA foreign_key_check").get()) {
      throw new Error("Snapshot failed database integrity checks.");
    }
    const identity = db.prepare("SELECT id,stage FROM installation WHERE slot=1").get();
    if (!identity?.id || identity.stage!==stage) throw new Error("Snapshot belongs to a different or unassigned release stage.");
  } finally { db.close(); }
}

async function age(binary, arguments_, failure) {
  try { await exec(binary,arguments_,{timeout:900000,maxBuffer:65536}); }
  catch { throw new Error(failure); }
}

async function sync(path) {
  const file = await open(path,"r");
  try { await file.sync(); }
  finally { await file.close(); }
}

async function fingerprint(path) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

function cleanSnapshot(path) {
  const db = new DatabaseSync(path);
  try {
    db.exec("PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON; PRAGMA journal_mode=DELETE;");
    if (db.prepare("PRAGMA table_info(spaces)").all().some(column=>column.name==="deleted_at")) {
      db.exec("DELETE FROM spaces WHERE deleted_at IS NOT NULL;");
    }
    // Never keep pre-cleanup contents from freed pages in a newly sealed archive.
    db.exec("VACUUM");
  } finally { db.close(); }
}

export async function seal({source,destination,scratch,recipient,stage,keepDays,now = Date.now(),binary = "age"}) {
  if (!validStage(stage)) throw new Error("Set the backup release stage to pilot or public.");
  if (!/^age1[023456789acdefghjklmnpqrstuvwxyz]{58}$/.test(recipient||"")) throw new Error("Provide one native age public recipient.");
  if (!Number.isInteger(keepDays) || keepDays<1 || keepDays>365) throw new Error("Set backup retention to 1 through 365 days.");
  if (!source || !isAbsolute(source)) throw new Error("Set the absolute live DATABASE_PATH.");
  await privateDirectory(destination);
  await privateDirectory(scratch,{memory:true});
  const stamp = new Date(now).toISOString().replaceAll(/[-:.]/g,"");
  const name = "memora-"+stage+"-"+stamp+".sqlite.age";
  const target = join(destination,name);
  const clear = await mkdtemp(join(scratch,"snapshot-"));
  let encrypted;
  try {
    encrypted = await mkdtemp(join(destination,".sealed-"));
    const sqlite = join(clear,"snapshot.sqlite"), staged = join(encrypted,"archive.age");
    const file = await open(sqlite,"wx",0o600);
    await file.close();
    const db = new DatabaseSync(source,{readOnly:true});
    try { await backup(db,sqlite); }
    finally { db.close(); }
    verify(sqlite,stage);
    cleanSnapshot(sqlite);
    verify(sqlite,stage);
    await age(binary,["--encrypt","--recipient",recipient,"--output",staged,sqlite],"age encryption failed; no backup was published or expired.");
    await chmod(staged,0o600);
    await sync(staged);
    await link(staged,target);
    await sync(destination);
  } finally {
    await rm(clear,{force:true,recursive:true});
    if (encrypted) await rm(encrypted,{force:true,recursive:true});
  }
  let expired = 0;
  for (const entry of await readdir(destination,{withFileTypes:true})) {
    if (!entry.isFile() || entry.name===name || entry.name.match(archiveName)?.[1]!==stage) continue;
    const path = join(destination,entry.name);
    const info = await lstat(path);
    if (info.isFile() && info.mtimeMs<now-keepDays*day) { await rm(path); expired++; }
  }
  return {archive:name,stage,expired};
}

export async function restoreSealed({snapshot,current,output,scratch,identity,stage,binary = "age"}) {
  if (!validStage(stage)) throw new Error("Set the recovery release stage to pilot or public.");
  await privateDirectory(scratch,{memory:true});
  const key = await lstat(identity);
  if (!key.isFile() || (key.mode & 0o077) || (process.getuid && key.uid!==process.getuid())) throw new Error("The recovery identity must be a private file owned by the operator.");
  if (!output || !isAbsolute(output)) throw new Error("Provide an absolute recovery output path.");
  await privateDirectory(dirname(output));
  const dir = await mkdtemp(join(scratch,"restore-"));
  let targetStage;
  try {
    const historical = join(dir,"historical.sqlite"), latest = join(dir,"latest.sqlite"), candidate = join(dir,"recovered.sqlite");
    await age(binary,["--decrypt","--identity",identity,"--output",historical,resolve(snapshot)],"Unable to authenticate and decrypt the historical archive.");
    await age(binary,["--decrypt","--identity",identity,"--output",latest,resolve(current)],"Unable to authenticate and decrypt the current authority archive.");
    verify(historical,stage);
    verify(latest,stage);
    if (await fingerprint(historical)===await fingerprint(latest)) {
      throw new Error("The historical archive and current authority contain the same snapshot.");
    }
    const counts = await recover({snapshot:historical,current:latest,output:candidate});
    targetStage = await mkdtemp(join(dirname(output),".memora-publish-"));
    const staged = join(targetStage,"candidate.sqlite");
    await copyFile(candidate,staged,constants.COPYFILE_EXCL);
    await sync(staged);
    await link(staged,output);
    await sync(dirname(output));
    return counts;
  } finally {
    await rm(dir,{recursive:true,force:true});
    if (targetStage) await rm(targetStage,{recursive:true,force:true});
  }
}

export async function prepareBackupDestination(path) {
  if (!path || !isAbsolute(path)) throw new Error("Set the absolute backup output directory.");
  await mkdir(path,{recursive:true,mode:0o700});
  await privateDirectory(path);
}
