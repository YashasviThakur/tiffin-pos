
// Staff 09 · phone-view redesign. Appended after the Staff 08 modules; later declarations replace earlier ones.
const tone9=s=>'type'+s.replaceAll(' ','')
const chevron9='<span class=chev9 aria-hidden=true>▾</span>'
function identity7(){
return `<details class=me9><summary aria-label="Account: ${esc(staffName7())}"><i></i><span>${esc(staffName7())}<small>${staffCode()}</small></span>${chevron9}</summary>
<div>${btn('⇄ Switch staff','switch7()')}${btn(icon('Lock',17)+'Lock · Login screen','logout()')}</div></details>`
}
document.addEventListener('click',e=>{for(let m of document.querySelectorAll('.me9[open]'))if(!m.contains(e.target))m.open=false})

// ---- Tables -------------------------------------------------------------
function takeCard9(){
let p=d.open[0],s=p?(p.nc8?'NC pending':seatStatus(p)):'Available'
return `<button class="take9 ${tone9(s)}" onclick="seat(0)"><span class=takeIcon9>${icon('Takeaway',24)}</span>
<span class=takeText9><b>Takeaway</b><small>${p?esc(plainGuest8(p))+' · '+qty7(p)+(qty7(p)===1?' item':' items'):'Pack an order without a table'}</small></span>
<span class=takeSide9>${p?`<strong>${money(total(p))}</strong><em>${s}</em>`:'<strong class=new9>＋ New</strong>'}</span></button>`
}
// Folded queue: one upright button per waiting order, named in words as well as colour.
function rail9(j){
let name=+j.t?'T'+j.t:icon('Takeaway',20),open=j.stage==='To pay'?'reviewDue('+j.t+')':j.order?'seat('+j.t+')':'queue8=true;render()'
return `<button type=button class="st${j.stage.replaceAll(' ','')}" onclick="${open}" aria-label="${place(j.t)}, ${j.stage}, ${Math.floor((now()-j.start)/60000)} minutes"><b>${name}</b><small>${j.stage==='New items'?'New':j.stage}</small></button>`
}
// Tablet queue card: everything visible, one tap to act (the phone keeps the Staff 08 fold-out card).
const wide9=matchMedia('(min-width:681px)')
wide9.addEventListener('change',()=>{if(user>=0&&page==='Tables'&&!pop.open)render()})
function card9(j){
let {order:o,t,stage,start,i,closed}=j,k=d.tickets[i],prep=stage==='Preparing',ready=stage==='Ready',pay=stage==='To pay'
let list=j.items.filter(x=>x.qty)
let open=o?btn(pay?'Review '+money(total(o)):'Open order',(pay?'reviewDue(':'seat(')+t+')',pay?'primary':'soft'):closed&&allowed().includes('Orders')?btn('View bill','invoice('+closed.id+')','soft'):''
let step=(prep||ready)&&allowed().includes('Kitchen')?btn(ready?'Mark served':'Mark ready','progressKOT('+i+')','green7'):''
return `<article class="task8 card9 type${stage.replaceAll(' ','')}" aria-label="${place(t)}, ${stage}"><header><b>${place(t)}${k?' · #'+k.number:''}</b><small data-age=${start}>${Math.floor((now()-start)/60000)} min</small></header>
${stageTag(stage)}
<ul>${list.map(x=>`<li><b>${x.qty}×</b><span>${esc(x.name)}${x.note?.trim()?`<em class=notes9>${chips9(x.note)}</em>`:''}</span></li>`).join('')||'<li>No items yet</li>'}</ul>
${j.note?.trim()?`<p class=notes9>${chips9(j.note)}</p>`:''}
${open||step?`<div class=acts9>${open}${step}</div>`:''}</article>`
}
function floor8(){
let jobs=prepJobs(),busy=Object.keys(d.open).filter(Number).length,n=d.config.count,ready=jobs.filter(j=>j.stage==='Ready').length
let filter=j=>lane==='Active'||(lane==='Other'?['New items','Seated','Served'].includes(j.stage):j.stage===lane)
let bookings=Object.keys(d.holds).sort((a,b)=>d.holds[a].time-d.holds[b].time)
return `<div class="room8 ${queue8?'':'fold8'} ${boardTab==='Queue'?'phoneQueue8':''}">
<div class=mobile8>${btn('Tables · '+busy+'/'+n,"switchBoard('Tables')",boardTab==='Tables'?'on':'')}${btn('Queue · '+jobs.length+(ready?' ('+ready+' ready)':''),"switchBoard('Queue')",boardTab==='Queue'?'on':'')}</div>
<section class=jobs8 aria-label="Service queue"><button type=button class=queueHead8 aria-expanded="${queue8}" aria-label="${queue8?'Hide':'Show'} service queue, ${jobs.length} waiting" onclick="queue8=!queue8;render()">${icon('Kitchen',22)}<b>${queue8?'Service queue':'Queue'}</b><em>${jobs.length}</em><span aria-hidden=true>${queue8?'‹':'›'}</span></button>
${queue8?'':`<div class=rail9>${jobs.map(rail9).join('')}</div>`}
<div class=queueList8><div class=filter8 role=group aria-label="Show in queue">${['Active','Ready','Preparing','To pay','Other'].map(s=>`<button type=button class="${lane===s?'on':''}" aria-pressed="${lane===s}" onclick="chooseLane('${s}')">${s}</button>`).join('')}</div>
${jobs.filter(filter).map(wide9.matches?card9:job8).join('')||'<p>No matching tickets.</p>'}</div></section>
<section class=seats8>${takeCard9()}
<div class=capacity8><div><b>Seating capacity</b><small>${busy} of ${n} tables occupied · ${bookings.length} booked</small></div><span class=availableMeter><i style="width:${100*busy/n}%"></i></span></div>
${bookings.length?`<div class=reservations8>${bookings.map(t=>btn('T'+t+' · '+slotLabel8(d.holds[t])+' · '+esc(d.holds[t].name),'booking8('+t+')',dueSoon8(d.holds[t])?'soon8':'')).join('')}</div>`:''}
<div class=seatsGrid8>${Array.from({length:n},(_,i)=>seat8(i+1)).join('')}</div>
<details class=drawer8><summary>Cash count · ${shift()?'Shift open':'Optional'}</summary><p>Enter your starting cash to compare the till with cash sales minus expenses at closing. You can bill without starting a shift.</p>${shiftBtn()}</details>
<div class=links8>${['Expenses','Customer Dues','Orders'].filter(n=>allowed().includes(n)).map(n=>btn(n,`go('${n}')`)).join('')}</div></section></div>`
}

