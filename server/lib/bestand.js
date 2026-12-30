// Baut aus Parqet-Rohdaten die Bestände für Trading- und Ansparphasen-App.
// Die Historie wird einmal vollständig geholt und hier gespeichert, danach kommen nur neue Aktivitäten dazu.
// Abruf nur auf Anfrage der App (kein Zeitplan), höchstens einer gleichzeitig und etwa einer pro Minute.
'use strict';

const zahl = v => (v === null || v === undefined || v === '' || !isFinite(Number(v))) ? null : Number(v);
const datum = v => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) ? v.slice(0, 10) : null;
const erstes = (...v) => v.find(x => x !== undefined && x !== null);

// Auf eine Form bringen. Aktivitäten: GET /portfolios/{id}/activities; Positionen: POST /performance → holdings[]
// mit asset { type, isin, name }, nickname, quote, earliestActivityDate und position { shares, currentPrice, currentValue, purchaseValue, isSold }.
function aktivitaetFlach(a) {
  const asset = a.asset || {};
  return {
    id: String(a.id), type: a.type, datetime: a.datetime, holdingId: a.holdingId || null,
    holdingAssetType: erstes(a.holdingAssetType, asset.type, null),
    // asset: { assetIdentifierType: isin | symbol | holding_id | name, … }; Custom-Werte haben keine ISIN, dann die Holding-ID
    isin: erstes(asset.isin, asset.symbol, asset.identifier, asset.holding_id, a.isin, a.identifier, a.holdingId, '') || '',
    name: erstes(asset.name, a.name, '') || '',
    shares: zahl(a.shares), price: zahl(a.price), amount: zahl(a.amount),
    fee: zahl(a.fee), tax: zahl(a.tax), realizedGainsNet: zahl(erstes(a.realizedGainsNet, a.realizedGains && a.realizedGains.net))
  };
}
function holdingFlach(h) {
  const p = h.position || {}, asset = h.asset || h.security || {}, perf = h.performance || {};
  const q = h.quote || p.quote || asset.quote || {};
  return {
    // Name: offizieller Wertpapiername (die Trading-App liest Verfall, Basiswert und Basispreis daraus); Spitzname nur zusätzlich
    id: String(h.id), name: erstes(asset.name, h.name, h.nickname, '') || '', spitzname: h.nickname || null,
    isin: erstes(h.identifier, h.isin, asset.isin, asset.symbol, asset.identifier, h.id) || '',
    seit: datum(h.earliestActivityDate),
    assetType: erstes(h.assetType, asset.type, null),
    shares: zahl(erstes(h.shares, p.shares)),
    currentPrice: zahl(erstes(h.currentPrice, p.currentPrice, perf.currentPrice, q.price)),
    currentValue: zahl(erstes(h.currentValue, p.currentValue, perf.currentValue, p.value)),
    purchaseValue: zahl(erstes(h.purchaseValue, p.purchaseValue, perf.purchaseValue)),
    isSold: !!erstes(h.isSold, p.isSold, false),
    kursdatum: datum(erstes(q.datetime, q.date, null))
  };
}

// ---------- Trading: Aufbau wie Trading_Bestand.xlsx (vgl. trading/werkzeuge/bestand_erzeugen.py) ----------
function tradingBestand(akts, holds) {
  const hold = new Map(holds.map(h => [h.id, h]));
  const aktivitaeten = akts
    .filter(a => ['security', 'custom'].includes(a.holdingAssetType) && ['buy', 'sell', 'transfer_in', 'transfer_out'].includes(a.type))
    .sort((x, y) => String(x.datetime).localeCompare(String(y.datetime)) || x.id.localeCompare(y.id))
    .map(a => {
      const h = hold.get(a.holdingId);
      const betrag = a.amount !== null ? a.amount : (a.shares || 0) * (a.price || 0);
      return { datum: datum(a.datetime), typ: a.type, isin: a.isin, name: (h && h.name) || a.name, spitzname: (h && h.spitzname) || null, stueck: a.shares, kurs: a.price,
        betrag, gebuehr: a.fee || 0, steuer: a.tax || 0, gewinnParqet: a.realizedGainsNet, id: a.id };
    });
  const positionen = holds.filter(h => !h.isSold && h.shares)
    .sort((x, y) => x.name.localeCompare(y.name))
    .map(h => ({ isin: h.isin, name: h.name, spitzname: h.spitzname, stueck: h.shares, kurs: h.currentPrice, wert: h.currentValue, einstandParqet: h.purchaseValue, kursdatum: h.kursdatum }));
  return { aktivitaeten, positionen };
}

