/* ══════════════════════════════════════════════
   CTC Reality Calculator — script.js
   ══════════════════════════════════════════════ */

'use strict';

// ── STATE ──────────────────────────────────────────────────────────────────
const state = {
  period:  'yearly',   // 'yearly' | 'monthly'
  regime:  'new',      // 'new' | 'old'
  ctc:     0,          // yearly CTC (normalised)
  hra:     20,         // % of gross
  da:      0,
  lta:     5,
  bonus:   0,
  result:  null,       // computed salary breakdown
  netMonthly: 0,       // used by reality-check section
};

// ── DOM REFS ───────────────────────────────────────────────────────────────
const $ = id => document.getElementById(id);
const periodToggle   = $('periodToggle');
const regimeToggle   = $('regimeToggle');
const ctcInput       = $('ctcInput');
const calculateBtn   = $('calculateBtn');
const advTrigger     = $('advancedTrigger');
const advPanel       = $('advancedPanel');
const resultsSection = $('resultsSection');
const realitySection = $('realitySection');
const ctaSection     = $('ctaSection');
const stickyCta      = $('stickyCta');

// ── TOGGLE UTILITY ─────────────────────────────────────────────────────────
function initToggleGroup(el, onChange) {
  el.querySelectorAll('.toggle-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      el.querySelectorAll('.toggle-btn').forEach(b => b.classList.remove('toggle-btn--active'));
      btn.classList.add('toggle-btn--active');
      onChange(btn.dataset.value);
    });
  });
}

// ── ACCORDION ─────────────────────────────────────────────────────────────
advTrigger.addEventListener('click', () => {
  const open = advTrigger.getAttribute('aria-expanded') === 'true';
  advTrigger.setAttribute('aria-expanded', String(!open));
  advPanel.setAttribute('aria-hidden', String(open));
  advPanel.classList.toggle('open', !open);
});

// ── SLIDER ↔ NUMBER SYNC ──────────────────────────────────────────────────
function syncSlider(sliderId, numId, stateKey) {
  const slider = $(sliderId);
  const num    = $(numId);
  const update = val => {
    const n = Math.max(+slider.min, Math.min(+slider.max, +val || 0));
    slider.value = n;
    num.value    = n;
    state[stateKey] = n;
    updateSpecialPct();
  };
  slider.addEventListener('input', () => update(slider.value));
  num.addEventListener('input',    () => update(num.value));
}

syncSlider('hraSlider',   'hraVal',   'hra');
syncSlider('daSlider',    'daVal',    'da');
syncSlider('ltaSlider',   'ltaVal',   'lta');
syncSlider('bonusSlider', 'bonusVal', 'bonus');

// Basic is fixed at 40% of Gross. Special = remainder.
function updateSpecialPct() {
  const used = 40 + state.hra + state.da + state.lta + state.bonus;
  const special = Math.max(0, 100 - used);
  $('specialPct').textContent = special;
}
updateSpecialPct();

// ── TOGGLES ────────────────────────────────────────────────────────────────
initToggleGroup(periodToggle, val => { state.period = val; });
initToggleGroup(regimeToggle, val => { state.regime = val; });

// ══════════════════════════════════════════════════════════════════════════
//  SALARY CALCULATION ENGINE
// ══════════════════════════════════════════════════════════════════════════

/**
 * New Tax Regime Slabs — FY 2025-26
 * Taxable = Gross - 75,000 std deduction
 * 87A Rebate: taxable income ≤ 12,00,000 → tax = 0
 */
function computeNewRegimeTax(grossAnnual) {
  const STD_DEDUCTION = 75000;
  const taxable = Math.max(0, grossAnnual - STD_DEDUCTION);

  const slabs = [
    [400000,  0.00],
    [400000,  0.05],
    [400000,  0.10],
    [400000,  0.15],
    [400000,  0.20],
    [400000,  0.25],
    [Infinity, 0.30],
  ];

  let tax       = 0;
  let remaining = taxable;

  for (const [width, rate] of slabs) {
    if (remaining <= 0) break;
    const slab_size = Math.min(remaining, width);
    tax += slab_size * rate;
    remaining -= slab_size;
  }

  // 87A Rebate: if taxable ≤ 12,00,000
  if (taxable <= 1200000) tax = 0;

  // 4% Health & Education Cess
  tax = tax * 1.04;

  return Math.round(tax);
}

