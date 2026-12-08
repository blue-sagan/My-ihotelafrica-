/* iHotel super-admin platform console.
 * Loaded by app.html. All privileged work happens in audited, AAL2-gated
 * Postgres functions; this file never holds a service key and never sees
 * passwords, MFA secrets or provider credentials. */
(function () {
  'use strict';

  var SA = {
    client: null,
    session: null,
    self: null,
    view: 'hotels',
    reason: '',
    search: '',
    status: 'all',
    offset: 0,
    access: null,
    stats: null,
    hotels: [],
    total: 0,
    accounts: [],
    accountTotal: 0,
    audit: [],
    billing: null,
    billingForm: null,
    detail: null,
    edit: null,
    confirm: null,
    error: '',
    notice: '',
    busy: false,
    enroll: null,
    challengeId: null
  };

  function $(id) { return document.getElementById(id); }
  function esc(v) {
    return String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function when(v) {
    if (!v) return '—';
    try { return new Date(v).toLocaleString(); } catch (e) { return String(v); }
  }
  function modeLabel(m) {
    return ({ hotel_and_tables: 'Hotel + restaurant', fast_food_only: 'Restaurant only', hotel_only: 'Hotel only' })[m] || m;
  }
  var MESSAGES = {
    not_authorized: 'This account is not an enabled super admin. Ask the platform owner to check the account.',
    mfa_required: 'Two-step verification is required. Complete the verification step above, then try again.',
    reason_required: 'Enter a clear reason (at least 5 characters; 10 for exports and edits, 15 for deletions).',
    confirmation_mismatch: 'The confirmation text did not match exactly. Nothing was changed.',
    cannot_delete_self: 'You cannot delete the account you are signed in with.',
    refuse_super_admin_account: 'Super-admin accounts cannot be deleted here. Disable the membership in the database first.',
    account_owns_hotels: 'This account still owns a hotel. Delete or hand over the hotel before deleting the account.',
    account_not_found: 'That account no longer exists. Refresh the list.',
    hotel_not_found: 'That hotel no longer exists. Refresh the list.',
    no_change: 'Nothing changed: the values are already saved.',
    invalid_name: 'Enter a hotel name between 1 and 100 characters.',
    invalid_mode: 'Choose a valid establishment type.',
    export_too_large: 'This hotel has more than 10,000 rows in a table and cannot be exported in one file.',
    invalid_limit: 'Invalid page size.',
    invalid_status: 'Choose a valid hotel status filter.',
    hotel_inactive: 'This hotel account is deactivated. Activate it first.',
    'This hotel account is deactivated.': 'This hotel account is deactivated.',
    invalid_offset: 'Invalid page.',
    invalid_amount: 'Enter a monthly amount between 1 and 1,000,000.',
    invalid_date: 'Choose a valid first due date and time.',
    invalid_grace: 'Grace must be between 1 and 720 hours.',
    invoice_not_found: 'That invoice no longer exists.',
    invoice_not_open: 'That invoice is already settled. Run billing to pick up the next one.',
    invoice_not_found_help: 'Refresh the list and try again.',
    invalid_days: 'Choose a trial length between 1 and 90 days.'
  };
  function explain(err) {
    var raw = (err && (err.message || err.details || err.hint)) || String(err || 'Unknown error');
    var key = String(raw).trim().split('\n')[0];
    return MESSAGES[key] || raw;
  }

  /* ------------------------------------------------------------- lifecycle */
  async function boot(client, session) {
    SA.client = client;
    SA.session = session || null;
    SA.self = null;
    var button = $('platform-admin');
    try {
      var r = await client.rpc('super_admin_self');
      if (!r.error && r.data && r.data.member) {
        SA.self = r.data;
        if (button) { button.hidden = false; button.textContent = 'Platform'; }
        return SA.self;
      }
    } catch (e) { /* non-members simply never see the console */ }
    if (button) button.hidden = true;
    return null;
  }
  function isMember() { return !!(SA.self && SA.self.member); }
  function hideButton() { var b = $('platform-admin'); if (b) b.hidden = true; }

  /* ---------------------------------------------------------------- views */
  function frame(title, subtitle, body) {
    return '' +
      '<section class="panel sa-head">' +
        '<p class="muted">PLATFORM ADMINISTRATION · TWO-STEP VERIFIED</p>' +
        '<h1>' + esc(title) + '</h1>' +
        '<p class="muted">' + esc(subtitle) + '</p>' +
        '<div class="actions">' +
          '<button type="button" id="sa-back">Back to workspace</button>' +
          ((window.ihotelWorkspaces || []).length ? '' : '<button type="button" id="sa-create-hotel">Create a hotel workspace</button>') +
          '<button type="button" id="sa-signout">Sign out</button>' +
        '</div>' +
      '</section>' +
      (SA.self && SA.self.mfa_enrolled
        ? '<section class="panel">' +
            '<label for="sa-reason">Reason for this access (recorded in the audit log)</label>' +
            '<input id="sa-reason" maxlength="500" autocomplete="off" placeholder="e.g. Support request from Apex hotel, ticket 1042" value="' + esc(SA.reason) + '">' +
            '<p class="muted sa-small">Every list, export, edit and deletion is written to an append-only audit trail with your account and this reason.</p>' +
          '</section>'
        : '') +
      (SA.error ? '<section class="panel error" role="alert">' + esc(SA.error) + '</section>' : '') +
      (SA.notice ? '<section class="panel notice" role="status">' + esc(SA.notice) + '</section>' : '') +
      body;
  }

  function tabs() {
    var items = [['hotels', 'Hotels'], ['accounts', 'Accounts'], ['billing', 'Billing'], ['audit', 'Audit log']];
    return '<nav class="tabs" aria-label="Platform sections">' + items.map(function (t) {
      return '<button type="button" data-sa-tab="' + t[0] + '" ' + (SA.view === t[0] ? 'aria-current="page"' : '') + '>' + t[1] + '</button>';
    }).join('') + '</nav>';
  }

  function statCards() {
    var s = SA.stats || {};
    var rows = [['Hotels', s.hotels], ['Active hotels', s.hotels_active], ['Deactivated', s.hotels_deactivated],
      ['Accounts', s.accounts], ['Staff profiles', s.staff], ['Rooms', s.rooms],
      ['Dining tables', s.tables], ['Orders', s.orders], ['Reservations', s.reservations], ['Menu items', s.menu_items]];
    return '<div class="grid sa-stats">' + rows.map(function (r) {
      return '<div><span class="muted">' + esc(r[0]) + '</span><br><strong>' + esc(r[1] === null || r[1] === undefined ? '—' : r[1]) + '</strong></div>';
    }).join('') + '</div>';
  }

  function hotelsView() {
    var rows = SA.hotels.map(function (h) {
      var active = h.active !== false && !h.suspended_at;
      return '<tr>' +
        '<td><strong>' + esc(h.name) + '</strong><br><span class="muted sa-small">' + esc(modeLabel(h.mode)) + '</span></td>' +
        '<td>' + (active
          ? '<span class="sa-badge sa-badge-ok">ACTIVE</span>'
          : '<span class="sa-badge sa-badge-off">DEACTIVATED</span><br><span class="muted sa-small">' + when(h.suspended_at) + '</span>') + '</td>' +
        '<td>' + esc(h.owner_email || '—') + '</td>' +
        '<td>' + esc(h.staff_count) + ' staff · ' + esc(h.room_count) + ' rooms · ' + esc(h.table_count) + ' tables</td>' +
        '<td>' + esc(h.order_count) + ' orders<br><span class="muted sa-small">' + esc(h.reservation_count) + ' reservations</span></td>' +
        '<td>' + when(h.created_at) + '</td>' +
        '<td class="sa-actions">' +
          '<button type="button" data-sa-hotel="' + esc(h.id) + '">View</button> ' +
          '<button type="button" data-sa-export="' + esc(h.id) + '">Spreadsheet</button> ' +
          '<button type="button" data-sa-edit="' + esc(h.id) + '">Edit</button> ' +
          '<button type="button" data-sa-access="' + esc(h.id) + '" data-sa-activate="' + (active ? '0' : '1') + '"' +
            (active ? ' class="sa-danger"' : ' class="sa-ok"') + '>' + (active ? 'Deactivate' : 'Activate') + '</button> ' +
          '<button type="button" class="sa-danger" data-sa-delete="' + esc(h.id) + '">Delete</button>' +
        '</td></tr>';
    }).join('');
    var pager = '<div class="actions sa-pager">' +
      '<button type="button" id="sa-prev" ' + (SA.offset <= 0 ? 'disabled' : '') + '>Newer</button>' +
      '<span class="muted">' + (SA.offset + 1) + '–' + Math.min(SA.offset + 25, SA.total) + ' of ' + SA.total + '</span>' +
      '<button type="button" id="sa-next" ' + (SA.offset + 25 >= SA.total ? 'disabled' : '') + '>Older</button>' +
      '</div>';
    return '<section class="panel">' + statCards() + '</section>' +
      '<section class="panel">' +
        '<h2>Hotels</h2>' +
        '<p class="muted sa-small">Deactivating a hotel closes it for its owner and staff and stops guest ordering, while keeping every record. Activating restores access immediately.</p>' +
        '<div class="sa-search"><input id="sa-search" placeholder="Search by hotel name" maxlength="80" value="' + esc(SA.search) + '">' +
        '<select id="sa-status" aria-label="Filter by status">' +
          '<option value="all"' + (SA.status === 'all' ? ' selected' : '') + '>All hotels</option>' +
          '<option value="active"' + (SA.status === 'active' ? ' selected' : '') + '>Active only</option>' +
          '<option value="deactivated"' + (SA.status === 'deactivated' ? ' selected' : '') + '>Deactivated only</option>' +
        '</select>' +
        '<button type="button" id="sa-search-go">Apply</button><button type="button" id="sa-search-clear">Clear</button></div>' +
        (SA.hotels.length
          ? '<div class="sa-scroll"><table class="sa-table"><thead><tr><th>Hotel</th><th>Status</th><th>Owner</th><th>Inventory</th><th>Activity</th><th>Created</th><th>Actions</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
          : '<p class="muted">No hotels match this filter.</p>') +
        pager +
      '</section>';
  }

  function accountsView() {
    var rows = SA.accounts.map(function (a) {
      var links = (a.staff_links || []).map(function (l) {
        return esc(l.hotel) + ' · ' + esc(l.role) + (l.active ? '' : ' (inactive)');
      }).join('<br>') || '<span class="muted">No hotel staff profile</span>';
      return '<tr>' +
        '<td><strong>' + esc(a.email || '(no email)') + '</strong>' + (a.is_super_admin ? ' <span class="sa-badge">SUPER ADMIN</span>' : '') +
          '<br><span class="muted sa-small">Joined ' + when(a.created_at) + '</span></td>' +
        '<td>' + (a.confirmed ? 'Confirmed' : 'Unconfirmed') + '<br><span class="muted sa-small">Last sign-in: ' + when(a.last_sign_in_at) + '</span></td>' +
        '<td>' + (a.mfa_factors > 0 ? 'Enabled (' + esc(a.mfa_factors) + ')' : '<span class="muted">Not set up</span>') + '</td>' +
        '<td>' + (a.hotels_owned > 0 ? esc(a.hotels_owned) + ' owned<br>' : '') + links + '</td>' +
        '<td class="sa-actions"><button type="button" class="sa-danger" data-sa-account="' + esc(a.id) + '" data-sa-email="' + esc(a.email || '') + '" ' +
          ((a.is_super_admin || a.hotels_owned > 0) ? 'disabled title="Guarded account: super admin or hotel owner"' : '') + '>Delete account</button></td>' +
      '</tr>';
    }).join('');
    var pager = '<div class="actions sa-pager">' +
      '<button type="button" id="sa-acc-prev" ' + (SA.offset <= 0 ? 'disabled' : '') + '>Newer</button>' +
      '<span class="muted">' + (SA.offset + 1) + '–' + Math.min(SA.offset + 25, SA.accountTotal) + ' of ' + SA.accountTotal + '</span>' +
      '<button type="button" id="sa-acc-next" ' + (SA.offset + 25 >= SA.accountTotal ? 'disabled' : '') + '>Older</button>' +
      '</div>';
    return '<section class="panel"><h2>Login accounts</h2>' +
      '<p class="muted sa-small">Passwords and MFA secrets are never shown or exported. Deleting an account keeps hotel records; staff profiles simply lose their login.</p>' +
      '<div class="sa-search"><input id="sa-account-search" placeholder="Search by email" maxlength="120" value="' + esc(SA.search) + '">' +
      '<button type="button" id="sa-account-search-go">Search</button></div>' +
      (SA.accounts.length
        ? '<div class="sa-scroll"><table class="sa-table"><thead><tr><th>Account</th><th>Status</th><th>Two-step</th><th>Hotel access</th><th>Actions</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
        : '<p class="muted">No accounts match this search.</p>') +
      pager + '</section>';
  }

  function money(v) {
    if (v === null || v === undefined || v === '') return '—';
    var n = Number(v);
    if (!isFinite(n)) return esc(v);
    return 'KSh ' + n.toLocaleString('en-KE', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  }
  function billingBadge(h) {
    if (h.suspended) return '<span class="sa-badge sa-badge-off">HOTEL DEACTIVATED</span>';
    if (h.blocked) return '<span class="sa-badge sa-badge-off">BLOCKED · UNPAID</span>';
    if (h.status === 'trial') return '<span class="sa-badge sa-badge-ok">FREE TRIAL · ' + esc(h.trial_days_left || 0) + ' DAY(S) LEFT</span>';
    if (h.status === 'active') return '<span class="sa-badge sa-badge-ok">BILLING ACTIVE</span>';
    if (h.status === 'cancelled') return '<span class="sa-badge">CANCELLED</span>';
    return '<span class="sa-badge">NOT STARTED</span>';
  }
  function localInput(date) {
    var d = date instanceof Date ? date : new Date(date);
    if (isNaN(d.getTime())) return '';
    var pad = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function billingView() {
    var b = SA.billing;
    if (!b) return '<section class="panel"><p class="muted">Loading billing…</p></section>';
    var st = b.settings || {};
    var rows = (b.hotels || []).map(function (h) {
      var open = (h.invoices || [])[0];
      var actions = '<button type="button" data-sa-billing-start="' + esc(h.hotel_id) + '">' +
        (h.status === 'not_started' ? 'Start billing' : 'Change plan') + '</button>' +
        ' <button type="button" data-sa-billing-trial="' + esc(h.hotel_id) + '">Trial</button>';
      if (open) {
        actions += ' <button type="button" class="sa-ok" data-sa-bill-paid="' + esc(open.id) + '" data-sa-bill-hotel="' + esc(h.hotel_id) + '">Mark paid</button>' +
          ' <button type="button" data-sa-bill-waive="' + esc(open.id) + '" data-sa-bill-hotel="' + esc(h.hotel_id) + '">Waive</button>';
      }
      var invoiceCell = open
        ? '<strong>' + esc(open.number) + '</strong><br><span class="muted sa-small">Due ' + when(open.due_at) + ' · ' + money(open.amount_kes) + '</span>'
        : '<span class="muted">None outstanding</span>';
      return '<tr>' +
        '<td><strong>' + esc(h.name) + '</strong><br><span class="muted sa-small">' + esc(h.open_invoices > 0 ? h.open_invoices + ' open invoice(s)' : 'In good standing') + '</span></td>' +
        '<td>' + billingBadge(h) + '</td>' +
        '<td>' + money(h.amount_kes) + '</td>' +
        '<td>' + (h.status === 'trial' && h.trial_ends_at
          ? 'Trial ends<br><span class="muted sa-small">' + when(h.trial_ends_at) + '</span>'
          : (h.next_due_at ? when(h.next_due_at) : '<span class="muted">—</span>')) + '</td>' +
        '<td>' + invoiceCell + '</td>' +
        '<td>' + (h.last_payment ? when(h.last_payment) : '<span class="muted">Never</span>') + '</td>' +
        '<td class="sa-actions">' + actions + '</td></tr>';
    }).join('');
    var blockedCount = (b.hotels || []).filter(function (h) { return h.blocked; }).length;
    var dueCount = (b.hotels || []).filter(function (h) { return h.open_invoices > 0; }).length;
    return '<section class="panel">' +
        '<h2>Monthly subscription</h2>' +
        '<p class="muted sa-small">Each hotel is invoiced monthly. The invoice is issued on its due date; if it is still unpaid after the grace period the hotel is blocked. Blocked means staff are locked out, guest QR menus stop, and the owner keeps read-only access, can export, and can still pay.</p>' +
        '<div class="grid sa-stats">' +
          '<div><span class="muted">Gateway</span><br><strong>' + (st.gateway_mode === 'live' ? 'LIVE' : 'TEST') + '</strong></div>' +
          '<div><span class="muted">Grace period</span><br><strong>' + esc(st.grace_hours) + ' hours</strong></div>' +
          '<div><span class="muted">Standard amount</span><br><strong>' + money(st.default_amount) + '</strong></div>' +
          '<div><span class="muted">On free trial</span><br><strong>' + esc((b.hotels || []).filter(function (h) { return h.status === 'trial'; }).length) + '</strong></div>' +
          '<div><span class="muted">Blocked hotels</span><br><strong>' + esc(blockedCount) + '</strong></div>' +
          '<div><span class="muted">Outstanding invoices</span><br><strong>' + esc(dueCount) + '</strong></div>' +
        '</div>' +
        '<p class="muted sa-small">An automated billing run checks every 15 minutes. Use <em>Run billing now</em> to issue invoices and apply blocks immediately.</p>' +
        '<div class="actions"><button type="button" id="sa-billing-run">Run billing now</button>' +
        '<button type="button" id="sa-billing-settings">Billing settings</button></div>' +
      '</section>' +
      '<section class="panel"><h2>Hotel invoices</h2>' +
      ((b.hotels || []).length
        ? '<div class="sa-scroll"><table class="sa-table"><thead><tr><th>Hotel</th><th>Billing</th><th>Monthly</th><th>Next due</th><th>Open invoice</th><th>Last payment</th><th>Actions</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
        : '<p class="muted">No hotels yet.</p>') +
      '</section>';
  }

  function billingFormView() {
    var f = SA.billingForm;
    if (!f) return '';
    var h = f.hotel || {};
    var st = (SA.billing && SA.billing.settings) || {};
    var fields = '';
    var title = '';
    var blurb = '';
    var submit = 'Save';
    if (f.kind === 'start') {
      title = (h.status === 'not_started' ? 'Start billing for ' : 'Change billing for ') + '“' + esc(h.name) + '”';
      blurb = 'The hotel is invoiced this amount every month. An invoice is issued on the first due date and the hotel is blocked ' +
        esc(st.grace_hours) + ' hours after an invoice falls due unpaid.';
      fields = '<div class="field"><label for="sa-billing-amount">Monthly amount (KES)</label>' +
          '<input id="sa-billing-amount" type="number" min="1" max="1000000" step="1" value="' + esc(f.draft && f.draft.amount !== '' ? f.draft.amount : Math.round(Number(f.amount) || 1200)) + '"></div>' +
        '<div class="field"><label for="sa-billing-due">First invoice due date and time</label>' +
          '<input id="sa-billing-due" type="datetime-local" value="' + esc(f.draft ? f.draft.due : f.due) + '"></div>';
      submit = h.status === 'not_started' ? 'Start billing' : 'Save plan';
    } else if (f.kind === 'paid') {
      title = 'Mark paid · ' + esc(f.number);
      blurb = 'Use this when the hotel paid by bank transfer or M-Pesa outside Paystack. The invoice closes, the hotel is unblocked and the next due date moves one month on.';
      submit = 'Mark invoice paid';
    } else if (f.kind === 'waive') {
      title = 'Waive · ' + esc(f.number);
      blurb = 'The invoice is voided and never collected. The hotel is unblocked and the next due date still moves one month on. Record why it was waived.';
      submit = 'Waive invoice';
    } else if (f.kind === 'settings') {
      title = 'Billing settings';
      blurb = 'These values apply to every hotel that is not on a custom amount. Live mode charges real money and stays off until the live Paystack key is stored.';
      fields = '<div class="field"><label for="sa-billing-mode">Gateway mode</label>' +
          '<select id="sa-billing-mode">' +
            '<option value="test"' + ((f.draft ? f.draft.mode : st.gateway_mode) === 'live' ? '' : ' selected') + '>Test — no real money</option>' +
            '<option value="live"' + ((f.draft ? f.draft.mode : st.gateway_mode) === 'live' ? ' selected' : '') + '>Live — real payments</option>' +
          '</select></div>' +
        '<div class="field"><label for="sa-billing-grace">Grace period (hours after an invoice is due)</label>' +
          '<input id="sa-billing-grace" type="number" min="1" max="720" step="1" value="' + esc(f.draft ? f.draft.grace : st.grace_hours) + '"></div>' +
        '<div class="field"><label for="sa-billing-default">Default monthly amount (KES)</label>' +
          '<input id="sa-billing-default" type="number" min="1" max="1000000" step="1" value="' + esc(f.draft ? f.draft.def : st.default_amount) + '"></div>';
      submit = 'Save settings';
    } else if (f.kind === 'trial') {
      title = 'Grant a free trial · ' + esc(h.name);
      blurb = 'The hotel gets full access with no invoice until the trial ends. When it ends the first invoice is issued and the normal grace period applies.';
      fields = '<div class="field"><label for="sa-billing-days">Trial length (days, 1–90)</label>' +
        '<input id="sa-billing-days" type="number" min="1" max="90" step="1" value="' + esc(f.draft && f.draft.days !== '' ? f.draft.days : (f.days || 7)) + '"></div>';
      submit = 'Grant trial';
    } else if (f.kind === 'run') {
      title = 'Run billing now';
      blurb = 'Issues invoices for hotels that have reached their due date, blocks hotels past the grace period, and restores hotels whose invoices are settled.';
      submit = 'Run billing';
    }
    var min = f.kind === 'run' ? 10 : 15;
    return '<section class="panel">' +
      '<h2>' + title + '</h2>' +
      '<p class="muted sa-small">' + blurb + '</p>' +
      '<form id="sa-billing-form">' + fields +
        '<div class="field"><label for="sa-billing-note">Note for the audit log (at least ' + min + ' characters)</label>' +
        '<textarea id="sa-billing-note" rows="3" maxlength="500" required>' + esc(f.note || '') + '</textarea></div>' +
        '<div class="actions"><button type="submit" class="primary">' + esc(submit) + '</button>' +
        '<button type="button" id="sa-billing-cancel">Cancel</button></div>' +
      '</form></section>';
  }

  async function submitBillingForm() {
    var f = SA.billingForm;
    if (!f) return;
    var note = ((($('sa-billing-note') || {}).value) || '').trim();
    f.note = note;
    var min = f.kind === 'run' ? 10 : 15;
    if (note.length < min) {
      SA.error = 'Enter a note of at least ' + min + ' characters. It is stored in the audit log.';
      render();
      return;
    }
    // Read every field BEFORE any re-render, so a busy state cannot wipe typed values.
    var amount = 0, due = null, mode = 'test', grace = 0, def = 0, days = 7;
    try {
      if (f.kind === 'start') {
        var raw = ((($('sa-billing-due') || {}).value) || '').trim();
        amount = Number((($('sa-billing-amount') || {}).value) || 0);
        f.draft = { amount: (($('sa-billing-amount') || {}).value) || '', due: raw };
        if (!(amount > 0) || amount > 1000000) throw new Error('invalid_amount');
        due = new Date(raw);
        if (!raw || isNaN(due.getTime())) throw new Error('invalid_date');
      } else if (f.kind === 'trial') {
        days = Number((($('sa-billing-days') || {}).value) || 0);
        f.draft = { days: (($('sa-billing-days') || {}).value) || '' };
        if (!(days >= 1) || days > 90) throw new Error('invalid_days');
      } else if (f.kind === 'settings') {
        mode = (($('sa-billing-mode') || {}).value) || 'test';
        grace = Number((($('sa-billing-grace') || {}).value) || 0);
        def = Number((($('sa-billing-default') || {}).value) || 0);
        f.draft = { mode: mode, grace: (($('sa-billing-grace') || {}).value) || '', def: (($('sa-billing-default') || {}).value) || '' };
        if (grace < 1 || grace > 720) throw new Error('invalid_grace');
        if (!(def > 0) || def > 1000000) throw new Error('invalid_amount');
      }
    } catch (invalid) {
      fail(invalid);
      return;
    }
    var message = '';
    SA.billingBusy = true; SA.error = ''; render();
    try {
      if (f.kind === 'start') {
        await call('super_admin_start_billing', { p_hotel: f.hotel.hotel_id, p_amount: amount, p_first_due: due.toISOString(), p_reason: note });
        message = 'Billing saved for ' + f.hotel.name + '.';
      } else if (f.kind === 'paid' || f.kind === 'waive') {
        await call('super_admin_billing_invoice_action', { p_invoice: f.invoiceId, p_action: f.kind === 'paid' ? 'mark_paid' : 'waive', p_reason: note });
        message = f.kind === 'paid' ? 'Invoice marked paid.' : 'Invoice waived.';
      } else if (f.kind === 'trial') {
        await call('super_admin_start_trial', { p_hotel: f.hotel.hotel_id, p_days: days, p_reason: note });
        message = 'Free trial set for ' + f.hotel.name + ' (' + days + ' days).';
      } else if (f.kind === 'settings') {
        await call('super_admin_set_billing_settings', { p_gateway_mode: mode, p_grace_hours: Math.round(grace), p_default_amount: def, p_reason: note });
        message = 'Billing settings saved.';
      } else if (f.kind === 'run') {
        var r = await call('super_admin_billing_run', { p_reason: note });
        message = 'Billing run: ' + (r.invoices_created || 0) + ' invoice(s) issued, ' + (r.blocked || 0) + ' hotel(s) blocked, ' + (r.unblocked || 0) + ' restored.';
      }
      SA.billingForm = null;
      SA.billingBusy = false;
      await refresh();
      SA.notice = message;
      render();
    } catch (e) {
      SA.billingBusy = false;
      fail(e);
    }
  }

  function auditView() {
    var rows = SA.audit.map(function (a) {
      return '<tr><td>' + when(a.occurred_at) + '</td><td>' + esc(a.actor_email) + '</td><td>' + esc(a.action) + '</td>' +
        '<td>' + esc(a.target_type) + '<br><span class="muted sa-small">' + esc(a.target_id) + '</span></td>' +
        '<td>' + esc(a.reason) + '</td></tr>';
    }).join('');
    return '<section class="panel"><h2>Audit log</h2>' +
      '<p class="muted sa-small">Append-only record of privileged access. Reading this log is itself recorded.</p>' +
      (SA.audit.length
        ? '<div class="sa-scroll"><table class="sa-table"><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Target</th><th>Reason</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
        : '<p class="muted">No privileged actions recorded yet.</p>') +
      '</section>';
  }

  function detailView() {
    var d = SA.detail;
    if (!d) return '';
    var h = d.hotel || {}, c = d.counts || {};
    var staff = (d.staff || []).map(function (s) {
      return '<tr><td>' + esc(s.name) + '</td><td>' + esc(s.role) + '</td><td>' + (s.active ? 'Active' : 'Inactive') + '</td>' +
        '<td>' + esc(s.email || '—') + '</td><td>' + (s.has_login ? 'Yes' : 'No') + '</td></tr>';
    }).join('');
    var acts = (d.recent_activity || []).map(function (a) {
      return '<li>' + when(a.occurred_at) + ' · ' + esc(a.entity) + ' ' + esc(a.action) + '</li>';
    }).join('');
    return '<section class="panel">' +
      '<h2>' + esc(h.name) + '</h2>' +
      '<p class="muted">' + esc(modeLabel(h.mode)) + ' · Owner ' + esc(h.owner_email || '—') + ' · Created ' + when(h.created_at) + '</p>' +
      '<div class="grid sa-stats">' +
        [['Staff', c.staff], ['Rooms', c.rooms], ['Tables', c.tables], ['Menu items', c.menu_items], ['Orders', c.orders],
         ['Reservations', c.reservations], ['Guests', c.guests], ['Stock batches', c.stock_batches], ['Stored images', c.storage_images]]
          .map(function (r) { return '<div><span class="muted">' + esc(r[0]) + '</span><br><strong>' + esc(r[1]) + '</strong></div>'; }).join('') +
      '</div>' +
      '<h3>Staff</h3>' +
      (staff ? '<div class="sa-scroll"><table class="sa-table"><thead><tr><th>Name</th><th>Role</th><th>Status</th><th>Email</th><th>Login</th></tr></thead><tbody>' + staff + '</tbody></table></div>' : '<p class="muted">No staff profiles.</p>') +
      '<h3>Recent activity</h3>' +
      (acts ? '<ul class="sa-small">' + acts + '</ul>' : '<p class="muted">No recorded activity.</p>') +
      '<div class="actions"><button type="button" id="sa-detail-close">Close</button>' +
      '<button type="button" data-sa-export="' + esc(h.id) + '">Export spreadsheet</button>' +
      '<button type="button" data-sa-export-json="' + esc(h.id) + '">Export raw JSON</button></div>' +
      '</section>';
  }

  function editView() {
    var h = SA.edit;
    if (!h) return '';
    return '<section class="panel">' +
      '<h2>Edit hotel details</h2>' +
      '<p class="muted">Changes are recorded in the audit log and in the hotel’s own activity log.</p>' +
      '<form id="sa-edit-form">' +
        '<div class="field"><label for="sa-edit-name">Hotel name</label><input id="sa-edit-name" maxlength="100" required value="' + esc(h.name) + '"></div>' +
        '<div class="field"><label for="sa-edit-mode">Establishment type</label><select id="sa-edit-mode">' +
          ['hotel_and_tables', 'fast_food_only', 'hotel_only'].map(function (m) {
            return '<option value="' + m + '"' + (h.mode === m ? ' selected' : '') + '>' + esc(modeLabel(m)) + '</option>';
          }).join('') +
        '</select></div>' +
        '<div class="actions"><button type="submit" class="primary" ' + (SA.busy ? 'disabled' : '') + '>Save changes</button>' +
        '<button type="button" id="sa-edit-cancel">Cancel</button></div>' +
      '</form></section>';
  }

  function deleteView() {
    var h = SA.confirm;
    if (!h) return '';
    return '<section class="panel sa-danger-panel">' +
      '<h2>Delete “' + esc(h.name) + '” permanently</h2>' +
      '<p><strong>This cannot be undone.</strong> Rooms, tables, menu, orders, reservations, guests, stock history and activity for this hotel will be deleted. The owner’s login account and any staff accounts stay; only this hotel and its records are removed.</p>' +
      '<p class="muted">Image files are queued for storage cleanup and cannot be opened after deletion.</p>' +
      '<form id="sa-delete-form">' +
        '<div class="field"><label for="sa-delete-name">Type the hotel name exactly (<strong>' + esc(h.name) + '</strong>)</label>' +
        '<input id="sa-delete-name" autocomplete="off" required></div>' +
        '<div class="actions"><button type="submit" class="sa-danger">Delete permanently</button>' +
        '<button type="button" id="sa-delete-cancel">Cancel</button></div>' +
      '</form></section>';
  }

  function deleteAccountView() {
    var a = SA.confirm;
    if (!a) return '';
    return '<section class="panel sa-danger-panel">' +
      '<h2>Delete login account</h2>' +
      '<p><strong>' + esc(a.email) + '</strong> will lose the ability to sign in. Hotel records are kept; staff profiles linked to this account lose their login.</p>' +
      '<form id="sa-delete-account-form">' +
        '<div class="field"><label for="sa-delete-email">Type the email address exactly</label><input id="sa-delete-email" autocomplete="off" required></div>' +
        '<div class="actions"><button type="submit" class="sa-danger">Delete account</button>' +
        '<button type="button" id="sa-delete-account-cancel">Cancel</button></div>' +
      '</form></section>';
  }

  function accessView() {
    var a = SA.access;
    if (!a) return '';
    var h = a.hotel;
    if (a.activate) {
      return '<section class="panel">' +
        '<h2>Activate “' + esc(h.name) + '”</h2>' +
        '<p>The owner and staff regain access immediately, guest QR menus work again and nothing was deleted. The reason you entered is recorded in the audit log.</p>' +
        '<div class="actions"><button type="button" id="sa-access-confirm" class="primary">Activate hotel</button>' +
        '<button type="button" id="sa-access-cancel">Cancel</button></div></section>';
    }
    return '<section class="panel sa-danger-panel">' +
      '<h2>Deactivate “' + esc(h.name) + '”</h2>' +
      '<p><strong>Nothing is deleted.</strong> The owner and every staff member lose access, guest QR menus stop working, and staff or managers cannot read or change any record until the hotel is activated again.</p>' +
      '<p class="muted">This is reversible at any time with the Activate button.</p>' +
      '<form id="sa-access-form">' +
        '<div class="field"><label for="sa-access-name">Type the hotel name exactly (<strong>' + esc(h.name) + '</strong>)</label>' +
        '<input id="sa-access-name" autocomplete="off" required></div>' +
        '<div class="actions"><button type="submit" class="sa-danger">Deactivate hotel</button>' +
        '<button type="button" id="sa-access-cancel">Cancel</button></div>' +
      '</form></section>';
  }

  function enrollView() {
    if (SA.enroll) {
      return '<section class="panel">' +
        '<h2>Scan this code</h2>' +
        '<p>Open your authenticator app (Google Authenticator, Microsoft Authenticator, Authy or 1Password), add an account, and scan this QR code.</p>' +
        '<div class="sa-qr"><img alt="QR code for authenticator app" src="' + esc(SA.enroll.qr) + '"></div>' +
        '<p class="muted sa-small">Cannot scan? Enter this key manually: <code>' + esc(SA.enroll.secret) + '</code></p>' +
        '<form id="sa-verify-form"><div class="field"><label for="sa-code">6-digit code from the app</label>' +
        '<input id="sa-code" inputmode="numeric" autocomplete="one-time-code" maxlength="10" required></div>' +
        '<div class="actions"><button type="submit" class="primary" ' + (SA.busy ? 'disabled' : '') + '>Verify and enable</button>' +
        '<button type="button" id="sa-enroll-cancel">Cancel</button></div></form></section>';
    }
    return '<section class="panel">' +
      '<h2>Set up two-step verification</h2>' +
      '<p>Super-admin access requires a second factor. Add this account to an authenticator app, then confirm a 6-digit code. Until it is verified, the platform console stays locked.</p>' +
      '<div class="actions"><button type="button" id="sa-enroll-start" class="primary" ' + (SA.busy ? 'disabled' : '') + '>Set up authenticator</button></div>' +
      '</section>';
  }

  function challengeView() {
    return '<section class="panel">' +
      '<h2>Two-step verification</h2>' +
      '<p>Enter the current 6-digit code from your authenticator app to unlock platform administration for this session.</p>' +
      '<form id="sa-verify-form"><div class="field"><label for="sa-code">6-digit code</label>' +
      '<input id="sa-code" inputmode="numeric" autocomplete="one-time-code" maxlength="10" required></div>' +
      '<div class="actions"><button type="submit" class="primary" ' + (SA.busy ? 'disabled' : '') + '>Unlock console</button></div></form>' +
      '<p class="muted sa-small">Lost your authenticator? Another super admin must remove the old factor in Supabase before you can enrol again.</p>' +
      '</section>';
  }

  function gate() {
    if (!SA.self || !SA.self.member) {
      return '<section class="panel error">This account does not have active super-admin privileges.</section>';
    }
    if (!SA.self.mfa_enrolled) return enrollView();
    if (SA.self.aal !== 'aal2') return challengeView();
    return '';
  }

  function ensureStyle() {
    if ($('sa-style')) return;
    var style = document.createElement('style');
    style.id = 'sa-style';
    style.textContent =
      '.sa-head h1{margin:6px 0}' +
      '.sa-small{font-size:12px}' +
      '.sa-stats div{background:#f7f8f3;border:1px solid #e6ebe3;border-radius:10px;padding:10px 12px}' +
      '.sa-search{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0}' +
      '.sa-search input{flex:1;min-width:180px}' +
      '.sa-scroll{overflow-x:auto;border:1px solid #e6ebe3;border-radius:10px}' +
      '.sa-table{width:100%;border-collapse:collapse;font-size:13px;min-width:640px}' +
      '.sa-table th,.sa-table td{text-align:left;padding:10px;border-bottom:1px solid #edf0e9;vertical-align:top}' +
      '.sa-table th{background:#f3f5ef;font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:#586b61}' +
      '.sa-table tr:last-child td{border-bottom:0}' +
      '.sa-actions{white-space:nowrap}' +
      '.sa-actions button{margin:0 4px 4px 0;padding:6px 10px;min-height:36px;font-size:13px}' +
      '.sa-pager{align-items:center;margin-top:12px}' +
      '.sa-danger{background:#fff5f4;border-color:#e3b7b2;color:#a13731}' +
      '.sa-danger-panel{border-color:#e3b7b2;background:#fffafa}' +
      '.sa-badge{background:#143c32;color:#fff;border-radius:20px;padding:2px 8px;font-size:10px;letter-spacing:.05em}' +
      '.sa-badge-ok{background:#e4efe4;color:#1f5a34}' +
      '.sa-badge-off{background:#f7e3e0;color:#a13731}' +
      '.sa-ok{background:#eef6ee;border-color:#b9d6bd;color:#1f5a33}' +
      '.sa-qr{background:#fff;border:1px solid #e6ebe3;border-radius:12px;padding:12px;width:max-content;margin:12px 0}' +
      '.sa-qr img{display:block;width:190px;height:190px}' +
      '.sa-note{color:#586b61;font-size:13px}';
    document.head.appendChild(style);
  }

  /* ------------------------------------------------------------- rendering */
  function render() {
    ensureStyle();
    var app = $('app');
    if (!app) return;
    if (!isMember()) {
      app.innerHTML = '<section class="panel error">This account does not have active super-admin privileges.</section>';
      bind();
      return;
    }
    var gateHtml = gate();
    if (gateHtml) {
      app.innerHTML = frame('Platform administration locked', 'Verify your identity to continue.', gateHtml);
      bind();
      return;
    }
    var body;
    if (!SA.reason) {
      body = '<section class="panel"><h2>Start an audited session</h2>' +
        '<p>Enter the reason for this access in the field above, then continue. The reason is stored with every action you take.</p>' +
        '<div class="actions"><button type="button" id="sa-continue" class="primary">Continue</button></div>' +
        '<p class="muted sa-small">At least 5 characters. Deletions need a fuller explanation.</p></section>';
    } else {
      body = tabs() +
        (SA.view === 'hotels' ? hotelsView() : SA.view === 'accounts' ? accountsView()
          : SA.view === 'billing' ? billingView() : auditView()) +
        detailView() + editView() + deleteView() + deleteAccountView() + accessView() + billingFormView();
    }
    app.innerHTML = frame('Platform administration', 'Signed in as ' + (SA.self.email || 'super admin') + '.', body);
    bind();
  }

  function readReason(input) {
    if (input) SA.reason = input.value.trim();
    if (SA.reason.length < 5) {
      SA.error = SA.reason ? 'The reason must be at least 5 characters long.' : 'Enter a reason before continuing. Every privileged action is audited.';
      render();
      return false;
    }
    return true;
  }

  function fail(err) {
    SA.busy = false;
    SA.error = explain(err);
    SA.notice = '';
    render();
  }

  async function call(name, args) {
    SA.error = '';
    SA.notice = '';
    var r = await SA.client.rpc(name, args);
    if (r.error) throw r.error;
    return r.data;
  }

  async function loadHotels() {
    var data = await call('super_admin_hotel_list', { p_reason: SA.reason, p_search: SA.search || null, p_status: SA.status, p_limit: 25, p_offset: SA.offset });
    SA.hotels = data.rows || [];
    SA.total = Number(data.total) || 0;
    if (SA.view === 'hotels' && SA.reason) {
      var st = await call('super_admin_stats', { p_reason: SA.reason });
      SA.stats = st;
    }
  }
  async function loadAccounts() {
    var data = await call('super_admin_account_list', { p_reason: SA.reason, p_search: SA.search || null, p_limit: 25, p_offset: SA.offset });
    SA.accounts = data.rows || [];
    SA.accountTotal = Number(data.total) || 0;
  }
  async function loadBilling() {
    var data = await call('super_admin_billing_list', { p_reason: SA.reason });
    SA.billing = data || { settings: {}, hotels: [] };
  }
  async function loadAudit() {
    var data = await call('super_admin_audit_list', { p_reason: SA.reason, p_limit: 100 });
    SA.audit = data.rows || [];
  }

  async function refresh() {
    SA.busy = true;
    render();
    try {
      if (SA.view === 'hotels') await loadHotels();
      else if (SA.view === 'accounts') await loadAccounts();
      else if (SA.view === 'billing') await loadBilling();
      else await loadAudit();
      SA.busy = false;
      render();
    } catch (e) { fail(e); }
  }

  async function openWithNotice(message) {
    await open();
    SA.notice = message;
    render();
  }

  /* ---------------------------------------------------------------- open */
  async function open() {
    document.body.classList.remove('workspace-mode');
    document.body.classList.add('platform-admin-mode');
    SA.detail = null; SA.edit = null; SA.confirm = null; SA.access = null; SA.billingForm = null; SA.error = ''; SA.notice = ''; SA.busy = false;
    if (!SA.self) {
      try { await boot(SA.client, SA.session); } catch (e) { /* ignore */ }
    }
    render();
    if (gate()) return;
    if (!SA.reason) return;
    SA.busy = true; render();
    try {
      await loadHotels();
      SA.busy = false; render();
    } catch (e) { fail(e); }
  }

  /* ------------------------------------------------------------- actions */
  async function startEnroll() {
    SA.busy = true; SA.error = ''; render();
    try {
      var r = await SA.client.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'iHotel platform ' + new Date().toISOString().slice(0, 10) });
      if (r.error) throw r.error;
      SA.enroll = { id: r.data.id, qr: r.data.totp.qr_code, secret: r.data.totp.secret };
      SA.busy = false; render();
    } catch (e) { fail(e); }
  }

  async function verifyEnrollment(code) {
    if (!SA.enroll) return;
    SA.busy = true; SA.error = ''; render();
    try {
      var ch = await SA.client.auth.mfa.challenge({ factorId: SA.enroll.id });
      if (ch.error) throw ch.error;
      var v = await SA.client.auth.mfa.verify({ factorId: SA.enroll.id, challengeId: ch.data.id, code: code });
      if (v.error) throw v.error;
      SA.enroll = null;
      await SA.client.auth.refreshSession();
      await boot(SA.client, SA.session);
      SA.busy = false;
      SA.notice = 'Two-step verification enabled.';
      await open();
    } catch (e) { fail(e); }
  }

  async function verifyChallenge(code) {
    SA.busy = true; SA.error = ''; render();
    try {
      var list = await SA.client.auth.mfa.listFactors();
      if (list.error) throw list.error;
      var factors = (list.data && list.data.totp) || [];
      var verified = factors.filter(function (f) { return f.status === 'verified'; });
      if (!verified.length) throw new Error('No verified authenticator found on this account.');
      var factorId = verified[0].id;
      var ch = await SA.client.auth.mfa.challenge({ factorId: factorId });
      if (ch.error) throw ch.error;
      var v = await SA.client.auth.mfa.verify({ factorId: factorId, challengeId: ch.data.id, code: code });
      if (v.error) throw v.error;
      await SA.client.auth.refreshSession();
      await boot(SA.client, SA.session);
      SA.busy = false;
      await open();
    } catch (e) { fail(e); }
  }

  function slug(v) {
    return String(v || 'hotel').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'hotel';
  }
  function cellValue(v) {
    if (v === null || v === undefined) return '';
    if (typeof v === 'object') return JSON.stringify(v);
    return v;
  }
  function addSheet(wb, name, headers, rows) {
    var ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.addRow(headers);
    ws.getRow(1).font = { bold: true };
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEEF1E9' } };
    rows.forEach(function (r) { ws.addRow(r.map(cellValue)); });
    headers.forEach(function (h, i) {
      var width = h.length + 4;
      rows.slice(0, 200).forEach(function (r) { var v = r[i]; if (v !== null && v !== undefined) width = Math.max(width, String(typeof v === 'object' ? '' : v).length + 2); });
      ws.getColumn(i + 1).width = Math.min(46, Math.max(12, width));
    });
    if (rows.length) {
      ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: headers.length } };
    }
    return ws;
  }
  function buildWorkbook(data) {
    var ExcelJS = window.ExcelJS;
    var wb = new ExcelJS.Workbook();
    wb.creator = 'iHotel platform administration';
    wb.created = new Date();
    var h = data.hotel || {};
    addSheet(wb, 'Summary', ['Field', 'Value'], [
      ['Hotel', h.name || ''],
      ['Owner account', h.owner_email || ''],
      ['Establishment type', modeLabel(h.mode)],
      ['Status', h.suspended_at ? 'Deactivated since ' + when(h.suspended_at) : 'Active'],
      ['Hotel ID', h.id || ''],
      ['Created', when(h.created_at)],
      ['Exported at', when(data.exported_at)],
      ['Exported by', data.exported_by || ''],
      ['Staff records', (data.counts || {}).staff],
      ['Rooms', (data.counts || {}).rooms],
      ['Dining tables', (data.counts || {}).tables],
      ['Menu items', (data.counts || {}).menu],
      ['Orders', (data.counts || {}).orders],
      ['Reservations', (data.counts || {}).reservations],
      ['Guest profiles', (data.counts || {}).guests],
      ['Stock batches', (data.counts || {}).stock_batches],
      ['Activity entries', (data.counts || {}).activity],
      ['Note', 'Contains personal data. Store securely. Excludes logins, MFA secrets and image files.']
    ]);
    addSheet(wb, 'Staff', ['Name', 'Role', 'Active', 'Email', 'Login linked', 'Created'],
      (data.staff || []).map(function (s) { return [s.name, s.role, s.active, s.email, s.auth_user_id ? 'Yes' : 'No', s.created_at]; }));
    addSheet(wb, 'Rooms', ['Number', 'Type', 'Floor', 'Capacity', 'Rate (KSh)', 'Status', 'Reserved for', 'Housekeeping priority', 'Housekeeping assigned', 'Notes', 'Created'],
      (data.rooms || []).map(function (r) { return [r.number, r.room_type, r.floor, r.capacity, r.rate, r.status, r.reserved_for, r.housekeeping_priority, r.housekeeping_assigned, r.notes, r.created_at]; }));
    addSheet(wb, 'Reservations', ['Guest', 'Email', 'Phone', 'Guests', 'Room ID', 'Check-in', 'Check-out', 'Status', 'Quoted total (KSh)', 'Notes', 'Created'],
      (data.reservations || []).map(function (r) { return [r.guest_name, r.guest_email, r.guest_phone, r.guests_count, r.room_id, r.checkin, r.checkout, r.status, r.quoted_total, r.notes, r.created_at]; }));
    addSheet(wb, 'Tables', ['Code', 'Name', 'Zone', 'Seats', 'Status', 'Current guest', 'Reserved time', 'Notes', 'Created'],
      (data.tables || []).map(function (t) { return [t.code, t.name, t.zone, t.seats, t.status, t.current_guest, t.reserved_time, t.notes, t.created_at]; }));
    addSheet(wb, 'Menu', ['Name', 'Category', 'Price (KSh)', 'Available', 'Prep minutes', 'Created'],
      (data.menu || []).map(function (m) { return [m.name, m.category, m.price, m.available, m.prep_mins, m.created_at]; }));
    addSheet(wb, 'Orders', ['Order ID', 'Table', 'Status', 'Total (KSh)', 'Items', 'Created'],
      (data.orders || []).map(function (o) { return [o.id, o.table_code, o.status, o.total, Array.isArray(o.items) ? o.items.length : 0, o.created_at]; }));
    var lines = [];
    (data.orders || []).forEach(function (o) {
      (Array.isArray(o.items) ? o.items : []).forEach(function (it) {
        lines.push([o.id, o.created_at, o.table_code, o.status, it.name, it.quantity, it.unit_price, it.line_total]);
      });
    });
    addSheet(wb, 'Order items', ['Order ID', 'When', 'Table', 'Order status', 'Item', 'Quantity', 'Unit price (KSh)', 'Line total (KSh)'], lines);
    addSheet(wb, 'Guests', ['Name', 'Email', 'Phone', 'Loyalty', 'Stays', 'Last visit', 'Notes', 'Created'],
      (data.guests || []).map(function (g) { return [g.name, g.email, g.phone, g.loyalty, g.stays, g.last_visit, g.notes, g.created_at]; }));
    addSheet(wb, 'Stock', ['Item', 'Category', 'Unit', 'Quantity', 'Low-stock level', 'Unit cost (KSh)', 'Supplier', 'Batch', 'Expiry', 'Updated'],
      (data.stock_batches || []).map(function (b) { return [b.name, b.category, b.unit, b.quantity, b.low_stock, b.unit_cost, b.supplier, b.batch_code, b.expiry_date, b.updated_at]; }));
    addSheet(wb, 'Stock changes', ['When', 'Action', 'Actor', 'Item', 'Previous', 'New'],
      (data.stock_log || []).map(function (l) {
        var n = l.new_data || {}, o = l.old_data || {};
        var fields = ['name', 'quantity', 'unit_cost', 'supplier', 'batch_code', 'expiry_date'];
        var before = fields.filter(function (f) { return String(o[f] ?? '') !== String(n[f] ?? ''); })
          .map(function (f) { return f + ': ' + (o[f] ?? '—'); }).join('; ');
        var after = fields.filter(function (f) { return String(o[f] ?? '') !== String(n[f] ?? ''); })
          .map(function (f) { return f + ': ' + (n[f] ?? '—'); }).join('; ');
        return [l.occurred_at, l.action, l.actor_label, n.name || o.name || '', before, after];
      }));
    addSheet(wb, 'Activity', ['When', 'Table', 'Action', 'Entity ID'],
      (data.activity || []).map(function (a) { return [a.occurred_at, a.entity, a.action, a.entity_id]; }));
    return wb;
  }
  function downloadBlob(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }

  async function exportSpreadsheet(id) {
    if (!readReason($('sa-reason'))) return;
    if (!window.ExcelJS) {
      SA.error = 'The spreadsheet library did not load. Check the connection and reload, or use the JSON export.';
      render();
      return;
    }
    SA.busy = true; SA.error = ''; render();
    try {
      var data = await call('super_admin_export_hotel', { p_hotel: id, p_reason: SA.reason });
      var wb = buildWorkbook(data);
      var buf = await wb.xlsx.writeBuffer();
      downloadBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
        'ihotel-' + slug(data.hotel && data.hotel.name) + '-' + new Date().toISOString().slice(0, 10) + '.xlsx');
      SA.busy = false;
      SA.notice = 'Spreadsheet downloaded with 12 sheets. It contains personal data; store it securely.';
      render();
    } catch (e) { fail(e); }
  }

  async function exportHotelJson(id) {
    if (!readReason($('sa-reason'))) return;
    SA.busy = true; render();
    try {
      var data = await call('super_admin_export_hotel', { p_hotel: id, p_reason: SA.reason });
      var blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'ihotel-platform-export-' + slug(data.hotel && data.hotel.name) + '-' + new Date().toISOString().slice(0, 10) + '.json';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      SA.busy = false;
      SA.notice = 'Export downloaded. It contains personal data; store it securely.';
      render();
    } catch (e) { fail(e); }
  }

  async function showDetail(id) {
    if (!readReason($('sa-reason'))) return;
    SA.busy = true; render();
    try {
      SA.detail = await call('super_admin_hotel_detail', { p_hotel: id, p_reason: SA.reason });
      SA.busy = false;
      render();
      var el = document.querySelector('.sa-head');
      if (el) el.scrollIntoView({ behavior: 'smooth' });
    } catch (e) { fail(e); }
  }

  async function saveEdit() {
    var name = $('sa-edit-name').value.trim();
    var mode = $('sa-edit-mode').value;
    if (!readReason($('sa-reason'))) return;
    if (!name) { SA.error = 'Enter a hotel name.'; render(); return; }
    SA.busy = true; render();
    try {
      await call('super_admin_update_hotel', { p_hotel: SA.edit.id, p_name: name, p_mode: mode, p_reason: SA.reason });
      SA.edit = null;
      SA.busy = false;
      await openWithNotice('Hotel details updated and recorded in the audit log.');
    } catch (e) { fail(e); }
  }

  async function confirmAccess(activate) {
    if (!SA.access) return;
    if (!readReason($('sa-reason'))) return;
    if (!activate) {
      var typed = ($('sa-access-name') || {}).value || '';
      if (typed.trim() !== SA.access.hotel.name) {
        SA.error = 'Type the hotel name exactly as shown. Nothing was changed.';
        render();
        return;
      }
    }
    var hotel = SA.access.hotel;
    SA.busy = true; SA.error = ''; render();
    try {
      await call('super_admin_set_hotel_access', {
        p_hotel: hotel.id, p_active: !!activate, p_reason: SA.reason
      });
      SA.access = null;
      SA.busy = false;
      await openWithNotice(activate
        ? '“' + hotel.name + '” is active again. The owner and staff can sign in to it.'
        : '“' + hotel.name + '” is deactivated. Its records are untouched.');
    } catch (e) { fail(e); }
  }

  async function confirmDeleteHotel() {
    var typed = $('sa-delete-name').value;
    if (!readReason($('sa-reason'))) return;
    SA.busy = true; render();
    try {
      var res = await call('super_admin_delete_hotel', {
        p_hotel: SA.confirm.id, p_confirm_name: typed, p_reason: SA.reason
      });
      SA.confirm = null;
      SA.busy = false;
      await openWithNotice('Deleted “' + res.deleted_name + '”. ' + (res.storage_images_queued || 0) + ' image file(s) queued for storage cleanup.');
    } catch (e) { fail(e); }
  }

  async function confirmDeleteAccount() {
    var typed = $('sa-delete-email').value;
    if (!readReason($('sa-reason'))) return;
    SA.busy = true; render();
    try {
      var res = await call('super_admin_delete_account', {
        p_user: SA.confirm.id, p_confirm_email: typed, p_reason: SA.reason
      });
      SA.confirm = null;
      SA.busy = false;
      await openWithNotice('Deleted login ' + res.deleted_email + '. Hotel records were kept.');
    } catch (e) { fail(e); }
  }

  /* ------------------------------------------------------------- bindings */
  function bind() {
    var app = $('app');
    if (!app) return;
    var reason = $('sa-reason');
    if (reason) reason.oninput = function () { SA.reason = reason.value.trim(); };
    var back = $('sa-back');
    if (back) back.onclick = function () {
      document.body.classList.remove('platform-admin-mode');
      if (typeof window.load === 'function') window.load(); else location.reload();
    };
    var createHotel = $('sa-create-hotel');
    if (createHotel) createHotel.onclick = function () {
      document.body.classList.remove('platform-admin-mode');
      if (typeof window.setup === 'function') window.setup(); else location.reload();
    };
    var signout = $('sa-signout');
    if (signout) signout.onclick = async function () {
      hideButton();
      document.body.classList.remove('platform-admin-mode');
      await SA.client.auth.signOut();
      location.reload();
    };
    document.querySelectorAll('[data-sa-tab]').forEach(function (b) {
      b.onclick = function () {
        SA.view = b.dataset.saTab; SA.offset = 0; SA.search = ''; SA.detail = null; SA.access = null; SA.error = ''; SA.notice = '';
        render();
        if (!gate() && SA.reason) refresh();
      };
    });
    var cont = $('sa-continue');
    if (cont) cont.onclick = function () { if (readReason($('sa-reason'))) refresh(); };
    var enroll = $('sa-enroll-start');
    if (enroll) enroll.onclick = startEnroll;
    var cancelEnroll = $('sa-enroll-cancel');
    if (cancelEnroll) cancelEnroll.onclick = function () { SA.enroll = null; render(); };
    var verify = $('sa-verify-form');
    if (verify) verify.onsubmit = function (e) {
      e.preventDefault();
      var code = ($('sa-code').value || '').trim();
      if (!/^\d{6,8}$/.test(code)) { SA.error = 'Enter the 6-digit code from your authenticator app.'; render(); return; }
      if (SA.enroll) verifyEnrollment(code); else verifyChallenge(code);
    };

    var search = $('sa-search');
    if (search) {
      var go = function () { SA.search = search.value.trim(); SA.offset = 0; refresh(); };
      search.onkeydown = function (e) { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); go(); } };
      var sgo = $('sa-search-go'); if (sgo) sgo.onclick = go;
      var scl = $('sa-search-clear');
      if (scl) scl.onclick = function () { SA.search = ''; SA.offset = 0; refresh(); };
    }
    var prev = $('sa-prev');
    if (prev) prev.onclick = function () { SA.reason = ($('sa-reason') || {}).value ? $('sa-reason').value.trim() : SA.reason; SA.offset = Math.max(0, SA.offset - 25); refresh(); };
    var next = $('sa-next');
    if (next) next.onclick = function () { SA.reason = ($('sa-reason') || {}).value ? $('sa-reason').value.trim() : SA.reason; SA.offset += 25; refresh(); };

    var accountSearch = $('sa-account-search');
    if (accountSearch) {
      var ago = function () { SA.search = accountSearch.value.trim(); SA.offset = 0; refresh(); };
      accountSearch.onkeydown = function (e) { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); ago(); } };
      var asg = $('sa-account-search-go'); if (asg) asg.onclick = ago;
    }
    var aprev = $('sa-acc-prev');
    if (aprev) aprev.onclick = function () { SA.reason = ($('sa-reason') || {}).value ? $('sa-reason').value.trim() : SA.reason; SA.offset = Math.max(0, SA.offset - 25); refresh(); };
    var anext = $('sa-acc-next');
    if (anext) anext.onclick = function () { SA.reason = ($('sa-reason') || {}).value ? $('sa-reason').value.trim() : SA.reason; SA.offset += 25; refresh(); };

    document.querySelectorAll('[data-sa-export]').forEach(function (b) {
      b.onclick = function () { exportSpreadsheet(b.dataset.saExport); };
    });
    document.querySelectorAll('[data-sa-export-json]').forEach(function (b) {
      b.onclick = function () { exportHotelJson(b.dataset.saExportJson); };
    });
    document.querySelectorAll('[data-sa-access]').forEach(function (b) {
      b.onclick = function () {
        if (!readReason($('sa-reason'))) return;
        var h = SA.hotels.filter(function (x) { return x.id === b.dataset.saAccess; })[0];
        if (!h) return;
        SA.access = { hotel: h, activate: b.dataset.saActivate === '1' };
        SA.detail = null; SA.edit = null; SA.confirm = null;
        render();
      };
    });
    var accessCancel = $('sa-access-cancel');
    if (accessCancel) accessCancel.onclick = function () { SA.access = null; render(); };
    var accessForm = $('sa-access-form');
    if (accessForm) accessForm.onsubmit = function (e) { e.preventDefault(); confirmAccess(false); };
    var accessConfirm = $('sa-access-confirm');
    if (accessConfirm) accessConfirm.onclick = function () { confirmAccess(true); };
    var statusSelect = $('sa-status');
    if (statusSelect) statusSelect.onchange = function () { SA.status = statusSelect.value; SA.offset = 0; refresh(); };
    document.querySelectorAll('[data-sa-hotel]').forEach(function (b) {
      b.onclick = function () { showDetail(b.dataset.saHotel); };
    });
    document.querySelectorAll('[data-sa-edit]').forEach(function (b) {
      b.onclick = function () {
        if (!readReason($('sa-reason'))) return;
        var h = SA.hotels.filter(function (x) { return x.id === b.dataset.saEdit; })[0];
        if (h) { SA.edit = h; SA.detail = null; SA.confirm = null; render(); }
      };
    });
    document.querySelectorAll('[data-sa-delete]').forEach(function (b) {
      b.onclick = function () {
        if (!readReason($('sa-reason'))) return;
        var h = SA.hotels.filter(function (x) { return x.id === b.dataset.saDelete; })[0];
        if (h) { SA.confirm = h; SA.detail = null; SA.edit = null; render(); }
      };
    });
    document.querySelectorAll('[data-sa-account]').forEach(function (b) {
      b.onclick = function () {
        if (!readReason($('sa-reason'))) return;
        SA.confirm = { id: b.dataset.saAccount, email: b.dataset.saEmail };
        SA.detail = null; SA.edit = null;
        render();
      };
    });
    var close = $('sa-detail-close');
    if (close) close.onclick = function () { SA.detail = null; render(); };
    var editForm = $('sa-edit-form');
    if (editForm) editForm.onsubmit = function (e) { e.preventDefault(); saveEdit(); };
    var editCancel = $('sa-edit-cancel');
    if (editCancel) editCancel.onclick = function () { SA.edit = null; render(); };
    var delForm = $('sa-delete-form');
    if (delForm) delForm.onsubmit = function (e) { e.preventDefault(); confirmDeleteHotel(); };
    var delCancel = $('sa-delete-cancel');
    if (delCancel) delCancel.onclick = function () { SA.confirm = null; render(); };
    var accForm = $('sa-delete-account-form');
    if (accForm) accForm.onsubmit = function (e) { e.preventDefault(); confirmDeleteAccount(); };
    var accCancel = $('sa-delete-account-cancel');
    if (accCancel) accCancel.onclick = function () { SA.confirm = null; render(); };

    document.querySelectorAll('[data-sa-billing-start]').forEach(function (b) {
      b.onclick = function () {
        var h = ((SA.billing && SA.billing.hotels) || []).filter(function (x) { return x.hotel_id === b.dataset.saBillingStart; })[0];
        if (!h) return;
        var due = h.next_due_at ? new Date(h.next_due_at) : new Date();
        if (due.getTime() < Date.now()) due = new Date();
        SA.billingForm = { kind: 'start', hotel: h, amount: h.amount_kes || 1200, due: localInput(due), note: SA.reason };
        SA.error = ''; SA.notice = '';
        render();
      };
    });
    document.querySelectorAll('[data-sa-bill-paid], [data-sa-bill-waive]').forEach(function (b) {
      b.onclick = function () {
        var paid = !!b.dataset.saBillPaid;
        var id = paid ? b.dataset.saBillPaid : b.dataset.saBillWaive;
        var h = ((SA.billing && SA.billing.hotels) || []).filter(function (x) { return x.hotel_id === b.dataset.saBillHotel; })[0] || {};
        var inv = ((h.invoices || []).filter(function (i) { return i.id === id; })[0]) || {};
        SA.billingForm = { kind: paid ? 'paid' : 'waive', hotel: h, invoiceId: id, number: inv.number || 'invoice', note: SA.reason };
        SA.error = ''; SA.notice = '';
        render();
      };
    });
    document.querySelectorAll('[data-sa-billing-trial]').forEach(function (b) {
      b.onclick = function () {
        var h = ((SA.billing && SA.billing.hotels) || []).filter(function (x) { return x.hotel_id === b.dataset.saBillingTrial; })[0];
        if (!h) return;
        SA.billingForm = { kind: 'trial', hotel: h, days: 7, note: SA.reason };
        SA.error = ''; SA.notice = '';
        render();
      };
    });
    var billingRun = $('sa-billing-run');
    if (billingRun) billingRun.onclick = function () {
      SA.billingForm = { kind: 'run', note: SA.reason };
      SA.error = ''; SA.notice = '';
      render();
    };
    var billingSettings = $('sa-billing-settings');
    if (billingSettings) billingSettings.onclick = function () {
      SA.billingForm = { kind: 'settings', note: SA.reason };
      SA.error = ''; SA.notice = '';
      render();
    };
    var billingForm = $('sa-billing-form');
    if (billingForm) billingForm.onsubmit = function (e) { e.preventDefault(); submitBillingForm(); };
    var billingCancel = $('sa-billing-cancel');
    if (billingCancel) billingCancel.onclick = function () { SA.billingForm = null; SA.error = ''; render(); };
  }

  /* ------------------------------------------------------------------ api */
  var platformButton = $('platform-admin');
  if (platformButton) {
    platformButton.onclick = function () { open(); };
  }

  window.iHotelSuperAdmin = {
    boot: boot,
    open: open,
    isMember: isMember,
    hide: hideButton,
    _state: SA,
    _explain: explain,
    _buildWorkbook: buildWorkbook
  };
})();
