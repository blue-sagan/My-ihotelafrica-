/* Service watch — where work slows down, and what a manager does about it.
 *
 * Design rules this file follows, and the tests enforce:
 *   • the panel says what is NOT measured, before it shows any name;
 *   • a "signal" is a prompt to have a conversation, never a verdict about a person;
 *   • every row shows the orders/tasks/alerts behind it, so it can be checked;
 *   • no number is shown for someone with too little data — "no data" is a real answer;
 *   • the person named in a note sees it and can answer it from their own screen.
 */
(function () {
  'use strict';

  const escHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const LABEL = {
    clear: { text: 'Within target', tone: 'ok' },
    watch: { text: 'Worth watching', tone: 'warn' },
    talk: { text: 'Have a conversation', tone: 'alert' },
    no_data: { text: 'Not enough data', tone: 'muted' }
  };

  const SIGNAL_ORDER = { talk: 0, watch: 1, clear: 2, no_data: 3 };

  const minutes = (value) => {
    if (value === null || value === undefined) return '—';
    const n = Number(value);
    if (!Number.isFinite(n)) return '—';
    if (n < 1) return `${Math.round(n * 60)}s`;
    if (n < 90) return `${n % 1 === 0 ? n : n.toFixed(1)} min`;
    const hours = Math.floor(n / 60);
    const rest = Math.round(n % 60);
    return `${hours}h ${rest}m`;
  };

  const when = (value) => {
    if (!value) return '';
    const diff = (Date.now() - new Date(value).getTime()) / 1000;
    if (diff < 60) return 'just now';
    if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)} hr ago`;
    return new Date(value).toLocaleDateString();
  };

  function badge(signal) {
    const item = LABEL[signal] || LABEL.no_data;
    return `<span class="att-badge" data-tone="${item.tone}">${escHtml(item.text)}</span>`;
  }

  function evidenceList(row, kind) {
    const items = Array.isArray(row.evidence) ? row.evidence : [];
    if (!items.length) return '';
    const label = (e) => {
      if (kind === 'kitchen') {
        return `${e.kind === 'prepared slowly' ? 'Ticket prepared' : 'Ticket claimed'} in ${minutes(e.minutes)}`
          + ` · order ${escHtml(String(e.order_id || '').slice(0, 8))}`;
      }
      if (kind === 'housekeeping') return `${escHtml(e.title || 'Task')} · ${escHtml(e.kind)} · waiting ${minutes(e.waiting_minutes)}`;
      return `Table alert raised ${escHtml(when(e.raised_at))}${e.unanswered ? ' · never answered' : ''}`;
    };
    return `<ul class="att-evidence">${items.map((e) => `<li>${label(e)}</li>`).join('')}</ul>`;
  }

  function personRow(row, kind, { canNote } = {}) {
    const counts = kind === 'kitchen'
      ? `${row.claimed + row.readied} ticket${row.claimed + row.readied === 1 ? '' : 's'} · ${row.slow_claims + row.late_prep} past target`
      : kind === 'housekeeping'
        ? `${row.assigned} assigned · ${row.not_started + row.stalled} waiting`
        : `${row.alerts} alert${row.alerts === 1 ? '' : 's'} · ${row.unanswered_count} unanswered`;
    return `<article class="att-person" data-signal="${escHtml(row.signal)}" data-staff="${escHtml(row.staff_id)}">
      <div class="att-person-head">
        <div>
          <strong>${escHtml(row.name)}</strong>
          <div class="muted">${escHtml(counts)}${row.median_accept_minutes != null ? ` · claims in ${minutes(row.median_accept_minutes)}` : ''}${row.median_prep_minutes != null ? ` · ready in ${minutes(row.median_prep_minutes)}` : ''}${row.median_minutes != null ? ` · answered in ${minutes(row.median_minutes)}` : ''}</div>
        </div>
        ${badge(row.signal)}
      </div>
      <p class="att-explain">${escHtml(row.explain)}</p>
      ${evidenceList(row, kind)}
      ${canNote && row.signal !== 'no_data' ? `<div class="actions"><button type="button" class="att-note" data-staff="${escHtml(row.staff_id)}" data-kind="${escHtml(kind)}" data-name="${escHtml(row.name)}">Record a conversation</button></div>` : ''}
    </article>`;
  }

  function section(title, rows, kind, options) {
    const sorted = rows.toSorted((a, b) => (SIGNAL_ORDER[a.signal] ?? 9) - (SIGNAL_ORDER[b.signal] ?? 9));
    const attention = sorted.filter((r) => r.signal === 'talk' || r.signal === 'watch').length;
    return `<section class="panel att-section" aria-labelledby="att-h-${kind}">
      <h3 id="att-h-${kind}">${escHtml(title)}</h3>
      ${attention ? `<p class="muted">${attention} of ${sorted.length} need a conversation or a closer look.</p>`
                  : '<p class="muted">Nothing here needs attention in this window.</p>'}
      ${sorted.length ? sorted.map((r) => personRow(r, kind, options)).join('') : '<p class="muted">No one in this role had recorded work.</p>'}
    </section>`;
  }

  function notesPanel(notes) {
    const open = (notes || []).filter((n) => n.state !== 'closed');
    return `<section class="panel att-section" aria-labelledby="att-h-notes">
      <h3 id="att-h-notes">Conversations recorded</h3>
      <p class="muted">A note is written by a manager, is visible to the person named, and disappears after 90 days. Nothing on this page creates a note by itself.</p>
      ${open.length ? open.map((n) => `<article class="att-note-card" data-state="${escHtml(n.state)}">
        <div class="att-person-head"><div><strong>${escHtml(n.name)}</strong><div class="muted">${escHtml(n.kind)} · ${escHtml(when(n.created_at))} · expires ${escHtml(new Date(n.expires_at).toLocaleDateString())}</div></div>${badge(n.state === 'disputed' ? 'watch' : 'clear')}</div>
        <p>${escHtml(n.body)}</p>
        ${n.reply ? `<div class="att-reply"><strong>Their reply:</strong> ${escHtml(n.reply)}</div>` : '<p class="muted">No reply yet.</p>'}
        ${n.state !== 'discussed' ? `<div class="actions"><button type="button" class="att-close" data-note="${escHtml(n.id)}">Mark as discussed</button></div>` : ''}
      </article>`).join('') : '<p class="muted">No conversations recorded in this window.</p>'}
    </section>`;
  }

  function limitsPanel(report) {
    const notMeasured = Array.isArray(report.not_measured) ? report.not_measured : [];
    return `<section class="panel att-limits" aria-labelledby="att-h-limits">
      <h3 id="att-h-limits">What this page cannot tell you</h3>
      <ul>${notMeasured.map((item) => `<li>${escHtml(item)}</li>`).join('')}</ul>
      <p class="notice"><strong>How to use it:</strong> ${escHtml(report.how_to_use || '')}</p>
      <p class="muted">A person is only named when at least ${escHtml(report?.limits?.min_events ?? 3)} of their own recorded actions fall in the window. ${escHtml(report?.limits?.note || '')}</p>
    </section>`;
  }

  function thresholdsPanel(report, canManage) {
    const t = report.thresholds || {};
    if (!canManage) return '';
    return `<section class="panel att-section" aria-labelledby="att-h-targets">
      <h3 id="att-h-targets">Targets for this hotel</h3>
      <p class="muted">Judged against your own house standard, not against another hotel or another person.</p>
      <form id="att-thresholds" class="grid">
        <div class="field"><label for="att-accept">Claim an order within (minutes)</label><input id="att-accept" name="accept_minutes" type="number" min="1" max="120" value="${escHtml(t.accept_minutes ?? 5)}"></div>
        <div class="field"><label for="att-prep">Order ready within (minutes)</label><input id="att-prep" name="prep_minutes" type="number" min="1" max="240" value="${escHtml(t.prep_minutes ?? 20)}"></div>
        <div class="field"><label for="att-task">Start a housekeeping task within (minutes)</label><input id="att-task" name="task_minutes" type="number" min="5" max="1440" value="${escHtml(t.task_minutes ?? 60)}"></div>
        <div class="field"><label for="att-min">Minimum recorded actions before naming anyone</label><input id="att-min" name="min_events" type="number" min="2" max="20" value="${escHtml(t.min_events ?? 3)}"></div>
      </form>
      <div class="actions"><button type="button" id="att-save-thresholds">Save targets</button></div>
      <p class="muted" id="att-threshold-status" role="status"></p>
    </section>`;
  }

  async function renderServiceWatch(mountId) {
    const el = document.getElementById(mountId);
    if (!el) return;
    const propertyId = hotel?.id;
    el.innerHTML = '<p class="muted">Reading the last two weeks of work…</p>';
    let result;
    try { result = await db.rpc('attention_report', { p_hotel: propertyId }); }
    catch { el.innerHTML = '<div class="panel error">Could not load Service watch. Check your connection and open it again.</div>'; return; }
    if (hotel?.id !== propertyId || !document.getElementById(mountId)) return;
    if (result.error) {
      el.innerHTML = `<div class="panel error">${escHtml(/not authorized/i.test(result.error.message)
        ? 'Only an owner or manager can open Service watch.'
        : result.error.message)}</div>`;
      return;
    }
    const report = result.data || {};
    const stations = Array.isArray(report.stations) ? report.stations : [];
    const unclaimed = report.unclaimed_orders || {};
    el.innerHTML = `
      <section class="panel">
        <h2>Service watch</h2>
        <p class="muted">Built from timestamps the system already records: when an order was placed, claimed and made ready; when a housekeeping task was assigned and started; when a table alert was answered. It shows where work slowed — not who is lazy. Reasons (a broken oven, a stock-out, a power cut) look the same in this data, so ask before concluding.</p>
        <p class="muted">Last ${escHtml(report.window_days ?? 14)} days · kitchen median ${minutes(report.hotel_kitchen_median_minutes)} · orders nobody picked up: ${escHtml(unclaimed.waiting_now ?? 0)} waiting, ${escHtml(unclaimed.waiting_over_target ?? 0)} past target.</p>
      </section>
      ${limitsPanel(report)}
      ${section('Kitchen', Array.isArray(report.kitchen) ? report.kitchen : [], 'kitchen', { canNote: true })}
      ${section('Housekeeping', Array.isArray(report.housekeeping) ? report.housekeeping : [], 'housekeeping', { canNote: true })}
      ${section('Table service', Array.isArray(report.floor) ? report.floor : [], 'floor', { canNote: true })}
      ${stations.length ? `<section class="panel att-section"><h3>Kitchen stations</h3>
        <p class="muted">A drawn station only reports whether people were inside it. It never says who, or what they were doing.</p>
        ${stations.map((s) => `<div class="att-station"><strong>${escHtml(s.station)}</strong>
          <span>${s.present ? 'Someone seen' : 'Nobody seen'} · ${s.stale ? 'camera has stopped reporting' : escHtml(when(s.last_seen))}</span></div>`).join('')}
      </section>` : ''}
      ${notesPanel(report.notes)}
      ${thresholdsPanel(report, true)}
      <div id="att-note-form"></div>`;

    el.querySelectorAll('[data-tone]').forEach(() => {});
    el.querySelectorAll('.att-note').forEach((button) => {
      button.onclick = () => openNoteForm(el, button.dataset.staff, button.dataset.kind, button.dataset.name);
    });
    el.querySelectorAll('.att-close').forEach((button) => {
      button.onclick = async () => {
        button.disabled = true;
        const response = await db.rpc('attention_close', { p_note: button.dataset.note, p_state: 'discussed' });
        if (response.error) { button.disabled = false; return; }
        await renderServiceWatch(mountId);
      };
    });
    const save = document.getElementById('att-save-thresholds');
    if (save) save.onclick = async () => {
      const status = document.getElementById('att-threshold-status');
      const read = (id) => Number(document.getElementById(id).value);
      status.textContent = 'Saving…';
      const response = await db.rpc('attention_config_set', {
        p_hotel: propertyId,
        p_config: {
          accept_minutes: read('att-accept'), prep_minutes: read('att-prep'),
          task_minutes: read('att-task'), min_events: read('att-min')
        }
      });
      if (response.error) { status.textContent = `Targets not saved: ${response.error.message}`; return; }
      status.textContent = 'Targets saved.';
      await renderServiceWatch(mountId);
    };
  }

  function openNoteForm(el, staffId, kind, name) {
    const mount = document.getElementById('att-note-form');
    if (!mount) return;
    mount.innerHTML = `<section class="panel">
      <h3>Record a conversation with ${escHtml(name)}</h3>
      <p class="muted">This is visible to ${escHtml(name)} on their own screen, and to you. It is a record of a conversation you are about to have — not a warning, and not a deduction.</p>
      <div class="field"><label for="att-note-body">What will you say, and what needs to change?</label>
        <textarea id="att-note-body" rows="4" maxlength="2000" placeholder="e.g. Three tickets sat on the pass for over thirty minutes on Saturday. Let us agree on who calls the pass at peak."></textarea></div>
      <div class="actions"><button type="button" class="primary" id="att-note-send">Save note</button>
        <button type="button" id="att-note-cancel">Cancel</button></div>
      <p class="muted" id="att-note-status" role="status"></p>
    </section>`;
    mount.scrollIntoView({ block: 'nearest' });
    document.getElementById('att-note-cancel').onclick = () => { mount.replaceChildren(); };
    document.getElementById('att-note-send').onclick = async () => {
      const body = document.getElementById('att-note-body').value.trim();
      const status = document.getElementById('att-note-status');
      if (body.length < 10) { status.textContent = 'Write a sentence the person can act on.'; return; }
      status.textContent = 'Saving…';
      const response = await db.rpc('attention_note', {
        p_hotel: hotel.id, p_staff: staffId, p_kind: kind === 'floor' ? 'floor' : kind, p_body: body, p_evidence: '[]'
      });
      if (response.error) { status.textContent = `Not saved: ${response.error.message}`; return; }
      await renderServiceWatch('att-mount');
    };
  }

  /* ── the staff member's own view ─────────────────────────────────────────*/
  async function renderMyRecord(mountId) {
    const el = document.getElementById(mountId);
    if (!el) return;
    const propertyId = hotel?.id;
    el.innerHTML = '<p class="muted">Loading your record…</p>';
    let result;
    try { result = await db.rpc('attention_my_record', { p_hotel: propertyId }); }
    catch { el.innerHTML = '<div class="panel error">Could not load your record. Check your connection.</div>'; return; }
    if (hotel?.id !== propertyId || !document.getElementById(mountId)) return;
    if (result.error) { el.innerHTML = `<div class="panel error">${escHtml(result.error.message)}</div>`; return; }
    const data = result.data || {};
    const mine = data.mine;
    if (!mine) {
      el.innerHTML = `<section class="panel"><h2>My record</h2><p>${escHtml(data.explain || 'No personal record is kept for this account.')}</p></section>`;
      return;
    }
    const all = [...(mine.kitchen || []), ...(mine.housekeeping || []), ...(mine.floor || [])];
    const notes = Array.isArray(data.notes) ? data.notes : [];
    el.innerHTML = `
      <section class="panel">
        <h2>My record</h2>
        <p class="muted">This is everything the system measures about your work, shown to you exactly as your manager sees it. It is timing, not opinion: how long orders took to claim and finish, tasks to start, alerts to answer.</p>
        <p class="muted">Targets at this hotel: claim an order within ${escHtml(data.thresholds?.accept_minutes ?? 5)} minutes, ready within ${escHtml(data.thresholds?.prep_minutes ?? 20)}, start a task within ${escHtml(data.thresholds?.task_minutes ?? 60)}. Kitchen median for the whole hotel: ${minutes(data.hotel_kitchen_median_minutes)}.</p>
      </section>
      ${all.length ? all.map((row) => `<section class="panel att-section">
        <div class="att-person-head"><div><strong>${escHtml(row.role)} · last ${escHtml(data.thresholds ? '' : '')}window</strong>
          <div class="muted">${row.role === 'Kitchen' ? `${row.claimed} claimed · ${row.readied} readied` : row.role === 'Housekeeping' ? `${row.assigned} tasks assigned` : `${row.alerts} alerts on your tables`}</div></div>${badge(row.signal)}</div>
        <p class="att-explain">${escHtml(row.explain)}</p>
        ${evidenceList(row, row.role === 'Kitchen' ? 'kitchen' : row.role === 'Housekeeping' ? 'housekeeping' : 'floor')}
      </section>`).join('') : '<section class="panel"><p class="muted">No work has been recorded for you in this window — nothing is inferred from that.</p></section>'}
      <section class="panel att-section">
        <h3>Notes about you</h3>
        ${notes.length ? notes.map((n) => `<article class="att-note-card" data-state="${escHtml(n.state)}">
          <div class="att-person-head"><div><strong>${escHtml(n.kind)}</strong><div class="muted">${escHtml(when(n.created_at))} · disappears ${escHtml(new Date(n.expires_at).toLocaleDateString())}</div></div></div>
          <p>${escHtml(n.body)}</p>
          ${n.reply ? `<div class="att-reply"><strong>Your reply:</strong> ${escHtml(n.reply)}</div>` : `<div class="field"><label for="att-reply-${escHtml(n.id)}">Your side of it</label>
            <textarea id="att-reply-${escHtml(n.id)}" rows="3" maxlength="1000"></textarea></div>
            <div class="actions"><button type="button" data-reply="${escHtml(n.id)}">Send my reply</button></div>`}
        </article>`).join('') : '<p class="muted">No notes have been written about you.</p>'}
      </section>
      <section class="panel att-limits">
        <h3>What this does not measure</h3>
        <ul>${(data.not_measured || []).map((item) => `<li>${escHtml(item)}</li>`).join('')}</ul>
        <p class="muted">If a note about you is wrong, reply to it here. Your reply stays attached and your manager sees it.</p>
      </section>`;

    el.querySelectorAll('[data-reply]').forEach((button) => {
      button.onclick = async () => {
        const id = button.dataset.reply;
        const text = document.getElementById(`att-reply-${id}`).value.trim();
        if (text.length < 3) return;
        button.disabled = true;
        const response = await db.rpc('attention_reply', { p_note: id, p_reply: text });
        if (response.error) { button.disabled = false; return; }
        await renderMyRecord(mountId);
      };
    });
  }

  window.iHotelAttention = { renderServiceWatch, renderMyRecord };
})();
