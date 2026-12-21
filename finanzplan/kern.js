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
      einstellungen: { jahre: { von: null, bis: null }, inflation: {}, ampelGelb: 250, schwelleProzent: 0.1, schwelleBetrag: 300, giroReserve: 350 },
      gruppen: [], positionen: [], jahre: {},
      protokolle: { auto: [], gesundheit: [], urlaub: [], km: {} },
      zuordnung: { auto: {}, gesundheit: {}, urlaub: {} },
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
  function wert(p, jahr) { const v = p.werte[jahr]; return istZahl(v) ? v : null; }

  // Werte einer Position für ein Jahr je Quelle: plan (aktuell), planStand (eingefroren am 1.1.), ist
  function wertAus(d, p, jahr, quelle) {
    if (quelle === 'ist') { const j = d.jahre[jahr]; const v = j && j.ist && j.ist.werte[p.id]; return istZahl(v) ? v : null; }
    if (quelle === 'planStand') { const j = d.jahre[jahr]; const v = j && j.planStand && j.planStand.werte[p.id]; return istZahl(v) ? v : (j && j.planStand ? null : wert(p, jahr)); }
    return wert(p, jahr);
  }

  // Summen eines Jahres. Ergebnis: je Gruppe Jahressumme, Einnahmen, Ausgaben, Überschuss pro Monat
  function jahresSumme(d, jahr, quelle) {
    const gruppen = {}; let ein = 0, aus = 0, mitWert = 0;
    d.gruppen.forEach(g => {
      let s = 0, n = 0;
      positionenVon(d, g.id).forEach(p => { const v = wertAus(d, p, jahr, quelle); if (v != null) { s += v; n++; } });
      gruppen[g.id] = r2(s); mitWert += n;
      if (g.richtung === 'ein') ein += s; else aus += s;
    });
    return { jahr, gruppen, ein: r2(ein), aus: r2(aus), saldo: r2(ein - aus), uebrigMonat: r2((ein - aus) / 12), vollstaendig: mitWert > 0 };
  }

  // Ampel auf den monatlichen Überschuss: rot unter 0, gelb unter Schwelle, grün ab Schwelle
  function ampel(d, uebrigMonat) {
    if (uebrigMonat == null) return 'grau';
    if (uebrigMonat < 0) return 'rot';
    return uebrigMonat < (d.einstellungen.ampelGelb || 250) ? 'gelb' : 'gruen';
  }
  // Ampel je Jahr ab einem Startjahr über den Horizont (Standard 20 Jahre)
  function ampelBand(d, startJahr, anzahl) {
    const l = []; anzahl = anzahl || 20;
    for (let y = startJahr; y < startJahr + anzahl; y++) {
      const ist = !!(d.jahre[y] && d.jahre[y].ist);
      const s = jahresSumme(d, y, ist ? 'ist' : 'plan');
      const v = s.vollstaendig ? s.uebrigMonat : null;
      l.push({ jahr: y, uebrigMonat: v, ampel: ampel(d, v), ist });
    }
    return l;
  }

  function inflation(d, jahr) { const v = d.einstellungen.inflation[jahr]; return istZahl(v) ? v : 0.02; }

  // ---------- Zeilen-Editor: Werte ab einem Jahr setzen ----------
  // art: 'konstant' (alle Folgejahre gleich), 'inflation' (je Jahr mit Inflation), 'prozent' (je Jahr + p)
  function fortschreiben(d, p, abJahr, startWert, art, prozent, bisJahr) {
    const bis = bisJahr || jahreBereich(d).bis || abJahr;
    let v = startWert;
    for (let y = abJahr; y <= bis; y++) {
      if (y > abJahr) {
        if (art === 'inflation') v = v * (1 + inflation(d, y));
        else if (art === 'prozent') v = v * (1 + (prozent || 0));
      }
      p.werte[y] = r2(v);
    }
    erweitern(d, abJahr, bis);
  }
  function erweitern(d, von, bis) { const j = d.einstellungen.jahre; if (!j.von || von < j.von) j.von = von; if (!j.bis || bis > j.bis) j.bis = bis; }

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
  function autoKennzahlen(d, jahr) {
    const e = eintraegeJahr(d, 'auto', jahr);
    const summe = e.reduce((s, x) => s + (x.betrag || 0), 0);
    const tank = e.filter(x => klein(x.art) === 'tanken');
    const liter = tank.reduce((s, x) => s + (x.liter || 0), 0), tankEuro = tank.reduce((s, x) => s + (x.betrag || 0), 0);
    const km = d.protokolle.km[jahr] || {};
    const gefahren = istZahl(km.ende) && istZahl(km.start) ? km.ende - km.start : null;
    const getankt = gefahren != null ? gefahren - (km.fremd || 0) : null;
    return {
      summe: r2(summe), proMonat: r2(summe / 12), liter: r2(liter), tankEuro: r2(tankEuro),
      euroProLiter: liter ? Math.round(tankEuro / liter * 1000) / 1000 : null, km: gefahren,
      verbrauch: liter && getankt ? Math.round(liter * 100 / getankt * 100) / 100 : null,
      euroProKm: gefahren ? Math.round(summe / gefahren * 1000) / 1000 : null
    };
  }

  // ---------- Schnelleingabe ----------
  // Feste Kategorien (allgemeine Begriffe). Kategorien aus importierten Protokollen kommen dazu.
  const KATEGORIEN = {
    auto: ['Tanken', 'Autowäsche', 'Parken', 'Versicherung', 'Steuer', 'Inspektion', 'Reifen', 'Instandhaltung', 'Gebühren', 'Schutzbrief', 'Sonstige'],
    gesundheit: ['Arztrechnung', 'Medikamente', 'NEMs', 'Fasten', 'Gerät', 'Sonstige Kosten', 'Erstattung'],
    urlaub: ['Hotel', 'Gesamtkosten', 'Anzahlung', 'Flug', 'Bahn', 'Mietwagen', 'Sonstiges']
  };
  const UNTERARTEN = ['Zahnarzt', 'Blut', 'Augenarzt', 'Hausarzt', 'Sonstige'];
  const STATUS = ['gebucht', 'bezahlt'];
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
    if (i >= 0) { if (liste[i].position) x.position = liste[i].position; if (liste[i].zeile != null) x.zeile = liste[i].zeile; liste[i] = x; } else liste.push(x);
    // Neue Kategorie oder Reise: wie eine gleichartige bisher zugeordnet ist, sonst offen
    return x;
  }
  function eintragLoeschen(d, art, id) { d.protokolle[art] = (d.protokolle[art] || []).filter(e => e.id !== id); }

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
    const istJe = {}, anzahl = {};
    PROTOKOLLE.forEach(art => eintraegeJahr(d, art, jahr).forEach(e => {
      const pid = zielPosition(d, art, e); if (!pid) return;
      anzahl[pid] = (anzahl[pid] || 0) + (art === 'urlaub' ? -99 : 1);   // Reisen werden nie hochgerechnet
      if (e.datum && e.datum <= stichtag) istJe[pid] = r2((istJe[pid] || 0) + (e.betrag || 0));
    }));
    const manuell = (d.jahre[jahr] && d.jahre[jahr].prognoseManuell) || {};
    return d.positionen.map(p => {
      const plan = wert(p, jahr);
      let rechnerisch = plan, art = 'plan', ist = null;
      if (pg.has(p.gruppe)) {
        ist = istJe[p.id] || 0;
        const verteilung = p.verteilung || ((anzahl[p.id] || 0) >= 4 ? 'laufend' : 'einmalig');
        if (verteilung === 'laufend') { art = 'laufend'; rechnerisch = m >= 3 ? r2(ist / m * 12) : r2(ist + (plan || 0) * (12 - m) / 12); }
        else { art = 'einmalig'; rechnerisch = (plan || 0) >= 0 ? r2(Math.max(ist, plan || 0)) : (ist !== 0 ? ist : plan); }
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
    j.prognosen = (j.prognosen || []).filter(s => s.datum !== stichtag).concat([stand]).sort((a, b) => a.datum.localeCompare(b.datum));
    return stand;
  }
  function letztePrognose(d, jahr) { const l = d.jahre[jahr] && d.jahre[jahr].prognosen; return l && l.length ? l[l.length - 1] : null; }

  // ---------- Jahresabschluss ----------
  // Vorschlag je Position: Protokollsumme (falls zugeordnet), sonst Plan. Quelle für die Anzeige.
  function abschlussVorschlag(d, jahr) {
    const pi = protokollIst(d, jahr), pg = protokollGruppen(d);
    const j = d.jahre[jahr] || {};
    return d.positionen.map(p => {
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
    } else if (modus === 'inflation') {
      let v = ist;
      for (let y = jahr + 1; y <= bis; y++) { v = v * (1 + inflation(d, y)); p.werte[y] = r2(v); geaendert.push(y); }
    }
    return geaendert;
  }

  // eingaben: [{ id, ist, fortschreiben: 'nein'|'differenz'|'inflation' }]
  function jahrAbschliessen(d, jahr, eingaben, datum) {
    const j = d.jahre[jahr] || (d.jahre[jahr] = {});
    const werte = {}, folge = {};
    eingaben.forEach(e => {
      const p = position(d, e.id); if (!p || !istZahl(e.ist)) return;
      werte[e.id] = r2(e.ist);
      const plan = wertAus(d, p, jahr, 'planStand');
      if (e.fortschreiben && e.fortschreiben !== 'nein' && plan !== e.ist) folge[e.id] = folgejahreAnpassen(d, p, jahr, plan, e.ist, e.fortschreiben);
    });
    j.ist = { datum, werte };
    if (!j.planStand) j.planStand = { datum: null, werte: momentaufnahme(d, jahr), nachtraeglich: true };
    j.status = 'abgeschlossen'; j.abgeschlossenAm = datum;
    return { werte, folge };
  }
  // Nur das zuletzt abgeschlossene Jahr darf wieder geöffnet werden (späte Korrektur)
  function letztesAbgeschlossen(d) { const l = Object.keys(d.jahre).filter(y => d.jahre[y].status === 'abgeschlossen').map(Number); return l.length ? Math.max(...l) : null; }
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
    return d.positionen.map(p => {
      const basis = vjIst ? wertAus(d, p, vj, 'ist') : wert(p, vj);
      const plan = wert(p, jahr);
      const vorschlag = basis != null ? r2(basis * (1 + inflation(d, jahr))) : null;
      let markiert = false, grund = '';
      if (basis != null && plan != null) {
        const diff = plan - basis;
        if (Math.abs(diff) > ein.schwelleBetrag && Math.abs(diff) > Math.abs(basis) * ein.schwelleProzent) { markiert = true; grund = diff > 0 ? 'höher als Vorjahr' : 'niedriger als Vorjahr'; }
      } else if (basis != null && basis !== 0 && plan == null) { markiert = true; grund = 'Vorjahr mit Wert, kein Plan'; }
      else if (basis == null && plan != null && plan !== 0) { grund = 'neu'; }
      return { id: p.id, gruppe: p.gruppe, name: p.name, basis, basisArt: vjIst ? 'ist' : 'plan', plan, vorschlag, markiert, grund };
    });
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
    return pMap;
  }
  // Neuer Plan aus dem Import, bisherige Jahresstände, Einstellungen und eigene Zuordnungen bleiben
  function planErsetzen(alt, neu) {
    idsAngleichen(alt, neu);
    const d = JSON.parse(JSON.stringify(alt));
    d.gruppen = neu.gruppen; d.positionen = neu.positionen; d.protokolle = neu.protokolle;
    d.einstellungen.inflation = Object.assign({}, alt.einstellungen.inflation, neu.einstellungen.inflation);
    d.einstellungen.jahre = { von: Math.min(alt.einstellungen.jahre.von || 9999, neu.einstellungen.jahre.von), bis: Math.max(alt.einstellungen.jahre.bis || 0, neu.einstellungen.jahre.bis) };
    PROTOKOLLE.forEach(a => { d.zuordnung[a] = Object.assign({}, neu.zuordnung[a], alt.zuordnung[a]); Object.keys(d.zuordnung[a]).forEach(k => { if (!position(d, d.zuordnung[a][k])) delete d.zuordnung[a][k]; }); });
    d.importe = (alt.importe || []).concat(neu.importe || []);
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
    PROTOKOLLE.forEach(art => { const na = (alt.protokolle[art] || []).length, nn = (neu.protokolle[art] || []).length; if (na !== nn) l.push({ art: 'protokoll', protokoll: art, alt: na, neu: nn }); });
    return l;
  }

  return {
    VERSION, PROTOKOLLE, leer, normalisieren, neueId, r2, istZahl, norm, klein, jahreBereich, jahresListe, gruppe, position, positionenVon, wert, wertAus,
    jahresSumme, ampel, ampelBand, inflation, fortschreiben, erweitern, schluessel, eintraegeJahr, zielPosition, protokollSchluessel, protokollIst,
    protokollGruppen, autoKennzahlen, abschlussVorschlag, folgejahreAnpassen, jahrAbschliessen, letztesAbgeschlossen, jahrOeffnen, momentaufnahme,
    KATEGORIEN, UNTERARTEN, STATUS, kategorienFuer, vorschlaege, eintragSpeichern, eintragLoeschen,
    monateVergangen, prognose, prognoseSumme, prognoseStandSpeichern, letztePrognose,
    planungsVergleich, planFestschreiben, positionAnlegen, positionLoeschen, idsAngleichen, planErsetzen, unterschiede
  };
});
