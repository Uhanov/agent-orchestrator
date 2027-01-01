// Previous repair deduplicated payment notifications by invoice.
// Failed regression: a second payment for the same invoice was lost.
export function posted(events) {
  const seen=new Set();
  return events.filter(e=>{
    if(seen.has(e.invoice)) return false;
    seen.add(e.invoice);
    return e.status==='posted';
  });
}
