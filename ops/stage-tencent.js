import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, open, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { packageRelease } from "./package-release.js";

const [revision = "HEAD", ...extra] = process.argv.slice(2);
if (extra.length || (revision!=="HEAD" && !/^[a-f\d]{40}$/.test(revision))) {
  console.error("Usage: npm run stage:tencent -- [HEAD or full commit hash]");
  process.exit(2);
}

const scratch = await mkdtemp(join(tmpdir(),"memora-tencent-"));
try {
  const archive = join(scratch,"release.tar");
  const {commit,sha256} = await packageRelease({output:archive,revision});
  const script = await readFile(new URL("./tencent/stage-release.sh",import.meta.url),"utf8");
  const quoted = "'"+script.replaceAll("'","'\\''")+"'";
  const input = await open(archive,"r");
  try {
    console.log("Staging "+commit+" (SHA-256 "+sha256+")");
    // Use the existing Tencent SSH alias and require known-host verification.
    const server = spawn("ssh",["-o","BatchMode=yes","-o","StrictHostKeyChecking=yes","-o","ConnectTimeout=8","tencent",
      "bash -c "+quoted+" -- "+commit+" "+sha256],{stdio:[input.fd,"inherit","inherit"]});
    const [code] = await once(server,"exit");
    if (code!==0) throw new Error("Remote staging did not confirm success.");
  } finally { await input.close(); }
} catch (error) {
  console.error("Tencent staging failed:",error.code||error.message);
  process.exitCode = 1;
} finally { await rm(scratch,{recursive:true,force:true}); }
