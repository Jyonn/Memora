const minute = 60000;
export const reportRetryWindow = 23*60*minute;

export function reportDelivery(db, send, clock = Date.now) {
  let running;
  let stopped = false;
  async function drain() {
    for (let i=0;i<5 && !stopped;i++) {
      const item = db.transaction(()=>{
        const now = clock();
        const pending = db.get(`SELECT d.report,d.attempts,r.space FROM report_delivery d
          JOIN reports r ON r.id=d.report JOIN active_spaces s ON s.id=r.space
          WHERE d.accepted IS NULL AND d.next_at<=? AND (d.first_attempt IS NULL OR d.first_attempt>?)
          AND NOT EXISTS (SELECT 1 FROM report_reviews v WHERE v.report=r.id)
          ORDER BY d.next_at,r.created LIMIT 1`,now,now-reportRetryWindow);
        if (!pending) return null;
        const delay = Math.min(60,2**Math.min(pending.attempts,6))*minute;
        db.run("UPDATE report_delivery SET attempts=attempts+1,first_attempt=coalesce(first_attempt,?),next_at=? WHERE report=?",now,now+delay,pending.report);
        return pending;
      });
      if (!item) return;
      try {
        await send(item.report,item.space,"memora-report/"+item.report);
        if (!stopped) db.run("UPDATE report_delivery SET accepted=? WHERE report=?",clock(),item.report);
      } catch {
        // Retain the scheduled retry; no visitor content is logged.
        console.error("Report notification not confirmed.");
      }
    }
  }
  function kick() {
    if (stopped || running) return running;
    running = Promise.resolve().then(drain).catch(()=>console.error("Report notification queue unavailable.")).finally(()=>{running = undefined;});
    return running;
  }
  return {kick,stop(){stopped = true;}};
}
