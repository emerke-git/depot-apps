// Dateizugriff ohne Browser-Speicher für Daten. In Chrome und Edge merkt sich die App nur den
// Datei-Verweis (Handle) in IndexedDB, nie den Inhalt. Safari kennt das nicht: dort wird die Datei
// jedes Mal ausgewählt und beim Speichern neu heruntergeladen.
(function (root) {
  'use strict';
  const FS = 'showOpenFilePicker' in window && 'showSaveFilePicker' in window;
  const TYPEN = {
    daten: [{ description: 'Finanzplan-Daten', accept: { 'application/json': ['.json'] } }],
    excel: [{ description: 'Finanzen-Excel', accept: { 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx', '.xlsm'] } }]
  };
  const handles = {}, gelesen = {};

  function db() {
    return new Promise((ok, err) => { const r = indexedDB.open('finanzplan-app', 1); r.onupgradeneeded = () => r.result.createObjectStore('handles'); r.onsuccess = () => ok(r.result); r.onerror = () => err(r.error); });
  }
  async function idb(modus, fn) { const d = await db(); return new Promise((ok, err) => { const tx = d.transaction('handles', modus); const r = fn(tx.objectStore('handles')); tx.oncomplete = () => ok(r && r.result); tx.onerror = () => err(tx.error); }); }
  const merke = (art, h) => idb('readwrite', s => h ? s.put(h, art) : s.delete(art)).catch(() => {});
  const gemerkt = art => FS ? idb('readonly', s => s.get(art)).catch(() => null) : Promise.resolve(null);

  async function erlaubnis(h, schreiben) {
    const o = { mode: schreiben ? 'readwrite' : 'read' };
    if ((await h.queryPermission(o)) === 'granted') return true;
    return (await h.requestPermission(o)) === 'granted';
  }
  async function lesen(art, h) {
    const f = await h.getFile(); handles[art] = h; gelesen[art] = f.lastModified;
    return { name: f.name, file: f };
  }

  // Datei wählen (Dialog). input = <input type=file> als Ausweich für Safari.
  async function waehlen(art, input) {
    if (FS) {
      const [h] = await window.showOpenFilePicker({ types: TYPEN[art], multiple: false });
      await merke(art, h); return lesen(art, h);
    }
    return new Promise(ok => { input.onchange = () => { const f = input.files[0]; input.value = ''; if (f) { gelesen[art] = f.lastModified; ok({ name: f.name, file: f }); } }; input.click(); });
  }

  // Gemerkte Dateien wieder öffnen (braucht einen Klick, weil der Browser nachfragt)
  async function wiederOeffnen(art) {
    const h = await gemerkt(art); if (!h) return null;
    if (!(await erlaubnis(h, art === 'daten'))) return null;
    return lesen(art, h);
  }
  async function hatGemerkt() { const a = await gemerkt('daten'), b = await gemerkt('excel'); return { daten: a ? a.name : null, excel: b ? b.name : null }; }

  // Daten-Datei schreiben. Prüft vorher, ob sie inzwischen woanders geändert wurde.
  async function speichern(inhalt, name) {
    const text = JSON.stringify(inhalt, null, 1);
    const h = handles.daten;
    if (FS && h) {
      if (!(await erlaubnis(h, true))) throw new Error('Keine Schreiberlaubnis für die Datei.');
      const f = await h.getFile();
      if (gelesen.daten && f.lastModified > gelesen.daten + 1000) return { konflikt: true };
      const w = await h.createWritable(); await w.write(text); await w.close();
      gelesen.daten = (await h.getFile()).lastModified; return { ok: true, art: 'datei' };
    }
    if (FS) {
      const nh = await window.showSaveFilePicker({ suggestedName: name || 'Finanzplan-Daten.json', types: TYPEN.daten });
      await merke('daten', nh); handles.daten = nh;
      const w = await nh.createWritable(); await w.write(text); await w.close();
      gelesen.daten = (await nh.getFile()).lastModified; return { ok: true, art: 'datei' };
    }
    return ausgeben(new Blob([text], { type: 'application/json' }), name || 'Finanzplan-Daten.json');
  }
  // Ohne Ordnerzugriff: auf iPhone/iPad das Teilen-Menü („In Dateien sichern“), sonst Download.
  // Muss direkt aus einem Klick aufgerufen werden (kein await davor), sonst blockt der Browser das Teilen.
  function ausgeben(blob, name) {
    const datei = new File([blob], name, { type: blob.type });
    const beruehrung = navigator.maxTouchPoints > 0;
    if (beruehrung && navigator.canShare && navigator.canShare({ files: [datei] })) {
      return navigator.share({ files: [datei] }).then(() => ({ ok: true, art: 'geteilt' }));
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    return Promise.resolve({ ok: true, art: 'download' });
  }
  async function ueberschreibenErzwingen(inhalt) { gelesen.daten = null; return speichern(inhalt); }
  async function vergessen() { await merke('daten', null); await merke('excel', null); delete handles.daten; delete handles.excel; }

  root.Datei = { FS, ausgeben, waehlen, wiederOeffnen, hatGemerkt, speichern, ueberschreibenErzwingen, vergessen, verbunden: () => !!handles.daten };
})(self);
