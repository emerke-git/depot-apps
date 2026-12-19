// Verbindung zum Depot-Server auf dem Raspberry Pi (nur wenn die App von dort ausgeliefert wird).
// Gleiche Adresse wie die App, daher kein CORS und keine Zugangsdaten im Browser. Auf GitHub Pages gibt es /api nicht: dann Dateibetrieb.
(function (root) {
  'use strict';
  const Pi = { aktiv: false, status: null, etag: null, vorhanden: false, excelEtag: null };
  async function json(r) { try { return await r.json(); } catch (e) { return {}; } }
  function mitFrist(url, opt, ms) {
    const c = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const t = c ? setTimeout(() => c.abort(), ms) : null;
    return fetch(url, Object.assign({}, opt, c ? { signal: c.signal } : {})).finally(() => clearTimeout(t));
  }
  Pi.pruefen = async function () {
    if (/\.github\.io$/.test(location.hostname) || location.protocol === 'file:') return false; // GitHub Pages: kein Pi
    try {
      const r = await mitFrist('/api/status', { cache: 'no-store' }, 4000);
      if (!r.ok) return false;
      const j = await json(r); Pi.aktiv = !!j.ok; Pi.status = j; return Pi.aktiv;
    } catch (e) { return false; }
  };
  Pi.statusNeu = async function () { try { Pi.status = await json(await fetch('/api/status', { cache: 'no-store' })); } catch (e) { } return Pi.status; };
  Pi.datenLaden = async function () {
    const r = await fetch('/api/daten/trading', { cache: 'no-store' });
    if (r.status === 404) { Pi.etag = null; Pi.vorhanden = false; return null; }
    if (!r.ok) throw new Error('Pi antwortet mit ' + r.status);
    Pi.etag = r.headers.get('ETag'); Pi.vorhanden = true;
    return await r.json();
  };
  // ETag-Prüfung: Hat ein anderes Gerät inzwischen gespeichert, kommt { konflikt: true } zurück
  Pi.datenSpeichern = async function (inhalt, erzwingen) {
    const h = { 'Content-Type': 'application/json' };
    if (Pi.etag) h['If-Match'] = Pi.etag;
    let r = await fetch('/api/daten/trading', { method: 'PUT', headers: h, body: JSON.stringify(inhalt, null, 1) });
    if (r.status === 409 && erzwingen) {
      const akt = r.headers.get('ETag') || (await json(r)).etag;
      if (akt) h['If-Match'] = akt; else delete h['If-Match'];
      r = await fetch('/api/daten/trading', { method: 'PUT', headers: h, body: JSON.stringify(inhalt, null, 1) });
    }
    if (r.status === 409) return { konflikt: true };
    if (!r.ok) throw new Error('Pi antwortet mit ' + r.status);
    const j = await json(r); Pi.etag = j.etag || r.headers.get('ETag'); Pi.vorhanden = true;
    return { ok: true, art: 'pi' };
  };
  // Trading_Bestand.xlsx auf dem Pi (nur als Ausweich, z. B. bevor der erste Parqet-Abruf gelaufen ist)
  Pi.excelLaden = async function () {
    const r = await fetch('/api/excel/trading', { cache: 'no-store' });
    if (r.status === 404) { Pi.excelEtag = null; return null; }
    if (!r.ok) throw new Error('Pi antwortet mit ' + r.status);
    Pi.excelEtag = r.headers.get('ETag');
    return await r.arrayBuffer();
  };
  Pi.excelSpeichern = async function (puffer) {
    const h = { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
    if (Pi.excelEtag) h['If-Match'] = Pi.excelEtag;
    const r = await fetch('/api/excel/trading', { method: 'PUT', headers: h, body: puffer });
    if (r.status === 409) return { konflikt: true };
    if (r.status === 400) throw new Error('keine gültige .xlsx-Datei');
    if (!r.ok) throw new Error('Pi antwortet mit ' + r.status);
    const j = await json(r); Pi.excelEtag = j.etag || r.headers.get('ETag');
    return { ok: true };
  };
  Pi.bestand = async function () {
    const r = await fetch('/api/trading/bestand', { cache: 'no-store' });
    if (!r.ok) throw new Error('Pi antwortet mit ' + r.status);
    return await r.json();
  };
  // Parqet-Abfrage über den Pi, nur auf Knopfdruck. Antwort: { status, body } (200 ok, 409 läuft, 429 zu oft, 502 Fehler)
  Pi.abruf = async function (voll) {
    const r = await fetch('/api/trading/abruf' + (voll ? '?voll=1' : ''), { method: 'POST' });
    return { status: r.status, body: await json(r) };
  };
  root.Pi = Pi;
})(typeof window !== 'undefined' ? window : globalThis);
