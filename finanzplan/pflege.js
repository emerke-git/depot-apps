// Pflege-Excel: Plan und Protokolle als Excel exportieren, in Excel ändern und wieder einlesen.
// Das Excel wird nicht gespeichert, es ändert nur die Daten-Datei. Vor dem Übernehmen zeigt die App alle Abweichungen.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./kern.js'));
  else root.Pflege = factory(root.Kern);
})(typeof self !== 'undefined' ? self : this, function (Kern) {
  'use strict';

  const KENNUNG = 'Finanzplan-Pflege';
  const KOPF = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF257DE0' } };
  const GRAU = { argb: 'FF999999' };
  const SPALTEN = {
    auto: [['ID', 'id'], ['Datum', 'datum'], ['Art', 'art'], ['Liter', 'liter'], ['Kosten', 'betrag'], ['Kommentar', 'notiz'], ['Abweichende Position', 'position']],
    gesundheit: [['ID', 'id'], ['Datum', 'datum'], ['Ausgaben', 'ausgabe'], ['Kostenart', 'kostenart'], ['Unterart', 'unterart'], ['Kommentar', 'notiz'], ['Kosten', 'betrag'], ['Abweichende Position', 'position']],
    urlaub: [['ID', 'id'], ['Datum', 'datum'], ['Status', 'status'], ['Urlaub', 'reise'], ['Kostenart', 'kostenart'], ['Kommentar', 'notiz'], ['Kosten', 'betrag'], ['Abweichende Position', 'position']]
  };
  const BLATT = { auto: 'Auto', gesundheit: 'Gesundheit', urlaub: 'Urlaub' };

  function kopf(ws, werte) {
    const r = ws.addRow(werte);
    r.eachCell(c => { c.fill = KOPF; c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; });
    return r;
  }

  function exportieren(ExcelJS, d) {
    const wb = new ExcelJS.Workbook(); wb.creator = 'Finanzplan-App';
    const info = wb.addWorksheet('Info');
    info.columns = [{ width: 110 }];
    [KENNUNG, 'Exportiert am ' + new Date().toISOString().slice(0, 10),
      '',
      'Plan: eine Zeile je Position. Werte in der Einheit der Spalte „Einheit“ (Monat oder Jahr). Leere Zelle = kein Wert.',
      'Neue Position: Zeile ohne ID einfügen, Gruppe genau wie eine bestehende schreiben. Positionen löschst du in der App, nicht hier.',
      'Protokolle: Zeilen ändern, neue Zeilen ohne ID anhängen, Zeilen löschen. Datum als Datum oder TT.MM.JJJJ.',
      'Die Spalte ID nicht ändern. Beim Einlesen zeigt die App alle Abweichungen, bevor sie etwas übernimmt.']
      .forEach((t, i) => { const r = info.addRow([t]); if (i === 0) r.font = { bold: true, size: 14 }; });

    const jahre = Kern.jahresListe(d);
    const plan = wb.addWorksheet('Plan', { views: [{ state: 'frozen', ySplit: 1 }] });   // nur Kopfzeile: breite fixierte Spalten blockieren das Scrollen in Excel am iPhone
    plan.columns = [{ width: 5 }, { width: 16 }, { width: 34 }, { width: 8 }, { width: 28 }].concat(jahre.map(() => ({ width: 11 })));
    kopf(plan, ['ID', 'Gruppe', 'Position', 'Einheit', 'Notiz'].concat(jahre));
    d.gruppen.forEach(g => Kern.positionenVon(d, g.id).forEach(p => {
      const monat = g.basis !== 'jahr';
      const r = plan.addRow([p.id, g.name, p.name, monat ? 'Monat' : 'Jahr', p.notiz || ''].concat(jahre.map(y => { const v = Kern.wert(p, y); return v == null ? null : monat ? v / 12 : Kern.r2(v); })));
      r.getCell(1).font = { color: GRAU, size: 9 };
      for (let c = 6; c < 6 + jahre.length; c++) r.getCell(c).numFmt = '#,##0.00';
    }));

    // Vermögen: Planstand je Konto zum 31.12.
    const vj = Kern.vermoegenJahre(d);
    const vm = wb.addWorksheet('Vermögen', { views: [{ state: 'frozen', ySplit: 1 }] });
    vm.columns = [{ width: 5 }, { width: 28 }, { width: 10 }, { width: 10 }, { width: 28 }].concat(vj.map(() => ({ width: 12 })));
    kopf(vm, ['ID', 'Konto', 'Depotwert', 'Rendite %', 'Notiz'].concat(vj));
    d.vermoegen.konten.forEach(k => {
      const r = vm.addRow([k.id, k.name, k.depotwert ? 'ja' : 'nein', Kern.istZahl(k.rendite) ? Math.round(k.rendite * 1e8) / 1e6 : null, k.notiz || ''].concat(vj.map(y => Kern.wert(k, y))));
      r.getCell(1).font = { color: GRAU, size: 9 };
      for (let c = 6; c < 6 + vj.length; c++) r.getCell(c).numFmt = '#,##0.00';
    });
    const rp = wb.addWorksheet('Rentenpunkte', { views: [{ state: 'frozen', ySplit: 1 }] });
    rp.columns = [{ width: 8 }, { width: 8 }, { width: 30 }, { width: 12 }, { width: 10 }, { width: 14 }, { width: 34 }];
    kopf(rp, ['ID', 'Jahr', 'Datum / Text', 'Betrag', 'Punkte', 'Steuererstattung', 'Notiz']);
    d.vermoegen.rentenpunkte.kaeufe.forEach(x => { const r = rp.addRow([x.id, x.jahr, x.text || '', x.betrag, x.punkte, x.erstattung, x.notiz || '']); r.getCell(1).font = { color: GRAU, size: 9 }; r.getCell(5).numFmt = '0.0000'; });

    Kern.PROTOKOLLE.forEach(art => {
      const ws = wb.addWorksheet(BLATT[art], { views: [{ state: 'frozen', ySplit: 1 }] });
      const sp = SPALTEN[art];
      ws.columns = sp.map(([h]) => ({ width: { ID: 8, Datum: 12, Kommentar: 34, 'Abweichende Position': 34, Ausgaben: 26 }[h] || 16 }));
      kopf(ws, sp.map(x => x[0]));
      (d.protokolle[art] || []).slice().sort((a, b) => String(a.datum || '').localeCompare(String(b.datum || ''))).forEach(e => {
        const r = ws.addRow(sp.map(([, f]) => {
          if (f === 'datum') return e.datum ? new Date(e.datum + 'T00:00:00Z') : (e.datumText || null);
          if (f === 'position') { const p = e.position && Kern.position(d, e.position); return p ? p.name : null; }
          return e[f] == null ? null : e[f];
        }));
        r.getCell(1).font = { color: GRAU, size: 9 };
        const di = sp.findIndex(x => x[1] === 'datum') + 1; if (e.datum) r.getCell(di).numFmt = 'dd.mm.yyyy';
        const bi = sp.findIndex(x => x[1] === 'betrag') + 1; r.getCell(bi).numFmt = '#,##0.00';
      });
    });
    return wb;
  }

  // ---------- Einlesen ----------
  function zeilen(ws, XLSX) { return ws ? XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null }) : []; }
  function datumVon(v, XLSX) {
    if (v instanceof Date) return new Date(v.getTime() - v.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
    if (typeof v === 'number') { const p = XLSX.SSF.parse_date_code(v); return p ? [p.y, String(p.m).padStart(2, '0'), String(p.d).padStart(2, '0')].join('-') : null; }
    const s = Kern.norm(v), m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
    if (m) return m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
  }
  function zahl(v) { if (v == null || v === '') return null; if (typeof v === 'number') return v; const s = String(v).trim().replace(/\s|€/g, ''); const n = Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s); return isFinite(n) ? n : NaN; }

  // Ergebnis: { daten (geänderte Kopie), aenderungen: [Text], fehler: [Text] }
  function einlesen(wb, XLSX, alt) {
    const fehler = [], aenderungen = [];
    const info = zeilen(wb.Sheets['Info'], XLSX);
    if (!info.length || Kern.norm(info[0][0]) !== KENNUNG) return { fehler: ['Das ist kein Pflege-Excel der Finanzplan-App (Tab „Info“ fehlt).'], aenderungen, daten: null };
    const d = JSON.parse(JSON.stringify(alt));
    const eur = v => v == null ? 'leer' : Kern.r2(v).toLocaleString('de-DE') + ' €';

    // Plan
    const pz = zeilen(wb.Sheets['Plan'], XLSX);
    if (pz.length) {
      const k = pz[0].map(x => x == null ? '' : x);
      const jahrSp = []; k.forEach((h, i) => { const y = typeof h === 'number' ? h : parseInt(h, 10); if (y >= 2000 && y <= 2100 && String(h).trim() === String(y)) jahrSp.push({ i, y }); });
      const gesehen = new Set();
      pz.slice(1).forEach((r, n) => {
        const id = Kern.norm(r[0]), gName = Kern.norm(r[1]), name = Kern.norm(r[2]), monat = !/^jahr/i.test(Kern.norm(r[3]));
        if (!id && !name) return;
        const g = d.gruppen.find(x => x.name === gName);
        let p = id ? Kern.position(d, id) : null;
        if (id && !p) { fehler.push(`Plan, Zeile ${n + 2}: unbekannte ID ${id} (übersprungen).`); return; }
        if (!p) {
          if (!g) { fehler.push(`Plan, Zeile ${n + 2}: Gruppe „${gName}“ gibt es nicht (übersprungen).`); return; }
          p = Kern.positionAnlegen(d, g.id, name); aenderungen.push(`Neue Position: ${g.name} · ${name}`);
        } else {
          if (name && name !== p.name) { aenderungen.push(`Umbenannt: ${p.name} → ${name}`); p.name = name; }
          if (g && g.id !== p.gruppe) { aenderungen.push(`${p.name}: Gruppe → ${g.name}`); p.gruppe = g.id; }
        }
        gesehen.add(p.id);
        const notiz = Kern.norm(r[4]); if (notiz !== Kern.norm(p.notiz)) { p.notiz = notiz; aenderungen.push(`${p.name}: Notiz geändert`); }
        jahrSp.forEach(({ i, y }) => {
          const v = zahl(r[i]);
          if (Number.isNaN(v)) { fehler.push(`Plan, ${p.name}, ${y}: „${r[i]}“ ist keine Zahl (übersprungen).`); return; }
          const neu = v == null ? null : Kern.r2(monat ? v * 12 : v), bisher = Kern.wert(p, y);
          if (neu == null && bisher == null) return;
          if (neu != null && bisher != null && Math.abs(neu - bisher) < 0.05) return;   // Rundung durch Monatswerte
          if (neu == null) delete p.werte[y]; else p.werte[y] = neu;
          aenderungen.push(`${p.name}, ${y}: ${eur(bisher)} → ${eur(neu)} pro Jahr`);
        });
      });
      d.positionen.filter(p => !gesehen.has(p.id) && alt.positionen.some(x => x.id === p.id)).forEach(p => fehler.push(`Plan: „${p.name}“ fehlt im Excel und bleibt unverändert (löschen nur in der App).`));
    }

    // Vermögen
    const vz = zeilen(wb.Sheets['Vermögen'], XLSX);
    if (vz.length) {
      const k0 = vz[0].map(x => x == null ? '' : x), jsp = [];
      k0.forEach((h, i) => { const y = typeof h === 'number' ? h : parseInt(h, 10); if (y >= 2000 && y <= 2100 && String(h).trim() === String(y)) jsp.push({ i, y }); });
      vz.slice(1).forEach((r, n) => {
        const id = Kern.norm(r[0]), name = Kern.norm(r[1]); if (!id && !name) return;
        let k = id ? Kern.konto(d, id) : null;
        if (id && !k) { fehler.push(`Vermögen, Zeile ${n + 2}: unbekannte ID ${id} (übersprungen).`); return; }
        if (!k) { k = Kern.kontoAnlegen(d, name); aenderungen.push(`Neues Konto: ${k.name}`); }
        else if (name && name !== k.name) { aenderungen.push(`Konto umbenannt: ${k.name} → ${name}`); k.name = name; }
        const dw = /^(ja|x|1|true)$/i.test(Kern.norm(r[2])); if (dw !== !!k.depotwert) { k.depotwert = dw; aenderungen.push(`${k.name}: Depotwert ${dw ? 'ja' : 'nein'}`); }
        const re = zahl(r[3]); if (Number.isNaN(re)) fehler.push(`Vermögen, ${k.name}: Rendite „${r[3]}“ ist keine Zahl.`);
        else { const neu = re == null ? null : re / 100, alt2 = Kern.istZahl(k.rendite) ? k.rendite : null; if ((neu == null) !== (alt2 == null) || (neu != null && Math.abs(neu - alt2) > 1e-6)) { if (neu == null) delete k.rendite; else k.rendite = neu; aenderungen.push(`${k.name}: eigene Rendite ${neu == null ? 'entfernt' : Kern.r2(re) + ' %'}`); } }
        const notiz = Kern.norm(r[4]); if (notiz !== Kern.norm(k.notiz)) { k.notiz = notiz; aenderungen.push(`${k.name}: Notiz geändert`); }
        jsp.forEach(({ i, y }) => {
          const v = zahl(r[i]); if (Number.isNaN(v)) { fehler.push(`Vermögen, ${k.name}, ${y}: „${r[i]}“ ist keine Zahl (übersprungen).`); return; }
          const neu = v == null ? null : Kern.r2(v), bisher = Kern.wert(k, y);
          if (neu == null && bisher == null) return; if (neu != null && bisher != null && Math.abs(neu - bisher) < 0.005) return;
          if (neu == null) delete k.werte[y]; else k.werte[y] = neu;
          aenderungen.push(`${k.name}, Ende ${y}: ${eur(bisher)} → ${eur(neu)}`);
        });
      });
    }
    const rz = zeilen(wb.Sheets['Rentenpunkte'], XLSX);
    if (rz.length) {
      const alteIds = new Set(alt.vermoegen.rentenpunkte.kaeufe.map(x => x.id)), bleiben = new Set(); let neu = 0, geaendert = 0;
      rz.slice(1).forEach((r, n) => {
        if (!r.some(x => x != null && x !== '')) return;
        const id = Kern.norm(r[0]), vorher = id ? d.vermoegen.rentenpunkte.kaeufe.find(x => x.id === id) : null;
        const x = { id: vorher ? vorher.id : undefined, jahr: zahl(r[1]), text: r[2], betrag: zahl(r[3]), punkte: zahl(r[4]), erstattung: zahl(r[5]), notiz: r[6] };
        if ([x.jahr, x.betrag, x.punkte, x.erstattung].some(Number.isNaN)) { fehler.push(`Rentenpunkte, Zeile ${n + 2}: keine Zahl (übersprungen).`); if (vorher) bleiben.add(vorher.id); return; }
        try {
          const vorherKopie = vorher && Object.assign({}, vorher);
          const g = Kern.kaufSpeichern(d, x); bleiben.add(g.id);
          if (!vorherKopie) neu++; else if (['jahr', 'text', 'betrag', 'punkte', 'erstattung', 'notiz'].some(f => Kern.norm(vorherKopie[f]) !== Kern.norm(g[f]))) geaendert++;
        } catch (err) { fehler.push(`Rentenpunkte, Zeile ${n + 2}: ${err.message} (übersprungen).`); if (vorher) bleiben.add(vorher.id); }
      });
      const weg = d.vermoegen.rentenpunkte.kaeufe.filter(x => alteIds.has(x.id) && !bleiben.has(x.id));
      d.vermoegen.rentenpunkte.kaeufe = d.vermoegen.rentenpunkte.kaeufe.filter(x => !weg.includes(x));
      if (neu || geaendert || weg.length) aenderungen.push(`Rentenpunkte: ${neu} neu, ${geaendert} geändert, ${weg.length} gelöscht`);
    }

    // Protokolle
    Kern.PROTOKOLLE.forEach(art => {
      const ws = wb.Sheets[BLATT[art]]; if (!ws) return;
      const z = zeilen(ws, XLSX); if (!z.length) return;
      const sp = SPALTEN[art], idx = {}; z[0].forEach((h, i) => { const s = sp.find(x => x[0] === Kern.norm(h)); if (s) idx[s[1]] = i; });
      const neuListe = [], alteIds = new Set((alt.protokolle[art] || []).map(e => e.id)); let neu = 0, geaendert = 0;
      z.slice(1).forEach((r, n) => {
        if (!r.some(x => x != null && x !== '')) return;
        const get = f => idx[f] == null ? null : r[idx[f]];
        const vorher = (d.protokolle[art] || []).find(e => e.id === Kern.norm(get('id')));
        const e = { id: vorher ? vorher.id : undefined, datum: datumVon(get('datum'), XLSX), betrag: zahl(get('betrag')), notiz: get('notiz'), art: get('art'), liter: zahl(get('liter')), ausgabe: get('ausgabe'), kostenart: get('kostenart'), unterart: get('unterart'), reise: get('reise'), status: get('status') };
        if (vorher && !e.datum && vorher.datumText) e.datum = vorher.datum;   // freie Datumsangabe aus dem Import
        try {
          const tmp = { protokolle: { auto: [], gesundheit: [], urlaub: [] } };
          const x = Kern.eintragSpeichern(tmp, art, e);
          if (vorher) { if (vorher.zeile != null) x.zeile = vorher.zeile; if (vorher.datumText && x.datum === vorher.datum) x.datumText = vorher.datumText; if (vorher.jahr != null && x.datum === vorher.datum) x.jahr = vorher.jahr; }
          const pName = Kern.norm(get('position'));
          if (pName) { const p = d.positionen.find(y => y.name === pName); if (p) x.position = p.id; else fehler.push(`${BLATT[art]}, Zeile ${n + 2}: Position „${pName}“ unbekannt, Zuordnung wie Kategorie.`); }
          if (!vorher) neu++;
          else { const felder = ['datum', 'betrag', 'notiz', 'art', 'liter', 'ausgabe', 'kostenart', 'unterart', 'reise', 'status', 'position']; if (felder.some(f => Kern.norm(vorher[f]) !== Kern.norm(x[f]))) geaendert++; }
          neuListe.push(x);
        } catch (err) { fehler.push(`${BLATT[art]}, Zeile ${n + 2}: ${err.message} (übersprungen, Eintrag bleibt wie bisher).`); if (vorher) neuListe.push(vorher); }
      });
      const bleiben = new Set(neuListe.map(e => e.id));
      const geloescht = [...alteIds].filter(id => !bleiben.has(id)).length;
      if (neu || geaendert || geloescht) aenderungen.push(`${BLATT[art]}: ${neu} neu, ${geaendert} geändert, ${geloescht} gelöscht`);
      d.protokolle[art] = neuListe;
    });
    return { daten: d, aenderungen, fehler };
  }

  return { KENNUNG, exportieren, einlesen };
});
