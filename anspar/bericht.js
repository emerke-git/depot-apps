// Depot-Report (Jahresreport zum 31.12. oder Zwischenreport zu einem Stichtag) als HTML.
// Rechnet nur mit Kern und den geladenen Daten; keine persönlichen Werte im Code.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./kern.js'));
  else root.Bericht = factory(root.Kern);
})(typeof self !== 'undefined' ? self : this, function (Kern) {
  'use strict';
  const nf0 = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });
  const eur = v => v == null || isNaN(v) ? '–' : nf0.format(Math.round(v)) + ' €';
  const keur = v => v == null || isNaN(v) ? '–' : nf0.format(Math.round(v / 1000)) + ' T€';
  const pct = (v, n = 1) => v == null || isNaN(v) ? '–' : (v * 100).toLocaleString('de-DE', { minimumFractionDigits: n, maximumFractionDigits: n }) + '\u00a0%';
  const sgn = (v, n = 1) => v == null || isNaN(v) ? '–' : (v >= 0 ? '+' : '−') + Math.abs(v * 100).toLocaleString('de-DE', { minimumFractionDigits: n, maximumFractionDigits: n }) + '\u00a0%';
  const datum = s => s.slice(8, 10) + '.' + s.slice(5, 7) + '.' + s.slice(0, 4);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const kurz = n => String(n).replace(/ (DIST|ACC|SE|AG|Inc\.?|Corp\.?)$/i, '').replace(/ - .*$/, '').slice(0, 30);

  const T = Kern.TOEPFE, FARBE = { Wachstum: '#6b4a32', 'Dividenden-ETFs': '#8a8656', Dividendenaktien: '#c0905a' };
  const PAL = ['#6b4a32', '#a4613f', '#c0905a', '#8a8656', '#b7b08a', '#dcc596', '#5b5b3a', '#d8d0c4'];
  // ms: Meilenstein-Ampel (grün Ziel erreicht, gelb im Band, rot darunter); plan: Dividenden-Schätzung (rot unter, grün im, blau über dem Plan)
  const FARBEN = { gruen: '#5d7a3a', gelb: '#b08a2e', rot: '#a4493d', blau: '#3d6e9e', start: '#8b8378', fehlt: '#8b8378' };
  const TEXTE = { ms: { gruen: 'Ziel erreicht', gelb: 'im Band', rot: 'unter Untergrenze', start: 'noch kein Meilenstein', fehlt: 'Wert fehlt' },
    plan: { rot: 'unter Plan', gruen: 'im Plan', blau: 'über Plan', start: 'kein Plan' } };
  const marke = (f, art) => `<span class="marke" style="background:${FARBEN[f] || FARBEN.start}">${(TEXTE[art] || TEXTE.ms)[f] || ''}</span>`;
  // Vergleich mit dem Vorjahr (Variante A, Evas Wahl): Pfeil, Abstand und Vorjahreswert. gut: true = steigend gut, false = fallend gut, null = neutral
  const pfeil = (d, gut) => { const c = gut == null || Math.abs(d) < 1e-9 ? '#7a6f66' : (d > 0) === gut ? '#5d7a3a' : '#a4493d'; return [c, Math.abs(d) < 1e-9 ? '=' : d > 0 ? '▲' : '▼']; };
  // Kacheln: Pfeil und Vorjahreswert (ohne Abstand, Evas Wunsch); Tabellen: nur der Pfeil
  const trendPp = (cur, prev, gut, n = 1) => { if (cur == null || prev == null || isNaN(cur) || isNaN(prev)) return ''; const [c, a] = pfeil(Math.round((cur - prev) * 1e4) / 1e4, gut);
    return `<div class="tr"><span style="color:${c}">${a}</span> <span class="klein">Vorjahr ${pct(prev, n)}</span></div>`; };
  const trendEur = (cur, prev, gut) => { if (cur == null || !prev) return ''; const [c, a] = pfeil(Math.round((cur / prev - 1) * 1000) / 1000, gut);
    return `<div class="tr"><span style="color:${c}">${a}</span> <span class="klein">Vorjahr ${eur(prev)}</span></div>`; };
  const TFARBE = { gruen: '#5d7a3a', grau: '#9b9087', rot: '#a4493d' };
  // Details zum Pfeil: im Report als Tooltip (title), in der App als Popup beim Antippen (alsKnopf)
  const DEUTUNG = { 'auf-gruen': 'Rendite und Dividende gestiegen.', 'auf-grau': 'Rendite höher, weil der Kurs gefallen ist; Dividende stabil.', 'auf-rot': 'Rendite höher nur wegen des Kursverfalls; die Dividende wurde gekürzt. Prüfen.',
    'ab-gruen': 'Rendite niedriger, weil der Kurs stärker stieg als die Dividende. Unkritisch.', 'ab-grau': 'Kurs gestiegen, Dividende stabil. Unkritisch.', 'ab-rot': 'Dividende gekürzt. Prüfen.', 'gleich-gruen': 'Dividende gestiegen.', 'gleich-grau': 'Rendite und Dividende stabil.', 'gleich-rot': 'Dividende gekürzt. Prüfen.' };
  const zahl2 = x => x.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const trendText = t => { const d = t.seit ? datum(t.seit) : 'vor 12 Monaten', z = [`Dividendenrendite ${pct(t.vorher, 2)} (${d}) → ${pct(t.jetzt, 2)}`];
    const w = t.veroeffentlicht ? ' ' + (t.waehrung || '') : ' €';
    if (t.dps != null) z.push(t.topf ? `${t.veroeffentlicht ? 'Ausschüttung' : 'Dividende'} je Anteil der gehaltenen Titel ${sgn(t.dps, 0)}${t.veroeffentlicht ? ' (veröffentlicht, Originalwährung)' : ''}`
      : `${t.veroeffentlicht ? 'Ausschüttung je Anteil, 12 Monate gegen die 12 Monate davor' : 'Dividende je Anteil (12 Monate)'}: ${t.dpsVorher != null ? zahl2(t.dpsVorher) + w + ' → ' + zahl2(t.dpsJetzt) + w + ', ' : ''}${sgn(t.dps, 0)}`);
    if (t.angekuendigt != null) z.push(`Zuletzt angekündigt: ${zahl2(t.angekuendigt)}${w} pro Jahr${t.prognose ? '; damit rechnet die Prognose mit ' + pct(t.prognose, 2) : ''}`);
    if (t.quelle) z.push('Quelle: ' + t.quelle);
    else z.push('Dividende je Anteil noch unbekannt (kommt mit dem nächsten Parqet-Abruf).');
    if (t.farbe) z.push(DEUTUNG[t.richtung + '-' + t.farbe] || ''); return z; };
  const trendZeichen = (t, alsKnopf) => { if (!t) return ''; const c = TFARBE[t.farbe] || '#2b2420', a = t.richtung === 'auf' ? '▲' : t.richtung === 'ab' ? '▼' : '=', z = trendText(t);
    return alsKnopf ? `<button class="tzb" style="color:${c}" aria-label="Dividenden-Trend" data-trend="${esc(z.join('\n'))}">${a}</button>`
      : `<span class="tz" style="color:${c}" title="${esc(z.join(' · '))}">${a}</span>`; };
  const zeichen = (cur, prev, gut) => { if (cur == null || prev == null) return ''; const [c, a] = pfeil(Math.round((cur - prev) * 1e4) / 1e4, gut); return `<span class="tz" style="color:${c}">${a}</span>`; };
  // Sitzland der Einzelaktien aus der ISIN, Handelswährung daraus abgeleitet
  const REGION = { US: 'USA', CA: 'Kanada', GB: 'Europa', NL: 'Europa', DE: 'Europa', FR: 'Europa', DK: 'Europa', IT: 'Europa', CH: 'Europa', IE: 'Europa', ES: 'Europa', BE: 'Europa', FI: 'Europa', SE: 'Europa', NO: 'Europa', JP: 'Japan', AU: 'Australien' };
  const WAEHRUNG = { US: 'US-Dollar', CA: 'Kanada-$', GB: 'Pfund', DK: 'Dän. Krone', CH: 'Franken', SE: 'Schw. Krone', NO: 'Norw. Krone', JP: 'Yen', AU: 'Austral.-$', NL: 'Euro', DE: 'Euro', FR: 'Euro', IT: 'Euro', IE: 'Euro', ES: 'Euro', BE: 'Euro', FI: 'Euro' };

  const CSS = `
.rep { --ink:#2b2420; --ink2:#7a6f66; --bg:#faf6ef; --rule:#e4dccd; --kopf:#5b4030; background:var(--bg); color:var(--ink); font:13px/1.35 -apple-system, "Segoe UI", Roboto, sans-serif; border-radius:12px; overflow:hidden; }
.rep * { box-sizing:border-box; }
.rep .rk { background:var(--kopf); color:#fff; padding:14px 20px 12px; display:flex; justify-content:space-between; align-items:flex-end; gap:12px; flex-wrap:wrap; }
.rep .rk h1 { margin:0; font-size:26px; font-weight:500; color:#fff; } .rep .rk .sub { font-size:12.5px; opacity:.85; } .rep .rk .gross { font-size:26px; text-align:right; }
.rep .rm { padding:4px 20px 16px; } .rep h2 { color:#6b4a32; font-size:16px; margin:14px 0 7px; font-weight:600; }
.rep .stapel { display:flex; height:20px; border-radius:10px; overflow:hidden; gap:2px; } .rep .stapel span { display:block; }
.rep .leg { display:flex; flex-wrap:wrap; gap:4px 16px; margin:7px 0 2px; } .rep .leg i { display:inline-block; width:10px; height:10px; border-radius:50%; margin-right:5px; } .rep .leg small { display:block; color:var(--ink2); margin-left:15px; }
.rep .tiles { display:grid; grid-template-columns:repeat(4, minmax(0,1fr)); gap:8px; } .rep .tile { border:1px solid var(--rule); border-radius:10px; padding:8px 10px; background:#fffdf9; }
.rep .tile .v { font-size:18px; font-weight:600; } .rep .tile .l { color:var(--ink2); font-size:12px; } .rep .tile .x { margin-top:4px; font-size:12px; }
.rep .marke { color:#fff; border-radius:9px; padding:1px 7px; font-size:11px; white-space:nowrap; }
.rep table { width:100%; border-collapse:collapse; } .rep th { text-align:left; font-weight:600; border-bottom:2px solid var(--rule); padding:3px 4px; white-space:nowrap; } .rep td { border-bottom:1px solid var(--rule); padding:3px 4px; }
.rep .r { text-align:right; } .rep .klein { color:var(--ink2); font-size:12px; } .rep table.balken { table-layout:fixed; } .rep table.balken td:first-child { width:32%; } .rep td.bar { width:48%; } .rep table.balken td.r { width:20%; } .rep td.bar span { display:block; height:10px; border-radius:5px; }
.rep .zwei { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1fr); gap:16px; align-items:start; }
.rep .boxkopf { display:flex; justify-content:space-between; padding:4px 8px; border-radius:6px; }
.rep .pos td { font-size:12.5px; padding:2px 6px; } .rep .pos td.r { white-space:nowrap; width:1%; }
.rep .akt { display:grid; grid-template-columns:repeat(3, minmax(0,1fr)); column-gap:16px; } .rep .akt div { display:grid; grid-template-columns:minmax(0,1fr) auto; column-gap:6px; border-bottom:1px solid var(--rule); padding:3px 0; font-size:12px; }
.rep .akt .an { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; } .rep .akt .aw { white-space:nowrap; text-align:right; font-weight:600; } .rep .akt .ak { grid-column:1 / 3; color:var(--ink2); font-size:11px; white-space:nowrap; }
.rep .akt b { font-weight:500; } .rep .akt .ar { display:inline-block; min-width:44px; text-align:right; color:var(--ink2); font-weight:400; font-size:11.5px; margin-left:6px; } .rep .akt .p { color:#5d7a3a; } .rep .akt .n { color:#a4493d; }
.rep .tw { overflow-x:auto; } .rep .hinweis2 { background:#f3ead9; border-radius:8px; padding:7px 10px; color:var(--ink2); font-size:12px; }
.rep .tr { margin-top:3px; font-size:12px; white-space:nowrap; } .rep .tz { font-size:10px; margin-left:3px; } .rep .djb text { font-family:inherit; }
.rep .rf { border-top:2px solid var(--rule); margin-top:14px; padding-top:8px; color:var(--ink2); font-size:11.5px; }
@media (max-width: 640px) { .rep .tiles { grid-template-columns:repeat(2, minmax(0,1fr)); } .rep .zwei { grid-template-columns:minmax(0,1fr); } .rep .akt { grid-template-columns:repeat(2, minmax(0,1fr)); } }
@media print { .rep { border-radius:0; } .rep .tiles { grid-template-columns:repeat(4, minmax(0,1fr)); } .rep .zwei { grid-template-columns:1fr 1fr; } .rep .akt { grid-template-columns:repeat(3, minmax(0,1fr)); } }`;

  // Stichtag für den Jahresreport eines Jahres: der Jahres-Stichtag 31.12.
  function jahresStichtag(holdings, jahr) { return Kern.stichtage(holdings).find(s => s.datum === jahr + '-12-31') || null; }

  // art: 'jahr' | 'zwischen'; xray: letzte X-Ray-Eingabe { datum, USA, ... } oder null
  function html(plan, holdings, stichtagDatum, opts) {
    opts = opts || {};
    const alle = Kern.stichtage(holdings), st = alle.filter(s => s.datum <= stichtagDatum), L = st[st.length - 1];
    if (!L) return '';
    const posJe = {}; (holdings.positionen || []).forEach(p => (posJe[p.datum] = posJe[p.datum] || []).push(p));
    st.forEach(s => { s.divJahr = Kern.divJahr(posJe[s.datum]); });
    const pos = posJe[L.datum] || [];
    const jahr = +L.datum.slice(0, 4), jahresEnde = L.datum.slice(5) === '12-31', art = opts.art || (jahresEnde ? 'jahr' : 'zwischen');
    const S = Kern.divSchaetzung(plan, L, pos, { ohneSonder: opts.ohneSonder || [] });
    const prog = Kern.prognose(plan, L, { ohneSonder: (opts.ohneSonder || []).filter(j => j <= jahr) });
    const deckung = Kern.deckungHeute(plan, L);
    const msJahr = Kern.meilenstein(plan, jahr), msFolge = Kern.meilenstein(plan, jahr + 1);
    const amp = Kern.ampel(plan, L), dAmp = Kern.divAmpel(plan, L);
    const wert = L.wert, werte = L.werte, xr = opts.xray || null;
    const einkommen = (werte['Dividenden-ETFs'] + werte.Dividendenaktien) / wert;
    const aktien = pos.filter(p => p.block === 'Dividendenaktien' && p.wert > 0).sort((a, b) => b.wert - a.wert);
    const aktWert = aktien.reduce((a, p) => a + p.wert, 0);
    // Kursgewinn wie Parqet: Wert gegen Einstand des heutigen Bestands (nur wenn alle Einzelaktien einen Einstand haben)
    const mitEinstand = aktien.length && aktien.every(p => p.einstand > 0), einstand = mitEinstand ? aktien.reduce((a, p) => a + p.einstand, 0) : null;
    const izfAkt = (L.toepfe.Dividendenaktien || {}).izf;
    const divWachstum = L.dividenden ? T.reduce((a, t) => a + ((L.toepfe[t] || {}).dividenden || 0) * ((L.toepfe[t] || {}).divWachstum || 0), 0) / L.dividenden : null;
    const jahrSt = st.filter(s => +s.datum.slice(0, 4) === jahr), vorJahr = alle.find(s => s.datum === (jahr - 1) + '-12-31');
    // Basis für den Zuwachs: Jahres-Stichtag 31.12. des Vorjahres, sonst letzter Stichtag des Vorjahres, sonst erster des Jahres
    const basis = vorJahr || alle.filter(s => +s.datum.slice(0, 4) === jahr - 1).pop() || jahrSt[0];
    const amJahresanfang = !!basis && +basis.datum.slice(0, 4) === jahr - 1;
    // Zahlungsströme aller Töpfe seit der Basis (Käufe negativ, Verkäufe und Netto-Dividenden positiv)
    const flows = basis && basis !== L && holdings.cashflows ? [].concat(...T.map(t => holdings.cashflows[t] || [])).filter(z => z.datum > basis.datum && z.datum <= L.datum) : null;
    const mitFlows = flows && Object.keys(holdings.cashflows || {}).length > 0;
    const zuwachs = basis && basis !== L ? wert - basis.wert : null;
    const kaeufe = mitFlows ? -flows.filter(z => z.betrag < 0).reduce((a, z) => a + z.betrag, 0) : null;
    const rueck = mitFlows ? flows.filter(z => z.betrag > 0).reduce((a, z) => a + z.betrag, 0) : null;
    const ertrag = mitFlows ? zuwachs - kaeufe + rueck : null;
    const rendite = mitFlows ? Kern.izfZeitraum(basis, flows, L) : null;
    // Vorjahr für die Trend-Zeilen: nur ein Stichtag aus dem Vorjahr zählt
    const vj = amJahresanfang ? basis : null;
    const vjPos = {}; if (vj) (posJe[vj.datum] || []).forEach(p => { vjPos[p.isin] = p; });
    // Positionen (Evas Schema): Pfeilrichtung = Dividendenrendite gegen Vorjahr, Farbe = Ausschüttung je Anteil der letzten 12 Monate
    // (grün gestiegen, grau ±1 %, rot gesunken). Vorrang haben die veröffentlichten Ausschüttungen; ohne sie zählen die Parqet-Zahlungen gegen den Vorjahres-Stichtag.
    const divTrend = p => trendZeichen(Kern.divTrend(p, vj ? vjPos[p.isin] : null, vj ? vj.datum : null));
    const dj = (holdings.divJahre || []), djVor = dj.find(z => z.jahr === jahr - 1);
    const gruppe = f => { const g = {}; aktien.forEach(p => { const k = f[p.isin.slice(0, 2)] || 'Übrige'; g[k] = (g[k] || 0) + p.wert; }); return Object.entries(g).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, aktWert ? v / aktWert : 0]); };
    const regionen = gruppe(REGION), waehrungen = gruppe(WAEHRUNG);

    const balken = (teile, farben) => `<div class="stapel">${teile.map(([k, v], i) => `<span style="flex:${v};background:${farben[i % farben.length]}" title="${esc(k)}"></span>`).join('')}</div>`;
    const legende = teile => `<div class="leg">${teile.map(([k, v], i) => `<span><i style="background:${PAL[i % PAL.length]}"></i>${esc(k)} <b>${pct(v, 0)}</b></span>`).join('')}</div>`;
    const zeile = (k, v, max, farbe) => `<tr><td>${esc(k)}</td><td class="bar"><span style="width:${Math.max(2, v / (max || 1) * 100)}%;background:${farbe}"></span></td><td class="r">${pct(v, 0)}</td></tr>`;
    const tile = (v, l, x) => `<div class="tile"><div class="v">${v}</div><div class="l">${l}</div>${x ? `<div class="x">${x}</div>` : ''}</div>`;
    const topfBox = (t) => { const ps = pos.filter(p => p.block === t && p.wert > 0).sort((a, b) => b.wert - a.wert);
      return `<div><div class="boxkopf" style="background:${FARBE[t]}22"><b>${t}</b><b>${eur(werte[t])}</b></div><table class="pos">${ps.map(p => `<tr><td>${esc(kurz(p.name))}</td><td class="r">${eur(p.wert)}</td><td class="r klein">${p.divRendite ? pct(p.divRendite, 1) : '–'}${divTrend(p)}</td></tr>`).join('')}</table></div>`; };
    const kor = plan.xray.korridore;
    const titel = art === 'jahr' ? 'Jahresreport ' + jahr : 'Zwischenreport ' + jahr;

    // Ergebnis des Jahres gegen die Meilensteine (nur Jahresreport)
    // Brutto-Dividenden je Kalenderjahr: abgeschlossene Jahre aus der Excel, das Stichtagsjahr aus den Positionen (am 31.12. eingegangen, sonst gezahlt plus erwartet)
    const balken2 = dj.filter(z => z.jahr < jahr && z.summe >= 100).map(z => ({ jahr: z.jahr, v: z.summe, ist: true }));
    const djJahr = dj.find(z => z.jahr === jahr), aktuell = djJahr ? djJahr.summe : L.divJahr ? L.divJahr.gesamt : null;
    if (aktuell != null) balken2.push({ jahr, v: aktuell, ist: jahresEnde || !!djJahr });
    const korJ = Kern.divKorridor(plan, jahr);
    const divHistorie = balken2.length < 2 ? '' : (() => {
      const W = 760, H = 200, n = balken2.length, slot = Math.min(110, (W - 40) / n), bw = Math.min(64, slot * 0.6), mx = Math.max(...balken2.map(b => b.v), korJ ? korJ.ziel : 0) * 1.12, y = v => 170 - v / mx * 145;
      const bars = balken2.map((b, i) => { const x = 30 + i * slot + (slot - bw) / 2; return `<rect x="${x}" y="${y(b.v)}" width="${bw}" height="${170 - y(b.v)}" rx="4" fill="${b.ist ? '#6b4a32' : '#c0905a'}"/><text x="${x + bw / 2}" y="${y(b.v) - 6}" text-anchor="middle" font-size="12" fill="#2b2420">${nf0.format(Math.round(b.v))} €</text><text x="${x + bw / 2}" y="188" text-anchor="middle" font-size="12" fill="#7a6f66">${b.jahr}</text>`; }).join('');
      const xa = 30 + (n - 1) * slot + (slot - bw) / 2;
      const ms = korJ && aktuell != null ? `<line x1="${xa - 6}" x2="${xa + bw + 6}" y1="${y(korJ.unter)}" y2="${y(korJ.unter)}" stroke="#3d6e9e" stroke-width="2" stroke-dasharray="4 3"/><text x="${xa + bw + 10}" y="${y(korJ.unter) + 4}" font-size="11" fill="#3d6e9e">Meilenstein ${nf0.format(Math.round(korJ.unter))} €</text>` : '';
      return `<h2>Brutto-Dividenden je Kalenderjahr</h2><svg class="djb" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Brutto-Dividenden je Kalenderjahr">${bars}${ms}<line x1="20" x2="${W - 20}" y1="170" y2="170" stroke="#e4dccd"/></svg>
<p class="klein" style="margin:2px 0 0">Titel des heutigen Strategie-Depots, laut Parqet.${balken2[n - 1].ist ? '' : ' ' + jahr + ' heller: gezahlt plus noch erwartet.'}${korJ ? ' Gestrichelt: Untergrenze des Dividenden-Meilensteins ' + jahr + '.' : ''}</p>`; })();
    const seitText = basis ? (amJahresanfang ? 'seit Jahresanfang' : 'seit ' + datum(basis.datum)) : '';
    const entwicklung = !zuwachs ? '' : `<h2>Entwicklung ${seitText}</h2><div class="tiles">
      ${tile((zuwachs >= 0 ? '+' : '−') + eur(Math.abs(zuwachs)), 'Zuwachs Depotwert', sgn(zuwachs / basis.wert) + ' gegen ' + eur(basis.wert) + ' am ' + datum(basis.datum) + ', mit Einzahlungen')}
      ${tile(mitFlows ? eur(kaeufe - rueck) : '–', 'Einzahlungen netto', mitFlows ? 'Käufe ' + eur(kaeufe) + ' minus Verkäufe und Dividenden ' + eur(rueck) : 'Zahlungsströme fehlen in der Excel')}
      ${tile(mitFlows ? (ertrag >= 0 ? '+' : '−') + eur(Math.abs(ertrag)) : '–', 'Ertrag', 'Kursgewinne und Dividenden, ohne Einzahlungen')}
      ${tile(rendite != null ? sgn(rendite) : '–', 'Rendite bereinigt', 'geldgewichtet (IZF) ' + seitText + ', nicht hochgerechnet')}
    </div>${amJahresanfang ? '' : `<p class="klein" style="margin:4px 0 0">Kein Stichtag zum Jahresanfang vorhanden, darum ab ${datum(basis.datum)}.</p>`}`;
    const ergebnis = art !== 'jahr' ? '' : `<h2>Ergebnis ${jahr}</h2><div class="tiles" style="grid-template-columns:repeat(2, minmax(0,1fr))">
      ${tile(eur(wert), 'Depotwert 31.12.' + jahr, msJahr ? marke(amp.farbe) + ' Meilenstein ' + keur(msJahr.untergrenze) + '–' + keur(msJahr.ziel) : marke('start'))}
      ${tile(L.divJahr ? eur(L.divJahr.gesamt) : '–', 'Brutto-Dividenden im Jahr ' + jahr, msJahr ? marke(dAmp.farbe) + ' Meilenstein ' + eur(msJahr.divUntergrenze) + '–' + eur(msJahr.divZiel) : marke('start'))}
    </div>`;

    return `<style>${CSS}</style><div class="rep">
<div class="rk"><div><h1>${titel}</h1><div class="sub">Strategie-Depot · Stand ${datum(L.datum)}</div></div>
<div><div class="gross">${eur(wert)}</div><div class="sub" style="text-align:right">ohne Trading, Cash und Krypto</div></div></div>
<div class="rm">
${ergebnis}
${entwicklung}
<h2>Aufteilung der Töpfe</h2>
${balken(T.map(t => [t, werte[t]]), T.map(t => FARBE[t]))}
<div class="leg">${T.map((t, i) => { const m = msJahr || msFolge; return `<span><i style="background:${FARBE[t]}"></i>${t} <b>${pct(werte[t] / wert, 1)}</b><small>${eur(werte[t])}${m ? ' · Plan ' + m.jahr + ': ' + pct(m.anteile[i], 0) : ''}</small></span>`; }).join('')}
<span><i style="background:#c9b48a"></i>Einkommens-Block <b>${pct(einkommen, 1)}</b><small>Ziel Ende ${Kern.uebergabeJahr(plan)}: ${pct(plan.einkommenKorridor[0], 0)}–${pct(plan.einkommenKorridor[1], 0)}${vj ? ' · Vorjahr ' + pct(vj.anteile.Einkommen, 1) : ''}</small></span></div>

<h2>Kennzahlen</h2>
<div class="tiles">
${art === 'jahr' ? tile(msFolge ? keur(msFolge.untergrenze) + ' – ' + keur(msFolge.ziel) : '–', 'Meilenstein Depotwert ' + (jahr + 1), msFolge ? 'noch ' + keur(msFolge.untergrenze - wert) + ' bis zur Untergrenze' : '')
  : tile(msJahr ? keur(msJahr.untergrenze) + ' – ' + keur(msJahr.ziel) : msFolge ? keur(msFolge.untergrenze) + ' – ' + keur(msFolge.ziel) : '–', 'Meilenstein Depotwert ' + (msJahr || msFolge || {}).jahr, (msJahr || msFolge) ? 'noch ' + keur((msJahr || msFolge).untergrenze - wert) + ' bis zur Untergrenze' : '')}
${tile(S.jahrGesamt != null ? eur(S.jahrGesamt) : '–', 'Brutto-Dividenden ' + jahr, (S.mitYtd ? (jahresEnde ? 'im Jahr gezahlt' : 'gezahlt ' + eur(S.gezahlt) + ', erwartet ' + eur(S.erwartet)) + (S.korridorJahr ? ' ' + marke(S.farbeJahr, 'plan') : '') : 'gezahlte Dividenden fehlen im Stichtag') + trendEur(S.jahrGesamt, djVor && djVor.summe, true))}
${tile(eur(S.folgeGesamt), 'Schätzung Dividenden ' + S.folge, S.korridor ? marke(S.farbe, 'plan') + ' Plan ' + eur(S.korridor.unter) + '–' + eur(S.korridor.ziel) : '')}
${tile(eur(L.dividenden), 'Jahresdividende des Bestands', 'Rendite ' + pct(L.dividenden / wert, 2) + ', Wachstum ' + pct(divWachstum, 1) + ' p.a.' + trendPp(L.dividenden / wert, vj && vj.dividenden / vj.wert, true, 2))}
${tile(pct(deckung, 0), 'Dividendendeckung', 'bei ' + pct(plan.entnahmeQuote, 1) + ' Entnahme; Prognose Ende ' + Kern.uebergabeJahr(plan) + ': ' + pct(Math.min(prog.ziel.deckung, prog.untergrenze.deckung), 0) + ', Ziel ab ' + pct(plan.deckungMin, 0) + trendPp(deckung, vj && Kern.deckungHeute(plan, vj), true))}
${tile(pct(werte.Dividendenaktien / wert, 1), 'Einzelaktien-Anteil', (plan.einzelaktienSchwelle ? 'Schwelle ' + pct(plan.einzelaktienSchwelle.wert, 0) + ' für ' + plan.einzelaktienSchwelle.jahr : '') + trendPp(werte.Dividendenaktien / wert, vj && vj.werte.Dividendenaktien / vj.wert, null))}
${aktien.length ? tile(aktien.length + ' Titel', 'Einzelaktien', 'größter: ' + esc(kurz(aktien[0].name)) + ' ' + pct(aktien[0].wert / wert, 1) + ' (max. ' + pct(plan.xray.einzelwertMax, 1) + ')') : ''}
${aktien.length ? tile(mitEinstand ? sgn(aktWert / einstand - 1) : '–', 'Kursgewinn Einzelaktien', (mitEinstand ? 'Wert ' + eur(aktWert) + ' zu Einstand ' + eur(einstand) + '; ' : 'Einstand kommt mit dem nächsten Parqet-Abruf; ') + 'IZF seit Kauf ' + pct(izfAkt) + ' p.a.') : ''}
</div>

${divHistorie}
<h2>Rendite je Topf</h2>
<div class="tw"><table><tr><th>Topf</th><th class="r">Wert</th><th class="r">seit Kauf</th><th class="r">YTD</th><th class="r">3 J.</th><th class="r">Div.-Rendite</th><th class="r">Div.-Wachstum</th></tr>
${T.map(t => { const z = L.toepfe[t] || {}; return `<tr><td><i style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${FARBE[t]};margin-right:6px"></i>${t}</td><td class="r">${eur(z.wert)}</td><td class="r">${pct(z.izf)}</td><td class="r">${pct(z.izfYtd)}</td><td class="r">${pct(z.izf3)}</td><td class="r">${pct(z.divRendite, 2)}${trendZeichen(Kern.topfDivTrend(L, vj, pos, vj ? (posJe[vj.datum] || []) : [], t))}</td><td class="r">${pct(z.divWachstum)}</td></tr>`; }).join('')}
</table></div>
<p class="klein" style="margin:4px 0 0">IZF p.a.; YTD wie in Parqet auf ein Jahr hochgerechnet.</p>

