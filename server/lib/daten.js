// Ablage der App-Daten als normale JSON-Dateien. Keine Datenbank, keine Versionen.
// Jede Datei hat einen ETag (SHA-256 des Inhalts); Schreiben nur mit passendem If-Match,
// damit der Konfliktdialog der Apps greift, wenn ein anderes Gerät inzwischen gespeichert hat.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function etag(inhalt) { return '"' + crypto.createHash('sha256').update(inhalt).digest('hex').slice(0, 32) + '"'; }

function ablage(ordner) {
  fs.mkdirSync(ordner, { recursive: true, mode: 0o700 });
  // Dateiname aus festem Namen und Endung (.json oder .xlsx), nie aus Eingaben zusammengesetzt
  const pfad = (name, endung) => {
    if (!/^[a-z0-9-]+$/.test(name)) throw new Error('Ungültiger Name: ' + name);
    endung = endung || '.json';
    if (!['.json', '.xlsx'].includes(endung)) throw new Error('Ungültige Endung: ' + endung);
    return path.join(ordner, name + endung);
  };
  function lesen(name, endung) {
    try { const inhalt = fs.readFileSync(pfad(name, endung)); return { inhalt, etag: etag(inhalt) }; }
    catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  }
  function lesenJson(name) { const d = lesen(name); return d ? JSON.parse(d.inhalt) : null; }
  // Atomar schreiben: erst in eine Hilfsdatei, dann umbenennen (kein halber Stand bei Stromausfall)
  function schreiben(name, inhalt, endung) {
    const ziel = pfad(name, endung), tmp = ziel + '.tmp';
    const fd = fs.openSync(tmp, 'w', 0o600);
    try { fs.writeSync(fd, inhalt); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(tmp, ziel);
    return etag(Buffer.from(inhalt));
  }
  function schreibenJson(name, obj) { return schreiben(name, JSON.stringify(obj, null, 1)); }
  // Mit Prüfung: ifMatch = ETag, den die App zuletzt gelesen hat; '*' oder fehlend nur, wenn es die Datei noch nicht gibt
  function speichernGeprueft(name, inhalt, ifMatch, endung) {
    const alt = lesen(name, endung);
    if (alt && ifMatch !== alt.etag) return { konflikt: true, etag: alt.etag };
    if (!alt && ifMatch && ifMatch !== '*') return { konflikt: true, etag: null };
    return { konflikt: false, etag: schreiben(name, inhalt, endung) };
  }
  function loeschen(name) { try { fs.unlinkSync(pfad(name)); } catch (e) { if (e.code !== 'ENOENT') throw e; } }
  return { lesen, lesenJson, schreiben, schreibenJson, speichernGeprueft, loeschen, ordner };
}

module.exports = { ablage, etag };
