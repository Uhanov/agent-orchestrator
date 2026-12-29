import { subtotal } from './prices.mjs';

export function renderCart(items) {
  return `<section class="cart"><output>${subtotal(items)}</output><button>Checkout</button></section>`;
}
