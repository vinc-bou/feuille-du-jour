const DEFAULT_SOURCE = 'https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard';
const key = 'procureur-v1';
let state = JSON.parse(localStorage.getItem(key) || '{}');
state.settings ||= { minOdd: 1.60, bankroll: 100, stakePct: 2, source: DEFAULT_SOURCE };
state.ledger ||= [];
// Registre automatique : une sélection doit être figée avant le match pour être mesurable.
state.archive ||= [];
state.dismissed ||= [];
state.snapshot ||= null;

const $ = s => document.querySelector(s);
const fmt = n => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2, minimumFractionDigits: 2 }).format(Number(n));
const pct = n => `${Math.round(Number(n) * 100)} %`;
const save = () => localStorage.setItem(key, JSON.stringify(state));
const date = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
$('#today').textContent = date;

function setSource(text, on = false) { $('#source-state').textContent = text; document.querySelector('.pulse').classList.toggle('on', on); }
function oddOf(b) { return Number(b.wx || b.odd || (b.p ? 1 / b.p : 0)); }
function candidate(b) {
  const odd = oddOf(b), notes = b.notes || [], a = b.a || {};
  const conf = Number(b.conf || 0), p = Number(b.p || 0);
  let issues = [];
  if (odd < state.settings.minOdd) issues.push('Cote sous votre seuil');
  if (conf < .60) issues.push('Confiance insuffisante');
  if (notes.some(n => /piège|trap/i.test(n))) issues.push('Match identifié comme piège');
  if (a.analysisType === 'marche') issues.push('Analyse marché sans historique détaillé');
  if (odd >= 5) issues.push('Cote longue : jamais proposée sans validation historique');
  if (Number.isFinite(Number(b.marketProb)) && Math.abs(p-Number(b.marketProb)) > .10) issues.push('Écart modèle / marché trop élevé : vérification nécessaire');
  const score = p * 100 + conf * 20 - issues.length * 24;
  return { ...b, odd, conf, p, issues, score, status: !issues.length && conf >= .67 ? 'validé' : !notes.some(n => /piège/i.test(n)) ? 'surveillance' : 'écarté' };
}
function allBets() {
  const snap = state.snapshot;
  if (!snap) return [];
  const analyses = snap.analyses || [];
  const raw = [...(snap.top || []), ...(snap.others || [])].map(x => ({ ...x, a: x.a || analyses[x.ai] })).filter(x => x && x.label && x.p);
  const seen = new Set();
  return raw.map(candidate).filter(b => { const id = b.id || `${b.label}|${b.matchName}`; if (seen.has(id)) return false; seen.add(id); return true; });
}
function selections() { const best=new Map(); allBets().filter(b=>b.status==='validé'&&b.odd>=state.settings.minOdd&&!state.dismissed.includes(b.id)).forEach(b=>{const prior=best.get(b.matchName);if(!prior||b.score>prior.score)best.set(b.matchName,b)});return [...best.values()].sort((a,b)=>b.score-a.score); }
// Cerveau É6 : plus aucun filtre (règle « jamais brider ») ; avantage corrigé × 0,6 et badges de risque
function valueBets() { return allBets().map(b=>{const raw=b.p*b.odd-1,badges=[];if(raw>=.25)badges.push('🔴 Erreur probable');else if(raw>=.15)badges.push('🟠 À vérifier');if(b.odd>=5)badges.push('Cote longue');if(b.status!=='validé')badges.push(b.status==='écarté'?'Écarté par le Procureur':'Sous surveillance');return {...b,raw,edge:raw*.6,fair:1/b.p,badges};}).filter(b=>b.raw>0).sort((a,b)=>b.edge-a.edge); }
function reason(b) {
  if (b.status === 'validé') return `Données et confiance cohérentes. Probabilité calculée ${pct(b.p)} ; aucune contradiction majeure détectée.`;
  if (b.issues.length) return b.issues.join(' · ') + '.';
  return `Signal disponible, mais confiance limitée à ${pct(b.conf)}. Mise prudente.`;
}
const scoresDirect = new Map();
const scoreTag = id => `<small data-live-match="${esc(String(id || ''))}">${esc(scoresDirect.get(String(id)) || '')}</small>`;
async function refreshScores() {
  if (document.hidden) return;
  const now = Date.now(), dates = new Set((state.matches || []).filter(m => now >= Date.parse(m.when) && now - Date.parse(m.when) < 86400000).map(m => new Date(m.when).toISOString().slice(0,10).replaceAll('-','')));
  for (const date of dates) {
    const path = '/apis/site/v2/sports/soccer/all/scoreboard?dates=' + date + '&limit=1000';
    const response = await fetch('/api/espn?u=' + encodeURIComponent(path), {cache:'no-store'});
    if (!response.ok) continue;
    for (const e of (await response.json()).events || []) {
      const c = e.competitions?.[0], phase = c?.status?.type;
      if (!['in','post'].includes(phase?.state)) continue;
      const goals = ['home','away'].map(side => c.competitors.find(t => t.homeAway === side)?.score);
      if (goals.some(v => v == null || v === '')) continue;
      scoresDirect.set(String(e.id), goals.join('-') + ' · ' + (phase.state === 'post' ? 'Terminé' : c.status.displayClock || 'En cours'));
    }
  }
  document.querySelectorAll('[data-live-match]').forEach(el => { el.textContent = scoresDirect.get(el.dataset.liveMatch) || ''; });
}
function renderBrief() {
  const bets = selections(), total = allBets(), valid = bets.filter(b => b.status === 'validé').length;
  $('#min-odd-label').textContent = fmt(state.settings.minOdd);
  $('#verdict').innerHTML = `<div><p class="eyebrow">Verdict du Procureur</p><h2>${valid ? `${valid} sélection${valid > 1 ? 's' : ''} défendable${valid > 1 ? 's' : ''} aujourd’hui.` : bets.length ? 'Aucune sélection certifiée. Bulletin sous surveillance.' : 'Aucune donnée exploitable pour le moment.'}</h2><p>${state.snapshot ? 'Les choix ci-dessous viennent du moteur indépendant : aucun pronostic de L’Analyste n’est utilisé.' : 'Actualisez le moteur indépendant pour construire le bulletin.'}</p></div><span class="stamp">${state.snapshot ? 'Analyse active' : 'En attente'}</span>`;
  $('#kpis').innerHTML = [[`${bets.length}`, 'SÉLECTIONS'], [`${valid}`, 'DÉFENDABLES'], [total.length ? `${total.filter(x=>x.issues.length).length}` : '—', 'OBJECTIONS'], [`${fmt(state.settings.bankroll)} €`, 'CAPITAL']].map(([v,l]) => `<div class="kpi"><small>${l}</small><b>${v}</b></div>`).join('');
  const root = $('#cards'); root.innerHTML = '';
  if (!bets.length) { root.innerHTML = '<article class="panel"><h3>Le bulletin attend une analyse indépendante.</h3><p>Utilisez Actualiser pour récupérer les matchs et cotes publiques du jour.</p></article>'; return; }
  bets.forEach((b,i) => {
    const node = $('#card-template').content.cloneNode(true), el = node.querySelector('.bet-card');
    const stake = Math.min(state.settings.bankroll * state.settings.stakePct / 100, state.settings.bankroll * .03);
    el.querySelector('.status').classList.add(b.status === 'validé' ? 'good' : 'watch');
    el.querySelector('.sport').textContent = b.sport || b.a?.sport || 'SPORT';
    el.querySelector('.time').textContent = b.ts ? new Date(b.ts).toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'}) : `#${i+1}`;
    el.querySelector('h3').textContent = b.matchName || b.a?.match?.name || 'Match'; el.querySelector('.bet-label').textContent = b.label;
    el.querySelector('.time').insertAdjacentHTML('beforeend', ' ' + scoreTag(b.a?.match?.id));
    el.querySelector('.odd').textContent = fmt(b.odd); el.querySelector('.prob').textContent = pct(b.p); el.querySelector('.stake').textContent = `${fmt(stake)} €`;
    el.querySelector('.case p').textContent = reason(b);
    el.querySelector('.save').onclick = () => addLedger(b, stake);
    el.querySelector('.inspect').onclick = () => showAnalysis((state.matches || []).find(x => x.id === b.a?.match?.id));
    root.append(node);
  });
}
function addLedger(b, stake) {
  if (state.ledger.some(x => x.id === b.id && x.day === new Date().toISOString().slice(0,10))) return;
  state.ledger.unshift({ id:b.id, day:new Date().toISOString().slice(0,10), match:b.matchName || 'Match', label:b.label, odd:b.odd, stake, status:b.status, result:'attente', p:b.p, marketProb:b.marketProb||null, edge:b.p*b.odd-1, snapshotAt:Date.now(), model:'procureur-v1' }); save(); renderAll();
}
function archiveSelections() {
  const day = new Date().toISOString().slice(0, 10), frozenAt = Date.now();
  const stake = Math.min(state.settings.bankroll * state.settings.stakePct / 100, state.settings.bankroll * .03);
  selections().forEach(b => {
    const archiveId = `${day}|${b.id}`;
    if (state.archive.some(x => x.archiveId === archiveId)) return;
    state.archive.unshift({ archiveId, id:b.id, day, frozenAt, match:b.matchName || 'Match', label:b.label, odd:b.odd, stake,
      status:b.status, result:'attente', p:b.p, marketProb:b.marketProb || null, edge:b.p*b.odd-1,
      model:'procureur-v1', origin:'sélection automatique figée' });
  });
}
// Résultats automatiques : chaque décision figée (id espn:<match>:<home|draw|away>) est vérifiée sur le score final ESPN.
async function settleAuto() {
  const pending = [...state.archive, ...state.ledger].filter(x => x.result === 'attente' && /^espn:\d+:(home|draw|away)$/.test(String(x.id || '')));
  if (!pending.length) return 0;
  const ymd = t => new Date(t).toISOString().slice(0, 10).replaceAll('-', ''), days = new Set();
  pending.forEach(x => { const t = new Date(x.day + 'T12:00:00Z').getTime(); [t - 864e5, t, t + 864e5].forEach(v => { if (v < Date.now() + 864e5) days.add(ymd(v)); }); });
  const ev = new Map();
  await Promise.all([...days].map(async y => { try { const r = await fetch(`/api/espn?u=${encodeURIComponent(`/apis/site/v2/sports/soccer/all/scoreboard?dates=${y}&limit=1000`)}`, { cache: 'no-store' }); if (r.ok) (await r.json()).events?.forEach(e => ev.set(String(e.id), e)); } catch (e) { /* réessai à la prochaine ouverture */ } }));
  let n = 0;
  pending.forEach(x => {
    const [, id, side] = x.id.split(':'), e = ev.get(id), c = e?.competitions?.[0], st = c?.status?.type || {};
    const old = Date.now() - new Date(x.day).getTime() > 4 * 864e5;
    if (!e || /POSTPON|CANCEL|SUSPEND|ABANDON/i.test(`${st.name || ''} ${st.detail || ''}`)) { if (old) { x.result = 'annulé'; n++; } return; }
    if (st.state !== 'post' || !st.completed) return;
    const h = c.competitors.find(v => v.homeAway === 'home'), a = c.competitors.find(v => v.homeAway === 'away'), gh = +h.score, ga = +a.score;
    if (!Number.isFinite(gh) || !Number.isFinite(ga)) return;
    const win = side === 'home' ? gh > ga : side === 'away' ? ga > gh : gh === ga;
    x.result = win ? 'gagné' : 'perdu'; x.score = `${gh}-${ga}`; n++;
  });
  if (n) save();
  return n;
}
function renderValue() { const values=valueBets(), root=$('#value-list'); root.innerHTML=values.length?values.map(b=>`<article class="panel value-card"><p class="eyebrow">VALUE ESTIMÉE ${pct(b.edge)} <small>(affichée ${pct(b.raw)} × 0,6)</small></p>${b.badges.length?`<p class="note">${b.badges.map(esc).join(' · ')}</p>`:''}<h3>${esc(b.matchName)}</h3>${scoreTag(b.a?.match?.id)}<p>${esc(b.label)}</p><div><strong>Cote Winamax relevée : ${fmt(b.odd)}</strong><span>Repère théorique : ${fmt(b.fair)} · Probabilité modèle : ${pct(b.p)}</span></div><p class="note">À vérifier au moment de jouer : la cote réelle peut avoir changé.</p></article>`).join(''):'<article class="panel"><h3>Aucune value aujourd’hui.</h3><p>Aucun pari n’a un avantage positif à la cote relevée : c’est un résultat normal certains jours.</p></article>'; }
function renderLedger() {
  const rows = [...state.archive, ...state.ledger].sort((a,b)=>(b.frozenAt||b.snapshotAt||0)-(a.frozenAt||a.snapshotAt||0));
  const settled = rows.filter(x=>x.result !== 'attente'), wins = settled.filter(x=>x.result === 'gagné');
  const pnl = settled.reduce((s,x)=>s+(x.result==='gagné'?x.stake*(x.odd-1):x.result==='perdu'?-x.stake:0),0);
  $('#ledger-kpis').innerHTML = [[rows.length,'DÉCISIONS FIGÉES'],[settled.length ? pct(wins.length/settled.length):'—','RÉUSSITE'],[`${pnl>=0?'+':''}${fmt(pnl)} €`,'RÉSULTAT'],[settled.length?`${fmt(pnl/settled.reduce((s,x)=>s+x.stake,0)*100)} %`:'—','ROI']].map(([v,l])=>`<div class="kpi"><small>${l}</small><b>${v}</b></div>`).join('');
  $('#ledger-rows').innerHTML = rows.length ? rows.map(x => {
    const frozen = x.frozenAt ? `figé ${new Date(x.frozenAt).toLocaleTimeString('fr-FR', {hour:'2-digit', minute:'2-digit'})}` : 'ajout manuel';
    const action = x.archiveId ? '<small>figé</small>' : `<button class="delete" data-delete-id="${esc(x.id)}" aria-label="Supprimer">×</button>`;
    return `<tr><td>${new Date(x.day).toLocaleDateString('fr-FR')}<br><small>${frozen}</small></td><td><strong>${esc(x.match)}</strong> ${x.score ? '':scoreTag(String(x.id).split(':')[1])}<br><small>${esc(x.label)} · modèle ${pct(x.p)}${x.score?` · score ${esc(x.score)}`:''}</small></td><td>${fmt(x.odd)}</td><td>${fmt(x.stake)} €</td><td>${esc(x.origin||x.status)}</td><td><select class="result" data-id="${esc(x.archiveId||x.id)}"><option ${x.result==='attente'?'selected':''}>attente</option><option ${x.result==='gagné'?'selected':''}>gagné</option><option ${x.result==='perdu'?'selected':''}>perdu</option><option ${x.result==='annulé'?'selected':''}>annulé</option></select></td><td>${action}</td></tr>`;
  }).join('') : '<tr><td colspan="7">Aucune décision figée : actualisez le Procureur pour enregistrer le premier bulletin.</td></tr>';
  document.querySelectorAll('[data-id]').forEach(el=>el.onchange=e=>{const id=e.target.dataset.id,x=state.archive.find(v=>v.archiveId===id)||state.ledger.find(v=>v.id===id);if(x){x.result=e.target.value;save();renderAll();}});
  document.querySelectorAll('[data-delete-id]').forEach(el=>el.onclick=e=>{const i=state.ledger.findIndex(v=>v.id===e.target.dataset.deleteId);if(i>=0){state.ledger.splice(i,1);save();renderAll();}});
}
function esc(v){return String(v||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function renderLab() {
  const done=[...state.archive,...state.ledger].filter(x=>x.result==='gagné'||x.result==='perdu');
  $('#lab-title').textContent = done.length >= 30 ? 'Échantillon exploitable' : `${done.length}/30 résultats pour un premier contrôle`;
  const tracked=done.filter(x=>Number.isFinite(Number(x.p))), observed=tracked.filter(x=>x.result==='gagné').length, expected=tracked.reduce((s,x)=>s+Number(x.p),0);
  $('#lab-copy').textContent = done.length >= 30 ? `Historique réglé : ${observed} gagnés pour ${fmt(expected)} attendus par le modèle. Comparez ce chiffre au ROI, sans conclure sur un seul mois.` : `Le Procureur reste prudent : ${tracked.length} décisions avec probabilité figée, ${observed} gagnées pour ${fmt(expected)} attendus. Il faut 30 résultats réglés.`;
  const buckets=[[1.6,1.99],[2,2.49],[2.5,3.49],[3.5,99]];
  $('#odd-buckets').innerHTML=buckets.map(([a,b])=>{const x=done.filter(v=>v.odd>=a&&v.odd<=b), w=x.filter(v=>v.result==='gagné').length, h=Math.max(12,(x.length? w/x.length:0)*100);return `<div class="bucket" style="height:${h}%"><span>${x.length?Math.round(w/x.length*100)+' %':'—'}</span><small>${a.toFixed(1)}–${b===99?'∞':b.toFixed(2)}</small></div>`}).join('');
  const matches=state.matches||[], priced=matches.filter(m=>Object.keys(m.markets||{}).length), bets=allBets(), validated=bets.filter(x=>x.status==='validé');
  $('#lab-live').innerHTML=state.snapshot?[[matches.length,'MATCHS ESPN EXAMINÉS'],[priced.length,'MATCHS AVEC OFFRE WINAMAX'],[bets.length,'COTES AU-DESSUS DU SEUIL'],[validated.length,'SÉLECTIONS VALIDÉES']].map(([v,l])=>`<div><b>${v}</b><small>${l}</small></div>`).join(''):'<p class="note">Actualisez le brief : l’audit indiquera les matchs lus, les offres Winamax trouvées et les sélections écartées.</p>';
}
function renderSettings(){ $('#min-odd').value=state.settings.minOdd;$('#bankroll').value=state.settings.bankroll;$('#stake-pct').value=state.settings.stakePct;$('#source-url').value=state.settings.source; }
function renderAll(){renderBrief();renderValue();renderLedger();renderLab();renderSettings();}
async function refresh() {
  setSource('Actualisation…'); $('#refresh').disabled=true;
  try {
    const ymd = new Date().toISOString().slice(0,10).replaceAll('-','');
    const scoreboards=[DEFAULT_SOURCE,'https://site.api.espn.com/apis/site/v2/sports/soccer/uefa.nations/scoreboard'];
    const feeds=await Promise.all(scoreboards.map(async source=>{const u=new URL(source);const path=`${u.pathname}?dates=${ymd}&limit=1000`;const r=await fetch(`/api/espn?u=${encodeURIComponent(path)}`,{cache:'no-store'});if(!r.ok)throw new Error(r.status);return r.json()}));
    const events=[...new Map(feeds.flatMap(j=>j.events||[]).map(e=>[e.id,e])).values()], wxr=await fetch('/en-ligne/cotes.json',{cache:'no-store'}), wx=wxr.ok?await wxr.json():null, raw=[], matches=[], linkedWinamax=new Set();
    events.forEach(e => {
      const c=e.competitions?.[0], cs=c?.competitors || [], h=cs.find(x=>x.homeAway==='home'), a=cs.find(x=>x.homeAway==='away');
      if(!c || !h || !a || c.status?.type?.state !== 'pre') return;
      const home=teamSignal(h), away=teamSignal(a), p=independentProbabilities(home,away);
      const ix=wx?.ids?.[String(e.id)], wi=Array.isArray(ix)?ix[0]:ix, flip=Array.isArray(ix)&&ix[1];
      const byId=Number.isInteger(wi)?wx.ev?.[wi]:null;
      const byNames=(wx?.ev||[]).find(x=>sameMatch(x,h.team.shortDisplayName,a.team.shortDisplayName,new Date(c.date).getTime()));
      const we=byId||byNames;
      if(we) linkedWinamax.add(wx.ev.indexOf(we));
      const price={home:we?.o?.[`1x2:${flip?'2':'1'}`],draw:we?.o?.['1x2:X'],away:we?.o?.[`1x2:${flip?'1':'2'}`]};
      matches.push({id:e.id,home:h.team.shortDisplayName,away:a.team.shortDisplayName,homeS:home,awayS:away,p,when:c.date,markets:we?.o || {},competition:we?.lg || e.league?.name || 'Football',independent:true});
      [['home',h,p.home],['draw',null,p.draw],['away',a,p.away]].forEach(([side,team,prob]) => {
        const odd=Number(price[side]); if(!odd || odd<state.settings.minOdd) return;
        const name=side==='draw'?'Match nul':`Victoire ${team.team.shortDisplayName}`;
        const games=Math.min(home.n,away.n), conf=Math.min(.88,.42+games*.07+(home.formN+away.formN)*.015);
        const totalMarket=(price.home?1/price.home:0)+(price.draw?1/price.draw:0)+(price.away?1/price.away:0), marketProb=totalMarket?(1/odd)/totalMarket:null;
        raw.push({id:`espn:${e.id}:${side}`,matchName:`${h.team.shortDisplayName} — ${a.team.shortDisplayName}`,label:name,odd,p:prob,marketProb,conf,sport:'football',ts:new Date(c.date).getTime(),notes:games<3?['Échantillon court']:[],a:{analysisType:'procureur',match:{id:e.id},factors:[`Modèle indépendant : ${h.team.shortDisplayName} ${recordText(home)} · ${a.team.shortDisplayName} ${recordText(away)}`,`Cote Winamax : ${we?.src==='ps'?'PulseScore Winamax FR':'The Odds API winamax_fr'}`]}});
      });
    });
    (wx?.ev||[]).forEach((we,index)=>{
      if(linkedWinamax.has(index)) return;
      const h=Number(we.o?.['1x2:1']), d=Number(we.o?.['1x2:X']), a=Number(we.o?.['1x2:2']);
      const total=(h?1/h:0)+(d?1/d:0)+(a?1/a:0);
      matches.push({id:`winamax:${index}`,home:we.h,away:we.a,homeS:{n:0,form:''},awayS:{n:0,form:''},p:total?{home:(1/h)/total,draw:(1/d)/total,away:(1/a)/total}:{home:0,draw:0,away:0},when:new Date(Number(we.t)).toISOString(),markets:we.o||{},competition:we.lg||'Winamax',independent:false});
    });
    state.snapshot={analyses:[],top:raw,others:[],source:'espn+winamax',at:Date.now()}; state.matches=matches; state.winamax=wx; state.dismissed=[]; archiveSelections(); save(); setSource(`Moteur indépendant · ${raw.length} cotes Winamax · ${state.archive.length} décisions figées`,true);
  }
  catch(e){ setSource('Source indisponible'); }
  finally{await settleAuto();$('#refresh').disabled=false;renderAll();}
}
function americanToDecimal(v){const n=Number(v);if(!Number.isFinite(n)||!n)return null;return n>0?1+n/100:1+100/Math.abs(n)}
function teamSignal(c){const rec=String(c.records?.[0]?.summary||'0-0-0').match(/(\d+)-(\d+)-(\d+)/),w=+(rec?.[1]||0),d=+(rec?.[2]||0),l=+(rec?.[3]||0),n=w+d+l;const f=String(c.form||'').toUpperCase().replace(/[^WDL]/g,'');const pts=[...f].reduce((s,x)=>s+(x==='W'?3:x==='D'?1:0),0);return{w,d,l,n,form:f,rate:n?(w*3+d)/n/3:.5,formN:f.length,formRate:f.length?pts/f.length/3:.5}}
function independentProbabilities(h,a){const formH=h.formN?(h.formRate-.5)*.24:0,formA=a.formN?(a.formRate-.5)*.24:0;const strength=(h.rate-a.rate)+formH-formA+.12;const win=1/(1+Math.exp(-strength*3.1));const draw=.27*Math.max(.78,1-Math.abs(strength)*.26);const left=1-draw;return{home:win*left,draw,away:(1-win)*left}}
function recordText(x){return x.n?`${x.w}-${x.d}-${x.l}`:'données minimales'}
function normName(x){return String(x||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9 ]/g,' ').replace(/\bitalie\b/g,'italy').replace(/\bangleterre\b/g,'england').replace(/\ballemagne\b/g,'germany').replace(/\bespagne\b/g,'spain').replace(/\bpays bas\b/g,'netherlands').replace(/\bcoree du sud\b/g,'south korea').replace(/\b(fc|cf|sc|afc|ac|de|the)\b/g,' ').replace(/\s+/g,' ').trim()}
function sameMatch(x,h,a,t){const H=normName(h),A=normName(a),X=normName(x.h),Y=normName(x.a);const similar=(u,v)=>u===v||u.includes(v)||v.includes(u)||u.split(' ').some(w=>w.length>3&&v.includes(w));return similar(H,X)&&similar(A,Y)&&Math.abs(Number(x.t||0)-t)<8*3600000}
function marketName(k,home,away){const p=k.split(':'), side=x=>x==='h'?home:away, over=x=>x==='o'?'Plus de':'Moins de';if(k==='1x2:1')return `Résultat : victoire ${home}`;if(k==='1x2:X')return 'Résultat : match nul';if(k==='1x2:2')return `Résultat : victoire ${away}`;if(p[0]==='dc')return `Double chance : ${p[1].replace('1X',`${home} ou nul`).replace('X2',`nul ou ${away}`).replace('12',`${home} ou ${away}`)}`;if(p[0]==='tot')return `${over(p[1])} ${p[2]} buts dans le match`;if(p[0]==='team')return `${side(p[1])} : ${over(p[2])} ${p[3]} but${p[3]==='1'?'':'s'}`;if(p[0]==='hcp')return `Handicap : ${side(p[1])} ${Number(p[2])>0?'+':''}${p[2]}`;if(p[0]==='btts')return p[1]==='1'?'Les deux équipes marquent':'Au moins une équipe ne marque pas';if(p[0]==='nil')return `${side(p[1])} gagne sans encaisser`;if(p[0]==='sc')return `${p.slice(1).join(' ')} marque`;if(p[0]==='ht1x2')return `Mi-temps : ${p[1]==='1'?home:p[1]==='2'?away:'match nul'}`;if(p[0]==='htot')return `${p[1]==='1'?'1re':'2e'} mi-temps : ${over(p[2])} ${p[3]} but${p[3]==='1'?'':'s'}`;if(p[0]==='htft')return `Mi-temps / fin : ${p[1]}`;if(p[0]==='cs')return `Score exact : ${p[1]}`;return 'Marché Winamax'}
function formLabel(f){return f?[...f].map(x=>x==='W'?'V':x==='D'?'N':'D').join(' · '):'non disponible'}
function showAnalysis(m){if(!m)return;const dialog=$('#match-dialog'), markets=Object.entries(m.markets).filter(([,o])=>Number(o)>=state.settings.minOdd).sort((a,b)=>a[1]-b[1]), independent=m.independent!==false, fav=m.p.home>=m.p.away?m.home:m.away, favP=Math.max(m.p.home,m.p.away), fair=favP?1/favP:0, gap=Math.abs(m.p.home-m.p.away), headline=independent?`${esc(fav)} est le favori du modèle (${pct(favP)}).`:'Catalogue Winamax complet : données de prix disponibles.', analysis=independent?`<p>Le modèle voit un écart ${gap>=.18?'net':gap>=.08?'modéré':'faible'} entre les équipes. Son repère théorique pour ${esc(fav)} est ${fmt(fair)} : ce n’est pas une cote à jouer.</p><div class="fact-grid"><div><strong>${esc(m.home)}</strong><span>Bilan ${recordText(m.homeS)} · forme ${formLabel(m.homeS.form)}</span></div><div><strong>${esc(m.away)}</strong><span>Bilan ${recordText(m.awayS)} · forme ${formLabel(m.awayS.form)}</span></div><div><strong>Avantage terrain</strong><span>Le modèle accorde un avantage domicile fixe, jamais calibré sur la cote.</span></div><div><strong>Limite</strong><span>Compositions, blessures et météo ne sont pas encore intégrées à ce calcul.</span></div></div>`:'<p>Ce match est visible parce qu’il figure dans le relevé Winamax. Il n’est pas recommandé : aucun historique indépendant n’est encore associé à ce sport ou cette compétition.</p>';$('#match-detail').innerHTML=`<p class="eyebrow">${esc(m.competition)} · ${independent?'analyse PROCUREUR indépendante':'catalogue Winamax'}</p><h2>${esc(m.home)} — ${esc(m.away)}</h2><p class="note">${new Date(m.when).toLocaleString('fr-FR',{dateStyle:'full',timeStyle:'short'})}</p>${independent?`<div class="model-warning"><strong>Probabilités du modèle — pas des cotes Winamax</strong><span>Ces repères servent seulement à comparer le modèle aux prix réels affichés plus bas.</span></div><div class="detail-probs"><div><small>${esc(m.home).toUpperCase()}</small><b>${pct(m.p.home)}</b><span>repère théorique ${fmt(1/m.p.home)}</span></div><div><small>MATCH NUL</small><b>${pct(m.p.draw)}</b><span>repère théorique ${fmt(1/m.p.draw)}</span></div><div><small>${esc(m.away).toUpperCase()}</small><b>${pct(m.p.away)}</b><span>repère théorique ${fmt(1/m.p.away)}</span></div></div>`:''}<section class="analysis"><p class="eyebrow">Analyse du match</p><h3>${headline}</h3>${scoreTag(m.id)}${analysis}</section><section class="prices"><p class="eyebrow">Cotes Winamax relevées</p><p class="note">Ce sont les seuls prix utilisables pour comparer. Une surexposition aux trois issues n’assure jamais un gain.</p><div class="market-list">${markets.length?markets.map(([k,o])=>`<div class="market"><small>${esc(marketName(k,m.home,m.away))}</small><b>${fmt(o)}</b></div>`).join(''):'<p>Aucun marché Winamax à ce seuil dans le dernier relevé.</p>'}</div></section>`;dialog.showModal()}
$('#refresh').onclick=refresh;
$('#close-dialog').onclick=()=>$('#match-dialog').close();
function searchMatch(){const terms=normName($('#match-search').value).split(' ').filter(x=>x&&!['vs','v','contre'].includes(x));if(!terms.length)return;const m=(state.matches||[]).find(x=>{const name=normName(`${x.home} ${x.away}`);return terms.every(t=>name.includes(t))});if(m)showAnalysis(m);else setSource('Match absent du dernier relevé Winamax')}
$('#search-button').onclick=searchMatch;$('#match-search').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();searchMatch()}};
$('#settings-form').onsubmit=e=>{e.preventDefault();state.settings={minOdd:+$('#min-odd').value,bankroll:+$('#bankroll').value,stakePct:+$('#stake-pct').value,source:$('#source-url').value.trim()||DEFAULT_SOURCE};save();renderAll();};
$('#export').onclick=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify({settings:state.settings,archive:state.archive,ledger:state.ledger},null,2)],{type:'application/json'}));a.download='procureur-journal.json';a.click();URL.revokeObjectURL(a.href)};
document.querySelectorAll('.nav').forEach(btn=>btn.onclick=()=>{document.querySelectorAll('.nav,.page').forEach(el=>el.classList.remove('active'));btn.classList.add('active');$('#'+btn.dataset.page).classList.add('active');$('#title').textContent=btn.textContent;});
setSource(state.snapshot?'Analyse locale disponible':'Source en attente',!!state.snapshot);renderAll();
settleAuto().then(n=>{if(n){renderAll();setSource(`${n} résultat${n>1?'s':''} vérifié${n>1?'s':''} automatiquement`,true);}});
setInterval(()=>settleAuto().then(n=>{if(n)renderAll();}),15*60000);
const pollScores = () => refreshScores().catch(() => {});
pollScores(); setInterval(pollScores,60000);
document.addEventListener('visibilitychange', pollScores);
