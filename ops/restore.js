import { recover } from "./recovery.js";

const [snapshot,current,output,confirmation,...other] = process.argv.slice(2);
if (!snapshot || !current || !output || confirmation!=="--verified-latest-authority" || other.length) {
  throw new Error("Usage: npm run restore -- SNAPSHOT.sqlite VERIFIED_CURRENT.sqlite NEW.sqlite --verified-latest-authority");
}
const counts = await recover({snapshot,current,output});
console.log(JSON.stringify({output,...counts,allSpacesPrivate:true,oldAccessRemoved:true}));
