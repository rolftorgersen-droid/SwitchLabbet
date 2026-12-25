/* ===================== Switchlabbet – CLI-motor ===================== */
'use strict';
const NPORTS = 28, UPLINK = 25;
const CONNECTED = [1,2,3,4,5,6,9,10,11,17,18,25,26];   // 25 och 26 är två kablar till core-switchen
const LAG = 9000;   // Port-channel 1 / Trk1 har portnummer 9001 osv.
const MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const DAYS = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const p2 = n => String(n).padStart(2,'0');
const range = (a,b) => { const r=[]; for(let i=a;i<=b;i++) r.push(i); return r; };
const uniqSort = a => [...new Set(a)].sort((x,y)=>x-y);
const pad = (s,n) => { s=String(s); return s.length>=n ? s.slice(0,n) : s+' '.repeat(n-s.length); };
const eqI = (a,b) => String(a||'').toUpperCase()===String(b||'').toUpperCase();
const unq = s => { s=String(s||'').trim(); if(s.length>=2 && s[0]==='"' && s[s.length-1]==='"') return s.slice(1,-1); return s.replace(/^"/,'').replace(/"$/,''); };

function compress(nums){
  nums = uniqSort(nums); const out=[]; let i=0;
  while(i<nums.length){ let j=i; while(j+1<nums.length && nums[j+1]===nums[j]+1) j++;
    out.push(j>i ? nums[i]+'-'+nums[j] : ''+nums[i]); i=j+1; }
  return out.join(',');
}
function parseNumList(s,min,max){
  if(!s || !/^[\d,\-\s]+$/.test(s)) return null; const out=[];
  for(const part of s.replace(/\s/g,'').split(',')){
    if(!part) return null; const m=part.match(/^(\d+)(?:-(\d+))?$/); if(!m) return null;
    const a=+m[1], b=m[2]?+m[2]:a; if(a<min||b>max||b<a) return null;
    for(let i=a;i<=b;i++) out.push(i);
  }
  return uniqSort(out);
}
function ipOk(s){ const p=String(s).split('.'); return p.length===4 && p.every(x=>/^\d{1,3}$/.test(x) && +x<=255); }
function ip2n(s){ return s.split('.').reduce((a,x)=>a*256 + +x, 0); }
function maskOk(s){ if(!ipOk(s)) return false; const inv=4294967295-ip2n(s); return (inv & (inv+1))===0; }
function len2mask(l){ const n = l===0 ? 0 : (0xFFFFFFFF << (32-l))>>>0; return [24,16,8,0].map(s=>(n>>>s)&255).join('.'); }
function mask2len(m){ let n=ip2n(m), c=0; while(c<32 && n>=2147483648){ c++; n=(n*2)%4294967296; } return c; }
function sameNet(a,b,m){ const mm=ip2n(m)>>>0; return ((ip2n(a)>>>0)&mm)>>>0 === (((ip2n(b)>>>0)&mm)>>>0); }
function ts(){ const d=new Date(); return `*${MON[d.getMonth()]} ${d.getDate()} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3,'0')}`; }

/* ---------- hårdvara: fasta switchar och modulära chassin ---------- */
const HW = {
  c9200: {vendor:'cisco', model:'Catalyst 9200L-24T-4G', chassis:'C9200L-24T-4G', fixed:true},
  a2930: {vendor:'aruba', model:'Aruba 2930F-24G-4SFP+', chassis:'JL253A', fixed:true},
  c9407r:{vendor:'cisco', model:'Catalyst 9407R', chassis:'C9407R', slots:[1,2,3,4,5,6,7], supSlots:[3,4], def:{1:'C9400-LC-48T',3:'C9400-SUP-1'}},
  a5406r:{vendor:'aruba', model:'Aruba 5406R zl2', chassis:'J9850A 5406Rzl2', slots:[1,2,3,4,5,6], def:{1:'zl2-24p-poe'}},
};
const MODS = {
  'C9400-SUP-1':  {v:'cisco', sup:true, n:8,  t:'Te', desc:'Supervisor Engine-1, 8x 10G SFP+ upplänk', card:'Supervisor 1 Module', conn:2, media:'SFP-10GBase-SR'},
  'C9400-LC-48T': {v:'cisco', n:48, t:'Gi', desc:'48x 1G RJ45', card:'48-Port 10/100/1000 (RJ-45)', conn:6, media:'10/100/1000BaseTX'},
  'C9400-LC-48P': {v:'cisco', n:48, t:'Gi', desc:'48x 1G RJ45 PoE+', card:'48-Port POE+ 10/100/1000 (RJ-45)', conn:6, media:'10/100/1000BaseTX'},
  'C9400-LC-24XS':{v:'cisco', n:24, t:'Te', desc:'24x 10G SFP+', card:'24-Port 10 Gigabit Ethernet (SFP+)', conn:4, media:'SFP-10GBase-SR'},
  'zl2-24p-poe':  {v:'aruba', n:24, desc:'24p 1GbE PoE+ v3 zl2', conn:6, media:'100/1000T'},
  'zl2-24p-sfp':  {v:'aruba', n:24, desc:'24p 1GbE SFP v3 zl2', conn:4, media:'1000SX'},
  'zl2-8p-sfpp':  {v:'aruba', n:8,  desc:'8p 10GbE SFP+ v3 zl2', conn:4, media:'SFP+SR'},
};
const SLOTL = s => 'ABCDEFGH'[s-1];
const _ptCache = new WeakMap();
function lagIds(d){ const k=Object.keys(d.ports||{}); const r=[]; for(let i=k.length-1;i>=0 && +k[i]>LAG;i--) r.unshift(+k[i]-LAG); return r; }
function portTable(d){
  const lags=lagIds(d); const key = d.hw.model+'|'+JSON.stringify(d.hw.slots||{})+'|'+lags.join(); const c=_ptCache.get(d); if(c && c.key===key) return c;
  const t={key,list:[],info:{},byShort:{}}; const hw=HW[d.hw.model];
  const add=(n,i)=>{ t.list.push(n); t.info[n]=i; t.byShort[i.short.toLowerCase()]=n; };
  if(hw.fixed){
    for(let n=1;n<=NPORTS;n++){
      if(hw.vendor==='cisco') add(n,{name:n<=24?`GigabitEthernet1/0/${n}`:`GigabitEthernet1/1/${n-24}`, short:n<=24?`Gi1/0/${n}`:`Gi1/1/${n-24}`, slot:0, p:n, conn:CONNECTED.includes(n), media:n<=24?'10/100/1000BaseTX':(CONNECTED.includes(n)?'1000BaseSX SFP':'Not Present')});
      else add(n,{name:String(n), short:String(n), slot:0, p:n, conn:CONNECTED.includes(n), media:n<=24?'100/1000T':(CONNECTED.includes(n)?'SFP+SR':'')});
    }
  } else {
    for(const s of hw.slots){ const m=MODS[(d.hw.slots||{})[s]]; if(!m) continue;
      for(let p=1;p<=m.n;p++){ const n=s*100+p;
        if(hw.vendor==='cisco') add(n,{name:(m.t==='Te'?'TenGigabitEthernet':'GigabitEthernet')+s+'/0/'+p, short:m.t+s+'/0/'+p, slot:s, p, conn:p<=m.conn, media:m.media});
        else add(n,{name:SLOTL(s)+p, short:SLOTL(s)+p, slot:s, p, conn:p<=m.conn, media:m.media});
      } }
  }
  for(const g of lags){ const c=hw.vendor==='cisco', sh=(c?'Po':'Trk')+g; t.info[LAG+g]={name:c?'Port-channel'+g:sh, short:sh, slot:0, p:g, conn:false, media:c?'N/A':'', lag:g}; t.byShort[sh.toLowerCase()]=LAG+g; }
  _ptCache.set(d,t); return t;
}
const plist = d => portTable(d).list;
const portInfo = (d,n) => portTable(d).info[n] || {name:'?'+n, short:'?'+n, slot:0, p:n, conn:false, media:''};
const isConn = (d,n) => n>LAG ? lagUpPorts(d,n-LAG).length>0 : !!portInfo(d,n).conn;
function fmtList(d,nums){ // portlista i AOS-S-format: "1-8,25" eller "A1-A8,B3"
  nums=uniqSort(nums.filter(n=>portTable(d).info[n])); const out=[]; let i=0;
  while(i<nums.length){ let j=i; while(j+1<nums.length && nums[j+1]===nums[j]+1) j++;
    const a=portInfo(d,nums[i]).short, b=portInfo(d,nums[j]).short; out.push(i===j?a:a+'-'+b); i=j+1; }
  return out.join(',');
}
function isChassis(d){ return !HW[d.hw.model].fixed; }
function hwReconcile(d){
  const L=plist(d), set=new Set(L.concat(lagIds(d).map(g=>LAG+g))); const inTrk=n=>aTrkOf(d,n)!=null;
  for(const k of Object.keys(d.ports)) if(!set.has(+k)) delete d.ports[k];
  for(const n of L) if(!d.ports[n]) d.ports[n] = d.vendor==='cisco' ? ciscoPortDefault() : arubaPortDefault();
  if(d.vendor==='aruba'){
    for(const V of Object.values(d.vlans)){ V.untagged=V.untagged.filter(n=>set.has(n)); V.tagged=V.tagged.filter(n=>set.has(n)); }
    for(const g in (d.trk||{})) d.trk[g].ports=d.trk[g].ports.filter(n=>set.has(n));
    for(const n of L) if(!inTrk(n) && !Object.values(d.vlans).some(V=>V.untagged.includes(n)||V.tagged.includes(n))){ d.vlans[1].untagged.push(n); }
    d.vlans[1].untagged.sort((a,b)=>a-b);
  }
}
// Sätt i (modId) eller ta ur (null) en modul. Returnerar {ok, lines}.
function hwSetModule(d,slot,modId){
  const hw=HW[d.hw.model]; const lines=[]; slot=+slot;
  if(hw.fixed || !hw.slots.includes(slot)) return {ok:false,lines:['Ogiltig slot']};
  const cur=(d.hw.slots||{})[slot]||null; if(cur===modId) return {ok:true,lines};
  const m=modId?MODS[modId]:null;
  if(m && m.v!==hw.vendor) return {ok:false,lines:['Modulen passar inte i chassit']};
  if(hw.supSlots){ const isSupSlot=hw.supSlots.includes(slot);
    if(m && !!m.sup!==isSupSlot) return {ok:false,lines:[isSupSlot?'Slot '+slot+' är reserverad för supervisor.':'Supervisor kan bara sitta i slot '+hw.supSlots.join(' eller ')+'.']};
    if(!m && isSupSlot && hw.supSlots.filter(s=>s!==slot && d.hw.slots[s]).length===0) return {ok:false,lines:['Switchen kan inte köras utan supervisor – sätt i en i den andra supervisor-sloten först.']}; }
  const lbl = hw.vendor==='cisco' ? 'slot '+slot : 'slot '+SLOTL(slot);
  if(cur){ if(hw.vendor==='cisco') lines.push(ts()+': %IOSXE_OIR-6-REMCARD: Card ('+(MODS[cur].sup?'rp':'fp')+') removed from '+lbl);
    else lines.push(ts()+' 00076 chassis: Slot '+SLOTL(slot)+' Removed '+MODS[cur].desc); }
  d.hw.slots = Object.assign({}, d.hw.slots); if(m) d.hw.slots[slot]=modId; else delete d.hw.slots[slot];
  hwReconcile(d);
  if(m){ if(hw.vendor==='cisco'){ lines.push(ts()+': %IOSXE_OIR-6-INSCARD: Card ('+(m.sup?'rp':'fp')+') inserted in '+lbl, ts()+': %IOSXE_OIR-6-ONLINECARD: Card ('+(m.sup?'rp':'fp')+') online in '+lbl);
      if(m.sup && hw.supSlots.some(s=>s!==slot && d.hw.slots[s])) lines.push(ts()+': %REDUNDANCY-5-PEER_MONITOR_EVENT: Active detected a standby insertion (raw-event=PEER_FOUND(4))', ts()+': %RF-5-RF_TERMINAL_STATE: Terminal state reached for (SSO)'); }
    else lines.push(ts()+' 00077 chassis: Slot '+SLOTL(slot)+' Inserted', ts()+' 00179 chassis: Slot '+SLOTL(slot)+' Ready'); }
  return {ok:true,lines};
}

function fakeHash(s){
  let h1=0x811c9dc5, h2=5381;
  for(const ch of String(s)){ const c=ch.charCodeAt(0); h1=Math.imul(h1^c,16777619)>>>0; h2=(Math.imul(h2,33)+c)>>>0; }
  const A='./0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'; let x=h1,y=h2,o='';
  for(let i=0;i<57;i++){ x=(Math.imul(x,1103515245)+12345+y)>>>0; y=(y^(x>>>7))>>>0; o+=A[(x>>>16)%64]; }
  return '$9$'+o.slice(0,14)+'$'+o.slice(14);
}
const X7='dsfd;kfoA,.iyewrkldJKDHSUBsgvca69834ncxv9873254k;fg87';
function enc7(pw){ const seed=pw.length%16; let s=p2(seed);
  for(let i=0;i<pw.length;i++) s+=((pw.charCodeAt(i)^X7.charCodeAt((seed+i)%53))&255).toString(16).toUpperCase().padStart(2,'0'); return s; }
function dec7(h){ const seed=parseInt(h.slice(0,2),10); let s='';
  for(let i=2;i+1<h.length;i+=2) s+=String.fromCharCode(parseInt(h.substr(i,2),16)^X7.charCodeAt((seed+(i-2)/2)%53)); return s; }

/* ---------- generisk kommandomatchning ---------- */
function D(p,h,f){ return {p, h, f, pt:p.split(' ')}; }
const ARG = {
  '<word>': ()=>true, '<num>': t=>/^\d+$/.test(t),
  '<vlan>': t=>/^\d+$/.test(t) && +t>=1 && +t<=4094,
  '<vlist>': t=>/^[\d,\-]+$/.test(t), '<plist>': t=>/^(?:trk|[a-h])?\d+(?:-(?:trk|[a-h])?\d+)?(?:,(?:trk|[a-h])?\d+(?:-(?:trk|[a-h])?\d+)?)*$/i.test(t),
  '<ip>': t=>/^\d+\.\d+\.\d+\.\d+$/.test(t),
};
const ARGNAME = {'<word>':'WORD','<num>':'<siffra>','<vlan>':'<1-4094>','<vlist>':'VLAN-LISTA','<plist>':'PORT-LISTA','<ip>':'A.B.C.D','<rest>':'LINE','<rest?>':'LINE'};
function tokenize(line){ const t=[]; const re=/"([^"]*)"?|(\S+)/g; let m;
  while((m=re.exec(line))) t.push({v: m[1]!==undefined ? m[1] : m[2], q: m[1]!==undefined, s: m.index}); return t; }

function matchCmd(defs,toks){
  let cands=defs.slice(); const done=[]; let broke=false;
  for(let i=0;i<toks.length;i++){
    const tk=toks[i].v.toLowerCase(), q=toks[i].q; const lit=[], arg=[];
    for(const d of cands){ const p=d.pt[i]; if(p===undefined) continue;
      if(p[0]==='<'){ if(p==='<rest>'||p==='<rest?>') done.push({d,ri:i}); else if(ARG[p](toks[i].v)) arg.push(d); }
      else if(!q && p.startsWith(tk)) lit.push(d);
    }
    let next;
    if(lit.length){ const lits=new Set(lit.map(d=>d.pt[i]));
      if(lits.has(tk)) next=lit.filter(d=>d.pt[i]===tk);
      else if(lits.size>1) return {err:'ambig',pos:i};
      else next=lit;
    } else next=arg;
    if(!next.length){ if(done.length){ broke=true; break; } return {err:'invalid',pos:i}; }
    cands=next;
  }
  const n=toks.length;
  if(!broke){
    const comp=cands.filter(d=>d.pt.length===n || (d.pt.length===n+1 && d.pt[n]==='<rest?>'));
    if(comp.length){ const d=comp[0]; const args=[];
      d.pt.forEach((p,i)=>{ if(p==='<rest?>') args.push(''); else if(p[0]==='<') args.push(toks[i].v); });
      return {d,args}; }
  }
  if(done.length){ done.sort((a,b)=>b.ri-a.ri); const {d,ri}=done[0]; const args=[];
    for(let i=0;i<ri;i++) if(d.pt[i][0]==='<') args.push(toks[i].v);
    return {d,args,restFrom:ri}; }
  return {err:'incomplete',pos:n};
}
function restText(line,toks,ri){ return line.slice(toks[ri].s).trim(); }

function helpList(defs,line){
  const endsSpace = line==='' || /\s$/.test(line); const toks=tokenize(line);
  let partial=null; if(!endsSpace && toks.length) partial=toks.pop().v.toLowerCase();
  let cands=defs.slice(), restHit=false;
  for(let i=0;i<toks.length;i++){ const tk=toks[i].v.toLowerCase();
    const lit=cands.filter(d=>d.pt[i] && d.pt[i][0]!=='<' && d.pt[i].startsWith(tk));
    const exact=lit.filter(d=>d.pt[i]===tk);
    const arg=cands.filter(d=>d.pt[i] && d.pt[i][0]==='<' && (d.pt[i].startsWith('<rest') || ARG[d.pt[i]](toks[i].v)));
    if(arg.some(d=>d.pt[i].startsWith('<rest'))) restHit=true;
    cands = exact.length ? exact : (lit.length ? lit : arg.filter(d=>!d.pt[i].startsWith('<rest')));
  }
  const n=toks.length, items=new Map();
  for(const d of cands){ const p=d.pt[n];
    if(p===undefined){ if(partial===null) items.set('<cr>',''); continue; }
    if(partial!==null){ if(p[0]!=='<' && p.startsWith(partial) && !items.has(p)) items.set(p, n===0?d.h:(KW[p]||d.h)); }
    else if(!items.has(p)) items.set(p[0]==='<'?ARGNAME[p]:p, p[0]==='<'?(d.h||''):(n===0?d.h:(KW[p]||d.h)));
  }
  if(restHit && partial===null && !items.size) items.set('LINE','Text');
  return {items:[...items.entries()], partial};
}
const KW = {
  'running-config':'Aktuell konfiguration i RAM','startup-config':'Sparad konfiguration','vlan':'VLAN','interfaces':'Interface-status',
  'brief':'Kort översikt','status':'Portstatus','trunk':'Trunkportar','ip':'IP-information','ssh':'SSH','version':'Version',
  'memory':'Spara till NVRAM','terminal':'Från terminalen','access':'Accessläge (en VLAN, otaggad)','mode':'Portläge',
  'allowed':'Tillåtna VLAN på trunken','native':'Native (otaggad) VLAN på trunken','name':'Namn','untagged':'Otaggade portar',
  'tagged':'Taggade portar','address':'IP-adress','portfast':'Hoppa direkt till forwarding (ändportar)','bpduguard':'Stäng porten om BPDU tas emot',
  'secret':'Krypterat lösenord','password':'Lösenord','privilege':'Behörighetsnivå','local':'Använd lokala konton','input':'Tillåtna protokoll in',
  'console':'Konsolporten','vty':'Virtuella terminaler (SSH/Telnet)','motd':'Message of the day','rsa':'RSA-nycklar','modulus':'Nyckellängd',
  'admin-edge-port':'Ändport (som PortFast)','bpdu-protection':'BPDU-skydd','detail':'Detaljer','ports':'Per port','summary':'Sammanfattning',
  'range':'Flera portar samtidigt','default-gateway':'Standardgateway','domain-name':'Domännamn','domain-lookup':'DNS-uppslag av kommandon',
  'mac':'MAC-adresser','address-table':'Vilken MAC-adress finns på vilken port','neighbors':'Grannar – vilken switch sitter i andra änden','etherchannel':'Länkaggregering','port-security':'Portsäkerhet','arp':'IP-adress till MAC-adress',
  'manager':'Manager-lösenord','plaintext':'Lösenord i klartext','user-name':'Användarnamn','disable':'Stäng av porten','enable':'Aktivera porten',
};

/* ---------- gemensam vy (”effektiv” modell) ---------- */
function carriesVlan(p,v){ return p.untagged===v || p.tagged.includes(v); }
function eff(dev){ return dev.vendor==='cisco' ? ciscoEff(dev) : arubaEff(dev); }
function snapshot(dev){ const {mode,ctx,pending,startup,flags,hw,...rest}=dev; return JSON.stringify(rest); }
function vlanLineUp(e,v){ return e.conn.some(n=>{ const p=e.ports[n]; return p && !p.disabled && carriesVlan(p,v); }); }
function reach(dev,target){
  const e=eff(dev);
  const core = v => e.fixed ? [UPLINK,UPLINK+1].some(n=>{ const p=e.ports[n]; return p && !p.disabled && p.tagged.includes(v); }) : vlanLineUp(e,v);
  for(const m of e.mgmt) if(m.adminUp && m.ip===target) return true;
  for(const m of e.mgmt) if(m.adminUp && m.lineUp && sameNet(m.ip,target,m.mask)) return core(m.vlan);
  if(e.gw) for(const m of e.mgmt) if(m.adminUp && m.lineUp && sameNet(m.ip,e.gw,m.mask)) return core(m.vlan);
  return false;
}
function ownIp(dev,ip){ return eff(dev).mgmt.some(m=>m.ip===ip); }
function vColorKey(){}