// ---- Who is serving: one tap on a staff card ----------------------------
function assign8(t,seating=false,edit=false){
let h=d.holds[t],o=d.open[t]
if(!edit&&o||seating&&!h)return
let roster=d.staff.flatMap((s,i)=>s.rights.includes('Tables')?[{name:staffName7(i),id:staffID7(i)}]:[])
roster.push({name:'Owner',id:'OWN-01'})
let label=x=>x.name+' · '+x.id
let pick=server=>{
if(!server||!edit&&d.open[t])return
if(edit){o.openedBy=server;pop.close();refresh();return}
let booking=seating?h:null
if(seating)delete d.holds[t]
d.open[t]={table:t,start:now(),openedBy:server,entered8:operator(),guest:booking?.name||'',phone:booking?.phone||'',customer:0,booking,draft7:true,note:'',occasion:'Regular',items:[],log:[]}
if(booking)noteAudit('Reservation','Seated · '+booking.size+' guests',d.open[t])
save();pop.close();loadSeat(t)
}
let current=edit?o.openedBy:operator()
sheet7(`<h2>${edit?'Change server':place(t)}</h2>${h?`<p class=notice8>${seating?'Seating '+esc(h.name):'Next booking · '+slotLabel8(h)+' · keep the table free by arrival'}</p>`:''}
<p class=ask9>Who is serving? Tap a name.</p>
<div class=crew9>${roster.map((x,i)=>`<button type=button data-s="${i}" class="${label(x)===current?'mine9':''}"><i>${esc(x.name.slice(0,1).toUpperCase())}</i><b>${esc(x.name)}</b><small>${x.id}${label(x)===operator()?' · You':''}</small></button>`).join('')}
<button type=button class=other9><i>＋</i><b>Someone else</b><small>Type a name</small></button></div>
<form id=other9 hidden><label>Server name<input name=other maxlength=45 autocomplete=off required></label><button class=green7>${edit?'Update server':'Open menu →'}</button></form>`)
pop.querySelector('.crew9').onclick=e=>{
let el=e.target.closest('button');if(!el)return
if(el.classList.contains('other9')){$('other9').hidden=false;$('other9').elements.other.focus();return}
pick(label(roster[+el.dataset.s]))
}
$('other9').onsubmit=e=>{e.preventDefault();pick($('other9').elements.other.value.trim())}
}

