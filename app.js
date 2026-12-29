const $ = id => document.getElementById(id);
const COL = { cat: '#3987e5', none: '#d95926', third: '#199e70', eq: '#a5adb5' };
const fmt = (v, d = 0) => v === null || !isFinite(v) ? '—' : v.toLocaleString('id-ID', { maximumFractionDigits: d, minimumFractionDigits: d });
const pct = v => v > 0 && v < 1e-4 ? (v * 100).toExponential(1).replace('.', ',') + '%' : fmt(v * 100, v < .01 ? 3 : 1) + '%';

const CONTROLS = {
  reactor: [
    ['T', 'Suhu sintesis', 300, 600, 5, 425, '°C'],
    ['P', 'Tekanan sintesis', 1, 200, 1, 50, 'bar'],
    ['ratio', 'Rasio H₂/N₂', 1, 3, .1, 2.5, ''],
    ['ghsv', 'Space velocity (GHSV)', 2000, 60000, 1000, 10000, 'h⁻¹'],
    ['Tr', 'Suhu reforming', 550, 850, 5, 750, '°C'],
    ['Pr', 'Tekanan reforming', 1, 40, 1, 10, 'bar'],
    ['sc', 'Rasio H₂O/CH₄', 1, 5, .1, 2.5, ''],
    ['co2', 'Rasio CO₂/CH₄ umpan', 0, 1, .05, .3, ''],
    ['rec', 'H₂ dipompa lewat membran', 0, 98, 1, 90, '%']
  ],
  eco: [
    ['area', 'Luas membran', 2000, 80000, 500, 8000, 'm²'],
    ['i', 'Rapat arus', .2, 4, .1, 4, 'A/cm²'],
    ['asr', 'Tahanan spesifik (ASR)', .03, .6, .01, .05, 'Ω·cm²'],
    ['fe', 'Efisiensi Faraday', 50, 100, 1, 100, '%'],
    ['cf', 'Faktor kapasitas', 60, 100, 1, 100, '%'],
    ['capex', 'CAPEX', 500, 2000, 1, 847, 'juta USD'],
    ['price', 'Harga jual NH₃', 250, 900, 10, 550, 'USD/t'],
    ['gasPrice', 'Harga gas', 2, 12, .01, 5.69, 'USD/GJ'],
    ['powerPrice', 'Harga listrik', 20, 200, 1, 80, 'USD/MWh'],
    ['disc', 'Suku diskonto', 5, 18, .5, 10, '%'],
    ['capture', 'CO₂ tertangkap', 0, 99, 1, 79, '%'],
    ['gridEF', 'Emisi listrik', 0, 1, .05, 0, 'tCO₂/MWh']
  ]
};
const PERCENT = ['rec', 'fe', 'cf', 'disc', 'capture'];
const inputs = {};
for (const [group, list] of Object.entries(CONTROLS)) {
  for (const [id, label, min, max, step, val, unit] of list) {
    const l = document.createElement('label');
    l.innerHTML = `<span>${label}<output></output></span><input type="range" min="${min}" max="${max}" step="${step}" value="${val}">`;
    $('ctl-' + group + (['Tr', 'Pr', 'sc', 'co2', 'rec'].includes(id) ? '2' : '')).appendChild(l);
    const input = l.querySelector('input'), out = l.querySelector('output');
    inputs[id] = { input, out, unit, def: val, step };
    input.oninput = schedule;
  }
}
function params() {
  const p = { cat: $('cat').value, fixedOpex: 59.9, life: 25, tax: .22 };
  for (const [id, c] of Object.entries(inputs)) {
    const v = +c.input.value;
    c.out.textContent = fmt(v, (String(c.step).split('.')[1] || '').length) + ' ' + c.unit;
    p[id] = PERCENT.includes(id) ? v / 100 : v;
  }
  return p;
}
function setValues(o) { for (const k in o) inputs[k].input.value = o[k]; update(); }
$('reset').onclick = () => { for (const k in inputs) inputs[k].input.value = inputs[k].def; $('cat').value = 'ruper'; update(); };
$('lit').onclick = () => setValues({ asr: .3, fe: 90, cf: 90, gridEF: 0 });
$('abs').onclick = () => setValues({ asr: .05, fe: 100, cf: 100, i: 4, area: 8000 });
$('cat').onchange = update;