<div class="zwei">
<div><h2>Einzelaktien nach Region</h2><table class="balken">${regionen.map(([k, v], i) => zeile(k, v, regionen[0][1], PAL[i])).join('')}</table>
<h2 style="font-size:14px">nach Währung</h2>${balken(waehrungen, PAL)}${legende(waehrungen)}</div>
<div><h2>X-Ray Gesamtdepot</h2><table><tr><th>Bereich</th><th class="r">Korridor</th><th class="r">Ist</th><th></th></tr>${Object.keys(kor).map(k => {
  const v = xr ? xr[k] : null, ok = v == null ? null : v >= kor[k][0] && v <= kor[k][1];
  return `<tr><td>${k}</td><td class="r">${pct(kor[k][0], 0)}–${pct(kor[k][1], 0)}</td><td class="r">${pct(v, 0)}</td><td>${ok == null ? '' : ok ? '✓' : '!'}</td></tr>`; }).join('')}</table>
<p class="hinweis2" style="margin-top:8px">${xr ? 'Stand ' + datum(xr.datum) + ' laut deiner Eingabe (Termine, X-Ray).' : 'Regionen und Sektoren des ganzen Depots (mit den ETFs) zeigt Parqet nur in der X-Ray-Ansicht. Trag sie unter Termine, X-Ray ein, dann erscheinen sie hier.'}</p></div>
</div>

