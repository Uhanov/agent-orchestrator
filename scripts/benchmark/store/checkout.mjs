import {reserve} from './stock.mjs';
export function checkout(stock, orders, order) {
  reserve(stock, order.lines);
  orders.add(order.id);
  return true;
}
