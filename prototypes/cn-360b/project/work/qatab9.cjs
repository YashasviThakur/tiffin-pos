// Tablet table view: taps, fit and captures. Usage: node work/qatab9.cjs
const {chromium}=require('playwright-core'),assert=require('node:assert'),path=require('path')
;(async()=>{const b=await chromium.launch({channel:'chrome'});try{
for(const [w,h] of [[768,1024],[820,1080],[1180,820]]){
const p=await b.newPage({viewport:{width:w,height:h},isMobile:true,hasTouch:true}),errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(4000)
const ev=s=>p.evaluate(s),wait=ms=>p.waitForTimeout(ms),shot=async n=>{await wait(500);await p.screenshot({path:`work/shots9/t-${w}-${n}.png`})}
await p.goto(require('url').pathToFileURL(path.resolve('work/staged9.html')).href)
await p.locator('.profiles button').last().tap();await p.keyboard.type('0001')
const fit=()=>ev(()=>{const t=[...document.querySelectorAll('.tile8')],nav=document.querySelector('.crewNav').getBoundingClientRect(),floor=nav.top>innerHeight/2?nav.top:innerHeight
  return {shown:t.filter(e=>e.getBoundingClientRect().bottom<=floor).length,cols:new Set(t.map(e=>Math.round(e.getBoundingClientRect().left))).size,side:document.body.scrollWidth>innerWidth+1}})
const small=()=>ev(()=>[...document.querySelectorAll('.room8 .jobs8 button')].filter(e=>e.offsetParent&&(e.offsetHeight<42||e.offsetWidth<40)).map(e=>e.textContent.trim()))
console.log(w+'x'+h,'open',await fit(),'small targets',await small());await shot('open')
await p.locator('.queueHead8').tap();console.log(w+'x'+h,'fold',await fit(),'small targets',await small());await shot('fold')
await p.locator('.rail9 button').first().tap();assert.equal(await ev(()=>page+' '+table),'Billing 2');await ev(()=>go('Tables'))
await p.locator('.queueHead8').tap()
const served=()=>ev(()=>d.tickets.filter(k=>k.status==='Served').length),before=await served()
await p.locator('.card9 button',{hasText:'Mark served'}).first().tap();assert.equal(await served(),before+1)
await p.locator('.card9 button',{hasText:'Mark ready'}).first().tap();assert(await p.locator('.card9 button',{hasText:'Mark served'}).count()>0)
await p.locator('.card9 button',{hasText:'Review'}).first().tap();assert(await ev(()=>pop.open||page==='Billing'));await ev(()=>{pop.close();go('Tables')})
await p.locator('.filter8 button',{hasText:'Ready'}).tap();assert.equal(await p.locator('.filter8 [aria-pressed=true]').textContent(),'Ready')
await ev(()=>{chooseLane('Active');d.holds[8]={table:8,time:Date.now()+20*60000,name:'ABCD',size:4,phone:'9876500000',by:operator()};d.holds[2]={...d.holds[8],table:2,name:'Meera',time:Date.now()+3600000};save();render()});await shot('booked')
await p.setViewportSize({width:390,height:844});await wait(300);assert.equal(await p.locator('.card9').count(),0);assert(await p.locator('.task8').count()>0)
assert.deepEqual(errors,[]);console.log(w+'x'+h,'taps ok, phone keeps its own queue card');await p.close()}
}catch(e){console.log('FAIL',e.stack.split('\n').slice(0,5).join('\n'));process.exitCode=1}finally{await b.close()}})()