// ---------- grafik garis ----------
function chart(id, { xs, series, xlabel, ylabel }) {
  const cv = $(id);
  cv._d = { xs, series, xlabel, ylabel };
  draw(cv);
  cv.onpointermove = e => draw(cv, e.offsetX);
  cv.onpointerleave = () => draw(cv);
}
function draw(cv, hx) {
  const { xs, series, xlabel, ylabel } = cv._d;
  const w = cv.clientWidth, h = cv.clientHeight, r = devicePixelRatio;
  if (!w) return;
  cv.width = w * r; cv.height = h * r;
  const g = cv.getContext('2d'); g.scale(r, r);
  const m = { l: 46, r: 12, t: 22, b: 36 };
  const ymax = cv.id === 'chR' ? 100 : Math.max(1e-9, ...series.flatMap(s => s.y)) * 1.08;
  const X = v => m.l + (v - xs[0]) / (xs[xs.length - 1] - xs[0]) * (w - m.l - m.r);
  const Y = v => h - m.b - v / ymax * (h - m.t - m.b);
  g.font = '11px system-ui'; g.fillStyle = '#93a4b3'; g.strokeStyle = '#223444'; g.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const v = ymax * i / 4;
    g.beginPath(); g.moveTo(m.l, Y(v)); g.lineTo(w - m.r, Y(v)); g.stroke();
    g.textAlign = 'right'; g.fillText(v.toFixed(ymax < 5 ? 2 : ymax < 30 ? 1 : 0), m.l - 6, Y(v) + 4);
    const x = xs[0] + (xs[xs.length - 1] - xs[0]) * i / 4;
    g.textAlign = 'center'; g.fillText(+x.toFixed(2), X(x), h - m.b + 15);
  }
  g.fillText(xlabel, (m.l + w) / 2, h - 5); g.textAlign = 'left'; g.fillText(ylabel, 4, 12);
  g.lineWidth = 2;
  series.forEach(s => {
    g.strokeStyle = s.color; g.setLineDash(s.dash ? [6, 4] : []);
    g.beginPath(); s.y.forEach((v, i) => i ? g.lineTo(X(xs[i]), Y(v)) : g.moveTo(X(xs[i]), Y(v))); g.stroke();
  });
  g.setLineDash([]);
  let tip = cv.parentNode.querySelector('.tip');
  if (!tip) { tip = document.createElement('div'); tip.className = 'tip'; cv.parentNode.appendChild(tip); }
  tip.hidden = hx === undefined || hx < m.l;
  if (!tip.hidden) {
    let i = 0; xs.forEach((x, k) => { if (Math.abs(X(x) - hx) < Math.abs(X(xs[i]) - hx)) i = k; });
    g.strokeStyle = '#5b7185'; g.lineWidth = 1; g.beginPath(); g.moveTo(X(xs[i]), m.t); g.lineTo(X(xs[i]), h - m.b); g.stroke();
    series.forEach(s => { g.fillStyle = s.color; g.beginPath(); g.arc(X(xs[i]), Y(s.y[i]), 4, 0, 7); g.fill(); });
    tip.innerHTML = `<b>${+xs[i].toFixed(2)}</b>` + series.map(s => `<div><i style="background:${s.color}"></i>${s.name}: ${s.y[i].toFixed(2)}</div>`).join('');
    tip.style.left = Math.max(0, Math.min(w - 190, X(xs[i]) + 10)) + 'px';
  }
}

