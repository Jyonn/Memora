import { DatabaseSync, backup } from "node:sqlite";
import { mkdir, open, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const source = resolve(process.env.DATABASE_PATH || "data/memora.sqlite");
if (!process.argv[2]) throw new Error("Usage: npm run backup -- /secure/backups/memora-YYYY-MM-DD.sqlite");
const output = resolve(process.argv[2]);
if (source===output) throw new Error("The backup must not overwrite the live database.");
process.umask(0o077);
await mkdir(dirname(output),{recursive:true,mode:0o700});
const reservation = await open(output,"wx",0o600);
await reservation.close();
let db;
let check;
try {
  db = new DatabaseSync(source,{readOnly:true});
  await backup(db,output);
  check = new DatabaseSync(output,{readOnly:true});
  const errors = check.prepare("PRAGMA integrity_check").all();
  if (errors.length!==1 || errors[0].integrity_check!=="ok") throw new Error("Backup integrity check failed.");
  if (!check.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='spaces'").get()) throw new Error("Not a Memora database.");
  console.log("Backup created and checked: "+output);
} catch (error) {
  await rm(output,{force:true});
  throw error;
} finally {
  check?.close();
  db?.close();
}
