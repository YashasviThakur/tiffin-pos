// Fails if any staff screen differs from the locked copy. Run after every change: node work/check-staff-locked.cjs
const {chromium}=require('playwright-core'),path=require('path'),url=require('url').pathToFileURL
const locked='locked/staff-09/CN-360B-Staff.html',current=process.argv[2]||'outputs/CN-360B-Staff.html'
async function shots(b,file,w,h){
 const c=await b.newContext({viewport:{width:w,height:h},reducedMotion:'reduce',isMobile:w<600,hasTouch:w<1000}),p=await c.newPage(),out={}
 await p.clock.install({time:new Date('2027-01-05T12:00:00')});await p.addInitScript(()=>{let n=1;Math.random=()=>(n=n*48271%2147483647)/2147483647})
 await p.goto(url(path.resolve(file)).href);await p.clock.pauseAt(new Date('2027-01-05T12:00:05'))
 const grab=async name=>{await p.clock.runFor(1500);out[name]=await p.screenshot({fullPage:true,animations:'disabled',caret:'hide'})}
 await grab('sign-in')
 await p.locator('.profiles button').last().click();for(const k of '0001')await p.locator('.pad button',{hasText:new RegExp('^'+k+'$')}).click()
 await grab('start')
 for(const name of await p.evaluate(()=>allowed())){await p.evaluate(n=>go(n),name);await grab(name)}
 await c.close();return out
}
;(async()=>{const b=await chromium.launch({channel:'chrome'});let bad=0,n=0;try{
 for(const [w,h] of [[390,844],[820,1180],[1440,900]]){
  const [a,z]=await Promise.all([shots(b,locked,w,h),shots(b,current,w,h)])
  for(const k of new Set([...Object.keys(a),...Object.keys(z)])){n++;if(!a[k]||!z[k]||!a[k].equals(z[k])){bad++;console.log('CHANGED',w+'px',k)}}
 }
 console.log(bad?bad+' of '+n+' staff screens changed':'Staff side unchanged: '+n+' screens match the locked copy');process.exitCode=bad?1:0
}finally{await b.close()}})()
