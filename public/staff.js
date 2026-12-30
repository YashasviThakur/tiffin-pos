// Staff 09 service views. All orders, tickets and bills use the counter's API.
import { h, rs, ask, run, toast, chooseItem } from './common.js';

export const tableName = name => 'Table ' + String(name).replace(/^T(?=\d+$)/i, '');
const btn = (label, onclick, cls = '', attrs = {}) => h('button', { type: 'button', class: cls, onclick, ...attrs }, label);
const link = (name, key) => h('a', { href: '#' + key }, name);
const clockTime = time => new Date(time).toLocaleTimeString('en-IN', {hour:'numeric',minute:'2-digit',hour12:true});
const itemCount = n => `${n} item${n === 1 ? '' : 's'}`;
const typed = (name, placeholder, props = {}) => h('input', {name, placeholder,'aria-label':placeholder, ...props});
const state = (s, label) => h('span', { class:'state', 'data-status':s }, h('i'), label);
const title = (name, ...actions) => h('div', { class:'serviceTitle' }, h('h1',{},name), ...actions);
const omission = s => /\b(no|without|avoid|allergy|allergic|exclude)\b/i.test(s);
const parts = text => (text || '').split(/[,\n]/).map(t=>t.trim()).filter(Boolean);
export const chips = (text, tr = s => s) => h('span', {class:'noteChips'}, parts(text).map(note =>
  h('span', {class:omission(note) ? 'omit' : ''}, omission(note) && '⊘ ', tr(note))));

function sheet(name, build) {
  const d = h('dialog',{class:'serviceSheet','aria-label':name});
  const close = () => d.close();
  const content = h('div',{class:'sheetBody'});
  d.append(h('div',{class:'sheetHead'},btn('‹  Back',close,'sheetBack'),h('h2',{},name),
    btn('×',close,'sheetClose',{'aria-label':'Close'})),content);
  d.addEventListener('close',()=>d.remove(),{once:true});
  document.body.append(d);
  build(content,close);
  d.showModal();
  return d;
}

function editNote(label, value, limit, done) {
  sheet(label,(body,close) => {
    const box = h('textarea',{maxlength:limit,rows:3,placeholder:'Add a custom instruction',value,'aria-label':'Kitchen instructions'});
    const controls = h('div',{class:'noteOptions'});
    const refresh = () => {
      for (const b of controls.children) b.setAttribute('aria-pressed', String(parts(box.value).includes(b.textContent)));
    };
    for (const group of [['Less spicy','More spicy'],['No sugar','Less sugar'],['Less ice'],['No onion'],['No garlic'],['No dairy']]) {
      for (const word of group) controls.append(btn(word,()=>{
        const values = parts(box.value);
        const next = values.filter(x=>!group.includes(x));
        if (!values.includes(word)) next.push(word);
        const result = next.join(', ');
        if (result.length > limit) return toast('Shorten the instruction first',true);
        box.value = result;
        refresh();
      },omission(word)?'omit':''));
    }
    refresh();
    box.oninput = refresh;
    body.append(controls,box,btn('Save instructions',run(async()=>{await done(box.value.trim());close();}),'go full'));
  });
}

export function assign(name, operator, proceed) {
  sheet(name,(body,close)=>{
    const manual = typed('server','Server name',{maxlength:45,required:true});
    const other = h('form',{hidden:true,onsubmit:e=>{
      e.preventDefault();
      if (manual.value.trim()) { close(); proceed(manual.value.trim()); }
    }},manual,h('button',{class:'go full'},'Open menu →'));
    body.append(h('p',{class:'serverPrompt'},'Who is serving?'),h('div',{class:'serverCards'},
      [operator,'Owner'].map((person,i)=>btn([h('i',{},person[0]),h('b',{},person),h('small',{},i?'Owner':'You')],()=>{
        close(); proceed(person);
      },i?'':'selected')),
      btn([h('i',{},'+'),h('b',{},'Someone else'),h('small',{},'Type a name')],()=>{other.hidden=false; manual.focus();})),other);
  });
}

