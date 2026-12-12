import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFile } from "node:fs/promises";

if (process.argv.length!==2) {
  console.error("Usage: npm run check:tencent-launch");
  process.exit(2);
}
try {
  const script = await readFile(new URL("./tencent/check-launch.sh",import.meta.url),"utf8");
  const quoted = "'"+script.replaceAll("'","'\\''")+"'";
  const remote = spawn("ssh",["-o","BatchMode=yes","-o","StrictHostKeyChecking=yes","-o","ConnectTimeout=8","tencent",
    "sudo -n bash -c "+quoted],{stdio:["ignore","inherit","inherit"]});
  const [code] = await once(remote,"exit");
  if (code!==0 && code!==1) console.error("Tencent launch inventory could not be completed.");
  process.exitCode = code===0 || code===1 ? code : 2;
} catch (error) {
  console.error("Tencent launch inventory failed:",error.code||error.name);
  process.exitCode = 2;
}
