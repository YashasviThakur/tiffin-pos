
const variantBase8=x=>x.name.replace(/ · (Veg|Non-veg|Full|Half)$/i,'')
function variants8(choices){
let blocks=new Map()
for(let x of choices){
let name=variantBase8(x),key=name===x.name?'single'+x.id:x.group+'|'+name
if(!blocks.has(key))blocks.set(key,[])
blocks.get(key).push(x)}
return [...blocks.values()].map(a=>a.length<2?a[0]:{...a[0],name:variantBase8(a[0]),options8:a})
}
function variantRow8(x,o){
let items=x.options8,q=sum(items,it=>o.items.find(i=>i.id===it.id)?.qty||0),range=items.map(x=>x.price)
return `<button class=food7 onclick="variant8(${x.id})">${itemArt(x)}<span><b>${esc(x.name)}</b><small>From ${money(Math.min(...range))} · ${items.map(i=>i.name.split(' · ').pop()).join(' / ')}</small></span></button>`+btn(q?q+' added ▾':'＋ Add',`variant8(${x.id})`,'plus7')
}
function variant8(id){
let x=d.menu[id],options=d.menu.filter(i=>i.active&&i.group===x.group&&variantBase8(i)===variantBase8(x))
sheet7(`<h2>${esc(variantBase8(x))}</h2><p>Choose an option</p><div class=options8>${options.map(i=>btn(`${diet8(i)}<b>${esc(i.name.split(' · ').at(-1))}</b><span>${money(i.price)} ＋</span>`,`pop.close();add(${i.id},1);$('list7').innerHTML=menuList7();filterProducts(term)`)).join('')}</div>`)
}
function tools8(){return `<div class=tool7>${allowed().includes('Recipes')?btn(icon('Recipes',17)+'Recipes','browse7()'):''}${table?btn('⇄ Transfer','transfer('+table+')','red7'):''}</div>`}
function meta8(o){
return `<div class=meta8>${btn('Server · '+esc(o.openedBy)+' ▾',`assign8(${table},false,true)`)}${btn('Customer view','viewer8()')}${bookFlag8(table)}</div>`
}
function viewer8(){
let o=current()
sheet7(`<div class=viewer8><h2>${esc(d.config.name)}</h2><p>${place(table)} · Your order</p>${summary7(o)}${o.discount?row('Discount','−'+fmt(o.discount.amount)):''}<div class=total7>Total <strong>${fmt(total(o))}</strong></div><small>Order preview · Payment has not been recorded</small>${btn('Back to counter','pop.close()','soft')}</div>`)
}
function orderStaff7(o){
return `<div class=by7><span>Server · ${esc(o.openedBy)}</span><small>Operator · ${esc(operator())}</small></div>`
}
function dock7(o){
let q=qty7(o),n=pending7(o)
return `<button class=jump onclick="toggleCart(true)"><span aria-live=polite>${q} item${q===1?"":"s"} · ${money(total(o))}</span><small>View order ↑</small></button>${n?btn('Send KOT',"checkGuest7('kot')",'send7'):q?'<span class=sent7>✓ Sent</span>':''}<button class="green7 make8" ${q?'':'disabled'} onclick="pay()">Create bill</button>`
}
function cartInner7(o){
return `${o.moves?.length?'<small>'+esc(trailText(o))+'</small>':''}${orderRows(o)}${instructions8(o.note)}
<div class=between>${btn(o.note?'Edit instructions':'+ Kitchen instructions','quickNote(-1)','soft')}${btn('Customer view','viewer8()','plain6')}</div>
<div class=between>${btn(o.items.length?'Cancel order':'Release table','release()','cancelOrder')}${table?btn('⇄ Transfer','transfer('+table+')','red7'):''}</div>`
}
function cartFoot7(o){
return `<div class=between><b>${qty7(o)} items · ${pending7(o)} unsent</b><strong>${fmt(total(o))}</strong></div><div class=row>${pending7(o)?btn('Send KOT',"checkGuest7('kot')",'send7'):''}<button ${qty7(o)?'':'disabled'} class="green7 make8" onclick="pay()">Create bill</button></div>`
}

