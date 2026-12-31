// Oberfläche der Ansparphasen-App. Persönliche Daten kommen nur aus den geladenen Dateien.
'use strict';
const $ = id => document.getElementById(id);
const FARBE = { 'Wachstum': 'var(--s1)', 'Dividenden-ETFs': 'var(--s2)', 'Dividendenaktien': 'var(--s3)' };
const KURZ = { 'Wachstum': 'Wachstum', 'Dividenden-ETFs': 'Div.-ETFs', 'Dividendenaktien': 'Aktien' };
const LEER = () => ({ erledigt: {}, sonder: {}, lombard: false, xray: {}, abstand: null, cash: null });
// Alles nur im Arbeitsspeicher. Dauerhaft liegt es in der Daten-Datei (Plan, Notizen, Stichtage aus Parqet-Abrufen) und der Excel.
// holdings = Excel und App-Stichtage zusammengeführt (bei gleichem Datum gilt die Excel).
let plan = null, holdings = null, excel = null, stichtageApp = [], notizen = LEER(), einstellungen = {}, meta = {}, ungespeichert = false;
let modus = 'datei', speicherFehler = false, abrufLaeuft = false, abrufSpaeter = false, nichtZugeordnet = [];
function datenInhalt(ts) { return { app: 'ansparphase', version: 1, gespeichert: ts || new Date().toISOString(), plan, notizen, einstellungen, stichtage: stichtageApp }; }
const KONFLIKT = 'Die Daten-Datei wurde inzwischen auf einem anderen Gerät geändert.\n\nOK: Datei neu laden (deine letzte Änderung hier geht verloren).\nAbbrechen: Datei mit dem Stand hier überschreiben.';
async function speichernJetzt(manuell, inhalt) {
  inhalt = inhalt || datenInhalt();
  try {
    let r;
    if (modus === 'pi') {
      r = await Pi.datenSpeichern(inhalt);
      if (r.konflikt) {
        if (confirm(KONFLIKT)) { const j = await Pi.datenLaden(); if (j) datenAnwenden(j, 'Pi'); return; }
        r = await Pi.datenSpeichern(inhalt, true);
      }
    } else {
      r = await Datei.speichern(inhalt, meta.datenName);
      if (r.konflikt) {
        if (confirm(KONFLIKT)) { const d = await Datei.wiederOeffnen('daten'); if (d) await datenUebernehmen(d); return; }
        r = await Datei.ueberschreibenErzwingen(inhalt);
      }
    }
    meta.gespeichert = inhalt.gespeichert; ungespeichert = false; speicherFehler = false; hinweis(); backupHinweis();
    if (manuell || (r.art !== 'datei' && r.art !== 'pi')) toast(r.art === 'download' ? 'Datei heruntergeladen: in iCloud ersetzen' : r.art === 'geteilt' ? 'Weitergegeben: alte Datei in iCloud ersetzen' : r.art === 'pi' ? 'Auf dem Pi gespeichert' : 'Gespeichert');
  } catch (e) { if (e && e.name !== 'AbortError') { speicherFehler = true; hinweis(); toast('Speichern fehlgeschlagen: ' + e.message); } }
}
const autoSpeichern = () => modus === 'pi' || Datei.verbunden();
function notizenSpeichern() { ungespeichert = true; hinweis(); if (autoSpeichern()) speichernJetzt(false); }
function hinweis() { const h = $('ungespeichert'); if (h) h.hidden = !ungespeichert || (autoSpeichern() && !speicherFehler); }
// Einmalig: was frühere Versionen im Browser abgelegt haben, übernehmen und dort löschen
function altlastenUebernehmen() {
  try {
    const keys = Object.keys(localStorage).filter(k => k.startsWith('anspar.'));
    if (!keys.length) return;
    const get = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
    const p = get('anspar.plan'), n = get('anspar.notizen'), h = get('anspar.holdings');
    if (p && p.meilensteine) { plan = p; notizen = Object.assign(LEER(), n || {}); meta.datenName = 'Ansparphase-Daten.json'; ungespeichert = true; }
    if (h && h.verlauf) { excel = h; meta.xlsxName = 'aus früherem Browser-Stand'; zusammenfuehren(); }
    keys.forEach(k => localStorage.removeItem(k));
    setTimeout(() => toast('Alte Browserdaten übernommen und gelöscht. Bitte „Daten speichern“.'), 300);
  } catch (e) { }
}
altlastenUebernehmen();
window.addEventListener('beforeunload', e => { if (ungespeichert) { e.preventDefault(); e.returnValue = ''; } });

// ---------- Format ----------
const nf0 = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });
const eur = v => v == null || isNaN(v) ? '–' : nf0.format(Math.round(v)) + ' €';
const keur = v => v == null || isNaN(v) ? '–' : nf0.format(Math.round(v / 1000)) + ' T€';
const pct = (v, n = 1) => v == null || isNaN(v) ? '–' : (v * 100).toLocaleString('de-DE', { minimumFractionDigits: n, maximumFractionDigits: n }) + '\u00a0%';
const pp = v => (v >= 0 ? '+' : '−') + Math.abs(v * 100).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' Pkt.';
const datum = s => s ? s.slice(8, 10) + '.' + s.slice(5, 7) + '.' + s.slice(0, 4) : '–';
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const heute = () => new Date().toISOString().slice(0, 10);
function toast(t) { const e = $('toast'); e.textContent = t; e.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(() => e.style.display = 'none', 2600); }

// ---------- Abgeleitete Daten ----------
function ableiten() {
  const st = Kern.stichtage(holdings);
  const letzt = st[st.length - 1];
  const xrayListe = (Object.keys(notizen.xray).map(k => Object.assign({ datum: k, quelle: 'App' }, notizen.xray[k]))).sort((a, b) => a.datum < b.datum ? -1 : 1);
  const xray = xrayListe[xrayListe.length - 1] || null;
  const marktListe = [];
  if (notizen.abstand) marktListe.push(Object.assign({ quelle: 'Handeingabe' }, notizen.abstand));
  marktListe.sort((a, b) => a.datum < b.datum ? -1 : 1);
  const markt = marktListe[marktListe.length - 1] || null;
  const ohneSonder = Object.keys(notizen.sonder).filter(j => notizen.sonder[j]).map(Number);
  // Entnahme im ersten Entnahmejahr: auf den Dezember-Stichtag davor, falls vorhanden
  const basisSt = st.filter(s => s.datum.slice(0, 7) === Kern.uebergabeJahr(plan) + '-12').pop();
  const prog = Kern.prognose(plan, letzt, { ohneSonder: ohneSonder.filter(j => j <= +letzt.datum.slice(0, 4)), entnahmeBasis: basisSt ? basisSt.wert : undefined });
  const positionen = (holdings.positionen || []).filter(p => p.datum === letzt.datum);
  // je Stichtag die im Kalenderjahr eingegangenen Dividenden (gezahlt + noch erwartet), Grundlage der Dividenden-Ampel
  const posJe = {}; (holdings.positionen || []).forEach(p => (posJe[p.datum] = posJe[p.datum] || []).push(p));
  st.forEach(s => { s.divJahr = Kern.divJahr(posJe[s.datum]); });
  const divSch = Kern.divSchaetzung(plan, letzt, positionen, { ohneSonder });
  // Vorjahr für die Dividenden-Trendpfeile: letzter Stichtag des Vorjahres und seine Positionen
  const vj = st.filter(s => +s.datum.slice(0, 4) === +letzt.datum.slice(0, 4) - 1).pop() || null;
  const posVj = vj ? (posJe[vj.datum] || []) : [], vjPos = {}; posVj.forEach(p => { vjPos[p.isin] = p; });
  return { vj, posVj, vjPos, divSch, st, letzt, xray, xrayListe, ohneSonder, markt, prog, positionen, ampel: Kern.ampel(plan, letzt), divAmpel: Kern.divAmpel(plan, letzt), kuerz: Kern.kuerzungen(holdings.divCheck, 0.25), deckung: Kern.deckungHeute(plan, letzt), zweiRot: Kern.zweiJahreRot(plan, st) };
}

// ---------- Diagramme (SVG) ----------
function breite() { const m = document.querySelector('main'); return Math.round((m ? m.clientWidth : 760) - 24 - 34); }
function svg(w, h, inner) { return `<svg viewBox="0 0 ${w} ${h}" role="img">${inner}</svg>`; }
function skala(roh, n) { const st = niceMax(roh / n); return { max: st * Math.ceil(roh / st), step: st }; }
function niceMax(v) { const p = Math.pow(10, Math.floor(Math.log10(v))); const s = [1, 2, 2.5, 5, 10].find(x => x * p >= v); return s * p; }
// Tooltip: Maus zeigt beim Überfahren; Touch zeigt beim Antippen und bleibt stehen, bis derselbe Punkt,
// der Tooltip oder eine Stelle außerhalb der Grafik angetippt wird
let tipAktiv = null; // { el, p }
function tipWeg() {
  const tip = $('tip'); if (tip) tip.style.display = 'none';
  if (tipAktiv) { const c = tipAktiv.el.querySelector('.cross'); if (c) c.style.display = 'none'; }
  tipAktiv = null;
}
function tipBind(el, punkte) {
  // punkte: [{x (0..1 der Breite), px, html}]
  const tip = $('tip');
  const naechster = ev => {
    const r = el.getBoundingClientRect(), cx = (ev.touches ? ev.touches[0].clientX : ev.clientX) - r.left;
    let best = null, bd = 1e9; punkte.forEach(p => { const dd = Math.abs(p.x * r.width - cx); if (dd < bd) { bd = dd; best = p; } });
    return best;
  };
  const zeigen = best => {
    if (!best) return;
    if (tipAktiv && tipAktiv.el !== el) tipWeg();
    tip.innerHTML = best.html; tip.style.display = 'block';
    const host = el.getBoundingClientRect();
    let left = host.left + best.x * host.width + window.scrollX + 12;
    if (left + tip.offsetWidth > window.scrollX + document.documentElement.clientWidth - 8) left -= tip.offsetWidth + 24;
    tip.style.left = left + 'px'; tip.style.top = (host.top + window.scrollY + 8) + 'px';
    const cross = el.querySelector('.cross'); if (cross) { cross.setAttribute('x1', best.px); cross.setAttribute('x2', best.px); cross.style.display = ''; }
    tipAktiv = { el, p: best };
  };
  el.addEventListener('mousemove', ev => { if (!beruehrt) zeigen(naechster(ev)); }); // nach Touch kommen nachgeahmte Mausereignisse: ignorieren
  el.addEventListener('mouseleave', () => { if (!beruehrt) tipWeg(); });
  el.addEventListener('touchstart', ev => { beruehrt = true; const b = naechster(ev); if (tipAktiv && tipAktiv.el === el && tipAktiv.p === b) tipWeg(); else zeigen(b); }, { passive: true });
  el.addEventListener('touchmove', ev => zeigen(naechster(ev)), { passive: true });
}
let beruehrt = false;
document.addEventListener('touchstart', ev => { if (tipAktiv && !tipAktiv.el.contains(ev.target)) tipWeg(); }, { passive: true });