<h2>Positionen je Topf</h2>
<div class="zwei">${topfBox('Wachstum')}<div>${topfBox('Dividenden-ETFs')}
<div style="margin-top:12px"><div class="boxkopf" style="background:#5b403011"><b>Stichtage ${jahr}</b><b></b></div><table class="pos">
${(vorJahr ? [vorJahr] : []).concat(jahrSt).map(s => `<tr><td>${datum(s.datum)}</td><td class="r">${eur(s.wert)}</td><td class="r klein">${eur(s.dividenden)} Div. p.a.</td></tr>`).join('')}
</table></div></div></div>
${(vj || pos.some(p => p.aus12Vj > 0)) ? '<p class="klein" style="margin:4px 0 0">Pfeil neben der Dividendenrendite: Richtung gegen das Vorjahr; Farbe = Ausschüttung je Anteil der letzten 12 Monate gegen die 12 Monate davor, laut Veröffentlichung in Originalwährung (grün gestiegen, grau etwa gleich, rot gesunken).</p>' : ''}

${aktien.length ? `<h2 style="display:flex;justify-content:space-between"><span>Dividendenaktien (${aktien.length} Titel)</span><span>${eur(aktWert)}</span></h2>
<div class="akt">${aktien.map(p => { const k = p.einstand > 0 ? p.wert / p.einstand - 1 : null, tage = p.seit ? (Kern.d(L.datum) - Kern.d(p.seit)) / 864e5 : 999,
    // unter einem Jahr gehalten: Rendite über die Haltedauer statt hochgerechnet (sonst Ausreißer)
    izf = p.izf == null ? null : tage < 365 ? Math.pow(1 + p.izf, tage / 365) - 1 : p.izf, f = v => v == null ? '–' : `<b class="${v >= 0 ? 'p' : 'n'}">${sgn(v, 0)}</b>`;
  return `<div><span class="an">${esc(kurz(p.name))}</span><span class="aw">${eur(p.wert)}<small class="ar">${p.divRendite ? pct(p.divRendite, 1) : '–'}${divTrend(p)}</small></span><span class="ak">Kurs ${f(k)} · IZF ${f(izf)}${tage < 365 ? '*' : ''}</span></div>`; }).join('')}</div>
<p class="klein" style="margin:4px 0 0">Grau neben dem Wert: Dividendenrendite p.a.; der Pfeil zeigt, wohin sie sich gegen das Vorjahr bewegt hat, seine Farbe die Dividende je Anteil (grün gestiegen, grau etwa gleich, rot gesunken); Kurs: Kursgewinn auf den heutigen Bestand gegen den Einstand, wie in Parqet. IZF: Rendite p.a. seit dem ersten Kauf, mit Verkäufen und Dividenden; * unter einem Jahr gehalten, Rendite über die Haltedauer.</p>` : ''}

