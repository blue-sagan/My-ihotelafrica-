/* Zone watch — what the camera is allowed to say, and what it is not.
 *
 * Rules this file follows, and the tests enforce:
 *   • the "cannot do" list is printed above the camera's readings, not below them;
 *   • a check that is not configured says so — it never reads as "all clear";
 *   • a zone reading is a prompt to go and look, never a conclusion;
 *   • the queue count is described as approximate wherever it appears;
 *   • an alert names a place and a time, never a person.
 */
(function () {
  'use strict';

  const escHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const STATE = {
    ok: { text: 'Clear', tone: 'ok' },
    over: { text: 'Queue over limit', tone: 'alert' },
    breach: { text: 'Entered outside hours', tone: 'alert' },
    blocked: { text: 'Someone is there', tone: 'warn' },
    unattended: { text: 'Nobody there', tone: 'muted' }
  };

  const KIND_LABEL = {
    queue: 'Waiting area', counter: 'Counter / till', restricted: 'Storeroom / cellar',
    exit: 'Fire exit', station: 'Kitchen station', table: 'Table'
  };

  const minutes = (value) => {
    if (value === null || value === undefined) return '—';
    const n = Number(value);
    if (!Number.isFinite(n)) return '—';
    if (n < 1) return `${Math.round(n * 60)}s`;
    if (n < 90) return `${n % 1 === 0 ? n : n.toFixed(1)} min`;
    return `${Math.floor(n / 60)}h ${Math.round(n % 60)}m`;
  };

  const when = (value) => {
    if (!value) return 'never';
    const diff = (Date.now() - new Date(value).getTime()) / 1000;
    if (diff < 60) return 'just now';
    if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)} hr ago`;
    return new Date(value).toLocaleString();
  };

  function badge(item) {
    const b = STATE[item] || STATE.ok;
    return `<span class="att-badge" data-tone="${b.tone}">${escHtml(b.text)}</span>`;
  }

  function checksPanel(checks) {
    const configured = checks.filter((c) => c.state === 'configured');
    const missing = checks.filter((c) => c.state !== 'configured');
    return `<section class="panel att-limits" aria-labelledby="zw-h-limits">
      <h3 id="zw-h-limits">What this camera setup can and cannot see</h3>
      <p class="muted">Every check is listed with its real state. A check that is not set up says so — it never quietly reports "all clear".</p>
      <ul>${configured.map((c) => `<li><strong>${escHtml(c.label)}</strong> — watching. ${escHtml(c.why)}</li>`).join('') || '<li>No check is set up yet.</li>'}</ul>
      <h4>Not measured</h4>
      <ul>${missing.map((c) => `<li><strong>${escHtml(c.label)}</strong> — not set up. ${escHtml(c.why)}</li>`).join('') || '<li>Every check is set up.</li>'}</ul>
      <p class="notice">A camera tells you a place is busy or empty. It does not tell you whether a person is working, wearing a hairnet, or stealing. Anything it flags is a reason to go and look — not a finding.</p>
    </section>`;
  }

  function zoneRow(z) {
    const facts = [];
    if (z.kind === 'queue' && z.count_limit != null) facts.push(`limit ${z.count_limit}`);
    if (z.kind === 'restricted') {
      facts.push(z.hours_configured ? `may be entered ${escHtml(z.allowed_from)}–${escHtml(z.allowed_to)}` : 'no hours set');
    }
    if (z.stale) facts.push('camera has stopped reporting');
    else facts.push(`seen ${escHtml(when(z.last_seen))}`);
    const people = z.kind === 'queue' ? `${z.present} waiting` : `${z.present} person${z.present === 1 ? '' : 's'}`;
    return `<div class="att-station" data-zone="${escHtml(z.name)}" data-state="${escHtml(z.state)}">
      <div><strong>${escHtml(z.name)}</strong>
        <div class="muted">${escHtml(KIND_LABEL[z.kind] || z.kind)} · ${escHtml(people)}${facts.length ? ' · ' + facts.join(' · ') : ''}</div></div>
      ${z.stale ? '<span class="att-badge" data-tone="muted">No reading</span>' : badge(z.state)}
    </div>`;
  }

  async function renderZoneWatch(mountId) {
    const el = document.getElementById(mountId);
    if (!el) return;
    const propertyId = hotel?.id;
    el.innerHTML = '<p class="muted">Reading the zones…</p>';
    let result;
    try { result = await db.rpc('zone_watch_report', { p_hotel: propertyId }); }
    catch { el.innerHTML = '<div class="panel error">Could not load the zones. Check your connection.</div>'; return; }
    if (hotel?.id !== propertyId || !document.getElementById(mountId)) return;
    if (result.error) {
      el.innerHTML = `<div class="panel error">${escHtml(/not authorized/i.test(result.error.message)
        ? 'Only an owner or manager can open Zone watch.'
        : result.error.message)}</div>`;
      return;
    }
    const report = result.data || {};
    const zones = Array.isArray(report.zones) ? report.zones : [];
    const alerts = Array.isArray(report.alerts) ? report.alerts : [];
    const checks = Array.isArray(report.checks) ? report.checks : [];

    el.innerHTML = `
      <section class="panel">
        <h2>Zone watch</h2>
        <p class="muted">Polygons drawn on the same cameras as the floor plan. A zone answers one question — how many people are in this place right now — and it asks you to look, never to conclude.</p>
      </section>
      ${checks.length ? checksPanel(checks) : ''}
      <section class="panel att-section" aria-labelledby="zw-h-zones">
        <h3 id="zw-h-zones">Zones right now</h3>
        ${zones.length
          ? `<p class="muted">Counting a crowd is approximate: a person standing behind another person is missed. Treat a count as "at least".</p>
             ${zones.map(zoneRow).join('')}`
          : `<p class="muted">No zones have been drawn yet. Open the floor plan, draw a polygon over the waiting area, the storeroom, the till or the fire exit, and give it a type.</p>`}
      </section>
      <section class="panel att-section" aria-labelledby="zw-h-alerts">
        <h3 id="zw-h-alerts">Zone alerts, last 24 hours</h3>
        ${alerts.length
          ? alerts.map((a) => `<article class="att-note-card"><div class="att-person-head">
              <div><strong>${escHtml(a.title)}</strong><div class="muted">${escHtml(when(a.at))}</div></div></div>
              <p>${escHtml(a.body)}</p></article>`).join('')
          : '<p class="muted">No zone alerts in the last day.</p>'}
      </section>`;
  }

  /* ── pass → table, and the two things that leak money ─────────────────────*/
  async function renderServiceSpeed(mountId) {
    const el = document.getElementById(mountId);
    if (!el) return;
    const propertyId = hotel?.id;
    el.innerHTML = '<p class="muted">Reading the pass and the floor…</p>';
    let speed;
    let anomalies;
    try {
      speed = await db.rpc('service_speed_report', { p_hotel: propertyId });
      anomalies = await db.rpc('service_anomalies', { p_hotel: propertyId });
    } catch { el.innerHTML = '<div class="panel error">Could not load service speed. Check your connection.</div>'; return; }
    if (hotel?.id !== propertyId || !document.getElementById(mountId)) return;
    if (speed?.error) {
      el.innerHTML = `<div class="panel error">${escHtml(/not authorized/i.test(speed.error.message)
        ? 'Only an owner or manager can open Service speed.'
        : speed.error.message)}</div>`;
      return;
    }
    const s = speed.data || {};
    const a = anomalies?.error ? {} : (anomalies?.data || {});
    const hours = Array.isArray(s.by_hour) ? s.by_hour : [];
    const walkouts = Array.isArray(a.walkouts) ? a.walkouts : [];
    const voids = Array.isArray(a.voids) ? a.voids : [];

    el.innerHTML = `
      <section class="panel">
        <h2>Pass to table</h2>
        <p class="muted">Two legs, both from timestamps iHotel already writes. Kitchen: order placed → marked ready. Floor: ready → bill closed.</p>
        <p class="muted"><strong>${escHtml(s.measures?.floor_leg || '')}</strong></p>
        <p class="muted">Median pass time over the last ${escHtml(s.window_days ?? 14)} days: ${minutes(s.hotel_kitchen_median_minutes)}.</p>
      </section>
      <section class="panel att-section" aria-labelledby="zw-h-hours">
        <h3 id="zw-h-hours">By hour of day</h3>
        ${hours.length
          ? `<table class="att-table"><thead><tr><th>Hour</th><th>Orders</th><th>Kitchen</th><th>Floor</th></tr></thead><tbody>
              ${hours.map((h) => `<tr><td>${String(h.hour).padStart(2, '0')}:00</td><td>${escHtml(h.orders)}</td>
                <td>${minutes(h.kitchen_minutes)}</td><td>${minutes(h.floor_minutes)}</td></tr>`).join('')}
             </tbody></table>
             <p class="muted">${escHtml(s.limits?.note || '')}</p>`
          : '<p class="muted">No completed orders in this window yet.</p>'}
      </section>
      <section class="panel att-section" aria-labelledby="zw-h-walk">
        <h3 id="zw-h-walk">Tables that filled and emptied without an order</h3>
        <p class="muted">${escHtml(a.not_measured?.[0] || '')}</p>
        ${walkouts.length
          ? walkouts.map((w) => `<div class="att-station"><div><strong>${escHtml(w.table || 'Table')}</strong>
              <div class="muted">sat ${minutes(w.minutes_seated)} · left ${escHtml(when(w.left_at))}</div></div></div>`).join('')
          : '<p class="muted">None in this window.</p>'}
      </section>
      <section class="panel att-section" aria-labelledby="zw-h-voids">
        <h3 id="zw-h-voids">Cancellations</h3>
        <p class="muted">${escHtml(a.not_measured?.[1] || '')}</p>
        ${voids.length
          ? voids.map((v) => `<div class="att-station"><div><strong>${escHtml(v.table || 'Table')} · ${escHtml(v.total)}</strong>
              <div class="muted">cancelled ${escHtml(when(v.cancelled_at))} by ${escHtml(v.by || 'unknown')}${v.flags ? ' · ' + escHtml(v.flags) : ''}${v.counter_people_before === null ? ' · no counter zone, so counter presence is not known' : ' · ' + escHtml(v.counter_people_before) + ' at the counter'}</div></div></div>`).join('')
          : '<p class="muted">No cancellations in this window.</p>'}
      </section>`;
  }


  /* ── PPE: a model that must earn the right to be trusted ──────────────────*/
  const PPE_STATE = {
    needs_review: { text: 'Needs your eyes', tone: 'warn' },
    reviewed_violation: { text: 'Confirmed by a manager', tone: 'alert' },
    reviewed_ok: { text: 'Cleared — camera was wrong', tone: 'ok' },
    discarded: { text: 'Discarded', tone: 'muted' }
  };

  async function renderPpePanel(mountId) {
    const el = document.getElementById(mountId);
    if (!el) return;
    const propertyId = hotel?.id;
    el.innerHTML = '<p class="muted">Reading the PPE checks…</p>';
    let result;
    try { result = await db.rpc('ppe_report', { p_hotel: propertyId }); }
    catch { el.innerHTML = '<div class="panel error">Could not load the PPE panel. Check your connection.</div>'; return; }
    if (hotel?.id !== propertyId || !document.getElementById(mountId)) return;
    if (result.error) {
      el.innerHTML = `<div class="panel error">${escHtml(/not authorized/i.test(result.error.message)
        ? 'Only an owner or manager can open the PPE panel.'
        : result.error.message)}</div>`;
      return;
    }
    const r = result.data || {};
    const events = Array.isArray(r.events) ? r.events : [];
    const checks = Array.isArray(r.checks) ? r.checks : [];
    const counts = r.counts || {};
    const evalInfo = r.last_eval;

    el.innerHTML = `
      <section class="panel">
        <h2>Kitchen hygiene checks</h2>
        <p class="muted">${r.enabled
          ? 'PPE checks are on, using ' + escHtml(r.model?.name || 'a trained model') + '.'
          : 'PPE checks are <strong>not on</strong>. No hairnet, apron or glove detection is running at this hotel.'}</p>
      </section>
      <section class="panel att-limits" aria-labelledby="ppe-h-limits">
        <h3 id="ppe-h-limits">Before this can flag anyone</h3>
        <ul>
          <li><strong>It needs a trained model.</strong> The camera software that ships with iHotel sees people, not clothing, so hairnets, aprons and gloves need a model trained on this kitchen's own footage.</li>
          <li><strong>It needs an evaluation on ${escHtml(evalInfo?.frames ?? 200)}+ of your frames.</strong> ${evalInfo
            ? `Last run: ${escHtml(evalInfo.frames)} frames, ${Math.round(Number(evalInfo.precision) * 100)}% precision, ${Math.round(Number(evalInfo.recall) * 100)}% recall.`
            : 'None has been run yet, so nothing can be switched on.'}</li>
          <li><strong>It never becomes a breach by itself.</strong> Two frames must agree, then a manager must look and write what they saw. A false alarm costs one sentence to clear.</li>
          <li><strong>It records a station, not a person.</strong> No staff name or id is attached to a sighting.</li>
        </ul>
        <p class="notice">A camera will also misread a headscarf, a folded apron or a towel over a shoulder. Nothing on this page should be used to discipline anyone without a manager having watched the live camera first.</p>
      </section>
      <section class="panel att-section" aria-labelledby="ppe-h-checks">
        <h3 id="ppe-h-checks">What each check needs</h3>
        ${checks.map((c) => `<div class="att-station"><div><strong>${escHtml(c.label)}</strong>
          <div class="muted">${escHtml(c.why)}</div></div>
          <span class="att-badge" data-tone="muted">${escHtml(c.state === 'needs_model' ? 'Needs a trained model' : c.state)}</span></div>`).join('')}
      </section>
      <section class="panel att-section" aria-labelledby="ppe-h-events">
        <h3 id="ppe-h-events">Sightings to review</h3>
        <p class="muted">${Number(counts.needs_review || 0)} waiting · ${Number(counts.confirmed || 0)} confirmed by a manager · ${Number(counts.cleared || 0)} cleared as camera errors.</p>
        ${events.length ? events.map((e) => `<article class="att-note-card" data-ppe="${escHtml(e.id)}" data-state="${escHtml(e.state)}">
          <div class="att-person-head">
            <div><strong>${escHtml(e.station)}</strong>
              <div class="muted">${escHtml(e.ppe_class)} · ${Math.round(Number(e.confidence) * 100)}% sure · ${escHtml(when(e.at))}</div></div>
            <span class="att-badge" data-tone="${(PPE_STATE[e.state] || PPE_STATE.needs_review).tone}">${escHtml((PPE_STATE[e.state] || PPE_STATE.needs_review).text)}</span>
          </div>
          ${e.note ? `<p class="att-reply">${escHtml(e.note)}</p>` : ''}
          ${e.state === 'needs_review' ? `<div class="field"><label for="ppe-note-${escHtml(e.id)}">What did you see on the camera or on the floor?</label>
            <textarea id="ppe-note-${escHtml(e.id)}" rows="2" maxlength="500"></textarea></div>
            <div class="actions">
              <button type="button" class="primary" data-ppe-confirm="${escHtml(e.id)}">Confirm breach</button>
              <button type="button" data-ppe-clear="${escHtml(e.id)}">Camera was wrong</button>
            </div>` : ''}
        </article>`).join('') : '<p class="muted">No sightings recorded. With no trained model, this stays empty — an empty list is not proof that everyone complied.</p>'}
      </section>
      <section class="panel att-limits">
        <h3>What this cannot measure</h3>
        <ul>${(r.not_measured || []).map((n) => `<li>${escHtml(n)}</li>`).join('')}</ul>
      </section>`;

    const send = async (id, state) => {
      const box = document.getElementById(`ppe-note-${id}`);
      const note = box ? box.value.trim() : '';
      if (state === 'reviewed_violation' && note.length < 10) {
        if (box) box.focus();
        return;
      }
      const response = await db.rpc('ppe_review', { p_event: Number(id), p_state: state, p_note: note });
      if (response.error) return;
      await renderPpePanel(mountId);
    };
    el.querySelectorAll('[data-ppe-confirm]').forEach((b) => {
      b.onclick = () => send(b.dataset.ppeConfirm, 'reviewed_violation');
    });
    el.querySelectorAll('[data-ppe-clear]').forEach((b) => {
      b.onclick = () => send(b.dataset.ppeClear, 'reviewed_ok');
    });
  }

  window.iHotelZones = { renderZoneWatch, renderServiceSpeed, renderPpePanel };

})();