/**
 * Old Tax Regime Slabs — FY 2025-26
 * Taxable = Gross - 50,000 std deduction - 80C (capped ₹1.5L, EPF counts) - HRA exemption
 * 87A Rebate: taxable ≤ 5,00,000 → tax = 0
 */
function computeOldRegimeTax(grossAnnual, components) {
  const STD_DEDUCTION = 50000;
  const DEDUCTION_80C = 150000; // EPF contribution qualifies, cap ₹1.5L

  // HRA Exemption (metro city formula):
  // min(Actual HRA, 50% of Basic, Rent Paid - 10% of Basic)
  // Assume rent paid = 90% of actual HRA (metro renter)
  const basicAnnual = components.basic * 12;
  const hraAnnual   = components.hra * 12;
  const rentPaidAnnual = hraAnnual * 0.9;
  const hraExemptionOption1 = hraAnnual;
  const hraExemptionOption2 = basicAnnual * 0.5;
  const hraExemptionOption3 = Math.max(0, rentPaidAnnual - basicAnnual * 0.1);
  const hraExemption = Math.min(hraExemptionOption1, hraExemptionOption2, hraExemptionOption3);

  const taxable = Math.max(0,
    grossAnnual - STD_DEDUCTION - DEDUCTION_80C - hraExemption
  );

  const slabs = [
    [250000,  0.00],
    [250000,  0.05],
    [500000,  0.20],
    [Infinity, 0.30],
  ];

  let tax = 0;
  let remaining = taxable;

  for (const [width, rate] of slabs) {
    if (remaining <= 0) break;
    const taxable_in_slab = Math.min(remaining, width);
    tax += taxable_in_slab * rate;
    remaining -= taxable_in_slab;
  }

  // 87A Rebate: if taxable ≤ 5,00,000
  if (taxable <= 500000) tax = 0;

  // 4% cess
  tax = tax * 1.04;

  return Math.round(tax);
}

/**
 * Main compute function — returns full salary breakdown object
 */
// Maximum reasonable CTC: ₹50 Crore / year
const MAX_CTC = 500_000_000;

function computeSalary() {
  let ctcYearly = state.ctc;
  if (state.period === 'monthly') ctcYearly = state.ctc * 12;
  ctcYearly = Math.min(ctcYearly, MAX_CTC);

  // ── Split CTC into Gross + Employer EPF ──
  // Employer EPF = 12% of Basic = 12% × 40% of Gross = 4.8% of Gross
  // CTC = Gross + Employer EPF = Gross × 1.048
  const EMPLOYER_EPF_RATE = 0.048; // 12% × 40%
  const gross = ctcYearly / (1 + EMPLOYER_EPF_RATE);

  // ── Monthly components ──
  const monthly = {
    basic:    gross * 0.40 / 12,
    hra:      gross * (state.hra / 100) / 12,
    da:       gross * (state.da  / 100) / 12,
    lta:      gross * (state.lta / 100) / 12,
    bonus:    gross * (state.bonus / 100) / 12,
    special:  0,
  };

  // Special Allowance fills the remainder (after Basic + all user-set %)
  const usedPct = 40 + state.hra + state.da + state.lta + state.bonus;
  const specialPct = Math.max(0, 100 - usedPct);
  monthly.special = gross * (specialPct / 100) / 12;

  // ── Deductions ──
  const employeeEPFMonthly = monthly.basic * 0.12;
  const profTaxMonthly     = 200; // flat approximation

  // ── Tax ──
  const grossAnnual = gross;
  const incomeTaxYearly = state.regime === 'new'
    ? computeNewRegimeTax(grossAnnual)
    : computeOldRegimeTax(grossAnnual, monthly);

  const incomeTaxMonthly = incomeTaxYearly / 12;

  // ── Net Take-Home ──
  const grossMonthly = gross / 12;
  const netMonthly = grossMonthly - employeeEPFMonthly - profTaxMonthly - incomeTaxMonthly;

  return {
    // CTC
    ctcYearly:           Math.round(ctcYearly),
    ctcMonthly:          Math.round(ctcYearly / 12),
    // Gross
    grossYearly:         Math.round(grossAnnual),
    grossMonthly:        Math.round(grossMonthly),
    // Components (monthly)
    basic:               Math.round(monthly.basic),
    hra:                 Math.round(monthly.hra),
    da:                  Math.round(monthly.da),
    lta:                 Math.round(monthly.lta),
    bonus:               Math.round(monthly.bonus),
    special:             Math.round(monthly.special),
    // Deductions (monthly)
    employeeEPF:         Math.round(employeeEPFMonthly),
    employerEPF:         Math.round(gross * EMPLOYER_EPF_RATE / 12),
    profTax:             profTaxMonthly,
    incomeTaxMonthly:    Math.round(incomeTaxMonthly),
    incomeTaxYearly:     Math.round(incomeTaxYearly),
    // Net
    netMonthly:          Math.round(netMonthly),
    netYearly:           Math.round(netMonthly * 12),
  };
}

