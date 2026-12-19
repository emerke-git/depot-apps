// Verbindung zum Depot-Server auf dem Raspberry Pi (nur wenn die App von dort ausgeliefert wird).
// Gleiche Adresse wie die App, daher kein CORS und keine Zugangsdaten im Browser. Auf GitHub Pages gibt es /api nicht: dann Dateibetrieb.
(function (root) {
  'use strict';
  const Pi = { aktiv: false, status: null, etag: null, vorhanden: false, excelEtag: null };
  async function json(r) { try { return await r.json(); } catch (e) { return {}; } }
  Pi.pruefen = async function () {
    if (/\.github\.io$/.test(location.hostname) || location.protocol === 'file:') return false; // GitHub Pages: kein Pi
    try {
      const r = await fetch('/api/status', { cache: 'no-store' });
      if (!r.ok) return false;
      const j = await json(r); Pi.aktiv = !!j.ok; Pi.status = j; return Pi.aktiv;
    } catch (e) { return false; }
  };
  Pi.datenLaden = async function () {
    const r = await fetch('/api/daten/anspar', { cache: 'no-store' });
    if (r.status === 404) { Pi.etag = null; Pi.vorhanden = false; return null; }
    if (!r.ok) throw new Error('Pi antwortet mit ' + r.status);
    Pi.etag = r.headers.get('ETag'); Pi.vorhanden = true;
    return await r.json();
  };
  // ETag-Prüfung: Hat ein anderes Gerät inzwischen gespeichert, kommt { konflikt: true } zurück
  Pi.datenSpeichern = async function (inhalt, erzwingen) {
    const h = { 'Content-Type': 'application/json' };
    if (Pi.etag) h['If-Match'] = Pi.etag;
    let r = await fetch('/api/daten/anspar', { method: 'PUT', headers: h, body: JSON.stringify(inhalt, null, 1) });
    if (r.status === 409 && erzwingen) {
      const akt = r.headers.get('ETag') || (await json(r)).etag;
      if (akt) h['If-Match'] = akt; else delete h['If-Match'];
      r = await fetch('/api/daten/anspar', { method: 'PUT', headers: h, body: JSON.stringify(inhalt, null, 1) });
    }
    if (r.status === 409) return { konflikt: true };
    if (!r.ok) throw new Error('Pi antwortet mit ' + r.status);
    const j = await json(r); Pi.etag = j.etag || r.headers.get('ETag'); Pi.vorhanden = true;
    return { ok: true, art: 'pi' };
  };
  // Holdings-Excel auf dem Pi: schreibt nur die App per Upload (die geplanten Aufgaben schreiben die Projektdatei)
  Pi.excelLaden = async function () {
    const r = await fetch('/api/excel/anspar', { cache: 'no-store' });
    if (r.status === 404) { Pi.excelEtag = null; return null; }
    if (!r.ok) throw new Error('Pi antwortet mit ' + r.status);
    Pi.excelEtag = r.headers.get('ETag');
    return await r.arrayBuffer();
  };
  // Antwort: { ok } oder { konflikt } (anderes Gerät hat inzwischen hochgeladen) oder Fehler
  Pi.excelSpeichern = async function (puffer, etag) {
    const h = { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
    const e = etag === undefined ? Pi.excelEtag : etag;
    if (e) h['If-Match'] = e;
    const r = await fetch('/api/excel/anspar', { method: 'PUT', headers: h, body: puffer });
    if (r.status === 409) return { konflikt: true };
    if (r.status === 400) throw new Error('keine gültige .xlsx-Datei');
    if (!r.ok) throw new Error('Pi antwortet mit ' + r.status);
    const j = await json(r); Pi.excelEtag = j.etag || r.headers.get('ETag');
    return { ok: true };
  };
  Pi.bestand = async function () {
    const r = await fetch('/api/anspar/bestand', { cache: 'no-store' });
    if (!r.ok) throw new Error('Pi antwortet mit ' + r.status);
    return await r.json();
  };
  // Parqet-Abfrage über den Pi, nur auf Knopfdruck. Antwort: { status, body } (200 ok, 409 läuft, 429 zu oft, 502 Fehler)
  Pi.abruf = async function (voll) {
    const r = await fetch('/api/anspar/abruf' + (voll ? '?voll=1' : ''), { method: 'POST' });
    return { status: r.status, body: await json(r) };
  };
  root.Pi = Pi;
})(typeof window !== 'undefined' ? window : globalThis);