// ---- Sheets get a Back button --------------------------------------------
function sheet7(html,backTo='pop.close()'){
modal(html);pop.classList.add('sheet7')
pop.lastElementChild.remove()
pop.insertAdjacentHTML('afterbegin',`<div class=sheetBar9><button type=button class=back9 onclick="${backTo}">${icon('Back',18)}Back</button><button type=button class=x7 aria-label="Close" onclick="pop.close()">${icon('Close')}</button></div>`)
}

// ---- Kitchen: compact grid with a live preparing timer -------------------
const span9=ms=>{let s=Math.max(0,Math.floor(ms/1000));return Math.floor(s/60)+':'+String(s%60).padStart(2,'0')}
setInterval(()=>{for(let el of document.querySelectorAll('[data-since]')){let ms=now()-Number(el.dataset.since);el.textContent=span9(ms);el.closest('.ticket9')?.classList.toggle('late9',ms>=15*60000)}},1000)
function kitchen8(){
let live=d.tickets.filter(live6),past=d.tickets.filter(k=>!live6(k)),list=kview==='Live'?live:past.slice().reverse()
return `<div class="between kitchenTop"><div class=row>${['Live','History'].map((v,i)=>btn((i?hi('History','इतिहास'):hi('Live','अभी'))+' · '+(i?past:live).length,`kview='${v}';render()`,kview===v?'on':'')).join('')}</div>${btn(hindi?'English':'हिन्दी','hindi=!hindi;render()','soft')}</div>
<div class=kitchen9 lang="${hindi?'hi':'en'}">${list.map(k=>ticket8(k,d.tickets.indexOf(k))).join('')||hi('No tickets here.','यहाँ कोई पर्ची नहीं है।')}</div>`
}
function chips9(note){
return (note||'').split(/,\s*|\n/).filter(x=>x.trim()).map(x=>`<b class="${/^(?:no |without |avoid )/i.test(x.trim())?'omit9':''}">${translate(x.trim())}</b>`).join('')
}
function ticket8(k,i){
let s=k.status==='Queued'?'Preparing':k.status,active=s==='Preparing',ready=s==='Ready'
let age=now()-k.time,done=k.readyAt?k.readyAt-k.time:null
let clock=active?`<strong class=timer9 data-since="${k.time}">${span9(age)}</strong>`:`<strong class=timer9>${done===null?'—':span9(done)}</strong>`
return `<article class="ticket9 s${s} ${active&&age>=15*60000?'late9':''}"><header><b>${hi(place(k.table),k.table?'टेबल '+k.table:'पार्सल')}</b>${clock}</header>
<small class=meta9>${clock8(k.time)} · ${esc(k.guest||'—')}</small>
${k.note?.trim()?`<p class="notes9 whole9"><span>${hi('Whole order','पूरा ऑर्डर')}</span>${chips9(k.note)}</p>`:''}
<ul>${k.items.filter(x=>x.qty).map(x=>`<li><b>${x.qty}×</b><span>${diet8(x)} ${translate(x.name)}${x.note?.trim()?`<em class=notes9>${chips9(x.note)}</em>`:''}</span></li>`).join('')}</ul>
${(k.returns||[]).map(r=>`<p class=returned9>${hi('Returned','वापस')} · ${r.qty}× ${translate(r.name)} · ${translate(r.reason)}</p>`).join('')}
${active?btn(hi('All ready','सब तैयार'),`progressKOT(${i})`,'go9'):ready?btn(hi('Served','परोस दिया'),`progressKOT(${i})`,'go9 served9'):''}</article>`
}

