const fs=require('fs'),vm=require('vm'),path=require('path');
global.App={};global.window=global;global.document={};global.localStorage={getItem(){return null},setItem(){}};
vm.runInThisContext(fs.readFileSync('js/lecteur.js','utf8'));
const L=globalThis.Lecteur;
const flat=t=>typeof t==='string'?t:Array.isArray(t)?t.map(x=>typeof x==='string'?x:x.text||'').join(''):'';
const dayKey=ms=>new Date(ms).toLocaleDateString('fr-CA',{timeZone:'Europe/Paris'}).replace(/-/g,'');
const EX='C:/Users/Vinc/ExportTelegram/exports';
const an={};const cp=require('child_process');
const getA=k=>{if(an[k]!==undefined)return an[k];let v=null;try{const h=cp.execSync(`git log --diff-filter=A --format=%H -- en-ligne/${k}.json`,{encoding:'utf8'}).trim().split(/\s+/).pop();if(h)v=JSON.parse(cp.execSync(`git show ${h}:en-ligne/${k}.json`,{encoding:'utf8',maxBuffer:1e9}));}catch(e){}return an[k]=v;};
const out=[];let nmsg=0;
for(const dir of fs.readdirSync(EX)){
  const f=path.join(EX,dir,'messages.json');if(!fs.existsSync(f))continue;
  for(const m of JSON.parse(fs.readFileSync(f,'utf8'))){
    const txt=flat(m.texte);if(!txt||!m.date)continue;const at=Date.parse(m.date);
    const d=getA(dayKey(at));if(!d)continue;nmsg++;
    let legs;try{legs=L.lireMessage(d,txt,at)}catch(e){out.push({dir,at,err:String(e),txt:txt.slice(0,200)});continue}
    out.push({dir:dir.slice(0,18),day:dayKey(at),txt,legs:legs.map(l=>({line:(l.line||'').slice(0,110),label:l.label,match:l.match,v:l.v,why:l.why,odd:l.odd,combo:l.combo&&1}))});
  }
}
fs.writeFileSync(process.argv[2],JSON.stringify(out));console.log('messages rejoués',nmsg,'résultats',out.length);