export function staffNav({mine, icon, me, lock, toggle, back}) {
  const primary = ['floor','kitchen','bills','takeaway'];
  const navLink = ([key,[label,,,symbol]], badge=false) => h('a',{href:'#'+key},icon(symbol),
    key==='dues'?'Customer Dues':key==='stock'?'Inventory':label,
    badge && h('span',{id:'kitchen-ready',class:'navBadge',hidden:true}));
  const drawer = h('dialog',{id:'more','aria-label':'Staff navigation'});
  const list = mine.filter(([key])=> !['sell','overview'].includes(key));
  drawer.append(h('div',{class:'drawerTop'},h('img',{src:'/bean.svg',alt:''}),h('b',{},me.settings.name),
    btn('×',()=>drawer.close(),'',{'aria-label':'Close navigation'})),
    h('div',{class:'drawerLinks'},['Workspace','Operations'].map(group=>[
      h('p',{class:'kicker'},group),list.filter(([,p])=>p[4]===group).map(entry=>navLink(entry))])));
  drawer.addEventListener('click',e=>{
    if (e.target.closest('a') || (e.target===drawer && (e.clientX>drawer.getBoundingClientRect().right || e.clientX<drawer.getBoundingClientRect().left))) drawer.close();
  });
  const account = h('div',{popover:'auto',id:'staffAccount'},btn([icon('Lock'),'Lock · Login screen'],lock));
  return [h('header',{class:'staffTop'},btn([icon('Back'),h('span',{},'Back')],back,'staffBack',{'aria-label':'Back'}),
    h('b',{class:'crewBrand'},h('img',{src:'/bean.svg',alt:''}),me.settings.name),
    h('span',{class:'grow'}),toggle,btn(icon('Home'),()=>{location.hash='floor';},'staffHome',{'aria-label':'Home'}),
    btn([h('i'),me.name,' ▾'],null,'staffAccount',{'aria-label':'Staff account',popovertarget:'staffAccount'}),account),
    h('nav',{class:'staffNav','aria-label':'Service shortcuts'},
      primary.map(k=>navLink(mine.find(([key])=>key===k),k==='kitchen')),
      btn([icon('Bars'),'More'],()=>drawer.showModal(),'moreButton',{'aria-haspopup':'dialog'})),drawer];
}

