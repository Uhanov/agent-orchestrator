import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const load=name=>import(pathToFileURL(resolve(name+'.mjs')));
switch(process.argv[2]) {
  case 'price': {
    const {formatPrice}=await load('price');
    for(const n of [0,1,7,10,99,100,1234,100007]) assert.equal(formatPrice(n),'$'+(n/100).toFixed(2));
    break;
  }
  case 'cart': {
    const {subtotal}=await load('cart');
    assert.equal(subtotal([]),0);
    for(const quantity of [0,1,3,121]) {
      const row=Object.freeze({price:345,quantity});
      assert.equal(subtotal(Object.freeze([row,row,{price:17,quantity:2}])),690*quantity+34);
    }
    break;
  }
  case 'stock': {
    const {checkout}=await load('checkout'),{reserve}=await load('stock');
    const line=(quantity,sku='a')=>({sku,quantity});
    for(const bad of [line(0),line(1.5),line(-1),line(4),line(1,'missing'),line(1,'constructor')]) {
      const stock={a:5},orders=new Set(),lines=[line(2),bad];
      assert.equal(reserve(stock,lines),false);
      assert.deepEqual(stock,{a:5});
      assert.equal(checkout(stock,orders,{id:'x',lines}),false);
      assert.deepEqual(stock,{a:5});
      assert.equal(orders.size,0);
    }
    const stock={a:5,b:4},orders=new Set(),order={id:'x',lines:[line(1),line(2),line(2,'b')]};
    assert.equal(checkout(stock,orders,order),true);
    assert.ok(orders.has('x'));
    assert.equal(checkout(stock,orders,order),true);
    assert.deepEqual(stock,{a:2,b:2});
    break;
  }
  default: throw Error('Unknown case');
}
