// Oberfläche der Finanzplan-App. Persönliche Daten kommen nur aus der geladenen Daten-Datei.
// Grundsatz: Rechnen, Prüfen, Entscheiden und Ändern der Daten gehört in kern.js; hier wird nur gelesen, angezeigt und nachgefragt.
'use strict';
const $ = id => document.getElementById(id);
let d = null, meta = {}, ungespeichert = false, speicherFehler = false, modus = 'datei', letzterBericht = null, bereit = null;
const ui = { view: 'uebersicht', erfArt: 'auto', progJahr: null, planJahr: null, einheit: 'monat', alleJahre: false, abschlussJahr: null, planungJahr: null, nurMarkiert: false, protArt: 'auto', protJahr: null, verborgen: false, planBereich: 'cashflow', alteEreignisse: false, eingabe: 'plan', abschlussFilter: 'alle', hilfe: {} };
const heute = () => new Date().toISOString().slice(0, 10);
const aktJahr = () => new Date().getFullYear();

// ---------- Format ----------
const nf0 = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const z = h => '<span class="zahl">' + h + '</span>';
const eur = v => v == null || isNaN(v) ? '–' : z(nf0.format(Math.round(v) || 0) + ' €');
const eur2 = v => v == null || isNaN(v) ? '–' : z(nf2.format(v) + ' €');
const datum = s => s ? s.slice(8, 10) + '.' + s.slice(5, 7) + '.' + s.slice(0, 4) : '–';
const anz = v => Kern.anzeigeWert(v, ui.einheit);
const einh = () => ui.einheit === 'monat' ? 'pro Monat' : 'pro Jahr';
const eingabeWert = v => v == null ? '' : String(Kern.r2(anz(v))).replace('.', ',');
// ±-Taste neben Feldern, die negativ sein dürfen (die iPhone-Zahlentastatur hat kein Minus)
const PM = '<button type="button" class="b sec pm" data-aktion="pm" aria-label="Vorzeichen wechseln">±</button>';
function vorzeichen(t) {
  const i = t.previousElementSibling && t.previousElementSibling.tagName === 'INPUT' ? t.previousElementSibling : t.parentElement.querySelector('input'); if (!i) return;
  const v = i.value.trim(); i.value = v.startsWith('-') ? v.slice(1) : '-' + (v || ''); if (i.value === '-') { i.focus(); return; }
  i.dispatchEvent(new Event('change', { bubbles: true }));
}
const betrag = Kern.betrag;   // Beträge mit Tausenderpunkten; Liter, Prozent und Punkte über Kern.zahl
function toast(t) { const e = $('toast'); e.textContent = t; e.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(() => e.style.display = 'none', 3200); }

// ---------- Speichern ----------
function datenInhalt() { d.gespeichert = new Date().toISOString(); return d; }
const KONFLIKT = 'Die Daten-Datei wurde inzwischen auf einem anderen Gerät geändert.\n\nOK: Datei neu laden (deine letzte Änderung hier geht verloren).\nAbbrechen: Datei mit dem Stand hier überschreiben.';
async function speichernJetzt(manuell) {
  if (!d) return;
  const inhalt = datenInhalt();
  try {
    let r;
    if (modus === 'pi') {
      r = await Pi.datenSpeichern(inhalt);
      if (r.konflikt) { if (confirm(KONFLIKT)) { const j = await Pi.datenLaden(); if (j) laden(j, 'Pi'); return; } r = await Pi.datenSpeichern(inhalt, true); }
    } else {
      r = await Datei.speichern(inhalt, meta.datenName);
      if (r.konflikt) { if (confirm(KONFLIKT)) { const f = await Datei.wiederOeffnen('daten'); if (f) await dateiLaden(f); return; } r = await Datei.ueberschreibenErzwingen(inhalt); }
    }
    ungespeichert = false; speicherFehler = false; hinweis();
    if (manuell || (r.art !== 'datei' && r.art !== 'pi')) toast(r.art === 'download' ? 'Datei heruntergeladen: alte Datei ersetzen' : r.art === 'geteilt' ? 'Weitergegeben: alte Datei in Dateien ersetzen' : r.art === 'pi' ? 'Auf dem Pi gespeichert' : 'Gespeichert');
  } catch (e) { if (e && e.name !== 'AbortError') { speicherFehler = true; hinweis(); toast('Speichern fehlgeschlagen: ' + e.message); } }
}
const autoSpeichern = () => modus === 'pi' || Datei.verbunden();
function geaendert(ohneRender) { ungespeichert = true; hinweis(); if (autoSpeichern()) speichernJetzt(false); if (!ohneRender) render(); }
function hinweis() { const h = $('ungespeichert'); if (h) h.hidden = !ungespeichert || (autoSpeichern() && !speicherFehler); }
window.addEventListener('beforeunload', e => { if (ungespeichert) { e.preventDefault(); e.returnValue = ''; } });
// Auf iPhone/iPad direkt aus dem Klick teilen (kein await davor)
function speichernTeilen() {
  if (autoSpeichern() || Datei.FS) return speichernJetzt(true);
  const blob = new Blob([JSON.stringify(datenInhalt(), null, 1)], { type: 'application/json' });
  Datei.ausgeben(blob, meta.datenName || 'Finanzplan-Daten.json').then(r => { ungespeichert = false; hinweis(); toast(r.art === 'geteilt' ? 'Weitergegeben: alte Datei in Dateien ersetzen' : 'Datei heruntergeladen: alte Datei ersetzen'); }).catch(e => { if (e && e.name !== 'AbortError') toast('Speichern fehlgeschlagen: ' + e.message); });
}

// ---------- Laden ----------
// Stand beim Laden, nur im Arbeitsspeicher (nie im Browser-Speicher); weg, sobald die App geschlossen wird
let startStand = null;
const ohneZeit = x => JSON.stringify(Object.assign({}, x, { gespeichert: null }));
function laden(j, quelle) {
  d = Kern.normalisieren(j); meta.quelle = quelle;
  startStand = { daten: JSON.stringify(d), zeit: new Date() };
  const jahre = Kern.jahresListe(d); const a = aktJahr();
  ui.planJahr = jahre.includes(a) ? a : jahre[0];
  ui.abschlussJahr = null; ui.planungJahr = null; ui.protJahr = null;
  render();
}
async function dateiLaden(f) {
  const text = await f.file.text();
  let j; try { j = JSON.parse(text); } catch (e) { throw new Error('Die Datei ist kein gültiges JSON.'); }
  meta.datenName = f.name; laden(j, f.name); ungespeichert = false; hinweis();
}
async function datenOeffnen() {
  try { const f = await Datei.waehlen('daten', $('f-daten')); if (f) await dateiLaden(f); } catch (e) { if (e.name !== 'AbortError') toast(e.message); }
}
async function zuletztOeffnen() {
  try { const f = await Datei.wiederOeffnen('daten'); if (f) await dateiLaden(f); else toast('Keine Berechtigung, bitte Datei neu auswählen.'); } catch (e) { toast(e.message); }
}

// ---------- Excel-Import ----------
function excelWaehlen() { const i = $('f-excel'); i.onchange = async () => { const f = i.files[0]; i.value = ''; if (f) excelLesen(f).catch(e => toast('Import fehlgeschlagen: ' + e.message)); }; i.click(); }
async function excelLesen(f) {
  const wb = XLSX.read(await f.arrayBuffer(), { type: 'array', cellFormula: true, cellDates: true });
  const { daten: neu, bericht } = ExcelImport.importieren(wb, XLSX, f.name);
  neu.importe[neu.importe.length - 1] = { datum: bericht.datum, datei: bericht.datei, fehler: bericht.fehler, warnungen: bericht.warnungen, hinweise: bericht.hinweise, kontrolle: bericht.kontrolle, protokolle: bericht.protokolle };
  letzterBericht = bericht;
  if (bericht.fehler.length) { dialog(berichtHtml(bericht) + '<div class="btns" style="margin-top:12px"><button class="b sec" data-aktion="dialog-zu">Schließen</button></div>'); return; }
  if (!d) {
    d = neu; meta.datenName = 'Finanzplan-Daten.json'; laden(d, 'Import'); ungespeichert = true; hinweis();
    dialog('<h2>Import abgeschlossen</h2>' + berichtHtml(bericht) + '<p class="muted">Die Daten sind noch nicht gespeichert. Speichere sie jetzt als Finanzplan-Daten.json in deinem Ordner (OneDrive oder iCloud).</p><div class="btns"><button class="b" data-aktion="speichern-dialog">Daten speichern</button><button class="b sec" data-aktion="dialog-zu">Später</button></div>');
    return;
  }
  Kern.idsAngleichen(d, neu);
  const diff = Kern.unterschiede(d, neu);
  bereit = neu;
  const zeile = x => x.art === 'wert' ? `<li>${esc(x.position)}, ${x.jahr}: ${eur(x.alt)} → ${eur(x.neu)}</li>` : x.art === 'neu' ? `<li>neu: ${esc(x.position)}</li>` : x.art === 'fehlt' ? `<li>fehlt im Excel: ${esc(x.position)} (wird entfernt)</li>` : `<li>Protokoll ${esc(x.protokoll)}: ${x.alt} → ${x.neu} Einträge</li>`;
  dialog(`<h2>Erneuter Import: ${diff.length} Abweichungen</h2>${berichtHtml(bericht)}
    <h2 style="margin-top:14px">Abweichungen zum aktuellen Stand (Jahreswerte)</h2>
    ${diff.length ? '<ul class="liste">' + diff.slice(0, 300).map(zeile).join('') + (diff.length > 300 ? `<li>… und ${diff.length - 300} weitere</li>` : '') + '</ul>' : '<p class="muted">Keine Abweichungen.</p>'}
    <p class="hinweis">Abgeschlossene Jahre, festgeschriebene Pläne, Einstellungen und deine Zuordnungen bleiben erhalten. Ersetzt wird nur, was du unten wählst.</p>
    <div class="btns" style="margin-top:12px"><button class="b" data-aktion="import-alles">Plan, Vermögen und Protokolle ersetzen</button><button class="b sec" data-aktion="import-vermoegen">Nur Vermögen übernehmen</button><button class="b sec" data-aktion="import-protokolle">Nur Protokolle übernehmen</button><button class="b sec" data-aktion="dialog-zu">Abbrechen</button></div>`);
}
function berichtHtml(b) {
  const l = (t, a, k) => a && a.length ? `<p class="hinweis ${k}"><b>${t}</b></p><ul class="liste">${a.map(x => '<li>' + esc(x) + '</li>').join('')}</ul>` : '';
  const prot = (b.protokolle || []).map(p => `${esc(p.tab)}: ${p.anzahl} Einträge, ${eur(p.summe)}`).join(' · ');
  const k = (b.kontrolle || []).length ? `<details><summary>Kontrolle Überschuss pro Monat je Jahr (Excel / App)</summary><div class="scroll"><table><tr><th class="l">Jahr</th><th>Excel</th><th>App</th><th>Differenz</th></tr>${b.kontrolle.map(x => `<tr><td class="l">${x.jahr}</td><td>${eur2(x.excel)}</td><td>${eur2(x.app)}</td><td>${eur2(x.diff)}</td></tr>`).join('')}</table></div></details>` : '';
  return `<p class="muted">${esc(b.datei)} · ${datum(b.datum)}${prot ? '<br>' + prot : ''}</p>${l('Fehler', b.fehler, 'bad')}${l('Bitte prüfen', b.warnungen, '')}${l('Hinweise', b.hinweise, 'ok')}${k}`;
}

// ---------- Dialog ----------
// Kopfzeile mit Titel (erste Überschrift) und Schließen-Knopf bleibt beim Scrollen stehen
function dialog(html) {
  const m = html.match(/^\s*<h2>([\s\S]*?)<\/h2>/), titel = m ? m[1] : '', rest = m ? html.slice(m[0].length) : html;
  const war = $('dialog').classList.contains('on'), pos = war ? $('dialog-inhalt').scrollTop : 0;
  $('dialog-inhalt').innerHTML = `<div class="dlg-kopf"><h2>${titel}</h2><button type="button" class="dlg-x" data-aktion="dialog-zu" aria-label="Schließen ohne Speichern" title="Schließen ohne Speichern">✕</button></div>` + rest;
  $('dialog').classList.add('on'); $('dialog-inhalt').scrollTop = pos;
}
// Schließen eines Editors mit ungespeicherten Änderungen: erst fragen (Speichern / Verwerfen / Weiter bearbeiten)
function dialogZu(sofort) {
  if (!sofort && editorSicherung && d && editorSicherung.daten !== JSON.stringify(d)) {
    return popup(`<h2>Änderungen speichern?</h2><p>Du hast in diesem Fenster etwas geändert, aber noch nicht gespeichert.</p>
      <div class="btns"><button class="b" data-aktion="zu-speichern">Speichern</button><button class="b sec gefahr" data-aktion="zu-verwerfen">Verwerfen</button><button class="b sec" data-aktion="popup-zu">Weiter bearbeiten</button></div>`);
  }
  dialogSchliessen();
}
function dialogSchliessen() { popupZu(); $('dialog').classList.remove('on'); $('dialog-inhalt').innerHTML = ''; editorId = null; if (editorSicherung) editorVerwerfen(); }

