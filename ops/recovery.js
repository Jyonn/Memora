import { DatabaseSync, backup } from "node:sqlite";
import { mkdir, mkdtemp, realpath, link, rm, stat } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { openStore, verifyDatabaseVersion } from "../src/store.js";

function check(db, label) {
  const results = db.prepare("PRAGMA quick_check").all();
  if (results.length!==1 || results[0].quick_check!=="ok" || db.prepare("PRAGMA foreign_key_check").get()) {
    throw new Error(label+" did not pass database integrity checks.");
  }
  const id = db.prepare("SELECT id FROM installation WHERE slot=1").get()?.id;
  if (!id) throw new Error(label+" has no installation identity.");
  return id;
}

export async function recover({snapshot, current, output}) {
  const sources = await Promise.all([snapshot,current].map(path=>realpath(path)));
  const [oldFile,newFile] = await Promise.all(sources.map(path=>stat(path)));
  if (oldFile.dev===newFile.dev && oldFile.ino===newFile.ino) throw new Error("A snapshot and a separate current authority are required.");
  const destination = resolve(output);
  process.umask(0o077);
  await mkdir(dirname(destination),{recursive:true,mode:0o700});
  const stage = await mkdtemp(join(dirname(destination),".memora-recover-"));
  let historical, authority, candidate;
  const stagedPath = join(stage,"candidate.sqlite");
  try {
    historical = new DatabaseSync(sources[0],{readOnly:true});
    authority = new DatabaseSync(sources[1],{readOnly:true});
    verifyDatabaseVersion(historical);
    verifyDatabaseVersion(authority);
    const historicalId = check(historical,"Snapshot");
    if (historicalId!==check(authority,"Current authority")) throw new Error("Snapshot and current authority are from different installations.");
    await backup(historical,stagedPath);
    historical.close();
    historical = undefined;
    const schema = openStore(stagedPath);
    schema.close();
    candidate = new DatabaseSync(stagedPath);
    candidate.exec("PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON;");
    const authorityUri = pathToFileURL(sources[1]);
    authorityUri.searchParams.set("mode","ro");
    candidate.prepare("ATTACH DATABASE ? AS policy").run(authorityUri.href);
    if (candidate.prepare("SELECT id FROM policy.installation WHERE slot=1").get()?.id!==historicalId) {
      throw new Error("The current authority changed during recovery.");
    }
    const live = candidate.prepare("PRAGMA policy.table_info(spaces)").all().some(column=>column.name==="deleted_at") ? "active_spaces" : "spaces";
    const photoColumns = new Set(candidate.prepare("PRAGMA policy.table_info(photos)").all().map(column=>column.name));
    const photoPosition = photoColumns.has("position") ? "current.position" : "NULL";
    const photoDescription = photoColumns.has("description") ? "current.description" : "''";
    const moderationRevision = candidate.prepare("PRAGMA policy.table_info(memories)").all().some(column=>column.name==="moderation_revision") ?
      "current.moderation_revision" : "0";
    const reportDelivery = candidate.prepare("SELECT 1 FROM policy.sqlite_schema WHERE type='table' AND name='report_delivery'").get() ?
      "INSERT INTO report_delivery SELECT current.* FROM policy.report_delivery current JOIN reports report ON report.id=current.report;" : "";
    const reportPhotos = candidate.prepare("SELECT 1 FROM policy.sqlite_schema WHERE type='table' AND name='report_photos'").get() ?
      "INSERT INTO report_photos SELECT current.* FROM policy.report_photos current JOIN reports report ON report.id=current.report;" : "";
    const notInSnapshot = candidate.prepare(`
      SELECT
        (SELECT count(*) FROM policy.${live} new WHERE NOT EXISTS(SELECT 1 FROM active_spaces old WHERE old.id=new.id)) AS spaces,
        (SELECT count(*) FROM policy.photos new JOIN policy.${live} s ON s.id=new.space WHERE NOT EXISTS(SELECT 1 FROM photos old JOIN active_spaces o ON o.id=old.space WHERE old.id=new.id AND old.space=new.space)) AS photos,
        (SELECT count(*) FROM policy.memories new JOIN policy.${live} s ON s.id=new.space WHERE NOT EXISTS(SELECT 1 FROM memories old JOIN active_spaces o ON o.id=old.space WHERE old.id=new.id AND old.space=new.space)) AS memories
    `).get();
    candidate.exec(`
      BEGIN IMMEDIATE;
      DELETE FROM frienden_unlinks;
      DELETE FROM sessions;
      DELETE FROM codes;
      DELETE FROM frienden_attempts;
      DELETE FROM invites;
      DELETE FROM invite_creations;
      DELETE FROM handovers;
      DELETE FROM collaborations;
      DELETE FROM story_drafts;
      DELETE FROM memory_submissions;
      DELETE FROM photo_uploads;
      DELETE FROM space_creations;
      DELETE FROM report_submissions;
      DELETE FROM limits;
      DELETE FROM lights;
      DELETE FROM cleanup_checkpoint;
      DELETE FROM spaces WHERE deleted_at IS NOT NULL OR NOT EXISTS(SELECT 1 FROM policy.${live} current WHERE current.id=spaces.id);
      UPDATE spaces AS space SET
        owner=current.owner,name=current.name,years=current.years,story=current.story,visibility='private',
        revision=max(space.revision,current.revision)+1,scope_revision=max(space.scope_revision,current.scope_revision)+1
      FROM policy.${live} current WHERE current.id=space.id;
      DELETE FROM photos WHERE NOT EXISTS(SELECT 1 FROM policy.photos current WHERE current.id=photos.id AND current.space=photos.space);
      UPDATE photos AS photo SET caption=current.caption,description=${photoDescription},cover=current.cover,position=${photoPosition}
        FROM policy.photos current WHERE current.id=photo.id AND current.space=photo.space;
      UPDATE photos AS photo SET cover=1 WHERE id=(SELECT first.id FROM photos first WHERE first.space=photo.space ORDER BY coalesce(first.position,first.created),first.created,first.id LIMIT 1)
        AND NOT EXISTS(SELECT 1 FROM photos chosen WHERE chosen.space=photo.space AND chosen.cover=1);
      DELETE FROM memories WHERE NOT EXISTS(SELECT 1 FROM policy.memories current WHERE current.id=memories.id AND current.space=memories.space);
      UPDATE memories AS memory SET author=current.author,body=current.body,approved=current.approved,receipt=current.receipt,
        moderation_revision=max(memory.moderation_revision,${moderationRevision})+1
        FROM policy.memories current WHERE current.id=memory.id AND current.space=memory.space;
      DELETE FROM restrictions;
      INSERT INTO restrictions SELECT current.* FROM policy.restrictions current JOIN spaces space ON space.id=current.space;
      DELETE FROM report_reviews;
      DELETE FROM reports;
      INSERT INTO reports SELECT current.* FROM policy.reports current JOIN spaces space ON space.id=current.space;
      INSERT INTO report_reviews SELECT current.* FROM policy.report_reviews current JOIN reports report ON report.id=current.report;
      ${reportDelivery}
      ${reportPhotos}
      DELETE FROM frienden_accounts;
      DELETE FROM accounts;
      INSERT INTO accounts SELECT email FROM policy.accounts;
      INSERT INTO frienden_accounts SELECT subject,email FROM policy.frienden_accounts;
      COMMIT;
    `);
    candidate.exec("DETACH DATABASE policy; PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode=DELETE;");
    // Drop freed pages containing deleted material from the generated database.
    candidate.exec("VACUUM");
    check(candidate,"Recovered database");
    const counts = candidate.prepare("SELECT (SELECT count(*) FROM spaces) AS spaces, (SELECT count(*) FROM photos) AS photos, (SELECT count(*) FROM memories) AS memories").get();
    candidate.close();
    candidate = undefined;
    // A private staged file is published without allowing the output to replace a file.
    await link(stagedPath,destination);
    return {...counts,notInSnapshot:{...notInSnapshot}};
  } finally {
    candidate?.close();
    authority?.close();
    historical?.close();
    await rm(stage,{recursive:true,force:true});
  }
}
