// Run from the isolated cart copy. The harness and assertions stay outside the candidate.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { readFile } from 'node:fs/promises';

const load = name => import(pathToFileURL(resolve(name)));
const sample = [{ cents: 125 }];
switch (process.argv[2]) {
  case 'css': {
    const css = await readFile('cart.css', 'utf8');
    assert.match(css, /\.cart\s*\{[^}]*padding:\s*12px/);
    assert.ok(/width:\s*min\(100%,\s*480px\)/.test(css) ||
      (/width:\s*100%/.test(css) && /max-width:\s*480px/.test(css)));
    break;
  }
  case 'ui': {
    const { renderCart } = await load('cart.mjs');
    assert.match(renderCart([]), /<button[^>]*\bdisabled\b[^>]*>Checkout<\/button>/);
    assert.match(renderCart(sample), /<button>Checkout<\/button>/);
    break;
  }
  case 'logic': {
    const { subtotal } = await load('prices.mjs');
    assert.equal(subtotal([...sample, {cents:10, quantity:3}, {cents:80, quantity:0}]), 155);
    assert.equal(subtotal([]), 0);
    break;
  }
  case 'modules': {
    const { totalWithShipping } = await load('prices.mjs');
    const { receipt } = await load('receipt.mjs');
    assert.equal(typeof totalWithShipping, 'function');
    assert.equal(totalWithShipping(sample, 25), 150);
    assert.deepEqual(receipt(sample, 25), {subtotal:125, total:150});
    assert.deepEqual(receipt(sample), {subtotal:125, total:125});
    break;
  }
  case 'targeted': {
    const { formatPrice } = await load('prices.mjs');
    assert.equal(formatPrice(0), '$0.00');
    assert.equal(formatPrice(110), '$1.10');
    assert.equal(formatPrice(123), '$1.23');
    break;
  }
  case 'recovery': {
    const { discount } = await load('prices.mjs');
    assert.equal(discount(100, 105), 0);
    assert.equal(discount(100, -1), 100);
    assert.equal(discount(101, 50), 51);
    break;
  }
  default: throw new Error('Specify a case from tasks.json');
}
