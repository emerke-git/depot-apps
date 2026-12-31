// Oberfläche der Trading-App. Persönliche Daten kommen nur aus den geladenen Dateien oder vom eigenen Pi.
// Im Browser gemerkt werden nur Datei-Verweise (IndexedDB) und reine Anzeige-Einstellungen (localStorage).
'use strict';
const $ = id => document.getElementById(id);
const LEER = () => ({ app: 'trading', version: 1, einstellungen: { langfrist: Kern.LANGFRIST.slice() }, regeln: {}, staende: [], scheine: {}, pakete: {}, topf: { umschichtungen: [] }, notizen: { erledigt: {}, schein: {} } });
let daten = null, bestand = null, erg = null, meta = {}, ungespeichert = false;
let modus = 'datei', speicherFehler = false, abrufLaeuft = false, abrufSpaeter = false, abrufFehler = null;
ExcelIO.setzeRegeltexte(Kern.REGELN);

// ---------- Anzeige-Einstellungen (nur Darstellung, keine Daten) ----------
const ANZ_STD = { scheineFilter: 'offen', scheineSort: 'rest', sortAuf: true, paketeFilter: 'offen', paketeSort: 'gv', paketeAuf: false, zeitraum: 'alle', von: '', bis: '' };
let anzeige = Object.assign({}, ANZ_STD);
try { Object.assign(anzeige, JSON.parse(localStorage.getItem('trading.anzeige') || '{}')); } catch (e) { }
function anzeigeMerken() { try { localStorage.setItem('trading.anzeige', JSON.stringify(anzeige)); } catch (e) { } }

// ---------- Speichern ----------
const KONFLIKT = 'Die Daten-Datei wurde inzwischen auf einem anderen Gerät geändert.\n\nOK: Datei neu laden (deine letzte Änderung hier geht verloren).\nAbbrechen: Datei mit dem Stand hier überschreiben.';
function datenInhalt(ts) { daten.gespeichert = ts || new Date().toISOString(); return Object.assign({}, daten, { app: 'trading', version: 1 }); }
const autoSpeichern = () => modus === 'pi' || Datei.verbunden();
let speichernLaeuft = false;
async function speichernJetzt(manuell, inhalt) {
  if (!daten || speichernLaeuft) return; speichernLaeuft = true;
  inhalt = inhalt || datenInhalt();
  try {
    let r;
    if (modus === 'pi') {
      r = await Pi.datenSpeichern(inhalt);
      if (r.konflikt) {
        if (confirm(KONFLIKT)) { const j = await Pi.datenLaden(); if (j) datenAnwenden(j); return; }
        r = await Pi.datenSpeichern(inhalt, true);
      }
    } else {
      r = await Datei.speichern(inhalt, meta.datenName || 'Trading-Daten.json');
      if (r.konflikt) {
        if (confirm(KONFLIKT)) { const d = await Datei.wiederOeffnen('daten'); if (d) await datenUebernehmen(d); return; }
        r = await Datei.ueberschreibenErzwingen(inhalt);
      }
    }
    ungespeichert = false; speicherFehler = false; hinweis(); backupHinweis();
    if (manuell || (r.art !== 'datei' && r.art !== 'pi')) toast(r.art === 'download' ? 'Datei heruntergeladen: in iCloud ersetzen' : r.art === 'geteilt' ? 'Weitergegeben: alte Datei in iCloud ersetzen' : r.art === 'pi' ? 'Auf dem Pi gespeichert' : 'Gespeichert');
  } catch (e) { if (e && e.name !== 'AbortError') { speicherFehler = true; hinweis(); toast('Speichern fehlgeschlagen: ' + e.message); } }
  finally { speichernLaeuft = false; }
}
let sT;
function geaendert(neuRechnen) {
  ungespeichert = true; hinweis();
  if (autoSpeichern()) { clearTimeout(sT); sT = setTimeout(() => speichernJetzt(false), 600); }
  if (neuRechnen !== false) alles();
}
function hinweis() { const h = $('ungespeichert'); if (h) h.hidden = !ungespeichert || (autoSpeichern() && !speicherFehler); }
window.addEventListener('beforeunload', e => { if (ungespeichert) { e.preventDefault(); e.returnValue = ''; } });

// ---------- Format ----------
const nf0 = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });
const eur = v => v == null || isNaN(v) ? '–' : nf0.format(Math.round(v)) + '\u00a0€';
const eurV = v => v == null || isNaN(v) ? '–' : (v > 0 ? '+' : v < 0 ? '−' : '') + nf0.format(Math.abs(Math.round(v))) + '\u00a0€';
const pct = (v, n = 0) => v == null || isNaN(v) ? '–' : (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v * 100).toLocaleString('de-DE', { minimumFractionDigits: n, maximumFractionDigits: n }) + '\u00a0%';
const pctU = (v, n = 0) => v == null || isNaN(v) ? '–' : (v * 100).toLocaleString('de-DE', { minimumFractionDigits: n, maximumFractionDigits: n }) + '\u00a0%';
const vz = v => v == null || isNaN(v) ? '' : v > 0 ? 'pos' : v < 0 ? 'neg' : '';
const datum = s => s ? s.slice(8, 10) + '.' + s.slice(5, 7) + '.' + s.slice(0, 4) : '–';
const mj = s => s ? ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'][+s.slice(5, 7) - 1] + ' ' + s.slice(0, 4) : 'Open End';
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const heute = () => new Date().toISOString().slice(0, 10);
const tageAlt = d => d ? Math.floor((Date.parse(heute()) - Date.parse(d.slice(0, 10))) / 864e5) : null;
const istIsin = s => /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(String(s || ''));
const onvista = isin => 'https://www.onvista.de/suche/?searchValue=' + encodeURIComponent(isin);
const ART = { call: 'Call', put: 'Put', faktor: 'Faktor', turbo: 'Knock-out', etp: 'Hebel-ETP', unbekannt: 'Unbekannt', langfrist: 'Spekulativ' };
const AMPELTEXT = { rot: 'Rot', gelb: 'Gelb', gruen: 'Grün', grau: 'Grau' };
const SPEK = 'Spekulative Aktien und ETFs';
// Ampel eines Scheins: Grün (keine Regel greift) erscheint grau, Farbe nur bei Handlungsbedarf
const sAmpel = s => s.art !== 'langfrist' && s.ampel === 'gruen' ? 'grau' : s.ampel;
function sDot(s) { return dot(sAmpel(s), s.ampelInfo); }
// Kurzer Signaltext für die Zeile: erstes Signal in der Farbe der Ampel (nur gelb und rot)
function sSignal(s) { const a = sAmpel(s); if (a !== 'rot' && a !== 'gelb') return ''; const g = (s.signale || []).find(x => x.ampel === a); return g ? `<div class="s sig ${a}">${esc(g.text)}</div>` : ''; }
const anz = (n, eins, mehr) => n + ' ' + (n === 1 ? eins : mehr);
function dot(ampel, info, gr) { return ampel ? `<span class="dot ${gr || 'sm'} ${ampel}" data-info="${esc((AMPELTEXT[ampel] || '') + ': ' + (info || ''))}" title="${esc(info || '')}" tabindex="0" role="img" aria-label="${esc(AMPELTEXT[ampel] || '')}"></span>` : ''; }
function toast(t) { const e = $('toast'); e.textContent = t; e.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(() => e.style.display = 'none', 2800); }
function kurz(n) { return String(n || '').replace(/Trinkaus & Burkhardt (AG|GmbH)\s*/g, '').replace(/\s+/g, ' ').trim(); }
function kurz2(n) { return kurz(n).replace(/^(HSBC|SocGen|UBS AG|Citi|Vontobel)\s+/, '').replace(/ UCITS ETF.*$/, ''); }
function karte(html) { return `<div class="card"><div class="hinweis" style="margin:0">${html}</div></div>`; }

// ---------- Kopfzeile: Stand und Quelle ----------
function kopf() {
  const e = $('stand'); if (!e) return;
  if (!bestand) { e.textContent = modus === 'pi' ? 'Pi verbunden' : ''; return; }
  const alt = tageAlt(bestand.stand);
  e.innerHTML = 'Stand ' + datum(bestand.stand) + (meta.quelle ? ' · ' + esc(meta.quelle) : '') + (alt != null && alt > 7 ? ' <span class="tag warn">' + alt + ' Tage alt</span>' : '');
}

// ---------- Zeitraum (Bilanz und Auswertung) ----------
function zeitraum() {
  const j = +((erg && erg.heute) || heute()).slice(0, 4), h = (erg && erg.heute) || heute();
  switch (anzeige.zeitraum) {
    case 'ytd': return { von: j + '-01-01', bis: null, text: 'seit 1.1.' + j };
    case 'vorjahr': return { von: (j - 1) + '-01-01', bis: (j - 1) + '-12-31', text: String(j - 1) };
    case '3j': return { von: (+h.slice(0, 4) - 3) + h.slice(4), bis: null, text: 'letzte 3 Jahre' };
    case 'frei': return { von: anzeige.von || null, bis: anzeige.bis || null, text: (anzeige.von ? datum(anzeige.von) : 'Anfang') + ' bis ' + (anzeige.bis ? datum(anzeige.bis) : 'heute') };
    default: return { von: null, bis: null, text: 'gesamt' };
  }
}
let kzCache = null;
function kz() {
  const z = zeitraum(), key = (z.von || '') + '|' + (z.bis || '');
  if (!kzCache || kzCache.erg !== erg || kzCache.key !== key) kzCache = { erg, key, k: Kern.kennzahlen(erg.trading, bestand, erg.heute, z.von, z.bis), z };
  return kzCache;
}
function zeitraumWahl() {
  const z = anzeige.zeitraum;
  return `<div class="seg" style="margin-bottom:8px">${[['ytd', 'Lfd. Jahr'], ['vorjahr', 'Vorjahr'], ['3j', '3 Jahre'], ['alle', 'Alle'], ['frei', 'Frei']].map(([v, t]) => `<button data-zr="${v}" class="${z === v ? 'on' : ''}">${t}</button>`).join('')}</div>
    ${z === 'frei' ? `<div class="row2"><label class="f"><span>Von</span><input type="date" id="zr-von" value="${esc(anzeige.von)}"></label><label class="f"><span>Bis</span><input type="date" id="zr-bis" value="${esc(anzeige.bis)}"></label></div>` : ''}`;
}

