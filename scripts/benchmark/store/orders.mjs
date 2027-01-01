import {key} from './identity.mjs';
export function outstanding(invoices, payments) {
  const sums = new Map();
  for (const p of payments) sums.set(key(p),p.amount);
  return invoices.map(i=>i.amount-(sums.get(key(i))||0));
}