// ---------- Zeit-Diagramme (Pfad und Dividenden) ----------
let zeitraum = 'alles'; // gemerkt in der Daten-Datei (einstellungen.zeitraum), nicht im Browser
let divNetto = false; // Brutto/Netto im Dividenden-Tab, gemerkt in der Daten-Datei (einstellungen.divNetto)
const nfT = t => divNetto ? Kern.nettoFaktor(plan, t) : 1;
// Summe je Topf mit dem Netto-Faktor; ohne Topf-Werte bleibt der Gesamtwert
// Steuer-Umschalter (gemeinsam für Dividenden-Tab und Meilensteine)
const steuerSeg = (stil) => `<div class="seg" style="${stil || 'margin-bottom:10px'}"><button data-dsteuer="brutto" class="${divNetto ? '' : 'on'}">Brutto</button><button data-dsteuer="netto" class="${divNetto ? 'on' : ''}">Netto</button></div>`;
function divSt(s) { const v = Kern.TOEPFE.map(t => (s.toepfe && s.toepfe[t] || {}).dividenden); return divNetto && v.every(x => x != null) ? Kern.TOEPFE.reduce((a, t, i) => a + v[i] * nfT(t), 0) : s.dividenden; }
const BN = () => divNetto ? 'Netto' : 'Brutto';
const divJ = s => !s.divJahr ? null : divNetto ? Kern.TOEPFE.reduce((a, t) => a + s.divJahr.toepfe[t] * nfT(t), 0) : s.divJahr.gesamt;
const ZEITRAEUME = [['ytd', 'YTD'], ['1', '1 J.'], ['3', '3 J.'], ['5', '5 J.'], ['alles', 'Alles']];
// Umschalter in zwei Gruppen: Rückschau (YTD bis 5 J., zurück ab dem letzten Stichtag) und Prognose (Plan-Start bis Ende der Planlaufzeit).
// Ein Rückschau-Zeitraum, der nichts Neues zeigt (der kürzere beginnt schon bei den ersten Daten), ist ausgegraut.
function zeitraumSeg(D) {
  const frueh = [plan.start.datum, D.st[0].datum].sort()[0];
  const vonRoh = k => { const ende = [heute(), D.letzt.datum].sort().pop(), e = Kern.d(ende);
    return k === 'ytd' ? ende.slice(0, 4) + '-01-01' : Kern.iso(new Date(Date.UTC(e.getUTCFullYear() - +k, e.getUTCMonth(), e.getUTCDate()))); };
  let vorher = null;
  const rueck = ZEITRAEUME.filter(([k]) => k !== 'alles').map(([k, t]) => { const leer = vorher && vonRoh(vorher) <= frueh; vorher = k;
    return `<button data-zr="${k}" class="${zeitraum === k ? 'on' : ''}" ${leer && zeitraum !== k ? 'disabled title="Noch keine älteren Daten"' : ''}>${t}</button>`; }).join('');
  const b = bereich(D);
  const text = b.alles ? `Rückschau ab ${datum(b.von)} und Prognose bis ${datum(b.bis)}` : `Rückschau ${datum(b.von)} bis ${datum(D.letzt.datum)}`;
  return `<div class="zr"><div><small>Rückschau</small><div class="seg">${rueck}</div></div><div><small>Prognose</small><div class="seg"><button data-zr="alles" class="${zeitraum === 'alles' ? 'on' : ''}">Bis ${Kern.endJahr(plan)}</button></div></div></div>
    <p class="muted" style="margin:6px 0 10px">${text}</p>`;
}
// Anzeigebereich: „Alles“ = Plan-Start bis Ende der Planlaufzeit; sonst zurück ab dem letzten Stichtag (bzw. heute)
function bereich(D) {
  if (zeitraum === 'alles') return { von: plan.start.datum, bis: Kern.endJahr(plan) + '-12-31', alles: true };
  const ende = [heute(), D.letzt.datum].sort().pop(), e = Kern.d(ende);
  const frueh = [plan.start.datum, D.st[0].datum].sort()[0]; // nicht vor den ersten Daten beginnen
  let von = zeitraum === 'ytd' ? ende.slice(0, 4) + '-01-01' : Kern.iso(new Date(Date.UTC(e.getUTCFullYear() - +zeitraum, e.getUTCMonth(), e.getUTCDate())));
  if (von < frueh) von = frueh;
  const rand = Math.max(7, Math.round((e - Kern.d(von)) / 864e5 * 0.04));
  return { von, bis: Kern.iso(new Date(e.getTime() + rand * 864e5)), alles: false };
}
const MON = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
// cfg: { band(datum) -> [unter, ziel] | null, ist: [{datum, wert}], linien: [[{datum, wert}]] (gestrichelt), tip(datum) -> html, H }
function zeitDiagramm(host, D, cfg) {
  const W = Math.max(320, breite()), H = cfg.H || Math.round(W < 500 ? 260 : 300), L = 58, R = 10, T = 14, B = 28;
  const b = bereich(D), t0 = Kern.d(b.von).getTime(), t1 = Kern.d(b.bis).getTime();
  const tage = [];
  for (let t = t0; t <= t1; t += Math.max(1, Math.round((t1 - t0) / 864e5 / 120)) * 864e5) tage.push(Kern.iso(new Date(t)));
  if (tage[tage.length - 1] !== b.bis) tage.push(b.bis);
  const bandP = tage.map(d => ({ d, w: cfg.band(d) })).filter(x => x.w);
  const ist = cfg.ist.filter(p => p.datum >= b.von && p.datum <= b.bis && p.wert != null);
  const linien = (cfg.linien || []).map(l => l.filter(p => p.datum >= b.von && p.datum <= b.bis));
  const werte = [].concat(...bandP.map(x => x.w), ist.map(p => p.wert), ...linien.map(l => l.map(p => p.wert)));
  if (!werte.length) { host.innerHTML = '<p class="muted">Keine Werte in diesem Zeitraum.</p>'; return; }
  let lo = Math.min(...werte), hi = Math.max(...werte); if (hi - lo < hi * 0.02) { lo -= hi * 0.02; hi += hi * 0.02; }
  const sk = skala((hi - lo) * 1.1, 4), ymin = Math.max(0, Math.floor((lo - (hi - lo) * 0.05) / sk.step) * sk.step), ymax = ymin + sk.step * Math.ceil((hi - ymin) / sk.step);
  const X = d => L + (Kern.d(d).getTime() - t0) / (t1 - t0) * (W - L - R), Y = v => T + (1 - (v - ymin) / (ymax - ymin)) * (H - T - B);
  let g = '';
  for (let v = ymin; v <= ymax + 1e-6; v += sk.step) g += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--grid)"/><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end" font-size="12" fill="var(--ink2)">${sk.step < 1000 ? eur(v) : keur(v)}</text>`;
  // Achse: Jahre (31.12. = Meilenstein) bei mehr als zwei Jahren, sonst Quartale
  const j0 = +b.von.slice(0, 4), j1 = +b.bis.slice(0, 4);
  if ((t1 - t0) / 864e5 > 730) {
    const n = j1 - j0, schritt = W < 500 && n > 7 ? 2 : 1;
    for (let j = j0; j <= j1; j++) { const d = j + '-12-31'; if (d < b.von || d > b.bis || (j1 - j) % schritt) continue; g += `<text x="${X(d)}" y="${H - 8}" text-anchor="${X(d) > W - R - 20 ? 'end' : 'middle'}" font-size="12" fill="var(--ink2)">${j}</text>`; }
  } else if ((t1 - t0) / 864e5 < 100) {
    const schritt = Math.max(1, Math.round((t1 - t0) / 864e5 / 4)) * 864e5;
    for (let t = t0; t <= t1 - schritt / 2; t += schritt) { const d = Kern.iso(new Date(t)); g += `<text x="${X(d)}" y="${H - 8}" text-anchor="${t === t0 ? 'start' : 'middle'}" font-size="12" fill="var(--ink2)">${d.slice(8, 10)}.${d.slice(5, 7)}.</text>`; }
  } else {
    const monate = (t1 - t0) / 864e5 > 400 ? [0, 6] : [0, 3, 6, 9];
    for (let j = j0; j <= j1; j++) monate.forEach(m => { const d = Kern.iso(new Date(Date.UTC(j, m, 1))); if (d < b.von || d > b.bis) return; g += `<line x1="${X(d)}" x2="${X(d)}" y1="${T}" y2="${H - B}" stroke="var(--grid)"/><text x="${X(d)}" y="${H - 8}" text-anchor="${X(d) > W - R - 24 ? 'end' : X(d) < L + 20 ? 'start' : 'middle'}" font-size="12" fill="var(--ink2)">${MON[m]} ${String(j).slice(2)}</text>`; });
  }
  if (bandP.length > 1) {
    g += `<polygon points="${bandP.map(x => `${X(x.d)},${Y(x.w[1])}`).join(' ')} ${bandP.slice().reverse().map(x => `${X(x.d)},${Y(x.w[0])}`).join(' ')}" fill="var(--band)"/>`;
    [0, 1].forEach(k => g += `<polyline points="${bandP.map(x => `${X(x.d)},${Y(x.w[k])}`).join(' ')}" fill="none" stroke="var(--accent)" stroke-width="1.5" opacity=".55"/>`);
  }
  linien.forEach(l => { if (l.length > 1) g += `<polyline points="${l.map(q => `${X(q.datum)},${Y(q.wert)}`).join(' ')}" fill="none" stroke="var(--ink2)" stroke-width="2" stroke-dasharray="5 4"/>`; });
  if (ist.length > 1) g += `<polyline points="${ist.map(p => `${X(p.datum)},${Y(p.wert)}`).join(' ')}" fill="none" stroke="var(--ink)" stroke-width="2"/>`;
  const r = ist.length > 40 ? 3 : 5;
  ist.forEach(p => g += `<circle cx="${X(p.datum)}" cy="${Y(p.wert)}" r="${r}" fill="var(--ink)" stroke="var(--card)" stroke-width="2"/>`);
  g += `<line class="cross" x1="0" x2="0" y1="${T}" y2="${H - B}" stroke="var(--ink2)" stroke-width="1" style="display:none"/>`;
  host.innerHTML = svg(W, H, g);
  // Hover: jeder Stichtag, dazu im Gesamtbild die Jahresenden
  const punkte = ist.map(p => p.datum);
  if (b.alles) for (let j = j0; j <= j1; j++) { const d = j + '-12-31'; if (!punkte.some(x => x.slice(0, 4) === String(j) && x.slice(5, 7) === '12')) punkte.push(d); }
  tipBind(host, punkte.filter(d => d >= b.von && d <= b.bis).map(d => { const px = X(d); return { x: px / W, px, html: cfg.tip(d) }; }));
}
function pfadDiagramm(host, D) {
  const b = bereich(D), mitProg = b.alles;
  zeitDiagramm(host, D, {
    band: d => d < plan.start.datum ? null : [Kern.planWert(plan, 'untergrenze', d), Kern.planWert(plan, 'ziel', d)],
    ist: D.st.map(s => ({ datum: s.datum, wert: s.wert })),
    linien: mitProg ? ['ziel', 'untergrenze'].map(a => D.prog[a].punkte.map(q => ({ datum: q.datum, wert: q.wert }))) : [],
    tip: d => { const s = D.st.find(x => x.datum === d), m = d.slice(5) === '12-31' ? Kern.meilenstein(plan, +d.slice(0, 4)) : null;
      const pr = D.prog.ziel.punkte.find(p => p.datum === d), pu = D.prog.untergrenze.punkte.find(p => p.datum === d);
      return `<b>${datum(d)}</b>` + (s ? `<br>Ist: <b>${eur(s.wert)}</b>` : '') + (m ? `<br>Meilenstein ${keur(m.untergrenze)} bis ${keur(m.ziel)}` : d >= plan.start.datum ? `<br>Plan ${keur(Kern.planWert(plan, 'untergrenze', d))} bis ${keur(Kern.planWert(plan, 'ziel', d))}` : '') + (!s && pr && pu ? `<br>Fortschreibung ${keur(pu.wert)} bis ${keur(pr.wert)}` : ''); }
  });
}
function divDiagramm(host, D) {
  // Plan: Linien zwischen den Dividenden-Meilensteinen am 31.12. (Untergrenze und Ziel); Ist je Stichtag: im Jahr eingegangen (gezahlt + noch erwartet).
  // Der Tooltip vergleicht mit dem Meilenstein des Stichtagsjahres, weil beide für dasselbe Kalenderjahr gelten.
  const q = D.letzt.dividenden ? divSt(D.letzt) / D.letzt.dividenden : 1; // Netto: Steueranteil des letzten Stichtags
  const ms = plan.meilensteine.filter(m => m.divZiel != null).sort((x, y) => x.jahr - y.jahr).map(m => ({ d: m.jahr + '-12-31', u: m.divUntergrenze * q, z: m.divZiel * q }));
  const band = d => {
    for (let i = 0; i < ms.length; i++) {
      if (d === ms[i].d) return [ms[i].u, ms[i].z];
      if (i > 0 && d > ms[i - 1].d && d < ms[i].d) { const a = ms[i - 1], c = ms[i], f = (Kern.d(d) - Kern.d(a.d)) / (Kern.d(c.d) - Kern.d(a.d)); return [a.u + (c.u - a.u) * f, a.z + (c.z - a.z) * f]; }
    }
    return null;
  };
  const planJahr = d => { const m = Kern.meilenstein(plan, +d.slice(0, 4)); return m && m.divZiel != null ? [m.divUntergrenze * q, m.divZiel * q] : null; };
  zeitDiagramm(host, D, {
    H: 240, band,
    ist: D.st.filter(s => s.divJahr).map(s => ({ datum: s.datum, wert: divJ(s) })),
    tip: d => { const s = D.st.find(x => x.datum === d && x.divJahr), w = s ? planJahr(d) : band(d);
      return `<b>${datum(d)}</b>` + (s ? `<br>Im Jahr ${d.slice(0, 4)} ${d.slice(5) === '12-31' ? 'gezahlt' : 'gezahlt + erwartet'}: <b>${eur(divJ(s))}</b>` : '') + (w ? `<br>Plan ${s ? d.slice(0, 4) : ''}${s ? ': ' : ''}${eur(w[0])} bis ${eur(w[1])}` : ''); }
  });
}

// Gestapelter Balken der Töpfe; mit titel antippbar (Evas Wunsch vom 31.12.2026): Tooltip mit Wert und Anteil je Topf,
// der angetippte Teil fett. euro = false, wenn werte schon Anteile sind (Plan)
let balkenDaten = [];
function stapelBalken(werte, titel, euro = true) {
  const s = Kern.TOEPFE.reduce((a, t) => a + (werte[t] || 0), 0) || 1;
  let links = 0;
  const pk = titel ? Kern.TOEPFE.filter(t => werte[t] > 0).map(t => { const b = werte[t] / s, x = links + b / 2; links += b;
    return { x, px: 0, html: `<b>${esc(titel)}</b>` + Kern.TOEPFE.map(u => { const z = `<i style="display:inline-block;width:9px;height:9px;border-radius:2px;background:${FARBE[u]};margin-right:5px"></i>${u}: ${euro ? eur(werte[u] || 0) + ' · ' : ''}${pct((werte[u] || 0) / s)}`; return '<br>' + (u === t ? `<b>${z}</b>` : z); }).join('') + (euro ? `<br>Summe ${eur(s)}` : '') }; }) : null;
  const id = pk ? balkenDaten.push(pk) - 1 : -1;
  return `<div class="bar${pk ? ' tbar' : ''}"${pk ? ` data-tb="${id}"` : ''}>` + Kern.TOEPFE.map(t => `<span style="width:${(werte[t] || 0) / s * 100}%;background:${FARBE[t]}"></span>`).join('') + '</div>';
}
function balkenBinden(host) { host.querySelectorAll('.tbar').forEach(el => tipBind(el, balkenDaten[+el.dataset.tb] || [])); }
const legende = () => '<div class="legend">' + Kern.TOEPFE.map(t => `<span><i style="background:${FARBE[t]}"></i>${t}</span>`).join('') + '</div>';


// ---------- Ansichten ----------
const AMPEL_TEXT = { gruen: 'Über dem Zielpfad', gelb: 'Zwischen Untergrenze und Ziel', rot: 'Unter der Untergrenze', start: 'Ausgangsstand' };
function tag(ok, text) { return `<span class="tag ${ok === true ? 'ok' : ok === false ? 'bad' : ''}">${esc(text)}</span>`; }
function imKorridor(v, k) { return v == null ? null : v >= k[0] && v <= k[1]; }

function cockpit(D) {
  const L = D.letzt, a = D.ampel, ersterM = plan.meilensteine[0];
  const crash = D.markt ? Kern.crashStufe(plan, D.markt.abstand) : null;
  const kom = termineListe().filter(t => !notizen.erledigt[t.id]).slice(0, 3);
  const pz = D.prog.ziel, pu = D.prog.untergrenze;
  const sub = a.farbe === 'start' ? `Erster Meilenstein 31.12.${ersterM.jahr}: Ziel ${eur(ersterM.ziel)}, Untergrenze ${eur(ersterM.untergrenze)}`
    : `Planpfad am ${datum(L.datum)}: Ziel ${eur(a.ziel)}, Untergrenze ${eur(a.unter)}`;
  const da = D.divAmpel;
  const jL = L.datum.slice(0, 4), divIst = L.divJahr ? `Im Jahr ${jL} ${L.datum.slice(5) === '12-31' ? 'gezahlt' : 'gezahlt und erwartet'}: ${eur(L.divJahr.gesamt)}` : `Jahresdividende ${eur(L.dividenden)}`;
  const divTxt = da.farbe === 'start' ? `${divIst}; Meilenstein ${ersterM.jahr}: ${eur(ersterM.divUntergrenze)} bis ${eur(ersterM.divZiel)} im Jahr.`
    : da.farbe === 'fehlt' ? `Die gezahlten Dividenden fehlen im Stichtag (Spalte „Dividenden brutto YTD“); Plan ${jL}: ${eur(da.unter)} bis ${eur(da.ziel)}.`
    : `${divIst}; Plan ${jL}: ${eur(da.unter)} bis ${eur(da.ziel)}.`;
  const ampelTxt = a.farbe === 'start' ? 'Bewertet wird ab dem ersten Meilenstein.' : a.farbe === 'gruen' ? `${eur(a.abstandZiel)} über dem Ziel.` : a.farbe === 'gelb' ? `${eur(-a.abstandZiel)} unter dem Ziel, ${eur(a.abstandUnter)} über der Untergrenze.` : `${eur(-a.abstandUnter)} unter der Untergrenze.`;
  $('v-cockpit').innerHTML = piKarte() + `
    <div class="card hero"><div class="label">Strategie-Depot am ${datum(L.datum)}</div><div class="big">${eur(L.wert)}</div><div class="sub">${sub}</div></div>
    ${D.zweiRot ? `<div class="card"><div class="hinweis">Zwei Jahre in Folge unter der Untergrenze (bis ${D.zweiRot}). Laut Plan die Entnahmehöhe ab ${Kern.uebergabeJahr(plan) + 1} neu planen.</div></div>` : ''}
    <div class="card"><h2>Ampel</h2>
      <div class="ampel geh" data-ziel="pfad"><div class="dot ${a.farbe}">${a.farbe === 'gruen' ? '✓' : a.farbe === 'start' ? '•' : '!'}</div><div><div class="status">Depotwert: ${AMPEL_TEXT[a.farbe]}</div><div class="muted">${ampelTxt}</div></div></div>
      <div class="ampel geh" data-ziel="div" style="margin-top:12px"><div class="dot ${da.farbe === 'fehlt' ? 'start' : da.farbe}">${da.farbe === 'gruen' ? '✓' : da.farbe === 'start' || da.farbe === 'fehlt' ? '•' : '!'}</div><div><div class="status">Dividenden: ${da.farbe === 'fehlt' ? 'Wert fehlt' : AMPEL_TEXT[da.farbe]}</div><div class="muted">${divTxt}</div></div></div>
      ${kuerzAmpel(D.kuerz)}</div>
    <div class="card"><h2>Kennzahlen</h2><div class="tiles">
      <div class="tile geh" data-ziel="div"><div class="v">${pct(D.deckung, 0)}</div><div class="l">Dividendendeckung heute bei ${pct(plan.entnahmeQuote)} Entnahme</div></div>
      <div class="tile geh" data-ziel="div"><div class="v">${pct(Math.min(pz.deckung, pu.deckung), 0) === pct(Math.max(pz.deckung, pu.deckung), 0) ? 'ca. ' + pct(pz.deckung, 0) : pct(Math.min(pz.deckung, pu.deckung), 0) + ' – ' + pct(Math.max(pz.deckung, pu.deckung), 0)}</div><div class="l">Deckung Ende ${Kern.uebergabeJahr(plan)} (Prognose), Ziel ab ${pct(plan.deckungMin, 0)} ${tag(Math.min(pz.deckung, pu.deckung) >= plan.deckungMin, Math.min(pz.deckung, pu.deckung) >= plan.deckungMin ? 'erreicht' : 'darunter')}</div></div>
      ${(() => { const ks = [pu, pz].map(x => Kern.pufferCheck(plan, x.luecke, notizen.cash)); if (!ks[0]) return ''; const k = ks[0].bedarf > ks[1].bedarf ? ks[0] : ks[1];
        return `<div class="tile geh" data-ziel="div"><div class="v">${keur(Math.min(ks[0].bedarf, ks[1].bedarf))} – ${keur(Math.max(ks[0].bedarf, ks[1].bedarf))}</div><div class="l">Puffer-Bedarf Ende ${Kern.uebergabeJahr(plan)} (Lücke × ${plan.cashPuffer.jahreLuecke}), verfügbar ${keur(k.verfuegbar)} ${tag(k.ok, k.ok ? 'reicht' : 'knapp')}</div></div>`; })()}
      <div class="tile geh" data-ziel="toepfe"><div class="v">${pct(L.anteile.Einkommen, 0)}</div><div class="l">Einkommens-Block heute; Ende ${Kern.uebergabeJahr(plan)} ca. ${pct(pz.einkommen, 0)} ${tag(imKorridor(pz.einkommen, plan.einkommenKorridor), 'Korridor ' + pct(plan.einkommenKorridor[0], 0) + '–' + pct(plan.einkommenKorridor[1], 0))}</div></div>
      <div class="tile geh" data-ziel="aktien"><div class="v">${pct(L.anteile.Dividendenaktien)}</div><div class="l">Einzelaktien-Anteil${schwelle() ? ' (Schwelle ' + pct(schwelle().wert, 0) + ' für ' + schwelle().jahr + ')' : ''}</div></div>
      <div class="tile geh" data-ziel="termine"><div class="v">${crash ? 'Stufe ' + crash.stufe : '–'}</div><div class="l">Crash-Protokoll${D.markt ? ', Abstand zum Hoch ' + pct(D.markt.abstand) + ' am ' + datum(D.markt.datum) : ', noch kein Wert'}</div></div>
    </div></div>
    <div class="card geh" data-ziel="termine"><h2>Als Nächstes</h2><ul class="termine">${kom.map(t => `<li><span class="dat">${datum(t.datum)}</span><span class="txt">${esc(t.text)}</span></li>`).join('') || '<li>Keine offenen Termine</li>'}</ul></div>`;
}

const KUERZ_STATUS = { verkauf: ['bad', 'über 25 %: Verkauf laut Regel'], ausnahme: ['warn', 'über 25 %, Ausnahme'], gekuerzt: ['warn', 'gekürzt'], offen: ['warn', 'Wert fehlt'], ok: ['ok', 'ok'] };
function kuerzAmpel(k) {
  const n = s => k.zeilen.filter(z => z.status === s).length;
  const txt = k.farbe === 'start' ? 'Noch kein Dividenden-Check in der Excel (Blatt „Dividenden-Check“).'
    : k.farbe === 'rot' ? `${n('verkauf')} Titel mit mehr als 25 % Kürzung ohne Ausnahme (Check ${datum(k.datum)}).`
    : k.farbe === 'gelb' ? [n('ausnahme') && n('ausnahme') + ' über 25 % mit Ausnahme', n('gekuerzt') && n('gekuerzt') + ' gekürzt unter 25 %', n('offen') && n('offen') + ' ohne Wert'].filter(Boolean).join(', ') + ` (Check ${datum(k.datum)}).`
    : `Keine Kürzung bei ${k.anzahl} geprüften Titeln (Check ${datum(k.datum)}).`;
  const status = { start: 'noch kein Check', gruen: 'keine Kürzung', gelb: 'beobachten', rot: 'Verkaufssignal' }[k.farbe];
  return `<div class="ampel geh" data-ziel="div" style="margin-top:12px"><div class="dot ${k.farbe}">${k.farbe === 'gruen' ? '✓' : k.farbe === 'start' ? '•' : '!'}</div><div><div class="status">Dividenden-Kürzungen: ${status}</div><div class="muted">${txt}</div></div></div>`;
}
function kuerzKarte(k) {
  if (k.farbe === 'start') return `<div class="card"><h2>Dividenden-Kürzungen (25-%-Regel)</h2><p class="muted" style="margin-top:0">Noch kein Ergebnis. Der quartalsweise Dividenden-Check (15. Jan., Apr., Jul., Okt.) trägt es in das Blatt „Dividenden-Check“ der Holdings-Excel ein.</p></div>`;
  const auff = k.zeilen.filter(z => z.status !== 'ok');
  return `<div class="card"><h2>Dividenden-Kürzungen am ${datum(k.datum)}</h2>
    <p class="muted" style="margin-top:0">${k.anzahl} Titel geprüft. Maßstab: reguläre Basisdividende in Heimatwährung gegen die höchste der letzten 3 Jahre; Verkauf ab mehr als 25 % Rückgang, außer bei einer Ausnahme laut Masterplan.</p>
    ${auff.length ? `<div class="aliste">${auff.map(z => `<div class="arow"><div class="akopf"><div><b>${esc(z.name || z.isin)}</b></div><div class="aw">−${pct(z.rueckgang)}</div></div>
      <div class="muted">Aktuell ${z.aktuell != null ? z.aktuell.toLocaleString('de-DE') + ' ' + esc(z.waehrung) : '–'} · höchste 3 J. ${z.hoechste != null ? z.hoechste.toLocaleString('de-DE') + ' ' + esc(z.waehrung) : '–'}</div>
      <div style="margin-top:4px"><span class="tag ${KUERZ_STATUS[z.status][0]}">${KUERZ_STATUS[z.status][1]}</span>${z.ausnahme ? ' <span class="muted">' + esc(z.ausnahme) + '</span>' : ''}${z.hinweis ? ' <span class="muted">· ' + esc(z.hinweis) + '</span>' : ''}</div></div>`).join('')}</div>`
    : '<p>Keine Kürzung.</p>'}</div>`;
}

function pfad(D) {
  const istJ = {}; D.st.forEach(s => { if (s.datum.slice(5, 7) === '12') istJ[s.datum.slice(0, 4)] = s; });
  const ende = Kern.uebergabeJahr(plan), schluss = Kern.endJahr(plan), L = D.letzt, istEnde = L.datum.slice(0, 7) === ende + '-12';
  const KURZTXT = { gruen: 'über Ziel', gelb: 'im Band', rot: 'unter Untergrenze' };
  const status = a => `<span class="tag ${a.farbe === 'gruen' ? 'ok' : a.farbe === 'gelb' ? 'warn' : 'bad'}">${KURZTXT[a.farbe]}</span>`;
  const rows = plan.meilensteine.map(m => { const s = istJ[m.jahr]; const a = s ? Kern.ampel(plan, s) : null;
    return `<tr><td>${m.jahr}</td><td>${keur(m.untergrenze)} – ${keur(m.ziel)}</td><td>${s ? keur(s.wert) : ''}</td><td>${s ? status(a) : ''}</td></tr>`; }).join('');
  // Netto: Ist je Topf mit seinem Steuersatz, Plan mit dem Steueranteil des letzten Stichtags (wie im Dividenden-Tab); Ampel bleibt brutto
  const qM = L.dividenden ? divSt(L) / L.dividenden : 1;
  const divRows = plan.meilensteine.map(m => { const s = istJ[m.jahr]; const a = s ? Kern.divAmpel(plan, s) : null;
    return `<tr><td>${m.jahr}</td><td>${eur(m.divUntergrenze * qM)} – ${eur(m.divZiel * qM)}</td><td>${s && s.divJahr ? eur(divJ(s)) : ''}</td><td>${a && KURZTXT[a.farbe] ? status(a) : ''}</td></tr>`; }).join('');
  const pz = D.prog.ziel, pu = D.prog.untergrenze;
  $('v-pfad').innerHTML = `
    <div class="card"><h2>Depotwert gegen Zielpfad</h2>${zeitraumSeg(D)}<div class="chart" id="c-pfad"></div>
      <div class="legend"><span><i style="background:var(--band)"></i>Band Untergrenze bis Ziel</span><span><i style="background:var(--ink)"></i>Ist (Stichtage)</span>${zeitraum === 'alles' ? `<span><i style="background:var(--ink2)"></i>Fortschreibung ab ${datum(L.datum)} (gestrichelt)</span>` : ''}</div></div>
    <div class="card"><h2>Meilensteine am 31.12.</h2><div class="scroll"><h3 class="muted" style="font-size:14px;margin:4px 0">Depotwert</h3><table><tr><th>Jahr</th><th>Untergrenze – Ziel</th><th>Ist</th><th></th></tr>${rows}</table>
      <h3 class="muted" style="font-size:14px;margin:16px 0 4px">${BN()}-Dividenden im Kalenderjahr</h3>${steuerSeg('margin:4px 0 8px')}${divNetto ? '<p class="muted" style="margin:0 0 6px">Netto ohne Freistellungsauftrag, der Plan mit dem Steueranteil des letzten Stichtags. Die Ampel bewertet brutto.</p>' : ''}<table><tr><th>Jahr</th><th>Untergrenze – Ziel</th><th>Ist</th><th></th></tr>${divRows}</table></div>
      <p class="muted">Ziel rechnet mit ${pct(plan.rendite.ziel)} Gesamtrendite nach Steuern, Untergrenze mit ${pct(plan.rendite.untergrenze, 0)}. Sonderzahlungen sind im Jahr ihres Eingangs enthalten.${plan.entnahme ? (plan.entnahme.nurDividenden ? ' Ab ' + plan.entnahme.abJahr + ' zieht der Pfad nur die Dividenden ab (Variante „nur Dividenden“, Lücke aus dem Cash-Puffer).' : ' Ab ' + plan.entnahme.abJahr + ' zieht der Pfad die Entnahme ab (' + pct(plan.entnahme.quote) + ' auf den Depotwert Ende ' + (plan.entnahme.abJahr - 1) + ', zuerst Dividenden, Rest aus dem Wachstum).') : ''} Dividenden-Ist sind die im Kalenderjahr gezahlten Brutto-Dividenden am Dezember-Stichtag (Spalte „Dividenden brutto YTD“). Unterjährig vergleicht das Cockpit gezahlt plus noch erwartet mit dem Meilenstein des Jahres.</p></div>
    <div class="card"><h2>${istEnde ? 'Startwerte für die Entnahme-App' : 'Prognose Ende ' + ende}</h2><dl class="kv">
      ${istEnde ? `<dt>Depotwert 31.12.${ende}</dt><dd>${eur(L.wert)}</dd><dt>Dividenden-Prognose ${ende + 1}</dt><dd>${eur(L.dividenden)}</dd>`
      : `<dt>Depotwert bei ${pct(plan.rendite.untergrenze, 0)} / ${pct(plan.rendite.ziel)}</dt><dd>${keur(pu.ende.wert)} / ${keur(pz.ende.wert)}</dd>
         <dt>Dividenden p.a.</dt><dd>${keur(pu.dividenden)} / ${keur(pz.dividenden)}</dd>
         <dt>Entnahme bei ${pct(plan.entnahmeQuote)}</dt><dd>${keur(pu.entnahme)} / ${keur(pz.entnahme)}</dd>`}
      ${schluss > ende && pz.schluss.jahr === schluss ? `<dt>Depotwert Ende ${schluss} (nach Entnahme${(plan.sonderzahlungen || []).some(z => z.jahr === schluss) ? ' und Sonderzahlung' : ''})</dt><dd>${keur(pu.schluss.wert)} / ${keur(pz.schluss.wert)}</dd>` : ''}
    </dl><p class="muted">${istEnde ? 'Diese Werte trägst du einmal in der Entnahme-App als Startwerte ein. Cash-Puffer und Notgroschen kommen aus deinem Konto.' : 'Fortschreibung vom letzten Stichtag mit den restlichen Sparraten und Sonderzahlungen (Normalfall). Dividenden mit den heutigen Dividendenrenditen je Topf.'}</p></div>`;
  pfadDiagramm($('c-pfad'), D);
}

// Töpfe: Überblick plus je ein Detail-Tab für Wachstum und Dividenden-ETFs
let topfTab = 'ueberblick';
// Positionslisten (Evas Entscheidung 31.12.2026): öffnen kompakt, Details per Tipp auf die Zeile, gleich für Töpfe und Aktien.
// Aufgeklappte Zeilen gelten nur für die Sitzung; die Sortierung wird in der Daten-Datei gemerkt (einstellungen.sortierung)
const offenePos = new Set();
let sortierung = 'wert';
const SORT = { wert: 'Wert', rendite: 'Rendite', kurs: 'Kurs', name: 'Name' };
const kursVon = p => p && p.einstand > 0 ? p.wert / p.einstand - 1 : null;
function sortieren(liste, posVon) {
  const k = { wert: x => -(posVon(x) ? posVon(x).wert || 0 : x.wert || 0), rendite: x => -((posVon(x) || {}).divRendite || 0), kurs: x => -(kursVon(posVon(x)) ?? -9), name: null }[sortierung];
  return liste.slice().sort((a, b) => k ? k(a) - k(b) : String(a.name).localeCompare(String(b.name), 'de'));
}
const sortLeiste = () => `<div class="seg sortseg" style="margin-bottom:10px">${Object.entries(SORT).map(([k, t]) => `<button data-sort="${k}" class="${sortierung === k ? 'on' : ''}">${t}</button>`).join('')}</div>`;
const kurzZeile = (D, p) => p ? `<span>Div.-Rendite ${p.divRendite ? pct(p.divRendite, 2) : '–'}${posTrend(D, p)}</span><span>Kurs seit Kauf ${kursVon(p) != null ? sgnPct(kursVon(p)) : '–'}</span>` : '';
function toepfe(D) {
  const tabs = [['ueberblick', 'Überblick'], ['Wachstum', 'Wachstum'], ['Dividenden-ETFs', 'Dividenden-ETFs']];
  const seg = `<div class="seg" style="margin-bottom:12px">${tabs.map(([k, t]) => `<button data-topf="${k}" class="${topfTab === k ? 'on' : ''}">${t}</button>`).join('')}</div>`;
  sparkDaten = []; balkenDaten = []; $('v-toepfe').innerHTML = seg + (topfTab === 'ueberblick' ? toepfeUeberblick(D) : topfDetail(D, topfTab)); sparkBinden($('v-toepfe')); balkenBinden($('v-toepfe'));
}

// Dividenden-Trendpfeil (wie im Report): Richtung = Dividendenrendite gegen Vorjahr, Farbe = Dividende je Anteil
const posTrend = (D, p) => Bericht.trendZeichen(Kern.divTrend(p, D.vj ? D.vjPos[p.isin] : null, D.vj ? D.vj.datum : null), true);
const topfTrend = (D, topf) => Bericht.trendZeichen(Kern.topfDivTrend(D.letzt, D.vj, D.positionen, D.posVj, topf), true);
const trendLegende = D => (D.vj || D.positionen.some(p => p.aus12Vj > 0)) ? `<p class="muted">Pfeil an der Dividendenrendite: Richtung = Rendite gegen das Vorjahr; Farbe = Ausschüttung je Anteil der letzten 12 Monate gegen die 12 Monate davor (grün gestiegen, grau etwa gleich, rot gesunken, schwarz unbekannt). Grundlage sind die veröffentlichten Ausschüttungen in Originalwährung, sonst deine Parqet-Zahlungen gegen den Stichtag des Vorjahres. Pfeil antippen für Details.</p>` : '';

// Kennzahlen eines Topfs (Töpfe-Tabs und Aktien-Tab)
function topfStatistik(D, topf, zusatz) {
  const L = D.letzt, jahr = +L.datum.slice(0, 4), z = L.toepfe[topf] || {};
  const m = Kern.meilenstein(plan, Math.max(jahr, plan.meilensteine[0].jahr)) || plan.meilensteine[plan.meilensteine.length - 1];
  const planAnteil = m.anteile[Kern.TOEPFE.indexOf(topf)];
  const pos = D.positionen.filter(p => p.block === topf);
  const sp = (plan.sparplan || []).find(s => jahr + 1 >= s.von && jahr + 1 <= s.bis) || (plan.sparplan || []).find(s => jahr >= s.von && jahr <= s.bis);
  return `<div class="card"><h2>${esc(topf)} am ${datum(L.datum)}</h2><dl class="kv">${zusatz || ''}
      <dt>Wert</dt><dd>${eur(L.werte[topf])}</dd>
      <dt>Anteil am Depot</dt><dd>${pct(L.anteile[topf])} <span class="muted">(Plan ${m.jahr}: ${pct(planAnteil, 0)})</span></dd>
      <dt>Dividenden p.a.</dt><dd>${eur(z.dividenden)} <span class="muted">(${pct(z.dividenden / L.werte[topf], 2)})</span>${topfTrend(D, topf)}</dd>
      <dt>Gesamtrendite seit Kauf (IZF p.a.)</dt><dd>${pct(z.izf)}</dd>
      <dt>IZF seit Jahresbeginn (YTD p.a.)</dt><dd>${pct(z.izfYtd)}</dd>
      <dt>IZF 3 Jahre p.a.</dt><dd>${pct(z.izf3)}</dd>
      <dt>Positionen</dt><dd>${pos.length}</dd>
      ${sp && sp.monat && sp.monat[topf] != null ? `<dt>Sparrate ${sp.von === sp.bis ? sp.von : sp.von + '–' + sp.bis}</dt><dd>${eur(sp.monat[topf])} im Monat</dd>` : ''}
    </dl>${sp && sp.text ? `<p class="muted">Sparplan: ${esc(sp.text)}</p>` : ''}</div>`;
}
// Positionsdetails (Evas Wunsch vom 31.12.2026): gleiche Kacheln für ETFs und Aktien, darunter die Mini-Grafik Wert gegen Einstand
function posPunkte(p) {
  const m = {};
  ((holdings && holdings.posVerlauf) || []).filter(z => z.isin === p.isin).forEach(z => m[z.datum] = { datum: z.datum, wert: z.wert, einstand: z.einstand });
  ((holdings && holdings.positionen) || []).filter(z => z.isin === p.isin && z.wert != null && z.datum <= p.datum).forEach(z => m[z.datum] = { datum: z.datum, wert: z.wert, einstand: z.einstand != null ? z.einstand : (m[z.datum] || {}).einstand });
  // höchstens 3 Jahre Historie (Evas Wunsch vom 31.12.2026), nicht seit Kauf
  const ab = (+p.datum.slice(0, 4) - 3) + p.datum.slice(4);
  const pk = Object.values(m).filter(z => z.datum >= ab).sort((a, b) => a.datum < b.datum ? -1 : 1);
  // je abgeschlossenem Kalenderquartal nur der letzte Punkt, im neuesten Quartal der erste und der letzte:
  // häufige Pi-Abrufe machen die Grafik so nicht voller, junge Positionen behalten zwei Punkte
  const q = z => z.datum.slice(0, 4) + Math.ceil(+z.datum.slice(5, 7) / 3), qn = pk.length ? q(pk[pk.length - 1]) : '';
  return pk.filter((z, i) => i === pk.length - 1 || q(z) !== q(pk[i + 1]) || (q(z) === qn && (i === 0 || q(pk[i - 1]) !== qn)));
}
function miniGrafik(p, farbe) {
  const pk = posPunkte(p); if (pk.length < 2) return '';
  const W = 330, H = 40, t0 = Kern.d(pk[0].datum).getTime(), t1 = Kern.d(pk[pk.length - 1].datum).getTime() || t0 + 1;
  const alle = pk.flatMap(z => [z.wert, z.einstand]).filter(v => v != null), mx = Math.max(...alle) * 1.04, mn = Math.min(...alle) * 0.96 || 0;
  const xy = z => `${((Kern.d(z.datum).getTime() - t0) / (t1 - t0 || 1) * W).toFixed(1)},${(H - ((z.v - mn) / (mx - mn || 1)) * H).toFixed(1)}`;
  const linie = (a, stil) => a.length > 1 ? `<polyline points="${a.map(xy).join(' ')}" fill="none" ${stil} vector-effect="non-scaling-stroke" stroke-linejoin="round"/>` : '';
  const w = pk.map(z => ({ datum: z.datum, v: z.wert })), e = pk.filter(z => z.einstand != null).map(z => ({ datum: z.datum, v: z.einstand }));
  const mmjj = s => s.slice(5, 7) + '/' + s.slice(0, 4);
  // Punkte als Linien der Länge 0 mit runden Enden: bleiben rund, obwohl die Grafik in die Breite gezogen wird
  const punkte = `<path d="${pk.map(z => 'M' + xy({ datum: z.datum, v: z.wert }) + 'h0').join('')}" stroke="${farbe}" stroke-width="5" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`;
  const id = sparkDaten.length;
  sparkDaten.push(pk.map(z => { const px = (Kern.d(z.datum).getTime() - t0) / (t1 - t0 || 1) * W;
    return { x: px / W, px, html: `<b>${datum(z.datum)}</b><br>Wert ${eur(z.wert)}${z.einstand != null ? `<br>Einstand ${eur(z.einstand)}<br>Kurs ${sgnPct(z.wert / z.einstand - 1)}` : ''}` }; }));
  return `<div class="sparkbox" data-spark="${id}"><svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Wert und Einstand seit ${mmjj(pk[0].datum)}">${linie(e, 'stroke="#9b9087" stroke-width="1.5" stroke-dasharray="4 3"')}${linie(w, `stroke="${farbe}" stroke-width="2"`)}${punkte}<line class="cross" x1="0" x2="0" y1="0" y2="${H}" stroke="var(--ink2)" stroke-width="1" vector-effect="non-scaling-stroke" style="display:none"/></svg></div>
    <div class="sparkleg"><span>${mmjj(pk[0].datum)}</span><span><span style="color:${farbe}">━</span> Wert${e.length > 1 ? ' &nbsp;<span style="color:#9b9087">┅</span> Einstand' : ''}</span><span>${datum(pk[pk.length - 1].datum)}</span></div>`;
}
// Antippen der Mini-Grafik: dieselbe Tooltip-Logik wie bei Pfad und Dividenden
let sparkDaten = [];
function sparkBinden(host) { host.querySelectorAll('.sparkbox').forEach(el => tipBind(el, sparkDaten[+el.dataset.spark] || [])); }
function posKacheln(D, p) {
  const jung = p.seit && (Kern.d(p.datum) - Kern.d(p.seit)) / 864e5 < 365;
  const izfZeit = p.izf != null && jung ? Math.pow(1 + p.izf, (Kern.d(p.datum) - Kern.d(p.seit)) / 864e5 / 365) - 1 : p.izf;
  const k = [[p.divRendite ? pct(p.divRendite, 2) + posTrend(D, p) : '–', 'Div.-Rendite'], [p.dividende != null ? eur(p.dividende) : '–', 'Dividende p.a.'],
    [p.einstand > 0 ? sgnPct(p.wert / p.einstand - 1) : '–', 'Kurs seit Kauf'], [p.izfYtd != null ? sgnPct(p.izfYtd) : '–', 'IZF YTD'], [izfZeit != null ? sgnPct(izfZeit) + (jung ? '*' : '') : '–', jung ? 'IZF Haltedauer' : 'IZF p.a.']];
  return `<div class="kpis">${k.map(([v, t]) => `<div><b>${v}</b><small>${t}</small></div>`).join('')}</div>`;
}
// Positive Prozente ohne + (Evas Wunsch 31.12.2026: Kacheln bei hohen Kursgewinnen zu schmal), negative mit −
const sgnPct = x => (x < 0 ? '−' : '') + pct(Math.abs(x));
const posHinweis = '<p class="muted">Kacheln: Kurs seit Kauf = Wert gegen Einstand des heutigen Bestands (wie Parqet); IZF YTD auf ein Jahr hochgerechnet; IZF seit dem ersten Kauf, * unter einem Jahr gehalten, dann über die Haltedauer. Zeile antippen zeigt die Details. Grafik: Wert (Anteile × Kurs) und gestrichelt der Einstand, je Quartal und Stichtag der letzten 3 Jahre; Punkt antippen zeigt die Werte.</p>';

function topfDetail(D, topf) {
  const L = D.letzt, jahr = +L.datum.slice(0, 4), z = L.toepfe[topf] || {};
  const m = Kern.meilenstein(plan, Math.max(jahr, plan.meilensteine[0].jahr)) || plan.meilensteine[plan.meilensteine.length - 1];
  const planAnteil = m.anteile[Kern.TOEPFE.indexOf(topf)];
  const pos = sortieren(D.positionen.filter(p => p.block === topf), p => p);
  const summe = pos.reduce((s, p) => s + (p.wert || 0), 0) || L.werte[topf] || 0;
  // Vorheriger Stichtag mit Positionen, für die Veränderung je Titel
  const frueher = (holdings.positionen || []).filter(p => p.datum < L.datum).map(p => p.datum).sort();
  const vorDatum = frueher[frueher.length - 1] || null;
  const vor = {}; if (vorDatum) (holdings.positionen || []).filter(p => p.datum === vorDatum).forEach(p => vor[p.isin] = p);
  const gehalten = new Set(pos.map(p => p.isin));
  const geplant = ((plan.toepfe || {})[topf] || []).filter(i => !gehalten.has(i));
  const namen = plan.namen || {};
  const sp = (plan.sparplan || []).find(s => jahr + 1 >= s.von && jahr + 1 <= s.bis) || (plan.sparplan || []).find(s => jahr >= s.von && jahr <= s.bis);
  const max = Math.max(...pos.map(p => p.wert || 0), 1);
  return `
    ${topfStatistik(D, topf)}
    <div class="card"><h2>Positionen</h2>${sortLeiste()}<div class="aliste">
      ${pos.map(p => `<div class="arow${offenePos.has(p.isin) ? ' offen' : ''}" data-pos="${esc(p.isin)}"><div class="akopf"><div><b>${esc(p.name)}</b></div><div class="aw">${eur(p.wert)}</div></div>
        <div class="bar" style="height:6px;margin:6px 0;background:var(--grid)"><span style="width:${(p.wert || 0) / max * 100}%;background:${FARBE[topf]}"></span></div>
        <div class="kurz muted">${kurzZeile(D, p)}<span class="pfeil" aria-hidden="true">›</span></div>
        <div class="adetail">${posKacheln(D, p)}${miniGrafik(p, FARBE[topf])}
        <div class="muted" style="margin-top:4px">${pct((p.wert || 0) / summe)} des Topfs · ${pct((p.wert || 0) / L.wert)} des Depots${p.seit ? ' · seit ' + datum(p.seit) : ''}</div></div></div>`).join('')}
    </div><p class="muted">Balken: Positionswert im Verhältnis zur größten Position des Topfs. Werte aus dem Stichtag der Holdings-Excel.</p>${posHinweis}${trendLegende(D)}</div>
    ${geplant.length ? `<div class="card"><h2>Im Plan, noch nicht im Depot</h2><ul class="termine">${geplant.map(i => `<li><span class="txt">${namen[i] ? esc(namen[i]) + ' · ' : ''}<span class="muted">${esc(i)}</span></span></li>`).join('')}</ul></div>` : ''}`;
}

function toepfeUeberblick(D) {
  const L = D.letzt, jahr = +L.datum.slice(0, 4);
  const m = Kern.meilenstein(plan, Math.max(jahr, plan.meilensteine[0].jahr)) || plan.meilensteine[plan.meilensteine.length - 1];
  const planW = {}; Kern.TOEPFE.forEach((t, i) => planW[t] = m.anteile[i]);
  const ende = D.prog.ziel.ende.toepfe;
  const stRows = D.st.slice().reverse().map(s => `<div class="muted" style="margin-top:6px">Ist ${datum(s.datum)}</div>${stapelBalken(s.werte, 'Ist ' + datum(s.datum))}`).join('');
  return `
    <div class="card"><h2>Aufteilung</h2>${legende()}${stRows}
      <div class="muted" style="margin-top:6px">Plan 31.12.${m.jahr}</div>${stapelBalken(planW, 'Plan 31.12.' + m.jahr, false)}
      <div class="muted" style="margin-top:6px">Fortschreibung Ende ${Kern.endJahr(plan)} (${pct(plan.rendite.ziel)})</div>${stapelBalken(ende, 'Fortschreibung Ende ' + Kern.endJahr(plan))}</div>
    <div class="card"><h2>Töpfe am ${datum(L.datum)}</h2>
      <div class="nur-schmal">${Kern.TOEPFE.map(t => { const z = L.toepfe[t] || {}; return `<div class="topfblock"><div class="akopf"><div><i style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${FARBE[t]};margin-right:6px"></i><b>${t}</b></div><div class="aw">${eur(L.werte[t])}</div></div>
        <div class="muted">Anteil ${pct(L.anteile[t])} · Plan ${m.jahr} ${pct(planW[t], 0)}</div><div class="muted">${[['IZF seit Kauf', z.izf], ['YTD', z.izfYtd], ['3 J.', z.izf3], ['5 J.', z.izf5]].map(([k, v]) => `<span style="white-space:nowrap">${k} ${pct(v)}</span>`).join(' · ')}</div></div>`; }).join('')}
        <div class="akopf topfblock"><b>Summe</b><b>${eur(L.wert)}</b></div></div>
      <div class="scroll nur-breit"><table>
      <tr><th>Topf</th><th>Wert</th><th>Anteil</th><th>Plan ${m.jahr}</th><th>IZF seit Kauf</th><th>YTD p.a.</th><th>3 J.</th><th>5 J.</th></tr>
      ${Kern.TOEPFE.map(t => { const z = L.toepfe[t] || {}; return `<tr><td><i style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${FARBE[t]};margin-right:6px"></i>${t}</td><td>${eur(L.werte[t])}</td><td>${pct(L.anteile[t])}</td><td>${pct(planW[t], 0)}</td><td>${pct(z.izf)}</td><td>${pct(z.izfYtd)}</td><td>${pct(z.izf3)}</td><td>${pct(z.izf5)}</td></tr>`; }).join('')}
      <tr><td><b>Summe</b></td><td><b>${eur(L.wert)}</b></td><td></td><td></td><td></td><td></td><td></td><td></td></tr></table></div>
      <dl class="kv" style="margin-top:12px">
        <dt>Einkommens-Block</dt><dd>${pct(L.anteile.Einkommen)}</dd>
        <dt>Prognose ${Kern.uebergabeJahr(plan)}</dt><dd>${pct(D.prog.untergrenze.einkommen)} / ${pct(D.prog.ziel.einkommen)} ${tag(imKorridor(D.prog.ziel.einkommen, plan.einkommenKorridor), 'Korridor ' + pct(plan.einkommenKorridor[0], 0) + '–' + pct(plan.einkommenKorridor[1], 0))}</dd>
        <dt>Einzelaktien-Anteil</dt><dd>${pct(L.anteile.Dividendenaktien)} ${schwelle() ? tag(null, (L.anteile.Dividendenaktien < schwelle().wert ? 'unter ' : 'ab ') + pct(schwelle().wert, 0)) : ''}</dd>
      </dl>
      <p class="muted">Alle IZF-Werte sind Jahresrenditen (p.a.), YTD wie in Parqet auf ein Jahr hochgerechnet; zu Jahresbeginn schwankt er daher stark. YTD erscheint ab dem ersten Jahres-Stichtag. Die IZF der Dividenden-Töpfe ist wegen der kurzen Haltedauer noch wenig aussagekräftig.</p></div>`;
}

function dividenden(D) {
  const L = D.letzt, dr = Kern.divRenditen(L);
  $('v-div').innerHTML = `
    ${steuerSeg()}
    ${divNetto ? `<p class="muted" style="margin:0 0 10px">Netto ohne Freistellungsauftrag: ${pct(1 - Kern.nettoFaktor(plan, 'Dividendenaktien'), 3)} Abgeltungsteuer mit Soli auf Aktien, ${pct(1 - Kern.nettoFaktor(plan, 'Dividenden-ETFs'), 2)} auf Aktien-ETFs (30 % Teilfreistellung), ohne Kirchensteuer und ohne nicht anrechenbare Quellensteuer. Dividendendeckung, Lücke und Ampeln rechnen wie der Masterplan brutto.</p>` : ''}
    ${divSchaetzKarte(D)}
    <div class="card"><h2>${BN()}-Dividenden im Kalenderjahr</h2>${zeitraumSeg(D)}<div class="chart" id="c-div"></div>
      <div class="legend"><span><i style="background:var(--accent)"></i>Plan: Meilensteine am 31.12., Untergrenze bis Ziel</span><span><i style="background:var(--ink)"></i>Ist je Stichtag (im Jahr gezahlt plus noch erwartet)</span></div>
      <p class="muted">Ist und Meilenstein gelten jeweils für das ganze Kalenderjahr. Verglichen wird ein Stichtag deshalb mit dem Meilenstein seines Jahres, der Tooltip zeigt beide.</p></div>
    <div class="card"><h2>Dividendendeckung</h2><dl class="kv">
      <dt>Heute bei ${pct(plan.entnahmeQuote)} Entnahme</dt><dd>${pct(D.deckung)}</dd>
      <dt>Ende ${Kern.uebergabeJahr(plan)} bei ${pct(plan.rendite.untergrenze, 0)} / ${pct(plan.rendite.ziel)}</dt><dd>${pct(D.prog.untergrenze.deckung)} / ${pct(D.prog.ziel.deckung)}</dd>
      <dt>Mindestens</dt><dd>${pct(plan.deckungMin, 0)}</dd></dl>
      <p class="muted">Bestand mit den heutigen Dividendenrenditen je Topf, neues Geld mit ${Kern.TOEPFE.map(t => KURZ[t] + ' ' + pct((plan.divRenditeNeu || {})[t], 2)).join(', ')}. Fällt die Deckung beim Meilenstein-Check unter ${pct(plan.deckungMin, 0)}, fließt laut Plan mehr neues Geld in den Einkommens-Block.</p></div>
    ${kuerzKarte(D.kuerz)}
    ${pufferKarte(D)}
    <div class="card"><h2>Dividendenrendite je Topf am ${datum(L.datum)}</h2><div class="scroll"><table><tr><th>Topf</th><th>Rendite</th><th>Wachstum p.a.</th></tr>
      ${Kern.TOEPFE.map(t => { const z = L.toepfe[t] || {}; return `<tr><td>${t}</td><td>${pct(dr[t] != null ? dr[t] * nfT(t) : null, 2)}</td><td>${pct(z.divWachstum)}</td></tr>`; }).join('')}
      <tr><td><b>Depot</b></td><td><b>${pct(divSt(L) / L.wert, 2)}</b></td><td></td></tr></table></div></div>`;
  divDiagramm($('c-div'), D);
}

function divTag(f) {
  const T = { rot: ['bad', 'unter Plan'], gruen: ['ok', 'im Plan'], blau: ['blue', 'über Ziel'] }[f];
  return T ? `<span class="tag ${T[0]}">${T[1]}</span>` : '';
}
function divSchaetzKarte(D) {
  const S = D.divSch; if (!S) return '';
  const sonderTxt = S.sonder ? ` Die Sonderzahlung Ende ${S.folge} zahlt erst ab ${S.folge + 1}.` : S.sonderOhne ? ' Ohne Sonderzahlung (abgewählt).' : '';
  // Netto je Topf mit seinem Steuersatz (Ampel unverändert)
  const n = k => Kern.TOEPFE.reduce((a, t) => a + (S.toepfe[t][k] || 0) * nfT(t), 0);
  // Plan netto mit dem Steueranteil des letzten Stichtags, wie bei den Meilensteinen
  const qF = D.letzt.dividenden ? divSt(D.letzt) / D.letzt.dividenden : 1, qJ = qF;
  return `<div class="card"><h2>${BN()}-Dividenden ${S.jahr} und ${S.folge}</h2>
    <dl class="kv">
      <dt>${S.jahr}: gezahlt bis ${datum(D.letzt.datum)}</dt><dd>${S.mitYtd ? eur(n('gezahlt')) : '–'}</dd>
      <dt>${S.jahr}: noch erwartet</dt><dd>${eur(n('erwartet'))}</dd>
      <dt><b>${S.jahr} gesamt</b></dt><dd>${S.korridorJahr && S.mitYtd ? divTag(S.farbeJahr) + ' ' : ''}<b>${S.mitYtd ? eur(n('jahrGesamt')) : '–'}</b></dd>
      ${S.korridorJahr ? `<dt>Plan ${S.jahr}</dt><dd>${eur(S.korridorJahr.unter * qJ)} bis ${eur(S.korridorJahr.ziel * qJ)}</dd>` : ''}
      <dt><b>Schätzung ${S.folge}</b></dt><dd>${S.korridor ? divTag(S.farbe) + ' ' : ''}<b>${eur(n('folge'))}</b></dd>
      ${S.korridor ? `<dt>Plan ${S.folge}</dt><dd>${eur(S.korridor.unter * qF)} bis ${eur(S.korridor.ziel * qF)}</dd>` : ''}
      <dt>Jahresdividende ab Ende ${S.folge} (12 Monate)</dt><dd>${eur(n('ende'))}</dd>
    </dl>
    <div class="scroll"><table><tr><th>Topf</th><th>${S.jahr}</th><th>${S.folge}</th><th>davon neu</th></tr>
      ${Kern.TOEPFE.map(t => { const z = S.toepfe[t], f = nfT(t); return `<tr><td>${t}</td><td>${z.jahrGesamt != null ? eur(z.jahrGesamt * f) : '–'}</td><td>${eur(z.folge * f)}</td><td>${eur(z.spar * f)}</td></tr>`; }).join('')}
    </table></div>
    <p class="muted">${S.jahr}: ${S.mitYtd ? 'gezahlte Dividenden laut Stichtag, ' : 'die gezahlten Dividenden kommen mit dem nächsten Stichtag (Spalte „Dividenden brutto YTD“), '}der Rest ${S.mitRest ? 'je Position aus den Zahlungen im gleichen Zeitraum des Vorjahres (je Anteil mal heutige Stückzahl)' : 'anteilig aus der Jahresdividende je Topf bis 31.12.'}. ${S.folge}: was im Kalenderjahr eingeht, als Mittel aus der Jahresdividende Ende ${S.jahr} und Ende ${S.folge}. Das enthält das geschätzte Dividendenwachstum je Topf zur Hälfte und die Sparpläne im Schnitt ein halbes Jahr, neues Geld mit ${Kern.TOEPFE.map(t => KURZ[t] + ' ' + pct((plan.divRenditeNeu || {})[t], 2)).join(', ')}.${sonderTxt} Die Ampel vergleicht die Dividenden im Kalenderjahr mit dem Meilenstein des Jahres: rot unter der Untergrenze, grün im Korridor, blau über dem Ziel. „Jahresdividende ab Ende“ ist, was der Bestand am 31.12. in den folgenden 12 Monaten abwirft. ${divNetto ? 'Netto ohne Freistellungsauftrag, der Plan mit demselben Steueranteil' : 'Brutto, vor Steuern'}, keine Kursannahmen.</p></div>`;
}

function pufferKarte(D) {
  const c = plan.cashPuffer; if (!c) return '';
  const zeilen = ['untergrenze', 'ziel'].map(a => { const pg = D.prog[a], k = Kern.pufferCheck(plan, pg.luecke, notizen.cash); return { a, pg, k }; });
  return `<div class="card"><h2>Lücke und Cash-Puffer Ende ${Kern.uebergabeJahr(plan)}</h2>
    <p class="muted" style="margin-top:0">Bedingung: (Entnahme − Dividenden) × ${c.jahreLuecke} Jahre höchstens so groß wie der Cash-Puffer ohne Notgroschen (${eur(c.notgroschen)}).</p>
    <table><tr><th>Pfad</th><th>Lücke p.a.</th><th>Bedarf</th><th>Puffer</th></tr>
    ${zeilen.map(z => `<tr><td>${z.a === 'ziel' ? pct(plan.rendite.ziel) : pct(plan.rendite.untergrenze, 0)}<br>${tag(z.k.ok, z.k.ok ? 'reicht' : 'zu knapp')}</td><td>${eur(z.pg.luecke)}</td><td>${eur(z.k.bedarf)}</td><td>${eur(z.k.verfuegbar)}</td></tr>`).join('')}</table>
    <p class="muted">${notizen.cash != null ? 'Cash-Puffer gesamt laut deiner Eingabe: ' + eur(notizen.cash) + '.' : 'Gerechnet mit dem Ziel-Puffer von ' + eur(c.ziel) + '. Trage den Ist-Wert ein, sobald du ihn kennst.'}</p>
    <div class="row2"><label class="f"><span>Cash-Puffer gesamt in €</span><input autocomplete="off" id="in-cash" inputmode="decimal" placeholder="${nf0.format(c.ziel)}"></label><label class="f"><span>&nbsp;</span><button class="b sec" id="btn-cash">Übernehmen</button></label></div></div>`;
}

function aktien(D) {
  const L = D.letzt, jahr = +L.datum.slice(0, 4);
  const einz = {}; D.positionen.forEach(p => { if (p.einzahlung != null) einz[p.isin] = p.einzahlung; });
  const posJe = {}; D.positionen.forEach(p => posJe[p.isin] = p);
  const rows = sortieren(Kern.einzelaktien(plan, D.positionen, jahr, einz, L.wert), r => posJe[r.isin]);
  const e = plan.einzelaktien, anzahl = rows.filter(r => r.wert > 0).length;
  const mitEinz = Object.keys(einz).length > 0;
  sparkDaten = [];
  $('v-aktien').innerHTML = `
    ${topfStatistik(D, 'Dividendenaktien', `<dt>Titel im Depot</dt><dd>${anzahl} von höchstens ${e.maxTitel}</dd>`)}
    ${mitEinz ? '' : '<div class="card"><p class="muted" style="margin:0">Die Einzahlung je Titel (für den Deckel) kommt mit dem Parqet-Abruf. Bis dahin zeigt die Liste den Positionswert.</p></div>'}
    <div class="card">${sortLeiste()}<div class="aliste">
      ${rows.map(r => `<div class="arow${offenePos.has(r.isin) ? ' offen' : ''}" data-pos="${esc(r.isin)}"><div class="akopf"><div><b>${esc(r.name)}</b> <span class="tag">${esc(r.rolle)}</span></div><div class="aw">${r.wert ? eur(r.wert) : '–'}</div></div>
        <div class="bar" style="height:6px;margin:6px 0;background:var(--grid)"><span style="width:${Math.min(100, r.wert / e.reinvestGrenze * 100)}%;background:var(--s3)"></span></div>
        <div style="font-size:14px">${esc(r.status)}${r.hinweis ? ' <span class="muted">· ' + esc(r.hinweis) + '</span>' : ''}</div>
        <div class="kurz muted">${kurzZeile(D, posJe[r.isin])}<span class="pfeil" aria-hidden="true">›</span></div>
        <div class="adetail">${(p => p ? posKacheln(D, p) + miniGrafik(p, FARBE.Dividendenaktien) : '')(posJe[r.isin])}
        <div class="muted" style="margin-top:4px">${mitEinz ? 'Einzahlung ' + eur(r.einzahlung) + ' · ' : ''}Deckel ${eur(r.deckel)}</div>
        <div class="muted">${L.werte.Dividendenaktien ? pct((r.wert || 0) / L.werte.Dividendenaktien) + ' des Topfs · ' : ''}${r.anteilDepot > plan.xray.einzelwertMax ? tag(false, pct(r.anteilDepot)) : pct(r.anteilDepot)} des Depots${posJe[r.isin] && posJe[r.isin].seit ? ' · seit ' + datum(posJe[r.isin].seit) : ''}</div></div></div>`).join('')}
    </div><p class="muted">Balken: Positionswert gegen die Reinvest-Grenze von ${eur(e.reinvestGrenze)}. Einzelwert im Depot höchstens ${pct(plan.xray.einzelwertMax)}.</p>${posHinweis}${trendLegende(D)}</div>`;
  sparkBinden($('v-aktien'));
}

// Offene Termine der letzten 45 Tage bleiben sichtbar, bis sie abgehakt sind
let terminAnsicht = '12';
function termineListe() { const ab = new Date(Date.now() - 45 * 864e5).toISOString().slice(0, 10); return Kern.termine(plan, ab, Kern.endJahr(plan)).filter(t => t.datum >= heute() || !notizen.erledigt[t.id]); }

const schwelle = () => plan.einzelaktienSchwelle && plan.einzelaktienSchwelle.wert != null ? plan.einzelaktienSchwelle : null;
function termine(D) {
  const crash = D.markt ? Kern.crashStufe(plan, D.markt.abstand) : null;
  const offen = (plan.sonderzahlungen || []).filter(s => s.jahr >= +D.letzt.datum.slice(0, 4));
  const kor = plan.xray.korridore;
  const einmalig = terminAnsicht === 'einmalig';
  const liste = einmalig ? Kern.termine(plan, plan.start.datum, Kern.endJahr(plan)).filter(t => /-e$/.test(t.id))
    : termineListe().filter(t => t.datum <= (+heute().slice(0, 4) + 1) + heute().slice(4));
  $('v-termine').innerHTML = `
    <div class="card"><h2>Crash-Protokoll</h2>
      ${crash ? `<div class="ampel"><div class="dot ${crash.stufe === 0 ? 'gruen' : crash.stufe === 1 ? 'gelb' : 'rot'}">${crash.stufe}</div><div><div class="status">Abstand FTSE All-World zum Allzeithoch: ${pct(D.markt.abstand)}</div><div class="muted">${datum(D.markt.datum)}, ${esc(D.markt.quelle || '')}</div></div></div><p class="muted">${esc(crash.text)}</p>` : '<p class="muted" style="margin-top:0">Noch kein Wert. Trage den Abstand zum Allzeithoch hier ein, zum Haupt-Check und wenn die Märkte deutlich fallen.</p>'}
      <details><summary>So ermittelst du den Abstand</summary><p class="muted" style="margin:8px 0">In Parqet die Position deines FTSE-All-World-ETFs öffnen und den Kurs-Chart auf „Max“ stellen (oder das ETF-Profil bei justETF, ISIN IE00B3RBWM25).<br><b>Abstand = (Hoch − aktueller Kurs) ÷ Hoch</b><br>Beispiel: Hoch 160 €, Kurs 136 € → (160 − 136) ÷ 160 = 15 %.</p></details>
      <div class="row2"><label class="f"><span>Abstand zum Hoch in %</span><input autocomplete="off" id="in-abstand" inputmode="decimal" placeholder="z. B. 12"></label><label class="f"><span>&nbsp;</span><button class="b sec" id="btn-abstand">Übernehmen</button></label></div></div>
    <div class="card"><h2>X-Ray ${D.xray ? 'am ' + datum(D.xray.datum) : ''}</h2>
      ${D.xray ? `<table><tr><th>Bereich</th><th>Ist</th><th>Korridor</th><th></th></tr>${Object.keys(kor).map(k => `<tr><td>${k}</td><td>${pct(D.xray[k])}</td><td>${pct(kor[k][0], 0)}–${pct(kor[k][1], 0)}</td><td>${tag(imKorridor(D.xray[k], kor[k]), imKorridor(D.xray[k], kor[k]) ? 'im Korridor' : D.xray[k] == null ? 'fehlt' : 'außerhalb')}</td></tr>`).join('')}<tr><td>Größter Einzelwert</td><td>${pct(D.xray.Einzelwert)}</td><td>bis ${pct(plan.xray.einzelwertMax)}</td><td>${tag(D.xray.Einzelwert == null ? null : D.xray.Einzelwert <= plan.xray.einzelwertMax, D.xray.Einzelwert == null ? 'fehlt' : D.xray.Einzelwert <= plan.xray.einzelwertMax ? 'ok' : 'zu hoch')}</td></tr></table>` : '<p class="muted" style="margin-top:0">Noch keine X-Ray-Werte. Trage sie zum Haupt-Check und zum Jahres-Check aus der Parqet-X-Ray-Ansicht ein.</p>'}
      <details><summary>X-Ray-Werte eintragen</summary><div style="margin-top:10px">
        <label class="f"><span>Stand vom</span><input autocomplete="off" id="x-datum" type="date" value="${heute()}"></label>
        <div class="row2">${['USA', 'Europa', 'Asien', 'IT', 'Finanzen', 'Einzelwert'].map(k => `<label class="f"><span>${k === 'Einzelwert' ? 'Größter Einzelwert' : k} in %</span><input autocomplete="off" id="x-${k}" inputmode="decimal"></label>`).join('')}</div>
        <button class="b" id="btn-xray">Speichern</button></div></details></div>
    ${plan.entnahme ? (() => { const e = plan.entnahme, pz = D.prog.ziel, pu = D.prog.untergrenze;
      const l = [pu, pz].map(x => Math.max(0, x.entnahme - x.dividenden));
      return `<div class="card"><h2>Entnahme ${e.abJahr}</h2><label class="check"><input type="checkbox" id="chk-nurdiv" ${e.nurDividenden ? 'checked' : ''}>${e.abJahr} nur die Dividenden entnehmen, keine Anteile verkaufen</label>
      <p class="muted">Standard: ${pct(e.quote)} auf den Depotwert Ende ${e.abJahr - 1} als Jahresentnahme im Januar; sie besteht aus den erwarteten Dividenden des Jahres und einem Verkauf aus dem Wachstum für den Rest, der Einkommens-Block bleibt unangetastet. Mit Häkchen kommt die Lücke bis ${pct(e.quote)} aus dem Cash-Puffer (Prognose ca. ${keur(Math.min(...l))} – ${keur(Math.max(...l))}); der Puffer lässt sich mit einem Teil der Sonderzahlung wieder auffüllen. Pfad und Ampel rechnen mit der gewählten Variante. Nach der Sonderzahlung wird die Entnahme in beiden Fällen einmalig neu festgelegt (${pct(e.quote)} auf das Depot nach der Einzahlung, nur wenn höher und kein Crash-Modus).</p></div>`; })() : ''}
    <div class="card"><h2>Lombardkredit</h2><label class="check"><input type="checkbox" id="chk-lombard" ${notizen.lombard ? 'checked' : ''}>Wertpapierkredit läuft (dann zuerst Tilgung aus der Sonderzahlung${plan.lombard && plan.lombard.schuldenfreiBis ? ', spätestens Ende ' + plan.lombard.schuldenfreiBis + ' schuldenfrei' : ''})</label></div>
    ${offen.map(s => sonderKarte(Kern.sonderzahlung(plan, s.jahr, sonderKontext(D, s.jahr)), sonderKontext(D, s.jahr))).join('')}
    <div class="card"><h2>Termine</h2><div class="seg" style="margin-bottom:10px"><button data-tansicht="12" class="${einmalig ? '' : 'on'}">Nächste 12 Monate</button><button data-tansicht="einmalig" class="${einmalig ? 'on' : ''}">Alle einmaligen</button></div>${einmalig ? '<p class="muted" style="margin-top:0">Alle einmaligen Termine aus der Plan-Datei bis zum Ende der Planlaufzeit. Die jährlichen Termine siehst du unter „Nächste 12 Monate“.</p>' : ''}<ul class="termine">${liste.map(t => `<li class="${notizen.erledigt[t.id] ? 'done' : ''}"><input type="checkbox" data-termin="${esc(t.id)}" ${notizen.erledigt[t.id] ? 'checked' : ''} aria-label="erledigt"><span class="dat">${datum(t.datum)}</span><span class="txt">${esc(t.text)}</span></li>`).join('')}</ul></div>`;
}

// Für künftige Jahre: Fortschreibung bis Ende des Vorjahres (Zielrendite); im laufenden Jahr: letzter Stichtag
function sonderKontext(D, jahr) {
  const L = D.letzt, j0 = +L.datum.slice(0, 4);
  if (jahr <= j0 || (jahr === j0 + 1 && L.datum.slice(5, 7) === '12')) return { anteile: L.anteile, deckung: D.deckung, xray: D.xray, quelle: 'Stand ' + datum(L.datum) };
  const pg = Kern.prognose(plan, L, { bisJahr: jahr - 1 }).ziel, p = pg.ende, anteile = {};
  Kern.TOEPFE.forEach(t => anteile[t] = p.toepfe[t] / p.wert); anteile.Einkommen = anteile['Dividenden-ETFs'] + anteile['Dividendenaktien'];
  return { anteile, deckung: pg.deckung, xray: D.xray, quelle: 'Prognose Ende ' + (jahr - 1) };
}
function sonderKarte(s, ctx) {
  const opSym = { '<': 'unter', '<=': 'höchstens', '>': 'über', '>=': 'ab' };
  return `<div class="card"><h2>Sonderzahlung ${s.jahr}: ${eur(s.betrag)}</h2>
    <label class="check"><input type="checkbox" data-sonder="${s.jahr}" ${notizen.sonder[s.jahr] ? 'checked' : ''}>Eingegangen und angelegt</label>
    ${notizen.lombard ? '<div class="hinweis">Lombardkredit läuft: zuerst tilgen, dann den Rest aufteilen.</div>' : ''}
    ${s.varianten.map(v => `<div class="var ${s.gewaehlt && s.gewaehlt.index === v.index ? 'gilt' : ''}"><b>${esc(v.name)}</b>${s.gewaehlt && s.gewaehlt.index === v.index ? ' ' + tag(true, 'gilt nach ' + ctx.quelle) : ''}<br>${esc(v.text)}
      ${v.bedingungen.length ? '<div class="muted" style="margin-top:6px">' + v.bedingungen.map(b => `${esc(b.name)} ${opSym[b.op]} ${pct(b.grenze, 0)}: ${b.ist == null ? 'Wert fehlt' : pct(b.ist, 2) + (b.erfuellt ? ' ✓' : ' ✗')}`).join(v.oder ? ' oder ' : ' und ') + '</div>' : ''}</div>`).join('')}
    <p class="muted">Werte: ${esc(ctx.quelle)}${ctx.quelle.startsWith('Prognose') ? ' (Zielrendite, heutige Dividendenrenditen). X-Ray: letzter Stand.' : '.'} Entschieden wird am Stichtag mit den Ist-Werten.</p>
    ${!s.gewaehlt ? '<p class="muted">Noch offen: Es fehlen Werte (z. B. X-Ray). Entschieden wird am Stichtag mit den Ist-Werten.</p>' : ''}
    ${s.hinweis ? `<p class="muted">${esc(s.hinweis)}</p>` : ''}</div>`;
}

function einstellungenZeigen() {
  const st = holdings ? Kern.stichtage(holdings) : [];
  const appD = new Set(stichtageApp.map(x => x.datum)), exD = new Set(((excel && excel.verlauf) || []).map(z => z.datum));
  $('dateistand').innerHTML = `<dt>Daten-Datei</dt><dd>${plan ? (modus === 'pi' ? 'auf dem Pi' : esc(meta.datenName || 'geladen') + (Datei.verbunden() ? ' (verbunden)' : '')) : 'fehlt'}</dd>
    <dt>Holdings-Excel</dt><dd>${excel ? esc(meta.xlsxName || 'geladen') + ', letzter Stichtag ' + datum(excelTage(excel).slice(-1)[0]) : modus === 'pi' ? 'noch nicht auf dem Pi (optional)' : 'fehlt'}</dd>
    <dt>Stichtage</dt><dd>${st.length ? st.map(s => datum(s.datum) + (exD.has(s.datum) ? '' : appD.has(s.datum) ? ' (Parqet)' : '')).join(', ') : '–'}</dd>`;
  const k = $('pi-karte'); if (k) k.hidden = modus !== 'pi';
  document.querySelectorAll('[data-load="xlsx"]').forEach(b => { b.textContent = modus === 'pi' ? 'Excel auf den Pi übertragen' : 'Holdings-Excel öffnen'; });
  const xh = $('excel-pi-hinweis'); if (xh) xh.hidden = modus !== 'pi';
  if (modus === 'pi') {
    const pq = (Pi.status && Pi.status.parqet) || {}, letzt = stichtageApp[stichtageApp.length - 1];
    $('pi-stand').innerHTML = `<dt>Parqet</dt><dd>${pq.angemeldet ? 'verbunden (nur Lesezugriff)' : '<a href="/pi/">nicht verbunden, hier anmelden</a>'}</dd>
      <dt>Letzter Abruf</dt><dd>${letzt ? datum(letzt.datum) : '–'}</dd>`;
    $('pi-abruf').disabled = $('pi-voll').disabled = abrufLaeuft || !plan;
    $('pi-export').disabled = !letzt;
    $('pi-info').textContent = abrufLaeuft ? 'Abruf läuft …' : nichtZugeordnet.length ? 'Nicht zugeordnet (fehlen in den ISIN-Listen der Töpfe, z. B. Trading oder Cash): ' + nichtZugeordnet.join(', ') : '';
  }
  backupHinweis();
}
function backupHinweis() {
  const h = $('backup-hinweis'); if (!h) return;
  const offen = modus === 'pi' && plan && (!einstellungen.letztesBackup || (meta.gespeichert && meta.gespeichert > einstellungen.letztesBackup));
  h.hidden = !offen;
  h.textContent = einstellungen.letztesBackup ? 'Seit dem letzten Backup (' + datum(einstellungen.letztesBackup.slice(0, 10)) + ') hat sich die Daten-Datei geändert.' : 'Noch kein Backup der Daten-Datei. Lege eines in iCloud ab.';
}

// ---------- Stichtage aus Parqet-Abrufen (über den Pi) ----------
function zusammenfuehren() {
  const ex = excel || { verlauf: [], positionen: [], divCheck: [] };
  const exD = new Set(ex.verlauf.map(z => z.datum));
  const app = stichtageApp.filter(x => !exD.has(x.datum));
  const verlauf = [].concat(ex.verlauf, ...app.map(x => x.verlauf));
  holdings = verlauf.length ? { verlauf, positionen: [].concat(ex.positionen || [], ...app.map(x => x.positionen)), divCheck: ex.divCheck || [], cashflows: ex.cashflows || {}, divJahre: ex.divJahre || [], posVerlauf: ex.posVerlauf || [] } : null;
}
// Rohdaten vom Pi → Stichtag im Format der Excel-Blätter Verlauf und Positionen-Historie
function stichtagAusBestand(b) {
  const tag = b.stand, topfVon = {};
  Kern.TOEPFE.forEach(t => ((plan.toepfe || {})[t] || []).forEach(i => topfVon[i] = t));
  const sortD = (x, y) => x.datum < y.datum ? -1 : x.datum > y.datum ? 1 : 0;
  const frueherP = ((holdings && holdings.positionen) || []).filter(p => p.datum < tag).sort(sortD), letztP = {};
  frueherP.forEach(p => letztP[p.isin] = p);
  const frueherV = ((holdings && holdings.verlauf) || []).filter(z => z.datum < tag).sort(sortD), letztV = {};
  frueherV.forEach(z => letztV[z.block] = z);
  const vor1J = new Date(new Date(tag + 'T00:00:00Z').getTime() - 365 * 864e5).toISOString().slice(0, 10);
  const pos = {}, fremd = new Set();
  (b.positionen || []).forEach(p => {
    const t = topfVon[p.isin]; if (!t) { if (p.wertEur) fremd.add(p.name || p.isin); return; }
    const q = pos[p.isin] || (pos[p.isin] = { block: t, name: p.name, isin: p.isin, depot: p.depot, stueck: 0, wert: 0, einstand: 0, ohneEinstand: false, div12: 0, seit: p.imDepotSeit || null });
    q.stueck += p.stueck || 0; q.wert += p.wertEur || 0; if (p.einstandEur != null) q.einstand += p.einstandEur; else q.ohneEinstand = true; q.div12 += p.dividenden12mBrutto || 0;
    if (p.imDepotSeit && (!q.seit || p.imDepotSeit < q.seit)) q.seit = p.imDepotSeit;
    if (p.depot && !String(q.depot).split(', ').includes(p.depot)) q.depot += ', ' + p.depot;
  });
  // Zahlungsströme: Kauf/Einbuchung negativ, Verkauf/Ausbuchung/Dividende positiv; Einzahlung = Käufe − Verkäufe
  const cf = {}, einz = {}, divYtd = {}, divVj = {}, dps = {}, jahrAnfang = tag.slice(0, 4) + '-01-01';
  // Noch erwartete Dividenden: Zahlungen im gleichen Zeitraum des Vorjahres (Stichtag bis 31.12.), je Anteil
  const vjTag = (+tag.slice(0, 4) - 1) + tag.slice(4), vjEnde = (+tag.slice(0, 4) - 1) + '-12-31';
  (b.aktivitaeten || []).forEach(a => {
    const t = topfVon[a.isin]; if (!t || !a.datum) return;
    const v = Math.abs(a.betragEur || 0), vz = (a.typ === 'buy' || a.typ === 'transfer_in') ? -1 : 1;
    if (a.typ === 'dividend' && a.datum >= jahrAnfang && a.datum <= tag) divYtd[a.isin] = (divYtd[a.isin] || 0) + v;
    // Dividende je Anteil der letzten 12 Monate: Summe Betrag / Stück je Zahlung (unverzerrt durch Zukäufe)
    if (a.typ === 'dividend' && a.datum > vor1J && a.datum <= tag && a.stueck) dps[a.isin] = (dps[a.isin] || 0) + v / a.stueck;
    if (a.typ === 'dividend' && a.datum > vjTag && a.datum <= vjEnde && a.stueck) (divVj[a.isin] = divVj[a.isin] || []).push(v / a.stueck);
    (cf[t] = cf[t] || []).push({ datum: a.datum, betrag: vz * v }); (cf[a.isin] = cf[a.isin] || []).push({ datum: a.datum, betrag: vz * v });
    if (a.typ !== 'dividend') einz[a.isin] = (einz[a.isin] || 0) - vz * v;
  });
  const vjEndeP = (+tag.slice(0, 4) - 1) + '-12-31', basisP = {}; frueherP.filter(p => p.datum <= vjEndeP).forEach(p => basisP[p.isin] = p);
  const izf = (fl, wert) => { const z = (fl || []).concat([{ datum: tag, betrag: wert }]).sort(sortD); return z.length > 1 && z[0].betrag < 0 ? Kern.xirr(z) : null; };
  const positionen = Object.values(pos).map(q => {
    // Div.-Rendite: zuletzt bekannte (Excel oder früherer Abruf); sonst Ist der letzten 12 Monate; unter 1 Jahr gehalten: Plan-Rendite für neues Geld
    const l = letztP[q.isin], jung = q.seit && q.seit > vor1J, planR = (plan.divRenditeNeu || {})[q.block];
    const rend = l && l.divRendite != null ? l.divRendite : (jung && planR != null) ? planR : (q.wert ? q.div12 / q.wert : null);
    return { datum: tag, block: q.block, name: q.name, isin: q.isin, depot: q.depot, stueck: q.stueck, kurs: q.stueck ? q.wert / q.stueck : null, wert: q.wert,
      divRendite: rend, dividende: rend != null ? q.wert * rend : q.div12, divWachstum: l ? l.divWachstum : null, izf: izf(cf[q.isin], q.wert), seit: q.seit,
      einzahlung: einz[q.isin] != null ? Math.round(einz[q.isin] * 100) / 100 : null, einstand: q.ohneEinstand ? null : Math.round(q.einstand * 100) / 100, dps12: dps[q.isin] != null ? Math.round(dps[q.isin] * 10000) / 10000 : (q.seit && q.seit <= vor1J ? 0 : null), div12m: q.div12, aus12: l ? l.aus12 : null, aus12Vj: l ? l.aus12Vj : null, ausWaehrung: l ? l.ausWaehrung : null, renditeAkt: l ? l.renditeAkt : null, renditeVj: l ? l.renditeVj : null, ausQuelle: l ? l.ausQuelle : null, ausAng: l ? l.ausAng : null, izfYtd: (b => b && b.wert > 0 ? Kern.izfZeitraum({ datum: b.datum, wert: b.wert }, cf[q.isin], { datum: tag, wert: q.wert }, { proJahr: true }) : (q.seit && q.seit >= jahrAnfang ? izf(cf[q.isin], q.wert) : null))(basisP[q.isin]), divYtd: Math.round((divYtd[q.isin] || 0) * 100) / 100, divRest: Math.round((divVj[q.isin] || []).reduce((x, j) => x + j * q.stueck, 0) * 100) / 100 };
  });
  const summe = positionen.reduce((x, p) => x + p.wert, 0);
  // YTD: Basis ist der letzte Stichtag bis zum 31.12. des Vorjahres (Excel oder früherer Abruf)
  const basisV = {};
  frueherV.filter(z => z.datum <= vjEnde).forEach(z => basisV[z.block] = z);
  const verlauf = Kern.TOEPFE.map(t => {
    const ps = positionen.filter(p => p.block === t), wert = ps.reduce((x, p) => x + p.wert, 0), div = ps.reduce((x, p) => x + (p.dividende || 0), 0), lv = letztV[t] || {};
    const bv = basisV[t], izfYtd = bv ? Kern.izfZeitraum({ datum: bv.datum, wert: bv.wert }, cf[t], { datum: tag, wert }, { proJahr: true }) : null;
    return { datum: tag, block: t, wert, anteil: summe ? wert / summe : 0, divRendite: wert ? div / wert : null, dividenden: div, divWachstum: lv.divWachstum != null ? lv.divWachstum : null,
      izf: izf(cf[t], wert), izfYtd, izf3: lv.izf3 != null ? lv.izf3 : null, izf5: lv.izf5 != null ? lv.izf5 : null, bemerkung: 'Parqet-Abruf (App)' };
  });
  return { stichtag: { datum: tag, quelle: 'Parqet', abgerufen: b.abgerufen || null, verlauf, positionen }, fremd: [...fremd] };
}
async function parqetAbrufen(voll) {
  if (abrufLaeuft || !plan) return;
  abrufLaeuft = true; einstellungenZeigen(); alles();
  try {
    const r = await Pi.abruf(voll);
    if (r.status === 409) return toast('Ein Abruf läuft schon');
    if (r.status === 429) return toast('Bitte eine Minute warten');
    if (r.status !== 200 || !r.body || !r.body.stand) {
      const f = r.body && r.body.abruf && r.body.abruf.fehler;
      if (f === 'anmeldung') { if (confirm('Parqet ist auf dem Pi nicht (mehr) verbunden. Jetzt anmelden?')) location.href = '/pi/'; return; }
      return toast('Abruf fehlgeschlagen' + (f ? ': ' + f : ''));
    }
    const e = stichtagAusBestand(r.body);
    nichtZugeordnet = e.fremd;
    // Verdichten (Evas Wunsch vom 31.12.2026): je Kalenderquartal bleibt nur der neueste Pi-Abruf, Quartalsenden bleiben immer.
    // So wachsen Pfad- und Dividenden-Grafik, die Aufteilung je Stichtag und die Daten-Datei auch bei häufigen Abrufen kaum.
    const quartal = d => d.slice(0, 4) + Math.ceil(+d.slice(5, 7) / 3), qEnde = d => ['03-31', '06-30', '09-30', '12-31'].includes(d.slice(5));
    stichtageApp = stichtageApp.filter(x => x.datum !== e.stichtag.datum && (qEnde(x.datum) || quartal(x.datum) !== quartal(e.stichtag.datum))).concat([e.stichtag]).sort((a, b) => a.datum < b.datum ? -1 : 1);
    zusammenfuehren(); abrufSpaeter = false;
    toast('Stichtag ' + datum(e.stichtag.datum) + ' aus Parqet übernommen');
    notizenSpeichern();
  } catch (err) { toast('Pi nicht erreichbar: ' + err.message); }
  finally { abrufLaeuft = false; try { Pi.status = (await (await fetch('/api/status', { cache: 'no-store' })).json()); } catch (x) { } alles(); }
}
// Letzten Abruf als eigene Excel-Datei (nur Export, die App liest sie nicht wieder ein)
function abrufExportieren() {
  const x = stichtageApp[stichtageApp.length - 1]; if (!x) return;
  const wb = XLSX.utils.book_new();
  const v = x.verlauf.map(z => ({ 'Stichtag': z.datum, 'Block': z.block, 'Wert (€)': z.wert, 'Anteil': z.anteil, 'Div.-Rendite p.a.': z.divRendite, 'Dividenden p.a. (€)': z.dividenden, 'Div.-Wachstum p.a.': z.divWachstum, 'Gesamtrendite p.a. seit Kauf (IZF)': z.izf, 'IZF YTD': z.izfYtd, 'IZF 3 Jahre p.a.': z.izf3, 'IZF 5 Jahre p.a.': z.izf5, 'Bemerkung': z.bemerkung }));
  const p = x.positionen.slice().sort((a, b) => Kern.TOEPFE.indexOf(a.block) - Kern.TOEPFE.indexOf(b.block) || b.wert - a.wert).map(q => ({ 'Stichtag': q.datum, 'Block': q.block, 'Name': q.name, 'ISIN': q.isin, 'Depot': q.depot, 'Stück': q.stueck, 'Kurs (€)': q.kurs, 'Wert (€)': q.wert, 'Anteil Depot': q.wert / (x.verlauf.reduce((s, z) => s + z.wert, 0) || 1), 'Div.-Rendite p.a.': q.divRendite, 'Dividende p.a. erwartet (€)': q.dividende, 'Div.-Wachstum p.a.': q.divWachstum, 'Gesamtrendite p.a. (IZF seit Kauf)': q.izf, 'Im Depot seit': q.seit, 'Einzahlung (€)': q.einzahlung, 'Einstand (€)': q.einstand, 'Dividende je Anteil 12 M. (€)': q.dps12, 'Ausschüttung je Anteil 12 M. (Originalwährung)': q.aus12, 'Ausschüttung Vorjahr je Anteil (Originalwährung)': q.aus12Vj, 'Währung Ausschüttung': q.ausWaehrung, 'Rendite aktuell (veröffentlicht)': q.renditeAkt, 'Rendite Vorjahr (veröffentlicht)': q.renditeVj, 'Quelle Ausschüttung': q.ausQuelle, 'Ausschüttung angekündigt p.a. (Originalwährung)': q.ausAng, 'IZF YTD p.a.': q.izfYtd, 'Dividenden brutto letzte 12 M. (€)': q.div12m }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(v), 'Verlauf');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(p), 'Positionen');
  const blob = new Blob([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  Datei.ausgeben(blob, 'Parqet-Abruf_' + x.datum + '.xlsx').then(r => toast(r.art === 'geteilt' ? 'Weitergegeben' : 'Excel heruntergeladen')).catch(e => { if (e && e.name !== 'AbortError') toast('Export fehlgeschlagen'); });
}
// Backup: Daten-Datei mit Datum im Namen (Teilen-Menü auf iPhone/iPad, sonst Download)
function backupErstellen() {
  if (!plan) return;
  const ts = new Date().toISOString();
  einstellungen.letztesBackup = ts;
  const inhalt = datenInhalt(ts);
  Datei.ausgeben(new Blob([JSON.stringify(inhalt, null, 1)], { type: 'application/json' }), 'Ansparphase-Daten_' + heute() + '.json')
    .then(() => { toast('Backup erstellt'); if (autoSpeichern()) speichernJetzt(false, inhalt); else { ungespeichert = true; hinweis(); } backupHinweis(); })
    .catch(e => { if (e && e.name !== 'AbortError') toast('Backup fehlgeschlagen'); });
}
function piKarte() {
  if (modus !== 'pi') return einstellungen.piAdresse && !autoSpeichern() ? `<div class="card"><div class="hinweis" style="margin:0">Du arbeitest mit der Datei, nicht mit dem Pi. Änderungen landen nicht auf dem Pi. Übertrage die Datei später in der Pi-Version (Einstellungen, „Daten-Datei öffnen“).</div></div>` : '';
  const pq = (Pi.status && Pi.status.parqet) || {};
  const st = holdings ? Kern.stichtage(holdings) : [], letzt = st[st.length - 1];
  const gestern = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  if (!pq.angemeldet) return `<div class="card"><div class="hinweis" style="margin:0">Parqet ist auf dem Pi nicht verbunden. <a href="/pi/">Jetzt anmelden</a></div></div>`;
  if (abrufLaeuft) return `<div class="card"><div class="hinweis" style="margin:0">Parqet-Abruf läuft …</div></div>`;
  if (!abrufSpaeter && (!letzt || letzt.datum < gestern)) return `<div class="card"><div class="hinweis" style="margin:0">Depotdaten sind nicht aktuell. Letzte Abfrage ${letzt ? 'am ' + datum(letzt.datum) : 'noch keine'}. Sollen neue Daten aus Parqet abgefragt werden?
    <div class="btns" style="margin-top:8px"><button class="b" id="pi-abruf2">Jetzt abrufen</button><button class="b sec" id="pi-spaeter">Später</button></div></div></div>`;
  return '';
}
async function piStart() {
  if (!(await Pi.pruefen())) return false;
  modus = 'pi'; einstellungen.piAdresse = location.origin;
  try { const j = await Pi.datenLaden(); if (j) datenAnwenden(j, 'Pi'); }
  catch (e) { toast('Daten vom Pi nicht lesbar: ' + e.message); }
  await piExcelLaden();
  return true;
}

// ---------- Steuerung ----------
let ansicht = 'cockpit';

// ---------- Depot-Report ----------
// Jahresreport: Jahres-Stichtag 31.12. eines abgeschlossenen Jahres. Zwischenreport: letzter Stichtag.
let berichtWahl = null;
function bericht(D) {
  const el = $('v-bericht'); if (!el) return;
  const jahre = D.st.filter(s => s.datum.slice(5) === '12-31').map(s => s.datum.slice(0, 4)).reverse();
  const zwischen = D.letzt.datum.slice(5) !== '12-31';
  if (!berichtWahl || (berichtWahl !== 'zwischen' && !jahre.includes(berichtWahl)) || (berichtWahl === 'zwischen' && !zwischen)) berichtWahl = jahre[0] || 'zwischen';
  const datumSt = berichtWahl === 'zwischen' ? D.letzt.datum : berichtWahl + '-12-31';
  // X-Ray: letzte Eingabe bis zum Jahres-Check (Stichtag plus 40 Tage)
  const grenze = Kern.iso(new Date(Kern.d(datumSt).getTime() + 40 * 864e5));
  const xray = D.xrayListe.filter(x => x.datum <= grenze).pop() || null;
  const knoepfe = jahre.map(j => `<button data-bericht="${j}" class="${berichtWahl === j ? 'on' : ''}">Jahresreport ${j}</button>`)
    .concat(zwischen ? [`<button data-bericht="zwischen" class="${berichtWahl === 'zwischen' ? 'on' : ''}">Zwischenreport ${datum(D.letzt.datum)}</button>`] : []).join('');
  el.innerHTML = `<div class="card nodruck"><h2>Depot-Report</h2>
    <div class="seg">${knoepfe}</div>
    <p class="muted" style="margin:8px 0 0">${jahre.length ? '' : 'Den ersten Jahresreport gibt es nach dem Jahres-Check mit dem Stichtag 31.12. '}Der Zwischenreport zeigt den letzten Stichtag. Werte brutto.</p>
    <div class="btns"><button class="b sec" id="btn-drucken">Drucken oder als PDF sichern</button></div></div>
    <div class="berichtflaeche">${Bericht.html(plan, holdings, datumSt, { art: berichtWahl === 'zwischen' ? 'zwischen' : 'jahr', xray, ohneSonder: D.ohneSonder })}</div>`;
}
function zeige(v) {
  ansicht = v; tipWeg();
  document.querySelectorAll('section.view').forEach(s => s.classList.toggle('on', s.id === 'v-' + v));
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
  window.scrollTo(0, 0);
}
// Kopfzeile: Stand und Quelle des letzten Stichtags (wie in der Trading-App)
function kopf(D) {
  const e = $('stand'); if (!e) return;
  if (!D) { e.textContent = ''; return; }
  const d = D.letzt.datum, vomPi = stichtageApp.some(x => x.datum === d);
  e.textContent = 'Stand ' + datum(d) + ' · ' + (vomPi ? 'Pi' : 'Excel');
}
function alles() {
  const bereit = plan && holdings && Kern.stichtage(holdings).length;
  $('leer').hidden = !!bereit;
  $('tabs').style.display = bereit ? '' : 'none';
  einstellungenZeigen();
  if (!bereit) {
    kopf(null);
    if (modus === 'pi') {
      const pq = (Pi.status && Pi.status.parqet) || {};
      $('leer-status').innerHTML = !plan ? 'Verbunden mit dem Pi. Dort liegt noch keine Daten-Datei: Öffne einmal deine Daten-Datei, die App überträgt sie auf den Pi.'
        : !pq.angemeldet ? 'Daten-Datei vom Pi geladen. Für die Depotwerte: <a href="/pi/">Parqet auf dem Pi verbinden</a> oder die Holdings-Excel auf den Pi übertragen.'
        : `Daten-Datei vom Pi geladen. Es gibt noch keinen Stichtag. <div class="btns" style="margin-top:8px"><button class="b" id="pi-abruf2" ${abrufLaeuft ? 'disabled' : ''}>${abrufLaeuft ? 'Abruf läuft …' : 'Jetzt aus Parqet abrufen'}</button></div>`;
    } else $('leer-status').textContent = (plan ? 'Daten-Datei geladen. ' : '') + (excel ? 'Excel geladen. ' : '');
    { const b = $('beide'); if (b) b.hidden = !!Datei.FS; }
    Datei.hatGemerkt().then(g => { const b = $('zuletzt'); if (!b) return; b.hidden = !(g.daten || g.excel); b.textContent = 'Zuletzt verwendet öffnen' + (g.daten || g.excel ? ' (' + [g.daten, g.excel].filter(Boolean).join(', ') + ')' : ''); });
    document.querySelectorAll('section.view').forEach(s => s.classList.toggle('on', ansicht === 'einst' && s.id === 'v-einst'));
    return;
  }
  try {
    const D = ableiten();
    kopf(D); cockpit(D); pfad(D); toepfe(D); dividenden(D); aktien(D); termine(D); bericht(D);
  } catch (e) { console.error(e); toast('Fehler beim Auswerten: ' + e.message); }
  zeige(ansicht);
}

function dateiLesen(file, alsText) {
  return new Promise((ok, err) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = err; alsText ? r.readAsText(file) : r.readAsArrayBuffer(file); });
}
function datenAnwenden(j, name) {
  const p = j.app === 'ansparphase' ? j.plan : j;
  if (!p || !p.meilensteine || !p.sparplan || !p.toepfe) throw new Error('keine Daten-Datei');
  const voll = j.app === 'ansparphase';
  plan = p; notizen = Object.assign(LEER(), voll ? j.notizen : {}); einstellungen = (voll && j.einstellungen) || {}; zeitraum = einstellungen.zeitraum || 'alles'; divNetto = !!einstellungen.divNetto; sortierung = SORT[einstellungen.sortierung] ? einstellungen.sortierung : 'wert';
  stichtageApp = (voll && Array.isArray(j.stichtage)) ? j.stichtage : [];
  if (modus === 'pi') einstellungen.piAdresse = location.origin;
  meta.datenName = name; meta.gespeichert = (voll && j.gespeichert) || null;
  ungespeichert = false; speicherFehler = false; zusammenfuehren(); hinweis(); alles();
}
async function datenUebernehmen(d) {
  let j;
  try { j = JSON.parse(await dateiLesen(d.file, true)); } catch (e) { return toast('Daten-Datei nicht lesbar'); }
  // Nur eine Plan-Datei (plan.json, z. B. nach einer Planänderung): Plan tauschen, Häkchen, Notizen und Stichtage behalten
  if (j && j.app !== 'ansparphase' && plan && j.meilensteine && j.sparplan && j.toepfe
    && confirm('Das ist nur eine Plan-Datei. Plan übernehmen und deine Häkchen, Notizen und Stichtage behalten?')) {
    if (plan.entnahme && j.entnahme && plan.entnahme.nurDividenden != null) j.entnahme.nurDividenden = plan.entnahme.nurDividenden; // Schalter behalten
    plan = j; ungespeichert = true; zusammenfuehren(); alles();
    if (autoSpeichern()) await speichernJetzt(false); else hinweis();
    return toast('Plan übernommen');
  }
  // Im Pi-Betrieb ersetzt eine geöffnete Datei die Daten-Datei auf dem Pi (z. B. nach Arbeit ohne Pi)
  if (modus === 'pi' && Pi.vorhanden && !confirm('Diese Datei ersetzt die Daten-Datei auf dem Pi' + (j.gespeichert ? ' (Datei gespeichert am ' + datum(String(j.gespeichert).slice(0, 10)) + ', Pi-Stand ' + (meta.gespeichert ? datum(meta.gespeichert.slice(0, 10)) : 'unbekannt') + ')' : '') + '. Fortfahren?')) return;
  try { datenAnwenden(j, d.name); } catch (e) { return toast('Daten-Datei nicht lesbar'); }
  if (modus === 'pi') { ungespeichert = true; await speichernJetzt(false, datenInhalt(j.gespeichert)); toast('Daten-Datei auf den Pi übertragen'); }
  else toast('Daten-Datei geladen');
}
function excelLesen(puffer) {
  const h = ExcelIO.lesen(XLSX.read(new Uint8Array(puffer), { type: 'array', cellDates: true }), XLSX);
  if (!h.verlauf.length) throw new Error('kein Blatt Verlauf');
  return h;
}
const excelTage = h => Array.from(new Set(((h && h.verlauf) || []).map(z => z.datum))).sort();
async function xlsxUebernehmen(d) {
  let puffer, h;
  try { puffer = await dateiLesen(d.file); h = excelLesen(puffer); }
  catch (e) { return toast('Excel nicht lesbar: Blatt „Verlauf“ fehlt?'); }
  if (modus === 'pi') return excelAufPi(puffer, h, d.name);
  excel = h; meta.xlsxName = d.name; zusammenfuehren(); toast('Excel geladen'); alles();
}
// Upload auf den Pi: alle Geräte laden danach diese Excel. Fehlt ein Stichtag der Pi-Version, erst nachfragen (ältere Kopie erwischt?)
async function excelAufPi(puffer, h, name, zweiterVersuch) {
  const fehlen = excelTage(excel).filter(t => !excelTage(h).includes(t));
  if (fehlen.length && !confirm('In dieser Excel fehlen Stichtage, die die Excel auf dem Pi hat: ' + fehlen.map(datum).join(', ') + '. Ist das vielleicht eine ältere Kopie? Trotzdem auf den Pi übertragen?')) return;
  if (!fehlen.length && excel && !confirm('Diese Excel (' + name + ', letzter Stichtag ' + datum(excelTage(h).slice(-1)[0]) + ') ersetzt die Excel auf dem Pi. Fortfahren?')) return;
  try {
    const r = await Pi.excelSpeichern(puffer);
    if (r.konflikt) {
      // Ein anderes Gerät hat inzwischen hochgeladen: dessen Stand holen und noch einmal prüfen
      if (zweiterVersuch) return toast('Excel nicht übertragen: Konflikt mit einem anderen Gerät');
      await piExcelLaden();
      toast('Auf dem Pi liegt inzwischen eine neuere Excel');
      return excelAufPi(puffer, h, name, true);
    }
    excel = h; meta.xlsxName = name + ' (auf dem Pi)'; zusammenfuehren(); toast('Excel auf den Pi übertragen'); alles();
  } catch (e) { toast('Excel nicht übertragen: ' + e.message); }
}
async function piExcelLaden() {
  try {
    const b = await Pi.excelLaden();
    if (b) { excel = excelLesen(b); meta.xlsxName = 'Holdings-Excel auf dem Pi'; zusammenfuehren(); }
  } catch (e) { toast('Excel auf dem Pi nicht lesbar: ' + e.message); }
}
async function oeffnen(art) {
  try { const d = await Datei.waehlen(art, $(art === 'daten' ? 'f-plan' : 'f-xlsx')); if (d) await (art === 'daten' ? datenUebernehmen(d) : xlsxUebernehmen(d)); }
  catch (e) { if (e && e.name !== 'AbortError') toast('Öffnen fehlgeschlagen'); }
}
async function zuletzt() {
  try {
    const d = await Datei.wiederOeffnen('daten'); if (d) await datenUebernehmen(d);
    const x = await Datei.wiederOeffnen('excel'); if (x) await xlsxUebernehmen(x);
    if (!d && !x) toast('Keine Erlaubnis oder Dateien nicht gefunden');
  } catch (e) { toast('Dateien konnten nicht geöffnet werden'); }
}

// Popup mit den Details zum Dividenden-Trendpfeil
function trendPopup(btn) {
  const pop = $('trendpop'); if (!pop) return;
  if (pop.dataset.offen === btn.dataset.trend && pop.style.display === 'block') { pop.style.display = 'none'; return; }
  pop.innerHTML = btn.dataset.trend.split('\n').map(z => `<div>${esc(z)}</div>`).join('');
  pop.dataset.offen = btn.dataset.trend; pop.style.display = 'block';
  const r = btn.getBoundingClientRect(), w = pop.offsetWidth;
  pop.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + window.scrollX - w / 2 + r.width / 2)) + 'px';
  pop.style.top = (r.bottom + window.scrollY + 6) + 'px';
}
document.addEventListener('click', e => { if (!e.target.closest('.tzb') && !e.target.closest('#trendpop')) { const pop = $('trendpop'); if (pop) pop.style.display = 'none'; } });
// Zeile aufklappen und Cockpit-Kacheln: Klicks außerhalb von Buttons, Links, Eingaben und Grafiken
document.addEventListener('click', e => {
  if (e.target.closest('button, a, input, label, .sparkbox, .tbar')) return;
  const g = e.target.closest('.geh[data-ziel]');
  if (g) { if (g.dataset.ziel === 'toepfe' && topfTab !== 'ueberblick') { topfTab = 'ueberblick'; toepfe(ableiten()); } zeige(g.dataset.ziel); return; }
  const z = e.target.closest('.arow[data-pos]');
  if (z && !e.target.closest('.adetail')) { const i = z.dataset.pos; z.classList.toggle('offen') ? offenePos.add(i) : offenePos.delete(i); }
});
document.addEventListener('click', e => {
  const t = e.target.closest('button'); if (!t) return;
  if (t.classList.contains('tzb')) { trendPopup(t); return; }
  if (t.dataset.v) zeige(t.dataset.v);
  else if (t.dataset.tansicht) { terminAnsicht = t.dataset.tansicht; termine(ableiten()); }
  else if (t.dataset.zr) {
    zeitraum = einstellungen.zeitraum = t.dataset.zr; tipWeg();
    const D = ableiten(); pfad(D); dividenden(D); // beide Grafiken nutzen denselben Zeitraum
    if (autoSpeichern()) speichernJetzt(false); // auf dem iPhone kommt die Wahl beim nächsten Speichern mit
  }
  else if (t.dataset.dsteuer) {
    divNetto = einstellungen.divNetto = t.dataset.dsteuer === 'netto'; tipWeg();
    const D = ableiten(); dividenden(D); pfad(D); // Dividenden-Tab und Meilensteine nutzen denselben Umschalter
    if (autoSpeichern()) speichernJetzt(false);
  }
  else if (t.dataset.topf) { topfTab = t.dataset.topf; toepfe(ableiten()); }
  else if (t.dataset.sort) {
    sortierung = einstellungen.sortierung = t.dataset.sort; tipWeg();
    const D = ableiten(); toepfe(D); aktien(D);
    if (autoSpeichern()) speichernJetzt(false);
  }
  else if (t.dataset.load) oeffnen(t.dataset.load === 'plan' ? 'daten' : 'excel');
  else if (t.id === 'zuletzt') zuletzt();
  else if (t.id === 'beide') $('f-beide').click();
  else if (t.id === 'speichern' || t.id === 'speichern2') speichernJetzt(true);
  else if (t.dataset.bericht) { berichtWahl = t.dataset.bericht; bericht(ableiten()); }
  else if (t.id === 'btn-drucken') window.print();
  else if (t.id === 'btn-bericht') { ansicht = ansicht === 'bericht' ? 'cockpit' : 'bericht'; alles(); }
  else if (t.id === 'btn-einst') { ansicht = ansicht === 'einst' ? 'cockpit' : 'einst'; alles(); if (ansicht === 'einst') zeige('einst'); }
  else if (t.id === 'vergessen') { Datei.vergessen().then(() => { toast('Verbindung vergessen'); alles(); }); }
  else if (t.id === 'pi-abruf' || t.id === 'pi-abruf2') parqetAbrufen(false);
  else if (t.id === 'pi-voll') { if (confirm('Vollabruf holt alle Aktivitäten neu von Parqet (dauert länger). Fortfahren?')) parqetAbrufen(true); }
  else if (t.id === 'pi-spaeter') { abrufSpaeter = true; alles(); }
  else if (t.id === 'pi-export') abrufExportieren();
  else if (t.id === 'backup') backupErstellen();
  else if (t.id === 'btn-cash') {
    const raw = $('in-cash').value.trim(); if (!raw) { notizen.cash = null; notizenSpeichern(); alles(); return toast('Ziel-Puffer wird verwendet'); }
    const v = ExcelIO.zahl(raw); if (v == null) return toast('Bitte eine Zahl eingeben');
    notizen.cash = v; notizenSpeichern(); alles(); toast('Cash-Puffer übernommen');
  }
  else if (t.id === 'btn-abstand') {
    const v = ExcelIO.zahl($('in-abstand').value); if (v == null) return toast('Bitte eine Zahl eingeben');
    notizen.abstand = { datum: heute(), abstand: -Math.abs(v > 1 ? v / 100 : v) }; notizenSpeichern(); alles(); toast('Abstand übernommen');
  }
  else if (t.id === 'btn-xray') {
    const r = {}; let n = 0;
    ['USA', 'Europa', 'Asien', 'IT', 'Finanzen', 'Einzelwert'].forEach(k => { const v = ExcelIO.zahl($('x-' + k).value); r[k] = v == null ? null : v > 1 ? v / 100 : v; if (v != null) n++; });
    if (!n) return toast('Bitte mindestens einen Wert eintragen');
    notizen.xray[$('x-datum').value || heute()] = r; notizenSpeichern(); alles(); toast('X-Ray gespeichert');
  }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'f-beide') {
    // iPhone/iPad: beide Dateien in einem Auswahlfenster; Zuordnung über die Endung
    const fs = Array.from(t.files || []); t.value = '';
    const j = fs.find(f => /\.json$/i.test(f.name)), x = fs.find(f => /\.xls[xm]$/i.test(f.name));
    (async () => { if (j) await datenUebernehmen({ name: j.name, file: j }); if (x) await xlsxUebernehmen({ name: x.name, file: x }); if (!j && !x) toast('Bitte die Daten-Datei (.json) und die Holdings-Excel (.xlsx) wählen'); })();
    return;
  }
  if (t.dataset.termin) { notizen.erledigt[t.dataset.termin] = t.checked; notizenSpeichern(); alles(); }
  else if (t.dataset.sonder) { notizen.sonder[t.dataset.sonder] = t.checked; notizenSpeichern(); alles(); }
  else if (t.id === 'chk-nurdiv') { plan.entnahme.nurDividenden = t.checked; notizenSpeichern(); alles(); toast(t.checked ? 'Variante: nur Dividenden' : 'Variante: Standard-Entnahme'); }
  else if (t.id === 'chk-lombard') { notizen.lombard = t.checked; notizenSpeichern(); alles(); }
});
alles(); hinweis();
piStart().then(pi => { if (pi) { alles(); hinweis(); } });
let rT; window.addEventListener('resize', () => { clearTimeout(rT); rT = setTimeout(() => { if (plan && holdings) alles(); }, 200); });