// ---------- Cockpit ----------
function hinweisKarten() {
  let h = '';
  const alt = bestand ? tageAlt(bestand.stand) : null;
  if (modus === 'pi') {
    const pq = (Pi.status && Pi.status.parqet) || {};
    const gestern = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
    if (abrufLaeuft) h += karte('Parqet-Abruf läuft …');
    else if (abrufFehler === 'anmeldung' || !pq.angemeldet) h += karte('Parqet ist auf dem Pi nicht verbunden. <a href="/pi/">Jetzt anmelden</a>');
    else if (abrufFehler) h += karte('Der letzte Parqet-Abruf ist fehlgeschlagen (' + esc(abrufFehler) + '). Der vorherige Stand bleibt erhalten. <button class="b sec mini" id="pi-abruf2">Erneut versuchen</button>');
    else if (!abrufSpaeter && (!bestand || !bestand.stand || bestand.stand < gestern)) h += karte(`Daten sind nicht aktuell. Letzte Abfrage ${bestand && bestand.stand ? 'am ' + datum(bestand.stand) : 'noch keine'}. Neue Daten aus Parqet abfragen?
      <div class="btns" style="margin-top:8px"><button class="b" id="pi-abruf2">Jetzt abrufen</button><button class="b sec" id="pi-spaeter">Später</button></div>`);
  } else if (alt != null && alt > 7) h += karte(`Der Trading-Bestand ist ${alt} Tage alt (Stand ${datum(bestand.stand)}). Neuen Bestand im Thread bei Claude anfragen oder die App vom Pi starten.`);
  if (backupOffen()) h += karte(esc(backupText()) + ' <button class="b sec mini" id="backup2">Backup erstellen</button>');
  return h;
}
function cockpit() {
  const T = erg.topf, R = erg.regeln, { k, z } = kz();
  const offen = erg.trading.filter(s => s.offen), einst = offen.reduce((x, s) => x + s.einstand, 0);
  const anteil = T.max ? Math.min(1, T.investiert / T.max) : 0;
  const zt = erg.zuTun, offenZt = zt.filter(z => !z.erledigt);
  const lf = erg.langfrist.filter(s => s.offen), lfWert = lf.reduce((x, s) => x + s.wert, 0), lfEinst = lf.reduce((x, s) => x + s.einstand, 0);
  $('v-cockpit').innerHTML = hinweisKarten() + `
  <div class="card hero">
    <div class="label">Offene Scheine · Wert</div>
    <div class="big">${eur(T.wert)}</div>
    <div class="sub"><span class="${vz(T.wert - einst)}">${pct(einst ? T.wert / einst - 1 : null)}</span> gegen Einstand ${eur(einst)} · ${anz(offen.length, 'Schein', 'Scheine')}</div>
    ${lf.length ? `<div class="sub" style="margin-top:6px">${SPEK}: <b>${eur(lfWert)}</b> <span class="${vz(lfWert - lfEinst)}">${pct(lfEinst ? lfWert / lfEinst - 1 : null)}</span></div>` : ''}
  </div>
  <div class="card">
    <h2>Jetzt zu tun${offenZt.length ? ' (' + offenZt.length + ')' : ''}</h2>
    ${zt.length ? zt.map(z => `<div class="zl${z.erledigt ? ' done' : ''}">${dot(z.ampel, z.text)}<div class="txt"><b>${esc(kurz2(z.name))}</b>${z.isin && z.paket ? ' · ' + esc(z.paket) : ''}<br>${esc(z.text)}</div><input type="checkbox" data-erledigt="${esc(z.schluessel)}" ${z.erledigt ? 'checked' : ''} title="Erledigt"></div>`).join('') : '<p class="muted" style="margin:0">Keine Regel greift gerade.</p>'}
    <p class="muted">Abgehakte Punkte bleiben durchgestrichen, solange das Signal besteht.</p>
  </div>
  <div class="card">
    <h2>Topf ${dot(T.ampel, 'Investiertes Kapital ' + eur(T.investiert) + ' von höchstens ' + eur(T.max) + '. Gelb ab 90 %, rot darüber.')}</h2>
    <div class="bar"><span style="width:${anteil * 100}%;background:var(--${T.ampel === 'rot' ? 'bad' : T.ampel === 'gelb' ? 'warn' : 'accent'})"></span><span style="flex:1;background:var(--grid)"></span></div>
    <div class="tiles">
      <div class="tile"><div class="v">${eur(T.investiert)}</div><div class="l">investiert von ${eur(T.max)}</div></div>
      <div class="tile"><div class="v">${T.frei == null ? '–' : eur(Math.max(0, T.frei))}</div><div class="l">frei für neue Scheine</div></div>
      <div class="tile${T.maxBasiswerte != null && T.basiswerte > T.maxBasiswerte ? ' warn' : ''}"><div class="v">${T.basiswerte} / ${T.maxBasiswerte ?? '–'}</div><div class="l">Basiswerte offen${T.maxBasiswerte != null && T.basiswerte > T.maxBasiswerte ? ' · über der Grenze' : ''}</div></div>
      <button class="tile klickbar" id="real-liste" data-jahr="${erg.heute.slice(0, 4)}"><span class="v ${vz(T.realJahr)}">${eur(T.realJahr)}</span><span class="l">realisiert ${erg.heute.slice(0, 4)} (vor Steuern) ›</span></button>
    </div>
  </div>
  ${lf.length ? `<div class="card"><h2>${SPEK} · ${eur(lfWert)}</h2>
    ${lf.map(s => `<div class="li"><div class="k">${dot(s.ampel, s.ampelInfo)}<div class="n">${esc(kurz2(s.name))}</div><div class="w ${vz(s.veraenderung)}">${pct(s.veraenderung)}</div></div><div class="s">${eur(s.einstand)} → ${eur(s.wert)} · gekauft ab ${datum(s.erstkauf)} · IZF ${pct(s.izf)}</div></div>`).join('')}
    <p class="muted">Ampel: rot unter ${pct(R.lfRot)}, gelb über ${pct(R.lfGelb)} (mögliches Verkaufssignal), grün ab IZF ${pct(R.lfGruenIzf)}, sonst grau. Tippe auf die Ampel für Details.</p></div>` : ''}
  <div class="card"><h2>Bilanz · ${esc(z.text)}</h2>
    ${zeitraumWahl()}
    <dl class="kv"><dt>Geschlossene Trades</dt><dd>${k.trades}</dd><dt>Trefferquote (Anzahl)</dt><dd>${pctU(k.quote)}</dd><dt>Trefferquote (Betrag)</dt><dd>${pctU(k.quoteBetrag)}</dd><dt>Ergebnis geschlossene Trades</dt><dd class="${vz(k.ergebnis)}">${eur(k.ergebnis)}</dd><dt>Realisiert im Zeitraum</dt><dd><button class="lnk ${vz(k.realisiertZeitraum)}" id="real-zeitraum">${eur(k.realisiertZeitraum)} ›</button></dd><dt>IZF geschlossene Trades</dt><dd>${pct(k.izf)}</dd></dl>
    <p class="muted">Ein Trade zählt im Zeitraum seines letzten Verkaufs. „Realisiert im Zeitraum“ enthält auch Teilverkäufe noch offener Scheine.</p>
  </div>`;
}
function verkaufsListe(titel, l) {
  const summe = l.reduce((x, v) => x + v.gewinn, 0);
  return `<h2>${esc(titel)}</h2><p class="muted" style="margin-top:0">${l.length} Verkäufe · Summe <b class="${vz(summe)}">${eurV(summe)}</b> (vor Steuern)</p>
    ${l.slice().reverse().map(v => `<div class="li"><div class="k"><div class="n">${esc(kurz2(v.name))}</div><div class="w ${vz(v.gewinn)}">${eurV(v.gewinn)}</div></div><div class="s" style="margin-left:0">${datum(v.datum)} · ${esc(v.paket || '')} · Erlös ${eur(v.erloes)} · ${pct(v.einstand ? v.gewinn / v.einstand : null)}</div></div>`).join('') || '<p class="muted">Keine Verkäufe.</p>'}`;
}

// ---------- Scheine ----------
let offenDetail = null;
function scheine() {
  if (anzeige.scheineFilter === 'geschlossen') anzeige.scheineFilter = 'verkauft'; // alte Einstellung
  const f = anzeige.scheineFilter, so = anzeige.scheineSort, auf = anzeige.sortAuf !== false, z = zeitraum();
  let l = erg.scheine.filter(scheinPasst(f, z));
  const key = { rest: s => s.restMonate == null ? 1e9 : s.restMonate, paket: s => s.paket.toLowerCase(), veraenderung: s => s.offen ? (s.veraenderung == null ? 9 : s.veraenderung) : s.realisiert / (s.einsatz || 1), wert: s => s.offen ? s.wert : s.realisiert }[so];
  l.sort((a, b) => { const x = key(a), y = key(b); const c = x < y ? -1 : x > y ? 1 : 0; return (auf ? c : -c) || (a.erstkauf < b.erstkauf ? -1 : 1); });
  const seg = (name, opts, wert) => `<div class="seg" style="margin-bottom:8px">${opts.map(([v, t]) => `<button data-anz="${name}" data-wert="${v}" class="${wert === v ? 'on' : ''}">${t}${name === 'scheineSort' && wert === v ? (auf ? ' ↑' : ' ↓') : ''}</button>`).join('')}</div>`;
  const zeile = s => {
    const rest = s.offen && s.restMonate != null ? ' · ' + Math.round(s.restMonate) + ' Mon.' : '';
    const verf = s.verfall ? mj(s.verfall) : s.art === 'langfrist' ? 'Spekulativ' : 'Open End';
    const z = `<div class="li klick" data-detail="${esc(s.isin)}"><div class="k">${sDot(s)}<div class="n" title="${esc(s.name)}">${esc(kurz2(s.name))}</div>
      <div class="w ${vz(s.offen ? s.veraenderung : s.realisiert)}">${s.offen ? pct(s.veraenderung) : eurV(s.realisiert)}</div></div>${s.offen ? sSignal(s) : ''}
      <div class="s">${so === 'paket' ? '' : esc(s.paket) + ' · '}${verf}${rest} · ${s.offen ? eur(s.einstand) + ' → ' + eur(s.wert) + (s.realisiert ? ' · real. ' + eurV(s.realisiert) : '') : 'Einsatz ' + eur(s.einsatz) + ' · ' + pct(s.einsatz ? s.realisiert / s.einsatz : null)}</div></div>`;
    return z + (offenDetail === s.isin ? `<div class="det">${scheinDetail(s, true)}</div>` : '');
  };
  let inhalt;
  if (so === 'paket') {
    const gr = []; l.forEach(s => { let g = gr[gr.length - 1]; if (!g || g.name !== s.paket) gr.push(g = { name: s.paket, l: [] }); g.l.push(s); });
    inhalt = gr.map(g => { const gv = g.l.reduce((x, s) => x + s.realisiert + (s.offen ? s.unrealisiert : 0), 0); return `<div class="gk"><span>${esc(g.name)} <small class="muted">${g.l.length}</small></span><span class="${vz(gv)}">${eurV(gv)}</span></div>` + g.l.map(zeile).join(''); }).join('');
  } else inhalt = l.map(zeile).join('');
  $('v-scheine').innerHTML = `<div class="card">
    ${seg('scheineFilter', [['offen', 'Offene'], ['verkauft', 'Verkaufte'], ['alle', 'Alle']], f)}
    ${f !== 'offen' ? zeitraumWahl() : ''}
    ${seg('scheineSort', [['rest', 'Restlaufzeit'], ['paket', 'Paket'], ['veraenderung', 'Veränderung'], ['wert', 'Wert']], so)}
    ${inhalt}
    <p class="muted">${anz(l.length, 'Schein', 'Scheine')}${f !== 'offen' ? ' · ' + esc(z.text) : ''}. Offen: noch investiertes Kapital → Wert und Veränderung; verkauft: Ergebnis vor Steuern. „Verkaufte“ zählt vollständig verkaufte Scheine nach dem Datum des letzten Verkaufs, „Alle“ zeigt die offenen plus die im Zeitraum verkauften. Ein grauer Punkt heißt: kein Handlungsbedarf; tippe auf den Punkt für die Regel. Bei „Paket“ steht rechts die G/V des Pakets (realisiert plus offen). Nochmals tippen dreht die Sortierung um.</p></div>`;
}
function stammEditor(s) {
  const e = (daten.scheine[s.isin]) || {};
  const arten = Object.keys(ART).map(a => `<option value="${a}" ${s.art === a ? 'selected' : ''}>${ART[a]}</option>`).join('');
  return `<div class="stamm">
    <label>Basiswert<input data-stamm="${esc(s.isin)}" data-feld="basiswert" value="${esc(e.basiswert || (s.basiswert === 'Unbekannt' ? '' : s.basiswert))}" placeholder="z. B. SAP"></label>
    <label>Verfall<input type="date" data-stamm="${esc(s.isin)}" data-feld="verfall" value="${esc(s.verfall || '')}"></label>
    <label>Art<select data-stamm="${esc(s.isin)}" data-feld="art">${arten}</select></label>
    <label>Paket (leer = Basiswert)<input data-stamm="${esc(s.isin)}" data-feld="paket" value="${esc(e.paket || '')}" placeholder="${esc(s.paket)}"></label>
    <label><input type="checkbox" data-spielgeld="${esc(s.isin)}" ${e.spielgeld ? 'checked' : ''}> Spielgeld-Trade</label>
  </div>${Object.keys(e).length ? `<button class="b sec mini" data-stamm-reset="${esc(s.isin)}">Erkannte Werte wiederherstellen</button>` : ''}`;
}
function scheinKennzahlen(s) {
  return `<dl class="kv sm">${s.offen ? `<dt>Investiert (offen)</dt><dd>${eur(s.einstand)}</dd><dt>Wert</dt><dd>${eur(s.wert)}</dd><dt>G/V offen</dt><dd class="${vz(s.unrealisiert)}">${eurV(s.unrealisiert)} (${pct(s.veraenderung)})</dd>` : ''}
    <dt>Einsatz gesamt</dt><dd>${eur(s.einsatz)}</dd><dt>Realisiert</dt><dd class="${vz(s.realisiert)}">${eurV(s.realisiert)}</dd>
    <dt>Erstkauf</dt><dd>${datum(s.erstkauf)}</dd>${s.laufzeitKauf != null ? `<dt>Laufzeit beim Kauf</dt><dd>${Math.round(s.laufzeitKauf)} Monate</dd>` : ''}<dt>IZF</dt><dd>${pct(s.izf)}</dd></dl>`;
}
function scheinDetail(s, bearbeiten) {
  const notiz = (daten.notizen.schein || {})[s.isin] || '';
  return `<div><b>${esc(s.name)}</b><br>${esc(s.isin)} · ${ART[s.art] || esc(s.art)}${s.emittent ? ' · ' + esc(s.emittent) : ''}${s.basispreis != null ? ' · Basispreis ' + s.basispreis.toLocaleString('de-DE') : ''}${istIsin(s.isin) ? ` · <a href="${esc(onvista(s.isin))}" target="_blank" rel="noopener noreferrer">bei onvista ↗</a>` : ''}</div>
    <div style="margin:6px 0">${s.signale.length ? s.signale.map(g => dot(g.ampel, g.text) + ' ' + esc(g.text)).join('<br>') : (s.offen ? 'Keine Regel greift.' : 'Geschlossen.')}</div>
    ${scheinKennzahlen(s)}
    ${s.verkaeufe.length ? '<div style="margin-top:6px">Verkäufe: ' + s.verkaeufe.map(v => datum(v.datum) + ' <span class="' + vz(v.gewinn) + '">' + eurV(v.gewinn) + '</span>').join(', ') + '</div>' : ''}
    ${bearbeiten ? `<label class="f" style="margin:8px 0 4px"><span>Notiz</span><input data-notiz="${esc(s.isin)}" value="${esc(notiz)}"></label>${s.art !== 'langfrist' ? stammEditor(s) : ''}` : (notiz ? '<p class="muted">Notiz: ' + esc(notiz) + '</p>' : '') + `<div class="btns" style="margin-top:10px"><button class="b sec mini" data-zu-schein="${esc(s.isin)}">In „Scheine“ öffnen</button></div>`}`;
}

