// Oberfläche der Finanzplan-App. Persönliche Daten kommen nur aus der geladenen Daten-Datei.
'use strict';
const $ = id => document.getElementById(id);
let d = null, meta = {}, ungespeichert = false, speicherFehler = false, modus = 'datei', letzterBericht = null, bereit = null;
const ui = { view: 'uebersicht', planJahr: null, einheit: 'monat', alleJahre: false, abschlussJahr: null, planungJahr: null, nurMarkiert: false, protArt: 'auto', protJahr: null, verborgen: false };
const heute = () => new Date().toISOString().slice(0, 10);
const aktJahr = () => new Date().getFullYear();

// ---------- Format ----------
const nf0 = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const z = h => '<span class="zahl">' + h + '</span>';
const eur = v => v == null || isNaN(v) ? '–' : z(nf0.format(Math.round(v) || 0) + ' €');
const eur2 = v => v == null || isNaN(v) ? '–' : z(nf2.format(v) + ' €');
const datum = s => s ? s.slice(8, 10) + '.' + s.slice(5, 7) + '.' + s.slice(0, 4) : '–';
const anz = v => v == null ? null : ui.einheit === 'monat' ? v / 12 : v;
const einh = () => ui.einheit === 'monat' ? 'pro Monat' : 'pro Jahr';
const eingabeWert = v => v == null ? '' : String(Kern.r2(anz(v))).replace('.', ',');
function betrag(s) {
  s = String(s == null ? '' : s).trim().replace(/\s|€/g, ''); if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = Number(s); return isFinite(n) ? n : NaN;
}
const ausEingabe = s => { const n = betrag(s); return n == null || isNaN(n) ? n : Kern.r2(ui.einheit === 'monat' ? n * 12 : n); };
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
function laden(j, quelle) {
  d = Kern.normalisieren(j); meta.quelle = quelle;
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
    <div class="btns" style="margin-top:12px"><button class="b" data-aktion="import-alles">Plan und Protokolle ersetzen</button><button class="b sec" data-aktion="import-protokolle">Nur Protokolle übernehmen</button><button class="b sec" data-aktion="dialog-zu">Abbrechen</button></div>`);
}
function berichtHtml(b) {
  const l = (t, a, k) => a && a.length ? `<p class="hinweis ${k}"><b>${t}</b></p><ul class="liste">${a.map(x => '<li>' + esc(x) + '</li>').join('')}</ul>` : '';
  const prot = (b.protokolle || []).map(p => `${esc(p.tab)}: ${p.anzahl} Einträge, ${eur(p.summe)}`).join(' · ');
  const k = (b.kontrolle || []).length ? `<details><summary>Kontrolle Überschuss pro Monat je Jahr (Excel / App)</summary><div class="scroll"><table><tr><th class="l">Jahr</th><th>Excel</th><th>App</th><th>Differenz</th></tr>${b.kontrolle.map(x => `<tr><td class="l">${x.jahr}</td><td>${eur2(x.excel)}</td><td>${eur2(x.app)}</td><td>${eur2(x.diff)}</td></tr>`).join('')}</table></div></details>` : '';
  return `<p class="muted">${esc(b.datei)} · ${datum(b.datum)}${prot ? '<br>' + prot : ''}</p>${l('Fehler', b.fehler, 'bad')}${l('Bitte prüfen', b.warnungen, '')}${l('Hinweise', b.hinweise, 'ok')}${k}`;
}

// ---------- Dialog ----------
function dialog(html) { $('dialog-inhalt').innerHTML = html; $('dialog').classList.add('on'); }
function dialogZu() { $('dialog').classList.remove('on'); $('dialog-inhalt').innerHTML = ''; editorId = null; }

// ---------- Bausteine ----------
function jahrStatus(y) {
  const j = d.jahre[y];
  if (j && j.status === 'abgeschlossen') return '<span class="tag ok">abgeschlossen</span>';
  if (j && j.planStand) return '<span class="tag">Plan vom ' + (j.planStand.datum ? datum(j.planStand.datum) : 'Import') + '</span>';
  return y <= aktJahr() + 1 ? '<span class="tag warn">nicht festgeschrieben</span>' : '<span class="tag">Plan</span>';
}
function positionsAuswahl(name, wert, leerText) {
  const opt = d.gruppen.map(g => `<optgroup label="${esc(g.name)}">${Kern.positionenVon(d, g.id).map(p => `<option value="${p.id}"${p.id === wert ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</optgroup>`).join('');
  return `<select data-feld="${name}"><option value="">${esc(leerText || '– keine –')}</option>${opt}</select>`;
}
function jahrWahl(art, jahr, liste) {
  const i = liste.indexOf(jahr);
  return `<div class="jahrwahl"><button data-aktion="jahr" data-art="${art}" data-jahr="${liste[i - 1] || ''}"${i <= 0 ? ' disabled' : ''}>‹</button><b>${jahr || '–'}</b><button data-aktion="jahr" data-art="${art}" data-jahr="${liste[i + 1] || ''}"${i < 0 || i >= liste.length - 1 ? ' disabled' : ''}>›</button></div>`;
}
const seg = (feld, optionen, wert) => `<div class="seg">${optionen.map(([v, t]) => `<button data-aktion="seg" data-feld="${feld}" data-wert="${v}"${String(wert) === String(v) ? ' class="on"' : ''}>${t}</button>`).join('')}</div>`;

// ---------- Übersicht ----------
function renderUebersicht() {
  const jahre = Kern.jahresListe(d), a = aktJahr();
  const y = jahre.includes(a) ? a : jahre[jahre.length - 1];
  const istJ = !!(d.jahre[y] && d.jahre[y].ist);
  const s = Kern.jahresSumme(d, y, istJ ? 'ist' : 'plan');
  const amp = Kern.ampel(d, s.uebrigMonat);
  const band = Kern.ampelBand(d, y, 20);
  const vj = y - 1, la = Kern.letztesAbgeschlossen(d);
  const schritte = [];
  if (new Date().getMonth() < 11 && jahre.includes(vj) && !(d.jahre[vj] && d.jahre[vj].status === 'abgeschlossen')) schritte.push(`Jahr ${vj} ist noch nicht abgeschlossen.`);
  if (!(d.jahre[y] && d.jahre[y].planStand) && !istJ) schritte.push(`Der Plan ${y} ist noch nicht festgeschrieben.`);
  if (new Date().getMonth() === 11 && !(d.jahre[y + 1] && d.jahre[y + 1].planStand)) schritte.push(`Im Januar: Jahr ${y} abschließen und ${y + 1} planen.`);
  const imp = d.importe[d.importe.length - 1];
  $('v-uebersicht').innerHTML = `
  <div class="card hero"><div class="label">Überschuss pro Monat ${y} (${istJ ? 'Ist' : 'Plan'})</div>
    <div class="ampel"><div class="dot ${amp}"></div><div class="big">${eur(s.uebrigMonat)}</div></div>
    <div class="sub">Einnahmen ${eur(s.ein / 12)} · Ausgaben ${eur(s.aus / 12)} pro Monat · ${jahrStatus(y)}</div></div>
  <div class="card"><h2>Ampel für die nächsten 20 Jahre</h2>
    <div class="band">${band.map(b => `<div class="amp ${b.ampel}" title="${b.jahr}"><b>${String(b.jahr).slice(2)}</b>${b.uebrigMonat == null ? '–' : z(nf0.format(Math.round(b.uebrigMonat)))}</div>`).join('')}</div>
    <p class="klein">Überschuss pro Monat nach Plan. Rot: Verlust, gelb: unter ${eur(d.einstellungen.ampelGelb)}, grün: ab ${eur(d.einstellungen.ampelGelb)}. Grau: keine Planwerte. Ein negativer Überschuss ist nur eine Warnung: eine Tagesgeld-Entnahme planst du selbst als Einnahme.</p></div>
  ${schritte.length ? `<div class="card"><h2>Nächste Schritte</h2><ul class="liste">${schritte.map(t => '<li>' + esc(t) + '</li>').join('')}</ul><div class="btns" style="margin-top:10px"><button class="b" data-aktion="view" data-v="wechsel">Zum Jahreswechsel</button></div></div>` : ''}
  <div class="card"><h2>Jahre</h2><div class="scroll"><table><tr><th class="l">Jahr</th><th>Überschuss/Monat</th><th class="l">Stand</th></tr>
    ${jahre.map(j => { const x = Kern.jahresSumme(d, j, d.jahre[j] && d.jahre[j].ist ? 'ist' : 'plan'); return `<tr class="klick" data-aktion="plan-jahr" data-jahr="${j}"><td class="l">${j}</td><td>${eur(x.uebrigMonat)}</td><td class="l">${jahrStatus(j)}${d.jahre[j] && d.jahre[j].ist ? ' <span class="klein">Ist</span>' : ''}</td></tr>`; }).join('')}
  </table></div>${la ? `<p class="klein">Zuletzt abgeschlossen: ${la}</p>` : ''}</div>
  ${imp ? `<p class="klein" style="padding:0 6px">Letzter Excel-Import: ${datum(imp.datum)}${imp.warnungen && imp.warnungen.length ? ', ' + imp.warnungen.length + ' Punkte zu prüfen (Einstellungen)' : ''}.</p>` : ''}`;
}

// ---------- Jahresplan ----------
function renderPlan() {
  const jahre = Kern.jahresListe(d);
  if (!jahre.includes(ui.planJahr)) ui.planJahr = jahre[0];
  const y = ui.planJahr, jd = d.jahre[y] || {}, mitIst = !!(jd.ist);
  const kopf = `<div class="card"><div class="leiste">${ui.alleJahre ? '<b>Alle Jahre</b>' : jahrWahl('plan', y, jahre)}
    ${seg('einheit', [['monat', 'Monat'], ['jahr', 'Jahr']], ui.einheit)}${seg('alleJahre', [['false', 'Ein Jahr'], ['true', 'Alle Jahre']], ui.alleJahre)}</div>
    <p class="klein" style="margin-bottom:0">Werte ${einh()}, Ausgaben positiv. Tippe auf eine Position, um sie für alle Jahre zu bearbeiten. ${ui.alleJahre ? '' : jahrStatus(y)}</p></div>`;
  let tabelle;
  if (ui.alleJahre) {
    tabelle = `<div class="card"><div class="scroll"><table><tr><th class="l">Position</th>${jahre.map(j => `<th>${j}</th>`).join('')}</tr>
      ${d.gruppen.map(g => `<tr class="gr"><td class="l" colspan="${jahre.length + 1}">${esc(g.name)}</td></tr>` +
        Kern.positionenVon(d, g.id).map(p => `<tr class="klick" data-aktion="editor" data-id="${p.id}"><td class="l">${esc(p.name)}</td>${jahre.map(j => `<td>${eur(anz(Kern.wert(p, j)))}</td>`).join('')}</tr>`).join('') +
        `<tr class="sum"><td class="l">Summe</td>${jahre.map(j => `<td>${eur(anz(Kern.jahresSumme(d, j, 'plan').gruppen[g.id]))}</td>`).join('')}</tr>`).join('')}
      <tr class="sum"><td class="l">Überschuss pro Monat</td>${jahre.map(j => { const s = Kern.jahresSumme(d, j, 'plan'); return `<td><span class="tag ${{ rot: 'bad', gelb: 'warn', gruen: 'ok' }[Kern.ampel(d, s.uebrigMonat)] || ''}">${eur(s.uebrigMonat)}</span></td>`; }).join('')}</tr>
    </table></div></div>`;
  } else {
    const vj = jahre.includes(y - 1) ? y - 1 : null;
    const sp = mitIst ? ['Plan 1.1.', 'Ist', 'Abweichung'] : ['Plan ' + y, vj ? (d.jahre[vj] && d.jahre[vj].ist ? 'Ist ' : 'Plan ') + vj : 'Vorjahr', 'Änderung'];
    const werte = p => {
      if (mitIst) { const a = Kern.wertAus(d, p, y, 'planStand'), b = Kern.wertAus(d, p, y, 'ist'); return [a, b]; }
      const b = vj ? (d.jahre[vj] && d.jahre[vj].ist ? Kern.wertAus(d, p, vj, 'ist') : Kern.wert(p, vj)) : null; return [Kern.wert(p, y), b];
    };
    const sum = (gid) => { const a = mitIst ? Kern.jahresSumme(d, y, 'planStand') : Kern.jahresSumme(d, y, 'plan'); const b = mitIst ? Kern.jahresSumme(d, y, 'ist') : vj ? Kern.jahresSumme(d, vj, d.jahre[vj] && d.jahre[vj].ist ? 'ist' : 'plan') : null; return gid ? [a.gruppen[gid], b && b.gruppen[gid]] : [a.uebrigMonat * 12, b && b.uebrigMonat * 12]; };
    const delta = (a, b) => a == null || b == null ? null : mitIst ? b - a : a - b;
    tabelle = `<div class="card"><div class="scroll"><table><tr><th class="l">Position</th><th>${sp[0]}</th><th>${sp[1]}</th><th>${sp[2]}</th></tr>
      ${d.gruppen.map(g => `<tr class="gr"><td class="l" colspan="4">${esc(g.name)}${g.richtung === 'ein' && !/einnahm/i.test(g.name) ? ' <span class="klein">Einnahmen</span>' : ''}</td></tr>` +
        Kern.positionenVon(d, g.id).map(p => { const [a, b] = werte(p); const t = p.textwerte[y]; return `<tr class="klick" data-aktion="editor" data-id="${p.id}"><td class="l">${esc(p.name)}${t ? `<span class="q">${esc(t)}</span>` : ''}</td><td>${eur(anz(a))}</td><td>${eur(anz(b))}</td><td>${eur(anz(delta(a, b)))}</td></tr>`; }).join('') +
        (() => { const [a, b] = sum(g.id); return `<tr class="sum"><td class="l">Summe ${esc(g.name)}</td><td>${eur(anz(a))}</td><td>${eur(anz(b))}</td><td>${eur(anz(delta(a, b)))}</td></tr>`; })()).join('')}
      ${(() => { const [a, b] = sum(null); return `<tr class="sum"><td class="l">Überschuss ${einh()}</td><td>${eur(anz(a))}</td><td>${eur(anz(b))}</td><td>${eur(anz(delta(a, b)))}</td></tr>`; })()}
    </table></div><div class="btns" style="margin-top:12px"><button class="b sec" data-aktion="neue-position">+ Position</button></div></div>`;
  }
  $('v-plan').innerHTML = kopf + tabelle;
}

// ---------- Zeilen-Editor ----------
let editorId = null;
function editor(id) {
  editorId = id; const p = Kern.position(d, id); if (!p) return dialogZu();
  const jahre = Kern.jahresListe(d), bis = jahre[jahre.length - 1] || aktJahr();
  const bisListe = []; for (let y = jahre[0] || aktJahr(); y <= Math.max(bis, aktJahr()) + 30; y++) bisListe.push(y);
  const start = jahre.includes(aktJahr() + 1) ? aktJahr() + 1 : jahre[0];
  dialog(`<h2>Position bearbeiten</h2>
    <label class="f"><span>Name</span><input data-ed="name" value="${esc(p.name)}"></label>
    <div class="row2"><label class="f"><span>Gruppe</span><select data-ed="gruppe">${d.gruppen.map(g => `<option value="${g.id}"${g.id === p.gruppe ? ' selected' : ''}>${esc(g.name)}</option>`).join('')}</select></label>
    <label class="f"><span>Notiz</span><input data-ed="notiz" value="${esc(p.notiz || '')}"></label></div>
    <div class="card" style="background:var(--bg)"><h2>Ab einem Jahr für alle Folgejahre</h2>
      <div class="row2"><label class="f"><span>Ab Jahr</span><select data-ed="ab">${jahre.map(y => `<option${y === start ? ' selected' : ''}>${y}</option>`).join('')}</select></label>
      <label class="f"><span>Wert ${einh()}</span><input data-ed="startwert" inputmode="decimal" placeholder="Wert im Startjahr"></label>
      <label class="f"><span>Danach</span><select data-ed="art"><option value="konstant">gleich bleibend</option><option value="inflation">mit Inflation</option><option value="prozent">um % pro Jahr</option></select></label>
      <label class="f"><span>% pro Jahr (nur bei „um %“)</span><input data-ed="prozent" inputmode="decimal" placeholder="z. B. 6,5"></label>
      <label class="f"><span>Bis Jahr</span><select data-ed="bis">${bisListe.map(y => `<option${y === bis ? ' selected' : ''}>${y}</option>`).join('')}</select></label></div>
      <button class="b" data-aktion="ed-fortschreiben">Anwenden</button></div>
    <div class="scroll"><table><tr><th class="l">Jahr</th><th>Wert ${einh()}</th><th class="l">Text im Excel</th></tr>
      ${jahre.map(y => `<tr><td class="l">${y}${d.jahre[y] && d.jahre[y].status === 'abgeschlossen' ? ' <span class="klein">abgeschl.</span>' : ''}</td><td><input data-ed="wert" data-jahr="${y}" inputmode="decimal" value="${eingabeWert(Kern.wert(p, y))}"></td><td class="l klein">${esc(p.textwerte[y] || '')}</td></tr>`).join('')}
    </table></div>
    <p class="klein">Leeres Feld = kein Wert in diesem Jahr. Abgeschlossene Jahre behalten ihr Ist, hier änderst du nur den Plan.</p>
    <div class="btns" style="margin-top:12px"><button class="b" data-aktion="dialog-zu">Fertig</button><button class="b sec" data-aktion="ed-loeschen">Position löschen</button></div>`);
}
function editorFeld(el) {
  const p = Kern.position(d, editorId); if (!p) return;
  const f = el.dataset.ed;
  if (f === 'name') p.name = Kern.norm(el.value) || p.name;
  else if (f === 'notiz') p.notiz = el.value.trim();
  else if (f === 'gruppe') { p.gruppe = el.value; d.positionen = d.positionen.filter(x => x !== p); const i = d.positionen.map(x => x.gruppe).lastIndexOf(p.gruppe); d.positionen.splice(i + 1, 0, p); }
  else if (f === 'wert') { const v = ausEingabe(el.value); if (Number.isNaN(v)) { toast('Bitte eine Zahl eingeben.'); return; } if (v == null) delete p.werte[el.dataset.jahr]; else p.werte[el.dataset.jahr] = v; }
  else return;
  geaendert();
}
function editorFortschreiben() {
  const p = Kern.position(d, editorId); const q = s => $('dialog-inhalt').querySelector(`[data-ed="${s}"]`);
  const v = ausEingabe(q('startwert').value); if (v == null || Number.isNaN(v)) return toast('Bitte einen Startwert eingeben.');
  const art = q('art').value, pr = betrag(q('prozent').value);
  if (art === 'prozent' && (pr == null || isNaN(pr))) return toast('Bitte % pro Jahr eingeben.');
  const ab = +q('ab').value, bis = +q('bis').value; if (bis < ab) return toast('„Bis Jahr“ liegt vor „Ab Jahr“.');
  Kern.fortschreiben(d, p, ab, v, art, (pr || 0) / 100, bis);
  geaendert(); editor(editorId); toast(`Werte ${ab} bis ${bis} gesetzt`);
}
function neuePosition() {
  dialog(`<h2>Neue Position</h2><label class="f"><span>Name</span><input data-np="name"></label>
    <label class="f"><span>Gruppe</span><select data-np="gruppe">${d.gruppen.map(g => `<option value="${g.id}">${esc(g.name)}</option>`).join('')}</select></label>
    <div class="btns"><button class="b" data-aktion="np-anlegen">Anlegen und bearbeiten</button><button class="b sec" data-aktion="dialog-zu">Abbrechen</button></div>`);
}

// ---------- Jahreswechsel ----------
function abschlussJahre() { const a = aktJahr(); return Kern.jahresListe(d).filter(y => y <= a); }
// Im Dezember das laufende Jahr, sonst das Vorjahr, solange es offen ist (frühere Jahre über die Pfeile)
function standardAbschlussJahr() {
  const l = abschlussJahre(), offen = y => l.includes(y) && !(d.jahre[y] && d.jahre[y].status === 'abgeschlossen');
  const a = aktJahr(); if (new Date().getMonth() < 11 && offen(a - 1)) return a - 1; if (l.includes(a)) return a; return l[l.length - 1];
}
function entwurf(y) { const j = d.jahre[y] || (d.jahre[y] = {}); return j.entwurf || (j.entwurf = {}); }
function renderWechsel() {
  const jahre = Kern.jahresListe(d);
  if (!ui.abschlussJahr || !jahre.includes(ui.abschlussJahr)) ui.abschlussJahr = standardAbschlussJahr();
  const y = ui.abschlussJahr, jd = d.jahre[y] || {}, zu = jd.status === 'abgeschlossen';
  let abschluss;
  if (!y) abschluss = '<p class="muted">Kein Jahr zum Abschließen.</p>';
  else if (zu) {
    const pl = Kern.jahresSumme(d, y, 'planStand'), is = Kern.jahresSumme(d, y, 'ist');
    abschluss = `<p>Jahr ${y} ist abgeschlossen am ${datum(jd.abgeschlossenAm)}. Überschuss pro Monat: Plan ${eur(pl.uebrigMonat)}, Ist ${eur(is.uebrigMonat)}.</p>
      <div class="btns"><button class="b" data-aktion="report" data-jahr="${y}">Report erzeugen</button>${Kern.letztesAbgeschlossen(d) === y ? `<button class="b sec" data-aktion="jahr-oeffnen">Wieder öffnen (späte Korrektur)</button>` : ''}<button class="b sec" data-aktion="view-plan-jahr" data-jahr="${y}">Plan und Ist ansehen</button></div>`;
  } else {
    const vs = Kern.abschlussVorschlag(d, y), ent = entwurf(y);
    const ist = x => ent[x.id] && ent[x.id].ist !== undefined ? ent[x.id].ist : x.vorschlag;
    const qText = { protokoll: 'aus Protokoll', plan: 'Plan', 'plan-ohne-eintrag': 'Plan, kein Protokolleintrag' };
    const sum = (g, f) => vs.filter(x => x.gruppe === g.id).reduce((s, x) => s + (f(x) || 0), 0);
    let ein = 0, aus = 0, einP = 0, ausP = 0;
    const zeilen = d.gruppen.map(g => {
      const sp = sum(g, x => x.plan), si = sum(g, ist);
      if (g.richtung === 'ein') { ein += si; einP += sp; } else { aus += si; ausP += sp; }
      return `<tr class="gr"><td class="l" colspan="4">${esc(g.name)}</td></tr>` + vs.filter(x => x.gruppe === g.id).map(x => {
        const v = ist(x), abw = x.plan != null && v != null && Math.abs(v - x.plan) > 0.005, fort = (ent[x.id] && ent[x.id].fort) || 'nein';
        return `<tr${x.quelle === 'plan-ohne-eintrag' ? ' class="mark"' : ''}><td class="l">${esc(x.name)}<span class="q">${qText[x.quelle]}${x.quelle === 'protokoll' && x.plan != null ? ' · Plan ' + eur(x.plan) : ''}</span></td><td>${eur(x.plan)}</td>
          <td><input data-ab="ist" data-id="${x.id}" inputmode="decimal" value="${v == null ? '' : String(v).replace('.', ',')}"></td>
          <td>${abw ? `<select data-ab="fort" data-id="${x.id}"><option value="nein"${fort === 'nein' ? ' selected' : ''}>Folgejahre unverändert</option><option value="differenz"${fort === 'differenz' ? ' selected' : ''}>Differenz übernehmen</option><option value="inflation"${fort === 'inflation' ? ' selected' : ''}>ab Ist mit Inflation</option></select>` : ''}</td></tr>`;
      }).join('') + `<tr class="sum"><td class="l">Summe</td><td>${eur(sp)}</td><td>${eur(si)}</td><td></td></tr>`;
    }).join('');
    abschluss = `<p class="klein">Jahreswerte. Ist ist vorbelegt: Protokollsummen, sonst der Plan. Ändere nur, was abweicht. Bei einer Abweichung wählst du, ob die Folgejahre angepasst werden: „Differenz übernehmen“ verschiebt die geplanten Werte um dieselbe Differenz (geplante Sprünge bleiben), „ab Ist mit Inflation“ schreibt sie neu fort. Der Entwurf wird mit der Daten-Datei gespeichert.</p>
      <div class="scroll"><table><tr><th class="l">Position</th><th>Plan</th><th>Ist</th><th class="l">Folgejahre</th></tr>${zeilen}
      <tr class="sum"><td class="l">Überschuss pro Monat</td><td>${eur((einP - ausP) / 12)}</td><td>${eur((ein - aus) / 12)}</td><td></td></tr></table></div>
      <div class="btns" style="margin-top:12px"><button class="b" data-aktion="abschliessen">Jahr ${y} abschließen</button><button class="b sec" data-aktion="report" data-jahr="${y}">Report (Zwischenstand)</button><button class="b sec" data-aktion="entwurf-zurueck">Vorschläge neu laden</button></div>`;
  }
  // Planung
  const la = Kern.letztesAbgeschlossen(d);
  const kandidaten = jahre.filter(x => !(d.jahre[x] && d.jahre[x].status === 'abgeschlossen') && x > (la || 0));
  if (!ui.planungJahr || !kandidaten.includes(ui.planungJahr)) ui.planungJahr = kandidaten.includes(aktJahr() + 1) && !(la && la < aktJahr()) ? aktJahr() + 1 : kandidaten[0];
  const py = ui.planungJahr;
  let planung = '<p class="muted">Kein Jahr zum Planen.</p>';
  if (py) {
    const pv = Kern.planungsVergleich(d, py), pj = d.jahre[py] || {};
    const markiert = pv.filter(x => x.markiert).length;
    const liste = ui.nurMarkiert ? pv.filter(x => x.markiert) : pv;
    planung = `<div class="leiste">${jahrWahl('planung', py, kandidaten)}${seg('nurMarkiert', [['false', 'Alle'], ['true', 'Nur markierte (' + markiert + ')']], ui.nurMarkiert)}</div>
      <p class="klein">Jahreswerte. Basis ist das ${pv[0] && pv[0].basisArt === 'ist' ? 'Ist' : 'Plan'} ${py - 1}. Markiert: Plan weicht um mehr als ${Math.round(d.einstellungen.schwelleProzent * 100)} % und mehr als ${eur(d.einstellungen.schwelleBetrag)} von der Basis ab. ${jahrStatus(py)}</p>
      <div class="scroll"><table><tr><th class="l">Position</th><th>Basis ${py - 1}</th><th>+ Inflation</th><th>Plan ${py}</th><th></th></tr>
      ${d.gruppen.map(g => { const l = liste.filter(x => x.gruppe === g.id); return l.length ? `<tr class="gr"><td class="l" colspan="5">${esc(g.name)}</td></tr>` + l.map(x => `<tr${x.markiert ? ' class="mark"' : ''}><td class="l">${esc(x.name)}${x.grund ? `<span class="q">${esc(x.grund)}</span>` : ''}</td><td>${eur(x.basis)}</td><td>${eur(x.vorschlag)}</td>
        <td><input data-pl="plan" data-id="${x.id}" inputmode="decimal" value="${x.plan == null ? '' : String(x.plan).replace('.', ',')}"></td>
        <td>${x.vorschlag != null ? `<button class="b sec" style="padding:4px 8px;font-size:13px" data-aktion="pl-vorschlag" data-id="${x.id}" data-wert="${x.vorschlag}">übernehmen</button>` : ''}</td></tr>`).join('') : ''; }).join('')}
      </table></div>
      <div class="btns" style="margin-top:12px"><button class="b" data-aktion="festschreiben">Plan ${py} festschreiben</button><button class="b sec" data-aktion="neue-position">+ Position</button><button class="b sec" data-aktion="view-plan-jahr" data-jahr="${py}">Alle Jahre der Positionen bearbeiten</button></div>
      <p class="klein">„übernehmen“ setzt nur das Jahr ${py}. Für die Folgejahre nutzt du die Position im Jahresplan („ab Jahr …“).</p>`;
  }
  $('v-wechsel').innerHTML = `<div class="card"><div class="leiste"><h2 style="margin:0">Jahr abschließen</h2>${y ? jahrWahl('abschluss', y, abschlussJahre()) : ''}</div>${abschluss}</div>
    <div class="card"><h2>Neues Jahr planen</h2>${planung}</div>`;
}
function abschliessen() {
  const y = ui.abschlussJahr, vs = Kern.abschlussVorschlag(d, y), ent = entwurf(y);
  const eing = vs.map(x => ({ id: x.id, ist: ent[x.id] && ent[x.id].ist !== undefined ? ent[x.id].ist : x.vorschlag, fortschreiben: (ent[x.id] && ent[x.id].fort) || 'nein' }));
  const fort = eing.filter(e => e.fortschreiben !== 'nein').length;
  if (!confirm(`Jahr ${y} abschließen?\n\nDie Ist-Werte werden gespeichert${fort ? ` und ${fort} Positionen in den Folgejahren angepasst` : ''}. Das zuletzt abgeschlossene Jahr kannst du später wieder öffnen.`)) return;
  Kern.jahrAbschliessen(d, y, eing, heute());
  delete d.jahre[y].entwurf;
  ui.planungJahr = y + 1; geaendert(); toast(`Jahr ${y} abgeschlossen`);
}

// ---------- Protokolle ----------
const PROT = { auto: 'Auto', gesundheit: 'Gesundheit', urlaub: 'Urlaub' };
function renderProtokolle() {
  const art = ui.protArt, liste = d.protokolle[art] || [];
  const jahre = [...new Set(Kern.PROTOKOLLE.flatMap(a => d.protokolle[a].map(e => e.jahr)))].sort();
  if (!jahre.includes(ui.protJahr)) ui.protJahr = jahre[jahre.length - 1];
  const y = ui.protJahr;
  const schl = y ? Kern.protokollSchluessel(d, art, y) : [];
  const eintr = y ? Kern.eintraegeJahr(d, art, y).slice().sort((a, b) => String(a.datum || '').localeCompare(String(b.datum || ''))) : [];
  const ak = art === 'auto' && y ? Kern.autoKennzahlen(d, y) : null;
  const kat = e => art === 'auto' ? e.art : art === 'gesundheit' ? (e.kostenart + (e.unterart ? ' / ' + e.unterart : '')) : e.reise + (e.kostenart ? ' · ' + e.kostenart : '');
  $('v-protokolle').innerHTML = `<div class="card"><div class="leiste">${seg('protArt', Kern.PROTOKOLLE.map(a => [a, PROT[a]]), art)}${y ? jahrWahl('prot', y, jahre) : ''}</div>
    <p class="klein" style="margin-bottom:0">Phase 1: Protokolle kommen aus dem Excel-Import. Die Schnelleingabe folgt in Phase 2.</p></div>
    ${ak ? `<div class="card"><div class="tiles"><div class="tile"><div class="v">${eur(ak.summe)}</div><div class="l">Kosten ${y}</div></div><div class="tile"><div class="v">${eur(ak.proMonat)}</div><div class="l">pro Monat</div></div>
      <div class="tile"><div class="v">${ak.euroProKm == null ? '–' : z(nf2.format(ak.euroProKm) + ' €')}</div><div class="l">pro km${ak.km ? ' (' + nf0.format(ak.km) + ' km)' : ''}</div></div>
      <div class="tile"><div class="v">${ak.verbrauch == null ? '–' : z(nf2.format(ak.verbrauch))}</div><div class="l">l/100 km</div></div><div class="tile"><div class="v">${ak.euroProLiter == null ? '–' : z(nf2.format(ak.euroProLiter) + ' €')}</div><div class="l">pro Liter</div></div></div></div>` : ''}
    <div class="card"><h2>Zuordnung zur Planposition</h2><p class="klein">Bestimmt, welcher Planposition die Summen im Jahresabschluss zugerechnet werden.</p>
      <div class="scroll"><table><tr><th class="l">${art === 'urlaub' ? 'Reise' : 'Kategorie'}</th><th>Anzahl</th><th>Summe</th><th class="l">Planposition</th></tr>
      ${schl.map(x => `<tr><td class="l">${esc(x.schluessel)}${x.abweichend ? `<span class="q">${x.abweichend} Einträge einzeln anders zugeordnet</span>` : ''}</td><td>${x.anzahl}</td><td>${eur2(x.summe)}</td><td class="l">${positionsAuswahl('zu|' + art + '|' + x.schluessel, x.position, '– nicht zugeordnet –')}</td></tr>`).join('')}
      </table></div></div>
    <div class="card"><h2>Einträge ${y || ''} (${eintr.length})</h2><div class="scroll"><table><tr><th class="l">Datum</th><th class="l">${art === 'urlaub' ? 'Reise' : 'Kategorie'}</th><th>Betrag</th><th class="l">Kommentar</th><th class="l">Abweichende Position</th></tr>
      ${eintr.map(e => `<tr><td class="l">${e.datum ? datum(e.datum) : ''}${e.datumText && !/^\d/.test(e.datumText) ? `<span class="q">${esc(e.datumText)}</span>` : ''}</td><td class="l">${esc(kat(e))}</td><td>${eur2(e.betrag)}</td><td class="l klein">${esc(art === 'gesundheit' ? [e.ausgabe, e.notiz].filter(Boolean).join(' · ') : e.notiz)}</td><td class="l">${positionsAuswahl('ein|' + art + '|' + e.id, e.position, 'wie Zuordnung')}</td></tr>`).join('')}
    </table></div></div>`;
}

// ---------- Einstellungen ----------
function renderEinst() {
  const e = d.einstellungen, imp = d.importe[d.importe.length - 1];
  const jahre = Kern.jahresListe(d);
  $('v-einst').innerHTML = `<div class="card"><h2>Dateien</h2><dl class="kv"><dt>Daten</dt><dd>${esc(modus === 'pi' ? 'auf dem Pi' : meta.datenName || '–')}</dd><dt>Zuletzt gespeichert</dt><dd>${d.gespeichert ? datum(d.gespeichert.slice(0, 10)) : '–'}</dd></dl>
      <div class="btns" style="margin-top:12px"><button class="b" data-aktion="speichern">Daten speichern</button><button class="b sec" data-aktion="backup">Backup (JSON)</button>${modus === 'pi' ? '<button class="b sec" data-aktion="backup-laden">Backup zurückspielen</button>' : '<button class="b sec" data-aktion="daten-oeffnen">Andere Daten-Datei öffnen</button>'}</div>
      <p class="muted">In Chrome und Edge speichert die App jede Änderung sofort in die Datei. Auf iPhone und iPad öffnet „Speichern“ das Teilen-Menü: „In Dateien sichern“ wählen und die alte Datei ersetzen. Solange das nicht passiert ist, siehst du oben den Hinweis „Ungespeicherte Änderungen“.</p></div>
    <div class="card"><h2>Finanzen-Excel</h2><p class="muted" style="margin-top:0">Erneuter Import: Die App zeigt alle Abweichungen und fragt, bevor sie etwas ersetzt. Öffne ein geändertes Excel vorher einmal in Excel und speichere es, damit die Formeln neu berechnet sind.</p>
      <div class="btns"><button class="b" data-aktion="excel-import">Excel importieren</button>${letzterBericht || imp ? '<button class="b sec" data-aktion="bericht">Prüfbericht des letzten Imports</button>' : ''}</div></div>
    <div class="card"><h2>Report</h2><div class="row2"><label class="f"><span>Jahr</span><select data-feld="reportJahr">${jahre.map(y => `<option${y === standardAbschlussJahr() ? ' selected' : ''}>${y}</option>`).join('')}</select></label><div></div></div>
      <button class="b" data-aktion="report">Excel-Report erzeugen</button><p class="klein">Übersicht, Plan-Ist, Protokolle und alle Planjahre. Bei einem offenen Jahr ist das Ist ein Vorschlag aus Protokollen und Plan.</p></div>
    <div class="card"><h2>Regeln</h2>
      <div class="row2"><label class="f"><span>Ampel gelb unter (€ pro Monat)</span><input data-param="ampelGelb" inputmode="decimal" value="${e.ampelGelb}"></label>
      <label class="f"><span>Planjahre bis</span><input data-param="bis" inputmode="numeric" value="${e.jahre.bis || ''}"><small>Neue Jahre bleiben leer, bis du sie im Jahresplan füllst.</small></label>
      <label class="f"><span>Markieren ab Abweichung %</span><input data-param="schwelleProzent" inputmode="decimal" value="${String(Kern.r2(e.schwelleProzent * 100)).replace('.', ',')}"></label>
      <label class="f"><span>und ab Abweichung € pro Jahr</span><input data-param="schwelleBetrag" inputmode="decimal" value="${e.schwelleBetrag}"></label></div>
      <details><summary>Inflation je Jahr</summary><div class="scroll"><table>${jahre.map(y => `<tr><td class="l">${y}</td><td><input data-inflation="${y}" inputmode="decimal" value="${String(Kern.r2(Kern.inflation(d, y) * 100)).replace('.', ',')}"> %</td></tr>`).join('')}</table></div></details></div>
    <div class="card"><h2>Gruppen</h2><div class="scroll"><table>${d.gruppen.map(g => `<tr><td class="l"><input style="width:100%;text-align:left" data-gruppe="${g.id}" value="${esc(g.name)}"></td><td class="l">${g.richtung === 'ein' ? 'Einnahmen' : 'Ausgaben'}</td></tr>`).join('')}</table></div></div>
    <div class="card"><h2>Dateiverbindung vergessen</h2><p class="muted" style="margin-top:0">Chrome und Edge merken sich nur, welche Datei du zuletzt verwendet hast (nicht ihren Inhalt).</p><button class="b sec" data-aktion="vergessen">Verbindung vergessen</button></div>`;
}

// ---------- Report ----------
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

// ---------- Render ----------
function render() {
  const da = !!d;
  $('leer').hidden = da; $('tabs').style.display = da ? '' : 'none';
  document.querySelectorAll('section.view').forEach(s => s.classList.toggle('on', da && s.id === 'v-' + ui.view));
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.v === ui.view));
  document.body.classList.toggle('verborgen', ui.verborgen);
  if (!da) return;
  ({ uebersicht: renderUebersicht, plan: renderPlan, wechsel: renderWechsel, protokolle: renderProtokolle, einst: renderEinst })[ui.view]();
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
    'seg': () => { const f = t.dataset.feld, w = t.dataset.wert; ui[f] = w === 'true' ? true : w === 'false' ? false : w; render(); },
    'jahr': () => { const j = +t.dataset.jahr; if (!j) return; ({ plan: () => ui.planJahr = j, abschluss: () => ui.abschlussJahr = j, planung: () => ui.planungJahr = j, prot: () => ui.protJahr = j })[t.dataset.art](); render(); },
    'editor': () => editor(t.dataset.id), 'ed-fortschreiben': editorFortschreiben,
    'ed-loeschen': () => { const p = Kern.position(d, editorId); if (p && confirm(`„${p.name}“ löschen? Ist-Werte abgeschlossener Jahre bleiben in der Datei, zählen aber nicht mehr.`)) { Kern.positionLoeschen(d, editorId); dialogZu(); geaendert(); } },
    'neue-position': neuePosition,
    'np-anlegen': () => { const q = s => $('dialog-inhalt').querySelector(`[data-np="${s}"]`); const p = Kern.positionAnlegen(d, q('gruppe').value, q('name').value); geaendert(); editor(p.id); },
    'abschliessen': abschliessen,
    'entwurf-zurueck': () => { if (confirm('Deine Eingaben für dieses Jahr verwerfen und die Vorschläge neu laden?')) { delete (d.jahre[ui.abschlussJahr] || {}).entwurf; geaendert(); } },
    'jahr-oeffnen': () => { if (confirm(`Jahr ${ui.abschlussJahr} wieder öffnen? Die Ist-Werte bleiben als Vorbelegung erhalten. Folgejahre, die beim Abschluss angepasst wurden, werden nicht zurückgesetzt.`)) { const j = d.jahre[ui.abschlussJahr]; Kern.jahrOeffnen(d, ui.abschlussJahr); j.entwurf = {}; Object.keys(j.ist.werte).forEach(id => j.entwurf[id] = { ist: j.ist.werte[id] }); delete j.ist; geaendert(); } },
    'festschreiben': () => { const y = ui.planungJahr; const j = d.jahre[y]; if (j && j.planStand && j.planStand.datum && !confirm(`Plan ${y} wurde am ${datum(j.planStand.datum)} schon festgeschrieben. Mit dem aktuellen Stand ersetzen?`)) return; Kern.planFestschreiben(d, y, heute()); geaendert(); toast(`Plan ${y} festgeschrieben`); },
    'pl-vorschlag': () => { const p = Kern.position(d, t.dataset.id); p.werte[ui.planungJahr] = +t.dataset.wert; geaendert(); },
    'report': () => { const s = document.querySelector('[data-feld="reportJahr"]'); report(+(t.dataset.jahr || (s && s.value) || ui.abschlussJahr)); },
    'report-speichern': () => { if (reportBlob) Datei.ausgeben(reportBlob.blob, reportBlob.name).then(() => dialogZu()).catch(e => { if (e && e.name !== 'AbortError') toast(e.message); }); },
    'backup': () => { const name = 'Finanzplan-Daten_' + heute() + '.json'; Datei.ausgeben(new Blob([JSON.stringify(datenInhalt(), null, 1)], { type: 'application/json' }), name).then(() => toast('Backup erstellt')).catch(e => { if (e && e.name !== 'AbortError') toast(e.message); }); },
    'backup-laden': () => { const i = $('f-daten'); i.onchange = async () => { const f = i.files[0]; i.value = ''; if (!f) return; try { const j = JSON.parse(await f.text()); Kern.normalisieren(j); if (!confirm('Den Stand auf dem Pi durch dieses Backup ersetzen?')) return; laden(j, 'Backup'); geaendert(); } catch (e) { toast(e.message); } }; i.click(); },
    'bericht': () => { const b = letzterBericht || d.importe[d.importe.length - 1]; dialog('<h2>Prüfbericht</h2>' + berichtHtml(b) + '<div class="btns" style="margin-top:12px"><button class="b sec" data-aktion="dialog-zu">Schließen</button></div>'); },
    'import-alles': () => { d = Kern.planErsetzen(d, bereit); bereit = null; dialogZu(); laden(d, meta.quelle); geaendert(); toast('Plan und Protokolle ersetzt'); },
    'import-protokolle': () => { ExcelImport.protokolleUebernehmen(d, bereit); bereit = null; dialogZu(); geaendert(); toast('Protokolle übernommen'); },
    'vergessen': async () => { await Datei.vergessen(); toast('Verbindung vergessen'); }
  };
  if (aktionen[a]) { ev.preventDefault(); aktionen[a](); }
});
document.addEventListener('change', ev => {
  const t = ev.target;
  if (t.dataset.ed) return editorFeld(t);
  if (t.dataset.ab) {
    const y = ui.abschlussJahr, ent = entwurf(y), x = ent[t.dataset.id] || (ent[t.dataset.id] = {});
    if (t.dataset.ab === 'ist') { const v = betrag(t.value); if (Number.isNaN(v)) return toast('Bitte eine Zahl eingeben.'); x.ist = v == null ? null : Kern.r2(v); }
    else x.fort = t.value;
    return geaendert();
  }
  if (t.dataset.pl) { const p = Kern.position(d, t.dataset.id), v = betrag(t.value); if (Number.isNaN(v)) return toast('Bitte eine Zahl eingeben.'); if (v == null) delete p.werte[ui.planungJahr]; else p.werte[ui.planungJahr] = Kern.r2(v); return geaendert(); }
  if (t.dataset.feld && t.dataset.feld.includes('|')) {
    const [, typ, art, k] = t.dataset.feld.match(/^([^|]+)\|([^|]+)\|(.*)$/) || [];
    if (typ === 'zu') { if (t.value) d.zuordnung[art][k] = t.value; else delete d.zuordnung[art][k]; }
    else if (typ === 'ein') { const e = d.protokolle[art].find(x => x.id === k); if (e) { if (t.value) e.position = t.value; else delete e.position; } }
    return geaendert();
  }
  if (t.dataset.param) {
    const e = d.einstellungen, v = betrag(t.value); if (v == null || Number.isNaN(v)) return toast('Bitte eine Zahl eingeben.');
    if (t.dataset.param === 'bis') { const b = Math.round(v); if (b < (e.jahre.von || b)) return toast('Liegt vor dem ersten Planjahr.'); e.jahre.bis = b; }
    else if (t.dataset.param === 'schwelleProzent') e.schwelleProzent = v / 100; else e[t.dataset.param] = v;
    return geaendert();
  }
  if (t.dataset.inflation) { const v = betrag(t.value); if (v == null || Number.isNaN(v)) return; d.einstellungen.inflation[t.dataset.inflation] = v / 100; return geaendert(); }
  if (t.dataset.gruppe) { const g = Kern.gruppe(d, t.dataset.gruppe); if (g && Kern.norm(t.value)) { g.name = Kern.norm(t.value); geaendert(); } }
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
