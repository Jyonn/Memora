import { execFile } from "node:child_process";
import { lstat, mkdtemp, readFile, realpath, rename, rm, symlink } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";

const base = "/srv/memora", current = base+"/current", releases = base+"/releases";
const runtime = "/opt/memora/node/bin/node", web = "/etc/memora/web.env", backup = "/etc/memora/backup.env";
const site = "https://api.memora.jyonn.space", service = "memora.service";
const timers = ["memora-backup","memora-backup-prune","memora-backup-audit","memora-deletion-check"];
const commitPattern = /^[a-f0-9]{40}$/;
const hashPattern = /^[a-f0-9]{64}$/;
const run = promisify(execFile);
const webKeys = ["NODE_ENV","APP_ORIGIN","WEB_ORIGIN","WEB_INVITE_READING","HOST","PORT","TRUST_PROXY","RELEASE_STAGE","DATABASE_PATH","APP_SECRET","PILOT_ORGANIZERS",
  "MAIL_API_KEY","MAIL_FROM","SUPPORT_EMAIL","SERVICE_OPERATOR","BACKUP_MODE","BACKUP_MAX_RETENTION_DAYS","FRIENDEN_CLIENT_ID","FRIENDEN_ONLY"];
const environmentIdentity = env => createHash("sha256").update(JSON.stringify(webKeys.map(key=>env[key]??null))).digest("hex");

export function rolloutArgs([mode,commit,sha256,...flags]) {
  const allowUpgrade = flags[0]==="--allow-schema-upgrade";
  if (!["check","activate"].includes(mode) || !commitPattern.test(commit||"") || !hashPattern.test(sha256||"") ||
      (flags.length && (flags.length!==1 || !allowUpgrade))) throw new Error("Use check|activate FULL_COMMIT SHA256 [--allow-schema-upgrade].");
  return {mode,commit,sha256,allowUpgrade};
}

export async function rollout(options, host, log=console.log) {
  const {mode,commit,sha256,allowUpgrade} = options;
  const {previous,candidate} = await host.inspect(commit,sha256);
  const live = await host.check(previous);
  const next = await host.check(candidate);
  const matchingBackup = async () => {
    const target = await host.backupTarget(candidate);
    if (!Number.isInteger(live.retentionCeiling) || !Number.isInteger(target.keepDays) || target.keepDays>=live.retentionCeiling) {
      throw new Error("Local backup retention needs at least one day of margin below the published ceiling. No release was selected.");
    }
    if (!/^[a-f0-9]{64}$/.test(target.identity||"")) throw new Error("Backup policy could not be verified. No release was selected.");
    return target;
  };
  if (live.stage!=="pilot" || next.stage!==live.stage || next.db!==live.db || next.version!==live.version ||
      live.version!==live.supported || next.environment!==live.environment || !Number.isInteger(next.supported) || next.supported<live.version ||
      await host.activeEnvironment(previous)!==live.environment) {
    throw new Error("Running pilot, staged release and backup target do not agree. No files or services changed.");
  }
  const expectedBackup=await matchingBackup();
  if (expectedBackup.db!==live.db) throw new Error("Running pilot and backup target do not agree. No files or services changed.");
  const migration = next.supported>live.version;
  log("Pilot database version "+live.version+"; candidate supports "+next.supported+".");
  if (migration && !allowUpgrade) throw new Error("Schema upgrade requires --allow-schema-upgrade and a verified recovery plan. No files or services changed.");
  if (candidate===previous) {
    log("This commit is already running and healthy. No files or services changed.");
    return;
  }
  if (mode==="check") {
    log("Ready to attempt rollout. No files or services changed; no external or mail tests ran.");
    return;
  }
  await host.snapshot();
  const recheck = await host.check(candidate);
  const currentBackup=await matchingBackup();
  if (recheck.db!==live.db || recheck.version!==live.version || recheck.supported!==next.supported || recheck.stage!==live.stage ||
      recheck.environment!==live.environment || await host.activeEnvironment(previous)!==live.environment ||
      currentBackup.db!==live.db || currentBackup.identity!==expectedBackup.identity) {
    throw new Error("The pilot configuration or database changed while the snapshot was being taken. No release was selected.");
  }
  await host.select(candidate,previous);
  const matches = async (path, schema) => host.check(path).then(check=>check.stage===live.stage && check.db===live.db && check.version===schema &&
    check.supported===schema && check.environment===live.environment,()=>false);
  if (await host.start(candidate) && await matches(candidate,next.supported) && await host.activeEnvironment(candidate).catch(()=>null)===live.environment) {
    log("Activated and checked locally: "+commit+". Verify external HTTPS and sign-in separately.");
    return;
  }
  // Stop the new process before asking the previous runtime whether it can still read the live database.
  await host.stop();
  if (migration) throw new Error("Candidate failed during a schema-changing rollout. Service stopped; database and selected release preserved. Repair forward or follow verified recovery.");
  const compatible = await matches(previous,live.version);
  if (!compatible) throw new Error("Candidate failed and the prior release cannot safely read the current database. Service stopped; database and selected release preserved. Repair forward or follow verified recovery.");
  await host.select(previous,candidate);
  if (await host.start(previous) && await matches(previous,live.version) && await host.activeEnvironment(previous).catch(()=>null)===live.environment) {
    throw new Error("Candidate failed; the previous release is healthy again on the same database.");
  }
  await host.stop();
  throw new Error("Neither release passed the health check. Service stopped; database preserved.");
}

