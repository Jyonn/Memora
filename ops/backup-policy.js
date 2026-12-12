import { createHash } from "node:crypto";

export function localBackupPolicy(env) {
  const {BACKUP_KEEP_DAYS:days,BACKUP_RECIPIENT:recipient,RELEASE_STAGE:stage}=env;
  if (!/^[1-9]\d{0,2}$/.test(days||"")||Number(days)>365) throw new Error("Set BACKUP_KEEP_DAYS to an integer from 1 to 365.");
  if (!/^age1[023456789acdefghjklmnpqrstuvwxyz]{58}$/.test(recipient||"")) throw new Error("Set BACKUP_RECIPIENT to one native age public recipient.");
  if (!["pilot","public"].includes(stage)) throw new Error("Set the backup release stage.");
  return {keepDays:Number(days),identity:createHash("sha256").update(JSON.stringify([stage,days,recipient])).digest("hex")};
}
