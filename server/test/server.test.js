// Tests gegen nachgebaute Parqet-Antworten (kein Netz). Aufruf: node --test test/
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { erstellen } = require('../depot-server');

const ADRESSE = 'https://depot.test.ts.net';
const PQ = 'https://parqet.test';

// Nachgebautes Parqet: zwei Depots, Aktivitäten neueste zuerst, Seiten zu 2 Einträgen
function parqetAttrappe() {
  const st = { aktivitaeten: {
    T1: [
      { id: 'a4', type: 'sell', datetime: '2026-03-01T10:00:00Z', holdingId: 'h1', holdingAssetType: 'security', asset: { isin: 'DE000SCHEIN1', name: 'Roh' }, shares: 10, price: 2, amount: 20, fee: 1, tax: 0, realizedGainsNet: 9 },
      { id: 'a3', type: 'buy', datetime: '2026-01-02T10:00:00Z', holdingId: 'h1', holdingAssetType: 'security', asset: { isin: 'DE000SCHEIN1' }, shares: 10, price: 1, amount: 10, fee: 1, tax: 0 },
      { id: 'a2', type: 'buy', datetime: '2025-05-02T10:00:00Z', holdingId: 'h2', holdingAssetType: 'custom', asset: { assetIdentifierType: 'holding_id', holding_id: 'h2' }, shares: 5, price: 4, fee: 0 },
      { id: 'a1', type: 'buy', datetime: '2020-02-02T10:00:00Z', holdingId: 'h3', holdingAssetType: 'security', asset: { isin: 'US0000000001' }, shares: 1, price: 100, amount: 100 }
    ],
    A1: [
      { id: 'd2', type: 'dividend', datetime: '2026-06-01T00:00:00Z', holdingId: 'g1', holdingAssetType: 'security', asset: { isin: 'IE00ETF' }, shares: 10, amount: 12.5 },
      { id: 'd1', type: 'dividend', datetime: '2024-06-01T00:00:00Z', holdingId: 'g1', holdingAssetType: 'security', asset: { isin: 'IE00ETF' }, shares: 10, amount: 3 },
      { id: 'b1', type: 'buy', datetime: '2023-01-10T00:00:00Z', holdingId: 'g1', holdingAssetType: 'security', asset: { isin: 'IE00ETF' }, shares: 10, price: 50, amount: 500 }
    ] },
    holdings: {
      T1: [
        { id: 'h1', nickname: null, asset: { type: 'security', isin: 'DE000SCHEIN1', name: 'Call auf X 12/28' }, position: { shares: 0, currentPrice: 0, currentValue: 0, purchaseValue: 0, isSold: true } },
        { id: 'h2', nickname: 'Eigener Wert', asset: { type: 'custom' }, quote: { datetime: '2026-12-17T20:00:00Z', price: 5 }, position: { shares: 5, currentPrice: 5, currentValue: 25, purchaseValue: 20, isSold: false } },
        { id: 'h3', nickname: 'Mein Y', asset: { type: 'security', isin: 'US0000000001', name: 'Aktie Y' }, position: { shares: 1, currentPrice: 120, currentValue: 120, purchaseValue: 100, isSold: false } }
      ],
      A1: [{ id: 'g1', nickname: null, asset: { type: 'security', isin: 'IE00ETF', name: 'ETF Welt' }, earliestActivityDate: '2023-01-10T00:00:00Z', position: { shares: 10, currentPrice: 60, currentValue: 600, purchaseValue: 500, isSold: false } }]
    },
    aufrufe: [], token: 'tok1', verweigern: false };

  async function fetchFn(url, init) {
    const u = new URL(url); st.aufrufe.push(u.pathname + u.search);
    const antwort = (status, j) => ({ ok: status < 400, status, json: async () => j, text: async () => JSON.stringify(j) });
    if (u.pathname === '/oauth2/token') {
      const p = new URLSearchParams(init.body.toString());
      if (st.verweigern) return antwort(400, { error: 'invalid_grant' });
      if (p.get('grant_type') === 'authorization_code' && p.get('code') === 'gut' && p.get('code_verifier')) return antwort(200, { access_token: st.token, refresh_token: 'r1', expires_in: 3600 });
      if (p.get('grant_type') === 'refresh_token') return antwort(200, { access_token: st.token, expires_in: 3600 });
      return antwort(400, { error: 'invalid_request' });
    }
    if ((init.headers || {}).Authorization !== 'Bearer ' + st.token) return antwort(401, {});
    if (u.pathname === '/portfolios') return antwort(200, { items: [{ id: 'T1', name: 'Trade Republic neu' }, { id: 'A1', name: 'Depot A' }] });
    if (u.pathname === '/performance' && init.method === 'POST') {
      const b = JSON.parse(init.body);
      return antwort(200, { performance: {}, holdings: st.holdings[b.portfolioIds[0]], interval: {}, netAllocations: {}, charts: [] });
    }
    let m;
    m = u.pathname.match(/^\/portfolios\/(\w+)\/activities$/);
    if (m) {
      const typen = u.searchParams.getAll('activityType');
      const liste = st.aktivitaeten[m[1]].filter(a => !typen.length || typen.includes(a.type));
      const start = Number(u.searchParams.get('cursor') || 0);
      const seite = liste.slice(start, start + 2);
      return antwort(200, { activities: seite, cursor: start + 2 < liste.length ? String(start + 2) : null });
    }
    return antwort(404, {});
  }
  return { st, fetchFn };
}

