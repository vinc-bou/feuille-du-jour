/* Tableaux de l'app : tri au clic sur un titre de colonne (petite flèche ⇅) et petit « ? » d'explication sur les
   titres connus. Fonctionne sur tous les tableaux simples (table.mini…) ; les tableaux qui ont déjà leur propre tri
   (Sélection, portefeuille, accueil) gardent le leur et reçoivent seulement les « ? ». */
(() => {
  const nrm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[«»"?⇅▲▼]/g, '').replace(/\s+/g, ' ').trim();
  const HELP = {
    'paris': 'Nombre de paris comptés dans cette ligne.',
    'pronos': 'Nombre de pronostics publiés par ce canal et reconnus par l’app.',
    'annonce': 'Chance de réussite que l’app avait annoncée avant les matchs (moyenne).',
    'reel': 'Part des paris réellement gagnés. Proche de « Annoncé » = l’app est bien réglée.',
    'cote en baisse': 'Part des paris dont la cote Winamax a baissé entre le matin et le coup d’envoi : le marché a fini par penser comme l’app (bon signe).',
    'cote en hausse': 'Part des paris dont la cote a monté avant le match : le marché pensait le contraire de l’app.',
    'ecart moyen': 'Écart moyen entre la cote du matin et la cote finale. Positif = l’app a pris une meilleure cote que le marché final.',
    'fiabilite': 'Chance que le pari passe, d’après le calcul de l’app.',
    'cote mini': 'En dessous de cette cote, le pari ne vaut pas le coup sur la durée.',
    'cote min.': 'En dessous de cette cote, le pari ne vaut pas le coup sur la durée.',
    'confiance': 'Quantité et qualité des données derrière le calcul (faible = à prendre avec prudence).',
    'avec cote': 'Pronostics publiés avec une cote : seuls ceux-là comptent dans les bilans.',
    'tout suivre': 'Bilan si on avait joué tous ses pronos avec cote, à la cote du canal, avec la mise conseillée.',
    'seulement bonne cote': 'Bilan en ne jouant que les pronos dont la cote dépasse la cote minimum de l’Analyste.',
    'les cote trop basse': 'Bilan des pronos que l’Analyste jugeait trop mal payés.',
    'avec cotes winamax': 'Bilan calculé avec la vraie cote Winamax relevée le matin (les pronos sans cote Winamax connue sont exclus).',
    'cote canal': 'Cote annoncée par le canal, chez SON bookmaker (pas forcément Winamax).',
    'cote winamax': 'Cote Winamax relevée vers 5 h 30.',
    'winamax': 'Cote Winamax : relevée le matin, ou le seuil à partir duquel la prendre.',
    'mise': 'Mise en unités (1 u = 1 % de la bankroll) ou en euros selon le tableau.',
    'analyste': 'Chance que l’Analyste donne à ce pari.',
    'verdict': 'Bonne cote : la cote dépasse la cote minimum. Cote trop basse : en dessous.',
    'resultat': 'Gagné, perdu, remboursé, ou en attente du score final.',
    'etape': 'Rang du pari dans la martingale du jour (1 = premier pari).',
    'source': 'D’où vient le pari : l’Analyste, un canal, ou ton propre prono.',
    'cote': 'Cote utilisée pour le calcul (≈ = estimée).',
    'roi': 'Gain divisé par le total misé.',
  };
  const isHeadRow = tr => tr && (tr.querySelector('th') || /color:\s*var\(--muted\)/.test(tr.getAttribute('style') || ''));
  const headRow = tb => tb.tHead ? tb.tHead.rows[0] : isHeadRow(tb.rows[0]) ? tb.rows[0] : null;
  const ownSort = tb => tb.matches('.grid, .wal-t, .hlt') || tb.querySelector('th[data-sort]');
  function decorate(root) {
    root.querySelectorAll('table').forEach(tb => {
      const hr = headRow(tb); if (!hr || hr.dataset.dec) return;
      hr.dataset.dec = '1';
      [...hr.cells].forEach((c, i) => {
        const txt = nrm(c.textContent); if (!txt) return;
        const help = HELP[txt];
        if (help && !c.querySelector('.qm')) c.insertAdjacentHTML('beforeend', ` <span class="qm" tabindex="0" title="${help.replace(/"/g, '&quot;')}" aria-label="${help.replace(/"/g, '&quot;')}">?</span>`);
        if (!ownSort(tb) && tb.rows.length > 2) { c.classList.add('srt'); c.dataset.col = i; }
      });
    });
  }
  const val = s => { const t = String(s).replace(/\s| /g, ''); const m = t.match(/^[+-−]?\d+(?:[.,]\d+)?/); return m ? parseFloat(m[0].replace('−', '-').replace(',', '.')) : null; };
  document.addEventListener('click', e => {
    if (e.target.closest('.qm')) { e.preventDefault(); e.stopPropagation(); return; }
    const c = e.target.closest && e.target.closest('.srt'); if (!c) return;
    const tb = c.closest('table'), hr = c.parentElement, col = +c.dataset.col;
    const dir = c.dataset.dir === 'desc' ? 'asc' : 'desc';
    hr.querySelectorAll('.srt').forEach(x => { delete x.dataset.dir; });
    c.dataset.dir = dir;
    // une ligne de détail (cachée, ouverte au clic) reste collée à sa ligne
    const rows = [...tb.rows].filter(r => r !== hr), groups = [];
    rows.forEach(r => { if (groups.length && r.matches('.cdet, .hdetail')) groups[groups.length - 1].push(r); else groups.push([r]); });
    const key = g => { const cell = g[0].cells[col]; const s = cell ? cell.textContent.trim() : ''; const v = val(s); return v === null ? s.toLowerCase() : v; };
    groups.sort((a, b) => { const x = key(a), y = key(b); const r = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'fr'); return dir === 'asc' ? r : -r; });
    const body = groups.length ? groups[0][0].parentElement : null; if (body) groups.flat().forEach(r => body.appendChild(r));
  }, true);
  const start = () => {
    const v = document.getElementById('view'); if (!v) return;
    decorate(document);
    new MutationObserver(() => decorate(document)).observe(document.body, { childList: true, subtree: true });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
