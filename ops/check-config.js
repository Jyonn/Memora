import { DatabaseSync } from "node:sqlite";
import { privateDatabaseFile, runtimeConfig } from "../src/runtime.js";
import { verifyDatabaseVersion } from "../src/store.js";

function verifyDatabase(path,stage) {
  if (!privateDatabaseFile(path)) return "new";
  let db;
  try {
    db = new DatabaseSync(path,{readOnly:true});
    verifyDatabaseVersion(db);
    const table = name => db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
    if (!table("installation")) throw new Error("Existing database has no release identity.");
    const row = db.prepare("SELECT stage FROM installation WHERE slot=1").get();
    if (!row?.stage || row.stage!==stage) throw new Error("Existing database belongs to another or unassigned release stage.");
    return "matching";
  } finally { db?.close(); }
}

try {
  const config = runtimeConfig(process.env);
  if (!config.production) throw new Error("Check the intended production environment with NODE_ENV=production.");
  const database = verifyDatabase(config.dbPath,config.release.stage);
  console.log(JSON.stringify({
    configuration:"ok",stage:config.release.stage,origin:config.origin,database,
    organizerCount:config.release.pilotOrganizers?.size || 0,
    friendenConfigured:Boolean(config.frienden),trustedProxy:config.trustProxy,
    networkChecksRun:false,
  }));
} catch (err) {
  console.error("Configuration check failed:",err.code ? "Unable to inspect database configuration ("+err.code+")." : err.message);
  process.exitCode = 1;
}
