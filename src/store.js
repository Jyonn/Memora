import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";

export const databaseVersion = 6;

export function verifyDatabaseVersion(db) {
  const version = db.prepare("PRAGMA user_version").get().user_version;
  if (version<0 || version>databaseVersion) throw new Error("Database requires a newer Memora release. Do not start an older application on it.");
  return version;
}

function initialize(db) {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA secure_delete = ON;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS installation (
      slot INTEGER PRIMARY KEY CHECK(slot=1), id TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS codes (
      email TEXT PRIMARY KEY, digest TEXT NOT NULL, issued INTEGER NOT NULL,
      expires INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS login_flows (
      digest TEXT PRIMARY KEY, email TEXT NOT NULL REFERENCES codes(email) ON DELETE CASCADE,
      destination TEXT NOT NULL, expires INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS login_flow_email ON login_flows(email);
    CREATE TABLE IF NOT EXISTS sessions (
      digest TEXT PRIMARY KEY, email TEXT NOT NULL, expires INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS session_account ON sessions(email,expires);
    CREATE TABLE IF NOT EXISTS spaces (
      id TEXT PRIMARY KEY, owner TEXT NOT NULL, name TEXT NOT NULL,
      years TEXT NOT NULL, story TEXT NOT NULL,
      visibility TEXT NOT NULL CHECK (visibility IN ('private','public')),
      created INTEGER NOT NULL, revision INTEGER NOT NULL DEFAULT 1,
      scope_revision INTEGER NOT NULL DEFAULT 1
    );
    CREATE INDEX IF NOT EXISTS space_owner ON spaces(owner, created);
    CREATE TABLE IF NOT EXISTS cleanup_checkpoint (
      slot INTEGER PRIMARY KEY CHECK(slot=1), pending_since INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS space_creations (
      digest TEXT PRIMARY KEY, content_proof TEXT NOT NULL,
      space TEXT REFERENCES spaces(id) ON DELETE SET NULL, expires INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS space_creation_expiry ON space_creations(expires);
    CREATE TABLE IF NOT EXISTS accounts (email TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS story_drafts (
      account TEXT NOT NULL REFERENCES accounts(email), scope TEXT NOT NULL, version TEXT NOT NULL,
      revision INTEGER NOT NULL, name TEXT NOT NULL, years TEXT NOT NULL, story TEXT NOT NULL, expires INTEGER NOT NULL,
      PRIMARY KEY(account,scope)
    );
    CREATE TABLE IF NOT EXISTS frienden_accounts (
      subject TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE REFERENCES accounts(email)
    );
    CREATE TABLE IF NOT EXISTS frienden_attempts (
      digest TEXT PRIMARY KEY, state TEXT NOT NULL, verifier TEXT NOT NULL,
      account TEXT NOT NULL, destination TEXT NOT NULL, expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS frienden_unlinks (
      session TEXT PRIMARY KEY REFERENCES sessions(digest) ON DELETE CASCADE,
      subject TEXT NOT NULL, digest TEXT NOT NULL, issued INTEGER NOT NULL,
      expires INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS handovers (
      id TEXT PRIMARY KEY, space TEXT NOT NULL UNIQUE REFERENCES spaces(id) ON DELETE CASCADE,
      sender TEXT NOT NULL, recipient TEXT NOT NULL, expires INTEGER NOT NULL, proof TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS handover_recipient ON handovers(recipient, expires);
    CREATE TABLE IF NOT EXISTS collaborations (
      id TEXT PRIMARY KEY, space TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
      sender TEXT NOT NULL, recipient TEXT NOT NULL, created INTEGER NOT NULL,
      expires INTEGER NOT NULL, proof TEXT NOT NULL, accepted INTEGER NOT NULL DEFAULT 0,
      UNIQUE(space,recipient)
    );
    CREATE INDEX IF NOT EXISTS collaboration_recipient ON collaborations(recipient,accepted,expires);
    CREATE TABLE IF NOT EXISTS restrictions (
      space TEXT PRIMARY KEY REFERENCES spaces(id) ON DELETE CASCADE, created INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS invites (
      id TEXT PRIMARY KEY, digest TEXT UNIQUE NOT NULL,
      space TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE, expires INTEGER NOT NULL,
      label TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS invite_space ON invites(space);
    CREATE INDEX IF NOT EXISTS invite_expiry ON invites(expires);
    CREATE TABLE IF NOT EXISTS invite_creations (
      digest TEXT PRIMARY KEY, content_proof TEXT NOT NULL,
      invite TEXT REFERENCES invites(id) ON DELETE SET NULL, expires INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS invite_creation_expiry ON invite_creations(expires);
    CREATE TABLE IF NOT EXISTS grants (
      visitor TEXT NOT NULL, invite TEXT NOT NULL REFERENCES invites(id) ON DELETE CASCADE,
      PRIMARY KEY (visitor, invite)
    );
    CREATE INDEX IF NOT EXISTS grants_invite ON grants(invite);
    CREATE TABLE IF NOT EXISTS memories (
      id TEXT PRIMARY KEY, space TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
      author TEXT NOT NULL, body TEXT NOT NULL, approved INTEGER NOT NULL, created INTEGER NOT NULL,
      receipt TEXT
    );
    CREATE INDEX IF NOT EXISTS memory_space ON memories(space, approved, created);
    CREATE TABLE IF NOT EXISTS memory_submissions (
      space TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
      digest TEXT NOT NULL, content_proof TEXT NOT NULL, expires INTEGER NOT NULL,
      PRIMARY KEY(space,digest)
    );
    CREATE INDEX IF NOT EXISTS memory_submission_expiry ON memory_submissions(expires);
    CREATE TABLE IF NOT EXISTS lights (
      space TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
      visitor TEXT NOT NULL, day TEXT NOT NULL, PRIMARY KEY (space, visitor, day)
    );
    CREATE TABLE IF NOT EXISTS photos (
      id TEXT PRIMARY KEY, space TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
      caption TEXT NOT NULL, image BLOB NOT NULL, created INTEGER NOT NULL, cover INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS photo_space ON photos(space, created);
    CREATE TABLE IF NOT EXISTS photo_previews (
      photo TEXT PRIMARY KEY REFERENCES photos(id) ON DELETE CASCADE,
      image BLOB NOT NULL
    );
    CREATE TABLE IF NOT EXISTS photo_covers (
      photo TEXT PRIMARY KEY REFERENCES photos(id) ON DELETE CASCADE,
      image BLOB NOT NULL
    );
    CREATE TABLE IF NOT EXISTS photo_uploads (
      space TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
      digest TEXT NOT NULL, content_proof TEXT NOT NULL, count INTEGER NOT NULL CHECK(count BETWEEN 1 AND 6),
      expires INTEGER NOT NULL, PRIMARY KEY(space,digest)
    );
    CREATE INDEX IF NOT EXISTS photo_upload_expiry ON photo_uploads(expires);
    CREATE TABLE IF NOT EXISTS reports (
      id TEXT PRIMARY KEY, space TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
      reason TEXT NOT NULL, created INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS report_photos (
      report TEXT PRIMARY KEY REFERENCES reports(id) ON DELETE CASCADE,
      photo TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS report_reviews (
      report TEXT PRIMARY KEY REFERENCES reports(id) ON DELETE CASCADE,
      reviewed INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS report_submissions (
      digest TEXT PRIMARY KEY, content_proof TEXT NOT NULL, expires INTEGER NOT NULL,
      report TEXT NOT NULL REFERENCES reports(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS report_submission_expiry ON report_submissions(expires);
    CREATE TABLE IF NOT EXISTS report_delivery (
      report TEXT PRIMARY KEY REFERENCES reports(id) ON DELETE CASCADE,
      attempts INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL DEFAULT 0,
      first_attempt INTEGER, accepted INTEGER
    );
    CREATE INDEX IF NOT EXISTS report_delivery_due ON report_delivery(next_at) WHERE accepted IS NULL;
    CREATE TABLE IF NOT EXISTS limits (
      bucket TEXT PRIMARY KEY, hits INTEGER NOT NULL, expires INTEGER NOT NULL
    );
  `);
  if (!db.prepare("PRAGMA table_info(invites)").all().some((col)=>col.name==="label")) {
    db.exec("ALTER TABLE invites ADD COLUMN label TEXT NOT NULL DEFAULT ''");
  }
  if (!db.prepare("PRAGMA table_info(memories)").all().some((col)=>col.name==="receipt")) {
    db.exec("ALTER TABLE memories ADD COLUMN receipt TEXT");
  }
  if (!db.prepare("PRAGMA table_info(memories)").all().some(col=>col.name==="moderation_revision")) {
    db.exec("ALTER TABLE memories ADD COLUMN moderation_revision INTEGER NOT NULL DEFAULT 0");
  }
  if (!db.prepare("PRAGMA table_info(spaces)").all().some((col)=>col.name==="revision")) {
    db.exec("ALTER TABLE spaces ADD COLUMN revision INTEGER NOT NULL DEFAULT 1");
  }
  if (!db.prepare("PRAGMA table_info(spaces)").all().some((col)=>col.name==="scope_revision")) {
    db.exec("ALTER TABLE spaces ADD COLUMN scope_revision INTEGER NOT NULL DEFAULT 1");
  }
  if (!db.prepare("PRAGMA table_info(spaces)").all().some((col)=>col.name==="deleted_at")) {
    db.exec("ALTER TABLE spaces ADD COLUMN deleted_at INTEGER");
  }
  if (!db.prepare("PRAGMA table_info(photos)").all().some(col=>col.name==="position")) {
    db.exec("ALTER TABLE photos ADD COLUMN position INTEGER;");
  }
  if (!db.prepare("PRAGMA table_info(photos)").all().some(col=>col.name==="description")) {
    db.exec("ALTER TABLE photos ADD COLUMN description TEXT NOT NULL DEFAULT '';");
  }
  db.exec(`CREATE INDEX IF NOT EXISTS space_purge ON spaces(deleted_at) WHERE deleted_at IS NOT NULL;
    CREATE VIEW IF NOT EXISTS active_spaces AS SELECT * FROM spaces WHERE deleted_at IS NULL;`);
  db.exec("CREATE INDEX IF NOT EXISTS memory_receipt ON memories(space,receipt) WHERE receipt IS NOT NULL;");
  db.exec("INSERT OR IGNORE INTO accounts SELECT DISTINCT owner FROM spaces; INSERT OR IGNORE INTO accounts SELECT DISTINCT email FROM sessions;");
  db.prepare("INSERT OR IGNORE INTO installation(slot,id) VALUES(1,?)").run(randomUUID());
  if (!db.prepare("PRAGMA table_info(installation)").all().some((col)=>col.name==="stage")) {
    db.exec("ALTER TABLE installation ADD COLUMN stage TEXT CHECK(stage IN ('pilot','public'));");
  }
  db.exec("PRAGMA user_version="+databaseVersion);
}

export function openStore(path) {
  const db = new DatabaseSync(path);
  try {
    verifyDatabaseVersion(db);
    initialize(db);
  } catch (error) {
    db.close();
    throw error;
  }
  return {
    get: (sql, ...params) => db.prepare(sql).get(...params),
    all: (sql, ...params) => db.prepare(sql).all(...params),
    run: (sql, ...params) => db.prepare(sql).run(...params),
    transaction(work) {
      db.exec("BEGIN IMMEDIATE");
      try { const result = work(); db.exec("COMMIT"); return result; }
      catch (err) { db.exec("ROLLBACK"); throw err; }
    },
    truncateJournal() {
      db.exec("PRAGMA busy_timeout=0");
      try { return db.prepare("PRAGMA wal_checkpoint(TRUNCATE)").get().busy===0; }
      finally { db.exec("PRAGMA busy_timeout=5000"); }
    },
    close: () => db.close(),
  };
}

export function purgeDeletedSpaces(db, limit = 2) {
  return db.transaction(()=>{
    const oldest = db.get("SELECT deleted_at FROM spaces WHERE deleted_at IS NOT NULL ORDER BY deleted_at LIMIT 1");
    if (!oldest) return 0;
    db.run("INSERT INTO cleanup_checkpoint VALUES(1,?) ON CONFLICT(slot) DO UPDATE SET pending_since=min(pending_since,excluded.pending_since)",oldest.deleted_at);
    return db.run("DELETE FROM spaces WHERE id IN (SELECT id FROM spaces WHERE deleted_at IS NOT NULL ORDER BY deleted_at,id LIMIT ?)",limit).changes;
  });
}

export function cleanDeletedSpaces(db) {
  const purged = purgeDeletedSpaces(db);
  if (!db.get("SELECT 1 FROM cleanup_checkpoint WHERE slot=1")) return {purged,journalPending:false};
  if (!db.truncateJournal()) return {purged,journalPending:true};
  db.run("DELETE FROM cleanup_checkpoint WHERE slot=1");
  return {purged,journalPending:false};
}

export function deletionCleanupStatus(db, now = Date.now()) {
  const {pending,oldest,journal} = db.get(`SELECT count(*) AS pending,min(deleted_at) AS oldest,
    (SELECT pending_since FROM cleanup_checkpoint WHERE slot=1) AS journal
    FROM spaces WHERE deleted_at IS NOT NULL`);
  const age = time => time===null ? null : Math.max(0,Math.floor((now-time)/60000));
  const oldestMinutes = age(oldest), journalMinutes = age(journal);
  return {healthy:(oldestMinutes??0)<60 && (journalMinutes??0)<60,pending,oldestMinutes,journalMinutes};
}