async function aufbauen(t, extraKonfig) {
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'depot-'));
  const apps = path.join(ordner, 'apps'); fs.mkdirSync(path.join(apps, 'trading'), { recursive: true }); fs.mkdirSync(path.join(apps, 'server'));
  fs.writeFileSync(path.join(apps, 'index.html'), '<h1>Start</h1>');
  fs.writeFileSync(path.join(apps, 'trading', 'index.html'), '<h1>Trading</h1>');
  fs.writeFileSync(path.join(apps, 'trading', 'app.js'), 'x=1');
  fs.writeFileSync(path.join(apps, 'server', 'geheim.json'), '{}');
  const p = parqetAttrappe();
  let uhr = new Date('2026-12-18T12:00:00Z');
  const k = Object.assign({ adresse: ADRESSE, appsOrdner: apps, datenOrdner: path.join(ordner, 'daten'), parqet: { basis: PQ, clientId: 'cid' }, trading: { depot: 'T1' }, anspar: { depots: null } }, extraKonfig || {});
  const aus = { n: 0 };
  const srv = erstellen(k, { fetchFn: p.fetchFn, jetzt: () => uhr, herunterfahren: () => { aus.n++; } });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  t.after(() => srv.close());
  const basis = 'http://127.0.0.1:' + srv.address().port;
  const req = (pfad, init) => fetch(basis + pfad, Object.assign({ redirect: 'manual' }, init || {}));
  const schreib = (pfad, init) => req(pfad, Object.assign({}, init, { headers: Object.assign({ Origin: ADRESSE }, (init && init.headers) || {}) }));
  async function anmelden() {
    const r = await req('/parqet/anmelden'); assert.strictEqual(r.status, 302);
    const ziel = new URL(r.headers.get('location'));
    assert.strictEqual(ziel.origin, PQ); assert.strictEqual(ziel.searchParams.get('scope'), 'portfolio:read');
    assert.strictEqual(ziel.searchParams.get('redirect_uri'), ADRESSE + '/parqet/rueckkehr');
    const r2 = await req('/parqet/rueckkehr?code=gut&state=' + ziel.searchParams.get('state'));
    assert.strictEqual(r2.status, 302);
  }
  return { req, schreib, anmelden, p, k, aus, weiter: ms => { uhr = new Date(uhr.getTime() + ms); } };
}

test('liefert nur die Apps aus, nichts anderes', async t => {
  const { req } = await aufbauen(t);
  assert.strictEqual((await req('/')).status, 200);
  assert.match(await (await req('/trading/')).text(), /Trading/);
  assert.strictEqual((await req('/trading')).status, 301);
  assert.strictEqual((await req('/trading/app.js')).headers.get('content-type'), 'text/javascript; charset=utf-8');
  assert.strictEqual((await req('/server/geheim.json')).status, 404);
  assert.strictEqual((await req('/trading/../server/geheim.json')).status, 404);
  assert.strictEqual((await req('/trading/%2e%2e/server/geheim.json')).status, 404);
});

