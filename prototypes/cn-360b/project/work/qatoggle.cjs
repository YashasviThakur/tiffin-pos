// View toggle check. Usage: node work/qatoggle.cjs
const {chromium}=require('playwright-core'),assert=require('node:assert'),path=require('path'),fs=require('fs'),url=require('url').pathToFileURL
;(async()=>{const b=await chromium.launch({channel:'chrome'});fs.mkdirSync('work/toggle',{recursive:true});try{
for(const [name,w,h] of [['desktop',1440,900],['tab',820,1180],['phone',390,844]]){
 const c=await b.newContext({viewport:{width:w,height:h}}),p=await c.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message))
 await p.goto(url(path.resolve('outputs/CN-360B-iPhone.html')).href);await p.waitForTimeout(400)
 const look=()=>p.evaluate(()=>{const a=document.querySelector('iframe'),r=a.getBoundingClientRect();return{on:document.querySelector('[aria-pressed=true]').textContent.trim(),inner:parseInt(a.style.width),shown:Math.round(r.width),over:document.documentElement.scrollWidth>innerWidth}})
 const first=await look();assert.equal(first.on,w>680?'Desktop / Tablet':'Phone')
 for(const [label,key] of [['Phone','phone'],['Desktop / Tablet','wide']]){
  await p.getByRole('button',{name:label}).click();await p.waitForTimeout(450);const v=await look()
  assert.equal(v.on,label);assert(!v.over,'sideways scroll');assert(v.shown<=w+1,'frame wider than screen')
  if(key==='phone')assert(v.inner<=540,'phone width '+v.inner);else assert(v.inner===(w>680?w:820),'wide width '+v.inner)
  await p.screenshot({path:`work/toggle/${name}-${key}.png`});console.log('ok  ',name,label,'app width',v.inner)}
 await p.getByRole('button',{name:'Phone'}).click();await p.reload();await p.waitForTimeout(300);assert.equal((await look()).on,'Phone');assert.deepEqual(errors,[]);await c.close()}
console.log('Toggle checks passed')
}catch(e){console.log('FAIL',e.message.slice(0,300));process.exitCode=1}finally{await b.close()}})()
