import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { rolloutArgs } from "./tencent/rollout.js";

try {
  const args = process.argv.slice(2);
  rolloutArgs(args);
  const script = await readFile(new URL("./tencent/rollout.js",import.meta.url),"utf8");
  // The arguments above are restricted to literals and hexadecimal strings, not shell input.
  const command = "sudo -n /usr/bin/flock -n /srv/memora /opt/memora/node/bin/node --input-type=module - "+args.join(" ");
  const remote = spawn("ssh",["-o","BatchMode=yes","-o","StrictHostKeyChecking=yes","-o","ConnectTimeout=8","tencent",command],
    {stdio:["pipe","inherit","inherit"]});
  remote.stdin.on("error",()=>{});
  remote.stdin.end(script);
  const [code] = await once(remote,"exit");
  process.exitCode = code===0?0:1;
} catch (error) {
  console.error("Tencent rollout:",error.code||error.message);
  process.exitCode = 1;
}
