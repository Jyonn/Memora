import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { packageRelease } from "../ops/package-release.js";

const exec = promisify(execFile);

test("the release archive is pinned, reproducible, limited to regular runtime files and never replaced",async t=>{
  const dir = await mkdtemp(join(tmpdir(),"memora-package-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const output = join(dir,"memora.tar"), copy = join(dir,"copy.tar");
  const release = await packageRelease({output});
  assert.match(release.commit,/^[\da-f]{40}$/);
  assert.deepEqual(await packageRelease({output:copy,revision:release.commit}),release);
  assert.equal(createHash("sha256").update(await readFile(output)).digest("hex"),release.sha256);
  const {stdout} = await exec("tar",["-tf",output]);
  const paths = stdout.trim().split("\n").filter(path=>!path.endsWith("/"));
  assert.equal(paths.length,release.files);
  for (const path of ["package-lock.json","src/server.js","src/archive.js","ops/tencent/memora.service","public/assets/windowsill-small.webp",
    "ops/check-deletions.js","ops/tencent/memora-deletion-check.service","ops/tencent/memora-deletion-check.timer"]) assert.ok(paths.includes(path));
  assert.ok(paths.every(path=>!/(^|\/)(?:\.env(?:\.|$)|\.git|data\/|test\/|node_modules\/|docs\/)|rehearse\.js|package-release\.js/.test(path)));
  await assert.rejects(packageRelease({output}),{code:"EEXIST"});
  await assert.rejects(packageRelease({output,revision:"--all"}),/full commit hash/);
  assert.equal(createHash("sha256").update(await readFile(output)).digest("hex"),release.sha256);
});

test("production-only startup rejects a missing production mode before touching the database",async()=>{
  await assert.rejects(exec(process.execPath,["src/server.js","--production-only"],{env:{},timeout:3000}),{stderr:/requires NODE_ENV=production/});
});