test('Daten-Datei: speichern mit ETag, Konflikt bei veraltetem Stand', async t => {
  const { req, schreib } = await aufbauen(t);
  assert.strictEqual((await req('/api/daten/trading')).status, 404);
  assert.strictEqual((await req('/api/daten/trading', { method: 'PUT', body: '{}' })).status, 403, 'ohne Herkunft abgelehnt');
  assert.strictEqual((await schreib('/api/daten/trading', { method: 'PUT', headers: { Origin: 'https://boese.example' }, body: '{}' })).status, 403);
  assert.strictEqual((await schreib('/api/daten/trading', { method: 'PUT', body: 'kein json' })).status, 400);
  const r1 = await schreib('/api/daten/trading', { method: 'PUT', body: '{"gespeichert":"1"}' });
  assert.strictEqual(r1.status, 200); const e1 = r1.headers.get('etag');
  const g = await req('/api/daten/trading'); assert.strictEqual(g.headers.get('etag'), e1); assert.deepStrictEqual(await g.json(), { gespeichert: '1' });
  const r2 = await schreib('/api/daten/trading', { method: 'PUT', headers: { 'If-Match': e1 }, body: '{"gespeichert":"2"}' });
  assert.strictEqual(r2.status, 200);
  const r3 = await schreib('/api/daten/trading', { method: 'PUT', headers: { 'If-Match': e1 }, body: '{"gespeichert":"3"}' });
  assert.strictEqual(r3.status, 409); assert.strictEqual(r3.headers.get('etag'), r2.headers.get('etag'));
  assert.strictEqual((await schreib('/api/daten/trading', { method: 'PUT', body: '{}' })).status, 409, 'ohne If-Match nicht überschreiben');
  assert.strictEqual((await req('/api/daten/entnahme')).status, 404);
});

test('Trading-Bestand: ohne Anmeldung Fehler „anmeldung“, danach Struktur wie Trading_Bestand.xlsx', async t => {
  const { req, schreib, anmelden, weiter } = await aufbauen(t);
  let b = await (await req('/api/trading/bestand')).json();
  assert.strictEqual(b.stand, null);
  let r = await schreib('/api/trading/abruf', { method: 'POST' });
  assert.strictEqual(r.status, 502); assert.strictEqual((await r.json()).abruf.fehler, 'anmeldung');
  await anmelden(); weiter(61e3);
  r = await schreib('/api/trading/abruf', { method: 'POST' });
  assert.strictEqual(r.status, 200);
  b = await r.json();
  assert.strictEqual(b.stand, '2026-12-18'); assert.strictEqual(b.abruf.ok, true);
  assert.deepStrictEqual(b.aktivitaeten.map(a => a.id), ['a1', 'a2', 'a3', 'a4']);
  assert.deepStrictEqual(b.aktivitaeten[3], { datum: '2026-03-01', typ: 'sell', isin: 'DE000SCHEIN1', name: 'Call auf X 12/28', spitzname: null, stueck: 10, kurs: 2, betrag: 20, gebuehr: 1, steuer: 0, gewinnParqet: 9, id: 'a4' });
  assert.strictEqual(b.aktivitaeten[1].betrag, 20, 'Betrag aus Stück × Kurs, wenn amount fehlt');
  assert.deepStrictEqual(b.positionen, [
    { isin: 'US0000000001', name: 'Aktie Y', spitzname: 'Mein Y', stueck: 1, kurs: 120, wert: 120, einstandParqet: 100, kursdatum: null },
    { isin: 'h2', name: 'Eigener Wert', spitzname: 'Eigener Wert', stueck: 5, kurs: 5, wert: 25, einstandParqet: 20, kursdatum: '2026-12-17' }]);
  assert.strictEqual((await schreib('/api/trading/abruf', { method: 'POST' })).status, 429, 'höchstens einmal pro Minute');
});

test('Trading inkrementell: zweiter Abruf holt nur neue Seiten, Vollabruf alles', async t => {
  const { schreib, anmelden, weiter, p } = await aufbauen(t);
  await anmelden();
  await schreib('/api/trading/abruf', { method: 'POST' });
  const seitenErst = p.st.aufrufe.filter(a => a.includes('T1/activities')).length;
  assert.strictEqual(seitenErst, 2);
  p.st.aktivitaeten.T1.unshift({ id: 'a5', type: 'buy', datetime: '2026-12-01T10:00:00Z', holdingId: 'h3', holdingAssetType: 'security', asset: { isin: 'US0000000001' }, shares: 1, price: 110, amount: 110 });
  p.st.aufrufe.length = 0; weiter(61e3);
  const b = await (await schreib('/api/trading/abruf', { method: 'POST' })).json();
  assert.strictEqual(p.st.aufrufe.filter(a => a.includes('T1/activities')).length, 2, 'Seite 1 (neu+alt), Seite 2 nur bekannt → Abbruch');
  assert.deepStrictEqual(b.aktivitaeten.map(a => a.id), ['a1', 'a2', 'a3', 'a4', 'a5']);
  p.st.aktivitaeten.T1 = p.st.aktivitaeten.T1.filter(a => a.id !== 'a2'); // nachträglich in Parqet gelöscht
  p.st.aufrufe.length = 0; weiter(61e3);
  const v = await (await schreib('/api/trading/abruf?voll=1', { method: 'POST' })).json();
  assert.deepStrictEqual(v.aktivitaeten.map(a => a.id), ['a1', 'a3', 'a4', 'a5']);
  assert.strictEqual(p.st.aufrufe.filter(a => a.includes('T1/activities')).length, 2);
});