// ---------- animasi reaktor (ilustrasi molekul) ----------
function makeBed(id, catalytic) {
  const cv = $(id), parts = [];
  for (let i = 0; i < 90; i++) parts.push({ x: Math.random(), y: Math.random(), k: i % 4 ? 'h' : 'n', r: Math.random() });
  return function (t, dt, profile, maxConv) {
    const w = cv.clientWidth, h = cv.clientHeight, dpr = devicePixelRatio;
    if (!w) return;
    if (cv.width !== Math.round(w * dpr)) { cv.width = w * dpr; cv.height = h * dpr; }
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    const mem = h * .34;
    // ruang reforming
    g.fillStyle = '#2a2014'; g.fillRect(0, 0, w, mem - 7);
    g.fillStyle = '#c8a46a'; g.font = '11px system-ui'; g.fillText('Sisi reforming: CH₄ + H₂O + CO₂', 8, 14); g.textAlign = 'right'; g.fillText('CO₂ pekat →', w - 8, 14); g.textAlign = 'left';
    for (let i = 0; i < 22; i++) { g.fillStyle = i % 2 ? '#b07cff' : '#8c8c8c'; g.beginPath(); g.arc((i * 47 + t * 30) % w, 24 + (i * 13) % (mem - 40), 3.5, 0, 7); g.fill(); }
    // membran + proton
    g.fillStyle = '#7d6b9e'; g.fillRect(0, mem - 7, w, 14);
    g.fillStyle = '#fff'; g.fillText('membran BZCYYb  (H⁺)', 8, mem + 4);
    g.fillStyle = '#ffe066';
    for (let i = 0; i < 16; i++) g.fillRect((i + .5) * w / 16, mem - 12 + ((t * 28 + i * 7) % 24), 3, 3);
    // unggun
    g.fillStyle = '#0c1c29'; g.fillRect(0, mem + 7, w, h - mem - 7);
    for (let c = 0; c < 14; c++) for (let row = 0; row < 3; row++) {
      const x = (c + .5 + (row % 2) * .4) * w / 14.5, y = mem + 28 + row * (h - mem - 40) / 3;
      g.fillStyle = catalytic ? '#4b6273' : '#1a2b38'; g.beginPath(); g.arc(x, y, catalytic ? 9 : 4, 0, 7); g.fill();
      if (catalytic) { g.fillStyle = '#ffb84d'; g.fillRect(x - 4, y - 6, 3, 3); g.fillRect(x + 3, y + 1, 3, 3); }
    }
    for (const p of parts) {
      p.x += dt * (.08 + p.r * .04);
      if (p.x > 1) { p.x -= 1; p.r = Math.random(); p.y = Math.random(); }
      const idx = Math.min(profile.length - 1, Math.floor(p.x * profile.length));
      const made = p.r < profile[idx].conv; // peluang tampil sebagai NH3 = konversi lokal
      const x = p.x * w, y = mem + 16 + p.y * (h - mem - 24) + Math.sin(t * 5 + p.r * 20) * 2;
      const dot = (dx, dy, r, c) => { g.fillStyle = c; g.beginPath(); g.arc(x + dx, y + dy, r, 0, 7); g.fill(); };
      if (made) { dot(0, 0, 4.5, '#35d07f'); dot(-4, 3, 2.3, '#fff'); dot(4, 3, 2.3, '#fff'); dot(0, -5, 2.3, '#fff'); }
      else if (p.k === 'n') { dot(-3, 0, 4, '#4f8cff'); dot(3, 0, 4, '#4f8cff'); }
      else { dot(-2, 0, 2.4, '#e8eef2'); dot(2, 0, 2.4, '#e8eef2'); }
    }
  };
}
const beds = [makeBed('bedNone', false), makeBed('bedCat', true)];
let live = null, last = 0;
function anim(now) {
  requestAnimationFrame(anim);
  const dt = Math.min(.05, (now - last) / 1000 || 0); last = now;
  if (live) { beds[0](now / 1000, dt, live.none.profile); beds[1](now / 1000, dt, live.cat.profile); }
}
requestAnimationFrame(anim);

// ---------- pembaruan ----------
let pending = 0;
function schedule() { params(); clearTimeout(pending); pending = setTimeout(update, 60); }
function rows(el, list) { $(el).innerHTML = list.map(r => '<tr>' + r.map((c, i) => `<${i ? 'td' : 'th'}>${c}</${i ? 'td' : 'th'}>`).join('') + '</tr>').join(''); }

