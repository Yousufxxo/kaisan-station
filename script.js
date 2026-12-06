// ════════════════════════════════════════════════════════════════
//  KAISAN FUEL MANAGEMENT — screens for Branch Manager, General Manager, Developer
//  (live data from Supabase through db.js)
// ════════════════════════════════════════════════════════════════
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = k => (k < 0 ? '-' : '') + '₦' + (Math.abs(k) / 100).toLocaleString('en-NG', { minimumFractionDigits: k % 100 ? 2 : 0, maximumFractionDigits: 2 });
const lit = c => (c / 100).toLocaleString('en-NG', { maximumFractionDigits: 2 }) + ' L';
const toUnits = v => Math.round(Number(String(v == null ? '' : v).replace(/,/g, '').trim() + 'e2'));   // "1,049.50" -> 104950, "1.005" -> 101 (no float drift)        // "1049.50" -> 104950 (kobo) / "12.5" -> 1250 (cL)
const PNAME = { PMS: 'Petrol (PMS)', AGO: 'Diesel (AGO)' };
const S = { role: 'manager', branch: 'kano', view: 'pms' };
let BR = [], cur = null;
const ico = p => `<svg viewBox="0 0 24 24">${p}</svg>`;
const ICON = {
  fuel: '<path d="M3 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18"/><path d="M3 22h12"/><path d="M15 9h2a2 2 0 0 1 2 2v5a1.5 1.5 0 0 0 3 0V8l-3-3"/><rect x="6" y="6" width="6" height="5"/>',
  wallet: '<rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/>',
  grid: '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/>',
  check: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><polyline points="9 12 11 14 15 10"/>',
  cog: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>'
};
const NAV = {
  manager: [['pms', 'Petrol (PMS)', 'fuel'], ['ago', 'Diesel (AGO)', 'fuel'], ['expenses', 'Expenses', 'wallet'], ['audit', 'Audit Log', 'check']],
  gm: [['overview', 'All Branches', 'grid'], ['queue', 'Pending Approvals', 'check'], ['pms', 'Petrol (PMS)', 'fuel'], ['ago', 'Diesel (AGO)', 'fuel'], ['expenses', 'Expenses', 'wallet'], ['audit', 'Audit Log', 'check']],
  dev: [['setup', 'Setup', 'cog'], ['pms', 'Petrol (PMS)', 'fuel'], ['ago', 'Diesel (AGO)', 'fuel'], ['expenses', 'Expenses', 'wallet'], ['audit', 'Audit Log', 'check']]
};
const ROLE = { manager: 'Branch Manager', gm: 'General Manager', dev: 'Developer' };
const TITLE = { pms: 'Petrol (PMS)', ago: 'Diesel (AGO)', expenses: 'Expenses', audit: 'Audit Log', overview: 'All Branches', queue: 'Pending Approvals', setup: 'Setup' };
const bName = id => (BR.find(b => b.id === id) || {}).name || '';

function toast(msg, type = 'success') {
  const el = document.createElement('div');
  el.className = 'toast ' + type;
  el.innerHTML = (type === 'success' ? '<svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>'
    : '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>') + esc(msg);
  $('toastContainer').appendChild(el);
  setTimeout(() => el.remove(), type === 'error' ? 5500 : 3500);
}
function openSidebar() { $('sidebar').classList.add('open'); $('sidebarOverlay').classList.add('active'); }
function closeSidebar() { $('sidebar').classList.remove('open'); $('sidebarOverlay').classList.remove('active'); }

