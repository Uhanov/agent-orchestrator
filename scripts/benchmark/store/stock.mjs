export function reserve(stock, lines) {
  for (const {sku, quantity} of lines) stock[sku] -= quantity;
  return true;
}
