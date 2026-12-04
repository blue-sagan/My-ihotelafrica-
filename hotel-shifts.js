(function (root) {
  'use strict';

  const TIME_ZONE = 'Africa/Nairobi';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);

  function localDateValue(date) {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(date);
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return values.year + '-' + values.month + '-' + values.day;
  }

  function dateDaysAgo(days) {
    const date = new Date();
    date.setUTCDate(date.getUTCDate() - days);
    return localDateValue(date);
  }

  function dateTime(value) {
    if (!value) return '—';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('en-KE', { timeZone: TIME_ZONE });
  }

  function duration(minutes) {
    const total = Math.max(0, Number(minutes) || 0);
    const hours = Math.floor(total / 60);
    const remainder = total % 60;
    return hours + 'h ' + remainder + 'm';
  }

  function errorText(error) {
    const raw = String(error?.message || '');
    if (/active_hotel_staff_account_required/i.test(raw)) {
      return 'This login is not linked to an active staff account for this property. Ask an Admin to activate or link your staff profile.';
    }
    if (/subscription_feature_not_included/i.test(raw)) {
      return 'Staff shift tracking is available on Pro / Growth and Enterprise / Plus.';
    }
    return raw || 'The shift request could not be completed. Refresh and try again.';
  }

  function shiftRows(rows) {
    if (!Array.isArray(rows) || !rows.length) return '<p class="muted">No shifts recorded for this period.</p>';
    return '<div style="overflow-x:auto"><table><thead><tr><th>Staff member</th><th>Role</th><th>Started</th><th>Ended</th><th>Duration</th><th>Notes</th></tr></thead><tbody>' +
      rows.map(row => '<tr><td>' + esc(row.staff_name) + '</td><td>' + esc(row.staff_role) +
        '</td><td>' + esc(dateTime(row.started_at)) + '</td><td>' + esc(dateTime(row.ended_at)) +
        '</td><td>' + esc(duration(row.duration_minutes)) + '</td><td>' +
        esc([row.start_note, row.end_note].filter(Boolean).join(' · ') || '—') + '</td></tr>').join('') +
      '</tbody></table></div>';
  }

  async function render(mountId, context) {
    const rootElement = document.getElementById(mountId);
    if (!rootElement) return;

    const ctx = context || {};
    const db = ctx.db;
    const hotel = ctx.hotel;
    const role = ctx.role;
    const session = ctx.session;

    if (!db || !hotel?.id || !session?.user?.id) {
      rootElement.innerHTML = '<section class="panel error">The property and signed-in account could not be verified.</section>';
      return;
    }

    const manager = hotel.owner_id === session.user.id || role === 'Admin' || role === 'Manager';
    let plan = hotel.plan_tier || 'starter';
    if (hotel.owner_id === session.user.id) {
      const billing = await db.rpc('billing_my_status', { p_hotel: hotel.id });
      if (!billing.error && billing.data?.plan_tier) plan = billing.data.plan_tier;
    }

    if (!['pro', 'enterprise'].includes(plan)) {
      rootElement.innerHTML = '<section class="panel"><p class="muted">STAFF OPERATIONS</p><h2>Staff shifts</h2><p>Shift tracking is included in Pro / Growth and Enterprise / Plus. Upgrade from Hotel settings → Subscription.</p></section>';
      return;
    }

    const statusResult = await db.rpc('hotel_staff_shift_status', { p_hotel: hotel.id });
    const statusData = statusResult.error ? null : (statusResult.data || {});
    const openShift = statusData?.open_shift || null;
    const recent = statusData?.recent_shifts || [];
    const reportFrom = ctx.reportFrom || dateDaysAgo(6);
    const reportTo = ctx.reportTo || localDateValue(new Date());

    let reportResult = null;
    if (manager) {
      reportResult = await db.rpc('hotel_staff_shift_report', {
        p_hotel: hotel.id, p_from: reportFrom, p_to: reportTo
      });
    }

    const selfPanel = statusResult.error
      ? '<section class="panel"><h2>Your shift</h2><p class="notice">' + esc(errorText(statusResult.error)) + '</p></section>'
      : '<section class="panel"><p class="muted">PERSONAL ATTENDANCE</p><h2>Your shift</h2><p>' +
        '<strong>' + esc(statusData.staff?.name || 'Staff member') + '</strong> · ' +
        esc(statusData.staff?.role || role || 'Staff') + '</p>' +
        (openShift
          ? '<p class="notice"><strong>Shift is active.</strong> Started ' + esc(dateTime(openShift.started_at)) + '</p>'
          : '<p class="notice">No active shift. Start your shift when you begin work.</p>') +
        '<form id="shift-punch-form"><div class="field"><label for="shift-note">Note (optional)</label>' +
        '<input id="shift-note" name="note" maxlength="250" placeholder="e.g. Opening shift"></div>' +
        '<button class="primary" type="submit">' + (openShift ? 'End shift' : 'Start shift') + '</button>' +
        '</form><h3>Recent personal shifts</h3>' +
        (recent.length ? '<div style="overflow-x:auto"><table><thead><tr><th>Started</th><th>Ended</th><th>Duration</th></tr></thead><tbody>' +
          recent.map(row => '<tr><td>' + esc(dateTime(row.started_at)) + '</td><td>' +
            esc(dateTime(row.ended_at)) + '</td><td>' + esc(duration(row.duration_minutes)) +
            '</td></tr>').join('') + '</tbody></table></div>'
          : '<p class="muted">No personal shift history yet.</p>') + '</section>';

    let reportPanel = '';
    if (manager) {
      reportPanel = '<section class="panel"><p class="muted">MANAGEMENT REPORT</p><h2>Staff shift report</h2>' +
        '<form id="shift-report-form" class="grid">' +
        '<div class="field"><label for="shift-report-from">From</label><input id="shift-report-from" name="from" type="date" required value="' + esc(reportFrom) + '"></div>' +
        '<div class="field"><label for="shift-report-to">To</label><input id="shift-report-to" name="to" type="date" required value="' + esc(reportTo) + '"></div>' +
        '<div class="field" style="align-self:end"><button class="primary" type="submit">Refresh report</button></div></form>' +
        '<p id="shift-report-status" class="error" role="status" aria-live="polite"></p>' +
        '<div id="shift-report-result">' +
        (reportResult?.error
          ? '<p class="error">' + esc(errorText(reportResult.error)) + '</p>'
          : '<p><strong>' + esc(reportResult?.data?.shift_count ?? 0) + '</strong> shifts · <strong>' +
            esc(reportResult?.data?.total_recorded_hours ?? 0) + '</strong> recorded hours</p>' +
            shiftRows(reportResult?.data?.shifts || []) +
            (reportResult?.data?.truncated ? '<p class="muted">Only the latest 500 shifts are shown.</p>' : '')) +
        '</div></section>';
    }

    rootElement.innerHTML = '<section class="panel"><p class="muted">STAFF OPERATIONS</p><h1>Staff shifts</h1>' +
      '<p>Record shift start and end times in the Africa/Nairobi timezone. Managers can review a date-bounded report.</p>' +
      (ctx.flash ? '<p class="notice" role="status">' + esc(ctx.flash) + '</p>' : '') +
      '<p class="muted">Shift tracking supports attendance and operational reporting only; this is not a payroll calculation or an approved timesheet.</p></section>' +
      selfPanel + reportPanel;

    const punchForm = rootElement.querySelector('#shift-punch-form');
    if (punchForm) {
      punchForm.onsubmit = async event => {
        event.preventDefault();
        const button = punchForm.querySelector('button[type="submit"]');
        const note = String(new FormData(punchForm).get('note') || '').trim();
        button.disabled = true;
        const result = await db.rpc('hotel_staff_shift_punch', {
          p_hotel: hotel.id,
          p_action: openShift ? 'end' : 'start',
          p_note: note
        });
        if (result.error) {
          button.disabled = false;
          const alert = document.createElement('p');
          alert.className = 'error';
          alert.setAttribute('role', 'alert');
          alert.textContent = errorText(result.error);
          punchForm.appendChild(alert);
          return;
        }
        await render(mountId, { ...ctx, flash: result.data?.message || 'Shift updated.' });
      };
    }

    const reportForm = rootElement.querySelector('#shift-report-form');
    if (reportForm) {
      reportForm.onsubmit = async event => {
        event.preventDefault();
        const values = new FormData(reportForm);
        const from = String(values.get('from') || '');
        const to = String(values.get('to') || '');
        const status = rootElement.querySelector('#shift-report-status');
        const target = rootElement.querySelector('#shift-report-result');
        const startMs = Date.parse(from + 'T12:00:00Z');
        const endMs = Date.parse(to + 'T12:00:00Z');
        if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs || endMs - startMs > 30 * 86400000) {
          status.textContent = 'Choose a valid range of up to 31 days.';
          return;
        }
        const button = reportForm.querySelector('button[type="submit"]');
        button.disabled = true;
        status.textContent = 'Loading report…';
        const result = await db.rpc('hotel_staff_shift_report', {
          p_hotel: hotel.id, p_from: from, p_to: to
        });
        button.disabled = false;
        if (result.error) {
          status.textContent = errorText(result.error);
          return;
        }
        status.textContent = '';
        target.innerHTML = '<p><strong>' + esc(result.data?.shift_count ?? 0) +
          '</strong> shifts · <strong>' + esc(result.data?.total_recorded_hours ?? 0) +
          '</strong> recorded hours</p>' + shiftRows(result.data?.shifts || []) +
          (result.data?.truncated ? '<p class="muted">Only the latest 500 shifts are shown.</p>' : '');
      };
    }
  }

  root.iHotelShifts = Object.freeze({ render });
})(window);