async function command(executable,args,timeout=15000) {
  try { return (await run(executable,args,{timeout,env:{PATH:"/usr/sbin:/usr/bin:/sbin:/bin",LC_ALL:"C"},maxBuffer:16384})).stdout.trim(); }
  catch { throw new Error(executable+" failed. Inspect the Memora units locally; no command output is relayed."); }
}
function systemctl(...args) { return command("systemctl",args,45000); }

async function rootOwned(path,kind,{mode}={}) {
  const stats = await lstat(path).catch(error=>{
    throw new Error((error.code==="ENOENT"?"Missing required path: ":"Unable to inspect required path: ")+path+".");
  });
  if (stats.uid!==0 || (kind==="directory"?!stats.isDirectory():!stats.isFile()) || (stats.mode&0o022)!==0 ||
      (mode!==undefined && ((stats.mode&0o777)!==mode || !stats.size))) throw new Error("Unexpected owner, type or permissions for "+path+".");
}

async function controllerCheck(path,env,code) {
  // Read EnvironmentFile through systemd, just like the real unit. Never source it as a shell script.
  return command("systemd-run",["--quiet","--wait","--pipe","--collect","--service-type=exec","--uid=memora","--gid=memora",
    "--property=EnvironmentFile="+env,"--property=WorkingDirectory="+path,"--property=PrivateNetwork=yes",
    "--property=ProtectSystem=strict","--property=ProtectHome=yes","--property=PrivateTmp=yes","--property=NoNewPrivileges=yes",
    "--property=RuntimeMaxSec=10s",runtime,"--input-type=module","-e",code]);
}

async function verifiedPid(path) {
  try {
    const pid = await systemctl("show","--property=MainPID","--value",service);
    if (!/^[1-9]\d*$/.test(pid) || await realpath("/proc/"+pid+"/cwd")!==path) return null;
    const result = await fetch("http://127.0.0.1:4173/healthz",{signal:AbortSignal.timeout(1200),redirect:"error"});
    return result.status===200 && await result.text()==="ok\n" && pid===await systemctl("show","--property=MainPID","--value",service) ? pid : null;
  } catch { return null; }
}

async function httpsHealthy() {
  try {
    return await command("curl",["--disable","--silent","--fail","--max-time","3","--noproxy","*","--resolve",
      new URL(site).hostname+":443:127.0.0.1",site+"/healthz"])==="ok";
  } catch { return false; }
}