export function staffFloor({tables,queue,bookings,calls,shift,operator,api,draw,tab,setTab,filter,setFilter,openSell,icon,jobCard,status,shiftBar,drafts}) {
  const count = tables.filter(t=>t.order).length;
  const ready = queue.filter(q=>q.status==='ready').length;
  const parcels = queue.filter(q=>q.type==='takeaway');
  const active = bookings.filter(b=>b.status==='confirmed' && b.table_id);
  const newParcel = () => assign('Takeaway',operator,server=>openSell({type:'takeaway',server}));
  const reserve = run(async()=>{
    if (!tables.length) return toast('No tables available',true);
    const result = await ask('Reserve a table',[
      {name:'table_id',type:'select',label:'Table',options:tables.map(t=>({value:t.id,label:tableName(t.name)}))},
      {name:'name',label:'Guest name',required:true},{name:'phone',label:'Phone',type:'tel'},
      {name:'party',label:'Guests',type:'number',value:2,required:true},{name:'at',label:'Date and time',type:'datetime-local',required:true}
    ],{label:'Reserve',save:v=>api('/api/reservations',v)});
    if(result) await draw();
  });
  const seat = t => {
    const s = t.order?.status || (t.waiting?'waiting':'free'), o=t.order;
    const booking=active.find(b=>b.table_id===t.id);
    const draft=drafts.get('dine:'+t.id);
    const enter=()=>{
      const choice={type:'dine',table_id:t.id};
      if(o || t.waiting || draft) return openSell(choice);
      const serve = reservation=>assign(tableName(t.name),operator,run(async server=>{
        if(reservation) await api('/api/reservations/'+reservation.id,{status:'seated',table_id:t.id});
        openSell({...choice,server,reservation});
      }));
      if (!booking) return serve(null);
      sheet(tableName(t.name),(body,close)=>body.append(h('p',{},booking.name,' · ',clockTime(booking.at)),
        btn('Seat '+booking.name,()=>{close();serve(booking);},'go full'),
        btn('Serve another party',()=>{close();serve(null);},'soft full')));
    };
    const label = draft?'New items':s==='free'?(booking?'Reserved':'Available'):status[s];
    return btn([
      h('span',{class:'top'},h('b',{class:'tableNo'},tableName(t.name)),h('small',{class:'elapsed'},o?o.minutes+' min':icon('Plus'))),
      h('span',{class:'midSeat'},o?[h('strong',{},rs(o.total)),h('small',{},o.customer || itemCount(o.items))]:
        draft?h('strong',{},rs(draft.cart.reduce((v,l)=>v+l.price*l.qty,0))):booking?h('small',{},booking.name,' · ',clockTime(booking.at)):icon('Tables')),
      state(draft?'new':booking&&!o?'reserved':s,label)
    ],enter,'seat',{id:'seat-'+t.id,'data-status':draft?'new':booking&&!o?'reserved':s});
  };
  const stages={all:'Active',ready:'Ready',preparing:'Preparing',served:'To pay',other:'Other'};
  const jobs=queue.filter(q=>filter==='all'||(filter==='other'?!['ready','preparing','served'].includes(q.status):q.status===filter));
  const prep=q=>btn('Mark ready',run(async()=>{
    const lines=(await api('/api/kitchen')).filter(l=>l.order_id===q.order_id && l.kitchen!=='ready');
    for(const l of lines) await api('/api/lines/'+l.id+'/status',{status:'ready'});
    await draw();
  }),'go');
  return [
    title('Tables',btn(icon('Settings'),()=>sheet('Table count',(body)=>body.append(
      h('p',{},tables.length+' tables · '+tables.reduce((v,t)=>v+t.seats,0)+' seats'),
      tables.map(t=>h('div',{class:'splitLine'},tableName(t.name),h('b',{},t.seats+' seats'))))),'',{'aria-label':'Table count'}),
      btn([icon('Date'),'Reserve'],reserve,'go')),
    calls.map(c=>btn(tableName(c.table_name)+' · '+c.reason+' ✓',run(async()=>{await api('/api/calls/'+c.id+'/done',{});await draw();}),'on')),
    h('div',{class:'boardTabs'},[['tables',`Tables · ${count}/${tables.length}`],['queue',`Queue · ${queue.length}${ready?' ('+ready+' ready)':''}`]].map(([key,label])=>
      btn(label,()=>setTab(key),tab===key?'on':'',{'aria-pressed':String(tab===key)}))),
    h('div',{class:'serviceLayout show-'+tab},h('section',{},
      parcels.length ? parcels.map(o=>btn([h('i',{class:'takeIcon'},icon('Bag')),h('span',{class:'grow'},h('b',{},'Takeaway'),
        h('small',{},(o.customer||'Token '+o.token)+' · '+itemCount(o.items))),h('span',{class:'side'},h('strong',{},rs(o.total)),state(o.status,status[o.status]))],
        ()=>openSell(o),'takeCard',{'data-status':o.status})):
        btn([h('i',{class:'takeIcon'},icon('Bag')),h('span',{class:'grow'},h('b',{},'Takeaway'),h('small',{},'Pack an order without a table')),h('b',{},'+ New')],newParcel,'takeCard',{'data-status':'free'}),
      h('div',{class:'boardLead'},h('div',{class:'grow'},h('b',{},'Seating capacity'),h('small',{},`${count} of ${tables.length} tables occupied · ${active.length} booked`)),
        h('span',{class:'meter'},h('i',{style:`width:${100*count/(tables.length||1)}%`}))),
      active.map(b=>h('a',{class:'reservationChip',href:'#bookings'},tableName(tables.find(t=>t.id===b.table_id)?.name||b.table_id),' · ',b.name,' · ',clockTime(b.at))),
      h('div',{class:'seatGrid'},tables.map(seat)),
      !tables.length && h('p',{},'No active tables. You can still open a takeaway order.'),
      h('details',{class:'cashDrawer'},h('summary',{},'Cash count · '+(shift.open?'Shift open':'Optional')),shiftBar(shift,draw)),
      h('div',{class:'floorLinks'},link('Expenses','expenses'),link('Customer Dues','dues'),link('Orders','bills'))),
      h('aside',{class:'card queuePanel','aria-label':'Service queue'},h('h2',{},'Service queue · '+queue.length),
        h('div',{class:'queueFilters'},Object.entries(stages).map(([key,label])=>btn(label,()=>setFilter(key),filter===key?'on':''))),
        jobs.map(q=>jobCard(q,draw,q.status==='preparing'&&prep(q))),!jobs.length&&h('p',{class:'muted'},'No matching tickets.')))];
}

