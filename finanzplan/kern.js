// Rechenkern der Finanzplan-App: Datenmodell, Summen, Jahresabschluss, Jahresplanung.
// Enthält keine persönlichen Daten. Alle Beträge kommen aus der Daten-Datei.
// Konvention: Jeder Wert ist ein Jahresbetrag in Euro, positiv in Richtung seiner Gruppe
// (Einnahme-Gruppe: Zufluss, Ausgabe-Gruppe: Kosten; ein negativer Kostenwert ist eine Erstattung).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Kern = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const VERSION = 1;
  const PROTOKOLLE = ['auto', 'gesundheit', 'urlaub'];

  function leer() {
    return {
      app: 'finanzplan', version: VERSION, gespeichert: null,
      einstellungen: { jahre: { von: null, bis: null }, inflation: {}, inflationStandard: 0.02, ampelGelb: 250, schwelleProzent: 0.1, schwelleBetrag: 300, giroReserve: 350 },
      gruppen: [], positionen: [], jahre: {},
      protokolle: { auto: [], gesundheit: [], urlaub: [], km: {} },
      zuordnung: { auto: {}, gesundheit: {}, urlaub: {} },
      vermoegen: { konten: [], rendite: 0.06, zinssatz: 0, steuer: 0.26375, ueberschussKonto: null, ereignisse: [], rechnung: null, rentenpunkte: { vonKonto: null, erstattungKonto: null, kaeufe: [], rentenwert: null, prognose: { zieljahr: null, auskunft: null, weitere: [], abschlagMonate: 0, abschlagProzent: 0.003 } } },
      importe: []
    };
  }

  // Fehlende Felder ergänzen (ältere oder handbearbeitete Dateien)
  function normalisieren(d) {
    const n = leer();
    if (!d || d.app !== 'finanzplan') throw new Error('Keine Daten-Datei der Finanzplan-App.');
    const o = Object.assign(n, d);
    o.einstellungen = Object.assign(leer().einstellungen, d.einstellungen || {});
    o.einstellungen.jahre = Object.assign({ von: null, bis: null }, o.einstellungen.jahre || {});
    o.protokolle = Object.assign(leer().protokolle, d.protokolle || {});
    o.zuordnung = Object.assign(leer().zuordnung, d.zuordnung || {});
    o.positionen.forEach(p => { p.werte = p.werte || {}; p.textwerte = p.textwerte || {}; });
    const v = d.vermoegen || {};
    // Ältere Dateien: einheitliches „Netto nach Steuer“ der Zinskonten wird zur globalen Steuer
    if (v.steuer === undefined && v.konten) {
      const zk = v.konten.filter(k => k.regel && k.regel.art === 'zins'), n = [...new Set(zk.map(k => k.regel.netto))];
      if (zk.length && n.length === 1 && istZahl(n[0])) { v.steuer = r2((1 - n[0]) * 1e4) / 1e4; zk.forEach(k => delete k.regel.netto); }
    }
    o.vermoegen = Object.assign(leer().vermoegen, v);
    o.vermoegen.rentenpunkte = Object.assign(leer().vermoegen.rentenpunkte, v.rentenpunkte || {});
    o.vermoegen.rentenpunkte.prognose = Object.assign(leer().vermoegen.rentenpunkte.prognose, (v.rentenpunkte || {}).prognose || {});
    o.vermoegen.konten.forEach(k => { k.werte = k.werte || {}; k.textwerte = k.textwerte || {}; k.regel = k.regel || { art: 'plan' }; k.sparrate = k.sparrate || {}; });
    o.vermoegen.ereignisse = o.vermoegen.ereignisse || [];
    alternativUmstellen(o);
    jahreBereich(o);
    return o;
  }

  const r2 = v => Math.round(v * 100) / 100;
  const istZahl = v => typeof v === 'number' && isFinite(v);
  let zaehler = 0;
  function neueId(praefix) { zaehler = (zaehler + 1) % 1e6; return praefix + '-' + Date.now().toString(36) + zaehler.toString(36) + Math.random().toString(36).slice(2, 5); }

  function jahreBereich(d) {
    const j = d.einstellungen.jahre;
    if (j.von && j.bis) return j;
    const alle = [];
    d.positionen.forEach(p => Object.keys(p.werte).forEach(k => { if (istZahl(p.werte[k])) alle.push(+k); }));
    if (alle.length) { j.von = j.von || Math.min(...alle); j.bis = j.bis || Math.max(...alle); }
    return j;
  }
  function jahresListe(d) { const j = jahreBereich(d); const l = []; if (!j.von) return l; for (let y = j.von; y <= j.bis; y++) l.push(y); return l; }

  const gruppe = (d, id) => d.gruppen.find(g => g.id === id);
  const position = (d, id) => d.positionen.find(p => p.id === id);
  const positionenVon = (d, gid) => d.positionen.filter(p => p.gruppe === gid);
  // Position innerhalb ihrer Gruppe um eine Stelle nach oben (-1) oder unten (+1) schieben
  function positionVerschieben(d, id, richtung) {
    const p = position(d, id); if (!p) return false;
    const l = positionenVon(d, p.gruppe), i = l.indexOf(p), z = l[i + richtung]; if (!z) return false;
    const a = d.positionen.indexOf(p), b = d.positionen.indexOf(z); d.positionen[a] = z; d.positionen[b] = p; return true;
  }
  function wert(p, jahr) { const v = p.werte[jahr]; return istZahl(v) ? v : null; }

  // Werte einer Position für ein Jahr je Quelle: plan (aktuell), planStand (eingefroren am 1.1.), ist
  function wertAus(d, p, jahr, quelle) {
    if (quelle === 'ist') { const j = d.jahre[jahr]; const v = j && j.ist && j.ist.werte[p.id]; return istZahl(v) ? v : null; }
    if (quelle === 'planStand') { const j = d.jahre[jahr]; const v = j && j.planStand && j.planStand.werte[p.id]; return istZahl(v) ? v : (j && j.planStand ? null : wert(p, jahr)); }
    return wert(p, jahr);
  }

  // ---------- Kapitalentnahme: Quellkonto je Jahr ----------
  // p.quelle gilt ab dem ersten Jahr; p.quelleAb = { jahr: kontoId } wechselt das Konto ab diesem Jahr ('' = ab da keine Entnahme)
  function quelleFuer(p, jahr) {
    let q = p.quelle || null, ab = -Infinity;
    Object.keys(p.quelleAb || {}).forEach(y => { if (+y <= jahr && +y > ab) { ab = +y; q = p.quelleAb[y] || null; } });
    return q;
  }

  // ---------- Alternativszenario ----------
  // Optionales Feld d.alternativ = { name, aktiv, rente } und je Position p.alt = { jahr: Jahreswert }.
  // Jahre ohne p.alt-Wert folgen dem Plan. Abgeschlossene Jahre bleiben beim Ist.
  function alternativ(d) { const a = d.alternativ; return a && typeof a === 'object' ? a : { aktiv: false }; }
  function alternativName(d) { return norm(alternativ(d).name) || 'Alternativszenario'; }
  function alternativRentenpunkte(d) { const ar = alternativ(d).rente || {}; return istZahl(ar.zieljahr) || istZahl(ar.abschlagMonate) || (d.vermoegen.rentenpunkte.prognose.weitere || []).some(x => x.alternativ && x.punkte); }
  function hatAlternativ(p) { return !!p.alt && Object.keys(p.alt).some(y => istZahl(p.alt[y])); }
  function alternativVorhanden(d) { return d.positionen.some(hatAlternativ); }
  function alternativAktiv(d) { return !!alternativ(d).aktiv && alternativVorhanden(d); }
  function alternativWert(d, p, jahr) { return p.alt && istZahl(p.alt[jahr]) ? p.alt[jahr] : wert(p, jahr); }
  // Hat die Position im Jahr einen eigenen Szenario-Wert (sonst gilt der Plan)?
  function alternativEigen(p, jahr) { return !!(p.alt && istZahl(p.alt[jahr])); }
  // Herkunft der Szenario-Werte einer Position als zusammenhängende Bereiche:
  // 'eigen' = von Hand eingetragen oder fortgeschrieben, 'formel' = von einer Formel mit Szenario-Werten der Quellen berechnet
  // Szenario-Wert einer Position in einem Jahr für Abschluss und Plan-Ist: im abgeschlossenen Jahr aus der
  // Momentaufnahme beim Abschluss (jahre[y].szenario), sonst der eigene oder berechnete Szenario-Wert. null = keiner
  function szenarioJahrWert(d, p, jahr) {
    const s = d.jahre[jahr] && d.jahre[jahr].szenario;
    if (jahrGesperrt(d, jahr)) return s && istZahl(s.werte[p.id]) ? s.werte[p.id] : null;
    return !jahrGesperrt(d, jahr) && alternativEigen(p, jahr) ? p.alt[jahr] : null;
  }
  // Überschuss pro Monat eines Jahres im Szenario gegenüber dem Plan-Stand (Basis 1.1.). null = keine Szenario-Werte
  function szenarioJahrUeberschuss(d, jahr) {
    let mit = false, ein = 0, aus = 0;
    d.gruppen.forEach(g => positionenVon(d, g.id).forEach(p => {
      const s = szenarioJahrWert(d, p, jahr), v = s != null ? s : wertAus(d, p, jahr, 'planStand');
      if (s != null) mit = true;
      if (istZahl(v)) { if (g.richtung === 'ein') ein += v; else aus += v; }
    }));
    if (!mit) return null;
    const s = jahrGesperrt(d, jahr) && d.jahre[jahr].szenario;
    return { name: s && s.name ? s.name : alternativName(d), uebrigMonat: r2((ein - aus) / 12), ein: r2(ein), aus: r2(aus) };
  }
  function alternativHerkunft(p) {
    const erg = [];
    Object.keys(p.alt || {}).map(Number).filter(y => istZahl(p.alt[y])).sort((a, b) => a - b).forEach(y => {
      const art = p.altFormel && p.altFormel[y] ? 'formel' : 'eigen', l = erg[erg.length - 1];
      if (l && l.art === art && l.bis === y - 1) l.bis = y; else erg.push({ von: y, bis: y, art });
    });
    return erg;
  }
  // Szenario-Werte fortschreiben wie den Plan, mit Monat am Anfang und Ende: Randjahre anteilig mit dem Plan gemischt
  function alternativFortschreiben(d, p, abJahr, abMonat, startWert, art, prozent, bisJahr, bisMonat) {
    const bis = bisJahr || jahreBereich(d).bis || abJahr; let v = startWert;
    p.alt = p.alt || {};
    for (let y = abJahr; y <= bis; y++) {
      if (y > abJahr) {
        if (art === 'inflation') v = v * (1 + inflation(d, y));
        else if (art === 'prozent') v = v * (1 + (prozent || 0));
        else if (art === 'inflationPlus') v = v * (1 + inflation(d, y) + (prozent || 0));
      }
      const m0 = y === abJahr ? (abMonat || 1) : 1, m1 = y === bis ? (bisMonat || 12) : 12, n = Math.max(0, m1 - m0 + 1);
      const plan = wert(p, y) || 0;
      p.alt[y] = r2(v * n / 12 + plan * (12 - n) / 12);
      if (p.altFormel) delete p.altFormel[y];   // von Hand eingetragen: die Formel überschreibt den Wert nicht mehr
    }
    if (p.altFormel && !Object.keys(p.altFormel).length) delete p.altFormel;
    erweitern(d, abJahr, bis);
  }
  function alternativLoeschen(p) { delete p.alt; delete p.altFormel; }
  // ---------- Szenario als Plan übernehmen (mit Sicherung zum Rückgängigmachen) ----------
  // Von Hand eingetragene Szenario-Werte offener Jahre (Formelwerte des Szenarios rechnet die Formel nach der Übernahme selbst)
  const altHand = (d, p) => Object.keys(p.alt || {}).map(Number).filter(y => istZahl(p.alt[y]) && !(p.altFormel && p.altFormel[y]) && !jahrGesperrt(d, y)).sort((a, b) => a - b);
  // Vorschau: { positionen: [{ id, name, jahre, regeln }], rente } oder { sperre }
  function alternativUebernahmeVorschau(d) {
    const positionen = d.positionen.map(p => { const jahre = altHand(d, p); return { id: p.id, name: p.name, jahre, regeln: jahre.filter(y => regelFuer(d, p, y)).length }; }).filter(x => x.jahre.length);
    const ar = alternativ(d).rente || {}, rente = istZahl(ar.zieljahr) || istZahl(ar.abschlagMonate) || (d.vermoegen.rentenpunkte.prognose.weitere || []).some(x => x.alternativ);
    if (!positionen.length && !rente) return { sperre: 'Das Szenario hat in offenen Jahren keine eigenen Werte.' };
    return { positionen, rente };
  }
  // Jahre [a, b] aus den Regeln einer Position herausnehmen: Teile davor und danach bleiben
  function regelnAussparen(d, p, a, b) {
    const liste = [];
    (p.regeln || []).forEach(r => {
      const e = regelEnde(d, r); if (e < a || r.ab > b) { liste.push(r); return; }
      if (r.ab < a) liste.push(Object.assign({}, r, { bis: a - 1 }));
      if (e > b) liste.push(regelAb(d, r, b + 1));
    });
    p.regeln = liste; regelnSortieren(p);
  }
  function alternativUebernehmen(d, heute) {
    const v = alternativUebernahmeVorschau(d); if (v.sperre) return { fehler: v.sperre };
    const A = d.alternativ || (d.alternativ = { aktiv: false }), pr = d.vermoegen.rentenpunkte.prognose, kopie = x => x === undefined ? null : JSON.parse(JSON.stringify(x));
    const sicherung = {
      datum: heute || new Date().toISOString().slice(0, 10),
      positionen: d.positionen.filter(p => p.alt || p.altFormel).map(p => ({ id: p.id, werte: kopie(p.werte), regeln: kopie(p.regeln), alt: kopie(p.alt), altFormel: kopie(p.altFormel) })),
      alternativ: kopie(Object.assign({}, A, { uebernahme: undefined })), weitere: kopie(pr.weitere || []), renteVorher: { zieljahr: pr.zieljahr, abschlagMonate: pr.abschlagMonate }
    };
    v.positionen.forEach(x => {
      const p = position(d, x.id); let start = null;
      x.jahre.forEach((y, i) => {
        p.werte[y] = p.alt[y];
        if (start == null) start = y;
        if (x.jahre[i + 1] !== y + 1) { regelnAussparen(d, p, start, y); start = null; }
      });
    });
    d.positionen.forEach(p => { delete p.alt; delete p.altFormel; });
    const ar = A.rente || {}, rp = pr;   // eigener Rentenbeginn und Abschlag des Szenarios gelten nun im Plan
    if (istZahl(ar.zieljahr)) rp.zieljahr = ar.zieljahr;
    if (istZahl(ar.abschlagMonate)) rp.abschlagMonate = ar.abschlagMonate;
    (rp.weitere || []).forEach(x => { delete x.alternativ; });
    delete A.rente; A.aktiv = false; A.uebernahme = sicherung;
    const formeln = formelnRechnen(d);
    return { meldung: `${v.positionen.length} ${v.positionen.length === 1 ? 'Position' : 'Positionen'} aus dem Szenario übernommen`, formeln, neuZeichnen: true };
  }
  function alternativUebernahmeVerwerfen(d) { if (d.alternativ) delete d.alternativ.uebernahme; }
  // Rückgängig: Werte, Regeln und Szenario der gesicherten Positionen, Szenario-Einstellungen und Beitragspunkte wie vor der Übernahme
  function alternativUebernahmeRueckgaengig(d) {
    const A = d.alternativ || {}, s = A.uebernahme; if (!s) return { fehler: 'Keine Übernahme zum Rückgängigmachen.' };
    const pr = d.vermoegen.rentenpunkte.prognose, alt = s.alternativ || {};
    s.positionen.forEach(x => {
      const p = position(d, x.id); if (!p) return;
      p.werte = x.werte || {}; ['regeln', 'alt', 'altFormel'].forEach(f => { if (x[f]) p[f] = x[f]; else delete p[f]; });
    });
    pr.weitere = s.weitere || [];
    d.alternativ = Object.assign({}, alt); delete d.alternativ.uebernahme;
    if (s.renteVorher) { pr.zieljahr = s.renteVorher.zieljahr; pr.abschlagMonate = s.renteVorher.abschlagMonate; }
    return { meldung: 'Übernahme rückgängig gemacht', formeln: formelnRechnen(d), neuZeichnen: true };
  }
  // Ältere Dateien: Anpassungen (Zeitraum je Position) in Jahreswerte p.alt umrechnen
  function alternativUmstellen(d) {
    const a = d.alternativ; if (!a || !Array.isArray(a.anpassungen)) return;
    const monate = (x, y) => { if (!/^\d{4}-\d{2}$/.test(x.ab || '') || !(x.monate > 0)) return 0; const st = +x.ab.slice(0, 4) * 12 + (+x.ab.slice(5, 7) - 1), en = st + Math.round(x.monate); return Math.max(0, Math.min(en, y * 12 + 12) - Math.max(st, y * 12)); };
    d.positionen.forEach(p => {
      const l = a.anpassungen.filter(x => x.position === p.id); if (!l.length) return;
      const jahre = new Set(); l.forEach(x => { if (!/^\d{4}-\d{2}$/.test(x.ab || '')) return; const y0 = +x.ab.slice(0, 4); for (let y = y0; y <= y0 + Math.ceil((x.monate || 0) / 12) + 1; y++) if (monate(x, y)) jahre.add(y); });
      jahre.forEach(y => {
        const basis = wert(p, y); let v = basis || 0;
        l.forEach(x => { const m = monate(x, y); if (!m) return; const b = istZahl(x.betragMonat) ? x.betragMonat : 0; v = x.art === 'zusaetzlich' ? v + b * m : v - (basis || 0) * m / 12 + b * m; });
        (p.alt = p.alt || {})[y] = r2(v);
      });
    });
    delete a.anpassungen;
  }

  // Summen eines Jahres. Ergebnis: je Gruppe Jahressumme, Einnahmen, Ausgaben, Überschuss pro Monat.
  // alt = true: Planwerte offener Jahre mit dem Alternativszenario
  function jahresSumme(d, jahr, quelle, alt) {
    const gruppen = {}; let ein = 0, aus = 0, mitWert = 0;
    const mitAlt = alt && quelle === 'plan' && !(d.jahre[jahr] && d.jahre[jahr].status === 'abgeschlossen');
    d.gruppen.forEach(g => {
      let s = 0, n = 0;
      positionenVon(d, g.id).forEach(p => { const v = mitAlt ? alternativWert(d, p, jahr) : wertAus(d, p, jahr, quelle); if (v != null) { s += v; n++; } });
      gruppen[g.id] = r2(s); mitWert += n;
      if (g.richtung === 'ein') ein += s; else aus += s;
    });
    return { jahr, gruppen, ein: r2(ein), aus: r2(aus), saldo: r2(ein - aus), uebrigMonat: r2((ein - aus) / 12), vollstaendig: mitWert > 0 };
  }

  // Bezugsjahr der Gelb-Schwelle: eingetragenes Jahr, sonst das erste offene Jahr
  function ampelBezugsjahr(d) { const e = d.einstellungen; return istZahl(e.ampelGelbJahr) ? e.ampelGelbJahr : erstesOffenesJahr(d); }
  // Gelb-Schwelle eines Jahres: Betrag mit der Kaufkraft des Bezugsjahres, mit der Inflation der Planung auf das Jahr umgerechnet
  function ampelSchwelle(d, jahr) {
    const basis = d.einstellungen.ampelGelb || 250, bj = ampelBezugsjahr(d);
    if (!istZahl(jahr) || !istZahl(bj) || jahr === bj) return basis;
    let f = 1;
    if (jahr > bj) for (let y = bj + 1; y <= jahr; y++) f *= 1 + inflation(d, y);
    else for (let y = jahr + 1; y <= bj; y++) f /= 1 + inflation(d, y);
    return r2(basis * f);
  }
  // Ampel auf den monatlichen Überschuss: rot unter 0, gelb unter der Schwelle des Jahres, grün ab Schwelle
  function ampel(d, uebrigMonat, jahr) {
    if (uebrigMonat == null) return 'grau';
    if (uebrigMonat < 0) return 'rot';
    return uebrigMonat < ampelSchwelle(d, jahr) ? 'gelb' : 'gruen';
  }
  // Ampel je Jahr ab einem Startjahr über den Horizont (Standard 20 Jahre)
  function ampelBand(d, startJahr, anzahl, alt) {
    const l = []; anzahl = anzahl || 20;
    for (let y = startJahr; y < startJahr + anzahl; y++) {
      const ist = !!(d.jahre[y] && d.jahre[y].ist);
      const s = jahresSumme(d, y, ist ? 'ist' : 'plan', alt);
      const v = s.vollstaendig ? s.uebrigMonat : null;
      l.push({ jahr: y, uebrigMonat: v, ampel: ampel(d, v, y), schwelle: ampelSchwelle(d, y), ist });
    }
    return l;
  }

  function inflation(d, jahr) { const e = d.einstellungen, v = e.inflation[jahr]; return istZahl(v) ? v : istZahl(e.inflationStandard) ? e.inflationStandard : 0.02; }

  // ---------- Zeilen-Editor: Werte ab einem Jahr setzen ----------
  // art: 'konstant' (alle Folgejahre gleich), 'inflation' (je Jahr mit Inflation), 'prozent' (je Jahr + p)
  function fortschreiben(d, p, abJahr, startWert, art, prozent, bisJahr) {
    const bis = bisJahr || jahreBereich(d).bis || abJahr;
    let v = startWert;
    for (let y = abJahr; y <= bis; y++) {
      if (y > abJahr) {
        if (art === 'inflation') v = v * (1 + inflation(d, y));
        else if (art === 'prozent') v = v * (1 + (prozent || 0));
        else if (art === 'inflationPlus') v = v * (1 + inflation(d, y) + (prozent || 0));   // Inflation ± Prozentpunkte
      }
      p.werte[y] = r2(v);
    }
    erweitern(d, abJahr, bis);
  }
  function erweitern(d, von, bis) { const j = d.einstellungen.jahre; if (!j.von || von < j.von) j.von = von; if (!j.bis || bis > j.bis) j.bis = bis; }

  // ---------- Gespeicherte Fortschreibungsregeln je Position ----------
  // p.regeln (optional): [{ ab, bis (null = bis Planende), art, prozent, ausfuehrung: 'auto' | 'frage' | 'manuell' }]
  // Der Startwert steht als Wert im Jahr „ab“. Innerhalb einer Position deckt jedes Jahr höchstens eine Regel ab.
  function regelEnde(d, r) { return istZahl(r.bis) ? r.bis : (jahreBereich(d).bis || r.ab); }
  function regelFuer(d, p, jahr) { return (p.regeln || []).find(r => jahr >= r.ab && jahr <= regelEnde(d, r)) || null; }
  function regelSchritt(d, r, y, v) {
    if (r.art === 'inflation') return v * (1 + inflation(d, y));
    if (r.art === 'prozent') return v * (1 + (r.prozent || 0));
    if (r.art === 'inflationPlus') return v * (1 + inflation(d, y) + (r.prozent || 0));
    return v;
  }
  function regelnSortieren(p) { if (!p.regeln || !p.regeln.length) { delete p.regeln; return; } p.regeln.sort((a, b) => a.ab - b.ab); }
  // Neue Regel speichern; überlappende Regeln werden gekürzt oder geteilt. Rückgabe: Texte der Kürzungen.
  function regelSetzen(d, p, neu) {
    const r = { ab: neu.ab, bis: istZahl(neu.bis) ? neu.bis : null, art: neu.art || 'konstant', ausfuehrung: neu.ausfuehrung || 'auto' };
    if (r.art === 'prozent' || r.art === 'inflationPlus') r.prozent = neu.prozent || 0;
    if (r.art === 'formel') { r.ausfuehrung = 'auto'; r.anteile = (neu.anteile || []).filter(a => a.position); if (neu.grund && istZahl(neu.grund.wert)) r.grund = Object.assign({ art: 'konstant' }, neu.grund); }
    const ende = x => istZahl(x.bis) ? x.bis : Infinity, rEnde = ende(r), hinweise = [], liste = [];
    (p.regeln || []).forEach(x => {
      const xEnde = ende(x);
      if (xEnde < r.ab || x.ab > rEnde) { liste.push(x); return; }
      const txt = regelText(x, d);
      if (x.ab < r.ab) liste.push(Object.assign({}, x, { bis: r.ab - 1 }));
      if (xEnde > rEnde) liste.push(regelAb(d, x, rEnde + 1));
      const teile = (x.ab < r.ab ? 1 : 0) + (xEnde > rEnde ? 1 : 0);
      hinweise.push(teile ? `Regel ${txt} wird gekürzt` : `Regel ${txt} wird ersetzt`);
    });
    liste.push(r); p.regeln = liste; regelnSortieren(p);
    return hinweise;
  }
  function regelAb(d, r, ab) { const n = Object.assign({}, r, { ab }); if (r.art === 'formel' && r.grund) n.grund = Object.assign({}, r.grund, { wert: r2(grundWert(d, r, ab)) }); return n; }
  function regelLoeschen(p, ab) { p.regeln = (p.regeln || []).filter(r => r.ab !== ab); regelnSortieren(p); }
  // einheit: 'monat' zeigt Beträge pro Monat, sonst pro Jahr
  function regelText(r, d, einheit) {
    const art = { konstant: 'gleich bleibend', inflation: 'mit Inflation', prozent: `+${String(r2((r.prozent || 0) * 100)).replace('.', ',')} % pro Jahr`, inflationPlus: `Inflation ${(r.prozent || 0) < 0 ? '−' : '+'} ${String(r2(Math.abs(r.prozent || 0) * 100)).replace('.', ',')} %-Punkte` }[r.art] || r.art;
    const zeit = `${r.ab} bis ${istZahl(r.bis) ? r.bis : 'Planende'}`;
    if (r.art === 'formel') {
      const teile = [];
      if (r.grund && istZahl(r.grund.wert)) teile.push(`${(einheit === 'monat' ? r.grund.wert / 12 : r.grund.wert).toLocaleString('de-DE', { maximumFractionDigits: 2 })} € im ${einheit === 'monat' ? 'Monat' : 'Jahr'}, ${regelText(Object.assign({ ab: 0 }, r.grund)).split(': ')[1]}`);
      (r.anteile || []).forEach(a => teile.push(`${(a.anteil || 0) < 0 ? (teile.length ? 'abzüglich ' : '−') : teile.length ? 'zuzüglich ' : ''}${String(r2(Math.abs(a.anteil || 0) * 100)).replace('.', ',')} % von ${(d && position(d, a.position) || {}).name || '?'}`));
      return `${zeit}: ${teile.join('; ') || 'Formel'}`;
    }
    return `${zeit}: ${art}`;
  }
  // Abschnitt einer Regel ab Jahr „von“ neu rechnen. Ausgangswert ist der Wert des Vorjahres (oder basis[jahr]).
  // Beginnt die Regel in „von“, bleibt ihr Startwert stehen und die Rechnung beginnt im Folgejahr.
  // Abgeschlossene Jahre werden nicht verändert. Rückgabe: geänderte Jahre.
  function regelRechnen(d, p, r, von, basis) {
    if (r.art === 'formel') return formelRegelRechnen(d, p, r, von);
    const ende = regelEnde(d, r), geaendert = []; let start = Math.max(von, r.ab);
    if (start === r.ab) start = r.ab + 1;
    const b = (basis && istZahl(basis[start - 1])) ? basis[start - 1] : wert(p, start - 1);
    if (!istZahl(b)) return geaendert;
    let v = b;
    for (let y = start; y <= ende; y++) {
      if (jahrGesperrt(d, y)) { const w = wert(p, y); v = istZahl(w) ? w : regelSchritt(d, r, y, v); continue; }
      v = regelSchritt(d, r, y, v); const neu = r2(v);
      if (p.werte[y] !== neu) { p.werte[y] = neu; geaendert.push(y); }
    }
    return geaendert;
  }
  // Alle Regeln einer Position ab einem Jahr neu rechnen (in Reihenfolge, damit Folgeabschnitte den neuen Stand sehen)
  function regelnNeuRechnen(d, p, abJahr, basis) {
    const g = []; (p.regeln || []).forEach(r => { if (regelEnde(d, r) >= abJahr) g.push(...regelRechnen(d, p, r, abJahr, basis)); }); return g;
  }
  // Nach einer Wertänderung in Jahr y: Folgejahre der Regel ab y+1 neu (der eingegebene Wert bleibt stehen)
  function regelNachWert(d, p, y) { const r = regelFuer(d, p, y); return r && y < regelEnde(d, r) ? regelRechnen(d, p, r, y + 1) : []; }
  // „nur dieses Jahr“: Regel um Jahr y herum teilen, Folgejahre behalten ihre Werte
  function regelTeilen(d, p, y) {
    const r = regelFuer(d, p, y); if (!r) return false;
    const ende = regelEnde(d, r), liste = (p.regeln || []).filter(x => x !== r);
    if (r.ab < y) liste.push(Object.assign({}, r, { bis: y - 1 }));
    if (y < ende) liste.push(regelAb(d, r, y + 1));
    p.regeln = liste; regelnSortieren(p); return true;
  }
  // Planende verlängert: Regeln ohne Ende füllen die neuen Jahre
  function regelnErweitern(d, altBis) {
    const neu = jahreBereich(d).bis; if (!istZahl(altBis) || !neu || neu <= altBis) return [];
    const betroffen = [];
    d.positionen.forEach(p => (p.regeln || []).forEach(r => { if (r.art !== 'formel' && !istZahl(r.bis) && r.ab <= altBis && regelRechnen(d, p, r, altBis + 1).length) betroffen.push(p); }));
    formelnRechnen(d).forEach(x => { const p = position(d, x.id); if (!betroffen.includes(p)) betroffen.push(p); });
    return betroffen;
  }
  // Positionen mit Inflationsregel ab dem ersten offenen Jahr
  function inflationsRegeln(d) {
    const infl = a => a === 'inflation' || a === 'inflationPlus';
    return d.positionen.filter(p => (p.regeln || []).some(r => infl(r.art) || (r.art === 'formel' && r.grund && infl(r.grund.art))));
  }
  // ---------- Formelregeln: Grundbetrag + Anteile anderer Positionen ----------
  // r.art = 'formel', r.grund = { wert (Jahreswert im Jahr ab), art, prozent } (optional), r.anteile = [{ position, anteil }]
  // Wert_y = Grundbetrag_y + Σ anteil × Wert der Quelle im selben Jahr. Formeln werden immer automatisch nachgerechnet.
  function grundWert(d, r, y) {
    const g = r.grund; if (!g || !istZahl(g.wert)) return 0;
    let v = g.wert; for (let j = r.ab + 1; j <= y; j++) v = regelSchritt(d, g, j, v); return v;
  }
  function formelWert(d, r, y, wertVon) {
    return grundWert(d, r, y) + (r.anteile || []).reduce((s, a) => { const q = position(d, a.position), w = q ? wertVon(q, y) : null; return s + (istZahl(w) ? w * (a.anteil || 0) : 0); }, 0);
  }
  const formelRegeln = p => (p.regeln || []).filter(r => r.art === 'formel');
  const quellenVon = p => [...new Set(formelRegeln(p).flatMap(r => (r.anteile || []).map(a => a.position)))];
  // Positionen, deren Formeln die Position id nutzen
  function formelNutzer(d, id) { return d.positionen.filter(p => p.id !== id && quellenVon(p).includes(id)); }
  // Würde die Position p mit diesen Quellen einen Kreisbezug erzeugen?
  function formelKreis(d, p, quellen) {
    const besucht = new Set(), stapel = [...quellen];
    while (stapel.length) { const id = stapel.pop(); if (id === p.id) return true; if (besucht.has(id)) continue; besucht.add(id); const q = position(d, id); if (q) stapel.push(...quellenVon(q)); }
    return false;
  }
  // Reihenfolge: Quellen vor abhängigen Positionen
  function formelReihenfolge(d) {
    const erg = [], fertig = new Set(), aktiv = new Set();
    const besuche = p => { if (fertig.has(p.id) || aktiv.has(p.id)) return; aktiv.add(p.id); quellenVon(p).forEach(id => { const q = position(d, id); if (q) besuche(q); }); aktiv.delete(p.id); fertig.add(p.id); if (formelRegeln(p).length) erg.push(p); };
    d.positionen.forEach(besuche); return erg;
  }
  function formelRegelRechnen(d, p, r, von) {
    const ende = regelEnde(d, r), g = [];
    for (let y = Math.max(von || r.ab, r.ab); y <= ende; y++) {
      if (jahrGesperrt(d, y)) continue;
      const neu = r2(formelWert(d, r, y, (q, j) => wert(q, j)));
      if (p.werte[y] !== neu) { p.werte[y] = neu; g.push(y); }
      // Szenario: hat eine Quelle in diesem Jahr einen Szenario-Wert, bekommt die Position einen berechneten Szenario-Wert.
      // Ein von Hand eingetragener Szenario-Wert (ohne Kennzeichen altFormel) hat Vorrang und bleibt stehen
      if (p.alt && istZahl(p.alt[y]) && !(p.altFormel && p.altFormel[y])) continue;
      const mitAlt = (r.anteile || []).some(a => { const q = position(d, a.position); return q && q.alt && istZahl(q.alt[y]); });
      if (mitAlt) { p.alt = p.alt || {}; p.altFormel = p.altFormel || {}; p.alt[y] = r2(formelWert(d, r, y, (q, j) => alternativWert(d, q, j))); p.altFormel[y] = true; }
      else if (p.altFormel && p.altFormel[y]) { delete p.altFormel[y]; if (p.alt) delete p.alt[y]; }
    }
    if (p.altFormel && !Object.keys(p.altFormel).length) delete p.altFormel;
    if (p.alt && !Object.keys(p.alt).length) delete p.alt;
    return g;
  }
  // Alle Formeln in Abhängigkeitsreihenfolge nachrechnen. Rückgabe: [{ id, name, jahre }]
  function formelnRechnen(d) {
    const erg = [];
    formelReihenfolge(d).forEach(p => { const g = []; formelRegeln(p).forEach(r => g.push(...formelRegelRechnen(d, p, r))); if (g.length) erg.push({ id: p.id, name: p.name, jahre: g }); });
    return erg;
  }
  function inflationsRegelnNeu(d) {
    const ab = erstesOffenesJahr(d), erg = [];
    inflationsRegeln(d).forEach(p => { const g = regelnNeuRechnen(d, p, ab); if (g.length) erg.push({ id: p.id, name: p.name, jahre: g }); });
    formelnRechnen(d).forEach(x => { if (!erg.some(e => e.id === x.id)) erg.push(x); });
    return erg;
  }

  // ---------- Protokolle ----------
  const norm = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  const klein = s => norm(s).toLowerCase();
  // Schlüssel, über den ein Protokolleintrag einer Planposition zugeordnet wird
  function schluessel(art, e) {
    if (art === 'auto') return norm(e.art) || 'Ohne Art';
    if (art === 'gesundheit') { const k = norm(e.kostenart) || 'Ohne Kostenart'; return e.unterart ? k + ' / ' + e.unterart : k; }
    return norm(e.reise) || 'Ohne Reise';
  }
  function eintraegeJahr(d, art, jahr) { return (d.protokolle[art] || []).filter(e => e.jahr === jahr || (e.datum && +e.datum.slice(0, 4) === jahr && e.jahr == null)); }
  function zielPosition(d, art, e) { return e.position || d.zuordnung[art][schluessel(art, e)] || null; }

  // Summen je Schlüssel für die Zuordnungs-Ansicht
  function protokollSchluessel(d, art, jahr) {
    const m = {};
    eintraegeJahr(d, art, jahr).forEach(e => {
      const k = schluessel(art, e); const x = m[k] || (m[k] = { schluessel: k, summe: 0, anzahl: 0, position: d.zuordnung[art][k] || null, abweichend: 0 });
      x.summe = r2(x.summe + (e.betrag || 0)); x.anzahl++; if (e.position && e.position !== x.position) x.abweichend++;
    });
    return Object.values(m).sort((a, b) => b.summe - a.summe);
  }

  // Ist-Vorschlag aus den Protokollen: je Planposition die Summe der zugeordneten Einträge
  function protokollIst(d, jahr) {
    const je = {}, ohne = { auto: 0, gesundheit: 0, urlaub: 0 };
    PROTOKOLLE.forEach(art => eintraegeJahr(d, art, jahr).forEach(e => {
      if (e.status === 'geplant') return;
      const pid = zielPosition(d, art, e);
      if (pid && position(d, pid)) je[pid] = r2((je[pid] || 0) + (e.betrag || 0)); else ohne[art] = r2(ohne[art] + (e.betrag || 0));
    }));
    return { je, ohne };
  }
  // Gruppen, deren Positionen über Protokolle erfasst werden (mindestens eine Zuordnung)
  function protokollGruppen(d) {
    const s = new Set();
    PROTOKOLLE.forEach(art => {
      Object.values(d.zuordnung[art]).forEach(pid => { const p = position(d, pid); if (p) s.add(p.gruppe); });
      (d.protokolle[art] || []).forEach(e => { const p = e.position && position(d, e.position); if (p) s.add(p.gruppe); });
    });
    return s;
  }

  // Auto-Kennzahlen eines Jahres
  function autoKennzahlen(d, jahr, heute) {
    const e = eintraegeJahr(d, 'auto', jahr);
    // Vergangene Monate des Jahres: abgelaufene Jahre 12, laufendes Jahr bis heute
    const h = heute || new Date().toISOString().slice(0, 10), hj = +h.slice(0, 4);
    const monate = jahr < hj ? 12 : jahr > hj ? 0 : monateVergangen(h);
    const summe = e.reduce((s, x) => s + (x.betrag || 0), 0);
    const tank = e.filter(x => klein(x.art) === 'tanken');
    const liter = tank.reduce((s, x) => s + (x.liter || 0), 0), tankEuro = tank.reduce((s, x) => s + (x.betrag || 0), 0);
    const km = d.protokolle.km[jahr] || {}, vor = d.protokolle.km[jahr - 1] || {};
    const start = istZahl(km.start) ? km.start : vor.ende;   // ohne Startstand: Endstand des Vorjahres
    const gefahren = istZahl(km.ende) && istZahl(start) && km.ende > start ? km.ende - start : null;
    const getankt = gefahren != null ? gefahren - (km.fremd || 0) : null;
    return {
      summe: r2(summe), proMonat: r2(summe / 12), liter: r2(liter), tankEuro: r2(tankEuro),
      monate: Math.round(monate * 10) / 10, tankProMonat: monate ? r2(tankEuro / monate) : null, tankJahr: monate ? r2(tankEuro / monate * 12) : null,
      euroProLiter: liter ? Math.round(tankEuro / liter * 1000) / 1000 : null, km: gefahren,
      getankt, verbrauch: liter && getankt ? Math.round(liter * 100 / getankt * 100) / 100 : null,
      euroProKm: gefahren ? Math.round(summe / gefahren * 1000) / 1000 : null
    };
  }

  // ---------- Protokoll-Export: Statistik über ein oder mehrere Jahre ----------
  // Jahre mit Einträgen, aufsteigend; mit „ab“ nur ab diesem Jahr
  function protokollJahre(d, ab) {
    return [...new Set(PROTOKOLLE.flatMap(a => (d.protokolle[a] || []).map(e => e.jahr != null ? e.jahr : e.datum ? +e.datum.slice(0, 4) : null)))].filter(y => istZahl(y) && (ab == null || y >= ab)).sort((a, b) => a - b);
  }
  // Jahre der Protokollansicht: Jahre mit Einträgen oder Kilometerständen und das laufende Jahr (auch ohne Eintrag)
  function protokollAnsichtJahre(d, aktJahr) {
    const km = Object.keys(d.protokolle.km || {}).map(Number);
    return [...new Set(protokollJahre(d).concat(km, istZahl(aktJahr) ? [aktJahr] : []))].filter(istZahl).sort((a, b) => a - b);
  }
  // Summen je Jahr und gesamt, nach Kategorie bzw. Reise und nach Monat. Geplante Einträge zählen wie im Ist nicht mit
  // und stehen getrennt in „geplant“. Anteil: an den Ausgaben ohne Erstattungen (negative Zeilen haben keinen Anteil).
  function protokollStatistik(d, jahre, heute) {
    const js = [...new Set(jahre)].sort((a, b) => a - b);
    const zeile = name => ({ name, je: Object.fromEntries(js.map(y => [y, 0])), summe: 0, anzahl: 0 });
    const dazu = (z, y, e) => { const b = e.betrag || 0; z.je[y] = r2(z.je[y] + b); z.summe = r2(z.summe + b); z.anzahl++; };
    const arten = PROTOKOLLE.map(art => {
      const gesamt = zeile('Summe'), erstattung = zeile('Erstattungen'), geplant = zeile('Geplant');
      const monate = Array.from({ length: 12 }, (_, i) => Object.assign(zeile(null), { monat: i + 1 })), ohneDatum = zeile(null);
      const gruppen = [{ nach: art === 'urlaub' ? 'reise' : 'kategorie', von: e => schluessel(art, e) }];
      if (art === 'urlaub') gruppen.push({ nach: 'kostenart', von: e => norm(e.kostenart) || 'Ohne Kostenart' });
      gruppen.forEach(g => { g.je = new Map(); });
      js.forEach(y => eintraegeJahr(d, art, y).forEach(e => {
        if (e.status === 'geplant') return dazu(geplant, y, e);
        dazu(gesamt, y, e);
        if (e.betrag < 0) dazu(erstattung, y, e);
        dazu(e.datum ? monate[+e.datum.slice(5, 7) - 1] : ohneDatum, y, e);
        gruppen.forEach(g => { const n = g.von(e); if (!g.je.has(n)) g.je.set(n, zeile(n)); dazu(g.je.get(n), y, e); });
      }));
      return {
        art, gesamt, erstattung, geplant, monate, ohneDatum,
        gruppen: gruppen.map(g => {
          const zeilen = [...g.je.values()].sort((a, b) => b.summe - a.summe), plus = zeilen.reduce((s, x) => s + Math.max(0, x.summe), 0);
          zeilen.forEach(x => { x.anteil = plus && x.summe > 0 ? x.summe / plus : null; });
          return { nach: g.nach, zeilen };
        })
      };
    });
    const summe = f => { const z = zeile('Summe'); arten.forEach(a => { js.forEach(y => { z.je[y] = r2(z.je[y] + a[f].je[y]); }); z.summe = r2(z.summe + a[f].summe); z.anzahl += a[f].anzahl; }); return z; };
    // Durchschnitt pro Monat über mehrere Jahre nur aus abgelaufenen Jahren, sonst drückt das laufende Jahr den Wert
    const hj = +(heute || new Date().toISOString()).slice(0, 4), voll = js.filter(y => y < hj);
    const gesamt = summe('gesamt'), proMonat = { je: Object.fromEntries(js.map(y => [y, r2(gesamt.je[y] / 12)])), summe: voll.length ? r2(voll.reduce((s, y) => s + gesamt.je[y], 0) / 12 / voll.length) : null, nurVolle: voll.length < js.length };
    return { jahre: js, arten, gesamt, proMonat, erstattung: summe('erstattung'), geplant: summe('geplant'), auto: eintraegeVorhanden(d, 'auto', js) ? autoGesamt(d, js, heute) : null };
  }
  function eintraegeVorhanden(d, art, jahre) { return jahre.some(y => eintraegeJahr(d, art, y).length > 0); }
  // Auto-Kennzahlen je Jahr und über alle Jahre. Verhältniswerte gesamt nur aus Jahren, in denen beide Größen bekannt sind.
  function autoGesamt(d, jahre, heute) {
    const je = {}; jahre.forEach(y => { je[y] = autoKennzahlen(d, y, heute); });
    const l = Object.values(je), sm = (liste, f) => liste.reduce((s, x) => s + (x[f] || 0), 0);
    const mitKm = l.filter(x => x.km != null), mitVerbrauch = l.filter(x => x.verbrauch != null);
    const km = sm(mitKm, 'km'), liter = sm(l, 'liter'), strecke = sm(mitVerbrauch, 'getankt');
    return { je, gesamt: {
      km: mitKm.length ? km : null, liter: r2(liter), tankEuro: r2(sm(l, 'tankEuro')),
      euroProLiter: liter ? Math.round(sm(l, 'tankEuro') / liter * 1000) / 1000 : null,
      verbrauch: strecke ? Math.round(sm(mitVerbrauch, 'liter') * 100 / strecke * 100) / 100 : null,
      euroProKm: km ? Math.round(sm(mitKm, 'summe') / km * 1000) / 1000 : null
    } };
  }

  // ---------- Schnelleingabe ----------
  // Feste Kategorien (allgemeine Begriffe). Kategorien aus importierten Protokollen kommen dazu.
  const KATEGORIEN = {
    auto: ['Tanken', 'Autowäsche', 'Parken', 'Versicherung', 'Steuer', 'Inspektion', 'Reifen', 'Instandhaltung', 'Gebühren', 'Schutzbrief', 'Sonstige'],
    gesundheit: ['Arztrechnung', 'Medikamente', 'NEMs', 'Fasten', 'Gerät', 'Sonstige Kosten', 'Erstattung'],
    urlaub: ['Hotel', 'Gesamtkosten', 'Anzahlung', 'Flug', 'Bahn', 'Mietwagen', 'Sonstiges']
  };
  const UNTERARTEN = ['Zahnarzt', 'Blut', 'Augenarzt', 'Hausarzt', 'Sonstige'];
  const STATUS = ['geplant', 'gebucht', 'bezahlt'];   // geplant: zählt nur in der Prognose, nicht im Ist
  const katFeld = art => art === 'auto' ? 'art' : 'kostenart';
  // Kategorien zur Auswahl: zuletzt genutzte zuerst, dann die festen, dann übrige aus den Daten
  function kategorienFuer(d, art) {
    const feld = katFeld(art);
    const liste = (d.protokolle[art] || []).slice().sort((a, b) => String(b.datum || '').localeCompare(String(a.datum || '')));
    const gesehen = [], dazu = v => { v = norm(v); if (v && !gesehen.some(x => klein(x) === klein(v))) gesehen.push(v); };
    liste.slice(0, 30).forEach(e => dazu(e[feld]));
    const zuletzt = gesehen.slice(0, 4);
    const alle = []; const add = v => { v = norm(v); if (v && !alle.some(x => klein(x) === klein(v))) alle.push(v); };
    zuletzt.forEach(add); KATEGORIEN[art].forEach(add); liste.forEach(e => add(e[feld]));
    return alle;
  }
  function vorschlaege(d, art, feld) {
    const m = new Map();
    (d.protokolle[art] || []).forEach(e => { const v = norm(e[feld]); if (v) m.set(v, (m.get(v) || 0) + 1); });
    return [...m.entries()].sort((a, b) => b[1] - a[1]).map(x => x[0]);
  }
  // Neuer oder geänderter Eintrag. Pflicht: Datum (JJJJ-MM-TT), Betrag, Kategorie bzw. Reise.
  // Abgeschlossene Jahre sind schreibgeschützt (Protokolle wie Prognose)
  function jahrGesperrt(d, jahr) { return !!(d.jahre && d.jahre[jahr] && d.jahre[jahr].status === 'abgeschlossen'); }
  function sperreBei(d, jahr) { if (jahrGesperrt(d, jahr)) throw new Error('Das Jahr ' + jahr + ' ist abgeschlossen und kann nicht mehr geändert werden.'); }
  function eintragSpeichern(d, art, e) {
    if (!PROTOKOLLE.includes(art)) throw new Error('Unbekanntes Protokoll.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.datum || '')) throw new Error('Bitte ein Datum angeben.');
    if (!istZahl(e.betrag) || e.betrag === 0) throw new Error('Bitte einen Betrag angeben.');
    const kat = norm(e[katFeld(art)]);
    if (art !== 'urlaub' && !kat) throw new Error('Bitte eine Kategorie wählen.');
    if (art === 'urlaub' && !norm(e.reise)) throw new Error('Bitte die Reise angeben.');
    const x = { id: e.id || neueId(art[0]), jahr: +e.datum.slice(0, 4), datum: e.datum, datumText: '', betrag: r2(e.betrag), notiz: norm(e.notiz) };
    if (art === 'auto') { x.art = kat; x.liter = istZahl(e.liter) && e.liter > 0 ? r2(e.liter) : null; }
    else if (art === 'gesundheit') { x.ausgabe = norm(e.ausgabe); x.kostenart = kat; if (klein(kat) === 'arztrechnung') x.unterart = norm(e.unterart) || 'Sonstige'; }
    else { x.reise = norm(e.reise); x.kostenart = kat; x.status = norm(e.status) || 'bezahlt'; }
    const liste = d.protokolle[art], i = liste.findIndex(y => y.id === x.id);
    sperreBei(d, x.jahr); if (i >= 0) sperreBei(d, liste[i].jahr || +String(liste[i].datum || '').slice(0, 4));
    if (i >= 0) { if (liste[i].position) x.position = liste[i].position; if (liste[i].zeile != null) x.zeile = liste[i].zeile; liste[i] = x; } else liste.push(x);
    // Neue Kategorie oder Reise: wie eine gleichartige bisher zugeordnet ist, sonst offen
    return x;
  }
  function eintragLoeschen(d, art, id) { const alt = (d.protokolle[art] || []).find(e => e.id === id); if (alt) sperreBei(d, alt.jahr || +String(alt.datum || '').slice(0, 4)); d.protokolle[art] = (d.protokolle[art] || []).filter(e => e.id !== id); }

  // ---------- Prognose ----------
  function monateVergangen(stichtag) {
    const t = new Date(stichtag + 'T12:00:00Z'), m = t.getUTCMonth(), tage = new Date(Date.UTC(t.getUTCFullYear(), m + 1, 0)).getUTCDate();
    return m + t.getUTCDate() / tage;
  }
  // Hochrechnung je Position für das Jahr zum Stichtag.
  // Protokollierte Positionen: laufend (viele Einträge) = Ist + Monatsschnitt × Restmonate,
  // einmalig = Ist, solange der Plan nicht überschritten ist, sonst Plan. Andere Positionen: Plan.
  // Manuelle Werte des Jahres gehen vor.
  function prognose(d, jahr, stichtag) {
    const pg = protokollGruppen(d), m = Math.min(12, Math.max(0, monateVergangen(stichtag)));
    const istJe = {}, anzahl = {}, geplantJe = {};
    PROTOKOLLE.forEach(art => eintraegeJahr(d, art, jahr).forEach(e => {
      const pid = zielPosition(d, art, e); if (!pid) return;
      anzahl[pid] = (anzahl[pid] || 0) + (art === 'urlaub' ? -99 : 1);   // Reisen werden nie hochgerechnet
      if (e.status === 'geplant') { geplantJe[pid] = r2((geplantJe[pid] || 0) + (e.betrag || 0)); return; }   // geplante Kosten: erwartet, noch kein Ist
      if (e.datum && e.datum <= stichtag) istJe[pid] = r2((istJe[pid] || 0) + (e.betrag || 0));
    }));
    const manuell = (d.jahre[jahr] && d.jahre[jahr].prognoseManuell) || {};
    return d.positionen.filter(p => positionSichtbar(p, jahr)).map(p => {
      const plan = wert(p, jahr);
      let rechnerisch = plan, art = 'plan', ist = null;
      if (pg.has(p.gruppe)) {
        ist = istJe[p.id] || 0;
        const verteilung = p.verteilung || ((anzahl[p.id] || 0) >= 4 ? 'laufend' : 'einmalig');
        if (verteilung === 'laufend') { art = 'laufend'; rechnerisch = m >= 3 ? r2(ist / m * 12) : r2(ist + (plan || 0) * (12 - m) / 12); }
        else { art = 'einmalig'; const erw = r2(ist + (geplantJe[p.id] || 0)); rechnerisch = (plan || 0) >= 0 ? r2(Math.max(erw, plan || 0)) : (erw !== 0 ? erw : plan); }
      }
      const man = istZahl(manuell[p.id]) ? manuell[p.id] : null;
      return { id: p.id, gruppe: p.gruppe, name: p.name, plan, ist, rechnerisch, art, manuell: man, wert: man != null ? man : rechnerisch };
    });
  }
  function prognoseSumme(d, liste) {
    let ein = 0, aus = 0; const gruppen = {};
    liste.forEach(x => { const g = gruppe(d, x.gruppe); if (!g || x.wert == null) return; gruppen[g.id] = r2((gruppen[g.id] || 0) + x.wert); if (g.richtung === 'ein') ein += x.wert; else aus += x.wert; });
    return { gruppen, ein: r2(ein), aus: r2(aus), uebrigMonat: r2((ein - aus) / 12) };
  }
  function prognoseStandSpeichern(d, jahr, stichtag) {
    const j = d.jahre[jahr] || (d.jahre[jahr] = {});
    if (j.status === 'abgeschlossen') throw new Error('Das Jahr ist abgeschlossen.');
    const l = prognose(d, jahr, stichtag), werte = {};
    l.forEach(x => { if (x.wert != null) werte[x.id] = x.wert; });
    const stand = { datum: stichtag, werte, uebrigMonat: prognoseSumme(d, l).uebrigMonat };
    // Vermögen zum 31.12.: eigene Prognose je Konto, sonst die Rechnung
    if (d.vermoegen && d.vermoegen.konten.length) {
      const vk = {}; let summe = 0, plan = 0;
      vermoegenPrognose(d, jahr).konten.forEach(k => { const v = k.prognose != null ? k.prognose : k.plan; if (istZahl(v)) { vk[k.id] = r2(v); summe += v; } plan += k.plan || 0; });
      stand.vermoegen = { summe: r2(summe), plan: r2(plan), werte: vk };
    }
    j.prognosen = (j.prognosen || []).filter(s => s.datum !== stichtag).concat([stand]).sort((a, b) => a.datum.localeCompare(b.datum));
    return stand;
  }
  function letztePrognose(d, jahr) { const l = d.jahre[jahr] && d.jahre[jahr].prognosen; return l && l.length ? l[l.length - 1] : null; }

  // ---------- Jahresabschluss ----------
  // Vorschlag je Position: Protokollsumme (falls zugeordnet), sonst Plan. Quelle für die Anzeige.
  function abschlussVorschlag(d, jahr) {
    const pi = protokollIst(d, jahr), pg = protokollGruppen(d);
    const j = d.jahre[jahr] || {};
    return d.positionen.filter(p => positionSichtbar(p, jahr)).map(p => {
      const plan = wertAus(d, p, jahr, 'planStand');
      const gespeichert = j.ist && istZahl(j.ist.werte[p.id]) ? j.ist.werte[p.id] : null;
      let vorschlag = plan, quelle = 'plan';
      const lp = letztePrognose(d, jahr);
      if (pi.je[p.id] != null) { vorschlag = pi.je[p.id]; quelle = 'protokoll'; }
      else if (pg.has(p.gruppe)) quelle = 'plan-ohne-eintrag';
      else if (lp && istZahl(lp.werte[p.id]) && lp.werte[p.id] !== plan) { vorschlag = lp.werte[p.id]; quelle = 'prognose'; }
      return { id: p.id, gruppe: p.gruppe, name: p.name, plan, vorschlag, quelle, ist: gespeichert != null ? gespeichert : vorschlag };
    });
  }

  // Folgejahre nach einer Ist-Abweichung anpassen.
  // 'differenz': geplante Folgewerte um dieselbe Differenz verschieben (geplante Sprünge bleiben)
  // 'inflation': ab Ist mit Inflation neu fortschreiben (überschreibt geplante Folgewerte)
  function folgejahreAnpassen(d, p, jahr, plan, ist, modus) {
    const bis = jahreBereich(d).bis; const geaendert = [];
    if (modus === 'differenz') {
      const diff = ist - (plan || 0);
      for (let y = jahr + 1; y <= bis; y++) { const v = wert(p, y); if (v != null) { p.werte[y] = r2(v + diff); geaendert.push(y); } }
    } else if (modus === 'regel') {
      // Ist wird Ausgangswert, Folgejahre nach den gespeicherten Regeln
      return regelnNeuRechnen(d, p, jahr + 1, { [jahr]: ist });
    } else if (modus === 'inflation') {
      let v = ist;
      for (let y = jahr + 1; y <= bis; y++) { v = v * (1 + inflation(d, y)); p.werte[y] = r2(v); geaendert.push(y); }
    }
    return geaendert;
  }

  // eingaben: [{ id, ist, fortschreiben: 'nein'|'differenz'|'inflation' }]
  // vermoegen (optional): { konten: [{ id, ist, fortschreiben: 'nein'|'differenz'|'rendite' }], kaeufe: [{ id, betrag, punkte, erstattung }] }
  function jahrAbschliessen(d, jahr, eingaben, datum, vermoegen) {
    const j = d.jahre[jahr] || (d.jahre[jahr] = {});
    const werte = {}, folge = {};
    if (vermoegen) vermoegenAbschliessen(d, jahr, vermoegen, datum, folge);
    eingaben.forEach(e => {
      const p = position(d, e.id); if (!p || !istZahl(e.ist)) return;
      werte[e.id] = r2(e.ist);
      const frueher = j.ist && j.ist.werte && j.ist.werte[e.id];
      const plan = istZahl(frueher) ? frueher : wertAus(d, p, jahr, 'planStand');
      if (e.fortschreiben && e.fortschreiben !== 'nein' && plan !== e.ist) folge[e.id] = folgejahreAnpassen(d, p, jahr, plan, e.ist, e.fortschreiben);
    });
    j.ist = { datum, werte };
    // Szenario-Werte des Jahres festhalten, damit der Vergleich nach dem Abschluss erhalten bleibt
    const sw = {}; d.positionen.forEach(p => { if (alternativEigen(p, jahr)) sw[p.id] = p.alt[jahr]; });
    if (Object.keys(sw).length) j.szenario = { name: alternativName(d), datum, werte: sw }; else delete j.szenario;
    if (!j.planStand) j.planStand = { datum: null, werte: momentaufnahme(d, jahr), nachtraeglich: true };
    j.status = 'abgeschlossen'; j.abgeschlossenAm = datum;
    formelnRechnen(d).forEach(x => { folge[x.id] = [...new Set([...(folge[x.id] || []), ...x.jahre])]; });
    return { werte, folge };
  }
  // Nur das zuletzt abgeschlossene Jahr darf wieder geöffnet werden (späte Korrektur)
  function letztesAbgeschlossen(d) { const l = Object.keys(d.jahre).filter(y => d.jahre[y].status === 'abgeschlossen').map(Number); return l.length ? Math.max(...l) : null; }
  // ---------- Vermögen und Rentenpunkte ----------
  // Konten: Stand je Jahresende (31.12.) als Planwert, das Ist steht nach dem Abschluss in jahre[y].vermoegen.
  const konto = (d, id) => d.vermoegen.konten.find(k => k.id === id);
  // ---------- Vermögensrechnung ----------
  // Jedes Konto mit Regel (rendite | zins) rechnet sich ab dem Startjahr selbst:
  // Ende = (Anfang + Rentenpunkte-Flüsse) × (1 + Satz) + 12 × Sparrate + Überschuss + Ereignisse.
  // Konten mit Regel „plan“ behalten ihre eingetragenen Werte. Start ist das letzte Jahr mit Ist, sonst rechnung.ab.
  let rechenCache = { sig: null, wert: null };
  function letztesVermoegenIst(d) { const l = Object.keys(d.jahre).filter(y => d.jahre[y].vermoegen).map(Number); return l.length ? Math.max(...l) : null; }
  // Stufen „ab Jahr: Satz“ (optional): V.renditeAb, V.zinssatzAb global, k.satzAb je Konto.
  // Gilt die letzte Stufe mit Jahr <= jahr; ohne Jahr oder ohne passende Stufe bleibt der Grundsatz.
  function stufe(map, jahr) {
    if (!map || !istZahl(jahr)) return null;
    let best = null; Object.keys(map).forEach(y => { if (+y <= jahr && istZahl(map[y]) && (best == null || +y > best)) best = +y; });
    return best == null ? null : map[best];
  }
  // Rangfolge: Konto-Stufe, eigener Satz des Kontos, globale Stufe, globaler Satz
  function kontoSatz(d, k, jahr) {
    const r = k.regel || {}, V = d.vermoegen, ks = stufe(k.satzAb, jahr);
    if (r.art === 'rendite') { const g = ks != null ? ks : istZahl(k.rendite) ? k.rendite : (stufe(V.renditeAb, jahr) ?? V.rendite ?? 0); return g * (istZahl(r.faktor) ? r.faktor : 1); }
    if (r.art === 'zins') { const g = ks != null ? ks : istZahl(r.satz) ? r.satz : (stufe(V.zinssatzAb, jahr) ?? V.zinssatz ?? 0); return (g - (r.abzug || 0)) * (istZahl(r.netto) ? r.netto : 1 - (istZahl(V.steuer) ? V.steuer : 0)); }
    return 0;
  }
  const regelKonto = k => k.regel && (k.regel.art === 'rendite' || k.regel.art === 'zins');

  // ---------- Bericht: Regeln und Ereignisse als Listen ----------
  const AUSFUEHRUNG = { auto: 'automatisch', frage: 'auf Nachfrage', manuell: 'nur manuell' };
  const stufenListe = m => Object.keys(m || {}).filter(y => istZahl(m[y])).map(Number).sort((a, b) => a - b).map(y => ({ ab: y, satz: m[y] }));
  // Fortschreibungsregeln je Position, Quellkonten der Kapitalentnahme, Regeln je Konto und globale Sätze.
  // Texte der Positionsregeln pro Jahr (einheit wie regelText), Sätze als Anteil (0,05 = 5 %)
  function regelnBericht(d, einheit) {
    const positionen = [], entnahmen = [];
    d.gruppen.forEach(g => positionenVon(d, g.id).forEach(p => {
      (p.regeln || []).forEach(r => {
        const t = regelText(r, d, einheit), i = t.indexOf(': ');
        positionen.push({ id: p.id, gruppe: g.name, position: p.name, ab: r.ab, bis: istZahl(r.bis) ? r.bis : null, formel: r.art === 'formel', regel: i >= 0 ? t.slice(i + 2) : t, ausfuehrung: r.art === 'formel' ? 'immer automatisch' : AUSFUEHRUNG[r.ausfuehrung] || AUSFUEHRUNG.auto });
      });
      const wechsel = Object.keys(p.quelleAb || {}).map(Number).sort((a, b) => a - b);
      if (p.quelle || wechsel.length) {
        if (p.quelle) entnahmen.push({ id: p.id, position: p.name, ab: null, konto: (konto(d, p.quelle) || {}).name || null });
        wechsel.forEach(y => entnahmen.push({ id: p.id, position: p.name, ab: y, konto: p.quelleAb[y] ? (konto(d, p.quelleAb[y]) || {}).name || null : null }));
      }
    }));
    const V = d.vermoegen;
    const konten = V.konten.map(k => {
      const r = k.regel || { art: 'plan' }, art = r.art === 'rendite' ? 'Rendite' : r.art === 'zins' ? 'Zins' : 'Planwerte';
      const eigen = r.art === 'rendite' ? (istZahl(k.rendite) ? k.rendite : null) : r.art === 'zins' ? (istZahl(r.satz) ? r.satz : null) : null;
      return { id: k.id, konto: k.name, art, regel: regelKonto(k), eigenerSatz: eigen, faktor: r.art === 'rendite' && istZahl(r.faktor) ? r.faktor : null, abzug: r.art === 'zins' && istZahl(r.abzug) ? r.abzug : null, netto: r.art === 'zins' && istZahl(r.netto) ? r.netto : null, stufen: stufenListe(k.satzAb) };
    });
    return { positionen, entnahmen, konten, global: { rendite: V.rendite, zinssatz: V.zinssatz, steuer: V.steuer, renditeStufen: stufenListe(V.renditeAb), zinssatzStufen: stufenListe(V.zinssatzAb), ueberschussKonto: (konto(d, V.ueberschussKonto) || {}).name || null, giroReserve: d.einstellungen.giroReserve } };
  }
  // Alternativszenario für den Report: Jahre mit Szenario-Werten, je Position und Jahr der Wert pro Monat
  // mit Herkunft art = 'eigen' (von Hand/fortgeschrieben), 'formel' (berechnet) oder 'plan' (folgt dem Plan).
  // Abgeschlossene Jahre fehlen, weil dort das Szenario nicht gilt. null = kein Szenario vorhanden
  function szenarioBericht(d) {
    if (!alternativVorhanden(d)) return null;
    const alle = []; d.positionen.forEach(p => alternativHerkunft(p).forEach(b => alle.push(b.von, b.bis)));
    const jahre = []; for (let y = Math.min(...alle); y <= Math.max(...alle); y++) if (!jahrGesperrt(d, y)) jahre.push(y);
    const monat = v => istZahl(v) ? r2(v / 12) : null;
    const gruppen = d.gruppen.map(g => ({ id: g.id, name: g.name, positionen: positionenVon(d, g.id).filter(p => jahre.some(y => positionSichtbar(p, y) || alternativEigen(p, y))).map(p => ({
      id: p.id, position: p.name,
      werte: jahre.map(y => ({ jahr: y, wert: monat(alternativWert(d, p, y)), plan: monat(wert(p, y)), art: !alternativEigen(p, y) ? 'plan' : p.altFormel && p.altFormel[y] ? 'formel' : 'eigen' }))
    })) }));
    const summen = jahre.map(y => { const a = jahresSumme(d, y, 'plan', true), b = jahresSumme(d, y, 'plan'); return { jahr: y, uebrigMonat: a.uebrigMonat, planUebrigMonat: b.uebrigMonat, ampel: ampel(d, a.uebrigMonat, y) }; });
    return { name: alternativName(d), jahre, gruppen, summen };
  }
  // Ereignisse der Vermögensrechnung nach Jahr und Monat, mit Kontonamen (null = extern).
  // erledigt: liegt bis zum Startjahr der Rechnung (letztes Ist) und wirkt nicht mehr
  function ereignisseBericht(d) {
    const R = vermoegenRechnung(d), name = id => id ? ((konto(d, id) || {}).name || null) : null;
    return (d.vermoegen.ereignisse || []).slice().sort((a, b) => a.jahr - b.jahr || (a.monat || 13) - (b.monat || 13)).map(e => ({
      id: e.id, jahr: e.jahr, monat: istZahl(e.monat) ? e.monat : null, text: e.text || '', von: name(e.von), nach: name(e.nach),
      ganz: !!e.ganz, standJahr: e.ganz ? (istZahl(e.standJahr) ? e.standJahr : e.jahr - 1) : null, betrag: e.ganz ? null : (istZahl(e.betrag) ? e.betrag : 0),
      erledigt: !!(R && e.jahr <= R.start)
    }));
  }
  // Monate der Zahlungen eines Rentenpunkte-Kaufs aus Datumsangaben im Text (nur Daten im Kaufjahr), sonst Januar
  function kaufMonate(x) {
    const ms = [], re = /(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})(?!\d)/g; let m;
    while ((m = re.exec(x.text || ''))) { const j = +m[3] < 100 ? 2000 + +m[3] : +m[3], mo = +m[2]; if (j === x.jahr && mo >= 1 && mo <= 12) ms.push(mo); }
    return ms.length ? ms : [1];
  }
  function vermoegenRechnung(d) {
    const V = d.vermoegen;
    if (!V.rechnung || !V.rechnung.aktiv || !istZahl(V.rechnung.ab)) return null;
    const sig = JSON.stringify([V, d.positionen, d.einstellungen, d.alternativ, Object.keys(d.jahre).map(y => [y, d.jahre[y].status, d.jahre[y].ist, d.jahre[y].vermoegen])]);
    if (rechenCache.sig === sig) return rechenCache.wert;
    const la = letztesVermoegenIst(d), start = la != null && la >= V.rechnung.ab ? la : V.rechnung.ab;
    const bis = Math.max(start, ...vermoegenJahre(d));
    const stand = {}, zerlegung = {}, rp = V.rentenpunkte;
    stand[start] = {}; V.konten.forEach(k => { const i = kontoIst(d, k, start); stand[start][k.id] = i != null ? i : wert(k, start); });
    // Stand eines Kontos am Ende eines Jahres: gerechnet, sonst Ist, sonst eingetragener Wert
    const standEnde = (id, yy) => {
      if (stand[yy] && id in stand[yy]) return stand[yy][id] || 0;
      const k = konto(d, id); if (!k) return 0; const i = kontoIst(d, k, yy); return (i != null ? i : wert(k, yy)) || 0;
    };
    for (let y = start + 1; y <= bis; y++) {
      const vorher = stand[y - 1], z = {}, s = {};
      V.konten.forEach(k => { z[k.id] = { anfang: vorher[k.id], rentenpunkte: 0, verzinst: 0, satz: 0, rendite: 0, sparrate: 0, ueberschuss: 0, ereignisse: 0, details: [] }; });
      kaeufeJahr(d, y).forEach(x => {
        // Kauf: Monat aus dem Datum im Text, Zins/Rendite fehlt anteilig ab diesem Monat; ohne Datum zum Jahresbeginn.
        // Steuererstattung: unverzinst
        if (rp.vonKonto && z[rp.vonKonto] && x.betrag) {
          const ms = kaufMonate(x), anteil = ms.reduce((s, m) => s + (13 - m) / 12, 0) / ms.length;
          z[rp.vonKonto].rentenpunkte -= x.betrag; z[rp.vonKonto].verzinst -= x.betrag * anteil;
          z[rp.vonKonto].details.push(['Rentenpunkte-Kauf', -x.betrag, true, ms.length === 1 ? ms[0] : null]);
        }
        if (rp.erstattungKonto && z[rp.erstattungKonto] && x.erstattung) { z[rp.erstattungKonto].rentenpunkte += x.erstattung; z[rp.erstattungKonto].details.push(['Steuererstattung Rentenpunkte', x.erstattung, true, 'ohne']); }
      });
      (V.ereignisse || []).filter(e => e.jahr === y).forEach(e => {
        const b = e.ganz ? standEnde(e.von, istZahl(e.standJahr) && e.standJahr < y ? e.standJahr : y - 1) : (e.betrag || 0), t = e.text || 'Ereignis';
        // Mit Monat: Buchung zum Monatsanfang, Zins/Rendite anteilig für die restlichen Monate. Ohne Monat: zum Jahresende
        const m = istZahl(e.monat) && e.monat >= 1 && e.monat <= 12 ? e.monat : null, anteil = m ? (13 - m) / 12 : 0;
        if (e.von && z[e.von]) { z[e.von].ereignisse -= b; z[e.von].verzinst -= b * anteil; z[e.von].details.push([t, -b, false, m]); }
        if (e.nach && z[e.nach]) { z[e.nach].ereignisse += b; z[e.nach].verzinst += b * anteil; z[e.nach].details.push([t, b, false, m]); }
      });
      // Kapitalentnahme: Einnahme-Positionen mit Quellkonto werden monatlich vom Konto abgezogen (anteilig verzinst)
      const jq = d.jahre[y] && d.jahre[y].ist ? 'ist' : 'plan', altAn = alternativAktiv(d);
      d.positionen.forEach(p => {
        const q = quelleFuer(p, y), g = gruppe(d, p.gruppe); if (!q || !z[q] || !g || g.richtung !== 'ein') return;
        const v = jq === 'plan' && altAn ? alternativWert(d, p, y) : wertAus(d, p, y, jq); if (!istZahl(v) || !v) return;
        z[q].ereignisse -= v; z[q].verzinst -= v * 6.5 / 12; z[q].details.push(['Entnahme: ' + p.name, -v, false, 'monatlich']);
      });
      if (V.ueberschussKonto && z[V.ueberschussKonto]) {
        const j = d.jahre[y], u = jahresSumme(d, y, j && j.ist ? 'ist' : 'plan', altAn);
        if (u.vollstaendig) { const w = r2(12 * Math.max(0, u.uebrigMonat - (d.einstellungen.giroReserve || 0))); z[V.ueberschussKonto].ueberschuss = w; }
      }
      V.konten.forEach(k => {
        const x = z[k.id];
        if (!regelKonto(k)) { s[k.id] = wert(k, y); x.plan = true; return; }
        const spar = 12 * ((k.sparrate && istZahl(k.sparrate[y])) ? k.sparrate[y] : 0);
        if (x.anfang == null && !x.rentenpunkte && !x.ereignisse && !spar && !x.ueberschuss) { s[k.id] = null; return; }
        const basis = x.anfang || 0;
        x.satz = kontoSatz(d, k, y); // Sparrate zum Monatsanfang: im Mittel 6,5 von 12 Monaten verzinst
        x.rendite = r2((basis + x.verzinst + spar * 6.5 / 12) * x.satz); x.sparrate = r2(spar);
        s[k.id] = r2(basis + x.rentenpunkte + x.rendite + x.sparrate + x.ueberschuss + x.ereignisse);
      });
      stand[y] = s; zerlegung[y] = z;
    }
    const wertR = { start, stand, zerlegung };
    rechenCache = { sig, wert: wertR };
    return wertR;
  }
  // Planwert eines Kontos: aus der Rechnung (Regelkonten nach dem Startjahr), sonst eingetragener Wert
  function kontoPlan(d, k, jahr) {
    if (regelKonto(k)) { const R = vermoegenRechnung(d); if (R && jahr > R.start) { const v = R.stand[jahr] && R.stand[jahr][k.id]; return istZahl(v) ? v : null; } }
    return wert(k, jahr);
  }
  function kontoIst(d, k, jahr) { const j = d.jahre[jahr]; const v = j && j.vermoegen && j.vermoegen.werte[k.id]; return istZahl(v) ? v : null; }
  // Stand eines Kontos: im abgeschlossenen Jahr das Ist, sonst der Plan
  function kontoStand(d, k, jahr) { const i = kontoIst(d, k, jahr); return i != null ? i : kontoPlan(d, k, jahr); }
  function vermoegenJahre(d) {
    const s = new Set(jahresListe(d));
    d.vermoegen.konten.forEach(k => Object.keys(k.werte).forEach(y => { if (istZahl(k.werte[y])) s.add(+y); }));
    Object.keys(d.jahre).forEach(y => { if (d.jahre[y].vermoegen) s.add(+y); });
    return [...s].sort((a, b) => a - b);
  }
  function vermoegenSumme(d, jahr, quelle) {
    let summe = 0, depot = 0, mit = 0;
    d.vermoegen.konten.forEach(k => {
      const v = quelle === 'plan' ? kontoPlan(d, k, jahr) : quelle === 'excel' ? wert(k, jahr) : quelle === 'ist' ? kontoIst(d, k, jahr) : kontoStand(d, k, jahr);
      if (v == null) return; mit++; summe += v; if (k.depotwert) depot += v;
    });
    return { summe: r2(summe), depot: r2(depot), vollstaendig: mit > 0 };
  }
  function kontoRendite(d, k) { return istZahl(k.rendite) ? k.rendite : (d.vermoegen.rendite || 0) * (istZahl(k.renditeFaktor) ? k.renditeFaktor : 1); }
  // Folgejahre eines Kontos nach Ist-Abweichung: 'differenz' verschiebt um dieselbe Differenz,
  // 'rendite' verschiebt um die Differenz samt Rendite (Zinseszins auf die Abweichung)
  function kontoFolgejahre(d, k, jahr, plan, ist, modus) {
    const diff = ist - (plan || 0), r = kontoRendite(d, k), geaendert = [];
    Object.keys(k.werte).map(Number).filter(y => y > jahr && istZahl(k.werte[y])).sort((a, b) => a - b).forEach(y => {
      const f = modus === 'rendite' ? Math.pow(1 + r, y - jahr) : 1;
      k.werte[y] = r2(k.werte[y] + diff * f); geaendert.push(y);
    });
    return geaendert;
  }
  const kaeufeJahr = (d, jahr) => d.vermoegen.rentenpunkte.kaeufe.filter(x => x.jahr === jahr);
  function rentenpunkteSumme(d, bis) {
    const rp = d.vermoegen.rentenpunkte; let betrag = 0, punkte = 0, erstattung = 0;
    rp.kaeufe.filter(x => bis == null || x.jahr <= bis).forEach(x => { betrag += x.betrag || 0; punkte += x.punkte || 0; erstattung += x.erstattung || 0; });
    return { betrag: r2(betrag), punkte: Math.round(punkte * 1e4) / 1e4, erstattung: r2(erstattung), netto: r2(betrag - erstattung), renteMonat: istZahl(rp.rentenwert) ? r2(punkte * rp.rentenwert) : null };
  }
  // Prognose der Rentenpunkte bei Rentenbeginn: (Auskunft + gekaufte + weitere Beitragspunkte) × (1 − Abschlag)
  // alt = true: Szenario mit eigenen Beitragspunkten und optional eigenem Rentenbeginn/Abschlag (alternativ.rente)
  // heute: aktuelles Jahr für die nominale Rente bei Rentenbeginn (Rentenwert mit Inflation fortgeschrieben)
  function rentenpunktePrognose(d, alt, heute) {
    const rp = d.vermoegen.rentenpunkte, p4 = v => Math.round(v * 1e4) / 1e4, ar = alt ? (alternativ(d).rente || {}) : {};
    const pr = Object.assign({}, rp.prognose, istZahl(ar.zieljahr) ? { zieljahr: ar.zieljahr } : {}, istZahl(ar.abschlagMonate) ? { abschlagMonate: ar.abschlagMonate } : {});
    const gekauft = rentenpunkteSumme(d, istZahl(pr.zieljahr) ? pr.zieljahr : null).punkte;
    const weitere = (pr.weitere || []).filter(x => alt || !x.alternativ).reduce((t, x) => t + (istZahl(x.punkte) ? x.punkte : 0), 0);
    const vor = (pr.auskunft || 0) + gekauft + weitere;
    const abschlag = Math.min(1, Math.max(0, (pr.abschlagMonate || 0) * (pr.abschlagProzent || 0)));
    const summe = vor * (1 - abschlag);
    const renteMonat = istZahl(rp.rentenwert) ? r2(summe * rp.rentenwert) : null;
    let faktor = null;
    // Dynamisierung des Rentenwerts: pr.dynamik = { art: 'inflation' | 'prozent' | 'inflationPlus', prozent } (Standard: Inflation)
    const dy = rp.prognose.dynamik || {}, dp = istZahl(dy.prozent) ? dy.prozent : 0;
    // Basisjahr: Jahr, für das der eingetragene Rentenwert gilt (rp.rentenwertJahr), sonst das aktuelle Jahr
    const basis = istZahl(rp.rentenwertJahr) ? rp.rentenwertJahr : heute;
    if (istZahl(basis) && istZahl(pr.zieljahr)) { faktor = 1; for (let y = basis + 1; y <= pr.zieljahr + 1; y++) faktor *= 1 + (dy.art === 'prozent' ? dp : dy.art === 'inflationPlus' ? inflation(d, y) + dp : inflation(d, y)); }
    return { zieljahr: pr.zieljahr, abschlagMonate: pr.abschlagMonate || 0, auskunft: pr.auskunft, gekauft, weitere: p4(weitere), vorAbschlag: p4(vor), abschlag, summe: p4(summe), renteMonat, renteNominal: renteMonat != null && faktor != null ? r2(renteMonat * faktor) : null, faktor, basisJahr: istZahl(basis) ? basis : null };
  }
  // Laufende Prognose der Kontostände zum 31.12. (monatlicher Check, wie die „Dezember Prognose“ im Excel)
  // Änderung in Prozent von alt nach neu (Anteil, 0.05 = 5 %); ohne Basis oder bei alt = 0: null. Basis ist der Betrag von alt (auch bei Negativposten).
  function prozentAenderung(alt, neu) { return istZahl(alt) && istZahl(neu) && Math.abs(alt) > 0.005 ? (neu - alt) / Math.abs(alt) : null; }
  function vermoegenPrognose(d, jahr) {
    const vp = (d.jahre[jahr] && d.jahre[jahr].vermoegenPrognose) || { werte: {} };
    return { datum: vp.datum || null, konten: d.vermoegen.konten.map(k => ({ id: k.id, name: k.name, plan: kontoPlan(d, k, jahr), prognose: istZahl(vp.werte[k.id]) ? vp.werte[k.id] : null, rechner: (vp.rechner && vp.rechner[k.id]) || null, geaendert: (vp.geaendert && vp.geaendert[k.id]) || null })) };
  }
  // Rechner für den Stand zum 31.12.: aktueller Wert + restliche Sparraten + Rendite/Zins der Restmonate ± ausstehende Buchungen.
  // Buchungen kommen aus der Zerlegung der Jahresrechnung; mit Monat zählt nur, was nach dem Stichtag liegt.
  function restjahrRechner(d, kontoId, jahr, stichtag) {
    const k = konto(d, kontoId); if (!k) return null;
    // rest: genaue Restlaufzeit in Monaten ab dem Stichtag (für den aktuellen Wert);
    // r: Monatsanfänge nach dem Stichtag (Sparraten, Entnahmen, Buchungen mit Monat). Der laufende Monat steckt schon im aktuellen Wert.
    const mv = Math.min(12, Math.max(0, monateVergangen(stichtag))), rest = 12 - mv, m0 = Math.min(12, Math.floor(mv) + 1), r = 12 - m0;
    const regel = !!regelKonto(k), satz = regel ? kontoSatz(d, k, jahr) : 0;
    // Zinskonten schreiben monatlich gut: der laufende Monat zählt voll
    const zeit = regel && k.regel.art === 'zins' ? 12 - Math.floor(mv) : rest;
    const s = regel && k.sparrate && istZahl(k.sparrate[jahr]) ? k.sparrate[jahr] : 0;
    const R = vermoegenRechnung(d), z = R && R.zerlegung[jahr] && R.zerlegung[jahr][kontoId];
    const posten = [];
    if (z) {
      z.details.forEach(([text, b, vor, m], i) => {
        if (!b) return;
        if (m === 'monatlich') { const teil = b * r / 12; if (teil) posten.push({ id: 'd' + i, text: text + ` (${r} Monate)`, betrag: r2(teil), zins: r2(b / 12 * satz * r * (r + 1) / 24), wann: 'monatlich' }); return; }
        if (istZahl(m)) { if (m > m0) posten.push({ id: 'd' + i, text, betrag: r2(b), zins: r2(b * satz * (13 - m) / 12), wann: 'ab Monat ' + m }); return; }
        if (m === 'ohne') { posten.push({ id: 'd' + i, text, betrag: r2(b), zins: 0, wann: 'ohne Zins' }); return; }
        if (!vor) posten.push({ id: 'd' + i, text, betrag: r2(b), zins: 0, wann: 'Jahresende' });
      });
      if (z.ueberschuss) posten.push({ id: 'ue', text: 'Überschuss', betrag: r2(z.ueberschuss), zins: 0, wann: 'Jahresende' });
    }
    return { konto: k.name, regel, satz, restMonate: r, restZeit: zeit, monatlich: zeit !== rest, sparrateMonat: s, sparrate: r2(s * r), zinsSparrate: r2(s * satz * r * (r + 1) / 24), posten };
  }
  function restjahrErgebnis(x, aktuell, betrag, aus) {
    const a = aktuell || 0, zinsA = r2(a * x.satz * x.restZeit / 12);
    let e = a + zinsA + x.sparrate + x.zinsSparrate;
    x.posten.forEach(p => { if (!aus || !aus.has(p.id)) e += p.betrag + p.zins; });
    return { zinsAktuell: zinsA, ergebnis: r2(e + (betrag || 0)) };
  }
  function vermoegenPrognoseSetzen(d, jahr, kontoId, wert, datum) {
    sperreBei(d, jahr);
    const j = d.jahre[jahr] || (d.jahre[jahr] = {}), vp = j.vermoegenPrognose || (j.vermoegenPrognose = { werte: {} });
    if (wert == null) delete vp.werte[kontoId]; else vp.werte[kontoId] = r2(wert);
    // Datum der letzten Änderung je Konto (vermoegenPrognose.geaendert)
    if (wert == null) { if (vp.geaendert) delete vp.geaendert[kontoId]; } else if (datum) (vp.geaendert || (vp.geaendert = {}))[kontoId] = datum;
    if (vp.geaendert && !Object.keys(vp.geaendert).length) delete vp.geaendert;
    // eine direkt gesetzte Prognose passt nicht mehr zu früheren Rechner-Eingaben
    if (vp.rechner) { delete vp.rechner[kontoId]; if (!Object.keys(vp.rechner).length) delete vp.rechner; }
    if (Object.keys(vp.werte).length) vp.datum = datum; else delete j.vermoegenPrognose;
  }
  // Rechner-Ergebnis als Prognose übernehmen und die Eingaben dazu speichern (vermoegenPrognose.rechner[kontoId])
  function rechnerUebernehmen(d, jahr, kontoId, eingaben, stichtag, heute) {
    const x = restjahrRechner(d, kontoId, jahr, stichtag); if (!x) return { fehler: 'Konto nicht gefunden.' };
    const aktuell = istZahl(eingaben.aktuell) ? eingaben.aktuell : null; if (aktuell == null) return { fehler: 'Bitte den aktuellen Wert eintragen.' };
    const betragE = istZahl(eingaben.betrag) ? eingaben.betrag : null, aus = [...(eingaben.aus || [])];
    vermoegenPrognoseSetzen(d, jahr, kontoId, restjahrErgebnis(x, aktuell, betragE, new Set(aus)).ergebnis, heute);
    const vp = d.jahre[jahr].vermoegenPrognose, r = { datum: heute, aktuell: r2(aktuell) };
    if (betragE != null) r.betrag = r2(betragE); if (aus.length) r.aus = aus;
    (vp.rechner || (vp.rechner = {}))[kontoId] = r;
    return {};
  }
  function rechnerEingaben(d, jahr, kontoId) { const vp = d.jahre[jahr] && d.jahre[jahr].vermoegenPrognose; return (vp && vp.rechner && vp.rechner[kontoId]) || null; }
  function vermoegenAbschlussVorschlag(d, jahr) {
    const ent = (d.jahre[jahr] && d.jahre[jahr].entwurfVermoegen) || {};
    const konten = d.vermoegen.konten.map(k => {
      const plan = kontoPlan(d, k, jahr), e = ent[k.id] || {};
      const vp = d.jahre[jahr] && d.jahre[jahr].vermoegenPrognose, prog = vp && istZahl(vp.werte[k.id]) ? vp.werte[k.id] : null;
const ist = e.ist !== undefined ? e.ist : prog != null ? prog : plan;
      return { id: k.id, name: k.name, plan, prognose: prog, regel: regelKonto(k), ist, fort: e.fort || 'nein', bestaetigt: e.ist !== undefined,
        abweichung: !regelKonto(k) && plan != null && ist != null && Math.abs(ist - plan) > 0.005 };
    });
    const kaeufe = kaeufeJahr(d, jahr).map(x => { const e = ent[x.id] || {}; return Object.assign({}, x, { betrag: e.betrag !== undefined ? e.betrag : x.betrag, punkte: e.punkte !== undefined ? e.punkte : x.punkte, erstattung: e.erstattung !== undefined ? e.erstattung : x.erstattung, planBetrag: x.betrag, planPunkte: x.punkte, bestaetigt: e.betrag !== undefined || e.punkte !== undefined || e.erstattung !== undefined }); });
    return { konten, kaeufe };
  }
  function vermoegenAbschliessen(d, jahr, v, datum, folge) {
    const j = d.jahre[jahr] || (d.jahre[jahr] = {});
    const werte = {}, plan = {};
    d.vermoegen.konten.forEach(k => { const p = kontoPlan(d, k, jahr); if (p != null) plan[k.id] = p; });
    (v.konten || []).forEach(e => {
      const k = konto(d, e.id); if (!k || !istZahl(e.ist)) return;
      werte[k.id] = r2(e.ist);
      // Beim erneuten Abschluss (nach Wiederöffnen) zählt nur die Änderung gegenüber dem früheren Ist
      const frueher = j.vermoegen && j.vermoegen.werte[k.id];
      const p = istZahl(frueher) ? frueher : j.vermoegenPlan ? j.vermoegenPlan.werte[k.id] : plan[k.id];
      if (!regelKonto(k) && e.fortschreiben && e.fortschreiben !== 'nein' && istZahl(p) && p !== e.ist) folge['konto:' + k.id] = kontoFolgejahre(d, k, jahr, p, e.ist, e.fortschreiben);
    });
    (v.kaeufe || []).forEach(e => {
      const x = d.vermoegen.rentenpunkte.kaeufe.find(y => y.id === e.id); if (!x) return;
      ['betrag', 'punkte', 'erstattung'].forEach(f => { if (istZahl(e[f])) x[f] = f === 'punkte' ? Math.round(e[f] * 1e4) / 1e4 : r2(e[f]); });
      x.ist = true;
    });
    if (!j.vermoegenPlan) j.vermoegenPlan = { datum, werte: plan };
    j.vermoegen = { datum, werte };
    delete j.entwurfVermoegen;
  }
  function kontoAnlegen(d, name) { const k = { id: neueId('k'), name: norm(name) || 'Neues Konto', notiz: '', depotwert: false, werte: {}, textwerte: {}, regel: { art: 'plan' }, sparrate: {} }; d.vermoegen.konten.push(k); return k; }
  function kontoLoeschen(d, id) { d.vermoegen.konten = d.vermoegen.konten.filter(k => k.id !== id); }
  function kaufSpeichern(d, x) {
    const rp = d.vermoegen.rentenpunkte;
    if (!istZahl(x.jahr)) throw new Error('Bitte ein Jahr angeben.');
    const n = { id: x.id || neueId('r'), jahr: x.jahr, text: norm(x.text), betrag: istZahl(x.betrag) ? r2(x.betrag) : 0, punkte: istZahl(x.punkte) ? Math.round(x.punkte * 1e4) / 1e4 : 0, erstattung: istZahl(x.erstattung) ? r2(x.erstattung) : 0, notiz: norm(x.notiz) };
    const i = rp.kaeufe.findIndex(y => y.id === n.id);
    if (i >= 0) { if (rp.kaeufe[i].ist) n.ist = true; rp.kaeufe[i] = n; } else rp.kaeufe.push(n);
    rp.kaeufe.sort((a, b) => a.jahr - b.jahr);
    return n;
  }
  function kaufLoeschen(d, id) { const rp = d.vermoegen.rentenpunkte; rp.kaeufe = rp.kaeufe.filter(x => x.id !== id); }

  function jahrOeffnen(d, jahr) {
    if (letztesAbgeschlossen(d) !== jahr) throw new Error('Nur das zuletzt abgeschlossene Jahr kann wieder geöffnet werden.');
    d.jahre[jahr].status = 'laufend'; d.jahre[jahr].wiederGeoeffnet = new Date().toISOString().slice(0, 10);
  }
  function momentaufnahme(d, jahr) { const w = {}; d.positionen.forEach(p => { const v = wert(p, jahr); if (v != null) w[p.id] = v; }); return w; }

  // ---------- Neues Jahr planen ----------
  // Vergleich je Position: Vorjahr Ist (oder Plan), aktueller Plan, Vorschlag Ist + Inflation, Markierung
  function planungsVergleich(d, jahr) {
    const vj = jahr - 1, ein = d.einstellungen;
    const vjIst = !!(d.jahre[vj] && d.jahre[vj].ist);
    return d.positionen.filter(p => positionSichtbar(p, jahr)).map(p => {
      const basis = vjIst ? wertAus(d, p, vj, 'ist') : wert(p, vj);
      const plan = wert(p, jahr);
      const vorschlag = basis != null ? r2(basis * (1 + inflation(d, jahr))) : null;
      let markiert = false, grund = '';
      if (basis != null && plan != null) {
        const diff = plan - basis;
        if (Math.abs(diff) > ein.schwelleBetrag && Math.abs(diff) > Math.abs(basis) * ein.schwelleProzent) { markiert = true; grund = diff > 0 ? 'höher als Vorjahr' : 'niedriger als Vorjahr'; }
      } else if (basis != null && basis !== 0 && plan == null) { markiert = true; grund = 'Vorjahr mit Wert, kein Plan'; }
      else if (basis == null && plan != null && plan !== 0) { grund = 'neu'; }
      const rg = regelFuer(d, p, jahr);
      return { id: p.id, gruppe: p.gruppe, name: p.name, basis, basisArt: vjIst ? 'ist' : 'plan', plan, vorschlag, markiert, grund, formel: !!(rg && rg.art === 'formel') };
    });
  }
  // Abweichungen des aktuellen Plans vom festgeschriebenen Plan-Stand eines offenen Jahres (z. B. nach einer Korrektur)
  function planStandAbweichungen(d, jahr) {
    const j = d.jahre[jahr];
    if (!j || !j.planStand || j.status === 'abgeschlossen') return [];
    return d.positionen.filter(p => positionSichtbar(p, jahr) || istZahl(j.planStand.werte[p.id])).map(p => {
      const st = istZahl(j.planStand.werte[p.id]) ? j.planStand.werte[p.id] : null, pl = wert(p, jahr);
      return { id: p.id, gruppe: p.gruppe, name: p.name, stand: st, plan: istZahl(pl) ? pl : null };
    }).filter(x => (x.stand == null) !== (x.plan == null) || (x.stand != null && Math.abs(x.stand - x.plan) > 0.005));
  }
  // Übernimmt den aktuellen Plan in den Plan-Stand, nur für die abweichenden Positionen; das Datum der Festschreibung bleibt
  function planStandAbgleichen(d, jahr, datum) {
    const l = planStandAbweichungen(d, jahr); if (!l.length) return [];
    const st = d.jahre[jahr].planStand;
    l.forEach(x => { if (x.plan == null) delete st.werte[x.id]; else st.werte[x.id] = x.plan; });
    st.korrigiert = datum;
    return l;
  }
  function planFestschreiben(d, jahr, datum) {
    const j = d.jahre[jahr] || (d.jahre[jahr] = {});
    if (j.status === 'abgeschlossen') throw new Error('Das Jahr ist abgeschlossen.');
    j.planStand = { datum, werte: momentaufnahme(d, jahr) }; j.status = 'laufend';
    return j.planStand;
  }

  // ---------- Positionen ----------
  function positionAnlegen(d, gruppeId, name) {
    const p = { id: neueId('p'), name: norm(name) || 'Neue Position', gruppe: gruppeId, notiz: '', werte: {}, textwerte: {} };
    const letzte = d.positionen.map((x, i) => x.gruppe === gruppeId ? i : -1).filter(i => i >= 0).pop();
    if (letzte == null) d.positionen.push(p); else d.positionen.splice(letzte + 1, 0, p);
    return p;
  }
  // Ausblenden: Position verschwindet ab dem ersten offenen Jahr, abgeschlossene Jahre behalten sie
  const positionSichtbar = (p, jahr) => !istZahl(p.ausgeblendetAb) || jahr < p.ausgeblendetAb;
  function erstesOffenesJahr(d) {
    const abg = Object.keys(d.jahre).filter(y => d.jahre[y].status === 'abgeschlossen').map(Number);
    if (abg.length) return Math.max(...abg) + 1;
    const l = jahresListe(d); return l.length ? l[0] : new Date().getFullYear();
  }
  function positionIstJahre(d, id) { return Object.keys(d.jahre).filter(y => d.jahre[y].ist && istZahl(d.jahre[y].ist.werte[id])).map(Number); }
  function positionAusblenden(d, id) {
    const p = position(d, id); if (!p) return null;
    const ab = erstesOffenesJahr(d);
    Object.keys(p.werte).forEach(y => { if (+y >= ab) delete p.werte[y]; });
    p.ausgeblendetAb = ab; return ab;
  }
  function positionEinblenden(d, id) { const p = position(d, id); if (p) delete p.ausgeblendetAb; }
  function positionLoeschen(d, id) {
    d.positionen = d.positionen.filter(p => p.id !== id);
    PROTOKOLLE.forEach(a => { Object.keys(d.zuordnung[a]).forEach(k => { if (d.zuordnung[a][k] === id) delete d.zuordnung[a][k]; }); (d.protokolle[a] || []).forEach(e => { if (e.position === id) delete e.position; }); });
  }

  // ---------- Erneuter Import: IDs aus dem alten Stand übernehmen (gleiche Gruppe und gleicher Name) ----------
  // So bleiben Ist-Werte, Plan-Stände und Zuordnungen gültig, wenn der Plan neu importiert wird.
  function idsAngleichen(alt, neu) {
    const gAlt = {}; alt.gruppen.forEach(g => gAlt[g.name] = g.id);
    const gMap = {}; neu.gruppen.forEach(g => { if (gAlt[g.name]) { gMap[g.id] = gAlt[g.name]; g.id = gAlt[g.name]; } });
    const pAlt = {}; alt.positionen.forEach(p => pAlt[p.gruppe + '|' + p.name] = p.id);
    const pMap = {};
    neu.positionen.forEach(p => { if (gMap[p.gruppe]) p.gruppe = gMap[p.gruppe]; const id = pAlt[p.gruppe + '|' + p.name]; if (id) { pMap[p.id] = id; p.id = id; } });
    PROTOKOLLE.forEach(a => {
      Object.keys(neu.zuordnung[a]).forEach(k => { const v = neu.zuordnung[a][k]; if (pMap[v]) neu.zuordnung[a][k] = pMap[v]; });
      (neu.protokolle[a] || []).forEach(e => { if (e.position && pMap[e.position]) e.position = pMap[e.position]; });
    });
    const kAlt = {}; ((alt.vermoegen && alt.vermoegen.konten) || []).forEach(k => kAlt[k.name] = k.id);
    const kMap = {}, NV = neu.vermoegen;
    ((NV && NV.konten) || []).forEach(k => { if (kAlt[k.name] && kAlt[k.name] !== k.id) { kMap[k.id] = kAlt[k.name]; k.id = kAlt[k.name]; } });
    // Verweise auf Konten (Ereignisse, Überschuss, Rentenpunkte) mit umbenennen
    if (NV && Object.keys(kMap).length) {
      const um = id => (id && kMap[id]) || id;
      (NV.ereignisse || []).forEach(e => { e.von = um(e.von); e.nach = um(e.nach); });
      NV.ueberschussKonto = um(NV.ueberschussKonto);
      if (NV.rentenpunkte) { NV.rentenpunkte.vonKonto = um(NV.rentenpunkte.vonKonto); NV.rentenpunkte.erstattungKonto = um(NV.rentenpunkte.erstattungKonto); }
    }
    return pMap;
  }
  // Neuer Plan aus dem Import, bisherige Jahresstände, Einstellungen und eigene Zuordnungen bleiben
  function planErsetzen(alt, neu) {
    idsAngleichen(alt, neu);
    const d = JSON.parse(JSON.stringify(alt));
    d.gruppen = neu.gruppen; d.positionen = neu.positionen; d.protokolle = neu.protokolle;
    // In der App gesetzte Quellkonten (Kapitalentnahme) bleiben erhalten
    d.positionen.forEach(p => { const a = alt.positionen.find(x => x.id === p.id); if (a && a.quelle && !p.quelle) p.quelle = a.quelle; });
    d.einstellungen.inflation = Object.assign({}, alt.einstellungen.inflation, neu.einstellungen.inflation);
    d.einstellungen.jahre = { von: Math.min(alt.einstellungen.jahre.von || 9999, neu.einstellungen.jahre.von), bis: Math.max(alt.einstellungen.jahre.bis || 0, neu.einstellungen.jahre.bis) };
    PROTOKOLLE.forEach(a => { d.zuordnung[a] = Object.assign({}, neu.zuordnung[a], alt.zuordnung[a]); Object.keys(d.zuordnung[a]).forEach(k => { if (!position(d, d.zuordnung[a][k])) delete d.zuordnung[a][k]; }); });
    // Vermögen: Konten mit gleichem Namen behalten ihre ID (Ist-Stände bleiben gültig),
    // Rentenpunkte-Käufe abgeschlossener Jahre bleiben, die übrigen kommen aus dem Import
    vermoegenUebernehmen(d, neu);
    d.importe = (alt.importe || []).concat(neu.importe || []);
    return d;
  }
  // Nur das Vermögen aus einem Import übernehmen (Plan und Protokolle bleiben). Ändert d direkt.
  function vermoegenUebernehmen(d, neu) {
    const alt = { vermoegen: JSON.parse(JSON.stringify(d.vermoegen)) };
    if (neu.vermoegen && neu.vermoegen.konten.length) {
      d.vermoegen.konten = neu.vermoegen.konten;
      // Nur in der App gesetzt: Anzeige im Kurzreport vom bisherigen Konto übernehmen (über die ID, sonst den Namen)
      d.vermoegen.konten.forEach(k => {
        const a = alt.vermoegen.konten.find(x => x.id === k.id) || alt.vermoegen.konten.find(x => klein(x.name) === klein(k.name));
        if (a && a.kurzreport) k.kurzreport = a.kurzreport;
      });
      ['rendite', 'zinssatz', 'ueberschussKonto', 'ereignisse', 'rechnung'].forEach(f => { d.vermoegen[f] = neu.vermoegen[f]; });
      ['vonKonto', 'erstattungKonto'].forEach(f => { d.vermoegen.rentenpunkte[f] = neu.vermoegen.rentenpunkte[f]; });
      const ist = alt.vermoegen.rentenpunkte.kaeufe.filter(x => x.ist), istJahre = new Set(ist.map(x => x.jahr));
      d.vermoegen.rentenpunkte.kaeufe = ist.concat(neu.vermoegen.rentenpunkte.kaeufe.filter(x => !istJahre.has(x.jahr))).sort((a, b) => a.jahr - b.jahr);
      if (istZahl(neu.vermoegen.rentenpunkte.rentenwert)) d.vermoegen.rentenpunkte.rentenwert = neu.vermoegen.rentenpunkte.rentenwert;
      const np = neu.vermoegen.rentenpunkte.prognose;
      if (np && (istZahl(np.auskunft) || (np.weitere || []).length)) d.vermoegen.rentenpunkte.prognose = np;
    }
    return d;
  }

  // ---------- Vergleich zweier Datenstände (erneuter Import) ----------
  function unterschiede(alt, neu) {
    const l = [];
    const key = p => p.gruppeName + '|' + p.name;
    const index = d => { const m = {}; d.positionen.forEach(p => { const g = gruppe(d, p.gruppe); m[key({ gruppeName: g ? g.name : '', name: p.name })] = p; }); return m; };
    const a = index(alt), n = index(neu);
    Object.keys(n).forEach(k => {
      if (!a[k]) { l.push({ art: 'neu', position: k.replace('|', ' · ') }); return; }
      const jahre = new Set([...Object.keys(a[k].werte), ...Object.keys(n[k].werte)]);
      jahre.forEach(y => { const va = wert(a[k], y), vn = wert(n[k], y); if ((va == null) !== (vn == null) || (va != null && Math.abs(va - vn) > 0.005)) l.push({ art: 'wert', position: k.replace('|', ' · '), jahr: +y, alt: va, neu: vn }); });
    });
    Object.keys(a).forEach(k => { if (!n[k]) l.push({ art: 'fehlt', position: k.replace('|', ' · ') }); });
    const ka = {}; ((alt.vermoegen && alt.vermoegen.konten) || []).forEach(k => ka[k.name] = k);
    ((neu.vermoegen && neu.vermoegen.konten) || []).forEach(k => {
      const a = ka[k.name], name = 'Vermögen · ' + k.name;
      if (!a) { l.push({ art: 'neu', position: name }); return; }
      new Set([...Object.keys(a.werte), ...Object.keys(k.werte)]).forEach(y => { const va = wert(a, y), vn = wert(k, y); if ((va == null) !== (vn == null) || (va != null && Math.abs(va - vn) > 0.005)) l.push({ art: 'wert', position: name, jahr: +y, alt: va, neu: vn }); });
    });
    PROTOKOLLE.forEach(art => { const na = (alt.protokolle[art] || []).length, nn = (neu.protokolle[art] || []).length; if (na !== nn) l.push({ art: 'protokoll', protokoll: art, alt: na, neu: nn }); });
    return l;
  }


  // ---------- Eingaben der Oberfläche ----------
  // Alles, was rechnet, prüft, entscheidet oder Daten ändert, steht hier und nicht in der Oberfläche.
  // So nutzen die Web-App und eine spätere native App dieselbe Logik.
  // Ergebnis der Setz-Funktionen: {} bei Erfolg, { fehler } bei ungültiger Eingabe (nichts geändert),
  // { frage } wenn eine Rückfrage nötig ist (nichts geändert; erneut aufrufen mit o.antwort = true/false).
  const FEHLER_ZAHL = 'Bitte eine Zahl eingeben.';
  // Deutsche Zahleneingabe lesen: Zahl, null (leer) oder NaN (ungültig)
  function zahl(s) {
    s = String(s == null ? '' : s).trim().replace(/\s|€/g, ''); if (!s) return null;
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
    const n = Number(s); return isFinite(n) ? n : NaN;
  }
  // Betrag in der angezeigten Einheit lesen und als Jahreswert liefern
  // Beträge und Zählerstände: Punkte als Tausendertrenner („110.173“, „1.234.567“, „-2.500“), wenn kein Komma
  // vorkommt und nach jedem Punkt genau drei Ziffern folgen. Sonst wie zahl(). Nicht für Prozente, Punkte oder Liter,
  // wo „26.375“ ein Dezimalwert ist
  function betrag(s) {
    const t = String(s == null ? '' : s).trim().replace(/\s|€/g, '');
    if (/^[+-]?\d{1,3}(\.\d{3})+$/.test(t)) return Number(t.replace(/\./g, ''));
    return zahl(s);
  }
  function jahresBetrag(s, einheit) { const n = betrag(s); return n == null || isNaN(n) ? n : r2(einheit === 'monat' ? n * 12 : n); }
  const ungueltig = v => typeof v === 'number' && isNaN(v);

  // Positionseditor: einzelne Felder
  function positionSetzen(d, id, feld, eingabe, o) {
    o = o || {}; const p = position(d, id); if (!p) return {};
    if (feld === 'name') p.name = norm(eingabe) || p.name;
    else if (feld === 'notiz') p.notiz = String(eingabe || '').trim();
    else if (feld === 'quelle') { if (eingabe) p.quelle = eingabe; else delete p.quelle; }
    else if (feld === 'quelleAb') { (p.quelleAb = p.quelleAb || {})[o.jahr] = eingabe || ''; }
    else if (feld === 'altwert') { const v = jahresBetrag(eingabe, o.einheit); if (ungueltig(v)) return { fehler: FEHLER_ZAHL }; p.alt = p.alt || {}; if (v == null) delete p.alt[o.jahr]; else p.alt[o.jahr] = v; if (p.altFormel) { delete p.altFormel[o.jahr]; if (!Object.keys(p.altFormel).length) delete p.altFormel; } if (!hatAlternativ(p)) delete p.alt; }
    else if (feld === 'verteilung') { if (eingabe) p.verteilung = eingabe; else delete p.verteilung; }
    else if (feld === 'gruppe') { p.gruppe = eingabe; d.positionen = d.positionen.filter(x => x !== p); const i = d.positionen.map(x => x.gruppe).lastIndexOf(p.gruppe); d.positionen.splice(i + 1, 0, p); }
    else if (feld === 'wert') { const v = jahresBetrag(eingabe, o.einheit); if (ungueltig(v)) return { fehler: FEHLER_ZAHL }; if (v == null) delete p.werte[o.jahr]; else p.werte[o.jahr] = v; return { wert: v }; }
    return {};
  }
  function quelleNeu(d, id, jahr) { const p = position(d, id); if (!p || !jahr) return; (p.quelleAb = p.quelleAb || {})[jahr] = quelleFuer(p, +jahr) || ''; }
  function quelleWeg(d, id, jahr) { const p = position(d, id); if (!p || !p.quelleAb) return; delete p.quelleAb[jahr]; if (!Object.keys(p.quelleAb).length) delete p.quelleAb; }
  // Planwert eines Jahres direkt setzen (Folgejahr vorbereiten)
  function planWertSetzen(d, id, jahr, eingabe, einheit) {
    const p = position(d, id); if (!p) return {}; const v = typeof eingabe === 'number' ? eingabe : jahresBetrag(eingabe, einheit);
    const rg = regelFuer(d, p, jahr);
    if (rg && rg.art === 'formel') return { fehler: `„${p.name}“ wird ${jahr} per Formel berechnet. Ändern in der Planung an der Position.` };
    if (ungueltig(v)) return { fehler: FEHLER_ZAHL }; if (v == null) delete p.werte[jahr]; else p.werte[jahr] = v;
    // Abhängige Formeln sofort nachrechnen, damit die Seite stimmige Werte zeigt
    const formeln = formelnNach(d, p.id);
    return formeln.length ? { meldung: 'Neu berechnet: ' + formeln.join(', '), formeln } : {};
  }
  // Formeln anderer Positionen nach einer Änderung nachrechnen; liefert deren Namen
  function formelnNach(d, ohneId) { return formelnRechnen(d).filter(x => x.id !== ohneId).map(x => x.name); }

  // Nach einer Wertänderung im Positionseditor: Folgejahre nach der gespeicherten Regel anpassen oder Regel teilen.
  // o: { nurJahr, einheit, antwort }. Ergebnis: { frage } | { meldung, formeln, neuZeichnen }
  function wertNachRegel(d, id, y, v, o) {
    o = o || {}; const p = position(d, id); if (!p) return {};
    const r = regelFuer(d, p, y);
    if (!r) return { formeln: formelnNach(d, p.id) };
    if (r.art === 'formel' && !o.nurJahr) {
      if (o.antwort === undefined) return { frage: `${y} wird per Formel berechnet. Formel für ${y} aussetzen, damit dein Wert stehen bleibt?` };
      let meldung;
      if (o.antwort) { regelTeilen(d, p, y); meldung = `Formel für ${y} ausgesetzt`; } else { regelRechnen(d, p, r, y); meldung = 'Wert wieder aus der Formel berechnet'; }
      return { meldung, formeln: formelnNach(d, p.id), neuZeichnen: true };
    }
    if (o.nurJahr) { regelTeilen(d, p, y); return { formeln: formelnNach(d, p.id), neuZeichnen: true, meldung: `Regel bei ${y} geteilt, Folgejahre unverändert` }; }
    if (v == null || y >= regelEnde(d, r) || r.ausfuehrung === 'manuell') return {};
    if (r.ausfuehrung === 'frage') {
      if (o.antwort === undefined) return { frage: `Folgejahre ${y + 1} bis ${regelEnde(d, r)} nach der Regel „${regelText(r, d, o.einheit)}“ anpassen?` };
      if (!o.antwort) return {};
    }
    const g = regelNachWert(d, p, y);
    return { formeln: formelnNach(d, p.id), neuZeichnen: true, meldung: g.length ? `${g[0]}–${g[g.length - 1]} nach Regel angepasst (noch nicht gespeichert)` : null };
  }

  // „Anwenden“ im Positionseditor: Werte ab einem Jahr fortschreiben, Regel oder Formel speichern, Szenario setzen.
  // e: { ziel: 'plan'|'alt', ab, bis ('' = Planende), abMonat, bisMonat, art, startwert, prozent, ausf, grundArt, anteile: [{ position, anteil }], einheit }
  // o: { antwort } für die Rückfrage bei Überschneidungen. Ergebnis: { fehler } | { frage } | { meldung }
  function regelAnwenden(d, id, e, o) {
    o = o || {}; const p = position(d, id); if (!p) return {};
    const alt = e.ziel === 'alt', pr = zahl(e.prozent);
    // Rückfrage bei Überschneidung mit gespeicherten Regeln (erst an einer Kopie prüfen)
    const pruefen = neu => { if (o.antwort) return null; const probe = { regeln: (p.regeln || []).map(r => Object.assign({}, r)) }, hinw = regelSetzen(d, probe, neu); return hinw.length ? { frage: hinw.join('\n') + '\n\nFortfahren?' } : null; };
    if (!alt && e.art === 'formel') {
      const g = jahresBetrag(e.startwert, e.einheit); if (ungueltig(g)) return { fehler: 'Grundbetrag: bitte eine Zahl eingeben.' };
      const ga = e.grundArt;
      if (g != null && (ga === 'prozent' || ga === 'inflationPlus') && (pr == null || isNaN(pr))) return { fehler: 'Bitte den Satz für den Grundbetrag in „% pro Jahr“ eingeben.' };
      const anteile = [];
      for (const x of e.anteile || []) { const a = zahl(x.anteil); if (!x.position) continue; if (a == null || isNaN(a)) return { fehler: 'Bitte den Anteil in % eingeben.' }; anteile.push({ position: x.position, anteil: a / 100 }); }
      if (!anteile.length && g == null) return { fehler: 'Bitte einen Grundbetrag oder mindestens einen Anteil eingeben.' };
      if (formelKreis(d, p, anteile.map(a => a.position))) return { fehler: 'Kreisbezug: eine Quelle hängt selbst von dieser Position ab.' };
      const ab = +e.ab, offen = e.bis === '' || e.bis == null, bis = offen ? null : +e.bis; if (bis != null && bis < ab) return { fehler: '„Bis Jahr“ liegt vor „Ab Jahr“.' };
      const neu = { ab, bis, art: 'formel', anteile, grund: g != null ? { wert: g, art: ga, prozent: (pr || 0) / 100 } : null };
      const f = pruefen(neu); if (f) return f;
      regelSetzen(d, p, neu); formelnRechnen(d);
      return { meldung: `Formel ab ${ab} gesetzt (noch nicht gespeichert)` };
    }
    let v = jahresBetrag(e.startwert, e.einheit); if (ungueltig(v)) return { fehler: 'Bitte einen Startwert eingeben.' };
    const art = e.art;
    if ((art === 'prozent' || art === 'inflationPlus') && (pr == null || isNaN(pr))) return { fehler: art === 'prozent' ? 'Bitte % pro Jahr eingeben.' : 'Bitte die Abweichung zur Inflation in %-Punkten eingeben.' };
    // Leerer Startwert: auf dem Vorjahreswert aufbauen (ein Schritt der neuen Regel)
    if (v == null) {
      const a0 = +e.ab, vor = alt ? alternativWert(d, p, a0 - 1) : wert(p, a0 - 1);
      if (!istZahl(vor)) return { fehler: `Bitte einen Startwert eingeben (${a0 - 1} hat keinen Wert).` };
      const f = art === 'inflation' ? inflation(d, a0) : art === 'prozent' ? (pr || 0) / 100 : art === 'inflationPlus' ? inflation(d, a0) + (pr || 0) / 100 : 0;
      v = r2(vor * (1 + f));
    }
    const ab = +e.ab, offen = e.bis === '' || e.bis == null, bis = offen ? Math.max(ab, jahresListe(d).slice(-1)[0] || ab) : +e.bis; if (bis < ab) return { fehler: '„Bis Jahr“ liegt vor „Ab Jahr“.' };
    if (alt) {
      const m0 = +e.abMonat, m1 = +e.bisMonat; if (bis === ab && m1 < m0) return { fehler: '„Bis Monat“ liegt vor „Ab Monat“.' };
      alternativFortschreiben(d, p, ab, m0, v, art, (pr || 0) / 100, bis, m1);
      return { meldung: `Szenario ${ab} bis ${bis} gesetzt (noch nicht gespeichert)` };
    }
    const ausf = e.ausf || 'nein';
    if (ausf !== 'nein') {
      const neu = { ab, bis: offen ? null : bis, art, prozent: (pr || 0) / 100, ausfuehrung: ausf };
      const f = pruefen(neu); if (f) return f;
      regelSetzen(d, p, neu);
    }
    fortschreiben(d, p, ab, v, art, (pr || 0) / 100, bis); formelnRechnen(d);
    return { meldung: `Werte ${ab} bis ${offen ? 'Planende' : bis} gesetzt${ausf !== 'nein' ? ', Regel gemerkt' : ''} (noch nicht gespeichert)` };
  }
  // Regeln, die zu einem Jahr passen (im Abschluss: alle, die nach dem Jahr noch gelten)
  function regelnFuerJahr(d, p, jahr, imAbschluss) {
    const alle = p.regeln || [];
    return jahr ? alle.filter(r => imAbschluss ? regelEnde(d, r) > jahr : r.ab <= jahr && jahr <= regelEnde(d, r)) : alle;
  }
  function regelNachJahr(d, id, y) { const p = position(d, id); return !!(p && (p.regeln || []).some(r => regelEnde(d, r) > y)); }

  // ---------- Vermögen: Konten, Stufen, Ereignisse ----------
  function rechnungAnschalten(d, aktJahr) {
    const V = d.vermoegen, la = letztesVermoegenIst(d), jahre = vermoegenJahre(d).filter(y => V.konten.some(k => wert(k, y) != null));
    V.rechnung = { aktiv: true, ab: la != null ? la : Math.min(aktJahr - 1, jahre[jahre.length - 1] || aktJahr - 1) };
  }
  // Ergebnis: {} | { fehler } | { neuZeichnen }
  // Negativposten (Kredit, Schulden): ein ohne Vorzeichen eingetragener Stand wird negativ gespeichert,
  // weil die iPhone-Zahlentastatur kein Minus hat
  function negativStand(k, v) { return k && k.negativ && istZahl(v) && v > 0 ? -v : v; }
  function kontoSetzen(d, id, feld, eingabe, o) {
    o = o || {}; const k = konto(d, id); if (!k) return {};
    if (feld === 'name') k.name = norm(eingabe) || k.name;
    else if (feld === 'notiz') k.notiz = String(eingabe || '').trim();
    else if (feld === 'textwert') { const t = String(eingabe || '').trim(); k.textwerte = k.textwerte || {}; if (t) k.textwerte[o.jahr] = t; else delete k.textwerte[o.jahr]; }
    else if (feld === 'depotwert') k.depotwert = !!eingabe;
    else if (feld === 'negativ') {
      if (!eingabe) { delete k.negativ; return {}; }
      k.negativ = true;
      // Bisher positiv eingetragene Planstände offener Jahre auf Minus setzen; abgeschlossene Jahre bleiben
      const n = Object.keys(k.werte || {}).filter(y => istZahl(k.werte[y]) && k.werte[y] > 0 && !jahrGesperrt(d, +y));
      n.forEach(y => { k.werte[y] = -k.werte[y]; });
      return n.length ? { meldung: `${n.length} Planstände auf Minus gesetzt`, neuZeichnen: true } : { neuZeichnen: true };
    }
    else if (feld === 'kurzreport') { if (eingabe === 'weitere' || eingabe === 'aus') k.kurzreport = eingabe; else delete k.kurzreport; }
    else if (feld === 'rendite') { const v = zahl(eingabe); if (ungueltig(v)) return { fehler: FEHLER_ZAHL }; if (v == null) delete k.rendite; else k.rendite = v / 100; }
    else if (feld === 'art') { k.regel = Object.assign({}, k.regel, { art: eingabe }); k.sparrate = k.sparrate || {}; if (eingabe !== 'plan' && !(d.vermoegen.rechnung && d.vermoegen.rechnung.aktiv)) rechnungAnschalten(d, o.aktJahr); return { neuZeichnen: true }; }
    else if (feld === 'faktor' || feld === 'satz' || feld === 'abzug' || feld === 'netto') { const v = zahl(eingabe); if (ungueltig(v)) return { fehler: FEHLER_ZAHL }; const r = k.regel || (k.regel = { art: 'plan' }); if (v == null) delete r[feld]; else r[feld] = feld === 'faktor' ? v : v / 100; return { neuZeichnen: true }; }
    else if (feld === 'sparrate') { const v = betrag(eingabe); if (ungueltig(v)) return { fehler: FEHLER_ZAHL }; k.sparrate = k.sparrate || {}; if (v == null) delete k.sparrate[o.jahr]; else k.sparrate[o.jahr] = r2(v); }
    else if (feld === 'wert') { const v = negativStand(k, betrag(eingabe)); if (ungueltig(v)) return { fehler: FEHLER_ZAHL }; if (v == null) delete k.werte[o.jahr]; else k.werte[o.jahr] = r2(v); }
    return {};
  }
  function kontoIstJahre(d, id) { const k = konto(d, id); return k ? Object.keys(d.jahre).filter(y => kontoIst(d, k, +y) != null) : []; }
  // Stufen „ab Jahr: Satz“ für Rendite und Zins. ziel: 'rendite' | 'zinssatz' (global) oder 'konto' (mit kontoId)
  function stufen(d, ziel, kontoId, anlegen) {
    if (ziel === 'konto') { const k = konto(d, kontoId); if (!k) return null; if (!k.satzAb && anlegen) k.satzAb = {}; return k.satzAb; }
    const f = ziel === 'rendite' ? 'renditeAb' : 'zinssatzAb', V = d.vermoegen; if (!V[f] && anlegen) V[f] = {}; return V[f];
  }
  // Neue Stufe, vorbelegt mit dem Satz, der in dem Jahr bisher gilt
  function stufeNeu(d, ziel, kontoId, y) {
    if (!y) return; const m = stufen(d, ziel, kontoId, true), k = ziel === 'konto' && konto(d, kontoId);
    m[y] = k ? kontoSatz(d, Object.assign({}, k, { regel: Object.assign({}, k.regel, { faktor: 1, abzug: 0, netto: 1 }) }), y) : ziel === 'rendite' ? (stufe(d.vermoegen.renditeAb, y) ?? d.vermoegen.rendite ?? 0) : (stufe(d.vermoegen.zinssatzAb, y) ?? d.vermoegen.zinssatz ?? 0);
  }
  function stufeWeg(d, ziel, kontoId, y) {
    const m = stufen(d, ziel, kontoId); if (!m) return; delete m[y];
    if (!Object.keys(m).length) { if (ziel === 'konto') delete konto(d, kontoId).satzAb; else delete d.vermoegen[ziel === 'rendite' ? 'renditeAb' : 'zinssatzAb']; }
  }
  function stufeSetzen(d, ziel, kontoId, y, eingabe) { const v = zahl(eingabe); if (v == null || isNaN(v)) return { fehler: 'Bitte einen Satz eingeben, zum Entfernen ✕.' }; stufen(d, ziel, kontoId, true)[y] = v / 100; return {}; }
  function ereignisNeu(d, aktJahr) { const e = { id: neueId('e'), jahr: aktJahr + 1, von: null, nach: null, ganz: false, betrag: 0, text: 'Umbuchung' }; d.vermoegen.ereignisse.push(e); return e; }
  function ereignisLoeschen(d, id) { d.vermoegen.ereignisse = d.vermoegen.ereignisse.filter(e => e.id !== id); }
  function ereignisSetzen(d, id, feld, eingabe) {
    const e = d.vermoegen.ereignisse.find(x => x.id === id); if (!e) return {};
    if (feld === 'text') e.text = norm(eingabe);
    else if (feld === 'von' || feld === 'nach') e[feld] = eingabe || null;
    else if (feld === 'ganz') { e.ganz = !!eingabe; return { neuZeichnen: true }; }
    else if (feld === 'monat') { if (eingabe) e.monat = +eingabe; else delete e.monat; }
    else if (feld === 'standJahr') { const v = String(eingabe || '').trim() ? Math.round(zahl(eingabe)) : null; if (v != null && !(v >= 2000 && v < e.jahr)) return { fehler: 'Bitte ein Jahr vor dem Ereignisjahr eingeben.' }; if (v == null || v === e.jahr - 1) delete e.standJahr; else e.standJahr = v; }
    else { const v = feld === 'betrag' ? betrag(eingabe) : zahl(eingabe); if (ungueltig(v) || (feld === 'jahr' && !(v >= 2000 && v <= 2100))) return { fehler: 'Bitte eine gültige Zahl eingeben.' }; e[feld] = feld === 'jahr' ? Math.round(v) : r2(Math.abs(v || 0)); }
    return {};
  }

  // ---------- Rentenpunkte ----------
  function kaufSetzen(d, id, feld, eingabe) {
    const x = d.vermoegen.rentenpunkte.kaeufe.find(k => k.id === id); if (!x) return {};
    if (feld === 'text' || feld === 'notiz') x[feld] = norm(eingabe);
    else { const v = feld === 'betrag' || feld === 'erstattung' ? betrag(eingabe) : zahl(eingabe); if (ungueltig(v) || (feld === 'jahr' && (v == null || v < 2000 || v > 2100))) return { fehler: 'Bitte eine gültige Zahl eingeben.' }; x[feld] = feld === 'jahr' ? Math.round(v) : feld === 'punkte' ? Math.round((v || 0) * 1e4) / 1e4 : r2(v || 0); if (feld === 'jahr') d.vermoegen.rentenpunkte.kaeufe.sort((a, b) => a.jahr - b.jahr); }
    return {};
  }
  function kaufNeu(d, aktJahr) { const l = d.vermoegen.rentenpunkte.kaeufe; return kaufSpeichern(d, { jahr: l.length ? l[l.length - 1].jahr + 1 : aktJahr, text: '', betrag: 0, punkte: 0 }); }
  const preisJePunkt = x => x.punkte ? x.betrag / x.punkte : null;
  function weitereNeu(d) { const pr = d.vermoegen.rentenpunkte.prognose, x = { id: neueId('w'), text: 'Beitragspunkte', punkte: 0 }; (pr.weitere = pr.weitere || []).push(x); return x; }
  function weitereLoeschen(d, id) { const pr = d.vermoegen.rentenpunkte.prognose; pr.weitere = pr.weitere.filter(x => x.id !== id); }
  function weitereSetzen(d, id, feld, eingabe) {
    const x = (d.vermoegen.rentenpunkte.prognose.weitere || []).find(k => k.id === id); if (!x) return {};
    if (feld === 'alternativ') { if (eingabe) x.alternativ = true; else delete x.alternativ; return {}; }
    if (feld === 'punkte') { const v = zahl(eingabe); if (ungueltig(v)) return { fehler: FEHLER_ZAHL }; x.punkte = v == null ? 0 : Math.round(v * 1e4) / 1e4; } else x[feld] = norm(eingabe);
    return {};
  }
  // Prognose der Rente: zieljahr, auskunft, abschlagMonate, abschlagProzent, dynamikArt, dynamikProzent, rentenwert, rentenwertJahr, vonKonto, erstattungKonto
  function renteSetzen(d, feld, eingabe) {
    const rp = d.vermoegen.rentenpunkte, pr = rp.prognose;
    if (feld === 'vonKonto' || feld === 'erstattungKonto') { rp[feld] = eingabe || null; return {}; }
    if (feld === 'rentenwertJahr') {
      const v = String(eingabe || '').trim();
      if (!v) delete rp.rentenwertJahr;
      else { const j = Number(v); if (!Number.isInteger(j) || j < 1990 || j > 2100) return { fehler: 'Bitte ein Jahr eingeben.' }; rp.rentenwertJahr = j; }
      return {};
    }
    if (feld === 'dynamikArt' || feld === 'dynamikProzent') {
      const dy = pr.dynamik || (pr.dynamik = {});
      if (feld === 'dynamikArt') dy.art = eingabe;
      else { const v = zahl(eingabe); if (ungueltig(v)) return { fehler: FEHLER_ZAHL }; if (v == null) delete dy.prozent; else dy.prozent = v / 100; }
      if ((!dy.art || dy.art === 'inflation') && dy.prozent == null) delete pr.dynamik;
      return {};
    }
    const v = zahl(eingabe); if (ungueltig(v)) return { fehler: FEHLER_ZAHL };
    if (feld === 'rentenwert') rp.rentenwert = v;
    else pr[feld] = feld === 'abschlagProzent' ? (v || 0) / 100 : feld === 'zieljahr' ? (v ? Math.round(v) : null) : feld === 'auskunft' ? v : (v || 0);
    return {};
  }
  // Abweichender Rentenbeginn und Abschlag im Szenario (leer = wie im Plan)
  function alternativRenteSetzen(d, feld, eingabe) {
    const v = zahl(eingabe); if (ungueltig(v)) return { fehler: FEHLER_ZAHL };
    const A = d.alternativ || (d.alternativ = { aktiv: false }), ar = A.rente || (A.rente = {});
    if (v == null) delete ar[feld]; else ar[feld] = Math.round(v);
    if (!Object.keys(ar).length) delete A.rente;
    return {};
  }
  function alternativSetzen(d, feld, eingabe) {
    const A = d.alternativ || (d.alternativ = { aktiv: false });
    if (feld === 'aktiv') A.aktiv = !!eingabe; else if (feld === 'name') A.name = norm(eingabe);
    return {};
  }

  // ---------- Einstellungen ----------
  // Parameter der Vermögensrechnung: rendite, zinssatz, steuer (in %), giroReserve, ueberschussKonto
  function vermoegenSetzen(d, feld, eingabe) {
    if (feld === 'ueberschussKonto') { d.vermoegen.ueberschussKonto = eingabe || null; return {}; }
    const v = zahl(eingabe); if (ungueltig(v)) return { fehler: FEHLER_ZAHL };
    if (feld === 'giroReserve') d.einstellungen.giroReserve = v || 0; else d.vermoegen[feld] = v == null ? 0 : v / 100;
    return {};
  }
  // Allgemeine Parameter: bis (Planende), schwelleProzent, inflationStandard (in %), sonst als Zahl. Ergebnis kann { meldung } tragen.
  function einstellungSetzen(d, feld, eingabe) {
    const e = d.einstellungen, v = zahl(eingabe);
    if (feld === 'ampelGelbJahr') { if (v == null) { delete e.ampelGelbJahr; return {}; } if (!Number.isInteger(v) || v < 1990 || v > 2100) return { fehler: 'Bitte ein Jahr eingeben.' }; e.ampelGelbJahr = v; return {}; }
    if (v == null || isNaN(v)) return { fehler: FEHLER_ZAHL };
    if (feld === 'bis') { const b = Math.round(v), alt = e.jahre.bis; if (b < (e.jahre.von || b)) return { fehler: 'Liegt vor dem ersten Planjahr.' }; e.jahre.bis = b; const n = regelnErweitern(d, alt).length; return n ? { meldung: `${n} Positionen mit Regel bis ${b} fortgeschrieben` } : {}; }
    if (feld === 'schwelleProzent') e.schwelleProzent = v / 100;
    else if (feld === 'inflationStandard') { e.inflationStandard = v / 100; Object.keys(e.inflation).forEach(y => { if (Math.abs(e.inflation[y] - e.inflationStandard) < 1e-9) delete e.inflation[y]; }); }   // gleiche Jahreswerte folgen künftig dem Standard
    else e[feld] = v;
    return {};
  }
  function inflationSetzen(d, jahr, eingabe) { const v = zahl(eingabe); if (ungueltig(v)) return { fehler: FEHLER_ZAHL }; if (v == null) delete d.einstellungen.inflation[jahr]; else d.einstellungen.inflation[jahr] = v / 100; return {}; }
  function inflationJahrNeu(d, jahr) { if (jahr) d.einstellungen.inflation[jahr] = inflation(d, jahr); }
  function gruppeUmbenennen(d, id, name) { const g = gruppe(d, id); if (!g || !norm(name)) return false; g.name = norm(name); return true; }
  function zuordnungSetzen(d, art, schl, pos) { if (pos) d.zuordnung[art][schl] = pos; else delete d.zuordnung[art][schl]; }
  function eintragPositionSetzen(d, art, id, pos) {
    const e = d.protokolle[art].find(x => x.id === id); if (e && jahrGesperrt(d, e.jahr)) return { fehler: 'Das Jahr ist abgeschlossen.' };
    if (e) { if (pos) e.position = pos; else delete e.position; } return {};
  }
  function kmSetzen(d, jahr, feld, eingabe) {
    if (jahrGesperrt(d, jahr)) return { fehler: 'Das Jahr ist abgeschlossen.', gesperrt: true };
    const v = betrag(eingabe); if (ungueltig(v)) return { fehler: FEHLER_ZAHL };
    const k = d.protokolle.km[jahr] = d.protokolle.km[jahr] || {};
    if (v == null) delete k[feld]; else k[feld] = Math.round(v);
    if (!Object.keys(k).length) delete d.protokolle.km[jahr];
    return {};
  }

  // ---------- Erfassen und Monatscheck ----------
  // Formular der Schnelleingabe speichern. f: { id, datum, kat, unterart, reise, status, betrag, liter, notiz, ausgabe, erstattung }
  function eintragErfassen(d, art, f) {
    const b = betrag(f.betrag);
    if (b == null || Number.isNaN(b) || b === 0) return { fehler: 'Bitte einen Betrag eingeben.' };
    const l = zahl(f.liter);
    try {
      const e = { id: f.id || undefined, datum: f.datum, betrag: (f.erstattung ? -1 : 1) * Math.abs(b), notiz: f.notiz, liter: Number.isNaN(l) ? null : l, ausgabe: f.ausgabe, reise: f.reise, status: f.status, unterart: f.unterart };
      e[art === 'auto' ? 'art' : 'kostenart'] = f.kat;
      return { eintrag: eintragSpeichern(d, art, e) };
    } catch (err) { return { fehler: err.message }; }
  }
  // Eigener Prognosewert einer Position im Monatscheck; leer = wieder rechnerisch. Ergebnis { unveraendert } wenn gleich der Rechnung
  function prognoseWertSetzen(d, jahr, id, eingabe, einheit, heute) {
    const j = d.jahre[jahr] || (d.jahre[jahr] = {}), m = j.prognoseManuell || (j.prognoseManuell = {});
    const v = jahresBetrag(eingabe, einheit); if (ungueltig(v)) return { fehler: FEHLER_ZAHL };
    if (v == null) delete m[id]; else { const x = prognose(d, jahr, heute).find(z => z.id === id); if (x && x.manuell == null && Math.abs(x.rechnerisch - v) < 0.6) return { unveraendert: true }; m[id] = v; }
    return {};
  }
  function vermoegenPrognoseEingeben(d, jahr, kontoId, eingabe, heute) { const v = negativStand(konto(d, kontoId), betrag(eingabe)); if (ungueltig(v)) return { fehler: FEHLER_ZAHL }; vermoegenPrognoseSetzen(d, jahr, kontoId, v, heute); return {}; }

  // ---------- Abschluss ----------
  function abschlussJahre(d, aktJahr) { return jahresListe(d).filter(y => y <= aktJahr); }
  // Ältestes offenes Jahr vor dem laufenden zuerst (Jahre werden der Reihe nach abgeschlossen), sonst das laufende
  function standardAbschlussJahr(d, aktJahr) {
    const l = abschlussJahre(d, aktJahr), offen = y => l.includes(y) && !jahrGesperrt(d, y);
    const frueher = l.filter(y => y < aktJahr && offen(y));
    if (frueher.length) return frueher[0]; if (l.includes(aktJahr)) return aktJahr; return l[l.length - 1];
  }
  // Jahre, die sich noch planen lassen, und die Vorauswahl
  function planungsJahre(d) { const la = letztesAbgeschlossen(d); return jahresListe(d).filter(x => !jahrGesperrt(d, x) && x > (la || 0)); }
  function standardPlanungsJahr(d, aktJahr) { const k = planungsJahre(d), la = letztesAbgeschlossen(d); return k.includes(aktJahr + 1) && !(la && la < aktJahr) ? aktJahr + 1 : k[0]; }
  function entwurf(d, y) { const j = d.jahre[y] || (d.jahre[y] = {}); return j.entwurf || (j.entwurf = {}); }
  function entwurfV(d, y) { const j = d.jahre[y] || (d.jahre[y] = {}); return j.entwurfVermoegen || (j.entwurfVermoegen = {}); }
  // Eingabe im Abschluss: feld 'ist' (in der Einheit) oder 'fort'
  function entwurfSetzen(d, y, id, feld, eingabe, einheit) {
    const ent = entwurf(d, y), x = ent[id] || (ent[id] = {});
    if (feld === 'ist') { const v = jahresBetrag(eingabe, einheit); if (ungueltig(v)) return { fehler: FEHLER_ZAHL }; x.ist = v; } else x.fort = eingabe;
    return {};
  }
  // Vermögen im Abschluss: feld 'ist', 'fort', 'betrag', 'punkte', 'erstattung'
  function entwurfVermoegenSetzen(d, y, id, feld, eingabe) {
    const ent = entwurfV(d, y), x = ent[id] || (ent[id] = {});
    if (feld === 'fort') x.fort = eingabe;
    else { const v = feld === 'ist' ? negativStand(konto(d, id), betrag(eingabe)) : feld === 'punkte' ? zahl(eingabe) : betrag(eingabe); if (ungueltig(v)) return { fehler: FEHLER_ZAHL }; x[feld] = v == null ? (feld === 'ist' ? null : 0) : feld === 'punkte' ? Math.round(v * 1e4) / 1e4 : r2(v); }
    return {};
  }
  // Vorschlag als eigene Eingabe bestätigen: id einer Position oder eines Kontos, ohne id alle noch offenen (teil 'cashflow' oder 'vermoegen')
  function entwurfBestaetigen(d, y, teil, id) {
    let n = 0;
    if (teil === 'vermoegen') {
      const ent = entwurfV(d, y);
      vermoegenAbschlussVorschlag(d, y).konten.forEach(k => { if (k.bestaetigt || k.ist == null || (id && k.id !== id)) return; (ent[k.id] || (ent[k.id] = {})).ist = k.ist; n++; });
    } else {
      const ent = entwurf(d, y);
      abschlussVorschlag(d, y).forEach(x => { if ((ent[x.id] && ent[x.id].ist !== undefined) || (id && x.id !== id)) return; (ent[x.id] || (ent[x.id] = {})).ist = x.vorschlag; n++; });
    }
    return n > 1 ? { meldung: `${n} Vorschläge bestätigt.` } : {};
  }
  // Bestätigte Eingabe durch den aktuellen Vorschlag (z. B. neue Protokollsumme) ersetzen
  function entwurfVorschlagUebernehmen(d, y, id) {
    const x = abschlussVorschlag(d, y).find(z => z.id === id); if (!x) return { fehler: 'Position nicht gefunden.' };
    const ent = entwurf(d, y); (ent[id] || (ent[id] = {})).ist = x.vorschlag; return {};
  }
  // Filter der Abschlusszeilen: 'alle', 'abweichung', 'ohne-protokoll', 'offen' (noch nicht bestätigt), 'protokoll-geaendert'
  function abschlussFiltern(zeilen, filter) {
    const f = { abweichung: x => x.abweichung, 'ohne-protokoll': x => x.quelle === 'plan-ohne-eintrag', offen: x => !x.bestaetigt, 'protokoll-geaendert': x => x.protokollGeaendert }[filter];
    return f ? zeilen.filter(f) : zeilen;
  }
  function entwurfVerwerfen(d, y) { const j = d.jahre[y] || {}; delete j.entwurf; delete j.entwurfVermoegen; }
  // Abschluss-Ansicht: Zeilen mit Ist aus Entwurf oder Vorschlag, Summen je Gruppe und Überschuss
  function abschlussAnsicht(d, y) {
    const vs = abschlussVorschlag(d, y), ent = entwurf(d, y);
    const ist = x => ent[x.id] && ent[x.id].ist !== undefined ? ent[x.id].ist : x.vorschlag;
    const summe = { ein: 0, aus: 0, einPlan: 0, ausPlan: 0 }, gruppen = {};
    d.gruppen.forEach(g => {
      const l = vs.filter(x => x.gruppe === g.id), sp = l.reduce((s, x) => s + (x.plan || 0), 0), si = l.reduce((s, x) => s + (ist(x) || 0), 0);
      if (g.richtung === 'ein') { summe.ein += si; summe.einPlan += sp; } else { summe.aus += si; summe.ausPlan += sp; }
      gruppen[g.id] = { plan: sp, ist: si };
    });
    const zeilen = vs.map(x => { const v = ist(x); return Object.assign({}, x, { ist: v, abweichung: x.plan != null && v != null && Math.abs(v - x.plan) > 0.005, fort: (ent[x.id] && ent[x.id].fort) || 'nein', regel: regelNachJahr(d, x.id, y), szenario: szenarioJahrWert(d, position(d, x.id), y), bestaetigt: !!(ent[x.id] && ent[x.id].ist !== undefined), protokollGeaendert: !!(ent[x.id] && ent[x.id].ist !== undefined) && x.quelle === 'protokoll' && v != null && Math.abs(v - x.vorschlag) > 0.005 }); });
    return { zeilen, gruppen, summe, szenario: szenarioJahrUeberschuss(d, y) };
  }
  // Prüft den Abschluss und stellt die Eingaben zusammen; die Oberfläche fragt danach und ruft abschlussAusfuehren
  function abschlussVorbereiten(d, y, aktJahr) {
    const vs = abschlussVorschlag(d, y), ent = entwurf(d, y);
    const eingaben = vs.map(x => ({ id: x.id, ist: ent[x.id] && ent[x.id].ist !== undefined ? ent[x.id].ist : x.vorschlag, fortschreiben: (ent[x.id] && ent[x.id].fort) || 'nein' }));
    const v = vermoegenAbschlussVorschlag(d, y);
    const verm = { konten: v.konten.filter(k => k.ist != null).map(k => ({ id: k.id, ist: k.ist, fortschreiben: k.fort })), kaeufe: v.kaeufe.map(x => ({ id: x.id, betrag: x.betrag, punkte: x.punkte, erstattung: x.erstattung })) };
    const fort = eingaben.filter(e => e.fortschreiben !== 'nein').length + verm.konten.filter(k => k.fortschreiben !== 'nein').length;
    const mitV = !!(verm.konten.length || verm.kaeufe.length);
    const vorherOffen = abschlussJahre(d, aktJahr).filter(x => x < y && !jahrGesperrt(d, x));
    return { jahr: y, eingaben, verm, fort, mitV, vorherOffen,
      fragen: [vorherOffen.length ? `${vorherOffen.join(', ')} ist noch nicht abgeschlossen. Trotzdem ${y} zuerst abschließen?` : null,
        `Jahr ${y} abschließen?\n\nDie Ist-Werte${mitV ? ' für Cashflow und Vermögen' : ''} werden gespeichert${fort ? ` und ${fort} Zeilen in den Folgejahren angepasst` : ''}. Das zuletzt abgeschlossene Jahr kannst du später wieder öffnen.`].filter(Boolean) };
  }
  function abschlussAusfuehren(d, vorb, heute) { jahrAbschliessen(d, vorb.jahr, vorb.eingaben, heute, vorb.mitV ? vorb.verm : null); delete d.jahre[vorb.jahr].entwurf; }
  // Zuletzt abgeschlossenes Jahr wieder öffnen; die Ist-Werte werden zum Entwurf
  function jahrWiederOeffnen(d, y) { const j = d.jahre[y]; jahrOeffnen(d, y); j.entwurf = {}; Object.keys(j.ist.werte).forEach(id => j.entwurf[id] = { ist: j.ist.werte[id] }); delete j.ist; }
  // Vermögen eines abgeschlossenen Jahres: Ist, Depotwert und Plan zum 31.12.
  function vermoegenAbschlussStand(d, y) {
    const jd = d.jahre[y] || {}, pl = vermoegenSumme(d, y, 'plan'), is = vermoegenSumme(d, y, 'ist');
    const plan = jd.vermoegenPlan ? Object.values(jd.vermoegenPlan.werte).reduce((a, b) => a + b, 0) : pl.summe;
    return { ist: is.summe, depot: is.depot, plan };
  }

  // ---------- Kennzahlen für Übersicht, Planung, Einstellungen und Kurzreport ----------
  // Übersicht: angezeigtes Jahr, Summen, Ampelbänder und nächste Schritte. monat: 0–11
  function uebersicht(d, aktJahr, monat) {
    const jahre = jahresListe(d), y = jahre.includes(aktJahr) ? aktJahr : jahre[jahre.length - 1];
    const istJahr = !!(d.jahre[y] && d.jahre[y].ist), summe = jahresSumme(d, y, istJahr ? 'ist' : 'plan');
    const band = ampelBand(d, erstesOffenesJahr(d) || y, 20);   // rolliert: ab dem ersten offenen Jahr
    const altDa = alternativVorhanden(d), bandAlt = altDa ? ampelBand(d, band[0].jahr, 20, true) : null;
    const summeAlt = altDa && !istJahr ? jahresSumme(d, y, 'plan', true) : null;
    const vj = y - 1, schritte = [];
    if (monat < 11 && jahre.includes(vj) && !jahrGesperrt(d, vj)) schritte.push(`Jahr ${vj} ist noch nicht abgeschlossen.`);
    if (!(d.jahre[y] && d.jahre[y].planStand) && !istJahr) schritte.push(`Der Plan ${y} ist noch nicht festgeschrieben.`);
    if (monat === 11 && !(d.jahre[y + 1] && d.jahre[y + 1].planStand)) schritte.push(`Im Januar: Jahr ${y} abschließen und ${y + 1} planen.`);
    // Jahresliste: Überschuss pro Monat (Ist, sonst Plan) und für offene Jahre der Überschuss im Szenario (null ohne Abweichung)
    const liste = jahre.map(j => {
      const ist = !!(d.jahre[j] && d.jahre[j].ist), x = jahresSumme(d, j, ist ? 'ist' : 'plan');
      const xa = altDa && !ist && !jahrGesperrt(d, j) ? jahresSumme(d, j, 'plan', true) : null;
      return { jahr: j, ist, uebrigMonat: x.uebrigMonat, ampel: ampel(d, x.vollstaendig ? x.uebrigMonat : null, j), alt: xa && Math.abs(xa.uebrigMonat - x.uebrigMonat) >= 0.5 ? xa.uebrigMonat : null, altAmpel: xa ? ampel(d, xa.vollstaendig ? xa.uebrigMonat : null, j) : null };
    });
    return { jahr: y, istJahr, summe, ampel: ampel(d, summe.uebrigMonat, y), schwelle: ampelSchwelle(d, y), bezugsjahr: ampelBezugsjahr(d), band, altDa, bandAlt, summeAlt, schritte, jahre: liste };
  }
  // Planung: Abweichung über beiden Schwellen (Betrag und Prozent), wie bei „Folgejahr vorbereiten“
  function abweichungAuffaellig(d, a, b, mitIst) {
    const E = d.einstellungen, x = mitIst ? (b || 0) - (a || 0) : (a || 0) - (b || 0), basis = (mitIst ? a : b) || 0;
    return Math.abs(x) > E.schwelleBetrag && Math.abs(x) > Math.abs(basis) * E.schwelleProzent;
  }
  // Einstellungen: Wirkung des Szenarios auf den Überschuss pro Monat je offenem Jahr
  function alternativWirkung(d) {
    const mit = d.positionen.filter(hatAlternativ);
    return jahresListe(d).filter(y => mit.some(p => p.alt && istZahl(p.alt[y])) && !jahrGesperrt(d, y)).map(y => ({ jahr: y, plan: jahresSumme(d, y, 'plan').uebrigMonat, alt: jahresSumme(d, y, 'plan', true).uebrigMonat }));
  }
  // Kurzreport: Bewertung einer Abweichung (Jahreswert). Mehr ist bei Einnahmen günstig, bei Ausgaben ungünstig; null unter der Schwelle
  function abweichungBewertung(diff, ein) {
    if (!istZahl(diff) || Math.abs(diff) < KURZREPORT_SCHWELLE) return null;
    return (diff > 0) === !!ein ? 'gut' : 'schlecht';
  }
  // Kurzreport: Abweichung mit Richtung ('gleich' unter der Schwelle) und Bewertung
  function abweichung(diff, ein) {
    return { diff: r2(diff), richtung: Math.abs(diff) < KURZREPORT_SCHWELLE ? 'gleich' : diff > 0 ? 'steigt' : 'faellt', bewertung: abweichungBewertung(diff, ein) };
  }
  // Kurzreport: Abweichung eines Kontostands vom Plan in Prozent des Plans; bewertet erst ab beiden Schwellen (Prozent und Betrag)
  function kontoAbweichung(wert, planwert) {
    if (!istZahl(wert) || !istZahl(planwert) || !planwert) return null;
    const diff = r2(wert - planwert), anteil = diff / Math.abs(planwert);
    const auffaellig = Math.abs(anteil) >= KURZREPORT_VERMOEGEN.anteil && Math.abs(diff) >= KURZREPORT_VERMOEGEN.betrag;
    return { diff, anteil, bewertung: auffaellig ? (diff > 0 ? 'gut' : 'schlecht') : null };
  }
  // Kurzreport: Stufen von den Einnahmen über die Ausgabengruppen zum Überschuss (Jahreswerte).
  // erstattung: Ausgabengruppe mit negativer Summe, sie erhöht den Überschuss. von/bis: Anfang und Ende der Stufe, min/max: gemeinsame Skala mit Nulllinie
  function wasserfall(d, plan, ist) {
    const stufen = []; let stand = 0, standPlan = 0;
    ['ein', 'aus'].forEach(art => d.gruppen.filter(g => (g.richtung === 'ein') === (art === 'ein')).forEach(g => {
      const wert = ist[g.id] || 0, pw = plan[g.id] || 0, vz = art === 'ein' ? 1 : -1, von = stand; stand += vz * wert; standPlan += vz * pw;
      stufen.push(Object.assign({ name: g.name, art, erstattung: art === 'aus' && wert < 0, plan: pw, ist: wert, von, bis: stand }, abweichung(wert - pw, art === 'ein')));
    }));
    stufen.push(Object.assign({ name: 'Überschuss', art: 'ueberschuss', erstattung: false, plan: standPlan, ist: stand, von: 0, bis: stand }, abweichung(stand - standPlan, true)));
    const alle = stufen.flatMap(x => [x.von, x.bis]);
    return { stufen, min: Math.min(0, ...alle), max: Math.max(0, ...alle) };
  }
  // Kurzreport: Überschuss (Jahreswert) gegen das Vorjahr, dieses mit der Inflation auf die Kaufkraft des Berichtsjahres umgerechnet.
  // Vorjahr: Ist, sonst Plan. richtung: 'steigt', 'faellt' oder 'gleich' (unter der Schwelle); null ohne Vorjahreswerte
  function ueberschussTrend(d, jahr, ueberschuss) {
    const v = jahr - 1; if (!jahresListe(d).includes(v)) return null;
    const mitIst = !!(d.jahre[v] && d.jahre[v].ist), s = jahresSumme(d, v, mitIst ? 'ist' : 'plan'); if (!s.vollstaendig) return null;
    const vorjahrReal = (s.ein - s.aus) * (1 + inflation(d, jahr)), diff = r2(ueberschuss - vorjahrReal);
    return { vorjahr: v, mitIst, vorjahrReal: r2(vorjahrReal), diff, richtung: Math.abs(diff) < KURZREPORT_SCHWELLE ? 'gleich' : diff > 0 ? 'steigt' : 'faellt' };
  }
  // Kurzreport: Auto, Gesundheit und Urlaub aus den Protokollen (je null ohne Einträge) mit Trend zum Vorjahr in Eurobeträgen
  // des jeweiligen Jahres. Trend nur für vollständige Jahre, sonst stünde ein Teiljahr gegen ein ganzes
  function protokollKurz(d, jahr, heute) {
    const hj = +(heute || new Date().toISOString()).slice(0, 4), v = jahr - 1, st = protokollStatistik(d, [v, jahr], heute);
    const voll = jahrGesperrt(d, jahr) || jahr < hj, von = art => st.arten.find(a => a.art === art);
    const trend = (neu, alt, schwelle, kosten) => {
      if (!voll || !istZahl(neu) || !istZahl(alt)) return null;
      const diff = r2(neu - alt); return { diff, richtung: Math.abs(diff) < schwelle ? 'gleich' : diff > 0 ? 'steigt' : 'faellt', bewertung: kosten ? abweichungBewertung(diff, false) : null };
    };
    const vorher = a => eintraegeJahr(d, a.art, v).some(e => e.status !== 'geplant') ? a.gesamt.je[v] : null;
    const daten = a => {
      if (!eintraegeJahr(d, a.art, jahr).length) return null;
      const zeilen = a.gruppen[0].zeilen.filter(x => x.je[jahr] > 0).map(x => ({ name: x.name, summe: x.je[jahr] })).sort((x, y) => y.summe - x.summe);
      return { summe: a.gesamt.je[jahr], kosten: r2(a.gesamt.je[jahr] - a.erstattung.je[jahr]), erstattung: r2(-a.erstattung.je[jahr]), geplant: a.geplant.je[jahr], anzahl: zeilen.length, groesste: zeilen.slice(0, 2), trend: trend(a.gesamt.je[jahr], vorher(a), KURZREPORT_SCHWELLE, true) };
    };
    const auto = daten(von('auto')), ak = auto && autoKennzahlen(d, jahr, heute);
    return { vorjahr: v, auto: auto && Object.assign(auto, { kennzahlen: ak, trendKm: trend(ak.km, autoKennzahlen(d, v, heute).km, 1, false) }), gesundheit: daten(von('gesundheit')), urlaub: daten(von('urlaub')) };
  }
  // Kurzreport: Zeilen der Vermögensliste. Je Konto (Feld kurzreport): einzeln, in „Weitere“ zusammengefasst oder ausgeblendet.
  // Passen es zu viele Zeilen für eine Seite, kommen die kleinsten Konten zusätzlich in „Weitere“
  function kurzreportKonten(konten) {
    const groesse = x => Math.abs(istZahl(x.wert) ? x.wert : 0), weitere = konten.filter(x => x.zeigen === 'weitere');
    let einzeln = konten.filter(x => x.zeigen !== 'weitere' && x.zeigen !== 'aus');
    if (einzeln.length + (weitere.length ? 1 : 0) > KURZREPORT_KONTEN_MAX) {
      const behalten = new Set(einzeln.slice().sort((a, b) => groesse(b) - groesse(a)).slice(0, KURZREPORT_KONTEN_MAX - 1));
      weitere.push(...einzeln.filter(x => !behalten.has(x))); einzeln = einzeln.filter(x => behalten.has(x));
    }
    if (!weitere.length) return einzeln;
    const summe = f => weitere.some(x => istZahl(x[f])) ? r2(weitere.reduce((a, x) => a + (istZahl(x[f]) ? x[f] : 0), 0)) : null;
    return einzeln.concat({ name: `Weitere (${weitere.length} ${weitere.length === 1 ? 'Konto' : 'Konten'})`, weitere: weitere.length, plan: summe('plan'), wert: summe('wert') });
  }
  // Kurzreport: Summen je Gruppe, größte Abweichungen, Kennzahlen der Protokolle und Vermögen
  function kurzreportDaten(d, jahr, heute) {
    const j = d.jahre[jahr] || {}, zu = j.status === 'abgeschlossen', hatIst = !!(j.ist && j.ist.werte);
    // Quelle der Werte: abgeschlossen das Ist, im laufenden Jahr die Hochrechnung wie im Monatscheck, sonst der Abschluss-Vorschlag
    const tag = heute || new Date().toISOString().slice(0, 10), quelle = hatIst ? 'ist' : jahr === +tag.slice(0, 4) ? 'prognose' : 'vorschlag';
    const werte = new Map(quelle === 'ist' ? [] : quelle === 'prognose' ? prognose(d, jahr, tag).map(x => [x.id, x.wert]) : abschlussVorschlag(d, jahr).map(x => [x.id, x.ist]));
    const istVon = p => hatIst ? wertAus(d, p, jahr, 'ist') : werte.get(p.id);
    const plan = jahresSumme(d, jahr, j.planStand ? 'planStand' : 'plan');
    const gruppen = {}; let ein = 0, aus = 0; const pos = [];
    d.gruppen.forEach(g => { let sm = 0; positionenVon(d, g.id).forEach(p => { const v = istVon(p), pl = wertAus(d, p, jahr, 'planStand'); if (istZahl(v)) sm += v; if (istZahl(v) || istZahl(pl)) pos.push({ name: p.name, gruppe: g.name, plan: pl || 0, ist: v || 0, ein: g.richtung === 'ein' }); }); gruppen[g.id] = sm; if (g.richtung === 'ein') ein += sm; else aus += sm; });
    const top = pos.map(x => Object.assign(x, abweichung(x.ist - x.plan, x.ein))).filter(x => Math.abs(x.diff) >= 1).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff)).slice(0, 7);
    const konten = d.vermoegen.konten.length ? d.vermoegen.konten.map(k => ({ name: k.name, zeigen: k.kurzreport, plan: kontoPlan(d, k, jahr), ist: kontoIst(d, k, jahr), prog: (vermoegenPrognose(d, jahr).konten.find(x => x.id === k.id) || {}).prognose })).filter(x => [x.plan, x.ist, x.prog].some(v => istZahl(v) && v !== 0)) : [];
    const vIst = konten.some(x => x.ist != null), vWert = x => vIst ? x.ist : (x.prog != null ? x.prog : x.plan);
    konten.forEach(x => { x.wert = vWert(x); });
    const auswahl = kurzreportKonten(konten), sichtbar = konten.filter(x => x.zeigen !== 'aus');   // ausgeblendete Konten zählen nicht in die Summe
    const vSum = f => sichtbar.reduce((a, x) => a + (istZahl(f(x)) ? f(x) : 0), 0);
    const alt = alternativVorhanden(d) && !zu ? jahresSumme(d, jahr, 'plan', true) : null;
    auswahl.forEach(x => { x.abweichung = kontoAbweichung(x.wert, x.plan); });
    // Abweichung zum Plan je Kachel; null ohne Planwerte
    const kachel = (wert, planwert, mehrIstGut) => ({ wert, abweichung: plan.vollstaendig ? abweichung(wert - planwert, mehrIstGut) : null });
    const kacheln = { ein: kachel(ein, plan.ein, true), aus: kachel(aus, plan.aus, false), ueberschuss: kachel(ein - aus, plan.ein - plan.aus, true) }, farbe = ampel(d, (ein - aus) / 12, jahr);
    const kontoWerte = auswahl.map(x => istZahl(x.wert) ? x.wert : 0);
    return { jahr, zu, hatIst, quelle, abgeschlossenAm: j.abgeschlossenAm, plan, gruppen, ein, aus, ueberschuss: ein - aus, ueberschussPlan: plan.ein - plan.aus, kacheln, ampel: farbe, grenzwert: { betrag: farbe === 'rot' ? 0 : ampelSchwelle(d, jahr), unterschritten: farbe !== 'gruen' }, trend: ueberschussTrend(d, jahr, ein - aus), wasserfall: wasserfall(d, plan.gruppen, gruppen), top, protokolle: protokollKurz(d, jahr, heute), konten: auswahl, kontenAus: konten.length - sichtbar.length, kontenMin: Math.min(0, ...kontoWerte), kontenMax: Math.max(0, ...kontoWerte), vermoegenIst: vIst, vermoegenPlan: vSum(x => x.plan), vermoegenWert: vSum(vWert), vermoegenSchwelle: KURZREPORT_VERMOEGEN, vermoegenAbweichung: kontoAbweichung(vSum(vWert), vSum(x => x.plan)), alt, altPlan: alt ? jahresSumme(d, jahr, 'plan').uebrigMonat : null };
  }
  // Mindestabweichung, ab der der Kurzreport eine Differenz zeigt (Jahreswert)
  const KURZREPORT_SCHWELLE = 6;
  const KURZREPORT_VERMOEGEN = { anteil: 0.01, betrag: 100 };   // ab dieser Abweichung vom Plan wird ein Konto farbig markiert
  const KURZREPORT_KONTEN_MAX = 14;   // Zeilen der Vermögensliste einschließlich „Weitere“

  // ---------- Rückfragen vor Löschen, Ausblenden und Festschreiben ----------
  // Ergebnis: { sperre } (nicht möglich, Text zum Anzeigen) oder { fragen } (der Reihe nach bestätigen lassen)
  function positionLoeschenPruefen(d, id) {
    const p = position(d, id); if (!p) return { fragen: [] };
    const nutzer = formelNutzer(d, p.id); if (nutzer.length) return { sperre: `„${p.name}“ wird in Formeln verwendet von: ${nutzer.map(x => x.name).join(', ')}.\n\nLösche zuerst diese Formelregeln.` };
    const ist = positionIstJahre(d, id);
    return { fragen: ist.length ? [`„${p.name}“ hat Ist-Werte in ${ist.join(', ')}. Beim Löschen ändern sich die Summen dieser abgeschlossenen Jahre. Meist ist „Ab jetzt ausblenden“ besser. Trotzdem endgültig löschen?`, `Wirklich „${p.name}“ endgültig löschen? Das lässt sich nach dem Speichern nicht rückgängig machen.`] : [`„${p.name}“ endgültig löschen?`] };
  }
  function positionAusblendenFrage(d, id) {
    const p = position(d, id); if (!p) return null; const ab = erstesOffenesJahr(d), nutzer = formelNutzer(d, p.id);
    return `„${p.name}“ ab ${ab} ausblenden? Planwerte ab ${ab} werden geleert, abgeschlossene Jahre behalten die Position.${nutzer.length ? `\n\nAchtung: Formeln von ${nutzer.map(x => x.name).join(', ')} nutzen diese Position und rechnen dann mit 0.` : ''}`;
  }
  function kontoLoeschenPruefen(d, id) {
    const k = konto(d, id); if (!k) return { fragen: [] }; const ist = kontoIstJahre(d, id);
    return { fragen: ist.length ? [`„${k.name}“ hat Ist-Stände in ${ist.join(', ')}. Beim Löschen ändern sich die Vermögenssummen dieser Jahre. Trotzdem endgültig löschen?`, `Wirklich „${k.name}“ endgültig löschen? Das lässt sich nach dem Speichern nicht rückgängig machen.`] : [`„${k.name}“ endgültig löschen?`] };
  }

  // ---------- Anzeige: Einheit und Summen ----------
  // Jahreswert in der gewählten Einheit (Monat oder Jahr); gespeichert werden immer Jahreswerte
  function anzeigeWert(v, einheit) { return v == null ? null : einheit === 'monat' ? v / 12 : v; }
  // Summe der Protokolleinträge eines Jahres
  // Überschuss im Jahr aus einer Jahressumme
  function ueberschussJahr(summe) { return summe.uebrigMonat * 12; }
  function protokollSumme(d, art, jahr) { return eintraegeJahr(d, art, jahr).reduce((s, e) => s + (e.betrag || 0), 0); }

  return { formelnRechnen, formelNutzer, formelKreis, formelWert, grundWert, regelEnde, regelFuer, regelSetzen, regelLoeschen, regelText, regelRechnen, regelnNeuRechnen, regelNachWert, regelTeilen, regelnErweitern, inflationsRegeln, inflationsRegelnNeu,
    negativStand, jahrGesperrt, alternativ, alternativName, alternativRentenpunkte, alternativVorhanden, alternativAktiv, alternativWert, alternativEigen, alternativHerkunft, szenarioJahrWert, szenarioJahrUeberschuss, hatAlternativ, alternativFortschreiben, alternativLoeschen, alternativUmstellen, quelleFuer,
    alternativUebernahmeVorschau, alternativUebernehmen, alternativUebernahmeRueckgaengig, alternativUebernahmeVerwerfen, regelnBericht, ereignisseBericht, szenarioBericht, AUSFUEHRUNG, restjahrRechner, restjahrErgebnis, prozentAenderung, rechnerUebernehmen, rechnerEingaben, vermoegenPrognose, vermoegenPrognoseSetzen, VERSION, PROTOKOLLE, leer, normalisieren, neueId, r2, istZahl, norm, klein, jahreBereich, jahresListe, gruppe, position, positionenVon, positionVerschieben, wert, wertAus,
    jahresSumme, ampel, ampelBand, ampelSchwelle, ampelBezugsjahr, inflation, fortschreiben, erweitern, schluessel, eintraegeJahr, zielPosition, protokollSchluessel, protokollIst,
    protokollGruppen, autoKennzahlen, protokollJahre, protokollAnsichtJahre, protokollStatistik, abschlussVorschlag, folgejahreAnpassen, jahrAbschliessen, letztesAbgeschlossen, jahrOeffnen, momentaufnahme,
    KATEGORIEN, UNTERARTEN, STATUS, kategorienFuer, vorschlaege, eintragSpeichern, eintragLoeschen,
    monateVergangen, prognose, prognoseSumme, prognoseStandSpeichern, letztePrognose,
    konto, kontoIst, kontoStand, kontoPlan, kontoSatz, stufe, regelKonto, vermoegenRechnung, letztesVermoegenIst, vermoegenJahre, vermoegenSumme, kontoRendite, kontoFolgejahre, kaeufeJahr, rentenpunkteSumme, rentenpunktePrognose,
    vermoegenAbschlussVorschlag, vermoegenUebernehmen, kontoAnlegen, kontoLoeschen, kaufSpeichern, kaufLoeschen,
    planungsVergleich, planStandAbweichungen, planStandAbgleichen, planFestschreiben, positionAnlegen, positionLoeschen, positionSichtbar, positionAusblenden, positionEinblenden, positionIstJahre, erstesOffenesJahr, idsAngleichen, planErsetzen, unterschiede,
    zahl, betrag, jahresBetrag, positionSetzen, quelleNeu, quelleWeg, planWertSetzen, wertNachRegel, regelAnwenden, regelnFuerJahr, regelNachJahr,
    rechnungAnschalten, kontoSetzen, kontoIstJahre, stufen, stufeNeu, stufeWeg, stufeSetzen, ereignisNeu, ereignisLoeschen, ereignisSetzen,
    kaufSetzen, kaufNeu, preisJePunkt, weitereNeu, weitereLoeschen, weitereSetzen, renteSetzen, alternativRenteSetzen, alternativSetzen,
    vermoegenSetzen, einstellungSetzen, inflationSetzen, inflationJahrNeu, gruppeUmbenennen, zuordnungSetzen, eintragPositionSetzen, kmSetzen,
    eintragErfassen, prognoseWertSetzen, vermoegenPrognoseEingeben,
    abschlussJahre, standardAbschlussJahr, planungsJahre, standardPlanungsJahr, entwurfSetzen, entwurfVermoegenSetzen, entwurfVerwerfen, entwurfBestaetigen, entwurfVorschlagUebernehmen, abschlussFiltern, abschlussAnsicht, abschlussVorbereiten, abschlussAusfuehren, jahrWiederOeffnen, vermoegenAbschlussStand,
    uebersicht, abweichungAuffaellig, alternativWirkung, kurzreportDaten, abweichungBewertung, kontoAbweichung, ueberschussTrend, kurzreportKonten, KURZREPORT_SCHWELLE, KURZREPORT_KONTEN_MAX, positionLoeschenPruefen, positionAusblendenFrage, kontoLoeschenPruefen, anzeigeWert, protokollSumme, ueberschussJahr
  };
});