const linux = {
  async inspect(commit,sha256) {
    for (const dir of ["/srv",base,releases,"/etc/memora"]) await rootOwned(dir,"directory");
    for (const path of [web,backup,"/etc/memora/backup-alert.env"]) await rootOwned(path,"file",{mode:0o600});
    if (!(await lstat(current)).isSymbolicLink()) throw new Error("The current release is not a symlink.");
    const previous = await realpath(current), candidate = join(releases,commit);
    if (!previous.startsWith(releases+"/") || !commitPattern.test(previous.slice(releases.length+1))) throw new Error("The current release is outside the dedicated release directory.");
    for (const path of new Set([previous,candidate])) {
      await rootOwned(path,"directory");
      await rootOwned(join(path,"src"),"directory");
      for (const file of ["server.js","runtime.js","store.js"]) await rootOwned(join(path,"src",file),"file");
    }
    const receipt = join(candidate,".memora-release");
    await rootOwned(receipt,"file");
    if ((await readFile(receipt,"utf8")).trim()!==commit+" "+sha256) throw new Error("The stated commit and digest do not match the staged receipt.");
    for (const unit of [service,"memora-backup.service",...timers.map(name=>name+".timer")]) {
      const installed = await systemctl("show","--property=FragmentPath","--value",unit);
      const dropIns = await systemctl("show","--property=DropInPaths","--value",unit);
      const outdated = await systemctl("show","--property=NeedDaemonReload","--value",unit);
      const template = join(candidate,"ops/tencent",unit);
      await rootOwned(template,"file");
      const expected = "/etc/systemd/system/"+unit;
      await rootOwned(expected,"file");
      if (installed!==expected || dropIns || outdated!=="no" || !(await readFile(expected)).equals(await readFile(template))) {
        throw new Error("Installed Memora unit differs from the staged template or requires a reload: "+unit+".");
      }
    }
    for (const name of timers) await systemctl("is-active","--quiet",name+".timer");
    if (!await verifiedPid(previous) || !await httpsHealthy()) throw new Error("Expected an already-running healthy Memora HTTPS pilot. Use the first-launch runbook instead.");
    return {previous,candidate};
  },
  async activeEnvironment(path) {
    const pid = await verifiedPid(path);
    if (!pid) throw new Error("The running release changed during rollout checks.");
    const raw = await readFile("/proc/"+pid+"/environ","utf8");
    const values = raw.split("\0").filter(item=>item.includes("=")).map(item=>[item.slice(0,item.indexOf("=")),item.slice(item.indexOf("=")+1)]);
    if (pid!==await verifiedPid(path)) throw new Error("The running service was replaced during rollout checks.");
    return environmentIdentity(Object.fromEntries(values));
  },
  async check(path) {
    return JSON.parse(await controllerCheck(path,web,`
      import { DatabaseSync } from 'node:sqlite';
      import { createHash } from 'node:crypto';
      import { realpathSync } from 'node:fs';
      import { runtimeConfig, privateDatabaseFile } from './src/runtime.js';
      import { databaseVersion, verifyDatabaseVersion } from './src/store.js';
      const c = runtimeConfig(process.env);
      if (!c.production || c.origin!==${JSON.stringify(site)} || c.host!=='127.0.0.1' || c.port!==4173 || !c.trustProxy || c.release.stage!=='pilot') throw Error('Pilot origin or listener mismatch');
      const p = realpathSync(c.dbPath);
      if (p!==c.dbPath || !/^\\/var\\/lib\\/memora\\/[a-zA-Z0-9_-]+\\.sqlite$/.test(p) || !privateDatabaseFile(p)) throw Error('Unexpected pilot database');
      const db = new DatabaseSync(p,{readOnly:true});
      try {
        const version = verifyDatabaseVersion(db);
        const row = db.prepare('SELECT id,stage FROM installation WHERE slot=1').get();
        if (!row?.id || row.stage!=='pilot') throw Error('Database stage or identity mismatch');
        const fingerprint = createHash('sha256').update(p+'\\0'+row.id).digest('hex');
        const environment = createHash('sha256').update(JSON.stringify(${JSON.stringify(webKeys)}.map(key=>process.env[key]??null))).digest('hex');
        console.log(JSON.stringify({stage:row.stage,db:fingerprint,version,supported:databaseVersion,environment,retentionCeiling:c.policy.backupDays}));
      } finally { db.close(); }
    `));
  },
  async backupTarget(path) {
    return JSON.parse(await controllerCheck(path,backup,`
      import { DatabaseSync } from 'node:sqlite';
      import { createHash } from 'node:crypto';
      import { realpathSync } from 'node:fs';
      import { localBackupPolicy } from './ops/backup-policy.js';
      const policy=localBackupPolicy(process.env);
      const p = realpathSync(process.env.DATABASE_PATH);
      if (p!==process.env.DATABASE_PATH || !/^\\/var\\/lib\\/memora\\/[a-zA-Z0-9_-]+\\.sqlite$/.test(p) || process.env.RELEASE_STAGE!=='pilot') throw Error('Backup target mismatch');
      const db = new DatabaseSync(p,{readOnly:true});
      try {
        const row = db.prepare('SELECT id,stage FROM installation WHERE slot=1').get();
        if (!row?.id || row.stage!=='pilot') throw Error('Backup stage or identity mismatch');
        console.log(JSON.stringify({...policy,db:createHash('sha256').update(p+'\\0'+row.id).digest('hex')}));
      } finally { db.close(); }
    `));
  },
  async snapshot() {
    const unit = "memora-backup.service";
    const timestamp = () => systemctl("show","--property=ExecMainStartTimestampMonotonic","--value",unit);
    const previous = await timestamp();
    // A slow snapshot is not killed at our client deadline. A failed/timed-out wait still aborts rollout.
    await command("systemctl",["start",unit],31*60*1000);
    const fresh = await timestamp();
    if (!/^[1-9]\d*$/.test(fresh) || fresh===previous || await systemctl("show","--property=Result","--value",unit)!=="success") {
      throw new Error("Could not confirm a newly completed encrypted snapshot; no release was selected.");
    }
  },
  async select(path,expected) {
    if (!(await lstat(current)).isSymbolicLink() || await realpath(current)!==expected) throw new Error("The current release link changed during rollout.");
    const dir = await mkdtemp(join(base,".switch-"));
    try {
      await symlink(path,join(dir,"current"));
      await rename(join(dir,"current"),current);
    } finally { await rm(dir,{recursive:true,force:true}); }
  },
  async start(path) {
    try {
      await systemctl("restart",service);
      for (let i=0;i<20;i++) {
        if (await verifiedPid(path) && await httpsHealthy()) return true;
        await delay(500);
      }
    } catch { /* The caller decides whether a same-database rollback is safe. */ }
    return false;
  },
  stop:()=>systemctl("stop",service),
};

if (process.argv[1]==="-") {
  try {
    const options = rolloutArgs(process.argv.slice(2));
    if (process.getuid()!==0) throw new Error("The rollout requires the dedicated host operator.");
    await rollout(options,linux);
  } catch (error) {
    console.error("Memora rollout stopped:",error.code||error.message);
    process.exitCode = 1;
  }
}