/* ---------- routing och moduler (gemensamt) ---------- */
function routeTable(d){ // [{type,net,len,mask,via,ifname,vlan}]
  const e=eff(d), R=[];
  for(const m of e.mgmt){ if(!(m.adminUp && m.lineUp)) continue; const len=mask2len(m.mask); const net=n2ip((ip2n(m.ip)>>>0)&(ip2n(m.mask)>>>0));
    R.push({type:'C',net,len,mask:m.mask,vlan:m.vlan,ip:m.ip}); }
  for(const r of (d.routes||[])) R.push({type:'S',net:r.net,len:mask2len(r.mask),mask:r.mask,gw:r.gw});
  return R;
}
function n2ip(n){ n=n>>>0; return [24,16,8,0].map(s=>(n>>>s)&255).join('.'); }
function parseRoute(rest){ // "a.b.c.d/len gw" | "a.b.c.d mask gw"
  const t=rest.trim().split(/\s+/); let net,mask,gw;
  if(t.length===2 && /\//.test(t[0])){ const [a,l]=t[0].split('/'); if(!ipOk(a)||!(+l>=0&&+l<=32)) return null; net=a; mask=len2mask(+l); gw=t[1]; }
  else if(t.length===3){ net=t[0]; mask=t[1]; gw=t[2]; } else return null;
  if(!ipOk(net)||!maskOk(mask)||!ipOk(gw)) return null; net=n2ip((ip2n(net)>>>0)&(ip2n(mask)>>>0)); return {net,mask,gw};
}
function cShowRoute(d,o){
  d.flags.shows.route=true;
  if(!d.ipRouting){ o.push('Default gateway is '+(d.gw||'not set'),'','Host               Gateway           Last Use    Total Uses  Interface','ICMP redirect cache is empty'); return; }
  const R=routeTable(d);
  o.push('Codes: L - local, C - connected, S - static, R - RIP, M - mobile, B - BGP','       D - EIGRP, EX - EIGRP external, O - OSPF, IA - OSPF inter area','       * - candidate default, U - per-user static route, o - ODR','');
  const def=R.find(r=>r.type==='S'&&r.len===0); o.push(def?'Gateway of last resort is '+def.gw+' to network 0.0.0.0':'Gateway of last resort is not set',''); if(def) o.push('S*    0.0.0.0/0 [1/0] via '+def.gw);
  R.filter(r=>!(r.type==='S'&&r.len===0)).forEach(r=>{
    if(r.type==='C') o.push('      '+r.net+'/'+r.len+' is variably subnetted, 2 subnets, 2 masks','C        '+r.net+'/'+r.len+' is directly connected, Vlan'+r.vlan,'L        '+r.ip+'/32 is directly connected, Vlan'+r.vlan);
    else o.push('S        '+r.net+'/'+r.len+' [1/0] via '+r.gw); });
}
function aShowRoute(d,o){
  d.flags.shows.route=true; const R=routeTable(d);
  o.push('','                                IP Route Entries','','  Destination        Gateway         VLAN Type      Sub-Type   Metric     Dist.','  ------------------ --------------- ---- --------- ---------- ---------- -----');
  if(d.gw && !d.ipRouting) o.push('  '+pad('0.0.0.0/0',19)+pad(d.gw,16)+pad('',5)+pad('static',10)+pad('',11)+pad('1',11)+'1');
  R.forEach(r=>{ if(r.type==='C') o.push('  '+pad(r.net+'/'+r.len,19)+pad((d.vlans[r.vlan]||{}).name||'VLAN'+r.vlan,16)+pad(r.vlan,5)+pad('connected',10)+pad('',11)+pad('1',11)+'0');
    else o.push('  '+pad(r.net+'/'+r.len,19)+pad(r.gw,16)+pad('',5)+pad('static',10)+pad('',11)+pad('1',11)+'1'); });
  o.push('  '+pad('127.0.0.0/8',19)+pad('reject',16)+pad('',5)+pad('static',10)+pad('',11)+pad('0',11)+'0','  '+pad('127.0.0.1/32',19)+pad('lo0',16)+pad('',5)+pad('connected',10)+pad('',11)+pad('1',11)+'0');
}
function cShowModule(d,o){
  d.flags.shows.module=true; const hw=HW[d.hw.model], sl=d.hw.slots||{};
  o.push('Chassis Type: '+hw.chassis,'','Mod Ports Card Type                                   Model          Serial No.','---+-----+--------------------------------------+--------------+--------------');
  const ids = hw.fixed ? [1] : hw.slots.filter(s=>sl[s]);
  ids.forEach(s=>{ const m=hw.fixed?null:MODS[sl[s]]; o.push(pad(s,4)+pad(hw.fixed?plist(d).length:m.n,6)+pad(hw.fixed?'Catalyst 9200L 24-port data, 4x1G uplink':m.card,39)+pad(hw.fixed?hw.chassis:sl[s],15)+'JAE22'+(1300+s*7)+'X'+s); });
  o.push('','Mod Status       Redundancy Role     Operating Redundancy Mode Configured Redundancy Mode','---+-------------+-------------------+-------------------------+--------------------------');
  const sups = hw.fixed ? [] : (hw.supSlots||[]).filter(s=>sl[s]);
  ids.forEach(s=>{ const isSup=!hw.fixed && MODS[sl[s]].sup; const role = !isSup ? '' : (s===sups[0]?'Active':'Standby');
    o.push(pad(s,4)+pad('ok',14)+pad(role,20)+pad(isSup?(sups.length>1?'sso':'non-redundant'):'',26)+(isSup?'sso':'')); });
  o.push('','Chassis MAC address range: 64 addresses from 6c13.d5a2.0000 to 6c13.d5a2.003f');
}
function aShowModules(d,o){
  d.flags.shows.module=true; const hw=HW[d.hw.model], sl=d.hw.slots||{};
  o.push('',' Status and Counters - Module Information','','  Chassis: '+hw.chassis+'      Serial Number:   SG6'+(d.hw.model==='a5406r'?'8ZB0123':'0AKZB0FH'),'');
  if(hw.fixed){ o.push('  Slot-Id Module Description                  Serial Number    Status','  ------- ------------------------------------ ---------------- -------','  Stack   Aruba JL253A 2930F-24G-4SFP+ Switch   CN0AKZB0FH       Up'); return; }
  o.push('  Management Module: J9827A    Serial Number:   SG68ZB0456      Core Dump: YES','','  Slot  Module Description                          Serial Number    Status','  ----- ------------------------------------------- ---------------- ----------');
  hw.slots.forEach(s=>{ const m=MODS[sl[s]]; o.push('  '+pad(SLOTL(s),6)+pad(m?'Aruba '+m.desc+' Mod':'',44)+pad(m?'SG6'+(8100+s*13)+'ZK':'',17)+(m?'Up':'')); });
}

/* ======================= CISCO IOS-XE ======================= */
const cName = (d,n) => portInfo(d,n).name;
const cShort = (d,n) => portInfo(d,n).short;
function poNum(s){ const m=String(s).toLowerCase().replace(/\s+/g,'').match(/^(po[a-z\-]*)(\d+)$/); return m && 'port-channel'.startsWith(m[1]) && +m[2]>=1 && +m[2]<=128 ? +m[2] : 0; }
function cParseOne(d,s){
  const po=poNum(s); if(po) return d.ports[LAG+po]?LAG+po:null;
  const m=String(s).toLowerCase().replace(/\s+/g,'').match(/^([a-z]*)(\d+\/\d+\/\d+)$/); if(!m) return null;
  let t; if(!m[1] || 'gigabitethernet'.startsWith(m[1])) t='gi'; else if('tengigabitethernet'.startsWith(m[1])) t='te'; else return null;
  const n=portTable(d).byShort[t+m[2]]; return n==null?null:n;
}
function cParseRange(d,s){
  const parts=String(s).replace(/\s*-\s*/g,'-').split(','); const out=[]; let prefix='';
  for(let part of parts){ part=part.trim().replace(/\s+/g,''); if(!part) return null;
    const m=part.toLowerCase().match(/^([a-z]*)(\d+\/\d+\/)(\d+)(?:-(\d+))?$/); if(!m) return null;
    if(m[1]) prefix=m[1]; const a=+m[3], b=m[4]?+m[4]:a; if(b<a) return null;
    for(let i=a;i<=b;i++){ const n=cParseOne(d,prefix+m[2]+i); if(n==null) return null; out.push(n); } }
  return uniqSort(out);
}
function cRangeStr(nums){ // [1..8,25] -> "gi1/0/1-8 , gi1/1/1"
  nums=uniqSort(nums); const segs=[]; let i=0;
  while(i<nums.length){ let j=i; while(j+1<nums.length && nums[j+1]===nums[j]+1 && !(nums[j]===24)) j++;
    const a=nums[i], b=nums[j]; const base = a<=24 ? 'gi1/0/' : 'gi1/1/'; const off = a<=24 ? 0 : 24;
    segs.push(a===b ? base+(a-off) : base+(a-off)+'-'+(b-off)); i=j+1; }
  return segs.join(' , ');
}
function cIfLower(n){ return n<=24 ? 'gi1/0/'+n : 'gi1/1/'+(n-24); }
function ciscoPortDefault(){ return {desc:'',mode:'',accessVlan:1,allowed:'all',native:1,shut:false,portfast:false,bpdu:false,nonego:false}; }
function ciscoFactory(model){
  model=model||'c9200'; const hw={model, slots:Object.assign({},HW[model].def||{})};
  const d={vendor:'cisco',hw,hostname:'Switch',enableSecret:null,enablePassword:'',users:{},spe:false,domainLookup:true,domain:'',rsa:0,sshv2:false,banner:'',
    vlans:{1:{name:'default'}},ports:{},svis:{1:{ip:'',mask:'',shut:true,desc:''}},gw:'',ipRouting:false,routes:[],
    con:{password:'',login:'',exec:'',logsync:false},vty:{password:'',login:'login',transport:'',exec:''},
    ntp:[],stpMode:'rapid-pvst',tz:'',summer:'',
    mode:'user',ctx:null,pending:null,startup:null,flags:{shows:{}}};
  hwReconcile(d); return d;
}
function ciscoEff(dev){
  const e={vendor:'cisco',hostname:dev.hostname,hostnameSet:dev.hostname!=='Switch',vlans:{},ports:{},mgmt:[],gw:dev.gw,fixed:!isChassis(dev),conn:plist(dev).filter(n=>isConn(dev,n)),hw:dev.hw,ipRouting:!!dev.ipRouting};
  for(const id in dev.vlans) e.vlans[id]=dev.vlans[id].name;
  e.lag=lagEff(dev);
  for(const n of plist(dev).concat(lagIds(dev).map(g=>LAG+g))){ const p=dev.ports[n]; let untagged, tagged=[], trunk=false;
    if(p.mode==='trunk'){ trunk=true; const al=(p.allowed==='all'?Object.keys(dev.vlans).map(Number):p.allowed).filter(v=>dev.vlans[v]);
      untagged = al.includes(p.native) ? p.native : null; tagged = al.filter(v=>v!==p.native); }
    else untagged = dev.vlans[p.accessVlan] ? p.accessVlan : null;
    const susp=!!p.ch && !cCompat(dev,n); if(susp){ untagged=null; tagged=[]; }
    e.ports[n]={untagged,tagged,trunk,disabled:p.shut,edge:p.portfast,bpdu:p.bpdu,desc:p.desc,access:p.mode==='access',nonego:p.nonego,lag:p.ch?p.ch.g:0,susp};
  }
  for(const id in dev.svis){ const s=dev.svis[id]; if(s.ip) e.mgmt.push({vlan:+id,ip:s.ip,mask:s.mask,adminUp:!s.shut && !!dev.vlans[id]}); }
  e.mgmt.forEach(m=>m.lineUp = m.adminUp && vlanLineUp(e,m.vlan));
  e.admin = !!(dev.users.admin && dev.users.admin.priv===15 && dev.enableSecret);
  e.banner=dev.banner; e.tz=!!dev.tz; e.ntp=dev.ntp.slice(); e.ntpOk=dev.ntp.length>0;
  e.sshOnly = dev.rsa>0 && dev.vty.transport==='ssh' && dev.vty.login==='local' && Object.keys(dev.users).length>0;
  e.saved = dev.startup!==null && dev.startup===snapshot(dev);
  e.idle = !!dev.vty.exec && dev.vty.exec!=='0 0';
  return e;
}
function cSecretHash(o){ return o.hash || fakeHash(o.plain); }
function cParseSecret(rest){ const m=rest.match(/^(0|5|8|9)\s+(\S+)$/); if(m) return m[1]==='0'?{plain:m[2]}:{hash:m[2]}; return {plain:rest}; }
function cParsePw(rest){ const m=rest.match(/^(0|7)\s+(\S+)$/); if(m) return m[1]==='7'?dec7(m[2]):m[2]; return rest; }
function cPwOut(d,pw){ return d.spe ? '7 '+enc7(pw) : pw; }

function ciscoPrompt(d){ const h=d.hostname;
  switch(d.mode){ case 'user': return h+'>'; case 'priv': return h+'#'; case 'config': return h+'(config)#';
    case 'if': return h+(d.ctx&&d.ctx.range?'(config-if-range)#':'(config-if)#'); case 'svi': return h+'(config-if)#';
    case 'vlan': return h+'(config-vlan)#'; case 'line': return h+'(config-line)#'; } return h+'#'; }

function ciscoRun(d,clean){
  const L=[];
  if(!clean){ L.push('Building configuration...','','Current configuration : '+(4000+JSON.stringify(d).length%3000)+' bytes','!',
    '! Last configuration change at '+ts().slice(1,16)+' CET '+DAYS[new Date().getDay()]+' '+MON[new Date().getMonth()]+' '+new Date().getDate()+' '+new Date().getFullYear(),
    '!','version 17.9','service timestamps debug datetime msec','service timestamps log datetime msec'); }
  if(d.spe) L.push('service password-encryption');
  L.push('!','hostname '+d.hostname,'!');
  if(!clean) L.push('boot-start-marker','boot-end-marker','!');
  if(d.enableSecret) L.push('enable secret 9 '+cSecretHash(d.enableSecret));
  if(d.enablePassword) L.push('enable password '+cPwOut(d,d.enablePassword));
  if(!clean) L.push('!','no aaa new-model');
  if(d.tz) L.push('clock timezone '+d.tz); if(d.summer) L.push('clock summer-time '+d.summer);
  L.push('!'); if(!d.domainLookup) L.push('no ip domain lookup'); if(d.domain) L.push('ip domain name '+d.domain);
  L.push('!');
  for(const u of Object.keys(d.users).sort()){ const x=d.users[u];
    L.push('username '+u+(x.priv!==1?' privilege '+x.priv:'')+(x.secret?' secret 9 '+cSecretHash(x.secret):' password '+cPwOut(d,x.password))); }
  if(d.vtp) L.push('vtp mode '+d.vtp);
  if(d.snoopVlans) L.push('ip dhcp snooping vlan '+compress(d.snoopVlans)); if(d.snoop) L.push('ip dhcp snooping');
  if(d.cdpOff) L.push('no cdp run'); if(d.lldp) L.push('lldp run');
  L.push('!','spanning-tree mode '+d.stpMode); if(!clean) L.push('spanning-tree extend system-id'); L.push('!');
  for(const id of Object.keys(d.vlans).map(Number).sort((a,b)=>a-b)){ if(id===1) continue; L.push('vlan '+id,' name '+d.vlans[id].name,'!'); }
  for(const n of lagIds(d).map(g=>LAG+g).concat(plist(d))){ L.push('interface '+cName(d,n), ...ciscoIfLines(d.ports[n]), '!'); }
  for(const id of Object.keys(d.svis).map(Number).sort((a,b)=>a-b)){ const s=d.svis[id]; L.push('interface Vlan'+id);
    if(s.desc) L.push(' description '+s.desc); L.push(s.ip?' ip address '+s.ip+' '+s.mask:' no ip address'); if(s.shut) L.push(' shutdown'); L.push('!'); }
  if(d.ipRouting) L.push('ip routing');
  if(d.gw) L.push('ip default-gateway '+d.gw);
  (d.routes||[]).forEach(r=>L.push('ip route '+r.net+' '+r.mask+' '+r.gw));
  if(!clean) L.push('ip forward-protocol nd','no ip http server','ip http secure-server');
  if(d.sshv2) L.push('ip ssh version 2');
  L.push('!');
  if(d.banner) L.push(clean ? 'banner motd #'+d.banner+'#' : 'banner motd ^C'+d.banner+'^C');
  L.push('!','line con 0'); lineLines(d,d.con).forEach(x=>L.push(x)); if(!clean) L.push(' stopbits 1');
  L.push('line vty 0 4'); lineLines(d,d.vty).forEach(x=>L.push(x));
  L.push('line vty 5 15'); lineLines(d,d.vty).forEach(x=>L.push(x));
  L.push('!'); (d.logHosts||[]).forEach(ip=>L.push('logging host '+ip)); d.ntp.forEach(ip=>L.push('ntp server '+ip)); L.push('!','end');
  return L;
}
function lineLines(d,l){ const L=[]; if(l.exec) L.push(' exec-timeout '+l.exec); if(l.password) L.push(' password '+cPwOut(d,l.password));
  if(l.logsync) L.push(' logging synchronous'); if(l.login==='login') L.push(' login'); if(l.login==='local') L.push(' login local');
  if(l.transport) L.push(' transport input '+l.transport); return L; }
function ciscoIfLines(p){ const L=[];
  if(p.desc) L.push(' description '+p.desc);
  if(p.accessVlan!==1) L.push(' switchport access vlan '+p.accessVlan);
  if(p.native!==1) L.push(' switchport trunk native vlan '+p.native);
  if(p.allowed!=='all') L.push(' switchport trunk allowed vlan '+(p.allowed.length?compress(p.allowed):'none'));
  if(p.mode) L.push(' switchport mode '+p.mode);
  if(p.nonego) L.push(' switchport nonegotiate');
  if(p.voice) L.push(' switchport voice vlan '+p.voice);
  if(p.psec){ const x=p.psec; if(x.max) L.push(' switchport port-security maximum '+x.max); if(x.viol) L.push(' switchport port-security violation '+x.viol); if(x.sticky) L.push(' switchport port-security mac-address sticky'); if(x.on) L.push(' switchport port-security'); }
  if(p.shut) L.push(' shutdown');
  if(p.storm) L.push(' storm-control broadcast level '+p.storm);
  if(p.portfast) L.push(' spanning-tree portfast');
  if(p.bpdu) L.push(' spanning-tree bpduguard enable');
  if(p.dhcpTrust) L.push(' ip dhcp snooping trust');
  if(p.ch) L.push(' channel-group '+p.ch.g+' mode '+p.ch.m);
  return L; }

function cConf(d,a,o){ d.mode='config'; d.ctx=null; d.flags.config=true; o.push('Enter configuration commands, one per line.  End with CNTL/Z.'); }
function cEnd(d,a,o){ d.mode='priv'; d.ctx=null; o.push(ts()+': %SYS-5-CONFIG_I: Configured from console by console'); }
function cEnable(d,a,o){
  const go=()=>{ d.mode='priv'; };
  if(!d.enableSecret && !d.enablePassword){ go(); return; }
  d.pending={prompt:'Password: ',secret:true,fn:(inp,out)=>{
    const ok = d.enableSecret ? (d.enableSecret.plain!==undefined ? inp===d.enableSecret.plain : fakeHash(inp)===d.enableSecret.hash) : inp===d.enablePassword;
    if(ok) go(); else out.push('% Access denied'); }};
}
function cSave(d,o){ o.push('Building configuration...','[OK]'); d.startup=snapshot(d); }
function cLoadStartup(d){
  const f=ciscoFactory(d.hw.model); if(d.startup) Object.assign(f, JSON.parse(d.startup));
  const keep={startup:d.startup, flags:d.flags, hw:d.hw}; for(const k of Object.keys(d)) delete d[k]; Object.assign(d,f,keep); hwReconcile(d); d.mode='user'; d.ctx=null; d.pending=null;
}
function cReload(d,o){
  const proceed=()=>{ d.pending={prompt:'Proceed with reload? [confirm]',fn:(inp,out)=>{
    if(/^n/i.test(inp.trim())) return; cLoadStartup(d);
    out.push('','Reload requested from console by console. Reload Reason: Reload Command.','','Initializing Hardware ...','Loading IOS XE ...','');
    if(!d.startup){ out.push('         --- System Configuration Dialog ---','');
      d.pending={prompt:'Would you like to enter the initial configuration dialog? [yes/no]: ',fn:(x,oo)=>{ if(/^y/i.test(x.trim())) oo.push('(Simulatorn hoppar över dialogen.)'); oo.push('','Press RETURN to get started!'); }};
    } else out.push('Press RETURN to get started!');
  }}; };
  if(d.startup!==snapshot(d)){
    d.pending={prompt:'System configuration has been modified. Save? [yes/no]: ',fn:(inp,out)=>{
      const a=inp.trim().toLowerCase(); if(a.startsWith('y')) cSave(d,out); else if(!a.startsWith('n')){ out.push("% Please answer 'yes' or 'no'."); return; } proceed(); }};
  } else proceed();
}
function cEnsureVlan(d,v,o){ if(!d.vlans[v]){ d.vlans[v]={name:'VLAN'+String(v).padStart(4,'0')}; if(o) o.push('% Access VLAN does not exist. Creating vlan '+v); } }
function cInterface(d,rest,o,rng){
  rest=String(rest).trim(); const m=rest.match(/^vl(?:a|an)?\s*(\d+)$/i);
  if(m && !rng) return cEnterSvi(d,+m[1],o);
  const po=rng?0:poNum(rest); if(po && !d.ports[LAG+po]) d.ports[LAG+po]=ciscoPortDefault();
  let ports = rng ? cParseRange(d,rest) : (()=>{ const n=cParseOne(d,rest); return n==null?null:[n]; })();
  if(!ports){ o.push("% Invalid input detected at '^' marker."); return; }
  d.mode='if'; d.ctx={ports,range:!!rng};
}
function cEnterSvi(d,id,o){ if(id<1||id>4094){ o.push("% Invalid input detected at '^' marker."); return; }
  if(!d.svis[id]) d.svis[id]={ip:'',mask:'',shut:false,desc:''}; d.mode='svi'; d.ctx={svi:id}; }
function cPorts(d){ return d.ctx.ports.map(n=>d.ports[n]); }
function cLinkLog(d,o,n,shut){
  const name=cName(d,n), conn=isConn(d,n);
  if(shut){ o.push(ts()+': %LINK-5-CHANGED: Interface '+name+', changed state to administratively down');
    if(conn) o.push(ts()+': %LINEPROTO-5-UPDOWN: Line protocol on Interface '+name+', changed state to down'); }
  else { o.push(ts()+': %LINK-3-UPDOWN: Interface '+name+', changed state to '+(conn?'up':'down'));
    if(conn) o.push(ts()+': %LINEPROTO-5-UPDOWN: Line protocol on Interface '+name+', changed state to up'); }
  const ch=d.ports[n].ch; // sista/första länken i en länkgrupp tar ner/upp hela gruppen
  if(ch && conn && !d.ports[LAG+ch.g].shut){ const up=lagUpPorts(d,ch.g).filter(x=>x!==n).length; if(!up && cBundled(d,n,true)) o.push(ts()+': %LINEPROTO-5-UPDOWN: Line protocol on Interface Port-channel'+ch.g+', changed state to '+(shut?'down':'up')); }
}
function cAllowed(d,rest,o){
  const r=rest.trim().split(/\s+/); const kw=r[0].toLowerCase(); const opts=['add','all','except','none','remove'];
  let op=null; if(/^\d/.test(kw)) op='list'; else { const c=opts.filter(x=>x.startsWith(kw)); if(c.length!==1){ o.push(c.length?'% Ambiguous command:  "'+rest+'"':"% Invalid input detected at '^' marker."); return; } op=c[0]; }
  const listStr = op==='list' ? r.join('') : r.slice(1).join('');
  let L=null; if(['list','add','remove','except'].includes(op)){ L=parseNumList(listStr,1,4094); if(!L){ o.push(op==='list'||listStr?"% Invalid input detected at '^' marker.":'% Incomplete command.'); return; } }
  for(const p of cPorts(d)){
    let cur = p.allowed==='all' ? range(1,4094) : p.allowed.slice();
    if(op==='all') cur=range(1,4094); else if(op==='none') cur=[]; else if(op==='list') cur=L;
    else if(op==='add') cur=uniqSort(cur.concat(L)); else if(op==='remove') cur=cur.filter(v=>!L.includes(v));
    else if(op==='except') cur=range(1,4094).filter(v=>!L.includes(v));
    p.allowed = cur.length===4094 ? 'all' : cur;
  }
}
function cIpAddr(d,ip,mask,o){
  if(!ipOk(ip)||!maskOk(mask)){ o.push('% Bad mask '+mask+' for address '+ip); return; }
  const id=d.ctx.svi;
  for(const k in d.svis){ const s=d.svis[k]; if(+k!==id && s.ip && sameNet(s.ip,ip,mask)){ o.push('% '+ip.split('.').slice(0,3).join('.')+'.0 overlaps with Vlan'+k); return; } }
  d.svis[id].ip=ip; d.svis[id].mask=mask;
}
function cShowVersion(d,o){
  o.push('Cisco IOS XE Software, Version 17.09.04a','Cisco IOS Software [Cupertino], Catalyst L3 Switch Software (CAT9K_LITE_IOSXE), Version 17.9.4a, RELEASE SOFTWARE (fc3)',
  'Technical Support: http://www.cisco.com/techsupport','','ROM: IOS-XE ROMMON','BOOTLDR: System Bootstrap, Version 17.9.1r','',
  d.hostname+' uptime is 2 hours, 14 minutes','System returned to ROM by Reload Command','System image file is "flash:packages.conf"','',
  'cisco '+HW[d.hw.model].chassis+' (ARM64) processor with 600000K/6147K bytes of memory.',plist(d).length+' Ethernet interfaces','2048K bytes of non-volatile configuration memory.','',
  'Switch Ports Model              SW Version        SW Image','------ ----- -----              ----------        ----------',
  '*    1 '+pad(plist(d).length,6)+pad(HW[d.hw.model].chassis,19)+'17.09.04a         CAT9K_IOSXE','','Configuration register is 0x102'); }
function cShowVlan(d,o,only){
  o.push('','VLAN Name                             Status    Ports','---- -------------------------------- --------- -------------------------------');
  const ids=Object.keys(d.vlans).map(Number).sort((a,b)=>a-b).filter(v=>only==null||v===only);
  for(const id of ids){ const ps=[]; for(const n of cLogical(d)){ const p=d.ports[n]; if(p.mode!=='trunk' && p.accessVlan===id) ps.push(cShort(d,n)); }
    const chunks=[]; for(let i=0;i<ps.length;i+=4) chunks.push(ps.slice(i,i+4).join(', '));
    o.push(pad(id,5)+pad(d.vlans[id].name,33)+pad('active',10)+(chunks[0]||'').trimEnd());
    for(let i=1;i<chunks.length;i++) o.push(' '.repeat(48)+chunks[i]); }
  if(only==null) o.push('1002 fddi-default                     act/unsup','1003 token-ring-default               act/unsup','1004 fddinet-default                  act/unsup','1005 trnet-default                    act/unsup');
  if(only!=null && !ids.length){ o.length-=2; o.push('VLAN id '+only+' not found in current VLAN database'); }
}
function cIfStatus(d,n){ const p=d.ports[n]; if(p.shut) return 'disabled'; if(p.ch && isConn(d,n) && !cCompat(d,n)) return 'suspended'; if(p.mode!=='trunk' && !d.vlans[p.accessVlan]) return 'inactive'; return isConn(d,n)?'connected':'notconnect'; }
function cShowStatus(d,o){
  o.push('','Port         Name               Status       Vlan       Duplex  Speed Type');
  for(const n of plist(d).concat(lagIds(d).map(g=>LAG+g))){ const p=d.ports[n]; const st=cIfStatus(d,n), up=st==='connected';
    o.push(pad(cShort(d,n),13)+pad(p.desc,19)+pad(st,13)+pad(p.mode==='trunk'?'trunk':p.accessVlan,11)+pad(up?'a-full':'auto',8)+pad(up?(/10G/.test(portInfo(d,n).media)?'a-10G':'a-1000'):'auto',7)+portInfo(d,n).media); }
}
function cShowTrunk(d,o){
  const tp=[]; for(const n of cLogical(d)){ const p=d.ports[n]; if(p.mode==='trunk' && !p.shut && isConn(d,n)) tp.push(n); }
  if(!tp.length) return;
  const e=ciscoEff(d);
  o.push('','Port        Mode             Encapsulation  Status        Native vlan');
  tp.forEach(n=>o.push(pad(cShort(d,n),12)+pad('on',17)+pad('802.1q',15)+pad('trunking',14)+d.ports[n].native));
  o.push('','Port        Vlans allowed on trunk');
  tp.forEach(n=>{ const p=d.ports[n]; o.push(pad(cShort(d,n),12)+(p.allowed==='all'?'1-4094':(p.allowed.length?compress(p.allowed):'none'))); });
  o.push('','Port        Vlans allowed and active in management domain');
  tp.forEach(n=>{ const p=e.ports[n]; const v=uniqSort([...(p.untagged?[p.untagged]:[]),...p.tagged]); o.push(pad(cShort(d,n),12)+(v.length?compress(v):'none')); });
  o.push('','Port        Vlans in spanning tree forwarding state and not pruned');
  tp.forEach(n=>{ const p=e.ports[n]; const v=uniqSort([...(p.untagged?[p.untagged]:[]),...p.tagged]); o.push(pad(cShort(d,n),12)+(v.length?compress(v):'none')); });
}
function cShowIpBrief(d,o){
  const e=ciscoEff(d);
  o.push('Interface              IP-Address      OK? Method Status                Protocol');
  for(const id of Object.keys(d.svis).map(Number).sort((a,b)=>a-b)){ const s=d.svis[id];
    const st = s.shut ? 'administratively down' : (d.vlans[id]?'up':'down'); const pr = !s.shut && d.vlans[id] && vlanLineUp(e,id) ? 'up':'down';
    o.push(pad('Vlan'+id,23)+pad(s.ip||'unassigned',16)+'YES '+pad(s.ip?'manual':'unset',7)+pad(st,22)+pr); }
  for(const n of plist(d).concat(lagIds(d).map(g=>LAG+g))){ const p=d.ports[n]; const c=isConn(d,n);
    o.push(pad(cName(d,n),23)+pad('unassigned',16)+'YES '+pad('unset',7)+pad(p.shut?'administratively down':(c?'up':'down'),22)+(!p.shut&&c?'up':'down')); }
}
function cShowIf(d,rest,o){
  let m=rest.trim().match(/^(.*?)\s+(switchport)$/i); const ifs = m ? m[1] : rest.trim(); const n=cParseOne(d,ifs);
  if(n==null){ o.push("% Invalid input detected at '^' marker."); return; }
  const p=d.ports[n];
  if(m){ const vn=v=>v+' ('+(d.vlans[v]?d.vlans[v].name:'Inactive')+')';
    o.push('Name: '+cShort(d,n),'Switchport: Enabled','Administrative Mode: '+(p.mode==='trunk'?'trunk':p.mode==='access'?'static access':'dynamic auto'),
      'Operational Mode: '+(p.shut||!isConn(d,n)?'down':p.mode==='trunk'?'trunk'+(p.ch&&cBundled(d,n)?' (member of bundle Po'+p.ch.g+')':''):'static access'),'Administrative Trunking Encapsulation: dot1q',
      'Negotiation of Trunking: '+(p.nonego||p.mode==='access'?'Off':'On'),'Access Mode VLAN: '+vn(p.accessVlan),'Trunking Native Mode VLAN: '+vn(p.native),
      'Trunking VLANs Enabled: '+(p.allowed==='all'?'ALL':(p.allowed.length?compress(p.allowed):'NONE')),'Voice VLAN: '+(p.voice||'none')); return; }
  const st=cIfStatus(d,n), up=st==='connected';
  o.push(cName(d,n)+' is '+(p.shut?'administratively down':up?'up':'down')+', line protocol is '+(up?'up (connected)':'down ('+st+')'),
    '  Hardware is Gigabit Ethernet, address is 6c13.d5a2.'+(1000+n).toString(16),(p.desc?'  Description: '+p.desc:'  (ingen beskrivning)'),
    '  MTU 1500 bytes, BW '+(up?'1000000':'10000')+' Kbit/sec, DLY 10 usec,', '  '+(up?'Full-duplex, 1000Mb/s':'Auto-duplex, Auto-speed')+', media type is '+portInfo(d,n).media);
}
function cShowRunIf(d,rest,o){
  const n=cParseOne(d,rest); const m=String(rest).trim().match(/^vl(?:an?)?\s*(\d+)$/i);
  let L;
  if(n!=null) L=['interface '+cName(d,n),...ciscoIfLines(d.ports[n])];
  else if(m && d.svis[+m[1]]){ const s=d.svis[+m[1]]; L=['interface Vlan'+m[1]]; if(s.desc)L.push(' description '+s.desc); L.push(s.ip?' ip address '+s.ip+' '+s.mask:' no ip address'); if(s.shut)L.push(' shutdown'); }
  else { o.push("% Invalid input detected at '^' marker."); return; }
  o.push('Building configuration...','','Current configuration : '+(L.join('\n').length+10)+' bytes','!',...L,'end');
}
function cShowStp(d,o){
  const e=ciscoEff(d);
  o.push('Switch is in '+d.stpMode+' mode','Root bridge for: none','EtherChannel misconfig guard            is enabled','Extended system ID                      is enabled',
    'Portfast Default                        is disabled','PortFast BPDU Guard Default             is disabled','Portfast BPDU Filter Default            is disabled','Loopguard Default                       is disabled','',
    'Name                   Blocking Listening Learning Forwarding STP Active','---------------------- -------- --------- -------- ---------- ----------');
  let tot=0, cnt=0;
  for(const id of Object.keys(d.vlans).map(Number).sort((a,b)=>a-b)){ const f=cLogical(d).filter(n=>isConn(d,n)).filter(n=>!e.ports[n].disabled && carriesVlan(e.ports[n],id)).length;
    if(!f) continue; cnt++; tot+=f; o.push(pad('VLAN'+String(id).padStart(4,'0'),23)+pad('       0',9)+pad('        0',10)+pad('       0',9)+String(f).padStart(10)+String(f).padStart(11)); }
  o.push('---------------------- -------- --------- -------- ---------- ----------', pad(cnt+' vlans',23)+pad('       0',9)+pad('        0',10)+pad('       0',9)+String(tot).padStart(10)+String(tot).padStart(11));
}
function doPing(d,target,o){
  if(!ipOk(target)){ o.push('% Unrecognized host or address, or protocol not running.'); return; }
  const ok=reach(d,target);
  if(d.vendor==='cisco'){
    o.push('Type escape sequence to abort.','Sending 5, 100-byte ICMP Echos to '+target+', timeout is 2 seconds:');
    if(ok) o.push('!!!!!','Success rate is 100 percent (5/5), round-trip min/avg/max = 1/1/2 ms');
    else { o.push('.....','Success rate is 0 percent (0/5)'); o.delay=1800; }
  } else {
    if(ok) o.push(target+' is alive, time = 1 ms'); else { o.push('Request timed out.'); o.delay=1500; }
  }
  if(ok && !ownIp(d,target)){ if(Object.values(eff(d).lag).some(g=>g.ports.length>1 && g.up.length && g.up.length<g.ports.length)) d.flags.pingLag=true; d.flags.pingOk=true; d.flags.pinged=Object.assign({},d.flags.pinged,{[target]:true}); }
}
function cShowFlag(k){ return d=>{ d.flags.shows[k]=true; }; }

const C={};
C.user=[
  D('enable','Gå till privilegierat läge',cEnable),
  D('show version','Visa systeminformation',(d,a,o)=>cShowVersion(d,o)),
  D('ping <ip>','Skicka ICMP echo',(d,a,o)=>doPing(d,a[0],o)),
  D('exit','Logga ut',(d,a,o)=>{ o.push('',d.hostname+' con0 is now available','','Press RETURN to get started.'); }),
];
C.priv=[
  D('configure terminal','Konfigurera från terminalen',cConf),
  D('configure','Konfigurera',cConf),
  D('disable','Tillbaka till användarläge',d=>{ d.mode='user'; }),
  D('exit','Logga ut',(d,a,o)=>{ d.mode='user'; o.push('',d.hostname+' con0 is now available','','Press RETURN to get started.'); }),
  D('show running-config','Aktuell konfiguration (RAM)',(d,a,o)=>{ d.flags.shows.run=true; o.push(...ciscoRun(d)); }),
  D('show running-config interface <rest>','Ett interface',(d,a,o,l,r)=>{ d.flags.shows.run=true; cShowRunIf(d,r,o); }),
  D('show startup-config','Sparad konfiguration (NVRAM)',(d,a,o)=>{ if(!d.startup){ o.push('startup-config is not present'); return; } const t=ciscoFactory(d.hw.model); Object.assign(t,JSON.parse(d.startup)); t.hw=d.hw; hwReconcile(t); o.push(...ciscoRun(t).slice(2)); }),
  D('show vlan brief','VLAN-översikt',(d,a,o)=>{ d.flags.shows.vlan=true; cShowVlan(d,o); }),
  D('show vlan','VLAN-översikt',(d,a,o)=>{ d.flags.shows.vlan=true; cShowVlan(d,o); }),
  D('show vlan id <vlan>','En VLAN',(d,a,o)=>{ d.flags.shows.vlan=true; cShowVlan(d,o,+a[0]); }),
  D('show interfaces status','Portstatus',(d,a,o)=>{ d.flags.shows.status=true; cShowStatus(d,o); }),
  D('show interfaces trunk','Trunkportar',(d,a,o)=>{ d.flags.shows.trunk=true; cShowTrunk(d,o); }),
  D('show interfaces <rest>','Ett interface (lägg till "switchport" för VLAN-info)',(d,a,o,l,r)=>{ d.flags.shows.status=true; cShowIf(d,r,o); }),
  D('show interfaces','Portstatus',(d,a,o)=>{ d.flags.shows.status=true; cShowStatus(d,o); }),
  D('show ip interface brief','IP-översikt',(d,a,o)=>{ d.flags.shows.ip=true; cShowIpBrief(d,o); }),
  D('show ip ssh','SSH-status',(d,a,o)=>{ d.flags.shows.ssh=true;
    if(d.rsa) o.push('SSH Enabled - version '+(d.sshv2?'2.0':'1.99'),'Authentication methods:publickey,keyboard-interactive,password','Authentication timeout: 120 secs; Authentication retries: 3','Minimum expected Diffie Hellman key size : 2048 bits','IOS Keys in SECSH format(ssh-rsa, base64 encoded): '+d.hostname);
    else o.push('SSH Disabled - version 1.99','%Please create RSA keys to enable SSH (and of atleast 768 bits for SSH v2).'); }),
  D('show version','Version',(d,a,o)=>cShowVersion(d,o)),
  D('show module','Moduler i chassit',(d,a,o)=>cShowModule(d,o)),
  D('show ip route','Routingtabell',(d,a,o)=>cShowRoute(d,o)),
  D('show spanning-tree summary','Spanning tree-sammanfattning',(d,a,o)=>{ d.flags.shows.stp=true; cShowStp(d,o); }),
  D('show spanning-tree','Spanning tree',(d,a,o)=>{ d.flags.shows.stp=true; cShowStp(d,o); }),
  D('show ntp associations','NTP-servrar',(d,a,o)=>{ if(!d.ntp.length){ o.push('%NTP is not enabled.'); return; }
    o.push('  address         ref clock       st   when   poll reach  delay  offset   disp'); d.ntp.forEach((ip,i)=>o.push((i===0?'*~':' ~')+pad(ip,16)+pad('.GPS.',16)+'  1     12     64   377  1.204  -0.311  0.937')); o.push(' * sys.peer, # selected, + candidate, - outlyer, x falseticker, ~ configured'); }),
  D('show clock','Tid',(d,a,o)=>{ const x=new Date(); o.push(ts().slice(0,1)+p2(x.getHours())+':'+p2(x.getMinutes())+':'+p2(x.getSeconds())+'.'+String(x.getMilliseconds()).padStart(3,'0')+' '+(d.tz?d.tz.split(' ')[0]:'UTC')+' '+DAYS[x.getDay()]+' '+MON[x.getMonth()]+' '+x.getDate()+' '+x.getFullYear()); }),
  D('copy running-config startup-config','Spara konfigurationen',(d,a,o)=>{ d.pending={prompt:'Destination filename [startup-config]? ',fn:(inp,out)=>{ const x=inp.trim(); if(x && x!=='startup-config'){ out.push('%Error opening flash:'+x+' (I simulatorn: tryck bara Enter)'); return; } cSave(d,out); }}; }),
  D('write memory','Spara konfigurationen',(d,a,o)=>cSave(d,o)),
  D('write','Spara konfigurationen',(d,a,o)=>cSave(d,o)),
  D('write erase','Radera sparad konfiguration',(d,a,o)=>cErase(d)),
  D('erase startup-config','Radera sparad konfiguration',(d,a,o)=>cErase(d)),
  D('reload','Starta om switchen',(d,a,o)=>cReload(d,o)),
  D('ping <ip>','Skicka ICMP echo',(d,a,o)=>doPing(d,a[0],o)),
  D('terminal length <num>','Antal rader per sida',()=>{}),
];
function cErase(d){ d.pending={prompt:'Erasing the nvram filesystem will remove all configuration files! Continue? [confirm]',fn:(inp,out)=>{ if(/^n/i.test(inp.trim())) return; d.startup=null; out.push('[OK]','Erase of nvram: complete'); }}; }

function cBanner(d,rest,o){
  rest=rest.replace(/^\s+/,''); if(!rest){ o.push('% Incomplete command.'); return; }
  let delim=rest[0], body=rest.slice(1);
  if(rest.startsWith('^C')){ delim='^C'; body=rest.slice(2); }
  const end=body.indexOf(delim);
  if(end>=0){ d.banner=body.slice(0,end).trim(); return; }
  o.push("Enter TEXT message.  End with the character '"+delim+"'.");
  const lines=[body];
  const cont=(inp,out)=>{ const i=inp.indexOf(delim); if(i>=0){ lines.push(inp.slice(0,i)); d.banner=lines.join('\n').trim(); } else { lines.push(inp); d.pending={prompt:'',fn:cont}; } };
  d.pending={prompt:'',fn:cont};
}
function cRsa(d,bits,o){
  if(d.hostname==='Switch'){ o.push('% Please define a hostname other than Switch.'); return; }
  if(!d.domain){ o.push('% Please define a domain-name first.'); return; }
  const gen=b=>{ if(b<512||b>4096){ o.push('% Ogiltig längd (512–4096)'); return; } d.rsa=b;
    o.push('% The key modulus size is '+b+' bits','% Generating '+b+' bit RSA keys, keys will be non-exportable...','[OK] (elapsed time was 1 seconds)','',ts()+': %SSH-5-ENABLED: SSH '+(d.sshv2?'2.0':'1.99')+' has been enabled'); };
  o.push('The name for the keys will be: '+d.hostname+'.'+d.domain);
  if(bits) gen(bits);
  else { o.push('Choose the size of the key modulus in the range of 512 to 4096 for your','  General Purpose Keys. Choosing a key modulus greater than 512 may take','  a few minutes.','');
    d.pending={prompt:'How many bits in the modulus [2048]: ',fn:(inp,out)=>{ const b=inp.trim()?parseInt(inp,10):2048; o=out; gen(isNaN(b)?0:b); }}; }
}
function cHostname(d,a,o){ const h=a[0]; if(!/^[A-Za-z][A-Za-z0-9\-_.]{0,62}$/.test(h)){ o.push('% Hostname contains one or more illegal characters.'); return; } d.hostname=h; }
function cUser(d,name,priv,kind,rest,o){ if(priv!=null && (priv<0||priv>15)){ o.push("% Invalid input detected at '^' marker."); return; }
  const u={priv:priv==null?1:priv}; if(kind==='secret') u.secret=cParseSecret(rest.trim()); else u.password=cParsePw(rest.trim()); d.users[name]=u; }
function cLine(d,kind,a,b,o){ if(kind==='con' && a!==0){ o.push("% Invalid input detected at '^' marker."); return; }
  if(kind==='vty' && (a<0||a>15||(b!=null&&(b<a||b>15)))){ o.push("% Invalid input detected at '^' marker."); return; } d.mode='line'; d.ctx={line:kind}; }
const lineObj = d => d.ctx.line==='con' ? d.con : d.vty;

C.config=[
  D('hostname <word>','Switchens namn',cHostname),
  D('enable secret <rest>','Krypterat lösenord för privilegierat läge',(d,a,o,l,r)=>{ d.enableSecret=cParseSecret(r); }),
  D('enable password <rest>','Lösenord för privilegierat läge (svagt)',(d,a,o,l,r)=>{ d.enablePassword=cParsePw(r); }),
  D('no enable secret','Ta bort enable secret',d=>{ d.enableSecret=null; }),
  D('no enable password','Ta bort enable password',d=>{ d.enablePassword=''; }),
  D('username <word> privilege <num> secret <rest>','Lokalt konto',(d,a,o,l,r)=>cUser(d,a[0],+a[1],'secret',r,o)),
  D('username <word> secret <rest>','Lokalt konto',(d,a,o,l,r)=>cUser(d,a[0],null,'secret',r,o)),
  D('username <word> privilege <num> password <rest>','Lokalt konto',(d,a,o,l,r)=>cUser(d,a[0],+a[1],'password',r,o)),
  D('username <word> password <rest>','Lokalt konto',(d,a,o,l,r)=>cUser(d,a[0],null,'password',r,o)),
  D('no username <word>','Ta bort konto',(d,a)=>{ delete d.users[a[0]]; }),
  D('service password-encryption','Kryptera lösenord i konfigurationen',d=>{ d.spe=true; }),
  D('no service password-encryption','',d=>{ d.spe=false; }),
  D('service timestamps <rest>','Tidsstämplar',()=>{}),
  D('ip domain-lookup','DNS-uppslag',d=>{ d.domainLookup=true; }),
  D('no ip domain-lookup','Slå inte upp felskrivna kommandon i DNS',d=>{ d.domainLookup=false; }),
  D('ip domain lookup','DNS-uppslag',d=>{ d.domainLookup=true; }),
  D('no ip domain lookup','Slå inte upp felskrivna kommandon i DNS',d=>{ d.domainLookup=false; }),
  D('ip domain-name <word>','Domännamn (krävs för RSA-nycklar)',(d,a)=>{ d.domain=a[0]; }),
  D('ip domain name <word>','Domännamn',(d,a)=>{ d.domain=a[0]; }),
  D('no ip domain-name','',d=>{ d.domain=''; }),
  D('no ip domain name','',d=>{ d.domain=''; }),
  D('crypto key generate rsa','Skapa RSA-nycklar för SSH',(d,a,o)=>cRsa(d,0,o)),
  D('crypto key generate rsa modulus <num>','Skapa RSA-nycklar med angiven längd',(d,a,o)=>cRsa(d,+a[0],o)),
  D('crypto key generate rsa general-keys modulus <num>','Skapa RSA-nycklar',(d,a,o)=>cRsa(d,+a[0],o)),
  D('crypto key zeroize rsa','Ta bort RSA-nycklar',(d,a,o)=>{ d.rsa=0; o.push(ts()+': %SSH-5-DISABLED: SSH 2.0 has been disabled'); }),
  D('ip ssh version <num>','SSH-version',(d,a,o)=>{ if(a[0]!=='1'&&a[0]!=='2'){ o.push("% Invalid input detected at '^' marker."); return; } d.sshv2=a[0]==='2'; }),
  D('no ip ssh version','',d=>{ d.sshv2=false; }),
  D('banner motd <rest>','Inloggningsbanner',(d,a,o,l,r)=>cBanner(d,r,o)),
  D('no banner motd','',d=>{ d.banner=''; }),
  D('vlan <vlist>','Skapa/redigera VLAN',(d,a,o)=>{ const L=parseNumList(a[0],1,4094); if(!L){ o.push('Command rejected: Bad VLAN list'); return; }
    if(L.some(v=>v>=1002&&v<=1005)){ o.push('Default VLAN 1002-1005 may not be modified.'); return; }
    L.forEach(v=>cEnsureVlan(d,v)); d.mode='vlan'; d.ctx={vlans:L}; }),
  D('no vlan <vlist>','Ta bort VLAN',(d,a,o)=>{ const L=parseNumList(a[0],1,4094); if(!L){ o.push('Command rejected: Bad VLAN list'); return; }
    for(const v of L){ if(v===1){ o.push('%Default VLAN 1 may not be deleted.'); continue; } delete d.vlans[v]; } }),
  D('interface <rest>','Gå in på ett interface',(d,a,o,l,r)=>cInterface(d,r,o,false)),
  D('interface range <rest>','Flera interface samtidigt',(d,a,o,l,r)=>cInterface(d,r,o,true)),
  D('interface vlan <num>','VLAN-interface (SVI) för management',(d,a,o)=>cEnterSvi(d,+a[0],o)),
  D('no interface vlan <num>','Ta bort SVI',(d,a,o)=>{ if(a[0]==='1'){ o.push('% Not allowed to delete Vlan1'); return; } delete d.svis[+a[0]]; }),
  D('default interface <rest>','Återställ interface till fabriksinställning',(d,a,o,l,r)=>{ const L=cParseRange(d,r); if(!L){ o.push("% Invalid input detected at '^' marker."); return; }
    L.forEach(n=>{ d.ports[n]=ciscoPortDefault(); o.push('Interface '+cName(d,n)+' set to default configuration'); }); }),
  D('ip routing','Slå på routing mellan VLAN (lager 3)',d=>{ d.ipRouting=true; }),
  D('no ip routing','',d=>{ d.ipRouting=false; }),
  D('ip route <ip> <ip> <ip>','Statisk route: nät mask nästa-hopp',(d,a,o)=>{ const r=parseRoute(a.join(' ')); if(!r){ o.push('%Inconsistent address and mask'); return; } d.routes=(d.routes||[]).filter(x=>!(x.net===r.net&&x.mask===r.mask)); d.routes.push(r); }),
  D('no ip route <ip> <ip> <ip>','',(d,a)=>{ const r=parseRoute(a.join(' ')); if(r) d.routes=(d.routes||[]).filter(x=>!(x.net===r.net&&x.mask===r.mask)); }),
  D('ip default-gateway <ip>','Standardgateway för management',(d,a,o)=>{ if(!ipOk(a[0])){ o.push("% Invalid input detected at '^' marker."); return; } d.gw=a[0]; }),
  D('no ip default-gateway','',d=>{ d.gw=''; }),
  D('line console <num>','Konsolporten',(d,a,o)=>cLine(d,'con',+a[0],null,o)),
  D('line vty <num> <num>','SSH/Telnet-linjer',(d,a,o)=>cLine(d,'vty',+a[0],+a[1],o)),
  D('line vty <num>','SSH/Telnet-linje',(d,a,o)=>cLine(d,'vty',+a[0],null,o)),
  D('spanning-tree mode <word>','Spanning tree-läge',(d,a,o)=>{ const m=['mst','pvst','rapid-pvst'].find(x=>x===a[0].toLowerCase())||['rapid-pvst'].find(x=>x.startsWith(a[0].toLowerCase())&&a[0].length>1); if(!m){ o.push("% Invalid input detected at '^' marker."); return; } d.stpMode=m; }),
  D('spanning-tree extend system-id','',()=>{}),
  D('ntp server <ip>','NTP-server',(d,a)=>{ if(!d.ntp.includes(a[0])) d.ntp.push(a[0]); }),
  D('no ntp server <ip>','',(d,a)=>{ d.ntp=d.ntp.filter(x=>x!==a[0]); }),
  D('clock timezone <word> <num> <rest?>','Tidszon',(d,a,o,l)=>{ const t=tokenize(l); d.tz=t.slice(2).map(x=>x.v).join(' '); }),
  D('no clock timezone','',d=>{ d.tz=''; }),
  D('clock summer-time <rest>','Sommartid',(d,a,o,l,r)=>{ d.summer=r; }),
  D('no clock summer-time','',d=>{ d.summer=''; }),
  D('version <rest>','',()=>{}), D('boot-start-marker','',()=>{}), D('boot-end-marker','',()=>{}), D('no aaa new-model','',()=>{}),
  D('ip forward-protocol nd','',()=>{}), D('no ip http server','',()=>{}), D('ip http secure-server','',()=>{}),
  D('end','Tillbaka till privilegierat läge',cEnd),
  D('exit','Lämna konfigurationsläget',cEnd),
];
C.vlan=[
  D('name <rest>','VLAN-namn',(d,a,o,l,r)=>{ const nm=unq(r); if(d.ctx.vlans.includes(1)){ o.push('%Default VLAN 1 may not have its name changed.'); return; }
    if(nm.length>32){ o.push('%Name too long (max 32)'); return; } d.ctx.vlans.forEach(v=>d.vlans[v].name=nm); }),
  D('no name','',(d)=>{ d.ctx.vlans.forEach(v=>d.vlans[v].name='VLAN'+String(v).padStart(4,'0')); }),
  D('exit','Tillbaka',d=>{ d.mode='config'; d.ctx=null; }),
  D('end','Tillbaka till privilegierat läge',cEnd),
];
C.if=[
  D('description <rest>','Beskrivning av porten',(d,a,o,l,r)=>{ cPorts(d).forEach(p=>p.desc=r); }),
  D('no description','',d=>{ cPorts(d).forEach(p=>p.desc=''); }),
  D('switchport mode <word>','Portläge: access eller trunk',(d,a,o)=>{ const w=['access','trunk','dynamic'].filter(x=>x.startsWith(a[0].toLowerCase()));
    if(w.length!==1||w[0]==='dynamic'){ o.push(w[0]==='dynamic'?'(Simulatorn stöder access och trunk)':"% Invalid input detected at '^' marker."); return; } cPorts(d).forEach(p=>{ p.mode=w[0]; if(w[0]==='access') p.nonego=p.nonego; }); }),
  D('no switchport mode','',d=>{ cPorts(d).forEach(p=>{ p.mode=''; p.nonego=false; }); }),
  D('switchport access vlan <vlan>','Access-VLAN för porten',(d,a,o)=>{ const v=+a[0]; cEnsureVlan(d,v,o); cPorts(d).forEach(p=>p.accessVlan=v); }),
  D('no switchport access vlan','',d=>{ cPorts(d).forEach(p=>p.accessVlan=1); }),
  D('switchport trunk allowed vlan <rest>','Vilka VLAN som får gå på trunken (add/remove/all/none/lista)',(d,a,o,l,r)=>cAllowed(d,r,o)),
  D('no switchport trunk allowed vlan','',d=>{ cPorts(d).forEach(p=>p.allowed='all'); }),
  D('switchport trunk native vlan <vlan>','Otaggad VLAN på trunken',(d,a)=>{ cPorts(d).forEach(p=>p.native=+a[0]); }),
  D('no switchport trunk native vlan','',d=>{ cPorts(d).forEach(p=>p.native=1); }),
  D('switchport trunk encapsulation <word>','(Behövs inte på Catalyst 9200 – bara 802.1Q finns)',(d,a,o)=>{ o.push("% Invalid input detected at '^' marker.",'(Tips: Catalyst 9200 kan bara 802.1Q, så kommandot finns inte. På äldre 3560/3750 krävs det före "switchport mode trunk".)'); }),
  D('switchport nonegotiate','Stäng av DTP-förhandling',(d,a,o)=>{ for(const n of d.ctx.ports){ const p=d.ports[n]; if(!p.mode){ o.push("Command rejected: Conflict between 'nonegotiate' and 'dynamic' status on this interface: "+cShort(d,n)+'.'); continue; } p.nonego=true; } }),
  D('no switchport nonegotiate','',d=>{ cPorts(d).forEach(p=>p.nonego=false); }),
  D('shutdown','Stäng av porten',(d,a,o)=>{ for(const n of cWithMembers(d)){ const p=d.ports[n]; if(!p.shut){ p.shut=true; cLinkLog(d,o,n,true); } } }),
  D('no shutdown','Aktivera porten',(d,a,o)=>{ for(const n of cWithMembers(d)){ const p=d.ports[n]; if(p.shut){ p.shut=false; cLinkLog(d,o,n,false); } } }),
  D('spanning-tree portfast','Ändport – gå direkt till forwarding',(d,a,o)=>{ cPorts(d).forEach(p=>p.portfast=true);
    o.push('%Warning: portfast should only be enabled on ports connected to a single',' host. Connecting hubs, concentrators, switches, bridges, etc... to this',' interface  when portfast is enabled, can cause temporary bridging loops.',' Use with CAUTION','');
    if(d.ctx.range) o.push('%Portfast will be configured in '+d.ctx.ports.length+' interfaces due to the range command',' but will only have effect when the interfaces are in a non-trunking mode.');
    else o.push('%Portfast has been configured on '+cName(d,d.ctx.ports[0])+' but will only',' have effect when the interface is in a non-trunking mode.'); }),
  D('no spanning-tree portfast','',d=>{ cPorts(d).forEach(p=>p.portfast=false); }),
  D('spanning-tree bpduguard enable','Stäng porten om en switch kopplas in',d=>{ cPorts(d).forEach(p=>p.bpdu=true); }),
  D('spanning-tree bpduguard disable','',d=>{ cPorts(d).forEach(p=>p.bpdu=false); }),
  D('no spanning-tree bpduguard','',d=>{ cPorts(d).forEach(p=>p.bpdu=false); }),
  D('exit','Tillbaka till (config)',d=>{ d.mode='config'; d.ctx=null; }),
  D('end','Tillbaka till privilegierat läge',cEnd),
];
C.svi=[
  D('ip address <ip> <ip>','IP-adress och nätmask',(d,a,o)=>cIpAddr(d,a[0],a[1],o)),
  D('no ip address','',d=>{ const s=d.svis[d.ctx.svi]; s.ip=''; s.mask=''; }),
  D('description <rest>','Beskrivning',(d,a,o,l,r)=>{ d.svis[d.ctx.svi].desc=r; }),
  D('no description','',d=>{ d.svis[d.ctx.svi].desc=''; }),
  D('shutdown','Stäng av',(d,a,o)=>{ const s=d.svis[d.ctx.svi]; if(!s.shut){ s.shut=true; o.push(ts()+': %LINK-5-CHANGED: Interface Vlan'+d.ctx.svi+', changed state to administratively down'); } }),
  D('no shutdown','Aktivera',(d,a,o)=>{ const s=d.svis[d.ctx.svi]; if(s.shut){ s.shut=false; const id=d.ctx.svi; const up=!!d.vlans[id];
    o.push(ts()+': %LINK-3-UPDOWN: Interface Vlan'+id+', changed state to '+(up?'up':'down'));
    if(up && vlanLineUp(ciscoEff(d),id)) o.push(ts()+': %LINEPROTO-5-UPDOWN: Line protocol on Interface Vlan'+id+', changed state to up'); } }),
  D('exit','Tillbaka till (config)',d=>{ d.mode='config'; d.ctx=null; }),
  D('end','Tillbaka till privilegierat läge',cEnd),
];
C.line=[
  D('password <rest>','Linjelösenord',(d,a,o,l,r)=>{ lineObj(d).password=cParsePw(r); }),
  D('no password','',d=>{ lineObj(d).password=''; }),
  D('login','Kräv linjelösenord',(d,a,o)=>{ const L=lineObj(d); L.login='login'; if(!L.password) o.push("% Login disabled on line "+(d.ctx.line==='con'?'0':'1')+", until 'password' is set"); }),
  D('login local','Logga in med lokala konton (username)',d=>{ lineObj(d).login='local'; }),
  D('no login','',d=>{ lineObj(d).login=''; }),
  D('transport input <rest>','Tillåtna protokoll: ssh, telnet, all, none',(d,a,o,l,r)=>{ const w=r.toLowerCase().split(/\s+/);
    if(!w.every(x=>['ssh','telnet','all','none'].includes(x))){ o.push("% Invalid input detected at '^' marker."); return; } lineObj(d).transport=w.join(' '); }),
  D('exec-timeout <num> <num>','Logga ut inaktiva sessioner (min sek)',(d,a)=>{ lineObj(d).exec=(+a[0])+' '+(+a[1]); }),
  D('exec-timeout <num>','Logga ut inaktiva sessioner (min)',(d,a)=>{ lineObj(d).exec=(+a[0])+' 0'; }),
  D('no exec-timeout','',d=>{ lineObj(d).exec=''; }),
  D('logging synchronous','Loggar avbryter inte det du skriver',d=>{ lineObj(d).logsync=true; }),
  D('no logging synchronous','',d=>{ lineObj(d).logsync=false; }),
  D('stopbits <num>','',()=>{}),
  D('exit','Tillbaka till (config)',d=>{ d.mode='config'; d.ctx=null; }),
  D('end','Tillbaka till privilegierat läge',cEnd),
];
const C_SUB=['if','svi','vlan','line'];

function ciscoErr(d,line,toks,r,o,off){
  if(r.err==='ambig'){ o.push('% Ambiguous command:  "'+line+'"'); return; }
  if(r.err==='incomplete'){ o.push('% Incomplete command.'); return; }
  if((d.mode==='user'||d.mode==='priv') && r.pos===0 && toks.length===1 && /^[\w.\-]+$/.test(toks[0].v)){
    if(d.domainLookup){ o.push('Translating "'+toks[0].v+'"...domain server (255.255.255.255)'); o.push('% Unknown command or computer name, or unable to find computer address'); o.delay=2600; }
    else o.push('Translating "'+toks[0].v+'"','% Unknown command or computer name, or unable to find computer address');
    return; }
  if(off!=null && toks[r.pos]) o.push(' '.repeat(off+toks[r.pos].s)+'^');
  o.push("% Invalid input detected at '^' marker.");
}
function ciscoRunIn(d,mode,line,o,off){
  const toks=tokenize(line); if(!toks.length) return;
  let r=matchCmd(C[mode],toks);
  if(r.err && C_SUB.includes(mode)){ const r2=matchCmd(C.config,toks); if(!r2.err){ d.mode='config'; d.ctx=null; r=r2; } }
  if(r.err) return ciscoErr(d,line,toks,r,o,off);
  const rest = r.restFrom!=null ? restText(line,toks,r.restFrom) : '';
  if(d.mode!=='if' || !lagIds(d).length){ r.d.f(d,r.args,o,line,rest); return; }
  // Ändringar på en Port-channel gäller alla portar i den – och en port som avviker stängs ute (suspended)
  const ctx=d.ctx, mem=plist(d).filter(n=>d.ports[n].ch), before={}; mem.forEach(n=>before[n]=cCompat(d,n));
  r.d.f(d,r.args,o,line,rest);
  for(const n of ctx.ports) if(n>LAG && d.ports[n]) cSyncPo(d,n-LAG);
  for(const n of mem){ if(!d.ports[n].ch) continue; const now=cCompat(d,n);
    if(now && !before[n]) o.push(ts()+': %EC-5-COMPATIBLE: '+cShort(d,n)+' is compatible with port-channel members');
    else if(!now && before[n]) cBundleWarn(d,n,o); }
}
function ciscoExec(d,line,o,off){
  const toks=tokenize(line);
  if(d.mode!=='user' && d.mode!=='priv' && toks[0] && toks[0].v.toLowerCase()==='do'){
    if(!toks[1]){ o.push('% Incomplete command.'); return; }
    const sub=line.slice(toks[1].s); const save=d.mode, ctx=d.ctx; d.mode='priv';
    ciscoRunIn(d,'priv',sub,o,off==null?null:off+toks[1].s);
    if(d.mode==='priv'){ d.mode=save; d.ctx=ctx; }
    return;
  }
  ciscoRunIn(d,d.mode,line,o,off);
}
/* ---------- länkaggregering (Port-channel / Trk) – gemensamt ---------- */
function lagPorts(d,g){ return d.vendor==='cisco' ? plist(d).filter(n=>d.ports[n].ch && d.ports[n].ch.g===g) : ((d.trk||{})[g]||{ports:[]}).ports; }
function lagUpPorts(d,g){ return lagPorts(d,g).filter(n=>portInfo(d,n).conn && (d.vendor==='cisco' ? !d.ports[n].shut && cBundled(d,n) : !d.ports[n].disabled)); }
function lagEff(d){ const R={}; for(const g of lagIds(d)){ const ports=lagPorts(d,g); const lacp = d.vendor==='cisco' ? ports.length>0 && ports.every(n=>['active','passive'].includes(d.ports[n].ch.m)) : (d.trk[g]||{}).type==='lacp'; R[g]={ports,lacp,up:lagUpPorts(d,g)}; } return R; }
function cCompat(d,n){ const p=d.ports[n], q=p.ch && d.ports[LAG+p.ch.g]; if(!q) return false; return (p.mode||'')===(q.mode||'') && p.accessVlan===q.accessVlan && p.native===q.native && JSON.stringify(p.allowed)===JSON.stringify(q.allowed); }
function cBundled(d,n,ignoreShut){ const p=d.ports[n]; return !!p.ch && ['active','passive','on'].includes(p.ch.m) && cCompat(d,n) && (ignoreShut || !p.shut); }
function cLogical(d){ return plist(d).filter(n=>!d.ports[n].ch).concat(lagIds(d).map(g=>LAG+g)); }
function cWithMembers(d){ return uniqSort(d.ctx.ports.flatMap(n=>n>LAG ? [n,...lagPorts(d,n-LAG)] : [n])); }
function cCopySw(q,p){ p.mode=q.mode; p.accessVlan=q.accessVlan; p.native=q.native; p.nonego=q.nonego; p.allowed=q.allowed==='all'?'all':q.allowed.slice(); }
function cSyncPo(d,g){ lagPorts(d,g).forEach(n=>cCopySw(d.ports[LAG+g],d.ports[n])); }
function cBundleWarn(d,n,o){ const p=d.ports[n], g=p.ch.g, q=d.ports[LAG+g]; const first=lagPorts(d,g).find(x=>x!==n && cCompat(d,x)); const other=first?cShort(d,first):'Po'+g;
  const why = (p.mode||'')!==(q.mode||'') ? 'trunk mode of '+cShort(d,n)+' is '+(p.mode==='trunk'?'trunk':'access')+', '+other+' is '+(q.mode==='trunk'?'trunk':'access') : p.native!==q.native ? 'native vlan is different' : p.accessVlan!==q.accessVlan ? 'access vlan is different' : 'vlan mask is different';
  o.push(ts()+': %EC-5-CANNOT_BUNDLE2: '+cShort(d,n)+' is not compatible with '+other+' and will be suspended ('+why+')'); }
function cChannel(d,g,mode,o){
  const L=['active','passive','on','desirable','auto'].filter(x=>x.startsWith(mode.toLowerCase())); const m=L.includes(mode.toLowerCase())?mode.toLowerCase():L.length===1?L[0]:null;
  if(!m || g<1 || g>128){ o.push("% Invalid input detected at '^' marker."); return; }
  if(d.ctx.ports.some(n=>n>LAG)){ o.push('% Invalid input detected at \'^\' marker.','(Tips: channel-group skrivs på de fysiska portarna, inte på Port-channel.)'); return; }
  const wasUp=d.ports[LAG+g]?lagUpPorts(d,g).length:0;
  if(!d.ports[LAG+g]){ const q=d.ports[LAG+g]=ciscoPortDefault(); cCopySw(d.ports[d.ctx.ports[0]],q); o.push('Creating a port-channel interface Port-channel '+g,''); }
  for(const n of d.ctx.ports) d.ports[n].ch={g,m};
  for(const n of d.ctx.ports) if(!cCompat(d,n)) cBundleWarn(d,n,o);
  if(!wasUp && lagUpPorts(d,g).length) o.push(ts()+': %LINEPROTO-5-UPDOWN: Line protocol on Interface Port-channel'+g+', changed state to up');
}
function cShowEther(d,o){
  d.flags.shows.lag=true; const ids=lagIds(d);
  o.push('Flags:  D - down        P - bundled in port-channel','        I - stand-alone s - suspended','        H - Hot-standby (LACP only)','        R - Layer3      S - Layer2','        U - in use      f - failed to allocate aggregator','',
    'Number of channel-groups in use: '+ids.length,'Number of aggregators:           '+ids.length,'','Group  Port-channel  Protocol    Ports','------+-------------+-----------+-----------------------------------------------');
  for(const g of ids){ const ps=lagPorts(d,g); const pr=!ps.length?'-':({active:'LACP',passive:'LACP',desirable:'PAgP',auto:'PAgP',on:'-'})[d.ports[ps[0]].ch.m];
    const fl=n=>{ const p=d.ports[n]; if(p.shut||!isConn(d,n)) return 'D'; if(!cCompat(d,n)) return 's'; return cBundled(d,n)?'P':'I'; };
    o.push(pad(g,7)+pad('Po'+g+'('+(lagUpPorts(d,g).length&&!d.ports[LAG+g].shut?'SU':'SD')+')',16)+pad(pr,12)+ps.map(n=>pad(cShort(d,n)+'('+fl(n)+')',16)).join('').trimEnd()); }
}

/* ---------- MAC-tabell, grannar och ARP – gemensamt ---------- */
function macOf(seed){ let h=2166136261; for(const c of String(seed)) h=Math.imul(h^c.charCodeAt(0),16777619)>>>0; return ['3c5282','a4bb6d','00156d','b827eb','7c5758'][h%5]+(h&0xFFFFFF).toString(16).padStart(6,'0'); }
const macC = m => m.slice(0,4)+'.'+m.slice(4,8)+'.'+m.slice(8);
const macA = m => m.slice(0,6)+'-'+m.slice(6);
const coreMac = v => '00a742c1'+Number(v).toString(16).padStart(4,'0');
function linkUp(d,n){ return isConn(d,n) && !(d.vendor==='cisco'?d.ports[n].shut:d.ports[n].disabled); }
function macTable(d){ // [{v,mac,n}] – n är porten eller länkgruppen adressen lärts på
  const e=eff(d), R=[], seen=new Set();
  for(const n of plist(d)){ const p=e.ports[n]; if(!linkUp(d,n) || p.susp) continue; const at=p.lag?LAG+p.lag:n;
    const up = e.fixed && n>=UPLINK; const vl=(p.untagged!=null?[p.untagged]:[]).concat(p.tagged);
    for(const v of vl){ const mac = up ? coreMac(v) : macOf((e.fixed?'h':d.hw.model)+n+(p.trunk?'/'+v:'')); if(seen.has(v+mac)) continue; seen.add(v+mac); R.push({v,mac,n:at}); } }
  return R.sort((a,b)=>a.v-b.v||a.n-b.n);
}
function neighborsOf(d){ // grannswitchar: {n,name,model,port,ip}
  const c=d.vendor==='cisco', R=[];
  if(!isChassis(d)) [[25,1],[26,5]].forEach(([n,p])=>R.push({n,name:c?'CORE-01':'CORE-02',model:c?'C9407R':'Aruba J9850A Switch 5406Rzl2',cap:c?'R S I':'B, R',port:c?'Ten 2/0/'+p:'B'+p,ip:'192.168.99.1',mac:'00a742c10001'}));
  else [201,202,203,204].forEach((n,i)=>{ if(d.ports[n]) R.push({n,name:'SW-ACCESS-0'+(i+1),model:c?'C9200L-24':'Aruba JL253A 2930F-24G-4SFPP',cap:c?'S I':'B',port:c?'Gig 1/1/1':'25',ip:'192.168.99.'+(21+i),mac:macOf('acc'+i)}); });
  return R.filter(x=>linkUp(d,x.n));
}
function arpTable(d){ const e=eff(d), R=[]; const add=(ip,v,own)=>{ if(!R.some(x=>x.ip===ip)) R.push({ip,v,own,mac:own?'6c13d5a2'+(0x2000+v).toString(16):ip.endsWith('.1')?coreMac(v):macOf(ip)}); };
  for(const m of e.mgmt){ if(!m.lineUp) continue; add(m.ip,m.vlan,true); for(const ip of [e.gw,...Object.keys(d.flags.pinged||{})]) if(ip && sameNet(ip,m.ip,m.mask) && reach(d,ip) && ip!==m.ip) add(ip,m.vlan,false); }
  return R; }

/* ---------- Cisco: fler show-kommandon ---------- */
function cShowMac(d,o,flt){ d.flags.shows.mac=true; const T=macTable(d).filter(flt||(()=>true));
  o.push('          Mac Address Table','-------------------------------------------','','Vlan    Mac Address       Type        Ports','----    -----------       --------    -----');
  T.forEach(x=>o.push(pad(String(x.v).padStart(4),8)+pad(macC(x.mac),18)+pad(d.vendor==='cisco'&&x.n<LAG&&d.ports[x.n].psec&&d.ports[x.n].psec.on?'STATIC':'DYNAMIC',12)+cShort(d,x.n)));
  o.push('Total Mac Addresses for this criterion: '+T.length); }
function cShowCdp(d,o,det){ d.flags.shows.nei=true; if(d.cdpOff){ o.push('% CDP is not enabled'); return; } const L=neighborsOf(d);
  if(det){ L.forEach(x=>o.push('-------------------------','Device ID: '+x.name,'Entry address(es):','  IP address: '+x.ip,'Platform: cisco '+x.model+',  Capabilities: '+x.cap.replace('R','Router').replace('S','Switch').replace(/I$/,'IGMP'),'Interface: '+cName(d,x.n)+',  Port ID (outgoing port): '+x.port.replace('Ten ','TenGigabitEthernet').replace('Gig ','GigabitEthernet'),'Holdtime : 148 sec','')); o.push('Total cdp entries displayed : '+L.length); return; }
  o.push('Capability Codes: R - Router, T - Trans Bridge, B - Source Route Bridge','                  S - Switch, H - Host, I - IGMP, r - Repeater, P - Phone','','Device ID        Local Intrfce     Holdtme    Capability  Platform  Port ID');
  L.forEach(x=>o.push(pad(x.name,17)+pad(cShort(d,x.n).replace(/^(Gi|Te)/,(m)=>m==='Gi'?'Gig ':'Ten '),18)+pad('148',11)+pad(x.cap,12)+pad(x.model,10)+x.port)); o.push('','Total cdp entries displayed : '+L.length); }
function cShowLldp(d,o,det){ d.flags.shows.nei=true; if(!d.lldp){ o.push('% LLDP is not enabled'); return; } const L=neighborsOf(d);
  if(det){ L.forEach(x=>o.push('------------------------------------------------','Local Intf: '+cShort(d,x.n),'Chassis id: '+macC(x.mac),'Port id: '+x.port.replace('Ten ','Te').replace('Gig ','Gi'),'System Name: '+x.name,'','System Capabilities: B,R','Management Addresses:','    IP: '+x.ip,'')); }
  else { o.push('Capability codes:','    (R) Router, (B) Bridge, (T) Telephone, (C) DOCSIS Cable Device','    (W) WLAN Access Point, (P) Repeater, (S) Station, (O) Other','','Device ID           Local Intf     Hold-time  Capability      Port ID');
    L.forEach(x=>o.push(pad(x.name,20)+pad(cShort(d,x.n),15)+pad('120',11)+pad('B,R',16)+x.port.replace('Ten ','Te').replace('Gig ','Gi'))); }
  o.push('','Total entries displayed: '+L.length); }
function cShowArp(d,o){ d.flags.shows.arp=true; o.push('Protocol  Address          Age (min)  Hardware Addr   Type   Interface'); arpTable(d).forEach(x=>o.push('Internet  '+pad(x.ip,17)+pad(x.own?'        -':'        3',11)+pad(macC(x.mac),16)+'ARPA   Vlan'+x.v)); }
function cShowLog(d,o){ d.flags.shows.log=true; const L=d.flags.log||[]; o.push('Syslog logging: enabled (0 messages dropped, 0 messages rate-limited, 0 flushes, 0 overruns)','','    Console logging: level debugging, '+L.length+' messages logged','    Buffer logging:  level debugging, '+L.length+' messages logged');
  (d.logHosts||[]).forEach(ip=>o.push('        Logging to '+ip+'  (udp port 514, link up)')); o.push('','Log Buffer (102400 bytes):','',...L); }
function cShowPsec(d,o,rest){ d.flags.shows.psec=true;
  if(rest){ const n=cParseOne(d,rest.replace(/^int\w*\s+/i,'')); if(n==null){ o.push("% Invalid input detected at '^' marker."); return; } const x=d.ports[n].psec||{}; const cur=x.on&&linkUp(d,n)?1:0;
    o.push('Port Security              : '+(x.on?'Enabled':'Disabled'),'Port Status                : '+(x.on?(linkUp(d,n)?'Secure-up':'Secure-down'):'Secure-down'),'Violation Mode             : '+(x.viol||'shutdown').replace(/^./,c=>c.toUpperCase()),'Maximum MAC Addresses      : '+(x.max||1),'Total MAC Addresses        : '+cur,'Sticky MAC Addresses       : '+(x.sticky?cur:0),'Security Violation Count   : 0'); return; }
  o.push('Secure Port  MaxSecureAddr  CurrentAddr  SecurityViolation  Security Action','                (Count)       (Count)          (Count)','---------------------------------------------------------------------------');
  plist(d).forEach(n=>{ const x=d.ports[n].psec; if(x&&x.on) o.push(pad(cShort(d,n).padStart(11),16)+pad(x.max||1,15)+pad(linkUp(d,n)?1:0,18)+pad(0,14)+(x.viol||'shutdown').replace(/^./,c=>c.toUpperCase())); });
  o.push('---------------------------------------------------------------------------'); }
function cPsec(d,o,f){ for(const n of d.ctx.ports){ const p=d.ports[n]; const x=Object.assign({},p.psec); f(x); for(const k in x) if(!x[k]) delete x[k]; if(Object.keys(x).length) p.psec=x; else delete p.psec; } }

C.priv.push(
  D('show mac address-table','Vilken MAC-adress finns på vilken port',(d,a,o)=>cShowMac(d,o)),
  D('show mac address-table dynamic','Inlärda MAC-adresser',(d,a,o)=>cShowMac(d,o)),
  D('show mac address-table vlan <vlan>','MAC-adresser i ett VLAN',(d,a,o)=>cShowMac(d,o,x=>x.v===+a[0])),
  D('show mac address-table interface <rest>','MAC-adresser på en port',(d,a,o,l,r)=>{ const n=cParseOne(d,r); if(n==null){ o.push("% Invalid input detected at '^' marker."); return; } cShowMac(d,o,x=>x.n===n); }),
  D('show cdp neighbors','Vilken Cisco-utrustning sitter i andra änden',(d,a,o)=>cShowCdp(d,o)),
  D('show cdp neighbors detail','Grannar med IP-adress',(d,a,o)=>cShowCdp(d,o,true)),
  D('show lldp neighbors','Grannar via LLDP (alla tillverkare)',(d,a,o)=>cShowLldp(d,o)),
  D('show lldp neighbors detail','Grannar med IP-adress',(d,a,o)=>cShowLldp(d,o,true)),
  D('show arp','IP-adress till MAC-adress',(d,a,o)=>cShowArp(d,o)),
  D('show ip arp','IP-adress till MAC-adress',(d,a,o)=>cShowArp(d,o)),
  D('show logging','Loggen',(d,a,o)=>cShowLog(d,o)),
  D('clear logging','Töm loggen',(d,a,o)=>{ d.pending={prompt:'Clear logging buffer [confirm]',fn:i=>{ if(!/^n/i.test(i.trim())) d.flags.log=[]; }}; }),
  D('show etherchannel summary','Länkaggregering',(d,a,o)=>cShowEther(d,o)),
  D('show interfaces description','Beskrivningar',(d,a,o)=>{ d.flags.shows.status=true; o.push('Interface                      Status         Protocol Description'); for(const n of plist(d).concat(lagIds(d).map(g=>LAG+g))){ const p=d.ports[n], u=linkUp(d,n); o.push(pad(cShort(d,n),31)+pad(p.shut?'admin down':u?'up':'down',15)+pad(u?'up':'down',9)+p.desc); } }),
  D('show interfaces counters errors','Felräknare per port',(d,a,o)=>{ d.flags.shows.err=true; o.push('','Port        Align-Err     FCS-Err    Xmit-Err     Rcv-Err  UnderSize  OutDiscards'); for(const n of plist(d)) o.push(pad(cShort(d,n),12)+[9,11,11,11,10,12].map(w=>'0'.padStart(w)).join(' ')); }),
  D('show port-security','Portsäkerhet',(d,a,o)=>cShowPsec(d,o)),
  D('show port-security interface <rest>','Portsäkerhet på en port',(d,a,o,l,r)=>cShowPsec(d,o,r)),
  D('show ip dhcp snooping','DHCP-skydd',(d,a,o)=>{ d.flags.shows.snoop=true; o.push('Switch DHCP snooping is '+(d.snoop?'enabled':'disabled'),'DHCP snooping is configured on following VLANs:',d.snoopVlans?compress(d.snoopVlans):'none','','Interface                  Trusted    Allow option    Rate limit (pps)','-----------------------    -------    ------------    ----------------'); plist(d).concat(lagIds(d).map(g=>LAG+g)).filter(n=>d.ports[n].dhcpTrust).forEach(n=>o.push(pad(cName(d,n),27)+pad('yes',11)+pad('yes',16)+'unlimited')); }),
  D('show vtp status','VTP',(d,a,o)=>o.push('VTP Version capable             : 1 to 3','VTP version running             : 1','VTP Domain Name                 :','VTP Pruning Mode                : Disabled','','Feature VLAN:','--------------','VTP Operating Mode                : '+(d.vtp||'server').replace(/^./,c=>c.toUpperCase()),'Number of existing VLANs          : '+(Object.keys(d.vlans).length+4),'Configuration Revision            : '+(d.vtp==='transparent'?0:Object.keys(d.vlans).length-1))),
);
C.config.push(
  D('no interface <rest>','Ta bort Port-channel',(d,a,o,l,r)=>{ const g=poNum(r); if(!g || !d.ports[LAG+g]){ o.push("% Invalid input detected at '^' marker."); return; } lagPorts(d,g).forEach(n=>delete d.ports[n].ch); delete d.ports[LAG+g]; }),
  D('lldp run','Slå på LLDP (grannar från alla tillverkare)',d=>{ d.lldp=true; }), D('no lldp run','',d=>{ delete d.lldp; }),
  D('cdp run','Slå på CDP',d=>{ delete d.cdpOff; }), D('no cdp run','Stäng av CDP',d=>{ d.cdpOff=true; }),
  D('logging host <ip>','Skicka loggen till en syslog-server',(d,a)=>{ d.logHosts=[...new Set([...(d.logHosts||[]),a[0]])]; }),
  D('no logging host <ip>','',(d,a)=>{ d.logHosts=(d.logHosts||[]).filter(x=>x!==a[0]); if(!d.logHosts.length) delete d.logHosts; }),
  D('logging buffered <rest?>','Loggbuffert',()=>{}),
  D('vtp mode <word>','VTP-läge: server, client, transparent eller off',(d,a,o)=>{ const m=['server','client','transparent','off'].filter(x=>x.startsWith(a[0].toLowerCase())); if(m.length!==1){ o.push("% Invalid input detected at '^' marker."); return; } if(m[0]==='server') delete d.vtp; else d.vtp=m[0]; o.push('Setting device to VTP '+m[0].replace(/^./,c=>c.toUpperCase())+' mode for VLANS.'); }),
  D('ip dhcp snooping','Skydd mot falska DHCP-servrar',d=>{ d.snoop=true; }), D('no ip dhcp snooping','',d=>{ delete d.snoop; }),
  D('ip dhcp snooping vlan <vlist>','VLAN som skyddas',(d,a,o)=>{ const L=parseNumList(a[0],1,4094); if(!L){ o.push('%Invalid VLAN list'); return; } d.snoopVlans=uniqSort((d.snoopVlans||[]).concat(L)); }),
  D('no ip dhcp snooping vlan <vlist>','',(d,a)=>{ const L=parseNumList(a[0],1,4094)||[]; d.snoopVlans=(d.snoopVlans||[]).filter(v=>!L.includes(v)); if(!d.snoopVlans.length) delete d.snoopVlans; }),
);
C.if.push(
  D('channel-group <num> mode <word>','Slå ihop portar till en länk (active = LACP)',(d,a,o)=>cChannel(d,+a[0],a[1],o)),
  D('no channel-group','Ta porten ur länkgruppen',d=>{ cPorts(d).forEach(p=>delete p.ch); }),
  D('switchport voice vlan <vlan>','VLAN för IP-telefoner',(d,a,o)=>{ cEnsureVlan(d,+a[0]); cPorts(d).forEach(p=>p.voice=+a[0]); }),
  D('no switchport voice vlan','',d=>{ cPorts(d).forEach(p=>delete p.voice); }),
  D('switchport port-security','Slå på portsäkerhet',(d,a,o)=>{ const bad=d.ctx.ports.filter(n=>d.ports[n].mode!=='access'); if(bad.length){ bad.forEach(n=>o.push('Command rejected: '+cName(d,n)+' is a '+(d.ports[n].mode==='trunk'?'trunk':'dynamic')+' port.')); return; } cPsec(d,o,x=>{ x.on=true; }); }),
  D('no switchport port-security','',(d,a,o)=>cPsec(d,o,x=>{ x.on=false; })),
  D('switchport port-security maximum <num>','Högsta antal MAC-adresser',(d,a,o)=>{ const v=+a[0]; if(v<1||v>3072){ o.push("% Invalid input detected at '^' marker."); return; } cPsec(d,o,x=>{ x.max=v===1?0:v; }); }),
  D('switchport port-security violation <word>','Vid överträdelse: protect, restrict eller shutdown',(d,a,o)=>{ const m=['protect','restrict','shutdown'].filter(x=>x.startsWith(a[0].toLowerCase())); if(m.length!==1){ o.push("% Invalid input detected at '^' marker."); return; } cPsec(d,o,x=>{ x.viol=m[0]==='shutdown'?'':m[0]; }); }),
  D('switchport port-security mac-address sticky','Kom ihåg inlärda MAC-adresser i konfigurationen',(d,a,o)=>cPsec(d,o,x=>{ x.sticky=true; })),
  D('no switchport port-security mac-address sticky','',(d,a,o)=>cPsec(d,o,x=>{ x.sticky=false; })),
  D('storm-control broadcast level <word>','Begränsa broadcast (procent)',(d,a,o)=>{ if(!/^\d+(\.\d+)?$/.test(a[0])||+a[0]>100){ o.push("% Invalid input detected at '^' marker."); return; } cPorts(d).forEach(p=>p.storm=(+a[0]).toFixed(2)); }),
  D('no storm-control broadcast level','',d=>{ cPorts(d).forEach(p=>delete p.storm); }),
  D('ip dhcp snooping trust','Lita på DHCP-svar från porten (upplänken)',d=>{ cPorts(d).forEach(p=>p.dhcpTrust=true); }),
  D('no ip dhcp snooping trust','',d=>{ cPorts(d).forEach(p=>delete p.dhcpTrust); }),
);

function ciscoDefsFor(d){ return C[d.mode]; }

/* ======================= ARUBA AOS-S (2930F) ======================= */
function arubaPortDefault(){ return {name:'',disabled:false,edge:false,bpdu:false}; }
function arubaFactory(model){
  model=model||'a2930'; const hw={model, slots:Object.assign({},HW[model].def||{})};
  const d={vendor:'aruba',hw,hostname:model==='a2930'?'Aruba-2930F-24G-4SFPP':'Aruba-5406Rzl2',vlans:{1:{name:'DEFAULT_VLAN',untagged:[],tagged:[],ip:'dhcp',mask:''}},ports:{},ipRouting:false,routes:[],
    mgrUser:'',mgrPass:'',operUser:'',operPass:'',telnet:true,ssh:true,sshKey:true,web:true,banner:'',gw:'',stp:false,sntp:[],sntpUnicast:false,timesync:'',tz:0,dst:'',idle:0,
    mode:'mgr',ctx:null,pending:null,startup:null,flags:{shows:{}}};
  hwReconcile(d); return d;
}
function arubaEff(dev){
  const e={vendor:'aruba',hostname:dev.hostname,hostnameSet:!/^Aruba-(2930F-24G-4SFPP|5406Rzl2)$/.test(dev.hostname),vlans:{},ports:{},mgmt:[],gw:dev.gw,fixed:!isChassis(dev),conn:plist(dev).filter(n=>isConn(dev,n)),hw:dev.hw,ipRouting:!!dev.ipRouting};
  for(const id in dev.vlans) e.vlans[id]=dev.vlans[id].name;
  e.lag=lagEff(dev);
  for(const n of plist(dev).concat(lagIds(dev).map(g=>LAG+g))){ let untagged=null; const tagged=[]; const g=aTrkOf(dev,n), k=g!=null?LAG+g:n;
    for(const id in dev.vlans){ const V=dev.vlans[id]; if(V.untagged.includes(k)) untagged=+id; if(V.tagged.includes(k)) tagged.push(+id); }
    const p=dev.ports[n]; e.ports[n]={untagged,tagged:tagged.sort((a,b)=>a-b),trunk:tagged.length>0,disabled:p.disabled,edge:p.edge,bpdu:p.bpdu,desc:p.name,access:true,lag:g||0}; }
  for(const id in dev.vlans){ const V=dev.vlans[id]; if(V.ip && V.ip!=='dhcp') e.mgmt.push({vlan:+id,ip:V.ip,mask:V.mask,adminUp:true}); }
  e.mgmt.forEach(m=>m.lineUp=vlanLineUp(e,m.vlan));
  e.admin = dev.mgrUser==='admin' && !!dev.mgrPass;
  e.banner=dev.banner; e.tz = dev.tz===60; e.ntp=dev.sntp.map(s=>s.ip).concat(dev.ntpSrv||[]); e.ntpOk = (dev.sntp.length>0 && dev.timesync==='sntp') || (!!(dev.ntpSrv||[]).length && !!dev.ntpOn && dev.timesync==='ntp');
  e.sshOnly = dev.ssh && !dev.telnet && !!dev.mgrPass && dev.sshKey;
  e.saved = dev.startup!==null && dev.startup===snapshot(dev);
  e.idle = dev.idle>0;
  return e;
}
function aPrompt(d){ const h=d.hostname;
  switch(d.mode){ case 'config': return h+'(config)#'; case 'vlan': return h+'(vlan-'+d.ctx.vlan+')#'; case 'eth': return h+'(eth-'+d.ctx.label+')#'; } return h+'#'; }
function aMember(d,n){ return Object.values(d.vlans).some(V=>V.untagged.includes(n)||V.tagged.includes(n)); }
function aFix(d,n){ if(aTrkOf(d,n)==null && !aMember(d,n)){ d.vlans[1].untagged.push(n); d.vlans[1].untagged.sort((a,b)=>a-b); } }
function aUntag(d,v,ports){ for(const n of ports){ for(const id in d.vlans){ if(+id!==v) d.vlans[id].untagged=d.vlans[id].untagged.filter(x=>x!==n); }
  const V=d.vlans[v]; V.tagged=V.tagged.filter(x=>x!==n); if(!V.untagged.includes(n)) V.untagged.push(n); V.untagged.sort((a,b)=>a-b); } }
function aTag(d,v,ports){ const V=d.vlans[v]; for(const n of ports){ V.untagged=V.untagged.filter(x=>x!==n); if(!V.tagged.includes(n)) V.tagged.push(n); } V.tagged.sort((a,b)=>a-b); }
function aNoUntag(d,v,ports){ const V=d.vlans[v]; for(const n of ports){ if(!V.untagged.includes(n)) continue; V.untagged=V.untagged.filter(x=>x!==n); if(v!==1) aFix(d,n); } }
function aNoTag(d,v,ports){ const V=d.vlans[v]; for(const n of ports){ V.tagged=V.tagged.filter(x=>x!==n); aFix(d,n); } }
function aEnsure(d,v){ if(!d.vlans[v]) d.vlans[v]={name:'VLAN'+v,untagged:[],tagged:[],ip:'',mask:''}; return d.vlans[v]; }
function aPorts(d,s,o){ const parts=String(s).split(','), trk=[], phys=[]; // Trk1 kan blandas med vanliga portar: 1-4,trk1
  for(const x of parts){ const m=x.trim().match(/^trk(\d+)(?:-(?:trk)?(\d+))?$/i); if(!m){ phys.push(x); continue; }
    for(let g=+m[1];g<=+(m[2]||m[1]);g++){ if(!d.ports[LAG+g]){ o.push('Module not present for port or invalid port: '+x); return null; } trk.push(LAG+g); } }
  if(!phys.length) return uniqSort(trk);
  const L=aPhysPorts(d,phys.join(','),o); return L && uniqSort(L.concat(trk)); }
function aPhysPorts(d,s,o){ let L=null;
  if(!isChassis(d)) L=parseNumList(s,1,NPORTS);
  else { const t=portTable(d); L=[]; for(const part of String(s).split(',')){ const m=part.trim().toUpperCase().match(/^([A-H])(\d+)(?:-([A-H])?(\d+))?$/); if(!m || (m[3]&&m[3]!==m[1])){ L=null; break; }
      const a=+m[2], b=m[4]?+m[4]:a; if(b<a){ L=null; break; } for(let i=a;i<=b;i++){ const n=t.byShort[(m[1]+i).toLowerCase()]; if(n==null){ L=null; break; } L.push(n); } if(!L) break; }
    if(L) L=uniqSort(L); }
  if(!L) o.push('Module not present for port or invalid port: '+s); return L; }
function aIp(rest){ rest=rest.trim(); if(/^dhcp-bootp$/i.test(rest)) return {ip:'dhcp',mask:''};
  let m=rest.match(/^(\S+)\/(\d+)$/); if(m && ipOk(m[1]) && +m[2]>=1 && +m[2]<=32) return {ip:m[1],mask:len2mask(+m[2])};
  m=rest.match(/^(\S+)\s+(\S+)$/); if(m && ipOk(m[1]) && maskOk(m[2])) return {ip:m[1],mask:m[2]}; return null; }
function aSetIp(d,v,rest,o){ const r=aIp(rest); if(!r){ o.push('Invalid input: '+rest); return; }
  if(r.ip!=='dhcp') for(const id in d.vlans){ const V=d.vlans[id]; if(+id!==v && V.ip && V.ip!=='dhcp' && sameNet(V.ip,r.ip,r.mask)){ o.push('The IP address (or subnet) '+r.ip+' already exists.'); return; } }
  const V=d.vlans[v]; V.ip=r.ip; V.mask=r.mask; }
function aNoVlan(d,v,o){ if(v===1){ o.push('The default VLAN cannot be deleted.'); return; } const V=d.vlans[v]; if(!V){ o.push('VLAN '+v+' not found.'); return; }
  delete d.vlans[v]; V.untagged.concat(V.tagged).forEach(n=>aFix(d,n)); }
function aBanner(d,rest,o){ rest=rest.trim(); if(!rest){ o.push('Incomplete input: banner motd'); return; }
  if(rest[0]==='"'){ d.banner=unq(rest); return; }
  const delim=rest[0], body=rest.slice(1), end=body.indexOf(delim);
  if(end>=0){ d.banner=body.slice(0,end).trim(); return; }
  o.push('Enter TEXT message.  End with the character\''+delim+'\''); const lines=[body];
  const cont=(inp)=>{ const i=inp.indexOf(delim); if(i>=0){ lines.push(inp.slice(0,i)); d.banner=lines.join('\n').trim(); } else { lines.push(inp); d.pending={prompt:'',fn:cont}; } };
  d.pending={prompt:'',fn:cont}; }
function aSave(d){ d.startup=snapshot(d); }
function aLoadStartup(d){ const f=arubaFactory(d.hw.model); if(d.startup) Object.assign(f,JSON.parse(d.startup));
  const keep={startup:d.startup,flags:d.flags,hw:d.hw}; for(const k of Object.keys(d)) delete d[k]; Object.assign(d,f,keep); hwReconcile(d); d.mode='mgr'; d.ctx=null; d.pending=null; }
function aReload(d,o){
  const go=()=>{ d.pending={prompt:'This command will reboot the device. Any unsaved configuration will be lost.\nContinue [y/n]? ',fn:(inp,out)=>{ if(!/^y/i.test(inp.trim())) return; aLoadStartup(d);
    out.push('','Rebooting the system...','','ROM information:','  Build directory: /ws/swbuildm/rel_tacoma_qaoff/code/build/lvm','  Build date:      Jan 12 2024','','Booting Primary Software Image...','','Press any key to continue'); }}; };
  if(d.startup!==snapshot(d)) d.pending={prompt:'Do you want to save current configuration [y/n/^C]? ',fn:(inp,out)=>{ if(/^y/i.test(inp.trim())) aSave(d); go(); }};
  else go(); }
function aShowVlans(d,o){
  o.push('',' Status and Counters - VLAN Information','','  Maximum VLANs to support : 256','  Primary VLAN : DEFAULT_VLAN','  Management VLAN :','',
    '  VLAN ID Name                             | Status     Voice Jumbo','  ------- -------------------------------- + ---------- ----- -----');
  for(const id of Object.keys(d.vlans).map(Number).sort((a,b)=>a-b)) o.push('  '+pad(id,8)+pad(d.vlans[id].name,33)+'| '+pad('Port-based',11)+pad(d.vlans[id].voice?'Yes':'No',6)+'No');
}
function aPortUp(d,n){ return n>LAG ? isConn(d,n) : !d.ports[n].disabled && isConn(d,n); }
function aShowVlan(d,v,o){ const V=d.vlans[v]; if(!V){ o.push('VLAN '+v+' not found.'); return; }
  o.push('',' Status and Counters - VLAN Information - VLAN '+v,'','  VLAN ID : '+v,'  Name : '+V.name,'  Status : Port-based','  Voice : '+(V.voice?'Yes':'No'),'  Jumbo : No','',
    '  Port Information Mode     Unknown VLAN Status','  ---------------- -------- ------------ ----------');
  const rows=V.untagged.map(n=>[n,'Untagged']).concat(V.tagged.map(n=>[n,'Tagged'])).sort((a,b)=>a[0]-b[0]);
  rows.forEach(([n,m])=>o.push('  '+pad(portInfo(d,n).short,17)+pad(m,9)+pad('Learn',13)+(aPortUp(d,n)?'Up':'Down'))); }
function aShowVlanPorts(d,s,o,detail){ let L=aPorts(d,s,o); if(!L) return; L=uniqSort(L.map(n=>aTrkOf(d,n)!=null?LAG+aTrkOf(d,n):n));
  o.push('',' Status and Counters - VLAN Information - for ports '+s,'',
    '  VLAN ID Name                 | Status     Voice Jumbo'+(detail?' Mode':''),'  ------- -------------------- + ---------- ----- -----'+(detail?' --------':''));
  for(const id of Object.keys(d.vlans).map(Number).sort((a,b)=>a-b)){ const V=d.vlans[id];
    const u=L.some(n=>V.untagged.includes(n)), t=L.some(n=>V.tagged.includes(n)); if(!u&&!t) continue;
    o.push('  '+pad(id,8)+pad(V.name,21)+'| '+pad('Port-based',11)+pad('No',6)+pad('No',6)+(detail?(u?'Untagged':'Tagged'):'')); } }
function aShowIfBrief(d,o){
  o.push('',' Status and Counters - Port Status','','                          | Intrusion                           Flow  Bcast','  Port         Type       | Alert     Enabled Status Mode       Ctrl  Limit','  ------------ ---------- + --------- ------- ------ ---------- ----- ------');
  for(const n of plist(d)){ const p=d.ports[n]; const up=aPortUp(d,n);
    o.push('  '+pad(portInfo(d,n).short+(aTrkOf(d,n)!=null?'-Trk'+aTrkOf(d,n):''),13)+pad(portInfo(d,n).media,11)+'| '+pad('No',10)+pad(p.disabled?'No':'Yes',8)+pad(up?'Up':'Down',7)+pad(up?'1000FDx':'1000FDx',11)+pad('off',6)+'0'); } }
function aShowIp(d,o){
  o.push('',' Internet (IP) Service','','  IP Routing : '+(d.ipRouting?'Enabled':'Disabled'),'','  Default Gateway : '+d.gw,'  Default TTL     : 64','  Arp Age         : 20','  Domain Suffix   :','  DNS server      :','',
    '                     |                                            Proxy ARP','  VLAN               | IP Config  IP Address      Subnet Mask     Std Local','  ------------------ + ---------- --------------- --------------- -----------');
  for(const id of Object.keys(d.vlans).map(Number).sort((a,b)=>a-b)){ const V=d.vlans[id];
    o.push('  '+pad(V.name,19)+'| '+pad(V.ip==='dhcp'?'DHCP/Bootp':V.ip?'Manual':'Disabled',11)+pad(V.ip==='dhcp'?'':V.ip,16)+pad(V.ip==='dhcp'?'':V.mask,16)+(V.ip&&V.ip!=='dhcp'?'No  No':'')); } }
function arubaRun(d,clean){
  const L=[];
  const core=isChassis(d);
  if(!clean) L.push('Running configuration:','','; '+(core?'J9850A':'JL253A')+' Configuration Editor; Created on release #'+(core?'KB':'WC')+'.16.11.0012','; Ver #14:41.44.00.04.19.02.13.98.82.34.61.18.28.f3.84.9c.63.ff.37.27:05');
  L.push('hostname "'+d.hostname+'"'); if(!clean && !core) L.push('module 1 type jl253a');
  for(const g in (d.trk||{})) L.push('trunk '+fmtList(d,d.trk[g].ports)+' trk'+g+' '+d.trk[g].type);
  (d.logHosts||[]).forEach(ip=>L.push('logging '+ip));
  if(d.idle) L.push('console idle-timeout '+d.idle);
  if(d.banner) L.push('banner motd "'+d.banner.replace(/\n/g,' ')+'"');
  if(d.dst) L.push('time daylight-time-rule '+d.dst); if(d.tz) L.push('time timezone '+d.tz);
  if(d.sntpUnicast) L.push('sntp unicast'); d.sntp.forEach(s=>L.push('sntp server priority '+s.p+' '+s.ip)); if(d.timesync) L.push('timesync '+d.timesync); if(d.ntpUni) L.push('ntp unicast'); (d.ntpSrv||[]).forEach(ip=>L.push('ntp server '+ip+' iburst')); if(d.ntpOn) L.push('ntp enable');
  if(!d.telnet) L.push('no telnet-server'); if(!d.ssh) L.push('no ip ssh'); if(!d.web) L.push('no web-management');
  if(d.gw) L.push('ip default-gateway '+d.gw);
  (d.routes||[]).forEach(r=>L.push('ip route '+r.net+' '+r.mask+' '+r.gw));
  if(d.ipRouting) L.push('ip routing');
  for(const n of plist(d).concat(lagIds(d).map(g=>LAG+g))){ const p=d.ports[n]; if(!p.name && !p.disabled) continue; L.push('interface '+portInfo(d,n).short); if(p.name) L.push('   name "'+p.name+'"'); if(p.disabled) L.push('   disable'); L.push('   exit'); }
  if(!clean) L.push('snmp-server community "public" unrestricted');
  for(const id of Object.keys(d.vlans).map(Number).sort((a,b)=>a-b)){ const V=d.vlans[id];
    L.push('vlan '+id,'   name "'+V.name+'"');
    if(V.untagged.length) L.push('   untagged '+fmtList(d,V.untagged));
    if(V.tagged.length) L.push('   tagged '+fmtList(d,V.tagged));
    if(id===1){ const not=plist(d).filter(n=>aTrkOf(d,n)==null).concat(lagIds(d).map(g=>LAG+g)).filter(n=>!V.untagged.includes(n)&&!V.tagged.includes(n)); if(not.length) L.push('   no untagged '+fmtList(d,not)); }
    if(V.voice) L.push('   voice');
    L.push(V.ip==='dhcp'?'   ip address dhcp-bootp':V.ip?'   ip address '+V.ip+' '+V.mask:'   no ip address','   exit'); }
  if(d.stp) L.push('spanning-tree');
  for(const n of plist(d)) if(d.ports[n].psec){ const x=d.ports[n].psec; L.push('port-security '+portInfo(d,n).short+' learn-mode '+x.learn+(x.max?' address-limit '+x.max:'')+(x.action?' action '+x.action:'')); }
  const lp=plist(d).filter(n=>d.ports[n].loop); if(lp.length) L.push('loop-protect '+fmtList(d,lp));
  const dt=plist(d).concat(lagIds(d).map(g=>LAG+g)).filter(n=>d.ports[n].dhcpTrust); if(d.snoop) L.push('dhcp-snooping'); if(d.snoopVlans) L.push('dhcp-snooping vlan '+compress(d.snoopVlans).replace(/,/g,' ')); if(dt.length) L.push('dhcp-snooping trust '+fmtList(d,dt));
  if(d.lldpOff) L.push('no lldp run');
  const edge=plist(d).filter(n=>d.ports[n].edge), bp=plist(d).filter(n=>d.ports[n].bpdu);
  if(edge.length) L.push('spanning-tree '+fmtList(d,edge)+' admin-edge-port'); if(bp.length) L.push('spanning-tree '+fmtList(d,bp)+' bpdu-protection');
  if(d.mgrPass) L.push(clean?'; password manager user-name '+(d.mgrUser||'manager')+' plaintext <lösenord>   (lösenord sparas inte i klartext)':'password manager');
  if(d.operPass && !clean) L.push('password operator');
  return L;
}
function aCfgFlag(d){ d.flags.config=true; }
function aPassPrompt(d,who){ d.pending={prompt:'New password for '+(who==='manager'?'Manager':'Operator')+': ',secret:true,fn:(p1,o1)=>{
  d.pending={prompt:'Please retype new password for '+(who==='manager'?'Manager':'Operator')+': ',secret:true,fn:(p2,o2)=>{ if(p1!==p2){ o2.push('Passwords do not match.'); return; }
    if(who==='manager'){ d.mgrPass=p1; if(!d.mgrUser) d.mgrUser='manager'; } else { d.operPass=p1; if(!d.operUser) d.operUser='operator'; } }}; }}; }

const A={};
A.mgr=[
  D('configure','Gå till konfigurationsläge',(d,a,o)=>{ d.mode='config'; d.ctx=null; aCfgFlag(d); }),
  D('configure terminal','Gå till konfigurationsläge',(d,a,o)=>{ d.mode='config'; d.ctx=null; aCfgFlag(d); }),
  D('enable','(redan i manager-läge)',()=>{}),
  D('show running-config','Aktuell konfiguration',(d,a,o)=>{ d.flags.shows.run=true; o.push(...arubaRun(d)); }),
  D('show config','Sparad konfiguration (startup)',(d,a,o)=>{ if(!d.startup){ o.push('Startup configuration: (tom – fabriksinställning)'); return; } const t=arubaFactory(d.hw.model); Object.assign(t,JSON.parse(d.startup)); t.hw=d.hw; hwReconcile(t); const L=arubaRun(t); L[0]='Startup configuration:'; o.push(...L); }),
  D('show vlans','VLAN-översikt',(d,a,o)=>{ d.flags.shows.vlan=true; aShowVlans(d,o); }),
  D('show vlans <vlan>','Portar i en VLAN',(d,a,o)=>{ d.flags.shows.vlan=true; aShowVlan(d,+a[0],o); }),
  D('show vlans ports <plist>','VLAN per port',(d,a,o)=>{ d.flags.shows.vlan=true; d.flags.shows.trunk=true; aShowVlanPorts(d,a[0],o,false); }),
  D('show vlans ports <plist> detail','VLAN per port med Tagged/Untagged',(d,a,o)=>{ d.flags.shows.vlan=true; d.flags.shows.trunk=true; aShowVlanPorts(d,a[0],o,true); }),
  D('show interfaces brief','Portstatus',(d,a,o)=>{ d.flags.shows.status=true; aShowIfBrief(d,o); }),
  D('show ip','IP-konfiguration',(d,a,o)=>{ d.flags.shows.ip=true; aShowIp(d,o); }),
  D('show ip ssh','SSH-status',(d,a,o)=>{ d.flags.shows.ssh=true; o.push('','  SSH Enabled     : '+(d.ssh?'Yes':'No ')+'                 Secure Copy Enabled : No','  TCP Port Number : 22                  Timeout (sec)       : 120','  Host Key Type   : RSA                 Host Key/Curve Size : 2048','','  Telnet Server   : '+(d.telnet?'Enabled':'Disabled')+'   (från "show telnet")'); }),
  D('show system','Systeminformation',(d,a,o)=>{ o.push('',' Status and Counters - General System Information','','  System Name        : '+d.hostname,'  System Contact     :','  System Location    :','','  MAC Age Time (sec) : 300','','  Time Zone          : '+d.tz,'  Daylight Time Rule : '+(d.dst||'None'),'','  Software revision  : '+(isChassis(d)?'KB':'WC')+'.16.11.0012        Base MAC Addr      : 9c8cd8-3a1b40','  ROM Version        : WC.16.01.0008        Serial Number      : CN0AKZB0FH','','  Up Time            : 2 hours              Memory   - Total   : 339,684,864','  CPU Util (%)       : 2                               Free    : 211,436,248'); }),
  D('show modules','Moduler i chassit',(d,a,o)=>aShowModules(d,o)),
  D('show ip route','Routingtabell',(d,a,o)=>aShowRoute(d,o)),
  D('show version','Version',(d,a,o)=>{ o.push('Image stamp:    /ws/swbuildm/rel_tacoma_qaoff/code/build/lvm(swbuildm_rel_tacoma_qaoff_rel_tacoma)','                Jan 12 2024 10:21:05','                '+(isChassis(d)?'KB':'WC')+'.16.11.0012','                1022','Boot Image:     Primary','','Boot ROM Version:    WC.16.01.0008','Active Boot ROM:     Primary'); }),
  D('show spanning-tree','Spanning tree',(d,a,o)=>{ d.flags.shows.stp=true; o.push('',' Multiple Spanning Trees (MST) Information','','  STP Enabled   : '+(d.stp?'Yes':'No'),'  Force Version : MSTP-operation','','  Admin Edge Ports : '+(fmtList(d,plist(d).filter(n=>d.ports[n].edge))||'-'),'  BPDU Protected   : '+(fmtList(d,plist(d).filter(n=>d.ports[n].bpdu))||'-')); }),
  D('show time','Tid',(d,a,o)=>{ o.push(new Date().toString().slice(0,24)); }),
  D('show sntp','SNTP',(d,a,o)=>{ o.push('',' SNTP Configuration','','  Time Sync Mode: '+(d.timesync==='sntp'?'Sntp':'Disabled'),'  SNTP Mode : '+(d.sntpUnicast?'Unicast':'Disabled'),'  Poll Interval (sec) [720] : 720','','  Priority SNTP Server Address    Protocol Version','  -------- ---------------------- ----------------'); d.sntp.forEach(s=>o.push('  '+pad(s.p,9)+pad(s.ip,23)+'4')); }),
  D('write memory','Spara konfigurationen',d=>aSave(d)),
  D('ping <ip>','Skicka ICMP echo',(d,a,o)=>doPing(d,a[0],o)),
  D('reload','Starta om',(d,a,o)=>aReload(d,o)),
  D('erase startup-config','Radera sparad konfiguration',(d,a,o)=>{ d.pending={prompt:'Configuration will be deleted and device rebooted, continue [y/n]? ',fn:(inp,out)=>{ if(!/^y/i.test(inp.trim())) return; d.startup=null; aLoadStartup(d); out.push('','Rebooting the system...','','Press any key to continue'); }}; }),
  D('exit','Logga ut',()=>{}),
];
const aPL=(d,s,o)=>aPorts(d,s,o);
// En port som ingår i en länkgrupp kan inte läggas i VLAN själv – då gäller TrkN
const aVL=(d,s,o)=>{ const L=aPorts(d,s,o); const t=L && L.find(n=>aTrkOf(d,n)!=null); if(t==null||!L) return L; o.push('Module not present for port or invalid port: '+portInfo(d,t).short,'(Tips: port '+portInfo(d,t).short+' ingår i Trk'+aTrkOf(d,t)+'. Skriv trk'+aTrkOf(d,t)+' i stället.)'); return null; };
A.config=[
  D('hostname <rest>','Switchens namn',(d,a,o,l,r)=>{ const h=unq(r); if(!h||h.length>32){ o.push('Invalid input: '+r); return; } d.hostname=h; }),
  D('vlan <vlan>','Skapa/gå in i VLAN',(d,a)=>{ aEnsure(d,+a[0]); d.mode='vlan'; d.ctx={vlan:+a[0]}; }),
  D('vlan <vlan> name <rest>','Namnge VLAN',(d,a,o,l,r)=>{ const nm=unq(r); if(nm.length>32){ o.push('Name too long'); return; } aEnsure(d,+a[0]).name=nm; }),
  D('vlan <vlan> untagged <plist>','Otaggade (access) portar',(d,a,o)=>{ const L=aVL(d,a[1],o); if(L){ aEnsure(d,+a[0]); aUntag(d,+a[0],L); } }),
  D('vlan <vlan> tagged <plist>','Taggade (trunk) portar',(d,a,o)=>{ const L=aVL(d,a[1],o); if(L){ aEnsure(d,+a[0]); aTag(d,+a[0],L); } }),
  D('vlan <vlan> ip address <rest>','IP-adress på VLAN',(d,a,o,l,r)=>{ aEnsure(d,+a[0]); aSetIp(d,+a[0],r,o); }),
  D('no vlan <vlan>','Ta bort VLAN',(d,a,o)=>aNoVlan(d,+a[0],o)),
  D('no vlan <vlan> untagged <plist>','',(d,a,o)=>{ const L=aVL(d,a[1],o); if(L && d.vlans[+a[0]]) aNoUntag(d,+a[0],L); }),
  D('no vlan <vlan> tagged <plist>','',(d,a,o)=>{ const L=aVL(d,a[1],o); if(L && d.vlans[+a[0]]) aNoTag(d,+a[0],L); }),
  D('no vlan <vlan> ip address','',(d,a)=>{ const V=d.vlans[+a[0]]; if(V){ V.ip=''; V.mask=''; } }),
  D('interface <plist>','Gå in på port(ar)',(d,a,o)=>{ const L=aPL(d,a[0],o); if(L){ d.mode='eth'; d.ctx={ports:L,label:fmtList(d,L)}; } }),
  D('interface <plist> name <rest>','Portnamn',(d,a,o,l,r)=>{ const L=aPL(d,a[0],o); if(L) L.forEach(n=>d.ports[n].name=unq(r)); }),
  D('interface <plist> disable','Stäng av port(ar)',(d,a,o)=>{ const L=aPL(d,a[0],o); if(L) aSetDisabled(d,L,true); }),
  D('interface <plist> enable','Aktivera port(ar)',(d,a,o)=>{ const L=aPL(d,a[0],o); if(L) aSetDisabled(d,L,false); }),
  D('no interface <plist> name','',(d,a,o)=>{ const L=aPL(d,a[0],o); if(L) L.forEach(n=>d.ports[n].name=''); }),
  D('ip routing','Slå på routing mellan VLAN',d=>{ d.ipRouting=true; }),
  D('no ip routing','',d=>{ d.ipRouting=false; }),
  D('ip route <rest>','Statisk route: nät/längd nästa-hopp',(d,a,o,l,r)=>{ const x=parseRoute(r); if(!x){ o.push('Invalid input: '+r); return; } d.routes=(d.routes||[]).filter(y=>!(y.net===x.net&&y.mask===x.mask)); d.routes.push(x); }),
  D('no ip route <rest>','',(d,a,o,l,r)=>{ const x=parseRoute(r); if(x) d.routes=(d.routes||[]).filter(y=>!(y.net===x.net&&y.mask===x.mask)); }),
  D('ip default-gateway <ip>','Standardgateway',(d,a,o)=>{ if(!ipOk(a[0])){ o.push('Invalid input: '+a[0]); return; } d.gw=a[0]; }),
  D('no ip default-gateway','',d=>{ d.gw=''; }),
  D('password manager','Sätt manager-lösenord (frågar)',d=>aPassPrompt(d,'manager')),
  D('password manager plaintext <rest>','Manager-lösenord',(d,a,o,l,r)=>{ d.mgrPass=unq(r); if(!d.mgrUser) d.mgrUser='manager'; }),
  D('password manager user-name <word> plaintext <rest>','Manager-konto med användarnamn',(d,a,o,l,r)=>{ d.mgrUser=a[0]; d.mgrPass=unq(r); }),
  D('password operator user-name <word> plaintext <rest>','Operator-konto (läsbehörighet)',(d,a,o,l,r)=>{ d.operUser=a[0]; d.operPass=unq(r); }),
  D('no password manager','',d=>{ d.mgrPass=''; d.mgrUser=''; }),
  D('crypto key generate ssh','Skapa SSH-nycklar',(d,a,o)=>{ d.sshKey=true; o.push('Installing new key pair.  If the key/entropy cache is','depleted, this could take up to a minute.'); }),
  D('crypto key generate ssh rsa bits <num>','Skapa SSH-nycklar',(d,a,o)=>{ d.sshKey=true; o.push('Installing new key pair.  If the key/entropy cache is','depleted, this could take up to a minute.'); }),
  D('ip ssh','Aktivera SSH',d=>{ d.ssh=true; }),
  D('no ip ssh','Stäng av SSH',d=>{ d.ssh=false; }),
  D('telnet-server','Aktivera Telnet',d=>{ d.telnet=true; }),
  D('no telnet-server','Stäng av Telnet (okrypterat)',d=>{ d.telnet=false; }),
  D('web-management','Webbgränssnitt',d=>{ d.web=true; }),
  D('no web-management','Stäng av webbgränssnittet',d=>{ d.web=false; }),
  D('banner motd <rest>','Inloggningsbanner',(d,a,o,l,r)=>aBanner(d,r,o)),
  D('no banner motd','',d=>{ d.banner=''; }),
  D('spanning-tree','Aktivera spanning tree (MSTP/RSTP)',d=>{ d.stp=true; }),
  D('no spanning-tree','Stäng av spanning tree',d=>{ d.stp=false; }),
  D('spanning-tree <plist> admin-edge-port','Ändportar (som PortFast)',(d,a,o)=>{ const L=aPL(d,a[0],o); if(L) L.forEach(n=>d.ports[n].edge=true); }),
  D('spanning-tree <plist> bpdu-protection','BPDU-skydd (som BPDU guard)',(d,a,o)=>{ const L=aPL(d,a[0],o); if(L) L.forEach(n=>d.ports[n].bpdu=true); }),
  D('no spanning-tree <plist> admin-edge-port','',(d,a,o)=>{ const L=aPL(d,a[0],o); if(L) L.forEach(n=>d.ports[n].edge=false); }),
  D('no spanning-tree <plist> bpdu-protection','',(d,a,o)=>{ const L=aPL(d,a[0],o); if(L) L.forEach(n=>d.ports[n].bpdu=false); }),
  D('sntp unicast','SNTP i unicast-läge',d=>{ d.sntpUnicast=true; }),
  D('sntp server priority <num> <ip>','SNTP-server',(d,a,o)=>{ if(!d.sntpUnicast) d.sntpUnicast=true; d.sntp=d.sntp.filter(s=>s.p!==+a[0]); d.sntp.push({p:+a[0],ip:a[1]}); d.sntp.sort((x,y)=>x.p-y.p); }),
  D('no sntp server priority <num> <ip>','',(d,a)=>{ d.sntp=d.sntp.filter(s=>s.ip!==a[1]); }),
  D('timesync sntp','Synka tiden med SNTP',d=>{ d.timesync='sntp'; }),
  D('no timesync','',d=>{ d.timesync=''; }),
  D('time timezone <num>','Tidszon i minuter (60 = Sverige)',(d,a)=>{ d.tz=+a[0]; }),
  D('time daylight-time-rule <word>','Sommartidsregel',(d,a,o)=>{ const r=['western-europe','continental-us-and-canada','middle-europe-and-portugal','none'].find(x=>x.startsWith(a[0].toLowerCase())); if(!r){ o.push('Invalid input: '+a[0]); return; } d.dst=r==='none'?'':r; }),
  D('console idle-timeout <num>','Logga ut inaktiva sessioner (sekunder)',(d,a)=>{ d.idle=+a[0]; }),
  D('snmp-server <rest>','',()=>{}), D('module <rest>','',()=>{}),
  D('end','Tillbaka till manager-läge',d=>{ d.mode='mgr'; d.ctx=null; }),
  D('exit','Tillbaka',d=>{ d.mode='mgr'; d.ctx=null; }),
];
A.vlan=[
  D('name <rest>','VLAN-namn',(d,a,o,l,r)=>{ d.vlans[d.ctx.vlan].name=unq(r); }),
  D('untagged <plist>','Otaggade (access) portar',(d,a,o)=>{ const L=aVL(d,a[0],o); if(L) aUntag(d,d.ctx.vlan,L); }),
  D('tagged <plist>','Taggade (trunk) portar',(d,a,o)=>{ const L=aVL(d,a[0],o); if(L) aTag(d,d.ctx.vlan,L); }),
  D('no untagged <plist>','',(d,a,o)=>{ const L=aVL(d,a[0],o); if(L) aNoUntag(d,d.ctx.vlan,L); }),
  D('no tagged <plist>','',(d,a,o)=>{ const L=aVL(d,a[0],o); if(L) aNoTag(d,d.ctx.vlan,L); }),
  D('ip address <rest>','IP-adress (a.b.c.d/len eller a.b.c.d mask)',(d,a,o,l,r)=>aSetIp(d,d.ctx.vlan,r,o)),
  D('no ip address','',d=>{ const V=d.vlans[d.ctx.vlan]; V.ip=''; V.mask=''; }),
  D('exit','Tillbaka till (config)',d=>{ d.mode='config'; d.ctx=null; }),
  D('end','Tillbaka till manager-läge',d=>{ d.mode='mgr'; d.ctx=null; }),
];
A.eth=[
  D('name <rest>','Portnamn',(d,a,o,l,r)=>{ d.ctx.ports.forEach(n=>d.ports[n].name=unq(r)); }),
  D('no name','',d=>{ d.ctx.ports.forEach(n=>d.ports[n].name=''); }),
  D('disable','Stäng av porten',d=>{ aSetDisabled(d,d.ctx.ports,true); }),
  D('enable','Aktivera porten',d=>{ aSetDisabled(d,d.ctx.ports,false); }),
  D('untagged vlan <vlan>','Otaggad VLAN för porten',(d,a,o)=>{ if(!aVL(d,fmtList(d,d.ctx.ports),o)) return; if(!d.vlans[+a[0]]){ o.push('VLAN '+a[0]+' not found.'); return; } aUntag(d,+a[0],d.ctx.ports); }),
  D('tagged vlan <vlist>','Taggade VLAN på porten',(d,a,o)=>{ if(!aVL(d,fmtList(d,d.ctx.ports),o)) return; const L=parseNumList(a[0],1,4094); if(!L){ o.push('Invalid input: '+a[0]); return; } for(const v of L){ if(!d.vlans[v]){ o.push('VLAN '+v+' not found.'); continue; } aTag(d,v,d.ctx.ports); } }),
  D('no tagged vlan <vlist>','',(d,a,o)=>{ const L=parseNumList(a[0],1,4094)||[]; L.forEach(v=>{ if(d.vlans[v]) aNoTag(d,v,d.ctx.ports); }); }),
  D('spanning-tree admin-edge-port','Ändport',d=>{ d.ctx.ports.forEach(n=>d.ports[n].edge=true); }),
  D('spanning-tree bpdu-protection','BPDU-skydd',d=>{ d.ctx.ports.forEach(n=>d.ports[n].bpdu=true); }),
  D('no spanning-tree admin-edge-port','',d=>{ d.ctx.ports.forEach(n=>d.ports[n].edge=false); }),
  D('no spanning-tree bpdu-protection','',d=>{ d.ctx.ports.forEach(n=>d.ports[n].bpdu=false); }),
  D('exit','Tillbaka till (config)',d=>{ d.mode='config'; d.ctx=null; }),
  D('end','Tillbaka till manager-läge',d=>{ d.mode='mgr'; d.ctx=null; }),
];
function arubaErr(r,toks,line,o){
  if(r.err==='ambig') o.push('Ambiguous input: '+toks[r.pos].v);
  else if(r.err==='incomplete') o.push('Incomplete input: '+line);
  else o.push('Invalid input: '+toks[r.pos].v);
}
function arubaExec(d,line,o){
  const toks=tokenize(line); if(!toks.length) return;
  const tryDefs=(defs)=>{ const r=matchCmd(defs,toks); return r; };
  let r=tryDefs(A[d.mode]);
  if(r.err && d.mode!=='mgr'){ const r2=tryDefs(A.mgr); if(!r2.err && !['exit','enable'].includes(r2.d.p)){ r=r2; } }
  if(r.err && (d.mode==='vlan'||d.mode==='eth')){ const r3=tryDefs(A.config); if(!r3.err){ d.mode='config'; d.ctx=null; r=r3; } }
  if(r.err){ const first=matchCmd(A[d.mode],toks); return arubaErr(first.err?first:r,toks,line,o); }
  const rest = r.restFrom!=null ? restText(line,toks,r.restFrom) : '';
  r.d.f(d,r.args,o,line,rest);
}
/* ---------- Aruba: länkgrupper (trunk) och fler kommandon ---------- */
function aTrkOf(d,n){ for(const g in (d.trk||{})) if(d.trk[g].ports.includes(n)) return +g; return null; }
function aLog(d,msg){ const x=new Date(); d.flags.log=(d.flags.log||[]).concat('I '+p2(x.getMonth()+1)+'/'+p2(x.getDate())+'/'+String(x.getFullYear()).slice(2)+' '+p2(x.getHours())+':'+p2(x.getMinutes())+':'+p2(x.getSeconds())+' '+msg).slice(-60); }
function aSetDisabled(d,L,off){ for(const n of L.flatMap(n=>n>LAG?lagPorts(d,n-LAG):[n])){ const was=aPortUp(d,n); d.ports[n].disabled=off; const now=aPortUp(d,n); if(was!==now) aLog(d,(now?'00076 ports: port ':'00077 ports: port ')+portInfo(d,n).short+' is now '+(now?'on-line':'off-line')); } }
function aTrunk(d,list,name,type,o){
  const m=name.match(/^trk(\d+)$/i), g=m&&+m[1]; type=(type||'trunk').trim().toLowerCase(); const ty=['trunk','lacp'].find(x=>x.startsWith(type));
  if(!g||g>60){ o.push('Invalid input: '+name); return; } if(!ty){ o.push('Invalid input: '+type); return; }
  const L=aPhysPorts(d,list,o); if(!L) return;
  const other=L.find(n=>aTrkOf(d,n)!=null && aTrkOf(d,n)!==g); if(other){ o.push('Port '+portInfo(d,other).short+' is already a member of Trk'+aTrkOf(d,other)+'.'); return; }
  d.trk=d.trk||{}; const cur=d.trk[g]?d.trk[g].ports:[]; const all=uniqSort(cur.concat(L)); if(all.length>8){ o.push('A trunk can have at most 8 ports.'); return; }
  // Portarna lämnar sina VLAN och ersätts av TrkN, som börjar otaggad i VLAN 1
  for(const id in d.vlans){ const V=d.vlans[id]; V.untagged=V.untagged.filter(n=>!L.includes(n)); V.tagged=V.tagged.filter(n=>!L.includes(n)); }
  d.trk[g]={ports:all,type:ty}; if(!d.ports[LAG+g]){ d.ports[LAG+g]=arubaPortDefault(); d.vlans[1].untagged.push(LAG+g); }
}
function aNoTrunk(d,list,o){ const L=aPhysPorts(d,list,o); if(!L) return;
  for(const n of L){ const g=aTrkOf(d,n); if(g==null) continue; const t=d.trk[g]; t.ports=t.ports.filter(x=>x!==n);
    if(!t.ports.length){ delete d.trk[g]; delete d.ports[LAG+g]; for(const id in d.vlans){ const V=d.vlans[id]; V.untagged=V.untagged.filter(x=>x!==LAG+g); V.tagged=V.tagged.filter(x=>x!==LAG+g); } }
    aFix(d,n); }
  if(d.trk && !Object.keys(d.trk).length) delete d.trk; }
function aShowTrunks(d,o){ d.flags.shows.lag=true; o.push('',' Load Balancing Method:  L3-based (default)','','  Port | Name                             Type      | Group  Type','  ---- + -------------------------------- --------- + ------ --------');
  for(const g in (d.trk||{})) d.trk[g].ports.forEach(n=>o.push('  '+pad(portInfo(d,n).short,5)+'| '+pad(d.ports[n].name,33)+pad(portInfo(d,n).media,10)+'| '+pad('Trk'+g,7)+(d.trk[g].type==='lacp'?'LACP':'Trunk'))); }
function aShowLacp(d,o){ d.flags.shows.lag=true; o.push('','                             LACP','','          LACP      Trunk     Port                LACP      Admin   Oper','   Port   Enabled   Group     Status    Partner   Status    Key     Key','   ----   -------   -------   -------   -------   -------   ------  ------');
  for(const g in (d.trk||{})) if(d.trk[g].type==='lacp') d.trk[g].ports.forEach(n=>{ const u=aPortUp(d,n); o.push('   '+pad(portInfo(d,n).short,7)+pad('Active',10)+pad('Trk'+g,10)+pad(u?'Up':'Down',10)+pad(u?'Yes':'No',10)+pad(u?'Success':'Failure',10)+pad('0',8)+(289+ +g)); }); }
function aShowMac(d,o,flt,head){ d.flags.shows.mac=true; o.push('',' Status and Counters - '+(head||'Port Address Table'),'','  MAC Address       Port                            VLAN','  ----------------- ------------------------------- ----'); macTable(d).filter(flt||(()=>true)).forEach(x=>o.push('  '+pad(macA(x.mac),18)+pad(portInfo(d,x.n).short,32)+x.v)); }
function aShowLldp(d,o,s){ d.flags.shows.nei=true; if(d.lldpOff){ o.push('LLDP is not enabled.'); return; } let L=neighborsOf(d); if(s){ const P=aPorts(d,s,o); if(!P) return; L=L.filter(x=>P.includes(x.n)); }
  if(s){ L.forEach(x=>o.push('',' LLDP Remote Device Information Detail','','  Local Port   : '+portInfo(d,x.n).short,'  ChassisType  : mac-address','  ChassisId    : '+macA(x.mac),'  PortType     : local','  PortId       : '+x.port,'  SysName      : '+x.name,'  System Descr : '+x.model,'  PortDescr    : '+x.port,'','  System Capabilities Supported  : bridge, router','  System Capabilities Enabled    : bridge','','  Remote Management Address','     Type    : ipv4','     Address : '+x.ip)); return; }
  o.push('',' LLDP Remote Devices Information','','  LocalPort | ChassisId                 PortId PortDescr SysName','  --------- + ------------------------- ------ --------- ----------------------'); L.forEach(x=>o.push('  '+pad(portInfo(d,x.n).short,10)+'| '+pad(macA(x.mac),26)+pad(x.port,7)+pad(x.port,10)+x.name)); }
function aShowIf(d,s,o){ const L=aPorts(d,s,o); if(!L) return; d.flags.shows.status=true; L.forEach(n=>{ const u=aPortUp(d,n), r=u?1000*n%99991:0; o.push('',' Status and Counters - Port Counters for port '+portInfo(d,n).short,'','  Name  : '+d.ports[n].name,'  Link Status     : '+(u?'Up':'Down'),'  Port Enabled    : '+(d.ports[n].disabled?'No':'Yes'),'  Totals (Since boot or last clear) :','   Bytes Rx        : '+pad(r*812,18)+' Bytes Tx        : '+r*633,'   Unicast Rx      : '+pad(r,18)+' Unicast Tx      : '+r,'  Errors (Since boot or last clear) :','   FCS Rx          : '+pad(0,18)+' Drops Tx        : 0','   Alignment Rx    : '+pad(0,18)+' Collisions Tx   : 0'); }); }
function aPsec(d,s,rest,o){ const L=aPorts(d,s,o); if(!L) return; const t=rest.toLowerCase().split(/\s+/), x={};
  for(let i=0;i<t.length;i+=2){ const v=t[i+1]; const k=['learn-mode','address-limit','action','clear-intrusion-flag'].find(w=>w.startsWith(t[i])); if(!k||(k!=='clear-intrusion-flag'&&v==null)){ o.push(k?'Incomplete input: '+t[i]:'Invalid input: '+t[i]); return; }
    if(k==='learn-mode'){ if(!['continuous','static','limited-continuous','configured'].includes(v)){ o.push('Invalid input: '+v); return; } x.learn=v; }
    else if(k==='address-limit'){ if(!/^\d+$/.test(v)||+v<1||+v>64){ o.push('Invalid input: '+v); return; } x.max=+v; }
    else if(k==='action'){ if(!['none','send-alarm','send-disable'].includes(v)){ o.push('Invalid input: '+v); return; } x.action=v; } else i--; }
  for(const n of L){ const y=Object.assign({learn:'continuous'},d.ports[n].psec,x); if(y.learn==='continuous') delete d.ports[n].psec; else d.ports[n].psec=y; } }

A.mgr.push(
  D('show mac-address','Vilken MAC-adress finns på vilken port',(d,a,o)=>aShowMac(d,o)),
  D('show mac-address <plist>','MAC-adresser på en port',(d,a,o)=>{ const L=aPorts(d,a[0],o); if(L) aShowMac(d,o,x=>L.includes(x.n)||L.some(n=>LAG+aTrkOf(d,n)===x.n),'Port Address Table - '+a[0]); }),
  D('show mac-address vlan <vlan>','MAC-adresser i ett VLAN',(d,a,o)=>aShowMac(d,o,x=>x.v===+a[0],'Address Table - VLAN '+a[0])),
  D('show lldp info remote-device','Vilken switch sitter i andra änden',(d,a,o)=>aShowLldp(d,o)),
  D('show lldp info remote-device <plist>','Detaljer om grannen på en port',(d,a,o)=>aShowLldp(d,o,a[0])),
  D('show cdp neighbors','Cisco-grannar (Aruba tar emot CDP)',(d,a,o)=>{ d.flags.shows.nei=true; o.push('',' CDP neighbors information','','  Port Device ID                     | Platform                     Capability','  ---- ----------------------------- + ---------------------------- -----------','(Tips: grannen är en Aruba-switch och skickar inte CDP. Använd show lldp info remote-device.)'); }),
  D('show arp','IP-adress till MAC-adress',(d,a,o)=>{ d.flags.shows.arp=true; o.push('',' IP ARP table','','  IP Address       MAC Address       Type    Port','  ---------------  ----------------- ------- ----'); const T=macTable(d); arpTable(d).filter(x=>!x.own).forEach(x=>{ const m=T.find(y=>y.mac===x.mac&&y.v===x.v); o.push('  '+pad(x.ip,17)+pad(macA(x.mac),18)+pad('dynamic',8)+(m?portInfo(d,m.n).short:'')); }); }),
  D('show logging <rest?>','Loggen',(d,a,o)=>{ d.flags.shows.log=true; o.push(' Keys:   W=Warning   I=Information','         M=Major     D=Debug E=Error','----  Event Log listing: Events Since Boot  ----',...(d.flags.log||[]),'----  Bottom of Log : Events Listed = '+(d.flags.log||[]).length+'  ----'); }),
  D('clear logging','Töm loggen',d=>{ d.flags.log=[]; }),
  D('show interfaces <plist>','Räknare och fel på en port',(d,a,o)=>aShowIf(d,a[0],o)),
  D('show trunks','Länkgrupper',(d,a,o)=>aShowTrunks(d,o)),
  D('show lacp','LACP-status',(d,a,o)=>aShowLacp(d,o)),
  D('show port-security','Portsäkerhet',(d,a,o)=>{ d.flags.shows.psec=true; o.push('',' Port Security','','  Port   Learn Mode           | Action                     Eavesdrop Prevention','  ------ -------------------- + -------------------------- --------------------'); plist(d).forEach(n=>{ const x=d.ports[n].psec; o.push('  '+pad(portInfo(d,n).short,7)+pad(x?x.learn+(x.max?' (max '+x.max+')':''):'Continuous',21)+'| '+pad({'send-alarm':'Send Alarm','send-disable':'Send Alarm, Disable Port'}[x&&x.action]||'None',27)+'Enabled'); }); }),
  D('show dhcp-snooping','DHCP-skydd',(d,a,o)=>{ d.flags.shows.snoop=true; o.push('',' DHCP Snooping Information','','  DHCP Snooping              : '+(d.snoop?'Yes':'No'),'  Enabled VLANs              : '+(d.snoopVlans?compress(d.snoopVlans).replace(/,/g,' '):''),'','  Port   Trust','  -----  -----',...plist(d).concat(lagIds(d).map(g=>LAG+g)).filter(n=>d.ports[n].dhcpTrust).map(n=>'  '+pad(portInfo(d,n).short,7)+'Yes')); }),
  D('show loop-protect','Loopskydd',(d,a,o)=>{ o.push('',' Status and Counters - Loop Protection Information','','  Transmit Interval (sec) : 5','  Port Disable Timer (sec) : Disabled','','         Loop     Loop     Loop  Rx           Port','  Port   Protect  Detected Count Action       Status','  ------ -------- -------- ----- ------------ --------',...plist(d).filter(n=>d.ports[n].loop).map(n=>'  '+pad(portInfo(d,n).short,7)+pad('Yes',9)+pad('No',9)+pad('0',6)+pad('send-disable',13)+(aPortUp(d,n)?'Up':'Down'))); }),
  D('show ntp status','NTP',(d,a,o)=>{ const ok=(d.ntpSrv||[]).length&&d.ntpOn&&d.timesync==='ntp'; o.push('',' NTP Status Information','','  NTP Status             : '+(d.ntpOn?'Enabled':'Disabled')+'         NTP Mode        : '+(d.ntpUni?'Unicast':'Disabled'),'  Synchronization Status : '+(ok?'Synchronized':'Not Synchronized'),'  Reference ID           : '+(ok?d.ntpSrv[0]:'')); }),
);
const aEachP=(f)=>(d,a,o)=>{ const L=aPorts(d,a[0],o); if(L) L.forEach(n=>f(d.ports[n])); };
A.config.push(
  D('trunk <plist> <word> <rest?>','Slå ihop portar till en länk: trunk 25-26 trk1 lacp',(d,a,o,l,r)=>aTrunk(d,a[0],a[1],r,o)),
  D('no trunk <plist>','Ta portar ur länkgruppen',(d,a,o)=>aNoTrunk(d,a[0],o)),
  D('vlan <vlan> voice','Röst-VLAN för IP-telefoner',(d,a)=>{ aEnsure(d,+a[0]).voice=true; }), D('no vlan <vlan> voice','',(d,a)=>{ if(d.vlans[+a[0]]) delete d.vlans[+a[0]].voice; }),
  D('lldp run','Slå på LLDP',d=>{ delete d.lldpOff; }), D('no lldp run','Stäng av LLDP',d=>{ d.lldpOff=true; }),
  D('logging <ip>','Skicka loggen till en syslog-server',(d,a)=>{ d.logHosts=[...new Set([...(d.logHosts||[]),a[0]])]; }),
  D('no logging <ip>','',(d,a)=>{ d.logHosts=(d.logHosts||[]).filter(x=>x!==a[0]); if(!d.logHosts.length) delete d.logHosts; }),
  D('port-security <plist> <rest>','Portsäkerhet: learn-mode static address-limit 2 action send-disable',(d,a,o,l,r)=>aPsec(d,a[0],r,o)),
  D('no port-security <plist>','',aEachP(p=>{ delete p.psec; })),
  D('dhcp-snooping','Skydd mot falska DHCP-servrar',d=>{ d.snoop=true; }), D('no dhcp-snooping','',d=>{ delete d.snoop; }),
  D('dhcp-snooping vlan <rest>','VLAN som skyddas',(d,a,o,l,r)=>{ const L=parseNumList(r.trim().replace(/\s+/g,','),1,4094); if(!L){ o.push('Invalid input: '+r); return; } d.snoopVlans=uniqSort((d.snoopVlans||[]).concat(L)); }),
  D('no dhcp-snooping vlan <rest>','',(d,a,o,l,r)=>{ const L=parseNumList(r.trim().replace(/\s+/g,','),1,4094)||[]; d.snoopVlans=(d.snoopVlans||[]).filter(v=>!L.includes(v)); if(!d.snoopVlans.length) delete d.snoopVlans; }),
  D('dhcp-snooping trust <plist>','Lita på DHCP-svar från porten (upplänken)',aEachP(p=>{ p.dhcpTrust=true; })),
  D('no dhcp-snooping trust <plist>','',aEachP(p=>{ delete p.dhcpTrust; })),
  D('loop-protect <plist>','Stäng porten om en loop upptäcks',aEachP(p=>{ p.loop=true; })), D('no loop-protect <plist>','',aEachP(p=>{ delete p.loop; })),
  D('ntp server <ip> <rest?>','NTP-server',(d,a)=>{ d.ntpSrv=[...new Set([...(d.ntpSrv||[]),a[0]])]; }), D('no ntp server <ip>','',(d,a)=>{ d.ntpSrv=(d.ntpSrv||[]).filter(x=>x!==a[0]); if(!d.ntpSrv.length) delete d.ntpSrv; }),
  D('ntp unicast','NTP mot angivna servrar',d=>{ d.ntpUni=true; }), D('ntp enable','Slå på NTP',d=>{ d.ntpOn=true; }), D('no ntp enable','',d=>{ delete d.ntpOn; }),
  D('timesync ntp','Synka tiden med NTP',d=>{ d.timesync='ntp'; }),
);
A.vlan.push(D('voice','Röst-VLAN för IP-telefoner',d=>{ d.vlans[d.ctx.vlan].voice=true; }), D('no voice','',d=>{ delete d.vlans[d.ctx.vlan].voice; }));

function arubaDefsFor(d){ return d.mode==='mgr' ? A.mgr : A[d.mode].concat(A.mgr.filter(x=>x.p.startsWith('show')||x.p.startsWith('write')||x.p.startsWith('ping'))); }

/* ---------- gemensamt API ---------- */
const DEVICES = {
  cisco:     {vendor:'cisco', label:'Cisco 9200',  model:'Catalyst 9200L-24T-4G', os:'Cisco IOS-XE', factory:()=>ciscoFactory('c9200'), core:false},
  aruba:     {vendor:'aruba', label:'Aruba 2930F', model:'Aruba 2930F-24G-4SFP+', os:'Aruba AOS-S', factory:()=>arubaFactory('a2930'), core:false},
  ciscoCore: {vendor:'cisco', label:'Cisco 9407R', model:'Catalyst 9407R (modulär)', os:'Cisco IOS-XE', factory:()=>ciscoFactory('c9407r'), core:true},
  arubaCore: {vendor:'aruba', label:'Aruba 5406R', model:'Aruba 5406R zl2 (modulär)', os:'Aruba AOS-S', factory:()=>arubaFactory('a5406r'), core:true},
};
const VENDORS = {
  cisco:{name:'Cisco IOS-XE',model:'Catalyst 9200L-24T-4G',factory:ciscoFactory,prompt:ciscoPrompt,defs:ciscoDefsFor,run:ciscoRun},
  aruba:{name:'Aruba AOS-S',model:'Aruba 2930F-24G-4SFP+',factory:arubaFactory,prompt:aPrompt,defs:arubaDefsFor,run:arubaRun},
};
function promptOf(d){ return d.pending ? d.pending.prompt.split('\n').pop() : VENDORS[d.vendor].prompt(d); }
function pipeFilter(lines,spec){
  const m=spec.match(/^(\S+)\s+(.+)$/); if(!m) return null;
  const kw=m[1].toLowerCase(), pat=m[2].trim();
  const op=['include','exclude','begin','section'].find(x=>x.startsWith(kw)); if(!op) return null;
  let re; try{ re=new RegExp(pat,'i'); }catch(e){ re={test:s=>s.toLowerCase().includes(pat.toLowerCase())}; }
  if(op==='include') return lines.filter(l=>re.test(l));
  if(op==='exclude') return lines.filter(l=>!re.test(l));
  if(op==='begin'){ const i=lines.findIndex(l=>re.test(l)); return i<0?[]:lines.slice(i); }
  const out=[]; let inSec=false;
  for(const l of lines){ if(/^\S/.test(l)){ inSec=re.test(l); if(inSec) out.push(l); } else if(inSec || re.test(l)) out.push(l); }
  return out;
}
function runLine(d,raw){
  const o=[]; let line=String(raw).replace(/\r/g,'');
  if(d.pending){ const p=d.pending; d.pending=null; p.fn(line,o); return finish(o); }
  const t=line.trim(); if(!t || t[0]==='!' || t[0]===';') return finish(o);
  let pipe=null; const pi=t.indexOf(' | ');
  let cmd=t;
  if(pi>0 && /^(do\s+)?sh/i.test(t)){ pipe=t.slice(pi+3).trim(); cmd=t.slice(0,pi); }
  const lead=line.length-line.trimStart().length; const off=promptOf(d).length+lead;
  if(d.vendor==='cisco') ciscoExec(d,cmd,o,off); else arubaExec(d,cmd,o);
  const res=finish(o); if(d.vendor==='cisco' && !/^(do\s+)?sh/i.test(cmd)) keepLog(d,res.lines);
  if(pipe!=null){ const f=pipeFilter(res.lines,pipe); if(f===null) res.lines=["% Invalid input detected at '^' marker."]; else res.lines=f; }
  return res;
}
function keepLog(d,lines){ const L=lines.filter(l=>/^\*\w{3} +\d+ .*: %/.test(l)); if(L.length) d.flags.log=(d.flags.log||[]).concat(L).slice(-60); }
function finish(o){ return {lines:o.flatMap(s=>String(s).split('\n')), delay:o.delay||0}; }
function applyConfig(d,text){ for(const l of String(text).split('\n')) runLine(d,l); d.pending=null; }

/* ---------- generator ---------- */
const GEN_DEFAULT = {host:'SW-KONTOR-01',user:'admin',pass:'Labb123!',domain:'lab.local',banner:'Endast behorig personal',
  mgmtVlan:99,ip:'192.168.99.10',mask:'255.255.255.0',gw:'192.168.99.1',ntp:'192.168.99.1',uplink:25,park:999,
  vlans:[{id:10,name:'PERSONAL',ports:'1-8',up:true},{id:20,name:'GAST',ports:'9-16',up:true},{id:30,name:'SKRIVARE',ports:'17-20',up:true},
    {id:40,name:'KAMERA',ports:'',up:true},{id:99,name:'MGMT',ports:'',up:true},{id:999,name:'PARKERING',ports:'21-24',up:false}],
  opt:{ssh:true,edge:true,shut:true,spe:true,stp:true,tz:true,ntp:true}};
function genPortsOf(g,v){ return parseNumList(v.ports||'',1,NPORTS)||[]; }
function genCisco(g){
  const L=[]; const P=(...x)=>L.push(...x); const vl=g.vlans.filter(v=>v.id>1);
  P('enable','configure terminal','hostname '+g.host,'no ip domain-lookup');
  if(g.pass) P('enable secret '+g.pass,'username '+g.user+' privilege 15 secret '+g.pass);
  if(g.opt.spe) P('service password-encryption');
  if(g.banner) P('banner motd #'+g.banner+'#');
  if(g.opt.tz) P('clock timezone CET 1 0','clock summer-time CEST recurring last Sun Mar 2:00 last Sun Oct 3:00');
  P('!','! ---- VLAN ----');
  vl.forEach(v=>P('vlan '+v.id,' name '+v.name,' exit'));
  P('!','! ---- Accessportar ----');
  vl.forEach(v=>{ const ps=genPortsOf(g,v).filter(n=>n!==+g.uplink); if(!ps.length) return; const park=v.id===+g.park;
    P('interface range '+cRangeStr(ps),' description '+(park?'OANVAND':v.name),' switchport mode access',' switchport access vlan '+v.id);
    if(park && g.opt.shut) P(' shutdown'); else { if(g.opt.edge) P(' spanning-tree portfast',' spanning-tree bpduguard enable'); P(' no shutdown'); }
    P(' exit','!'); });
  const up=vl.filter(v=>v.up).map(v=>v.id);
  P('! ---- Upplänk (trunk) ----','interface '+cIfLower(+g.uplink),' description UPLINK-CORE',' switchport mode trunk',' switchport trunk allowed vlan '+(up.length?compress(up):'none'),' switchport nonegotiate',' no shutdown',' exit','!');
  P('! ---- Management ----','interface vlan 1',' no ip address',' shutdown',' exit','interface vlan '+g.mgmtVlan,' description MANAGEMENT',' ip address '+g.ip+' '+g.mask,' no shutdown',' exit');
  if(g.gw) P('ip default-gateway '+g.gw);
  if(g.opt.ssh) P('ip domain-name '+g.domain,'crypto key generate rsa modulus 2048','ip ssh version 2');
  P('line console 0',' logging synchronous',' exec-timeout 10 0'); if(g.pass) P(' login local'); P(' exit');
  P('line vty 0 15',' login local'); if(g.opt.ssh) P(' transport input ssh'); P(' exec-timeout 10 0',' exit');
  if(g.opt.stp) P('spanning-tree mode rapid-pvst');
  if(g.opt.ntp && g.ntp) P('ntp server '+g.ntp);
  P('end','write memory');
  return L.join('\n');
}
function genAruba(g){
  const L=[]; const P=(...x)=>L.push(...x); const vl=g.vlans.filter(v=>v.id>1); const U=+g.uplink;
  P('configure','hostname "'+g.host+'"');
  if(g.pass) P('password manager user-name '+g.user+' plaintext '+g.pass);
  if(g.banner) P('banner motd "'+g.banner+'"');
  if(g.opt.tz) P('time timezone 60','time daylight-time-rule western-europe');
  vl.forEach(v=>{ const ps=genPortsOf(g,v).filter(n=>n!==U); P('vlan '+v.id,'   name "'+v.name+'"');
    if(ps.length) P('   untagged '+compress(ps)); if(v.up) P('   tagged '+U);
    if(v.id===+g.mgmtVlan) P('   ip address '+g.ip+' '+g.mask); P('   exit'); });
  P('vlan 1','   no untagged '+U,'   no ip address','   exit');
  const park=g.vlans.find(v=>v.id===+g.park); const pp=park?genPortsOf(g,park).filter(n=>n!==U):[];
  if(pp.length && g.opt.shut) P('interface '+compress(pp),'   name "OANVAND"','   disable','   exit');
  P('interface '+U,'   name "UPLINK-CORE"','   exit');
  if(g.gw) P('ip default-gateway '+g.gw);
  if(g.opt.ssh) P('crypto key generate ssh','ip ssh','no telnet-server');
  if(g.opt.stp) P('spanning-tree');
  if(g.opt.edge){ const acc=uniqSort(vl.filter(v=>v.id!==+g.park).flatMap(v=>genPortsOf(g,v))).filter(n=>n!==U); if(acc.length) P('spanning-tree '+compress(acc)+' admin-edge-port','spanning-tree '+compress(acc)+' bpdu-protection'); }
  if(g.opt.ntp && g.ntp) P('sntp unicast','sntp server priority 1 '+g.ntp,'timesync sntp');
  P('console idle-timeout 600','write memory');
  return L.join('\n');
}

if(typeof module!=='undefined') module.exports={DEVICES,HW,MODS,hwSetModule,plist,portInfo,VENDORS,runLine,eff,applyConfig,genCisco,genAruba,GEN_DEFAULT,helpList,promptOf,snapshot,reach,ciscoFactory,arubaFactory,compress,cRangeStr};
