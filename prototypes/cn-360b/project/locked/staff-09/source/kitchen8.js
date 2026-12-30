
function diet8(x){
let label=/ · Non-veg$/i.test(x.name)?'Non-veg':/ · Veg$/i.test(x.name)?'Veg':null
if(!label)return ''
let t=label==='Veg'?hi('Veg','शाकाहारी'):hi('Non-veg','मांसाहारी')
return `<span class="diet8 ${label==='Veg'?'veg8':'meat8'}" title="${t}" aria-label="${t}"><i></i></span>`
}
const expanded8=new Set()
function kitchen8(){
let live=d.tickets.filter(live6),past=d.tickets.filter(k=>!live6(k)),list=kview==='Live'?live:past
return `<div class="between kitchenTop"><div class=row>${['Live','History'].map((v,i)=>btn((i?hi('History','इतिहास'):hi('Live','अभी'))+' · '+(i?past:live).length,`kview='${v}';render()`,kview===v?'on':'')).join('')}</div>${btn(hindi?'English':'हिन्दी','hindi=!hindi;render()','soft')}</div>
<div class=legend8>${diet8({name:' · Veg'})}${hi('Veg','शाकाहारी')} ${diet8({name:' · Non-veg'})}${hi('Non-veg','मांसाहारी')} · ${hi('Unmarked = not specified','बिना निशान = जानकारी नहीं')}</div>
<div class=kitchen8 lang="${hindi?'hi':'en'}">${list.map(k=>ticket8(k,d.tickets.indexOf(k))).join('')||hi('No tickets here.','यहाँ कोई पर्ची नहीं है।')}</div>`
}
function ticket8(k,i){
let s=k.status==='Queued'?'Preparing':k.status,active=s==='Preparing',ready=s==='Ready',items=k.items.filter(x=>x.qty),done=items.filter(x=>x.done||s==='Served'||ready).length
return `<article class="ticket8 kot6 s${s}"><div class=between><b>#${k.number} · ${hi(place(k.table),k.table?'टेबल '+k.table:'पार्सल')}</b>${badge6(s)}</div>
<small>${clock8(k.time)} · ${esc(k.guest||'—')} ${k.from?' · '+hi('From table','पहले टेबल')+' '+k.from:''}</small>
<div class=madeBar><i style="width:${items.length?100*done/items.length:0}%"></i></div>
${instructions8(k.note,items,true)}
<div class=smallItems8>${items.slice(0,3).map(x=>`<span><b>${x.qty}×</b>${diet8(x)} ${translate(x.name)}${x.done||ready||s==='Served'?' ✓':''}</span>`).join('')}${items.length>3?`<small>+ ${items.length-3} ${hi('more','और')}</small>`:''}</div>
${(k.returns||[]).map(r=>`<div class=reversed>${badge6('Returned')} ${r.qty} × ${translate(r.name)} · ${translate(r.reason)}</div>`).join('')}
<details ontoggle="if(this.isConnected){if(this.open)expanded8.add(${k.number});else expanded8.delete(${k.number})}" ${expanded8.has(k.number)?'open':''}><summary>${hi('Item details','सभी आइटम')} · ${done}/${items.length}</summary><small>${dt(k.time)} · ${esc(k.sentBy||k.actor||'')}</small>
${k.items.map((x,n)=>!x.qty?'':`<div class="dish6 ${x.done?'made':''}"><b>${x.qty}×</b><span>${diet8(x)} ${translate(x.name)}</span>${active?btn(x.done?hi('Made ✓','तैयार ✓'):hi('Mark made','बन गया'),`markItem(${i},${n})`,x.done?'sage':'soft'):badge6(ready||s==='Served'?'Made':s)}</div>`).join('')}</details>
${active?btn(hi('All ready','सब तैयार'),`progressKOT(${i})`,'primary full6'):ready?`<div class=between>${btn(hi('Mark served','परोस दिया'),`progressKOT(${i})`,'sage')}${live6(k)?`<small data-left="${k.readyAt}" style="--delay7:-${now()-k.readyAt}ms">${hi('History in 5s','5 सेकंड में इतिहास')}</small>`:''}</div>`:''}</article>`
}
d.alerts8??=[]
function report8(o,text){
let entry={text,actor:operator(),server:o.openedBy,table:o.table,time:now(),start:o.start}
d.alerts8.unshift(entry)
noteAudit('Order edit',text+' · Server '+o.openedBy,o)
}
function state8(o){
return {table:o.table,server:o.openedBy,guest:plainGuest8(o),phone:o.phone||'',discount:o.discount?.amount||0,note:o.note,items:Object.fromEntries(o.items.map(i=>[i.id,{name:i.name,qty:i.qty,note:i.note||''}])),returns:o.returns?.length||0,nc:!!o.nc8}
}
let previous8=new Map(Object.values(d.open).map(o=>[o.start,state8(o)]))
function watch8(){
if(user===-2)return
let next=new Map()
for(let o of Object.values(d.open)){
let a=previous8.get(o.start),b=state8(o);next.set(o.start,b)
if(!a)continue
let edits=[]
for(let key of new Set([...Object.keys(a.items),...Object.keys(b.items)])){
let x=a.items[key],y=b.items[key]
if(x?.qty!==y?.qty)edits.push((y||x).name+' × '+(x?.qty||0)+' → '+(y?.qty||0))
if(y&&x?.note!==y.note&&!!(x?.note||y.note))edits.push(y.name+' · '+(y.note||'instructions removed'))
}
if(a.returns!==b.returns)edits.push('Return · '+o.returns.at(-1).reason)
if(a.note!==b.note)edits.push('Instructions · '+(b.note||'cleared'))
if(a.table!==b.table)edits.push(place(a.table)+' → '+place(b.table))
if(a.server!==b.server)edits.push('Server · '+a.server+' → '+b.server)
if(a.guest!==b.guest||a.phone!==b.phone)edits.push('Customer · '+b.guest)
if(a.discount!==b.discount)edits.push('Discount · '+money(a.discount)+' → '+money(b.discount))
if(a.nc!==b.nc)edits.push(b.nc?'NC approval requested':'NC request withdrawn')
if(edits.length)report8(o,edits.join(' / '))
}
let last=d.orders.at(-1)
if(last&&previous8.has(last.start)&&!next.has(last.start)){
if(last.reason)report8(last,'Cancelled · '+last.reason)
else if(last.ncApproved8)report8(last,'NC approved · '+money(total(last)))
else if(last.method==='Due')report8(last,'Customer dues · '+plainGuest8(last)+' · '+money(balance(last)))
for(let e of d.audit.filter(x=>x.start===last.start))e.bill=last.id
}
previous8=next
}
function alerts8(){
let waiting=Object.values(d.open).filter(x=>x.nc8),unread=d.alerts8.filter(x=>!x.read).length
return `<div class=alerts8>${waiting.map(o=>`<div class=between><b>NC · ${place(o.table)} · ${fmt(total(o))}</b>${btn('Review request',`pending8(${o.table})`,'primary')}</div>`).join('')}<details><summary>Order activity · ${unread} unread</summary><small>This browser · changes to open orders</small>${unread?btn('Mark read','read8()'):''}<div>${d.alerts8.slice(0,100).map(e=>`<p><b>${e.read?'':'● '}${place(e.table)} · ${esc(e.actor)}</b><small>${dt(e.time)} · Server ${esc(e.server)}</small>${esc(e.text)}</p>`).join('')||'No edits yet.'}</div></details></div>`
}
function read8(){if(!owner())return;for(let e of d.alerts8)e.read=true;refresh()}

