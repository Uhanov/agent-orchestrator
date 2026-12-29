import { subtotal } from './prices.mjs';

export function receipt(items) {
  return { subtotal: subtotal(items) };
}
