/* ===================== Gränssnitt ===================== */
const $ = (s,r=document)=>r.querySelector(s);
const $$ = (s,r=document)=>[...r.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const sleep = ms => new Promise(r=>setTimeout(r,ms));
const KEY='switchlabbet.v1';
const VCOL={1:'#8a96a5',10:'#3fb950',20:'#e3a33b',30:'#a371f7',40:'#f778ba',50:'#56d4dd',99:'#4c8dff',999:'#b85c5c'};
const PAL=['#56d4dd','#d2a8ff','#ffa657','#7ee787','#79c0ff','#ff7b72','#e3b341','#f2cc60'];
const vcol = id => VCOL[id] || PAL[id % PAL.length];

let devs={}; for(const k in DEVICES) devs[k]=DEVICES[k].factory();
const DEVKEYS=Object.keys(DEVICES);
const vendOf = k => DEVICES[k].vendor;
const vLabel = k => DEVICES[k].label;
let ui={vendor:'cisco',gen:JSON.parse(JSON.stringify(GEN_DEFAULT)),send:{},hist:{},done:{}};
const bufs={}; for(const k in DEVICES){ bufs[k]=[]; ui.send[k]=''; ui.hist[k]=[]; }
let histPos=-1, busy=false, sending=false, stopSend=false, view='start', labIdx=0;
const cur = () => devs[ui.vendor];

function welcome(v){
  bufs[v]=[]; const m=DEVICES[v];
  sys(v,'Simulerad '+m.model+' ('+m.os+'). Konsolkabeln är ansluten.');
  sys(v,'Skriv kommandon och tryck Enter. ? visar vad du kan skriva, Tab fyller i. Förkortningar fungerar (conf t, sh run).');
  if(v==='cisco') sys(v,'Port 1–24 heter Gi1/0/1–24 och upplänkarna 25–28 heter Gi1/1/1–4.'); else if(v==='aruba') sys(v,'Portarna heter 1–28. Port 25–28 är SFP+-upplänkar.');
  else if(v==='ciscoCore') sys(v,'Modulärt chassi: portnamnen är slot/0/port, t.ex. Gi1/0/5 eller Te2/0/1. Sätt i och ta ur moduler i chassit under terminalen.');
  else sys(v,'Modulärt chassi: portnamnen är slotbokstav + port, t.ex. A5 eller B1. Sätt i och ta ur moduler i chassit under terminalen.');
}
function sys(v,t){ bufs[v].push('<div class="ln sys">'+esc(t)+'</div>'); }
function load(){
  try{ const s=JSON.parse(localStorage.getItem(KEY)||'null'); if(!s) return false;
    if(s.devs){ for(const v of DEVKEYS) if(s.devs[v]){ const f=DEVICES[v].factory(); devs[v]=Object.assign(f,s.devs[v]); devs[v].pending=null; if(!devs[v].flags) devs[v].flags={shows:{}}; if(!devs[v].flags.shows) devs[v].flags.shows={}; } }
    if(s.ui){ const sv=s.ui; ui=Object.assign(ui,sv); for(const k of DEVKEYS){ if(ui.send[k]==null) ui.send[k]=''; if(!ui.hist[k]) ui.hist[k]=[]; } if(!DEVICES[ui.vendor]) ui.vendor='cisco'; } if(!ui.gen||!ui.gen.vlans) ui.gen=JSON.parse(JSON.stringify(GEN_DEFAULT));
    return true; }catch(e){ return false; }
}
let saveT=null;
function saveNow(){ clearTimeout(saveT); saveT=null; try{ localStorage.setItem(KEY,JSON.stringify({devs,ui},(k,v)=>k==='pending'?undefined:v)); }catch(e){} }
function save(){ if(!saveT) saveT=setTimeout(saveNow,300); }

/* ---------- terminal ---------- */
function termOut(){ return $('#termOut'); }
function renderTerm(){
  termOut().innerHTML=bufs[ui.vendor].join(''); updatePrompt(); scrollTerm();
  $$('#vendorSeg button').forEach(b=>{ b.classList.toggle('on',b.dataset.v===ui.vendor); b.hidden = view==='lab' && !LABS[labIdx].devices.includes(b.dataset.v); });
  $('#termModel').textContent=DEVICES[ui.vendor].model;
}
function updatePrompt(){ const d=cur(); $('#termPrompt').textContent=promptOf(d); const inp=$('#termIn'); inp.type=d.pending&&d.pending.secret?'password':'text'; }
function scrollTerm(){ const t=$('#term'); t.scrollTop=t.scrollHeight; }
function addLines(v,lines,cls){ const html=lines.map(l=>'<div class="ln'+(cls?' '+cls:(/^%|Invalid input|Incomplete input|Ambiguous input|Command rejected/.test(l)?' err':''))+'">'+(esc(l)||'')+'</div>').join(''); bufs[v].push(html);
  if(bufs[v].length>900) bufs[v].splice(0,bufs[v].length-700);
  if(v===ui.vendor){ termOut().insertAdjacentHTML('beforeend',html); scrollTerm(); } }
function echo(v,prompt,text){ const html='<div class="ln"><span class="pr">'+esc(prompt)+'</span>'+esc(text)+'</div>'; bufs[v].push(html); if(v===ui.vendor){ termOut().insertAdjacentHTML('beforeend',html); scrollTerm(); } }

async function submit(text,fast){
  const v=ui.vendor, d=devs[v]; const secret=!!(d.pending&&d.pending.secret);
  echo(v,promptOf(d),secret?'':text);
  if(!secret && text.trim()){ const h=ui.hist[v]; if(h[h.length-1]!==text) h.push(text); if(h.length>100) h.shift(); }
  histPos=-1;
  const res=runLine(d,text);
  if(res.delay){ setBusy(true); await sleep(fast?Math.min(res.delay,300):res.delay); setBusy(false); }
  addLines(v,res.lines);
  if(d.pending && d.pending.prompt.includes('\n') && !d.pending._shown){ d.pending._shown=true; addLines(v,d.pending.prompt.split('\n').slice(0,-1)); }
  afterCmd();
}
function setBusy(b){ busy=b; $('#term').classList.toggle('busy',b); }
function afterCmd(){ updatePrompt(); renderPorts(); refreshLab(); refreshNav(); save(); }
function helpNow(){
  const d=cur(); const inp=$('#termIn'); if(d.pending){ insertAtCursor('?'); return; }
  let text=inp.value, defs=VENDORS[d.vendor].defs(d), pre='';
  const m=text.match(/^(\s*do\s+)(.*)$/i); if(d.vendor==='cisco' && m && !['user','priv'].includes(d.mode)){ defs=C.priv; pre=m[1]; text=m[2]; }
  echo(ui.vendor,promptOf(d),pre+text+'?');
  const {items}=helpList(defs,text);
  if(!items.length) addLines(ui.vendor,[d.vendor==='cisco'?'% Unrecognized command':'Invalid input: '+text.trim().split(/\s+/).pop()]);
  else addLines(ui.vendor,items.map(([k,h])=>'  '+pad(k,26)+(h||'')),'');
  addLines(ui.vendor,['']);
}
function tabNow(){
  const d=cur(); const inp=$('#termIn'); if(d.pending) return;
  let text=inp.value, defs=VENDORS[d.vendor].defs(d), pre='';
  const m=text.match(/^(\s*do\s+)(.*)$/i); if(d.vendor==='cisco' && m && !['user','priv'].includes(d.mode)){ defs=C.priv; pre=m[1]; text=m[2]; }
  if(!text || /\s$/.test(text)) return;
  const {items,partial}=helpList(defs,text); const lits=[...new Set(items.map(i=>i[0]).filter(k=>k!=='<cr>' && !/^[<A-Z]/.test(k)))];
  if(!lits.length || partial==null) return;
  const base=pre+text.slice(0,text.length-partial.length);
  if(lits.length===1){ inp.value=base+lits[0]+' '; return; }
  let cp=lits[0]; for(const l of lits) while(!l.startsWith(cp)) cp=cp.slice(0,-1);
  if(cp.length>partial.length) inp.value=base+cp; else { echo(ui.vendor,promptOf(d),pre+text); addLines(ui.vendor,[lits.join('  ')]); }
}
function insertAtCursor(s){ const inp=$('#termIn'); const a=inp.selectionStart||inp.value.length; inp.value=inp.value.slice(0,a)+s+inp.value.slice(a); inp.selectionStart=inp.selectionEnd=a+s.length; }
function histMove(dir){ const h=ui.hist[ui.vendor]; if(!h.length) return; if(histPos===-1) histPos=h.length; histPos=Math.max(0,Math.min(h.length,histPos+dir)); $('#termIn').value=histPos>=h.length?'':h[histPos]; }
function ctrlZ(){ const d=cur(); if(d.vendor!=='cisco' || ['user','priv'].includes(d.mode)) return; echo(ui.vendor,promptOf(d),'^Z'); d.pending=null; d.mode='priv'; d.ctx=null; addLines(ui.vendor,[ts()+': %SYS-5-CONFIG_I: Configured from console by console']); afterCmd(); }
async function feedLines(lines,onProgress){
  sending=true; stopSend=false; let i=0;
  for(const l of lines){ if(stopSend) break; await submit(l.replace(/\t/g,'   '),true); i++; if(onProgress) onProgress(i,lines.length); await sleep(18); }
  sending=false; return i;
}
function setVendor(v){ if(ui.vendor===v) return; ui.vendor=v; histPos=-1; $('#termIn').value=''; renderTerm(); renderPorts(); if(view==='lab') renderLab(); if(view==='skicka') renderSend(); if(view==='sandlada') renderSandbox(); save(); }
function resetDevice(v){ devs[v]=DEVICES[v].factory(); welcome(v); if(v===ui.vendor) renderTerm(); afterCmd(); }

/* ---------- port-panel ---------- */
function renderPorts(){
  const d=cur(), e=eff(d); const chassis=isChassis(d);
  const cell=n=>{ const p=e.ports[n], info=portInfo(d,n); let cls='pt'+(chassis?' sm':''), st='', tip=(d.vendor==='cisco'?info.short:'Port '+info.short)+(p.desc?' – '+p.desc:'');
    if(p.trunk){ cls+=' trunk'; st='--c:'+(p.untagged!=null?vcol(p.untagged):'#9aa6b4'); tip+='\nTrunk/taggad: '+compress(p.tagged)+(p.untagged!=null?'\nOtaggad: '+p.untagged:'\nIngen otaggad VLAN'); }
    else if(p.untagged==null){ cls+=' none'; tip+='\nIngen VLAN'; }
    else { st='--c:'+vcol(p.untagged); tip+='\nVLAN '+p.untagged+(e.vlans[p.untagged]?' ('+e.vlans[p.untagged]+')':''); }
    if(p.disabled){ cls+=' off'; tip+='\nAvstängd'; }
    if(p.lag){ cls+=' lag'; tip+='\nLänkgrupp: '+(d.vendor==='cisco'?'Port-channel ':'Trk')+p.lag+(p.susp?' (suspended – andra VLAN-inställningar än gruppen)':''); }
    if(p.edge) tip+='\nÄndport (PortFast/admin-edge)'; if(p.bpdu) tip+='\nBPDU-skydd';
    const up=info.conn&&!p.disabled;
    return '<div class="'+cls+'" style="'+st+'" title="'+esc(tip)+'">'+info.p+'<i class="led'+(up?' on':'')+'"></i></div>'; };
  const pairs = ns => { const o=[]; for(let i=0;i<ns.length;i+=2){ o.push(ns[i]); if(ns[i+1]!=null) o.push(ns[i+1]); } return o; };
  const ids=Object.keys(e.vlans).map(Number).sort((a,b)=>a-b);
  const legend='<div class="legend">'+ids.map(id=>'<span><i style="--c:'+vcol(id)+'"></i>'+id+' '+esc(e.vlans[id])+'</span>').join('')+'<span><i class="t"></i>Trunk / taggad</span>'+(Object.keys(e.lag).length?'<span><i class="l"></i>Länkgrupp</span>':'')+'<span><i class="o"></i>Avstängd</span><span>● länk</span></div>';
  if(!chassis){
    const L=plist(d); const main=L.filter(n=>n<=24), sfp=L.filter(n=>n>24);
    $('#ports').innerHTML='<div class="sw"><div class="sw-name"><b>'+esc(e.hostname)+'</b>'+(d.vendor==='cisco'?'Catalyst 9200L':'Aruba 2930F')+'</div><div class="pgrid">'+pairs(main).map(cell).join('')+'</div><div class="pgrid sfp">'+pairs(sfp).map(cell).join('')+'</div></div>'+legend;
    return; }
  const hw=HW[d.hw.model], sl=d.hw.slots||{}, t=portTable(d);
  const rows=hw.slots.map(s=>{ const mid=sl[s]; const lbl=d.vendor==='cisco'?'Slot '+s:'Slot '+SLOTL(s);
    const okMods=Object.keys(MODS).filter(k=>MODS[k].v===d.vendor && (!hw.supSlots || !!MODS[k].sup===hw.supSlots.includes(s)));
    const sel='<select class="modsel" data-slot="'+s+'"><option value="">— Tom slot —</option>'+okMods.map(k=>'<option value="'+k+'"'+(k===mid?' selected':'')+'>'+esc(d.vendor==='cisco'?k+' · '+MODS[k].desc:MODS[k].desc)+'</option>').join('')+'</select>';
    const ns=t.list.filter(n=>t.info[n].slot===s);
    return '<div class="slot'+(mid?'':' empty')+(mid&&MODS[mid].sup?' sup':'')+'"><div class="slot-h"><b>'+lbl+'</b>'+sel+'</div>'+(mid?'<div class="pgrid">'+pairs(ns).map(cell).join('')+'</div>':'<div class="slot-empty">Tom – välj en modul i listan för att sätta i den</div>')+'</div>'; }).join('');
  $('#ports').innerHTML='<div class="chassis"><div class="chassis-h"><b>'+esc(e.hostname)+'</b> · '+esc(hw.model)+(d.vendor==='aruba'?' · Management Module J9827A':'')+'</div>'+rows+'</div>'+legend;
}
function onModuleChange(sel){
  const d=cur(); const r=hwSetModule(d,+sel.dataset.slot,sel.value||null);
  if(!r.ok){ toast(r.lines[0]||'Går inte'); renderPorts(); return; }
  if(r.lines.length) addLines(ui.vendor,r.lines,'');
  afterCmd();
}

/* ---------- navigering ---------- */
const VIEWS=['start','sandlada','skicka','generator','jamfor','guide'];
function route(){
  let h=(location.hash||'#start').slice(1); let m=h.match(/^labb-(\d)$/);
  $$('.view').forEach(v=>v.classList.remove('show'));
  let m2=h.match(/^labb-(\d+)$/); if(m2) m=m2;
  if(m && LABS[+m[1]-1]){ view='lab'; labIdx=+m[1]-1; const want=labDevFor(LABS[labIdx],ui.vendor); if(want!==ui.vendor){ ui.vendor=want; histPos=-1; } $('#v-lab').classList.add('show'); renderLab(); placeTerm('#labTermSlot'); }
  else { if(!VIEWS.includes(h)) h='start'; view=h; $('#v-'+h).classList.add('show');
    if(h==='start') renderStart(); if(h==='sandlada'){ renderSandbox(); placeTerm('#sandTermSlot'); } if(h==='skicka'){ renderSend(); placeTerm('#sendTermSlot'); } if(h==='generator') renderGen(); }
  $$('nav.side a:not(.back)').forEach(a=>a.classList.toggle('active',a.getAttribute('href')==='#'+(view==='lab'?'labb-'+(labIdx+1):view)));
  updatePaneTabs(); if(view==='lab') refreshLab();
  window.scrollTo(0,0);
}
function placeTerm(sel){ const slot=$(sel); if(slot && $('#termCard').parentElement!==slot) slot.appendChild($('#termCard')); renderTerm(); renderPorts(); }
function labStats(L,v){ v=labDevFor(L,v); const all=allEff(); const ts=visibleTasks(L,v); const done=ts.filter(t=>taskDone(t,devs[v],all)).length; return {done,total:ts.length}; }
function allEff(){ return {cisco:eff(devs.cisco),aruba:eff(devs.aruba)}; }
function refreshNav(){
  LABS.forEach((L,i)=>{ const el=$('#navpr-'+i); if(!el) return; const s=labStats(L,ui.vendor); el.textContent=s.done+'/'+s.total; el.classList.toggle('full',s.done===s.total); });
}

/* ---------- start ---------- */
function renderStart(){
  $('#labCards').innerHTML=LABS.map((L,i)=>{ const c=labStats(L,'cisco'), a=labStats(L,'aruba');
    const bar=(cls,lbl,s)=>'<div class="bar '+cls+'"><em>'+lbl+'</em><i><s style="width:'+(100*s.done/s.total)+'%"></s></i>'+s.done+'/'+s.total+'</div>';
    const bars = L.both ? bar('',' Båda',c) : L.devices.map(k=>bar(vendOf(k)==='cisco'?'c':'a',vLabel(k),labStats(L,k))).join('');
    return '<a class="card labcard'+(L.devices[0].endsWith('Core')?' core':'')+'" href="#labb-'+(i+1)+'"><span class="num">Labb '+(i+1)+(L.both?' · båda switcharna':L.devices[0].endsWith('Core')?' · core-switch':'')+'</span><b>'+esc(L.title)+'</b><p>'+esc(fill(L.intro,L.devices[0])).slice(0,150)+'…</p><div class="bars">'+bars+'</div></a>'; }).join('');
}

/* ---------- labb ---------- */
function cmdButtons(list){ return list.map(c=>'<button class="cmd" data-cmd="'+esc(c)+'">'+esc(c)+'</button>').join(''); }
function renderLab(){
  const L=LABS[labIdx], v=ui.vendor; const ts=visibleTasks(L,v);
  let h='<div class="crumbs">Labb '+(labIdx+1)+' av '+LABS.length+' · '+(L.both?'Cisco + Aruba':'<span class="pill '+(vendOf(v)==='cisco'?'c':'a')+'">'+DEVICES[v].model+'</span>')+'</div>';
  h+='<h1>'+esc(L.title)+'</h1><p class="lead">'+esc(fill(L.intro,v))+'</p>';
  if(!L.both) h+='<div class="notice">Du labbar på <b>'+esc(DEVICES[v].model)+'</b>. Växla tillverkare med knapparna ovanför terminalen – uppgifterna och tipsen följer med. Switcharna sparas, så labbarna bygger vidare på varandra.</div>';
  if(L.base) h+='<div class="notice">Labben bygger vidare på en färdig switch. Har du gjort labb 1–6 kan du börja direkt. Annars laddar du en färdig grundkonfiguration.<div class="row" style="margin-top:8px"><button class="btn sec sm" id="btnBase">Ladda grundkonfig på '+vLabel(v)+'</button></div></div>';
  if(L.broken) h+='<div class="notice w"><b>Starta här:</b> ladda in den trasiga konfigurationen. Den ersätter allt på '+vLabel(v)+'.<div class="row" style="margin-top:8px"><button class="btn warn sm" id="btnBroken">Ladda felkonfigurationen</button></div></div>';
  if(L.both) h+='<div class="notice">Har du gjort labb 1–6 på båda switcharna är det mesta redan klart. Annars kan du ladda en färdig grundkonfiguration på båda och sedan leta skillnader.<div class="row" style="margin-top:8px"><button class="btn sec sm" id="btnBoth">Ladda grundkonfig på båda switcharna</button></div></div>';
  h+='<div class="progress"><i><s id="labBar"></s></i><span id="labCount"></span></div><div class="done-banner" id="labDone">Snyggt! Alla uppgifter i labben är klara. '+(labIdx<LABS.length-1?'<a href="#labb-'+(labIdx+2)+'">Gå vidare till nästa labb →</a>':'')+'</div><ol class="tasks">';
  ts.forEach((t,i)=>{ const desc=t.d ? (typeof t.d==='string'?t.d:(t.d[v]||'')) : '';
    let cmds=''; if(L.both){ for(const vv of ['cisco','aruba']) if(t.s[vv]) cmds+='<div class="vh">'+(vv==='cisco'?'Cisco':'Aruba')+'</div>'+cmdButtons(t.s[vv]); }
    else cmds=cmdButtons(t.s[v]||[]);
    h+='<li data-i="'+i+'"><span class="chk">✓</span><div><b>'+esc(fill(t.t,v))+'</b>'+(desc?'<p>'+esc(fill(desc,v))+'</p>':'')+(cmds?'<details><summary>Tips – visa kommandon</summary><div class="cmds">'+cmds+'</div><p class="muted" style="font-size:12px">Klicka på en rad för att lägga den i terminalen.</p></details>':'')+'</div></li>'; });
  h+='</ol>';
  if(!L.both){ const all=ts.flatMap(t=>t.s[v]||[]); h+='<details class="card" style="margin-top:14px;padding:10px 14px"><summary>Visa hela facit för '+vLabel(v)+'</summary><pre>'+esc(all.join('\n'))+'</pre></details>'; }
  h+='<div class="lab-nav">'+(labIdx>0?'<a class="btn sec sm" href="#labb-'+labIdx+'">← '+esc(LABS[labIdx-1].title)+'</a>':'<span></span>')+(labIdx<LABS.length-1?'<a class="btn sec sm" href="#labb-'+(labIdx+2)+'">'+esc(LABS[labIdx+1].title)+' →</a>':'')+'</div>';
  $('#labLeft').innerHTML=h; refreshLab();
  const b=$('#btnBroken'); if(b) b.onclick=()=>confirmBox('Ladda felkonfigurationen på '+DEVICES[v].model+'? Allt som finns på switchen nu ersätts.',()=>{ const d=DEVICES[v].factory(); applyConfig(d,labConfigFor(v)); applyConfig(d,BROKEN[v]); d.flags={shows:{},broken:true}; devs[v]=d; welcome(v); sys(v,'Felkonfigurationen är inläst och sparad. Användarna klagar – börja felsöka med show-kommandon.'); renderTerm(); afterCmd(); });
  const ba=$('#btnBase'); if(ba) ba.onclick=()=>confirmBox('Ladda grundkonfigurationen (från generatorn) på '+DEVICES[v].model+'? Det som finns på switchen nu ersätts.',()=>{ const d=DEVICES[v].factory(); applyConfig(d,labConfigFor(v)); d.flags={shows:{}}; devs[v]=d; welcome(v); sys(v,'Grundkonfigurationen är inläst. '+(v==='cisco'?'Logga in i #-läget med enable och lösenordet Labb123!':'')); renderTerm(); afterCmd(); });
  const bb=$('#btnBoth'); if(bb) bb.onclick=()=>confirmBox('Ladda grundkonfigurationen (från generatorn) på båda switcharna? Det som finns nu ersätts.',()=>{ for(const vv of ['cisco','aruba']){ const d=DEVICES[vv].factory(); applyConfig(d,labConfigFor(vv)); d.flags={shows:{}}; devs[vv]=d; welcome(vv); sys(vv,'Grundkonfigurationen är inläst.'); } renderTerm(); afterCmd(); });
}
function refreshLab(){
  if(view!=='lab') return; const L=LABS[labIdx], v=ui.vendor, all=allEff(); const ts=visibleTasks(L,v); let done=0;
  ts.forEach((t,i)=>{ const ok=taskDone(t,devs[v],all); if(ok) done++; const li=$('#labLeft li[data-i="'+i+'"]'); if(li) li.classList.toggle('done',ok); });
  const bar=$('#labBar'); if(bar){ bar.style.width=(100*done/ts.length)+'%'; $('#labCount').textContent=done+' / '+ts.length; $('#labDone').classList.toggle('show',done===ts.length); }
  const key=labIdx+v; if(lastDone.key===key && done>lastDone.n) toast(done===ts.length?'✓ Labben är klar!':'✓ Uppgift klar'); lastDone={key,n:done};
  renderPaneTask(L,v,ts,all,done);
}

/* ---------- mobil: växla mellan text och terminal ---------- */
let lastDone={key:'',n:0};
const narrow = () => window.innerWidth<=1100;
function setPane(term){ document.body.classList.toggle('pane-term',!!term); $$('#paneTabs button').forEach(b=>b.classList.toggle('on',(b.dataset.pane==='term')===!!term)); if(term) scrollTerm(); if(narrow()) window.scrollTo(0,0); }
function updatePaneTabs(){ const two=['lab','sandlada','skicka'].includes(view); document.body.classList.toggle('twopane',two); $('#paneText').textContent=view==='lab'?'Uppgifter':view==='skicka'?'Konfiguration':'Tips'; if(view!=='lab') $('#paneTask').innerHTML=''; setPane(false); }
function renderPaneTask(L,v,ts,all,done){ // aktuell uppgift ovanför terminalen
  $('#paneText').textContent='Uppgifter '+done+'/'+ts.length;
  const i=ts.findIndex(t=>!taskDone(t,devs[v],all)); const box=$('#paneTask'); const open=box.dataset.i===labIdx+v+i && !!$('details[open]',box); box.dataset.i=labIdx+v+i;
  if(i<0){ box.innerHTML='<b>✓ Alla uppgifter i labben är klara</b>'; return; } const t=ts[i]; let cmds='';
  if(L.both){ for(const vv of ['cisco','aruba']) if(t.s[vv]) cmds+='<div class="vh">'+(vv==='cisco'?'Cisco':'Aruba')+'</div>'+cmdButtons(t.s[vv]); } else cmds=cmdButtons(t.s[v]||[]);
  box.innerHTML='<span class="muted">Uppgift '+(i+1)+' av '+ts.length+'</span><b>'+esc(fill(t.t,v))+'</b>'+(cmds?'<details'+(open?' open':'')+'><summary>Tips – visa kommandon</summary><div class="cmds">'+cmds+'</div></details>':''); }

/* ---------- sandlåda ---------- */
const CHIPS={
  cisco:['enable','configure terminal','show running-config','show vlan brief','show interfaces status','show interfaces trunk','show ip interface brief','show running-config | section interface','show interfaces gi1/0/1 switchport','show mac address-table','show cdp neighbors','show etherchannel summary','show logging','do show vlan brief','default interface gi1/0/5','reload'],
  aruba:['configure','show running-config','show vlans','show vlans 10','show vlans ports 25 detail','show interfaces brief','show ip','show mac-address','show lldp info remote-device','show trunks','show logging','show running-config | include vlan','show spanning-tree','interface 5','vlan 10','reload'],
  ciscoCore:['enable','show module','show interfaces status','show ip route','show ip arp','show cdp neighbors','configure terminal','interface range te2/0/1-4','interface vlan 10','ip routing','ip route 0.0.0.0 0.0.0.0 192.168.99.254','show running-config | section interface Vlan'],
  arubaCore:['show modules','show interfaces brief','show ip route','show arp','show lldp info remote-device','configure','vlan 10 tagged B1-B4','vlan 10 ip address 192.168.10.1/24','ip routing','ip route 0.0.0.0/0 192.168.99.254','show vlans ports B1 detail','show running-config'],
};
function renderSandbox(){ $('#sandChips').innerHTML=(CHIPS[ui.vendor]||[]).map(c=>'<button data-cmd="'+esc(c)+'">'+esc(c)+'</button>').join(''); }

/* ---------- skicka konfiguration ---------- */
const SNIPS={
  cisco:[
    ['Grundkonfiguration (från generatorn)',()=>genCisco(ui.gen)],
    ['Nytt VLAN 50 ut på upplänken','configure terminal\nvlan 50\n name WIFI\n exit\ninterface gi1/1/1\n switchport trunk allowed vlan add 50\n exit\nend\nwrite memory'],
    ['Flytta port 5 till gäst-VLAN','configure terminal\ninterface gi1/0/5\n description PC-RECEPTION\n switchport mode access\n switchport access vlan 20\n exit\nend\nwrite memory'],
    ['Nollställ och parkera port 12','configure terminal\ndefault interface gi1/0/12\ninterface gi1/0/12\n description OANVAND\n switchport mode access\n switchport access vlan 999\n shutdown\n exit\nend\nwrite memory'],
    ['Ta bort VLAN 40 helt','configure terminal\ninterface gi1/1/1\n switchport trunk allowed vlan remove 40\n exit\nno vlan 40\nend\nwrite memory'],
  ],
  aruba:[
    ['Grundkonfiguration (från generatorn)',()=>genAruba(ui.gen)],
    ['Nytt VLAN 50 ut på upplänken','configure\nvlan 50\n   name "WIFI"\n   tagged 25\n   exit\nwrite memory'],
    ['Flytta port 5 till gäst-VLAN','configure\nvlan 20 untagged 5\ninterface 5 name "PC-RECEPTION"\nwrite memory'],
    ['Parkera port 12','configure\nvlan 999 untagged 12\ninterface 12\n   name "OANVAND"\n   disable\n   exit\nwrite memory'],
    ['Ta bort VLAN 40 helt','configure\nno vlan 40\nwrite memory'],
  ],
  ciscoCore:[
    ['Nytt VLAN 50 med gateway och nedlänkar','configure terminal\nvlan 50\n name WIFI\n exit\ninterface vlan 50\n ip address 192.168.50.1 255.255.255.0\n no shutdown\n exit\ninterface range te2/0/1-4\n switchport trunk allowed vlan add 50\n exit\nend\nwrite memory'],
    ['Standardroute mot brandväggen','configure terminal\nip routing\nip route 0.0.0.0 0.0.0.0 192.168.99.254\nend\nwrite memory'],
    ['Ny nedlänk på Te2/0/5','configure terminal\ninterface te2/0/5\n description TILL-ACCESS-5\n switchport mode trunk\n switchport trunk allowed vlan 10,20,30,99\n switchport nonegotiate\n no shutdown\n exit\nend\nwrite memory'],
  ],
  arubaCore:[
    ['Nytt VLAN 50 med gateway och nedlänkar','configure\nvlan 50\n   name "WIFI"\n   tagged B1-B4\n   ip address 192.168.50.1/24\n   exit\nwrite memory'],
    ['Standardroute mot brandväggen','configure\nip routing\nip route 0.0.0.0/0 192.168.99.254\nwrite memory'],
    ['Ny nedlänk på B5','configure\nvlan 10 tagged B5\nvlan 20 tagged B5\nvlan 30 tagged B5\nvlan 99 tagged B5\nvlan 1\n   no untagged B5\n   exit\ninterface B5 name "TILL-ACCESS-5"\nwrite memory'],
  ],
};
function renderSend(){
  const v=ui.vendor; $('#sendVendor').innerHTML='Skickas till <span class="pill '+(vendOf(v)==='cisco'?'c':'a')+'">'+DEVICES[v].model+'</span> – byt med knapparna ovanför terminalen.';
  $('#sendText').value=ui.send[v]||'';
  $('#snipSel').innerHTML='<option value="">Ladda ett exempel…</option>'+(SNIPS[v]||[]).map((s,i)=>'<option value="'+i+'">'+esc(s[0])+'</option>').join('');
}

/* ---------- generator ---------- */
function renderGen(){
  const g=ui.gen;
  const f=(k,l,ph)=>'<label class="f">'+l+'<input type="text" data-g="'+k+'" value="'+esc(g[k]??'')+'" placeholder="'+(ph||'')+'"></label>';
  $('#genForm').innerHTML='<div class="fgrid">'+f('host','Värdnamn')+f('user','Admin-användare')+f('pass','Admin-lösenord')+f('domain','Domännamn (Cisco/SSH)')+f('banner','Banner')+
    f('mgmtVlan','Management-VLAN')+f('ip','Management-IP')+f('mask','Nätmask')+f('gw','Standardgateway')+f('ntp','NTP-server')+f('uplink','Upplänksport (25–28)')+f('park','Parkerings-VLAN (portar stängs av)')+'</div>'+
    '<h3>VLAN och portar</h3><div class="tablewrap"><table class="vtab"><tr><th style="width:90px">ID</th><th>Namn</th><th>Accessportar (t.ex. 1-8)</th><th style="width:90px">Upplänk</th><th style="width:40px"></th></tr>'+
    g.vlans.map((v,i)=>'<tr><td><input type="text" data-vi="'+i+'" data-vk="id" value="'+v.id+'"></td><td><input type="text" data-vi="'+i+'" data-vk="name" value="'+esc(v.name)+'"></td><td><input type="text" data-vi="'+i+'" data-vk="ports" value="'+esc(v.ports)+'"></td><td style="text-align:center"><input type="checkbox" data-vi="'+i+'" data-vk="up" '+(v.up?'checked':'')+'></td><td><button class="btn sec sm" data-del="'+i+'" title="Ta bort">✕</button></td></tr>').join('')+
    '</table></div><div class="row" style="margin-top:8px"><button class="btn sec sm" id="genAdd">+ Lägg till VLAN</button><button class="btn sec sm" id="genReset">Återställ exemplet</button></div>'+
    '<h3>Säkerhet och förfining</h3><div class="chkrow">'+[['ssh','Bara SSH (ingen Telnet)'],['edge','PortFast/admin-edge + BPDU-skydd på accessportar'],['shut','Stäng av parkerade portar'],['spe','Kryptera lösenord (Cisco)'],['stp','Rapid spanning tree'],['tz','Svensk tidszon'],['ntp','NTP-tidssynk']].map(([k,l])=>'<label><input type="checkbox" data-o="'+k+'" '+(g.opt[k]?'checked':'')+'> '+l+'</label>').join('')+'</div>';
  renderGenOut();
}
function genWarnings(g){
  const w=[]; if(!ipOk(g.ip)) w.push('Management-IP är ogiltig.'); if(!maskOk(g.mask)) w.push('Nätmasken är ogiltig.'); if(g.gw && !ipOk(g.gw)) w.push('Gatewayen är ogiltig.');
  if(ipOk(g.ip)&&maskOk(g.mask)&&ipOk(g.gw)&&!sameNet(g.ip,g.gw,g.mask)) w.push('Gatewayen ligger inte i samma nät som management-IP:n.');
  const up=+g.uplink; if(!(up>=1&&up<=NPORTS)) w.push('Upplänksporten måste vara 1–28.');
  const seen={}; g.vlans.forEach(v=>{ if(!(v.id>=2&&v.id<=4094)) w.push('VLAN-ID '+v.id+' är ogiltigt (2–4094).'); if(/[åäöÅÄÖ\s]/.test(v.name)) w.push('Undvik å, ä, ö och mellanslag i VLAN-namnet "'+v.name+'".');
    if(v.ports && !parseNumList(v.ports,1,NPORTS)) w.push('Portlistan "'+v.ports+'" för VLAN '+v.id+' är ogiltig.');
    (parseNumList(v.ports||'',1,NPORTS)||[]).forEach(n=>{ if(n===up) w.push('Port '+n+' är upplänk och kan inte vara accessport i VLAN '+v.id+'.'); else if(seen[n]) w.push('Port '+n+' finns i både VLAN '+seen[n]+' och '+v.id+'.'); else seen[n]=v.id; }); });
  if(!g.vlans.some(v=>v.id===+g.mgmtVlan)) w.push('Management-VLAN '+g.mgmtVlan+' finns inte i VLAN-listan.');
  return w;
}
function renderGenOut(){ const g=ui.gen; const w=genWarnings(g);
  $('#genWarn').innerHTML=w.length?'<div class="warnlist">⚠ '+w.map(esc).join('<br>⚠ ')+'</div>':'';
  $('#genCisco').textContent=genCisco(g); $('#genAruba').textContent=genAruba(g); }

/* ---------- jämförelse ---------- */
const CMP=[
 ['Grund'],
 ['Gå till konfigurationsläge','enable\nconfigure terminal','configure'],
 ['Värdnamn','hostname SW1','hostname "SW1"'],
 ['Admin-konto','username admin privilege 15 secret X\nenable secret X','password manager user-name admin plaintext X'],
 ['Banner','banner motd #Text#','banner motd "Text"'],
 ['Tidszon','clock timezone CET 1 0','time timezone 60'],
 ['Spara','write memory\n(copy running-config startup-config)','write memory'],
 ['Kör show från konfigläge','do show vlan brief','show vlans   (fungerar direkt)'],
 ['VLAN och portar'],
 ['Skapa VLAN med namn','vlan 10\n name PERSONAL','vlan 10 name "PERSONAL"'],
 ['Accessport','interface gi1/0/1\n switchport mode access\n switchport access vlan 10','vlan 10 untagged 1'],
 ['Flera portar','interface range gi1/0/1-8','vlan 10 untagged 1-8\ninterface 1-8'],
 ['Trunk / taggad port','interface gi1/1/1\n switchport mode trunk\n switchport trunk allowed vlan 10,20','vlan 10 tagged 25\nvlan 20 tagged 25'],
 ['Lägg till VLAN på trunk','switchport trunk allowed vlan add 30\n(utan "add" ersätts listan!)','vlan 30 tagged 25'],
 ['Native / otaggad VLAN','switchport trunk native vlan 99','vlan 99 untagged 25'],
 ['Ingen VLAN 1 på upplänken','håll VLAN 1 utanför allowed-listan','vlan 1\n no untagged 25'],
 ['Länkaggregering (LACP)','interface range gi1/1/1-2\n channel-group 1 mode active\ninterface port-channel 1\n switchport mode trunk\n switchport trunk allowed vlan 10,20','trunk 25-26 trk1 lacp\nvlan 10 tagged trk1\nvlan 20 tagged trk1'],
 ['Röst-VLAN (IP-telefoner)','switchport voice vlan 50','vlan 50 voice\nvlan 50 tagged 1-20'],
 ['Portbeskrivning','description PC-1','interface 1 name "PC-1"'],
 ['Stäng av / slå på port','shutdown\nno shutdown','interface 21 disable\ninterface 21 enable'],
 ['Återställ en port','default interface gi1/0/5','(ta bort inställningarna med no-kommandon)'],
 ['Management och säkerhet'],
 ['Management-IP','interface vlan 99\n ip address 192.168.99.10 255.255.255.0\n no shutdown','vlan 99 ip address 192.168.99.11/24'],
 ['Standardgateway','ip default-gateway 192.168.99.1','ip default-gateway 192.168.99.1'],
 ['Bara SSH','ip domain-name lab.local\ncrypto key generate rsa modulus 2048\nip ssh version 2\nline vty 0 15\n login local\n transport input ssh','crypto key generate ssh\nip ssh\nno telnet-server'],
 ['Timeout för inaktiva','line vty 0 15\n exec-timeout 10 0','console idle-timeout 600'],
 ['Spanning tree på','(Rapid PVST+ är på från fabrik)\nspanning-tree mode rapid-pvst','spanning-tree   (AV från fabrik!)'],
 ['PortFast / ändport','spanning-tree portfast','spanning-tree 1-20 admin-edge-port'],
 ['BPDU guard','spanning-tree bpduguard enable','spanning-tree 1-20 bpdu-protection'],
 ['Portsäkerhet (högst 2 datorer)','switchport port-security maximum 2\nswitchport port-security','port-security 1-20 learn-mode static address-limit 2 action send-disable'],
 ['Skydd mot falska DHCP-servrar','ip dhcp snooping\nip dhcp snooping vlan 10,20\ninterface gi1/1/1\n ip dhcp snooping trust','dhcp-snooping\ndhcp-snooping vlan 10 20\ndhcp-snooping trust 25'],
 ['Loopskydd på ändportar','storm-control broadcast level 5','loop-protect 1-20'],
 ['Skicka loggen till en server','logging host 192.168.99.5','logging 192.168.99.5'],
 ['LLDP (hitta grannar)','lldp run   (AV från fabrik)','lldp run   (PÅ från fabrik)'],
 ['NTP','ntp server 192.168.99.1','sntp unicast\nsntp server priority 1 192.168.99.1\ntimesync sntp'],
 ['Core-switchar och moduler'],
 ['Modell i labbet','Catalyst 9407R (7 slots, supervisor i slot 3–4)','Aruba 5406R zl2 (6 slots A–F)'],
 ['Portnamn i chassi','Gi1/0/5 = slot 1, port 5\nTe2/0/1 = slot 2, port 1 (10G)','A5 = slot A, port 5\nB1 = slot B, port 1'],
 ['Portintervall','interface range te2/0/1-4','vlan 10 tagged B1-B4\ninterface B1-B4'],
 ['Visa moduler','show module','show modules'],
 ['Routing mellan VLAN','ip routing','ip routing'],
 ['Gateway för ett VLAN','interface vlan 10\n ip address 192.168.10.1 255.255.255.0\n no shutdown','vlan 10 ip address 192.168.10.1/24'],
 ['Standardroute','ip route 0.0.0.0 0.0.0.0 192.168.99.254','ip route 0.0.0.0/0 192.168.99.254'],
 ['Routingtabell','show ip route','show ip route'],
 ['Verifiera'],
 ['Hela konfigurationen','show running-config','show running-config'],
 ['VLAN-översikt','show vlan brief','show vlans'],
 ['Portar i ett VLAN','show vlan id 10','show vlans 10'],
 ['Trunkar','show interfaces trunk','show vlans ports 25 detail'],
 ['Portstatus','show interfaces status','show interfaces brief'],
 ['Vilken port sitter datorn i?','show mac address-table','show mac-address'],
 ['Vilken switch sitter i andra änden?','show cdp neighbors\nshow lldp neighbors','show lldp info remote-device'],
 ['IP till MAC','show ip arp','show arp'],
 ['Länkgrupper','show etherchannel summary','show trunks\nshow lacp'],
 ['Fel på en port','show interfaces counters errors','show interfaces 5'],
 ['Loggen','show logging','show logging -r'],
 ['IP-adresser','show ip interface brief','show ip'],
 ['Filtrera utdata','show running-config | include vlan\nshow running-config | section interface','show running-config | include vlan'],
];
function renderCmp(){ $('#cmpTable').innerHTML='<tr><th>Uppgift</th><th>Cisco IOS-XE</th><th>Aruba AOS-S (2930F)</th></tr>'+CMP.map(r=>r.length===1?'<tr class="grp"><td colspan="3">'+esc(r[0])+'</td></tr>':'<tr><td>'+esc(r[0])+'</td><td><code>'+esc(r[1])+'</code></td><td><code>'+esc(r[2])+'</code></td></tr>').join(''); }

/* ---------- små hjälpare ---------- */
function toast(t){ const el=$('#toast'); el.textContent=t; el.classList.add('show'); clearTimeout(el._t); el._t=setTimeout(()=>el.classList.remove('show'),1600); }
async function copyText(t){ try{ await navigator.clipboard.writeText(t); toast('Kopierat!'); }catch(e){ toast('Kunde inte kopiera – markera texten och kopiera manuellt'); } }
let confirmCb=null;
function confirmBox(text,cb){ $('#modalText').textContent=text; confirmCb=cb; $('#modal').classList.add('show'); }

/* ---------- start ---------- */
function init(){
  const had=load(); DEVKEYS.forEach(welcome);
  if(had) DEVKEYS.forEach(k=>sys(k,'Din tidigare labbsession är återställd.'));
  $('#navLabs').innerHTML=LABS.map((L,i)=>(i>0&&L.devices[0].endsWith('Core')&&!LABS[i-1].devices[0].endsWith('Core')?'<div class="sec">Core-labbar</div>':'')+'<a class="labl" href="#labb-'+(i+1)+'"><span class="ic">'+(i+1)+'</span>'+esc(L.title)+'<span class="pr" id="navpr-'+i+'"></span></a>').join('');
  renderCmp();
  const inp=$('#termIn');
  inp.addEventListener('keydown',e=>{
    if(busy && e.key!=='Tab'){ e.preventDefault(); return; }
    if(e.key==='Enter'){ e.preventDefault(); const t=inp.value; inp.value=''; submit(t); }
    else if(e.key==='Tab'){ e.preventDefault(); tabNow(); }
    else if(e.key==='?' && !(cur().pending)){ e.preventDefault(); helpNow(); }
    else if(e.key==='ArrowUp'){ e.preventDefault(); histMove(-1); }
    else if(e.key==='ArrowDown'){ e.preventDefault(); histMove(1); }
    else if(e.ctrlKey && (e.key==='z'||e.key==='Z')){ e.preventDefault(); inp.value=''; ctrlZ(); }
    else if(e.ctrlKey && (e.key==='c'||e.key==='C') && !window.getSelection().toString()){ e.preventDefault(); echo(ui.vendor,promptOf(cur()),inp.value+'^C'); inp.value=''; cur().pending=null; updatePrompt(); }
  });
  inp.addEventListener('paste',e=>{ const t=(e.clipboardData||window.clipboardData).getData('text'); if(t && /\n/.test(t.trim())){ e.preventDefault(); const lines=(inp.value+t).replace(/\r/g,'').split('\n'); if(lines[lines.length-1]==='') lines.pop(); inp.value=''; feedLines(lines); } });
  $('#term').addEventListener('click',()=>{ if(!window.getSelection().toString()) inp.focus(); });
  $('#vendorSeg').innerHTML=DEVKEYS.map(k=>'<button data-v="'+k+'" data-vendor="'+vendOf(k)+'">'+esc(vLabel(k))+'</button>').join('');
  $$('#vendorSeg button').forEach(b=>b.onclick=()=>setVendor(b.dataset.v));
  $('#ports').addEventListener('change',e=>{ if(e.target.classList.contains('modsel')) onModuleChange(e.target); });
  $('#btnClear').onclick=()=>{ bufs[ui.vendor]=[]; renderTerm(); };
  $('#btnReset').onclick=()=>confirmBox('Fabriksåterställ '+DEVICES[ui.vendor].model+'? Modulerna i chassit sitter kvar. Både running- och startup-config raderas.',()=>resetDevice(ui.vendor));
  $$('.term-keys button').forEach(b=>b.onclick=()=>{ const k=b.dataset.k; if(k==='tab') tabNow(); else if(k==='?') helpNow(); else if(k==='up') histMove(-1); else if(k==='down') histMove(1); else if(k==='cz') ctrlZ(); else if(k==='enter'){ const t=inp.value; inp.value=''; submit(t); } inp.focus(); });
  document.addEventListener('click',e=>{ const c=e.target.closest('[data-cmd]'); if(c){ const t=c.dataset.cmd; inp.value=t.replace(/\s{3,}\(.*\)$/,''); if(narrow()) setPane(true); inp.focus(); } });
  $$('#paneTabs button').forEach(b=>b.onclick=()=>{ setPane(b.dataset.pane==='term'); if(b.dataset.pane==='term') inp.focus(); });
  $('#modalYes').onclick=()=>{ $('#modal').classList.remove('show'); if(confirmCb) confirmCb(); confirmCb=null; };
  $('#modalNo').onclick=()=>{ $('#modal').classList.remove('show'); confirmCb=null; };
  // skicka
  $('#sendText').addEventListener('input',e=>{ ui.send[ui.vendor]=e.target.value; save(); });
  $('#snipSel').onchange=e=>{ const s=(SNIPS[ui.vendor]||[])[+e.target.value]; if(s){ const t=typeof s[1]==='function'?s[1]():s[1]; ui.send[ui.vendor]=t; $('#sendText').value=t; save(); } e.target.value=''; };
  $('#btnSend').onclick=async()=>{ if(sending) return; const lines=$('#sendText').value.replace(/\r/g,'').split('\n'); while(lines.length && !lines[lines.length-1].trim()) lines.pop(); if(!lines.length){ toast('Inget att skicka'); return; }
    if(narrow()) setPane(true);
    $('#btnSend').disabled=true; $('#btnStop').disabled=false; const n=await feedLines(lines,(i,t)=>{ $('#sendProg').textContent='Skickat '+i+' av '+t+' rader'; });
    $('#btnSend').disabled=false; $('#btnStop').disabled=true; const errs=bufs[ui.vendor].slice(-400).join('').match(/class="ln err"/g); $('#sendProg').textContent='Klart: '+n+' rader skickade. Granska utdata i terminalen efter felrader (rött).'; };
  $('#btnStop').onclick=()=>{ stopSend=true; };
  $('#btnGetRun').onclick=()=>{ const t=VENDORS[cur().vendor].run(cur(),true).join('\n'); const pre=cur().vendor==='cisco'?'enable\nconfigure terminal\n':'configure\n'; ui.send[ui.vendor]=pre+t; $('#sendText').value=pre+t; save(); toast('Running-config hämtad'); };
  $('#btnClearSend').onclick=()=>{ ui.send[ui.vendor]=''; $('#sendText').value=''; save(); };
  $('#btnCopySend').onclick=()=>copyText($('#sendText').value);
  // generator
  $('#genForm').addEventListener('input',e=>{ const t=e.target, g=ui.gen;
    if(t.dataset.g){ g[t.dataset.g]=['mgmtVlan','uplink','park'].includes(t.dataset.g)?(parseInt(t.value,10)||0):t.value; }
    else if(t.dataset.vi!=null){ const v=g.vlans[+t.dataset.vi]; const k=t.dataset.vk; v[k]= k==='up'?t.checked : k==='id'?(parseInt(t.value,10)||0) : t.value; }
    else if(t.dataset.o){ g.opt[t.dataset.o]=t.checked; }
    renderGenOut(); save(); });
  $('#genForm').addEventListener('click',e=>{ const d=e.target.closest('[data-del]'); if(d){ ui.gen.vlans.splice(+d.dataset.del,1); renderGen(); save(); }
    if(e.target.id==='genAdd'){ const ids=ui.gen.vlans.map(v=>v.id); let n=50; while(ids.includes(n)) n+=10; ui.gen.vlans.splice(ui.gen.vlans.length-2<0?0:ui.gen.vlans.length,0,{id:n,name:'NYTT',ports:'',up:true}); renderGen(); save(); }
    if(e.target.id==='genReset'){ ui.gen=JSON.parse(JSON.stringify(GEN_DEFAULT)); renderGen(); save(); } });
  $$('[data-copy]').forEach(b=>b.onclick=()=>copyText($('#'+b.dataset.copy).textContent));
  $$('[data-tosim]').forEach(b=>b.onclick=()=>{ const v=b.dataset.tosim; ui.send[v]=$(v==='cisco'?'#genCisco':'#genAruba').textContent; ui.vendor=v; save(); location.hash='#skicka'; });
  window.addEventListener('hashchange',route);
  window.addEventListener('pagehide',saveNow); document.addEventListener('visibilitychange',()=>{ if(document.visibilityState==='hidden') saveNow(); });
  route(); refreshNav();
}
if(typeof document!=='undefined') document.addEventListener('DOMContentLoaded',init);
