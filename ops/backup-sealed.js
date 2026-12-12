import { prepareBackupDestination, seal } from "./sealed.js";

process.umask(0o077);
const env = process.env;
try {
  await prepareBackupDestination(env.BACKUP_DIRECTORY);
  console.log(JSON.stringify(await seal({source:env.DATABASE_PATH,destination:env.BACKUP_DIRECTORY,
    scratch:env.BACKUP_SCRATCH,recipient:env.BACKUP_RECIPIENT,stage:env.RELEASE_STAGE,keepDays:Number(env.BACKUP_KEEP_DAYS)})));
} catch (error) {
  console.error("Encrypted backup failed:",error.code||error.message);
  process.exitCode = 1;
}
