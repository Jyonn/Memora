import { auditArchives } from "./sealed.js";

try {
  const {BACKUP_DIRECTORY:destination,RELEASE_STAGE:stage,BACKUP_KEEP_DAYS:keep,
    BACKUP_MAX_AGE_HOURS:age = "30",BACKUP_MIN_COPIES:copies = "2"} = process.env;
  const result = await auditArchives({destination,stage,keepDays:Number(keep),maxAgeHours:Number(age),minCopies:Number(copies)});
  console.log(JSON.stringify(result));
  if (!result.healthy) process.exitCode = 1;
} catch (error) {
  console.error("Backup health check failed:",error.code||error.message);
  process.exitCode = 1;
}
