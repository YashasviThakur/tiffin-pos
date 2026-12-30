
let queue8=true,expensePage8=0,duePage8=0
const plainGuest8=o=>customer(o.customer)?.name||o.guest||'No name',clock8=t=>new Date(t).toLocaleTimeString('en-IN',{hour:'numeric',minute:'2-digit',hour12:true}),dueSoon8=h=>h&&h.time-now()<=30*60000
const slotLabel8=h=>(ymd(h.time)===ymd(now())?'':new Date(h.time).toLocaleDateString('en-IN',{day:'numeric',month:'short'})+' ')+clock8(h.time)
function enter8(t){
if(d.open[t])return d.open[t].nc8?pending8(t):loadSeat(t)
if(d.holds[t])return booking8(t)
assign8(t)
}
function assign8(t,seating=false,edit=false){
let h=d.holds[t],o=d.open[t]
if(!edit&&o||seating&&!h)return
let roster=d.staff.flatMap((s,i)=>s.rights.includes('Tables')?[staffName7(i)+' · '+staffID7(i)]:[])
roster.push('Owner · OWN-01')
form(edit?'Change server':place(t),`<div class=who8>Signed in as <b>${esc(operator())}</b></div>${h?`<p class=notice8>${seating?'Seating '+esc(h.name):'Next booking · '+slotLabel8(h)+' · keep the table free by arrival'}</p>`:''}<label>Who is taking this order?<select name=server required><option value="">Select staff member</option>${roster.map((s,i)=>`<option value="${i}" ${edit&&s===o.openedBy?'selected':''}>${esc(s)}</option>`).join('')}<option value="manual">Enter another name…</option></select></label><label id=manual8 hidden>Server name<input type=text name=other maxlength=45 autocomplete=off></label>${!edit?btn('Use my name · '+esc(staffName7()),"$('edit').elements.server.value='"+roster.indexOf(operator())+"';$('edit').elements.server.onchange();$('edit').requestSubmit()",'self8'):''}`,f=>{
let server=f.server==='manual'?f.other.trim():roster[+f.server]
if(!server||!edit&&d.open[t])return false
if(edit){o.openedBy=server;return}
let booking=seating?h:null
if(seating)delete d.holds[t]
d.open[t]={table:t,start:now(),openedBy:server,entered8:operator(),guest:booking?.name||'',phone:booking?.phone||'',customer:0,booking,draft7:true,note:'',occasion:'Regular',items:[],log:[]}
if(booking)noteAudit('Reservation','Seated · '+booking.size+' guests',d.open[t])
save();pop.close();loadSeat(t);return false
},edit?'Update server':'Open menu →')
let f=$('edit');f.elements.server.onchange=()=>{let b=f.elements.server.value==='manual';$('manual8').hidden=!b;f.elements.other.required=b;if(b)f.elements.other.focus()}
}
function booking8(t){
let h=d.holds[t];if(!h)return
let o=d.open[t],later=h.time>now()
modal(`<h2>Table ${t} · Reservation</h2><div class="book8 ${dueSoon8(h)?'soon8':''}"><b>${esc(h.name)} · ${h.size} guests</b><strong>${slot7(h.time)}</strong><span>+91 ${esc(h.phone)}</span><small>Booked by ${esc(h.by)}</small></div>
<div class=bookingActions8>${o?btn('Open current order · '+money(total(o)),`pop.close();enter8(${t})`,'green7'):btn('Seat '+esc(h.name),`assign8(${t},true)`,'green7')}
${!o&&later?btn('Serve another party until '+clock8(h.time),`assign8(${t})`,'soft'):''}
${o?'<small>Settle or transfer the current order before seating the reservation.</small>':later?'<small>An earlier order will keep this booking intact.</small>':''}
<div>${btn('Edit booking',`reserve7(${t})`)}${btn('No-show',`releaseHeld7(${t},true)`)}${btn('Cancel',`releaseHeld7(${t},false)`,'red7')}</div></div>`)
}
function bookFlag8(t){let h=d.holds[t];if(!h)return '';return btn(icon('Date',15)+`${slotLabel8(h)} · ${esc(h.name)} · ${h.size}`,`booking8(${t})`, 'flag8 '+(dueSoon8(h)?'soon8':''))}
function seat8(t){
let o=d.open[t],h=d.holds[t],s=o?.nc8?'NC pending':o?seatStatus(o):h?'Reserved':'Available'
return `<div class="tile8 type${s.replaceAll(' ','')}" data-place="${t}"><button onclick="seat(${t})"><span><b>Table ${t}</b>${o?`<small data-clock=${t}>${mins(o)} min</small>`:icon(h?'Date':'Plus',18)}</span>
${o?`<span><strong>${money(total(o))}</strong><small>${esc(plainGuest8(o))}</small></span>`:h?`<span><strong>${slotLabel8(h)}</strong><small>${esc(h.name)}</small></span>`:`<span class=faint8>${icon('Tables',22)}</span>`}${stageTag(s)}</button>${h&&o?bookFlag8(t):''}</div>`
}
function job8(j){
let {stage:s,items,order:o,t,start,i}=j,k=d.tickets[i],list=items.filter(x=>x.qty),num=sum(list,x=>x.qty)
return `<details class="task8 type${s.replaceAll(' ','')}"><summary><span><b>${place(t)} ${k?'· #'+k.number:''}</b><small data-age=${start}>${Math.floor((now()-start)/60000)} min</small></span><span>${stageTag(s)}<small>${num} item${num===1?"":"s"}</small></span><span class=clip8>${esc(list.map(x=>x.qty+'× '+x.name).join(' · ')||'No items yet')}</span></summary>
<div class=taskBody8>${lineJob(j)}</div></details>`
}
function floor8(){
let jobs=prepJobs(),busy=Object.keys(d.open).filter(Number).length,n=d.config.count,ready=jobs.filter(j=>j.stage==='Ready').length
let filter=j=>lane==='Active'||(lane==='Other'?['New items','Seated','Served'].includes(j.stage):j.stage===lane)
let bookings=Object.keys(d.holds).sort((a,b)=>d.holds[a].time-d.holds[b].time),p=d.open[0]
return `<div class="room8 ${queue8?'':'fold8'} ${boardTab==='Queue'?'phoneQueue8':''}">
<div class=mobile8>${btn('Queue · '+jobs.length+(ready?' ('+ready+' ready)':''),"switchBoard('Queue')",boardTab==='Queue'?'on':'')}${btn('Tables · '+busy+'/'+n,"switchBoard('Tables')",boardTab==='Tables'?'on':'')}</div>
<section class=jobs8><button class=queueHead8 aria-expanded="${queue8}" onclick="queue8=!queue8;render()">${icon('Kitchen',19)}<b>Service queue</b><em>${jobs.length}</em><span>${queue8?'‹':'›'}</span></button>
<div class=queueList8><div class=filter8>${['Active','Ready','Preparing','To pay','Other'].map(s=>btn(s,"chooseLane('"+s+"')",lane===s?'on':'')).join('')}</div>
${jobs.filter(filter).map(job8).join('')||'<p>No matching tickets.</p>'}</div></section>
<section class=seats8><div class=capacity8><div><b>Seating capacity</b><small>${busy} of ${n} tables occupied · ${bookings.length} booked</small></div><span class=availableMeter><i style="width:${100*busy/n}%"></i></span></div>
${bookings.length?`<div class=reservations8>${bookings.map(t=>btn('T'+t+' · '+slotLabel8(d.holds[t])+' · '+esc(d.holds[t].name),'booking8('+t+')',dueSoon8(d.holds[t])?'soon8':'')).join('')}</div>`:''}
<div class=seatsGrid8>${Array.from({length:n},(_,i)=>seat8(i+1)).join('')}</div>
<button class=take8 onclick="seat(0)">${icon('Takeaway',23)}<span><b>Takeaway</b><small>${p?esc(plainGuest8(p))+' · '+qty7(p)+(qty7(p)===1?' item · ':' items · ')+money(total(p)):'Pack an order without a table'}</small></span><strong>${p?'Open order':'New order'} →</strong></button>
<details class=drawer8><summary>Cash count · ${shift()?'Shift open':'Optional'}</summary><p>Enter your starting cash to compare the till with cash sales minus expenses at closing. You can bill without starting a shift.</p>${shiftBtn()}</details>
<div class=links8>${['Expenses','Customer Dues','Orders'].filter(n=>allowed().includes(n)).map(n=>btn(n,`go('${n}')`)).join('')}</div></section></div>`
}
function pager8(a,code,each,fn){
let last=Math.max(0,Math.ceil(a.length/each)-1),p=Math.min(code==='expensePage8'?expensePage8:duePage8,last)
return (a.slice(each*p,each*(p+1)).map(fn).join('')||empty)+(last?`<div class=pager8><button ${p?'':'disabled'} onclick="${code}=${p-1};render()">‹ Prev</button>${p+1} / ${last+1}<button ${p===last?'disabled':''} onclick="${code}=${p+1};render()">Next ›</button></div>`:'')
}
function expense8(){
let list=outgo().filter(x=>within(x.time)&&(!mode||x.method===mode)).sort((a,b)=>b.time-a.time)
return `<div class=finance8><div class=between><strong>${fmt(sum(list,x=>x.amount))} spent</strong>${btn('+ Expense','expenseForm()','green7')}</div>
<div class=tools8><select aria-label="Date range" onchange="changeRange(this.value)">${['Today','7 days','30 days','Month','FY','All dates','Custom'].map(x=>`<option ${range===x?'selected':''}>${x}</option>`).join('')}</select>${range==='Custom'?btn('Dates',"changeRange('Custom')"):''}${['',...modes].map(m=>btn(m||'All',`chooseMode('${m}')`,mode===m?'on':'')).join('')}</div>
${range==='Custom'?'<small>'+startDay+' – '+endDay+'</small>':''}<div class=spend8>${modes.map(m=>btn('+ '+m+'<small>'+money(sum(outgo().filter(x=>within(x.time)&&x.method===m),x=>x.amount))+'</small>',`expenseForm('${m}')`)).join('')}</div>
${pager8(list,'expensePage8',6,x=>`<details><summary><span>${esc(x.name)}<small>${date(x.time)} · ${x.method}</small></span><b>${money(x.amount)}</b></summary>${records([x],true)}</details>`)}</div>`
}
function dues8(){
let all=d.orders.filter(o=>sale(o)&&(!profile||o.customer===profile)&&(o.customer||balance(o)>0)).reverse(),open=all.filter(o=>balance(o)>0)
return `<div class=finance8><div class=between><strong>${fmt(sum(open,balance))} due</strong>${btn(showAll?'Only due':'Include settled','showAll=!showAll;duePage8=0;render()')}</div>
<select aria-label="Customer account" onchange="profile=+this.value;duePage8=0;render()"><option value="0">All customers</option>${d.clients.map(c=>`<option value=${c.id} ${profile===c.id?'selected':''}>${esc(c.name)} · ${money(dueSum(c.id))} due</option>`).join('')}</select>
<details><summary>Credit limits${profile?' · '+esc(customer(profile)?.name):''}</summary>${creditTiles()}</details>${profile?`<details><summary>Customer ledger</summary>${ledgerTable('Customer Dues',profile,true)}</details>`:''}
${pager8(showAll?all:open,'duePage8',5,o=>`<details><summary><span>${customerName(o)}<small>#${o.id} · ${date(o.end)} · ${balance(o)?forBill(o).length?'Part paid':'Unpaid':'Settled'}</small></span><b>${money(balance(o))}</b></summary>${dueCard(o)}</details>`)}</div>`
}

const reminded8=new Set()
setInterval(()=>{
 if(user<0||!['Tables','Billing'].includes(page)||pop.open||document.hidden)return
 for(let [t,h] of Object.entries(d.holds)){
 let key=t+'-'+h.time
 if(!dueSoon8(h)||reminded8.has(key))continue
 reminded8.add(key)
 let msg='Table '+t+' · '+h.name+' · '+slotLabel8(h)
 let el=document.createElement('div');el.className='toast7 alertBooking8';el.setAttribute('role','alert');el.textContent='Reservation · '+msg
 document.body.append(el);setTimeout(()=>el.remove(),4800)
 for(let node of document.querySelectorAll('[onclick="booking8('+t+')"]'))node.classList.add('soon8')
 break
 }
},15000)