// ══════════════════════════════════════════════════════════════════════════
//  FORMAT HELPERS
// ══════════════════════════════════════════════════════════════════════════

function fmt(n) {
  return '₹' + Math.abs(Math.round(n)).toLocaleString('en-IN');
}

function fmtShort(n) {
  n = Math.abs(Math.round(n));
  if (n >= 10000000) return '₹' + (n / 10000000).toFixed(1) + 'Cr';
  if (n >= 100000)   return '₹' + (n / 100000).toFixed(1) + 'L';
  if (n >= 1000)     return '₹' + (n / 1000).toFixed(1) + 'K';
  return '₹' + n;
}

// ══════════════════════════════════════════════════════════════════════════
//  CHART.JS INSTANCES
// ══════════════════════════════════════════════════════════════════════════

let salaryChartInstance  = null;
let expenseChartInstance = null;

function renderSalaryChart(r) {
  const ctx = $('salaryChart').getContext('2d');

  const labels = ['Basic', 'HRA', 'DA', 'LTA', 'Bonus', 'Special Allow.', 'Income Tax', 'Employee EPF', 'Prof. Tax'];
  const data   = [r.basic, r.hra, r.da, r.lta, r.bonus, r.special, r.incomeTaxMonthly, r.employeeEPF, r.profTax];
  const colors = ['#2563EB', '#10B981', '#8B5CF6', '#F59E0B', '#EC4899', '#06B6D4', '#EF4444', '#F97316', '#64748B'];

  if (salaryChartInstance) salaryChartInstance.destroy();

  salaryChartInstance = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels,
      datasets: [{
        data,
        backgroundColor: colors,
        borderWidth: 2,
        borderColor: '#fff',
        hoverOffset: 8,
      }],
    },
    options: {
      responsive: true,
      cutout: '62%',
      plugins: {
        legend: {
          position: 'bottom',
          labels: {
            font: { size: 11, family: 'Inter' },
            padding: 10,
            boxWidth: 12,
            usePointStyle: true,
          },
        },
        tooltip: {
          callbacks: {
            label: ctx => ` ${fmt(ctx.parsed)} / month`,
          },
        },
      },
    },
  });
}