// ---------- Pakete ----------
let paketDetail = null;
// Filter Offene / Verkaufte / Alle, gleich in Scheine und Pakete; Verkaufte nach Datum des letzten Verkaufs im Zeitraum
function scheinPasst(f, z) {
  const im = d => d && (!z.von || d >= z.von) && (!z.bis || d <= z.bis);
  return s => f === 'offen' ? s.offen : f === 'verkauft' ? !s.offen && im(s.letzterVerkauf) : s.offen || im(s.letzterVerkauf);
}
function paketFilter() {
  let f = anzeige.paketeFilter; if (f === 'ohne') f = anzeige.paketeFilter = 'verkauft';
  const z = zeitraum();
  return { f, z, passt: scheinPasst(f, z) };
}
function pakete() {
  const R = erg.regeln, { f, z, passt } = paketFilter();
  const l = erg.pakete.map(p => { const sc = p.scheine.filter(passt); return { p, sc, gv: sc.reduce((x, s) => x + s.realisiert + (s.offen ? s.unrealisiert : 0), 0), real: sc.reduce((x, s) => x + s.realisiert, 0), offen: sc.reduce((x, s) => x + (s.offen ? s.unrealisiert : 0), 0) }; }).filter(x => x.sc.length);
  const ps = anzeige.paketeSort || 'gv', auf = !!anzeige.paketeAuf;
  const key = { gv: e => e.gv, gesamt: e => e.p.gesamt, gebunden: e => e.p.gebunden, name: e => e.p.name.toLowerCase() }[ps] || (e => e.gv);
  l.sort((a, b) => { const x = key(a), y = key(b); const c = x < y ? -1 : x > y ? 1 : 0; return (auf ? c : -c) || (a.p.name < b.p.name ? -1 : 1); });
  const sum = fn => l.reduce((x, e) => x + fn(e), 0);
  const titel = { offen: 'Offene Scheine', verkauft: 'Verkaufte Scheine · ' + z.text, alle: 'Alle Scheine · offen und verkauft ' + z.text }[f];
  $('v-pakete').innerHTML = `<div class="card">
    <div class="seg" style="margin-bottom:10px">${[['offen', 'Offene'], ['verkauft', 'Verkaufte'], ['alle', 'Alle']].map(([v, t]) => `<button data-anz="paketeFilter" data-wert="${v}" class="${f === v ? 'on' : ''}">${t}</button>`).join('')}</div>
    ${f !== 'offen' ? zeitraumWahl() : ''}
    <div class="seg" style="margin-bottom:10px">${[['gv', 'G/V'], ['gesamt', 'Gesamt'], ['gebunden', 'Gebunden'], ['name', 'Name']].map(([v, t]) => `<button data-anz="paketeSort" data-wert="${v}" class="${ps === v ? 'on' : ''}">${t}${ps === v ? (auf ? ' ↑' : ' ↓') : ''}</button>`).join('')}</div>
    <h2>${esc(titel)}: ${sum(e => e.sc.length)} in ${anz(l.length, 'Paket', 'Paketen')}</h2>
    <div class="tiles" style="margin-bottom:8px">
      <div class="tile"><div class="v ${vz(sum(e => e.gv))}">${eurV(sum(e => e.gv))}</div><div class="l">G/V dieser Scheine</div></div>
      <div class="tile"><div class="v ${vz(sum(e => e.real))}">${eurV(sum(e => e.real))}</div><div class="l">davon realisiert</div></div>
      ${f !== 'verkauft' ? `<div class="tile"><div class="v ${vz(sum(e => e.offen))}">${eurV(sum(e => e.offen))}</div><div class="l">davon offen (unrealisiert)</div></div>
      <div class="tile"><div class="v">${eur(sum(e => e.p.gebunden))}</div><div class="l">gebunden</div></div>` : ''}
    </div>
    ${l.map(({ p, sc, gv, real, offen }) => `<div class="li klick" data-paket="${esc(p.name)}"><div class="k">${dot(p.ampel === 'gruen' ? 'grau' : p.ampel, p.offen ? 'Gebunden ' + eur(p.gebunden) + (p.grenze == null ? '.' : ', Obergrenze ' + eur(p.grenze) + (p.ausnahme ? ' (Ausnahme).' : '.')) : '')}<div class="n">${esc(p.name)} <span class="tag${p.offen ? ' ok' : ''}">${p.offen ? 'aktiv' : 'geschlossen'}</span></div><div class="w ${vz(gv)}">${eurV(gv)}</div></div>
      <div class="s">G/V: realisiert <span class="${vz(real)}">${eurV(real)}</span>${f !== 'verkauft' ? ` · unrealisiert <span class="${vz(offen)}">${eurV(offen)}</span>` : ''}</div>
      <div class="s">${p.offen ? 'gebunden ' + eur(p.gebunden) + ' · ' : ''}Paket gesamt <span class="${vz(p.gesamt)}">${eurV(p.gesamt)}</span></div></div>`
      + (paketDetail === p.name ? `<div class="det">${paketInfo(p, sc)}</div>` : '')).join('') || '<p class="muted">Keine Scheine für diesen Filter.</p>'}
    <p class="muted">Sortierung: „G/V“ = G/V der gezeigten Scheine, „Gesamt“ = G/V des ganzen Pakets, gebundenes Kapital oder Name; nochmals tippen dreht die Richtung um. Der Filter wirkt auf die Scheine in den Paketen: „Verkaufte“ zählt vollständig verkaufte Scheine nach dem Datum des letzten Verkaufs, „Alle“ zeigt die offenen plus die im Zeitraum verkauften. Rechts steht die G/V der gezeigten Scheine, darunter aufgeteilt in realisiert (Verkäufe und Teilverkäufe, vor Steuern) und unrealisiert (Wert minus Einstand der offenen Stücke); „Paket gesamt“ gilt für alle Scheine des Pakets. Tippe auf ein Paket für Anzahl, Höchststand, Aufteilung, These und Scheine. Gebunden = Einstand der offenen Scheine (FIFO, inkl. Kaufgebühren), max. = höchster gleichzeitig gebundener Einstand, Obergrenze je Paket ${eur(R.maxJePaket)}.</p></div>`;
}
function paketInfo(p, sc) {
  const i = daten.pakete[p.name] || {};
  return `<p class="muted" style="margin:0 0 8px">${sc.length}${sc.length < p.scheine.length ? ' von ' + p.scheine.length : ''} ${p.scheine.length === 1 ? 'Schein' : 'Scheine'}${p.offen ? ' · ' + p.offen + ' offen' : ''} · max. gebunden ${eur(p.maxGebunden)} · Paket gesamt ${eurV(p.gesamt)}: realisiert ${eurV(p.realisiert)}${p.offen ? ', unrealisiert ' + eurV(p.unrealisiert) : ''} · ${pct(p.renditeMax)} auf max.</p>
    <label class="f"><span>These</span><input data-paket-feld="these" data-paket-name="${esc(p.name)}" value="${esc(i.these || '')}" placeholder="Warum dieser Basiswert?"></label>
    <label class="f"><span>Obergrenze als Ausnahme (€, leer = ${esc(eur(erg.regeln.maxJePaket))})</span><input data-paket-zahl="grenze" data-paket-name="${esc(p.name)}" inputmode="decimal" value="${esc(i.grenze != null ? String(i.grenze).replace('.', ',') : '')}" placeholder="Betrag in €"></label>
    ${sc.slice().sort((a, b) => (b.offen - a.offen) || ((b.letzterVerkauf || '') < (a.letzterVerkauf || '') ? -1 : 1)).map(s => `<button class="pz" data-popup="${esc(s.isin)}">${sDot(s)}<span class="n">${esc(kurz(s.name))}</span>${s.offen ? `<span class="${vz(s.unrealisiert)}">${eurV(s.unrealisiert)} · ${pct(s.veraenderung)}</span>` : `<span class="muted">${datum(s.letzterVerkauf)}</span> <span class="${vz(s.realisiert)}">${eurV(s.realisiert)}</span>`}</button>`).join('')}
    ${sc.length < p.scheine.length ? `<p class="muted">${p.scheine.length - sc.length} weitere Scheine durch den Filter ausgeblendet.</p>` : ''}`;
}
// ---------- Auswertung ----------
function chartBreite() { return Math.max(340, Math.min(720, (document.querySelector('main') || document.body).clientWidth - 56)); }
let chartInfo = null;
function linie(pkt, h) {
  if (pkt.length < 2) return '<p class="muted">Zu wenige Verkäufe im Zeitraum für eine Kurve.</p>';
  const W = chartBreite(), H = h || 220, L = 50, Rr = 10, T = 12, B = 26;
  const t = s => Date.parse(s), t0 = t(pkt[0].datum), t1 = t(pkt[pkt.length - 1].datum);
  const ys = pkt.map(p => p.wert), lo = Math.min(0, ...ys), hi = Math.max(0, ...ys);
  const x = d => L + (W - L - Rr) * (t(d) - t0) / Math.max(1, t1 - t0), y = v => T + (H - T - B) * (1 - (v - lo) / Math.max(1, hi - lo));
  const sp = Math.max(1, hi - lo), e10 = Math.pow(10, Math.floor(Math.log10(sp / 2))), schritt = e10 * (sp / e10 > 8 ? 5 : 2);
  let g = '';
  for (let v = Math.ceil(lo / schritt) * schritt; v <= hi; v += schritt) g += `<line x1="${L}" x2="${W - Rr}" y1="${y(v)}" y2="${y(v)}" stroke="var(--grid)"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="var(--ink2)">${(v / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 })} T€</text>`;
  const j0 = +pkt[0].datum.slice(0, 4), j1 = +pkt[pkt.length - 1].datum.slice(0, 4);
  if (j1 > j0) for (let j = j0 + 1; j <= j1; j++) { const xx = x(j + '-01-01'); g += `<line x1="${xx}" x2="${xx}" y1="${T}" y2="${H - B}" stroke="var(--grid)"/><text x="${xx}" y="${H - 8}" text-anchor="middle" font-size="11" fill="var(--ink2)">${j}</text>`; }
  else g += `<text x="${L}" y="${H - 8}" font-size="11" fill="var(--ink2)">${datum(pkt[0].datum)}</text><text x="${W - Rr}" y="${H - 8}" text-anchor="end" font-size="11" fill="var(--ink2)">${datum(pkt[pkt.length - 1].datum)}</text>`;
  let d = ''; pkt.forEach((p, i) => { d += (i ? 'L' : 'M') + x(p.datum).toFixed(1) + ' ' + y(p.wert).toFixed(1); });
  const last = pkt[pkt.length - 1];
  chartInfo = { pkt, W, H, xs: pkt.map(p => x(p.datum)), ys: pkt.map(p => y(p.wert)) };
  return `<svg id="verlauf" viewBox="0 0 ${W} ${H}" role="img" aria-label="Kumulierter realisierter Gewinn; tippen zeigt den Wert am Datum">${g}<line x1="${L}" x2="${W - Rr}" y1="${y(0)}" y2="${y(0)}" stroke="var(--ink2)" stroke-width=".8"/><path d="${d}" fill="none" stroke="var(--accent)" stroke-width="2"/><circle cx="${x(last.datum)}" cy="${y(last.wert)}" r="3.5" fill="var(--accent)"/><line id="mk-l" y1="${T}" y2="${H - B}" stroke="var(--ink2)" stroke-dasharray="3 3" visibility="hidden"/><circle id="mk-p" r="5" fill="var(--card)" stroke="var(--accent)" stroke-width="2" visibility="hidden"/></svg><div class="tip" id="chart-tip"></div>`;
}
function chartKlick(svg, ev) {
  if (!chartInfo) return;
  const r = svg.getBoundingClientRect(), sx = (ev.clientX - r.left) * chartInfo.W / r.width;
  let i = 0; chartInfo.xs.forEach((x, j) => { if (Math.abs(x - sx) < Math.abs(chartInfo.xs[i] - sx)) i = j; });
  // Mehrere Verkäufe am selben Tag: den letzten Wert des Tages zeigen
  while (i + 1 < chartInfo.pkt.length && chartInfo.pkt[i + 1].datum === chartInfo.pkt[i].datum) i++;
  const p = chartInfo.pkt[i], x = chartInfo.xs[i], y = chartInfo.ys[i];
  const l = $('mk-l'), c = $('mk-p'), tip = $('chart-tip');
  l.setAttribute('x1', x); l.setAttribute('x2', x); l.setAttribute('visibility', 'visible');
  c.setAttribute('cx', x); c.setAttribute('cy', y); c.setAttribute('visibility', 'visible');
  const tagGewinn = chartInfo.pkt.filter(q => q.datum === p.datum), vorher = chartInfo.pkt.indexOf(tagGewinn[0]) > 0 ? chartInfo.pkt[chartInfo.pkt.indexOf(tagGewinn[0]) - 1].wert : 0;
  tip.innerHTML = `<b>${datum(p.datum)}</b><br>kumuliert ${eur(p.wert)}<br>an diesem Tag <span class="${vz(p.wert - vorher)}">${eurV(p.wert - vorher)}</span>`;
  tip.style.display = 'block';
  const px = x * r.width / chartInfo.W, py = y * r.height / chartInfo.H;
  tip.style.left = Math.max(0, Math.min(r.width - tip.offsetWidth, px - tip.offsetWidth / 2)) + 'px';
  tip.style.top = Math.max(0, py - tip.offsetHeight - 12) + 'px';
}
function saeulen(gr) {
  if (!gr.length) return '';
  const W = chartBreite(), H = 170, L = 34, T = 14, B = 26, bw = (W - L - 10) / gr.length;
  const y = v => T + (H - T - B) * (1 - v);
  let g = [0, 0.25, 0.5, 0.75, 1].map(v => `<line x1="${L}" x2="${W - 10}" y1="${y(v)}" y2="${y(v)}" stroke="var(--grid)"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="var(--ink2)">${v * 100}</text>`).join('');
  gr.forEach((q, i) => { const x0 = L + i * bw + bw * 0.2, w = bw * 0.6; g += `<rect x="${x0}" y="${y(q.quote)}" width="${w}" height="${y(0) - y(q.quote)}" rx="3" fill="${q.ergebnis >= 0 ? 'var(--accent)' : 'var(--bad)'}"/><text x="${x0 + w / 2}" y="${y(q.quote) - 4}" text-anchor="middle" font-size="11" fill="var(--ink)">${Math.round(q.quote * 100)} %</text><text x="${x0 + w / 2}" y="${H - 8}" text-anchor="middle" font-size="11" fill="var(--ink2)">${esc(q.name)}</text>`; });
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Trefferquote je Kaufjahr">${g}</svg>`;
}
function gruppenTabelle(titel, l, ersteSpalte) {
  return `<h2 style="margin-top:16px">${titel}</h2><div class="scroll"><table><tr><th class="l">${ersteSpalte || ''}</th><th>Trades</th><th>Ergebnis</th><th>Treffer</th></tr>${l.map(g => `<tr><td class="l">${esc(g.name)}</td><td>${g.trades}</td><td class="${vz(g.ergebnis)}">${eur(g.ergebnis)}</td><td>${pctU(g.quote)}</td></tr>`).join('')}</table></div>`;
}
function auswertung() {
  const { k, z } = kz();
  $('v-auswertung').innerHTML = `<div class="card"><h2>Zeitraum · ${esc(z.text)}</h2>${zeitraumWahl()}</div>
  <div class="card"><h2>Geschlossene Trades (vor Steuern)</h2>
    <div class="tiles">
      <div class="tile"><div class="v">${k.trades}</div><div class="l">Trades geschlossen</div></div>
      <div class="tile"><div class="v">${pctU(k.quote)}</div><div class="l">Trefferquote nach Anzahl (${k.gewinner} / ${k.verlierer})</div></div>
      <div class="tile"><div class="v">${pctU(k.quoteBetrag)}</div><div class="l">Trefferquote nach Betrag (Gewinne ÷ Gewinne + Verluste)</div></div>
      <div class="tile"><div class="v ${vz(k.ergebnis)}">${eur(k.ergebnis)}</div><div class="l">auf ${eur(k.einsatz)} Einsatz</div></div>
      <div class="tile"><div class="v">${pct(k.izf)}</div><div class="l">IZF p.a. (grob)</div></div>
      <div class="tile"><div class="v pos">${eur(k.avgGewinner)}</div><div class="l">Ø Gewinner (${pct(k.avgGewinnerPct)})</div></div>
      <div class="tile"><div class="v neg">${eur(k.avgVerlierer)}</div><div class="l">Ø Verlierer (${pct(k.avgVerliererPct)})</div></div>
      <div class="tile"><div class="v">${k.ab100} / ${k.bis80}</div><div class="l">Trades ≥ +100 % / ≤ −80 %</div></div>
      <div class="tile"><div class="v">${k.medianHaltetage == null ? '–' : Math.round(k.medianHaltetage)} Tage</div><div class="l">Median Haltedauer</div></div>
    </div></div>
  <div class="card"><h2>Realisierter Gewinn, kumuliert</h2><div class="chart">${linie(k.verlauf)}</div><p class="muted">Summe aller Verkäufe im Zeitraum vor Steuern, je Verkaufstag: ${eur(k.realisiertZeitraum)}. Tippe in die Kurve, um den Wert an einem Datum zu sehen.</p></div>
  ${k.nachKaufjahr.length ? `<div class="card"><h2>Trefferquote je Kaufjahr</h2><div class="chart">${saeulen(k.nachKaufjahr)}</div><p class="muted">Blau: Jahr mit Gewinn, rot: Jahr mit Verlust.</p>
    ${gruppenTabelle('Je Kaufjahr', k.nachKaufjahr, 'Jahr')}</div>` : ''}
  <div class="card">${gruppenTabelle('Calls nach Laufzeit beim Kauf', k.nachLaufzeit, 'Restlaufzeit')}${gruppenTabelle('Haltedauer', k.nachHaltedauer)}${gruppenTabelle('Ausstieg', k.nachAusstieg)}${gruppenTabelle('Verkauf vor Verfall', k.vorVerfall)}${gruppenTabelle('Art', k.nachArt)}
    <p class="muted">Ein Trade ist ein vollständig verkaufter Schein und zählt im Zeitraum seines letzten Verkaufs. „Verkauf vor Verfall“ zählt nur Scheine mit bekanntem Verfall.</p></div>`;
}