// ── start-up & navigation ──
let U = null;                                                // the signed-in user
function showPage(p) { $('loginPage').classList.toggle('active', p === 'login'); $('app').style.display = p === 'login' ? 'none' : 'flex'; }
async function loadBranches() {
  BR = await DB.branches();
  $('branchSwitch').innerHTML = BR.map(b => `<option value="${b.id}">${esc(b.name)}</option>`).join('');
}
async function init() {
  $('topbarDate').textContent = new Date().toLocaleDateString('en-NG', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Lagos' });
  let u = null; try { u = await DB.session(); } catch (e) { u = null; }
  if (u) { try { await enter(u); } catch (e) { showPage('login'); } } else showPage('login');
}
async function enter(u) {
  U = u; SEEN.base = 0; SEEN.read = []; AF.action = ''; AF.branch = '';
  await loadBranches();
  S.branch = u.branch || (BR[0] && BR[0].id) || ''; showPage('app'); setRole(u.role);
}
async function doLogin() {
  const err = $('loginError'); err.style.display = 'none'; err.classList.remove('show');
  const btn = document.querySelector('.btn-login'); if (btn) btn.disabled = true;
  try { const u = await DB.signIn($('loginUsername').value, $('loginPassword').value); $('loginPassword').value = ''; await enter(u); }
  catch (e) { err.textContent = e.message; err.style.display = 'block'; err.classList.add('show'); }
  finally { if (btn) btn.disabled = false; }
}
async function doLogout() { await DB.signOut(); U = null; $('loginUsername').value = ''; $('loginPassword').value = ''; closeSidebar(); showPage('login'); }
function setRole(r) {
  S.role = r; S.view = NAV[r][0][0]; $('branchSwitch').value = S.branch;
  $('userName').textContent = U.name; $('userRole').textContent = r === 'manager' ? bName(S.branch) : r === 'gm' ? 'All branches' : 'Setup and review';
  $('userAvatar').textContent = U.name[0];
  $('nav').innerHTML = '<div class="nav-label">Menu</div>' + NAV[r].map(n =>
    `<button class="nav-item" id="nav-${n[0]}" onclick="showView('${n[0]}')">${ico(ICON[n[2]])}${n[1]}${n[0] === 'audit' ? '<span class="nav-badge" id="auditBadge" style="display:none;"></span>' : ''}</button>`).join('');
  showView(S.view);
}
function setBranch(id) { S.branch = id; if (S.role === 'manager') $('userRole').textContent = bName(id); render(); }
function openBranch(id) { S.branch = id; $('branchSwitch').value = id; showView('pms'); }
function showView(v) {
  S.view = v; closeSidebar(); $('topbarTitle').textContent = TITLE[v];
  $('branchSwitch').style.display = ['pms', 'ago', 'expenses'].includes(v) && S.role !== 'manager' ? '' : 'none';
  document.querySelectorAll('.nav-item').forEach(n => n.classList.toggle('active', n.id === 'nav-' + v));
  render();
}
async function render() {
  const v = S.view, fn = { pms: productView, ago: productView, expenses: expensesView, audit: auditView, overview: overviewView, queue: queueView, setup: setupView }[v];
  $('view').innerHTML = await fn(v.toUpperCase());
  paintAuditBadge();
}

// ── building blocks ──
const stat = (label, val, red) => `<div class="stat-card${red ? ' red' : ''}"><div class="stat-value sm">${val}</div><div class="stat-label">${label}</div></div>`;
const statusBadge = s => `<span class="badge ${{ pending: 'badge-amber', confirmed: 'badge-green', approved: 'badge-green', rejected: 'badge-red' }[s] || 'badge-gray'}">${s}</span>`;
const days = at => { const d = Math.floor((Date.now() - at) / 864e5); return d < 1 ? 'today' : d + (d === 1 ? ' day' : ' days'); };
const ro = () => S.role !== 'manager';
const viewNote = () => ro() ? `<div class="pm-info">Viewing <b>${esc(bName(S.branch))}</b> as ${ROLE[S.role]}. This is the branch manager's screen, read only.</div>` : '';
const empty = t => `<tr><td colspan="9"><div class="empty-state"><p>${t}</p></div></td></tr>`;
const kb = n => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
const proof = x => {
  const f = x && x.file; if (!f) return '<span class="text-gray">None</span>';
  const name = typeof f === 'string' ? f : f.name;
  return `<button class="proof" style="border:0;cursor:pointer;font-family:inherit;" title="View or download" onclick="viewProof('${x.category ? 'exp' : 'pay'}',${x.id})"><svg viewBox="0 0 24 24" style="width:12px;height:12px;fill:none;stroke:currentColor;stroke-width:2"><path d="M21.4 11.6l-9 9a6 6 0 0 1-8.5-8.5l9-9a4 4 0 0 1 5.7 5.7l-9 9a2 2 0 0 1-2.8-2.8l8.5-8.5"/></svg>${esc(name)}${f.size ? ' · ' + kb(f.size) : ''}</button>`;
};

// ── Branch manager: one product (PMS or AGO) ──
const when = at => new Date(at).toLocaleString('en-NG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' });
const late = (x, cf) => x.status === 'pending' && Date.now() - x.at > cf.overdueDays * 864e5;
const neg = k => k ? '−' + money(k) : money(0);
// one row per expense; used on each product screen and on the Expenses tab
const expRows = (list, cf, withProduct) => list.map(x => `<tr class="${late(x, cf) ? 'row-late' : ''}">${withProduct ? `<td><b>${x.p}</b></td>` : ''}<td>${esc(x.category)}</td><td>${esc(x.desc)}</td><td class="num">${money(x.amount)}</td><td>${statusBadge(x.status)}${x.request && x.status === 'pending' ? ' <span class="badge badge-red">spend only after approval</span>' : ''}${late(x, cf) ? ' <span class="badge badge-red">overdue</span>' : ''}${x.reason ? `<div class="pm-hint">${esc(x.reason)}</div>` : ''}</td><td>${x.auto ? '<span class="text-gray">From a sale</span>' : proof(x)}</td><td>${x.status === 'pending' && !ro() && !x.auto ? `<button class="btn btn-outline btn-sm" onclick="doIt(()=>DB.cancelExpense(${x.id}),'Expense cancelled')">Cancel</button>` : (x.status === 'pending' && x.auto ? '<span class="pm-hint">Void the sale to cancel</span>' : '')}</td></tr>`).join('');
async function productView(p) {
  const b = S.branch;
  const [lg, cf, allPays, sl, chk, ex] = await Promise.all([DB.ledger(b, p), DB.settings(), DB.payments(b), DB.recentSales(b, p), DB.check(b, p), DB.expenses(b, p)]);
  cur = { p, lg }; const pays = allPays.filter(x => x.p === p);
  const btn = (t, f, pri) => `<button class="btn ${pri ? 'btn-primary' : 'btn-outline'} btn-sm" onclick="${f}">${t}</button>`;
  const line = (label, val, strong) => `<tr${strong ? ' style="background:var(--gray-100)"' : ''}><td>${strong ? '<b>' + label + '</b>' : label}</td><td class="num">${strong ? '<b>' + val + '</b>' : val}</td></tr>`;
  const dim = (label, val) => `<tr><td class="text-gray">${label}</td><td class="num text-gray">${val}</td></tr>`;
  return `${viewNote()}${chk.length ? `<div class="pm-error">Balance check failed for ${PNAME[p]}: ${esc(chk.join('; '))}. Do not trust these figures until this is looked into.</div>` : ''}<div class="stats-grid six">
    ${stat('Price per litre', money(lg.price))}${stat('Stock in tank', lit(lg.stock))}${lg.expected < 0 ? stat('Credit (overpaid or overspent)', money(-lg.expected)) : stat('Payment expected', money(lg.expected), true)}
    ${stat('Expenses approved', money(lg.expApproved))}${stat('Paid, pending GM', money(lg.pending))}${stat('Paid, confirmed', money(lg.confirmed))}</div>
  ${ro() ? '' : `<div class="card"><div class="act-row">
    ${btn('Record sale', 'saleModal()', 1)}${btn('Record expense', `expenseModal('${p}')`)}${btn('Change price', 'priceModal()')}${btn('Record delivery', 'deliveryModal()')}${btn('Submit payment', 'payModal()')}${btn('Tank check', 'tankModal()')}
  </div></div>`}
  <div class="card"><div class="card-header"><span class="card-title">${PNAME[p]} reconciliation</span><span class="badge badge-gray">Sold, expenses and what is left to send</span></div><div class="table-wrap"><table class="recon"><tbody>
    ${line('Cash sales', money(lg.cashValue))}${line('Credit sales (outside drivers)', money(lg.creditValue))}${line('Company driver fuel', money(lg.companyValue))}
    ${line('Sold: total value of fuel that left the tank', money(lg.salesValue), 1)}
    ${line('Less: approved ' + p + ' expenses (salaries, repairs and so on)', neg(lg.otherApproved))}${line('Less: approved company driver fuel', neg(lg.fuelApproved))}
    ${line('Less: payments sent to the company' + (lg.pending ? ' (' + money(lg.pending) + ' still waiting for the GM)' : ''), neg(lg.paidAll))}
    ${line(lg.expected < 0 ? 'Credit with the company' : 'Still to send to the company', money(Math.abs(lg.expected)), 1)}
    ${dim('Expenses waiting for GM approval (not deducted yet)', money(lg.expPending))}${dim('Rejected expenses (not deducted)', money(lg.expRejected))}
  </tbody></table></div></div>
  <div class="card"><div class="card-header"><span class="card-title">${PNAME[p]} ledger</span><button class="btn btn-outline btn-sm" onclick="exportPDF()">Export PDF</button></div>
    <div class="table-wrap"><table><thead><tr><th>Row</th><th class="num">Stock</th><th class="num">Price/L</th><th class="num">Cash sold</th><th class="num">Credit sold</th><th class="num">Company fuel</th><th class="num">Value</th><th class="num">Less: approved expenses</th><th class="num">Paid</th><th class="num">Balance</th><th class="num">Payment expected</th></tr></thead><tbody>
    ${lg.rows.map(r => `<tr class="${r.open ? 'row-open' : ''}"><td><b>${r.n}</b> ${r.open ? '<span class="badge badge-green">open</span>' : ''}</td><td class="num">${lit(r.stock)}</td><td class="num">${money(r.price)}</td><td class="num">${lit(r.cash)}</td><td class="num">${lit(r.credit)}</td><td class="num">${lit(r.company)}</td><td class="num">${money(r.value)}</td><td class="num">${money(r.covered)}</td><td class="num">${money(r.paid)}</td><td class="num">${money(r.bal)}</td><td class="num"><b>${money(r.run)}</b></td></tr>`).join('') || empty('No stock recorded yet. Record a delivery to start.')}
    </tbody></table></div></div>
  <div class="card"><div class="card-header"><span class="card-title">Recent sales</span></div><div class="table-wrap"><table><thead><tr><th>Time</th><th class="num">Litres</th><th>Type</th><th>Driver</th><th class="num">Value</th><th></th></tr></thead><tbody>
    ${sl.map(s => `<tr class="${s.voided ? 'row-void' : ''}"><td>${when(s.at)}</td><td class="num">${lit(s.cl)}</td><td>${s.type}</td><td>${esc(s.name) || '—'}</td><td class="num">${money(s.value)}</td><td>${s.voided ? `<span class="badge badge-red" title="${esc(s.reason)}">voided</span>` : (!ro() && s.row === lg.rows.length - 1 ? `<button class="btn btn-outline btn-sm" onclick="voidModal(${s.id})">Void</button>` : '')}</td></tr>`).join('') || empty('No sales yet')}
    </tbody></table></div></div>
  <div class="card"><div class="card-header"><span class="card-title">${PNAME[p]} expenses</span><span style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;"><span class="badge badge-gray">Approved ${money(lg.expApproved)}</span><span class="badge badge-gray">Pending ${money(lg.expPending)}</span>${ro() ? '' : `<button class="btn btn-primary btn-sm" onclick="expenseModal('${p}')">Record expense</button>`}</span></div>
    <div class="table-wrap"><table><thead><tr><th>Category</th><th>Description</th><th class="num">Amount</th><th>Status</th><th>Receipt</th><th></th></tr></thead><tbody>
    ${expRows(ex, cf, false) || empty('No ' + p + ' expenses yet')}
    </tbody></table></div></div>
  <div class="card"><div class="card-header"><span class="card-title">${PNAME[p]} payments to the company</span></div>
    <div class="table-wrap"><table><thead><tr><th>Date</th><th class="num">Amount</th><th>Status</th><th>Waiting</th><th>Proof</th></tr></thead><tbody>
    ${pays.map(x => `<tr class="${late(x, cf) ? 'row-late' : ''}"><td>${esc(x.date)}</td><td class="num">${money(x.amount)}</td><td>${statusBadge(x.status)}${late(x, cf) ? ' <span class="badge badge-red">overdue</span>' : ''}${x.reason ? `<div class="pm-hint">${esc(x.reason)}</div>` : ''}</td><td>${x.status === 'pending' ? 'pending for ' + days(x.at) : '—'}</td><td>${proof(x)}</td></tr>`).join('') || empty('No payments yet. Submit one after you send money to the company.')}
    </tbody></table></div></div>`;
}