const words = {'Truffle':'ट्रफल','Classic':'क्लासिक','Club':'क्लब','Masala Chai':'मसाला चाय','Salted Fries':'नमकीन फ्राइज़','BBQ':'बीबीक्यू','Half':'आधा','Korean':'कोरियन','Wrap':'रैप','Veg':'शाकाहारी','Non-veg':'मांसाहारी','Salted':'नमकीन','Tea':'चाय','Masala':'मसाला','Chai':'चाय','Less sugar':'कम चीनी','One without sugar':'एक बिना चीनी','No sugar':'बिना चीनी','Less spicy':'कम तीखा','More spicy':'ज़्यादा तीखा','Less ice':'कम बर्फ़','No onion':'बिना प्याज़','No garlic':'बिना लहसुन','No dairy':'बिना दूध के','Kitchen':'रसोई','Ready':'तैयार','Preparing':'बन रहा है','Served':'परोसा गया','Cancelled':'रद्द','Returned':'वापस','Made':'बन गया','Waiting':'बाकी','Espresso':'एस्प्रेसो','Cappuccino':'कैपुचीनो','Latte':'लाटे','Mocha':'मोका','Americano':'अमेरिकानो','Cortado':'कोर्तादो','Flat White':'फ्लैट व्हाइट','Coffee':'कॉफ़ी','Tiramisu':'तिरामिसू','Pesto':'पेस्तो','Glazed':'ग्लेज़्ड','Toast':'टोस्ट','Half':'आधा','Full':'पूरा','Chocolate':'चॉकलेट','Hot':'गर्म','Black':'ब्लैक','Iced':'आइस्ड','Cold':'ठंडा','Tea':'चाय','Fries':'फ्राइज़','Cheese':'चीज़','Burger':'बर्गर','Chicken':'चिकन','Paneer':'पनीर','Sandwich':'सैंडविच','Pizza':'पिज़्ज़ा','Garlic':'लहसुन','Bread':'ब्रेड','Hazelnut':'हेज़लनट','Caramel':'कैरामेल','Mandarin':'मैंडरिन','Cinnamon':'दालचीनी','Long':'लॉन्ग','Irish':'आइरिश'};
let hindi = false;
export function staffKitchen({live,served,history,view,paint,mark,clock}) {
  const tr = s => hindi ? (Object.hasOwn(words,s) ? words[s] : s.split(' ').map(w=>Object.hasOwn(words,w)?words[w]:w).join(' ')) : s;
  const say = (en,hi)=>hindi?hi:en;
  const groups = lines => Object.values(Object.groupBy(lines, l=>l.order_id+'-'+l.kot));
  const tickets = groups(history ? served : live);
  if(history) tickets.reverse();
  const ticket = lines => {
    const l=lines[0], ready=lines.every(x=>x.kitchen==='ready');
    const name = l.table_name ? tableName(l.table_name).replace(/^Table /,say('Table ','टेबल ')) :
      (l.type==='delivery'?say('Delivery','डिलीवरी'):say('Takeaway','पार्सल'))+' #'+l.token;
    const active=!ready&&!history;
    const change = run(async()=>{
      const target=history?'ready':ready?'served':'ready';
      const changed=lines.filter(x=>x.kitchen!==target);
      await mark(changed,target);
      toast(name+' · '+tr(target==='ready'?'Ready':'Served'),false,{label:say('Undo','वापस'),run:run(async()=>{
        for(const subset of Object.values(Object.groupBy(changed,x=>x.kitchen))) await mark(subset,subset[0].kitchen);
      })});
    });
    const late = active && Date.now()-new Date(l.sent_at)>=900000;
    return h('article',{class:'kitchenCard'+(late?' overdue':''),'data-status':history?'past':ready?'ready':'preparing'},
      h('div',{class:'ticketTitle'},h('b',{},name),active?h('strong',{'data-since':l.sent_at},clock(l.sent_at)):h('strong',{},tr(history?'Served':'Ready'))),
      h('small',{},[clockTime(l.sent_at),l.customer,'KOT '+l.kot].filter(Boolean).join(' · ')),
      l.order_note && h('div',{class:'wholeNote'},h('b',{},say('Whole order','पूरा ऑर्डर')),chips(l.order_note,tr)),
      h('ul',{},lines.map(x=>{
        const dish=[h('b',{},x.qty+'×'),h('span',{},/ · (Veg|Non-veg)$/i.test(x.name)&&h('i',{class:x.veg?'vegDot':'vegDot meat','aria-label':x.veg?'Veg':'Non-veg'}),tr(x.name),
          x.kitchen==='ready'&&active&&' ✓',x.note&&chips(x.note,tr))];
        return h('li',{},active?btn(dish,run(()=>mark([x],x.kitchen==='ready'?'preparing':'ready')),'dishLine',{'aria-pressed':String(x.kitchen==='ready'),title:say('Toggle dish ready','तैयारी बदलें')}):h('div',{class:'dishLine'},dish));
      })),btn(history?say('Bring back','वापस लाएँ'):ready?say('Served','परोस दिया'):say('All ready','सब तैयार'),change,history?'soft':'go',{id:'whole-'+l.order_id+'-'+l.kot}));
  };
  return [h('h1',{},say('Kitchen tickets','रसोई की पर्चियाँ')),h('div',{class:'kitchenFilters'},
    btn(say('Live','अभी')+' · '+groups(live).length,()=>view(false),!history?'on':'',{'aria-pressed':String(!history)}),
    btn(say('History','इतिहास')+' · '+groups(served).length,()=>view(true),history?'on':'',{'aria-pressed':String(history)}),
    btn(hindi?'English':'हिन्दी',()=>{hindi=!hindi;paint();},'soft')),
    h('div',{class:'tickets staffTickets',lang:hindi?'hi':'en'},tickets.map(ticket)),
    !tickets.length&&h('p',{class:'muted'},say('No tickets here.','यहाँ कोई पर्ची नहीं है।'))];
}