const combos8=[['Less spicy','More spicy'],['No sugar','Less sugar'],['Less ice'],['No onion'],['No garlic'],['No dairy']]
function instructions8(note,items=[],lang=false){
let list=items.filter(x=>x.note?.trim())
if(!note?.trim()&&!list.length)return ''
const label=(en,h)=>lang?hi(en,h):en,show=x=>lang?translate(x):esc(x)
function tags8(s){
return s.split(/,\s*|\n/).filter(x=>x.trim()).map(x=>`<b class="${/^(?:no |without |avoid )/i.test(x.trim())?'omit8':''}">${show(x.trim())}</b>`).join('')
}
return `<section class=instructions8><strong class=noteTitle8><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 7h14v14l-3-2-4 2-4-2-3 2zM12 2v6M9 11h6M9 15h4"/></svg>${label('Kitchen instructions','रसोई के निर्देश')}</strong>
${note?.trim()?`<div><span>${label('Whole order','पूरे ऑर्डर के लिए')}</span><p>${tags8(note)}</p></div>`:''}
${list.map(x=>`<div><span>${x.qty}× ${show(x.name)}</span><p>${tags8(x.note)}</p></div>`).join('')}</section>`
}
function note8(id){
let o=current(),item=o.items.find(x=>x.id===id),target=item||o,selected=new Set(),free=[]
for(let part of (target.note||'').split(/,\s*/)){if(combos8.flat().includes(part))selected.add(part);else if(part)free.push(part)}
form('Kitchen instructions',`<div class=editNotes8><div class=scope8>${icon('Kitchen',22)}<span>${item?item.qty+'× '+esc(item.name):'Whole order'}<small>${place(table)} · ${item?'Only this dish':'Applies to every item'}</small></span></div>
<div id=prefs8></div><label>Other instructions<textarea name=extra maxlength=200 rows=2 placeholder="e.g. Serve the drinks first">${esc(free.join(', '))}</textarea></label><div id=preview8></div></div>`,f=>{
let text=[...selected,f.extra.trim()].filter(Boolean).join(', ')
target.note=text
ticketsFor(o).filter(k=>k.status==='Queued').forEach(k=>{if(item)k.items.filter(i=>i.id===id).forEach(i=>i.note=text);else k.note=text})
},'Save instructions')
function preview(){
let text=[...selected,$('edit').elements.extra.value.trim()].filter(Boolean).join(', ')
$('preview8').innerHTML=text?instructions8(item?'':text,item?[{...item,note:text}]:[]):''
}
function paint(){
$('prefs8').innerHTML=combos8.flat().map((s,i)=>`<button type=button data-k="${i}" aria-pressed="${selected.has(s)}">${s}</button>`).join('')
preview()
}
$('prefs8').onclick=e=>{
let el=e.target.closest('button');if(!el)return
let s=combos8.flat()[+el.dataset.k]
if(selected.has(s))selected.delete(s)
else{for(let option of combos8.find(c=>c.includes(s)))selected.delete(option);selected.add(s)}
paint();$('prefs8').querySelector(`[data-k="${el.dataset.k}"]`).focus({preventScroll:true})
}
$('edit').elements.extra.oninput=preview;paint()
}

function match8(){
let f=$('guest7').elements,n=f.gname.value.toLowerCase().trim(),p=digits7(f.mobile.value)
f.cid.value=''
if(!allowed().includes('Customers'))return
let list=d.clients.filter(c=>(p.length>=3&&digits7(c.phone).includes(p))||(n.length>=2&&c.name.toLowerCase().includes(n))).sort((a,b)=>Number(digits7(b.phone)===p)-Number(digits7(a.phone)===p)).slice(0,4)
$('matches8').innerHTML=list.length?'<small>Is this your customer?</small>'+list.map(c=>btn(esc(c.name)+'<small>'+(esc(c.phone)||'Profile '+c.id)+'</small>',`choose8(${c.id})`)).join(''):''
}
function choose8(id){
let c=customer(id),f=$('guest7').elements
f.cid.value=id;f.gname.value=c.name;f.mobile.value=c.phone||f.mobile.value
$('matches8').innerHTML='<small>✓ Linked to '+esc(c.name)+' · C'+id+'</small>'
}
function checkGuest7(action){
let o=current(),k=action==='kot',c=customer(o.customer)
if(!o.items.length||k&&!pending7(o))return
sheet7(`<h2>${k?'Send to kitchen':'Customer details'} · ${place(table)}</h2>${orderStaff7(o)}
${k?summary7(o,true):''}<div class=between>${btn('Edit items & instructions','pop.close();toggleCart(true)','plain6')}<b>${k?pending7(o)+' new':fmt(total(o))}</b></div>
<form id=guest7><input type=hidden name=cid value="${o.customer||''}"><label>Customer name · optional<input name=gname autocomplete=off maxlength=64 placeholder="Type to find a customer" value="${esc(c?.name||o.guest||'')}"></label>${phoneField7(o.phone||c?.phone)}
<div id=matches8>${c?'<small>✓ Linked to '+esc(c.name)+'</small>':''}</div>
${allowed().includes('Customers')?'<label class=remember8><input type=checkbox name=remember> Save new customer for next time</label>':''}
<p role=alert id=bad7></p>${!k&&pending7(o)?'<small>Billing now skips the kitchen for unsent items.</small>':''}
<div class=submit7>${btn(k?'Send without name':'Skip details','skip8()','skipDetails8')}<button class=green7>${k?'Send KOT':'Continue to bill'} →</button></div></form>`)
let el=$('guest7'),f=el.elements
el.oninput=e=>{if(['gname','mobile'].includes(e.target.name))match8()}
el.onsubmit=e=>{
e.preventDefault()
let phone=digits7(f.mobile.value),name=f.gname.value.trim(),cid=+f.cid.value||0
let err=m=>$('bad7').textContent=m
if(phone&&!valid7(phone)&&phone!==customer(cid)?.phone)return err('Enter a valid 10-digit mobile number.')
if(allowed().includes('Customers')&&phone){
let other=d.clients.find(x=>digits7(x.phone)===phone)
if(other&&other.id!==cid){$('matches8').innerHTML=btn('Use '+esc(other.name)+' · '+esc(other.phone),`choose8(${other.id})`);return err('Number already saved. Confirm this profile or correct the phone.')}
}
if(f.remember?.checked&&!cid){
if(!name||!valid7(phone))return err('Name and mobile number are required to save a profile.')
cid=Math.max(0,...d.clients.map(x=>x.id))+1;d.clients.push({name,id:cid,phone,email:'',notes:''})
}
Object.assign(o,{customer:cid,phone,guest:name,checked7:true})
for(let ticket of ticketsFor(o))ticket.guest=guest(o)
save();pop.close()
if(k)kot();else{render();checkout7()}
}
}
function skip8(){
let f=$('guest7').elements
f.cid.value=f.gname.value=f.mobile.value=''
if(f.remember)f.remember.checked=false
$('guest7').requestSubmit()
}