// ── Expenses tab: the whole branch at a glance, per product ──
async function expensesView() {
  const b = S.branch;
  const [ex, dr, cf, held, cfuel, lPMS, lAGO] = await Promise.all([DB.expenses(b), DB.drivers(b), DB.settings(), DB.cashHeld(b), DB.companyFuel(b), DB.ledger(b, 'PMS'), DB.ledger(b, 'AGO')]);
  const lgs = { PMS: lPMS, AGO: lAGO };
  const tot = st => ex.filter(x => x.status === st).reduce((t, x) => t + x.amount, 0);
  const key = k => esc(JSON.stringify(k));
  return `${viewNote()}<div class="stats-grid five">${stat('Expenses approved', money(tot('approved')))}${stat('Expenses pending', money(tot('pending')))}${stat('Expenses rejected', money(tot('rejected')))}${stat('Cash held, not yet remitted', money(held), held > 0)}</div>
  <div class="card"><div class="card-header"><span class="card-title">Sold and expenses, by product</span><span class="badge badge-gray">Each expense comes off its own product</span></div><div class="table-wrap"><table>
    <thead><tr><th>Product</th><th class="num">Sold (value)</th><th class="num">Expenses approved</th><th class="num">Expenses pending</th><th class="num">Payments sent</th><th class="num">Still to send</th></tr></thead><tbody>
    ${['PMS', 'AGO'].map(p => `<tr><td><b>${PNAME[p]}</b></td><td class="num">${money(lgs[p].salesValue)}</td><td class="num">${money(lgs[p].expApproved)}</td><td class="num">${money(lgs[p].expPending)}</td><td class="num">${money(lgs[p].paidAll)}</td><td class="num"><b>${lgs[p].expected < 0 ? 'Credit ' + money(-lgs[p].expected) : money(lgs[p].expected)}</b></td></tr>`).join('')}
    </tbody></table></div></div>
  <div class="card"><div class="card-header"><span class="card-title">Outside drivers' credit</span><span class="badge badge-gray">Owed to the branch</span></div><div class="table-wrap"><table>
    <thead><tr><th>Driver</th><th class="num">PMS value</th><th class="num">AGO value</th><th class="num">Repaid</th><th class="num">Owed</th><th>Oldest debt</th><th></th></tr></thead><tbody>
    ${dr.map(d => `<tr><td>${esc(d.name)}</td><td class="num">${money(d.PMS.value)}</td><td class="num">${money(d.AGO.value)}</td><td class="num">${money(d.repaid)}</td><td class="num"><b>${money(d.owed)}</b></td><td>${d.oldestDays === null ? '—' : `<span class="badge ${d.oldestDays > cf.creditDays ? 'badge-red' : 'badge-gray'}">${d.oldestDays} days</span>`}</td><td>${d.owed > 0 && S.role !== 'dev' ? `<button class="btn btn-outline btn-sm" onclick="doIt(()=>DB.remind({b:S.branch,key:${key(d.key)}}),'Reminder queued for WhatsApp and email')">Send reminder</button>` : ''} ${!ro() && d.owed > 0 ? `<button class="btn btn-outline btn-sm" onclick="repayModal(${key(d.key)})">Record repayment</button>` : ''}</td></tr>`).join('') || empty('No credit sales yet')}
    </tbody></table></div></div>
  <div class="card"><div class="card-header"><span class="card-title">All company expenses</span><span>${ro() ? '' : '<button class="btn btn-primary btn-sm" onclick="expenseModal()">Record expense</button> '}<button class="btn btn-outline btn-sm" onclick="exportPDF()">Export PDF</button></span></div>
    <div class="table-wrap"><table><thead><tr><th>Product</th><th>Category</th><th>Description</th><th class="num">Amount</th><th>Status</th><th>Receipt</th><th></th></tr></thead><tbody>
    ${expRows(ex, cf, true) || empty('No expenses recorded yet')}
    </tbody></table></div></div>
  <div class="card"><div class="card-header"><span class="card-title">Company drivers' fuel</span><span class="badge badge-gray">An expense on its product, not credit</span></div><div class="table-wrap"><table>
    <thead><tr><th>Driver</th><th class="num">PMS taken</th><th class="num">AGO taken</th><th class="num">Total value</th><th class="num">Approved</th><th class="num">Pending</th><th class="num">Rejected</th></tr></thead><tbody>
    ${cfuel.map(d => `<tr><td>${esc(d.name)}</td><td class="num">${lit(d.PMS.cl)}</td><td class="num">${lit(d.AGO.cl)}</td><td class="num"><b>${money(d.PMS.value + d.AGO.value)}</b></td><td class="num">${money(d.approved)}</td><td class="num">${money(d.pending)}</td><td class="num">${money(d.rejected)}</td></tr>`).join('') || empty('No company driver fuel yet')}
    </tbody></table></div></div>`;
}

// ── General manager ──
async function overviewView() {
  let body = '', warn = '', bad = [];
  const pairs = BR.flatMap(br => ['PMS', 'AGO'].map(p => [br, p]));
  const [cf, ledgers, checks, allPays, allExps] = await Promise.all([DB.settings(), Promise.all(pairs.map(([br, p]) => DB.ledger(br.id, p))), Promise.all(pairs.map(([br, p]) => DB.check(br.id, p))), DB.payments(), DB.expenses()]);
  for (const [i, [br, p]] of pairs.entries()) {
    const l = ledgers[i], c = checks[i];
    if (c.length) bad.push(`${br.name} ${p}: ${c.join(', ')}`);
    body += `<tr><td><a href="#" onclick="openBranch('${br.id}');return false;">${esc(br.name)}</a></td><td>${p}</td><td class="num">${lit(l.stock)}</td><td class="num">${money(l.expApproved)}</td><td class="num"><b>${money(l.expected)}</b></td><td class="num">${money(l.pending)}</td><td class="num">${money(l.confirmed)}</td></tr>`;
  }
  const pend = [...allPays, ...allExps].filter(x => x.status === 'pending'), od = pend.filter(x => late(x, cf)).length;
  if (pend.length) warn = `<div class="${od ? 'pm-error' : 'pm-warn'}">${pend.length} item${pend.length === 1 ? '' : 's'} waiting for your decision${od ? `, ${od} overdue` : ''}. <a href="#" onclick="showView('queue');return false;">Open approvals</a></div>`;
  return `${bad.length ? `<div class="pm-error">Balance check failed: ${esc(bad.join(' | '))}</div>` : ''}${warn}<div class="card"><div class="card-header"><span class="card-title">Every branch at a glance</span><span><button class="btn btn-outline btn-sm" onclick="exportOverviewPDF()">Export PDF</button> ${S.role === 'gm' ? '<button class="btn btn-outline btn-sm" onclick="limitsModal()">Set limits</button>' : ''}</span></div><div class="table-wrap"><table>
    <thead><tr><th>Branch</th><th>Product</th><th class="num">Stock</th><th class="num">Expenses approved</th><th class="num">Payment expected</th><th class="num">Paid, pending</th><th class="num">Paid, confirmed</th></tr></thead><tbody>${body}</tbody></table></div></div>`;
}
async function queueView() {
  const [cf, allP, allE] = await Promise.all([DB.settings(), DB.payments(), DB.expenses()]);
  const ps = allP.filter(x => x.status === 'pending'), es = allE.filter(x => x.status === 'pending');
  const act = (kind, id, req) => ro() && S.role !== 'gm' ? '' : `<button class="btn btn-primary btn-sm" onclick="doIt(()=>DB.review${kind}(${id},true),'${req ? 'Approved' : 'Confirmed'}')">${req ? 'Approve' : 'Confirm'}</button> <button class="btn btn-outline btn-sm" onclick="rejectModal('${kind}',${id})">Reject</button>`;
  const od = x => late(x, cf) ? ' <span class="badge badge-red">overdue</span>' : '';
  return `<div class="card"><div class="card-header"><span class="card-title">Payments waiting for confirmation</span><span class="badge badge-gray">${ps.length}</span></div><div class="table-wrap"><table>
    <thead><tr><th>Branch</th><th>Product</th><th class="num">Amount</th><th>Date</th><th>Waiting</th><th>Proof</th><th></th></tr></thead><tbody>
    ${ps.map(x => `<tr class="${late(x, cf) ? 'row-late' : ''}"><td>${esc(bName(x.b))}</td><td>${x.p}</td><td class="num">${money(x.amount)}</td><td>${esc(x.date)}</td><td>${days(x.at)}${od(x)}</td><td>${proof(x)}</td><td>${act('Payment', x.id)}</td></tr>`).join('') || empty('Nothing waiting. New payments from managers appear here.')}</tbody></table></div></div>
  <div class="card"><div class="card-header"><span class="card-title">Expenses waiting for approval</span><span class="badge badge-gray">${es.length}</span></div><div class="table-wrap"><table>
    <thead><tr><th>Branch</th><th>Product</th><th>Category</th><th>Description</th><th class="num">Amount</th><th>Receipt</th><th></th></tr></thead><tbody>
    ${es.map(x => `<tr class="${late(x, cf) ? 'row-late' : ''}"><td>${esc(bName(x.b))}</td><td><b>${x.p}</b></td><td>${esc(x.category)}</td><td>${esc(x.desc)}${x.auto ? ' <span class="badge badge-gray">company driver fuel</span>' : ''}${x.request ? ' <span class="badge badge-red">request: not spent yet</span>' : ''}${od(x)}</td><td class="num">${money(x.amount)}</td><td>${proof(x)}</td><td>${act('Expense', x.id, x.request)}</td></tr>`).join('') || empty('Nothing waiting. New expenses from managers appear here.')}</tbody></table></div></div>`;
}

