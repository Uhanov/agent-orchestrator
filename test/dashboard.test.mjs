import test from 'node:test';
import assert from 'node:assert/strict';
import {dashboardData,renderDashboard} from '../src/dashboard.mjs';
import {analyze} from '../src/analytics.mjs';

const record={project:'fixture',source:'orchestrator',session:'run-1',task:'task-1',start:'2027-01-03T00:00:00Z',status:'blocked',input:100,cached:80,output:20,total:120,durationMs:1000,partial:false,provider:'example',model:'vendor/model',roles:['developer'],used:['css'],receipts:[{role:'developer',total:120,durationMs:1000}]};
test('dashboard derives safe snapshots and does not invent unknown values',async()=>{
 const report=analyze([record,record]);
 assert.equal(report.tasks.length,1);
 const data=dashboardData(report,{rows:[{id:'one',mode:'Baseline',success:false,total:null}]});
 assert.equal(data.tasks[0].total,120);assert.equal(data.tasks[0].cached,80);
 assert.equal(data.tasks[0].calls,null);
 const priced=dashboardData(report,null,{currency:'USD',models:{'vendor/model':{input:2,cached:1,output:4}}});
 assert.equal(priced.tasks[0].cost,0.0002);
 assert.equal(dashboardData(report,null,{currency:'USD',models:{}}).tasks[0].cost,null);assert.equal(data.benchmark[0].total,null);
 const html=await renderDashboard({...report,tasks:[{...report.tasks[0],provider:'</script><script>alert(1)</script>',prompt:'super-secret'}]});
 assert.ok(!html.includes('super-secret'));assert.ok(!html.includes('</script><script>alert(1)'));
 assert.match(html,/Unknown/);assert.match(html,/Content-Security-Policy/);
});
test('arbitrary dates and rolling periods are inclusive and validated',()=>{
 assert.equal(analyze([record],{from:'2027-01-03',to:'2027-01-03'}).tasks.length,1);
 assert.equal(analyze([record],{from:'2027-01-04'}).tasks.length,0);
 assert.equal(analyze([record],{period:'7d',now:Date.parse('2027-01-05')}).tasks.length,1);
 assert.throws(()=>analyze([record],{from:'2027-02-31'}));
 assert.throws(()=>analyze([record],{from:'2027-01-05',to:'2027-01-04'}));
 assert.throws(()=>analyze([record],{period:'7d',from:'2027-01-01'}));
});
