import { createHash } from "node:crypto";
import { chmod } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const [oldStore, database] = process.argv.slice(2);
const {openStore} = await import(pathToFileURL(oldStore));
const db = openStore(database);
const stamp = Date.now(), expires = stamp+3600000;
const owner = "organizer@example.invalid", space = "oldFixtureSpace1";
const session = "A".repeat(32), visitor = "B".repeat(32), invite = "C".repeat(32);
const revoked = "D".repeat(32), revokedVisitor = "E".repeat(32);
const digest = value=>createHash("sha256").update(value).digest("hex");
try {
  db.transaction(()=>{
    db.run("UPDATE installation SET stage='pilot' WHERE slot=1");
    db.run("INSERT INTO accounts VALUES(?)",owner);
    db.run("INSERT INTO sessions VALUES(?,?,?)",digest(session),owner,expires);
    db.run("INSERT INTO spaces(id,owner,name,years,story,visibility,created) VALUES(?,?,?,?,?,'private',?)",space,owner,"迁移纪念页","","这是旧库保存的故事。",stamp);
    db.run("INSERT INTO invites(id,digest,space,expires,label) VALUES(?,?,?,?,?)","oldFixtureInvite",digest(invite),space,expires,"旧邀请");
    db.run("INSERT INTO grants VALUES(?,?)",digest(visitor),"oldFixtureInvite");
    db.run("INSERT INTO invites(id,digest,space,expires,label) VALUES(?,?,?,?,?)","oldRevokedInvite",digest(revoked),space,expires,"已撤销的旧邀请");
    db.run("INSERT INTO grants VALUES(?,?)",digest(revokedVisitor),"oldRevokedInvite");
    db.run("DELETE FROM invites WHERE id=?","oldRevokedInvite");
    db.run("INSERT INTO photos(id,space,caption,image,created,cover) VALUES(?,?,?,?,?,1)","oldFixturePhoto1",space,"旧照片",Buffer.from("UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEAAgA0JaQAA3AA/vv9UAAAAA==","base64"),stamp);
    db.run("INSERT INTO memories(id,space,author,body,approved,created,receipt) VALUES(?,?,?,?,0,?,?)","oldFixtureMemory",space,"合成亲友","这段旧回忆仍待家人审核。",stamp,digest(space+":"+digest(visitor)));
  });
  console.log(JSON.stringify({space,session,visitor,invite,revoked,revokedVisitor,installation:db.get("SELECT id FROM installation WHERE slot=1").id}));
} finally { db.close(); }
await chmod(database,0o600);
