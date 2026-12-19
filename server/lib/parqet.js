// Parqet Connect: Anmeldung (OAuth 2 mit PKCE) und Lesezugriff, nur portfolio:read.
// Der Zugangsschlüssel (Refresh-Token) liegt nur hier auf dem Pi in einer Datei mit Rechten 600,
// nie im Browser und nie im Repository.
'use strict';
const crypto = require('node:crypto');

const b64url = buf => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const zufall = n => b64url(crypto.randomBytes(n));

class AnmeldungFehlt extends Error { constructor(m) { super(m || 'Nicht bei Parqet angemeldet.'); this.code = 'anmeldung'; } }

function parqet({ basis, clientId, redirectUri, ablage, fetchFn }) {
  const f = fetchFn || fetch;
  const offen = new Map(); // state -> { verifier, zeit }

  function anmeldeAdresse() {
    if (!clientId) throw new Error('Parqet-Client-ID fehlt in der Konfiguration.');
    for (const [s, v] of offen) if (Date.now() - v.zeit > 10 * 60e3) offen.delete(s);
    const verifier = zufall(48), state = zufall(16);
    offen.set(state, { verifier, zeit: Date.now() });
    const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
    const u = new URL(basis + '/oauth2/authorize');
    u.search = new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: redirectUri, scope: 'portfolio:read', state, code_challenge: challenge, code_challenge_method: 'S256' });
    return u.toString();
  }

  async function tokenAnfrage(params) {
    const r = await f(basis + '/oauth2/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: new URLSearchParams(params) });
    const txt = await r.text(); let j = null; try { j = JSON.parse(txt); } catch (e) { }
    if (!r.ok || !j || !j.access_token) {
      const e = new Error('Parqet-Anmeldung abgelehnt (' + r.status + '): ' + (j && (j.error_description || j.error) || txt.slice(0, 120)));
      if (r.status === 400 || r.status === 401) e.code = 'anmeldung';
      throw e;
    }
    return { access: j.access_token, refresh: j.refresh_token || null, ablauf: Date.now() + ((j.expires_in || 3600) - 60) * 1000 };
  }

  async function rueckkehr(query) {
    if (query.get('error')) throw new Error('Parqet: ' + (query.get('error_description') || query.get('error')));
    const p = offen.get(query.get('state')); offen.delete(query.get('state'));
    if (!p) throw new Error('Anmeldung nicht zuordenbar oder abgelaufen, bitte neu anmelden.');
    const t = await tokenAnfrage({ grant_type: 'authorization_code', code: query.get('code') || '', redirect_uri: redirectUri, client_id: clientId, code_verifier: p.verifier });
    ablage.schreibenJson('parqet-token', t);
    return t;
  }

  async function gueltigerToken() {
    let t = ablage.lesenJson('parqet-token');
    if (!t) throw new AnmeldungFehlt();
    if (Date.now() > t.ablauf) {
      if (!t.refresh) { ablage.loeschen('parqet-token'); throw new AnmeldungFehlt('Parqet-Anmeldung abgelaufen, bitte neu anmelden.'); }
      try { const neu = await tokenAnfrage({ grant_type: 'refresh_token', refresh_token: t.refresh, client_id: clientId }); if (!neu.refresh) neu.refresh = t.refresh; t = neu; }
      catch (e) { if (e.code === 'anmeldung') { ablage.loeschen('parqet-token'); throw new AnmeldungFehlt('Parqet-Anmeldung abgelaufen, bitte neu anmelden.'); } throw e; }
      ablage.schreibenJson('parqet-token', t);
    }
    return t.access;
  }

  async function anfrage(pfad, params, jsonBody) {
    const a = await gueltigerToken();
    const u = new URL(basis + pfad);
    if (params) for (const k of Object.keys(params)) for (const v of [].concat(params[k])) if (v != null) u.searchParams.append(k, v);
    const init = { headers: { Authorization: 'Bearer ' + a, Accept: 'application/json' } };
    if (jsonBody) { init.method = 'POST'; init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(jsonBody); }
    const r = await f(u, init);
    if (r.status === 401) { ablage.loeschen('parqet-token'); throw new AnmeldungFehlt('Parqet-Anmeldung ungültig, bitte neu anmelden.'); }
    if (!r.ok) throw new Error('Parqet ' + pfad + ': HTTP ' + r.status);
    return r.json();
  }
  const get = (pfad, params) => anfrage(pfad, params);

  const liste = (j, ...keys) => Array.isArray(j) ? j : (keys.map(k => j && j[k]).find(Array.isArray) || []);
  const naechsterCursor = j => j.cursor || j.nextCursor || (j.pagination && (j.pagination.cursor || j.pagination.nextCursor)) || (j.meta && j.meta.nextCursor) || null;

  // GET /portfolios → { items: [{ id, name, currency, … }] }
  async function depots() { return liste(await get('/portfolios'), 'items', 'portfolios', 'data'); }
  // Positionen mit Stückzahl und Werten liefert nur POST /performance (holdings[].position), inklusive verkaufter
  async function holdings(portfolioId) {
    const j = await anfrage('/performance', null, { portfolioIds: [portfolioId], interval: { type: 'relative', value: 'max' }, currency: 'EUR' });
    return liste(j, 'holdings', 'items');
  }

  // Aktivitäten seitenweise. bekannt = Set bereits gespeicherter IDs: Liefert Parqet die neuesten zuerst und
  // besteht eine Seite nur aus bekannten Einträgen, wird abgebrochen (inkrementeller Abruf).
  async function aktivitaeten(portfolioId, filter, bekannt) {
    const alle = []; let cursor = null;
    for (let i = 0; i < 400; i++) {
      const j = await get('/portfolios/' + encodeURIComponent(portfolioId) + '/activities', Object.assign({ limit: 500, cursor }, filter || {}));
      const seite = liste(j, 'activities', 'data', 'items'); alle.push(...seite);
      cursor = naechsterCursor(j);
      if (!cursor || !seite.length) break;
      if (bekannt && bekannt.size && seite.every(a => bekannt.has(a.id)) && absteigend(seite)) break;
    }
    return alle;
  }
  const absteigend = s => s.every((a, i) => i === 0 || String(s[i - 1].datetime) >= String(a.datetime));

  function status() { const t = ablage.lesenJson('parqet-token'); return { angemeldet: !!t, erneuerbar: !!(t && t.refresh), clientId: !!clientId }; }
  function abmelden() { ablage.loeschen('parqet-token'); }

  return { anmeldeAdresse, rueckkehr, get, depots, holdings, aktivitaeten, status, abmelden };
}

module.exports = { parqet, AnmeldungFehlt };
