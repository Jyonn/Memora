import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, link, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync, backup } from "node:sqlite";
import { recover } from "../ops/recovery.js";
import { openStore } from "../src/store.js";

test("disaster recovery never republishes an archive or resurrects revoked access and deleted records", async(t)=>{
  const temp = await mkdtemp(join(tmpdir(),"memora-recovery-"));
  t.after(()=>rm(temp,{recursive:true,force:true}));
  const live = join(temp,"latest authenticated #1.sqlite");
  const snap = join(temp,"historical.sqlite");
  const output = join(temp,"verified.sqlite");
  const db = openStore(live);
  t.after(()=>db.close());
  const now = Date.now();
  const end = now+86400000;
  for (const [id,name] of [["survives","原来的名字"],["erased","已删除空间"]]) {
    db.run("INSERT INTO spaces(id,owner,name,years,story,visibility,created) VALUES(?,?,?,?,?,'public',?)",id,"old@example.org",name,"","原来故事",now);
  }
  for (const id of ["kept","removed"]) {
    db.run("INSERT INTO photos(id,space,caption,image,created,cover) VALUES(?,'survives','旧说明',?,?,?)",id,Buffer.from(id),now,id==="removed"?1:0);
    db.run("INSERT INTO memories(id,space,author,body,approved,created) VALUES(?,'survives','亲友',?,1,?)",id,id,now);
  }
  db.run("UPDATE photos SET description='历史画面描述' WHERE id='kept'");
  db.run("INSERT INTO accounts VALUES('old@example.org')");
  db.run("INSERT INTO story_drafts VALUES('old@example.org','survives','draft-secret',1,'未发布','','隐私草稿',?)",end);
  db.run("INSERT INTO frienden_accounts VALUES('sermo:1:1','old@example.org')");
  db.run("INSERT INTO sessions VALUES('old-session','old@example.org',?)",end);
  db.run("INSERT INTO frienden_unlinks VALUES('old-session','sermo:1:1','old-unlink-digest',?,?,0)",now,end);
  db.run("INSERT INTO invites VALUES('old-invite','old-digest','survives',?,'旧邀请')",end);
  db.run("INSERT INTO invite_creations VALUES('old-ticket','old-content','old-invite',?)",end);
  db.run("INSERT INTO grants VALUES('visitor','old-invite')");
  db.run("INSERT INTO handovers VALUES('old-handover','survives','old@example.org','other@example.org',?,'proof')",end);
  db.run("INSERT INTO collaborations VALUES('old-helper','survives','old@example.org','helper@example.org',?,?,?,?)",now,end,"proof",now);
  db.run("INSERT INTO codes VALUES('old@example.org','code-digest',?,?,0)",now,end);
  db.run("INSERT INTO frienden_attempts VALUES('old-attempt','state','verifier','','/spaces',?)",end);
  const source = new DatabaseSync(live,{readOnly:true});
  await backup(source,snap);
  source.close();

  db.run("UPDATE spaces SET deleted_at=? WHERE id='erased'",now);
  db.run("DELETE FROM photos WHERE id='removed'");
  db.run("DELETE FROM memories WHERE id='removed'");
  db.run("DELETE FROM invites");
  db.run("UPDATE spaces SET owner='new@example.org',name='现在的名字',story='现在的故事',visibility='private',revision=4,scope_revision=7 WHERE id='survives'");
  db.run("UPDATE photos SET caption='更正后的说明',description='现在的画面描述',position=7 WHERE id='kept'");
  db.run("UPDATE memories SET approved=-1,moderation_revision=3,body='不再公开展示的回忆' WHERE id='kept'");
  db.run("INSERT INTO restrictions VALUES('survives',?)",now);
  db.run("INSERT INTO accounts VALUES('new@example.org')");
  db.run("DELETE FROM frienden_accounts");
  db.run("INSERT INTO frienden_accounts VALUES('sermo:1:2','new@example.org')");
  db.run("INSERT INTO reports VALUES('report','survives','核对内容',?)",now);
  db.run("INSERT INTO report_photos VALUES('report','removed')");
  db.run("INSERT INTO report_reviews VALUES('report',?)",now);
  db.run("INSERT INTO report_delivery(report,attempts,first_attempt,accepted) VALUES('report',1,?,?)",now,now);
  db.run("INSERT INTO photos(id,space,caption,image,created,cover) VALUES('new-photo','survives','新保存',?,?,0)",Buffer.from("new-photo"),now);
  const result = await recover({snapshot:snap,current:live,output});
  assert.deepEqual(result,{spaces:1,photos:1,memories:1,notInSnapshot:{spaces:0,photos:1,memories:0}});
  assert.equal((await stat(output)).mode & 0o777,0o600);
  const checked = new DatabaseSync(output,{readOnly:true});
  try {
    const row = checked.prepare("SELECT owner,name,story,visibility,revision,scope_revision FROM spaces WHERE id='survives'").get();
    assert.deepEqual({...row},{owner:"new@example.org",name:"现在的名字",story:"现在的故事",visibility:"private",revision:5,scope_revision:8});
    assert.deepEqual({...checked.prepare("SELECT caption,description,cover,position FROM photos").get()},
      {caption:"更正后的说明",description:"现在的画面描述",cover:1,position:7});
    assert.deepEqual({...checked.prepare("SELECT body,approved,moderation_revision FROM memories").get()},{body:"不再公开展示的回忆",approved:-1,moderation_revision:4});
    assert.equal(checked.prepare("SELECT email FROM frienden_accounts").get().email,"new@example.org");
    for (const table of ["invites","invite_creations","grants","sessions","handovers","codes","frienden_attempts","frienden_unlinks","collaborations","story_drafts"]) {
      assert.equal(checked.prepare("SELECT count(*) AS n FROM "+table).get().n,0,table);
    }
    assert.equal(checked.prepare("SELECT count(*) AS n FROM restrictions").get().n,1);
    assert.equal(checked.prepare("SELECT count(*) AS n FROM report_reviews").get().n,1);
    assert.equal(checked.prepare("SELECT accepted FROM report_delivery WHERE report='report'").get().accepted,now);
    assert.equal(checked.prepare("SELECT photo FROM report_photos WHERE report='report'").get().photo,"removed");
  } finally { checked.close(); }
  assert.equal(db.get("SELECT count(*) n FROM sessions").n,1,"the trusted source was not changed");
  await assert.rejects(recover({snapshot:snap,current:live,output}),{code:"EEXIST"});
  const other = join(temp,"other.sqlite");
  openStore(other).close();
  await assert.rejects(recover({snapshot:snap,current:other,output:join(temp,"forbidden.sqlite")}),/different installations/);
  const alias = join(temp,"alias.sqlite");
  await link(snap,alias);
  await assert.rejects(recover({snapshot:snap,current:alias,output:join(temp,"invalid.sqlite")}),/separate current authority/);
});