// ---------- Ansparphase: Rohdaten aller Depots, die App ordnet über ihre ISIN-Listen zu ----------
function ansparBestand(jeDepot, heute) {
  const vor12m = new Date(new Date(heute + 'T00:00:00Z').getTime() - 365 * 864e5).toISOString().slice(0, 10);
  const positionen = [], aktivitaeten = [];
  for (const { name: depot, akts, holds } of jeDepot) {
    const seit = new Map(), div = new Map();
    for (const a of akts) {
      if (!['buy', 'sell', 'dividend', 'transfer_in', 'transfer_out'].includes(a.type)) continue;
      const d = datum(a.datetime);
      if ((a.type === 'buy' || a.type === 'transfer_in') && (!seit.has(a.isin) || d < seit.get(a.isin))) seit.set(a.isin, d);
      if (a.type === 'dividend' && d > vor12m && d <= heute) div.set(a.isin, (div.get(a.isin) || 0) + (a.amount || 0));
      aktivitaeten.push({ datum: d, depot, isin: a.isin, typ: a.type, betragEur: a.amount !== null ? a.amount : (a.shares || 0) * (a.price || 0), stueck: a.shares });
    }
    for (const h of holds) {
      if (h.isSold || !h.shares) continue;
      positionen.push({ isin: h.isin, name: h.name, depot, stueck: h.shares, kurs: h.currentPrice, wertEur: h.currentValue, einstandEur: h.purchaseValue != null ? h.purchaseValue : null,
        imDepotSeit: seit.get(h.isin) || h.seit || null, dividenden12mBrutto: div.has(h.isin) ? Math.round(div.get(h.isin) * 100) / 100 : 0 });
    }
  }
  aktivitaeten.sort((x, y) => String(x.datum).localeCompare(String(y.datum)));
  return { positionen, aktivitaeten };
}

// ---------- Abruf mit Zwischenspeicher ----------
function abrufer({ ablage, parqet, konfig, jetzt }) {
  const now = jetzt || (() => new Date());
  const laeuft = {}, letzterStart = {};
  const heute = () => new Intl.DateTimeFormat('sv-SE', { timeZone: konfig.zeitzone || 'Europe/Berlin' }).format(now());

  // Aktivitäten eines Depots: Zwischenspeicher + neue; bei Vollabruf alles neu (erfasst auch nachträgliche Korrekturen)
  async function aktivitaetenMitCache(depotId, filter, voll) {
    const name = 'cache-' + depotId.toLowerCase().replace(/[^a-z0-9]/g, '');
    const alt = voll ? null : ablage.lesenJson(name);
    const bekannt = new Map(((alt && alt.aktivitaeten) || []).map(a => [a.id, a]));
    const neu = (await parqet.aktivitaeten(depotId, filter, alt ? new Set(bekannt.keys()) : null)).map(aktivitaetFlach);
    for (const a of neu) bekannt.set(a.id, a);
    const alle = [...bekannt.values()];
    ablage.schreibenJson(name, { depot: depotId, abgerufen: now().toISOString(), aktivitaeten: alle });
    return alle;
  }

  const ablauf = {
    trading: async voll => {
      const id = konfig.trading && konfig.trading.depot;
      if (!id) throw new Error('Trading-Depot fehlt in der Konfiguration.');
      const akts = await aktivitaetenMitCache(id, { activityType: ['buy', 'sell', 'transfer_in', 'transfer_out'], assetType: ['security', 'custom'] }, voll);
      const holds = (await parqet.holdings(id)).map(holdingFlach);
      return tradingBestand(akts, holds);
    },
    anspar: async voll => {
      const alleDepots = await parqet.depots();
      const gewuenscht = (konfig.anspar && konfig.anspar.depots) || null; // null = alle
      const liste = alleDepots.filter(d => !gewuenscht || gewuenscht.includes(d.id));
      const jeDepot = [];
      for (const d of liste) {
        const akts = await aktivitaetenMitCache(d.id, { activityType: ['buy', 'sell', 'dividend', 'transfer_in', 'transfer_out'], assetType: ['security', 'custom'] }, voll);
        const holds = (await parqet.holdings(d.id)).map(holdingFlach);
        jeDepot.push({ name: d.name || d.id, akts, holds });
      }
      return ansparBestand(jeDepot, heute());
    }
  };

  function lesen(app) {
    const b = ablage.lesenJson('bestand-' + app) || { stand: null, abgerufen: null, aktivitaeten: [], positionen: [] };
    b.abruf = ablage.lesenJson('abruf-' + app) || { ok: null, zeit: null, fehler: null };
    b.abruf.laeuft = !!laeuft[app];
    return b;
  }

  // Ergebnis: { status, body }. Fehler überschreiben nie den letzten erfolgreichen Stand.
  async function abrufen(app, voll) {
    if (!ablauf[app]) return { status: 404, body: { fehler: 'unbekannt' } };
    if (laeuft[app]) return { status: 409, body: { fehler: 'laeuft' } };
    if (letzterStart[app] && now() - letzterStart[app] < 60e3) return { status: 429, body: { fehler: 'zu-oft' } };
    letzterStart[app] = now(); laeuft[app] = true;
    try {
      const erg = await ablauf[app](!!voll);
      const zeit = now().toISOString();
      ablage.schreibenJson('bestand-' + app, Object.assign({ stand: heute(), abgerufen: zeit }, erg));
      ablage.schreibenJson('abruf-' + app, { ok: true, zeit, fehler: null });
    } catch (e) {
      ablage.schreibenJson('abruf-' + app, { ok: false, zeit: now().toISOString(), fehler: e.code === 'anmeldung' ? 'anmeldung' : String(e.message || e) });
    } finally { laeuft[app] = false; }
    const b = lesen(app);
    return { status: b.abruf.ok ? 200 : 502, body: b };
  }

  return { lesen, abrufen };
}

module.exports = { aktivitaetFlach, holdingFlach, tradingBestand, ansparBestand, abrufer };
