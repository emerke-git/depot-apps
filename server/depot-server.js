#!/usr/bin/env node
// Depot-Server für den Raspberry Pi: liefert die Apps aus, speichert ihre Daten-Dateien und fragt Parqet ab.
// Node.js ohne Zusatzpakete. Lauscht nur auf 127.0.0.1; von außen erreichbar nur über „tailscale serve“ (HTTPS, nur eigene Geräte).
// Aufruf: node depot-server.js [/pfad/zu/konfig.json]   (Standard: /etc/depot/konfig.json)
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { ablage } = require('./lib/daten');
const { parqet } = require('./lib/parqet');
const { abrufer } = require('./lib/bestand');

const VERSION = '1';
const APPS = ['anspar', 'trading'];               // Apps mit Parqet-Bestand und Holdings-Excel auf dem Pi
const DATEN_APPS = APPS.concat(['finanzplan']);   // Apps, die nur ihre Daten-Datei auf dem Pi ablegen
const STATISCH = ['/index.html', '/anspar/', '/trading/', '/entnahme/', '/finanzplan/'];
const TYPEN = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8' };
const MAX_BODY = 10 * 1024 * 1024;

function konfigLaden(datei) {
  const k = JSON.parse(fs.readFileSync(datei, 'utf8'));
  const basisOrdner = path.dirname(path.resolve(datei));
  k.port = k.port || 8080;
  k.host = k.host || '127.0.0.1';
  k.appsOrdner = path.resolve(basisOrdner, k.appsOrdner || path.join(__dirname, '..'));
  k.datenOrdner = path.resolve(basisOrdner, k.datenOrdner || '/srv/depot/daten');
  k.adresse = String(k.adresse || '').replace(/\/+$/, '');
  k.parqet = Object.assign({ basis: 'https://connect.parqet.com', clientId: '' }, k.parqet || {});
  return k;
}

