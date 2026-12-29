// Model proses E-PCCMR. Parameter kinetika bersifat ILUSTRATIF (belum dikalibrasi data lab).
const R = 8.314, F = 96485;

// Kp sintesis NH3 (1/2 N2 + 3/2 H2 = NH3), 1/atm — korelasi Gillespie & Beattie
function kpNH3(T) {
  return Math.pow(10, 2250.322 / T - 0.85430 - 1.51049 * Math.log10(T) - 2.58987e-4 * T + 1.48961e-7 * T * T);
}

// k673: konstanta laju pada 400 °C (basis waktu kontak pada GHSV 10.000 /h); Ea kJ/mol; kH: inhibisi H2
const CATALYSTS = {
  none:  { name: 'Tanpa katalis',        k673: 1e-12,  Ea: 335, kH: 0 },
  fe:    { name: 'Fe (Haber–Bosch)',     k673: 0.0012, Ea: 150, kH: 0 },
  ru:    { name: 'Ru/MgO',               k673: 0.0060, Ea: 100, kH: 0.08 },
  ruper: { name: 'Ru–Perovskit (E-PCCMR)', k673: 0.0120, Ea: 72, kH: 0.005 }
};

// Reaktor unggun tetap (plug flow), isotermal. Mengembalikan profil sepanjang unggun.
function synthesis(catKey, TC, P, ratio, ghsv, steps = 300) {
  const c = CATALYSTS[catKey], T = TC + 273.15;
  const k = c.k673 * Math.exp(-c.Ea * 1000 / R * (1 / T - 1 / 673.15));
  const Kp = kpNH3(T), Patm = P / 1.01325;
  const yN = 1 / (1 + ratio), yH = ratio / (1 + ratio);
  const xiMax = Math.min(yN, yH / 3) * 0.999999;
  const beta = xi => {
    const n = 1 - 2 * xi;
    const pN = (yN - xi) / n * Patm, pH = (yH - 3 * xi) / n * Patm, pA = 2 * xi / n * Patm;
    return pA / (Kp * Math.sqrt(pN) * Math.pow(pH, 1.5));
  };
  // kesetimbangan
  let lo = 0, hi = xiMax;
  for (let i = 0; i < 70; i++) { const m = (lo + hi) / 2; beta(m) > 1 ? hi = m : lo = m; }
  const xiEq = lo;
  const rate = xi => {
    const n = 1 - 2 * xi;
    const pN = (yN - xi) / n * P, pH = (yH - 3 * xi) / n * P;
    return k * pN / (1 + c.kH * pH) * (1 - beta(xi));
  };
  const tau = 10000 / ghsv, h = tau / steps;
  const out = xi => ({ y: 2 * xi / (1 - 2 * xi), conv: xi / Math.min(yN, yH / 3) });
  let xi = 0; const profile = [out(0)];
  for (let i = 0; i < steps; i++) {
    // langkah implisit (bisection) supaya stabil saat laju sangat cepat
    let a = xi, b = xiEq;
    for (let j = 0; j < 45; j++) { const m = (a + b) / 2; (m - xi - h * rate(m)) > 0 ? b = m : a = m; }
    xi = a; profile.push(out(xi));
  }
  return { ...out(xi), yEq: out(xiEq).y, convEq: out(xiEq).conv, profile, k };
}

