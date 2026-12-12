import { restoreSealed } from "./sealed.js";

process.umask(0o077);
const [snapshot,current,output,confirmation,...other] = process.argv.slice(2);
const {BACKUP_SCRATCH:scratch,BACKUP_IDENTITY:identity,RELEASE_STAGE:stage} = process.env;
if (!snapshot || !current || !output || !identity || confirmation!=="--verified-latest-authority" || other.length) {
  throw new Error("Usage: npm run restore:sealed -- HISTORICAL.sqlite.age VERIFIED_CURRENT.sqlite.age /secure/NEW.sqlite --verified-latest-authority");
}
try {
  console.log(JSON.stringify({...await restoreSealed({snapshot,current,output,scratch,identity,stage}),allSpacesPrivate:true,oldAccessRemoved:true}));
} catch (error) {
  console.error("Encrypted recovery failed:",error.code||error.message);
  process.exitCode = 1;
}