// ── Audit log: every manager activity per branch, laid out like the invoice system's log ──
const AUDIT_ACTIONS = ['SALE', 'SALE_VOID', 'PRICE_CHANGE', 'DELIVERY', 'TANK_CHECK', 'PAYMENT_SUBMIT', 'PAYMENT_CONFIRM', 'PAYMENT_REJECT', 'EXPENSE_ADD', 'EXPENSE_REQUEST', 'EXPENSE_APPROVE', 'EXPENSE_REJECT', 'EXPENSE_CANCEL', 'DRIVER_REPAYMENT', 'DRIVER_REMINDER', 'LIMITS_UPDATE', 'EXPORT', 'SIGN_IN', 'SIGN_OUT', 'LOGIN_FAILED', 'BLOCKED_ATTEMPT'];
const AF = { action: '', branch: '' }, SEEN = { base: 0, read: [] };
const auditScope = () => S.role === 'manager' ? S.branch : AF.branch;
const isNew = a => a.actor !== U.name && a.at > SEEN.base && !SEEN.read.includes(String(a.id));
async function paintAuditBadge() {
  const el = $('auditBadge'); if (!el) return;
  const n = (await DB.trail(S.role === 'manager' ? S.branch : null)).filter(isNew).length;
  el.textContent = n > 99 ? '99+' : n; el.style.display = n ? '' : 'none';
}
async function auditView() {
  const t = await DB.trail(auditScope(), AF.action), n = t.filter(isNew).length, mgr = S.role === 'manager';
  const sel = (arr, cur, fn, all) => `<select class="form-control" style="width:220px" onchange="${fn}(this.value)"><option value="">${all}</option>${arr.map(x => `<option value="${esc(x[0])}" ${x[0] === cur ? 'selected' : ''}>${esc(x[1])}</option>`).join('')}</select>`;
  return `<div class="search-bar">${mgr ? '' : sel(BR.map(x => [x.id, x.name]), AF.branch, 'setAuditFilter', 'All branches').replace('setAuditFilter(', "setAuditFilter('branch',")}
    ${sel(AUDIT_ACTIONS.map(x => [x, x]), AF.action, 'setAuditFilter', 'All actions').replace('setAuditFilter(', "setAuditFilter('action',")}</div>
  <div class="card"><div class="card-header"><span class="card-title">Audit Log — ${esc(auditScope() ? bName(auditScope()) : 'All branches')}</span><span style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
    ${n ? `<span class="badge badge-red">${n} new</span><button class="btn btn-outline btn-sm" onclick="readAllAudit()">Mark all as read</button>` : ''}<button class="btn btn-outline btn-sm" onclick="exportAuditPDF()">Export PDF</button><span class="badge badge-gray">${t.length} shown (latest 400)</span></span></div>
    <div class="table-wrap"><table><thead><tr><th>When (Lagos)</th><th>Who</th><th>Branch</th><th>Area</th><th>Action</th><th>Product</th><th>Details</th></tr></thead><tbody>
    ${t.map(x => `<tr${isNew(x) ? ` class="audit-new" onclick="readAudit(${x.id})" title="Click to mark as read"` : ''}><td style="font-size:.78rem;white-space:nowrap">${when(x.at)}</td><td>${esc(x.actor)}</td><td>${esc(bName(x.b)) || 'All'}</td><td>${esc(x.area)}</td>
      <td><span class="badge ${/VOID|PRICE|BLOCKED|REJECT|CANCEL|LIMITS|REQUEST|FAILED/.test(x.action) ? 'badge-red' : 'badge-gray'}">${esc(x.action)}</span></td><td>${x.p || '—'}</td><td style="font-size:.82rem;min-width:260px">${esc(x.summary)}</td></tr>`).join('') || empty('No activity recorded yet')}
    </tbody></table></div></div>`;
}
function setAuditFilter(k, v) { AF[k] = v; render(); }
function readAudit(id) { SEEN.read.push(String(id)); render(); }
async function readAllAudit() { const t = await DB.trail(S.role === 'manager' ? S.branch : null); SEEN.base = Math.max(0, ...t.map(x => x.at)); SEEN.read = []; render(); }