// ---- Customer details and bill -------------------------------------------
function lines9(o,kot=false){
let list=o.items.map(i=>({...i,qty:kot?i.qty-i.sent:i.qty})).filter(i=>i.qty>0)
return `<table class=bill9><thead><tr><th>#</th><th>Item</th><th>Qty</th><th>Price</th></tr></thead><tbody>${list.map((i,n)=>`<tr><td>${n+1}</td><td>${esc(i.name)}${i.note?`<small>${esc(i.note)}</small>`:''}</td><td>${i.qty}</td><td>${money(i.qty*i.price)}</td></tr>`).join('')}</tbody></table>`
}
function checkGuest7(action){
let o=current(),k=action==='kot',c=customer(o.customer)
if(!o.items.length||k&&!pending7(o))return
let from=action==='edit'?'checkout7()':'pop.close()'
sheet7(`<h2>${k?'Send to kitchen':'Customer'}</h2><p class=sub9>${place(table)} · ${k?pending7(o)+' new item'+(pending7(o)===1?'':'s'):qty7(o)+' item'+(qty7(o)===1?'':'s')+' · '+fmt(total(o))}</p>
<form id=guest7><input type=hidden name=cid value="${o.customer||''}">
${phoneField7(o.phone||c?.phone)}
<label>Customer name · optional<input name=gname autocomplete=off maxlength=64 placeholder="Type to find a customer" value="${esc(c?.name||o.guest||'')}"></label>
<div id=matches8>${c?'<small>✓ Linked to '+esc(c.name)+'</small>':''}</div>
${allowed().includes('Customers')?'<label class=remember8><input type=checkbox name=remember> Save new customer for next time</label>':''}
<p role=alert id=bad7></p>
${k?lines9(o,true)+instructions8(o.note):''}
${btn('Edit items &amp; instructions','pop.close();toggleCart(true)','edit9')}
${!k&&pending7(o)?'<small class=warn9>Billing now skips the kitchen for unsent items.</small>':''}
<div class=submit7>${btn(k?'Send without name':'Skip details','skip8()','skipDetails8')}<button class=green7>${k?'Send KOT':'Continue to bill'} →</button></div></form>`,from)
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
function checkout7(){
let o=current();if(!o?.items.length)return
if(o.nc8)return pending8(table)
if(!o.checked7)return checkGuest7('bill')
o.billed??=now();save()
let five=o.discount?.reason==='Standard 5%'
sheet7(`<h2>${place(table)} · Bill</h2>
<button type=button class=who9 onclick="checkGuest7('edit')"><span><b>${esc(plainGuest8(o))}</b><small>${o.phone?'+91 '+esc(o.phone)+' · ':''}Server ${esc(o.openedBy.split(' · ')[0])}</small></span><em>Edit</em></button>
${o.moves?.length?'<small>'+esc(trailText(o))+'</small>':''}${lines9(o)}
<div class=discount8>${btn(five?'✓ 5% · Remove':'5% off','preset8()',five?'on':'soft')}${btn('Custom','applyDiscount()')}<span>${o.discount?'−'+fmt(o.discount.amount):'No discount'}</span></div>
<div class=total7><b>Total</b><strong>${fmt(total(o))}</strong></div>
${pending7(o)?'<small class=warn9>'+pending7(o)+' item'+(pending7(o)===1?'':'s')+' will skip the kitchen</small>':''}
<p class=holdHint8 role=status>Hold for 1 second · UPI and Card mark paid</p>
<div class=pay7>${['UPI','Cash','Card','NC'].map((m,i)=>`<button type=button oncontextmenu="return false" onpointerdown="startPress8(this,'${m}',event)" onpointerleave="cancelPress8()" onkeydown="if(['Enter',' '].includes(event.key)){event.preventDefault();startPress8(this,'${m}',event)}" onclick="if(this.isConnected)document.querySelector('.holdHint8').textContent='Keep pressing ${m} for one second'" class="payHold8 ${i===0?'green7':''}" aria-label="${m}, hold for one second">${icon(['Overview','Expenses','Orders','Home'][i],19)}${m}</button>`).join('')}</div>
<div class=between>${canDue()?btn('Partial or unpaid','onAccount()','plain6'):'<span></span>'}<small>NC notifies the owner</small></div>`,"checkGuest7('edit')")
}

// ---- NC: slide to approve, owner is notified -----------------------------
function request8(){ncSheet9()}
function pending8(t){if(!d.open[t])return;table=t;ncSheet9()}
function ncSheet9(){
let o=current();if(!o?.items.length)return
sheet7(`<h2>${place(table)} · NC approval</h2><p class=sub9>${fmt(total(o))} will not be charged. The owner is notified with your name.</p>
${lines9(o)}
<div class=slide9><span>Slide to approve NC →</span><button type=button aria-label="Slide right to approve NC">→</button></div>
<p role=alert id=bad7></p>${btn('Cancel','cancelNC9()','edit9')}`,'cancelNC9()')
let track=pop.querySelector('.slide9'),knob=track.querySelector('button'),x=0,start=null
let room=()=>track.clientWidth-knob.offsetWidth-8
let move=v=>{x=Math.max(0,Math.min(room(),v));knob.style.transform=`translateX(${x}px)`}
let finishSlide=()=>{if(x>=room()*.9){knob.disabled=true;approve8(table)}else move(0)}
knob.onpointerdown=e=>{start=e.clientX-x;knob.setPointerCapture(e.pointerId)}
knob.onpointermove=e=>{if(start!==null)move(e.clientX-start)}
knob.onpointerup=()=>{if(start===null)return;start=null;finishSlide()}
knob.onpointercancel=()=>{start=null;move(0)}
knob.onkeydown=e=>{if(e.key==='ArrowRight'){e.preventDefault();move(x+room()/4);if(x>=room())finishSlide()}if(e.key==='ArrowLeft')move(x-room()/4)}
}
function cancelNC9(){
let o=current()
if(o?.nc8){noteAudit('NC','Withdrawn',o);delete o.nc8;save()}
pop.close();render()
}
function approve8(t){
let o=d.open[t];if(!o?.items.length||o.ncApproved8)return
table=t
let by=operator()
delete o.nc8
o.ncApproved8={by,time:now(),request:{by,amount:total(o)}};o.billedBy8=by
noteAudit('NC','Approved by '+by+' · '+money(total(o)),o)
pop.close();finish('NC','')
if(d.open[t]===o){delete o.ncApproved8;delete o.billedBy8}
}
function alerts8(){
let waiting=Object.values(d.open).filter(x=>x.nc8),unread=d.alerts8.filter(x=>!x.read)
let nc=unread.filter(e=>e.text.startsWith('NC approved'))
return `<div class=alerts8>${waiting.map(o=>`<div class=between><b>NC · ${place(o.table)} · ${fmt(total(o))}</b>${btn('Review request',`pending8(${o.table})`,'primary')}</div>`).join('')}
${nc.map(e=>`<div class=ncAlert9><b>${place(e.table)} · ${esc(e.text)}</b><small>${dt(e.time)}</small></div>`).join('')}
<details><summary>Order activity · ${unread.length} unread</summary><small>This browser · changes to open orders</small>${unread.length?btn('Mark read','read8()'):''}<div>${d.alerts8.slice(0,100).map(e=>`<p><b>${e.read?'':'● '}${place(e.table)} · ${esc(e.actor)}</b><small>${dt(e.time)} · Server ${esc(e.server)}</small>${esc(e.text)}</p>`).join('')||'No edits yet.'}</div></details></div>`
}

// ---- Order history -------------------------------------------------------
function crewHistory(){
let a=shiftOrders(),paidTotal=sum(a.filter(sale),total)
return `<div class="between ordersTop9"><h2>${shift()?'Current shift':'Today'}</h2><small>${a.length} bill${a.length===1?'':'s'} · ${money(paidTotal)}</small></div>
<input aria-label="Search orders" placeholder="Find bill, customer, table or payment" oninput="document.querySelectorAll('.order9').forEach(b=>b.hidden=!b.textContent.toLowerCase().includes(this.value.toLowerCase()))">
<div class=orders9>${a.slice().reverse().map(o=>`<button type=button class="order9 pay${esc(o.method)}" onclick="invoice(${o.id})"><span class=where9>${o.table?'T'+o.table:icon('Takeaway',20)}</span>
<span class=info9><b>${esc(guest(o))}</b><small>#${o.id} · ${clock8(o.end)}${o.table?' · '+duration(o)+' min':''}</small></span>
<span class=sum9><strong>${money(total(o))}</strong><em>${esc(o.method)}</em></span></button>`).join('')||empty}</div>`
}