export async function recipes(api,menu) {
  const [formulas,stock] = await Promise.all([api('/api/e/recipes'),api('/api/stock')]);
  const rows = menu.items.filter(i=>i.description||formulas.some(r=>r.item_id===i.id&&r.active));
  sheet('Recipes',(body)=>{
    const list=h('div',{class:'recipeList'});
    const input=typed('recipe','Find a recipe',{type:'search',oninput:()=>paint()});
    function paint(){
      const filtered=rows.filter(i=>i.name.toLowerCase().includes(input.value.toLowerCase()));
      list.replaceChildren(...filtered.map(i=>h('details',{},h('summary',{},i.name),
        i.description&&h('p',{},i.description),formulas.filter(r=>r.item_id===i.id&&r.active).map(r=>{
          const ing=stock.find(x=>x.id===r.ingredient_id);
          return h('p',{},ing?.name || 'Ingredient',' · ',r.qty,' ',ing?.unit || '');
        }))));
      if (!filtered.length) list.append(h('p',{class:'muted'},rows.length?'No matches.':'No recipes saved for this menu.'));
    }
    body.append(input,list);paint();
  });
}
const baseName = i=>i.name.replace(/ · (Veg|Non-veg|Full|Half)$/i,'');
function menuGroups(items) {
  const groups=new Map();
  for (const i of items) {
    const base=baseName(i);
    const k=base===i.name?i.id:i.category_id+'-'+base;
    if(!groups.has(k)) groups.set(k,[]);
    groups.get(k).push(i);
  }
  return [...groups.values()];
}

