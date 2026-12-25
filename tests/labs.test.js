// Kör: node tests/labs.test.js — kontrollerar att alla labbars facit och generatorns konfiguration fungerar i motorn.
const fs=require('fs'), path=require('path');
const src=f=>fs.readFileSync(path.join(__dirname,'..','src',f),'utf8').replace(/\nif\(typeof module[^\n]*\n/,'\n');
eval(src('engine.js')+src('labs.js')+'\n;globalThis.X={VENDORS,DEVICES,hwSetModule,runLine,eff,LABS,BROKEN,labConfigFor,visibleTasks,taskDone,applyConfig};');
const {VENDORS,DEVICES,hwSetModule,runLine,LABS,visibleTasks,taskDone,applyConfig,labConfigFor,BROKEN,eff}=X;
let fail=0; const ok=(c,msg)=>{ if(!c){ fail++; console.error('FEL: '+msg); } };
const ERR=/Invalid|Incomplete|Ambig|Command rejected|%Error|not found/i;
const run=(d,c,tag)=>{ const opt=/\s{3,}\(/.test(c); c=c.replace(/\s{3,}\(.*\)$/,""); const r=runLine(d,c); const bad=opt?[]:r.lines.filter(x=>ERR.test(x)); ok(!bad.length,tag+' "'+c+'" -> '+bad.join(' | ')); if(d.pending) runLine(d,''); };
for(const v of ['cisco','aruba']){
  const d=VENDORS[v].factory(); const other=VENDORS[v==='cisco'?'aruba':'cisco'].factory();
  for(const L of LABS.slice(0,6)){
    for(const t of visibleTasks(L,v)) for(const c of (t.s[v]||[])) run(d,c,v+'/'+L.id);
    const all={[v]:eff(d),[v==='cisco'?'aruba':'cisco']:eff(other)};
    visibleTasks(L,v).forEach((t,i)=>ok(taskDone(t,d,all),v+'/'+L.id+' uppgift '+(i+1)+' ej klar: '+t.t));
  }
  const b=VENDORS[v].factory(); applyConfig(b,labConfigFor(v)); applyConfig(b,BROKEN[v]); b.flags.broken=true;
  visibleTasks(LABS[6],v).forEach((t,i)=>ok(!taskDone(t,b,{}),v+'/felsökning uppgift '+(i+1)+' klar innan rättning'));
  for(const t of visibleTasks(LABS[6],v)) for(const c of t.s[v]) run(b,c,v+'/fel');
  visibleTasks(LABS[6],v).forEach((t,i)=>ok(taskDone(t,b,{}),v+'/felsökning uppgift '+(i+1)+' ej klar efter rättning'));
}
const c=VENDORS.cisco.factory(), a=VENDORS.aruba.factory();
labConfigFor('cisco').split('\n').forEach(l=>run(c,l,'gen/cisco')); labConfigFor('aruba').split('\n').forEach(l=>run(a,l,'gen/aruba'));
const all={cisco:eff(c),aruba:eff(a)};
LABS[7].tasks.forEach((t,i)=>ok(taskDone(t,c,all),'interop uppgift '+(i+1)));
for(const [v,d] of [['cisco',c],['aruba',a]]){ const n=VENDORS[v].factory(); runLine(n,v==='cisco'?'enable':'configure'); if(v==='cisco') runLine(n,'conf t');
  VENDORS[v].run(d,true).forEach(l=>run(n,l,'export/'+v)); ok(JSON.stringify(eff(d).ports)===JSON.stringify(eff(n).ports),'export/'+v+' ger inte samma portar'); }
// Labb 9 (LACP): efter labb 1–6, efter en färdig grundkonfiguration och på en switch där upplänken redan är trunk
for(const v of ['cisco','aruba']) for(const base of ['labbar','generator']){
  const d=VENDORS[v].factory(), L=LABS.find(x=>x.id==='lacp'), tag=v+'/lacp/'+base;
  if(base==='labbar') for(const l of LABS.slice(0,6)) for(const t of visibleTasks(l,v)) for(const c of (t.s[v]||[])) run(d,c,tag); else applyConfig(d,labConfigFor(v));
  d.flags.shows={}; ok(visibleTasks(L,v).every(t=>!taskDone(t,d,{})),tag+': uppgift klar innan man börjat');
  for(const t of visibleTasks(L,v)){ for(const c of t.s[v]) run(d,c,tag); ok(taskDone(t,d,{}),tag+' ej klar: '+t.t); }
  visibleTasks(LABS[3],v).filter(t=>!/Verifiera/.test(t.t)).forEach(t=>ok(taskDone(t,d,{}),tag+' förstörde labb 4: '+t.t));
  // Hämta konfigurationen och kör den på en ny switch – ska ge samma portar och länkgrupp
  const n=VENDORS[v].factory(); runLine(n,v==='cisco'?'enable':'configure'); if(v==='cisco') runLine(n,'conf t');
  VENDORS[v].run(d,true).forEach(l=>run(n,l,'export/'+tag)); ok(JSON.stringify(eff(n).ports)===JSON.stringify(eff(d).ports) && JSON.stringify(eff(n).lag)===JSON.stringify(eff(d).lag),'export/'+tag+' ger inte samma länkgrupp');
  // Startar om med sparad konfiguration
  runLine(d,'reload'); while(d.pending) runLine(d,'y'); ok(eff(d).lag[1] && eff(d).lag[1].up.length===2,tag+': länkgruppen försvann vid omstart');
  if(v==='cisco'){ runLine(d,'enable'); runLine(d,'Labb123!'); run(d,'conf t',tag); run(d,'interface gi1/1/2',tag); let r=runLine(d,'switchport trunk allowed vlan 10'); ok(/CANNOT_BUNDLE2/.test(r.lines.join()),tag+': avvikande port stängdes inte ute'); ok(eff(d).lag[1].up.length===1,tag+': fel antal aktiva');
    r=runLine(d,'do show etherchannel summary'); ok(/Gi1\/1\/2\(s\)/.test(r.lines.join('\n')),tag+': (s) saknas'); run(d,'no interface port-channel 1',tag); ok(!Object.keys(eff(d).lag).length,tag+': Po1 finns kvar'); }
  else { run(d,'configure',tag); ok(/ingår i Trk1/.test(runLine(d,'vlan 10 tagged 25').lines.join()),tag+': port 25 kunde läggas i VLAN'); run(d,'no trunk 25-26',tag); ok(eff(d).ports[25].untagged===1 && !Object.keys(eff(d).lag).length,tag+': no trunk'); }
}
// Övriga kommandon: inga fel, och konfigurationen kan köras om
const CMDS={ cisco:['show mac address-table','show mac address-table vlan 10','show mac address-table interface gi1/0/1','show cdp neighbors','show cdp neighbors detail','show arp','show ip arp','show logging','show etherchannel summary','show interfaces description','show interfaces counters errors','show port-security','show port-security interface gi1/0/1','show ip dhcp snooping','show vtp status','show interfaces gi1/0/1 switchport','conf t','lldp run','do show lldp neighbors','do show lldp neighbors detail','logging host 192.168.99.5','vtp mode transparent','ip dhcp snooping','ip dhcp snooping vlan 10,20','interface range gi1/0/1-8','switchport port-security','switchport port-security maximum 2','switchport port-security violation restrict','switchport port-security mac-address sticky','switchport voice vlan 50','storm-control broadcast level 5','interface gi1/1/1','ip dhcp snooping trust','do show port-security','end'],
  aruba:['show mac-address','show mac-address 1','show mac-address vlan 10','show lldp info remote-device','show lldp info remote-device 25','show cdp neighbors','show arp','show logging -r','show logging','show interfaces 1','show trunks','show lacp','show port-security','show dhcp-snooping','show loop-protect','show ntp status','configure','logging 192.168.99.5','port-security 1-8 learn-mode static address-limit 2 action send-disable','dhcp-snooping','dhcp-snooping vlan 10 20','dhcp-snooping trust 25','loop-protect 1-20','vlan 50 voice','ntp server 192.168.99.1 iburst','ntp unicast','ntp enable','timesync ntp','show ntp status'] };
for(const v of ['cisco','aruba']){ const d=VENDORS[v].factory(); applyConfig(d,labConfigFor(v)); runLine(d,'enable'); if(d.pending) runLine(d,'Labb123!'); CMDS[v].forEach(c=>run(d,c,'kommando/'+v));
  const n=VENDORS[v].factory(); runLine(n,v==='cisco'?'enable':'configure'); if(v==='cisco') runLine(n,'conf t'); const A=VENDORS[v].run(d,true); A.forEach(l=>run(n,l,'export2/'+v)); const B=VENDORS[v].run(n,true); const f=x=>x.filter(l=>!/^;|secret|password/.test(l)).join('\n'); ok(f(A)===f(B),'export2/'+v+' ger inte samma konfiguration'); }
for(const v of ['ciscoCore','arubaCore']){ const d=DEVICES[v].factory(); runLine(d,'enable'); hwSetModule(d,2,v==='ciscoCore'?'C9400-LC-24XS':'zl2-8p-sfpp'); CMDS[v==='ciscoCore'?'cisco':'aruba'].filter(c=>/^show/.test(c)&&!/ (25|1|gi1.*)( |$)/.test(c)).forEach(c=>run(d,c,'kommando/'+v)); }
// Core-labbar (10–12) på de modulära switcharna
for(const v of ['ciscoCore','arubaCore']){
  const d=DEVICES[v].factory();
  ok(!hwSetModule(d,v==='ciscoCore'?5:1,v==='ciscoCore'?'C9400-SUP-1':'C9400-LC-48T').ok, v+': fel modul accepterades');
  for(const L of LABS.filter(L=>L.devices.includes(v))){
    if(L.id==='chassi'){ const mods=v==='ciscoCore'?[[2,'C9400-LC-24XS'],[4,'C9400-SUP-1']]:[[2,'zl2-8p-sfpp'],[3,'zl2-24p-sfp']]; mods.forEach(([s,m])=>ok(hwSetModule(d,s,m).ok,v+' modul '+m)); }
    for(const t of visibleTasks(L,v)) for(const c of (t.s[v]||[])) run(d,c,v+'/'+L.id);
    visibleTasks(L,v).forEach((t,i)=>ok(taskDone(t,d,{}),v+'/'+L.id+' uppgift '+(i+1)+' ej klar: '+t.t));
  }
  const n=VENDORS[v==='ciscoCore'?'cisco':'aruba'].factory(); n.hw=JSON.parse(JSON.stringify(d.hw));
}
if(fail){ console.error(fail+' fel'); process.exit(1); } console.log('Alla tester OK');
