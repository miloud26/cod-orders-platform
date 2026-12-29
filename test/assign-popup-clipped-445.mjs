import { readFileSync } from 'node:fs';
const css = readFileSync(new URL('../frontend-src/styles.css', import.meta.url), 'utf8');
const app = readFileSync(new URL('../frontend-src/app.js', import.meta.url), 'utf8');
const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
let n = 0; const ok = (c, m) => { if (!c) throw new Error(m); n++; };
ok(server.includes('version: 459'), 'version 445');
ok(css.includes('.assign-list.is-positioned{position:fixed'), 'fixed positioning escapes table clipping');
ok(css.includes('max-width:calc(100vw - 16px)'), 'never wider than viewport');
ok(app.includes('korvexPositionAssignList(a)'), 'positioned on open');
ok(app.includes('window.addEventListener("resize"'), 'repositioned on resize');
ok(app.includes('document.addEventListener("scroll"'), 'repositioned on scroll');

// Execute the real positioning function against fake geometry: trigger at the
// right edge (Miloud's screenshot), left edge, bottom, and a narrow phone.
const fnSrc = app.slice(app.indexOf('function korvexPositionAssignList'),
  app.indexOf('\nfunction Ge('));
function place({ vw, vh, rect, scrollHeight }) {
  const list = { hidden: false, style: {}, scrollHeight, offsetHeight: scrollHeight,
    classList: { add() {} } };
  const btn = { isConnected: true, getBoundingClientRect: () => rect };
  const box = { querySelector: (q) => q === '.assign-name' ? btn : list };
  const window = { innerWidth: vw, innerHeight: vh };
  const document = { documentElement: { clientWidth: vw, clientHeight: vh } };
  new Function('window', 'document', `${fnSrc}; return korvexPositionAssignList;`)(window, document)(box);
  return { left: parseFloat(list.style.left), top: parseFloat(list.style.top),
    width: parseFloat(list.style.width), maxHeight: parseFloat(list.style.maxHeight) };
}
const inside = (p, vw, vh, h) => p.left >= 8 && p.left + p.width <= vw - 8 &&
  p.top >= 8 && p.top + Math.min(h, p.maxHeight) <= vh - 8 + 1;
let p = place({ vw: 1366, vh: 800, rect: { left: 1300, width: 50, top: 200, bottom: 224 }, scrollHeight: 180 });
ok(inside(p, 1366, 800, 180), `right edge fully inside: ${JSON.stringify(p)}`);
p = place({ vw: 1366, vh: 800, rect: { left: 4, width: 50, top: 200, bottom: 224 }, scrollHeight: 180 });
ok(inside(p, 1366, 800, 180), `left edge fully inside: ${JSON.stringify(p)}`);
p = place({ vw: 1366, vh: 800, rect: { left: 640, width: 50, top: 740, bottom: 764 }, scrollHeight: 180 });
ok(inside(p, 1366, 800, 180) && p.top < 740, `bottom flips above: ${JSON.stringify(p)}`);
p = place({ vw: 360, vh: 640, rect: { left: 300, width: 44, top: 300, bottom: 324 }, scrollHeight: 900 });
ok(inside(p, 360, 640, 900), `phone tall list capped inside: ${JSON.stringify(p)}`);
console.log(`assign-popup-clipped-445 ${n}/${n}`);
