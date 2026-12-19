// Liest Trading_Bestand.xlsx und baut die Exporte (xlsx, CSV).
// Spalten werden über die Überschrift gefunden, damit zusätzliche Spalten nicht stören.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ExcelIO = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function isoDatum(v, XLSX) {
    if (v == null || v === '') return null;
    if (v instanceof Date) return new Date(v.getTime() - v.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
    if (typeof v === 'number') { const p = XLSX.SSF.parse_date_code(v); return p ? [p.y, String(p.m).padStart(2, '0'), String(p.d).padStart(2, '0')].join('-') : null; }
    const s = String(v).trim(), m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
    if (m) return m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
    return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
  }
  function zahl(v) { if (v == null || v === '') return null; if (typeof v === 'number') return v; const n = parseFloat(String(v).replace(/\./g, '').replace(',', '.')); return isNaN(n) ? null : n; }
  function tabelle(ws, XLSX, kopfErste) {
    if (!ws) return [];
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
    const hi = rows.findIndex(r => r && String(r[0] || '').trim() === kopfErste);
    if (hi < 0) return [];
    const kopf = rows[hi].map(h => String(h || '').trim());
    return rows.slice(hi + 1).filter(r => r && r.some(c => c != null && c !== '')).map(r => { const o = {}; kopf.forEach((k, i) => { if (k) o[k] = r[i]; }); return o; });
  }
  function spalte(o, ...namen) { for (const n of namen) { const k = Object.keys(o).find(x => x.toLowerCase().startsWith(n.toLowerCase())); if (k && o[k] != null) return o[k]; } return null; }

  function lesen(wb, XLSX) {
    const aktivitaeten = tabelle(wb.Sheets['Aktivitäten'], XLSX, 'Datum').map(o => ({
      datum: isoDatum(o['Datum'], XLSX), typ: String(o['Typ'] || '').trim(), isin: String(o['ISIN'] || '').trim(), name: o['Name'] || '',
      stueck: zahl(spalte(o, 'Stück')), kurs: zahl(spalte(o, 'Kurs')), betrag: zahl(spalte(o, 'Betrag')), gebuehr: zahl(spalte(o, 'Gebühr')) || 0,
      steuer: zahl(spalte(o, 'Steuer')) || 0, gewinnParqet: zahl(spalte(o, 'Gewinn Parqet')), id: spalte(o, 'ID') || ''
    })).filter(a => a.datum && a.isin && a.typ);
    const positionen = tabelle(wb.Sheets['Positionen'], XLSX, 'ISIN').map(o => ({
      isin: String(o['ISIN'] || '').trim(), name: o['Name'] || '', stueck: zahl(spalte(o, 'Stück')), kurs: zahl(spalte(o, 'Kurs')),
      wert: zahl(spalte(o, 'Wert')), einstandParqet: zahl(spalte(o, 'Einstand')), kursdatum: isoDatum(spalte(o, 'Kursdatum'), XLSX)
    })).filter(p => p.isin);
    let stand = null;
    const info = wb.Sheets['Info'];
    if (info) XLSX.utils.sheet_to_json(info, { header: 1, raw: true }).forEach(r => { if (r && String(r[0]).trim() === 'Stand') stand = isoDatum(r[1], XLSX); });
    if (!stand) stand = positionen.reduce((m, p) => p.kursdatum && p.kursdatum > m ? p.kursdatum : m, '') || null;
    return { stand, aktivitaeten, positionen };
  }

  // ---------- Export ----------
  const r2 = x => x == null || isNaN(x) ? null : Math.round(x * 100) / 100;
  const p1 = x => x == null || isNaN(x) ? null : Math.round(x * 1000) / 1000;
  const ART = { call: 'Call', put: 'Put', faktor: 'Faktor', turbo: 'Knock-out', etp: 'Hebel-ETP', unbekannt: 'Unbekannt', langfrist: 'Langfrist' };
  const AMPEL = { rot: 'rot', gelb: 'gelb', gruen: 'grün', grau: 'grau' };

  function tabellen(erg) {
    const offen = erg.scheine.filter(s => s.offen).sort((a, b) => (a.restMonate == null ? 1e9 : a.restMonate) - (b.restMonate == null ? 1e9 : b.restMonate));
    const T = {};
    T['Offene Scheine'] = [['Name', 'ISIN', 'Art', 'Paket', 'Verfall', 'Restlaufzeit (Monate)', 'Stück', 'Einstand (€)', 'Wert (€)', 'Veränderung', 'IZF', 'Ampel', 'Signal']]
      .concat(offen.map(s => [s.name, s.isin, ART[s.art] || s.art, s.paket, s.verfall, s.restMonate == null ? null : Math.round(s.restMonate * 10) / 10, s.stueck, r2(s.einstand), r2(s.wert), p1(s.veraenderung), p1(s.izf), AMPEL[s.ampel] || '', s.signale.map(g => g.text).join('; ')]));
    T['Pakete'] = [['Paket', 'Scheine', 'davon offen', 'Einsatz gesamt (€)', 'Max. gebunden (€)', 'Gebunden heute (€)', 'Realisiert (€)', 'Offen unreal. (€)', 'Gesamt (€)', 'auf Einsatz', 'auf max. gebunden', 'Status', 'These']]
      .concat(erg.pakete.map(p => [p.name, p.scheine.length, p.offen, r2(p.einsatz), r2(p.maxGebunden), r2(p.gebunden), r2(p.realisiert), r2(p.unrealisiert), r2(p.gesamt), p1(p.renditeEinsatz), p1(p.renditeMax), p.status, p.these]));
    const tr = [];
    erg.scheine.forEach(s => s.verkaeufe.forEach(v => tr.push([v.datum, s.name, s.isin, ART[s.art] || s.art, s.paket, s.erstkauf, v.stueck, r2(v.einstand), r2(v.erloes), r2(v.gewinn), v.einstand ? p1(v.gewinn / v.einstand) : null])));
    tr.sort((a, b) => a[0] < b[0] ? 1 : -1);
    T['Verkäufe'] = [['Verkauf', 'Name', 'ISIN', 'Art', 'Paket', 'Erstkauf', 'Stück', 'Einstand FIFO (€)', 'Erlös (€)', 'Gewinn vor Steuern (€)', 'Rendite']].concat(tr);
    const k = erg.kennzahlen, kz = [['Kennzahl', 'Wert']];
    [['Stand', erg.heute], ['Trades geschlossen', k.trades], ['Gewinner', k.gewinner], ['Verlierer', k.verlierer], ['Trefferquote', p1(k.quote)],
     ['Ergebnis vor Steuern (€)', r2(k.ergebnis)], ['Einsatz (€)', r2(k.einsatz)], ['Ø Gewinner (€)', r2(k.avgGewinner)], ['Ø Verlierer (€)', r2(k.avgVerlierer)],
     ['Trades ≥ +100 %', k.ab100], ['Trades ≤ −80 %', k.bis80], ['Median Haltedauer (Tage)', k.medianHaltetage == null ? null : Math.round(k.medianHaltetage)], ['IZF geschlossene Trades', p1(k.izf)],
     ['Investiertes Kapital (€)', r2(erg.topf.investiert)], ['Wert offene Scheine (€)', r2(erg.topf.wert)], ['Basiswerte offen', erg.topf.basiswerte]].forEach(z => kz.push(z));
    const grp = (titel, l) => { kz.push([]); kz.push([titel, 'Trades', 'Ergebnis (€)', 'Trefferquote']); l.forEach(g => kz.push([g.name, g.trades, r2(g.ergebnis), p1(g.quote)])); };
    grp('Calls nach Laufzeit beim Kauf', k.nachLaufzeit); grp('Haltedauer', k.nachHaltedauer); grp('Ausstieg', k.nachAusstieg);
    grp('Art', k.nachArt); grp('Kaufjahr', k.nachKaufjahr); grp('Verkauf vor Verfall', k.vorVerfall);
    T['Kennzahlen'] = kz;
    T['Regeln'] = [['Regel', 'Wert']].concat(Object.keys(erg.regeln).map(r => [(root_REGELN[r] && root_REGELN[r].text) || r, erg.regeln[r]]));
    return T;
  }
  let root_REGELN = {};
  function setzeRegeltexte(R) { root_REGELN = R || {}; }

  const PROZENT = /Veränderung|IZF|Trefferquote|^auf |Rendite/;
  function xlsxBauen(erg, XLSX) {
    const wb = XLSX.utils.book_new(), T = tabellen(erg);
    for (const name in T) {
      const ws = XLSX.utils.aoa_to_sheet(T[name]);
      const kopf = T[name][0] || [];
      kopf.forEach((h, c) => {
        const fmt = PROZENT.test(h) ? '0.0%' : /\(€\)/.test(h) ? '#,##0.00' : null;
        if (!fmt) return;
        for (let r = 1; r < T[name].length; r++) { const cell = ws[XLSX.utils.encode_cell({ r, c })]; if (cell && typeof cell.v === 'number') cell.z = fmt; }
      });
      ws['!cols'] = kopf.map((h, c) => ({ wch: Math.min(48, Math.max(String(h || '').length, ...T[name].slice(1, 60).map(z => String(z[c] == null ? '' : z[c]).length)) + 2) }));
      XLSX.utils.book_append_sheet(wb, ws, name);
    }
    return XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  }
  // CSV für deutsches Excel: Semikolon, Dezimalkomma, BOM
  function csv(zeilen) {
    const f = v => {
      if (v == null) return '';
      if (typeof v === 'number') return String(Math.round(v * 10000) / 10000).replace('.', ',');
      const s = String(v); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    return '\ufeff' + zeilen.map(z => z.map(f).join(';')).join('\r\n') + '\r\n';
  }

  return { lesen, tabellen, xlsxBauen, csv, setzeRegeltexte, isoDatum, zahl };
});