test('Ansparphase: Rohdaten aller Depots mit Dividenden der letzten 12 Monate', async t => {
  const { schreib, anmelden } = await aufbauen(t);
  await anmelden();
  const b = await (await schreib('/api/anspar/abruf', { method: 'POST' })).json();
  assert.strictEqual(b.abruf.ok, true);
  const etf = b.positionen.find(x => x.isin === 'IE00ETF');
  assert.deepStrictEqual(etf, { isin: 'IE00ETF', name: 'ETF Welt', depot: 'Depot A', stueck: 10, kurs: 60, wertEur: 600, einstandEur: 500, imDepotSeit: '2023-01-10', dividenden12mBrutto: 12.5 });
  assert.ok(b.positionen.some(x => x.depot === 'Trade Republic neu'));
  assert.deepStrictEqual(b.aktivitaeten.filter(a => a.depot === 'Depot A').map(a => a.typ), ['buy', 'dividend', 'dividend']);
  assert.deepStrictEqual(Object.keys(b.aktivitaeten[0]).sort(), ['betragEur', 'datum', 'depot', 'isin', 'stueck', 'typ']);
});

test('abgelaufene Anmeldung: letzter Stand bleibt, Fehler „anmeldung“', async t => {
  const { req, schreib, anmelden, weiter, p } = await aufbauen(t);
  await anmelden();
  await schreib('/api/trading/abruf', { method: 'POST' });
  p.st.token = 'neu'; weiter(61e3); // Parqet akzeptiert den alten Schlüssel nicht mehr
  const r = await schreib('/api/trading/abruf', { method: 'POST' });
  const b = await r.json();
  assert.strictEqual(b.abruf.fehler, 'anmeldung'); assert.strictEqual(b.aktivitaeten.length, 4, 'letzter Stand bleibt');
  assert.strictEqual((await (await req('/api/status')).json()).parqet.angemeldet, false);
});

test('Rücksprung mit fremdem state wird abgelehnt', async t => {
  const { req } = await aufbauen(t);
  const r = await req('/parqet/rueckkehr?code=gut&state=falsch');
  assert.strictEqual(r.status, 200); assert.match(await r.text(), /nicht zuordenbar/);
  assert.strictEqual((await (await req('/api/status')).json()).parqet.angemeldet, false);
});

test('Herunterfahren nur per POST von der eigenen Adresse', async t => {
  const { req, schreib, aus } = await aufbauen(t);
  assert.strictEqual((await req('/pi/herunterfahren', { method: 'POST' })).status, 403);
  assert.strictEqual((await req('/pi/herunterfahren')).status, 404);
  assert.strictEqual((await schreib('/pi/herunterfahren', { method: 'POST' })).status, 200);
  await new Promise(r => setTimeout(r, 600));
  assert.strictEqual(aus.n, 1);
});

test('Holdings-Excel: Upload mit ETag, nur echte xlsx-Dateien', async t => {
  const { req, schreib } = await aufbauen(t);
  assert.strictEqual((await req('/api/excel/anspar')).status, 404);
  assert.strictEqual((await schreib('/api/excel/anspar', { method: 'PUT', body: 'kein zip' })).status, 400);
  const xlsx = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(100, 7)]);
  assert.strictEqual((await req('/api/excel/anspar', { method: 'PUT', body: xlsx })).status, 403, 'ohne Herkunft abgelehnt');
  const r1 = await schreib('/api/excel/anspar', { method: 'PUT', body: xlsx });
  assert.strictEqual(r1.status, 200);
  const g = await req('/api/excel/anspar');
  assert.strictEqual(g.headers.get('content-type'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  assert.strictEqual(g.headers.get('etag'), r1.headers.get('etag'));
  assert.ok(Buffer.from(await g.arrayBuffer()).equals(xlsx));
  const r2 = await schreib('/api/excel/anspar', { method: 'PUT', headers: { 'If-Match': '"alt"' }, body: xlsx });
  assert.strictEqual(r2.status, 409); assert.strictEqual(r2.headers.get('etag'), r1.headers.get('etag'));
  assert.strictEqual((await schreib('/api/excel/anspar', { method: 'PUT', headers: { 'If-Match': r1.headers.get('etag') }, body: xlsx })).status, 200);
});

