
let press8=null
function cancelPress8(){
if(!press8)return
clearTimeout(press8.timer);press8.el.classList.remove('press8')
press8=null
}
function startPress8(el,m,e){
if(press8||e.isPrimary===false||e.button>0||e.repeat||!pop.open)return
let o=current(),token={el,x:e.clientX,y:e.clientY}
press8=token;el.classList.add('press8')
token.timer=setTimeout(()=>{
if(press8!==token||!pop.open||!el.isConnected||o!==current()||document.hidden||o.nc8)return cancelPress8()
cancelPress8()
if(m==='Cash')return cash8()
if(m==='NC')return request8()
settle(m)
},2000)
}
for(let name of ['pointercancel','pointerup','keyup','scroll','visibilitychange'])document.addEventListener(name,cancelPress8,true)
window.addEventListener('blur',cancelPress8)
document.addEventListener('pointermove',e=>{if(press8&&Math.hypot(e.clientX-press8.x,e.clientY-press8.y)>12)cancelPress8()})
pop.addEventListener('close',cancelPress8)
function preset8(){
let o=current()
o.discount=o.discount?.reason==='Standard 5%'?null:{type:'Percent',value:5,amount:round(gross(o)*.05),reason:'Standard 5%',by:operator()}
noteAudit('Discount',o.discount?'Standard 5%':'Removed',o)
save();checkout7()
}
function checkout7(){
let o=current();if(!o?.items.length)return
if(o.nc8)return pending8(table)
if(!o.checked7)return checkGuest7('bill')
o.billed??=now();save()
sheet7(`<h2>${place(table)} · Bill</h2>${orderStaff7(o)}
<div class="between guest8"><span>${esc(plainGuest8(o))}${o.phone?'<small>+91 '+esc(o.phone)+'</small>':''}</span>${btn('Edit customer',"checkGuest7('edit')",'plain6')}</div>
${o.moves?.length?'<small>'+esc(trailText(o))+'</small>':''}${summary7(o)}
<div class=discount8>${btn(o.discount?.reason==='Standard 5%'?'✓ 5% · Remove':'5% off','preset8()',o.discount?.reason==='Standard 5%'?'on':'soft')}${btn('Custom','applyDiscount()')}<span>${o.discount?'−'+fmt(o.discount.amount):'Discount'}</span></div>
<div class=total7><b>Total</b><strong>${fmt(total(o))}</strong></div>
${pending7(o)?'<small class=skip7>'+pending7(o)+' items will skip the kitchen</small>':''}
<p class=holdHint8 role=status>Hold for 2 seconds · UPI and Card mark paid</p>
<div class=pay7>${['UPI','Cash','Card','NC'].map((m,i)=>`<button type=button oncontextmenu="return false" onpointerdown="startPress8(this,'${m}',event)" onpointerleave="cancelPress8()" onkeydown="if(['Enter',' '].includes(event.key)){event.preventDefault();startPress8(this,'${m}',event)}" onclick="if(this.isConnected)document.querySelector('.holdHint8').textContent='Keep pressing ${m} for two seconds'" class="payHold8 ${i===0?'green7':''}" aria-label="${m}, hold for two seconds">${icon(['Overview','Expenses','Orders','Home'][i],19)}${m}</button>`).join('')}</div>
<div class=between>${canDue()?btn('Partial or unpaid','onAccount()','plain6'):''}<small>NC needs owner approval</small></div>`)
}
function cash8(){
let o=current()
sheet7(`<h2>Cash · ${place(table)}</h2>${orderStaff7(o)}<div class=total7><b>Total</b><strong>${fmt(total(o))}</strong></div>
<label>Cash received<input type=number min=0 step=0.01 inputmode=decimal id=tender7 placeholder="Exact cash" oninput="change7()"></label><div class=row>${btn('Exact',`$('tender7').value=${total(o)};change7()`)}${[200,500,1000,2000,5000].filter(x=>x>=total(o)).slice(0,2).map(x=>btn(money(x),`$('tender7').value=${x};change7()`)).join('')}</div><p role=status id=change7></p><div class=submit7>${btn('Back','checkout7()')}<button id=done7 class=green7 onclick="submitCash8()">Mark paid ✓</button></div>`)
}
function change7(){
let input=$('tender7'),v=input.value===''?total(current()):Number(input.value),delta=round(v-total(current())),short=delta<0
$('done7').disabled=!input.validity.valid||short&&!canDue()
$('done7').textContent=short?(canDue()?'Partial payment →':'Insufficient cash'):'Mark paid ✓'
$('change7').textContent=!input.validity.valid?'Check the cash amount':short?'Short by '+fmt(-delta)+' · '+(canDue()?'Choose a customer to save the balance.':'Enter full payment.'):delta?'Return '+fmt(delta):'Exact amount'
}
function submitCash8(){
let input=$('tender7');if(!input||!input.validity.valid)return
let v=input.value===''?total(current()):Number(input.value)
if(v<total(current()))return onAccount(v)
settle('Cash')
}
function request8(){
let o=current()
if(!o||o.nc8)return
o.nc8={by:operator(),amount:total(o),time:now(),items:JSON.stringify(o.items)}
let t=table;pop.close();flyCart=false;save();go(t?'Tables':'Takeaway');pending8(t)
}
function pending8(t){
let o=d.open[t];if(!o?.nc8)return
let a=o.nc8
modal(`<h2>${place(t)} · NC approval</h2><p>${esc(a.by)} requested ${fmt(a.amount)} on the owner account.</p>${summary7(o)}
<p>Pending approval. No charge has been posted.</p>${owner()?'':`<label>Owner PIN for this bill<input id=ncPin8 type=password maxlength=4 inputmode=numeric autocomplete=off></label>`}
<p role=alert id=bad7></p><div class=row>${btn(owner()?'Approve NC':'Approve with PIN',`approve8(${t})`,'primary')}${btn(owner()?'Decline':'Withdraw request',`withdraw8(${t})`,'soft')}</div>`)
}
function withdraw8(t){
let o=d.open[t];if(!o?.nc8)return
noteAudit('NC',owner()?'Declined':'Withdrawn',o);delete o.nc8;refresh()
}
function approve8(t){
let o=d.open[t];if(!o?.nc8)return
if(!owner()&&$('ncPin8')?.value!=='1212'){$('bad7').textContent='Incorrect owner PIN';return}
if(total(o)!==o.nc8.amount||JSON.stringify(o.items)!==o.nc8.items){$('bad7').textContent='Order changed. Withdraw and submit again.';return}
let request=o.nc8
table=t;o.ncApproved8={by:'Owner',time:now(),request};o.billedBy8=request.by;delete o.nc8
finish('NC','')
if(d.open[t]===o){o.nc8=request;delete o.ncApproved8;delete o.billedBy8;return}
}