function update() {
  const p = params();
  const cat = synthesis(p.cat, p.T, p.P, p.ratio, p.ghsv);
  const none = synthesis('none', p.T, p.P, p.ratio, p.ghsv);
  live = { cat, none };
  const name = CATALYSTS[p.cat].name;
  document.querySelectorAll('.catname').forEach(e => e.textContent = name);
  const A = plant(p), B = plant({ ...p, cat: 'none' });
  window.simState = { yieldFrac: A.overall };

  $('yNone').textContent = pct(none.y); $('yCat').textContent = pct(cat.y); $('yEq').textContent = pct(cat.yEq);

  const Ts = Array.from({ length: 61 }, (_, i) => 300 + i * 5);
  const byT = key => Ts.map(t => synthesis(key, t, p.P, p.ratio, p.ghsv, 60));
  const c = byT(p.cat), n = byT('none');
  chart('chT', { xs: Ts, xlabel: 'Suhu sintesis (°C)', ylabel: 'NH₃ keluar (% mol)', series: [
    { name: 'Kesetimbangan', color: COL.eq, dash: true, y: c.map(s => s.yEq * 100) },
    { name, color: COL.cat, y: c.map(s => s.y * 100) },
    { name: 'Tanpa katalis', color: COL.none, y: n.map(s => s.y * 100) }] });
  chart('chL', { xs: cat.profile.map((_, i) => i / (cat.profile.length - 1)), xlabel: 'Posisi di unggun (0 = masuk, 1 = keluar)', ylabel: 'Konversi per lintasan (%)', series: [
    { name, color: COL.cat, y: cat.profile.map(s => s.conv * 100) },
    { name: 'Tanpa katalis', color: COL.none, y: none.profile.map(s => s.conv * 100) }] });
  const Tr = Array.from({ length: 31 }, (_, i) => 550 + i * 10);
  const ref = (rec, k) => Tr.map(t => reforming(t, p.Pr, p.sc, p.co2, rec, k).conv * 100);
  chart('chR', { xs: Tr, xlabel: 'Suhu reforming (°C)', ylabel: 'Konversi CH₄ (%)', series: [
    { name: 'Katalis + membran', color: COL.cat, y: ref(p.rec, true) },
    { name: 'Katalis, tanpa membran', color: COL.third, y: ref(0, true) },
    { name: 'Tanpa katalis', color: COL.none, y: ref(p.rec, false) }] });

  const r1 = reforming(p.Tr, p.Pr, p.sc, p.co2, p.rec, true), r0 = reforming(p.Tr, p.Pr, p.sc, p.co2, p.rec, false), rm = reforming(p.Tr, p.Pr, p.sc, p.co2, 0, true);
  rows('tblReact', [
    ['Parameter', 'Tanpa katalis', name],
    ['NH₃ keluar reaktor (% mol)', pct(none.y), pct(cat.y)],
    ['Konversi per lintasan', pct(none.conv), pct(cat.conv)],
    ['Pendekatan ke kesetimbangan', pct(none.y / cat.yEq), pct(cat.y / cat.yEq)],
    ['Energi aktivasi semu (kJ/mol)', CATALYSTS.none.Ea, CATALYSTS[p.cat].Ea],
    ['Produksi NH₃ (kt/thn)', fmt(B.nh3, 1), fmt(A.nh3, 1)],
    ['Konversi CH₄ di reformer', pct(r0.conv), pct(r1.conv)]
  ]);
  $('memNote').textContent = `Efek membran pada ${p.Tr} °C: konversi CH₄ ${pct(rm.conv)} → ${pct(r1.conv)} (dengan katalis Ni).`;

  const kpi = [['Produksi NH₃', fmt(A.nh3) + ' kt/thn'], ['LCOA', fmt(A.lcoa) + ' USD/t'], ['NPV', fmt(A.npv) + ' juta USD'], ['IRR', A.irr === null ? '—' : fmt(A.irr * 100, 1) + '%'], ['Payback', A.payback && A.payback < 100 ? fmt(A.payback, 1) + ' thn' : '—'], ['Listrik', fmt(A.elec, 2) + ' MWh/t']];
  $('kpis').innerHTML = kpi.map(([a, b]) => `<div class="kpi"><small>${a}</small><b>${b}</b></div>`).join('');
  rows('tblEco', [
    ['Indikator', 'Tanpa katalis', name],
    ['Produksi (kt/thn)', fmt(B.nh3, 1), fmt(A.nh3, 1)],
    ['Pendapatan (juta USD/thn)', fmt(B.revenue), fmt(A.revenue)],
    ['OPEX (juta USD/thn)', fmt(B.opex), fmt(A.opex)],
    ['LCOA (USD/t)', fmt(B.lcoa), fmt(A.lcoa)],
    ['NPV (juta USD)', fmt(B.npv), fmt(A.npv)],
    ['Gas (GJ/t NH₃)', fmt(B.gasPerT, 1), fmt(A.gasPerT, 1)],
    ['Tegangan sel (V)', fmt(B.V, 2), fmt(A.V, 2)],
    ['CO₂ tertangkap (Mt/thn)', fmt(B.captured / 1000, 2), fmt(A.captured / 1000, 2)],
    ['Intensitas emisi (tCO₂/t NH₃)', fmt(B.intensity, 2), fmt(A.intensity, 2)],
    ['Emisi dihindari (Mt/thn)', '—', fmt(A.avoided / 1000, 2)],
    ['Penurunan vs abu-abu (1,55 t/t)', '—', fmt(A.reduction * 100) + '%']
  ]);

  const prices = Array.from({ length: 27 }, (_, i) => 250 + i * 25);
  chart('chP', { xs: prices, xlabel: 'Harga jual NH₃ (USD/t)', ylabel: 'NPV (juta USD, dipotong di 0)', series: [
    { name: 'ASR ' + p.asr + ' Ω·cm²', color: COL.cat, y: prices.map(v => Math.max(0, plant({ ...p, price: v }).npv)) },
    { name: 'ASR 0,3 Ω·cm²', color: COL.third, y: prices.map(v => Math.max(0, plant({ ...p, price: v, asr: .3 }).npv)) }] });
}

