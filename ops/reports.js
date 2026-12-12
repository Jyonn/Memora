import { DatabaseSync } from "node:sqlite";
import { resolve } from "node:path";

const [command,id] = process.argv.slice(2);
const validId = /^[A-Za-z\d_-]{16}$/;
if (!["list","review","restrict","release"].includes(command) || (command!=="list" && !validId.test(id||""))) {
  throw new Error("Usage: npm run reports -- list | review REPORT_ID | restrict SPACE_ID | release SPACE_ID");
}
const db = new DatabaseSync(resolve(process.env.DATABASE_PATH||"data/memora.sqlite"),{readOnly:command==="list"});
try {
  db.exec("PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;");
  if (command==="list") {
    const reports = db.prepare("SELECT r.id,r.space,r.reason,r.created FROM reports r JOIN active_spaces s ON s.id=r.space LEFT JOIN report_reviews v ON r.id=v.report WHERE v.report IS NULL ORDER BY r.created LIMIT 100").all();
    console.log(JSON.stringify(reports,null,2));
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
      if (!db.prepare("UPDATE spaces SET visibility='private',scope_revision=scope_revision+1 WHERE id=? AND deleted_at IS NULL").run(id).changes) throw new Error("Space not found.");
      db.prepare("INSERT OR IGNORE INTO restrictions VALUES(?,?)").run(id,Date.now());
      const {changes} = db.prepare("DELETE FROM invites WHERE space=?").run(id);
      db.prepare("DELETE FROM collaborations WHERE space=?").run(id);
      db.exec("COMMIT");
      console.log("Space is now private; revoked invites: "+changes);
    } catch(error) { db.exec("ROLLBACK"); throw error; }
  }
} finally { db.close(); }