// ---------- Backup ----------
const backupOffen = () => !!(daten && modus === 'pi' && (!daten.backup || (daten.gespeichert && daten.gespeichert > daten.backup)));
const backupText = () => daten && daten.backup ? 'Seit dem letzten Backup (' + datum(daten.backup.slice(0, 10)) + ') hat sich die Daten-Datei geändert.' : 'Noch kein Backup der Daten-Datei. Lege eines in iCloud ab.';
function backupHinweis() { const h = $('backup-hinweis'); if (h) { h.hidden = !backupOffen(); h.textContent = backupText(); } }
// Daten-Datei mit Datum im Namen (Teilen-Menü auf iPhone/iPad, sonst Download)
function backupErstellen() {
  if (!daten) return;
  const ts = new Date().toISOString();
  daten.backup = ts;
  const inhalt = datenInhalt(ts);
  Datei.ausgeben(new Blob([JSON.stringify(inhalt, null, 1)], { type: 'application/json' }), 'Trading-Daten_' + heute() + '.json')
    .then(() => { toast('Backup erstellt'); if (autoSpeichern()) speichernJetzt(false, inhalt); else { ungespeichert = true; hinweis(); } alles(); })
    .catch(e => { if (e && e.name !== 'AbortError') toast('Backup fehlgeschlagen'); });
}
// Letzten Abruf als Excel im Aufbau von Trading_Bestand.xlsx (die App kann sie wieder einlesen)
function bestandAlsExcel() {
  if (!bestand) return;
  const wb = XLSX.utils.book_new();
  const a = [['Datum', 'Typ', 'ISIN', 'Name', 'Stück', 'Kurs', 'Betrag', 'Gebühr', 'Steuer', 'Gewinn Parqet (netto)', 'ID']].concat(bestand.aktivitaeten.map(x => [x.datum, x.typ, x.isin, x.name, x.stueck, x.kurs, x.betrag, x.gebuehr, x.steuer, x.gewinnParqet, x.id]));
  const p = [['ISIN', 'Name', 'Stück', 'Kurs', 'Wert', 'Einstand Parqet', 'Kursdatum']].concat(bestand.positionen.map(x => [x.isin, x.name, x.stueck, x.kurs, x.wert, x.einstandParqet, x.kursdatum]));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(a), 'Aktivitäten');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(p), 'Positionen');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Stand', bestand.stand], ['Quelle', meta.quelle || ''], ['Depot', 'Trade Republic neu']]), 'Info');
  ausgabe(new Blob([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'Trading_Bestand_' + (bestand.stand || heute()) + '.xlsx');
}

// ---------- Einstellungen ----------
function einstellungen() {
  const R = erg ? erg.regeln : Kern.regeln(daten || {}, +heute().slice(0, 4)), eigen = (daten && daten.regeln) || {};
  const prozent = k => Kern.REGELN[k].einheit === '%';
  const regelZeilen = Object.keys(Kern.REGELN).map(k => {
    const d = Kern.REGELN[k], std = d.wert == null ? null : prozent(k) ? Math.round(d.wert * 1000) / 10 : d.wert, ist = eigen[k] != null ? (prozent(k) ? Math.round(eigen[k] * 1000) / 10 : eigen[k]) : '';
    return `<div class="regel${eigen[k] != null ? ' eigen' : ''}"><div><span>${esc(d.text)}</span><small>${std == null ? 'kein Standard, eigener Wert nötig' : `Standard ${String(std).replace('.', ',')} ${d.einheit}`}${R[k] !== (eigen[k] != null ? eigen[k] : d.wert) ? ' · gilt dieses Jahr: ' + String(prozent(k) ? Math.round(R[k] * 1000) / 10 : R[k]).replace('.', ',') + ' (Stand)' : ''}</small></div><input data-regel="${k}" inputmode="decimal" value="${esc(String(ist).replace('.', ','))}" placeholder="${esc(String(std).replace('.', ','))}"></div>`;
  }).join('');
  const st = ((daten && daten.staende) || []).slice().sort((a, b) => a.ab - b.ab);
  const fehltAlle = erg ? erg.scheine.filter(s => s.art !== 'langfrist' && s.fehlt.length).sort((a, b) => (b.offen - a.offen)) : [];
  const quittiert = fehltAlle.filter(s => (daten.scheine[s.isin] || {}).quittiert), fehlt = fehltAlle.filter(s => !(daten.scheine[s.isin] || {}).quittiert);
  const g = daten ? daten.einstellungen : {};
  const pq = (Pi.status && Pi.status.parqet) || {};
  $('v-einst').innerHTML = `
  ${modus === 'pi' ? `<div class="card"><h2>Raspberry Pi und Parqet</h2>
    <dl class="kv"><dt>Parqet</dt><dd>${pq.angemeldet ? 'verbunden (nur Lesezugriff)' : '<a href="/pi/">nicht verbunden, hier anmelden</a>'}</dd>
      <dt>Letzter Abruf</dt><dd>${bestand && meta.quelle === 'Pi' ? datum(bestand.stand) : '–'}</dd></dl>
    <div class="btns" style="margin-top:12px"><button class="b" id="pi-abruf" ${abrufLaeuft || !daten ? 'disabled' : ''}>${abrufLaeuft ? 'Abruf läuft …' : 'Jetzt aus Parqet abrufen'}</button><button class="b sec" id="pi-voll" ${abrufLaeuft || !daten ? 'disabled' : ''}>Vollabruf</button><button class="b sec" id="pi-export" ${bestand ? '' : 'disabled'}>Letzten Abruf als Excel</button></div>
    <p class="muted">Parqet wird nur abgefragt, wenn du es hier oder beim Start bestätigst. Der Zugang liegt nur auf dem Pi (<a href="/pi/">Pi-Seite</a>). Die Excel hat den Aufbau von Trading_Bestand.xlsx und lässt sich auch ohne Pi wieder öffnen.</p></div>` : ''}
  <div class="card"><h2>Dateien</h2>
    <dl class="kv"><dt>Daten-Datei</dt><dd>${daten ? (modus === 'pi' ? 'auf dem Pi' : esc(meta.datenName || 'neu') + (Datei.verbunden() ? ' (verbunden)' : '')) : 'fehlt'}</dd>
      <dt>Trading-Bestand</dt><dd>${bestand ? esc(meta.quelle === 'Pi' ? 'Parqet-Abruf über den Pi' : meta.xlsxName || 'Excel') : 'fehlt'}</dd><dt>Stand des Bestands</dt><dd>${bestand ? datum(bestand.stand) : '–'}</dd>
      ${daten && daten.gespeichert ? `<dt>Zuletzt gespeichert</dt><dd>${datum(daten.gespeichert.slice(0, 10))}</dd>` : ''}${daten && daten.backup ? `<dt>Letztes Backup</dt><dd>${datum(daten.backup.slice(0, 10))}</dd>` : ''}</dl>
    <div class="btns" style="margin-top:12px"><button class="b" data-load="daten">${modus === 'pi' ? 'Daten-Datei auf den Pi übertragen' : 'Daten-Datei öffnen'}</button><button class="b" data-load="excel">${modus === 'pi' ? 'Excel auf den Pi übertragen' : 'Trading-Bestand öffnen'}</button>${modus === 'pi' ? '' : '<button class="b sec" id="speichern">Daten speichern</button>'}<button class="b sec" id="backup" ${daten ? '' : 'disabled'}>Backup erstellen</button></div>
    <p class="hinweis" id="backup-hinweis" hidden></p>
    <p class="muted">${modus === 'pi'
      ? 'Die Daten-Datei liegt auf dem Pi; die App speichert jede Änderung sofort dorthin und prüft vorher, ob ein anderes Gerät inzwischen gespeichert hat. „Backup erstellen“ legt eine Kopie mit Datum im Namen ab (iPhone/iPad: Teilen-Menü, „In Dateien sichern“). Hat Claude Trading_Bestand.xlsx aktualisiert, überträgst du sie mit „Excel auf den Pi übertragen“ einmal auf den Pi (mit Prüfung und Rückfrage); danach laden alle Geräte sie automatisch. Es gilt immer der neuere Stand von Excel und Parqet-Abruf.'
      : 'Regeln, Stammdaten, Thesen und Häkchen stehen in der Daten-Datei. In Chrome und Edge speichert die App Änderungen automatisch zurück und prüft vorher, ob die Datei inzwischen woanders geändert wurde. Auf iPhone und iPad öffnet „Daten speichern“ das Teilen-Menü: „In Dateien sichern“ wählen und die alte Datei in iCloud ersetzen. Den Trading-Bestand schreibt ohne Pi nur Claude, auf deine Nachfrage im Thread; die App liest ihn nur.'}</p>
  </div>
  ${erg ? `<div class="card"><h2>Export</h2><div class="btns"><button class="b" id="ex-xlsx">Excel (xlsx)</button><button class="b sec" data-csv="Offene Scheine">CSV Offene Scheine</button><button class="b sec" data-csv="Pakete">CSV Pakete</button><button class="b sec" data-csv="Verkäufe">CSV Verkäufe</button></div>
    <p class="muted">Excel mit den Blättern Offene Scheine, Pakete, Verkäufe, Kennzahlen und Regeln. CSV mit Semikolon und Dezimalkomma für deutsches Excel. Die App liest Exporte nicht wieder ein.</p></div>` : ''}
  ${daten ? `<div class="card"><h2>Regeln</h2>
    <p class="muted" style="margin-top:0">Leeres Feld = Standardwert. Grenzen in Euro und Anzahl haben keinen Standard und stehen nur in deiner Daten-Datei. Prozentwerte in %, z. B. −80.</p>${regelZeilen}
    <div class="btns" style="margin-top:12px"><button class="b sec" id="regeln-reset">Standardwerte wiederherstellen</button></div></div>
  <div class="card"><h2>Stände ab Jahr</h2>
    <p class="muted" style="margin-top:0">Ein Stand ändert eine Regel ab einem Jahr, z. B. eine höhere Paketgrenze ab einem späteren Jahr. Frühere Jahre behalten ihre Werte.</p>
    ${st.length ? `<table><tr><th class="l">Ab</th><th class="l">Regel</th><th>Wert</th><th></th></tr>${st.flatMap(s => Object.keys(s.werte).map(k => `<tr><td class="l">${esc(s.ab)}</td><td class="l">${esc((Kern.REGELN[k] || {}).text || k)}</td><td>${esc(String(prozent(k) ? Math.round(s.werte[k] * 1000) / 10 + ' %' : s.werte[k]).replace('.', ','))}</td><td><button class="b sec" data-stand-weg="${esc(s.ab + '|' + k)}" style="padding:3px 8px">×</button></td></tr>`)).join('')}</table>` : ''}
    <div class="row2" style="margin-top:10px"><label class="f"><span>Ab Jahr</span><input id="st-ab" inputmode="numeric" placeholder="${+heute().slice(0, 4) + 1}"></label><label class="f"><span>Wert</span><input id="st-wert" inputmode="decimal"></label></div>
    <label class="f"><span>Regel</span><select id="st-regel">${Object.keys(Kern.REGELN).map(k => `<option value="${k}">${esc(Kern.REGELN[k].text)}</option>`).join('')}</select></label>
    <button class="b sec" id="st-neu">Stand hinzufügen</button></div>
  <div class="card"><h2>${SPEK}</h2>
    <label class="f"><span>ISINs, durch Komma getrennt</span><input id="lf-isins" value="${esc((g.langfrist || []).join(', '))}"><small>Für diese Positionen gilt die Ampel für spekulative Aktien und ETFs statt der Schein-Regeln.</small></label></div>
  ${fehltAlle.length ? `<div class="card"><h2>Stammdaten nachtragen (${fehlt.length})</h2><p class="muted" style="margin-top:0">Diese Scheine konnte die App nicht vollständig aus dem Namen lesen. Lässt sich etwas nicht mehr ermitteln, tippe auf „Quittieren“: Der Schein verschwindet aus dieser Liste und zählt weiter wie bisher.</p>
    ${fehlt.map(s => `<div style="padding:8px 0;border-bottom:1px solid var(--grid)"><b>${esc(kurz(s.name))}</b> <span class="muted">${esc(s.isin)} · ${s.offen ? 'offen' : 'geschlossen'} · fehlt: ${s.fehlt.join(', ')}</span>${stammEditor(s)}<button class="b sec mini" data-quittieren="${esc(s.isin)}" style="margin:6px 0 0">Quittieren</button></div>`).join('') || '<p class="muted">Alles erledigt.</p>'}
    ${quittiert.length ? `<p class="muted">${quittiert.length} quittiert. <button class="b sec mini" id="quittiert-zeigen">Wieder anzeigen</button></p>` : ''}</div>` : ''}` : ''}
  <div class="card"><h2>Dateiverbindung vergessen</h2>
    <p class="muted" style="margin-top:0">Chrome und Edge merken sich nur, welche Dateien du zuletzt verwendet hast (nicht ihren Inhalt). Hier löschst du diesen Verweis und die Anzeige-Einstellungen. Deine Dateien in iCloud und auf dem Pi bleiben unberührt.</p>
    <button class="b sec" id="vergessen">Verbindung vergessen</button></div>`;
  backupHinweis();
}

// ---------- Info ----------
function info() {
  const R = erg ? erg.regeln : Kern.regeln(daten || {}, +heute().slice(0, 4));
  $('v-info').innerHTML = `<div class="card info"><h2>Über die Trading-App</h2>
    <p>Die App zeigt, welche deiner Regeln für Optionsscheine gerade greift. Sie rechnet nur nach, gibt keine Orders und ist keine Anlageberatung.</p>
    <h3>Datenfluss</h3><ul>
      <li><b>Parqet</b> (Depot Trade Republic neu) ist die einzige Quelle für Käufe, Verkäufe und aktuelle Werte.</li>
      <li><b>Mit dem Pi</b> lädt die App beim Start die Daten-Datei und den letzten Parqet-Abruf automatisch. Parqet fragt sie nur ab, wenn du es bestätigst.</li>
      <li><b>Ohne Pi</b> liest die App Trading_Bestand.xlsx (schreibt Claude auf Nachfrage im Thread, oder „Letzten Abruf als Excel“ aus der Pi-Version).</li>
      <li><b>Trading-Daten.json</b> hält Regeln, Stände, Stammdaten, Thesen, Notizen und Häkchen. Nur die App schreibt sie. Beim Bestand gilt immer der neuere Stand; die Kopfzeile zeigt Stand und Quelle.</li>
      <li>Im Browser bleiben nur der Verweis auf die Dateien und Anzeige-Einstellungen, keine Inhalte.</li></ul>
    <h3>Regeln (aktuell)</h3><ul>
      <li>Kauf nur als Call mit mindestens ${R.minLaufzeitKauf} Monaten Restlaufzeit, Delta etwa ${String(R.zielDelta).replace('.', ',')}, mindestens ${eur(R.minSchein)} je Schein. Puts bekommen eine rote Ampel.</li>
      <li>Kauf-Checkliste: Rückgang durch Markt, Branche oder Einmaleffekt (keine Gewinnwarnung), Prognose bestätigt, Kurs stabilisiert, keine Zahlen in den nächsten 2 Wochen, These notiert. Einstieg erst ${Math.abs(Math.round(R.minAbstand52 * 100))} % unter dem 52-Wochen-Hoch.</li>
      <li>Ab ${pct(R.ziel)} den Einsatz verkaufen, den Rest laufen lassen. Den Rest verkaufen, wenn er ${pct(Math.abs(R.restStopp))} unter den Teilverkaufskurs fällt.</li>
      <li>Bei ${R.pruefMonate} Monaten Restlaufzeit entscheiden: im Plus bei intakter These in einen neuen Schein rollen, im Minus halten. Spätestens ${R.gewinnVon}–${R.gewinnBis} Monate vor Verfall Gewinne mitnehmen; ab ${pct(R.abschreibenVerlust)} und unter ${R.abschreibenMonate} Monaten abschreiben.</li>
      <li>Verlierer nicht verbilligen. Ein Ersatzschein nur, wenn die Kauf-Checkliste erneut besteht; er zählt zum Paket.</li>
      <li>Höchstens ${eur(R.maxJePaket)} gebunden je Basiswert-Paket (Ausnahmen beim Paket eintragen), höchstens ${R.maxBasiswerte} Basiswerte, höchstens ${eur(R.maxKapital)} investiertes Kapital, davon höchstens ${pct(R.spielgeld)} Spielgeld (Häkchen beim Schein).</li>
      <li>${SPEK}: rot unter ${pct(R.lfRot)}, gelb über ${pct(R.lfGelb)}, grün ab IZF ${pct(R.lfGruenIzf)}, sonst grau.</li></ul>
    <h3>Rechenweg</h3><ul>
      <li>FIFO je Schein, wie Parqet. Einstand inklusive Kaufgebühren, Erlös abzüglich Verkaufsgebühren, alles vor Steuern.</li>
      <li>„Investiert (offen)“ ist der Einstand der noch gehaltenen Stücke nach Teilverkäufen, „Einsatz gesamt“ die Summe aller Käufe.</li>
      <li>Ein Trade ist ein vollständig verkaufter Schein. Ein Paket fasst alle Scheine auf denselben Basiswert zusammen, Puts getrennt.</li>
      <li>Trefferquote nach Anzahl: Anteil der Trades mit Gewinn. Nach Betrag: Summe der Gewinne geteilt durch Summe der Gewinne und Verluste.</li>
      <li>IZF ist geldgewichtet und bei Derivaten nur ein grober Vergleichswert.</li>
      <li>Verfall, Basiswert und Basispreis liest die App aus dem Namen; was fehlt, trägst du in den Einstellungen nach.</li></ul>
    <p class="muted">Ampeln bei Scheinen und Paketen: Farbe nur bei Handlungsbedarf (gelb, rot), grau heißt keine Aktion nötig. Tippe auf einen Punkt, um zu sehen, welche Regel greift. Version 3, Dezember 2026.</p></div>`;
}

// ---------- Popup ----------
function modal(html) { $('modal-inhalt').innerHTML = html; $('modal').hidden = false; document.body.classList.add('modal-offen'); $('modal-zu').focus(); }
function modalZu() { $('modal').hidden = true; document.body.classList.remove('modal-offen'); }

// ---------- Steuerung ----------
let ansicht = 'cockpit';
function zeige(v) {
  ansicht = v;
  document.querySelectorAll('section.view').forEach(s => s.classList.toggle('on', s.id === 'v-' + v));
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
}
function alles() {
  const bereit = !!(daten && bestand);
  erg = null;
  if (bereit) { try { erg = Kern.auswerten(bestand, daten, bestand.stand || heute()); } catch (e) { console.error(e); toast('Fehler beim Auswerten: ' + e.message); } }
  $('leer').hidden = !!erg;
  $('tabs').style.display = erg ? '' : 'none';
  kopf(); einstellungen(); info();
  if (!erg) {
    const pq = (Pi.status && Pi.status.parqet) || {};
    if (modus === 'pi') {
      $('leer-status').innerHTML = !daten ? 'Verbunden mit dem Pi. Dort liegt noch keine Daten-Datei: Öffne einmal deine Daten-Datei, die App überträgt sie auf den Pi. Oder lege eine neue an.'
        : !pq.angemeldet ? 'Daten-Datei vom Pi geladen. Für die Käufe und Verkäufe: <a href="/pi/">Parqet auf dem Pi verbinden</a> oder den Trading-Bestand öffnen.'
        : `Daten-Datei vom Pi geladen. Es gibt noch keinen Parqet-Abruf. <div class="btns" style="margin-top:8px"><button class="b" id="pi-abruf2" ${abrufLaeuft ? 'disabled' : ''}>${abrufLaeuft ? 'Abruf läuft …' : 'Jetzt aus Parqet abrufen'}</button></div>`;
    } else $('leer-status').textContent = (daten ? 'Daten-Datei geladen. ' : '') + (bestand ? 'Trading-Bestand geladen. ' : '');
    { const b = $('beide'); if (b) b.hidden = !!Datei.FS || modus === 'pi'; }
    Datei.hatGemerkt().then(g => { const b = $('zuletzt'); b.hidden = modus === 'pi' || !(g.daten || g.excel); b.textContent = 'Zuletzt verwendet öffnen' + (g.daten || g.excel ? ' (' + [g.daten, g.excel].filter(Boolean).join(', ') + ')' : ''); });
    document.querySelectorAll('section.view').forEach(s => s.classList.toggle('on', (ansicht === 'einst' || ansicht === 'info') && s.id === 'v-' + ansicht));
    return;
  }
  $('leer-status').textContent = '';
  cockpit(); scheine(); pakete(); auswertung();
  zeige(ansicht);
}

function dateiLesen(file, alsText) {
  return new Promise((ok, err) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = err; alsText ? r.readAsText(file) : r.readAsArrayBuffer(file); });
}
const ISO = /^\d{4}-\d{2}-\d{2}(T[\d:.]+Z?)?$/;
function datenPruefen(j) {
  if (!j || j.app !== 'trading') throw new Error('keine Trading-Daten-Datei');
  const d = Object.assign(LEER(), j);
  d.einstellungen = Object.assign(LEER().einstellungen, j.einstellungen || {});
  d.notizen = Object.assign(LEER().notizen, j.notizen || {});
  d.topf = Object.assign(LEER().topf, j.topf || {});
  ['regeln', 'scheine', 'pakete'].forEach(k => { if (!d[k] || typeof d[k] !== 'object' || Array.isArray(d[k])) d[k] = {}; });
  // Nur bekannte Regeln mit Zahlenwerten übernehmen; Texte bleiben Texte (Schutz vor präparierten Dateien)
  const zahlen = o => { const r = {}; Object.keys(o || {}).forEach(k => { if (Kern.REGELN[k] && typeof o[k] === 'number' && isFinite(o[k])) r[k] = o[k]; }); return r; };
  const texte = (o, felder) => { const r = {}; felder.forEach(f => { if (typeof o[f] === 'string') r[f] = o[f].slice(0, 200); }); return r; };
  d.regeln = zahlen(d.regeln);
  d.staende = (Array.isArray(d.staende) ? d.staende : []).filter(s => s && Number.isInteger(s.ab)).map(s => ({ ab: s.ab, werte: zahlen(s.werte) })).filter(s => Object.keys(s.werte).length);
  const sch = {}; Object.keys(d.scheine).forEach(i => { if (d.scheine[i] && typeof d.scheine[i] === 'object') { const t = texte(d.scheine[i], ['basiswert', 'verfall', 'art', 'richtung', 'paket']); if (t.verfall && !/^\d{4}-\d{2}-\d{2}$/.test(t.verfall)) delete t.verfall; if (t.art && !ART[t.art]) delete t.art; if (d.scheine[i].ausblenden === true) t.ausblenden = true; if (d.scheine[i].quittiert === true) t.quittiert = true; if (d.scheine[i].spielgeld === true) t.spielgeld = true; sch[i] = t; } }); d.scheine = sch;
  const pak = {}; Object.keys(d.pakete).forEach(n => { if (d.pakete[n] && typeof d.pakete[n] === 'object') { pak[n] = texte(d.pakete[n], ['these', 'status']); const g = d.pakete[n].grenze; if (typeof g === 'number' && isFinite(g) && g > 0) pak[n].grenze = g; } }); d.pakete = pak;
  delete d.einstellungen.parqetClientId; // Parqet läuft nur noch über den Pi
  d.einstellungen.langfrist = Array.isArray(d.einstellungen.langfrist) ? d.einstellungen.langfrist.filter(x => typeof x === 'string' && /^[A-Za-z0-9_-]{6,40}$/.test(x)) : Kern.LANGFRIST.slice();
  const er = {}; Object.keys(d.notizen.erledigt || {}).forEach(k => { if (typeof d.notizen.erledigt[k] === 'string') er[k] = d.notizen.erledigt[k].slice(0, 10); }); d.notizen.erledigt = er;
  const nz = {}; Object.keys(d.notizen.schein || {}).forEach(k => { if (typeof d.notizen.schein[k] === 'string') nz[k] = d.notizen.schein[k].slice(0, 500); }); d.notizen.schein = nz;
  ['gespeichert', 'backup'].forEach(k => { if (typeof d[k] !== 'string' || !ISO.test(d[k])) delete d[k]; });
  return d;
}
// Bestand vom Pi: gleiche Felder wie aus der Excel, nur geprüfte Zahlen und Texte übernehmen
function bestandPruefen(b) {
  const z = v => typeof v === 'number' && isFinite(v) ? v : null, s = v => typeof v === 'string' ? v.slice(0, 300) : v == null ? '' : String(v).slice(0, 300);
  const d = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null;
  const aktivitaeten = (Array.isArray(b && b.aktivitaeten) ? b.aktivitaeten : []).map(a => ({ datum: d(a.datum), typ: s(a.typ), isin: s(a.isin), name: s(a.name), stueck: z(a.stueck), kurs: z(a.kurs), betrag: z(a.betrag), gebuehr: z(a.gebuehr) || 0, steuer: z(a.steuer) || 0, gewinnParqet: z(a.gewinnParqet), id: s(a.id) })).filter(a => a.datum && a.isin && a.typ);
  const positionen = (Array.isArray(b && b.positionen) ? b.positionen : []).map(p => ({ isin: s(p.isin), name: s(p.name), stueck: z(p.stueck), kurs: z(p.kurs), wert: z(p.wert), einstandParqet: z(p.einstandParqet), kursdatum: d(p.kursdatum) })).filter(p => p.isin);
  return { stand: d(b && b.stand) || d(b && b.abgerufen), aktivitaeten, positionen };
}
function datenAnwenden(j) {
  daten = datenPruefen(j);
  ungespeichert = false; speicherFehler = false; hinweis(); alles();
}
async function datenUebernehmen(d) {
  let j;
  try { j = JSON.parse(await dateiLesen(d.file, true)); datenPruefen(j); } catch (e) { return toast('Daten-Datei nicht lesbar: ' + e.message); }
  // Im Pi-Betrieb ersetzt eine geöffnete Datei die Daten-Datei auf dem Pi (z. B. nach Arbeit ohne Pi)
  if (modus === 'pi' && Pi.vorhanden && !confirm('Diese Datei ersetzt die Daten-Datei auf dem Pi (Datei gespeichert am ' + (j.gespeichert ? datum(String(j.gespeichert).slice(0, 10)) : 'unbekannt') + ', Pi-Stand ' + (daten && daten.gespeichert ? datum(daten.gespeichert.slice(0, 10)) : 'unbekannt') + '). Fortfahren?')) return;
  datenAnwenden(j); meta.datenName = d.name;
  if (modus === 'pi') { ungespeichert = true; await speichernJetzt(false, datenInhalt(daten.gespeichert)); toast('Daten-Datei auf den Pi übertragen'); }
  else toast('Daten-Datei geladen');
}
function excelLesen(puffer) {
  const b = ExcelIO.lesen(XLSX.read(new Uint8Array(puffer), { type: 'array', cellDates: true }), XLSX);
  if (!b.aktivitaeten.length) throw new Error('Blatt „Aktivitäten“ fehlt oder ist leer');
  return b;
}
async function xlsxUebernehmen(d) {
  let b, puffer;
  try { puffer = await dateiLesen(d.file); b = excelLesen(puffer); } catch (e) { return toast('Excel nicht lesbar: ' + e.message); }
  // Ein Bestand ist immer ein vollständiger Schnappschuss: es gilt der neuere Stand, nie stilles Mischen
  if (bestand && bestand.stand && b.stand && b.stand < bestand.stand && !confirm('Diese Excel hat den Stand ' + datum(b.stand) + ', geladen ist schon der neuere Stand ' + datum(bestand.stand) + (meta.quelle ? ' (' + meta.quelle + ')' : '') + '. Trotzdem die ältere Excel verwenden?')) return;
  // Pi-Betrieb: die von Claude aktualisierte Excel einmal auf den Pi übertragen, danach laden alle Geräte sie automatisch
  if (modus === 'pi' && !confirm('Diese Excel (' + d.name + ', Stand ' + datum(b.stand) + ', ' + b.aktivitaeten.length + ' Aktivitäten, ' + b.positionen.length + ' Positionen) auf den Pi übertragen? Sie ersetzt dort die bisherige Excel. Ein späterer, neuerer Parqet-Abruf hat wieder Vorrang.')) return;
  bestand = b; meta.xlsxName = d.name; meta.quelle = 'Excel';
  if (modus === 'pi') {
    try {
      let r = await Pi.excelSpeichern(puffer);
      if (r.konflikt) {
        // Ein anderes Gerät hat inzwischen eine Excel übertragen: neu lesen und nur ersetzen, wenn die eigene neuer ist
        const p = await Pi.excelLaden(), alt = p ? excelLesen(p) : null;
        if (alt && alt.stand && b.stand && alt.stand > b.stand) { bestand = alt; meta.xlsxName = 'Trading_Bestand.xlsx (Pi)'; toast('Auf dem Pi liegt schon eine neuere Excel (Stand ' + datum(alt.stand) + '); diese gilt'); alles(); return; }
        r = await Pi.excelSpeichern(puffer);
      }
      toast(r.konflikt ? 'Excel geladen, aber nicht auf dem Pi abgelegt (Konflikt)' : 'Excel auf den Pi übertragen');
    } catch (e) { toast('Excel geladen, aber nicht auf dem Pi abgelegt: ' + e.message); }
  } else toast('Trading-Bestand geladen');
  alles();
}
async function oeffnen(art) {
  try { const d = await Datei.waehlen(art, $(art === 'daten' ? 'f-daten' : 'f-excel')); if (d) await (art === 'daten' ? datenUebernehmen(d) : xlsxUebernehmen(d)); }
  catch (e) { if (e && e.name !== 'AbortError') toast('Öffnen fehlgeschlagen'); }
}
async function zuletzt() {
  try {
    const d = await Datei.wiederOeffnen('daten'); if (d) await datenUebernehmen(d);
    const x = await Datei.wiederOeffnen('excel'); if (x) await xlsxUebernehmen(x);
    if (!d && !x) toast('Keine Erlaubnis oder Dateien nicht gefunden');
  } catch (e) { toast('Dateien konnten nicht geöffnet werden'); }
}
// iPhone/iPad: beide Dateien in einem Auswahlfenster; Zuordnung über die Endung
async function beideUebernehmen(fs) {
  const j = fs.find(f => /\.json$/i.test(f.name)), x = fs.find(f => /\.xls[xm]$/i.test(f.name));
  if (j) await datenUebernehmen({ name: j.name, file: j });
  if (x) await xlsxUebernehmen({ name: x.name, file: x });
  if (!j && !x) toast('Bitte die Daten-Datei (.json) und den Trading-Bestand (.xlsx) wählen');
}
function ausgabe(blob, name) { Datei.ausgeben(blob, name).then(r => { if (r.art === 'download') toast('Heruntergeladen: ' + name); else if (r.art === 'geteilt') toast('Weitergegeben'); }).catch(e => { if (e && e.name !== 'AbortError') toast('Export fehlgeschlagen'); }); }

