// Kleiner PDF-Schreiber: übersetzt ein fertig gesetztes HTML-Element in eine A4-Seite mit echtem, markierbarem Text.
// Das Layout macht der Browser; hier werden nur Flächen, Linien, einfache SVG-Formen und Textzeilen mit ihren Positionen übernommen.
// Schrift: die in jedem PDF-Programm vorhandene Helvetica (Arial und Helvetica haben gleiche Laufweiten).
(function (root) {
  'use strict';
  const A4 = { b: 595.28, h: 841.89 }, PT = 0.75;   // 1 CSS-Pixel = 0,75 Punkt
  const n = v => (Math.round(v * 100) / 100).toString();
  // Zeichen außerhalb von Latin-1, die Windows-1252 kennt
  const CP1252 = { 0x20AC: 0x80, 0x201A: 0x82, 0x201E: 0x84, 0x2026: 0x85, 0x2030: 0x89, 0x0160: 0x8A, 0x0152: 0x8C, 0x017D: 0x8E, 0x2018: 0x91, 0x2019: 0x92, 0x201C: 0x93, 0x201D: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x2122: 0x99, 0x0161: 0x9A, 0x0153: 0x9C, 0x017E: 0x9E, 0x0178: 0x9F };
  function kodieren(text) {
    let s = '';
    for (const c of text) {
      let p = c.codePointAt(0);
      if (p === 0x202F || p === 0x2009) p = 0x20; if (p === 0x2212) p = 0x2D;
      if (p > 255 || (p > 126 && p < 160)) {
        if (CP1252[p]) p = CP1252[p];
        else { const e = c.normalize('NFKD').charCodeAt(0); p = e < 127 ? e : 0x3F; }
      }
      const z = String.fromCharCode(p); s += z === '(' || z === ')' || z === '\\' ? '\\' + z : p > 126 ? '\\' + p.toString(8).padStart(3, '0') : z;
    }
    return s;
  }
  function farbe(css) {
    const m = /rgba?\(([^)]+)\)/.exec(css || ''); if (!m) return null;
    const t = m[1].split(/[\s,/]+/).filter(Boolean).map(Number); if (t.length > 3 && t[3] === 0) return null;
    return t.slice(0, 3).map(v => n(v / 255)).join(' ');
  }

  // el: Element in einem Dokument mit der Breite des Satzspiegels. o: { rand: [oben, links] in mm, titel }
  function seite(el, o) {
    const doc = el.ownerDocument, win = doc.defaultView, basis = el.getBoundingClientRect(), mm = 72 / 25.4;
    const oben = o.rand[0] * mm, links = o.rand[1] * mm, platz = A4.h - 2 * oben;
    const f = PT * Math.min(1, platz / (basis.height * PT));   // längere Inhalte auf eine Seite verkleinern
    const versatz = (A4.b - 2 * links - basis.width * f) / 2;
    const X = x => links + versatz + (x - basis.left) * f, Y = y => A4.h - oben - (y - basis.top) * f, aus = [];
    const flaeche = (r, fuellung) => aus.push(`${fuellung} rg ${n(X(r.left))} ${n(Y(r.bottom))} ${n(r.width * f)} ${n(r.height * f)} re f`);
    const linie = (x1, y1, x2, y2, dicke, fb) => aus.push(`${fb} RG ${n(dicke * f)} w ${n(X(x1))} ${n(Y(y1))} m ${n(X(x2))} ${n(Y(y2))} l S`);
    function rund(l, t, r, b, rad) {   // Pfad eines Rechtecks mit runden Ecken
      const k = rad * 0.4477, p = (x, y) => n(X(x)) + ' ' + n(Y(y));
      return `${p(l + rad, t)} m ${p(r - rad, t)} l ${p(r - k, t)} ${p(r, t + k)} ${p(r, t + rad)} c ${p(r, b - rad)} l ${p(r, b - k)} ${p(r - k, b)} ${p(r - rad, b)} c ${p(l + rad, b)} l ${p(l + k, b)} ${p(l, b - k)} ${p(l, b - rad)} c ${p(l, t + rad)} l ${p(l, t + k)} ${p(l + k, t)} ${p(l + rad, t)} c h`;
    }
    function kasten(e, s) {
      const r = e.getBoundingClientRect(); if (!r.width || !r.height) return;
      const rad = Math.min(parseFloat(s.borderTopLeftRadius) || 0, r.width / 2, r.height / 2), bg = farbe(s.backgroundColor);
      if (bg) { if (rad) aus.push(`${bg} rg ${rund(r.left, r.top, r.right, r.bottom, rad)} f`); else flaeche(r, bg); }
      const seiten = ['Top', 'Right', 'Bottom', 'Left'].map(x => ({ d: s['border' + x + 'Style'] === 'none' ? 0 : parseFloat(s['border' + x + 'Width']) || 0, c: farbe(s['border' + x + 'Color']) }));
      if (rad && seiten.every(x => x.d)) { const h = seiten[0].d / 2; aus.push(`${seiten[0].c} RG ${n(seiten[0].d * f)} w ${rund(r.left + h, r.top + h, r.right - h, r.bottom - h, rad - h)} S`); return; }
      const [t, re, b, l] = seiten;
      if (t.d && t.c) linie(r.left, r.top + t.d / 2, r.right, r.top + t.d / 2, t.d, t.c);
      if (b.d && b.c) linie(r.left, r.bottom - b.d / 2, r.right, r.bottom - b.d / 2, b.d, b.c);
      if (l.d && l.c) linie(r.left + l.d / 2, r.top, r.left + l.d / 2, r.bottom, l.d, l.c);
      if (re.d && re.c) linie(r.right - re.d / 2, r.top, r.right - re.d / 2, r.bottom, re.d, re.c);
    }
    const mess = doc.createElement('canvas').getContext('2d'), masse = {};
    function schriftMasse(s) {
      const k = s.fontWeight + s.fontFamily; if (masse[k]) return masse[k];
      mess.font = `${s.fontWeight} 100px ${s.fontFamily}`; const m = mess.measureText('Hg');
      return (masse[k] = { auf: m.fontBoundingBoxAscent || 90, ab: m.fontBoundingBoxDescent || 21 });
    }
    // Dreiecke des Trends gibt es in Helvetica nicht: als Form in der Größe des Zeichens
    const DREIECK = { '▲': [[0, 1], [1, 1], [.5, 0]], '▼': [[0, 0], [1, 0], [.5, 1]], '▶': [[0, 0], [1, .5], [0, 1]] };
    function text(knoten, s) {
      const fb = farbe(s.color), gr = parseFloat(s.fontSize), fett = +s.fontWeight >= 600, ls = parseFloat(s.letterSpacing) || 0, m = schriftMasse(s);
      const ber = doc.createRange(), t = knoten.data; let lauf = null;
      const schreiben = () => {
        if (lauf && lauf.t.trim()) {
          const grund = lauf.r.top + lauf.r.height * m.auf / (m.auf + m.ab);
          aus.push(`BT ${fb} rg /${fett ? 'F2' : 'F1'} ${n(gr * f)} Tf ${n(ls * f)} Tc ${n(X(lauf.r.left))} ${n(Y(grund))} Td (${kodieren(lauf.t.replace(/\s+$/, ''))}) Tj ET`);
        }
        lauf = null;
      };
      for (let i = 0; i < t.length; i++) {
        ber.setStart(knoten, i); ber.setEnd(knoten, i + 1);
        const rs = ber.getClientRects(), r = rs[rs.length - 1]; if (!r || (!r.width && !lauf)) continue;
        const z = t[i];
        if (DREIECK[z]) {
          schreiben(); const a = gr * .72, y0 = r.top + r.height * m.auf / (m.auf + m.ab) - a, x0 = r.left + (r.width - a) / 2;
          aus.push(`${fb} rg ${DREIECK[z].map((p, j) => `${n(X(x0 + p[0] * a))} ${n(Y(y0 + p[1] * a))} ${j ? 'l' : 'm'}`).join(' ')} h f`); continue;
        }
        if (lauf && Math.abs(r.top - lauf.r.top) > 2) {   // neue Zeile; mitten im Wort mit Trennstrich wie im Browser
          if (/\p{L}/u.test(t[i - 1]) && /\p{L}/u.test(z)) lauf.t += '-';
          schreiben();
        }
        if (/\s/.test(z) && !r.width) continue;
        if (!lauf) { if (/\s/.test(z)) continue; lauf = { t: '', r }; }
        lauf.t += /\s/.test(z) ? ' ' : z;
      }
      schreiben();
    }
    (function lauf(e) {
      const s = win.getComputedStyle(e); if (s.display === 'none' || s.visibility === 'hidden' || e.tagName === 'STYLE') return;
      if (e.namespaceURI === 'http://www.w3.org/2000/svg') {
        const r = e.getBoundingClientRect();
        if (e.tagName === 'rect' && r.width && r.height) { const c = farbe(s.fill); if (c) flaeche(r, c); }
        else if (e.tagName === 'line') { const y = (r.top + r.bottom) / 2; linie(r.left, y, r.right, y, parseFloat(s.strokeWidth) || 1, farbe(s.stroke)); }
        [...e.children].forEach(lauf); return;
      }
      kasten(e, s);
      e.childNodes.forEach(k => { if (k.nodeType === 1) lauf(k); else if (k.nodeType === 3 && k.data.trim()) text(k, s); });
    })(el);
    return dokument(aus.join('\n'), o.titel || '');
  }

  function dokument(inhalt, titel) {
    const schrift = name => `<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding >>`;
    const obj = ['<< /Type /Catalog /Pages 2 0 R /Lang (de-DE) >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4.b} ${A4.h}] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 4 0 R >>`,
      `<< /Length ${inhalt.length} >>\nstream\n${inhalt}\nendstream`, schrift('Helvetica'), schrift('Helvetica-Bold'), `<< /Title (${kodieren(titel)}) >>`];
    let s = '%PDF-1.4\n'; const ab = obj.map((x, i) => { const p = s.length; s += `${i + 1} 0 obj\n${x}\nendobj\n`; return p; });
    const xref = s.length;
    s += `xref\n0 ${obj.length + 1}\n0000000000 65535 f \n${ab.map(p => String(p).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${obj.length + 1} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return new Blob([s], { type: 'application/pdf' });   // nur ASCII, daher stimmen die Byte-Positionen
  }

  root.Pdf = { seite, kodieren };
})(self);
