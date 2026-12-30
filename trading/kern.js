// Rechenkern der Trading-App: Scheine erkennen, FIFO je Schein, Basiswert-Pakete, Signale,
// Kauf-Prüfung und Kennzahlen. Ohne Oberfläche, läuft auch in Node (Test).
// Alle Beträge vor Steuern; Einstand inkl. Kaufgebühren, Erlös abzüglich Verkaufsgebühren.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Kern = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- Regeln ----------
  const REGELN = {
    minLaufzeitKauf: { wert: 36, einheit: 'Monate', text: 'Mindest-Restlaufzeit beim Kauf' },
    pruefMonate: { wert: 12, einheit: 'Monate', text: 'Entscheiden bei Restlaufzeit: im Plus rollen, im Minus halten' },
    zielDelta: { wert: 0.6, einheit: '', text: 'Ziel-Delta beim Kauf und beim Rollen' },
    gewinnVon: { wert: 2, einheit: 'Monate', text: 'Letztes Gewinnfenster vor Verfall, ab' },
    gewinnBis: { wert: 4, einheit: 'Monate', text: 'Letztes Gewinnfenster vor Verfall, bis' },
    abschreibenVerlust: { wert: -0.8, einheit: '%', text: 'Abschreiben ab Veränderung' },
    abschreibenMonate: { wert: 6, einheit: 'Monate', text: 'Abschreiben unter Restlaufzeit' },
    ziel: { wert: 1.0, einheit: '%', text: '100 %-Regel: Einsatz verkaufen ab Gewinn' },
    restStopp: { wert: -0.4, einheit: '%', text: 'Restposition verkaufen ab Rückgang gegen Teilverkaufskurs' },
    spielgeld: { wert: 0.15, einheit: '%', text: 'Spielgeld höchstens Anteil am Kapital-Topf' },
    // Grenzen in Euro und Anzahl: keine Standardwerte im Code, eigene Werte stehen nur in der Daten-Datei (regeln).
    maxJePaket: { wert: null, einheit: '€', text: 'Obergrenze je Basiswert-Paket (gebunden; Ausnahmen je Paket)', grenze: true },
    minSchein: { wert: null, einheit: '€', text: 'Mindestbetrag je neuem Schein', grenze: true },
    maxBasiswerte: { wert: null, einheit: '', text: 'Basiswerte gleichzeitig höchstens', grenze: true },
    maxKapital: { wert: null, einheit: '€', text: 'Investiertes Kapital höchstens', grenze: true },
    minAbstand52: { wert: -0.2, einheit: '%', text: 'Einstieg: Basiswert unter 52-Wochen-Hoch mindestens' },
    maxEtp: { wert: null, einheit: '€', text: 'Hebel-ETP höchstens je Position', grenze: true },
    lfRot: { wert: -0.3, einheit: '%', text: 'Langfrist-Ampel rot unter Veränderung' },
    lfGelb: { wert: 0.5, einheit: '%', text: 'Langfrist-Ampel gelb über Veränderung' },
    lfGruenIzf: { wert: 0.1, einheit: '%', text: 'Langfrist-Ampel grün ab IZF' }
  };
  // Langfrist-Positionen stehen nur in der Datendatei (einstellungen.langfrist), nicht im Code
  const LANGFRIST = [];

  const gesetzt = v => typeof v === 'number' && isFinite(v);
  // Grenzen ohne eigenen Wert in der Daten-Datei
  const fehlendeGrenzen = R => Object.keys(REGELN).filter(k => REGELN[k].grenze && !gesetzt(R[k]));

  // Wirksame Regeln für ein Jahr: Standard, dann eigene Werte, dann Stände ab Jahr (aufsteigend)
  function regeln(daten, jahr) {
    const r = {};
    for (const k in REGELN) r[k] = REGELN[k].wert;
    Object.assign(r, (daten && daten.regeln) || {});
    ((daten && daten.staende) || []).filter(s => s.ab <= jahr).sort((a, b) => a.ab - b.ab).forEach(s => Object.assign(r, s.werte));
    return r;
  }

  // ---------- Scheine erkennen ----------
  const ALIAS = [
    [/^alphab|alphabet/i, 'Alphabet'], [/heidelmt|heidelberg ?mat/i, 'Heidelberg Materials'], [/m\.?r(ü|ue)ck|münchener r/i, 'Münchener Rück'],
    [/nordisk|^novo/i, 'Novo Nordisk'], [/servicen/i, 'ServiceNow'], [/crowdstr/i, 'CrowdStrike'], [/rheinme/i, 'Rheinmetall'],
    [/asml/i, 'ASML'], [/microso/i, 'Microsoft'], [/dt\.? ?post|deutsche post/i, 'Deutsche Post'], [/snowflak/i, 'Snowflake'],
    [/^super\b|super ?micro/i, 'Super Micro'], [/^vw|volkswagen/i, 'Volkswagen'], [/nvidia/i, 'NVIDIA'], [/amazon/i, 'Amazon'],
    [/paypal/i, 'PayPal'], [/salesforce/i, 'Salesforce'], [/walmart/i, 'Walmart'], [/^sap\b/i, 'SAP'], [/mercedes/i, 'Mercedes-Benz'],
    [/^3m\b|basket \(3m/i, '3M'], [/aixtron/i, 'Aixtron'], [/sk hynix/i, 'SK Hynix'], [/broadcom/i, 'Broadcom'], [/marvell/i, 'Marvell'],
    [/nebius/i, 'Nebius'], [/palantir/i, 'Palantir'], [/mongodb/i, 'MongoDB'], [/evonik/i, 'Evonik'], [/siemens/i, 'Siemens'],
    [/\bibm\b/i, 'IBM'], [/bayer/i, 'Bayer'], [/basf/i, 'BASF'], [/shell/i, 'Shell'], [/lvmh/i, 'LVMH'], [/tesla/i, 'Tesla'],
    [/british american|^bat\b/i, 'BAT'], [/\bups\b/i, 'UPS'], [/sixt/i, 'Sixt'], [/jd\.com/i, 'JD.com'], [/dell/i, 'Dell'],
    [/nasdaq ?100/i, 'Nasdaq 100 (3x)'], [/s&p ?500/i, 'S&P 500 (3x)'], [/silver/i, 'Silber (Hebel-ETP)'], [/vaneck.*semi/i, 'VanEck Semiconductor']
  ];
  function basiswertName(s) {
    s = String(s || '').trim();
    for (const [re, n] of ALIAS) if (re.test(s)) return n;
    return s.replace(/\b(Corp\.?|Inc\.?|Co|plc|AG|SE|Holdings?|Class [AB]|Optionsschein)\b/gi, '').replace(/\s+/g, ' ').trim() || 'Unbekannt';
  }
  function emittent(n) {
    const m = n.match(/\[(.+?)\]/); const t = (m ? m[1] : n).toLowerCase();
    if (/hsbc/.test(t)) return 'HSBC'; if (/socgen|societe generale/.test(t)) return 'SocGen'; if (/vontobel/.test(t)) return 'Vontobel';
    if (/ubs/.test(t)) return 'UBS'; if (/citi/.test(t)) return 'Citi'; if (/wisdomtree|etfs /.test(t)) return 'WisdomTree';
    return '';
  }
  function jahr4(y) { y = +y; return y < 100 ? 2000 + y : y; }

  // Liefert null für Wertpapiere, die nicht zum Trading gehören (ETFs, Aktien, Anleihen)
  function erkennen(name, isin, eigene) {
    const n = String(name || '').trim();
    const lf = (eigene && eigene.langfrist) || LANGFRIST;
    if (lf.includes(isin)) return { art: 'langfrist', richtung: 'long', basiswert: basiswertName(n), emittent: '', verfall: null, basispreis: null };
    if (/UCITS/i.test(n) && !/leveraged|\b3x\b/i.test(n)) return null;
    let art = null, richtung = 'long';
    if (/turbo ?p|put/i.test(n)) { art = /turbo/i.test(n) ? 'turbo' : 'put'; richtung = 'short'; }
    else if (/turbo|minil|knock/i.test(n)) art = 'turbo';
    else if (/faktl|faktor/i.test(n)) art = 'faktor';
    else if (/leveraged|\b3x\b/i.test(n)) art = 'etp';
    else if (/\bcall\b/i.test(n)) art = 'call';
    else if (/^unbekanntes asset$/i.test(n) || n === isin) art = 'unbekannt';
    if (!art) return null;
    let verfall = null, basispreis = null, bw = null;
    let m = n.match(/\b(Call|Put)\s+(\d{2})\.(\d{2})\.(\d{2,4})\s+(.+?)\s+([\d.,]+)\s*$/i);
    if (m) { verfall = jahr4(m[4]) + '-' + m[3] + '-' + m[2]; bw = m[5]; basispreis = parseFloat(m[6].replace(',', '.')); }
    else if ((m = n.match(/^(Call|Put)\s+@([\d.]+)\s+\S+\s+(.+?)\s+Optionsschein/i))) { basispreis = parseFloat(m[2]); bw = m[3]; }
    else if ((m = n.match(/^(Call|Put|Faktor.*?auf)\s+auf\s+(.+?)\s*\[/i) || n.match(/auf\s+(?:Basket\s+\()?(.+?)[\s/)\[]/i))) bw = m[m.length - 1];
    else if ((m = n.match(/O\.?End\s+(.+?)(\s+[\d.,]+)?$/i))) bw = m[1];
    else if (art === 'etp') bw = n;
    const basiswert = art === 'unbekannt' || !bw ? 'Unbekannt' : basiswertName(bw);
    return { art, richtung, basiswert, emittent: emittent(n), verfall, basispreis };
  }
  // Stammdaten eines Scheins: erkannt aus dem Namen, überschrieben durch die Datendatei
  function stamm(isin, name, daten) {
    const e = erkennen(name, isin, daten && daten.einstellungen);
    const eigen = (daten && daten.scheine && daten.scheine[isin]) || null;
    if (!e && !eigen) return null;
    const s = Object.assign({ art: 'unbekannt', richtung: 'long', basiswert: 'Unbekannt', emittent: '', verfall: null, basispreis: null }, e || {}, eigen || {});
    if (s.ausblenden) return null;
    s.paket = s.paket || (s.basiswert + (s.richtung === 'short' ? ' Put' : ''));
    s.fehlt = [];
    if (!s.verfall && ['call', 'put'].includes(s.art)) s.fehlt.push('Verfall');
    if (s.basiswert === 'Unbekannt') s.fehlt.push('Basiswert');
    return s;
  }

  // ---------- Datum ----------
  const TAG = 864e5;
  const tage = (a, b) => (Date.parse(b) - Date.parse(a)) / TAG;
  const monate = (a, b) => tage(a, b) / 30.4375;

  // ---------- FIFO und Scheine ----------
  // bestand = { stand, aktivitaeten: [{datum, typ, isin, name, stueck, kurs, betrag, gebuehr, steuer}], positionen: [{isin, name, stueck, kurs, wert}] }
  function auswerten(bestand, daten, heute) {
    heute = heute || bestand.stand || new Date().toISOString().slice(0, 10);
    const R = regeln(daten, +heute.slice(0, 4));
    const pos = {}; (bestand.positionen || []).forEach(p => { pos[p.isin] = p; });
    const namen = {}; (bestand.aktivitaeten || []).forEach(a => { namen[a.isin] = a.name || namen[a.isin]; });
    (bestand.positionen || []).forEach(p => { namen[p.isin] = namen[p.isin] || p.name; });
    const scheine = {}, ereignisse = [];
    const akts = (bestand.aktivitaeten || []).slice().sort((a, b) => a.datum < b.datum ? -1 : a.datum > b.datum ? 1 : (a.typ === 'buy' ? -1 : 1) - (b.typ === 'buy' ? -1 : 1));
    for (const a of akts) {
      if (!['buy', 'sell', 'transfer_in', 'transfer_out'].includes(a.typ)) continue;
      let s = scheine[a.isin];
      if (!s) {
        const st = stamm(a.isin, namen[a.isin], daten); if (!st) continue;
        s = scheine[a.isin] = Object.assign({ isin: a.isin, name: namen[a.isin] || a.isin, lots: [], kaeufe: 0, einsatz: 0, erloes: 0, realisiert: 0, verkaeufe: [], erstkauf: null, letzterVerkauf: null, stueckGekauft: 0 }, st);
      }
      const betrag = a.betrag != null ? a.betrag : (a.stueck || 0) * (a.kurs || 0);
      if (a.typ === 'buy' || a.typ === 'transfer_in') {
        const kosten = betrag + (a.gebuehr || 0);
        s.lots.push({ stueck: a.stueck, kosten, datum: a.datum });
        s.einsatz += kosten; s.kaeufe++; s.stueckGekauft += a.stueck;
        if (!s.erstkauf) s.erstkauf = a.datum;
        ereignisse.push({ datum: a.datum, isin: a.isin, delta: kosten });
      } else {
        const erloes = betrag - (a.gebuehr || 0);
        let rest = a.stueck, einstand = 0;
        while (rest > 1e-9 && s.lots.length) {
          const l = s.lots[0], n = Math.min(rest, l.stueck), k = l.kosten * n / l.stueck;
          einstand += k; l.kosten -= k; l.stueck -= n; rest -= n;
          if (l.stueck <= 1e-9) s.lots.shift();
        }
        const g = erloes - einstand;
        s.erloes += erloes; s.realisiert += g; s.letzterVerkauf = a.datum;
        s.verkaeufe.push({ datum: a.datum, stueck: a.stueck, erloes, einstand, gewinn: g, parqet: a.gewinnParqet, steuer: a.steuer || 0, fehlbestand: rest > 1e-6 ? rest : 0 });
        ereignisse.push({ datum: a.datum, isin: a.isin, delta: -einstand });
      }
    }
    const liste = Object.values(scheine);
    for (const s of liste) {
      s.stueck = s.lots.reduce((x, l) => x + l.stueck, 0);
      s.einstand = s.lots.reduce((x, l) => x + l.kosten, 0);
      const p = pos[s.isin];
      s.offen = s.stueck > 1e-6 || !!(p && p.stueck > 0);
      s.wert = p ? (p.wert || 0) : 0;
      s.unrealisiert = s.offen ? s.wert - s.einstand : 0;
      s.gesamt = s.realisiert + s.unrealisiert;
      s.veraenderung = s.offen && s.einstand > 0 ? s.wert / s.einstand - 1 : null;
      s.restMonate = s.verfall ? monate(heute, s.verfall) : null;
      s.laufzeitKauf = s.verfall && s.erstkauf ? monate(s.erstkauf, s.verfall) : null;
      s.teilverkaeufe = s.verkaeufe.length;
      s.haltetage = s.erstkauf ? tage(s.erstkauf, s.offen ? heute : s.letzterVerkauf) : null;
      s.vorVerfallMonate = !s.offen && s.verfall && s.letzterVerkauf ? monate(s.letzterVerkauf, s.verfall) : null;
      s.izf = izf(flussScheine([s], bestand, heute));
      signale(s, R, daten, heute);
    }
    const pakete = paketeBilden(liste, ereignisse, R, daten);
    const trading = liste.filter(s => s.art !== 'langfrist');
    const offen = trading.filter(s => s.offen);
    const investiert = offen.reduce((x, s) => x + s.einstand, 0);
    const jahr = heute.slice(0, 4);
    const realJahr = trading.reduce((x, s) => x + s.verkaeufe.filter(v => v.datum.slice(0, 4) === jahr).reduce((y, v) => y + v.gewinn, 0), 0);
    const basiswerteOffen = new Set(offen.map(s => s.paket)).size;
    const topf = {
      investiert, max: R.maxKapital, frei: gesetzt(R.maxKapital) ? R.maxKapital - investiert : null, wert: offen.reduce((x, s) => x + s.wert, 0), realJahr,
      basiswerte: basiswerteOffen, maxBasiswerte: R.maxBasiswerte,
      spielgeld: offen.filter(s => istSpielgeld(s, daten)).reduce((x, s) => x + s.einstand, 0), maxSpielgeld: gesetzt(R.maxKapital) ? R.spielgeld * R.maxKapital : null,
      ampel: !gesetzt(R.maxKapital) ? 'grau' : investiert > R.maxKapital ? 'rot' : investiert > 0.9 * R.maxKapital ? 'gelb' : 'gruen'
    };
    const zuTun = [];
    liste.filter(s => s.offen).forEach(s => s.signale.forEach(g => zuTun.push(Object.assign({ isin: s.isin, name: s.name, paket: s.paket }, g))));
    pakete.filter(p => p.signal).forEach(p => zuTun.push(Object.assign({ isin: null, name: p.name, paket: p.name }, p.signal)));
    const fehlen = fehlendeGrenzen(R);
    if (fehlen.length) zuTun.push({ id: 'grenzen', ampel: 'grau', name: 'Regeln', text: 'Grenzen fehlen in der Daten-Datei: ' + fehlen.map(k => REGELN[k].text).join(', ') + '. In den Einstellungen unter Regeln eintragen.' });
    if (topf.ampel === 'rot' || topf.ampel === 'gelb') zuTun.push({ id: 'kapital', ampel: topf.ampel, name: 'Topf', text: 'Investiertes Kapital ' + eur(investiert) + ' von höchstens ' + eur(R.maxKapital) });
    if (topf.maxSpielgeld != null && topf.spielgeld > topf.maxSpielgeld) zuTun.push({ id: 'spielgeld', ampel: 'gelb', name: 'Topf', text: 'Spielgeld ' + eur(topf.spielgeld) + ', höchstens ' + eur(topf.maxSpielgeld) });
    if (gesetzt(R.maxBasiswerte) && basiswerteOffen > R.maxBasiswerte) zuTun.push({ id: 'basiswerte', ampel: 'gelb', name: 'Topf', text: basiswerteOffen + ' Basiswerte offen, höchstens ' + R.maxBasiswerte });
    const erledigt = (daten && daten.notizen && daten.notizen.erledigt) || {};
    zuTun.forEach(z => { z.schluessel = (z.isin || z.paket) + ':' + z.id; z.erledigt = !!erledigt[z.schluessel]; });
    const rang = { rot: 0, gelb: 1, grau: 2, gruen: 3 };
    zuTun.sort((a, b) => (a.erledigt - b.erledigt) || (rang[a.ampel] - rang[b.ampel]));
    return { heute, regeln: R, scheine: liste, trading, langfrist: liste.filter(s => s.art === 'langfrist'), pakete, topf, zuTun, kennzahlen: kennzahlen(trading, bestand, heute) };
  }

  // ---------- Signale je Schein ----------
  function signale(s, R, daten, heute) {
    const g = s.signale = [];
    if (!s.offen) { s.ampel = null; return; }
    const v = s.veraenderung, rm = s.restMonate;
    if (s.art === 'langfrist') {
      const lf = { rot: v != null && v < R.lfRot, gelb: v != null && v > R.lfGelb, gruen: s.izf != null && s.izf > R.lfGruenIzf };
      s.ampel = lf.rot ? 'rot' : lf.gelb ? 'gelb' : lf.gruen ? 'gruen' : 'grau';
      s.ampelInfo = 'Veränderung ' + pct(v) + ', IZF ' + pct(s.izf) + '. Rot unter ' + pct(R.lfRot) + ', gelb über ' + pct(R.lfGelb) + ' (mögliches Verkaufssignal), grün ab IZF ' + pct(R.lfGruenIzf) + ', sonst grau.';
      if (s.ampel === 'rot') g.push({ id: 'lf-rot', ampel: 'rot', text: 'Unter ' + pct(R.lfRot) + ' gegen Einstand (' + pct(v) + ')' });
      if (s.ampel === 'gelb') g.push({ id: 'lf-gelb', ampel: 'gelb', text: 'Über ' + pct(R.lfGelb) + ' gegen Einstand (' + pct(v) + '): mögliches Verkaufssignal' });
      return;
    }
    if (s.richtung === 'short') g.push({ id: 'put', ampel: 'rot', text: 'Put bzw. Short-Position offen' });
    if (v != null && v >= R.ziel && !s.verkaeufe.length) g.push({ id: 'ziel', ampel: 'gelb', text: pct(v) + ' erreicht: Einsatz verkaufen, Rest laufen lassen' });
    if (rm != null) {
      if (rm < 0) g.push({ id: 'verfallen', ampel: 'rot', text: 'Verfall überschritten' });
      else if (v != null && v <= R.abschreibenVerlust && rm < R.abschreibenMonate) g.push({ id: 'abschreiben', ampel: 'rot', text: pct(v) + ' bei ' + num(rm, 1) + ' Monaten Restlaufzeit: abschreiben' });
      else if (rm >= R.gewinnVon && rm <= R.gewinnBis && v != null && v > 0) g.push({ id: 'gewinn', ampel: 'gelb', text: num(rm, 1) + ' Monate vor Verfall im Gewinn: mitnehmen' });
      else if (rm < R.gewinnVon) g.push({ id: 'verfall', ampel: 'gelb', text: 'Weniger als ' + R.gewinnVon + ' Monate bis Verfall' });
      else if (rm <= R.pruefMonate && v != null && v > 0) g.push({ id: 'rollen', ampel: 'gelb', text: num(rm, 1) + ' Monate Restlaufzeit im Plus: bei intakter These in neuen Schein rollen (mind. ' + R.minLaufzeitKauf + ' Monate, Delta ' + num(R.zielDelta, 1) + '), sonst verkaufen' });
      else if (rm <= R.pruefMonate) g.push({ id: 'halten12', ampel: 'grau', text: num(rm, 1) + ' Monate Restlaufzeit im Minus: halten bis zur Abschreibe-Regel, nicht verbilligen' });
    } else if (['call', 'put', 'unbekannt'].includes(s.art)) g.push({ id: 'stamm', ampel: 'grau', text: 'Verfall fehlt: in den Einstellungen nachtragen' });
    // Restposition nach Teilverkauf: Kurs gegen den höchsten Teilverkaufskurs
    const tk = s.verkaeufe.reduce((m, x) => x.stueck > 0 ? Math.max(m, x.erloes / x.stueck) : m, 0);
    if (tk > 0 && s.stueck > 1e-6 && s.wert > 0 && s.wert / s.stueck <= tk * (1 + R.restStopp)) g.push({ id: 'rest-stopp', ampel: 'gelb', text: 'Rest ' + pct(s.wert / s.stueck / tk - 1) + ' unter dem Teilverkaufskurs: Restposition verkaufen' });
    if (s.art === 'etp' && gesetzt(R.maxEtp) && s.einstand > R.maxEtp) g.push({ id: 'etp', ampel: 'gelb', text: 'Hebel-ETP über ' + eur(R.maxEtp) });
    s.ampel = g.some(x => x.ampel === 'rot') ? 'rot' : g.some(x => x.ampel === 'gelb') ? 'gelb' : g.length ? 'grau' : 'gruen';
    s.ampelInfo = g.length ? g.map(x => x.text).join(' · ') : 'Keine Regel greift.';
  }

  // ---------- Pakete ----------
  // Obergrenze eines Pakets: eigene Ausnahme aus der Daten-Datei (pakete[name].grenze), sonst maxJePaket
  function paketGrenze(name, R, daten) {
    const i = daten && daten.pakete && daten.pakete[name];
    return i && gesetzt(i.grenze) ? i.grenze : R.maxJePaket;
  }
  // Spielgeld: Scheine mit Häkchen in den Stammdaten (scheine[isin].spielgeld)
  const istSpielgeld = (s, daten) => !!(daten && daten.scheine && daten.scheine[s.isin] && daten.scheine[s.isin].spielgeld);
  function paketeBilden(liste, ereignisse, R, daten) {
    const m = {};
    for (const s of liste) {
      if (s.art === 'langfrist') continue;
      const p = m[s.paket] || (m[s.paket] = { name: s.paket, scheine: [], offen: 0, einsatz: 0, realisiert: 0, unrealisiert: 0, gebunden: 0, wert: 0, maxGebunden: 0 });
      p.scheine.push(s); if (s.offen) { p.offen++; p.gebunden += s.einstand; p.wert += s.wert; }
      p.einsatz += s.einsatz; p.realisiert += s.realisiert; p.unrealisiert += s.unrealisiert;
    }
    const zuPaket = {}; liste.forEach(s => { if (s.art !== 'langfrist') zuPaket[s.isin] = s.paket; });
    const lauf = {};
    ereignisse.forEach(e => { const k = zuPaket[e.isin]; if (!m[k]) return; lauf[k] = (lauf[k] || 0) + e.delta; if (lauf[k] > m[k].maxGebunden) m[k].maxGebunden = lauf[k]; });
    const info = (daten && daten.pakete) || {};
    return Object.values(m).map(p => {
      p.gesamt = p.realisiert + p.unrealisiert;
      p.renditeEinsatz = p.einsatz ? p.gesamt / p.einsatz : null;
      p.renditeMax = p.maxGebunden ? p.gesamt / p.maxGebunden : null;
      p.these = (info[p.name] && info[p.name].these) || ''; p.status = (info[p.name] && info[p.name].status) || (p.offen ? 'aktiv' : 'geschlossen');
      p.grenze = paketGrenze(p.name, R, daten); p.ausnahme = gesetzt(info[p.name] && info[p.name].grenze);
      if (p.offen && gesetzt(p.grenze) && p.gebunden > p.grenze) p.signal = { id: 'paket', ampel: 'gelb', text: 'Gebunden ' + eur(p.gebunden) + ', Obergrenze ' + eur(p.grenze) + (p.ausnahme ? ' (Ausnahme)' : '') };
      p.ampel = p.offen ? (gesetzt(p.grenze) && p.gebunden > p.grenze ? 'gelb' : 'gruen') : null;
      return p;
    }).sort((a, b) => b.gesamt - a.gesamt);
  }

  // ---------- Kauf prüfen ----------
  // plan = { name, isin, art, richtung, basiswert, verfall, betrag, abstand52, spielgeld,
  //         grund, prognose, stabil, keineZahlen (true/false aus der Kauf-Checkliste), these (Text) }
  function kaufPruefen(plan, erg, daten) {
    const R = erg.regeln, heute = erg.heute, out = [];
    const e = plan.name ? erkennen(plan.name, plan.isin || '', daten && daten.einstellungen) || {} : {};
    const p = Object.assign({}, e, Object.fromEntries(Object.entries(plan).filter(([, v]) => v !== '' && v != null)));
    const add = (regel, ampel, ist, text) => out.push({ regel, ampel, ist, text });
    const art = p.art || 'call', short = p.richtung === 'short' || art === 'put';
    add('Art', short ? 'rot' : 'gruen', short ? 'Put / Short' : ({ call: 'Call', faktor: 'Faktor', turbo: 'Knock-out', etp: 'Hebel-ETP', langfrist: 'Langfrist', unbekannt: 'Unbekannt' })[art] || art, short ? 'Puts nur als Absicherung: rote Ampel' : 'Call bzw. Long');
    if (art === 'langfrist') { add('Langfrist-Position', 'grau', '', 'Für Langfrist-Positionen gelten die Trading-Regeln nicht'); }
    if (['call', 'put'].includes(art)) {
      if (!p.verfall) add('Restlaufzeit', 'grau', 'fehlt', 'Verfall eingeben');
      else { const lz = monate(heute, p.verfall); add('Restlaufzeit', lz >= R.minLaufzeitKauf - 0.05 ? 'gruen' : 'rot', num(lz, 1) + ' Monate', 'mindestens ' + R.minLaufzeitKauf + ' Monate'); }
    }
    const bw = p.basiswert ? basiswertName(p.basiswert) : null;
    const paketName = bw ? bw + (short ? ' Put' : '') : null;
    const pk = paketName && erg.pakete.find(x => x.name === paketName && x.offen);
    const betrag = +p.betrag || 0;
    if (paketName) {
      const neu = (pk ? pk.gebunden : 0) + betrag;
      const gr = paketGrenze(paketName, R, daten || {}), ausn = gr !== R.maxJePaket;
      add('Paket ' + paketName, !gesetzt(gr) ? 'grau' : neu <= gr ? 'gruen' : 'rot', eur(neu) + ' gebunden', (gesetzt(gr) ? 'höchstens ' + eur(gr) + (ausn ? ' (Ausnahme)' : '') : 'Grenze nicht gesetzt') + (pk ? ', bisher ' + eur(pk.gebunden) : ', neues Paket'));
      const n = erg.topf.basiswerte + (pk ? 0 : 1);
      add('Basiswerte', !gesetzt(R.maxBasiswerte) ? 'grau' : n <= R.maxBasiswerte ? 'gruen' : 'rot', String(n), gesetzt(R.maxBasiswerte) ? 'höchstens ' + R.maxBasiswerte + ' gleichzeitig' : 'Grenze nicht gesetzt');
      if (pk) {
        const verlierer = pk.scheine.filter(s => s.offen && s.veraenderung != null && s.veraenderung < 0);
        const gleich = plan.isin && pk.scheine.find(s => s.isin === plan.isin && s.offen);
        if (gleich && gleich.veraenderung < 0) add('Nachkauf', 'rot', pct(gleich.veraenderung), 'Verlierer nicht verbilligen; bei intakter These neuen Schein am Geld kaufen');
        else if (verlierer.length) add('Nachkauf', 'gelb', verlierer.length + ' Schein(e) im Minus', 'Ersatzschein nur, wenn die Kauf-Checkliste erneut besteht; zählt zum Paket');
      }
    } else add('Basiswert', 'grau', 'fehlt', 'Basiswert eingeben');
    if (gesetzt(R.minSchein) && betrag) add('Betrag', betrag >= R.minSchein ? 'gruen' : 'rot', eur(betrag), 'mindestens ' + eur(R.minSchein) + ' je Schein (kleine Scheine liefen am schlechtesten)');
    const inv = erg.topf.investiert + betrag;
    add('Investiertes Kapital', !gesetzt(R.maxKapital) ? 'grau' : inv <= R.maxKapital ? 'gruen' : 'rot', eur(inv), gesetzt(R.maxKapital) ? 'höchstens ' + eur(R.maxKapital) : 'Grenze nicht gesetzt');
    if (art === 'etp') add('Hebel-ETP', !gesetzt(R.maxEtp) ? 'grau' : betrag <= R.maxEtp ? 'gruen' : 'rot', eur(betrag), gesetzt(R.maxEtp) ? 'höchstens ' + eur(R.maxEtp) : 'Grenze nicht gesetzt');
    if (p.abstand52 == null || p.abstand52 === '') add('Einstieg', 'grau', 'fehlt', 'Abstand zum 52-Wochen-Hoch eingeben');
    else { const a = +p.abstand52; add('Einstieg', a <= R.minAbstand52 ? 'gruen' : 'gelb', pct(a), 'mindestens ' + num(Math.abs(R.minAbstand52) * 100) + ' % unter 52-Wochen-Hoch'); }
    // Kauf-Checkliste: bei Spielgeld nicht nötig, dafür zählt der Spielgeld-Topf
    const spiel = !!p.spielgeld;
    if (spiel) {
      const neu = (erg.topf.spielgeld || 0) + betrag, mx = erg.topf.maxSpielgeld;
      add('Spielgeld', mx == null ? 'grau' : neu <= mx ? 'gruen' : 'rot', eur(neu), mx == null ? 'Kapital-Topf nicht gesetzt' : 'höchstens ' + eur(mx) + ' (' + pct(R.spielgeld) + ' des Topfs)');
    }
    const CHECK = [['grund', 'Grund des Rückgangs', 'Markt, Branche oder Einmaleffekt, keine Gewinnwarnung und kein Strukturbruch', 'rot'],
      ['prognose', 'Prognose', 'nach dem Rückgang bestätigt', 'rot'], ['stabil', 'Stabilisierung', 'einige Tage ohne neue Tiefs bzw. Momentum bestätigt', 'gelb'],
      ['keineZahlen', 'Zahlen', 'keine Quartalszahlen in den nächsten 2 Wochen, sonst Reaktion abwarten', 'gelb']];
    CHECK.forEach(([k, regel, text, nein]) => {
      if (spiel) add(regel, 'grau', 'Spielgeld', 'bei Spielgeld nicht nötig');
      else add(regel, p[k] === true ? 'gruen' : p[k] === false ? nein : 'grau', p[k] === true ? 'ja' : p[k] === false ? 'nein' : 'offen', text);
    });
    add('These', p.these && String(p.these).trim() ? 'gruen' : 'grau', p.these && String(p.these).trim() ? 'notiert' : 'fehlt', 'warum dieser Basiswert, beim Paket notieren');
    const ampel = out.some(x => x.ampel === 'rot') ? 'rot' : out.some(x => x.ampel === 'gelb' || x.ampel === 'grau') ? 'gelb' : 'gruen';
    return { ampel, pruefungen: out, paket: paketName, erkannt: e };
  }

  // ---------- Kennzahlen ----------
  function gruppe(liste, fn, ordnung) {
    const m = {};
    liste.forEach(s => { const k = fn(s); if (k == null) return; const g = m[k] || (m[k] = { name: k, trades: 0, gewinner: 0, ergebnis: 0, einsatz: 0 }); g.trades++; if (s.realisiert > 0) g.gewinner++; g.ergebnis += s.realisiert; g.einsatz += s.einsatz; });
    const r = Object.values(m).map(g => Object.assign(g, { quote: g.trades ? g.gewinner / g.trades : null }));
    return ordnung ? ordnung.map(k => m[k]).filter(Boolean) : r.sort((a, b) => a.name < b.name ? -1 : 1);
  }
  // Kennzahlen für einen Zeitraum [von, bis] (ISO-Datum, beide optional):
  // Trades = Scheine, deren letzter Verkauf im Zeitraum liegt; Verkäufe und Verlauf nach Verkaufsdatum.
  function kennzahlen(trading, bestand, heute, von, bis) {
    const drin = d => d && (!von || d >= von) && (!bis || d <= bis);
    const zu = trading.filter(s => !s.offen && s.verkaeufe.length && drin(s.letzterVerkauf));
    const gew = zu.filter(s => s.realisiert > 0), verl = zu.filter(s => s.realisiert <= 0);
    const avg = (l, f) => l.length ? l.reduce((x, s) => x + f(s), 0) / l.length : null;
    const median = l => { if (!l.length) return null; const a = l.slice().sort((x, y) => x - y), h = a.length >> 1; return a.length % 2 ? a[h] : (a[h - 1] + a[h]) / 2; };
    const calls = zu.filter(s => s.art === 'call' && s.laufzeitKauf != null);
    const lz = s => s.laufzeitKauf > 36 ? '> 36 Monate' : s.laufzeitKauf > 24 ? '24–36 Monate' : s.laufzeitKauf >= 12 ? '12–24 Monate' : '< 12 Monate';
    const hd = s => s.haltetage > 365 ? '> 1 Jahr' : s.haltetage >= 30 ? '30 Tage – 1 Jahr' : '< 30 Tage';
    const vv = s => s.vorVerfallMonate == null ? null : s.vorVerfallMonate > 12 ? 'mehr als 12 Monate' : s.vorVerfallMonate > 4 ? '4–12 Monate' : s.vorVerfallMonate > 2 ? '2–4 Monate' : s.vorVerfallMonate > 0 ? 'weniger als 2 Monate' : 'bei oder nach Verfall';
    // Kumulierter realisierter Gewinn je Verkaufstag
    const verlauf = []; let kum = 0;
    const verkaeufe = trading.flatMap(s => s.verkaeufe.map(v => Object.assign({ isin: s.isin, name: s.name, paket: s.paket }, v))).filter(v => drin(v.datum)).sort((a, b) => a.datum < b.datum ? -1 : 1);
    verkaeufe.forEach(v => { kum += v.gewinn; verlauf.push({ datum: v.datum, wert: kum }); });
    const summeGew = gew.reduce((x, s) => x + s.realisiert, 0), summeVerl = -verl.reduce((x, s) => x + s.realisiert, 0);
    return {
      von: von || null, bis: bis || null, verkaeufe, realisiertZeitraum: kum,
      quoteBetrag: summeGew + summeVerl > 0 ? summeGew / (summeGew + summeVerl) : null,
      trades: zu.length, gewinner: gew.length, verlierer: verl.length, quote: zu.length ? gew.length / zu.length : null,
      ergebnis: zu.reduce((x, s) => x + s.realisiert, 0), einsatz: zu.reduce((x, s) => x + s.einsatz, 0),
      avgGewinner: avg(gew, s => s.realisiert), avgGewinnerPct: avg(gew, s => s.realisiert / s.einsatz),
      avgVerlierer: avg(verl, s => s.realisiert), avgVerliererPct: avg(verl, s => s.realisiert / s.einsatz),
      ab100: zu.filter(s => s.realisiert / s.einsatz >= 1).length, bis80: zu.filter(s => s.realisiert / s.einsatz <= -0.8).length,
      medianHaltetage: median(zu.map(s => s.haltetage)),
      izf: izf(flussScheine(zu, bestand, heute)),
      nachLaufzeit: gruppe(calls, lz, ['> 36 Monate', '24–36 Monate', '12–24 Monate', '< 12 Monate']),
      nachHaltedauer: gruppe(zu, hd, ['> 1 Jahr', '30 Tage – 1 Jahr', '< 30 Tage']),
      nachAusstieg: gruppe(zu, s => s.teilverkaeufe > 1 ? 'mit Teilverkäufen' : 'Einmalverkauf', ['mit Teilverkäufen', 'Einmalverkauf']),
      nachArt: gruppe(zu, s => ({ call: 'Calls', put: 'Puts', faktor: 'Faktor-Zertifikate', turbo: 'Knock-outs', etp: 'Hebel-ETPs', unbekannt: 'Unbekannt' })[s.art] || s.art),
      nachKaufjahr: gruppe(zu, s => s.erstkauf.slice(0, 4)),
      vorVerfall: gruppe(zu, vv, ['mehr als 12 Monate', '4–12 Monate', '2–4 Monate', 'weniger als 2 Monate', 'bei oder nach Verfall']),
      verlauf
    };
  }

  // ---------- IZF ----------
  function flussScheine(liste, bestand, heute) {
    const set = new Set(liste.map(s => s.isin)), fl = [];
    (bestand.aktivitaeten || []).forEach(a => {
      if (!set.has(a.isin)) return;
      const b = a.betrag != null ? a.betrag : (a.stueck || 0) * (a.kurs || 0);
      if (a.typ === 'buy' || a.typ === 'transfer_in') fl.push([a.datum, -(b + (a.gebuehr || 0))]);
      else if (a.typ === 'sell' || a.typ === 'transfer_out') fl.push([a.datum, b - (a.gebuehr || 0)]);
    });
    const w = liste.reduce((x, s) => x + (s.offen ? s.wert : 0), 0);
    if (w) fl.push([heute, w]);
    return fl;
  }
  function izf(fl) {
    if (fl.length < 2 || !fl.some(f => f[1] > 0) || !fl.some(f => f[1] < 0)) return null;
    const t0 = fl.reduce((m, f) => f[0] < m ? f[0] : m, fl[0][0]);
    if (tage(t0, fl.reduce((m, f) => f[0] > m ? f[0] : m, t0)) < 30) return null;
    const f = r => fl.reduce((x, [d, c]) => x + c / Math.pow(1 + r, tage(t0, d) / 365.25), 0);
    let lo = -0.9999, hi = 100;
    if (f(lo) * f(hi) > 0) return null;
    for (let i = 0; i < 200; i++) { const m = (lo + hi) / 2; if (f(m) > 0) lo = m; else hi = m; }
    return (lo + hi) / 2;
  }

  // ---------- Formate ----------
  function num(x, d) { return x == null || isNaN(x) ? '–' : x.toLocaleString('de-DE', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 }); }
  function eur(x) { return x == null || isNaN(x) ? '–' : num(Math.round(x)) + ' €'; }
  function pct(x, d) { return x == null || isNaN(x) ? '–' : (x > 0 ? '+' : '') + num(x * 100, d == null ? 0 : d) + ' %'; }

  return { REGELN, LANGFRIST, regeln, fehlendeGrenzen, erkennen, basiswertName, stamm, auswerten, kaufPruefen, paketGrenze, kennzahlen, izf, monate, num, eur, pct };
});
