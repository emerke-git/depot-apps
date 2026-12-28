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
  const GRAU = { argb: 'FF888888' };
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
    pi.columns = [{ width: 30 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 10 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 40 }];
    const lp = Kern.letztePrognose(d, jahr);
    pi.addRow(['Plan-Ist ' + jahr + ' (' + status + ')' + (hatIst ? '' : ', Ist als Vorschlag aus Protokollen und Plan')]).font = { bold: true, size: 14 };
    pi.addRow(['Jahreswerte in Euro. Ausgaben positiv, Erstattungen negativ.']).font = { italic: true, color: { argb: 'FF666666' } };
    kopfzeile(pi, ['Position', 'Plan 1.1.', lp ? 'Prognose ' + lp.datum.slice(8, 10) + '.' + lp.datum.slice(5, 7) + '.' : 'Prognose', 'Ist', 'Abweichung €', 'Abw. %', 'Ist pro Monat', 'Vorjahr Ist', 'Plan ' + (jahr + 1), 'Notiz']);
    const gruppenZeilen = {};
    // Szenario-Spalte nur, wenn das Jahr Szenario-Werte hat: Szenario-Wert, sonst Plan (grau)
    const mitSz = d.positionen.some(p => Kern.szenarioJahrWert(d, p, jahr) != null), sp = mitSz ? 11 : 10;
    if (mitSz) { pi.getColumn(11).width = 14; const k = pi.getRow(3).getCell(11); k.value = '◆ ' + (Kern.szenarioJahrUeberschuss(d, jahr) || {}).name; k.fill = KOPF; k.font = { bold: true, color: { argb: 'FFFFFFFF' } }; k.alignment = { vertical: 'middle', wrapText: true }; }
    d.gruppen.forEach(g => {
      const gr = pi.addRow([g.name + (g.richtung === 'ein' && !/einnahm/i.test(g.name) ? ' (Einnahmen)' : '')]);
      gr.font = { bold: true }; gr.eachCell(c => c.fill = GRUPPE); for (let c = 1; c <= sp; c++) gr.getCell(c).fill = GRUPPE;
      const von = pi.rowCount + 1;
      Kern.positionenVon(d, g.id).forEach(p => {
        const plan = Kern.wertAus(d, p, jahr, 'planStand'), ist = istVon(p);
        const vj = d.jahre[jahr - 1] && d.jahre[jahr - 1].ist ? Kern.wertAus(d, p, jahr - 1, 'ist') : null;
        const prog = lp && Kern.istZahl(lp.werte[p.id]) ? lp.werte[p.id] : null;
        const r = pi.addRow([p.name, nz(plan), prog, nz(ist), null, null, null, nz(vj), nz(Kern.wert(p, jahr + 1)), p.notiz || '']);
        const n = r.number;
        r.getCell(5).value = { formula: `IF(AND(ISNUMBER(B${n}),ISNUMBER(D${n})),D${n}-B${n},"")` };
        r.getCell(6).value = { formula: `IF(AND(ISNUMBER(B${n}),ISNUMBER(D${n}),B${n}<>0),(D${n}-B${n})/ABS(B${n}),"")` };
        r.getCell(7).value = { formula: `IF(ISNUMBER(D${n}),D${n}/12,"")` };
        format(r, 2, 5, EUR); r.getCell(6).numFmt = PROZ; r.getCell(7).numFmt = EUR2; format(r, 8, 9, EUR);
        if (mitSz) { const sv = Kern.szenarioJahrWert(d, p, jahr), c = r.getCell(11); c.value = nz(sv != null ? sv : plan); c.numFmt = EUR; c.font = sv != null ? { bold: true, color: { argb: 'FF1D5FB0' } } : { color: GRAU }; if (sv != null) c.fill = SZ_EIGEN; }
      });
      const bis = pi.rowCount;
      const s = pi.addRow(['Summe ' + g.name]); const n = s.number;
      (mitSz ? ['B', 'C', 'D', 'E', 'G', 'H', 'I', 'K'] : ['B', 'C', 'D', 'E', 'G', 'H', 'I']).forEach((L, i) => { s.getCell(L).value = { formula: bis >= von ? `SUM(${L}${von}:${L}${bis})` : '0' }; });
      s.getCell(6).value = { formula: `IF(B${n}<>0,(D${n}-B${n})/ABS(B${n}),"")` };
      s.font = { bold: true }; for (let c = 1; c <= sp; c++) s.getCell(c).fill = SUMME;
      format(s, 2, 5, EUR); s.getCell(6).numFmt = PROZ; s.getCell(7).numFmt = EUR2; format(s, 8, 9, EUR); if (mitSz) s.getCell(11).numFmt = EUR;
      gruppenZeilen[g.id] = n;
    });
    pi.addRow([]);
    const ein = d.gruppen.filter(g => g.richtung === 'ein').map(g => gruppenZeilen[g.id]);
    const aus = d.gruppen.filter(g => g.richtung === 'aus').map(g => gruppenZeilen[g.id]);
    const sum = (L, l) => l.length ? l.map(n => L + n).join('+') : '0';
    const ue = pi.addRow(['Überschuss pro Monat']); const un = ue.number;
    (mitSz ? ['B', 'C', 'D', 'H', 'I', 'K'] : ['B', 'C', 'D', 'H', 'I']).forEach(L => { ue.getCell(L).value = { formula: `((${sum(L, ein)})-(${sum(L, aus)}))/12` }; });
    ue.getCell('E').value = { formula: `D${un}-B${un}` };
    ue.font = { bold: true }; format(ue, 2, 9, EUR2); ue.getCell(6).value = null; if (mitSz) ue.getCell(11).numFmt = EUR2;
    for (let c = 1; c <= sp; c++) ue.getCell(c).fill = SUMME;

    // ---------- Übersicht ----------
    ue2.columns = [{ width: 34 }, { width: 16 }, { width: 16 }, { width: 16 }];
    ue2.addRow(['Finanzplan ' + jahr]).font = { bold: true, size: 16 };
    ue2.addRow([status]).font = { color: { argb: 'FF666666' } };
    ue2.addRow([]);
    kopfzeile(ue2, ['Kennzahl pro Monat', 'Plan 1.1.', 'Ist', 'Abweichung']);
    const zeile = (name, fPlan, fIst) => { const r = ue2.addRow([name, { formula: fPlan }, { formula: fIst }]); r.getCell(4).value = { formula: `C${r.number}-B${r.number}` }; format(r, 2, 4, EUR); return r; };
    zeile('Einnahmen', `(${sum("'Plan-Ist'!B", ein)})/12`, `(${sum("'Plan-Ist'!D", ein)})/12`);
    zeile('Ausgaben', `(${sum("'Plan-Ist'!B", aus)})/12`, `(${sum("'Plan-Ist'!D", aus)})/12`);
    zeile('Überschuss', `'Plan-Ist'!B${un}`, `'Plan-Ist'!D${un}`).font = { bold: true };
    ue2.addRow([]);
    kopfzeile(ue2, ['Gruppe (Jahr)', 'Plan 1.1.', 'Ist', 'Abweichung']);
    d.gruppen.forEach(g => { const n = gruppenZeilen[g.id]; zeile(g.name, `'Plan-Ist'!B${n}`, `'Plan-Ist'!D${n}`); });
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
      const r = ue2.addRow([a.ampel === 'rot' ? 'Verlust' : a.ampel === 'gelb' ? 'unter ' + Math.round(a.schwelle) + ' €' : a.ampel === 'gruen' ? 'in Ordnung' : 'keine Planwerte', a.jahr, a.uebrigMonat]);
      r.getCell(3).numFmt = EUR; r.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: AMPEL[a.ampel] } };
    });

    // ---------- Protokolle ----------
    Kern.PROTOKOLLE.forEach(art => protokollBlatt(wb, d, art, [jahr]));

    // ---------- Prognoseverlauf ----------
    const stände = (j.prognosen || []);
    if (stände.length) {
      const pv = wb.addWorksheet('Prognoseverlauf', { views: [{ state: 'frozen', ySplit: 1, xSplit: 2 }] });
      pv.columns = [{ width: 30 }, { width: 13 }].concat(stände.map(() => ({ width: 12 })));
      kopfzeile(pv, ['Position (Jahreswerte)', 'Plan 1.1.'].concat(stände.map(s => s.datum.slice(8, 10) + '.' + s.datum.slice(5, 7) + '.')));
      d.gruppen.forEach(g => {
        const gr = pv.addRow([g.name]); gr.font = { bold: true }; for (let c = 1; c <= stände.length + 2; c++) gr.getCell(c).fill = GRUPPE;
        Kern.positionenVon(d, g.id).forEach(p => { const r = pv.addRow([p.name, nz(Kern.wertAus(d, p, jahr, 'planStand'))].concat(stände.map(s => Kern.istZahl(s.werte[p.id]) ? s.werte[p.id] : null))); format(r, 2, stände.length + 2, EUR); });
      });
      const r = pv.addRow(['Überschuss pro Monat', Kern.jahresSumme(d, jahr, 'planStand').uebrigMonat].concat(stände.map(s => s.uebrigMonat)));
      r.font = { bold: true }; format(r, 2, stände.length + 2, EUR2); for (let c = 1; c <= stände.length + 2; c++) r.getCell(c).fill = SUMME;
      if (stände.some(s => s.vermoegen)) {
        pv.addRow([]);
        const vp = stände.filter(s => s.vermoegen).map(s => s.vermoegen.plan);
        const g = pv.addRow(['Vermögen zum 31.12.']); g.font = { bold: true }; for (let c = 1; c <= stände.length + 2; c++) g.getCell(c).fill = GRUPPE;
        d.vermoegen.konten.forEach(k => { const z = pv.addRow([k.name, null].concat(stände.map(s => s.vermoegen && Kern.istZahl(s.vermoegen.werte[k.id]) ? s.vermoegen.werte[k.id] : null))); format(z, 2, stände.length + 2, EUR); });
        const v = pv.addRow(['Vermögen gesamt', vp[vp.length - 1]].concat(stände.map(s => s.vermoegen ? s.vermoegen.summe : null)));
        v.font = { bold: true }; format(v, 2, stände.length + 2, EUR); for (let c = 1; c <= stände.length + 2; c++) v.getCell(c).fill = SUMME;
      }
    }

    // ---------- Planjahre ----------
    const jahre = Kern.jahresListe(d);
    const pj = wb.addWorksheet('Planjahre', { views: [{ state: 'frozen', ySplit: 2, xSplit: 1 }] });
    pj.columns = [{ width: 30 }].concat(jahre.map(() => ({ width: 11 })));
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
    jahre.forEach((y, i) => { const s = Kern.jahresSumme(d, y, 'plan'); ueb.getCell(i + 2).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: AMPEL[Kern.ampel(d, s.vollstaendig ? s.uebrigMonat : null, y)] } }; });

    vermoegenBlatt(wb, d, jahr);
    regelnBlatt(wb, d);
    ereignisseBlatt(wb, d);
    szenarioBlatt(wb, d);
    return wb;
  }

  // Einträge eines Protokolls als Blatt. Im Report (ein Jahr) mit Zuordnung, im Protokoll-Export mit Jahr und geplanten Kosten.
  function protokollBlatt(wb, d, art, jahre, exportiert) {
    const liste = jahre.flatMap(y => Kern.eintraegeJahr(d, art, y).map(e => ({ e, jahr: y }))).sort((a, b) => a.jahr - b.jahr || String(a.e.datum || '').localeCompare(String(b.e.datum || '')));
    if (!liste.length) return;
    const ws = wb.addWorksheet(PROT_NAME[art], { views: [{ state: 'frozen', ySplit: 1 }] });
    const k = (art === 'auto' ? ['Datum', 'Art', 'Liter', 'Kosten', 'pro Liter', 'Kommentar', 'Planposition']
      : art === 'gesundheit' ? ['Datum', 'Ausgaben', 'Kostenart', 'Unterart', 'Kommentar', 'Kosten', 'Planposition']
        : ['Datum', 'Status', 'Urlaub', 'Kostenart', 'Kommentar', 'Kosten', 'Planposition']).concat(exportiert ? ['Jahr'] : []);
    kopfzeile(ws, k);
    ws.columns = k.map((h, i) => ({ width: h === 'Jahr' ? 9 : [12, 18, 16, 14, 34, 12, 34][i] || 14 }));
    const pn = e => { const p = Kern.position(d, Kern.zielPosition(d, art, e)); return p ? p.name : '–'; };
    const dat = e => e.datum ? new Date(e.datum + 'T00:00:00Z') : e.datumText;
    liste.forEach(({ e, jahr }) => {
      let r;
      if (art === 'auto') { r = ws.addRow([dat(e), e.art, nz(e.liter), e.betrag, null, e.notiz, pn(e)]); const n = r.number; r.getCell(5).value = { formula: `IF(ISNUMBER(C${n}),D${n}/C${n},"")` }; r.getCell(4).numFmt = EUR2; r.getCell(5).numFmt = '0.000 "€"'; }
      else if (art === 'gesundheit') { r = ws.addRow([dat(e), e.ausgabe, e.kostenart, e.unterart || '', e.notiz, e.betrag, pn(e)]); r.getCell(6).numFmt = EUR2; }
      else { r = ws.addRow([dat(e), e.status, e.reise, e.kostenart, e.notiz, e.betrag, pn(e)]); r.getCell(6).numFmt = EUR2; }
      if (e.datum) r.getCell(1).numFmt = 'dd.mm.yyyy';
      if (exportiert) r.getCell(k.length).value = jahr;
    });
    const letzte = ws.rowCount, betragL = art === 'auto' ? 'D' : 'F';
    ws.autoFilter = { from: 'A1', to: spalte(k.length - 1) + letzte };
    ws.addRow([]);
    const s = ws.addRow(['Summe']); s.getCell(betragL).value = { formula: `SUBTOTAL(109,${betragL}2:${betragL}${letzte})` }; s.getCell(betragL).numFmt = EUR2; s.font = { bold: true };
    if (art === 'auto') { s.getCell('C').value = { formula: `SUBTOTAL(109,C2:C${letzte})` }; s.getCell('C').numFmt = '#,##0.0'; }
    if (exportiert) {
      if (liste.some(x => x.e.status === 'geplant')) { const g = ws.addRow(['davon geplant (alle Zeilen)']); g.getCell('F').value = { formula: `SUMIF(B2:B${letzte},"geplant",F2:F${letzte})` }; g.getCell('F').numFmt = EUR2; }
      return;
    }
    ws.addRow([]);
    kopfzeile(ws, ['Zuordnung', 'Summe', 'Anzahl', 'Planposition']);
    Kern.protokollSchluessel(d, art, jahre[0]).forEach(x => { const p = Kern.position(d, x.position); const r = ws.addRow([x.schluessel, x.summe, x.anzahl, (p ? p.name : '–') + (x.abweichend ? ' (' + x.abweichend + ' Einträge abweichend)' : '')]); r.getCell(2).numFmt = EUR2; });
  }

  // Protokoll-Export: Statistik der gewählten Jahre und je Protokoll ein Blatt mit allen Einträgen
  const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
  const NACH = { kategorie: 'Kategorie', reise: 'Reise', kostenart: 'Kostenart' };
  function protokolle(ExcelJS, d, jahre, heute) {
    const st = Kern.protokollStatistik(d, jahre, heute), js = st.jahre, mehrere = js.length > 1;
    const wb = new ExcelJS.Workbook(); wb.creator = 'Finanzplan-App'; wb.created = new Date();
    const ws = wb.addWorksheet('Statistik', { views: [{ state: 'frozen', xSplit: 1 }], pageSetup: { paperSize: 9, orientation: js.length > 3 ? 'landscape' : 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
    // Spalten: Name, je Jahr, bei mehreren Jahren Gesamt, danach Zusatzspalten
    const zusatz = 2 + js.length + (mehrere ? 1 : 0), breite = zusatz + 1;
    ws.columns = [{ width: 36 }].concat(Array.from({ length: breite - 1 }, () => ({ width: 14 })));
    const kopf = (name, extra) => kopfzeile(ws, [name].concat(js, mehrere ? ['Gesamt'] : [], extra || [])).eachCell((c, i) => { if (i > 1) c.alignment = { horizontal: 'right', vertical: 'middle', wrapText: true }; });
    const reihe = (name, z, extra, fmt) => { const r = ws.addRow([name].concat(js.map(y => nz(z.je[y])), mehrere ? [nz(z.summe)] : [], extra || [])); format(r, 2, zusatz - 1, fmt || EUR2 + ';"–"'); return r; };
    const summe = r => { r.font = { bold: true }; for (let c = 1; c <= breite; c++) r.getCell(c).fill = SUMME; return r; };
    const abschnitt = t => { ws.addRow([]); ws.addRow([t]).font = { bold: true, size: 13 }; };

    ws.addRow(['Protokolle ' + jahreText(js)]).font = { bold: true, size: 16 };
    ws.addRow(['Ausgaben positiv, Erstattungen negativ.' + (st.geplant.anzahl ? ' Geplante Kosten sind in den Summen nicht enthalten.' : '')]).font = { italic: true, color: { argb: 'FF666666' } };
    ws.addRow([]);
    kopf('Überblick', ['Einträge']);
    st.arten.forEach(a => reihe(PROT_NAME[a.art], a.gesamt, [a.gesamt.anzahl]));
    summe(reihe('Summe', st.gesamt, [st.gesamt.anzahl]));
    reihe('Summe pro Monat (Jahr ÷ 12)' + (mehrere && st.proMonat.nurVolle ? ', Gesamt nur aus abgelaufenen Jahren' : ''), st.proMonat).getCell(1).alignment = { wrapText: true, vertical: 'top' };
    if (st.erstattung.anzahl) reihe('darin Erstattungen', st.erstattung, [st.erstattung.anzahl]);
    if (st.geplant.anzahl) reihe('zusätzlich geplant', st.geplant, [st.geplant.anzahl]);

    st.arten.filter(a => a.gesamt.anzahl).forEach(a => {
      abschnitt(PROT_NAME[a.art]);
      if (a.art === 'auto') {
        const { je, gesamt } = st.auto, wert = f => ({ je: Object.fromEntries(js.map(y => [y, je[y][f]])), summe: gesamt[f] });
        kopf('Kennzahlen');
        [['Kilometer', 'km', '#,##0'], ['Kosten pro km', 'euroProKm', '0.000 "€"'], ['Tanken', 'tankEuro', EUR2], ['Liter getankt', 'liter', '#,##0.0'], ['Preis pro Liter', 'euroProLiter', '0.000 "€"'], ['Verbrauch l/100 km', 'verbrauch', '0.00']]
          .forEach(([n, f, fmt]) => reihe(n, wert(f), [], fmt));
        ws.addRow([]);
      }
      a.gruppen.forEach(g => {
        kopf('Nach ' + NACH[g.nach], ['Einträge', 'Anteil an Ausgaben']);
        g.zeilen.forEach(z => { reihe(z.name, z, [z.anzahl, z.anteil]).getCell(breite).numFmt = '0.0 %'; });
        summe(reihe('Summe', a.gesamt, [a.gesamt.anzahl]));
        ws.addRow([]);
      });
      kopf('Nach Monat', ['Einträge']);
      a.monate.forEach(z => reihe(MONATE[z.monat - 1], z, [z.anzahl]));
      if (a.ohneDatum.anzahl) reihe('Ohne genaues Datum', a.ohneDatum, [a.ohneDatum.anzahl]);
      summe(reihe('Summe', a.gesamt, [a.gesamt.anzahl]));
    });
    Kern.PROTOKOLLE.forEach(art => protokollBlatt(wb, d, art, js, true));
    return wb;
  }
  // „2026“, „2024–2026“ oder „2024, 2026“
  function jahreText(js) { return js.length > 1 && js[js.length - 1] - js[0] === js.length - 1 ? js[0] + '–' + js[js.length - 1] : js.join(', '); }

  // Vermögen zum 31.12. des Jahres (Plan vom Jahresanfang, Ist, Abweichung), Planjahre und Rentenpunkte
  function vermoegenBlatt(wb, d, jahr) {
    const V = d.vermoegen; if (!V || (!V.konten.length && !V.rentenpunkte.kaeufe.length)) return;
    const ws = wb.addWorksheet('Vermögen', { views: [{ state: 'frozen', ySplit: 2, xSplit: 1 }] });
    const j = d.jahre[jahr] || {}, istDa = !!j.vermoegen;
    const jahre = Kern.vermoegenJahre(d).filter(y => y >= jahr && V.konten.some(k => Kern.kontoStand(d, k, y) != null));
    ws.columns = [{ width: 28 }, { width: 14 }, { width: 14 }, { width: 14 }].concat(jahre.slice(1).map(() => ({ width: 13 })));
    ws.addRow([`Vermögen zum 31.12.${jahr}${istDa ? '' : ' (noch nicht abgeschlossen: Ist = Plan)'}`]).font = { bold: true, size: 13 };
    kopfzeile(ws, ['Konto', 'Plan', 'Ist', 'Abweichung'].concat(jahre.slice(1).map(y => 'Plan ' + y)));
    const von = ws.rowCount + 1;
    V.konten.forEach(k => {
      const plan = j.vermoegenPlan && Kern.istZahl(j.vermoegenPlan.werte[k.id]) ? j.vermoegenPlan.werte[k.id] : Kern.kontoPlan(d, k, jahr);
      const ist = istDa ? Kern.kontoIst(d, k, jahr) : plan;
      if (plan == null && ist == null && !jahre.slice(1).some(y => Kern.kontoPlan(d, k, y) != null)) return;
      const r = ws.addRow([k.name + (k.depotwert ? ' (Depot)' : ''), plan, ist]);
      r.getCell(4).value = { formula: `C${r.number}-B${r.number}` };
      jahre.slice(1).forEach((y, i) => { r.getCell(5 + i).value = Kern.kontoPlan(d, k, y); });
      format(r, 2, 4 + jahre.length, EUR);
    });
    const bis = ws.rowCount;
    const sr = ws.addRow(['Summe']); sr.font = { bold: true };
    for (let c = 2; c <= 3 + jahre.length; c++) { const L = spalte(c - 1); sr.getCell(c).value = { formula: `SUM(${L}${von}:${L}${bis})` }; sr.getCell(c).fill = SUMME; }
    sr.getCell(1).fill = SUMME; format(sr, 2, 4 + jahre.length, EUR);
    const kaeufe = V.rentenpunkte.kaeufe;
    if (kaeufe.length) {
      ws.addRow([]);
      const t = ws.addRow(['Rentenpunkte']); t.font = { bold: true, size: 13 };
      kopfzeile(ws, ['Kauf', 'Jahr', 'Betrag', 'Punkte', 'Steuererstattung', 'Status']);
      const rv = ws.rowCount + 1;
      kaeufe.forEach(x => { const r = ws.addRow([x.text || '', x.jahr, x.betrag, x.punkte, x.erstattung, x.ist ? 'Ist' : 'Plan']); format(r, 3, 3, EUR); r.getCell(4).numFmt = '0.0000'; format(r, 5, 5, EUR); if (x.jahr === jahr) r.font = { bold: true }; });
      const rb = ws.rowCount;
      const r = ws.addRow(['Summe', null, { formula: `SUM(C${rv}:C${rb})` }, { formula: `SUM(D${rv}:D${rb})` }, { formula: `SUM(E${rv}:E${rb})` }]); r.font = { bold: true }; format(r, 3, 3, EUR); r.getCell(4).numFmt = '0.0000'; format(r, 5, 5, EUR);
      const rs = Kern.rentenpunkteSumme(d);
      if (rs.renteMonat != null) { const x = ws.addRow(['Rente pro Monat aus Käufen (Rentenwert ' + String(V.rentenpunkte.rentenwert).replace('.', ',') + ' €)', null, { formula: `D${r.number}*${V.rentenpunkte.rentenwert}` }]); format(x, 3, 3, EUR2); }
    }
    const e = Kern.rentenpunktePrognose(d);
    if (e.auskunft != null || e.weitere) {
      ws.addRow([]);
      const t = ws.addRow(['Rentenpunkte-Prognose ' + (e.zieljahr ? 'Ende ' + e.zieljahr : 'bei Rentenbeginn')]); t.font = { bold: true, size: 13 };
      [['Rentenauskunft', e.auskunft], ['+ gekaufte Punkte', e.gekauft], ['+ weitere Beitragspunkte', e.weitere], ['Summe vor Abschlag', e.vorAbschlag], ['Abschlag', -(e.vorAbschlag - e.summe)], ['Rentenpunkte nach Abschlag', e.summe]]
        .forEach(([n, v], i) => { const r = ws.addRow([n, v]); r.getCell(2).numFmt = '0.0000'; if (i === 3 || i === 5) r.font = { bold: true }; });
      if (e.renteMonat != null) { const r = ws.addRow(['Bruttorente pro Monat (Rentenwert ' + (Kern.istZahl(V.rentenpunkte.rentenwertJahr) ? V.rentenpunkte.rentenwertJahr : 'heute') + ')', e.renteMonat]); format(r, 2, 2, EUR2); }
    }
  }

  // Regeln: Fortschreibung je Position, Kapitalentnahme, Konten und globale Sätze
  const PROZ2 = '0.00 %;[Red]-0.00 %';
  function regelnBlatt(wb, d) {
    const R = Kern.regelnBericht(d, 'monat');
    if (!R.positionen.length && !R.entnahmen.length && !R.konten.length) return;
    const ws = wb.addWorksheet('Regeln', { pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
    ws.columns = [{ width: 34 }, { width: 34 }, { width: 10 }, { width: 11 }, { width: 64 }, { width: 18 }];
    const links = (r, ...sp) => { sp.forEach(c => { r.getCell(c).alignment = { horizontal: 'left' }; }); return r; };
    const titel = t => { if (ws.rowCount) ws.addRow([]); ws.addRow([t]).font = { bold: true, size: 13 }; };
    titel('Fortschreibungsregeln je Position (Beträge pro Monat)');
    kopfzeile(ws, ['Gruppe', 'Position', 'ab', 'bis', 'Regel', 'Ausführung']);
    if (R.positionen.length) R.positionen.forEach(x => links(ws.addRow([x.gruppe, x.position, x.ab, x.bis != null ? x.bis : 'Planende', (x.formel ? 'ƒ ' : '') + x.regel, x.ausfuehrung]), 3, 4).getCell(5).alignment = { wrapText: true, vertical: 'top' });
    else ws.addRow(['Keine']);
    if (R.entnahmen.length) {
      titel('Kapitalentnahme: Quellkonto');
      kopfzeile(ws, ['Position', 'Konto', 'ab Jahr']);
      R.entnahmen.forEach(x => links(ws.addRow([x.position, x.konto || 'keine Entnahme', x.ab != null ? x.ab : 'Beginn']), 3));
    }
    if (R.konten.length) {
      titel('Vermögen je Konto');
      kopfzeile(ws, ['Konto', 'Rechnung', 'eigener Satz', 'Faktor', 'Satz ab Jahr', 'Abzug vom Zins']);
      R.konten.forEach(x => {
        const r = ws.addRow([x.konto, x.art, nz(x.eigenerSatz), nz(x.faktor), x.stufen.map(s => s.ab + ': ' + String(Kern.r2(s.satz * 100)).replace('.', ',') + ' %').join(' · '), nz(x.abzug)]);
        r.getCell(3).numFmt = PROZ2; r.getCell(4).numFmt = '0.00'; r.getCell(6).numFmt = PROZ2;
      });
      const G = R.global, st = l => l.map(s => s.ab + ': ' + String(Kern.r2(s.satz * 100)).replace('.', ',') + ' %').join(' · ');
      titel('Globale Sätze');
      kopfzeile(ws, ['Einstellung', 'Wert', '', '', 'ab Jahr']);
      [['Rendite', G.rendite, st(G.renditeStufen)], ['Zinssatz vor Steuer', G.zinssatz, st(G.zinssatzStufen)], ['Steuer auf Zinsen', G.steuer, '']].forEach(([n, v, t], i) => { const r = ws.addRow([n, nz(v), null, null, t]); r.getCell(2).numFmt = i === 2 ? '0.000 %' : PROZ2; links(r, 2); });
      ws.addRow(['Überschuss auf Konto', G.ueberschussKonto || 'kein Konto']);
      const g = ws.addRow(['Giro-Reserve pro Monat', nz(G.giroReserve)]); g.getCell(2).numFmt = EUR; links(g, 2);
    }
  }

  // Ereignisse der Vermögensrechnung
  const MONAT_KURZ = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
  function ereignisseBlatt(wb, d) {
    const l = Kern.ereignisseBericht(d); if (!l.length) return;
    const ws = wb.addWorksheet('Ereignisse', { views: [{ state: 'frozen', ySplit: 1 }], pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '1:1' } });
    ws.columns = [{ width: 8 }, { width: 12 }, { width: 50 }, { width: 30 }, { width: 30 }, { width: 14 }, { width: 14 }, { width: 10 }];
    kopfzeile(ws, ['Jahr', 'Monat', 'Ereignis', 'Von Konto', 'Nach Konto', 'Betrag', 'Ganzer Stand', 'Status']);
    l.forEach(e => {
      const r = ws.addRow([e.jahr, e.monat ? MONAT_KURZ[e.monat - 1] : 'Jahresende', e.text, e.von || 'extern', e.nach || 'extern', nz(e.betrag), e.ganz ? 'Ende ' + e.standJahr : '', e.erledigt ? 'erledigt' : 'offen']);
      r.getCell(6).numFmt = EUR; if (e.erledigt) r.font = { color: { argb: 'FF888888' } };
    });
    ws.autoFilter = { from: 'A1', to: 'H' + ws.rowCount };
  }

  // Alternativszenario: Werte pro Monat je Position und Jahr, die Herkunft an der Farbe erkennbar
  const SZ_EIGEN = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFCCE3FD' } };
  const SZ_FORMEL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE4DEFF' } };
  const AMPEL_FARBE = { rot: 'FFF9BEBE', gelb: 'FFF9DCA4', gruen: 'FFCAECC8' };
  function szenarioBlatt(wb, d) {
    const S = Kern.szenarioBericht(d); if (!S || !S.jahre.length) return;
    const n = S.jahre.length;
    const ws = wb.addWorksheet('Szenario', { views: [{ state: 'frozen', ySplit: 6, xSplit: 1 }], pageSetup: { paperSize: 9, orientation: 'landscape', printTitlesRow: '6:6', printTitlesColumn: 'A:A' } });
    ws.columns = [{ width: 34 }].concat(S.jahre.map(() => ({ width: 12 })));
    ws.addRow(['Szenario „' + S.name + '“ (Werte pro Monat, offene Jahre)']).font = { bold: true, size: 14 };
    const leg = (text, fill, font) => { const r = ws.addRow([text]); if (fill) r.getCell(1).fill = fill; if (font) r.getCell(1).font = font; };
    leg('eigener Szenario-Wert (von Hand eingetragen oder fortgeschrieben)', SZ_EIGEN, { bold: true, color: { argb: 'FF1D5FB0' } });
    leg('von einer Formel mit Szenario-Werten berechnet (ƒ)', SZ_FORMEL, { italic: true });
    leg('grau: kein Szenario-Wert, folgt dem Plan', null, { color: GRAU });
    ws.addRow([]);
    kopfzeile(ws, ['Position'].concat(S.jahre.map(String)));
    S.gruppen.forEach(g => {
      if (!g.positionen.length) return;
      const gr = ws.addRow([g.name]); gr.font = { bold: true }; for (let c = 1; c <= n + 1; c++) gr.getCell(c).fill = GRUPPE;
      g.positionen.forEach(p => {
        const r = ws.addRow([p.position].concat(p.werte.map(w => nz(w.wert))));
        p.werte.forEach((w, i) => {
          const c = r.getCell(i + 2); c.numFmt = EUR;
          if (w.art === 'eigen') { c.fill = SZ_EIGEN; c.font = { bold: true, color: { argb: 'FF1D5FB0' } }; c.note = 'Plan: ' + (w.plan == null ? '–' : Kern.r2(w.plan) + ' €'); }
          else if (w.art === 'formel') { c.fill = SZ_FORMEL; c.font = { italic: true }; c.note = 'ƒ berechnet. Plan: ' + (w.plan == null ? '–' : Kern.r2(w.plan) + ' €'); }
          else c.font = { color: GRAU };
        });
      });
    });
    ws.addRow([]);
    const u = ws.addRow(['Überschuss pro Monat im Szenario'].concat(S.summen.map(x => x.uebrigMonat))); u.font = { bold: true };
    S.summen.forEach((x, i) => { const c = u.getCell(i + 2); c.numFmt = EUR; if (AMPEL_FARBE[x.ampel]) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: AMPEL_FARBE[x.ampel] } }; });
    const pl = ws.addRow(['Überschuss pro Monat im Plan'].concat(S.summen.map(x => x.planUebrigMonat))); format(pl, 2, n + 1, EUR); pl.font = { color: GRAU };
    const df = ws.addRow(['Differenz'].concat(S.summen.map(x => Kern.r2(x.uebrigMonat - x.planUebrigMonat)))); format(df, 2, n + 1, EUR);
  }

  async function puffer(ExcelJS, d, jahr) { return erzeugen(ExcelJS, d, jahr).xlsx.writeBuffer(); }
  return { erzeugen, puffer, protokolle, jahreText };
});
