import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { link, mkdtemp, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import { pathToFileURL } from "node:url";

const run = promisify(execFile);
const files = [
  "package.json", "package-lock.json",
  "public/app.js", "public/styles.css", "public/assets/archive-canal-small.webp", "public/assets/archive-canal.webp",
  "public/assets/archive-table.webp", "public/assets/evening-lamp.webp", "public/assets/mark.svg",
  "public/assets/windowsill-small.webp", "public/assets/windowsill.webp", "public/assets/winter-lake.webp",
  "public/assets/zhou-portrait.webp", "public/assets/zhou-portrait-small.webp",
  "src/archive.js", "src/example.js", "src/frienden.js", "src/mail.js", "src/photos.js", "src/release.js", "src/report-delivery.js", "src/runtime.js", "src/security.js",
  "src/server.js", "src/store.js", "src/story-drafts.js", "src/views.js", "src/yearbook.js",
  "ops/audit-backups.js", "ops/backup-alert.js", "ops/backup-policy.js", "ops/backup-sealed.js", "ops/check-config.js", "ops/check-deletions.js", "ops/check-frienden.js",
  "ops/check-mail.js", "ops/preflight.js", "ops/prune-backups.js", "ops/recovery.js", "ops/reports.js",
  "ops/restore-sealed.js", "ops/sealed.js",
  "ops/tencent/memora.service", "ops/tencent/memora.nginx.conf", "ops/tencent/memora-backup-alert@.service",
  "ops/tencent/memora-backup-audit.service", "ops/tencent/memora-backup-audit.timer", "ops/tencent/memora-backup-prune.service",
  "ops/tencent/memora-backup-prune.timer", "ops/tencent/memora-backup.service", "ops/tencent/memora-backup.timer",
  "ops/tencent/memora-deletion-check.service", "ops/tencent/memora-deletion-check.timer", "ops/tencent/single-copy.conf",
];

export async function packageRelease({output, revision = "HEAD", cwd}) {
  if (!output || (revision!=="HEAD" && !/^[\da-f]{40}$/.test(revision))) throw new Error("Provide an output path and HEAD or a full commit hash.");
  const {stdout} = await run("git",["rev-parse","--verify",revision+"^{commit}"],{cwd});
  const commit = stdout.trim();
  const tree = await run("git",["ls-tree","-z","-r",commit,"--",...files],{cwd});
  const entries = tree.stdout.split("\0").filter(Boolean);
  if (entries.length!==files.length || entries.some(entry=>!/^100(?:644|755) blob [\da-f]+\t/.test(entry))) throw new Error("Release paths must be committed regular files.");
  const target = resolve(output);
  const staging = await mkdtemp(join(dirname(target),".memora-release-"));
  try {
    const staged = join(staging,"release.tar");
    const hash = createHash("sha256");
    const archive = spawn("git",["-c","tar.umask=0022","archive","--format=tar",commit,"--",...files],{cwd,stdio:["ignore","pipe","ignore"]});
    const complete = new Promise((yes,no)=>{
      archive.once("error",no);
      archive.once("close",code=>code===0?yes():no(new Error("Git did not finish creating the release archive.")));
    });
    const write = pipeline(archive.stdout,async function* (source) {
      for await (const chunk of source) { hash.update(chunk); yield chunk; }
    },createWriteStream(staged,{flags:"wx",mode:0o600}));
    await Promise.all([complete,write]);
    await link(staged,target);
    return {commit,sha256:hash.digest("hex"),files:entries.length};
  } finally { await rm(staging,{force:true,recursive:true}); }
}

if (import.meta.url===pathToFileURL(process.argv[1]||".").href) {
  try {
    const [output,revision,...extra] = process.argv.slice(2);
    if (extra.length) throw new Error("Usage: npm run package:release -- /path/to/memora.tar [COMMIT]");
    console.log(JSON.stringify(await packageRelease({output,revision})));
  } catch (error) {
    console.error("Release packaging failed:",error.code||error.message);
    process.exitCode = 1;
  }
}
