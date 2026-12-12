// These timestamps describe additions to the memorial, not the date a picture was taken.
const localYear = time => new Date(time+8*3600000).getUTCFullYear();
const start = year => Date.UTC(year,0,1)-8*3600000;
const volumeSize = 60;

export function readYearbook(db,space,query,now) {
  const latest=localYear(now), earliest=localYear(space.created);
  const year=Number(query.get("year")??latest), volume=Number(query.get("volume")??1);
  if (!Number.isInteger(year)||year<earliest||year>latest||!Number.isSafeInteger(volume)||volume<1) return null;
  const range=[space.id,start(year),Math.min(start(year+1),now+1)];
  const visible="space=? AND created>=? AND created<? AND approved=1";
  const total=db.get("SELECT count(*) n FROM memories WHERE "+visible,...range).n;
  const volumes=Math.max(1,Math.ceil(total/volumeSize));
  if (volume>volumes) return null;
  const memories=db.all("SELECT author,body,created FROM memories WHERE "+visible+
    " ORDER BY created,id LIMIT ? OFFSET ?",...range,volumeSize,(volume-1)*volumeSize);
  const photos=volume===1?db.all("SELECT id,caption,description,created FROM photos WHERE space=? AND created>=? AND created<? ORDER BY created,id",...range):[];
  return {year,earliest,latest,volume,volumes,photos,memories};
}
