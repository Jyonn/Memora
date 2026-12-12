import { createHash, randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { DeliveryError, makeMailer } from "../src/mail.js";
import { emailField } from "../src/security.js";

const jobs = new Map([
  ["memora-backup.service",["加密备份","核对本地最新归档、磁盘空间和加密配置。"]],
  ["memora-backup-prune.service",["归档到期清理","核对保留期限和目录权限。不要人工删除尚未核对的归档。"]],
  ["memora-backup-audit.service",["归档健康检查","核对最近备份时间、独立备份日期、过期归档和异地副本。"]],
  ["memora-deletion-check.service",["删除清理检查","核对空间清理队列、念归服务和数据库日志。不要手动移除 SQLite 日志文件。"]],
  ["--test-alert",["值守通知演练","这是发件演练，不表示备份失败。请在收件箱确认。"]],
]);

export function alertConfig(env) {
  const {RELEASE_STAGE:stage,BACKUP_ALERT_KEY:key,BACKUP_ALERT_FROM:from,BACKUP_ALERT_SITE:site} = env;
  if (!/^(?:pilot|public)$/.test(stage||"")) throw new Error("Set the alert release stage.");
  if (!/^[a-z0-9][a-z0-9.-]{2,79}$/.test(site||"")) throw new Error("Set BACKUP_ALERT_SITE to an independent installation label.");
  if (!key || /\s/.test(key)) throw new Error("Set BACKUP_ALERT_KEY to the send-only key.");
  if (!from || /[\r\n]/.test(from)) throw new Error("Set a verified BACKUP_ALERT_FROM address.");
  const sender = from.match(/^[^<>]+<([^<>]+)>$/)?.[1] || from;
  let to;
  try {
    emailField(new URLSearchParams({email:sender}));
    to = emailField(new URLSearchParams({email:env.BACKUP_ALERT_TO||""}));
  } catch { throw new Error("Set verified sender and on-call mailbox addresses for backup alerts."); }
  return {stage,site,key,from,to};
}

export async function sendBackupAlert({job,config,now = Date.now(),send = makeMailer(config)}) {
  const alert = jobs.get(job);
  if (!alert) throw new Error("Unknown backup alert source.");
  if (!Number.isFinite(now)) throw new Error("Invalid alert clock.");
  const test = job==="--test-alert";
  // Keep the key and message body identical across repeated failures in a fixed six-hour window.
  const bucket = test ? randomUUID() : Math.floor(now/21600000);
  const key = createHash("sha256").update(JSON.stringify([config.site,config.stage,config.to,config.from,job,bucket])).digest("hex");
  await send(config.to,"念归 · "+alert[0]+(test?"":"需要关注"),["环境："+config.site+"（"+config.stage+"）",alert[1],
    "此通知不包含用户内容。请在念归服务器的任务状态中核对结果。"].join("\n"),{idempotencyKey:"memora-backup/"+key});
  return {providerAccepted:true,inboxVerified:false,test};
}

if (import.meta.url===pathToFileURL(process.argv[1]||".").href) {
  try {
    if (process.argv.length!==3 || !jobs.has(process.argv[2])) throw new Error("Specify a supported failed backup unit or --test-alert to send an on-call probe.");
    console.log(JSON.stringify(await sendBackupAlert({job:process.argv[2],config:alertConfig(process.env)})));
  } catch (error) {
    console.error("Backup alert failed:",error instanceof DeliveryError ? error.category : error.message);
    process.exitCode = 1;
  }
}