function lineList(lines) {
  return h('div',{class:'reviewLines'},lines.map(l=>h('div',{class:'splitLine'},h('b',{},l.qty+'×'),
    h('div',{class:'grow'},l.name,l.note&&chips(l.note)),h('b',{},rs(l.qty*l.price)))));
}

export function staffSale(ctx) {
  const {menu,cart,order,tableId,type,tables,titleText,lines,guest,server,operator,api,draw,stash,filter,art,categoryOf,
    drinks,kitchen,pay,transfer,undoSaved,addCharge,voidOrder,print,show,extra,exit} = ctx;
  const total = lines.reduce((s,l)=>s+l.price*l.qty,0);
  const unsent = lines.filter(l=>l.kot==null);
  const qty = list=>list.reduce((s,l)=>s+(l.kot===0?0:l.qty),0);
  const name = type==='dine' ? tableName(tables.find(t=>t.id===tableId)?.name || '') : titleText;
  const count = qty(lines);
  const redraw = () => {stash();draw();};
  const editWhole = next => editNote('Kitchen instructions',guest.note ?? order?.note ?? '',order?600:200, async value=>{
    if (order) {
      await api('/api/orders/'+order.id+'/service',{note:value, previous:order.note});
      order.note=value;
    }
    guest.note=value;redraw();next?.();
  });
  const whole = () => guest.note ?? order?.note ?? '';
  function move() {
    sheet('Transfer '+name,(body,close)=>{
      const free=tables.filter(t=>t.id!==tableId&&!t.order_id&&!ctx.hasDraft(t.id));
      body.append(h('p',{},'Move this order to an available table.'), h('div',{class:'transferGrid'},free.map(t=>
        btn(tableName(t.name),run(async()=>{await transfer(t.id);close();})))),!free.length?h('p',{},'No free tables.'):document.createTextNode(''));
    });
  }
  function review(send) {
    const d=sheet(send?'Send to kitchen':'Customer',(body,close)=>{
      const phone=typed('phone','Mobile number · optional',{type:'tel',autocomplete:'off',value:guest.phone||order?.customer_phone||'',maxlength:24,readonly:!!order?.customer_id});
      const customer=typed('customer','Customer name · optional',{value:guest.name||order?.customer_name||'',autocomplete:'off',maxlength:80,readonly:!!order?.customer_id});
      const proceed=run(async(skip)=>{
        if(!skip){
          if(phone.value && !/^[+0-9 ()-]{7,24}$/.test(phone.value))return toast('Check the phone number',true);
          guest.name=customer.value.trim();guest.phone=phone.value.trim();
          stash();
          if(order&&!order.customer_id)await api('/api/orders/'+order.id+'/service',{name:guest.name,phone:guest.phone});
        }
        close();
        if(send) await kitchen(); else await pay();
      });
      body.append(h('p',{class:'reviewSummary'},name,' · ',itemCount(qty(send?unsent:lines)),' · ',server),
        phone,customer,lineList(send?unsent:lines));
      if (whole()) body.append(h('div',{class:'wholeNote'},h('b',{},'Whole order'),chips(whole())));
      body.append(btn('Edit items & instructions',()=>{close();cartSheet();},'soft full'),
        h('div',{class:'sheetActions'},btn(send?'Send without name':'Skip details',()=>proceed(true),'soft'),
          btn(send?'Send KOT →':'Continue to bill →',()=>proceed(false),'go')));
    });
    return d;
  }
  function customerView(){
    sheet('Your order',(body)=>body.append(h('h3',{},name),lineList(lines),h('div',{class:'splitLine'},'Subtotal',h('b',{},rs(total)))));
  }
  const foot=close=>h('div',{class:close?'sheetActions':'orderDock'},
    !close&&btn([h('strong',{},itemCount(count),' · ',rs(total)),h('small',{},'View order ↑')],cartSheet,'viewCart'),
    unsent.length?btn('Send KOT',()=>{close?.();review(true);},'sendOrder'):count>0&&!close&&h('span',{class:'sentLabel'},'✓ Sent'),
    btn('Create bill',()=>{close?.();review(false);},'go',{disabled:!count && !lines.length}));
  function cartSheet(){
    sheet(name+' · Order',(body,close)=>{
      const repaint=()=>{close();redraw();cartSheet();};
      const row=l=>{
        const saved=!!l.id;
        const remove=run(async()=>{
          if(saved){close();await undoSaved(l);return;}
          cart.splice(cart.indexOf(l),1);repaint();
        });
        const adjust=n=>{if(l.qty+n<=0)return remove();l.qty+=n;repaint();};
        return h('section',{class:'cartLine'},
          h('div',{class:'splitLine'},h('b',{},l.name),h('strong',{},rs(l.qty*l.price))),
          h('div',{class:'splitLine'},saved?h('b',{},l.qty+'×'):
            h('div',{class:'quantity'},btn('−',()=>adjust(-1),'',{'aria-label':'Decrease '+l.name}),h('b',{},l.qty),btn('+',()=>adjust(1),'',{'aria-label':'Increase '+l.name,disabled:l.qty>=999})),
            h('small',{},rs(l.price),' each · ',l.kot===0?'Charge':l.kot?'KOT '+l.kot:'Unsent')),
          l.note&&chips(l.note),
          h('div',{class:'splitLine'},!saved?btn(l.note?'Edit item note':'+ Item note',()=>editNote(l.name,l.note||'',120,v=>{l.note=v;repaint();}),'textBtn'):
            l.kot&&document.body.dataset.staffView!=='phone'?btn('Reprint KOT',()=>print(l),'textBtn'):h('span'),
            (!saved || l.kot==null)&&btn('Remove',remove,'textBtn danger')));
      };
      body.append(h('div',{class:'serverLine'},'Server · '+server,h('small',{},'Operator · '+operator)),
        ...lines.map(row));
      if(!lines.length) body.append(h('p',{class:'muted'},'Add items from the menu.'));
      if(whole()) body.append(h('div',{class:'wholeNote'},h('b',{},'Whole order'),chips(whole())));
      body.append(h('div',{class:'splitLine'},btn(whole()?'Edit instructions':'+ Kitchen instructions',()=>editWhole(repaint),'soft'),btn('Customer view',customerView,'textBtn')),
        h('div',{class:'splitLine'},btn('Cancel order',run(async()=>{
          if(order){close();await voidOrder();return;}
          if(cart.length && !await ask('Discard unsent items?',[],'Discard'))return;
          cart.splice(0);stash();close();exit();
        }),'textBtn danger'),lines.length>0&&btn('+ Charge',()=>{close();addCharge();},'soft'),type==='dine'&&btn('⇄ Transfer',move,'transferBtn')),
        h('div',{class:'sheetFoot'},h('div',{class:'splitLine'},h('b',{},itemCount(count),' · ',qty(unsent)+' unsent'),h('strong',{},rs(total))),foot(close)));
    });
  }

  const isDrink = i=>drinks.includes(categoryOf.get(i.category_id)) || /^drinks$/i.test(categoryOf.get(i.category_id));
  const popular=new Set(menu.popular);
  const all=menu.items.slice().sort((a,b)=>a.id-b.id);
  const selected=all.filter(i=>filter.section==='All'||(filter.section==='Picks'?popular.has(i.id):isDrink(i)===(filter.section==='Drinks')));
  const list=h('div',{class:'staffItems'});
  const input=typed('search',`Search all ${all.length} items · chai, paneer…`,{type:'search',id:'search',value:filter.search,oninput:e=>{filter.search=e.target.value;paintList();}});
  const row=group=>{
    const item=group[0], choice=group.length>1, name=choice?baseName(item):item.name;
    const price=choice?'From '+rs(Math.min(...group.map(i=>i.price)))+' · '+group.map(i=>i.name.split(' · ').at(-1)).join(' / '):
      item.variations.length?'From '+rs(Math.min(...item.variations.map(v=>v.price))):rs(item.price);
    const matched=cart.filter(l=>group.some(i=>i.id===l.item_id));
    const n=qty(matched);
    const add=run(async i=>{
      const l=await chooseItem(i);
      if(!l)return;
      const existing=matched.find(m=>m.name===l.name&&m.note===l.note&&m.price===l.price&&m.qty+l.qty<=999);
      if(existing)existing.qty+=l.qty;else cart.push(l);
      redraw();
    });
    const choose=()=>choice?sheet(name,(body,close)=>body.append(...group.map(i=>btn([h('b',{},i.name.split(' · ').at(-1)),rs(i.price)+'  +'],()=>{close();add(i);},'splitLine full')))):add(item);
    const minus=()=>{
      const last=matched.at(-1);
      if(--last.qty===0) cart.splice(cart.indexOf(last),1);
      redraw();
    };
    return h('article',{class:'staffItem'+(n?' picked':'')},btn([art(item,categoryOf.get(item.category_id)),h('span',{},h('b',{},name),h('small',{},price))],choose,'itemInfo'),
      n&&!choice?h('div',{class:'quantity'},btn('−',minus,'',{'aria-label':'Decrease '+name}),h('b',{},n),btn('+',choose,'',{'aria-label':'Increase '+name})):
      btn(n?n+' added ▾':'+ Add',choose,'addItem',{'aria-label':'Add '+name}));
  };
  function paintList() {
    const query=filter.search.trim().toLowerCase();
    const found=selected.filter(i=>(!filter.cat||filter.cat===i.category_id)&&
      (i.name+' '+categoryOf.get(i.category_id)+' '+i.id).toLowerCase().includes(query));
    list.replaceChildren(...menuGroups(found).map(row));
    if(!found.length) list.append(h('p',{class:'muted'},filter.section==='Picks'&&!popular.size?'Quick picks appear after the first bills.':'No matching items.'));
  }
  const categories=menu.categories.filter(c=>selected.some(i=>i.category_id===c.id));
  const tools=h('div',{class:'staffFind'},input,h('div',{class:'sectionSwitch'},
    ['All','Drinks','Food','Picks'].map(label=>btn(label,()=>{filter.section=label;filter.cat=0;redraw();window.scrollTo(0,0);},label===filter.section?'on':'',{'aria-pressed':String(label===filter.section)}))),
    h('select',{value:filter.cat,'aria-label':'Menu category',id:'category',onchange:e=>{filter.cat=Number(e.target.value);paintList();window.scrollTo(0,0);}},
      h('option',{value:0},'All categories · '+selected.length),categories.map(c=>h('option',{value:c.id},c.name))));
  const heading=title(h('span',{},name,h('small',{},server)),
    btn('Recipes',run(()=>recipes(api,menu)),'soft'),type==='dine'&&btn('⇄ Transfer',move,'transferBtn'));
  const prior=document.activeElement, cursor=prior===document.getElementById('search')?prior.selectionStart:null;
  paintList();
  show(heading,extra,tools,list,foot());
  if(cursor!=null)input.setSelectionRange(cursor,cursor);
}
