import { DeliveryError, makeMailer } from "../src/mail.js";
import { emailField } from "../src/security.js";
import { runtimeConfig } from "../src/runtime.js";

try {
  const env = process.env;
  if (process.argv.length!==3 || process.argv[2]!=="--send-test") throw new Error("Use --send-test to confirm sending one real test message.");
  const config = runtimeConfig(env);
  if (!config.production) throw new Error("Load the intended production environment first.");
  let to;
  try { to = emailField(new URLSearchParams({email:env.MAIL_PROBE_TO||""})); }
  catch { throw new Error("Set MAIL_PROBE_TO to one approved test mailbox."); }
  if (config.release.stage==="pilot" && !config.release.pilotOrganizers.has(to)) throw new Error("The test mailbox must be an enrolled pilot organizer.");
  const send = makeMailer({key:env.MAIL_API_KEY,from:env.MAIL_FROM});
  const id = await send(to,"念归发件验收（无需操作）","这是一封念归部署验收邮件，不包含登录验证码或纪念资料。请确认是否进入收件箱。若非预期收到，可直接忽略。");
  console.log(JSON.stringify({providerAccepted:true,inboxVerified:false,messageId:id}));
} catch (error) {
  console.error("Mail check failed:",error instanceof DeliveryError ? error.category : error.message);
  process.exitCode = 1;
}
