import { pruneArchives } from "./sealed.js";

const [mode,...other] = process.argv.slice(2);
try {
  if (other.length || !["--dry-run","--prune"].includes(mode)) throw new Error("Use --dry-run to inspect or --prune to remove expired archives.");
  const {BACKUP_DIRECTORY:destination,RELEASE_STAGE:stage,BACKUP_KEEP_DAYS:raw} = process.env;
  if (!/^[1-9]\d{0,2}$/.test(raw||"")) throw new Error("Set BACKUP_KEEP_DAYS to the retention threshold.");
  const result = await pruneArchives({destination,stage,keepDays:Number(raw),dryRun:mode==="--dry-run"});
  console.log(JSON.stringify(result));
  if (result.skipped) process.exitCode = 1;
} catch (error) {
  console.error("Backup retention check failed:",error.code||error.message);
  process.exitCode = 1;
}