// ---------- Bausteine ----------
function jahrStatus(y) {
  const j = d.jahre[y];
  if (j && j.status === 'abgeschlossen') return '<span class="tag ok">abgeschlossen</span>';
  if (j && j.planStand) return '<span class="tag">Plan vom ' + (j.planStand.datum ? datum(j.planStand.datum) : 'Import') + '</span>';
  return y <= aktJahr() + 1 ? '<span class="tag warn">nicht festgeschrieben</span>' : '<span class="tag">Plan</span>';
}
function positionsAuswahl(name, wert, leerText) {
  const opt = d.gruppen.map(g => `<optgroup label="${esc(g.name)}">${Kern.positionenVon(d, g.id).filter(p => Kern.positionSichtbar(p, aktJahr()) || p.id === wert).map(p => `<option value="${p.id}"${p.id === wert ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</optgroup>`).join('');
  return `<select data-feld="${name}"><option value="">${esc(leerText || '– keine –')}</option>${opt}</select>`;
}
function jahrWahl(art, jahr, liste) {
  const i = liste.indexOf(jahr);
  return `<div class="jahrwahl"><button data-aktion="jahr" data-art="${art}" data-jahr="${liste[i - 1] || ''}"${i <= 0 ? ' disabled' : ''}>‹</button><b>${jahr || '–'}</b><button data-aktion="jahr" data-art="${art}" data-jahr="${liste[i + 1] || ''}"${i < 0 || i >= liste.length - 1 ? ' disabled' : ''}>›</button></div>`;
}
// Erklärtexte eingeklappt; der Zustand bleibt über das Neuzeichnen erhalten
const hilfe = (key, html) => `<details class="hilfe" data-hilfe="${key}"${ui.hilfe[key] ? ' open' : ''}><summary>ⓘ So funktioniert's</summary><p class="klein">${html}</p></details>`;
document.addEventListener('toggle', e => { const h = e.target && e.target.dataset && e.target.dataset.hilfe; if (h) ui.hilfe[h] = e.target.open; }, true);
const seg = (feld, optionen, wert) => `<div class="seg">${optionen.map(([v, t]) => `<button data-aktion="seg" data-feld="${feld}" data-wert="${v}"${String(wert) === String(v) ? ' class="on"' : ''}>${t}</button>`).join('')}</div>`;

// ---------- Übersicht ----------
function renderUebersicht() {
  const u = Kern.uebersicht(d, aktJahr(), new Date().getMonth()), jahre = Kern.jahresListe(d);
  const la = Kern.letztesAbgeschlossen(d), y = u.jahr, istJ = u.istJahr, s = u.summe, amp = u.ampel, band = u.band, altDa = u.altDa, bandAlt = u.bandAlt, sAlt = u.summeAlt, schritte = u.schritte;
  const bandHtml = l => `<div class="band">${l.map(b => `<div class="amp ${b.ampel}" title="${b.jahr}: gelb unter ${nf0.format(Math.round(b.schwelle))} €" data-aktion="ampel-info" data-jahr="${b.jahr}" data-wert="${b.uebrigMonat == null ? '' : b.uebrigMonat}" data-schwelle="${b.schwelle}"><b>${String(b.jahr).slice(2)}</b>${b.uebrigMonat == null ? '–' : z(nf0.format(Math.round(b.uebrigMonat)))}</div>`).join('')}</div>`;
  const imp = d.importe[d.importe.length - 1];
  $('v-uebersicht').innerHTML = `
  <div class="card hero"><div class="label">Überschuss pro Monat ${y} (${istJ ? 'Ist' : 'Plan'})</div>
    <div class="ampel"><div class="dot ${amp}"></div><div class="big">${eur(s.uebrigMonat)}</div></div>
    <div class="sub">Einnahmen ${eur(Kern.anzeigeWert(s.ein, 'monat'))} · Ausgaben ${eur(Kern.anzeigeWert(s.aus, 'monat'))} pro Monat · ${jahrStatus(y)}</div>${sAlt && sAlt.uebrigMonat !== s.uebrigMonat ? `<div class="sub">${esc(Kern.alternativName(d))}: ${eur(sAlt.uebrigMonat)} pro Monat</div>` : ''}</div>
  <div class="card"><h2>Ampel für 20 Jahre ab ${band[0].jahr}</h2>
    ${altDa ? '<h3 style="margin:8px 0 4px;font-size:15px">Plan</h3>' : ''}${bandHtml(band)}${altDa ? `<h3 style="margin:12px 0 4px;font-size:15px">${esc(Kern.alternativName(d))}${Kern.alternativAktiv(d) ? ' <span class="tag">in der Vermögensrechnung</span>' : ''}</h3>${bandHtml(bandAlt)}` : ''}
    <p class="klein">Überschuss pro Monat nach Plan. Rot: Verlust, gelb: unter ${eur(d.einstellungen.ampelGelb)} mit der Kaufkraft von ${u.bezugsjahr || y}, grün: darüber. Die Schwelle steigt mit der Inflation der Planung (${y}: ${eur(u.schwelle)}). Tippe auf ein Jahr für seine Schwelle. Grau: keine Planwerte. Ein negativer Überschuss ist nur eine Warnung: eine Tagesgeld-Entnahme planst du selbst als Einnahme.</p></div>
  ${schritte.length ? `<div class="card"><h2>Nächste Schritte</h2><ul class="liste">${schritte.map(t => '<li>' + esc(t) + '</li>').join('')}</ul><div class="btns" style="margin-top:10px"><button class="b" data-aktion="view" data-v="wechsel">Zum Jahresabschluss</button></div></div>` : ''}
  <div class="card"><h2>Jahre</h2><div class="scroll"><table><tr><th class="l">Jahr</th><th>Überschuss/Monat</th><th class="l">Stand</th></tr>
    ${u.jahre.map(x => `<tr class="klick" data-aktion="plan-jahr" data-jahr="${x.jahr}"><td class="l">${x.jahr}</td><td>${eur(x.uebrigMonat)}${x.alt != null ? `<span class="q alt">◆ ${eur(x.alt)}</span>` : ''}</td><td class="l">${jahrStatus(x.jahr)}${x.ist ? ' <span class="klein">Ist</span>' : ''}</td></tr>`).join('')}
  </table></div>${altDa ? `<p class="klein">◆ = Überschuss im Szenario „${esc(Kern.alternativName(d))}“, wo er vom Plan abweicht.</p>` : ''}${la ? `<p class="klein">Zuletzt abgeschlossen: ${la}</p>` : ''}</div>
  ${imp ? `<p class="klein" style="padding:0 6px">Letzter Excel-Import: ${datum(imp.datum)}${imp.warnungen && imp.warnungen.length ? ', ' + imp.warnungen.length + ' Punkte zu prüfen (Einstellungen)' : ''}.</p>` : ''}`;
}

// Notiz einer Position: ⓘ neben dem Namen, Tipp klappt den Text auf (Tipp auf die Zeile öffnet weiter den Editor)
const notizOffen = new Set();
// Kennzeichen für Positionen mit Regel (↻) oder Formel (ƒ). Mit Jahr: gilt dort keine Regel, erscheint das Zeichen blass
const regelMark = (p, jahr) => {
  const alle = p.regeln || []; if (!alle.length) return '';
  const r = jahr ? Kern.regelFuer(d, p, jahr) : null, l = r ? [r] : alle;
  const ff = l.some(x => x.art === 'formel'), rr = l.some(x => x.art !== 'formel'), zeichen = (ff ? 'ƒ' : '') + (rr ? '↻' : '');
  const titel = (ff && rr ? 'Formel und Regel' : ff ? 'Formel' : 'Gespeicherte Fortschreibungsregel') + (jahr && !r ? ', gilt nicht in ' + jahr : '');
  return `<button class="info${jahr && !r ? ' blass' : ''}" data-aktion="regel-info" data-id="${p.id}"${jahr ? ` data-jahr="${jahr}"` : ''} title="${titel}" aria-label="Regeln anzeigen">${zeichen}</button>`;
};
const notizInfo = p => p.notiz ? `<button class="info" data-aktion="notiz" data-id="${p.id}" aria-label="Notiz anzeigen">ⓘ</button>${notizOffen.has(p.id) ? `<span class="q notiz">${esc(p.notiz)}</span>` : ''}` : '';
// ---------- Jahresplan ----------
const BEREICHE = [['cashflow', 'Cashflow'], ['vermoegen', 'Vermögen'], ['rente', 'Rente']];
const bereichWahl = () => `<div class="leiste kompakt" style="margin-bottom:10px">${seg('planBereich', BEREICHE, ui.planBereich)}</div>`;
function renderPlan() {
  if (ui.planBereich === 'vermoegen') return renderVermoegen();
  if (ui.planBereich === 'rente') return renderRente();
  const jahre = Kern.jahresListe(d);
  if (!jahre.includes(ui.planJahr)) ui.planJahr = jahre[0];
  const y = ui.planJahr, jd = d.jahre[y] || {}, mitIst = !!(jd.ist);
  const an = esc(Kern.alternativName(d)), sz = ui.eingabe === 'alt';
  const szBand = sz ? `<div class="szband">◆ Du bearbeitest das Szenario „${an}“. Blasse Werte folgen dem Plan; ein Tipp auf eine Position öffnet sie im Szenario.</div>` : '';
  // Zwei Zeilen: Bereich und Eingabe (Plan/Szenario), darunter Jahr, Einheit und Ein Jahr/Alle Jahre
  const kopf = `<div class="card${sz ? ' sz' : ''}"><div class="leiste kompakt" style="margin-bottom:8px">${seg('planBereich', BEREICHE, ui.planBereich)}<div title="Szenario „${an}“">${seg('eingabe', [['plan', 'Plan'], ['alt', '◆ Szenario']], ui.eingabe)}</div></div>${szBand}<div class="leiste kompakt">${ui.alleJahre ? '<b>Alle Jahre</b>' : jahrWahl('plan', y, jahre)}${seg('einheit', [['monat', 'Monat'], ['jahr', 'Jahr']], ui.einheit)}${seg('alleJahre', [['false', '1 Jahr'], ['true', 'Alle']], ui.alleJahre)}</div>
    <p class="klein" style="margin-bottom:0">Werte ${einh()}, Ausgaben positiv. ${ui.alleJahre ? '' : jahrStatus(y)}</p>${hilfe('planung', `Tippe auf eine Position, um sie für alle Jahre zu bearbeiten. ↻ = Regel, ƒ = Formel (blass: gilt in anderen Jahren). ${Kern.alternativVorhanden(d) ? `◆ = Wert im Szenario „${esc(Kern.alternativName(d))}“. ` : ''}`)}</div>`;
  let tabelle;
  if (sz) tabelle = szenarioTabelle(jahre, y, mitIst);
  else if (ui.alleJahre) {
    tabelle = `<div class="card"><div class="scroll hoch"><table class="fix1"><tr><th class="l">Position</th>${jahre.map(j => `<th>${j}</th>`).join('')}</tr>
      ${d.gruppen.map(g => `<tr class="gr"><td class="l">${esc(g.name)}</td><td colspan="${jahre.length}"></td></tr>` +
        Kern.positionenVon(d, g.id).filter(p => jahre.some(j => Kern.positionSichtbar(p, j))).map(p => `<tr class="klick" data-aktion="editor" data-id="${p.id}"><td class="l">${esc(p.name)}${regelMark(p)}${notizInfo(p)}</td>${jahre.map(j => `<td>${eur(anz(Kern.wert(p, j)))}${p.alt && Kern.istZahl(p.alt[j]) ? `<span class="q alt">◆ ${eur(anz(p.alt[j]))}</span>` : ''}</td>`).join('')}</tr>`).join('') +
        `<tr class="sum"><td class="l">Summe</td>${jahre.map(j => `<td>${eur(anz(Kern.jahresSumme(d, j, 'plan').gruppen[g.id]))}</td>`).join('')}</tr>`).join('')}
      <tr class="sum"><td class="l">Überschuss pro Monat</td>${jahre.map(j => { const s = Kern.jahresSumme(d, j, 'plan'); return `<td><span class="tag ${{ rot: 'bad', gelb: 'warn', gruen: 'ok' }[Kern.ampel(d, s.uebrigMonat, j)] || ''}">${eur(s.uebrigMonat)}</span></td>`; }).join('')}</tr>
    </table></div><div class="btns" style="margin-top:12px"><button class="b sec" data-aktion="neue-position">+ Position</button></div></div>`;
  } else {
    const vj = jahre.includes(y - 1) ? y - 1 : null;
    const sp = mitIst ? ['Plan 1.1.', 'Ist', 'Abweichung'] : ['Plan ' + y, vj ? (d.jahre[vj] && d.jahre[vj].ist ? 'Ist ' : 'Plan ') + vj : 'Vorjahr', 'Änderung'];
    const werte = p => {
      if (mitIst) { const a = Kern.wertAus(d, p, y, 'planStand'), b = Kern.wertAus(d, p, y, 'ist'); return [a, b]; }
      const b = vj ? (d.jahre[vj] && d.jahre[vj].ist ? Kern.wertAus(d, p, vj, 'ist') : Kern.wert(p, vj)) : null; return [Kern.wert(p, y), b];
    };
    const sum = (gid) => { const a = mitIst ? Kern.jahresSumme(d, y, 'planStand') : Kern.jahresSumme(d, y, 'plan'); const b = mitIst ? Kern.jahresSumme(d, y, 'ist') : vj ? Kern.jahresSumme(d, vj, d.jahre[vj] && d.jahre[vj].ist ? 'ist' : 'plan') : null; return gid ? [a.gruppen[gid], b && b.gruppen[gid]] : [Kern.ueberschussJahr(a), b && Kern.ueberschussJahr(b)]; };
    const delta = (a, b) => a == null || b == null ? null : mitIst ? b - a : a - b;
    // gleiche Schwellen wie bei „Folgejahr vorbereiten“: Betrag und Prozent müssen beide überschritten sein
    const E = d.einstellungen, auffaellig = (a, b) => Kern.abweichungAuffaellig(d, a, b, mitIst);
    tabelle = `<div class="card"><div class="scroll"><table class="eng"><tr><th class="l">Position</th><th>${sp[0]}</th><th>${sp[1]}</th><th>${sp[2]}</th></tr>
      ${d.gruppen.map(g => `<tr class="gr"><td class="l" colspan="4">${esc(g.name)}${g.richtung === 'ein' && !/einnahm/i.test(g.name) ? ' <span class="klein">Einnahmen</span>' : ''}</td></tr>` +
        Kern.positionenVon(d, g.id).filter(p => Kern.positionSichtbar(p, y) || (mitIst && (Kern.wertAus(d, p, y, 'ist') != null || Kern.wertAus(d, p, y, 'planStand') != null))).map(p => { const [a, b] = werte(p); const t = p.textwerte[y]; return `<tr class="klick${auffaellig(a, b) ? ' mark' : ''}" data-aktion="editor" data-id="${p.id}"><td class="l">${esc(p.name)}${regelMark(p, y)}${notizInfo(p)}${t ? `<span class="q">${esc(t)}</span>` : ''}${!mitIst && p.alt && Kern.istZahl(p.alt[y]) ? `<span class="q alt">◆ ${esc(Kern.alternativName(d))}: ${eur(anz(p.alt[y]))}</span>` : ''}</td><td>${eur(anz(a))}</td><td>${eur(anz(b))}</td><td>${eur(anz(delta(a, b)))}</td></tr>`; }).join('') +
        (() => { const [a, b] = sum(g.id); return `<tr class="sum"><td class="l">Summe ${esc(g.name)}</td><td>${eur(anz(a))}</td><td>${eur(anz(b))}</td><td>${eur(anz(delta(a, b)))}</td></tr>`; })()).join('')}
      ${(() => { const [a, b] = sum(null); return `<tr class="sum"><td class="l">Überschuss ${einh()}</td><td>${eur(anz(a))}</td><td>${eur(anz(b))}</td><td>${eur(anz(delta(a, b)))}</td></tr>`; })()}
    </table></div><p class="klein">Markiert: ${mitIst ? 'Ist weicht vom Plan' : 'Plan weicht vom Vorjahr'} um mehr als ${eur(E.schwelleBetrag)} im Jahr und mehr als ${nf0.format(E.schwelleProzent * 100)} % ab (Schwellen in den Einstellungen).</p><div class="btns" style="margin-top:12px"><button class="b sec" data-aktion="neue-position">+ Position</button></div></div>`;
  }
  const versteckt = d.positionen.filter(p => Kern.istZahl(p.ausgeblendetAb));
  const verstecktHtml = versteckt.length ? `<div class="card"><details><summary>Ausgeblendete Positionen (${versteckt.length})</summary><table>${versteckt.map(p => `<tr class="klick" data-aktion="editor" data-id="${p.id}"><td class="l">${esc(p.name)}</td><td class="l klein">ab ${p.ausgeblendetAb} ausgeblendet</td></tr>`).join('')}</table></details></div>` : '';
  $('v-plan').innerHTML = kopf + tabelle + verstecktHtml;
}

// Szenario-Modus: Szenario-Werte (blass, wo der Plan gilt), daneben Plan und Differenz; abgeschlossene Jahre ohne Szenario
function szenarioTabelle(jahre, y, mitIst) {
  const offen = jahre.filter(j => !Kern.jahrGesperrt(d, j)), zelle = (p, j) => `<td${Kern.alternativEigen(p, j) ? '' : ' class="blass"'}>${eur(anz(Kern.alternativWert(d, p, j)))}</td>`;
  const sichtbar = (p, l) => l.some(j => Kern.positionSichtbar(p, j));
  const neu = '<div class="btns" style="margin-top:12px"><button class="b sec" data-aktion="neue-position">+ Position</button></div>';
  if (ui.alleJahre) {
    if (!offen.length) return '<div class="card"><p class="muted">Alle Jahre sind abgeschlossen. Das Szenario gilt nur für offene Jahre.</p></div>';
    return `<div class="card sz"><div class="scroll hoch"><table class="fix1"><tr><th class="l">Position</th>${offen.map(j => `<th>◆ ${j}</th>`).join('')}</tr>
      ${d.gruppen.map(g => `<tr class="gr"><td class="l">${esc(g.name)}</td><td colspan="${offen.length}"></td></tr>` +
        Kern.positionenVon(d, g.id).filter(p => sichtbar(p, offen)).map(p => `<tr class="klick" data-aktion="editor" data-ziel="alt" data-id="${p.id}"><td class="l">${esc(p.name)}${regelMark(p)}</td>${offen.map(j => zelle(p, j)).join('')}</tr>`).join('') +
        `<tr class="sum"><td class="l">Summe</td>${offen.map(j => `<td>${eur(anz(Kern.jahresSumme(d, j, 'plan', true).gruppen[g.id]))}</td>`).join('')}</tr>`).join('')}
      <tr class="sum"><td class="l">Überschuss pro Monat</td>${offen.map(j => { const s = Kern.jahresSumme(d, j, 'plan', true); return `<td><span class="tag ${{ rot: 'bad', gelb: 'warn', gruen: 'ok' }[Kern.ampel(d, s.uebrigMonat, j)] || ''}">${eur(s.uebrigMonat)}</span></td>`; }).join('')}</tr>
    </table></div>${neu}</div>`;
  }
  if (mitIst || Kern.jahrGesperrt(d, y)) return `<div class="card"><p class="muted">${y} ist abgeschlossen. Das Szenario gilt nur für offene Jahre; wähle ein späteres Jahr.</p></div>`;
  const a = Kern.jahresSumme(d, y, 'plan', true), b = Kern.jahresSumme(d, y, 'plan'), diff = (x, z) => x == null || z == null ? null : x - z;
  return `<div class="card sz"><div class="scroll"><table><tr><th class="l">Position</th><th>◆ ${y}</th><th>Plan ${y}</th><th>Differenz</th></tr>
    ${d.gruppen.map(g => `<tr class="gr"><td class="l" colspan="4">${esc(g.name)}</td></tr>` +
      Kern.positionenVon(d, g.id).filter(p => Kern.positionSichtbar(p, y)).map(p => { const x = Kern.alternativWert(d, p, y), z = Kern.wert(p, y); return `<tr class="klick" data-aktion="editor" data-ziel="alt" data-id="${p.id}"><td class="l">${esc(p.name)}${regelMark(p, y)}</td>${zelle(p, y)}<td class="neben">${eur(anz(z))}</td><td class="neben">${Kern.alternativEigen(p, y) ? eur(anz(diff(x, z))) : ''}</td></tr>`; }).join('') +
      `<tr class="sum"><td class="l">Summe ${esc(g.name)}</td><td>${eur(anz(a.gruppen[g.id]))}</td><td class="neben">${eur(anz(b.gruppen[g.id]))}</td><td class="neben">${eur(anz(diff(a.gruppen[g.id], b.gruppen[g.id])))}</td></tr>`).join('')}
    <tr class="sum"><td class="l">Überschuss ${einh()}</td><td>${eur(anz(Kern.ueberschussJahr(a)))}</td><td class="neben">${eur(anz(Kern.ueberschussJahr(b)))}</td><td class="neben">${eur(anz(diff(Kern.ueberschussJahr(a), Kern.ueberschussJahr(b))))}</td></tr>
  </table></div>${neu}</div>`;
}

// ---------- Zeilen-Editor ----------
// Änderungen im Editor gelten erst mit „Speichern“; X, Esc oder „Abbrechen“ verwerfen sie.
let editorId = null, editorSicherung = null, edEinheit = 'monat';
const edAnz = v => Kern.anzeigeWert(v, edEinheit);
const edEinh = () => edEinheit === 'monat' ? 'pro Monat' : 'pro Jahr';
const edWert = v => v == null ? '' : String(Kern.r2(edAnz(v))).replace('.', ',');
const edAus = s => Kern.jahresBetrag(s, edEinheit);
const edAnders = v => v == null || isNaN(v) ? '' : edEinheit === 'monat' ? '= ' + eur2(v) + ' pro Jahr' : '= ' + eur2(Kern.anzeigeWert(v, 'monat')) + ' pro Monat';
const AUSF = Kern.AUSFUEHRUNG;
let edNurJahr = false;   // Positionseditor: Wertänderung nur für dieses Jahr (Regel wird geteilt)
let edZiel = 'plan';   // Positionseditor: Plan oder Szenario bearbeiten
function editorStart(id, sicherung, ziel) {
  editorSicherung = sicherung || { daten: JSON.stringify(d), ungespeichert }; edZiel = ziel === 'alt' ? 'alt' : 'plan'; edNurJahr = false;
  const p = Kern.position(d, id), g = p && Kern.gruppe(d, p.gruppe);
  edEinheit = g && g.basis === 'jahr' ? 'jahr' : 'monat';
  editor(id);
}
function editorVerwerfen() {
  const s = editorSicherung; editorSicherung = null; if (!s) return;
  d = Kern.normalisieren(JSON.parse(s.daten)); ungespeichert = s.ungespeichert; hinweis(); render();
}
function editorSpeichern() {
  if (d) Kern.formelnRechnen(d);
  const s = editorSicherung; editorSicherung = null; dialogZu();
  if (s && s.daten !== JSON.stringify(d)) { geaendert(); toast('Gespeichert'); } else render();
}
function editor(id) {
  editorId = id; const p = Kern.position(d, id); if (!p) return dialogZu();
  const jahre = Kern.jahresListe(d), bis = jahre[jahre.length - 1] || aktJahr();
  const bisListe = []; for (let y = jahre[0] || aktJahr(); y <= Math.max(bis, aktJahr()) + 30; y++) bisListe.push(y);
  const start = jahre.includes(aktJahr() + 1) ? aktJahr() + 1 : jahre[0];
  const mitText = jahre.some(y => p.textwerte && p.textwerte[y]);
  const ausgeblendet = Kern.istZahl(p.ausgeblendetAb), alt = edZiel === 'alt', an = esc(Kern.alternativName(d));
  const monatWahl = (f, w) => `<select data-ed="${f}">${['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'].map((m, i) => `<option value="${i + 1}"${i + 1 === w ? ' selected' : ''}>${m}</option>`).join('')}</select>`;
  const quelleAb = p.quelleAb || {};
  dialog(`<h2>Position bearbeiten</h2>
    <div class="leiste" style="margin-bottom:6px"><span class="klein">Werte für</span><div class="seg"><button data-aktion="ed-ziel" data-wert="plan"${alt ? '' : ' class="on"'}>Plan</button><button data-aktion="ed-ziel" data-wert="alt"${alt ? ' class="on"' : ''}>${an}${Kern.hatAlternativ(p) ? ' ✓' : ''}</button></div></div>
    ${alt ? `<p class="szband">◆ Du bearbeitest die Werte im Szenario „${an}“. Leere Jahre folgen dem Plan (grau). Ab- und Bis-Monat mischen die Randjahre anteilig mit dem Plan.</p>` : ''}
    ${ausgeblendet ? `<p class="hinweis">Ab ${p.ausgeblendetAb} ausgeblendet. In abgeschlossenen Jahren zählt sie weiter. <a class="lnk" data-aktion="ed-einblenden">Wieder einblenden</a></p>` : ''}
    <div class="leiste" style="margin-bottom:6px"><span class="klein">Eingabe</span><div class="seg"><button data-aktion="ed-einheit" data-wert="monat"${edEinheit === 'monat' ? ' class="on"' : ''}>pro Monat</button><button data-aktion="ed-einheit" data-wert="jahr"${edEinheit === 'jahr' ? ' class="on"' : ''}>pro Jahr</button></div></div>
    <label class="f"><span>Name</span><input data-ed="name" value="${esc(p.name)}"></label>
    <div class="row2"><label class="f"><span>Gruppe</span><select data-ed="gruppe">${d.gruppen.map(g => `<option value="${g.id}"${g.id === p.gruppe ? ' selected' : ''}>${esc(g.name)}</option>`).join('')}</select></label>
    ${(() => { const l = Kern.positionenVon(d, p.gruppe), i = l.indexOf(p); return `<div class="f"><span>Reihenfolge (Platz ${i + 1} von ${l.length})</span><div class="seg"><button data-aktion="ed-schieben" data-wert="-1" aria-label="nach oben"${i === 0 ? ' disabled' : ''}>↑</button><button data-aktion="ed-schieben" data-wert="1" aria-label="nach unten"${i === l.length - 1 ? ' disabled' : ''}>↓</button></div></div>`; })()}
    <label class="f"><span>Notiz</span><input data-ed="notiz" list="dl-pos-notiz" autocomplete="off" value="${esc(p.notiz || '')}">${vorschlagListe('dl-pos-notiz', d.positionen.map(x => x.notiz))}</label>
    ${(Kern.gruppe(d, p.gruppe) || {}).richtung === 'ein' && d.vermoegen.konten.length ? `<div class="f" style="grid-column:1/-1"><span>Kommt aus Konto (Kapitalentnahme)</span>${kontoWahl('data-ed="quelle"', p.quelle, 'nein, laufende Einnahme')}
      ${Object.keys(quelleAb).sort().map(y => `<div style="display:flex;gap:6px;align-items:center;margin-top:6px"><span class="klein" style="flex:none">ab ${y}</span>${kontoWahl(`data-ed="quelleAb" data-jahr="${y}"`, quelleAb[y], 'keine Entnahme')}<button class="b sec" style="flex:none" data-aktion="ed-quelle-weg" data-jahr="${y}" aria-label="entfernen">✕</button></div>`).join('')}
      <div style="display:flex;gap:6px;align-items:center;margin-top:6px"><select id="ed-quelle-jahr" style="width:auto;flex:none">${jahre.filter(y => !(y in quelleAb)).map(y => `<option${y === start ? ' selected' : ''}>${y}</option>`).join('')}</select><button class="b sec" data-aktion="ed-quelle-neu">+ anderes Konto ab Jahr</button></div>
      <small>Der Betrag wird in der Vermögensrechnung monatlich von diesem Konto abgezogen. Mit „anderes Konto ab Jahr“ wechselst du das Konto ab einem Jahr, z. B. erst Tagesgeld, dann ein Depot.</small></div>` : ''}
    <label class="f"><span>Prognose aus Protokoll</span><select data-ed="verteilung"><option value="">automatisch</option><option value="laufend"${p.verteilung === 'laufend' ? ' selected' : ''}>laufend hochrechnen (z. B. Tanken)</option><option value="einmalig"${p.verteilung === 'einmalig' ? ' selected' : ''}>einmalig fällig (z. B. Versicherung)</option></select><small>Nur für Positionen, die über ein Protokoll erfasst werden.</small></label></div>
    ${!alt && p.regeln ? `<div class="card" style="background:var(--bg)"><h2>Gespeicherte Regeln</h2>
      ${p.regeln.map(r => `<div style="display:flex;gap:6px;align-items:center;margin-bottom:6px"><span style="flex:1">↻ ${esc(Kern.regelText(r, d, edEinheit))} <span class="klein">· ${AUSF[r.ausfuehrung] || AUSF.auto}</span></span><button class="b sec" style="flex:none" data-aktion="ed-regel-laden" data-ab="${r.ab}" aria-label="bearbeiten">✎</button><button class="b sec" style="flex:none" data-aktion="ed-regel-weg" data-ab="${r.ab}" aria-label="löschen">✕</button></div>`).join('')}
      <div style="display:flex;gap:6px;align-items:center;margin-top:8px"><span class="klein" style="flex:none">Neu rechnen ab</span><select id="ed-neu-jahr" style="width:auto;flex:none">${jahre.filter(y => !Kern.jahrGesperrt(d, y)).map(y => `<option${y === start ? ' selected' : ''}>${y}</option>`).join('')}</select><button class="b sec" data-aktion="ed-neu-rechnen">Neu rechnen</button></div>
      <small>Ab dem gewählten Jahr wird mit dem Wert des Vorjahres neu gerechnet. Beginnt dort eine Regel, bleibt ihr Startwert stehen.</small></div>` : ''}
    <div class="card" style="background:var(--bg)"><h2>${alt ? 'Szenario ab einem Jahr' : 'Ab einem Jahr für alle Folgejahre'}</h2>
      <div class="row2"><label class="f"><span>Ab Jahr</span><select data-ed="ab">${jahre.map(y => `<option${y === start ? ' selected' : ''}>${y}</option>`).join('')}</select></label>
      ${alt ? `<label class="f"><span>Ab Monat</span>${monatWahl('abMonat', 1)}</label>` : ''}
      <label class="f"><span>Wert ${edEinh()}</span><input data-ed="startwert" inputmode="decimal" placeholder="leer = ab Vorjahr"><small data-ed-anders="start"></small></label>
      <label class="f"><span>Danach</span><select data-ed="art"><option value="konstant">gleich bleibend</option><option value="inflation">mit Inflation</option><option value="prozent">um % pro Jahr</option><option value="inflationPlus">Inflation ± %-Punkte</option>${alt ? '' : '<option value="formel">Formel: Anteil anderer Positionen</option>'}</select></label>
      <label class="f"><span>% pro Jahr bzw. ± zur Inflation</span><span class="pmw"><input data-ed="prozent" inputmode="decimal" placeholder="z. B. 6,5 oder -0,5">${PM}</span><small>Bei „Inflation ±“: z. B. 1 für Inflation + 1 %, -0,5 für Inflation − 0,5 %.</small></label>
      <label class="f"><span>Bis Jahr</span><select data-ed="bis">${alt ? '' : '<option value="" selected>Planende (offen)</option>'}${bisListe.map(y => `<option${alt && y === bis ? ' selected' : ''}>${y}</option>`).join('')}</select></label>
      ${alt ? '' : formelBlock(p)}
      ${alt ? '' : `<label class="f"><span>Regel</span><select data-ed="ausf">${Object.entries(AUSF).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}<option value="nein">nicht merken (einmalig)</option></select><small>Gemerkte Regeln rechnen die Folgejahre neu, wenn du einen Wert änderst.</small></label>`}
      ${alt ? `<label class="f"><span>Bis Monat (einschließlich)</span>${monatWahl('bisMonat', 12)}</label>` : ''}</div>
      <button class="b" data-aktion="ed-fortschreiben">Anwenden</button></div>
    ${!alt && p.regeln ? `<label class="check" style="margin:6px 0"><input type="checkbox" data-ed="nurjahr"${edNurJahr ? ' checked' : ''}> Änderung nur für dieses Jahr (Folgejahre bleiben, die Regel wird geteilt)</label>` : ''}
    <div class="scroll"><table><tr><th class="l">Jahr</th><th>Wert ${edEinh()}</th><th class="l">Umgerechnet</th>${mitText ? '<th class="l">Text im Excel</th>' : ''}</tr>
      ${jahre.map(y => { const rg = alt && Kern.alternativEigen(p, y) && !(p.altFormel && p.altFormel[y]) ? null : Kern.regelFuer(d, p, y); return `<tr><td class="l">${y}${d.jahre[y] && d.jahre[y].status === 'abgeschlossen' ? ' <span class="klein">abgeschl.</span>' : ''}${rg ? ` <button class="info" data-aktion="ed-regel-info" data-jahr="${y}" title="Regel anzeigen"${rg.ab === y ? ' style="color:var(--accent)"' : ''}>${rg.art === 'formel' ? 'ƒ' : '↻'}${rg.ab === y ? ' Start' : ''}</button>` : ''}</td><td>${alt ? `<input data-ed="altwert" data-jahr="${y}" inputmode="decimal" placeholder="${edWert(Kern.wert(p, y))}" value="${p.alt && Kern.istZahl(p.alt[y]) ? edWert(p.alt[y]) : ''}">` : `<input data-ed="wert" data-jahr="${y}" inputmode="decimal" value="${edWert(Kern.wert(p, y))}">`}</td><td class="l klein" data-ed-anders="${y}">${edAnders(alt ? Kern.alternativWert(d, p, y) : Kern.wert(p, y))}${!alt && p.alt && Kern.istZahl(p.alt[y]) ? `<span class="q">${an}: ${eur(edAnz(p.alt[y]))}</span>` : ''}</td>${mitText ? `<td class="l klein">${esc(p.textwerte[y] || '')}</td>` : ''}</tr>`; }).join('')}
    </table></div>
    ${alt && Kern.hatAlternativ(p) ? `<div class="btns"><button class="b sec" data-aktion="ed-alt-weg">Szenario-Werte dieser Position löschen</button></div>` : ''}
    <p class="klein">${alt ? 'Leeres Feld = wie im Plan.' : 'Leeres Feld = kein Wert in diesem Jahr.'} Abgeschlossene Jahre behalten ihr Ist, hier änderst du nur den Plan. Änderungen gelten erst mit „Speichern“, das X oben rechts verwirft sie.</p>
    <div class="btns" style="margin-top:12px"><button class="b" data-aktion="ed-speichern">Speichern</button><button class="b sec" data-aktion="dialog-zu">Abbrechen</button></div><details class="mehr"><summary>Mehr</summary><div class="btns">${ausgeblendet ? '' : '<button class="b sec" data-aktion="ed-ausblenden">Ab jetzt ausblenden</button>'}<button class="b sec gefahr" data-aktion="ed-loeschen">Endgültig löschen</button></div></details>`);
}
function editorFeld(el) {
  const f = el.dataset.ed;
  if (f === 'nurjahr') { edNurJahr = el.checked; return; }
  if (f === 'art') return formelSichtbar();
  if (!['name', 'notiz', 'quelle', 'quelleAb', 'altwert', 'verteilung', 'gruppe', 'wert'].includes(f)) return;
  const r = Kern.positionSetzen(d, editorId, f, el.value, { jahr: el.dataset.jahr, einheit: edEinheit });
  if (r.fehler) return toast(r.fehler);
  if (f === 'wert') regelNachEingabe(+el.dataset.jahr, r.wert);
}
// Abhängige Formeln nach einer Änderung nachrechnen und kurz melden
function formelnMelden(namen) { if (namen && namen.length) setTimeout(() => toast(`Formel nachgerechnet: ${namen.join(', ')}`), 1600); }
// Wertänderung im Positionseditor: der Kern entscheidet, die Oberfläche stellt nur seine Rückfrage
function regelNachEingabe(y, v) {
  const o = { nurJahr: edNurJahr, einheit: edEinheit };
  let r = Kern.wertNachRegel(d, editorId, y, v, o);
  if (r.frage) r = Kern.wertNachRegel(d, editorId, y, v, Object.assign(o, { antwort: confirm(r.frage) }));
  formelnMelden(r.formeln); if (r.neuZeichnen) editor(editorId); if (r.meldung) toast(r.meldung);
}
// Felder der Formelregel im Positionseditor (sichtbar, wenn „Danach“ = Formel)
function formelBlock(p) {
  const wahl = n => `<select data-ed="fq${n}"><option value="">– keine –</option>${d.positionen.filter(x => x !== p && Kern.positionSichtbar(x, aktJahr())).map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select>`;
  return `<div id="ed-formel" class="f" style="grid-column:1/-1;display:none"><span>Formel</span>
    <p class="klein" style="margin:2px 0 6px">Wert je Jahr = Grundbetrag (Feld „Wert“ oben, darf leer bleiben) + Anteile anderer Positionen im selben Jahr. Negativer Anteil zieht ab, z. B. −100 % Dividende.</p>
    <label class="f"><span>Grundbetrag danach</span><select data-ed="grundArt"><option value="konstant">gleich bleibend</option><option value="inflation">mit Inflation</option><option value="prozent">um % pro Jahr</option><option value="inflationPlus">Inflation ± %-Punkte</option></select><small>Der Satz kommt aus dem Feld „% pro Jahr“.</small></label>
    ${[1, 2].map(n => `<div style="display:flex;gap:6px;align-items:center;margin-top:6px"><input data-ed="fa${n}" inputmode="decimal" placeholder="%" style="width:5.5em;flex:none">${PM}<span class="klein" style="flex:none">% von</span>${wahl(n)}</div>`).join('')}
    <small>Formeln rechnen sich immer automatisch nach, wenn sich eine Quelle ändert, auch im Szenario „${esc(Kern.alternativName(d))}“.</small></div>`;
}
function formelSichtbar() { const q = s => $('dialog-inhalt').querySelector(`[data-ed="${s}"]`), b = $('ed-formel'); if (b && q('art')) b.style.display = q('art').value === 'formel' ? '' : 'none'; }
function editorFortschreiben() {
  const q = s => $('dialog-inhalt').querySelector(`[data-ed="${s}"]`), w = s => q(s) ? q(s).value : '';
  const e = { ziel: edZiel, ab: w('ab'), bis: w('bis'), abMonat: w('abMonat'), bisMonat: w('bisMonat'), art: w('art'), startwert: w('startwert'), prozent: w('prozent'), ausf: q('ausf') ? q('ausf').value : 'nein', grundArt: w('grundArt'),
    anteile: [1, 2].map(n => ({ position: w('fq' + n), anteil: w('fa' + n) })), einheit: edEinheit };
  let r = Kern.regelAnwenden(d, editorId, e);
  if (r.frage) { if (!confirm(r.frage)) return; r = Kern.regelAnwenden(d, editorId, e, { antwort: true }); }
  if (r.fehler) return toast(r.fehler);
  editor(editorId); toast(r.meldung);
}
function neuePosition() {
  dialog(`<h2>Neue Position</h2><label class="f"><span>Name</span><input data-np="name"></label>
    <label class="f"><span>Gruppe</span><select data-np="gruppe">${d.gruppen.map(g => `<option value="${g.id}">${esc(g.name)}</option>`).join('')}</select></label>
    <div class="btns"><button class="b" data-aktion="np-anlegen">Anlegen und bearbeiten</button><button class="b sec" data-aktion="dialog-zu">Abbrechen</button></div>`);
}

// ---------- Jahreswechsel ----------
function abschlussJahre() { return Kern.abschlussJahre(d, aktJahr()); }
function standardAbschlussJahr() { return Kern.standardAbschlussJahr(d, aktJahr()); }
// ---------- Vermögen ----------
const pct = v => v == null ? '' : String(Kern.r2(v * 100)).replace('.', ',');
const pct3 = v => v == null ? '' : String(Math.round(v * 1e5) / 1e3).replace('.', ',');
const punkteText = v => v == null ? '–' : new Intl.NumberFormat('de-DE', { minimumFractionDigits: 4, maximumFractionDigits: 4 }).format(v);
const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
// Type-ahead: Vorschläge aus gleichartigen Feldern, häufigste zuerst
const vorschlagListe = (id, werte) => { const n = {}; werte.forEach(v => { v = (v || '').trim(); if (v) n[v] = (n[v] || 0) + 1; }); return `<datalist id="${id}">${Object.keys(n).sort((a, b) => n[b] - n[a] || a.localeCompare(b)).slice(0, 40).map(v => `<option value="${esc(v)}">`).join('')}</datalist>`; };
const kontoName = id => { const k = id && Kern.konto(d, id); return k ? k.name : 'extern'; };
const kontoWahl = (attr, wert, leerText) => `<select ${attr}><option value="">${leerText}</option>${d.vermoegen.konten.map(k => `<option value="${k.id}"${k.id === wert ? ' selected' : ''}>${esc(k.name)}</option>`).join('')}</select>`;
const regelText = k => { const r = k.regel || {}, st = k.satzAb || (r.art === 'rendite' ? (Kern.istZahl(k.rendite) ? null : d.vermoegen.renditeAb) : (Kern.istZahl(r.satz) ? null : d.vermoegen.zinssatzAb)), mehr = st && Object.keys(st).length ? ', später andere Sätze' : '', satz = dez(Kern.r2(Kern.kontoSatz(d, k, aktJahr()) * 100));
  if (r.art === 'rendite') return 'Rendite ' + satz + ' %' + mehr; if (r.art === 'zins') return 'Zins nach Steuer ' + satz + ' %' + mehr; return ''; };
function renderVermoegen() {
  const V = d.vermoegen, R = Kern.vermoegenRechnung(d), excel = !R;
  const jahre = Kern.vermoegenJahre(d).filter(y => V.konten.some(k => (excel ? Kern.wert(k, y) : Kern.kontoStand(d, k, y)) != null));
  const zu = y => d.jahre[y] && d.jahre[y].vermoegen;
  // Stand eines Kontos zum 31.12.: Ist, sonst Plan bzw. Rechnung; gerechnet = Zerlegung verfügbar
  const stand = (k, y) => {
    const i = Kern.kontoIst(d, k, y), p = excel ? Kern.wert(k, y) : Kern.kontoPlan(d, k, y);
    return { wert: i != null ? i : p, ist: i != null, gerechnet: !!(!excel && i == null && R && y > R.start && Kern.regelKonto(k)) };
  };
  const zelle = (k, y) => {
    const s = stand(k, y), t = k.textwerte && k.textwerte[y];
    return `<td${s.ist ? ' class="ist"' : ''}${s.gerechnet ? ` class="klick zerl" data-aktion="zerlegung" data-id="${k.id}" data-jahr="${y}"` : ''}${t ? ` title="${esc(t)}"` : ''}>${eur(s.wert)}${t ? ' *' : ''}</td>`;
  };
  const summe = y => excel ? Kern.vermoegenSumme(d, y, 'excel') : Kern.vermoegenSumme(d, y);
  const ereignisse = (V.ereignisse || []).slice().sort((a, b) => a.jahr - b.jahr);
  // Ereignisse bis zum Startjahr der Rechnung (letztes Ist) sind erledigt und standardmäßig ausgeblendet
  const erledigt = R ? ereignisse.filter(e => e.jahr <= R.start).length : 0;
  const sichtbar = ui.alteEreignisse || !R ? ereignisse : ereignisse.filter(e => e.jahr > R.start);
  // Ein Jahr oder alle Jahre, gemeinsam mit dem Cashflow (ui.alleJahre, ui.planJahr)
  const y = jahre.includes(ui.planJahr) ? ui.planJahr : jahre.includes(aktJahr()) ? aktJahr() : jahre[0];
  const einJahr = !ui.alleJahre && y != null;
  const tabelleAlle = `<div class="scroll hoch"><table class="fix1"><tr><th class="l">Konto</th>${jahre.map(j => `<th>${j}${zu(j) ? ' ✓' : ''}</th>`).join('')}</tr>
      ${V.konten.map(k => `<tr><td class="l klick" data-aktion="konto" data-id="${k.id}">${esc(k.name)}<span class="q">${[k.depotwert ? 'Depotwert' : '', excel ? '' : regelText(k)].filter(Boolean).join(' · ')}</span></td>${jahre.map(j => zelle(k, j)).join('')}</tr>`).join('')}
      <tr class="sum"><td class="l">Summe</td>${jahre.map(j => `<td>${eur(summe(j).summe)}</td>`).join('')}</tr>
      <tr class="sum"><td class="l">Davon Depotwert</td>${jahre.map(j => `<td>${eur(summe(j).depot)}</td>`).join('')}</tr>
    </table></div>`;
  const tabelleJahr = () => {
    const vj = jahre.includes(y - 1) ? y - 1 : null, sy = summe(y), sv = vj ? summe(vj) : null, dif = (a, b) => a == null || b == null ? null : a - b;
    // Änderung in € und darunter in %
    const aend = (neu, alt) => { const e = dif(neu, alt), p = Kern.prozentAenderung(alt, neu); return e == null ? '' : eur(e) + (p == null ? '' : `<span class="q">${p > 0 ? '+' : ''}${nf1.format(p * 100)} %</span>`); };
    return `<div class="scroll"><table class="fix1 eng abt"><tr><th class="l">Konto</th><th>${vj ? 'Ende ' + vj + (zu(vj) ? ' ✓' : '') : 'Vorjahr'}</th><th>Ende ${y}${zu(y) ? ' ✓' : ''}</th><th>Änderung</th></tr>
      ${V.konten.map(k => { const a = vj ? stand(k, vj) : { wert: null }, b = stand(k, y), t = k.textwerte && k.textwerte[y];
        return `<tr><td class="l klick" data-aktion="konto" data-id="${k.id}">${esc(k.name)}${b.gerechnet ? `<button class="info" data-aktion="zerlegung" data-id="${k.id}" data-jahr="${y}" title="Berechnung anzeigen" aria-label="Berechnung anzeigen">ⓘ</button>` : ''}<span class="q">${[k.depotwert ? 'Depotwert' : '', excel ? '' : regelText(k)].filter(Boolean).join(' · ')}</span></td>
          <td${a.ist ? ' class="ist"' : ''}>${eur(a.wert)}</td><td${b.ist ? ' class="ist"' : ''}${t ? ` title="${esc(t)}"` : ''}>${eur(b.wert)}${t ? ' *' : ''}</td><td>${aend(b.wert, a.wert)}</td></tr>`; }).join('')}
      <tr class="sum"><td class="l">Summe</td><td>${sv ? eur(sv.summe) : ''}</td><td>${eur(sy.summe)}</td><td>${sv ? aend(sy.summe, sv.summe) : ''}</td></tr>
      <tr class="sum"><td class="l">Davon Depotwert</td><td>${sv ? eur(sv.depot) : ''}</td><td>${eur(sy.depot)}</td><td>${sv ? aend(sy.depot, sv.depot) : ''}</td></tr>
    </table></div>`;
  };
  $('v-plan').innerHTML = `<div class="card">${bereichWahl()}${jahre.length ? `<div class="leiste kompakt">${einJahr ? jahrWahl('plan', y, jahre) : '<b>Alle Jahre</b>'}${seg('alleJahre', [['false', '1 Jahr'], ['true', 'Alle']], ui.alleJahre)}</div>` : ''}
    <p class="klein" style="margin:6px 0 0">Stand zum 31.12. Fett: Ist. * = Notiz.${R ? (einJahr ? ' ⓘ zeigt die Berechnung eines gerechneten Werts (Ereignisse, Rendite, Sparrate, Überschuss).' : ' Gepunktet unterstrichene Werte sind gerechnet: Tippen zeigt die Berechnung.') : ''}</p>${hilfe('planungV', `${R ? `Konten mit Regel rechnet die App ab Ende ${R.start}: Anfang × (1 + Rendite oder Zins) + Sparrate + Überschuss + Rentenpunkte + Ereignisse. Tippe auf ein Konto für Regel und Werte.` : 'Tippe auf ein Konto, um Werte, Notiz und Rendite zu ändern.'}`)}
    <p class="klein" style="margin:8px 0 0">Rendite ${pct(V.rendite)} % · Zins ${pct(V.zinssatz)} % vor Steuer · Steuer ${pct3(V.steuer)} % · Überschuss auf ${esc(V.ueberschussKonto ? kontoName(V.ueberschussKonto) : 'kein Konto')} (Giro behält ${dez(d.einstellungen.giroReserve)} €) · <a class="lnk" data-v="einst">in den Einstellungen ändern</a></p>
    ${R && Kern.alternativVorhanden(d) ? `<div class="leiste" style="margin-top:8px"><span class="klein">Rechnung mit</span>${seg('altRechnung', [['plan', 'Plan'], ['alt', esc(Kern.alternativName(d))]], Kern.alternativAktiv(d) ? 'alt' : 'plan')}</div>` : ''}
    ${R ? '' : `<div class="btns"><button class="b sec" data-aktion="rechnung-an">Vermögen selbst rechnen</button></div>`}</div>
    <div class="card">${V.konten.length ? (einJahr ? tabelleJahr() : tabelleAlle) : '<p class="muted">Noch keine Konten. Importiere das Finanzen-Excel erneut oder lege ein Konto an.</p>'}
    <div class="btns" style="margin-top:12px"><button class="b sec" data-aktion="konto-neu">+ Konto</button></div></div>
    ${R ? `<div class="card"><h2>Ereignisse</h2><p class="klein" style="margin-top:0">Umschichtungen, Auszahlungen und Zuflüsse je Jahr. „Ganzer Stand“ überträgt den Stand des Vorjahres oder eines gewählten Jahres. Ohne Gegenkonto fließt Geld von außen zu oder nach außen ab. Mit Monat wird ein Ereignis zum Monatsanfang gebucht und Zins oder Rendite anteilig gerechnet, ohne Monat zum Jahresende.</p>
      ${erledigt ? `<div class="leiste">${seg('alteEreignisse', [['false', 'Offene'], ['true', 'Alle, auch erledigte (' + erledigt + ')']], ui.alteEreignisse)}</div>` : ''}
      <div class="scroll"><table><tr><th class="l">Jahr</th><th class="l">Ereignis</th><th>Betrag</th></tr>
      ${sichtbar.map(e => `<tr class="klick" data-aktion="ereignis" data-id="${e.id}"><td class="l">${e.jahr}${e.monat ? `<div class="klein muted">${MONATE[e.monat - 1]}</div>` : ''}</td><td class="l">${esc(e.text || '')}${(() => { const t = e.text || '', namen = [e.von, e.nach].filter(Boolean).map(kontoName); return t && namen.every(n => t.includes(n)) ? '' : `<div class="klein muted">${esc(kontoName(e.von) + ' → ' + kontoName(e.nach))}</div>`; })()}</td><td>${e.ganz ? 'ganzer Stand' + (e.standJahr ? ` (Ende ${e.standJahr})` : '') : eur(e.betrag)}</td></tr>`).join('') || '<tr><td class="l muted" colspan="4">Keine</td></tr>'}
      </table></div><div class="btns" style="margin-top:10px"><button class="b sec" data-aktion="ereignis-neu">+ Ereignis</button></div></div>` : ''}`;
}
function rechnungAn() { Kern.rechnungAnschalten(d, aktJahr()); }
function zerlegung(id, y) {
  const R = Kern.vermoegenRechnung(d), k = Kern.konto(d, id), z = R && R.zerlegung[y] && R.zerlegung[y][id]; if (!z) return;
  const zeile = (t, v, fett) => `<tr${fett ? ' class="sum"' : ''}><td class="l">${t}</td><td>${eur2(v)}</td></tr>`;
  dialog(`<h2>${esc(k.name)} · ${y}</h2><table>
    ${zeile('Anfang (Ende ' + (y - 1) + ')', z.anfang || 0)}
    ${z.details.filter(x => x[2]).map(x => zeile(esc(x[0]) + (x[3] === 'ohne' ? ' <span class="muted">(unverzinst)</span>' : x[3] > 1 ? ` <span class="muted">(${MONATE[x[3] - 1]}, ${x[3] - 1} Monate noch verzinst)</span>` : ''), x[1])).join('')}
    ${zeile((k.regel.art === 'zins' ? 'Zinsen nach Steuer ' : 'Rendite ') + dez(Kern.r2(z.satz * 100)) + ' %', z.rendite)}
    ${z.sparrate ? zeile('Sparrate (12 × ' + nf2.format(Kern.anzeigeWert(z.sparrate, 'monat')) + ' €)' + ' <span class="muted">(zum Monatsanfang, anteilig verzinst)</span>', z.sparrate) : ''}
    ${z.ueberschuss ? zeile('Überschuss aus dem Cashflow', z.ueberschuss) : ''}
    ${z.details.filter(x => !x[2]).map(x => zeile(esc(x[0]) + (x[3] === 'monatlich' ? ' <span class="muted">(monatlich, anteilig verzinst)</span>' : x[3] ? ` <span class="muted">(ab ${MONATE[x[3] - 1]}, ${13 - x[3]} Monate verzinst)</span>` : ''), x[1])).join('')}
    ${zeile('Ende ' + y, R.stand[y][id], true)}
    ${Kern.istZahl(Kern.wert(k, y)) ? zeile('zum Vergleich: Planwert', Kern.wert(k, y)) : ''}
  </table><div class="btns" style="margin-top:12px"><button class="b sec" data-aktion="dialog-zu">Schließen</button></div>`);
}
function ereignisStart(id, sicherung) { editorSicherung = sicherung || { daten: JSON.stringify(d), ungespeichert }; ereignisEditor(id); }
function ereignisEditor(id) {
  editorId = id; const e = d.vermoegen.ereignisse.find(x => x.id === id); if (!e) return dialogZu();
  dialog(`<h2>Ereignis bearbeiten</h2>
    <div class="row2"><label class="f"><span>Jahr</span><input data-ev="jahr" inputmode="numeric" value="${e.jahr}"></label><label class="f"><span>Text</span><input data-ev="text" list="dl-ev" autocomplete="off" value="${esc(e.text || '')}">${vorschlagListe('dl-ev', d.vermoegen.ereignisse.map(x => x.text))}</label>
    <label class="f"><span>Von Konto</span>${kontoWahl('data-ev="von"', e.von, 'extern (Zufluss von außen)')}</label><label class="f"><span>Nach Konto</span>${kontoWahl('data-ev="nach"', e.nach, 'extern (Abfluss nach außen)')}</label></div>
    <label class="f"><span>Monat (leer = zum Jahresende, ohne Zins/Rendite im Jahr)</span><select data-ev="monat"><option value="">Jahresende</option>${MONATE.map((n, i) => `<option value="${i + 1}"${e.monat === i + 1 ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
    <label class="check"><input type="checkbox" data-ev="ganz"${e.ganz ? ' checked' : ''}> ganzer Stand des Von-Kontos</label>
    ${e.ganz ? `<label class="f"><span>Stand vom Ende des Jahres (leer = Vorjahr)</span><input data-ev="standJahr" inputmode="numeric" placeholder="${e.jahr - 1}" value="${e.standJahr || ''}"></label>` : `<label class="f"><span>Betrag €</span><input data-ev="betrag" inputmode="decimal" value="${dez(e.betrag)}"></label>`}
    <div class="btns" style="margin-top:12px"><button class="b" data-aktion="ed-speichern">Speichern</button><button class="b sec" data-aktion="dialog-zu">Abbrechen</button></div><details class="mehr"><summary>Mehr</summary><div class="btns"><button class="b sec gefahr" data-aktion="ereignis-loeschen">Löschen</button></div></details>`);
}
function ereignisFeld(el) {
  const f = el.dataset.ev, r = Kern.ereignisSetzen(d, editorId, f, f === 'ganz' ? el.checked : el.value);
  if (r.fehler) return toast(r.fehler); if (r.neuZeichnen) ereignisEditor(editorId);
}
// Stufen „ab Jahr: Satz“ für Rendite und Zins. ziel: 'rendite' | 'zinssatz' (Einstellungen) oder 'konto' (Konto im Editor)
function stufenHtml(ziel, titel, grund) {
  const m = Kern.stufen(d, ziel, editorId) || {}, ys = Object.keys(m).map(Number).sort((a, b) => a - b), frei = [];
  for (let y = aktJahr(); y <= aktJahr() + 40; y++) if (!ys.includes(y)) frei.push(y);
  return `<div class="f" style="grid-column:1/-1"><span>${titel}</span>
    ${ys.map(y => `<div style="display:flex;gap:6px;align-items:center;margin-top:6px"><span class="klein" style="flex:none">ab ${y}</span><input data-stufe="${ziel}" data-jahr="${y}" inputmode="decimal" value="${pct(m[y])}">${PM}<span class="klein" style="flex:none">%</span><button class="b sec" style="flex:none" data-aktion="stufe-weg" data-ziel="${ziel}" data-jahr="${y}" aria-label="entfernen">✕</button></div>`).join('')}
    <div style="display:flex;gap:6px;align-items:center;margin-top:6px"><select id="stufe-jahr-${ziel}" style="width:auto;flex:none">${frei.map(y => `<option${y === aktJahr() + 5 ? ' selected' : ''}>${y}</option>`).join('')}</select><button class="b sec" data-aktion="stufe-neu" data-ziel="${ziel}">+ anderer Satz ab Jahr</button></div>
    <small>${grund}</small></div>`;
}
function stufeNeuZeichnen(ziel) { if (ziel === 'konto') kontoEditor(editorId); else geaendert(); }
function kontoStart(id, sicherung) { editorSicherung = sicherung || { daten: JSON.stringify(d), ungespeichert }; kontoEditor(id); }
function kontoEditor(id) {
  editorId = id; const k = Kern.konto(d, id); if (!k) return dialogZu();
  const jahre = Kern.vermoegenJahre(d), r = k.regel || { art: 'plan' }, regel = Kern.regelKonto(k), R = Kern.vermoegenRechnung(d);
  dialog(`<h2>Konto bearbeiten</h2>
    <label class="f"><span>Name</span><input data-ko="name" value="${esc(k.name)}"></label>
    <label class="f"><span>Notiz</span><input data-ko="notiz" list="dl-ko-notiz" autocomplete="off" value="${esc(k.notiz || '')}">${vorschlagListe('dl-ko-notiz', d.vermoegen.konten.map(x => x.notiz))}</label>
    <label class="check"><input type="checkbox" data-ko="negativ"${k.negativ ? ' checked' : ''}> Negativposten (Kredit, Schulden): Stände ohne Vorzeichen werden als Minus gespeichert</label>
    <div class="row2"><label class="check"><input type="checkbox" data-ko="depotwert"${k.depotwert ? ' checked' : ''}> zählt zum Depotwert</label>
    <label class="f"><span>Entwicklung</span><select data-ko="art"><option value="plan"${r.art === 'plan' ? ' selected' : ''}>feste Werte (wie eingetragen)</option><option value="rendite"${r.art === 'rendite' ? ' selected' : ''}>mit Rendite rechnen (Depot)</option><option value="zins"${r.art === 'zins' ? ' selected' : ''}>mit Zins nach Steuer rechnen (Tagesgeld)</option></select></label></div>
    ${r.art === 'rendite' ? `<div class="row2"><label class="f"><span>Eigene Rendite, % (leer = ${pct(d.vermoegen.rendite)} %)</span><input data-ko="rendite" inputmode="decimal" value="${pct(k.rendite)}"></label><label class="f"><span>Faktor auf die Rendite (z. B. 2 für Krypto)</span><input data-ko="faktor" inputmode="decimal" value="${dez(r.faktor == null ? 1 : r.faktor)}"></label>${stufenHtml('konto', 'Rendite ab einem Jahr', 'Ersetzt ab dem Jahr die Rendite dieses Kontos, z. B. niedrigere Rendite in einigen Jahren. Der Faktor gilt weiter.')}</div>` : ''}
    ${r.art === 'zins' ? `<div class="row2"><label class="f"><span>Eigener Zinssatz, % (leer = ${pct(d.vermoegen.zinssatz)} %)</span><input data-ko="satz" inputmode="decimal" value="${pct(r.satz)}"></label><label class="f"><span>Abzug vom Zinssatz, %-Punkte</span><input data-ko="abzug" inputmode="decimal" value="${pct(r.abzug || 0)}"></label><label class="f"><span>Netto nach Steuer, % vom Zins (leer = ${pct3(1 - (d.vermoegen.steuer || 0))} % aus den Einstellungen)</span><input data-ko="netto" inputmode="decimal" value="${r.netto == null ? '' : pct(r.netto)}"></label></div>${stufenHtml('konto', 'Zinssatz vor Steuer ab einem Jahr', 'Ersetzt ab dem Jahr den Zinssatz dieses Kontos. Abzug und Steuer gelten weiter.')}<p class="klein">Zins nach Steuer ${aktJahr()}: ${dez(Kern.r2(Kern.kontoSatz(d, k, aktJahr()) * 100))} % pro Jahr.</p>` : ''}
    <div class="scroll"><table><tr><th class="l">Ende</th>${regel ? '<th>Sparrate / Monat</th><th>Soll (berechnet)</th>' : ''}<th>Planwert</th><th>Ist</th><th class="l">Notiz</th></tr>
      ${jahre.map(y => { const i = Kern.kontoIst(d, k, y); return `<tr><td class="l">${y}</td>${regel ? `<td><input data-ko="sparrate" data-jahr="${y}" inputmode="decimal" value="${dez(k.sparrate && k.sparrate[y])}"></td><td>${R && y > R.start ? eur(Kern.kontoPlan(d, k, y)) : ''}</td>` : ''}<td><input data-ko="wert" data-jahr="${y}" inputmode="decimal" value="${Kern.wert(k, y) == null ? '' : String(Kern.wert(k, y)).replace('.', ',')}"></td><td>${i == null ? '' : eur(i)}</td><td class="l"><input data-ko="textwert" data-jahr="${y}" list="dl-ko-tw" autocomplete="off" value="${esc((k.textwerte || {})[y] || '')}" style="min-width:12em"></td></tr>`; }).join('')}
    </table></div>${vorschlagListe('dl-ko-tw', d.vermoegen.konten.flatMap(x => Object.values(x.textwerte || {})))}
    <p class="klein">${regel ? `Stände zum 31.12. Die App rechnet ab ${R ? 'Ende ' + R.start : 'dem Startjahr'} selbst. Der Planwert zählt nur im Startjahr als Anfangsstand, solange es dort kein Ist gibt. Spätere Planwerte dienen nur zum Vergleich und dürfen leer bleiben. ` : 'Planwerte zum 31.12., sie sind die Planung für dieses Konto. '}Das Ist trägst du beim Jahresabschluss ein. Änderungen gelten erst mit „Speichern“.</p>
    <div class="btns" style="margin-top:12px"><button class="b" data-aktion="ed-speichern">Speichern</button><button class="b sec" data-aktion="dialog-zu">Abbrechen</button></div><details class="mehr"><summary>Mehr</summary><div class="btns"><button class="b sec gefahr" data-aktion="konto-loeschen">Konto löschen</button></div></details>`);
}
function kontoFeld(el) {
  const f = el.dataset.ko, r = Kern.kontoSetzen(d, editorId, f, f === 'depotwert' || f === 'negativ' ? el.checked : el.value, { jahr: el.dataset.jahr, aktJahr: aktJahr() });
  if (r.fehler) return toast(r.fehler); if (r.meldung) toast(r.meldung); if (r.neuZeichnen) kontoEditor(editorId);
}
// Jahr, für das der eingetragene Rentenwert gilt (ohne Angabe: aktuelles Jahr)
function rwJahr() { const j = d.vermoegen.rentenpunkte.rentenwertJahr; return Kern.istZahl(j) ? j : aktJahr(); }
function renderRente() {
  const rp = d.vermoegen.rentenpunkte, s = Kern.rentenpunkteSumme(d), la = Kern.letztesAbgeschlossen(d), si = la ? Kern.rentenpunkteSumme(d, la) : null;
  $('v-plan').innerHTML = `<div class="card">${bereichWahl()}
    <div class="kpis"><div class="kpi"><b>${punkteText(s.punkte)}</b><span>Rentenpunkte gesamt (Plan)</span></div><div class="kpi"><b>${eur(s.renteMonat)}</b><span>Rente pro Monat aus Käufen, Rentenwert ${rwJahr()}</span></div><div class="kpi"><b>${eur(s.netto)}</b><span>Einzahlung nach Steuererstattung</span></div></div>
    ${si ? `<p class="klein">Bis Ende ${la} (abgeschlossen): ${punkteText(si.punkte)} Punkte, ${eur(si.renteMonat)} Rente pro Monat.</p>` : ''}
    <div class="row2"><label class="f"><span>Rentenwert je Punkt (€ pro Monat)</span><input data-vr="rentenwert" inputmode="decimal" value="${rp.rentenwert == null ? '' : String(rp.rentenwert).replace('.', ',')}"></label>
    <label class="f"><span>Rentenwert gilt für Jahr</span><input data-vr="rentenwertJahr" inputmode="numeric" placeholder="${aktJahr()}" value="${rp.rentenwertJahr == null ? '' : rp.rentenwertJahr}"></label></div>
    ${rp.rentenwert != null && rwJahr() < aktJahr() ? `<p class="klein">Der Rentenwert gilt für ${rwJahr()}. Neuen Wert für ${aktJahr()} eintragen?</p>` : ''}
    <div class="row2"><p class="klein">Käufe bezahlt von ${esc(rp.vonKonto ? kontoName(rp.vonKonto) : '–')}, Steuererstattung auf ${esc(rp.erstattungKonto ? kontoName(rp.erstattungKonto) : '–')} · <a class="lnk" data-v="einst">in den Einstellungen ändern</a></p></div></div>
    ${prognoseRenteHtml()}
    <div class="card"><div class="scroll"><table class="tab-rp"><tr><th class="l">Jahr</th><th class="l">Datum / Text</th><th>Betrag</th><th>Punkte</th><th>€ je Punkt</th><th>Steuererstattung</th><th></th></tr>
      ${rp.kaeufe.map(x => `<tr class="klick${x.ist ? ' ist' : ''}" data-aktion="kauf" data-id="${x.id}"><td class="l">${x.jahr}</td><td class="l">${esc(x.text || '–')}${x.notiz ? `<span class="q">${esc(x.notiz)}</span>` : ''}</td><td>${eur(x.betrag)}</td><td>${punkteText(x.punkte)}</td><td>${x.punkte ? eur(x.betrag / x.punkte) : '–'}</td><td>${eur(x.erstattung)}</td><td>${x.ist ? '<span class="tag ok">Ist</span>' : '<span class="tag">Plan</span>'}</td></tr>`).join('')}
      <tr class="sum"><td class="l" colspan="2">Summe</td><td>${eur(s.betrag)}</td><td>${punkteText(s.punkte)}</td><td></td><td>${eur(s.erstattung)}</td><td></td></tr>
    </table></div>
    <p class="klein">Tippe auf eine Zeile, um den Kauf zu bearbeiten. Die Steuererstattung steht in dem Jahr, in dem sie ankommt. „Ist“ setzt der Jahresabschluss.</p>
    <div class="btns" style="margin-top:12px"><button class="b sec" data-aktion="kauf-neu">+ Kauf</button></div></div>`;
}
const dez = v => v == null ? '' : String(v).replace('.', ',');
function prognoseRenteHtml() {
  const pr = d.vermoegen.rentenpunkte.prognose, e = Kern.rentenpunktePrognose(d, false, aktJahr());
  const ea = Kern.alternativRentenpunkte(d) ? Kern.rentenpunktePrognose(d, true, aktJahr()) : null, an = esc(Kern.alternativName(d));
  const ar = (d.alternativ && d.alternativ.rente) || {}, mitSzenario = Kern.alternativVorhanden(d) || Kern.alternativRentenpunkte(d) || !!(d.alternativ && d.alternativ.name);
  const ende = pr.zieljahr ? 'Ende ' + pr.zieljahr : 'bei Rentenbeginn';
  return `<div class="card"><h2>Rentenpunkte ${ende}</h2>
    <div class="kpis"><div class="kpi"><b>${punkteText(e.summe)}</b><span>Rentenpunkte nach Abschlag</span></div><div class="kpi"><b>${eur(e.renteMonat)}</b><span>Bruttorente pro Monat, Rentenwert ${rwJahr()}</span></div>${e.renteNominal != null ? `<div class="kpi"><b>${eur(e.renteNominal)}</b><span>Bruttorente pro Monat bei Rentenbeginn ${e.zieljahr + 1}, nominal ${dynText()}</span></div>` : ''}</div>
    <div class="row2"><label class="f"><span>Rentenbeginn nach Ende Jahr</span><input data-rpp="zieljahr" inputmode="numeric" value="${pr.zieljahr || ''}"></label>
    <label class="f"><span>Punkte laut Rentenauskunft</span><input data-rpp="auskunft" inputmode="decimal" value="${dez(pr.auskunft)}"></label></div>
    <div class="scroll"><table><tr><th class="l">Weitere Beitragspunkte bis Rentenbeginn</th><th>Punkte</th></tr>
      ${(pr.weitere || []).map(x => `<tr class="klick" data-aktion="weitere" data-id="${x.id}"><td class="l">${esc(x.text || '–')}${x.alternativ ? ` <span class="tag">nur ${an}</span>` : ''}${x.notiz ? `<span class="q">${esc(x.notiz)}</span>` : ''}</td><td>${punkteText(x.punkte)}</td></tr>`).join('') || '<tr><td class="l muted" colspan="2">Keine</td></tr>'}
    </table></div>
    <div class="btns" style="margin:8px 0 12px"><button class="b sec" data-aktion="weitere-neu">+ Beitragspunkte</button></div>
    <div class="row2"><label class="f"><span>Abschlag: Monate vor Regelaltersgrenze</span><input data-rpp="abschlagMonate" inputmode="numeric" value="${dez(pr.abschlagMonate)}"></label>
    <label class="f"><span>Abschlag je Monat, %</span><input data-rpp="abschlagProzent" inputmode="decimal" value="${dez(Kern.r2(pr.abschlagProzent * 1e4) / 100)}"></label></div>
    ${(() => { const dy = pr.dynamik || {}; return `<div class="row2"><label class="f"><span>Rentenwert steigt bis Rentenbeginn</span><select data-rpd="art"><option value="inflation"${!dy.art || dy.art === 'inflation' ? ' selected' : ''}>mit Inflation</option><option value="inflationPlus"${dy.art === 'inflationPlus' ? ' selected' : ''}>Inflation ± %-Punkte</option><option value="prozent"${dy.art === 'prozent' ? ' selected' : ''}>um % pro Jahr</option></select></label>
    <label class="f"><span>% pro Jahr bzw. ± zur Inflation</span><span class="pmw"><input data-rpd="prozent" inputmode="decimal" placeholder="z. B. 0,5 oder -0,5" value="${Kern.istZahl(dy.prozent) ? dez(Kern.r2(dy.prozent * 100)) : ''}">${PM}</span></label></div>`; })()}
    ${mitSzenario ? `<h3 style="margin:14px 0 4px;font-size:15px">${an}</h3><div class="row2"><label class="f"><span>Rentenbeginn nach Ende Jahr</span><input data-rpa="zieljahr" inputmode="numeric" placeholder="${pr.zieljahr || ''}" value="${Kern.istZahl(ar.zieljahr) ? ar.zieljahr : ''}"></label>
    <label class="f"><span>Abschlag: Monate vor Regelaltersgrenze</span><input data-rpa="abschlagMonate" inputmode="numeric" placeholder="${dez(pr.abschlagMonate)}" value="${Kern.istZahl(ar.abschlagMonate) ? ar.abschlagMonate : ''}"></label></div><p class="klein" style="margin-top:0">Leer = wie oben.</p>` : ''}
    <table><tr><td class="l">Rentenauskunft</td><td>${punkteText(e.auskunft)}</td></tr><tr><td class="l">+ gekaufte Punkte${pr.zieljahr ? ' bis ' + pr.zieljahr : ''}</td><td>${punkteText(e.gekauft)}</td></tr><tr><td class="l">+ weitere Beitragspunkte</td><td>${punkteText(e.weitere)}</td></tr>
      <tr class="sum"><td class="l">Summe vor Abschlag</td><td>${punkteText(e.vorAbschlag)}</td></tr><tr><td class="l">− Abschlag ${dez(Kern.r2(e.abschlag * 100))} %</td><td>${punkteText(e.vorAbschlag - e.summe)}</td></tr>
      <tr class="sum"><td class="l">Rentenpunkte ${ende}</td><td>${punkteText(e.summe)}</td></tr>
      ${ea ? `<tr><td class="l">${an}: Rentenpunkte ${ea.zieljahr ? 'Ende ' + ea.zieljahr : ''}${ea.abschlag !== e.abschlag ? ` (Abschlag ${dez(Kern.r2(ea.abschlag * 100))} %)` : ''}</td><td>${punkteText(ea.summe)}</td></tr><tr><td class="l">${an}: Bruttorente pro Monat, Rentenwert ${rwJahr()}</td><td>${eur(ea.renteMonat)}</td></tr>${ea.renteNominal != null ? `<tr><td class="l">${an}: Bruttorente bei Rentenbeginn ${ea.zieljahr + 1}, nominal</td><td>${eur(ea.renteNominal)}</td></tr>` : ''}` : ''}</table></div>`;
}
function dynText() { const dy = d.vermoegen.rentenpunkte.prognose.dynamik || {}, p = dez(Kern.r2((dy.prozent || 0) * 100)); return dy.art === 'prozent' ? `mit ${p} % pro Jahr` : dy.art === 'inflationPlus' ? `mit Inflation ${(dy.prozent || 0) >= 0 ? '+' : ''}${p} %` : 'mit Inflation'; }
function weitereStart(id, sicherung) { editorSicherung = sicherung || { daten: JSON.stringify(d), ungespeichert }; weitereEditor(id); }
function weitereEditor(id) {
  editorId = id; const x = (d.vermoegen.rentenpunkte.prognose.weitere || []).find(k => k.id === id); if (!x) return dialogZu();
  dialog(`<h2>Beitragspunkte bearbeiten</h2>
    <div class="row2"><label class="f"><span>Text</span><input data-rpw="text" list="dl-rpw" autocomplete="off" value="${esc(x.text || '')}">${vorschlagListe('dl-rpw', d.vermoegen.rentenpunkte.prognose.weitere.map(w => w.text))}</label><label class="f"><span>Punkte</span><input data-rpw="punkte" inputmode="decimal" value="${dez(x.punkte)}"></label></div>
    <label class="f"><span>Kommentar</span><textarea data-rpw="notiz" rows="3">${esc(x.notiz || '')}</textarea></label>
    <label class="f" style="display:flex;gap:8px;align-items:center"><input type="checkbox" style="width:auto;flex:none" data-rpw="alternativ"${x.alternativ ? ' checked' : ''}><span>nur im Szenario „${esc(Kern.alternativName(d))}“</span></label>
    <div class="btns" style="margin-top:12px"><button class="b" data-aktion="ed-speichern">Speichern</button><button class="b sec" data-aktion="dialog-zu">Abbrechen</button></div><details class="mehr"><summary>Mehr</summary><div class="btns"><button class="b sec gefahr" data-aktion="weitere-loeschen">Löschen</button></div></details>`);
}
function kaufStart(id, sicherung) { editorSicherung = sicherung || { daten: JSON.stringify(d), ungespeichert }; kaufEditor(id); }
function kaufEditor(id) {
  editorId = id; const x = d.vermoegen.rentenpunkte.kaeufe.find(k => k.id === id); if (!x) return dialogZu();
  const feld = (f, label, dezimal) => `<label class="f"><span>${label}</span><input data-rp="${f}" data-id="${x.id}"${dezimal ? ' inputmode="decimal"' : ''} value="${x[f] == null ? '' : esc(dezimal ? String(x[f]).replace('.', ',') : String(x[f]))}"></label>`;
  dialog(`<h2>Rentenpunkte-Kauf bearbeiten</h2>
    ${x.ist ? '<p class="hinweis">Ist-Wert aus dem Jahresabschluss. Änderungen hier korrigieren das Ist direkt.</p>' : ''}
    <div class="row2">${feld('jahr', 'Jahr', true)}${feld('text', 'Datum / Text')}</div>
    <div class="row2">${feld('betrag', 'Betrag €', true)}${feld('punkte', 'Gekaufte Rentenpunkte', true)}</div>
    <div class="row2">${feld('erstattung', 'Steuererstattung €', true)}<label class="f"><span>€ je Punkt</span><input disabled data-rp-preis value="${Kern.preisJePunkt(x) == null ? '' : nf2.format(Kern.preisJePunkt(x))}"></label></div>
    <label class="f"><span>Kommentar</span><textarea data-rp="notiz" data-id="${x.id}" rows="3">${esc(x.notiz || '')}</textarea></label>
    <div class="btns" style="margin-top:12px"><button class="b" data-aktion="ed-speichern">Speichern</button><button class="b sec" data-aktion="dialog-zu">Abbrechen</button></div><details class="mehr"><summary>Mehr</summary><div class="btns"><button class="b sec gefahr" data-aktion="kauf-loeschen" data-id="${x.id}">Kauf löschen</button></div></details>`);
}
function rpFeld(el) {
  const r = Kern.kaufSetzen(d, el.dataset.id, el.dataset.rp, el.value); if (r.fehler) return toast(r.fehler);
  const x = d.vermoegen.rentenpunkte.kaeufe.find(k => k.id === el.dataset.id), pr = $('dialog-inhalt').querySelector('[data-rp-preis]');
  if (x && pr) pr.value = Kern.preisJePunkt(x) == null ? '' : nf2.format(Kern.preisJePunkt(x));
}
function vermoegenAbschlussHtml(y) {
  const jd = d.jahre[y] || {};
  if (!d.vermoegen.konten.length && !Kern.kaeufeJahr(d, y).length) return '';
  if (jd.status === 'abgeschlossen') {
    if (!jd.vermoegen) return `<div class="card"><h2>Vermögen zum 31.12.${y}</h2><p class="muted">Beim Abschluss wurde kein Vermögen erfasst. Öffne das Jahr wieder, um die Stände nachzutragen.</p></div>`;
    const st = Kern.vermoegenAbschlussStand(d, y);
    return `<div class="card"><h2>Vermögen zum 31.12.${y}</h2><p>Ist ${eur(st.ist)} (Depotwert ${eur(st.depot)}), Plan ${eur(st.plan)}. Abweichung ${eur(st.ist - st.plan)}.</p></div>`;
  }
  const v = Kern.vermoegenAbschlussVorschlag(d, y);
  const sp = v.konten.reduce((s, k) => s + (k.plan || 0), 0), si = v.konten.reduce((s, k) => s + (k.ist || 0), 0);
  const zeile = k => {
    const folge = k.abweichung ? `<tr class="folge"><td class="l" colspan="3"><select data-av="fort" data-id="${k.id}" aria-label="Folgejahre"><option value="nein"${k.fort === 'nein' ? ' selected' : ''}>Folgejahre unverändert</option><option value="differenz"${k.fort === 'differenz' ? ' selected' : ''}>Differenz übernehmen</option><option value="rendite"${k.fort === 'rendite' ? ' selected' : ''}>Differenz mit Rendite</option></select></td></tr>` : '';
    return `<tr><td class="l">${esc(k.name)}${k.prognose != null && !k.bestaetigt ? '<span class="q">aus Monatscheck</span>' : ''}</td><td>${eur(k.plan)}</td><td>${istFeld(`data-av="ist" data-id="${k.id}"`, k.ist == null ? '' : String(k.ist).replace('.', ','), k.bestaetigt || k.ist == null, 'vermoegen', k.id)}</td></tr>${folge}`;
  };
  // Konten ohne Plan für das Jahr lassen sich ebenfalls erfassen; leer stehen sie eingeklappt darunter
  const mit = v.konten.filter(k => k.plan != null || k.ist != null), ohne = v.konten.filter(k => k.plan == null && k.ist == null);
  // Filter nur für Cashflow (ohne Protokolleintrag, Protokoll geändert) gelten hier als „Alle“
  const vf = ['alle', 'abweichung', 'offen'].includes(ui.abschlussFilter) ? ui.abschlussFilter : 'alle';
  const gefiltert = vf !== 'alle', fm = Kern.abschlussFiltern(mit, vf), offen = Kern.abschlussFiltern(mit, 'offen').length;
  const zeilen = fm.map(zeile).join('') || '<tr><td class="l muted" colspan="3">Kein Konto für diesen Filter.</td></tr>';
  const ohneZeilen = gefiltert ? '' : ohne.map(zeile).join('');
  const filter = seg('abschlussFilter', [['alle', 'Alle'], ['abweichung', `Abweichungen (${Kern.abschlussFiltern(mit, 'abweichung').length})`], ['offen', `noch nicht bestätigt (${offen})`]], vf);
  const kaeufe = v.kaeufe.map(x => { const c = x.bestaetigt ? ' class="ok"' : ' class="vs"'; return `<tr><td class="l">${esc(x.text || String(x.jahr))}<span class="q">Plan ${eur(x.planBetrag)} · ${punkteText(x.planPunkte)} Punkte</span></td>
    <td><input${c} data-av="betrag" data-id="${x.id}" inputmode="decimal" value="${String(x.betrag).replace('.', ',')}"></td><td><input${c} data-av="punkte" data-id="${x.id}" inputmode="decimal" value="${String(x.punkte).replace('.', ',')}"></td><td><input${c} data-av="erstattung" data-id="${x.id}" inputmode="decimal" value="${String(x.erstattung).replace('.', ',')}"></td></tr>`; }).join('');
  return `<div class="card"><h2>Vermögen zum 31.12.${y}</h2><div class="leiste kompakt">${filter}</div>
    <p class="klein">Trage die Kontostände zum Jahresende ein. Blasse Felder sind Vorschläge.</p>${hilfe('abschlussV', `Blasse Felder sind Vorschläge (Prognose aus dem Monatscheck, sonst Plan) und folgen dem Monatscheck, bis du sie änderst oder mit ✓ bestätigst. Gerechnete Konten (Rendite oder Zins) starten danach automatisch vom Ist. Bei Konten mit festen Werten wählst du unter dem Konto, ob die Folgejahre um die Differenz verschoben werden, auf Wunsch samt Rendite. Konten ohne Plan für ${y} trägst du unter „Weitere Konten“ ein.`)}
    ${vf === 'offen' && offen ? `<div class="btns" style="margin-bottom:8px"><button class="b sec" data-aktion="ab-alle-bestaetigen" data-teil="vermoegen">Alle ${offen} Vorschläge bestätigen</button></div>` : ''}
    <div class="scroll"><table class="fix1 abt"><tr><th class="l">Konto</th><th>Plan</th><th>Ist</th></tr>${zeilen}</table></div>
    ${ohneZeilen ? `<details class="mehr"><summary>Weitere Konten ohne Plan für ${y} (${ohne.length})</summary><div class="scroll"><table class="fix1 abt"><tr><th class="l">Konto</th><th>Plan</th><th>Ist</th></tr>${ohneZeilen}</table></div></details>` : ''}
    ${kaeufe && !gefiltert ? `<h2 style="margin-top:16px">Rentenpunkte ${y}</h2><div class="scroll"><table><tr><th class="l">Kauf</th><th>Betrag</th><th>Punkte</th><th>Steuererstattung</th></tr>${kaeufe}</table></div>` : ''}
    <div class="sumleiste"><span>Summe aller Konten</span><span>Plan <b>${eur(sp)}</b></span><span>Ist <b>${eur(si)}</b></span></div>
    <p class="klein">Wird mit „Jahr ${y} abschließen“ unten gespeichert.</p></div>`;
}
// Ist-Feld im Abschluss: Vorschläge blass mit ✓ zum Bestätigen, eigene Eingaben kräftig
const istFeld = (attr, wert, bestaetigt, teil, id) => `<span class="istfeld"><input class="${bestaetigt ? 'ok' : 'vs'}" ${attr} inputmode="decimal" value="${wert}" aria-label="${bestaetigt ? 'eingetragen' : 'Vorschlag'}">${bestaetigt ? '' : `<button class="ok-knopf" data-aktion="ab-bestaetigen" data-teil="${teil}" data-id="${id}" title="Vorschlag bestätigen" aria-label="Vorschlag bestätigen">✓</button>`}</span>`;
// Hat die Position eine gespeicherte Regel, die nach Jahr y weiterläuft?
const regelAb = (id, y) => Kern.regelNachJahr(d, id, y);
function regelInfo(id, jahr, imEditor) {
  const p = Kern.position(d, id); if (!p) return;
  const imAbschluss = !imEditor && ui.view === 'wechsel', alle = p.regeln || [], ein = imEditor ? edEinheit : ui.einheit;
  // Mit Jahr: nur die Regel dieses Jahres (im Abschluss: die Regeln ab dem Folgejahr), die übrigen einblendbar
  const passend = Kern.regelnFuerJahr(d, p, jahr, imAbschluss);
  const zeilen = l => `<table>${l.map(r => `<tr><td class="l">${r.art === 'formel' ? 'ƒ' : '↻'} ${esc(Kern.regelText(r, d, ein))}</td><td class="l klein">${r.art === 'formel' ? 'immer automatisch' : AUSF[r.ausfuehrung] || AUSF.auto}</td><td><button class="b sec" data-aktion="${imEditor ? 'popup-regel-laden' : 'regel-bearbeiten'}" data-id="${p.id}" data-ab="${r.ab}" aria-label="bearbeiten">✎</button></td></tr>`).join('')}</table>`;
  const rest = alle.filter(r => !passend.includes(r));
  const kopf = `<h2>${jahr && !imAbschluss ? `Regel ${jahr}` : 'Regeln'}: ${esc(p.name)}</h2>`;
  if (imEditor) return popup(`${kopf}
    ${passend.length ? zeilen(passend) : `<p class="klein">Für ${jahr} gilt keine Regel.</p>`}
    ${alle.length > passend.length ? `<details class="mehr"><summary>Alle Regeln anzeigen (${alle.length})</summary>${zeilen(alle)}</details>` : ''}
    ${edZiel === 'alt' ? szenarioHerkunftHtml(p) : ''}
    <p class="klein">✎ lädt die Regel in die Felder „Ab einem Jahr“. Dort änderst du sie und tippst auf „Anwenden“.</p>
    <div class="btns"><button class="b sec" data-aktion="popup-zu">Schließen</button></div>`);
  dialog(`${kopf}
    ${passend.length ? zeilen(passend) : `<p class="klein">Für ${jahr} gilt keine Regel.</p>`}
    ${rest.length ? `<details class="mehr"><summary>Alle Regeln anzeigen (${alle.length})</summary>${zeilen(alle)}</details>` : ''}
    ${!imAbschluss && ui.eingabe === 'alt' ? szenarioHerkunftHtml(p) : ''}
    ${imAbschluss ? '<p class="klein">„nach Regel“ nimmt das Ist als Ausgangswert und rechnet die Folgejahre mit diesen Regeln neu. Beginnt eine Regel im Folgejahr, bleibt ihr Startwert stehen.</p>' : ''}
    <p class="klein">✎ öffnet die Position mit der Regel in den Feldern „Ab einem Jahr“. Dort änderst du sie und tippst auf „Anwenden“.</p>
    <div class="btns"><button class="b" data-aktion="regel-bearbeiten" data-id="${p.id}">Position öffnen</button><button class="b sec" data-aktion="dialog-zu">Schließen</button></div>`);
}
// Im Szenario-Modus: woher die Szenario-Werte der Position kommen (es gibt keine eigenen Szenario-Regeln)
function szenarioHerkunftHtml(p) {
  const an = esc(Kern.alternativName(d)), l = Kern.alternativHerkunft(p), j = b => b.von === b.bis ? b.von : `${b.von}–${b.bis}`;
  const zeilen = l.map(b => `<li>${j(b)}: ${b.art === 'formel' ? 'ƒ von der Formel berechnet, mit den Szenario-Werten der Quellen' : 'eigene Szenario-Werte (von Hand eingetragen oder fortgeschrieben). Regeln und Formeln ändern sie nicht.'}</li>`).join('');
  return `<div class="szband" style="font-weight:400">◆ <b>Im Szenario „${an}“</b>${l.length ? `<ul style="margin:6px 0 0 18px;padding:0">${zeilen}<li>Übrige Jahre: wie im Plan.</li></ul>` : ': keine eigenen Werte, die Position folgt dem Plan.'}
    <div class="klein" style="margin-top:6px">Das Szenario hat keine eigenen Regeln. „Ab einem Jahr“ im Szenario schreibt die Werte einmal fort; danach stehen sie als eigene Werte da.</div></div>`;
}
// Kleines Fenster über einem offenen Dialog (der Dialog bleibt erhalten)
function popup(html) { popupZu(); const o = document.createElement('div'); o.id = 'popup'; o.innerHTML = `<div class="popup-karte">${html}</div>`; o.addEventListener('click', ev => { if (ev.target === o) popupZu(); }); document.body.appendChild(o); }
function popupZu() { const o = $('popup'); if (o) o.remove(); }
function regelnInflation() {
  const l = Kern.inflationsRegeln(d), ab = Kern.erstesOffenesJahr(d);
  dialog(`<h2>Positionen mit Regel neu berechnen</h2><p>Diese Positionen haben eine Regel mit Inflation. Sie werden ab ${ab} mit den aktuellen Inflationswerten neu gerechnet:</p>
    <table>${l.map(p => `<tr><td class="l">${esc(p.name)}</td><td class="l klein">${p.regeln.filter(r => r.art === 'inflation' || r.art === 'inflationPlus').map(r => esc(Kern.regelText(r, d, ui.einheit))).join('<br>')}</td></tr>`).join('')}</table>
    <div class="btns"><button class="b" data-aktion="regeln-inflation-ok">Neu berechnen</button><button class="b sec" data-aktion="dialog-zu">Abbrechen</button></div>`);
}
function renderWechsel() {
  const jahre = Kern.jahresListe(d);
  if (!ui.abschlussJahr || !jahre.includes(ui.abschlussJahr)) ui.abschlussJahr = standardAbschlussJahr();
  const y = ui.abschlussJahr, jd = d.jahre[y] || {}, zu = jd.status === 'abgeschlossen';
  let abschluss, knoepfe = '';
  if (!y) abschluss = '<p class="muted">Kein Jahr zum Abschließen.</p>';
  else if (zu) {
    const pl = Kern.jahresSumme(d, y, 'planStand'), is = Kern.jahresSumme(d, y, 'ist'), sz = Kern.szenarioJahrUeberschuss(d, y);
    abschluss = `<p>Jahr ${y} ist abgeschlossen am ${datum(jd.abgeschlossenAm)}. Überschuss pro Monat: Plan ${eur(pl.uebrigMonat)}, Ist ${eur(is.uebrigMonat)}${sz ? `, ◆ Szenario „${esc(sz.name)}“ ${eur(sz.uebrigMonat)}` : ''}.</p>
      <div class="btns"><button class="b" data-aktion="report" data-jahr="${y}">Report erzeugen</button>${Kern.letztesAbgeschlossen(d) === y ? `<button class="b sec" data-aktion="jahr-oeffnen">Wieder öffnen (späte Korrektur)</button>` : ''}<button class="b sec" data-aktion="view-plan-jahr" data-jahr="${y}">Plan und Ist ansehen</button></div>`;
  } else {
    const an = Kern.abschlussAnsicht(d, y);
    const psa = Kern.planStandAbweichungen(d, y), ps = jd.planStand;
    const psHinweis = psa.length ? `<div class="hinweis"><b>Plan ${y} wurde seit der Festschreibung${ps.datum ? ` am ${datum(ps.datum)}` : ''} geändert.</b> Der Abschluss vergleicht mit dem festgeschriebenen Plan. ${psa.length === 1 ? 'Diese Position weicht' : `Diese ${psa.length} Positionen weichen`} ab (festgeschrieben → aktuell, ${einh()}):
      <ul style="margin:6px 0 6px 18px;padding:0">${psa.map(x => `<li>${esc(x.name)}: ${x.stand == null ? 'fehlt' : eur(anz(x.stand))} → ${x.plan == null ? 'leer' : eur(anz(x.plan))}</li>`).join('')}</ul>
      War das eine Korrektur, übernimm den aktuellen Plan in den festgeschriebenen Stand.<div class="btns"><button class="b" data-aktion="planstand-abgleichen">Festgeschriebenen Plan korrigieren</button></div></div>` : '';
    const qText = { protokoll: 'aus Protokoll', plan: 'Plan', prognose: 'letzte Prognose', 'plan-ohne-eintrag': 'Plan, kein Protokolleintrag' };
    const { ein, aus, einPlan: einP, ausPlan: ausP } = an.summe;
    const fz = Kern.abschlussFiltern(an.zeilen, ui.abschlussFilter), gefiltert = ui.abschlussFilter !== 'alle';
    const zeilen = d.gruppen.map(g => {
      const l = fz.filter(x => x.gruppe === g.id); if (!l.length) return '';
      const sp = an.gruppen[g.id].plan, si = an.gruppen[g.id].ist;
      return `<tr class="gr"><td class="l">${esc(g.name)}</td><td colspan="2"></td></tr>` + l.map(x => {
        const v = x.ist, abw = x.abweichung, fort = x.fort;
        const folge = abw ? `<tr class="folge"><td class="l" colspan="3"><select data-ab="fort" data-id="${x.id}" aria-label="Folgejahre"><option value="nein"${fort === 'nein' ? ' selected' : ''}>Folgejahre unverändert</option><option value="differenz"${fort === 'differenz' ? ' selected' : ''}>Differenz übernehmen</option><option value="inflation"${fort === 'inflation' ? ' selected' : ''}>ab Ist mit Inflation</option>${x.regel ? `<option value="regel"${fort === 'regel' ? ' selected' : ''}>nach Regel</option>` : ''}</select>${x.regel ? `<button class="info" data-aktion="regel-info" data-id="${x.id}" data-jahr="${y}" aria-label="Regeln anzeigen">ⓘ</button>` : ''}</td></tr>` : '';
        return `<tr${x.quelle === 'plan-ohne-eintrag' ? ' class="mark"' : ''}><td class="l">${esc(x.name)}<span class="q">${qText[x.quelle]}${x.quelle === 'protokoll' && x.plan != null ? ' · Plan ' + eur(anz(x.plan)) : ''}</span>${x.szenario != null ? `<span class="q alt">◆ Szenario: ${eur(anz(x.szenario))}</span>` : ''}</td><td>${eur(anz(x.plan))}</td>
          <td>${istFeld(`data-ab="ist" data-id="${x.id}"`, eingabeWert(v), x.bestaetigt, 'cashflow', x.id)}</td></tr>${x.protokollGeaendert ? `<tr class="folge"><td class="l" colspan="3"><span class="neu">Protokoll jetzt: ${eur(anz(x.vorschlag))}</span> <button class="b sec klein-knopf" data-aktion="ab-protokoll" data-id="${x.id}">Übernehmen</button></td></tr>` : ''}${folge}`;
      }).join('') + `<tr class="sum"><td class="l">${gefiltert ? 'Summe aller Positionen' : 'Summe'}</td><td>${eur(anz(sp))}</td><td>${eur(anz(si))}</td></tr>`;
    }).join('') || '<tr><td class="l muted" colspan="3">Keine Position für diesen Filter.</td></tr>';
    const offen = Kern.abschlussFiltern(an.zeilen, 'offen').length, pgN = Kern.abschlussFiltern(an.zeilen, 'protokoll-geaendert').length;
    const filter = seg('abschlussFilter', [['alle', 'Alle'], ['abweichung', `Abweichungen (${Kern.abschlussFiltern(an.zeilen, 'abweichung').length})`], ['ohne-protokoll', `ohne Protokolleintrag (${Kern.abschlussFiltern(an.zeilen, 'ohne-protokoll').length})`], ['offen', `noch nicht bestätigt (${offen})`]].concat(pgN || ui.abschlussFilter === 'protokoll-geaendert' ? [['protokoll-geaendert', `Protokoll geändert (${pgN})`]] : []), ui.abschlussFilter);
    abschluss = `<div class="leiste">${seg('einheit', [['monat', 'pro Monat'], ['jahr', 'pro Jahr']], ui.einheit)}</div>${psHinweis}<div class="leiste kompakt">${filter}</div>
      <p class="klein">Werte ${einh()}. Blasse Felder sind Vorschläge, kräftige hast du eingetragen.</p>${hilfe('abschluss', `Gespeichert werden Jahreswerte. Blasse Felder sind Vorschläge (Protokollsummen, letzte Prognose oder Plan). Sie folgen weiter dem Monatscheck, bis du sie änderst oder mit ✓ bestätigst. Kräftige Felder hast du eingetragen; sie bleiben stehen. Ändert sich danach die Protokollsumme, steht darunter „Protokoll jetzt“ zum Übernehmen. Bei einer Abweichung wählst du unter der Position, ob die Folgejahre angepasst werden: „Differenz übernehmen“ verschiebt die geplanten Werte um dieselbe Differenz, „ab Ist mit Inflation“ schreibt sie neu fort, „nach Regel“ rechnet ab Ist mit der gespeicherten Regel (ⓘ zeigt sie). Der Entwurf wird mit der Daten-Datei gespeichert.`)}
      ${ui.abschlussFilter === 'offen' && offen ? `<div class="btns" style="margin-bottom:8px"><button class="b sec" data-aktion="ab-alle-bestaetigen" data-teil="cashflow">Alle ${offen} Vorschläge bestätigen</button></div>` : ''}
      <div class="scroll"><table class="fix1 abt"><tr><th class="l">Position</th><th>Plan</th><th>Ist</th></tr>${zeilen}</table></div>
      <div class="sumleiste"><span>Überschuss pro Monat</span><span>Plan <b>${eur(Kern.anzeigeWert(einP - ausP, 'monat'))}</b></span><span>Ist <b>${eur(Kern.anzeigeWert(ein - aus, 'monat'))}</b></span>${an.szenario ? `<span style="color:var(--accent)">◆ ${esc(an.szenario.name)} <b>${eur(an.szenario.uebrigMonat)}</b></span>` : ''}</div>
`;
    knoepfe = `<div class="card"><h2>Abschließen</h2><p class="klein">Speichert die Ist-Werte von Cashflow${d.vermoegen.konten.length ? ', Vermögen und Rentenpunkten' : ''} für ${y}.${d.vermoegen.konten.length ? ' Prüfe vorher beide Reiter, Cashflow und Vermögen.' : ''}</p><div class="btns"><button class="b" data-aktion="abschliessen">Jahr ${y} abschließen</button><button class="b sec" data-aktion="report" data-jahr="${y}">Report (Zwischenstand)</button><button class="b sec" data-aktion="entwurf-zurueck">Vorschläge neu laden</button></div></div>`;
  }
  // Planung
  const kandidaten = Kern.planungsJahre(d);
  if (!ui.planungJahr || !kandidaten.includes(ui.planungJahr)) ui.planungJahr = Kern.standardPlanungsJahr(d, aktJahr());
  const py = ui.planungJahr;
  let planung = '<p class="muted">Kein Jahr zum Planen.</p>';
  if (py) {
    const pv = Kern.planungsVergleich(d, py), pj = d.jahre[py] || {};
    const markiert = pv.filter(x => x.markiert).length;
    const liste = ui.nurMarkiert ? pv.filter(x => x.markiert) : pv;
    planung = `<div class="leiste">${jahrWahl('planung', py, kandidaten)}${seg('nurMarkiert', [['false', 'Alle'], ['true', 'Nur markierte (' + markiert + ')']], ui.nurMarkiert)}${seg('einheit', [['monat', 'pro Monat'], ['jahr', 'pro Jahr']], ui.einheit)}</div>
      <p class="klein">Werte ${einh()}. Basis ist das ${pv[0] && pv[0].basisArt === 'ist' ? 'Ist' : 'Plan'} ${py - 1}. ${jahrStatus(py)}</p>${hilfe('folgejahr', `Markiert: Plan weicht um mehr als ${Math.round(d.einstellungen.schwelleProzent * 100)} % und mehr als ${eur(d.einstellungen.schwelleBetrag)} von der Basis ab. „Plan ändern“ setzt den Wert aus „+ Inflation“ nur für ${py}. Für die Folgejahre nutzt du die Position in der Planung („ab Jahr …“). Positionen mit ƒ rechnet eine Formel; sie sind hier nur lesbar und rechnen nach jeder Änderung ihrer Quellen sofort neu.`)}
      <div class="scroll"><table class="fix1"><tr><th class="l">Position</th><th>Basis ${py - 1}</th><th>+ Inflation</th><th>Plan ${py}</th><th></th></tr>
      ${d.gruppen.map(g => { const l = liste.filter(x => x.gruppe === g.id); return l.length ? `<tr class="gr"><td class="l">${esc(g.name)}</td><td colspan="4"></td></tr>` + l.map(x => `<tr${x.markiert ? ' class="mark"' : ''}><td class="l">${esc(x.name)}${x.grund ? `<span class="q">${esc(x.grund)}</span>` : ''}</td><td>${eur(anz(x.basis))}</td><td>${eur(anz(x.vorschlag))}</td>
        <td>${x.formel ? `<input readonly tabindex="-1" style="opacity:.6" value="${eingabeWert(x.plan)}" aria-label="per Formel berechnet">` : `<input data-pl="plan" data-id="${x.id}" inputmode="decimal" value="${eingabeWert(x.plan)}">`}</td>
        <td>${x.formel ? `<button class="info" data-aktion="regel-info" data-id="${x.id}" data-jahr="${py}" title="Formel anzeigen" aria-label="Formel anzeigen">ƒ</button>` : x.vorschlag != null ? `<button class="b sec" style="padding:4px 8px;font-size:13px" data-aktion="pl-vorschlag" data-id="${x.id}" data-wert="${x.vorschlag}" title="Wert aus „+ Inflation“ als Plan ${py} setzen">← Plan ändern</button>` : ''}</td></tr>`).join('') : ''; }).join('')}
      </table></div>
      <div class="btns" style="margin-top:12px"><button class="b" data-aktion="festschreiben">Plan ${py} festschreiben</button><button class="b sec" data-aktion="neue-position">+ Position</button><button class="b sec" data-aktion="view-plan-jahr" data-jahr="${py}">Alle Jahre der Positionen bearbeiten</button></div>`;
  }
  // Zwei Unterseiten: Abschluss (Cashflow, Vermögen, Rentenpunkte, Knopf am Ende) und Planung
  if (!ui.wechselTeil) ui.wechselTeil = y && !zu ? 'abschluss' : 'planen';
  const teil = `<div class="leiste" style="margin:0 0 10px">${seg('wechselTeil', [['abschluss', 'Jahr abschließen'], ['planen', 'Folgejahr vorbereiten']], ui.wechselTeil)}</div>`;
  // Abschluss in zwei Reitern wie im Monatscheck: Cashflow und Vermögen (nur wenn es Konten oder Rentenpunkte-Käufe gibt)
  const vHtml = y ? vermoegenAbschlussHtml(y) : '';
  if (!vHtml || !ui.abschlussTeil) ui.abschlussTeil = 'cashflow';
  const aKopf = y ? `<div class="leiste" style="margin:0 0 10px">${jahrWahl('abschluss', y, abschlussJahre())}${vHtml ? seg('abschlussTeil', [['cashflow', 'Cashflow'], ['vermoegen', 'Vermögen']], ui.abschlussTeil) : ''}</div>` : '';
  $('v-wechsel').innerHTML = teil + (ui.wechselTeil === 'abschluss'
    ? aKopf + (ui.abschlussTeil === 'vermoegen' ? vHtml : `<div class="card"><h2 style="margin:0">Cashflow ${y || ''}</h2>${abschluss}</div>`) + knoepfe
    : `<div class="card"><h2>Folgejahr vorbereiten</h2>${planung}</div>`);
}
function abschliessen() {
  const y = ui.abschlussJahr, vorb = Kern.abschlussVorbereiten(d, y, aktJahr());
  for (const f of vorb.fragen) if (!confirm(f)) return;
  Kern.abschlussAusfuehren(d, vorb, heute());
  ui.planungJahr = y + 1; ui.wechselTeil = 'planen'; geaendert(); toast(`Jahr ${y} abgeschlossen`);
}

// ---------- Protokolle ----------
const PROT = { auto: 'Auto', gesundheit: 'Gesundheit', urlaub: 'Urlaub' };
function renderProtokolle() {
  const art = ui.protArt, liste = d.protokolle[art] || [];
  const jahre = Kern.protokollAnsichtJahre(d, aktJahr());
  if (!jahre.includes(ui.protJahr)) ui.protJahr = jahre[jahre.length - 1];
  const y = ui.protJahr;
  const schl = y ? Kern.protokollSchluessel(d, art, y) : [];
  const eintr = y ? Kern.eintraegeJahr(d, art, y).slice().sort((a, b) => String(a.datum || '').localeCompare(String(b.datum || ''))) : [];
  const ak = art === 'auto' && y ? Kern.autoKennzahlen(d, y) : null;
  const kat = e => art === 'auto' ? e.art : art === 'gesundheit' ? (e.kostenart + (e.unterart ? ' / ' + e.unterart : '')) : e.reise + (e.kostenart ? ' · ' + e.kostenart : '') + (e.status === 'geplant' ? ' · geplant' : '');
  const zu = y && Kern.jahrGesperrt(d, y), dis = zu ? ' disabled' : '';
  $('v-protokolle').innerHTML = `<div class="card"><div class="leiste">${seg('protArt', Kern.PROTOKOLLE.map(a => [a, PROT[a]]), art)}${y ? jahrWahl('prot', y, jahre) : ''}</div>
    <p class="klein" style="margin-bottom:0">Neue Einträge erfasst du unter „Erfassen“. Hier ordnest du Kategorien und einzelne Einträge den Planpositionen zu. Mit ✎ änderst oder löschst du einen Eintrag.</p>${zu ? `<p class="klein" style="margin:6px 0 0"><span class="tag">abgeschlossen</span> ${y} ist abgeschlossen. Einträge, Kilometerstand und Einzelzuordnung sind nur noch lesbar.</p>` : ''}${y ? '<div class="btns" style="margin-top:10px"><button class="b sec" data-aktion="prot-export">Protokolle exportieren</button></div>' : ''}</div>
    ${ak ? `<div class="card"><div class="tiles"><div class="tile"><div class="v">${eur(ak.summe)}</div><div class="l">Kosten ${y}</div></div><div class="tile"><div class="v">${eur(ak.proMonat)}</div><div class="l">pro Monat</div></div>
      <div class="tile"><div class="v">${ak.km == null ? '–' : z(nf0.format(ak.km) + ' km')}</div><div class="l">gefahren ${y}${ak.km == null ? ' (Kilometerstand unten)' : ''}</div></div>
      <div class="tile"><div class="v">${ak.euroProKm == null ? '–' : z(nf2.format(ak.euroProKm) + ' €')}</div><div class="l">pro km</div></div>
      <div class="tile"><div class="v">${ak.verbrauch == null ? '–' : z(nf2.format(ak.verbrauch))}</div><div class="l">l/100 km</div></div><div class="tile"><div class="v">${ak.euroProLiter == null ? '–' : z(nf2.format(ak.euroProLiter) + ' €')}</div><div class="l">pro Liter</div></div>
      <div class="tile"><div class="v">${ak.tankProMonat == null ? '–' : eur(ak.tankProMonat)}</div><div class="l">Tanken pro Monat (Ist${ak.monate < 12 ? ', ' + dez(ak.monate) + ' Monate' : ''})</div></div>
      <div class="tile"><div class="v">${ak.tankJahr == null ? '–' : eur(ak.tankJahr)}</div><div class="l">Tanken ${ak.monate < 12 ? 'hochgerechnet auf 12 Monate' : 'im Jahr'}</div></div></div>
      ${(() => { const k = d.protokolle.km[y] || {}, vor = d.protokolle.km[y - 1] || {}; return `<h3 style="margin:14px 0 4px;font-size:15px">Kilometerstand ${y}</h3><div class="row2">
        <label class="f"><span>Stand am 1.1.</span><input data-km="start"${dis} inputmode="numeric" placeholder="${Kern.istZahl(vor.ende) ? nf0.format(vor.ende) : ''}" value="${Kern.istZahl(k.start) ? k.start : ''}"></label>
        <label class="f"><span>Stand am 31.12. oder aktuell</span><input data-km="ende"${dis} inputmode="numeric" value="${Kern.istZahl(k.ende) ? k.ende : ''}"></label>
        <label class="f"><span>davon fremd getankt, km</span><input data-km="fremd"${dis} inputmode="numeric" value="${k.fremd || ''}"><small>Fahrten, deren Sprit jemand anderes bezahlt hat. Zählt nicht für den Verbrauch.</small></label></div>`; })()}</div>` : ''}
    <div class="card"><h2>Zuordnung zur Planposition</h2><p class="klein">Bestimmt, welcher Planposition die Summen im Jahresabschluss zugerechnet werden.</p>
      <div class="scroll"><table><tr><th class="l">${art === 'urlaub' ? 'Reise' : 'Kategorie'}</th><th>Anzahl</th><th>Summe</th><th class="l">Planposition</th></tr>
      ${schl.map(x => `<tr><td class="l">${esc(x.schluessel)}${x.abweichend ? `<span class="q">${x.abweichend} Einträge einzeln anders zugeordnet</span>` : ''}</td><td>${x.anzahl}</td><td>${eur2(x.summe)}</td><td class="l">${positionsAuswahl('zu|' + art + '|' + x.schluessel, x.position, '– nicht zugeordnet –')}</td></tr>`).join('')}
      </table></div></div>
    <div class="card"><h2>Einträge ${y || ''} (${eintr.length})</h2><div class="scroll"><table><tr><th class="l">Datum</th><th class="l">${art === 'urlaub' ? 'Reise' : 'Kategorie'}</th><th>Betrag</th><th class="l">Kommentar</th><th class="l">Abweichende Position</th></tr>
      ${eintr.map(e => `<tr><td class="l" style="white-space:nowrap">${zu ? '' : `<button class="info" style="margin:0 4px 0 0;padding:2px 4px" data-aktion="erf-bearbeiten" data-art="${art}" data-id="${e.id}" title="Eintrag ändern">✎</button> `}${e.datum ? datum(e.datum) : ''}${e.datumText && !/^\d/.test(e.datumText) ? `<span class="q">${esc(e.datumText)}</span>` : ''}</td><td class="l">${esc(kat(e))}</td><td>${eur2(e.betrag)}</td><td class="l klein">${esc(art === 'gesundheit' ? [e.ausgabe, e.notiz].filter(Boolean).join(' · ') : e.notiz)}</td><td class="l">${zu ? esc(e.position ? (Kern.position(d, e.position) || {}).name || '' : 'wie Zuordnung') : positionsAuswahl('ein|' + art + '|' + e.id, e.position, 'wie Zuordnung')}</td></tr>`).join('')}
    </table></div></div>`;
}

// Export mit Statistik ab einem Jahr, dann speichern oder teilen
function protExportDialog() {
  const jahre = Kern.protokollJahre(d).reverse();   // neuestes Jahr zuerst und vorausgewählt
  dialog(`<h2>Protokolle exportieren</h2><p class="muted">Excel-Datei mit Statistik und allen Einträgen aus Auto, Gesundheit und Urlaub, vom gewählten Jahr bis zum neuesten. Jahre ohne Einträge entfallen.</p>
    <label class="f"><span>Ab Jahr</span><select id="prot-ab">${jahre.map(y => `<option>${y}</option>`).join('')}</select></label>
    <div class="btns"><button class="b" data-aktion="prot-export-los">Excel erstellen</button></div>`);
}
async function protExport() {
  const jahre = Kern.protokollJahre(d, +$('prot-ab').value);
  try {
    const buf = await Report.protokolle(ExcelJS, d, jahre, heute()).xlsx.writeBuffer();
    reportBlob = { blob: new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), name: `Protokolle_${Report.jahreText(jahre).replace('–', '-').replace(/, /g, '_')}.xlsx` };
    dialog(`<h2>Export ist fertig</h2><p class="muted">${esc(reportBlob.name)}</p><div class="btns"><button class="b" data-aktion="report-speichern">Speichern oder teilen</button><button class="b sec" data-aktion="dialog-zu">Schließen</button></div>`);
  } catch (e) { toast('Export fehlgeschlagen: ' + e.message); }
}

// ---------- Einstellungen ----------
// Alternativszenario: Name, Schalter und Überblick; die Werte stehen je Position (Planung → Position → Szenario)
function alternativHtml() {
  const A = Kern.alternativ(d), an = esc(Kern.alternativName(d)), mit = d.positionen.filter(Kern.hatAlternativ);
  let wirkung = '';
  if (mit.length) {
    const w = Kern.alternativWirkung(d);
    wirkung = w.length ? `<h3 style="margin:14px 0 4px;font-size:15px">Wirkung auf den Überschuss pro Monat</h3><div class="scroll"><table><tr><th class="l">Jahr</th><th>Plan</th><th>${an}</th><th>Differenz</th></tr>${w.map(x => `<tr><td class="l">${x.jahr}</td><td>${eur(x.plan)}</td><td>${eur(x.alt)}</td><td>${eur(x.alt - x.plan)}</td></tr>`).join('')}</table></div>` : '';
  }
  return `<div class="card"><h2>${an}</h2>
    <p class="klein" style="margin-top:0">Ein zweites Szenario neben dem Plan. Die Werte legst du je Position fest: Planung → Position antippen → oben „${an}“ wählen. Dort schreibst du die Werte wie im Plan fort (ab Monat, Inflation, % pro Jahr), auch für alle Folgejahre. Zusätzliche Rentenpunkte und ein eigener Rentenbeginn stehen unter Planung → Rentenpunkte.</p>
    <label class="f"><span>Name des Szenarios</span><input data-alt="name" placeholder="Alternativszenario" value="${esc(A.name || '')}"></label>
    <label class="f" style="display:flex;gap:8px;align-items:center"><input type="checkbox" style="width:auto;flex:none" data-alt="aktiv"${A.aktiv ? ' checked' : ''}><span>Vermögensrechnung mit dem Szenario</span></label>
    ${mit.length ? `<h3 style="margin:14px 0 4px;font-size:15px">Positionen mit Szenario-Werten</h3><div class="scroll"><table>${mit.map(p => { const j = Object.keys(p.alt).filter(y => Kern.istZahl(p.alt[y])).map(Number).sort((a, b) => a - b); return `<tr class="klick" data-aktion="alt-pos" data-id="${p.id}"><td class="l">${esc(p.name)}</td><td class="l klein">${j[0]}${j.length > 1 ? '–' + j[j.length - 1] : ''}</td></tr>`; }).join('')}</table></div>` : '<p class="muted">Noch keine Position mit Szenario-Werten.</p>'}
    ${wirkung}${alternativUebernahmeHtml(A)}</div>`;
}
// Szenario als Plan übernehmen bzw. die letzte Übernahme rückgängig machen
function alternativUebernahmeHtml(A) {
  if (A.uebernahme) return `<h3 style="margin:14px 0 4px;font-size:15px">Übernahme vom ${datum(A.uebernahme.datum)}</h3><p class="klein" style="margin-top:0">Das Szenario wurde als Plan übernommen. Rückgängig stellt Werte, Regeln und Szenario der betroffenen Positionen sowie Rentenbeginn, Abschlag und Beitragspunkte wie vor der Übernahme wieder her. Spätere Änderungen an diesen Positionen gehen dabei verloren.</p><div class="btns"><button class="b sec" data-aktion="alt-rueck">Übernahme rückgängig machen</button><button class="b sec" data-aktion="alt-rueck-weg">Sicherung verwerfen</button></div>`;
  return Kern.alternativUebernahmeVorschau(d).sperre ? '' : `<div class="btns" style="margin-top:12px"><button class="b sec" data-aktion="alt-uebernehmen">Als Plan übernehmen …</button></div>`;
}
function alternativUebernahmeDialog() {
  const v = Kern.alternativUebernahmeVorschau(d); if (v.sperre) return toast(v.sperre);
  const jt = l => l.length > 1 ? l[0] + '–' + l[l.length - 1] : String(l[0]);
  dialog(`<h2>${esc(Kern.alternativName(d))} als Plan übernehmen</h2><p class="muted">Für offene Jahre werden die Szenario-Werte zu Planwerten. Regeln und Formeln gelten in diesen Jahren nicht mehr, davor und danach bleiben sie. Formelwerte des Szenarios rechnet die Formel aus den neuen Planwerten selbst. Danach ist das Szenario leer.</p>
    ${v.positionen.length ? `<div class="scroll"><table>${v.positionen.map(x => `<tr><td class="l">${esc(x.name)}</td><td class="l klein">${jt(x.jahre)}${x.regeln ? ' · Regel ausgesetzt' : ''}</td></tr>`).join('')}</table></div>` : ''}
    ${v.rente ? '<p class="klein">Rentenbeginn, Abschlag und zusätzliche Beitragspunkte des Szenarios gelten danach im Plan.</p>' : ''}
    <p class="klein">Rückgängig machen kannst du die Übernahme in den Einstellungen beim Szenario.</p>
    <div class="btns"><button class="b" data-aktion="alt-uebernehmen-los">Übernehmen</button><button class="b sec" data-aktion="dialog-zu">Abbrechen</button></div>`);
}
function renderEinst() {
  const e = d.einstellungen, imp = d.importe[d.importe.length - 1];
  const jahre = Kern.jahresListe(d);
  $('v-einst').innerHTML = `<div class="card"><h2>Dateien</h2><dl class="kv"><dt>Daten</dt><dd>${esc(modus === 'pi' ? 'auf dem Pi' : meta.datenName || '–')}</dd><dt>Zuletzt gespeichert</dt><dd>${d.gespeichert ? datum(d.gespeichert.slice(0, 10)) : '–'}</dd></dl>
      <div class="btns" style="margin-top:12px"><button class="b" data-aktion="speichern">Daten speichern</button><button class="b sec" data-aktion="backup">Backup (JSON)</button>${modus === 'pi' ? '<button class="b sec" data-aktion="backup-laden">Backup zurückspielen</button>' : '<button class="b sec" data-aktion="daten-oeffnen">Andere Daten-Datei öffnen</button>'}</div>
      ${startStand ? (() => { const geaendertSeitStart = ohneZeit(d) !== ohneZeit(JSON.parse(startStand.daten)); return `<div class="btns" style="margin-top:10px"><button class="b sec" data-aktion="start-zurueck"${geaendertSeitStart ? '' : ' disabled'}>Alle Änderungen seit dem Start zurücknehmen</button></div><p class="klein">Stand beim Start um ${startStand.zeit.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr${geaendertSeitStart ? '' : ', seitdem nichts geändert'}. Die Kopie liegt nur im Arbeitsspeicher und ist weg, sobald du die App schließt.</p>`; })() : ''}
      <p class="muted">In Chrome und Edge speichert die App jede Änderung sofort in die Datei. Auf iPhone und iPad öffnet „Speichern“ das Teilen-Menü: „In Dateien sichern“ wählen und die alte Datei ersetzen. Solange das nicht passiert ist, siehst du oben den Hinweis „Ungespeicherte Änderungen“.</p></div>
    <div class="card"><h2>Finanzen-Excel</h2><p class="muted" style="margin-top:0">Erneuter Import: Die App zeigt alle Abweichungen und fragt, bevor sie etwas ersetzt. Öffne ein geändertes Excel vorher einmal in Excel und speichere es, damit die Formeln neu berechnet sind.</p>
      <div class="btns"><button class="b" data-aktion="excel-import">Excel importieren</button>${letzterBericht || imp ? '<button class="b sec" data-aktion="bericht">Prüfbericht des letzten Imports</button>' : ''}</div></div>
    <div class="card"><h2>Pflege-Excel</h2><p class="muted" style="margin-top:0">Plan und Protokolle als Excel exportieren, in Excel bearbeiten und wieder einlesen. Vor dem Übernehmen siehst du jede Änderung.</p>
      <div class="btns"><button class="b" data-aktion="pflege-export">Pflege-Excel exportieren</button><button class="b sec" data-aktion="pflege-import">Pflege-Excel einlesen</button></div></div>
    <div class="card"><h2>Report</h2><div class="row2"><label class="f"><span>Jahr</span><select data-feld="reportJahr">${jahre.map(y => `<option${y === standardAbschlussJahr() ? ' selected' : ''}>${y}</option>`).join('')}</select></label><div></div></div>
      <div class="btns"><button class="b" data-aktion="report">Excel-Report erzeugen</button><button class="b sec" data-aktion="kurzreport">PDF-Kurzreport</button><button class="b sec" data-aktion="kurzreport" data-format="html">Kurzreport als HTML</button></div><p class="klein">Excel: Übersicht, Plan-Ist, Protokolle, Planjahre, Vermögen, Regeln und Ereignisse. PDF: eine Seite A4. HTML: derselbe Report, am iPhone in schmaler Ansicht gut lesbar. Bei einem offenen Jahr zeigt Excel einen Ist-Vorschlag aus Protokollen und Plan, der Kurzreport im laufenden Jahr die Prognose aus dem Monatscheck.</p>${kurzreportKontenHtml()}</div>
    <div class="card"><h2>Regeln</h2>
      <div class="row2"><label class="f"><span>Ampel gelb unter (€ pro Monat)</span><input data-param="ampelGelb" inputmode="decimal" value="${e.ampelGelb}"><small>In Kaufkraft des Bezugsjahres, für spätere Jahre mit der Inflation hochgerechnet.</small></label>
      <label class="f"><span>Ampel-Betrag gilt für Jahr</span><input data-param="ampelGelbJahr" inputmode="numeric" placeholder="${Kern.ampelBezugsjahr(d) || ''}" value="${Kern.istZahl(e.ampelGelbJahr) ? e.ampelGelbJahr : ''}"><small>Leer = erstes offenes Jahr (wandert nach jedem Abschluss mit).</small></label>
      <label class="f"><span>Planjahre bis</span><input data-param="bis" inputmode="numeric" value="${e.jahre.bis || ''}"><small>Neue Jahre bleiben leer, bis du sie in der Planung füllst.</small></label>
      <label class="f"><span>Markieren ab Abweichung %</span><input data-param="schwelleProzent" inputmode="decimal" value="${String(Kern.r2(e.schwelleProzent * 100)).replace('.', ',')}"></label>
      <label class="f"><span>und ab Abweichung € pro Jahr</span><input data-param="schwelleBetrag" inputmode="decimal" value="${e.schwelleBetrag}"></label></div>
      <label class="f"><span>Inflation, % pro Jahr (Standard)</span><input data-param="inflationStandard" inputmode="decimal" value="${pct(Kern.istZahl(e.inflationStandard) ? e.inflationStandard : 0.02)}"><small>Gilt für alle Jahre ohne eigenen Wert.</small></label>
      ${Kern.inflationsRegeln(d).length ? `<div class="btns"><button class="b sec" data-aktion="regeln-inflation">Positionen mit Regel neu berechnen</button></div><p class="klein">Nach einer Änderung der Inflation: rechnet ${Kern.inflationsRegeln(d).length} Positionen mit Inflationsregel ab dem ersten offenen Jahr neu.</p>` : ''}
      ${(() => {
        const abw = Object.keys(e.inflation).filter(y => Kern.istZahl(e.inflation[y])).map(Number).sort((a, b) => a - b);
        const frei = []; for (let y = (jahre[0] || aktJahr()); y <= (jahre[jahre.length - 1] || aktJahr()) + 20; y++) if (!abw.includes(y)) frei.push(y);
        return `<h3 style="margin:14px 0 4px;font-size:15px">Abweichende Inflation</h3>
        ${abw.length ? `<div class="scroll"><table>${abw.map(y => `<tr><td class="l">${y}</td><td><span class="pmw"><input data-inflation="${y}" inputmode="decimal" value="${pct(e.inflation[y])}"> %${PM}</span></td></tr>`).join('')}</table></div><p class="klein">Feld leeren = Jahr folgt wieder dem Standard.</p>` : '<p class="klein">Keine, alle Jahre nutzen den Standard.</p>'}
        <div class="leiste"><select id="infl-jahr">${frei.map(y => `<option${y === aktJahr() + 1 ? ' selected' : ''}>${y}</option>`).join('')}</select><button class="b sec" data-aktion="infl-neu">+ Jahr</button></div>`;
      })()}</div>
    ${alternativHtml()}
    <div class="card"><h2>Vermögensrechnung</h2><div class="row2">
      <label class="f"><span>Rendite pro Jahr (Konten ohne eigene), %</span><input data-vr="rendite" inputmode="decimal" value="${pct(d.vermoegen.rendite)}"></label>
      <label class="f"><span>Zinssatz Tagesgeld vor Steuer, %</span><input data-vr="zinssatz" inputmode="decimal" value="${pct(d.vermoegen.zinssatz)}"></label>
      ${stufenHtml('rendite', 'Rendite ab einem Jahr (Konten ohne eigene)', 'Ab dem Jahr gilt dieser Satz statt der Rendite oben.')}
      ${stufenHtml('zinssatz', 'Zinssatz vor Steuer ab einem Jahr (Konten ohne eigenen)', 'Ab dem Jahr gilt dieser Satz statt des Zinssatzes oben.')}
      <label class="f"><span>Steuer auf Zinsen (Abgeltungssteuer inkl. Soli), %</span><input data-vr="steuer" inputmode="decimal" value="${pct3(d.vermoegen.steuer)}"><small>Gilt für Zinskonten ohne eigenen Wert „Netto nach Steuer“.</small></label>
      <label class="f"><span>Überschuss fließt auf</span>${kontoWahl('data-vr="ueberschussKonto"', d.vermoegen.ueberschussKonto, 'kein Konto')}</label>
      <label class="f"><span>Davon bleibt auf dem Giro (€ pro Monat)</span><input data-vr="giroReserve" inputmode="decimal" value="${dez(e.giroReserve)}"></label>
      <label class="f"><span>Rentenpunkte-Käufe bezahlt von</span>${kontoWahl('data-vr="vonKonto"', d.vermoegen.rentenpunkte.vonKonto, 'nicht im Vermögen')}</label>
      <label class="f"><span>Steuererstattung Rentenpunkte fließt auf</span>${kontoWahl('data-vr="erstattungKonto"', d.vermoegen.rentenpunkte.erstattungKonto, 'nicht im Vermögen')}</label></div></div>
    <div class="card"><h2>Gruppen</h2><div class="scroll"><table>${d.gruppen.map(g => `<tr><td class="l"><input style="width:100%;text-align:left" data-gruppe="${g.id}" value="${esc(g.name)}"></td><td class="l">${g.richtung === 'ein' ? 'Einnahmen' : 'Ausgaben'}</td></tr>`).join('')}</table></div></div>
    <div class="card"><h2>Dateiverbindung vergessen</h2><p class="muted" style="margin-top:0">Chrome und Edge merken sich nur, welche Datei du zuletzt verwendet hast (nicht ihren Inhalt).</p><button class="b sec" data-aktion="vergessen">Verbindung vergessen</button></div>`;
}

// ---------- Report ----------
// Einstellungen: Vermögensliste im Kurzreport je Konto
function kurzreportKontenHtml() {
  const l = d.vermoegen.konten; if (!l.length) return '';
  const wahl = [['', 'einzeln'], ['weitere', 'in „Weitere“'], ['aus', 'ausblenden']];
  return `<details${ui.krKonten ? ' open' : ''}><summary>Kurzreport: Konten in der Vermögensliste</summary><p class="klein">„Weitere“ fasst Konten in einer Zeile zusammen. Ausgeblendete Konten zählen im Report nicht zur Summe. Bei mehr als ${Kern.KURZREPORT_KONTEN_MAX} Zeilen kommen die kleinsten Konten von selbst in „Weitere“.</p><table>${l.map(k => `<tr><td class="l">${esc(k.name)}</td><td><select data-krkonto="${k.id}" aria-label="${esc(k.name)}">${wahl.map(w => `<option value="${w[0]}"${(k.kurzreport || '') === w[0] ? ' selected' : ''}>${w[1]}</option>`).join('')}</select></td></tr>`).join('')}</table></details>`;
}
// PDF-Kurzreport: eine Seite A4. Dieselben Formate gelten für das PDF und die HTML-Datei
const KR_CSS = `
.kr { color: #191919; color-scheme: light; font-size: 9.5pt; line-height: 1.35; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.kr h1 { font-size: 20pt; letter-spacing: -.02em; margin: 0; } .kr h2 { font-size: 11.5pt; margin: 0 0 5pt; }
.kr-kopf { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 6pt; margin-bottom: 10pt; }
.kr-stand { background: #ffd9ad; color: #6e2e00; border-radius: 99px; padding: 3pt 10pt; font-size: 9pt; font-weight: 600; } .kr-stand.kr-zu { background: #d5efd9; color: #00520c; }
.kr-kacheln { display: grid; grid-template-columns: 2.1fr 1fr 1fr; gap: 8pt; }
.kr-kacheln > div { background: #f4f4f2; border-radius: 10pt; padding: 9pt 12pt; } .kr-kacheln > .kr-haupt { background: #1b64be; color: #fff; } .kr-kacheln > .kr-haupt.kr-gelb { background: #fbb315; color: #191919; } .kr-kacheln > .kr-haupt.kr-rot { background: #b3261e; }
.kr-kacheln b { display: block; font-size: 19pt; line-height: 1.15; letter-spacing: -.02em; } .kr-haupt b { font-size: 27pt; } .kr-kacheln > .kr-haupt { display: grid; grid-template-columns: 1.15fr 1fr; gap: 10pt; align-items: end; } .kr-haupt > div > span { display: block; font-size: 9pt; } .kr .zahl { white-space: nowrap; } .kr-haupt .kr-trend b { font-size: 14pt; } .kr-kacheln > div > span { font-size: 9pt; }
.kr-karte { border: .75pt solid #dedcd5; border-radius: 10pt; padding: 8pt 11pt; margin-top: 7pt; }
.kr table { width: 100%; border-collapse: collapse; font-size: 9pt; font-variant-numeric: tabular-nums; }
.kr th, .kr td { padding: 2.1pt 0 2.1pt 7pt; text-align: right; white-space: nowrap; border-bottom: .5pt solid #ecebe6; } .kr th { font-size: 8.5pt; font-weight: 500; color: #666; }
.kr th.l, .kr td.l { padding-left: 0; text-align: left; white-space: normal; } .kr td.l:first-child { min-width: 0; overflow-wrap: anywhere; hyphens: auto; -webkit-hyphens: auto; }
.kr tr:last-child td { border-bottom: 0; } .kr tr.sum td { font-weight: 700; border-top: 1pt solid #191919; border-bottom: 0; } .kr td.kr-proz { color: #666; } .kr td.kr-proz b:not([class]) { font-weight: 400; } .kr td.kr-neben { color: #666; font-weight: 400; }
.kr .kr-gut { color: #006c10; } .kr .kr-schlecht { color: #b3261e; } .kr-balken { display: block; width: 100%; height: 6pt; } .kr .kr-bsp { width: 12%; }
.kr-wf { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); grid-template-rows: repeat(4, auto); margin-top: 19pt; } .kr-wf > div { display: grid; grid-row: span 4; grid-template-rows: subgrid; text-align: center; font-size: 8.5pt; }
.kr-saeule { position: relative; height: 25mm; border-bottom: .75pt solid #8f8f8f; } .kr-saeule svg { position: absolute; inset: 0; width: 100%; height: 100%; } .kr-saeule b { position: absolute; left: 0; right: 0; line-height: 1; padding-bottom: 2.5pt; }
.kr-wfname { font-size: 7.6pt; font-weight: 600; line-height: 1.2; min-height: 2.4em; margin: 4pt 1pt 1pt; overflow-wrap: break-word; hyphens: auto; -webkit-hyphens: auto; } .kr-wf .kr-plan { color: #666; } .kr-schmal { display: none; }
.kr-zwei { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr); gap: 7pt; } .kr-zwei > div { display: flex; flex-direction: column; } .kr-zwei .kr-karte { flex: auto; } .kr-zwei > div:only-child { grid-column: 1 / -1; }
.kr-prot { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 7pt; } .kr-prot .kr-karte { padding: 8pt 9pt 6pt; }
.kr-werte { display: grid; grid-template-columns: 1fr 1fr; gap: 5pt; margin-bottom: 3pt; } .kr-werte > div { background: #f4f4f2; border-radius: 6pt; padding: 4pt 6pt; } .kr-werte b { display: block; font-size: 13pt; line-height: 1.2; } .kr-werte > div > span { display: block; font-size: 8pt; line-height: 1.3; color: #666; } .kr-werte > div > span + span { font-weight: 600; }
.kr .kr-prot td { font-size: 8.5pt; padding-top: 1.8pt; padding-bottom: 1.8pt; } .kr .kr-prot tr.kr-fett td { font-weight: 700; }
.kr-titel { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: 0 8pt; margin-bottom: 5pt; } .kr .kr-titel h2 { margin: 0; } .kr-titel > span { font-size: 8pt; color: #666; }
.kr td small { white-space: nowrap; }
.kr-fuss { font-size: 8.5pt; color: #666; margin: 7pt 0 0; }
@media screen and (max-width: 640px) {
  .kr-kacheln { grid-template-columns: 1fr 1fr; } .kr-kacheln > .kr-haupt { grid-column: 1 / -1; } .kr-zwei { grid-template-columns: minmax(0, 1fr); gap: 0; } .kr-prot { grid-auto-flow: row; gap: 0; }
  .kr .kr-bsp { width: 16%; } .kr .kr-breit { display: none; } .kr-wf { display: none; } .kr-schmal { display: block; } .kr-schmal tr.kr-zeile td { border-bottom: 0; padding-bottom: 0; } .kr .kr-schmal td.kr-stufe { padding: 2pt 0 5pt; }
}`;
const KR_FARBE = { ein: '#00b894', aus: '#84b9f3', ueberschuss: '#0f4a96' };
// Farbe einer Stufe: Erstattungsgruppen (negative Ausgaben) erhöhen den Überschuss und sehen aus wie Einnahmen
const krFarbe = s => KR_FARBE[s.erstattung ? 'ein' : s.art];
// Waagerechter Balken von a bis b auf der Skala min bis max, mit Nulllinie bei negativen Werten
function krBalken(a, b, min, max, farbe) {
  const x = v => max > min ? (v - min) / (max - min) * 200 : 0, l = Math.min(x(a), x(b));
  return `<svg class="kr-balken" viewBox="0 0 200 10" preserveAspectRatio="none" aria-hidden="true"><rect x="${l}" y="0" width="${a === b ? 0 : Math.max(Math.abs(x(b) - x(a)), 1)}" height="10" fill="${farbe}"/>${min < 0 ? `<rect x="${x(0)}" y="0" width=".8" height="10" fill="#8f8f8f"/>` : ''}</svg>`;
}
// Wasserfall als Säulen, Beträge als Text darüber
function krSaeulen(w, m, abw) {
  const y = v => w.max > w.min ? (w.max - v) / (w.max - w.min) * 100 : 100;
  return `<div class="kr-wf">${w.stufen.map((s, i) => {
    const o = Math.min(y(s.von), y(s.bis)), u = Math.max(y(s.von), y(s.bis)), linie = (v, a, b) => `<line x1="${a}" x2="${b}" y1="${v}" y2="${v}" stroke="#8f8f8f" stroke-width="1" vector-effect="non-scaling-stroke"/>`;
    return `<div><div class="kr-saeule"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${w.min < 0 ? linie(y(0), 0, 100) : ''}${i ? linie(y(w.stufen[i - 1].bis), 0, 22) : ''}${i < w.stufen.length - 1 ? linie(y(s.bis), 78, 100) : ''}<rect x="22" y="${o}" width="56" height="${Math.max(u - o, .8)}" fill="${krFarbe(s)}"/></svg><b style="bottom:${100 - o}%">${m(s.art === 'aus' ? -s.ist : s.ist)}</b></div><div class="kr-wfname">${krName(s.name)}</div><div class="kr-plan">Plan ${m(s.plan)}</div>${abw(s)}</div>`;
  }).join('')}</div>`;
}
// Namen dürfen nach / und + umbrechen
const krName = s => esc(s).replace(/([/+])/g, '$1<wbr>');
function kurzreportHtml(jahr) {
  const k = Kern.kurzreportDaten(d, jahr, heute()), w = k.wasserfall, istName = { ist: 'Ist', prognose: 'Prognose', vorschlag: 'Vorschlag' }[k.quelle], vSp = k.vermoegenIst ? 'Ist' : 'Prognose';
  const m = v => eur(Kern.anzeigeWert(v, 'monat')), klasse = b => b ? ' class="kr-' + b + '"' : '';
  const diff = x => x.richtung === 'gleich' ? '–' : (x.richtung === 'steigt' ? '+' : '') + m(x.diff), abw = x => `<b${klasse(x.bewertung)}>${diff(x)}</b>`;
  const vergleich = x => !x ? '' : `<span>${{ steigt: `${m(Math.abs(x.diff))} mehr als geplant`, faellt: `${m(Math.abs(x.diff))} weniger als geplant`, gleich: 'wie geplant' }[x.richtung]}</span>`;
  const inhalt = (name, x) => `<span>${name} pro Monat</span><b>${m(x.wert)}</b>${vergleich(x.abweichung)}`, kachel = (...a) => `<div>${inhalt(...a)}</div>`;
  // Überschuss-Kachel: Farbe nach der Ampel, dazu Trend zum Vorjahr in heutiger Kaufkraft und Grenzwert
  const t = k.trend, grenze = `${k.grenzwert.unterschritten ? 'unter' : 'über'} Grenzwert ${eur(k.grenzwert.betrag)}`;
  const trend = t ? `<b>${{ steigt: '▲ ' + diff(t), faellt: '▼ ' + diff(t), gleich: '▶ gleich' }[t.richtung]}</b><span>zu ${t.vorjahr}${t.mitIst ? '' : ' (Plan)'}, inflationsbereinigt</span>` : '';
  const haupt = `<div class="kr-haupt kr-${k.ampel}"><div>${inhalt('Überschuss', k.kacheln.ueberschuss)}</div><div class="kr-trend">${trend}<span>${grenze}</span></div></div>`;
  // Protokolle: je Art eine Karte mit zwei Kennzahlen (mit Trend zum Vorjahr) und den übrigen Werten als Zeilen darunter
  const P = k.protokolle, A = P.auto, ak = A && A.kennzahlen, G = P.gesundheit, U = P.urlaub;
  const pfeil = (x, f) => x ? `<span${klasse(x.bewertung)}>${x.richtung === 'gleich' ? '▶ gleich' : `${x.richtung === 'steigt' ? '▲ +' : '▼ '}${f(x.diff)}`}</span>` : '';
  const karte = (name, werte, zeilen) => `<div class="kr-karte"><div class="kr-titel"><h2>${name}</h2>${werte.some(x => x[2]) ? `<span>Trend zu ${P.vorjahr}</span>` : ''}</div><div class="kr-werte">${werte.map(x => `<div><b>${x[1]}</b><span>${x[0]}</span>${x[2] || ''}</div>`).join('')}</div><table>${zeilen.filter(Boolean).map(x => `<tr${x[2] ? ' class="kr-fett"' : ''}><td class="l">${x[0]}</td><td>${x[1]}</td></tr>`).join('')}</table></div>`;
  const groesste = l => l.map(x => [krName(x.name), eur(x.summe)]);
  const protokolle = [
    A && karte('Auto', [['pro Monat', eur(ak.proMonat), pfeil(A.trend, m)], ['Kilometer', ak.km != null ? z(nf0.format(ak.km)) : '–', pfeil(A.trendKm, v => z(nf0.format(v)))]], [['Kosten im Jahr', eur(ak.summe)], ak.euroProKm != null && ['Kosten pro km', eur2(ak.euroProKm)], ak.verbrauch != null && ['Liter auf 100 km', nf2.format(ak.verbrauch)], ak.tankProMonat != null && ['Tanken pro Monat', eur(ak.tankProMonat)]]),
    G && karte('Gesundheit', [['Kosten', eur(G.kosten)], ['nach Erstattung', eur(G.summe), pfeil(G.trend, eur)]], [G.erstattung && ['Erstattung', eur(G.erstattung), true], ...groesste(G.groesste), G.geplant && ['noch geplant', eur(G.geplant)]]),
    U && karte('Urlaub', [['Kosten', eur(U.summe), pfeil(U.trend, eur)], [U.anzahl === 1 ? 'Reise' : 'Reisen', U.anzahl]], [...groesste(U.groesste), U.geplant && ['noch geplant', eur(U.geplant)]])
  ].filter(Boolean).join('');
  const links = k.top.length ? `<div class="kr-karte"><h2>Größte Abweichungen, pro Monat</h2><table><tr><th class="l">Position</th><th>Plan 1.1.</th><th>${istName}</th><th>Abw.</th></tr>${k.top.map(x => `<tr><td class="l">${krName(x.name)}${x.ein ? ' <small>(Einnahme)</small>' : ''}</td><td>${m(x.plan)}</td><td>${m(x.ist)}</td><td>${abw(x)}</td></tr>`).join('')}</table></div>` : '';
  const proz = x => !x ? '–' : `<b${klasse(x.bewertung)}>${Math.abs(x.anteil) < .0005 ? '–' : (x.anteil > 0 ? '+' : '') + nf1.format(x.anteil * 100) + ' %'}</b>`;
  const rechts = k.konten.length ? `<div class="kr-karte"><div class="kr-titel"><h2>Vermögen zum 31.12.${jahr}</h2><span>Farbe ab ${nf0.format(k.vermoegenSchwelle.anteil * 100)} % und ${nf0.format(k.vermoegenSchwelle.betrag)} €</span></div><table><tr><th class="l">Konto</th><th class="kr-bsp"></th><th>${vSp}</th><th class="kr-breit">Plan</th><th>Abw.</th></tr>${k.konten.map(x => `<tr><td class="l">${krName(x.name)}</td><td class="kr-bsp">${krBalken(0, x.wert || 0, k.kontenMin, k.kontenMax, '#257de0')}</td><td>${eur(x.wert)}</td><td class="kr-neben kr-breit">${eur(x.plan)}</td><td class="kr-proz">${proz(x.abweichung)}</td></tr>`).join('')}<tr class="sum"><td class="l">Summe${k.kontenAus ? ' <small>(ohne ausgeblendete)</small>' : ''}</td><td></td><td>${eur(k.vermoegenWert)}</td><td class="kr-neben kr-breit">${eur(k.vermoegenPlan)}</td><td class="kr-proz">${proz(k.vermoegenAbweichung)}</td></tr></table></div>` : '';
  return `<div class="kr"><div class="kr-kopf"><h1>Finanzplan ${jahr}</h1><span class="kr-stand${k.zu ? ' kr-zu' : ''}">${k.zu ? 'Abgeschlossen am ' + datum(k.abgeschlossenAm) : (k.quelle === 'prognose' ? 'Prognose, Stand ' : 'Zwischenstand vom ') + datum(heute())}</span></div>
    <div class="kr-kacheln">${haupt}${kachel('Einnahmen', k.kacheln.ein)}${kachel('Ausgaben', k.kacheln.aus)}</div>
    <div class="kr-karte"><div class="kr-titel"><h2>Von den Einnahmen zum Überschuss, ${istName} pro Monat</h2><span>Zum Plan: <span class="kr-gut">Grün</span> günstiger, <span class="kr-schlecht">Rot</span> ungünstiger</span></div>${krSaeulen(w, m, abw)}
    <table class="kr-schmal"><tr><th class="l">Gruppe</th><th>Plan 1.1.</th><th>${istName}</th><th>Abw.</th></tr>${w.stufen.map(s => `<tr class="kr-zeile"><td class="l">${s.art === 'ueberschuss' ? `<b>${s.name}</b>` : krName(s.name)}</td><td>${m(s.plan)}</td><td>${m(s.ist)}</td><td>${abw(s)}</td></tr><tr><td class="kr-stufe" colspan="4">${krBalken(s.von, s.bis, w.min, w.max, krFarbe(s))}</td></tr>`).join('')}</table></div>
    ${protokolle ? `<div class="kr-prot">${protokolle}</div>` : ''}
    <div class="kr-zwei">${links ? `<div>${links}</div>` : ''}${rechts ? `<div>${rechts}</div>` : ''}</div>
    <p class="kr-fuss">${k.alt ? `${esc(Kern.alternativName(d))}: Überschuss ${eur(k.alt.uebrigMonat)} pro Monat (Plan ${eur(k.altPlan)}). ` : ''}Erstattungen verringern die Ausgaben. ${{ ist: '', prognose: 'Prognose für das ganze Jahr wie im Monatscheck. ', vorschlag: 'Vorschlag aus Protokollen und Plan. ' }[k.quelle]}Erstellt mit der Finanzplan-App.</p></div>`;
}
// Eigenständiges HTML des Reports; schrift: Schriftfamilie
function kurzreportDokument(jahr, schrift) {
  return `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Finanzplan Kurzreport ${jahr}</title><style>@page { size: A4; margin: 10mm 12mm; } html { -webkit-text-size-adjust: 100%; text-size-adjust: 100%; } body { font: 10pt ${schrift}; margin: 0; } @media screen { body { max-width: 210mm; margin: 0 auto; padding: 16px; } }${KR_CSS}</style></head><body>${kurzreportHtml(jahr)}</body></html>`;
}
// PDF: Der Browser setzt den Report unsichtbar in A4-Breite (186 mm Satzspiegel), Pdf.seite übernimmt die Positionen.
// Ohne await, damit das Teilen-Menü am iPhone direkt aus dem Klick öffnet
function kurzreportPdf(jahr) {
  const f = document.createElement('iframe'); f.setAttribute('aria-hidden', 'true');
  f.style.cssText = 'position:fixed;left:-10000px;top:0;width:186mm;height:277mm;border:0;visibility:hidden';
  document.body.appendChild(f);
  try {
    const w = f.contentDocument; w.open(); w.write(kurzreportDokument(jahr, 'Arial, Helvetica, sans-serif')); w.close();
    const st = w.createElement('style'); st.textContent = 'body { padding: 0 !important; max-width: none !important; visibility: visible; } * { font-kerning: none; font-variant-ligatures: none; text-rendering: geometricPrecision; }'; w.head.appendChild(st);
    return Pdf.seite(w.querySelector('.kr'), { rand: [10, 12], titel: 'Finanzplan Kurzreport ' + jahr });
  } finally { f.remove(); }
}
function kurzreport(jahr, format) {
  try {
    const blob = format === 'html' ? new Blob([kurzreportDokument(jahr, '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif')], { type: 'text/html' }) : kurzreportPdf(jahr);
    const { zu, quelle } = Kern.kurzreportDaten(d, jahr, heute()), stand = zu ? '' : `_${quelle === 'prognose' ? 'Prognose' : 'Zwischenstand'}_${heute()}`;
    Datei.ausgeben(blob, `Finanzplan_Kurzreport_${jahr}${stand}.${format === 'html' ? 'html' : 'pdf'}`).catch(e => { if (e && e.name !== 'AbortError') toast(e.message); });
  } catch (e) { toast('Kurzreport nicht erstellt: ' + e.message); }
}
async function report(jahr) {
  try {
    toast('Report wird erstellt …');
    const buf = await Report.puffer(ExcelJS, d, jahr);
    const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const name = `Finanzbericht_${jahr}${d.jahre[jahr] && d.jahre[jahr].status === 'abgeschlossen' ? '' : '_Zwischenstand_' + heute()}.xlsx`;
    reportBlob = { blob, name };
    dialog(`<h2>Report ${jahr} ist fertig</h2><p class="muted">${esc(name)}</p><div class="btns"><button class="b" data-aktion="report-speichern">Report speichern</button><button class="b sec" data-aktion="dialog-zu">Schließen</button></div>`);
  } catch (e) { toast('Report fehlgeschlagen: ' + e.message); }
}
let reportBlob = null;

// ---------- Erfassen (Schnelleingabe) ----------
const ERF_LEER = () => ({ id: null, datum: heute(), kat: null, unterart: null, reise: '', status: 'bezahlt', betrag: '', liter: '', notiz: '', ausgabe: '', erstattung: false });
let erf = ERF_LEER();
const ERF_NAME = { auto: 'Auto', gesundheit: 'Gesundheit', urlaub: 'Urlaub' };
function renderErfassen() {
  const art = ui.erfArt || (ui.erfArt = 'auto');
  const kats = Kern.kategorienFuer(d, art);
  if (!erf.kat && art !== 'urlaub') erf.kat = kats[0];
  if (!erf.kat && art === 'urlaub') erf.kat = 'Hotel';
  const chips = (feld, liste, wert) => `<div class="chips">${liste.map(k => `<button data-aktion="erf-chip" data-feld="${feld}" data-wert="${esc(k)}"${Kern.klein(k) === Kern.klein(wert) ? ' class="on"' : ''}>${esc(k)}</button>`).join('')}</div>`;
  const liste = (id, werte) => `<datalist id="${id}">${werte.slice(0, 40).map(v => `<option value="${esc(v)}">`).join('')}</datalist>`;
  const tanken = art === 'auto' && Kern.klein(erf.kat) === 'tanken';
  const b = betrag(erf.betrag), l = Kern.zahl(erf.liter);
  const proLiter = tanken && b && l ? ' · ' + nf2.format(b / l).replace(/(\d)$/, '$1') + ' €/l' : '';
  const y = +erf.datum.slice(0, 4);
  const letzte = (d.protokolle[art] || []).slice().sort((a, c) => String(c.datum || '').localeCompare(String(a.datum || ''))).slice(0, 15);
  const kat = e => art === 'auto' ? e.art : art === 'gesundheit' ? e.kostenart + (e.unterart ? ' / ' + e.unterart : '') : e.reise + ' · ' + e.kostenart + (e.status === 'geplant' ? ' · geplant' : '');
  const summe = Kern.protokollSumme(d, art, y);
  $('v-erfassen').innerHTML = `<div class="card">
    <div class="leiste">${seg('erfArt', Kern.PROTOKOLLE.map(a => [a, ERF_NAME[a]]), art)}${erf.id ? '<span class="tag warn">Eintrag bearbeiten</span>' : ''}</div>
    <div style="margin-top:14px">
    <div class="feldkopf">Betrag in €${proLiter}</div>
    <input class="gross" data-erf="betrag" inputmode="decimal" placeholder="0,00" value="${esc(erf.betrag)}" autocomplete="off">
    ${art !== 'urlaub' ? `<label class="check" style="margin-top:8px"><input type="checkbox" data-erf="erstattung"${erf.erstattung ? ' checked' : ''}> Erstattung oder Gutschrift (zählt negativ)</label>` : '<div style="height:12px"></div>'}
    ${art === 'urlaub' ? `<label class="f"><span>Reise</span><input data-erf="reise" list="dl-reise" value="${esc(erf.reise)}" placeholder="z. B. Ort oder Anlass" autocomplete="off"></label>${liste('dl-reise', Kern.vorschlaege(d, 'urlaub', 'reise'))}` : ''}
    <div class="feldkopf">${art === 'urlaub' ? 'Kostenart' : 'Kategorie'}</div>${chips('kat', kats, erf.kat)}
    ${art === 'gesundheit' && Kern.klein(erf.kat) === 'arztrechnung' ? `<div class="feldkopf">Arzt</div>${chips('unterart', Kern.UNTERARTEN, erf.unterart || 'Sonstige')}` : ''}
    ${art === 'urlaub' ? `<div class="feldkopf">Status</div>${chips('status', Kern.STATUS, erf.status)}` : ''}
    ${tanken ? `<label class="f"><span>Liter</span><input data-erf="liter" inputmode="decimal" value="${esc(erf.liter)}" autocomplete="off"></label>` : ''}
    ${art === 'gesundheit' ? `<label class="f"><span>Was</span><input data-erf="ausgabe" list="dl-ausgabe" value="${esc(erf.ausgabe)}" autocomplete="off"></label>${liste('dl-ausgabe', Kern.vorschlaege(d, 'gesundheit', 'ausgabe'))}` : ''}
    <label class="f"><span>${art === 'auto' ? 'Kommentar (z. B. Tankstelle)' : art === 'gesundheit' ? 'Kommentar (z. B. Apotheke, Praxis)' : 'Kommentar'}</span><input data-erf="notiz" list="dl-notiz" value="${esc(erf.notiz)}" autocomplete="off"></label>${liste('dl-notiz', Kern.vorschlaege(d, art, 'notiz'))}
    <label class="f"><span>Datum</span><input type="date" data-erf="datum" value="${esc(erf.datum)}"></label>
      <div class="chips" style="margin-top:-4px"><button data-aktion="erf-tag" data-tage="0">Heute</button><button data-aktion="erf-tag" data-tage="1">Gestern</button></div>
    <div class="btns"><button class="b" data-aktion="erf-speichern">${erf.id ? 'Änderung speichern' : 'Speichern'}</button>${erf.id ? '<button class="b sec" data-aktion="erf-loeschen">Löschen</button><button class="b sec" data-aktion="erf-neu">Abbrechen</button>' : ''}</div>
    </div></div>
    <div class="card"><div class="leiste"><h2 style="margin:0">Letzte Einträge ${ERF_NAME[art]}</h2><span class="klein">${y}: ${eur(summe)}</span></div>
      <ul class="eintraege">${letzte.map(e => `<li data-aktion="erf-bearbeiten" data-id="${e.id}"${e.id === erf.id ? ' class="on"' : ''}><span>${e.datum ? datum(e.datum).slice(0, 6) : esc(e.datumText)} · ${esc(kat(e))}${e.notiz ? `<span class="q">${esc(e.notiz)}</span>` : ''}</span><span class="w">${eur2(e.betrag)}</span></li>`).join('') || '<li class="klein">Noch keine Einträge.</li>'}</ul>
      <p class="klein">Tippe auf einen Eintrag, um ihn zu ändern. Alle Einträge und die Zuordnung zur Planposition findest du unter „Protokolle“.</p></div>`;
}
function erfSpeichern() {
  const art = ui.erfArt, r = Kern.eintragErfassen(d, art, erf);
  if (r.fehler) return toast(r.fehler);
  const x = r.eintrag;
  toast((erf.id ? 'Geändert: ' : 'Gespeichert: ') + Kern.schluessel(art, x) + ' ' + nf2.format(x.betrag) + ' €');
  const bleibt = { datum: erf.datum, kat: erf.kat, unterart: erf.unterart, reise: art === 'urlaub' ? erf.reise : '', status: erf.status };
  erf = Object.assign(ERF_LEER(), erf.id ? {} : bleibt);
  geaendert();
}

// ---------- Prognose ----------
function renderPrognose() {
  const jahre = Kern.jahresListe(d), a = aktJahr();
  if (!ui.progJahr || !jahre.includes(ui.progJahr)) ui.progJahr = jahre.includes(a) ? a : jahre[jahre.length - 1];
  const y = ui.progJahr, jd = d.jahre[y] || {};
  const stichtag = y === a ? heute() : y < a ? y + '-12-31' : y + '-01-01';
  if (jd.status === 'abgeschlossen') { $('v-prognose').innerHTML = `<div class="card"><div class="leiste">${jahrWahl('prog', y, jahre)}</div><p>Jahr ${y} ist abgeschlossen. Die Prognose-Stände stehen im Report.</p>${verlauf(y)}</div>`; return; }
  const l = Kern.prognose(d, y, stichtag), s = Kern.prognoseSumme(d, l);
  const plan = Kern.jahresSumme(d, y, jd.planStand ? 'planStand' : 'plan');
  const lp = Kern.letztePrognose(d, y);
  const artText = { plan: '', laufend: 'hochgerechnet', einmalig: 'Ist bisher, mindestens Plan' };
  if (!ui.progTeil || (ui.progTeil === 'vermoegen' && !d.vermoegen.konten.length)) ui.progTeil = d.vermoegen.konten.length ? 'vermoegen' : 'cashflow';
  const teile = [['cashflow', 'Cashflow'], ['verlauf', 'Verlauf']]; if (d.vermoegen.konten.length) teile.unshift(['vermoegen', 'Vermögen']);
  const kopf = `<div class="leiste" style="margin:0 0 10px">${jahrWahl('prog', y, jahre)}<button class="b" data-aktion="prog-speichern" title="Stand vom ${datum(stichtag)} speichern">Stand speichern</button></div>
    <div class="leiste" style="margin:0 0 10px">${seg('progTeil', teile, ui.progTeil)}</div>`;
  if (ui.progTeil === 'vermoegen') { $('v-prognose').innerHTML = kopf + vermoegenPrognoseHtml(y); return; }
  if (ui.progTeil === 'verlauf') { $('v-prognose').innerHTML = kopf + `<div class="card"><h2>Verlauf ${y}</h2>${verlauf(y)}</div>`; return; }
  $('v-prognose').innerHTML = kopf + `
    <div class="card"><div class="leiste"><h2 style="margin:0">Cashflow ${y}</h2>${seg('einheit', [['monat', 'Monat'], ['jahr', 'Jahr']], ui.einheit)}</div>
    <div class="tiles" style="margin-top:12px"><div class="tile"><div class="v">${eur(s.uebrigMonat)}</div><div class="l">Überschuss pro Monat, Prognose</div></div>
    <div class="tile"><div class="v">${eur(plan.uebrigMonat)}</div><div class="l">${jd.planStand ? 'Plan 1.1.' : 'Plan'}</div></div>
    <div class="tile"><div class="v">${lp ? eur(lp.uebrigMonat) : '–'}</div><div class="l">${lp ? 'Stand vom ' + datum(lp.datum) : 'noch kein Stand gespeichert'}</div></div></div>
    <p class="klein">Stichtag ${datum(stichtag)}.</p>${hilfe('monatscheck', `Protokollierte Positionen werden aus den Einträgen hochgerechnet, alle anderen folgen dem Plan, bis du einen eigenen Wert einträgst. Eigene Werte gelten bis zum Jahresende.`)}
    </div>
    <div class="card"><div class="scroll"><table><tr><th class="l">Position</th><th>Plan</th><th>Ist bisher</th><th>Prognose ${einh()}</th><th>Abw.</th></tr>
    ${d.gruppen.map(g => `<tr class="gr"><td class="l" colspan="5">${esc(g.name)}</td></tr>` + l.filter(x => x.gruppe === g.id).map(x => `<tr${x.manuell != null ? ' class="mark"' : ''}><td class="l">${esc(x.name)}<span class="q">${x.manuell != null ? 'eigener Wert · rechnerisch ' + eur(anz(x.rechnerisch)) : artText[x.art]}</span></td><td>${eur(anz(x.plan))}</td><td>${x.ist == null ? '' : eur(anz(x.ist))}</td>
      <td><input data-prog="${x.id}" inputmode="decimal" value="${eingabeWert(x.wert)}"></td><td>${eur(anz(x.wert != null && x.plan != null ? x.wert - x.plan : null))}</td></tr>`).join('') +
      `<tr class="sum"><td class="l">Summe</td><td>${eur(anz(plan.gruppen[g.id]))}</td><td></td><td>${eur(anz(s.gruppen[g.id] || 0))}</td><td>${eur(anz((s.gruppen[g.id] || 0) - (plan.gruppen[g.id] || 0)))}</td></tr>`).join('')}
    </table></div><p class="klein">Feld leeren = wieder rechnerischer Wert. Markierte Zeilen haben einen eigenen Wert.</p></div>`;
}
// Rechner: aktueller Stand → erwarteter Stand zum 31.12.
let rech = null;
// Gespeicherte Eingaben der letzten Übernahme vorbelegen
function rechnerOeffnen(id) { const g = Kern.rechnerEingaben(d, ui.progJahr, id); rech = { id, aktuell: g ? g.aktuell : null, betrag: g && g.betrag != null ? g.betrag : null, aus: new Set(g && g.aus || []), datum: g ? g.datum : null }; rechnerZeigen(); }
function rechnerZeigen() {
  const y = ui.progJahr, st = y === aktJahr() ? heute() : y + '-01-01', x = Kern.restjahrRechner(d, rech.id, y, st); if (!x) return;
  const e = Kern.restjahrErgebnis(x, rech.aktuell, rech.betrag, rech.aus), p = v => (v > 0 ? '+' : '') + eur(v);
  dialog(`<h2>Rechner: ${esc(x.konto)}</h2>${rech.datum ? `<p class="klein" style="margin-top:0">Vorbelegt mit deinen Eingaben vom ${datum(rech.datum)}.</p>` : ''}
    <p class="klein">Stand zum 31.12.${y}, gerechnet ab ${datum(st)} (${x.monatlich ? 'Zins monatlich, laufender Monat voll: ' + x.restZeit + (x.restZeit === 1 ? ' Monat' : ' Monate') : 'noch ' + String(Math.round(x.restZeit * 10) / 10).replace('.', ',') + ' Monate'}${x.restMonate ? ', ' + x.restMonate + ' weitere Monatsanfänge' : ''})${x.regel ? ` mit ${pct3(x.satz)} % pro Jahr` : ' (Konto ohne Regel: kein Zins, keine Sparrate)'}.</p>
    <div class="row2"><label class="f"><span>Aktueller Wert</span><input data-rech="aktuell" inputmode="decimal" value="${rech.aktuell != null ? zahlText(rech.aktuell) : ''}" placeholder="z. B. 25000"></label>
    <label class="f"><span>Eigener Betrag ±</span><span class="pmw"><input data-rech="betrag" inputmode="decimal" value="${rech.betrag != null ? zahlText(rech.betrag) : ''}" placeholder="z. B. -2000">${PM}</span></label></div>
    <table><tr><td class="l">Aktueller Wert</td><td>${eur(rech.aktuell || 0)}</td></tr>
    ${x.regel ? `<tr><td class="l">${x.satz < 0.03 ? 'Zins' : 'Rendite'} auf den aktuellen Wert</td><td>${p(e.zinsAktuell)}</td></tr>` : ''}
    ${x.sparrate ? `<tr><td class="l">Sparrate ${x.restMonate} × ${eur(x.sparrateMonat)}</td><td>${p(x.sparrate)}</td></tr><tr><td class="l">${x.satz < 0.03 ? 'Zins' : 'Rendite'} auf die Sparraten</td><td>${p(x.zinsSparrate)}</td></tr>` : ''}
    ${x.posten.map(q => `<tr><td class="l"><label style="display:flex;gap:8px;align-items:center;justify-content:flex-start;text-align:left"><input type="checkbox" style="width:auto;flex:none" data-rech-posten="${q.id}"${rech.aus.has(q.id) ? '' : ' checked'}><span>${esc(q.text)}<span class="q">${q.wann}${q.zins ? ', ' + (x.satz < 0.03 ? 'Zins' : 'Rendite') + ' ' + p(q.zins) : ''}</span></span></label></td><td>${p(q.betrag + q.zins)}</td></tr>`).join('')}
    ${rech.betrag ? `<tr><td class="l">Eigener Betrag</td><td>${p(rech.betrag)}</td></tr>` : ''}
    <tr class="sum"><td class="l">Erwartet zum 31.12.</td><td>${eur(e.ergebnis)}</td></tr></table>
    ${x.posten.length ? '<p class="klein">Ausstehende Buchungen aus Ereignissen, Rentenpunkten, Entnahmen und Überschuss. Haken entfernen, wenn eine Buchung schon im aktuellen Wert steckt.</p>' : ''}
    <div class="btns" style="margin-top:12px"><button class="b" data-aktion="rech-uebernehmen"${rech.aktuell == null ? ' disabled' : ''}>Als Prognose übernehmen</button><button class="b sec" data-aktion="dialog-zu">Abbrechen</button></div>`);
}
const zahlText = v => String(Math.round(v)).replace('.', ',');   // Kontostände: ganze Euro, ohne Monatsumrechnung
function vermoegenPrognoseHtml(y) {
  if (!d.vermoegen.konten.length) return '';
  const vp = Kern.vermoegenPrognose(d, y);
  let sp = 0, sv = 0;
  const zeilen = vp.konten.map(k => { const v = k.prognose != null ? k.prognose : k.plan; sp += k.plan || 0; sv += v || 0;
    return `<tr${k.prognose != null ? ' class="mark"' : ''}><td class="l">${esc(k.name)}<button class="info" data-aktion="vp-rechner" data-id="${k.id}" aria-label="Rechner" title="Rechner"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01M16 16h.01"/></svg></button>${k.rechner ? `<span class="q">aus Rechner vom ${datum(k.rechner.datum)}</span>` : k.prognose != null && k.geaendert ? `<span class="q">geändert am ${datum(k.geaendert)}</span>` : ''}</td><td>${eur(k.plan)}</td><td><input data-vp="${k.id}" inputmode="decimal" placeholder="${k.plan != null ? zahlText(k.plan) : ''}" value="${k.prognose != null ? zahlText(k.prognose) : ''}"></td><td>${k.prognose != null && k.plan != null ? eur(k.prognose - k.plan) : ''}</td></tr>`; }).join('');
  return `<div class="card"><h2>Vermögen zum 31.12.${y} (Prognose)</h2>
    <p class="klein">Erwarteter Kontostand am Jahresende. Leer = Rechnung. ${vp.datum ? 'Zuletzt geändert am ' + datum(vp.datum) + '.' : ''}</p>${hilfe('monatscheckV', `Zum Beispiel beim monatlichen Check. Beim Jahresabschluss sind diese Werte als Ist vorbelegt. „Stand speichern“ oben nimmt Cashflow und Vermögen in den Verlauf auf.`)}
    <div class="scroll"><table class="fix1"><tr><th class="l">Konto</th><th>Rechnung</th><th>Prognose</th><th>Abw.</th></tr>${zeilen}
    <tr class="sum"><td class="l">Summe</td><td>${eur(sp)}</td><td>${eur(sv)}</td><td>${eur(sv - sp)}</td></tr></table></div></div>`;
}
function verlaufChart(st, wert, plan, titel, abNull = true) {
  const werte = st.map(wert).concat([plan]), min = abNull ? Math.min(0, ...werte) : Math.min(...werte), max = Math.max(...werte), W = 600, H = 160, P = 28;
  const x = i => P + (st.length === 1 ? (W - 2 * P) / 2 : i * (W - 2 * P) / (st.length - 1)), yy = v => H - P - (v - min) / ((max - min) || 1) * (H - 2 * P);
  return `<h3 style="margin:10px 0 0;font-size:15px">${titel}</h3><div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${titel} je Prognose-Stand"><line x1="${P}" x2="${W - P}" y1="${yy(plan)}" y2="${yy(plan)}" stroke="var(--ink2)" stroke-dasharray="4 4"/><text x="${W - P}" y="${yy(plan) - 5}" text-anchor="end" font-size="11" fill="var(--ink2)">Plan</text>
    <polyline fill="none" stroke="var(--accent)" stroke-width="2.5" points="${st.map((s, i) => x(i) + ',' + yy(wert(s))).join(' ')}"/>${st.map((s, i) => `<circle cx="${x(i)}" cy="${yy(wert(s))}" r="4" fill="var(--accent)"/><text x="${x(i)}" y="${H - 8}" text-anchor="middle" font-size="11" fill="var(--ink2)">${s.datum.slice(8, 10)}.${s.datum.slice(5, 7)}.</text>`).join('')}</svg></div>`;
}
function verlauf(y) {
  const st = (d.jahre[y] && d.jahre[y].prognosen) || [];
  if (!st.length) return '<p class="muted">Noch keine gespeicherten Stände. Speichere monatlich oder wöchentlich einen Stand, dann siehst du hier, wie sich Cashflow und Vermögen entwickeln.</p>';
  const plan = Kern.jahresSumme(d, y, d.jahre[y].planStand ? 'planStand' : 'plan').uebrigMonat;
  const sv = st.filter(s => s.vermoegen), vPlan = sv.length ? sv[sv.length - 1].vermoegen.plan : null;
  return verlaufChart(st, s => s.uebrigMonat, plan, 'Überschuss pro Monat')
    + (sv.length ? verlaufChart(sv, s => s.vermoegen.summe, vPlan, 'Vermögen zum 31.12.', false) : '<p class="klein">Das Vermögen wird ab dem nächsten gespeicherten Stand mit aufgezeichnet.</p>')
    + `<div class="scroll"><table><tr><th class="l">Stand</th><th>Überschuss pro Monat</th><th>zum Plan</th>${sv.length ? '<th>Vermögen 31.12.</th><th>zum Plan</th>' : ''}</tr>${st.slice().reverse().map(s => `<tr><td class="l">${datum(s.datum)}</td><td>${eur(s.uebrigMonat)}</td><td>${eur(s.uebrigMonat - plan)}</td>${sv.length ? (s.vermoegen ? `<td>${eur(s.vermoegen.summe)}</td><td>${eur(s.vermoegen.summe - s.vermoegen.plan)}</td>` : '<td>–</td><td></td>') : ''}</tr>`).join('')}</table></div>`;
}

// ---------- Pflege-Excel ----------
async function pflegeExport() {
  try {
    const buf = await Pflege.exportieren(ExcelJS, d).xlsx.writeBuffer();
    reportBlob = { blob: new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), name: 'Finanzplan-Pflege_' + heute() + '.xlsx' };
    dialog(`<h2>Pflege-Excel ist fertig</h2><p class="muted">${esc(reportBlob.name)}. Ändere Plan und Protokolle in Excel und lies die Datei danach hier wieder ein.</p><div class="btns"><button class="b" data-aktion="report-speichern">Speichern</button><button class="b sec" data-aktion="dialog-zu">Schließen</button></div>`);
  } catch (e) { toast('Export fehlgeschlagen: ' + e.message); }
}
function pflegeImport() {
  const i = $('f-pflege'); i.onchange = async () => {
    const f = i.files[0]; i.value = ''; if (!f) return;
    try {
      const wb = XLSX.read(await f.arrayBuffer(), { type: 'array', cellDates: true });
      const r = Pflege.einlesen(wb, XLSX, d);
      if (!r.daten) return dialog(`<h2>Pflege-Excel</h2><p class="hinweis bad">${esc(r.fehler.join(' '))}</p><div class="btns" style="margin-top:12px"><button class="b sec" data-aktion="dialog-zu">Schließen</button></div>`);
      bereit = r.daten;
      dialog(`<h2>Pflege-Excel: ${r.aenderungen.length} Änderungen</h2>
        ${r.fehler.length ? `<p class="hinweis"><b>Bitte prüfen</b></p><ul class="liste">${r.fehler.map(x => '<li>' + esc(x) + '</li>').join('')}</ul>` : ''}
        ${r.aenderungen.length ? `<ul class="liste">${r.aenderungen.slice(0, 300).map(x => '<li>' + esc(x) + '</li>').join('')}${r.aenderungen.length > 300 ? `<li>… und ${r.aenderungen.length - 300} weitere</li>` : ''}</ul>` : '<p class="muted">Keine Änderungen gefunden.</p>'}
        <div class="btns" style="margin-top:12px">${r.aenderungen.length ? '<button class="b" data-aktion="pflege-uebernehmen">Änderungen übernehmen</button>' : ''}<button class="b sec" data-aktion="dialog-zu">Abbrechen</button></div>`);
    } catch (e) { toast('Einlesen fehlgeschlagen: ' + e.message); }
  }; i.click();
}

// ---------- Render ----------
function render() {
  const da = !!d;
  $('leer').hidden = da; $('tabs').style.display = da ? '' : 'none';
  document.querySelectorAll('section.view').forEach(s => s.classList.toggle('on', da && s.id === 'v-' + ui.view));
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.v === ui.view));
  document.body.classList.toggle('verborgen', ui.verborgen);
  if (!da) return;
  ({ uebersicht: renderUebersicht, erfassen: renderErfassen, prognose: renderPrognose, plan: renderPlan, wechsel: renderWechsel, protokolle: renderProtokolle, einst: renderEinst })[ui.view]();
}
function zeige(v) { ui.view = v; render(); window.scrollTo(0, 0); }

// ---------- Ereignisse ----------
document.addEventListener('click', ev => {
  const t = ev.target.closest('[data-aktion],[data-v]'); if (!t) return;
  if (t.dataset.v && !t.dataset.aktion) return zeige(t.dataset.v);
  const a = t.dataset.aktion;
  const aktionen = {
    'daten-oeffnen': datenOeffnen, 'excel-import': excelWaehlen, 'dialog-zu': dialogZu,
    'speichern': speichernTeilen, 'speichern-dialog': () => { dialogZu(); speichernTeilen(); },
    'view': () => zeige(t.dataset.v), 'plan-jahr': () => { ui.planJahr = +t.dataset.jahr; ui.alleJahre = false; zeige('plan'); },
    'view-plan-jahr': () => { ui.planJahr = +t.dataset.jahr; zeige('plan'); },
    'seg': () => { const f = t.dataset.feld, w = t.dataset.wert; if (f === 'erfArt' && w !== ui.erfArt) erf = ERF_LEER();   // Eingaben nicht in ein anderes Protokoll mitnehmen
      if (f === 'altRechnung') { Kern.alternativSetzen(d, 'aktiv', w === 'alt'); return geaendert(); } ui[f] = w === 'true' ? true : w === 'false' ? false : w; render(); },
    'jahr': () => { const j = +t.dataset.jahr; if (!j) return; ({ plan: () => ui.planJahr = j, abschluss: () => ui.abschlussJahr = j, planung: () => ui.planungJahr = j, prot: () => ui.protJahr = j, prog: () => ui.progJahr = j })[t.dataset.art](); render(); },
    'erf-chip': () => { erf[t.dataset.feld] = t.dataset.wert; if (t.dataset.feld === 'kat') erf.unterart = null; render(); },
    'erf-tag': () => { const x = new Date(); x.setDate(x.getDate() - +t.dataset.tage); erf.datum = new Date(x.getTime() - x.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); render(); },
    'erf-speichern': erfSpeichern, 'erf-neu': () => { erf = ERF_LEER(); render(); },
    'erf-bearbeiten': () => { const art = t.dataset.art || ui.erfArt, e = d.protokolle[art].find(x => x.id === t.dataset.id); if (!e) return; if (Kern.jahrGesperrt(d, e.jahr)) return toast('Das Jahr ' + e.jahr + ' ist abgeschlossen und kann nicht mehr geändert werden.'); if (t.dataset.art) { ui.erfArt = art; ui.view = 'erfassen'; } erf = Object.assign(ERF_LEER(), { id: e.id, datum: e.datum || heute(), kat: ui.erfArt === 'auto' ? e.art : e.kostenart, unterart: e.unterart || null, reise: e.reise || '', status: e.status || 'bezahlt', betrag: String(Math.abs(e.betrag)).replace('.', ','), liter: e.liter ? String(e.liter).replace('.', ',') : '', notiz: e.notiz || '', ausgabe: e.ausgabe || '', erstattung: e.betrag < 0 }); render(); window.scrollTo(0, 0); },
    'erf-loeschen': () => { if (confirm('Eintrag löschen?')) { try { Kern.eintragLoeschen(d, ui.erfArt, erf.id); erf = ERF_LEER(); geaendert(); toast('Gelöscht'); } catch (err) { toast(err.message); } } },
    'prog-speichern': () => { try { const y = ui.progJahr, a = aktJahr(); const st = Kern.prognoseStandSpeichern(d, y, y === a ? heute() : y < a ? y + '-12-31' : y + '-01-01'); geaendert(); toast('Stand gespeichert: ' + nf0.format(Math.round(st.uebrigMonat)) + ' € pro Monat' + (st.vermoegen ? ', Vermögen ' + nf0.format(Math.round(st.vermoegen.summe)) + ' €' : '')); } catch (e) { toast(e.message); } },
    'prot-export': protExportDialog, 'prot-export-los': protExport,
    'pflege-export': pflegeExport, 'pflege-import': pflegeImport,
    'pflege-uebernehmen': () => { d = Kern.normalisieren(bereit); bereit = null; dialogZu(); geaendert(); toast('Änderungen übernommen'); },
    'editor': () => editorStart(t.dataset.id, null, t.dataset.ziel), 'ed-fortschreiben': editorFortschreiben,
    'regel-info': () => regelInfo(t.dataset.id, t.dataset.jahr ? +t.dataset.jahr : null),
    'ed-regel-info': () => regelInfo(editorId, +t.dataset.jahr, true),
    'popup-zu': popupZu,
    'zu-speichern': () => { popupZu(); editorSpeichern(); },
    'zu-verwerfen': () => { popupZu(); dialogZu(true); },
    'popup-regel-laden': () => { popupZu(); const b = $('dialog-inhalt').querySelector(`[data-aktion="ed-regel-laden"][data-ab="${t.dataset.ab}"]`); if (b) b.click(); },
    'regel-bearbeiten': () => { const id = t.dataset.id, ab = t.dataset.ab; editorStart(id); if (ab) { const b = $('dialog-inhalt').querySelector(`[data-aktion="ed-regel-laden"][data-ab="${ab}"]`); if (b) b.click(); } }, 'regeln-inflation': regelnInflation,
    'regeln-inflation-ok': () => { const erg = Kern.inflationsRegelnNeu(d); dialogZu(); if (erg.length) { geaendert(); toast(`${erg.length} Positionen neu berechnet`); } else toast('Keine Änderung'); },
    'pm': () => vorzeichen(t),
    'ampel-info': () => { const w = t.dataset.wert; toast(`${t.dataset.jahr}: ${w === '' ? 'keine Planwerte' : 'Überschuss ' + nf0.format(Math.round(+w)) + ' € pro Monat'}, gelb unter ${nf0.format(Math.round(+t.dataset.schwelle))} €`); },
    'ed-ziel': () => { edZiel = t.dataset.wert; editor(editorId); },
    'ed-regel-weg': () => { const p = Kern.position(d, editorId); if (p && confirm('Regel löschen? Die Werte bleiben stehen.')) { Kern.regelLoeschen(p, +t.dataset.ab); editor(editorId); } },
    'ed-regel-laden': () => {
      const p = Kern.position(d, editorId), r = p && (p.regeln || []).find(x => x.ab === +t.dataset.ab); if (!r) return;
      const q = s => $('dialog-inhalt').querySelector(`[data-ed="${s}"]`);
      q('ab').value = r.ab; q('bis').value = Kern.istZahl(r.bis) ? r.bis : ''; q('art').value = r.art; q('ausf').value = r.ausfuehrung || 'auto';
      q('prozent').value = r.prozent ? String(Kern.r2(r.prozent * 100)).replace('.', ',') : ''; q('startwert').value = edWert(Kern.wert(p, r.ab));
      if (r.art === 'formel') {
        const g = r.grund || {}; q('startwert').value = Kern.istZahl(g.wert) ? edWert(g.wert) : ''; q('grundArt').value = g.art || 'konstant';
        q('prozent').value = g.prozent ? String(Kern.r2(g.prozent * 100)).replace('.', ',') : '';
        [1, 2].forEach(n => { const a = (r.anteile || [])[n - 1]; q('fq' + n).value = a ? a.position : ''; q('fa' + n).value = a ? String(Kern.r2(a.anteil * 100)).replace('.', ',') : ''; });
      }
      formelSichtbar();
      q('startwert').scrollIntoView({ block: 'center' }); toast('Regel in die Felder geladen. Ändern und „Anwenden“.');
    },
    'ed-neu-rechnen': () => {
      const p = Kern.position(d, editorId), y = +$('ed-neu-jahr').value; if (!p) return;
      const g = Kern.regelnNeuRechnen(d, p, y); editor(editorId);
      toast(g.length ? `${g.length} Jahre neu gerechnet (noch nicht gespeichert)` : 'Keine Änderung');
    },
    'alt-uebernehmen': alternativUebernahmeDialog,
    'alt-uebernehmen-los': () => { const r = Kern.alternativUebernehmen(d, heute()); if (r.fehler) return toast(r.fehler); dialogZu(); geaendert(); toast(r.meldung); },
    'alt-rueck': () => { if (!confirm('Übernahme rückgängig machen? Bei den betroffenen Positionen kommen Werte, Regeln und das alte Szenario zurück; spätere Änderungen und neue Szenario-Werte dieser Positionen gehen verloren.')) return; const r = Kern.alternativUebernahmeRueckgaengig(d); if (r.fehler) return toast(r.fehler); geaendert(); toast(r.meldung); },
    'alt-rueck-weg': () => { if (!confirm('Sicherung verwerfen? Danach lässt sich die Übernahme nicht mehr rückgängig machen.')) return; Kern.alternativUebernahmeVerwerfen(d); geaendert(); },
    'ed-alt-weg': () => { const p = Kern.position(d, editorId); if (p && confirm('Szenario-Werte dieser Position löschen?')) { Kern.alternativLoeschen(p); editor(editorId); } },
    'ed-quelle-neu': () => { const y = $('ed-quelle-jahr') && $('ed-quelle-jahr').value; if (!Kern.position(d, editorId) || !y) return; Kern.quelleNeu(d, editorId, y); editor(editorId); },
    'ed-quelle-weg': () => { Kern.quelleWeg(d, editorId, t.dataset.jahr); editor(editorId); },
    'alt-pos': () => editorStart(t.dataset.id, null, 'alt'),
    'ed-speichern': editorSpeichern, 'ed-einheit': () => { edEinheit = t.dataset.wert; editor(editorId); },
    'ed-loeschen': () => {
      if (!Kern.position(d, editorId)) return; const pr = Kern.positionLoeschenPruefen(d, editorId); if (pr.sperre) return alert(pr.sperre);
      for (const f of pr.fragen) if (!confirm(f)) return;
      Kern.positionLoeschen(d, editorId); editorSicherung = null; dialogZu(); geaendert();
    },
    'notiz': () => { const id = t.dataset.id; if (notizOffen.has(id)) notizOffen.delete(id); else notizOffen.add(id); render(); },
    'vp-rechner': () => rechnerOeffnen(t.dataset.id),
    'rech-uebernehmen': () => { const y = ui.progJahr, st = y === aktJahr() ? heute() : y + '-01-01', r = Kern.rechnerUebernehmen(d, y, rech.id, rech, st, heute()); if (r.fehler) return toast(r.fehler); dialogZu(); geaendert(); toast('Prognose übernommen'); },
    'ed-schieben': () => { if (Kern.positionVerschieben(d, editorId, +t.dataset.wert)) editor(editorId); },
    'ed-ausblenden': () => { const f = Kern.positionAusblendenFrage(d, editorId); if (!f || !confirm(f)) return; Kern.positionAusblenden(d, editorId); editor(editorId); },
    'ed-einblenden': () => { Kern.positionEinblenden(d, editorId); editor(editorId); },
    'neue-position': neuePosition,
    'np-anlegen': () => { const q = s => $('dialog-inhalt').querySelector(`[data-np="${s}"]`); const sich = { daten: JSON.stringify(d), ungespeichert }; const p = Kern.positionAnlegen(d, q('gruppe').value, q('name').value); editorStart(p.id, sich); },
    'abschliessen': abschliessen,
    'konto': () => kontoStart(t.dataset.id),
    'konto-neu': () => { const sich = { daten: JSON.stringify(d), ungespeichert }; const k = Kern.kontoAnlegen(d, 'Neues Konto'); kontoStart(k.id, sich); },
    'konto-loeschen': () => {
      if (!Kern.konto(d, editorId)) return;
      for (const f of Kern.kontoLoeschenPruefen(d, editorId).fragen) if (!confirm(f)) return;
      Kern.kontoLoeschen(d, editorId); editorSicherung = null; dialogZu(); geaendert();
    },
    'kauf': () => kaufStart(t.dataset.id),
    'stufe-neu': () => { const z = t.dataset.ziel, y = +$('stufe-jahr-' + z).value; if (!y) return; Kern.stufeNeu(d, z, editorId, y); stufeNeuZeichnen(z); },
    'stufe-weg': () => { const z = t.dataset.ziel; if (!Kern.stufen(d, z, editorId)) return; Kern.stufeWeg(d, z, editorId, t.dataset.jahr); stufeNeuZeichnen(z); },
    'infl-neu': () => { const y = +$('infl-jahr').value; if (!y) return; Kern.inflationJahrNeu(d, y); geaendert(); },
    'zerlegung': () => zerlegung(t.dataset.id, +t.dataset.jahr),
    'ereignis': () => ereignisStart(t.dataset.id),
    'ereignis-neu': () => { const sich = { daten: JSON.stringify(d), ungespeichert }, e = Kern.ereignisNeu(d, aktJahr()); ereignisStart(e.id, sich); },
    'ereignis-loeschen': () => { Kern.ereignisLoeschen(d, editorId); editorSicherung = null; dialogZu(); geaendert(); },
    'rechnung-an': () => { rechnungAn(); geaendert(); toast('Konten mit Regel werden jetzt gerechnet. Regel im Konto festlegen.'); },
    'weitere': () => weitereStart(t.dataset.id),
    'weitere-neu': () => { const sich = { daten: JSON.stringify(d), ungespeichert }, x = Kern.weitereNeu(d); weitereStart(x.id, sich); },
    'weitere-loeschen': () => { Kern.weitereLoeschen(d, editorId); editorSicherung = null; dialogZu(); geaendert(); },
    'kauf-neu': () => { const sich = { daten: JSON.stringify(d), ungespeichert }, x = Kern.kaufNeu(d, aktJahr()); kaufStart(x.id, sich); },
    'kauf-loeschen': () => { if (confirm('Kauf löschen?')) { Kern.kaufLoeschen(d, t.dataset.id); editorSicherung = null; dialogZu(); geaendert(); } },
    'ab-bestaetigen': () => { Kern.entwurfBestaetigen(d, ui.abschlussJahr, t.dataset.teil, t.dataset.id); geaendert(); },
    'ab-protokoll': () => { Kern.entwurfVorschlagUebernehmen(d, ui.abschlussJahr, t.dataset.id); geaendert(); },
    'ab-alle-bestaetigen': () => { const r = Kern.entwurfBestaetigen(d, ui.abschlussJahr, t.dataset.teil); if (r.meldung) toast(r.meldung); geaendert(); },
    'entwurf-zurueck': () => { if (confirm('Deine Eingaben für dieses Jahr verwerfen und die Vorschläge neu laden?')) { Kern.entwurfVerwerfen(d, ui.abschlussJahr); geaendert(); } },
    'planstand-abgleichen': () => { const y = ui.abschlussJahr, n = Kern.planStandAbweichungen(d, y).length; if (!n || !confirm(`Festgeschriebenen Plan ${y} für ${n} Position${n === 1 ? '' : 'en'} durch den aktuellen Plan ersetzen? Das Datum der Festschreibung bleibt, die Korrektur wird vermerkt.`)) return; Kern.planStandAbgleichen(d, y, heute()); geaendert(); toast(`Plan ${y} korrigiert`); },
    'jahr-oeffnen': () => { if (confirm(`Jahr ${ui.abschlussJahr} wieder öffnen? Die Ist-Werte bleiben als Vorbelegung erhalten. Folgejahre, die beim Abschluss angepasst wurden, werden nicht zurückgesetzt.`)) { Kern.jahrWiederOeffnen(d, ui.abschlussJahr); geaendert(); } },
    'festschreiben': () => { const y = ui.planungJahr; const j = d.jahre[y]; if (j && j.planStand && j.planStand.datum && !confirm(`Plan ${y} wurde am ${datum(j.planStand.datum)} schon festgeschrieben. Mit dem aktuellen Stand ersetzen?`)) return; Kern.planFestschreiben(d, y, heute()); geaendert(); toast(`Plan ${y} festgeschrieben`); },
    'pl-vorschlag': () => { const r = Kern.planWertSetzen(d, t.dataset.id, ui.planungJahr, +t.dataset.wert); if (r.fehler) return toast(r.fehler); if (r.meldung) toast(r.meldung); geaendert(); },
    'kurzreport': () => { const s = document.querySelector('[data-feld="reportJahr"]'); kurzreport(+((s && s.value) || standardAbschlussJahr()), t.dataset.format); },
    'report': () => { const s = document.querySelector('[data-feld="reportJahr"]'); report(+(t.dataset.jahr || (s && s.value) || ui.abschlussJahr)); },
    'report-speichern': () => { if (reportBlob) Datei.ausgeben(reportBlob.blob, reportBlob.name).then(() => dialogZu()).catch(e => { if (e && e.name !== 'AbortError') toast(e.message); }); },
    'start-zurueck': () => {
      if (!startStand || !confirm(`Alle Änderungen seit dem Start um ${startStand.zeit.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr zurücknehmen?\n\nDer Stand von damals wird wieder geöffnet und gespeichert.`)) return;
      const s = startStand; laden(JSON.parse(s.daten), meta.quelle); startStand = s; geaendert(); toast('Stand vom Start wiederhergestellt');
    },
    'backup': () => { const name = 'Finanzplan-Daten_' + heute() + '.json'; Datei.ausgeben(new Blob([JSON.stringify(datenInhalt(), null, 1)], { type: 'application/json' }), name).then(() => toast('Backup erstellt')).catch(e => { if (e && e.name !== 'AbortError') toast(e.message); }); },
    'backup-laden': () => { const i = $('f-daten'); i.onchange = async () => { const f = i.files[0]; i.value = ''; if (!f) return; try { const j = JSON.parse(await f.text()); Kern.normalisieren(j); if (!confirm('Den Stand auf dem Pi durch dieses Backup ersetzen?')) return; laden(j, 'Backup'); geaendert(); } catch (e) { toast(e.message); } }; i.click(); },
    'bericht': () => { const b = letzterBericht || d.importe[d.importe.length - 1]; dialog('<h2>Prüfbericht</h2>' + berichtHtml(b) + '<div class="btns" style="margin-top:12px"><button class="b sec" data-aktion="dialog-zu">Schließen</button></div>'); },
    'import-alles': () => { d = Kern.planErsetzen(d, bereit); bereit = null; dialogZu(); laden(d, meta.quelle); geaendert(); toast('Plan und Protokolle ersetzt'); },
    'import-vermoegen': () => { Kern.vermoegenUebernehmen(d, bereit); bereit = null; dialogZu(); geaendert(); toast('Vermögen übernommen, Plan und Protokolle unverändert'); },
    'import-protokolle': () => { ExcelImport.protokolleUebernehmen(d, bereit); bereit = null; dialogZu(); geaendert(); toast('Protokolle übernommen'); },
    'vergessen': async () => { await Datei.vergessen(); toast('Verbindung vergessen'); }
  };
  if (aktionen[a]) { ev.preventDefault(); aktionen[a](); }
});
document.addEventListener('input', ev => {
  const t = ev.target;
  if (t.dataset.ed === 'wert' || t.dataset.ed === 'altwert' || t.dataset.ed === 'startwert') { const z = $('dialog-inhalt').querySelector(`[data-ed-anders="${t.dataset.ed !== 'startwert' ? t.dataset.jahr : 'start'}"]`); if (z) z.innerHTML = edAnders(edAus(t.value)); return; }
  if (!t.dataset.erf || t.type === 'checkbox' || t.type === 'date') return;
  erf[t.dataset.erf] = t.value;
  if (t.dataset.erf === 'betrag' || t.dataset.erf === 'liter') { const k = $('v-erfassen').querySelector('.feldkopf'); const b = betrag(erf.betrag), l = Kern.zahl(erf.liter); if (k) k.textContent = 'Betrag in €' + (ui.erfArt === 'auto' && Kern.klein(erf.kat) === 'tanken' && b && l ? ' · ' + nf2.format(b / l) + ' €/l' : ''); }
});
document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && $('dialog').classList.contains('on')) { dialogZu(); return; } if (ev.key === 'Enter' && ev.target.dataset && ev.target.dataset.erf && ev.target.type !== 'checkbox') { ev.preventDefault(); erfSpeichern(); } });
document.addEventListener('change', ev => {
  const t = ev.target;
  if (t.dataset.erf) { erf[t.dataset.erf] = t.type === 'checkbox' ? t.checked : t.value; if (t.type === 'date' && !t.value) erf.datum = heute(); return; }
  if (t.dataset.rech) { const v = betrag(t.value); if (Number.isNaN(v)) return toast('Bitte eine Zahl eingeben.'); rech[t.dataset.rech] = v; return rechnerZeigen(); }
  if (t.dataset.rechPosten) { if (t.checked) rech.aus.delete(t.dataset.rechPosten); else rech.aus.add(t.dataset.rechPosten); return rechnerZeigen(); }
  // Ergebnis einer Kern-Setzfunktion anzeigen: Fehler als Hinweis, sonst speichern
  const fertig = (r, ohneSpeichern) => { if (r.fehler) return toast(r.fehler); if (r.meldung) toast(r.meldung); if (!ohneSpeichern && !r.unveraendert) geaendert(); };
  if (t.dataset.vp) return fertig(Kern.vermoegenPrognoseEingeben(d, ui.progJahr, t.dataset.vp, t.value, heute()));
  if (t.dataset.prog) return fertig(Kern.prognoseWertSetzen(d, ui.progJahr, t.dataset.prog, t.value, ui.einheit, heute()));
  if (t.dataset.ed) return editorFeld(t);
  if (t.dataset.ko) return kontoFeld(t);
  if (t.dataset.krkonto) { ui.krKonten = true; return fertig(Kern.kontoSetzen(d, t.dataset.krkonto, 'kurzreport', t.value)); }
  if (t.dataset.ev) return ereignisFeld(t);
  if (t.dataset.rp) return rpFeld(t);
  if (t.dataset.rpw) return fertig(Kern.weitereSetzen(d, editorId, t.dataset.rpw, t.type === 'checkbox' ? t.checked : t.value), true);
  if (t.dataset.rpd) return fertig(Kern.renteSetzen(d, t.dataset.rpd === 'art' ? 'dynamikArt' : 'dynamikProzent', t.value));
  if (t.dataset.rpa) return fertig(Kern.alternativRenteSetzen(d, t.dataset.rpa, t.value));
  if (t.dataset.rpp) return fertig(Kern.renteSetzen(d, t.dataset.rpp, t.value));
  if (t.dataset.vr === 'vonKonto' || t.dataset.vr === 'erstattungKonto' || t.dataset.vr === 'rentenwert' || t.dataset.vr === 'rentenwertJahr') return fertig(Kern.renteSetzen(d, t.dataset.vr, t.value));
  if (t.dataset.vr) return fertig(Kern.vermoegenSetzen(d, t.dataset.vr, t.value));
  if (t.dataset.av) return fertig(Kern.entwurfVermoegenSetzen(d, ui.abschlussJahr, t.dataset.id, t.dataset.av, t.value));
  if (t.dataset.ab) return fertig(Kern.entwurfSetzen(d, ui.abschlussJahr, t.dataset.id, t.dataset.ab, t.value, ui.einheit));
  if (t.dataset.pl) return fertig(Kern.planWertSetzen(d, t.dataset.id, ui.planungJahr, t.value, ui.einheit));
  if (t.dataset.feld && t.dataset.feld.includes('|')) {
    const [, typ, art, k] = t.dataset.feld.match(/^([^|]+)\|([^|]+)\|(.*)$/) || [];
    if (typ === 'zu') Kern.zuordnungSetzen(d, art, k, t.value);
    else if (typ === 'ein') { const r = Kern.eintragPositionSetzen(d, art, k, t.value); if (r.fehler) { toast(r.fehler); return render(); } }
    return geaendert();
  }
  if (t.dataset.param) return fertig(Kern.einstellungSetzen(d, t.dataset.param, t.value));
  if (t.dataset.alt) { if (t.dataset.alt === 'aktiv' || t.dataset.alt === 'name') fertig(Kern.alternativSetzen(d, t.dataset.alt, t.dataset.alt === 'aktiv' ? t.checked : t.value)); return; }
  if (t.dataset.km) { const r = Kern.kmSetzen(d, ui.protJahr, t.dataset.km, t.value); if (r.gesperrt) { toast(r.fehler); return render(); } return fertig(r); }
  if (t.dataset.stufe) { const r = Kern.stufeSetzen(d, t.dataset.stufe, editorId, t.dataset.jahr, t.value); return fertig(r, t.dataset.stufe === 'konto'); }
  if (t.dataset.inflation) return fertig(Kern.inflationSetzen(d, t.dataset.inflation, t.value));
  if (t.dataset.gruppe) { if (Kern.gruppeUmbenennen(d, t.dataset.gruppe, t.value)) geaendert(); }
});
$('btn-einst').addEventListener('click', () => { if (d) zeige('einst'); });
$('btn-verbergen').addEventListener('click', () => { ui.verborgen = !ui.verborgen; render(); });
$('speichern2').addEventListener('click', speichernTeilen);
$('zuletzt').addEventListener('click', zuletztOeffnen);
$('dialog').addEventListener('click', ev => { if (ev.target.id === 'dialog') dialogZu(); });

// ---------- Start ----------
(async function start() {
  render();
  if (await Pi.pruefen()) {
    modus = 'pi';
    try { const j = await Pi.datenLaden(); if (j) { laden(j, 'Pi'); return; } } catch (e) { toast(e.message); }
    $('leer-status').textContent = 'Auf dem Pi gibt es noch keine Daten-Datei. Öffne ein Backup oder erzeuge sie aus dem Finanzen-Excel.';
    return;
  }
  const g = await Datei.hatGemerkt();
  if (g.daten) { $('zuletzt').hidden = false; $('zuletzt').textContent = 'Zuletzt verwendet öffnen (' + g.daten + ')'; }
})();