function erstellen(k, opt) {
  opt = opt || {};
  const ab = ablage(k.datenOrdner);
  const pq = parqet({ basis: k.parqet.basis, clientId: k.parqet.clientId, redirectUri: k.adresse + '/parqet/rueckkehr', ablage: ab, fetchFn: opt.fetchFn });
  const bestand = abrufer({ ablage: ab, parqet: pq, konfig: k, jetzt: opt.jetzt });
  const heute = () => new Intl.DateTimeFormat('sv-SE', { timeZone: k.zeitzone || 'Europe/Berlin' }).format(opt.jetzt ? opt.jetzt() : new Date());
  // Dateien mit Tageskopien: Name auf dem Pi, Endung, Anzeige
  const DATEIEN = [...DATEN_APPS.map(a => ['daten-' + a, '.json', 'Daten ' + a]), ...APPS.map(a => ['excel-' + a, '.xlsx', 'Excel ' + a])];

  const kopf = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' };
  function senden(res, status, body, extra) {
    const istText = typeof body === 'string' || Buffer.isBuffer(body);
    res.writeHead(status, Object.assign({}, kopf, { 'Cache-Control': 'no-store', 'Content-Type': istText ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8' }, extra || {}));
    res.end(istText ? body : JSON.stringify(body));
  }
  function seite(res, status, titel, html) {
    res.writeHead(status, Object.assign({}, kopf, { 'Cache-Control': 'no-store', 'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'" }));
    res.end(`<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${titel}</title>
<style>body{font:16px system-ui,sans-serif;max-width:36rem;margin:2rem auto;padding:0 1rem;color:#222}button{font:inherit;padding:.5rem 1rem}a{color:#0b5cad}.muted{color:#666}</style></head><body><h1>${titel}</h1>${html}</body></html>`);
  }
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function body(req) {
    return new Promise((ok, err) => {
      const teile = []; let n = 0;
      req.on('data', c => { n += c.length; if (n > MAX_BODY) { err(Object.assign(new Error('zu groß'), { status: 413 })); req.destroy(); } else teile.push(c); });
      req.on('end', () => ok(Buffer.concat(teile))); req.on('error', err);
    });
  }

  // Schreibende Aufrufe nur von der eigenen Adresse (Schutz gegen fremde Seiten, die den Pi ansprechen wollen)
  function gleicheHerkunft(req) {
    const o = req.headers.origin;
    if (req.headers['sec-fetch-site'] && !['same-origin', 'none'].includes(req.headers['sec-fetch-site'])) return false;
    if (!o) return false;
    return o === k.adresse || (opt.zusatzHerkunft || []).includes(o);
  }

  function statisch(req, res, pfad) {
    if (pfad === '/') pfad = '/index.html';
    if (STATISCH.includes(pfad + '/')) { res.writeHead(301, { Location: pfad + '/' }); return res.end(); }
    if (!STATISCH.some(p => pfad === p || pfad.startsWith(p)) || pfad.split('/').some(t => t.startsWith('.'))) return senden(res, 404, 'Nicht gefunden');
    if (pfad.endsWith('/')) pfad += 'index.html';
    const datei = path.join(k.appsOrdner, path.normalize(pfad));
    if (!datei.startsWith(k.appsOrdner + path.sep)) return senden(res, 404, 'Nicht gefunden');
    fs.readFile(datei, (e, inhalt) => {
      if (e) return senden(res, 404, 'Nicht gefunden');
      res.writeHead(200, Object.assign({}, kopf, { 'Content-Type': TYPEN[path.extname(datei).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' }));
      res.end(req.method === 'HEAD' ? undefined : inhalt);
    });
  }

  function parqetSeite(res, meldung) {
    const s = pq.status();
    seite(res, 200, 'Depot-Pi', `${meldung ? `<p><strong>${esc(meldung)}</strong></p>` : ''}
<h2>Parqet-Verbindung</h2>
<p>Status: ${s.angemeldet ? 'verbunden (nur Lesezugriff)' : 'nicht verbunden'}</p>
${s.clientId ? '' : '<p>Es fehlt die Parqet-Client-ID in der Konfiguration des Pi.</p>'}
<p><a href="/parqet/anmelden">${s.angemeldet ? 'Neu anmelden' : 'Bei Parqet anmelden'}</a></p>
${s.angemeldet ? '<form method="post" action="/parqet/abmelden"><button>Verbindung trennen</button></form>' : ''}
<p class="muted">Der Zugangsschlüssel liegt nur auf dem Pi. Parqet wird nur abgefragt, wenn du es in einer App bestätigst.</p>
<h2>Tageskopien</h2>
${(() => { const z = DATEIEN.map(([n, e, titel]) => [titel, n, ab.kopien(n, e)]).filter(x => x[2].length);
  return z.length ? z.map(([titel, n, l]) => `<form method="post" action="/pi/wiederherstellen"><input type="hidden" name="datei" value="${esc(n)}"><label>${esc(titel)}: <select name="datum">${l.map(d => `<option value="${esc(d)}">${esc(d.replace('_vorher', ', vor dem Wiederherstellen'))}</option>`).join('')}</select></label> <button>Stand wiederherstellen</button></form>`).join('')
    : '<p>Noch keine Kopien.</p>'; })()}
<p class="muted">Vor dem ersten Speichern eines Tages hebt der Pi den bisherigen Stand auf, 14 Tage lang. Beim Wiederherstellen wird der aktuelle Stand vorher selbst gesichert. Offene Apps melden danach beim nächsten Speichern, dass sich die Datei geändert hat; dann neu laden.</p>
<h2>Pi ausschalten</h2>
<form method="post" action="/pi/herunterfahren"><button>Herunterfahren</button></form>
<p class="muted">Danach etwa 20 Sekunden warten, dann darf der Strom weg (Steckdose). Eingeschaltet wird der Pi, sobald wieder Strom anliegt.</p>
<p><a href="/">Zu den Apps</a></p>`);
  }

  async function verarbeiten(req, res) {
    const u = new URL(req.url, 'http://pi');
    const pfad = decodeURIComponent(u.pathname);
    const m = req.method;
    if (m !== 'GET' && m !== 'HEAD' && !gleicheHerkunft(req)) return senden(res, 403, { fehler: 'herkunft' });

    if (pfad === '/api/status' && m === 'GET') return senden(res, 200, { ok: true, version: VERSION, parqet: pq.status() });

    let t = pfad.match(/^\/api\/daten\/([a-z]+)$/);
    if (t && DATEN_APPS.includes(t[1])) {
      if (m === 'GET') { const d = ab.lesen('daten-' + t[1]); return d ? senden(res, 200, d.inhalt, { 'Content-Type': 'application/json; charset=utf-8', ETag: d.etag }) : senden(res, 404, { fehler: 'keine-datei' }); }
      if (m === 'PUT') {
        const b = await body(req);
        try { JSON.parse(b.toString('utf8')); } catch (e) { return senden(res, 400, { fehler: 'kein-json' }); }
        const alt = ab.lesen('daten-' + t[1]);
        if (alt && req.headers['if-match'] === alt.etag) ab.tageskopie('daten-' + t[1], '.json', heute());
        const r = ab.speichernGeprueft('daten-' + t[1], b, req.headers['if-match']);
        return r.konflikt ? senden(res, 409, { fehler: 'konflikt', etag: r.etag }, r.etag ? { ETag: r.etag } : {}) : senden(res, 200, { ok: true, etag: r.etag }, { ETag: r.etag });
      }
      return senden(res, 405, { fehler: 'methode' });
    }

    // Holdings-Excel: schreibt nur die geplante Aufgabe (Projektdateien); auf den Pi kommt sie nur per Upload aus der App
    t = pfad.match(/^\/api\/excel\/([a-z]+)$/);
    if (t && APPS.includes(t[1])) {
      const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      if (m === 'GET' || m === 'HEAD') { const d = ab.lesen('excel-' + t[1], '.xlsx'); return d ? senden(res, 200, d.inhalt, { 'Content-Type': XLSX, ETag: d.etag }) : senden(res, 404, { fehler: 'keine-datei' }); }
      if (m === 'PUT') {
        const b = await body(req);
        if (b.length < 4 || b.readUInt32LE(0) !== 0x04034b50) return senden(res, 400, { fehler: 'kein-xlsx' }); // ZIP-Kennung „PK\3\4“
        const altX = ab.lesen('excel-' + t[1], '.xlsx');
        if (altX && req.headers['if-match'] === altX.etag) ab.tageskopie('excel-' + t[1], '.xlsx', heute());
        const r = ab.speichernGeprueft('excel-' + t[1], b, req.headers['if-match'], '.xlsx');
        return r.konflikt ? senden(res, 409, { fehler: 'konflikt', etag: r.etag }, r.etag ? { ETag: r.etag } : {}) : senden(res, 200, { ok: true, etag: r.etag }, { ETag: r.etag });
      }
      return senden(res, 405, { fehler: 'methode' });
    }

    t = pfad.match(/^\/api\/([a-z]+)\/(bestand|abruf)$/);
    if (t && APPS.includes(t[1])) {
      if (t[2] === 'bestand' && m === 'GET') return senden(res, 200, bestand.lesen(t[1]));
      if (t[2] === 'abruf' && m === 'POST') { const r = await bestand.abrufen(t[1], u.searchParams.get('voll') === '1'); return senden(res, r.status, r.body); }
      return senden(res, 405, { fehler: 'methode' });
    }

    if (['/pi', '/pi/', '/parqet', '/parqet/'].includes(pfad)) return parqetSeite(res, u.searchParams.get('ok') ? 'Verbunden.' : null);
    if (pfad === '/parqet/anmelden' && m === 'GET') {
      try { res.writeHead(302, { Location: pq.anmeldeAdresse(), 'Cache-Control': 'no-store' }); return res.end(); }
      catch (e) { return parqetSeite(res, e.message); }
    }
    if (pfad === '/parqet/rueckkehr' && m === 'GET') {
      try { await pq.rueckkehr(u.searchParams); res.writeHead(302, { Location: '/pi/?ok=1' }); return res.end(); }
      catch (e) { return parqetSeite(res, e.message); }
    }
    if (pfad === '/parqet/abmelden' && m === 'POST') { pq.abmelden(); res.writeHead(303, { Location: '/pi/' }); return res.end(); }

    if (pfad === '/pi/wiederherstellen' && m === 'POST') {
      const f = new URLSearchParams((await body(req)).toString('utf8'));
      const d = DATEIEN.find(x => x[0] === f.get('datei'));
      if (!d) return senden(res, 400, { fehler: 'datei' });
      let e; try { e = ab.wiederherstellen(d[0], d[1], f.get('datum') || '', heute()); } catch (x) { return senden(res, 400, { fehler: 'datum' }); }
      return parqetSeite(res, e ? `${d[2]}: Stand vom ${f.get('datum')} wiederhergestellt.` : 'Diese Kopie gibt es nicht.');
    }

    if (pfad === '/pi/herunterfahren' && m === 'POST') {
      seite(res, 200, 'Pi fährt herunter', '<p>In etwa 20 Sekunden ist der Pi aus. Danach kannst du den Strom abschalten.</p>');
      const befehl = opt.herunterfahren || (() => execFile('systemctl', ['poweroff'], e => { if (e) console.error('Herunterfahren fehlgeschlagen:', e.message); }));
      setTimeout(befehl, 500);
      return;
    }

    if (m === 'GET' || m === 'HEAD') return statisch(req, res, pfad);
    return senden(res, 405, { fehler: 'methode' });
  }

  return http.createServer((req, res) => {
    verarbeiten(req, res).catch(e => { try { senden(res, e.status || 500, { fehler: e.status ? e.message : 'intern' }); } catch (x) { } if (!e.status) console.error(e); });
  });
}

module.exports = { erstellen, konfigLaden };

if (require.main === module) {
  const k = konfigLaden(process.argv[2] || '/etc/depot/konfig.json');
  if (!k.adresse) { console.error('In der Konfiguration fehlt "adresse" (z. B. https://depot.dein-netz.ts.net).'); process.exit(1); }
  erstellen(k).listen(k.port, k.host, () => console.log(`Depot-Server ${VERSION} auf http://${k.host}:${k.port}, Apps aus ${k.appsOrdner}, Daten in ${k.datenOrdner}`));
}
