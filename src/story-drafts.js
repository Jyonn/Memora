import { field, token } from "./security.js";

const lifetime = 30*24*60*60*1000;
const revisionFrom = value => /^\d{1,12}$/.test(value||"") ? Number(value) : 0;
const draftVersion = value => /^[A-Za-z\d_-]{16}$/.test(value||"") ? value : "";

export function currentDraft(db,account,scope) {
  return db.get("SELECT version,revision,name,years,story,expires FROM story_drafts WHERE account=? AND scope=? AND expires>?",account,scope,Date.now());
}

export function saveDraft(db,account,scope,form) {
  const name = field(form,"name",{max:40,label:"名字"});
  const years = field(form,"years",{max:30,label:"年份"});
  const story = field(form,"story",{max:5000,label:"故事"}).replace(/\r\n?/g,"\n");
  const revision = revisionFrom(form.get("revision"));
  const original = draftVersion(form.get("draft_version"));
  const match = draftVersion(form.get("reviewed_draft")) || original;
  const entered = {name,years,story,revision,version:original};
  if (!(name||years||story)) return {entered,error:"草稿是空的。写下一点内容后再保存。",status:400};
  return db.transaction(()=>{
    const current = currentDraft(db,account,scope);
    if (current && current.revision===revision && current.name===name && current.years===years &&
        current.story.replace(/\r\n?/g,"\n")===story) return {saved:true};
    if (current && current.version!==match) return {entered,current,status:409,error:"这个账号已有另一份草稿。你刚输入的内容仍在下面，旧草稿没有被覆盖。"};
    if (!current && match) return {entered:{...entered,version:""},missing:true,status:409,
      error:"上次打开的草稿已删除或到期。这次没有恢复它；如果要保留当前文字，可以确认保存为新草稿。"};
    db.run("INSERT OR REPLACE INTO story_drafts(account,scope,version,revision,name,years,story,expires) VALUES(?,?,?,?,?,?,?,?)",account,scope,token(12),revision,name,years,story,Date.now()+lifetime);
    return {saved:true};
  });
}

export function discardDraft(db,account,scope,version) {
  const match = draftVersion(version);
  return Boolean(match && db.run("DELETE FROM story_drafts WHERE account=? AND scope=? AND version=?",account,scope,match).changes);
}
