// Jahresreport als Excel (ExcelJS). Layout angelehnt an den Cashflow-Block des Finanzen-Excel:
// Positionen als Zeilen, nach Gruppen mit Zwischensummen. Summen und Abweichungen als Formeln.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./kern.js'));
  else root.Report = factory(root.Kern);
})(typeof self !== 'undefined' ? self : this, function (Kern) {
  'use strict';

  const EUR = '#,##0 "€";[Red]-#,##0 "€"';
  const EUR2 = '#,##0.00 "€";[Red]-#,##0.00 "€"';
  const PROZ = '0.0 %;[Red]-0.0 %';
  const KOPF = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF257DE0' } };
  const GRUPPE = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8F0FB' } };
  const SUMME = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F0EC' } };
  const AMPEL = { rot: 'FFF4B6B6', gelb: 'FFF9DCA4', gruen: 'FFCAECC8', grau: 'FFE0E0E0' };
  const PROT_NAME = { auto: 'Auto', gesundheit: 'Gesundheit', urlaub: 'Urlaub' };

  function spalte(n) { let s = ''; n++; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }
  function kopfzeile(ws, werte) {
    const r = ws.addRow(werte);
    r.eachCell(c => { c.fill = KOPF; c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.alignment = { vertical: 'middle', wrapText: true }; });
    r.height = 30; return r;
  }
  function format(r, von, bis, fmt) { for (let c = von; c <= bis; c++) r.getCell(c).numFmt = fmt; }
  const nz = v => v == null ? null : v;

  function erzeugen(ExcelJS, d, jahr, optionen) {
    optionen = optionen || {};
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Finanzplan-App'; wb.created = new Date();
    const j = d.jahre[jahr] || {};
    const status = j.status === 'abgeschlossen' ? 'abgeschlossen am ' + j.abgeschlossenAm : 'Zwischenstand vom ' + new Date().toISOString().slice(0, 10);
    const hatIst = !!(j.ist && j.ist.werte);
    const vorschlag = hatIst ? null : Kern.abschlussVorschlag(d, jahr);
    const istVon = p => hatIst ? Kern.wertAus(d, p, jahr, 'ist') : vorschlag.find(x => x.id === p.id).ist;

    const ue2 = wb.addWorksheet('Übersicht');   // zuerst anlegen, damit sie das erste Blatt ist
    // ---------- Plan-Ist ----------
    const pi = wb.addWorksheet('Plan-Ist', { views: [{ state: 'frozen', ySplit: 3, xSplit: 1 }] });
    pi.columns = [{ width: 44 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 10 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 40 }];
    pi.addRow(['Plan-Ist ' + jahr + ' (' + status + ')' + (hatIst ? '' : ', Ist als Vorschlag aus Protokollen und Plan')]).font = { bold: true, size: 14 };
    pi.addRow(['Jahreswerte in Euro. Ausgaben positiv, Erstattungen negativ.']).font = { italic: true, color: { argb: 'FF666666' } };
    kopfzeile(pi, ['Position', 'Plan 1.1.', 'Ist', 'Abweichung €', 'Abw. %', 'Ist pro Monat', 'Vorjahr Ist', 'Plan ' + (jahr + 1), 'Notiz']);
    const gruppenZeilen = {};
    d.gruppen.forEach(g => {
      const gr = pi.addRow([g.name + (g.richtung === 'ein' && !/einnahm/i.test(g.name) ? ' (Einnahmen)' : '')]);
      gr.font = { bold: true }; gr.eachCell(c => c.fill = GRUPPE); for (let c = 1; c <= 9; c++) gr.getCell(c).fill = GRUPPE;
      const von = pi.rowCount + 1;
      Kern.positionenVon(d, g.id).forEach(p => {
        const plan = Kern.wertAus(d, p, jahr, 'planStand'), ist = istVon(p);
        const vj = d.jahre[jahr - 1] && d.jahre[jahr - 1].ist ? Kern.wertAus(d, p, jahr - 1, 'ist') : null;
        const r = pi.addRow([p.name, nz(plan), nz(ist), null, null, null, nz(vj), nz(Kern.wert(p, jahr + 1)), p.notiz || '']);
        const n = r.number;
        r.getCell(4).value = { formula: `IF(AND(ISNUMBER(B${n}),ISNUMBER(C${n})),C${n}-B${n},"")` };
        r.getCell(5).value = { formula: `IF(AND(ISNUMBER(B${n}),ISNUMBER(C${n}),B${n}<>0),(C${n}-B${n})/ABS(B${n}),"")` };
        r.getCell(6).value = { formula: `IF(ISNUMBER(C${n}),C${n}/12,"")` };
        format(r, 2, 4, EUR); r.getCell(5).numFmt = PROZ; r.getCell(6).numFmt = EUR2; format(r, 7, 8, EUR);
      });
      const bis = pi.rowCount;
      const s = pi.addRow(['Summe ' + g.name]); const n = s.number;
      ['B', 'C', 'D', 'F', 'G', 'H'].forEach((L, i) => { s.getCell(L).value = { formula: bis >= von ? `SUM(${L}${von}:${L}${bis})` : '0' }; });
      s.getCell(5).value = { formula: `IF(B${n}<>0,(C${n}-B${n})/ABS(B${n}),"")` };
      s.font = { bold: true }; for (let c = 1; c <= 9; c++) s.getCell(c).fill = SUMME;
      format(s, 2, 4, EUR); s.getCell(5).numFmt = PROZ; s.getCell(6).numFmt = EUR2; format(s, 7, 8, EUR);
      gruppenZeilen[g.id] = n;
    });
    pi.addRow([]);
    const ein = d.gruppen.filter(g => g.richtung === 'ein').map(g => gruppenZeilen[g.id]);
    const aus = d.gruppen.filter(g => g.richtung === 'aus').map(g => gruppenZeilen[g.id]);
    const sum = (L, l) => l.length ? l.map(n => L + n).join('+') : '0';
    const ue = pi.addRow(['Überschuss pro Monat']); const un = ue.number;
    ['B', 'C', 'G', 'H'].forEach(L => { ue.getCell(L).value = { formula: `((${sum(L, ein)})-(${sum(L, aus)}))/12` }; });
    ue.getCell('D').value = { formula: `C${un}-B${un}` };
    ue.font = { bold: true }; format(ue, 2, 8, EUR2); ue.getCell(5).numFmt = PROZ; ue.getCell(5).value = null;
    for (let c = 1; c <= 9; c++) ue.getCell(c).fill = SUMME;

    // ---------- Übersicht ----------
    ue2.columns = [{ width: 34 }, { width: 16 }, { width: 16 }, { width: 16 }];
    ue2.addRow(['Finanzplan ' + jahr]).font = { bold: true, size: 16 };
    ue2.addRow([status]).font = { color: { argb: 'FF666666' } };
    ue2.addRow([]);
    kopfzeile(ue2, ['Kennzahl pro Monat', 'Plan 1.1.', 'Ist', 'Abweichung']);
    const zeile = (name, fPlan, fIst) => { const r = ue2.addRow([name, { formula: fPlan }, { formula: fIst }]); r.getCell(4).value = { formula: `C${r.number}-B${r.number}` }; format(r, 2, 4, EUR); return r; };
    zeile('Einnahmen', `(${sum("'Plan-Ist'!B", ein)})/12`, `(${sum("'Plan-Ist'!C", ein)})/12`);
    zeile('Ausgaben', `(${sum("'Plan-Ist'!B", aus)})/12`, `(${sum("'Plan-Ist'!C", aus)})/12`);
    zeile('Überschuss', `'Plan-Ist'!B${un}`, `'Plan-Ist'!C${un}`).font = { bold: true };
    ue2.addRow([]);
    kopfzeile(ue2, ['Gruppe (Jahr)', 'Plan 1.1.', 'Ist', 'Abweichung']);
    d.gruppen.forEach(g => { const n = gruppenZeilen[g.id]; zeile(g.name, `'Plan-Ist'!B${n}`, `'Plan-Ist'!C${n}`); });
    ue2.addRow([]);
    const ak = Kern.autoKennzahlen(d, jahr);
    if (ak.summe) {
      kopfzeile(ue2, ['Auto', 'Wert']);
      [['Kosten im Jahr', ak.summe, EUR], ['Kosten pro Monat', ak.proMonat, EUR2], ['Kilometer', ak.km, '#,##0'], ['Euro pro km', ak.euroProKm, '0.000 "€"'], ['Liter getankt', ak.liter, '#,##0.0'], ['Euro pro Liter', ak.euroProLiter, '0.000 "€"'], ['Verbrauch l/100 km', ak.verbrauch, '0.00']]
        .forEach(([n, v, f]) => { const r = ue2.addRow([n, v]); r.getCell(2).numFmt = f; });
      ue2.addRow([]);
    }
    kopfzeile(ue2, ['Ampel Überschuss pro Monat', 'Jahr', 'Plan']);
    Kern.ampelBand(d, jahr + 1, 20).forEach(a => {
      const r = ue2.addRow([a.ampel === 'rot' ? 'Verlust' : a.ampel === 'gelb' ? 'unter ' + d.einstellungen.ampelGelb + ' €' : a.ampel === 'gruen' ? 'in Ordnung' : 'keine Planwerte', a.jahr, a.uebrigMonat]);
      r.getCell(3).numFmt = EUR; r.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: AMPEL[a.ampel] } };
    });

    // ---------- Protokolle ----------
    Kern.PROTOKOLLE.forEach(art => {
      const liste = Kern.eintraegeJahr(d, art, jahr).slice().sort((a, b) => String(a.datum || '').localeCompare(String(b.datum || '')));
      if (!liste.length) return;
      const ws = wb.addWorksheet(PROT_NAME[art], { views: [{ state: 'frozen', ySplit: 1 }] });
      const k = art === 'auto' ? ['Datum', 'Art', 'Liter', 'Kosten', 'pro Liter', 'Kommentar', 'Planposition']
        : art === 'gesundheit' ? ['Datum', 'Ausgaben', 'Kostenart', 'Unterart', 'Kommentar', 'Kosten', 'Planposition']
          : ['Datum', 'Status', 'Urlaub', 'Kostenart', 'Kommentar', 'Kosten', 'Planposition'];
      kopfzeile(ws, k);
      ws.columns = k.map((h, i) => ({ width: [12, 18, 16, 14, 34, 12, 34][i] || 14 }));
      const pn = e => { const p = Kern.position(d, Kern.zielPosition(d, art, e)); return p ? p.name : '–'; };
      const dat = e => e.datum ? new Date(e.datum + 'T00:00:00Z') : e.datumText;
      liste.forEach(e => {
        let r;
        if (art === 'auto') { r = ws.addRow([dat(e), e.art, nz(e.liter), e.betrag, null, e.notiz, pn(e)]); const n = r.number; r.getCell(5).value = { formula: `IF(ISNUMBER(C${n}),D${n}/C${n},"")` }; r.getCell(4).numFmt = EUR2; r.getCell(5).numFmt = '0.000 "€"'; }
        else if (art === 'gesundheit') { r = ws.addRow([dat(e), e.ausgabe, e.kostenart, e.unterart || '', e.notiz, e.betrag, pn(e)]); r.getCell(6).numFmt = EUR2; }
        else { r = ws.addRow([dat(e), e.status, e.reise, e.kostenart, e.notiz, e.betrag, pn(e)]); r.getCell(6).numFmt = EUR2; }
        if (e.datum) r.getCell(1).numFmt = 'dd.mm.yyyy';
      });
      const letzte = ws.rowCount, betragL = art === 'auto' ? 'D' : 'F';
      ws.autoFilter = { from: 'A1', to: spalte(k.length - 1) + letzte };
      ws.addRow([]);
      const s = ws.addRow(['Summe']); s.getCell(betragL).value = { formula: `SUBTOTAL(109,${betragL}2:${betragL}${letzte})` }; s.getCell(betragL).numFmt = EUR2; s.font = { bold: true };
      if (art === 'auto') { s.getCell('C').value = { formula: `SUBTOTAL(109,C2:C${letzte})` }; s.getCell('C').numFmt = '#,##0.0'; }
      ws.addRow([]);
      kopfzeile(ws, ['Zuordnung', 'Summe', 'Anzahl', 'Planposition']);
      Kern.protokollSchluessel(d, art, jahr).forEach(x => { const p = Kern.position(d, x.position); const r = ws.addRow([x.schluessel, x.summe, x.anzahl, (p ? p.name : '–') + (x.abweichend ? ' (' + x.abweichend + ' Einträge abweichend)' : '')]); r.getCell(2).numFmt = EUR2; });
    });

    // ---------- Planjahre ----------
    const jahre = Kern.jahresListe(d);
    const pj = wb.addWorksheet('Planjahre', { views: [{ state: 'frozen', ySplit: 2, xSplit: 1 }] });
    pj.columns = [{ width: 44 }].concat(jahre.map(() => ({ width: 11 })));
    pj.addRow(['Plan pro Monat (Stand ' + new Date().toISOString().slice(0, 10) + '), Ausgaben positiv']).font = { bold: true };
    kopfzeile(pj, ['Position'].concat(jahre));
    const gz = {};
    d.gruppen.forEach(g => {
      const gr = pj.addRow([g.name]); gr.font = { bold: true }; for (let c = 1; c <= jahre.length + 1; c++) gr.getCell(c).fill = GRUPPE;
      const von = pj.rowCount + 1;
      Kern.positionenVon(d, g.id).forEach(p => { const r = pj.addRow([p.name].concat(jahre.map(y => { const v = Kern.wert(p, y); return v == null ? (p.textwerte[y] || null) : Kern.r2(v / 12); }))); format(r, 2, jahre.length + 1, EUR); });
      const bis = pj.rowCount;
      const s = pj.addRow(['Summe ' + g.name]); s.font = { bold: true };
      jahre.forEach((y, i) => { const L = spalte(i + 1); s.getCell(i + 2).value = { formula: bis >= von ? `SUM(${L}${von}:${L}${bis})` : '0' }; });
      format(s, 2, jahre.length + 1, EUR); for (let c = 1; c <= jahre.length + 1; c++) s.getCell(c).fill = SUMME;
      gz[g.id] = s.number;
    });
    const ein2 = d.gruppen.filter(g => g.richtung === 'ein').map(g => gz[g.id]), aus2 = d.gruppen.filter(g => g.richtung === 'aus').map(g => gz[g.id]);
    const ueb = pj.addRow(['Übrig pro Monat']); ueb.font = { bold: true };
    jahre.forEach((y, i) => { const L = spalte(i + 1); ueb.getCell(i + 2).value = { formula: `(${sum(L, ein2)})-(${sum(L, aus2)})` }; });
    format(ueb, 2, jahre.length + 1, EUR);
    jahre.forEach((y, i) => { const s = Kern.jahresSumme(d, y, 'plan'); ueb.getCell(i + 2).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: AMPEL[Kern.ampel(d, s.vollstaendig ? s.uebrigMonat : null)] } }; });

    return wb;
  }

  async function puffer(ExcelJS, d, jahr) { return erzeugen(ExcelJS, d, jahr).xlsx.writeBuffer(); }
  return { erzeugen, puffer };
});