function renderExpenseChart(expenses) {
  const ctx = $('expenseChart').getContext('2d');

  const labels = ['Rent/EMI', 'Food', 'Transport', 'Subscriptions', 'Misc'];
  const data   = [expenses.rent, expenses.food, expenses.transport, expenses.subs, expenses.misc];
  const colors = ['#2563EB', '#10B981', '#F59E0B', '#8B5CF6', '#64748B'];

  // Guard: Chart.js renders incorrectly when all values are zero
  if (data.every(v => v === 0)) {
    if (expenseChartInstance) { expenseChartInstance.destroy(); expenseChartInstance = null; }
    return;
  }

  if (expenseChartInstance) expenseChartInstance.destroy();

  expenseChartInstance = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels,
      datasets: [{
        data,
        backgroundColor: colors,
        borderWidth: 2,
        borderColor: '#fff',
        hoverOffset: 6,
      }],
    },
    options: {
      responsive: true,
      cutout: '60%',
      plugins: {
        legend: {
          position: 'bottom',
          labels: {
            font: { size: 11, family: 'Inter' },
            padding: 8,
            boxWidth: 12,
            usePointStyle: true,
          },
        },
        tooltip: {
          callbacks: {
            label: ctx => ` ${fmt(ctx.parsed)} / month`,
          },
        },
      },
    },
  });
}

// ══════════════════════════════════════════════════════════════════════════
//  RENDER RESULTS
// ══════════════════════════════════════════════════════════════════════════

