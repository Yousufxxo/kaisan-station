// ════════════════════════════════════════════════════════════════
//  DB: Supabase data layer. Same functions the screens already call.
//  Money = whole kobo, litres = whole centilitres. All sums are calculated by the database.
//  Security lives in the database (row-level security and the fuel_* functions), not in this file:
//  hiding a button here never protects anything, the database re-checks role, branch and every rule.
//  Nothing is deleted: wrong sales are voided, wrong expenses cancelled, every action is logged.
// ════════════════════════════════════════════════════════════════
(function (g) {
  'use strict';
  const CFG = g.KAISAN_CONFIG || {};
  const DOMAIN = String(CFG.LOGIN_DOMAIN || 'staff.kaisanoilandgas.com').trim().toLowerCase();
  const configured = !!(CFG.SUPABASE_URL && CFG.SUPABASE_KEY && g.supabase && g.supabase.createClient);

  // Errors we raise ourselves (or the database refuses on purpose) are marked "refused" so they are written to the audit log.
  const fail = m => { const e = new Error(m); e.refused = true; throw e; };
  const NOT_CONNECTED = 'The app is not connected to Supabase yet. Fill in config.js with your Project URL and publishable key.';

  let sb = null;
  if (configured) {
    let store; try { store = g.sessionStorage; } catch (e) { store = undefined; }   // sign-in ends when the tab closes, like the demo
    sb = g.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storage: store }
    });
  }
  let me = null;   // the signed-in user: { id, username, name, role, branch }

  // ── small helpers ──
  const ms = t => (t ? Date.parse(t) : 0);
  const M = k => '₦' + (k / 100).toLocaleString('en-NG', { minimumFractionDigits: k % 100 ? 2 : 0, maximumFractionDigits: 2 });
  const int = v => {                                   // whole numbers only, small enough to stay exact
    if (v == null || (typeof v === 'number' && Number.isNaN(v))) return null;
    if (!Number.isSafeInteger(v)) fail('That number is not valid or is too large. Check it.');
    return v;
  };
  const friendly = e => {
    if (!e) return 'Something went wrong. Please try again.';
    if (e.code === 'P0001') return e.message;                                   // a rule in the database said no; its message is written for people
    const m = String(e.message || '');
    if (e.code === '42501') return 'Your account is not allowed to do that.';
    if (/failed to fetch|networkerror|load failed|network request/i.test(m)) return 'Could not reach the server. Check your internet connection and try again.';
    if (e.code === 'PGRST301' || e.status === 401 || /jwt|not authenticated/i.test(m)) return 'Your session has expired. Please sign out and sign in again.';
    console.error(e);
    return 'Something went wrong. Please try again.';
  };
  const wrap = e => { const x = new Error(friendly(e)); x.refused = !!e && e.code === 'P0001'; return x; };
  const need = () => { if (!configured) fail(NOT_CONNECTED); if (!me) fail('Please sign in.'); };
  const own = b => { if (me && me.role === 'manager' && b !== me.branch) fail('You can only work on your own branch.'); };
  async function rpc(name, args) {
    const { data, error } = await sb.rpc(name, args || {});
    if (error) throw wrap(error);
    return data;
  }
  async function sel(query) {
    const { data, error } = await query;
    if (error) throw wrap(error);
    return data;
  }
  const rid = () => { const a = new Uint8Array(16); g.crypto.getRandomValues(a); return Array.from(a, x => x.toString(16).padStart(2, '0')).join(''); };

  // ── proof files (Supabase Storage, private bucket "proofs", folder = branch id) ──
  const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'application/pdf': 'pdf' };
  const toBlob = f => {
    const bin = atob(String(f.data).split(',')[1] || ''), arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: f.type });
  };
  async function upload(b, f) {
    if (!f) return null;
    if (!EXT[f.type]) fail('Attach a photo (JPG or PNG) or a PDF.');
    const blob = toBlob(f);
    if (blob.size > 2 * 1024 * 1024) fail('That file is too large. Photos are shrunk automatically, so try a screenshot or a smaller PDF.');
    const path = b + '/' + rid() + '.' + EXT[f.type];
    const { error } = await sb.storage.from('proofs').upload(path, blob, { contentType: f.type, upsert: false, cacheControl: '3600' });
    if (error) { console.error(error); fail('The proof file could not be uploaded. Check your connection and try again.'); }
    return { path, name: String(f.name || 'proof'), type: f.type, size: blob.size };
  }
  const fileOf = (path, name, type, size) => (path ? { path, name: name || 'proof', type: type || '', size: size || 0 } : null);

  // ── people ──
  async function loadMe(user) {
    const { data, error } = await sb.from('profiles').select('username, full_name, role, branch_id, active').eq('id', user.id).maybeSingle();
    if (error) throw wrap(error);
    if (!data || !data.active) return null;
    return { id: user.id, username: data.username, name: data.full_name, role: data.role, branch: data.branch_id };
  }
  async function manage(body) {                       // the manage-users Edge Function: developer only, checked again on the server
    need();
    if (me.role !== 'dev') fail('Only the developer can do this.');
    const { data, error } = await sb.functions.invoke('manage-users', { body });
    if (error) {
      let msg = ''; try { msg = (await error.context.json()).error; } catch (e) { /* not json */ }
      fail(msg || 'Could not reach the user-management function. Check that it is deployed and the LOGIN_DOMAIN secret is set.');
    }
    if (data && data.error) fail(data.error);
    return data;
  }

  const api = {
    // ── access ──
    async signIn(login, password) {
      if (!configured) fail(NOT_CONNECTED);
      const l = String(login || '').trim().toLowerCase();
      if (!l || !password) fail('Enter your username and password.');
      const INVALID = 'Invalid username or password. Please try again.';
      if (!/^[a-z0-9._-]{3,40}$/.test(l)) fail(INVALID);
      const { data, error } = await sb.auth.signInWithPassword({ email: l + '@' + DOMAIN, password: String(password) });
      if (error || !data || !data.user) {
        const m = String((error && error.message) || '');
        if (/banned/i.test(m)) fail('This account has been disabled. Contact the developer.');
        if (/fetch|network/i.test(m)) fail('Could not reach the server. Check your internet connection and try again.');
        fail(INVALID);
      }
      let u; try { u = await loadMe(data.user); } catch (e) { await sb.auth.signOut({ scope: 'local' }); throw e; }
      if (!u) { await sb.auth.signOut({ scope: 'local' }); fail('This account is not set up or has been disabled. Contact the developer.'); }
      me = u;
      try { await sb.rpc('fuel_log_access', { p_event: 'SIGN_IN' }); } catch (e) { /* the log must never block a sign-in */ }
      return me;
    },
    async session() {
      if (!configured) return null;
      const { data } = await sb.auth.getSession();
      if (!data || !data.session) { me = null; return null; }
      let u;
      try { u = await loadMe(data.session.user); } catch (e) { me = null; return null; }   // offline: show the login page, keep the session
      if (!u) { await sb.auth.signOut({ scope: 'local' }); me = null; return null; }
      me = u; return me;
    },
    async signOut() {
      if (me) { try { await sb.rpc('fuel_log_access', { p_event: 'SIGN_OUT' }); } catch (e) { /* ignore */ } }
      me = null;
      if (sb) { try { await sb.auth.signOut({ scope: 'local' }); } catch (e) { /* ignore */ } }   // local: other phones signed in to the same account stay signed in
    },

    // ── reference data ──
    async branches() {
      if (!me) return [];
      const rows = await sel(sb.from('branches').select('id, code, name, active').order('code'));
      return rows.filter(x => x.active).map(x => ({ id: x.id, code: x.code, name: x.name }));
    },
    async settings() {
      need();
      const r = await sel(sb.from('settings').select('*').eq('id', 1).single());
      return { receiptAbove: r.receipt_above, approvalAbove: r.approval_above, overdueDays: r.overdue_days, creditDays: r.credit_days };
    },
    async setSettings(o) {
      need();
      ['receiptAbove', 'approvalAbove', 'overdueDays', 'creditDays'].forEach(k => { if (!(o[k] > 0)) fail('Every limit must be more than zero.'); });
      if (!Number.isInteger(o.overdueDays) || !Number.isInteger(o.creditDays)) fail('Days must be whole numbers.');
      await rpc('fuel_set_settings', { p_receipt_above: int(o.receiptAbove), p_approval_above: int(o.approvalAbove), p_overdue_days: o.overdueDays, p_credit_days: o.creditDays });
    },

    // ── stock and sales (manager) ──
    opening() { fail('Record the first delivery instead. It opens the first price row for the product.'); },
    async sale({ b, p, cl, type, driver, phone }) {
      need(); own(b);
      return rpc('fuel_sale', { p_branch: b, p_product: p, p_cl: int(cl), p_type: type, p_driver: driver ? String(driver) : null, p_phone: phone ? String(phone) : null });
    },
    async voidSale(id, reason) { need(); await rpc('fuel_void_sale', { p_sale: id, p_reason: reason }); },
    async recentSales(b, p) {
      need();
      const rows = await sel(sb.from('sales').select('*').eq('branch_id', b).eq('product', p).order('id', { ascending: false }).limit(10));
      return rows.map(s => ({ id: s.id, b: s.branch_id, p: s.product, row: s.row_seq - 1, cl: s.cl, type: s.type, value: s.value_kobo, name: s.driver_name, key: s.driver_key, at: ms(s.created_at), voided: s.voided, reason: s.void_reason || '' }));
    },
    async changePrice(b, p, price) { need(); own(b); await rpc('fuel_change_price', { p_branch: b, p_product: p, p_price: int(price) }); },
    async delivery(b, p, cl, price) { need(); own(b); await rpc('fuel_delivery', { p_branch: b, p_product: p, p_cl: int(cl), p_price: price > 0 ? int(price) : null }); },
    async tankCheck(b, p, measured) { need(); own(b); return Number(await rpc('fuel_tank_check', { p_branch: b, p_product: p, p_measured: int(measured) })); },

    // ── figures (all calculated by the database) ──
    async ledger(b, p) { need(); return rpc('fuel_ledger', { p_branch: b, p_product: p }); },
    async check(b, p) { need(); return (await rpc('fuel_check', { p_branch: b, p_product: p })) || []; },
    async drivers(b) { need(); return (await rpc('fuel_drivers', { p_branch: b })) || []; },
    async companyFuel(b) { need(); return (await rpc('fuel_company_fuel', { p_branch: b })) || []; },
    async heldReps(b) { need(); return (await rpc('fuel_held_reps', { p_branch: b })) || []; },
    async cashHeld(b) { need(); return Number(await rpc('fuel_cash_held', { p_branch: b })) || 0; },
    async storage() { need(); return rpc('fuel_storage_stats'); },

    // ── payments to the company ──
    async submitPayment({ b, p, amount, date, file, repIds }) {
      need(); own(b);
      if (!(amount > 0)) fail('Enter the amount paid.');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || isNaN(Date.parse(date))) fail('Choose the date of the payment.');
      if (!file) fail('Attach the transfer slip. A payment cannot be saved without proof.');
      const up = await upload(b, file);
      return rpc('fuel_submit_payment', { p_branch: b, p_product: p, p_amount: int(amount), p_date: date, p_proof_path: up.path, p_proof_name: up.name, p_proof_type: up.type, p_proof_size: up.size, p_rep_ids: (repIds || []).map(Number) });
    },
    async payments(b) {
      need();
      let q = sb.from('payments').select('*').order('created_at', { ascending: false });
      if (b) q = q.eq('branch_id', b);
      return (await sel(q)).map(x => ({ id: x.id, b: x.branch_id, p: x.product, amount: x.amount_kobo, date: x.pay_date, file: fileOf(x.proof_path, x.proof_name, x.proof_type, x.proof_size), status: x.status, reason: x.reason || '', at: ms(x.created_at) }));
    },
    async reviewPayment(id, ok, reason) { need(); await rpc('fuel_review_payment', { p_id: id, p_ok: !!ok, p_reason: reason || null }); },

    // ── expenses ──
    async addExpense({ b, p, category, desc, amount, file }) {
      need(); own(b);
      if (!['PMS', 'AGO'].includes(p)) fail('Choose the product this money was spent on (PMS or AGO).');
      if (!(amount > 0) || !(desc || '').trim()) fail('Enter a description and an amount.');
      const cf = await api.settings();
      if (category !== 'Salaries' && amount > cf.receiptAbove && !file) fail(`Attach a receipt. Expenses above ${M(cf.receiptAbove)} need one (salaries excepted).`);
      const up = await upload(b, file);
      return rpc('fuel_add_expense', { p_branch: b, p_product: p, p_category: category, p_desc: desc, p_amount: int(amount), p_proof_path: up ? up.path : null, p_proof_name: up ? up.name : null, p_proof_type: up ? up.type : null, p_proof_size: up ? up.size : null });
    },
    async expenses(b, p) {
      need();
      let q = sb.from('expenses').select('*').order('created_at', { ascending: false });
      if (b) q = q.eq('branch_id', b);
      if (p) q = q.eq('product', p);
      return (await sel(q)).map(x => ({ id: x.id, b: x.branch_id, p: x.product, category: x.category, desc: x.description, amount: x.amount_kobo, file: fileOf(x.proof_path, x.proof_name, x.proof_type, x.proof_size), request: x.request, auto: x.auto, saleId: x.sale_id, status: x.status, reason: x.reason || '', at: ms(x.created_at) }));
    },
    async reviewExpense(id, ok, reason) { need(); await rpc('fuel_review_expense', { p_id: id, p_ok: !!ok, p_reason: reason || null }); },
    async cancelExpense(id) { need(); await rpc('fuel_cancel_expense', { p_id: id }); },

    // ── outside drivers ──
    async repay({ b, key, amount }) { need(); own(b); return rpc('fuel_repay', { p_branch: b, p_key: key, p_amount: int(amount) }); },
    async remind({ b, key }) { need(); await rpc('fuel_remind', { p_branch: b, p_key: key }); },

    // ── proof viewing: downloaded with the signed-in user's rights, never a public link ──
    async proofFile(kind, id) {
      need();
      const r = await sel(sb.from(kind === 'exp' ? 'expenses' : 'payments').select('proof_path, proof_name, proof_type, proof_size').eq('id', id).single());
      if (!r.proof_path) fail('No file is stored for this entry.');
      const { data, error } = await sb.storage.from('proofs').download(r.proof_path);
      if (error || !data) { console.error(error); fail('Could not open the proof file. Check your connection and try again.'); }
      return { url: URL.createObjectURL(new Blob([data], { type: r.proof_type })), name: r.proof_name, type: r.proof_type, size: r.proof_size };
    },

    // ── audit log and outbox ──
    async note({ b, action, summary }) {
      if (action !== 'EXPORT') fail('Not allowed.');
      need();
      try { await rpc('fuel_log_export', { p_branch: b || null, p_summary: summary }); } catch (e) { console.warn('Could not record the export:', e.message); }
    },
    async trail(b, action) {
      need();
      let q = sb.from('audit_log').select('*').order('id', { ascending: false }).limit(400);
      if (b) q = q.eq('branch_id', b);
      if (action) q = q.eq('action', action);
      return (await sel(q)).map(x => ({ id: x.id, at: ms(x.at), b: x.branch_id, actor: x.actor_name, action: x.action, area: x.area, p: x.product || '', summary: x.summary }));
    },
    async alerts() {
      need();
      if (me.role === 'manager') return [];
      const rows = await sel(sb.from('outbox').select('*').order('id', { ascending: false }).limit(5));
      return rows.map(x => ({ at: ms(x.created_at), b: x.branch_id, to: x.to_name, channel: x.channel, msg: x.message, status: x.status }));
    },

    // ── developer: branches and staff accounts (through the manage-users Edge Function) ──
    async staff() {
      need();
      const rows = await sel(sb.from('profiles').select('id, username, full_name, role, branch_id, active').order('role').order('username'));
      return rows.map(x => ({ id: x.id, username: x.username, name: x.full_name, role: x.role, branch: x.branch_id, active: x.active }));
    },
    createBranch({ id, code, name }) { return manage({ action: 'create_branch', id, code, name }); },
    createUser({ username, full_name, role, branch_id, password }) { return manage({ action: 'create_user', username, full_name, role, branch_id: branch_id || null, password }); },
    resetPassword(user_id, password) { return manage({ action: 'reset_password', user_id, password }); },
    setActive(user_id, active) { return manage({ action: 'set_active', user_id, active: !!active }); },
    updateBranch({ id, code, name }) { return manage({ action: 'update_branch', id, code, name }); },
    updateUser({ user_id, full_name, branch_id }) { return manage({ action: 'update_user', user_id, full_name, branch_id: branch_id || null }); },
    deleteUser(user_id) { return manage({ action: 'delete_user', user_id }); },
    deleteBranch(id, confirm) { return manage({ action: 'delete_branch', id, confirm }); },
    async branchCounts(id) {                           // what a branch holds, shown before the developer deletes it
      need();
      const n = async (t) => { const { count, error } = await sb.from(t).select('id', { count: 'exact', head: true }).eq('branch_id', id); if (error) throw wrap(error); return count || 0; };
      const [sales, payments, expenses] = await Promise.all([n('sales'), n('payments'), n('expenses')]);
      const { count: staff } = await sb.from('profiles').select('id', { count: 'exact', head: true }).eq('branch_id', id);
      return { sales, payments, expenses, staff: staff || 0 };
    }
  };

  // Every refused attempt (not enough stock, missing receipt, not allowed...) is logged too, not only what succeeded.
  // A refused action rolls itself back in the database, so the refusal is recorded with a separate call.
  const MUT = ['sale', 'voidSale', 'changePrice', 'delivery', 'tankCheck', 'submitPayment', 'reviewPayment', 'addExpense', 'reviewExpense', 'cancelExpense', 'repay', 'remind', 'setSettings'];
  const DB = {};
  Object.keys(api).forEach(k => {
    DB[k] = async (...a) => {
      try { return await api[k](...a); }
      catch (e) {
        if (MUT.includes(k) && e && e.refused && me) {
          const x = a[0], b = x && typeof x === 'object' ? x.b : typeof x === 'string' ? x : null;
          try { await sb.rpc('fuel_log_blocked', { p_branch: b || null, p_message: k + ': ' + e.message }); } catch (_) { /* best effort */ }
        }
        throw e;
      }
    };
  });
  g.DB = DB;
})(window);
