// Sign-in check: two passwords only. Usage: node work/qalogin9.cjs
const {chromium}=require('playwright-core'),assert=require('node:assert'),path=require('path')
;(async()=>{const b=await chromium.launch({channel:'chrome'});try{
const p=await b.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true}),errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(4000)
const ev=(f,a)=>p.evaluate(f,a),ok=m=>console.log('ok  ',m),url=require('url').pathToFileURL(path.resolve('work/staged9.html')).href
const enter=async(who,code)=>{await p.locator('.profiles button',{hasText:who}).first().tap();for(const c of code)await p.locator('.pad button',{hasText:new RegExp('^'+c+'$')}).tap();await p.waitForTimeout(120);return ev(()=>user)}
await p.goto(url)
assert.equal(await p.locator('.profiles button').count(),2);assert.match(await p.locator('.demo').innerText(),/Staff\s+0001\s+Owner\s+0002/)
const box=await p.locator('.demo').boundingBox();assert(box.y+box.height<=844,'passwords below the fold');await p.screenshot({path:'work/owner9/login.png'});ok('two profiles, both passwords shown on screen')
for(const [who,code] of [['Owner','1212'],['Owner','0001'],['Staff','0002'],['Staff','1212']])assert.equal(await enter(who,code),-2,who+' '+code);ok('old and swapped passwords are refused')
assert.equal(await enter('Owner','0002'),-1);ok('owner 0002')
// a browser that already holds extra staff with their own PINs
await ev(()=>{d.staff[0].pin='7777';d.staff.push({name:'Asha',pin:'4321',rights:['Tables']});save();go('Staff')})
await p.locator('button',{hasText:'Onboard staff'}).tap();assert.equal(await p.locator('#edit input[type=password]').count(),0);await p.locator('#edit [name=name]').fill('Dev');await p.locator('#edit .primary').tap();assert.equal(await ev(()=>d.staff.at(-1).name),'Dev');ok('new staff need no password')
await ev(()=>logout());assert.equal(await p.locator('.profiles button').count(),2);assert.equal(await enter('Staff','0001'),0);ok('staff 0001 works over saved PINs')
await ev(()=>switch7());assert.equal(await p.locator('#edit input').count(),0);await p.selectOption('#edit [name=staff]','1');await p.locator('#edit .primary').tap();assert.equal(await ev(()=>staffName7()),'Asha');ok('switch staff by name only')
const asks=[];p.on('dialog',async e=>{asks.push(e.message());e.type()==='prompt'?await e.accept(asks.length===1?'1212':asks.length===2?'0002':'test'):await e.accept()})
assert.equal(await ev(()=>approve()),false);assert.equal(await ev(()=>approve()),true);ok('order cancelling still asks for the owner password: 0002')
assert.deepEqual(errors,[]);console.log('Login checks passed')
}catch(e){console.log('FAIL',e.stack.split('\n').slice(0,5).join('\n'));process.exitCode=1}finally{await b.close()}})()
