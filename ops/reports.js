import { DatabaseSync } from "node:sqlite";
import { resolve } from "node:path";
import { verifyDatabaseVersion } from "../src/store.js";
import { reportRetryWindow } from "../src/report-delivery.js";

const [command,id,...extra] = process.argv.slice(2);
const validId = /^[A-Za-z\d_-]{16}$/;
const noId = ["list","delivery-status"].includes(command);
const readOnly = noId || command==="show";
if (extra.length || (!noId && !["show","review","restrict-report","restrict","release"].includes(command)) ||
    (noId ? id!==undefined : !validId.test(id||""))) {
  throw new Error("Usage: npm run reports -- list | delivery-status | show REPORT_ID | review REPORT_ID | restrict-report REPORT_ID | restrict SPACE_ID | release SPACE_ID");
}
const db = new DatabaseSync(resolve(process.env.DATABASE_PATH||"data/memora.sqlite"),{readOnly});
try {
  verifyDatabaseVersion(db);
  db.exec("PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;");
  if (command==="list") {
    const reports = db.prepare(`SELECT r.id,r.created,s.visibility,
      EXISTS(SELECT 1 FROM restrictions x WHERE x.space=s.id) AS restricted
      FROM reports r JOIN active_spaces s ON s.id=r.space LEFT JOIN report_reviews v ON r.id=v.report
      WHERE v.report IS NULL ORDER BY r.created,r.id LIMIT 100`).all();
    console.log(JSON.stringify(reports,null,2));
  } else if (command==="show") {
    const scoped = db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='report_photos'").get();
    const report = db.prepare(`SELECT r.id,r.space,r.reason,r.created,s.visibility,v.reviewed,
      ${scoped?"rp.photo, CASE WHEN rp.photo IS NOT NULL THEN p.id IS NOT NULL END AS photoAvailable,":""}
      EXISTS(SELECT 1 FROM restrictions x WHERE x.space=s.id) AS restricted
      FROM reports r JOIN active_spaces s ON s.id=r.space LEFT JOIN report_reviews v ON r.id=v.report
      ${scoped?"LEFT JOIN report_photos rp ON rp.report=r.id LEFT JOIN photos p ON p.id=rp.photo AND p.space=r.space":""}
      WHERE r.id=?`).get(id);
    if (!report) throw new Error("Report not found.");
    // Display bidirectional formatting controls as escapes in the operator's terminal.
    console.log(JSON.stringify(report,null,2).replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,
      character=>"\\u"+character.charCodeAt(0).toString(16).padStart(4,"0")));
  } else if (command==="delivery-status") {
    const now = Date.now();
    const result = db.prepare(`SELECT
      count(CASE WHEN d.accepted IS NOT NULL THEN 1 END) AS accepted,
      count(CASE WHEN d.report IS NOT NULL AND d.accepted IS NULL AND (d.first_attempt IS NULL OR d.first_attempt>?) THEN 1 END) AS pending,
      count(CASE WHEN d.report IS NOT NULL AND d.accepted IS NULL AND d.first_attempt<=? THEN 1 END) AS needsReview,
      count(CASE WHEN d.report IS NULL THEN 1 END) AS notQueued
      FROM reports r JOIN active_spaces s ON s.id=r.space LEFT JOIN report_delivery d ON d.report=r.id
      WHERE NOT EXISTS (SELECT 1 FROM report_reviews v WHERE v.report=r.id)`).get(now-reportRetryWindow,now-reportRetryWindow);
    console.log(JSON.stringify(result));
    if (result.needsReview || result.notQueued) process.exitCode = 1;
  } else if (command==="review") {
    const record = db.prepare("SELECT 1 FROM reports r JOIN active_spaces s ON s.id=r.space WHERE r.id=?").get(id);
    if (!record) throw new Error("Report not found.");
    db.prepare("INSERT OR IGNORE INTO report_reviews VALUES(?,?)").run(id,Date.now());
    console.log("Report marked reviewed: "+id);
  } else if (command==="release") {
    if (!db.prepare("DELETE FROM restrictions WHERE space IN (SELECT id FROM active_spaces WHERE id=?)").run(id).changes) throw new Error("No sharing restriction found.");
    console.log("Sharing restriction released; space remains private: "+id);
  } else {
    db.exec("BEGIN IMMEDIATE");
    try {
      const space = command==="restrict-report" ?
        db.prepare(`SELECT r.space FROM reports r JOIN active_spaces s ON s.id=r.space
          WHERE r.id=? AND NOT EXISTS (SELECT 1 FROM report_reviews v WHERE v.report=r.id)`).get(id)?.space : id;
      if (!space) throw new Error("Open report not found. No sharing was changed.");
      if (!db.prepare("UPDATE spaces SET visibility='private',scope_revision=scope_revision+1 WHERE id=? AND deleted_at IS NULL").run(space).changes) throw new Error("Space not found.");
      db.prepare("INSERT OR IGNORE INTO restrictions VALUES(?,?)").run(space,Date.now());
      const {changes} = db.prepare("DELETE FROM invites WHERE space=?").run(space);
      db.prepare("DELETE FROM collaborations WHERE space=?").run(space);
      db.exec("COMMIT");
      console.log("Space is now private; revoked invites: "+changes);
    } catch(error) { db.exec("ROLLBACK"); throw error; }
  }
} finally { db.close(); }
