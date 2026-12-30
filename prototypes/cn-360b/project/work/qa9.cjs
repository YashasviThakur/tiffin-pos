// Staff 09 behaviour check on a phone viewport. Run from the project root: node work/qa9.cjs
const {chromium}=require('playwright-core'),assert=require('node:assert'),path=require('path')
;(async()=>{const b=await chromium.launch({channel:'chrome'});try{
const p=await b.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});p.setDefaultTimeout(4000)
const errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('dialog',e=>e.accept())
const ev=s=>p.evaluate(s),l=s=>p.locator(s).filter({visible:true}).first(),tap=s=>l(s).tap(),txt=s=>p.getByText(s,{exact:true}).filter({visible:true}).first().tap(),wait=ms=>p.waitForTimeout(ms),ok=m=>console.log('ok  ',m)
const hold=async(n,ms)=>{await wait(350);const r=await p.locator('.payHold8').nth(n).boundingBox();await p.mouse.move(r.x+12,r.y+15);await p.mouse.down();await wait(ms);await p.mouse.up()}
const slide=async part=>{await wait(350);const t=await p.locator('.slide9').boundingBox(),k=await p.locator('.slide9 button').boundingBox();await p.mouse.move(k.x+20,k.y+20);await p.mouse.down();await p.mouse.move(k.x+20+(t.width-k.width)*part,k.y+20,{steps:6});await p.mouse.up()}
const order=async t=>{await tap(`[data-place="${t}"] button`);await tap('.crew9 [data-s="0"]');for(const i of [0,9,177])await ev(`add(${i},1)`);await ev(()=>render())}
await p.goto(require('url').pathToFileURL(path.resolve('work/staged9.html')).href)
await p.locator('.profiles button').last().tap();await p.keyboard.type('0001')

await order(1);assert.equal(await ev(()=>current().openedBy),'Ravi · ST-001');ok('one tap on a staff card opens the menu')
await tap('#dock7 .send7');assert.equal(await p.locator('.sheetBar9 .back9').count(),1);await txt('Send without name');assert.equal(await ev(()=>d.tickets[0].items.length),3);ok('send to kitchen')
await ev(()=>go('Kitchen'));const clock=()=>ev(()=>document.querySelector('[data-since]').textContent);const a=await clock();await wait(1600);assert.notEqual(await clock(),a);ok('kitchen timer counts up')
await ev(()=>seat(1));await tap('#dock7 .make8');await txt('5% off');await txt('✓ 5% · Remove')
await tap('.back9');assert(await p.locator('#guest7').isVisible());await txt('Continue to bill →');ok('Back returns from bill to customer')
assert.equal(await p.locator('.bill9 tbody tr').count(),3)
await hold(0,550);assert(await ev(()=>!!d.open[1]));await hold(0,1200);assert.equal(await ev(()=>d.orders.at(-1).method),'UPI');ok('pay needs a one-second hold')
await ev(()=>pop.close())

await ev(()=>go('Tables'));await order(4);await tap('#dock7 .make8');await txt('Skip details');await hold(3,1200)
await slide(.4);assert(await ev(()=>!!d.open[4]));ok('half slide does not approve NC')
await slide(1.1);assert(await ev(()=>!d.open[4]&&d.orders.at(-1).method==='NC'&&d.orders.at(-1).ncApproved8.by==='Ravi · ST-001'));ok('full slide approves NC without a PIN')
assert(await ev(()=>d.alerts8[0].text.startsWith('NC approved')&&!d.alerts8[0].read));await ev(()=>pop.close())

await ev(()=>go('Tables'));await order(6);await tap('#dock7 .make8');await txt('Skip details');await hold(1,1200);await p.fill('#tender7','2000');await tap('#done7');assert.equal(await ev(()=>d.orders.at(-1).method),'Cash');await ev(()=>pop.close());ok('cash payment')
await ev(()=>go('Orders'));await tap('.order9');assert(await p.locator('.receipt').isVisible());await ev(()=>pop.close());ok('order card opens its bill')

const widths=[]
for(const w of [320,360,390,430,768,1024]){await p.setViewportSize({width:w,height:844})
widths.push(await ev(()=>{const bad=[];for(const n of ['Tables','Takeaway','Kitchen','Orders']){go(n);if(document.body.scrollWidth>innerWidth+1)bad.push(innerWidth+' '+n)}return bad}))}
assert.deepEqual(widths.flat(),[]);ok('no sideways scrolling, 320 to 1024 px')
await p.setViewportSize({width:390,height:844});await ev(()=>go('Tables'))

await tap('.me9 summary');await txt('⇄ Switch staff');assert(await p.locator('#edit [name=staff]').isVisible());await ev(()=>pop.close())
if(!await ev(()=>document.querySelector('.me9').open))await tap('.me9 summary')
await txt('Lock · Login screen');await p.locator('.profiles button').first().tap();await p.keyboard.type('0002')
assert(await p.locator('.ncAlert9').first().isVisible());ok('account menu works and owner sees the NC notice')
await p.screenshot({path:'work/shots9/after-owner.png'})
assert.deepEqual(errors,[]);console.log('All checks passed')
}catch(e){console.log('FAIL',e.stack.split('\n').slice(0,6).join('\n'));process.exitCode=1}finally{await b.close()}})()
