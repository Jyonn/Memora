import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { rollout, rolloutArgs } from "../ops/tencent/rollout.js";

const commit = "a".repeat(40), sha256 = "b".repeat(64);
const exec = promisify(execFile);
const options = (mode, ...flags) => rolloutArgs([mode,commit,sha256,...flags]);

function fixture({upgrade=false,fails=false,mutates=false,snapshotFailure=false,configChange=false,rollbackFailure=false,backupMismatch=false}={}) {
  let selected="previous", version=5, environment="identical";
  const events=[];
  const host = {
    async inspect(c,h) { assert.equal(c,commit); assert.equal(h,sha256); return {previous:"previous",candidate:"candidate"}; },
    async check(path) {
      const supported = upgrade && path==="candidate" ? 6 : 5;
      if (version>supported) throw Error("Database too new");
      return {stage:"pilot",db:"same-installation",environment,supported,version};
    },
    async activeEnvironment() { return "identical"; },
    async backupTarget() { return backupMismatch?"different-installation":"same-installation"; },
    async snapshot() {
      events.push("snapshot");
      if (snapshotFailure) throw Error("snapshot failed");
      if (configChange) environment="different";
    },
    async select(path,expected) { assert.equal(selected,expected); selected=path; events.push("select "+path); },
    async start(path) {
      assert.equal(path,selected);
      events.push("start "+path);
      if (path==="candidate" && upgrade && (!fails || mutates)) version++;
      return !(path==="candidate" ? fails : rollbackFailure);
    },
    async stop() { events.push("stop"); },
  };
  return {host,events};
}

const silent = () => {};

test("rollout arguments cannot request a first launch, configure services, or pass shell arguments",async()=>{
  for (const args of [["start",commit,sha256],["activate","HEAD",sha256],["check",commit,"x"],["check",commit,sha256,";true"],
    ["activate",commit,sha256,"--allow-schema-upgrade","--force"]]) assert.throws(()=>rolloutArgs(args),/Use check/);
  await assert.rejects(exec(process.execPath,["ops/rollout-tencent.js","activate",commit,sha256,"--force"]),{stderr:/Use check/});
});

test("check mode is read-only and mismatched backup or implicit migrations cannot select a candidate",async()=>{
  const ready=fixture();
  await rollout(options("check"),ready.host,silent);
  assert.deepEqual(ready.events,[]);
  const wrong=fixture({backupMismatch:true});
  await assert.rejects(rollout(options("activate"),wrong.host,silent),/do not agree/);
  assert.deepEqual(wrong.events,[]);
  const migration=fixture({upgrade:true});
  await assert.rejects(rollout(options("activate"),migration.host,silent),/requires --allow-schema-upgrade/);
  assert.deepEqual(migration.events,[]);
  await rollout(options("activate","--allow-schema-upgrade"),migration.host,silent);
  assert.deepEqual(migration.events,["snapshot","select candidate","start candidate"]);
});

test("snapshot failure and a concurrent configuration change abort before moving the release link",async()=>{
  for (const [setup,pattern] of [[{snapshotFailure:true},/snapshot failed/],[{configChange:true},/changed while/]]) {
    const {host,events}=fixture(setup);
    await assert.rejects(rollout(options("activate"),host,silent),pattern);
    assert.deepEqual(events,["snapshot"]);
  }
});

test("failed rollouts restart only a compatible previous release; they never replace the database",async()=>{
  const stopped=["snapshot","select candidate","start candidate","stop"];
  const restart=[...stopped,"select previous","start previous"];
  for (const [setup,pattern,expected] of [
    [{fails:true},/previous release is healthy again/,restart],
    [{fails:true,upgrade:true},/schema-changing rollout/,stopped],
    [{fails:true,upgrade:true,mutates:true},/schema-changing rollout/,stopped],
    [{fails:true,rollbackFailure:true},/Neither release/, [...restart,"stop"]],
  ]) {
    const {host,events}=fixture(setup);
    await assert.rejects(rollout(options("activate","--allow-schema-upgrade"),host,silent),pattern);
    assert.deepEqual(events,expected);
  }
});
