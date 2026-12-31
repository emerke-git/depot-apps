// Liest und schreibt die Holdings-Excel. Spalten werden über die Überschrift gefunden,
// damit zusätzliche oder verschobene Spalten nicht stören.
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
  function zahl(v) { if (v == null || v === '') return null; if (typeof v === 'number') return v; const n = parseFloat(String(v).replace(/\./g, '').replace(',', '.').replace('%', '')); return isNaN(n) ? null : n; }

  // Tabelle ab der Zeile, deren erste Zelle `kopf` enthält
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
    const verlauf = tabelle(wb.Sheets['Verlauf'], XLSX, 'Stichtag').map(o => ({
      datum: isoDatum(o['Stichtag'], XLSX), block: o['Block'], wert: zahl(spalte(o, 'Wert')), anteil: zahl(spalte(o, 'Anteil')),
      divRendite: zahl(spalte(o, 'Div.-Rendite')), dividenden: zahl(spalte(o, 'Dividenden p.a')), divWachstum: zahl(spalte(o, 'Div.-Wachstum')),
      divWachstum: zahl(spalte(o, 'Div.-Wachstum')), izf: zahl(spalte(o, 'Gesamtrendite')), izfYtd: zahl(spalte(o, 'IZF YTD', 'Rendite YTD')), izf3: zahl(spalte(o, 'IZF 3')), izf5: zahl(spalte(o, 'IZF 5')), bemerkung: spalte(o, 'Bemerkung') || ''
    })).filter(z => z.datum && z.block);
    const positionen = tabelle(wb.Sheets['Positionen-Historie'], XLSX, 'Stichtag').map(o => ({
      datum: isoDatum(o['Stichtag'], XLSX), block: o['Block'], name: o['Name'], isin: o['ISIN'], depot: o['Depot'],
      stueck: zahl(spalte(o, 'Stück')), kurs: zahl(spalte(o, 'Kurs')), wert: zahl(spalte(o, 'Wert')), divRendite: zahl(spalte(o, 'Div.-Rendite')),
      dividende: zahl(spalte(o, 'Dividende p.a')), izf: zahl(spalte(o, 'Gesamtrendite')), seit: isoDatum(spalte(o, 'Im Depot seit'), XLSX),
      einzahlung: zahl(spalte(o, 'Einzahlung')), einstand: zahl(spalte(o, 'Einstand')), dps12: zahl(spalte(o, 'Dividende je Anteil')), aus12: zahl(spalte(o, 'Ausschüttung je Anteil 12')), aus12Vj: zahl(spalte(o, 'Ausschüttung Vorjahr')), ausWaehrung: spalte(o, 'Währung Ausschüttung') || null, renditeAkt: zahl(spalte(o, 'Rendite aktuell')), renditeVj: zahl(spalte(o, 'Rendite Vorjahr')), ausQuelle: spalte(o, 'Quelle Ausschüttung') || null, ausAng: zahl(spalte(o, 'Ausschüttung angekündigt')), izfYtd: zahl(spalte(o, 'IZF YTD')), divYtd: zahl(spalte(o, 'Dividenden brutto YTD')), divRest: zahl(spalte(o, 'Dividenden brutto noch'))
    })).filter(z => z.datum && z.isin);
    // X-Ray kommt nur aus der Eingabe in der App (Daten-Datei), nicht aus der Excel.
    // Crash-Abstand kommt nur aus der Eingabe in der App (Daten-Datei), nicht aus der Excel.
    // Ergebnis des quartalsweisen Dividenden-Checks (25-%-Regel), geschrieben von der geplanten Aufgabe
    const divCheck = tabelle(wb.Sheets['Dividenden-Check'], XLSX, 'Prüfdatum').map(o => {
      const q = v => v != null && Math.abs(v) > 1 ? v / 100 : v;
      const aus = spalte(o, 'Ausnahme');
      return { datum: isoDatum(o['Prüfdatum'], XLSX), name: o['Name'], isin: o['ISIN'], waehrung: spalte(o, 'Währung') || '',
        aktuell: zahl(spalte(o, 'Basisdividende aktuell')), hoechste: zahl(spalte(o, 'Höchste')), rueckgang: q(zahl(spalte(o, 'Rückgang'))),
        ausnahme: aus != null && !/^(nein|no|0|false|-|–)?$/i.test(String(aus).trim()) ? String(aus).trim() : '', hinweis: spalte(o, 'Hinweis') || '' };
    }).filter(z => z.datum && (z.isin || z.name));
    // Zahlungsströme je Topf (Käufe negativ, Verkäufe und Netto-Dividenden positiv): drei Spaltenpaare Datum/Betrag unter den Topf-Namen
    const cashflows = {}, cf = wb.Sheets['Cashflows'];
    if (cf) {
      const rows = XLSX.utils.sheet_to_json(cf, { header: 1, raw: true, defval: null });
      const kopf = rows.findIndex(r => r && r.some(c => c === 'Wachstum'));
      if (kopf >= 0) rows[kopf].forEach((name, c) => {
        if (!name) return; const liste = cashflows[String(name).trim()] = [];
        rows.slice(kopf + 2).forEach(r => { const dt = isoDatum(r[c], XLSX), b = zahl(r[c + 1]); if (dt && b != null) liste.push({ datum: dt, betrag: b }); });
      });
    }
    // Brutto-Dividenden je abgeschlossenem Kalenderjahr (Titel des Strategie-Depots), geschrieben vom Jahres-Check
    const divJahre = tabelle(wb.Sheets['Dividenden je Jahr'], XLSX, 'Jahr').map(o => ({ jahr: Number(o['Jahr']), summe: zahl(spalte(o, 'Summe')),
      toepfe: { 'Wachstum': zahl(spalte(o, 'Wachstum')), 'Dividenden-ETFs': zahl(spalte(o, 'Dividenden-ETFs')), 'Dividendenaktien': zahl(spalte(o, 'Dividendenaktien')) } }))
      .filter(z => z.jahr > 1900 && z.summe != null).sort((a, b) => a.jahr - b.jahr);
    // Wertverlauf je Titel (einmalig aus Parqet nachgetragen, Quartalsenden) für die Mini-Grafik
    const posVerlauf = tabelle(wb.Sheets['Positionsverlauf'], XLSX, 'Datum').map(o => ({ datum: isoDatum(o['Datum'], XLSX), isin: o['ISIN'], wert: zahl(spalte(o, 'Wert')), einstand: zahl(spalte(o, 'Einstand')) })).filter(z => z.datum && z.isin && z.wert != null);
    return { verlauf, positionen, divCheck, cashflows, divJahre, posVerlauf };
  }

  return { lesen, isoDatum, zahl };
});
