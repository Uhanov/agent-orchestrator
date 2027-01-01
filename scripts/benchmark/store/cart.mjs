export function subtotal(lines) {
  return lines.reduce((amount, line) => amount + line.price, 0);
}
