// Paste-in test aid: replaces Bhulekh's khata, plot and RoR replies with made-up ones, so tests never read a real record.
// Village lists and the plot map stay real.
window.calls = []; window.failK = new Set(['7']); window.delay = 40; window.down = false;
const real = window.fetch.bind(window);
const people = ['ରାମ ବେହେରା\nପି: ହରି ବେହେରା ଜା: ତେଲି ବା: ନିଜ ଗାଁ', 'ରମା ବେହେରା\nସ୍ୱା: ଗୋପାଳ ବେହେରା', 'ସୀତା ମହାନ୍ତି\nସ୍ୱା: ମଧୁ ମହାନ୍ତି', '<img src=x onerror=window.hacked=1> ଦାସ\nପି: କ ଦାସ'];
const span = (id, x) => `<span id="${id}">${x}</span>`;
window.fetch = async (u, o) => {
  u = String(u); window.calls.push(u.replace(/^https:\/\/[^/]+/, '').slice(0, 130)); const p = new URL(u).searchParams;
  const wait = () => new Promise((r, j) => { const x = setTimeout(r, window.delay); o?.signal?.addEventListener('abort', () => { clearTimeout(x); j(o.signal.reason); }); });
  const xml = x => new Response(`<DataSet><NewDataSet>${x}</NewDataSet></DataSet>`);
  if (/KhatiyanUnicode|PlotsUnicode|ViewRoR/.test(u)) { await wait(); if (window.down) throw new TypeError('Failed to fetch'); }
  if (u.includes('KhatiyanUnicode')) return xml(Array.from({ length: 30 }, (_, i) => `<Table><okhata_no>${i + 1}</okhata_no></Table>`).join(''));
  if (u.includes('PlotsUnicode')) { const k = +p.get('khata_no'); return xml([k * 2, k * 2 + 1, ...(k < 3 ? [99] : [])].map(n => `<Table><oplot_no>${n}</oplot_no></Table>`).join('')); }
  if (u.includes('ViewRoR')) {
    const k = +p.get('KhataNo'); if (window.failK.has(String(k))) throw new TypeError('Failed to fetch');
    if (p.get('type') === 'front') return new Response(`<table id="gvfront"><tr><td>${span('g_lblName', people[(k - 1) % 4].replace(/</g, '&lt;').replace('\n', '<br>'))}${span('g_lblThana', 'ଚମ୍ପୁଆ')}${span('g_lblKhatiyanslNo', k)}</td></tr></table>`);
    return new Response(`<table id="gvRorBack"><tr><td>ଖତିୟାନର କ୍ରମିକ ନଂ : ${k} </td></tr>${[k * 2, k * 2 + 1].map(x => `<tr><td>${span(`r${x}_lblPlotNo`, x)}${span(`r${x}_lbllType`, 'ଶାରଦ')}${span(`r${x}_lblAcre`, 0)}${span(`r${x}_lblDecimil`, 4200)}</td></tr>`).join('')}</table>`);
  }
  return real(u, o);
};
window.W = ms => new Promise(r => setTimeout(r, ms));
window.until = async (f, ms = 25000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) return 'TIMEOUT'; await W(50); } return 'ok'; };
window.S = (id, v) => { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); };
window.type = (id, v) => { const e = document.getElementById(id); e.focus(); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); };
window.T = id => document.getElementById(id).innerText.replace(/\s+/g, ' ').trim();
window.go = () => document.getElementById('form').requestSubmit();
window.press = (box, text) => [...document.getElementById(box).querySelectorAll('button')].find(b => b.textContent === text)?.click();