// ---------- Pi ----------
async function piBestandLaden() {
  let b = null;
  try { const r = await Pi.bestand(); abrufFehler = r.abruf && r.abruf.ok === false ? (r.abruf.fehler || 'unbekannt') : null; if (r.aktivitaeten && r.aktivitaeten.length) b = bestandPruefen(r); } catch (e) { toast('Bestand vom Pi nicht lesbar: ' + e.message); }
  // Ausweich: Trading_Bestand.xlsx auf dem Pi, wenn sie neuer ist (z. B. vor dem ersten Abruf)
  let x = null;
  try { const p = await Pi.excelLaden(); if (p) x = excelLesen(p); } catch (e) { }
  if (b && (!x || !x.stand || (b.stand && b.stand >= x.stand))) { bestand = b; meta.quelle = 'Pi'; }
  else if (x) { bestand = x; meta.quelle = 'Excel'; meta.xlsxName = 'Trading_Bestand.xlsx (Pi)'; }
}
async function piStart() {
  if (!(await Pi.pruefen())) return false;
  modus = 'pi'; meta.datenName = 'Pi';
  try { const j = await Pi.datenLaden(); if (j) datenAnwenden(j); }
  catch (e) { toast('Daten vom Pi nicht lesbar: ' + e.message); }
  await piBestandLaden();
  return true;
}
async function piAbruf(voll) {
  if (abrufLaeuft) return;
  abrufLaeuft = true; abrufSpaeter = false; alles();
  try {
    const r = await Pi.abruf(voll);
    if (r.status === 409) return toast('Ein Abruf läuft schon');
    if (r.status === 429) return toast('Bitte eine Minute warten');
    const f = r.body && r.body.abruf && r.body.abruf.fehler;
    if (r.status !== 200) { abrufFehler = f || ('Status ' + r.status); return toast(f === 'anmeldung' ? 'Parqet-Anmeldung abgelaufen: auf der Pi-Seite neu anmelden' : 'Abruf fehlgeschlagen' + (f ? ': ' + f : '')); }
    abrufFehler = null;
    const b = bestandPruefen(r.body);
    if (!b.aktivitaeten.length) return toast('Parqet lieferte keine Aktivitäten');
    bestand = b; meta.quelle = 'Pi'; toast('Neue Daten aus Parqet, Stand ' + datum(b.stand));
  } catch (e) { toast('Pi nicht erreichbar: ' + e.message); }
  finally { abrufLaeuft = false; await Pi.statusNeu(); alles(); }
}

