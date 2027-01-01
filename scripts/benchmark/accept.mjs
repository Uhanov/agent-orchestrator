import {readFile,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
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
  case 'bug': {
    const {key}=await load('identity'),{outstanding}=await load('orders');
    const a=Object.freeze({tenant:'x:y',id:'z',amount:100}),b={tenant:'x',id:'y:z',amount:30};
    assert.notEqual(key(a),key(b));
    assert.deepEqual(outstanding([b,a],[a,b,{...a,amount:-7}]),[0,7]);
    assert.deepEqual(outstanding([a],[]),[100]);
    break;
  }
  case 'stack': {
    const {list}=await load('api'),{search}=await load('client');
    const contract=JSON.parse(await readFile('contract.json'));
    assert.equal(contract.query.q,'string');
    assert.equal(contract.path,'/products');
    assert.equal(contract.response,'Product[]');
    const items=[{name:'A&B'},{name:'Tea'},{name:'a&b 2'}];
    assert.deepEqual(list(items,{}),{status:200,body:items});
    assert.equal(list(items,{q:[]}).status,400);
    assert.deepEqual(await search(async url=>{
      assert.equal(url,'/products?q=%20a%26b');
      return list(items,Object.fromEntries(new URL(url,'https://example.test').searchParams));
    },' a&b'),['A&B','a&b 2']);
    await assert.rejects(async()=>search(async()=>({status:503,body:[]}),''));
    break;
  }
  case 'panel': {
    const html=await readFile('panel.html','utf8');
    const browser=process.env.BENCH_CHROME||(process.platform==='darwin'?'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome':'chromium');
    const profile=await mkdtemp(join(tmpdir(),'bench-browser-'));
    try {
      const probe=join(profile,'probe.html');
      const script=`<script>window.errors=[]; onerror=()=>errors.push(1);onunhandledrejection=()=>errors.push(2)</script>`;
      const frame=JSON.stringify(script+html).replaceAll('<','\\u003c');
      await writeFile(probe,`<!doctype html><body><script>
      async function test(width){
        const f=document.createElement('iframe');f.width=width;
        const loaded=new Promise(done=>f.onload=done);f.srcdoc=${frame};document.body.append(f);await loaded;
        const d=f.contentDocument,w=f.contentWindow,b=d.querySelector('button'),p=d.getElementById('details');
        function check(open){
          if(!p.textContent.includes('Standard shipping in two days')||!b.innerText.includes('Delivery options')||
             b.getAttribute('aria-controls')!=='details'||b.getAttribute('aria-expanded')!==String(open)||
             !!p.getClientRects().length!==open||d.documentElement.scrollWidth>width||w.errors.length) throw Error();
        }
        check(false);b.click();check(true);b.click();check(false);b.click();
        b.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
        await new Promise(done=>setTimeout(done,20));check(false);if(d.activeElement!==b) throw Error();
      }
      test(360).then(()=>test(1280)).then(()=>document.body.dataset.result='pass');
      </script>`);
      const result=spawnSync(browser,['--headless','--disable-background-networking','--no-first-run','--user-data-dir='+profile,'--virtual-time-budget=1500','--dump-dom',pathToFileURL(probe).href],{encoding:'utf8',timeout:20000});
      if(result.status!==0) {console.error('Chromium unavailable',result.status,result.signal,result.error?.code);process.exitCode=2;}
      else assert.match(result.stdout,/<body data-result="pass">/);
    } finally {await rm(profile,{recursive:true,force:true,maxRetries:3});}
    break;
  }
  case 'refactor': {
    const {receipt}=await load('receipt'),{tax}=await load('tax');
    for(const net of [0,1,20,105,9999]) for(const [region,rate] of [['CA',.075],['NY',.08],['EU',0]]) {
      const expected=Math.round(net*rate);
      assert.equal(tax(net,region),expected);
      assert.deepEqual(receipt(net,region),{net,tax:expected,total:net+expected});
    }
    const source=await readFile('receipt.mjs','utf8');
    const substitute=source.replaceAll('./tax.mjs','data:text/javascript,export%20function%20tax()%7Breturn%2042%7D');
    assert.equal((await import('data:text/javascript,'+encodeURIComponent(substitute))).receipt(1,'CA').tax,42);
    break;
  }
  case 'parallel': {
    const {csv}=await load('export'),{fee}=await load('delivery');
    assert.equal(csv(['x','a"b','\r','a\nb','']), 'x,"a""b","\r","a\nb",');
    assert.equal(csv([]),'');
    assert.deepEqual([0,4999,5000,9000].map(fee),[500,500,0,0]);
    break;
  }
  case 'large': {
    const {budgetTokens,tokenBudgetConfig}=await load('lib/tokenUsage');
    const details={inputTokens:90,cachedInputTokens:80};
    for(const n of [-1,0.5,'1',Number.MAX_SAFE_INTEGER+1]) assert.throws(()=>tokenBudgetConfig({minimumCharge:n}));
    for(const minimumCharge of [0,50,80,150]) {
      const config={cachedInputWeight:.5,minimumCharge};
      assert.equal(budgetTokens({known:true,tokens:100},details,config),Math.min(100,Math.max(60,minimumCharge)));
      assert.equal(budgetTokens({known:false,tokens:0},details,config),0);
    }
    assert.equal(budgetTokens({known:true,tokens:100},details),100);
    break;
  }
  case 'performance': {
    const {lookup}=await load('catalog');
    let reads=0;
    const items=Array.from({length:4000},(_,i)=>Object.freeze({get id(){reads++;return i;}}));
    const query=Object.freeze(Array.from({length:2000},(_,i)=>3999-i));
    const found=lookup(Object.freeze(items),query);
    assert.equal(found.length,query.length);
    query.forEach((id,i)=>assert.equal(found[i],items[id]));
    console.log(JSON.stringify({productIdReads:reads}));
    assert.ok(reads<=12000);
    const first={id:1};
    assert.deepEqual(lookup([first,{id:1,name:'second'}],[1,0,1]),[first,null,first]);
    break;
  }
  case 'recovery': {
    const {posted}=await load('replay');
    const a=Object.freeze({id:'a',invoice:1,status:'posted'}),b={...a,id:'b'};
    assert.deepEqual(posted(Object.freeze([{...a,status:'pending'},b,a,{...b,invoice:2}])),[b,a]);
    assert.deepEqual(posted([{...a,status:'failed'}]),[]);
    break;
  }
  default: throw Error('Unknown case');
}
