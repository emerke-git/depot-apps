// Import des bisherigen Finanzen-Excel. Die Struktur wird aus der Datei selbst gelesen:
// Der Cashflow-Block hängt an der Zeile „Übrig …“ und ihrer SUMME-Formel, Unterblöcke an den
// Summenzeilen, auf die eine Cashflow-Zeile verweist. Protokolle sind Tabs „Autokosten JJ“,
// „Gesundheit JJ“ und „Urlaub JJ“ mit der Kopfzeile „Datum“. Es stehen keine Inhalte im Code.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./kern.js'));
  else root.ExcelImport = factory(root.Kern);
})(typeof self !== 'undefined' ? self : this, function (Kern) {
  'use strict';

  const MONATE = ['januar', 'februar', 'märz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember'];

  function blatt(ws, XLSX) {
    const ref = ws['!ref'] ? XLSX.utils.decode_range(ws['!ref']) : { s: { r: 0, c: 0 }, e: { r: -1, c: -1 } };
    const zelle = (r, c) => ws[XLSX.utils.encode_cell({ r, c })];
    const v = (r, c) => { const z = zelle(r, c); return z ? z.v : null; };
    const f = (r, c) => { const z = zelle(r, c); return z && z.f ? String(z.f) : null; };
    return { ref, zelle, v, f, maxR: ref.e.r, maxC: ref.e.c };
  }
  const text = x => typeof x === 'string' ? Kern.norm(x) : '';
  const spalteNr = s => s.replace(/\$/g, '').split('').reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
  const jahrZahl = x => typeof x === 'number' && Number.isInteger(x) && x >= 2000 && x <= 2100;

  function isoDatum(v, XLSX) {
    if (v instanceof Date) return new Date(v.getTime() - v.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
    if (typeof v === 'number' && v > 20000 && v < 80000) { const p = XLSX.SSF.parse_date_code(v); return p ? [p.y, String(p.m).padStart(2, '0'), String(p.d).padStart(2, '0')].join('-') : null; }
    return null;
  }
  // Freie Datumsangaben wie „April“, „23.6-15.7.2026“ oder „19.01.2026 02.02.2026“: erstes erkennbares Datum
  function freiesDatum(s, jahr) {
    s = Kern.norm(s).toLowerCase(); if (!s) return null;
    // Erstes Tag.Monat; Jahr aus der Angabe selbst (z. B. am Ende eines Zeitraums), sonst Tab-Jahr
    const m = s.match(/(\d{1,2})\.(\d{1,2})\.?/), y = s.match(/\b(20\d{2})\b/);
    if (m && (y || jahr)) return (y ? y[1] : jahr) + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
    const i = MONATE.findIndex(n => s.startsWith(n.slice(0, 3)));
    if (i >= 0 && jahr) return jahr + '-' + String(i + 1).padStart(2, '0') + '-01';
    return null;
  }

  // ---------- Cashflow-Block ----------
  function findeUebrig(b) {
    for (let r = 0; r <= b.maxR; r++) for (let c = 0; c <= b.maxC; c++) {
      if (!/^übrig/i.test(text(b.v(r, c)))) continue;
      for (let cc = c + 1; cc <= b.maxC; cc++) {
        const m = (b.f(r, cc) || '').match(/^SUM\(\$?([A-Z]+)\$?(\d+):\$?([A-Z]+)\$?(\d+)\)$/i);
        if (m && spalteNr(m[1]) === cc) return { r, labelC: c, ersteC: cc, von: +m[2] - 1, bis: +m[4] - 1 };
      }
    }
    return null;
  }
  // Jahresspalten aus der Kopfzeile über dem Block; nach rechts fortsetzen, solange die Übrig-Zeile Formeln hat
  function jahresSpalten(b, u) {
    for (let r = u.von - 1; r >= Math.max(0, u.von - 4); r--) {
      const l = [];
      for (let c = u.ersteC; c <= b.maxC; c++) if (jahrZahl(b.v(r, c))) l.push({ c, jahr: b.v(r, c) });
      if (l.length >= 2) {
        let letzte = l[l.length - 1];
        for (let c = letzte.c + 1; c <= b.maxC && /^SUM\(/i.test(b.f(u.r, c) || ''); c++) { letzte = { c, jahr: letzte.jahr + 1 }; l.push(letzte); }
        // Leere Jahre am Ende weglassen (nur Nullen oder keine Werte im ganzen Block)
        const leer = s => { for (let rr = u.von; rr <= u.bis; rr++) { const x = b.v(rr, s.c); if (typeof x === 'number' && x !== 0) return false; } return true; };
        while (l.length > 1 && leer(l[l.length - 1])) l.pop();
        return l;
      }
    }
    return [];
  }
  // Verweis einer Cashflow-Zeile auf eine Summenzeile (Unterblock)
  function unterblock(b, r, spalten) {
    for (const s of spalten) {
      const fo = b.f(r, s.c); if (!fo) continue;
      const m = fo.match(/\$?([A-Z]+)\$?(\d+)(\s*\/\s*12)?/i); if (!m) continue;
      const zr = +m[2] - 1; if (zr === r) continue;
      const sm = (b.f(zr, spalteNr(m[1])) || '').match(/^SUM\(\$?[A-Z]+\$?(\d+):\$?[A-Z]+\$?(\d+)\)$/i);
      if (!sm) continue;
      return { summenZeile: zr, von: +sm[1] - 1, bis: +sm[2] - 1, jaehrlich: !!m[3], negativ: /^\s*(0\s*)?-/.test(fo) };
    }
    return null;
  }
  function notizen(b, r, labelC, ersteC) {
    const l = []; for (let c = labelC + 1; c < ersteC; c++) { const t = text(b.v(r, c)); if (t) l.push(t); } return l.join(' · ');
  }
  function zeilenWerte(b, r, spalten, faktor) {
    const werte = {}, textwerte = {};
    spalten.forEach(s => {
      const x = b.v(r, s.c);
      if (typeof x === 'number' && isFinite(x)) werte[s.jahr] = Kern.r2(x * faktor);
      else if (typeof x === 'string' && Kern.norm(x)) textwerte[s.jahr] = Kern.norm(x);
    });
    return { werte, textwerte };
  }
  const nameOhneVerweis = s => Kern.norm(String(s).replace(/\s*s\.\s*u\.?\s*$/i, ''));

  function cashflow(d, b, bericht) {
    const u = findeUebrig(b);
    if (!u) { bericht.fehler.push('Keine Zeile „Übrig …“ mit SUMME-Formel gefunden. Ist das der richtige Tab?'); return null; }
    const spalten = jahresSpalten(b, u);
    if (!spalten.length) { bericht.fehler.push('Keine Jahreszahlen über dem Cashflow-Block gefunden.'); return null; }
    const einnahmen = { id: 'g-ein', name: 'Einnahmen', richtung: 'ein', basis: 'monat' };
    const ausgaben = { id: 'g-aus', name: 'Ausgaben', richtung: 'aus', basis: 'monat' };
    const sammel = [];
    const einzeln = [];
    for (let r = u.von; r <= u.bis; r++) {
      const label = text(b.v(r, u.labelC)); if (!label) continue;
      const ub = unterblock(b, r, spalten);
      if (ub) {
        const g = { id: 'g-' + (sammel.length + 1), name: nameOhneVerweis(label), richtung: ub.negativ ? 'aus' : 'ein', basis: ub.jaehrlich ? 'jahr' : 'monat', zeile: r + 1 };
        sammel.push(g);
        for (let rr = ub.von; rr <= ub.bis; rr++) {
          const lb = text(b.v(rr, u.labelC)); if (!lb) continue;
          const w = zeilenWerte(b, rr, spalten, ub.jaehrlich ? 1 : 12);
          d.positionen.push({ id: Kern.neueId('p'), name: lb, gruppe: g.id, notiz: notizen(b, rr, u.labelC, u.ersteC), werte: w.werte, textwerte: w.textwerte, zeile: rr + 1 });
        }
        continue;
      }
      const w = zeilenWerte(b, r, spalten, 12);
      const erste = Object.keys(w.werte).map(Number).sort((a, c) => a - c).find(y => w.werte[y] !== 0);
      const richtung = erste != null && w.werte[erste] > 0 ? 'ein' : 'aus';
      einzeln.push({ r, label, w, richtung });
    }
    einzeln.forEach(z => {
      const g = z.richtung === 'ein' ? einnahmen : ausgaben;
      const werte = {};
      Object.keys(z.w.werte).forEach(y => { werte[y] = z.richtung === 'ein' ? z.w.werte[y] : Kern.r2(-z.w.werte[y]); });
      const falsch = Object.keys(werte).filter(y => werte[y] < 0).map(Number);
      if (falsch.length) bericht.warnungen.push(`„${z.label}“ (Zeile ${z.r + 1}): Vorzeichen wechselt in ${falsch.join(', ')}. Als ${z.richtung === 'ein' ? 'Einnahme' : 'Ausgabe'} ist der Wert dort negativ.`);
      d.positionen.push({ id: Kern.neueId('p'), name: z.label, gruppe: g.id, notiz: notizen(b, z.r, u.labelC, u.ersteC), werte, textwerte: z.w.textwerte, zeile: z.r + 1 });
    });
    d.gruppen = [einnahmen, ausgaben].concat(sammel);
    // Positionen in Gruppenreihenfolge, innerhalb wie im Excel
    const rang = {}; d.gruppen.forEach((g, i) => rang[g.id] = i);
    d.positionen.sort((a, c) => rang[a.gruppe] - rang[c.gruppe] || a.zeile - c.zeile);
    const texte = d.positionen.filter(p => Object.keys(p.textwerte).length);
    if (texte.length) bericht.hinweise.push(`${texte.length} Positionen haben Textwerte (zählen nicht, als Notiz übernommen): ${texte.map(p => p.name).join(', ')}.`);
    d.einstellungen.jahre = { von: spalten[0].jahr, bis: spalten[spalten.length - 1].jahr };
    // Kontrolle: Excel-Wert der Übrig-Zeile je Jahr gegen die eigene Summe
    const kontrolle = spalten.map(s => {
      const excel = b.v(u.r, s.c); const eigen = Kern.jahresSumme(d, s.jahr, 'plan').uebrigMonat;
      return { jahr: s.jahr, excel: typeof excel === 'number' ? Kern.r2(excel) : null, app: eigen, diff: typeof excel === 'number' ? Kern.r2(eigen - excel) : null };
    });
    bericht.kontrolle = kontrolle;
    const ab = kontrolle.filter(k => k.diff != null && Math.abs(k.diff) > 2);
    if (ab.length) bericht.warnungen.push(`Überschuss weicht in ${ab.map(k => k.jahr).join(', ')} um mehr als 2 € im Monat vom Excel ab.`);
    else bericht.hinweise.push('Überschuss je Jahr stimmt mit dem Excel überein (Abweichung höchstens 2 € im Monat durch Abrunden im Excel).');
    return { u, spalten };
  }

  function inflation(d, b) {
    for (let r = 0; r <= b.maxR; r++) for (let c = 0; c <= b.maxC; c++) {
      if (text(b.v(r, c)).toLowerCase() !== 'inflation') continue;
      for (let rr = r - 1; rr >= Math.max(0, r - 8); rr--) {
        const l = []; for (let cc = c + 1; cc <= b.maxC; cc++) if (jahrZahl(b.v(rr, cc))) l.push({ cc, jahr: b.v(rr, cc) });
        if (l.length >= 2) { l.forEach(s => { const x = b.v(r, s.cc); if (typeof x === 'number' && x > -0.2 && x < 0.3) d.einstellungen.inflation[s.jahr] = x; }); return true; }
      }
    }
    return false;
  }

  // ---------- Vermögen ----------
  // Block über einer Zeile „Summe“ mit SUMME(X2:X19): Konten als Zeilen. Spalten mit Stichtag 1. Januar
  // (Datum oder Text wie „1 Jan 25“) sind der Stand zum 31.12. des Vorjahres. Andere Stichtage werden übersprungen.
  function stichtagJahr(x, XLSX) {
    if (x instanceof Date) { const iso = isoDatum(x, XLSX); return iso && iso.slice(5) === '01-01' && +iso.slice(0, 4) > 1990 ? +iso.slice(0, 4) - 1 : null; }
    if (typeof x === 'number' && x > 20000 && x < 80000) { const p = XLSX.SSF.parse_date_code(x); return p && p.m === 1 && p.d === 1 ? p.y - 1 : null; }
    const t = text(x).toLowerCase(), m = t.match(/\b1\.?\s*jan\w*\s*(\d{2}|\d{4})\b/);
    if (m && !/prognose|soll|ziel/.test(t)) return (m[1].length === 2 ? 2000 + +m[1] : +m[1]) - 1;
    return null;
  }
  function vermoegen(d, b, bericht, XLSX, cf) {
    let summe = null;
    for (let r = 0; r <= b.maxR && !summe; r++) {
      if (text(b.v(r, 0)).toLowerCase() !== 'summe') continue;
      for (let c = 1; c <= b.maxC; c++) { const m = (b.f(r, c) || '').match(/^SUM\(\$?([A-Z]+)\$?(\d+):\$?([A-Z]+)\$?(\d+)\)$/i); if (m && spalteNr(m[1]) === c) { summe = { r, von: +m[2] - 1, bis: +m[4] - 1 }; break; } }
    }
    if (!summe) { bericht.hinweise.push('Kein Vermögensblock (Zeile „Summe“) gefunden.'); return; }
    const kopfR = summe.von - 1;
    const spalten = [], uebersprungen = [];
    for (let c = 1; c <= b.maxC; c++) {
      const x = b.v(kopfR, c); if (x == null || x === '') continue;
      const y = stichtagJahr(x, XLSX);
      const alt = x instanceof Date ? (() => { const i = isoDatum(x, XLSX); return i ? { y: +i.slice(0, 4), m: +i.slice(5, 7), d: +i.slice(8, 10) } : null; })() : typeof x === 'number' && x > 0 && x <= 20000 ? XLSX.SSF.parse_date_code(x) : null;
      if (y == null && alt && alt.y < 1990) { const pd = alt; if (pd.m === 1 && pd.d === 1) bericht.warnungen.push(`Vermögen: Kopfzeile Spalte ${XLSX.utils.encode_col(c)} hat das Datum 1.1.${pd.y}, vermutlich ist ${pd.y + 100} gemeint. Spalte übersprungen, bitte im Excel korrigieren.`); }
      if (y != null && spalten.some(s => s.jahr === y)) bericht.warnungen.push(`Vermögen: Stichtag 1.1.${y + 1} steht doppelt in der Kopfzeile (Spalte ${XLSX.utils.encode_col(c)}), zweite Spalte übersprungen. Bitte Kopfzeile prüfen.`);
      else if (y != null) spalten.push({ c, jahr: y }); else if (c > 1) uebersprungen.push(b.zelle(kopfR, c).w || text(x));
    }
    if (!spalten.length) { bericht.hinweise.push('Vermögensblock ohne Spalten zum 1. Januar, nicht importiert.'); return; }
    // Zeilen bis vor „Summe“; Konten ohne einen Wert in den Stichtagsspalten werden nicht übernommen
    const konten = [], ohne = [];
    for (let r = summe.von; r < summe.r; r++) {
      const name = text(b.v(r, 0)); if (!name) continue;
      const w = zeilenWerte(b, r, spalten, 1);
      if (!Object.keys(w.werte).length) { ohne.push(name); continue; }
      konten.push({ id: Kern.neueId('k'), name, notiz: text(b.v(r, 1)), depotwert: false, werte: w.werte, textwerte: w.textwerte, zeile: r + 1 });
    }
    // Depotwert: Zeile direkt unter „Summe“ mit SUMME(einzelne Zellen), letzte Stichtagsspalte
    const dz = summe.r + 1;
    if (/depot/i.test(text(b.v(dz, 0)))) {
      for (let i = spalten.length - 1; i >= 0; i--) {
        const fo = b.f(dz, spalten[i].c); if (!fo) continue;
        const zeilen = (fo.match(/\$?[A-Z]+\$?\d+/gi) || []).map(z => +z.replace(/[^0-9]/g, ''));
        konten.forEach(k => { k.depotwert = zeilen.includes(k.zeile); });
        break;
      }
    }
    d.vermoegen.konten = konten;
    // Kontrolle gegen die Excel-Summe (nur Zeilen im Summenbereich)
    const kontrolle = spalten.map(s => {
      const excel = b.v(summe.r, s.c); const fo = (b.f(summe.r, s.c) || '').match(/(\d+):\$?[A-Z]+\$?(\d+)/);
      const bis = fo ? +fo[2] : summe.bis + 1;
      const app = konten.filter(k => k.zeile <= bis).reduce((t, k) => t + (k.werte[s.jahr] || 0), 0);
      return { jahr: s.jahr, excel: typeof excel === 'number' ? Kern.r2(excel) : null, app: Kern.r2(app) };
    });
    const ab = kontrolle.filter(k => k.excel != null && Math.abs(k.excel - k.app) > 2);
    if (ab.length) bericht.warnungen.push(`Vermögen: Summe weicht in ${ab.map(k => 'Ende ' + k.jahr).join(', ')} vom Excel ab.`);
    bericht.hinweise.push(`Vermögen: ${konten.length} Konten, Stand zum Jahresende ${spalten[0].jahr} bis ${spalten[spalten.length - 1].jahr}${ab.length ? '' : ', Summen stimmen mit dem Excel überein'}.`);
    if (ohne.length) bericht.hinweise.push('Vermögen ohne Werte zum Jahresende (nicht übernommen): ' + ohne.join(', ') + '.');
    if (uebersprungen.length) bericht.hinweise.push('Vermögen: Spalten ohne Stichtag 1. Januar übersprungen: ' + uebersprungen.map(x => '„' + x + '“').join(', ') + '.');
    const texte = konten.filter(k => Object.keys(k.textwerte).length);
    if (texte.length) bericht.hinweise.push('Vermögen mit Textwerten (als Notiz übernommen): ' + texte.map(k => k.name).join(', ') + '.');
    const rAdr = rendite(d, b), zAdr = zinssatz(d, b);
    const rpBlock = rentenpunkte(d, b, bericht, XLSX);
    regeln(d, b, bericht, XLSX, { konten, spalten, cf, rAdr, zAdr, rpBlock });
    konten.forEach(k => delete k.zeile);
  }
  // Rendite: Zelle mit „Rendite …“ und daneben ein Prozentwert
  function rendite(d, b) {
    for (let r = 0; r <= b.maxR; r++) for (let c = 0; c <= b.maxC; c++) {
      if (!/^rendite/i.test(text(b.v(r, c)))) continue;
      for (let cc = c + 1; cc <= Math.min(b.maxC, c + 3); cc++) { const x = b.v(r, cc); if (typeof x === 'number' && x > -0.5 && x < 0.5) { d.vermoegen.rendite = x; return adresse(r, cc); } }
    }
    return null;
  }
  function zinssatz(d, b) {
    for (let r = 0; r <= b.maxR; r++) for (let c = 0; c <= b.maxC; c++) {
      if (!/^zinssatz/i.test(text(b.v(r, c)))) continue;
      for (let cc = c + 1; cc <= Math.min(b.maxC, c + 3); cc++) { const x = b.v(r, cc); if (typeof x === 'number' && x > 0 && x < 0.3) { d.vermoegen.zinssatz = x; return adresse(r, cc); } }
    }
    return null;
  }
  const adresse = (r, c) => { let s = '', n = c + 1; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s + (r + 1); };
  const zerlege = a => { const m = a.replace(/\$/g, '').match(/^([A-Z]+)(\d+)$/); return m ? { c: spalteNr(m[1]), r: +m[2] - 1 } : null; };
  // Oberste Ebene einer Formel in Summanden zerlegen: [{ v: +1|-1, t: 'Text' }]
  function summanden(f) {
    const l = []; let tiefe = 0, akt = '', vz = 1;
    for (const ch of f) {
      if (ch === '(') tiefe++; if (ch === ')') tiefe--;
      if (tiefe === 0 && (ch === '+' || ch === '-')) { if (akt) l.push({ v: vz, t: akt }); else if (ch === '-') { vz = -vz; continue; } akt = ''; vz = ch === '-' ? -1 : 1; continue; }
      akt += ch;
    }
    if (akt) l.push({ v: vz, t: akt });
    return l;
  }
  // Regeln der Konten aus den Formeln der Planspalten: Rendite oder Zins, Sparrate, Überschuss,
  // Rentenpunkte-Konten und feste Beträge bzw. Verweise auf andere Konten als Ereignisse
  function regeln(d, b, bericht, XLSX, o) {
    const V = d.vermoegen, { konten, spalten, cf, rAdr, zAdr, rpBlock } = o;
    if (!rAdr && !zAdr) return;
    const norm2 = f => (f || '').replace(/\s|\$/g, '').toUpperCase();
    const hatSatz = f => (rAdr && f.includes(rAdr)) || (zAdr && f.includes(zAdr));
    // Rechnung beginnt mit der ersten Spalte, deren Depots mit der Rendite gerechnet werden (davor: eingetragene Stände)
    const startAdr = rAdr || zAdr;
    const erste = spalten.find(sp => konten.some(k => norm2(b.f(k.zeile - 1, sp.c)).includes(startAdr)));
    if (!erste) return;
    const ab = erste.jahr - 1, planSp = spalten.filter(sp => sp.jahr > ab);
    // Zeile des Überschusses: Formel MAX(0,12*(…-Reserve))
    let ueZeile = null;
    for (let r = 0; r <= b.maxR && ueZeile == null; r++) for (let c = 0; c <= b.maxC; c++) { const m = norm2(b.f(r, c)).match(/^MAX\(0,12\*\([A-Z]+\d+-(\d+(?:\.\d+)?)\)\)$/); if (m) { ueZeile = r; d.einstellungen.giroReserve = +m[1]; break; } }
    const cfJahr = c => { const x = cf && cf.spalten.find(sp => sp.c === c); return x ? x.jahr : null; };
    const kontoZeile = {}; konten.forEach(k => kontoZeile[k.zeile - 1] = k);
    const ereignisse = [], offen = [];
    konten.forEach(k => {
      const fs = planSp.map(sp => ({ sp, f: norm2(b.f(k.zeile - 1, sp.c)) })).filter(x => x.f);
      const alle = fs.map(x => x.f).join(' ');
      if (rAdr && alle.includes(rAdr)) { const m = alle.match(new RegExp('(?:^|[^A-Z0-9.])(\\d+(?:\\.\\d+)?)\\*' + rAdr)); k.regel = { art: 'rendite', faktor: m ? +m[1] : 1 }; }
      else if (zAdr && alle.includes(zAdr)) {
        const ab2 = alle.match(new RegExp(zAdr + '-(\\d+(?:\\.\\d+)?)%')), ne = alle.match(new RegExp(zAdr + '(?:-[\\d.]+%)?\\)?\\*(\\d+(?:\\.\\d+)?)%'));
        k.regel = { art: 'zins', abzug: ab2 ? +ab2[1] / 100 : 0, netto: ne ? +ne[1] / 100 : 1 };
      } else { k.regel = { art: 'plan' }; k.sparrate = {}; return; }
      k.sparrate = {};
      fs.forEach(({ sp, f }) => {
        (f.match(/12\*[A-Z]+\d+/g) || []).forEach(t => { const z = zerlege(t.slice(3)); const y = z && cfJahr(z.c); const v = z && b.v(z.r, z.c); if (y && typeof v === 'number' && rpBlock && z.r !== ueZeile) k.sparrate[y] = Kern.r2(v); });
        (f.match(/[A-Z]+\d+/g) || []).forEach(a => { const z = zerlege(a); if (!z) return;
          if (z.r === ueZeile) V.ueberschussKonto = k.id;
          if (rpBlock && z.r >= rpBlock.von && z.r <= rpBlock.bis) { if (z.c === rpBlock.betrag) V.rentenpunkte.vonKonto = k.id; if (z.c === rpBlock.erstattung) V.rentenpunkte.erstattungKonto = k.id; }
        });
        summanden(f.replace(/^=/, '')).forEach(({ v, t }) => {
          const zahl = t.match(/^(\d+(?:\.\d+)?)$/);
          if (zahl) { offen.push({ jahr: sp.jahr, konto: k, betrag: v * +zahl[1] }); return; }
          const z = /^[A-Z]+\d+$/.test(t) ? zerlege(t) : null;
          if (z && z.r !== k.zeile - 1 && kontoZeile[z.r] && v > 0) {
            const e = { id: Kern.neueId('e'), jahr: sp.jahr, von: kontoZeile[z.r].id, nach: k.id, ganz: true, betrag: null, text: kontoZeile[z.r].name + ' → ' + k.name };
            const q = spalten.find(x => x.c === z.c); if (q && q.jahr < sp.jahr - 1) e.standJahr = q.jahr; // Stand eines früheren Jahres
            ereignisse.push(e);
          }
        });
      });
    });
    // Feste Beträge: gleich hohe Ab- und Zugänge im selben Jahr werden zu einer Umbuchung
    const genutzt = new Set();
    offen.forEach((a, i) => {
      if (genutzt.has(i) || a.betrag >= 0) return;
      const j = offen.findIndex((x, jj) => !genutzt.has(jj) && x.jahr === a.jahr && x.betrag === -a.betrag && x.konto !== a.konto);
      if (j >= 0) { genutzt.add(i); genutzt.add(j); ereignisse.push({ id: Kern.neueId('e'), jahr: a.jahr, von: a.konto.id, nach: offen[j].konto.id, ganz: false, betrag: -a.betrag, text: 'Umbuchung ' + a.konto.name + ' → ' + offen[j].konto.name }); }
    });
    // Abgang größer als ein einzelner Zugang im selben Jahr: Umbuchung plus Rest als Abgang (z. B. Steuer)
    offen.forEach((a, i) => {
      if (genutzt.has(i) || a.betrag >= 0) return;
      const kand = offen.map((x, jj) => jj).filter(jj => !genutzt.has(jj) && offen[jj].jahr === a.jahr && offen[jj].betrag > 0 && offen[jj].betrag < -a.betrag && offen[jj].konto !== a.konto);
      if (kand.length !== 1) return;
      const j = kand[0], zu = offen[j].betrag, rest = Kern.r2(-a.betrag - zu); genutzt.add(i); genutzt.add(j);
      ereignisse.push({ id: Kern.neueId('e'), jahr: a.jahr, von: a.konto.id, nach: offen[j].konto.id, ganz: false, betrag: zu, text: 'Umbuchung ' + a.konto.name + ' → ' + offen[j].konto.name });
      ereignisse.push({ id: Kern.neueId('e'), jahr: a.jahr, von: a.konto.id, nach: null, ganz: false, betrag: rest, text: 'Abgang ' + a.konto.name + ' (z. B. Steuer)' });
    });
    offen.forEach((a, i) => { if (genutzt.has(i)) return; ereignisse.push({ id: Kern.neueId('e'), jahr: a.jahr, von: a.betrag < 0 ? a.konto.id : null, nach: a.betrag > 0 ? a.konto.id : null, ganz: false, betrag: Math.abs(a.betrag), text: (a.betrag < 0 ? 'Abgang ' : 'Zugang ') + a.konto.name }); });
    V.ereignisse = ereignisse.sort((a, c) => a.jahr - c.jahr);
    V.rechnung = { aktiv: true, ab };
    // Kontrolle: eigene Rechnung gegen die Excel-Werte je Jahr
    const R = Kern.vermoegenRechnung(d); if (!R) return;
    const abw = [];
    planSp.forEach(sp => { let diff = 0; konten.forEach(k => { if (!Kern.regelKonto(k)) return; const e = Kern.wert(k, sp.jahr), a = R.stand[sp.jahr] && R.stand[sp.jahr][k.id]; if (Kern.istZahl(e) && Kern.istZahl(a)) diff += a - e; }); if (Math.abs(diff) > 1) abw.push(`Ende ${sp.jahr}: ${Math.round(diff).toLocaleString('de-DE')} €`); });
    const nr = konten.filter(Kern.regelKonto).length;
    bericht.hinweise.push(`Vermögensrechnung: ${nr} Konten mit Regel (Rendite oder Zins), ${V.ereignisse.length} Ereignisse aus festen Beträgen, Rechnung ab Ende ${ab}.` + (abw.length ? ` Abweichung der Rechnung zum Excel: ${abw.join(', ')}. Bitte Regeln und Ereignisse prüfen.` : ' Rechnung stimmt mit dem Excel überein.'));
  }
  // Rentenpunkte: Kopf „Kauf von Rentenpunkten | Betrag | … Rentenpunkte | … Rückerstattung“, darunter je Zeile ein Kauf
  function rentenpunkte(d, b, bericht, XLSX) {
    for (let r = 0; r <= b.maxR; r++) {
      if (!/rentenpunkt/i.test(text(b.v(r, 0))) || !/betrag/i.test(text(b.v(r, 1)))) continue;
      const sp = { betrag: 1, punkte: null, erstattung: null };
      for (let c = 2; c <= Math.min(b.maxC, 6); c++) { const t = text(b.v(r, c)); if (/punkte/i.test(t) && sp.punkte == null) sp.punkte = c; else if (/erstatt/i.test(t) && sp.erstattung == null) sp.erstattung = c; }
      const kaeufe = [];
      for (let rr = r + 1; rr <= Math.min(b.maxR, r + 40); rr++) {
        if (/^SUM\(/i.test(b.f(rr, 1) || '')) break;
        const a = b.v(rr, 0), betrag = zahl(b.v(rr, 1));
        let jahr = null, label = '';
        const iso = isoDatum(a, XLSX);
        if (iso) { jahr = +iso.slice(0, 4); label = iso.slice(8, 10) + '.' + iso.slice(5, 7) + '.' + iso.slice(0, 4); }
        else { label = text(a); const m = label.match(/(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})\b/); if (m) jahr = m[3].length === 2 ? 2000 + +m[3] : +m[3]; }
        if (!label && betrag == null) continue;
        if (jahr == null) { if (label || betrag) bericht.hinweise.push(`Rentenpunkte, Zeile ${rr + 1}: kein Jahr erkennbar, nicht übernommen.`); continue; }
        const notiz = []; for (let c = 2; c <= Math.min(b.maxC, 6); c++) if (c !== sp.punkte && c !== sp.erstattung) { const t = text(b.v(rr, c)); if (t) notiz.push(t); }
        kaeufe.push({ id: Kern.neueId('r'), jahr, text: label, betrag: Kern.r2(betrag || 0), punkte: sp.punkte != null ? Math.round((zahl(b.v(rr, sp.punkte)) || 0) * 1e4) / 1e4 : 0, erstattung: sp.erstattung != null ? Kern.r2(zahl(b.v(rr, sp.erstattung)) || 0) : 0, notiz: notiz.join(' · ') });
      }
      d.vermoegen.rentenpunkte.kaeufe = kaeufe;
      // Rentenwert je Punkt: Zelle „Rentenfaktor“ oder „Rentenwert“, rechts daneben die Zahl
      for (let rr = r; rr <= Math.min(b.maxR, r + 30); rr++) for (let c = 0; c <= Math.min(b.maxC, 6); c++) {
        if (!/renten(faktor|wert)/i.test(text(b.v(rr, c)))) continue;
        const x = zahl(b.v(rr, c + 1)); if (x != null && x > 0 && x < 1000) d.vermoegen.rentenpunkte.rentenwert = x;
      }
      if (kaeufe.length) bericht.hinweise.push(`Rentenpunkte: ${kaeufe.length} Käufe übernommen${d.vermoegen.rentenpunkte.rentenwert ? '' : ', kein Rentenwert je Punkt gefunden'}.`);
      // Summenzelle der gekauften Punkte und die Formel, die sie für die Prognose nutzt
      let sr = r + 1; while (sr <= b.maxR && !/^SUM\(/i.test(b.f(sr, 1) || '')) sr++;
      if (sp.punkte != null && sr <= b.maxR) rentenPrognose(d, b, XLSX.utils.encode_cell({ r: sr, c: sp.punkte }), bericht);
      return { von: r + 1, bis: sr - 1, betrag: sp.betrag, erstattung: sp.erstattung };
    }
  }

  // Formel der Form (Auskunft + Summe gekaufte Punkte + a*b + c …) * (1 - Monate * Prozent%)
  function rentenPrognose(d, b, summenZelle, bericht) {
    const ref = summenZelle.toUpperCase(), num = '(\\d+(?:\\.\\d+)?)';
    for (let r = 0; r <= b.maxR; r++) for (let c = 0; c <= b.maxC; c++) {
      const fo = (b.f(r, c) || '').replace(/\s|\$/g, '').toUpperCase();
      if (!fo.includes(ref)) continue;
      const m = fo.match(new RegExp('^\\((.+)\\)\\*\\(1-' + num + '\\*' + num + '(%?)\\)$'));
      if (!m || /[-/]/.test(m[1])) continue;
      const pr = { zieljahr: null, auskunft: null, weitere: [], abschlagMonate: +m[2], abschlagProzent: +m[3] / (m[4] ? 100 : 1) };
      let ok = true;
      m[1].split('+').forEach(t => {
        if (t === ref) return;
        let x;
        if ((x = t.match(new RegExp('^' + num + '$')))) { if (pr.auskunft == null) pr.auskunft = +x[1]; else pr.weitere.push({ id: Kern.neueId('w'), text: 'Beitragspunkte', punkte: +x[1] }); }
        else if ((x = t.match(new RegExp('^' + num + '\\*' + num + '$')))) pr.weitere.push({ id: Kern.neueId('w'), text: x[1] + ' × ' + String(+x[2]).replace('.', ','), punkte: Math.round(+x[1] * +x[2] * 1e4) / 1e4 });
        else ok = false;
      });
      if (!ok) continue;
      // Rentenbeginn aus einer Beschriftung links in der Zeile, z. B. „(1.1.2034)“ → Ende 2033
      for (let cc = c - 1; cc >= 0 && pr.zieljahr == null; cc--) { const y = text(b.v(r, cc)).match(/1\.1\.(\d{4})/); if (y) pr.zieljahr = +y[1] - 1; }
      d.vermoegen.rentenpunkte.prognose = pr;
      const excel = b.v(r, c), app = Kern.rentenpunktePrognose(d).summe;
      if (typeof excel === 'number' && Math.abs(excel - app) > 0.001) bericht.warnungen.push(`Rentenpunkte-Prognose: Excel ${excel.toFixed(4)}, App ${app.toFixed(4)}.`);
      else bericht.hinweise.push(`Rentenpunkte-Prognose aus Zelle ${XLSX_ADR(r, c)} übernommen${typeof excel === 'number' ? ', stimmt mit dem Excel überein' : ''}.`);
      return;
    }
  }
  const XLSX_ADR = (r, c) => { let s = '', n = c + 1; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s + (r + 1); };

  // ---------- Protokolle ----------
  function kopf(b) {
    for (let r = 0; r <= Math.min(b.maxR, 10); r++) if (text(b.v(r, 0)).toLowerCase() === 'datum') {
      const m = {}; for (let c = 0; c <= b.maxC; c++) { const t = text(b.v(r, c)).toLowerCase(); if (t && m[t] == null) m[t] = c; }
      const finde = (...namen) => { for (const n of namen) { if (m[n] != null) return m[n]; const k = Object.keys(m).find(x => x.startsWith(n)); if (k) return m[k]; } return null; };
      return { r, finde };
    }
    return null;
  }
  const zahl = x => typeof x === 'number' && isFinite(x) ? x : null;
  const UNTERART = [[/zahn/i, 'Zahnarzt'], [/blut|labor/i, 'Blut'], [/auge/i, 'Augenarzt']];
  function unterart(e) { if (Kern.klein(e.kostenart) !== 'arztrechnung') return null; const t = e.ausgabe + ' ' + e.notiz; const u = UNTERART.find(x => x[0].test(t)); return u ? u[1] : 'Sonstige'; }

  function protokoll(d, art, jahr, b, XLSX, bericht, tab) {
    const k = kopf(b); if (!k) { bericht.warnungen.push(`Tab „${tab}“: keine Kopfzeile „Datum“ gefunden.`); return; }
    const sp = art === 'auto' ? { art: k.finde('art'), liter: k.finde('liter'), betrag: k.finde('kosten'), notiz: k.finde('kommentar') }
      : art === 'gesundheit' ? { ausgabe: k.finde('ausgabe'), kostenart: k.finde('kostenart'), notiz: k.finde('kommentar'), betrag: k.finde('kosten') }
        : { status: k.finde('sta'), reise: k.finde('urlaub', 'reise'), kostenart: k.finde('kostenart'), notiz: k.finde('kommentar'), betrag: k.finde('kosten') };
    const liste = d.protokolle[art]; let n = 0; const ohneDatum = [], ohneBetrag = [];
    for (let r = k.r + 1; r <= b.maxR; r++) {
      const a = b.v(r, 0);
      if (/^ergebnis/i.test(text(a))) break;
      const e = { id: Kern.neueId(art[0]), jahr, datum: isoDatum(a, XLSX), datumText: typeof a === 'string' ? Kern.norm(a) : '', betrag: zahl(b.v(r, sp.betrag)), notiz: text(b.v(r, sp.notiz)), zeile: r + 1 };
      if (!e.datum && e.datumText) e.datum = freiesDatum(e.datumText, jahr);
      if (art === 'auto') { e.art = text(b.v(r, sp.art)); e.liter = zahl(b.v(r, sp.liter)); }
      else if (art === 'gesundheit') { e.ausgabe = text(b.v(r, sp.ausgabe)); e.kostenart = text(b.v(r, sp.kostenart)); e.unterart = unterart(e); }
      else { e.status = text(b.v(r, sp.status)); e.reise = text(b.v(r, sp.reise)); e.kostenart = text(b.v(r, sp.kostenart)); }
      const hatDatum = !!(e.datum || e.datumText);
      if (e.betrag == null) { if (hatDatum) ohneBetrag.push(r + 1); continue; }
      if (!hatDatum) { ohneDatum.push(r + 1); continue; }
      if (!e.unterart) delete e.unterart;
      liste.push(e); n++;
    }
    bericht.protokolle.push({ tab, art, jahr, anzahl: n, summe: Kern.r2(liste.filter(e => e.jahr === jahr).reduce((s, e) => s + e.betrag, 0)) });
    if (ohneBetrag.length) bericht.warnungen.push(`Tab „${tab}“: Zeile ${ohneBetrag.join(', ')} hat ein Datum, aber keinen Betrag (nicht übernommen).`);
    if (ohneDatum.length) bericht.hinweise.push(`Tab „${tab}“: Zeile ${ohneDatum.join(', ')} hat einen Betrag, aber kein Datum (als Platzhalter nicht übernommen).`);
    const leer = liste.filter(e => e.jahr === jahr && /\s$/.test(String(b.v(e.zeile - 1, art === 'auto' ? sp.art : sp.kostenart) || '')));
    if (leer.length) bericht.hinweise.push(`Tab „${tab}“: In ${leer.length} Zeilen stand ein Leerzeichen am Ende der Kategorie, die App hat es entfernt.`);
    if (art === 'auto') km(d, jahr, b);
  }
  function km(d, jahr, b) {
    const st = []; let fremd = 0;
    for (let r = 0; r <= b.maxR; r++) for (let c = 0; c <= b.maxC; c++) {
      const t = text(b.v(r, c)).toLowerCase();
      if (c === 0 && t.startsWith('km-stand')) { for (let cc = b.maxC; cc > 0; cc--) { const x = b.v(r, cc); if (typeof x === 'number' && x > 1000) { st.push(x); break; } } }
      if (t === 'km fremdbetankt') for (let rr = r + 1; rr <= b.maxR; rr++) { const x = b.v(rr, c); if (typeof x !== 'number') break; fremd += x; }
    }
    if (st.length >= 2) d.protokolle.km[jahr] = { start: st[0], ende: st[1], fremd };
  }

  // ---------- Standard-Zuordnung (allgemeine Wörter, keine Inhalte) ----------
  const STOP = new Set(['und', 'der', 'die', 'das', 'mit', 'für', 'pro', 'jahr', 'monat', 'inkl', 'kosten', 'neu', 'alt', 'ohne', 'wechseln', 'nach', 'von', 'bis', 'auf']);
  const SYN = {
    auto: { 'tanken': ['sprit', 'tank'], 'autowäsche': ['wäsche'], 'parken': ['park'], 'versicherung': ['kasko', 'versicherung'], 'reifen': ['reifen'], 'inspektion': ['inspektion', 'tüv'], 'gebühren': ['andere', 'gebühr'], 'steuer': ['steuer'], 'schutzbrief': ['schutzbrief', 'adac'], 'instandhaltung': ['instandhaltung', 'reparatur'], 'sonstige': ['andere', 'sonstig'] },
    gesundheit: { 'nems': ['nem'], 'medikamente': ['medikament'], 'arztrechnung / zahnarzt': ['zahn'], 'arztrechnung / blut': ['blut'], 'arztrechnung / augenarzt': ['augen'], 'arztrechnung / sonstige': ['hausarzt'], 'fasten': ['fasten'], 'erstattung': ['erstattung'], 'sonstige kosten': ['sonstige'], 'gerät': ['gerät', 'sonstige'], 'brillen': ['brille'] }
  };
  const woerter = s => Kern.klein(s).split(/[^a-zäöüß0-9]+/).filter(w => w.length >= 3 && !STOP.has(w));
  function gruppeFuer(d, re) { const g = d.gruppen.find(x => re.test(x.name)); return g ? Kern.positionenVon(d, g.id) : []; }
  function standardZuordnung(d) {
    const kand = { auto: gruppeFuer(d, /auto/i), gesundheit: gruppeFuer(d, /gesund/i), urlaub: gruppeFuer(d, /extra|urlaub|reise/i) };
    const fasten = kand.gesundheit.find(p => /fasten/i.test(p.name)) || d.positionen.find(p => /fasten/i.test(p.name));
    Kern.PROTOKOLLE.forEach(art => {
      const liste = kand[art]; if (!liste.length) return;
      const schl = new Set(d.protokolle[art].map(e => Kern.schluessel(art, e)));
      schl.forEach(k => {
        if (d.zuordnung[art][k]) return;
        let p = null;
        if (art === 'urlaub') {
          const eintr = d.protokolle.urlaub.filter(e => Kern.schluessel(art, e) === k);
          if (fasten && eintr.some(e => /fast/i.test(e.notiz + ' ' + e.kostenart + ' ' + e.reise))) p = fasten;
          else p = liste.find(x => /urlaub|reise/i.test(x.name)) || null;
        } else {
          const syn = SYN[art][k.toLowerCase()] || [k.toLowerCase()];
          p = liste.find(x => syn.some(s => Kern.klein(x.name).includes(s))) || null;
        }
        if (p) d.zuordnung[art][k] = p.id;
      });
      // Einzelne Einträge, deren Kommentar eindeutig zu einer anderen Position derselben Gruppe passt
      // Nur Auto: Gesundheit wird über Kostenart und Unterart zugeordnet (Kommentare sind dort meist Händler)
      if (art === 'auto') d.protokolle[art].forEach(e => {
        const w = woerter(e.notiz + ' ' + (e.ausgabe || '')); if (!w.length) return;
        const treffer = liste.filter(x => { const pw = woerter(x.name); return w.some(a => pw.some(b => a === b || (b.length >= 4 && a.includes(b)) || (a.length >= 4 && b.includes(a)))); });
        const ziel = d.zuordnung[art][Kern.schluessel(art, e)];
        if (treffer.length === 1 && treffer[0].id !== ziel) e.position = treffer[0].id;
      });
    });
  }

  // ---------- Gesamtimport ----------
  function importieren(wb, XLSX, dateiName) {
    const d = Kern.leer();
    const bericht = { datei: dateiName || '', datum: new Date().toISOString().slice(0, 10), fehler: [], warnungen: [], hinweise: [], protokolle: [], kontrolle: [] };
    let plan = null;
    for (const name of wb.SheetNames) {
      const b = blatt(wb.Sheets[name], XLSX);
      if (!plan && findeUebrig(b)) { plan = name; const cf = cashflow(d, b, bericht); vermoegen(d, b, bericht, XLSX, cf); if (!inflation(d, b)) bericht.hinweise.push('Keine Inflationszeile gefunden, die App rechnet mit 2 %.'); }
    }
    if (!plan) bericht.fehler.push('Kein Tab mit Cashflow-Block (Zeile „Übrig …“) gefunden.');
    wb.SheetNames.forEach(name => {
      const m = Kern.norm(name).match(/^(autokosten|auto|gesundheit|urlaub)\s*(\d{2}|\d{4})$/i); if (!m) return;
      const art = /^auto/i.test(m[1]) ? 'auto' : m[1].toLowerCase();
      const jahr = m[2].length === 2 ? 2000 + +m[2] : +m[2];
      protokoll(d, art, jahr, blatt(wb.Sheets[name], XLSX), XLSX, bericht, Kern.norm(name));
    });
    const ignoriert = wb.SheetNames.filter(n => n !== plan && !/^(autokosten|auto|gesundheit|urlaub)\s*\d+\s*$/i.test(Kern.norm(n)));
    if (ignoriert.length) bericht.hinweise.push('Nicht importiert: ' + ignoriert.map(n => '„' + Kern.norm(n) + '“').join(', ') + '.');
    standardZuordnung(d);
    d.positionen.forEach(p => delete p.zeile);
    d.gruppen.forEach(g => delete g.zeile);
    d.importe.push({ datum: bericht.datum, datei: bericht.datei, warnungen: bericht.warnungen.length });
    return { daten: d, bericht };
  }

  // Protokolle aus einem neuen Import in bestehende Daten übernehmen (Plan bleibt), Jahr für Jahr ersetzen
  function protokolleUebernehmen(ziel, quelle) {
    Kern.PROTOKOLLE.forEach(art => {
      const jahre = new Set(quelle.protokolle[art].map(e => e.jahr));
      const umbenennen = id => { const p = id && Kern.position(quelle, id); const z = p && ziel.positionen.find(x => x.name === p.name); return z ? z.id : undefined; };
      const neu = quelle.protokolle[art].map(e => { const x = Object.assign({}, e); if (x.position) { x.position = umbenennen(x.position); if (!x.position) delete x.position; } return x; });
      ziel.protokolle[art] = ziel.protokolle[art].filter(e => !jahre.has(e.jahr)).concat(neu);
      Object.keys(quelle.zuordnung[art]).forEach(k => { if (!ziel.zuordnung[art][k]) { const p = Kern.position(quelle, quelle.zuordnung[art][k]); const z = p && ziel.positionen.find(x => x.name === p.name); if (z) ziel.zuordnung[art][k] = z.id; } });
    });
    Object.assign(ziel.protokolle.km, quelle.protokolle.km);
  }

  return { importieren, protokolleUebernehmen, freiesDatum, standardZuordnung };
});
