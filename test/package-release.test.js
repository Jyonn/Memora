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
  for (const path of ["package-lock.json","src/server.js","src/archive.js","src/example.js","ops/tencent/memora.service","public/assets/windowsill-small.webp",
    "ops/check-deletions.js","ops/tencent/memora-deletion-check.service","ops/tencent/memora-deletion-check.timer"]) assert.ok(paths.includes(path));
  assert.ok(paths.every(path=>!/(^|\/)(?:\.env(?:\.|$)|\.git|data\/|test\/|node_modules\/|docs\/)|rehearse\.js|package-release\.js|stage-release\.sh|stage-tencent\.js|check-launch\.sh|check-tencent-launch\.js/.test(path)));
  await assert.rejects(packageRelease({output}),{code:"EEXIST"});
  await assert.rejects(packageRelease({output,revision:"--all"}),/full commit hash/);
  assert.equal(createHash("sha256").update(await readFile(output)).digest("hex"),release.sha256);
});

test("production-only startup rejects a missing production mode before touching the database",async()=>{
  await assert.rejects(exec(process.execPath,["src/server.js","--production-only"],{env:{},timeout:3000}),{stderr:/requires NODE_ENV=production/});
});

test("Tencent launch inventory accepts no remote command arguments",async()=>{
  await exec("bash",["-n","ops/tencent/check-launch.sh"]);
  await assert.rejects(exec("bash",["ops/tencent/check-launch.sh","--start"]),{code:2,stderr:/Usage:/});
  await assert.rejects(exec(process.execPath,["ops/check-tencent-launch.js","--start"]),{code:2,stderr:/Usage:/});
});

test("Tencent staging rejects malformed input, damaged archives, and mismatched commits",async t=>{
  const script="ops/tencent/stage-release.sh";
  await exec("bash",["-n",script]);
  await assert.rejects(exec("bash",[script,"HEAD","bad"],{timeout:3000}),{code:2,stderr:/Expected a full commit/});
  const check = exec("bash",[script,"a".repeat(40),"b".repeat(64)],{timeout:3000});
  check.child.stdin.end("not a valid release package");
  await assert.rejects(check,{code:1,stderr:/Release digest did not match/});
  const dir = await mkdtemp(join(tmpdir(),"memora-stage-test-"));
  t.after(()=>rm(dir,{force:true,recursive:true}));
  const output = join(dir,"release.tar");
  const {sha256,commit} = await packageRelease({output});
  const wrong = commit[0]==="a" ? "b" : "a";
  const otherCommit = exec("bash",[script,wrong+commit.slice(1),sha256],{timeout:8000});
  otherCommit.child.stdin.end(await readFile(output));
  await assert.rejects(otherCommit,{code:1,stderr:/not from the requested commit/});
});