function renderResults(r) {
  // Summary Cards
  $('sc_netMonthly').textContent  = fmtShort(r.netMonthly);
  $('sc_netYearly').textContent   = fmtShort(r.netYearly);
  $('sc_grossMonthly').textContent = fmtShort(r.grossMonthly);
  $('sc_tax').textContent         = fmtShort(r.incomeTaxYearly);
  $('sc_epf').textContent         = fmtShort(r.employeeEPF * 12);

  // Breakdown Table
  const tbody = $('breakdownBody');
  tbody.innerHTML = '';

  const rows = [
    { label: 'Basic Salary',          monthly: r.basic,            yearly: r.basic * 12,            cls: '' },
    { label: 'HRA',                   monthly: r.hra,              yearly: r.hra * 12,               cls: '' },
    { label: 'DA (Dearness Allow.)',   monthly: r.da,               yearly: r.da * 12,                cls: '' },
    { label: 'LTA',                   monthly: r.lta,              yearly: r.lta * 12,               cls: '' },
    { label: 'Bonus',                 monthly: r.bonus,            yearly: r.bonus * 12,             cls: '' },
    { label: 'Special Allowance',     monthly: r.special,          yearly: r.special * 12,           cls: '' },
    { label: 'Gross Salary',          monthly: r.grossMonthly,     yearly: r.grossYearly,            cls: 'total-row' },
    { label: '− Income Tax',          monthly: r.incomeTaxMonthly, yearly: r.incomeTaxYearly,        cls: 'deduction-row' },
    { label: '− Employee EPF (12%)',  monthly: r.employeeEPF,      yearly: r.employeeEPF * 12,       cls: 'deduction-row' },
    { label: '− Professional Tax',    monthly: r.profTax,          yearly: r.profTax * 12,           cls: 'deduction-row' },
    { label: '✓ Net Take-Home',       monthly: r.netMonthly,       yearly: r.netYearly,              cls: 'net-row' },
  ];

  rows.forEach(row => {
    const tr = document.createElement('tr');
    if (row.cls) tr.className = row.cls;
    // Build cells via DOM (avoids any innerHTML injection risk)
    [row.label, fmt(row.monthly), fmt(row.yearly)].forEach(txt => {
      const td = document.createElement('td');
      td.textContent = txt;
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });

  renderSalaryChart(r);

  // Show sections
  resultsSection.classList.remove('hidden');
  realitySection.classList.remove('hidden');
  ctaSection.classList.remove('hidden');
  const midCta = $('midCtaBar');
  if (midCta) midCta.classList.remove('hidden');
  // Add body padding so sticky bar never covers content
  document.body.classList.add('results-ready');

  // Update Reality Check income
  $('rc_income').textContent = fmt(r.netMonthly);
  state.netMonthly = r.netMonthly;
  updateRealityCheck();

  // Scroll to results
  resultsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ══════════════════════════════════════════════════════════════════════════
//  CALCULATE BUTTON
// ══════════════════════════════════════════════════════════════════════════

calculateBtn.addEventListener('click', () => {
  const raw = parseFloat(ctcInput.value);
  const wrap = ctcInput.closest('.input-wrap');
  if (!raw || raw <= 0 || !isFinite(raw)) {
    wrap.classList.add('input-wrap--error');
    ctcInput.focus();
    return;
  }
  wrap.classList.remove('input-wrap--error');

  state.ctc = Math.min(raw, MAX_CTC);
  const r = computeSalary();
  state.result = r;
  renderResults(r);
});

ctcInput.addEventListener('input', () => {
  ctcInput.closest('.input-wrap').classList.remove('input-wrap--error');
});
ctcInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') calculateBtn.click();
});

// ══════════════════════════════════════════════════════════════════════════
//  REALITY CHECK
// ══════════════════════════════════════════════════════════════════════════

const expenseFields = [
  { numId: 'exp_rent',      sliderId: 'exp_rent_slider',      key: 'rent' },
  { numId: 'exp_food',      sliderId: 'exp_food_slider',      key: 'food' },
  { numId: 'exp_transport', sliderId: 'exp_transport_slider', key: 'transport' },
  { numId: 'exp_subs',      sliderId: 'exp_subs_slider',      key: 'subs' },
  { numId: 'exp_misc',      sliderId: 'exp_misc_slider',      key: 'misc' },
];

expenseFields.forEach(({ numId, sliderId }) => {
  const numEl    = $(numId);
  const sliderEl = $(sliderId);

  numEl.addEventListener('input', () => {
    const v = Math.max(0, parseInt(numEl.value) || 0);
    sliderEl.value = Math.min(v, +sliderEl.max);
    updateRealityCheck();
  });

  sliderEl.addEventListener('input', () => {
    numEl.value = sliderEl.value;
    updateRealityCheck();
  });
});

function getExpenses() {
  return {
    rent:      parseInt($('exp_rent').value)      || 0,
    food:      parseInt($('exp_food').value)      || 0,
    transport: parseInt($('exp_transport').value) || 0,
    subs:      parseInt($('exp_subs').value)      || 0,
    misc:      parseInt($('exp_misc').value)      || 0,
  };
}

function updateRealityCheck() {
  const income   = state.netMonthly;
  const expenses = getExpenses();
  const total    = expenses.rent + expenses.food + expenses.transport + expenses.subs + expenses.misc;
  const savings  = income - total;
  const savingsPct = income > 0 ? Math.round((savings / income) * 100) : 0;

  $('rc_expenses').textContent = fmt(total);
  $('rc_savings').textContent  = fmt(savings);
  $('savingsPct').textContent  = savingsPct + '%';

  // Savings bar
  const fillEl = $('savingsBarFill');
  const pctClamped = Math.max(0, Math.min(100, savingsPct));
  fillEl.style.width = pctClamped + '%';
  fillEl.classList.remove('danger', 'warning');
  if (savingsPct < 10)       fillEl.classList.add('danger');
  else if (savingsPct < 20)  fillEl.classList.add('warning');

  // Savings value colour: red when negative, green otherwise
  const savingsEl = $('rc_savings');
  savingsEl.classList.toggle('reality-result__val--negative', savings < 0);

  // Warning message (hardcoded strings — no user data interpolated into HTML)
  const warnEl = $('savingsWarning');
  warnEl.className = 'savings-warning';
  if (savings < 0) {
    warnEl.className += ' savings-warning--danger';
    warnEl.textContent = '🚨 Your expenses exceed your take-home. You are going into debt every month. Act now.';
  } else if (savingsPct < 10) {
    warnEl.className += ' savings-warning--danger';
    warnEl.textContent = '🚨 At this rate, you are living paycheck to paycheck. Almost nothing is going toward your future.';
  } else if (savingsPct < 20) {
    warnEl.className += ' savings-warning--warning';
    warnEl.textContent = '⚠️ You are saving very little. This is exactly why you feel broke — even a decent salary disappears fast.';
  } else {
    warnEl.className += ' savings-warning--good';
    warnEl.textContent = '✅ Good discipline! Saving ' + savingsPct + '% of income puts you ahead of most Indians. Keep growing it.';
  }

  // Emotional Hook — safe: fmt() returns ₹ + digits only
  const hookText = $('hookText');
  if (income > 0) {
    const earnSpan  = document.createElement('strong');
    earnSpan.textContent = fmt(income);
    const leftSpan  = document.createElement('strong');
    leftSpan.textContent = savings >= 0 ? fmt(savings) : '₹0';

    hookText.innerHTML = '';
    hookText.append('You earn ', earnSpan, ' every month.');

    const br = document.createElement('br');
    hookText.appendChild(br);

    if (savings < 0) {
      hookText.append('Your expenses are ', document.createElement('strong'));
      hookText.lastChild.textContent = fmt(Math.abs(savings));
      hookText.append(' MORE than your income.');
    } else {
      hookText.append('But after expenses, you are left with only ', leftSpan, '.');
    }
  }

  // Expense pie chart (only if visible)
  if (!realitySection.classList.contains('hidden')) {
    renderExpenseChart(expenses);
  }
}

// ══════════════════════════════════════════════════════════════════════════
//  STICKY CTA
// ══════════════════════════════════════════════════════════════════════════

const observer = new IntersectionObserver(entries => {
  const resultVisible = entries[0].isIntersecting;
  stickyCta.classList.toggle('visible', !resultVisible);
}, { threshold: 0.1 });

observer.observe($('inputCard'));

// ══════════════════════════════════════════════════════════════════════════
//  LAZY SCRIPT LOADER
// ══════════════════════════════════════════════════════════════════════════

function loadScript(src) {
  return new Promise((resolve, reject) => {
    // Avoid double-loading
    if (window.jspdf) { resolve(); return; }
    const s = document.createElement('script');
    s.src = src;
    s.onload  = resolve;
    s.onerror = () => reject(new Error('Script load failed: ' + src));
    document.head.appendChild(s);
  });
}

// ══════════════════════════════════════════════════════════════════════════
//  DOWNLOAD PDF (jsPDF — lazy loaded)
// ══════════════════════════════════════════════════════════════════════════

$('downloadPdfBtn').addEventListener('click', async () => {
  if (!state.result) return;
  const btn = $('downloadPdfBtn');
  const origLabel = btn.textContent;
  btn.textContent = '⌛ Generating PDF…';
  btn.disabled = true;
  try {
    await loadScript('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js');
  } catch {
    btn.textContent = origLabel;
    btn.disabled = false;
    alert('Could not load PDF library. Please check your internet connection.');
    return;
  }
  btn.textContent = origLabel;
  btn.disabled = false;
  const r = state.result;
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });

  const margin = 18;
  let y = 20;

  // Title
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(37, 99, 235);
  doc.text('CTC Reality Calculator — Salary Report', margin, y);
  y += 8;

  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 116, 139);
  doc.text(`Generated on ${new Date().toLocaleDateString('en-IN', { year:'numeric', month:'long', day:'numeric' })}   |   FY 2025-26   |   Regime: ${state.regime === 'new' ? 'New' : 'Old'} Tax Regime`, margin, y);
  y += 10;

  // Separator line
  doc.setDrawColor(226, 232, 240);
  doc.line(margin, y, 210 - margin, y);
  y += 8;

  // Summary
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(30, 41, 59);
  doc.text('Summary', margin, y);
  y += 7;

  const summaryRows = [
    ['CTC (Yearly)',              fmt(r.ctcYearly)],
    ['Gross Salary (Yearly)',     fmt(r.grossYearly)],
    ['Net Take-Home (Monthly)',   fmt(r.netMonthly)],
    ['Net Take-Home (Yearly)',    fmt(r.netYearly)],
    ['Income Tax (Yearly)',       fmt(r.incomeTaxYearly)],
    ['Employee EPF (Yearly)',     fmt(r.employeeEPF * 12)],
    ['Professional Tax (Yearly)',fmt(r.profTax * 12)],
  ];

  doc.setFontSize(10);
  summaryRows.forEach(([label, value]) => {
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(71, 85, 105);
    doc.text(label, margin, y);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(30, 41, 59);
    doc.text(value, 210 - margin, y, { align: 'right' });
    y += 7;
  });

  y += 4;
  doc.setDrawColor(226, 232, 240);
  doc.line(margin, y, 210 - margin, y);
  y += 8;

  // Monthly Breakdown
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(30, 41, 59);
  doc.text('Monthly Breakdown', margin, y);
  y += 7;

  const breakRows = [
    ['Basic Salary',        fmt(r.basic)],
    ['HRA',                 fmt(r.hra)],
    ['DA',                  fmt(r.da)],
    ['LTA',                 fmt(r.lta)],
    ['Bonus',               fmt(r.bonus)],
    ['Special Allowance',   fmt(r.special)],
    ['− Income Tax',        fmt(r.incomeTaxMonthly)],
    ['− Employee EPF',      fmt(r.employeeEPF)],
    ['− Professional Tax',  fmt(r.profTax)],
    ['Net Take-Home',       fmt(r.netMonthly)],
  ];

  doc.setFontSize(10);
  breakRows.forEach(([label, value]) => {
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(71, 85, 105);
    doc.text(label, margin, y);
    doc.setFont('helvetica', 'bold');
    const isDeduction = label.startsWith('−');
    const isNet = label.startsWith('Net');
    doc.setTextColor(isDeduction ? 239 : isNet ? 16 : 30, isDeduction ? 68 : isNet ? 185 : 41, isDeduction ? 68 : isNet ? 129 : 59);
    doc.text(value, 210 - margin, y, { align: 'right' });
    y += 7;
  });

  y += 4;

  // Reality Check
  const expenses = getExpenses();
  const total    = Object.values(expenses).reduce((a, b) => a + b, 0);
  const savings  = r.netMonthly - total;

  doc.setDrawColor(226, 232, 240);
  doc.line(margin, y, 210 - margin, y);
  y += 8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(30, 41, 59);
  doc.text('Reality Check — Monthly Expenses', margin, y);
  y += 7;

  const expRows = [
    ['Rent / EMI',                  fmt(expenses.rent)],
    ['Food & Groceries',            fmt(expenses.food)],
    ['Transport',                   fmt(expenses.transport)],
    ['Subscriptions & Entertainment', fmt(expenses.subs)],
    ['Miscellaneous',               fmt(expenses.misc)],
    ['Total Expenses',              fmt(total)],
    ['Net Savings',                 fmt(savings)],
  ];

  doc.setFontSize(10);
  expRows.forEach(([label, value]) => {
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(71, 85, 105);
    doc.text(label, margin, y);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(30, 41, 59);
    doc.text(value, 210 - margin, y, { align: 'right' });
    y += 7;
  });

  // Footer
  y += 6;
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(8);
  doc.setTextColor(148, 163, 184);
  doc.text('Note: Calculations are approximate. Consult a CA for precise tax planning.', margin, y);

  doc.save('ctc-reality-report.pdf');
});

// ══════════════════════════════════════════════════════════════════════════
//  SHARE RESULT
// ══════════════════════════════════════════════════════════════════════════

$('shareBtn').addEventListener('click', async () => {
  if (!state.result) return;
  const r = state.result;
  const text =
    `CTC Reality Calculator Result\n` +
    `CTC: ${fmt(r.ctcYearly)} / year\n` +
    `Net Take-Home: ${fmt(r.netMonthly)} / month\n` +
    `Income Tax (yearly): ${fmt(r.incomeTaxYearly)}\n` +
    `\nCheck yours: https://pocketrupee.com/ctc-calculator`;

  if (navigator.share) {
    try {
      await navigator.share({ title: 'My Salary Breakdown', text });
    } catch {
      // User cancelled — no action needed
    }
  } else {
    try {
      await navigator.clipboard.writeText(text);
      const btn = $('shareBtn');
      const orig = btn.textContent;
      btn.textContent = '✓ Copied to clipboard!';
      setTimeout(() => { btn.textContent = orig; }, 2500);
    } catch {
      // clipboard not available
    }
  }
});