test('Tageskopien: eine je Tag vor dem ersten Speichern, 14 Tage, wiederherstellbar', async t => {
  const { req, schreib, weiter, k } = await aufbauen(t);
  const put = async (inhalt) => {
    const g = await req('/api/daten/trading');
    const e = g.status === 200 ? g.headers.get('etag') : undefined;
    const r = await schreib('/api/daten/trading', { method: 'PUT', headers: e ? { 'If-Match': e } : {}, body: inhalt });
    assert.strictEqual(r.status, 200);
  };
  const kopien = () => { try { return fs.readdirSync(path.join(k.datenOrdner, 'kopien')).sort(); } catch (e) { return []; } };
  await put('{"v":1}'); assert.deepStrictEqual(kopien(), [], 'erste Datei: nichts zu sichern');
  await put('{"v":2}'); await put('{"v":3}');
  assert.deepStrictEqual(kopien(), ['daten-trading_2026-12-18.json'], 'eine Kopie je Tag');
  assert.strictEqual(fs.readFileSync(path.join(k.datenOrdner, 'kopien', 'daten-trading_2026-12-18.json'), 'utf8'), '{"v":1}');
  assert.strictEqual((await schreib('/api/daten/trading', { method: 'PUT', headers: { 'If-Match': '"falsch"' }, body: '{}' })).status, 409);
  weiter(864e5); await put('{"v":4}');
  assert.deepStrictEqual(kopien(), ['daten-trading_2026-12-18.json', 'daten-trading_2026-12-19.json']);
  weiter(14 * 864e5); await put('{"v":5}');
  assert.deepStrictEqual(kopien(), ['daten-trading_2027-01-02.json'], 'älter als 14 Tage gelöscht');
  // Wiederherstellen über die Pi-Seite
  assert.match(await (await req('/pi/')).text(), /2027-01-02/);
  assert.strictEqual((await req('/pi/wiederherstellen', { method: 'POST', body: 'datei=daten-trading&datum=2027-01-02' })).status, 403);
  const r = await schreib('/pi/wiederherstellen', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'datei=daten-trading&datum=2027-01-02' });
  assert.match(await r.text(), /wiederhergestellt/);
  assert.deepStrictEqual(await (await req('/api/daten/trading')).json(), { v: 4 });
  assert.strictEqual(fs.readFileSync(path.join(k.datenOrdner, 'kopien', 'daten-trading_2027-01-02_vorher.json'), 'utf8'), '{"v":5}', 'Stand vor dem Wiederherstellen gesichert');
  await schreib('/pi/wiederherstellen', { method: 'POST', body: 'datei=daten-trading&datum=2027-01-02_vorher' });
  assert.deepStrictEqual(await (await req('/api/daten/trading')).json(), { v: 5 }, 'Wiederherstellen rückgängig');
  assert.strictEqual((await schreib('/pi/wiederherstellen', { method: 'POST', body: 'datei=../konfig&datum=2027-01-02' })).status, 400);
  assert.strictEqual((await schreib('/pi/wiederherstellen', { method: 'POST', body: 'datei=daten-trading&datum=../../x' })).status, 400);
});

test('Finanzplan: Daten-Datei auf dem Pi, erzwungenes Speichern wie im Client (ETag aus der 409-Antwort)', async t => {
  const { req, schreib } = await aufbauen(t);
  assert.strictEqual((await req('/api/daten/finanzplan')).status, 404);
  const r1 = await schreib('/api/daten/finanzplan', { method: 'PUT', body: '{"v":1}' });
  assert.strictEqual(r1.status, 200);
  const r2 = await schreib('/api/daten/finanzplan', { method: 'PUT', headers: { 'If-Match': '"veraltet"' }, body: '{"v":2}' });
  assert.strictEqual(r2.status, 409);
  const r3 = await schreib('/api/daten/finanzplan', { method: 'PUT', headers: { 'If-Match': r2.headers.get('etag') }, body: '{"v":2}' });
  assert.strictEqual(r3.status, 200);
  assert.deepStrictEqual(await (await req('/api/daten/finanzplan')).json(), { v: 2 });
  assert.strictEqual((await req('/api/finanzplan/bestand')).status, 404, 'kein Parqet-Bestand für den Finanzplan');
  assert.strictEqual((await req('/api/excel/finanzplan')).status, 404);
});