// Quick-Info der Ampeln: Tippen zeigt die Regel, auch auf dem iPhone
function quickInfo(el) {
  const t = $('tip'); t.textContent = el.dataset.info; t.style.display = 'block';
  const r = el.getBoundingClientRect(), w = Math.min(280, window.innerWidth - 20);
  t.style.position = 'fixed'; t.style.maxWidth = w + 'px';
  t.style.left = Math.max(10, Math.min(window.innerWidth - w - 10, r.left - 10)) + 'px';
  t.style.top = (r.bottom + 8 + 80 > window.innerHeight ? r.top - 8 - t.offsetHeight : r.bottom + 8) + 'px';
  clearTimeout(quickInfo.t); quickInfo.t = setTimeout(() => { t.style.display = 'none'; }, 6000);
}
function scheinFinden(isin) { return erg && erg.scheine.find(s => s.isin === isin); }

document.addEventListener('click', e => {
  const d = e.target.closest('.dot[data-info]');
  if (d) { e.stopPropagation(); e.preventDefault(); quickInfo(d); return; }
  $('tip').style.display = 'none';
  if (e.target.id === 'modal') return modalZu();
  const svg = e.target.closest('svg#verlauf'); if (svg) return chartKlick(svg, e);
  const tr = e.target.closest('.klick');
  if (tr && !e.target.closest('input,select,button,a')) {
    if (tr.dataset.detail) { offenDetail = offenDetail === tr.dataset.detail ? null : tr.dataset.detail; scheine(); }
    if (tr.dataset.paket) { paketDetail = paketDetail === tr.dataset.paket ? null : tr.dataset.paket; pakete(); }
    return;
  }
  const t = e.target.closest('button'); if (!t) return;
  if (t.dataset.v) { zeige(t.dataset.v); window.scrollTo(0, 0); }
  else if (t.dataset.anz) {
    const k = t.dataset.anz;
    if (k === 'scheineSort' && anzeige.scheineSort === t.dataset.wert) anzeige.sortAuf = anzeige.sortAuf === false;
    else if (k === 'paketeSort' && (anzeige.paketeSort || 'gv') === t.dataset.wert) anzeige.paketeAuf = !anzeige.paketeAuf;
    else { anzeige[k] = t.dataset.wert; if (k === 'scheineSort') anzeige.sortAuf = t.dataset.wert !== 'wert'; if (k === 'paketeSort') anzeige.paketeAuf = t.dataset.wert === 'name'; }
    anzeigeMerken(); scheine(); pakete();
  }
  else if (t.dataset.zr) { anzeige.zeitraum = t.dataset.zr; anzeigeMerken(); cockpit(); auswertung(); scheine(); pakete(); }
  else if (t.dataset.popup) { const s = scheinFinden(t.dataset.popup); if (s) modal(scheinDetail(s, false)); }
  else if (t.dataset.zuSchein) { const s = scheinFinden(t.dataset.zuSchein); modalZu(); if (s) { offenDetail = s.isin; anzeige.scheineFilter = s.offen ? 'offen' : 'verkauft'; if (!s.offen && !scheinPasst('verkauft', zeitraum())(s)) anzeige.zeitraum = 'alle'; scheine(); zeige('scheine'); const el = document.querySelector('[data-detail="' + CSS.escape(s.isin) + '"]'); if (el) el.scrollIntoView({ block: 'center' }); } }
  else if (t.id === 'modal-zu') modalZu();
  else if (t.id === 'real-liste') { const j = t.dataset.jahr; modal(verkaufsListe('Realisiert ' + j, Kern.kennzahlen(erg.trading, bestand, erg.heute, j + '-01-01', j + '-12-31').verkaeufe)); }
  else if (t.id === 'real-zeitraum') { const { k, z } = kz(); modal(verkaufsListe('Realisiert · ' + z.text, k.verkaeufe)); }
  else if (t.dataset.load) oeffnen(t.dataset.load);
  else if (t.id === 'zuletzt') zuletzt();
  else if (t.id === 'beide') $('f-beide').click();
  else if (t.id === 'neu') { daten = LEER(); meta.datenName = modus === 'pi' ? 'Pi' : 'Trading-Daten.json'; ungespeichert = true; hinweis(); alles(); speichernJetzt(true); }
  else if (t.id === 'speichern' || t.id === 'speichern2') speichernJetzt(true);
  else if (t.id === 'backup' || t.id === 'backup2') backupErstellen();
  else if (t.id === 'pi-abruf' || t.id === 'pi-abruf2') piAbruf(false);
  else if (t.id === 'pi-voll') { if (confirm('Vollabruf holt alle Aktivitäten neu von Parqet (dauert länger). Fortfahren?')) piAbruf(true); }
  else if (t.id === 'pi-spaeter') { abrufSpaeter = true; cockpit(); }
  else if (t.id === 'pi-export') bestandAlsExcel();
  else if (t.id === 'btn-einst' || t.id === 'btn-info') {
    const z = t.id === 'btn-einst' ? 'einst' : 'info';
    ansicht = ansicht === z ? 'cockpit' : z; alles(); if (erg || ansicht !== 'cockpit') zeige(ansicht); window.scrollTo(0, 0);
  }
  else if (t.id === 'vergessen') { try { localStorage.removeItem('trading.anzeige'); } catch (x) { } anzeige = Object.assign({}, ANZ_STD); Datei.vergessen().then(() => { toast('Verbindung vergessen'); alles(); }); }
  else if (t.id === 'regeln-reset') { if (confirm('Alle eigenen Regelwerte löschen und die Standardwerte verwenden? Die Grenzen in Euro und Anzahl sind danach leer und müssen neu eingetragen werden. Stände ab Jahr bleiben erhalten.')) { daten.regeln = {}; geaendert(); toast('Standardwerte wiederhergestellt'); } }
  else if (t.id === 'st-neu') {
    const ab = parseInt($('st-ab').value, 10), k = $('st-regel').value, v = ExcelIO.zahl($('st-wert').value);
    if (!ab || ab < 2020 || ab > 2100 || v == null) return toast('Bitte Jahr und Wert eintragen');
    let s = daten.staende.find(x => x.ab === ab); if (!s) daten.staende.push(s = { ab, werte: {} });
    s.werte[k] = Kern.REGELN[k].einheit === '%' ? v / 100 : v; geaendert(); toast('Stand ab ' + ab + ' gespeichert');
  }
  else if (t.dataset.standWeg) {
    const [ab, k] = t.dataset.standWeg.split('|'); const s = daten.staende.find(x => x.ab === +ab);
    if (s) { delete s.werte[k]; if (!Object.keys(s.werte).length) daten.staende = daten.staende.filter(x => x !== s); geaendert(); }
  }
  else if (t.dataset.stammReset) { const q = (daten.scheine[t.dataset.stammReset] || {}).quittiert; delete daten.scheine[t.dataset.stammReset]; if (q) daten.scheine[t.dataset.stammReset] = { quittiert: true }; geaendert(); }
  else if (t.dataset.quittieren) { const i = t.dataset.quittieren; (daten.scheine[i] || (daten.scheine[i] = {})).quittiert = true; geaendert(); toast('Quittiert'); }
  else if (t.id === 'quittiert-zeigen') { Object.keys(daten.scheine).forEach(i => { const s = daten.scheine[i]; if (s.quittiert) { delete s.quittiert; if (!Object.keys(s).length) delete daten.scheine[i]; } }); geaendert(); }
  else if (t.id === 'ex-xlsx') ausgabe(new Blob([ExcelIO.xlsxBauen(erg, XLSX)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'Trading_' + erg.heute + '.xlsx');
  else if (t.dataset.csv) { const T = ExcelIO.tabellen(erg); ausgabe(new Blob([ExcelIO.csv(T[t.dataset.csv])], { type: 'text/csv;charset=utf-8' }), 'Trading_' + t.dataset.csv.replace(/\s+/g, '_').replace('ä', 'ae') + '_' + erg.heute + '.csv'); }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !$('modal').hidden) return modalZu();
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.dot[data-info]')) { e.preventDefault(); quickInfo(e.target); }
});
// iPhone: Die Datumsauswahl meldet schon beim Drehen eine Änderung. Neu zeichnen würde sie schließen,
// daher erst übernehmen, wenn das Feld verlassen wird.
const datumOffen = t => t.type === 'date' && document.activeElement === t;
document.addEventListener('focusout', e => { const t = e.target; if (t.dataset && t.dataset.spaeter) { delete t.dataset.spaeter; aendern(t); } });
document.addEventListener('change', e => {
  const t = e.target;
  if (datumOffen(t)) { t.dataset.spaeter = '1'; return; }
  aendern(t);
});
function aendern(t) {
  if (t.id === 'f-beide') { const fs = Array.from(t.files || []); t.value = ''; beideUebernehmen(fs); return; }
  if (t.dataset.erledigt) { const k = t.dataset.erledigt; if (t.checked) daten.notizen.erledigt[k] = heute(); else delete daten.notizen.erledigt[k]; geaendert(); }
  else if (t.dataset.regel) {
    const k = t.dataset.regel, v = ExcelIO.zahl(t.value);
    if (t.value.trim() === '') delete daten.regeln[k];
    else if (v == null) return toast('Bitte eine Zahl eingeben');
    else daten.regeln[k] = Kern.REGELN[k].einheit === '%' ? v / 100 : v;
    geaendert();
  }
  else if (t.dataset.stamm) {
    const isin = t.dataset.stamm, f = t.dataset.feld, s = daten.scheine[isin] || (daten.scheine[isin] = {});
    if (t.value.trim()) s[f] = t.value.trim(); else delete s[f];
    if (f === 'art') s.richtung = t.value === 'put' ? 'short' : 'long';
    if (!Object.keys(s).length) delete daten.scheine[isin];
    geaendert();
  }
  else if (t.dataset.spielgeld) {
    const isin = t.dataset.spielgeld, s = daten.scheine[isin] || (daten.scheine[isin] = {});
    if (t.checked) s.spielgeld = true; else delete s.spielgeld;
    if (!Object.keys(s).length) delete daten.scheine[isin];
    geaendert();
  }
  else if (t.dataset.paketZahl) {
    const n = t.dataset.paketName, p = daten.pakete[n] || (daten.pakete[n] = {}), v = ExcelIO.zahl(t.value);
    if (t.value.trim() === '') delete p[t.dataset.paketZahl];
    else if (v == null || v <= 0) return toast('Bitte einen Betrag in Euro eingeben');
    else p[t.dataset.paketZahl] = v;
    if (!Object.keys(p).length) delete daten.pakete[n];
    geaendert();
  }
  else if (t.dataset.notiz) { const v = t.value.trim(); if (v) daten.notizen.schein[t.dataset.notiz] = v; else delete daten.notizen.schein[t.dataset.notiz]; geaendert(false); }
  else if (t.dataset.paketFeld) {
    const n = t.dataset.paketName, p = daten.pakete[n] || (daten.pakete[n] = {});
    if (t.value.trim()) p[t.dataset.paketFeld] = t.value.trim(); else delete p[t.dataset.paketFeld];
    if (!Object.keys(p).length) delete daten.pakete[n];
    geaendert();
  }
  else if (t.id === 'lf-isins') { daten.einstellungen.langfrist = t.value.split(/[\s,;]+/).map(x => x.trim()).filter(Boolean).map(x => /^[a-z]{2}[a-z0-9]{9}\d$/i.test(x) ? x.toUpperCase() : x).filter(x => /^[A-Za-z0-9_-]{6,40}$/.test(x)); geaendert(); }
  else if (t.id === 'zr-von' || t.id === 'zr-bis') { anzeige[t.id === 'zr-von' ? 'von' : 'bis'] = /^\d{4}-\d{2}-\d{2}$/.test(t.value) ? t.value : ''; anzeigeMerken(); cockpit(); auswertung(); scheine(); pakete(); }
}
alles(); hinweis();
piStart().then(pi => { if (pi) { alles(); hinweis(); } });

let rT; window.addEventListener('resize', () => { clearTimeout(rT); rT = setTimeout(() => { if (erg) auswertung(); }, 200); });
