import { isAbsolute } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { privateDatabaseFile } from "../src/runtime.js";
import { deletionCleanupStatus, verifyDatabaseVersion } from "../src/store.js";

let db;
try {
  const {DATABASE_PATH:path,RELEASE_STAGE:stage} = process.env;
  if (!path || !isAbsolute(path) || !["pilot","public"].includes(stage)) {
    throw new Error("Set the intended absolute DATABASE_PATH and RELEASE_STAGE.");
  }
  if (!privateDatabaseFile(path)) throw new Error("The intended database does not exist.");
  db = new DatabaseSync(path,{readOnly:true});
  verifyDatabaseVersion(db);
  db.exec("PRAGMA query_only=ON; PRAGMA busy_timeout=1000");
  if (db.prepare("SELECT stage FROM installation WHERE slot=1").get()?.stage!==stage) {
    throw new Error("The database belongs to a different or unassigned release stage.");
  }
  const result = deletionCleanupStatus({get:sql=>db.prepare(sql).get()});
  console.log(JSON.stringify(result));
  if (!result.healthy) process.exitCode = 1;
} catch (error) {
  console.error("Deletion cleanup check failed:",error.code||error.message);
  process.exitCode = 1;
} finally {
  db?.close();
}
