// Staff 09 = Staff 08 build + the ui9 redesign layer. Run from the project root.
//   node work/build9.cjs            stage work/staged9.html
//   node work/build9.cjs --publish  also replace outputs/CN-360B-Staff.html
const fs=require('fs'),{execFileSync}=require('child_process')
execFileSync(process.execPath,['work/build8.cjs'],{stdio:'inherit'})
const read=f=>fs.readFileSync('work/'+f,'utf8').replaceAll('\r','')
let s=read('staged8.html')
function r(a,b){if(!s.includes(a))throw Error('Missing: '+a);s=s.replace(a,()=>b)}
s=s.replaceAll('Staff 08','Staff 09').replace(' / &nbsp; 08',' / &nbsp; 09')
// Header: menu and Back on the left; Home and the expandable account on the right.
r("${btn(icon('Back',17)+'Back','back()')}${btn(icon('Home',17)+'Home','go(home())')}</div><div class=row>${owner()?",
  "${btn(icon('Back',17)+'Back','back()')}</div><div class=row>${btn(icon('Home',17)+'Home','go(home())')}${owner()?")
r(":identity7()}${btn(icon('Lock',17)+'Login','logout()')}",":identity7()}${owner()?btn(icon('Lock',17)+'Login','logout()'):''}")
// Hold-to-pay drops from two seconds to one.
r('},2000)\n}','},1000)\n}')
// NC wording: approved on the spot by staff, owner notified.
r("'<br>NC authorised by Owner'","'<br>NC approved by '+esc(o.ncApproved8.by)+' · owner notified'")
r("report8(last,'NC approved · '+money(total(last)))","report8(last,'NC approved · '+money(total(last))+' · by '+last.ncApproved8.by)")
// Two passwords only: one shared by staff, one for the owner. Saved per-person PINs are ignored.
const STAFF='0001',OWNER='0002'
r("['Owner',...d.staff.map(s=>s.name)].map((s,i)=>","['Owner','Staff'].map((s,i)=>")
r("i===1&&s==='Staff'?'Ravi · ST-001':'Table service'","'Table service'")
r('Choose a workspace and enter your PIN.','Choose a workspace and enter its password.')
r('Demo PINs &nbsp; • &nbsp; Owner <b>1212</b> &nbsp; Staff <b>0001</b>',`Passwords &nbsp; • &nbsp; Staff <b>${STAFF}</b> &nbsp; Owner <b>${OWNER}</b>`)
r("pin===(selectedRole===-1?'1212':d.staff[selectedRole].pin)",`pin===(selectedRole===-1?'${OWNER}':'${STAFF}')`)
r("$('err').textContent='Incorrect PIN. Try again.'","$('err').textContent='Incorrect password. Try again.'")
r("'Clear PIN'","'Clear password'")
r("prompt('Owner authorisation · demo PIN')==='1212'",`prompt('Owner password')==='${OWNER}'`)
r("value!=='1212'",`value!=='${OWNER}'`)
// Switching staff is a name pick; staff profiles no longer hold a PIN.
r('<label>Staff PIN<input type=password inputmode=numeric pattern="[0-9]{4}" maxlength=4 required autocomplete=off name=code></label><p role=alert id=bad7></p>','')
r("if(!d.staff[next]||d.staff[next].pin!==f.code){$('bad7').textContent='Incorrect PIN. Try again.';return false}","if(!d.staff[next])return false")
r("+fld('pin','Demo PIN',s.pin,'password','required pattern=\"[0-9]{4}\" maxlength=4 inputmode=numeric')",'')
r("if(f.pin==='1212'||d.staff.some((x,j)=>j!==i&&(x.pin===f.pin||x.name===f.name))){alert('Choose a unique PIN and name.');return false}d.staff[i]={...f,","if(d.staff.some((x,j)=>j!==i&&x.name===f.name)){alert('Choose a unique name.');return false}d.staff[i]={...f,pin:s.pin||'',")
r('Owner approval is required for NC and cancellation.','Staff approve NC and the owner is notified. Cancelling an order needs the owner password.')
if(s.includes('1212'))throw Error('Old owner PIN still in the build')
r('\n</script>','\n'+read('ui9.js')+'\n</script>')
r('</style>',read('ui9.css')+'</style>')
new Function(s.split('<script>')[1].split('</script>')[0])
fs.writeFileSync('work/staged9.html',s)
if(process.argv.includes('--publish')){
fs.copyFileSync('work/staged9.html','outputs/next-staff.tmp')
fs.renameSync('outputs/next-staff.tmp','outputs/CN-360B-Staff.html')
}