// ── PDF reports (same html2pdf approach as the invoice system) ──
const PDF_TH = 'padding:7px 8px;text-align:left;font-size:.66rem;text-transform:uppercase;color:#6c757d;background:#f8f9fa;border-bottom:2px solid #dee2e6;white-space:nowrap;';
const PDF_TD = 'padding:6px 8px;font-size:.76rem;border-bottom:1px solid #eee;vertical-align:top;';
const pdfTable = (heads, rows) => `<table style="width:100%;border-collapse:collapse;margin-bottom:18px;"><thead><tr>${heads.map(x => `<th style="${PDF_TH}${x[1] ? 'text-align:right;' : ''}">${x[0]}</th>`).join('')}</tr></thead><tbody>${rows.length ? rows.map(r => `<tr style="page-break-inside:avoid;">${r.map((c, i) => `<td style="${PDF_TD}${heads[i][1] ? 'text-align:right;white-space:nowrap;' : ''}">${c}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${heads.length}" style="${PDF_TD}text-align:center;color:#adb5bd;">Nothing recorded</td></tr>`}</tbody></table>`;
const pdfBlock = (label, val, color) => `<div style="flex:1;background:#f8f9fa;border:1.5px solid #dee2e6;border-radius:8px;padding:12px 14px;"><div style="font-size:.64rem;font-weight:700;color:#adb5bd;text-transform:uppercase;">${label}</div><div style="font-size:1.2rem;font-weight:800;${color ? 'color:' + color + ';' : ''}">${val}</div></div>`;
const pdfH3 = t => `<h3 style="font-size:.95rem;margin:0 0 8px;">${t}</h3>`;
const pdfPage = (title, sub, body) => `<div style="font-family:'DM Sans',Arial,sans-serif;width:1180px;color:#212529;background:#fff;padding:6px;">
  <div style="background:#D0021B;color:white;padding:22px 26px;border-radius:10px;margin-bottom:20px;"><div style="font-size:1.3rem;font-weight:800;">${esc(title)}</div>
  <div style="opacity:.9;font-size:.85rem;margin-top:4px;">${esc(sub)}</div><div style="opacity:.8;font-size:.75rem;margin-top:3px;">Generated ${esc(when(Date.now()))} by ${esc(U.name)}</div></div>${body}
  <div style="text-align:center;font-size:.72rem;color:#adb5bd;border-top:1px solid #dee2e6;padding-top:12px;">Every figure is calculated from the recorded entries. Voided and cancelled items stay in the audit log.</div></div>`;
function pdfOut(filename, html) {
  const overlay = document.createElement('div');
  overlay.style.cssText = 'position:fixed;top:0;left:0;width:100vw;height:100vh;background:white;z-index:99999;overflow:auto;display:flex;justify-content:flex-start;padding:20px;';
  overlay.innerHTML = html; document.body.appendChild(overlay);
  toast('Generating PDF…', 'success');
  setTimeout(() => {
    if (typeof html2pdf === 'undefined') { overlay.remove(); toast('The PDF tool did not load. Check your internet connection, refresh the page and try again.', 'error'); return; }
    html2pdf().set({ margin: [6, 6], filename, image: { type: 'jpeg', quality: 0.95 }, html2canvas: { scale: 2, backgroundColor: '#ffffff', logging: false, windowWidth: 1250, scrollX: 0, scrollY: 0 }, jsPDF: { unit: 'mm', format: 'a4', orientation: 'landscape' }, pagebreak: { mode: ['css', 'legacy'] } })
      .from(overlay.firstElementChild).save()
      .then(() => { overlay.remove(); toast('PDF downloaded', 'success'); })
      .catch(err => { overlay.remove(); toast('PDF failed: ' + ((err && err.message) || err || 'unknown error'), 'error'); });
  }, 600);
}
const slug = t => String(t).replace(/[^A-Za-z0-9]+/g, '-');
// Branch report: ledgers, payments, expenses, company drivers' fuel and outside drivers' credit
async function exportPDF() {
  const b = S.branch, br = BR.find(x => x.id === b);
  const lg = { PMS: await DB.ledger(b, 'PMS'), AGO: await DB.ledger(b, 'AGO') };
  const chk = [...(await DB.check(b, 'PMS')), ...(await DB.check(b, 'AGO'))];
  const pays = await DB.payments(b), ex = await DB.expenses(b), cfuel = await DB.companyFuel(b), dr = await DB.drivers(b), held = await DB.cashHeld(b);
  const exp = p => lg[p].expected < 0 ? ['Credit ' + p + ' (overpaid or overspent)', money(-lg[p].expected), '#1a7a3c'] : ['Still to send ' + p, money(lg[p].expected), '#D0021B'];
  const section = p => { const l = lg[p]; return pdfH3(PNAME[p] + ': sold, expenses and what is left to send')
    + pdfTable([['Reconciliation'], ['Amount', 1]], [['Cash sales', money(l.cashValue)], ['Credit sales (outside drivers)', money(l.creditValue)], ['Company driver fuel', money(l.companyValue)],
      ['<b>Sold: total value of fuel that left the tank</b>', '<b>' + money(l.salesValue) + '</b>'], ['Less: approved ' + p + ' expenses (salaries, repairs and so on)', neg(l.otherApproved)], ['Less: approved company driver fuel', neg(l.fuelApproved)],
      ['Less: payments sent to the company', neg(l.paidAll)], [l.expected < 0 ? '<b>Credit with the company</b>' : '<b>Still to send to the company</b>', '<b>' + money(Math.abs(l.expected)) + '</b>'], ['Expenses waiting for approval (not deducted)', money(l.expPending)]])
    + pdfH3(PNAME[p] + ' ledger') + pdfTable([['Row'], ['Stock', 1], ['Price/L', 1], ['Cash', 1], ['Credit', 1], ['Company fuel', 1], ['Value', 1], ['Less: approved expenses', 1], ['Paid', 1], ['Balance', 1], ['Payment expected', 1]],
      l.rows.map(r => [r.n + (r.open ? ' (open)' : ''), lit(r.stock), money(r.price), lit(r.cash), lit(r.credit), lit(r.company), money(r.value), money(r.covered), money(r.paid), money(r.bal), '<b>' + money(r.run) + '</b>']))
    + pdfH3(PNAME[p] + ' expenses') + pdfTable([['Category'], ['Description'], ['Amount', 1], ['Status'], ['Receipt'], ['Note']], ex.filter(x => x.p === p).map(x => [esc(x.category), esc(x.desc), money(x.amount), x.status, x.auto ? 'From a sale' : esc(x.file ? x.file.name : ''), esc(x.reason || '')])); };
  const body = (chk.length ? `<div style="background:#fff0f0;border:1.5px solid #D0021B;border-radius:8px;padding:10px 14px;margin-bottom:16px;color:#D0021B;font-weight:600;">Balance check failed: ${esc(chk.join('; '))}</div>` : '')
    + `<div style="display:flex;gap:12px;margin-bottom:20px;">${pdfBlock(...exp('PMS'))}${pdfBlock(...exp('AGO'))}${pdfBlock('PMS stock', lit(lg.PMS.stock))}${pdfBlock('AGO stock', lit(lg.AGO.stock))}${pdfBlock('Cash held, not remitted', money(held), held > 0 ? '#D0021B' : '')}</div>`
    + section('PMS') + section('AGO')
    + pdfH3('Payments to the company') + pdfTable([['Date'], ['Product'], ['Amount', 1], ['Status'], ['Proof'], ['Note']], pays.map(x => [esc(x.date), x.p, money(x.amount), x.status, esc(x.file ? x.file.name : ''), esc(x.reason || '')]))
    + pdfH3("Company drivers' fuel (an expense on its product)") + pdfTable([['Driver'], ['PMS taken', 1], ['AGO taken', 1], ['Total value', 1], ['Approved', 1], ['Pending', 1], ['Rejected', 1]], cfuel.map(d => [esc(d.name), lit(d.PMS.cl), lit(d.AGO.cl), money(d.PMS.value + d.AGO.value), money(d.approved), money(d.pending), money(d.rejected)]))
    + pdfH3("Outside drivers' credit") + pdfTable([['Driver'], ['PMS value', 1], ['AGO value', 1], ['Repaid', 1], ['Owed', 1], ['Oldest debt']], dr.map(d => [esc(d.name), money(d.PMS.value), money(d.AGO.value), money(d.repaid), '<b>' + money(d.owed) + '</b>', d.oldestDays === null ? '—' : d.oldestDays + ' days']));
  await DB.note({ b, action: 'EXPORT', summary: 'Downloaded the PDF report' });
  pdfOut(`${slug(br.name)}-Report-${today()}.pdf`, pdfPage(br.name, br.code + ' — Fuel Management Report', body));
}
async function exportAuditPDF() {
  const scope = auditScope(), t = await DB.trail(scope, AF.action);
  const body = pdfTable([['When (Lagos)'], ['Who'], ['Branch'], ['Area'], ['Action'], ['Product'], ['Details']], t.map(x => [when(x.at), esc(x.actor), esc(bName(x.b)) || 'All', esc(x.area), '<b>' + esc(x.action) + '</b>', x.p || '—', esc(x.summary)]));
  await DB.note({ b: scope || null, action: 'EXPORT', summary: 'Downloaded the audit log as PDF' });
  pdfOut(`Kaisan-Audit-Log-${today()}.pdf`, pdfPage('Audit Log — ' + (scope ? bName(scope) : 'All branches'), (AF.action || 'All actions') + ' · latest ' + t.length + ' entries', body));
}
async function exportOverviewPDF() {
  const rows = [];
  for (const br of BR) for (const p of ['PMS', 'AGO']) { const l = await DB.ledger(br.id, p); rows.push([esc(br.name), p, lit(l.stock), '<b>' + money(l.expected) + '</b>', money(l.pending), money(l.confirmed), money(l.expApproved)]); }
  await DB.note({ b: null, action: 'EXPORT', summary: 'Downloaded the all-branches PDF' });
  pdfOut(`Kaisan-All-Branches-${today()}.pdf`, pdfPage('All branches', 'Fuel Management Overview', pdfTable([['Branch'], ['Product'], ['Stock', 1], ['Payment expected', 1], ['Paid, pending', 1], ['Paid, confirmed', 1], ['Expenses approved', 1]], rows)));
}

// ── Developer: branches, staff accounts, proof storage ──
let STAFF = [];
const ROLE_LABEL = { manager: 'Branch manager', gm: 'General manager', dev: 'Developer' };
async function setupView() {
  const [st, staff] = await Promise.all([DB.storage(), DB.staff()]);
  STAFF = staff;
  const mgrs = id => staff.filter(x => x.role === 'manager' && x.branch === id);
  const branchRows = BR.map(b => `<tr><td>${esc(b.code)}</td><td>${esc(b.name)}</td><td>${mgrs(b.id).map(x => esc(x.name)).join(', ') || '<span class="text-gray">No manager yet</span>'}</td>
    <td><button class="btn btn-outline btn-sm" onclick="branchEditModal('${esc(b.id)}')">Edit</button> <button class="btn btn-outline btn-sm" onclick="branchDeleteModal('${esc(b.id)}')">Delete</button></td></tr>`).join('');
  const staffRows = staff.map(x => `<tr><td>${esc(x.name)}</td><td><b>${esc(x.username)}</b></td><td>${ROLE_LABEL[x.role] || esc(x.role)}</td><td>${esc(bName(x.branch)) || 'All branches'}</td>
    <td><span class="badge ${x.active ? 'badge-green' : 'badge-red'}">${x.active ? 'active' : 'disabled'}</span></td>
    <td><button class="btn btn-outline btn-sm" onclick="userEditModal('${x.id}')">Edit</button> <button class="btn btn-outline btn-sm" onclick="resetModal('${x.id}','${esc(x.username)}')">Reset password</button>${x.id === U.id ? '' : ` <button class="btn btn-outline btn-sm" onclick="activeModal('${x.id}','${esc(x.username)}',${!x.active})">${x.active ? 'Disable' : 'Enable'}</button> <button class="btn btn-outline btn-sm" onclick="userDeleteModal('${x.id}','${esc(x.username)}')">Delete</button>`}</td></tr>`).join('');
  return `<div class="card"><div class="card-header"><span class="card-title">Branches</span><button class="btn btn-primary btn-sm" onclick="branchModal()">Add branch</button></div><div class="table-wrap"><table>
    <thead><tr><th>Code</th><th>Branch</th><th>Manager</th><th></th></tr></thead><tbody>${branchRows || empty('No branches yet')}</tbody></table></div></div>
  <div class="card"><div class="card-header"><span class="card-title">Staff accounts</span><button class="btn btn-primary btn-sm" onclick="staffModal()">Add staff account</button></div><div class="table-wrap"><table>
    <thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Branch</th><th>Status</th><th></th></tr></thead><tbody>${staffRows || empty('No accounts yet')}</tbody></table></div></div>
  <div class="card"><div class="card-header"><span class="card-title">Proof storage</span></div><div class="card-body"><div class="stats-grid">
    ${stat('Proofs stored', st.count)}${stat('Space used', kb(st.bytes))}${stat('Average per proof', kb(st.avg))}${stat('Room in 1 GB', '≈ ' + Number(st.perGb).toLocaleString() + ' proofs')}</div>
    <div class="pm-hint">Photos are shrunk to about 100 KB (1,200 px at most) before saving and kept in private Supabase Storage, not in the database tables.</div></div></div>
  <div class="prices-note" style="margin-top:16px;">Developer accounts create branches, branch managers and the general manager. No sales, payment or expense figures are shown on this screen.</div>`;
}
const genPassword = () => {   // 12 characters, no look-alikes (0/O, 1/l/I)
  const set = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789', a = new Uint8Array(12); crypto.getRandomValues(a);
  return Array.from(a, x => set[x % set.length]).join('');
};
function fillPassword(id) { $(id).value = genPassword(); }
const pwField = id => field('Password * (at least 8 characters)', `<div style="display:flex;gap:8px;"><input id="${id}" class="form-control" autocomplete="off" spellcheck="false" style="flex:1"><button type="button" class="btn btn-outline btn-sm" onclick="fillPassword('${id}')">Generate</button></div>`, 'Give it to the staff member. They are not shown it again.');
function branchModal() {
  showModal('Add branch', `<div class="form-grid">${field('Branch name *', '<input id="b_n" class="form-control" placeholder="e.g. Kaisan Abuja">')}${field('Branch code *', '<input id="b_c" class="form-control" placeholder="e.g. ABJ01" autocapitalize="characters">')}</div>`, foot('Add branch', 'branchSave()'));
}
async function branchSave() {
  await doIt(async () => {
    const name = v('b_n').trim(), code = v('b_c').trim().toUpperCase();
    if (!name || !code) throw new Error('Enter the branch name and the code.');
    const id = name.toLowerCase().replace(/^kaisan\s+/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    if (id.length < 2) throw new Error('The branch name needs at least 2 letters or numbers.');
    await DB.createBranch({ id, code, name }); await loadBranches();
  }, 'Branch added');
}
function staffModal() {
  showModal('Add staff account', `<div class="form-grid">${field('Full name *', '<input id="u_n" class="form-control" placeholder="e.g. Musa Ibrahim">')}${field('Username *', '<input id="u_u" class="form-control" placeholder="e.g. manager.abuja" autocapitalize="none" spellcheck="false">', 'Lowercase letters, numbers, dots or dashes. At least 3 characters.')}</div>
    <div class="form-grid">${field('Role *', '<select id="u_r" class="form-control" onchange="staffRole()"><option value="manager">Branch manager</option><option value="gm">General manager</option></select>')}
    <div id="u_bw">${field('Branch *', `<select id="u_b" class="form-control">${BR.map(b => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join('')}</select>`)}</div></div>${pwField('u_p')}`, foot('Create account', 'staffSave()'));
}
function staffRole() { $('u_bw').style.display = v('u_r') === 'manager' ? '' : 'none'; }
async function staffSave() {
  await doIt(async () => {
    const role = v('u_r'), username = v('u_u').trim().toLowerCase();
    if (!v('u_n').trim() || !username) throw new Error('Enter the full name and the username.');
    if (!/^[a-z0-9._-]{3,40}$/.test(username)) throw new Error('The username can use lowercase letters, numbers, dots and dashes only (3 to 40 characters).');
    await DB.createUser({ username, full_name: v('u_n').trim(), role, branch_id: role === 'manager' ? v('u_b') : null, password: v('u_p') });
  }, 'Account created');
}
function resetModal(id, username) {
  showModal('Reset password', `<div class="pm-info">Set a new password for <b>${esc(username)}</b>.</div>${pwField('u_p')}`, foot('Reset password', `doIt(()=>DB.resetPassword('${id}',v('u_p')),'Password reset')`));
}
function branchEditModal(id) {
  const b = BR.find(x => x.id === id); if (!b) return;
  showModal('Edit branch', `<div class="form-grid">${field('Branch name *', `<input id="b_n" class="form-control" value="${esc(b.name)}">`)}${field('Branch code *', `<input id="b_c" class="form-control" value="${esc(b.code)}" autocapitalize="characters">`)}</div>
    <div class="pm-hint">Past records and the audit log keep showing the branch under its new name.</div>`, foot('Save changes', `doIt(async()=>{await DB.updateBranch({id:'${esc(id)}',code:v('b_c').trim(),name:v('b_n').trim()});await loadBranches();},'Branch updated')`));
}
async function branchDeleteModal(id) {
  const b = BR.find(x => x.id === id); if (!b) return;
  let c; try { c = await DB.branchCounts(id); } catch (e) { return toast(e.message, 'error'); }
  const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
  showModal('Delete branch', `<div class="pm-error"><b>This cannot be undone.</b> Deleting <b>${esc(b.name)}</b> permanently removes ${n(c.sales, 'sale', 'sales')}, ${n(c.payments, 'payment', 'payments')}, ${n(c.expenses, 'expense', 'expenses')}, its stock and prices, its proof files and ${n(c.staff, 'staff account', 'staff accounts')}.</div>
    <div class="pm-info">The audit log keeps its old lines about this branch (it can never be edited), and a new line records who deleted it.</div>
    ${field(`Type the branch code <b>${esc(b.code)}</b> to confirm *`, '<input id="d_c" class="form-control" autocomplete="off" autocapitalize="characters">')}`,
    footDanger('Delete branch permanently', `branchDelete('${esc(id)}')`));
}
async function branchDelete(id) {
  await doIt(async () => {
    await DB.deleteBranch(id, v('d_c'));
    await loadBranches();
    if (S.branch === id || !BR.some(x => x.id === S.branch)) { S.branch = (BR[0] && BR[0].id) || ''; $('branchSwitch').value = S.branch; }
  }, 'Branch deleted');
}
function userEditModal(id) {
  const x = STAFF.find(s => s.id === id); if (!x) return;
  const branchPick = x.role === 'manager' ? field('Branch', `<select id="u_b" class="form-control">${BR.map(b => `<option value="${esc(b.id)}"${b.id === x.branch ? ' selected' : ''}>${esc(b.name)}</option>`).join('')}</select>`) : '';
  showModal('Edit account — ' + x.username, `<div class="form-grid">${field('Full name *', `<input id="u_n" class="form-control" value="${esc(x.name)}">`)}${branchPick}</div>
    <div class="pm-hint">The username is the login and cannot be changed. To change it, create a new account.</div>`,
    foot('Save changes', `doIt(()=>DB.updateUser({user_id:'${x.id}',full_name:v('u_n').trim(),branch_id:${x.role === 'manager' ? "v('u_b')" : 'null'}}),'Account updated')`));
}
function userDeleteModal(id, username) {
  showModal('Delete account', `<div class="pm-error">Delete <b>${esc(username)}</b> permanently? They can never sign in again. If this person has recorded sales, payments or approvals the delete is refused, and you should disable the account instead.</div>`,
    footDanger('Delete account', `doIt(()=>DB.deleteUser('${id}'),'Account deleted')`));
}
function activeModal(id, username, active) {
  showModal(active ? 'Enable account' : 'Disable account', `<div class="${active ? 'pm-info' : 'pm-warn'}">${active ? `<b>${esc(username)}</b> will be able to sign in again.` : `<b>${esc(username)}</b> will be signed out and cannot sign in until you enable the account again. Their records stay.`}</div>`,
    foot(active ? 'Enable' : 'Disable', `doIt(()=>DB.setActive('${id}',${active}),'${active ? 'Account enabled' : 'Account disabled'}')`));
}

// ── proof files: photos are shrunk to about 100 KB so storage lasts ──
const PROOF_TARGET = 100 * 1024, PROOF_MAX_PDF = 600 * 1024;
const readAsDataURL = b => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(new Error('Could not read the file.')); r.readAsDataURL(b); });
async function compressImage(file) {
  const im = await new Promise((ok, no) => { const url = URL.createObjectURL(file), i = new Image(); i.onload = () => { URL.revokeObjectURL(url); ok(i); }; i.onerror = () => { URL.revokeObjectURL(url); no(new Error('Could not read this image. Try a screenshot or a different photo.')); }; i.src = url; });
  let edge = 1200, q = 0.55, blob;
  for (let n = 0; n < 14; n++) {                                  // lower quality first, then make it smaller, until it fits
    const sc = Math.min(1, edge / Math.max(im.naturalWidth, im.naturalHeight)), w = Math.max(1, Math.round(im.naturalWidth * sc)), h = Math.max(1, Math.round(im.naturalHeight * sc));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(im, 0, 0, w, h);
    blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', q));
    if (blob.size <= PROOF_TARGET || (edge <= 700 && q <= 0.4)) break;
    if (q > 0.4) q = Math.round((q - 0.05) * 100) / 100; else edge = Math.round(edge * 0.85);
  }
  return blob.size >= file.size && file.type === 'image/jpeg' ? file : blob;   // never end up bigger than the original
}
async function readProof(id) {
  const file = $(id) && $(id).files[0];
  if (!file) return null;
  if (file.type === 'application/pdf') {
    if (file.size > PROOF_MAX_PDF) throw new Error(`This PDF is ${kb(file.size)}. PDFs cannot be shrunk here, so send a screenshot or photo of the slip instead, or a PDF under ${kb(PROOF_MAX_PDF)}.`);
    return { name: file.name, type: file.type, size: file.size, data: await readAsDataURL(file) };
  }
  if (!file.type.startsWith('image/')) throw new Error('Attach a photo (JPG or PNG) or a PDF.');
  const out = await compressImage(file);
  if (out !== file) toast(`Photo shrunk from ${kb(file.size)} to ${kb(out.size)}`);
  return { name: out === file ? file.name : file.name.replace(/\.[^.]+$/, '') + '.jpg', type: out.type, size: out.size, data: await readAsDataURL(out) };
}
async function viewProof(kind, id) {
  let f; try { f = await DB.proofFile(kind, id); } catch (e) { return toast(e.message, 'error'); }
  const close = '<button class="btn btn-outline btn-sm" onclick="closeModal()">Close</button>';
  if (f.type === 'application/pdf') {
    return showModal('Proof — ' + f.name, `<div class="pm-info">PDF, ${kb(f.size)}</div>`, `<a class="btn btn-primary btn-sm" href="${f.url}" target="_blank" rel="noopener">Open PDF</a> <a class="btn btn-outline btn-sm" href="${f.url}" download="${esc(f.name)}">Download</a> ${close}`);
  }
  showModal('Proof — ' + f.name, `<img src="${f.url}" alt="Proof" style="max-width:100%;border-radius:8px;display:block;margin:0 auto;"><div class="pm-hint" style="text-align:center;margin-top:8px;">${kb(f.size)}</div>`,
    `<a class="btn btn-primary btn-sm" href="${f.url}" download="${esc(f.name)}">Download</a> ${close}`);
}

// ── dialogs ──
function showModal(title, body, footer) {
  $('modalTitle').textContent = title; $('modalBody').innerHTML = '<div id="pm_error" class="pm-error" style="display:none"></div>' + body;
  $('modalFooter').innerHTML = footer; $('modal').classList.add('active');
}
function closeModal() { $('modal').classList.remove('active'); }
const foot = (label, fn) => `<button class="btn btn-primary btn-sm" onclick="${fn}">${label}</button><button class="btn btn-outline btn-sm" onclick="closeModal()">Cancel</button>`;
const footDanger = (label, fn) => `<button class="btn btn-danger btn-sm" onclick="${fn}">${label}</button><button class="btn btn-outline btn-sm" onclick="closeModal()">Cancel</button>`;
const field = (label, input, hint) => `<div class="form-group"><label>${label}</label>${input}${hint ? `<div class="pm-hint">${hint}</div>` : ''}</div>`;
const num = (id, ph) => `<input type="number" id="${id}" class="form-control mono-input" placeholder="${ph || ''}" min="0" step="any" inputmode="decimal">`;
let busy = false;
async function doIt(fn, okMsg) {
  if (busy) return; busy = true;
  try { await fn(); closeModal(); toast(okMsg); render(); }
  catch (e) { const el = $('pm_error'); if ($('modal').classList.contains('active') && el) { el.textContent = e.message; el.style.display = 'block'; } else toast(e.message, 'error'); }
  finally { busy = false; }
}
const v = id => $(id).value;
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(new Date());   // Lagos date, matches the server check

function saleModal() {
  showModal('Record sale — ' + PNAME[cur.p],
    `<div class="pm-info">Sold at <b>${money(cur.lg.price)}</b> per litre. ${lit(cur.lg.stock)} in the tank.</div>
    <div class="form-grid">${field('Litres sold', num('s_l', '0.00').replace('<input', '<input oninput="saleCalc()"'))}
    ${field('Sale type', '<select id="s_t" class="form-control" onchange="saleCalc()"><option value="cash">Cash</option><option value="credit">Credit (outside driver)</option><option value="company">Company driver fuel (company expense)</option></select>')}</div>
    <div id="s_credit" style="display:none"><div class="form-grid">
      ${field('Driver name', '<input id="s_d" class="form-control" placeholder="Type a name" autocomplete="off">', 'Capitals and extra spaces do not matter.')}
      <div id="s_phw">${field('Driver phone', '<input id="s_ph" class="form-control" inputmode="tel" placeholder="08012345678">', 'Used to send a reminder if the driver does not pay.')}</div></div>
      <div id="s_note" class="pm-hint"></div></div>
    <div class="litres-box"><span>Value of this sale</span><b id="s_val">₦0</b></div>`,
    foot('Save sale', `doIt(()=>DB.sale({b:S.branch,p:cur.p,cl:toUnits(v('s_l')),type:v('s_t'),driver:v('s_d'),phone:v('s_ph')}),'Sale recorded')`));
}
function saleCalc() {
  const t = v('s_t');
  $('s_credit').style.display = t === 'cash' ? 'none' : 'block';
  $('s_phw').style.display = t === 'credit' ? '' : 'none';
  $('s_note').textContent = t === 'company' ? 'Not collected from the driver. It is recorded as a company expense and waits for the GM to approve it. Until then it still counts in payment expected.' : '';
  $('s_val').textContent = money(Math.round((toUnits(v('s_l')) || 0) * cur.lg.price / 100));
}
function priceModal() {
  showModal('Change price — ' + PNAME[cur.p], `<div class="pm-warn">Sales made so far stay at the old price. Unsold litres move to a new row at the new price.</div>${field('New price per litre (₦)', num('n_p', 'e.g. 980.50'), 'Kobo allowed, such as 1,049.50')}`,
    foot('Change price', `doIt(()=>DB.changePrice(S.branch,cur.p,toUnits(v('n_p'))),'Price changed')`));
}
function deliveryModal() {
  showModal('Record delivery — ' + PNAME[cur.p], `${field('Litres delivered', num('d_l', '0.00'))}${field('New price per litre (₦)', num('d_p', 'Leave empty to keep ' + money(cur.lg.price)), 'Leave empty to keep the current price. Required for the first delivery of a product.')}`,
    foot('Save delivery', `doIt(()=>DB.delivery(S.branch,cur.p,toUnits(v('d_l')),v('d_p')?toUnits(v('d_p')):0),'Delivery recorded')`));
}
function tankModal() {
  showModal('Tank check — ' + PNAME[cur.p], `<div class="pm-info">The system figure is <b>${lit(cur.lg.stock)}</b>. Stock is reset to what you measure, and the difference is recorded as a loss or gain.</div>${field('Litres measured in the tank', num('t_l', '0.00'))}`,
    foot('Save tank check', `tankSave()`));
}
async function tankSave() {
  let d; await doIt(async () => { d = await DB.tankCheck(S.branch, cur.p, toUnits(v('t_l'))); }, 'Tank check saved');
  if (d) toast(d === 0 ? 'No variance' : (d < 0 ? 'Loss of ' : 'Gain of ') + lit(Math.abs(d)), d < 0 ? 'error' : 'success');
}
async function payModal() {
  const h = await DB.heldReps(S.branch);
  showModal('Submit payment — ' + PNAME[cur.p], `<div class="pm-info">This payment covers ${PNAME[cur.p]} only. If one transfer covers both products, submit two payments with the same slip.</div>
    <div class="form-grid">${field('Amount paid (₦)', num('p_a', '0.00'))}${field('Date', `<input type="date" id="p_d" class="form-control" value="${today()}" max="${today()}">`)}</div>
    ${field('Transfer slip *', '<input type="file" id="p_f" class="form-control" accept="image/*,.pdf">', 'Required. Photos are shrunk to about 100 KB automatically. PDFs must be under 600 KB.')}
    ${h.length ? '<div class="section-divider"><span>Driver repayments in this transfer</span></div>' + h.map(x => `<label class="pm-check"><input type="checkbox" class="rp" value="${x.id}"> ${esc(x.name)}: ${money(x.amount)}</label>`).join('') + '<div class="pm-hint">Tick the cash repayments that are part of this transfer. The GM confirms them with the payment.</div>' : ''}`,
    foot('Submit payment', `doIt(async()=>DB.submitPayment({b:S.branch,p:cur.p,amount:toUnits(v('p_a')),date:v('p_d'),file:await readProof('p_f'),repIds:[...document.querySelectorAll('.rp:checked')].map(e=>+e.value)}),'Payment submitted, waiting for the GM')`));
}
async function expenseModal(p) {
  const cf = await DB.settings(), cats = ['Salaries', 'Repairs & maintenance', 'Materials', 'Utilities', 'Transport', 'Other'];
  showModal('Record expense', `<div class="pm-warn">Receipts are required above ${money(cf.receiptAbove)}, except salaries. Above ${money(cf.approvalAbove)} this becomes a request: do not spend until the GM approves.</div>
    ${field('Product the money was spent on *', `<select id="e_p" class="form-control"><option value="">Choose a product</option><option value="PMS"${p === 'PMS' ? ' selected' : ''}>Petrol (PMS)</option><option value="AGO"${p === 'AGO' ? ' selected' : ''}>Diesel (AGO)</option></select>`, 'Once the GM approves, it comes off this product\'s balance only. If one expense covers both products, record it twice with each product\'s share.')}
    <div class="form-grid">${field('Category', `<select id="e_c" class="form-control">${cats.map(c => `<option>${c}</option>`).join('')}</select>`)}${field('Amount (₦)', num('e_a', '0.00'))}</div>
    ${field('Description', '<input id="e_d" class="form-control" placeholder="e.g. Cement for the wall">')}${field('Receipt', '<input type="file" id="e_f" class="form-control" accept="image/*,.pdf">', 'Optional for small amounts and salaries. Photos are shrunk automatically.')}`,
    foot('Save expense', `doIt(async()=>DB.addExpense({b:S.branch,p:v('e_p'),category:v('e_c'),desc:v('e_d'),amount:toUnits(v('e_a')),file:await readProof('e_f')}),'Expense recorded, waiting for the GM')`));
}
function voidModal(id) {
  showModal('Void sale', `<div class="pm-warn">The litres go back into the tank and the value comes off the ledger. The sale stays in the list, marked voided, and the audit log records your reason.</div>${field('Reason *', '<input id="v_r" class="form-control" placeholder="e.g. Typed 500 instead of 50 litres">')}`,
    foot('Void sale', `doIt(()=>DB.voidSale(${id},v('v_r')),'Sale voided')`));
}
function repayModal(key) {
  showModal('Record driver repayment', `<div class="pm-info">The driver owes less, but payment expected to the company does not change. The cash counts as held until you include it in a payment.</div>${field('Amount repaid (₦)', num('r_a', '0.00'))}`,
    foot('Save repayment', `doIt(()=>DB.repay({b:S.branch,key:${esc(JSON.stringify(key))},amount:toUnits(v('r_a'))}),'Repayment recorded')`));
}
function limitsModal() {
  DB.settings().then(c => showModal('Limits', `<div class="pm-info">These apply to every branch straight away.</div><div class="form-grid">
    ${field('Receipt required above (₦)', num('l_r', '').replace('<input', `<input value="${c.receiptAbove / 100}"`))}${field('Approve before spending above (₦)', num('l_a', '').replace('<input', `<input value="${c.approvalAbove / 100}"`))}
${field('Pending is overdue after (days)', num('l_d', '').replace('<input', `<input value="${c.overdueDays}"`))}</div>`,
    foot('Save limits', `doIt(()=>DB.setSettings({receiptAbove:toUnits(v('l_r')),approvalAbove:toUnits(v('l_a')),overdueDays:parseFloat(v('l_d')),creditDays:${c.creditDays}}),'Limits saved')`)));
}
function rejectModal(kind, id) {
  showModal('Reject ' + kind.toLowerCase(), field('Reason *', '<input id="r_r" class="form-control" placeholder="Tell the manager what to fix">'),
    foot('Reject', `doIt(()=>DB.review${kind}(${id},false,v('r_r')),'Rejected')`));
}

Object.assign(window, { branchEditModal, branchDeleteModal, branchDelete, userEditModal, userDeleteModal, branchModal, branchSave, staffModal, staffRole, staffSave, resetModal, activeModal, fillPassword, viewProof, doLogin, doLogout, setAuditFilter, readAudit, readAllAudit, exportPDF, exportAuditPDF, exportOverviewPDF, voidModal, repayModal, limitsModal, openBranch, setRole, setBranch, showView, openSidebar, closeSidebar, closeModal, saleModal, saleCalc, priceModal, deliveryModal, tankModal, tankSave, payModal, expenseModal, rejectModal, doIt, toUnits, v });
document.addEventListener('DOMContentLoaded', init);