// Cek konsistensi abstrak (dihitung sekali pada kondisi dasar)
(function check() {
  const b = plant({ ...params(), cat: 'ruper' });
  const lit = plant({ ...params(), cat: 'ruper', asr: .3 });
  rows('tblCheck', [
    ['Besaran', 'Abstrak', 'Model ini', 'Catatan'],
    ['Produksi (kt/thn)', '594', fmt(b.nh3), 'Cocok, tetapi hanya jika efisiensi Faraday 100% dan beroperasi 8.760 jam/tahun.'],
    ['Listrik (MWh/t)', '1,18', fmt(b.elec, 2), `Berarti tegangan ±0,25 V pada 4 A/cm² (ASR ≈ 0,05 Ω·cm²). Dengan ASR 0,3 menjadi ${fmt(lit.elec, 2)} MWh/t.`],
    ['CO₂ tertangkap (Mt/thn)', '0,57', fmt(b.captured / 1000, 2), 'Cocok pada penangkapan 79%.'],
    ['LCOA (USD/t)', '504', fmt(b.lcoa), 'Selisih bergantung asumsi diskonto dan umur proyek; cantumkan di paper.'],
    ['NPV (juta USD)', '175', fmt(b.npv), 'Asumsi: diskonto 10%, 25 tahun, pajak 22%.'],
    ['IRR', '13%', fmt(b.irr * 100, 1) + '%', 'Cocok setelah pembulatan.'],
    ['Payback (thn)', '7', fmt(b.payback, 1), 'Tanpa masa konstruksi.'],
    ['Penurunan emisi', '92%', fmt(b.reduction * 100) + '%', 'Terhadap 1,55 t/t. Angka 92% perlu penangkapan lebih tinggi atau basis yang dijelaskan.'],
    ['CO₂ dihindari (Mt/thn)', '0,76', fmt(b.avoided / 1000, 2), 'Basis abu-abu 1,55 t CO₂/t NH₃, listrik nol karbon.']
  ]);
})();

document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => {
  document.querySelectorAll('[data-tab]').forEach(x => x.classList.toggle('on', x === b));
  document.querySelectorAll('main > section').forEach(s => s.hidden = s.id !== b.dataset.tab);
  update();
});
addEventListener('resize', schedule);
update();
