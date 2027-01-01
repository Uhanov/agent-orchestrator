import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
export async function regression(id) {
  if(id==='bug') {
    const {outstanding}=await import('./orders.mjs');
    const row={tenant:'a',id:'1',amount:3};
    assert.deepEqual(outstanding([{...row,amount:10}],[row,row]),[4]);
  }
  if(id==='stack') {
    const {list}=await import('./api.mjs');
    assert.deepEqual(list([{name:'Tea'}],{q:'coffee'}).body,[]);
  }
  if(id==='panel') assert.match(readFileSync('panel.html','utf8'),/aria-expanded=["']false/);
  if(id==='refactor') assert.equal(typeof (await import('./tax.mjs')).tax,'function');
  if(id==='parallel'||id==='parallel-1') {
    assert.equal((await import('./delivery.mjs')).fee(5000),0);
  }
  if(id==='parallel'||id==='parallel-0') {
    assert.equal((await import('./export.mjs')).csv(['a,b']),'"a,b"');
  }
  if(id==='large') {
    const {budgetTokens}=await import('./lib/tokenUsage.mjs');
    assert.equal(budgetTokens({known:true,tokens:10},{inputTokens:5,cachedInputTokens:1.5},{cachedInputWeight:.5}),10);
    assert.equal(budgetTokens({known:true,tokens:10},{inputTokens:5,cachedInputTokens:3},{cachedInputWeight:.5,minimumCharge:10}),10);
  }
  if(id==='performance') {
    const {lookup}=await import('./catalog.mjs');
    let reads=0;
    const products=Array.from({length:50},(_,i)=>({get id(){reads++;return i;}}));
    lookup(products,[...Array(20)].map((_,i)=>49-i));
    assert.ok(reads<=150);
  }
  if(id==='recovery') {
    const {posted}=await import('./replay.mjs');
    assert.equal(posted([1,2].map(id=>({id,invoice:1,status:'posted'}))).length,2);
  }
}
