// Kör: node tests/labs.test.js — kontrollerar att alla labbars facit och generatorns konfiguration fungerar i motorn.
const fs=require('fs'), path=require('path');
const src=f=>fs.readFileSync(path.join(__dirname,'..','src',f),'utf8').replace(/\nif\(typeof module[^\n]*\n/,'\n');
eval(src('engine.js')+src('labs.js')+'\n;globalThis.X={VENDORS,runLine,eff,LABS,BROKEN,labConfigFor,visibleTasks,taskDone,applyConfig};');
const {VENDORS,runLine,LABS,visibleTasks,taskDone,applyConfig,labConfigFor,BROKEN,eff}=X;
let fail=0; const ok=(c,msg)=>{ if(!c){ fail++; console.error('FEL: '+msg); } };
const ERR=/Invalid|Incomplete|Ambig|reject|%Error|not found/i;
const run=(d,c,tag)=>{ const r=runLine(d,c); const bad=r.lines.filter(x=>ERR.test(x)); ok(!bad.length,tag+' "'+c+'" -> '+bad.join(' | ')); if(d.pending) runLine(d,''); };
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
if(fail){ console.error(fail+' fel'); process.exit(1); } console.log('Alla tester OK');
