export function subtotal(items) {
  return items.reduce((sum, item) => sum + item.cents, 0);
}

export function formatPrice(cents) {
  return '$' + cents / 100;
}

export function discount(cents, percent) {
  return Math.round(cents * (1 - percent / 100));
}