<h2>Ausblick ${art === 'jahr' || L.datum.slice(5, 7) === '12' ? jahr + 1 : 'bis Jahresende'}</h2>
<div class="tiles" style="grid-template-columns:repeat(2, minmax(0,1fr))">
${(() => { const j = art === 'jahr' || L.datum.slice(5, 7) === '12' ? jahr + 1 : jahr, sp = Kern.sparrate(plan, j), sum = T.reduce((a, t) => a + (sp[t] || 0), 0);
  return tile(eur(sum) + ' / Monat', 'Sparplan ' + j, T.map(t => t.replace('Dividenden-ETFs', 'Div.-ETFs').replace('Dividendenaktien', 'Aktien') + ' ' + eur(sp[t])).join(' · ')); })()}
${(() => { const m = art === 'jahr' || L.datum.slice(5, 7) === '12' ? msFolge : msJahr || msFolge; return tile(m ? keur(m.untergrenze) + ' – ' + keur(m.ziel) : '–', 'Meilenstein Depotwert 31.12.' + (m ? m.jahr : ''), m ? 'Dividenden im Jahr ' + eur(m.divUntergrenze) + '–' + eur(m.divZiel) : ''); })()}
</div>

<div class="rf">Quelle: Holdings-Excel (Parqet-Stichtag ${datum(L.datum)}) und Plan. Dividenden brutto. Kursgewinn der Einzelaktien gegen den Einstand des heutigen Bestands (Parqet). Region und Währung der Einzelaktien nach Sitzland (ISIN), nicht nach Umsatz. Keine Anlageberatung.</div>
</div></div>`;
  }
  return { html, jahresStichtag, trendZeichen };
});
