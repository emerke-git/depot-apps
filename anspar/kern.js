// Rechenkern der Ansparphasen-App. Enthält keine persönlichen Daten:
// alle Beträge, Quoten und ISINs kommen aus der Plan-Datei und der Holdings-Excel.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Kern = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TOEPFE = ['Wachstum', 'Dividenden-ETFs', 'Dividendenaktien'];
  const EINKOMMEN = ['Dividenden-ETFs', 'Dividendenaktien'];

  // ---------- Datum ----------
  function d(s) { if (s instanceof Date) return new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth(), s.getUTCDate())); const [y, m, t] = String(s).slice(0, 10).split('-').map(Number); return new Date(Date.UTC(y, m - 1, t)); }
  function iso(dt) { return dt.toISOString().slice(0, 10); }
  function jahrEnde(j) { return new Date(Date.UTC(j, 11, 31)); }

  // ---------- Plan ----------
  function sparrate(plan, jahr) {
    const s = (plan.sparplan || []).find(x => jahr >= x.von && jahr <= x.bis);
    const r = {}; TOEPFE.forEach(t => r[t] = s && s.monat[t] ? s.monat[t] : 0); return r;
  }
  function sonderAufteilung(plan, jahr, variantenIndex) {
    const s = (plan.sonderzahlungen || []).find(x => x.jahr === jahr);
    if (!s) return null;
    const i = variantenIndex != null ? variantenIndex : (s.standard || 0);
    const v = s.varianten[i] || s.varianten[0];
    const r = {}; TOEPFE.forEach(t => r[t] = v.aufteilung[t] || 0); return r;
  }
  function meilenstein(plan, jahr) { return (plan.meilensteine || []).find(m => m.jahr === jahr) || null; }
  function endJahr(plan) { return Math.max.apply(null, plan.meilensteine.map(m => m.jahr)); }
  // Letztes Jahr vor der Entnahme: Startwerte für die Entnahme-App, Deckung und Puffer gelten für dieses Jahresende
  function uebergabeJahr(plan) { return plan.entnahme && plan.entnahme.abJahr ? plan.entnahme.abJahr - 1 : endJahr(plan); }

  // ---------- Fortschreibung ----------
  // Monatlich: Wert × (1 + r)^(1/12) + Sparrate am Monatsende; Sonderzahlung am 31.12. ihres Jahres.
  // Ab plan.entnahme.abJahr: Entnahme je Monat = Quote × Depotwert am 31.12. vor dem ersten Entnahmejahr / 12
  // (oder fester Jahresbetrag plan.entnahme.betrag), anteilig aus den Töpfen.
  // opts.ohneSonder: Liste von Jahren, deren Sonderzahlung schon im Startwert steckt oder ausfällt.
  // opts.varianten: { jahr: Index } für gewählte Aufteilungen.
  function fortschreiben(plan, r, vonDatum, vonToepfe, opts) {
    opts = opts || {};
    const bis = opts.bisJahr || endJahr(plan);
    const f = Math.pow(1 + r, 1 / 12);
    const start = d(vonDatum);
    const w = {}; TOEPFE.forEach(t => w[t] = vonToepfe[t] || 0);
    const punkte = [{ datum: iso(start), toepfe: Object.assign({}, w), wert: summe(w) }];
    let y = start.getUTCFullYear(), m = start.getUTCMonth() + 1; // erster voller Monat nach dem Start
    if (m > 11) { m = 0; y++; }
    const en = plan.entnahme, abJ = en && en.abJahr;
    let entnahmeJahr = abJ && start.getUTCFullYear() >= abJ ? (en.betrag || (opts.entnahmeBasis || summe(w)) * en.quote) : null;
    while (y <= bis) {
      const sp = sparrate(plan, y);
      if (abJ && y >= abJ && entnahmeJahr == null) entnahmeJahr = en.betrag || summe(w) * en.quote; // Wert am 31.12. davor
      if (abJ && y >= abJ && m === 0) entnehmenJanuar(plan, w, entnahmeJahr);
      TOEPFE.forEach(t => { w[t] = w[t] * f + sp[t]; });
      if (abJ && y >= abJ) dividendenAuszahlen(plan, w);
      if (m === 11) {
        if (!(opts.ohneSonder || []).includes(y)) {
          const a = sonderAufteilung(plan, y, (opts.varianten || {})[y]);
          if (a) TOEPFE.forEach(t => { w[t] += a[t]; });
        }
        punkte.push({ datum: iso(jahrEnde(y)), jahr: y, toepfe: Object.assign({}, w), wert: summe(w) });
      } else if (opts.monatlich) {
        punkte.push({ datum: iso(new Date(Date.UTC(y, m + 1, 0))), toepfe: Object.assign({}, w), wert: summe(w) });
      }
      m++; if (m > 11) { m = 0; y++; }
    }
    return punkte;
  }
  // Entnahme laut Masterplan als Jahresentnahme im Januar: die erwarteten Dividenden des Jahres (Dividendenrendite je Topf)
  // plus ein Verkauf aus dem Wachstum für den Rest bis zur Entnahme; der Einkommens-Block wird nicht verkauft.
  // Die Dividenden werden im Lauf des Jahres ausgezahlt statt wieder angelegt. Schalter entnahme.nurDividenden:
  // kein Verkauf, nur die Dividenden (die Lücke kommt aus dem Cash-Puffer).
  function entnehmenJanuar(plan, w, betrag) {
    if (plan.entnahme.nurDividenden) return;
    const dy = plan.divRenditeNeu || {};
    const div = TOEPFE.reduce((a, t) => a + w[t] * (dy[t] || 0), 0);
    w.Wachstum -= Math.max(0, betrag - div);
  }
  function dividendenAuszahlen(plan, w) {
    const dy = plan.divRenditeNeu || {};
    TOEPFE.forEach(t => { w[t] -= w[t] * (dy[t] || 0) / 12; });
  }
  function summe(o) { return TOEPFE.reduce((s, t) => s + (o[t] || 0), 0); }

  // Planpfad ab Startwert des Plans (Anteile egal, nur Summe): Wert zu einem Datum, linear zwischen Monatsenden.
  function planWert(plan, art, datum) {
    const r = plan.rendite[art];
    const p = fortschreiben(plan, r, plan.start.datum, { Wachstum: plan.start.wert }, { monatlich: true });
    const t = d(datum).getTime();
    for (let i = 1; i < p.length; i++) {
      const a = d(p[i - 1].datum).getTime(), b = d(p[i].datum).getTime();
      if (t <= b) return p[i - 1].wert + (p[i].wert - p[i - 1].wert) * Math.max(0, (t - a)) / (b - a);
    }
    return p[p.length - 1].wert;
  }

  // ---------- Ist-Daten ----------
  // holdings = { verlauf: [{Stichtag, Block, Wert, ...}], positionen: [...], xray: [...], markt: [...] }
  function stichtage(holdings) {
    const map = {};
    (holdings.verlauf || []).forEach(z => {
      if (!z.datum || !TOEPFE.includes(z.block)) return;
      const k = z.datum; map[k] = map[k] || { datum: k, toepfe: {}, bemerkung: '' };
      map[k].toepfe[z.block] = z; if (z.bemerkung) map[k].bemerkung = z.bemerkung;
    });
    return Object.values(map).sort((a, b) => a.datum < b.datum ? -1 : 1).map(s => {
      const werte = {}; TOEPFE.forEach(t => werte[t] = s.toepfe[t] ? s.toepfe[t].wert : 0);
      const wert = summe(werte);
      const dividenden = TOEPFE.reduce((x, t) => x + (s.toepfe[t] && s.toepfe[t].dividenden || 0), 0);
      const anteile = {}; TOEPFE.forEach(t => anteile[t] = wert ? werte[t] / wert : 0);
      anteile.Einkommen = anteile['Dividenden-ETFs'] + anteile['Dividendenaktien'];
      return Object.assign(s, { werte, wert, dividenden, anteile });
    });
  }

  function ampel(plan, st) {
    const ersterJahr = Math.min.apply(null, plan.meilensteine.map(m => m.jahr));
    if (+st.datum.slice(0, 4) < ersterJahr) return { farbe: 'start', ziel: null, unter: null, abstandZiel: null, abstandUnter: null };
    const ziel = planWert(plan, 'ziel', st.datum), unter = planWert(plan, 'untergrenze', st.datum);
    const farbe = st.wert >= ziel ? 'gruen' : st.wert >= unter ? 'gelb' : 'rot';
    return { farbe, ziel, unter, abstandZiel: st.wert - ziel, abstandUnter: st.wert - unter };
  }

  // Im Kalenderjahr eingegangene Brutto-Dividenden laut Positionen eines Stichtags: gezahlt seit 1.1. plus noch erwartet.
  // null, wenn der Stichtag keine gezahlten Dividenden kennt (ältere Dateien).
  function divJahr(positionen) {
    const ps = positionen || []; if (!ps.some(p => p.divYtd != null)) return null;
    const toepfe = {}; TOEPFE.forEach(t => toepfe[t] = 0);
    ps.forEach(p => { if (toepfe[p.block] != null) toepfe[p.block] += (p.divYtd || 0) + (p.divRest || 0); });
    return { gesamt: TOEPFE.reduce((a, t) => a + toepfe[t], 0), toepfe };
  }

  // Dividenden-Ampel: im Kalenderjahr eingegangene Dividenden (am 31.12. gezahlt, sonst gezahlt plus noch erwartet,
  // st.divJahr) gegen den Dividenden-Meilenstein dieses Jahres. Vor dem ersten Meilenstein 'start', ohne Wert 'fehlt'.
  function divAmpel(plan, st) {
    const j = +st.datum.slice(0, 4), m = meilenstein(plan, j);
    if (!m) return { farbe: 'start', ziel: null, unter: null };
    const v = st.divJahr ? st.divJahr.gesamt : null;
    if (v == null) return { farbe: 'fehlt', ziel: m.divZiel, unter: m.divUntergrenze };
    const farbe = v >= m.divZiel ? 'gruen' : v >= m.divUntergrenze ? 'gelb' : 'rot';
    return { farbe, wert: v, ziel: m.divZiel, unter: m.divUntergrenze, abstandZiel: v - m.divZiel, abstandUnter: v - m.divUntergrenze };
  }

  // Zwei Jahresend-Stichtage (Dezember) in Folge unter der Untergrenze?
  function zweiJahreRot(plan, liste) {
    const dez = liste.filter(s => s.datum.slice(5, 7) === '12');
    const byJahr = {}; dez.forEach(s => byJahr[s.datum.slice(0, 4)] = s);
    const jahre = Object.keys(byJahr).sort();
    for (let i = 1; i < jahre.length; i++) {
      if (+jahre[i] - +jahre[i - 1] !== 1) continue;
      if (ampel(plan, byJahr[jahre[i]]).farbe === 'rot' && ampel(plan, byJahr[jahre[i - 1]]).farbe === 'rot') return +jahre[i];
    }
    return null;
  }

  // Dividendenrendite je Topf aus dem Stichtag (Dividenden p.a. erwartet / Wert)
  function divRenditen(st) {
    const r = {}; TOEPFE.forEach(t => { const z = st.toepfe[t]; r[t] = z && z.wert ? (z.dividenden || 0) / z.wert : 0; }); return r;
  }

  // Prognose Ende Planjahr ab letztem Stichtag, für beide Renditen.
  function prognose(plan, st, opts) {
    opts = opts || {};
    const dr = divRenditen(st), neu = plan.divRenditeNeu || dr;
    const res = {};
    ['ziel', 'untergrenze'].forEach(art => {
      // monatlich wie der Planpfad, damit Sonderzahlungen in Fortschreibung und Band gleich als Stufe erscheinen
      const p = fortschreiben(plan, plan.rendite[art], st.datum, st.werte, Object.assign({}, opts, { monatlich: true }));
      const uj = uebergabeJahr(plan);
      const ende = p.find(q => q.jahr === uj) || (+st.datum.slice(0, 4) > uj ? p[0] : p[p.length - 1]), schluss = p[p.length - 1];
      // Bestand mit heutiger Dividendenrendite, neues Geld (Sparraten, Sonderzahlungen) mit der Rendite für neues Geld
      const bestand = fortschreiben(Object.assign({}, plan, { sparplan: [], sonderzahlungen: [] }), plan.rendite[art], st.datum, st.werte, opts);
      const b = bestand.find(q => q.jahr === ende.jahr) || bestand[0];
      const div = TOEPFE.reduce((s, t) => s + b.toepfe[t] * dr[t] + (ende.toepfe[t] - b.toepfe[t]) * neu[t], 0);
      const entnahme = ende.wert * plan.entnahmeQuote;
      const einkommen = (ende.toepfe['Dividenden-ETFs'] + ende.toepfe['Dividendenaktien']) / ende.wert;
      res[art] = { punkte: p, ende, schluss, dividenden: div, entnahme, deckung: div / entnahme, luecke: Math.max(0, entnahme - div), einkommen, anteilAktien: ende.toepfe['Dividendenaktien'] / ende.wert };
    });
    return res;
  }

  function deckungHeute(plan, st) { return st.dividenden / (st.wert * plan.entnahmeQuote); }

  // Zweite Bedingung: (Entnahme − Dividenden) × Jahre ≤ Cash-Puffer ohne Notgroschen
  function pufferCheck(plan, luecke, pufferGesamt) {
    const c = plan.cashPuffer; if (!c) return null;
    const gesamt = pufferGesamt != null ? pufferGesamt : c.ziel;
    const verfuegbar = gesamt - c.notgroschen, bedarf = luecke * c.jahreLuecke;
    return { bedarf, verfuegbar, ok: bedarf <= verfuegbar, istWert: pufferGesamt != null };
  }

  // ---------- Crash-Protokoll ----------
  function crashStufe(plan, abstand) {
    if (abstand == null || isNaN(abstand)) return null;
    const a = Math.abs(abstand), c = plan.crash;
    if (a > c.stufe2) return { stufe: 2, text: 'Stufe 2: Wertpapierkredit-Tranchen bei −' + Math.round(c.kreditTranchen[0] * 100) + ' % und −' + Math.round(c.kreditTranchen[1] * 100) + ' % in den All-World prüfen, Sparpläne wie Stufe 1.' };
    if (a > c.stufe1) return { stufe: 1, text: 'Stufe 1: Dividenden-ETF- und Aktien-Sparpläne pausieren, alle freien Raten in den All-World.' };
    if (a >= c.zurueck) return { stufe: 0, text: 'Kein Crash. Wer in Stufe 1 war, bleibt dort, bis der Abstand unter ' + Math.round(c.zurueck * 100) + ' % fällt.' };
    return { stufe: 0, text: 'Normalplan.' };
  }

  // Abstand zum Allzeithoch aus einer Kursreihe [{datum, kurs}]
  function abstandAllzeithoch(reihe) {
    if (!reihe || !reihe.length) return null;
    const s = reihe.slice().sort((a, b) => a.datum < b.datum ? -1 : 1);
    let max = -Infinity, maxDatum = null; s.forEach(p => { if (p.kurs > max) { max = p.kurs; maxDatum = p.datum; } });
    const letzt = s[s.length - 1];
    return { abstand: letzt.kurs / max - 1, hoch: max, hochDatum: maxDatum, kurs: letzt.kurs, datum: letzt.datum };
  }

  // ---------- Sonderzahlungen ----------
  // ctx = { anteile: {...}, deckung, xray: {USA: 0.5, ...} }
  function istWert(name, ctx) {
    const [art, k] = name.split('.');
    if (art === 'anteil') return ctx.anteile ? ctx.anteile[k] : null;
    if (art === 'xray') return ctx.xray && ctx.xray[k] != null ? ctx.xray[k] : null;
    if (art === 'deckung') return ctx.deckung != null ? ctx.deckung : null;
    return null;
  }
  const NAMEN = { 'anteil.Dividendenaktien': 'Einzelaktien-Anteil', 'anteil.Einkommen': 'Einkommens-Block', 'xray.Finanzen': 'Finanzsektor (X-Ray)', 'xray.USA': 'USA (X-Ray)', 'xray.Europa': 'Europa (X-Ray)', deckung: 'Dividendendeckung' };
  function pruefe(b, ctx) {
    const ist = istWert(b.wert, ctx);
    const ok = ist == null ? null : b.op === '<' ? ist < b.grenze : b.op === '<=' ? ist <= b.grenze : b.op === '>' ? ist > b.grenze : ist >= b.grenze;
    return { name: NAMEN[b.wert] || b.wert, op: b.op, grenze: b.grenze, ist, erfuellt: ok };
  }
  function sonderzahlung(plan, jahr, ctx) {
    const s = (plan.sonderzahlungen || []).find(x => x.jahr === jahr);
    if (!s) return null;
    const varianten = s.varianten.map((v, i) => {
      const p = v.bedingungen.map(b => pruefe(b, ctx));
      const oder = v.bedingungen.some(b => b.oder);
      let gilt;
      if (!p.length) gilt = true;
      else if (oder) gilt = p.some(x => x.erfuellt === true) ? true : p.every(x => x.erfuellt === false) ? false : null;
      else gilt = p.every(x => x.erfuellt === true) ? true : p.some(x => x.erfuellt === false) ? false : null;
      return { index: i, name: v.name, text: v.text, aufteilung: v.aufteilung, bedingungen: p, oder, gilt };
    });
    // Gewählt: die erste Variante mit Bedingungen, die gilt; sonst die erste ohne Bedingungen; sonst offen
    let gewaehlt = varianten.find(v => v.bedingungen.length && v.gilt === true) || null;
    if (!gewaehlt && varianten.every(v => !v.bedingungen.length || v.gilt === false)) gewaehlt = varianten.find(v => !v.bedingungen.length) || null;
    return { jahr, betrag: s.betrag, hinweis: s.hinweis, varianten, gewaehlt };
  }

  // ---------- Termine ----------
  function termine(plan, abDatum, bisJahr) {
    const ab = d(abDatum), out = [];
    for (let y = ab.getUTCFullYear(); y <= bisJahr; y++) {
      (plan.termine.jaehrlich || []).forEach(t => out.push({ datum: y + '-' + t.tag, text: t.text, id: y + '-' + t.tag }));
    }
    (plan.termine.einmalig || []).forEach(t => out.push(Object.assign({ id: t.datum + '-e' }, t)));
    return out.filter(t => d(t.datum) >= ab).sort((a, b) => a.datum < b.datum ? -1 : a.datum > b.datum ? 1 : 0);
  }

  // ---------- Einzelaktien ----------
  // positionen: Zeilen des letzten Stichtags [{isin, name, wert, block}], einzahlungen: {isin: Euro} (optional)
  function einzelaktien(plan, positionen, jahr, einzahlungen, depotWert) {
    const e = plan.einzelaktien, pos = {};
    (positionen || []).forEach(p => pos[p.isin] = p);
    return e.titel.map(t => {
      const p = pos[t.isin];
      const deckel = e.deckelErhoehungAb && jahr >= e.deckelErhoehungAb && t.deckelErhoeht ? t.deckelErhoeht : e.deckel; // Jahr und Betrag aus der Plan-Datei
      const wert = p ? p.wert : 0;
      const einzahlung = einzahlungen && einzahlungen[t.isin] != null ? einzahlungen[t.isin] : null;
      let status;
      if (t.rolle === 'Melkkuh') status = 'Melkkuh: keine Käufe, Dividenden in Qualitätswerte oder ETFs';
      else if (t.rolle === 'Reserve' && !wert) status = 'Reserve, noch nicht gekauft';
      else if (wert >= e.reinvestGrenze) status = 'Über ' + e.reinvestGrenze.toLocaleString('de-DE') + ' €: Dividenden in die Kern-ETFs';
      else if (einzahlung != null && einzahlung < deckel) status = 'Einzahlung bis Deckel offen';
      else status = 'Dividenden reinvestieren bis ' + e.reinvestGrenze.toLocaleString('de-DE') + ' €';
      return { isin: t.isin, name: t.name, rolle: t.rolle, hinweis: t.hinweis || '', deckel, wert, einzahlung, anteilDepot: depotWert ? wert / depotWert : 0, status };
    }).sort((a, b) => b.wert - a.wert);
  }

  // ---------- IZF (XIRR) ----------
  function xirr(zahlungen) {
    if (!zahlungen.length) return null;
    const t0 = d(zahlungen[0].datum).getTime();
    const ts = zahlungen.map(z => (d(z.datum).getTime() - t0) / 864e5 / 365);
    const f = r => zahlungen.reduce((s, z, i) => s + z.betrag / Math.pow(1 + r, ts[i]), 0);
    let lo = -0.99, hi = 10, flo = f(lo), fhi = f(hi);
    if (flo * fhi > 0) return null;
    for (let i = 0; i < 200; i++) { const mid = (lo + hi) / 2, fm = f(mid); if (Math.abs(fm) < 1e-7) return mid; if (flo * fm < 0) { hi = mid; fhi = fm; } else { lo = mid; flo = fm; } }
    return (lo + hi) / 2;
  }

  // Rendite eines Zeitraums (z. B. seit Jahresbeginn), geldgewichtet; opts.proJahr: als IZF p.a. hochgerechnet (wie Parqet), sonst für den Zeitraum:
  // Startwert als Kauf am Startdatum, Zahlungsströme dazwischen (Kauf negativ, Verkauf/Dividende positiv), Endwert am Enddatum.
  function izfZeitraum(start, zahlungen, ende, opts) {
    if (!start || !ende || !(start.wert > 0) || ende.wert == null || ende.datum <= start.datum) return null;
    const z = [{ datum: start.datum, betrag: -start.wert }].concat((zahlungen || []).filter(x => x.datum > start.datum && x.datum <= ende.datum), [{ datum: ende.datum, betrag: ende.wert }])
      .sort((a, b) => a.datum < b.datum ? -1 : a.datum > b.datum ? 1 : 0);
    const r = xirr(z); if (r == null) return null;
    if (opts && opts.proJahr) return r;
    const jahre = (d(ende.datum) - d(start.datum)) / 864e5 / 365;
    return Math.pow(1 + r, jahre) - 1;
  }

  // Brutto-Dividenden für das Jahr des Stichtags (gezahlt + noch erwartet) und eine Schätzung für das Folgejahr.
  // Laufendes Jahr: gezahlt laut Positionen (divYtd), Rest laut Positionen (divRest) oder anteilig aus der Jahresdividende.
  // Folgejahr (im Kalenderjahr eingegangen): Mittel aus der Jahresdividende am Ende des laufenden Jahres und am Ende
  // des Folgejahres; die Sonderzahlung kommt zum Jahresende und zahlt im Folgejahr noch nichts.
  // Jahresdividende Ende Folgejahr (ende): Bestand × (1 + Div.-Wachstum) plus neues Geld mit voller Jahresrendite.
  function divSchaetzung(plan, st, positionen, opts) {
    opts = opts || {};
    const jahr = +st.datum.slice(0, 4), folge = jahr + 1, tag = d(st.datum);
    const restTage = Math.max(0, (jahrEnde(jahr) - tag) / 864e5), restMonate = 11 - tag.getUTCMonth();
    const neu = plan.divRenditeNeu || divRenditen(st);
    const ps = positionen || [], mitYtd = ps.some(p => p.divYtd != null), mitRest = ps.some(p => p.divRest != null);
    const spJ = sparrate(plan, jahr), spF = sparrate(plan, folge);
    const ohne = (opts.ohneSonder || []).includes(folge), so = ohne ? null : sonderAufteilung(plan, folge);
    const toepfe = {};
    TOEPFE.forEach(t => {
      const z = st.toepfe[t] || {}, div = z.dividenden || 0, g = z.divWachstum || 0, n = neu[t] || 0;
      const gezahlt = mitYtd ? ps.filter(p => p.block === t).reduce((x, p) => x + (p.divYtd || 0), 0) : null;
      // Rest: je Position die Zahlungen im gleichen Zeitraum des Vorjahres (je Anteil × heutige Stückzahl), sonst anteilig
      const erwartet = mitRest ? ps.filter(p => p.block === t).reduce((x, p) => x + (p.divRest || 0), 0) : div * restTage / 365;
      const bestand = div * (1 + g), neuJ = spJ[t] * restMonate * n, neuF = spF[t] * 12 * n, soF = so ? (so[t] || 0) * n : 0;
      const endeJahr = div + neuJ, ende = bestand + neuJ + neuF + soF;
      const folge = (endeJahr + ende - soF) / 2;
      toepfe[t] = { gezahlt, erwartet, jahrGesamt: gezahlt != null ? gezahlt + erwartet : null, bestand, spar: neuJ + neuF / 2, sonder: 0, sonderEnde: soF, folge, ende };
    });
    const sum = k => TOEPFE.reduce((x, t) => x + (toepfe[t][k] || 0), 0);
    // Ampel (rot / grün / blau): im Kalenderjahr eingegangen gegen den Dividenden-Meilenstein des Jahres
    const ampel = (v, k) => k && v != null ? (v < k.unter ? 'rot' : v > k.ziel ? 'blau' : 'gruen') : 'start';
    const folgeGesamt = sum('folge'), jahrGesamt = mitYtd ? sum('gezahlt') + sum('erwartet') : null;
    const k = divKorridor(plan, folge), kJ = divKorridor(plan, jahr);
    return { jahr, folge, toepfe, mitYtd, mitRest, endeFolge: sum('ende'), korridor: k, farbe: ampel(folgeGesamt, k), korridorJahr: kJ, farbeJahr: ampel(jahrGesamt, kJ),
      gezahlt: mitYtd ? sum('gezahlt') : null, erwartet: sum('erwartet'), jahrGesamt,
      bestand: sum('bestand'), spar: sum('spar'), sonder: sum('sonderEnde'), folgeGesamt, sonderOhne: ohne };
  }

  // Netto ohne Freistellungsauftrag: Abgeltungsteuer 25 % plus Solidaritätszuschlag (26,375 %), ohne Kirchensteuer;
  // Aktienfonds mit 30 % Teilfreistellung. Abweichende Sätze optional in plan.steuer ({ satz, teilfreistellung: { Topf: Anteil } }).
  const STEUER = { satz: 0.26375, teilfreistellung: { 'Wachstum': 0.3, 'Dividenden-ETFs': 0.3, 'Dividendenaktien': 0 } };
  function nettoFaktor(plan, topf) {
    const st = (plan && plan.steuer) || {}, satz = st.satz != null ? st.satz : STEUER.satz;
    const tf = Object.assign({}, STEUER.teilfreistellung, st.teilfreistellung);
    return 1 - satz * (1 - (tf[topf] || 0));
  }

  // Dividenden-Korridor (Untergrenze bis Ziel) für das Jahresende eines Jahres, zwischen Meilensteinen linear; vor dem ersten Meilenstein null
  function divKorridor(plan, jahr) {
    const ms = (plan.meilensteine || []).filter(m => m.divZiel != null).sort((a, b) => a.jahr - b.jahr);
    if (!ms.length || jahr < ms[0].jahr || jahr > ms[ms.length - 1].jahr) return null;
    const m = ms.find(x => x.jahr === jahr); if (m) return { unter: m.divUntergrenze, ziel: m.divZiel };
    const a = ms.filter(x => x.jahr < jahr).pop(), b = ms.find(x => x.jahr > jahr), f = (jahr - a.jahr) / (b.jahr - a.jahr);
    return { unter: a.divUntergrenze + (b.divUntergrenze - a.divUntergrenze) * f, ziel: a.divZiel + (b.divZiel - a.divZiel) * f };
  }

  // Dividenden-Trend gegen den Vorjahres-Stichtag (Evas Schema): richtung = Dividendenrendite (auf/ab/gleich),
  // farbe = Dividende je Anteil der letzten 12 Monate (dps12): gruen gestiegen, grau ±1 %, rot gesunken, null unbekannt.
  // Kein Trend (null) für Titel, die zum Vorjahres-Stichtag noch kein volles Jahr im Depot waren.
  // Veröffentlichte Ausschüttungen (Recherche beim Stichtag, Originalwährung): 12 Monate gegen die 12 Monate davor,
  // Rendite heute gegen die veröffentlichte Rendite vor 12 Monaten. Braucht keinen Vorjahres-Stichtag und gilt auch für junge Titel.
  const rund4 = x => Math.round(x * 1e4) / 1e4;
  const pfeilR = r => r > 0 ? 'auf' : r < 0 ? 'ab' : 'gleich';
  const farbeD = x => x == null ? null : x > 0.01 ? 'gruen' : x < -0.01 ? 'rot' : 'grau';
  const veroeff = p => p && p.aus12 != null && p.aus12Vj > 0;
  function divTrend(p, q, vjDatum) {
    // Richtung: veröffentlichte Rendite heute gegen die vor 12 Monaten (gleiche Methode auf beiden Seiten)
    if (veroeff(p) && p.renditeVj > 0 && p.renditeAkt > 0) {
      const dps = p.aus12 / p.aus12Vj - 1, vorher = p.renditeVj;
      return { richtung: pfeilR(rund4(p.renditeAkt - vorher)), farbe: farbeD(dps), vorher, jetzt: p.renditeAkt, dps, dpsVorher: p.aus12Vj, dpsJetzt: p.aus12,
        waehrung: p.ausWaehrung || null, quelle: p.ausQuelle || null, angekuendigt: p.ausAng > 0 ? p.ausAng : null, prognose: p.divRendite > 0 ? p.divRendite : null, veroeffentlicht: true, seit: null };
    }
    if (!p || !q || !vjDatum || !(p.divRendite > 0) || !(q.divRendite > 0)) return null;
    const grenze = iso(new Date(d(vjDatum).getTime() - 365 * 864e5)); if (q.seit && q.seit > grenze) return null;
    const dps = p.dps12 > 0 && q.dps12 > 0 ? p.dps12 / q.dps12 - 1 : p.dps12 === 0 && q.dps12 > 0 ? -1 : null;
    return { richtung: pfeilR(rund4(p.divRendite - q.divRendite)), farbe: farbeD(dps), vorher: q.divRendite, jetzt: p.divRendite, dps, dpsVorher: q.dps12, dpsJetzt: p.dps12, seit: q.datum };
  }
  // Für einen Topf: Farbe aus der Dividende je Anteil der gehaltenen Titel. Decken veröffentlichte Ausschüttungen mindestens 80 % des
  // Topfwerts ab, zählt deren wertgewichtete Veränderung (Originalwährung, ohne Wechselkurs); sonst die Parqet-Zahlungen gegen den
  // Vorjahres-Stichtag (heutige Stückzahl, ohne Zukäufe). Richtung: Topfrendite gegen den Vorjahres-Stichtag, ohne ihn die
  // wertgewichtete veröffentlichte Rendite vor 12 Monaten.
  function topfDivTrend(stJetzt, stVj, posJetzt, posVj, topf) {
    const ps = (posJetzt || []).filter(p => p.block === topf && p.wert > 0), summe = ps.reduce((s, p) => s + p.wert, 0);
    const pv = ps.filter(veroeff), sv = pv.reduce((s, p) => s + p.wert, 0), abgedeckt = summe > 0 && sv / summe >= 0.8;
    const a = (stJetzt && stJetzt.toepfe[topf]) || {}, b = (stVj && stVj.toepfe[topf]) || {};
    let rJ = a.wert ? a.dividenden / a.wert : null, rV = b.wert ? b.dividenden / b.wert : null, seit = stVj ? stVj.datum : null;
    if (!(rV > 0) && abgedeckt && pv.every(p => p.renditeVj > 0 && p.renditeAkt > 0)) {
      rJ = pv.reduce((s, p) => s + p.wert * p.renditeAkt, 0) / sv; rV = pv.reduce((s, p) => s + p.wert * p.renditeVj, 0) / sv; seit = null;
    }
    if (!(rJ > 0) || !(rV > 0)) return null;
    let dps = null;
    if (abgedeckt) dps = pv.reduce((s, p) => s + p.wert * (p.aus12 / p.aus12Vj - 1), 0) / sv;
    else if (stVj) {
      const grenze = iso(new Date(d(stVj.datum).getTime() - 365 * 864e5)), vor = {}; (posVj || []).forEach(q => { vor[q.isin] = q; });
      let jetzt = 0, vorher = 0;
      ps.forEach(p => { const q = vor[p.isin]; if (!q || (q.seit && q.seit > grenze) || p.dps12 == null || !(q.dps12 > 0)) return; jetzt += p.stueck * p.dps12; vorher += p.stueck * q.dps12; });
      dps = vorher > 0 ? jetzt / vorher - 1 : null;
    }
    return { richtung: pfeilR(rund4(rJ - rV)), farbe: farbeD(dps), vorher: rV, jetzt: rJ, dps, seit, topf: true, veroeffentlicht: abgedeckt };
  }

  // 25-%-Regel: letzter Dividenden-Check, Rückgang gegen die höchste reguläre Jahresdividende der letzten 3 Jahre
  function kuerzungen(liste, grenze) {
    grenze = grenze == null ? 0.25 : grenze;
    const l = (liste || []).filter(z => z.datum);
    if (!l.length) return { farbe: 'start', datum: null, zeilen: [], anzahl: 0 };
    const datum = l.map(z => z.datum).sort().pop();
    const zeilen = l.filter(z => z.datum === datum).map(z => {
      const r = z.rueckgang != null ? z.rueckgang : (z.aktuell != null && z.hoechste ? Math.max(0, 1 - z.aktuell / z.hoechste) : null);
      const status = r == null ? 'offen' : r > grenze ? (z.ausnahme ? 'ausnahme' : 'verkauf') : r > 0.0005 ? 'gekuerzt' : 'ok';
      return Object.assign({}, z, { rueckgang: r, status });
    }).sort((a, b) => { const R = { verkauf: 0, ausnahme: 1, offen: 2, gekuerzt: 3, ok: 4 }; return R[a.status] - R[b.status] || (b.rueckgang || 0) - (a.rueckgang || 0); });
    const hat = s => zeilen.some(z => z.status === s);
    const farbe = hat('verkauf') ? 'rot' : (hat('ausnahme') || hat('gekuerzt') || hat('offen')) ? 'gelb' : 'gruen';
    return { farbe, datum, zeilen, anzahl: zeilen.length, grenze };
  }

  return { divTrend, topfDivTrend, divSchaetzung, divKorridor, nettoFaktor, divJahr, kuerzungen, TOEPFE, EINKOMMEN, sparrate, sonderAufteilung, meilenstein, endJahr, uebergabeJahr, fortschreiben, planWert, stichtage, ampel, divAmpel, zweiJahreRot, divRenditen, prognose, deckungHeute, pufferCheck, crashStufe, abstandAllzeithoch, sonderzahlung, termine, einzelaktien, xirr, izfZeitraum, iso, d };
});