// Sisi reformer: SMR + WGS, umpan CH4/CO2/H2O, fraksi H2 rec dipompa keluar lewat membran
function reforming(TC, P, sc, co2, rec, catalyst) {
  const T = TC + 273.15;
  const lnK1 = 30.114 - 26830 / T;   // CH4 + H2O = CO + 3H2 (atm²)
  const lnK2 = -4.036 + 4400 / T;    // CO + H2O = CO2 + H2
  const Patm = P / 1.01325, E = 1e-12;
  const solveB = a => {
    let lo = Math.max(-co2, -3 * a) + E, hi = Math.min(a, sc - a) - E;
    for (let i = 0; i < 60; i++) {
      const b = (lo + hi) / 2, H = (3 * a + b) * (1 - rec);
      const f = Math.log((co2 + b) * H / ((a - b) * (sc - a - b))) - lnK2;
      f > 0 ? hi = b : lo = b;
    }
    return lo;
  };
  let lo = E, hi = Math.min(1, sc) - 1e-9;
  for (let i = 0; i < 60; i++) {
    const a = (lo + hi) / 2, b = solveB(a), H = (3 * a + b) * (1 - rec);
    const n = (1 - a) + (sc - a - b) + (a - b) + (co2 + b) + H;
    const f = Math.log((a - b) * H ** 3 * Patm ** 2 / ((1 - a) * (sc - a - b) * n * n)) - lnK1;
    f > 0 ? hi = a : lo = a;
  }
  const a = lo, b = solveB(a);
  // pendekatan ke kesetimbangan: Ni (anoda sermet) vs gas fasa tanpa katalis
  const Da = catalyst
    ? 6 * Math.exp(-90000 / R * (1 / T - 1 / 973.15))
    : 2e-5 * Math.exp(-370000 / R * (1 / T - 1 / 973.15));
  const eta = 1 - Math.exp(-Da);
  return { conv: a * eta, h2: (3 * a + b) * eta, co2Out: co2 + b * eta, convEq: a };
}

// Neraca pabrik + keekonomian
function plant(p) {
  const s = synthesis(p.cat, p.T, p.P, p.ratio, p.ghsv, 120);
  const x = s.conv;
  const overall = x / (x + (1 - x) * 0.002);                // loop daur ulang, purge 0,2% (umpan H2/N2 murni)
  const current = p.area * 1e4 * p.i * p.cf;                // A (rata-rata)
  const molH2 = current * p.fe / (2 * F);                   // mol/s
  const nh3 = molH2 * (2 / 3) * 17.031 * 31536000 / 1e9 * overall; // kt/thn
  const V = 0.05 + p.i * p.asr;
  const powerMWyr = current * V / 1e6 * 8760;               // MWh/thn
  const elec = nh3 > 1 ? powerMWyr / (nh3 * 1000) : Infinity; // MWh/t
  // gas mengikuti H2 yang dibuat (bukan NH3 yang keluar)
  const gasGJ = 21.6 * 594000 * (molH2 / 1656.6);           // GJ/thn
  const gasCost = gasGJ * p.gasPrice / 1e6;
  const powerCost = powerMWyr * p.powerPrice / 1e6;
  const opex = p.fixedOpex + gasCost + powerCost;           // juta USD/thn
  const revenue = nh3 * p.price / 1000;
  const dep = p.capex / p.life;
  const ebit = revenue - opex - dep;
  const cashflow = revenue - opex - Math.max(0, ebit) * p.tax;
  const npvAt = r => -p.capex + cashflow * (1 - Math.pow(1 + r, -p.life)) / r;
  let irr = null;
  if (cashflow * p.life > p.capex) {
    let lo = 1e-6, hi = 2;
    for (let i = 0; i < 70; i++) { const m = (lo + hi) / 2; npvAt(m) > 0 ? lo = m : hi = m; }
    irr = lo;
  }
  const crf = p.disc / (1 - Math.pow(1 + p.disc, -p.life));
  const lcoa = nh3 > 1 ? (p.capex * crf + opex) / nh3 * 1000 : Infinity;
  const gross = gasGJ * 0.0561 / 1000;                      // kt CO2/thn dari gas
  const captured = gross * p.capture;
  const emitted = gross - captured + powerMWyr * p.gridEF / 1000;
  const intensity = nh3 > 1 ? emitted / nh3 : Infinity;
  return {
    syn: s, overall, nh3, V, elec, gasPerT: nh3 > 1 ? gasGJ / (nh3 * 1000) : Infinity,
    opex, revenue, cashflow, npv: npvAt(p.disc), irr, lcoa,
    payback: cashflow > 0 ? p.capex / cashflow : null,
    captured, emitted, intensity,
    avoided: (1.55 * nh3 - emitted),
    reduction: nh3 > 1 ? 1 - intensity / 1.55 : 0
  };
}
