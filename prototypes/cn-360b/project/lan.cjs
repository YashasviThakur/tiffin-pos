'use strict'
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const host='192.168.1.7',port=3608
const output=path.join(__dirname,'outputs')
const allowed=new Map([['/','CN-360B-iPhone.html'],['/CN-360B-iPhone.html','CN-360B-iPhone.html'],['/CN-360B-Staff.html','CN-360B-Staff.html']])
function onWifi(){return os.networkInterfaces()['Wi-Fi']?.some(i=>i.address===host&&i.netmask==='255.255.255.0')}
if(!onWifi())throw Error('Expected Wi-Fi address '+host+' /24. Check this PC’s Wi-Fi settings.')
const crypto=require('node:crypto')
const {salt,hash}=JSON.parse(fs.readFileSync(path.join(__dirname,'work','lan-auth.json'),'utf8'))
const sessions=new Map(),failed=new Map(),life=8*60*60*1000
const pinPage=message=>`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Kaffa House · Access</title><style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center;background:radial-gradient(ellipse at 50% 25%,#fffaf3,#e9dcca);color:#36261e;font:15px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;padding:18px}
form{width:min(100%,352px);padding:36px 26px;background:#fffdf9;border:1px solid #e2d5c5;box-shadow:0 18px 45px #55301c11;border-radius:26px;text-align:center}h1{font:normal 34px Georgia,serif;margin:8px 0 22px;letter-spacing:-1px}label{display:block;font-weight:600;text-align:left}input,button{display:block;width:100%;font:inherit;margin:8px 0;border-radius:14px;padding:14px}
input{letter-spacing:12px;padding-left:26px;font-size:22px;text-align:center;border:1px solid #cfbba8;color:#3c2417}input:focus{outline:2px solid #176247}button{color:white;background:linear-gradient(140deg,#1c7e5a,#07533e);font-weight:700;border:0;cursor:pointer;font-size:16px;margin:16px 0 0}p{margin:8px 0 0;color:#a22b25;font-size:14px}svg{fill:#74432b}
</style><form method="post" action="/unlock" target="_top">
<svg width="50" height="38" viewBox="0 0 60 44" aria-hidden="true"><g transform="rotate(34 19 22)"><ellipse cx="18" cy="22" rx="13" ry="20"/><path d="M18 1C6 22 30 22 18 43" stroke="#fffdf9" stroke-width="3" fill="none"/></g><g transform="rotate(-24 43 25)"><ellipse cx="43" cy="25" rx="11" ry="17"/><path d="M43 7C33 25 53 25 43 43" stroke="#fffdf9" stroke-width="3" fill="none"/></g></svg>
<h1>Kaffa House</h1><label>Access code<input name="pin" type="password" inputmode="numeric" autocomplete="off" minlength="4" maxlength="4" pattern="[0-9]{4}" required placeholder="••••"></label>
${message?'<p role="alert">'+message+'</p>':''}<button>Open preview →</button></form></html>`
function access(req,res,ip,fail){
 const until=failed.get(ip)
 if(until?.end>Date.now()&&until.count>=5){res.writeHead(429,{'Retry-After':'60'});return res.end(pinPage('Too many attempts. Wait one minute.'))}
 if(req.headers.origin&&req.headers.origin!=='http://'+host+':'+port)return fail(403)
 if(!req.headers['content-type']?.startsWith('application/x-www-form-urlencoded'))return fail(415)
 let body=''
 req.on('data',data=>{if(body.length<=128)body+=data.toString('utf8')})
 req.on('end',()=>{
 const value=new URLSearchParams(body).get('pin')||''
 if(body.length>128||!/^\d{4}$/.test(value)||!crypto.timingSafeEqual(crypto.scryptSync(value,salt,32),Buffer.from(hash,'hex'))){
 const record=failed.get(ip),time=Date.now()
 failed.set(ip,record&&record.end>time?{...record,count:record.count+1}:{count:1,end:time+60000})
 res.writeHead(401);return res.end(pinPage('Incorrect access code. Try again.'))
 }
 failed.delete(ip)
 const key=crypto.randomBytes(32).toString('hex')
 sessions.set(key,{ip,end:Date.now()+life})
 res.writeHead(303,{'Location':'/','Set-Cookie':'kaffa_view='+key+'; HttpOnly; Path=/; SameSite=Strict; Max-Age='+life/1000});res.end()
 })
}
setInterval(()=>{for(let list of [sessions,failed])for(let [key,info] of list)if(info.end<Date.now())list.delete(key)},60000).unref()
const server=http.createServer((req,res)=>{
 const fail=(status)=>{res.writeHead(status,{'Cache-Control':'no-store'});res.end()}
 if(!req.socket.remoteAddress.startsWith('192.168.1.')||req.headers.host!==host+':'+port)return fail(403)
 res.setHeader('Cache-Control','no-store')
 res.setHeader('Content-Type','text/html; charset=utf-8')
 res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'self'; form-action 'self'; base-uri 'none'")
 res.setHeader('Referrer-Policy','same-origin')
 const ip=req.socket.remoteAddress
 if(req.url==='/unlock'&&req.method==='POST')return access(req,res,ip,fail)
 if(!['GET','HEAD'].includes(req.method))return fail(405)
 const file=allowed.get(req.url.split('?')[0])
 if(!file)return fail(404)
 const token=/(?:^|;\s*)kaffa_view=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie||'')?.[1]
 const session=sessions.get(token)
 if(!session||session.ip!==ip||session.end<=Date.now()){
  res.writeHead(200);return res.end(req.method==='HEAD'?undefined:pinPage(''))
 }
 fs.readFile(path.join(output,file),(err,data)=>{
  if(err)return fail(503)
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Content-Length':data.length,'Cache-Control':'no-store, max-age=0','X-Content-Type-Options':'nosniff','X-Frame-Options':'SAMEORIGIN','Referrer-Policy':'no-referrer','Content-Security-Policy':"frame-ancestors 'self'; base-uri 'none'; object-src 'none'; form-action 'self'"})
  res.end(req.method==='HEAD'?undefined:data)
 })
})
server.listen(port,host,()=>console.log('CN-360B at http://'+host+':'+port+'/'))
setInterval(()=>{if(!onWifi()||!fs.existsSync(path.join(output,'CN-360B-Staff.html')))server.close(()=>process.exit(0))},15000).unref()

