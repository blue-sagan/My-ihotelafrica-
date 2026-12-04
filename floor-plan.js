/* iHotel · table monitoring and live floor plan.
   Classic script: shares the globals of app.html (db, hotel, role, session, tab, esc, flash).

   Two surfaces:
     · Settings → Table monitoring   floorSettingsHTML() + bindFloorSettings()
     · Workspace → Floor plan        renderFloorPlan() + teardownFloorPlan()

   Statuses come from public.table_polygons. Everything is written through the
   floor_* RPCs; the browser never writes the table directly. */

const FLOOR = {
  hotelId: null,
  tables: [],
  cameras: [],
  staff: [],
  showMine: true,
  cameraId: null,
  points: [],
  frame: null,          // {img, w, h, ok}
  channel: null,
  pollTimer: null,
  tickTimer: null,
  subscribed: false,
  lastSync: null,
  paintPending: false,
  reduced: false,
  probeTimeout: 10000
};

const FLOOR_STATUS = {
  READY: { label: 'Ready', ink: '#16784c', wash: '#e7f3ec', note: 'Clean and free for guests' },
  OCCUPIED: { label: 'Occupied', ink: '#9d2f29', wash: '#fbeceb', note: 'Guests seated' },
  TO_CLEAN: { label: 'To clean', ink: '#8a6314', wash: '#fbf1dc', note: 'Waiting for bus staff' },
  SERVICE_ALERT: { label: 'Needs service', ink: '#b3261e', wash: '#fde6e3', note: 'No check for 5 minutes' }
};

const floorReduced = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
const floorClock = (ms) => {
  if (!isFinite(ms) || ms < 0) ms = 0;
  const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : String(m)) + ':' + String(r).padStart(2, '0');
};
const floorAgo = (iso) => {
  if (!iso) return '';
  const ms = Date.now() - new Date(iso).getTime();
  if (!isFinite(ms) || ms < 0) return 'just now';
  if (ms < 60000) return 'just now';
  return floorClock(ms) + ' ago';
};
const floorOccupiedSince = (t) => t.occupied_since || t.status_since || t.updated_at;
const floorAlertAt = (t) => {
  if (t.alert_at) return new Date(t.alert_at).getTime();
  const base = t.last_service_check || t.occupied_since || t.status_since || t.updated_at;
  return base ? new Date(base).getTime() + 5 * 60 * 1000 : null;
};
const floorAllowed = (status) => ({
  READY: ['OCCUPIED'],
  OCCUPIED: ['TO_CLEAN'],
  TO_CLEAN: ['READY'],
  SERVICE_ALERT: ['TO_CLEAN']
}[status] || []);

/* ───────────────────────────── Picture health ────────────────────────────── */

/* How long a camera gets to answer before we call it unreachable. Tests shorten it. */
const FLOOR_PROBE_TIMEOUT = 10000;

/* Load one https picture and report what happened.
   The picture is loaded WITHOUT crossOrigin on purpose: a camera that refuses
   other sites is still perfectly usable here, because the board only draws the
   frame. Asking for CORS would turn "the picture is fine, the camera is just
   strict" into "the picture never loads", which is the failure people report. */
function floorLoadPicture(url, timeoutMs) {
  return new Promise((resolve) => {
    const ms = () => Date.now() - started;
    const started = Date.now();
    if (!url) { resolve({ ok: false, reason: 'missing', ms: 0 }); return; }
    const img = new Image();
    let settled = false;
    const finish = (ok, reason) => {
      if (settled) return;
      settled = true;
      resolve({ ok, reason, ms: ms(), img, w: ok ? img.naturalWidth : 0, h: ok ? img.naturalHeight : 0 });
    };
    img.onload = () => finish(img.naturalWidth > 0, img.naturalWidth > 0 ? 'ok' : 'empty');
    img.onerror = () => finish(false, 'error');
    setTimeout(() => finish(false, 'timeout'), timeoutMs || FLOOR_PROBE_TIMEOUT);
    try { img.src = url; } catch (err) { finish(false, 'error'); }
  });
}

/* Can another site read the pixels back? Drawing never needs this; a future
   detection service reads frames on the server, so it does not either. It is
   reported because it is the one thing a camera owner can fix in a minute. */
function floorPixelsReadable(img) {
  try {
    const c = document.createElement('canvas');
    c.width = 1; c.height = 1;
    const ctx = c.getContext && c.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, 1, 1);
    c.getContext('2d').getImageData(0, 0, 1, 1);
    return true;
  } catch (err) {
    return false;
  }
}

/* One sentence a hotel manager can act on. */
function floorPictureReport(r, camLabel, timeoutMs) {
  const name = camLabel ? camLabel : 'The camera';
  if (r.ok) {
    const readable = r.readable === false
      ? ' The camera does not allow other sites to read its pixels. That is fine for the floor plan; only a server-side detection service would need it opened.'
      : '';
    return `${name} sent a picture in ${r.ms} ms (${r.w}×${r.h}).${readable}`;
  }
  if (r.reason === 'missing') return `${name} has no picture address saved yet. Add the https still-image address the camera publishes.`;
  if (r.reason === 'timeout') return `${name} did not answer within ${Math.round((timeoutMs || FLOOR_PROBE_TIMEOUT) / 1000)} seconds. The address may be a video page rather than a still image, or the camera may be off or on a different network.`;
  if (r.reason === 'empty') return `${name} answered with an empty image. Check that the address returns a picture when opened in a browser tab.`;
  return `${name} refused the picture. Check the address is exactly the https address the camera publishes, that the camera allows views without a login, and that the address is not behind a page that needs signing in.`;
}

/* ───────────────────────────── Settings: calibration ─────────────────────── */

function floorSettingsHTML() {
  return `<section class="floor-setup" aria-labelledby="floor-setup-heading">
  <h2 id="floor-setup-heading">Table monitoring</h2>
  <p class="muted">No hardware and no installer. Point iHotel at a camera that lets anyone view its picture, freeze one frame, then draw each table on that frame. iHotel's own server can then watch that camera for you, so tables change as guests sit down and leave — or your staff can keep tapping, which always wins.</p>
  <ol class="floor-steps">
    <li>
      <span class="num" aria-hidden="true">1</span>
      <div class="body">
        <h3>Camera address</h3>
        <p class="muted">Use the https address of an MJPEG stream or of a still snapshot the camera publishes. Addresses with a username or password are refused, because they would be stored in plain text.</p>
        <form id="floor-camera-form" autocomplete="off">
          <div class="grid">
            ${field('Camera name', 'cam_label', 'text', 'required maxlength="60" placeholder="Dining room"')}
            <div class="field"><label for="cam_kind">Picture type</label><select id="cam_kind" name="cam_kind">
              <option value="snapshot">Single snapshot image</option>
              <option value="mjpeg">MJPEG stream</option>
              <option value="hls">HLS stream</option>
            </select></div>
            ${field('Stream address', 'cam_stream', 'url', 'required maxlength="2000" placeholder="https://…"')}
            ${field('Snapshot address (optional)', 'cam_snapshot', 'url', 'maxlength="2000" placeholder="https://…"')}
          </div>
          <div id="floor-camera-error" class="error" role="status"></div>
          <button class="primary" type="submit">Save camera</button>
        </form>
        <div id="floor-camera-list" class="floor-cameras"></div>
      </div>
    </li>
    <li>
      <span class="num" aria-hidden="true">2</span>
      <div class="body">
        <h3>Freeze a frame</h3>
        <p class="muted">Pick the camera whose picture you want to draw on, then load one frame. If the camera blocks other sites from loading its picture, the grid below is used instead; your drawings still line up because shapes are stored as fractions of the picture.</p>
        <div class="floor-frame-actions">
          <label for="floor-frame-camera">Camera</label>
          <select id="floor-frame-camera"></select>
          <button type="button" id="floor-load-frame">Load frame</button>
          <button type="button" id="floor-test-camera">Test this camera</button>
        </div>
        <p class="floor-test-result" id="floor-test-result" role="status"></p>
        <div class="floor-frame" id="floor-frame">
          <canvas id="floor-draw" role="img" aria-label="Camera frame used to draw table shapes"></canvas>
          <p class="floor-frame-note" id="floor-frame-note">No frame loaded yet. Load a camera frame to begin.</p>
        </div>
      </div>
    </li>
    <li>
      <span class="num" aria-hidden="true">3</span>
      <div class="body">
        <h3>Draw a table</h3>
        <p class="muted">Press on the picture to place corners of the table. Three to twelve corners, and the shape must enclose some area. Give the shape the table number printed on the table itself.</p>
        <form id="floor-table-form" autocomplete="off">
          <div class="grid">
            ${field('Table number', 'floor_table_number', 'text', 'required maxlength="20" placeholder="12"')}
          </div>
          <div class="floor-draw-actions">
            <button type="button" id="floor-undo-point">Undo point</button>
            <button type="button" id="floor-clear-points">Clear</button>
            <button class="primary" type="submit">Save shape</button>
          </div>
          <div id="floor-table-error" class="error" role="status"></div>
          <p class="muted" id="floor-point-count" role="status">0 corners placed.</p>
        </form>
        <div class="floor-import">
          <button type="button" id="floor-import-tables">Use my table list</button>
          <span class="muted">Copies the tables you already manage, with their waiters, so monitoring works without drawing anything.</span>
        </div>
        <p class="floor-test-result" id="floor-import-result" role="status"></p>
        <div id="floor-bounds-list" class="floor-bounds"></div>
      </div>
    </li>
    <li>
      <span class="num" aria-hidden="true">4</span>
      <div class="body">
        <h3>Automatic detection</h3>
        <p class="muted">iHotel reads this camera on its own server — nothing is installed at the hotel and no guest's phone is used. The picture is analysed and then thrown away; only the answer is kept. A table needs two checks in a row before it moves, a staff tap overrides the camera for 90 seconds, and the camera can never mark a table clean.</p>
        <div class="floor-vision" id="floor-vision" data-state="loading">
          <div class="floor-vision-line">
            <span class="floor-vision-dot" aria-hidden="true"></span>
            <b id="floor-vision-label">Checking…</b>
            <span class="muted" id="floor-vision-detail"></span>
          </div>
          <button type="button" id="floor-vision-toggle" hidden>Turn on</button>
        </div>
        <p class="muted floor-vision-gate" id="floor-vision-gate"></p>
        <p class="muted floor-vision-note">The camera must be reachable from the internet for this to work — a camera that only answers inside the hotel network cannot be read by iHotel. A snapshot address the camera publishes publicly is enough.</p>
      </div>
    </li>
  </ol>
  <p class="muted floor-footnote">Detection is on by default for every hotel with a camera. Turn it off in step 4 and the floor goes back to staff taps alone. Either way, the camera may seat a table or send it to cleaning, and only your staff ever mark a table clean.</p>
</section>`;
}

function floorSettingsPlaceholder(id) {
  return `<div id="${id}" class="floor-mount"><p class="muted">Loading table monitoring…</p></div>`;
}

async function bindFloorSettings(hostId) {
  const host = document.getElementById(hostId || 'floor-settings');
  if (!host || !hotel || typeof db === 'undefined') return;
  const hotelId = hotel.id;
  FLOOR.hotelId = hotelId;
  FLOOR.points = [];
  FLOOR.frame = null;

  const setError = (id, msg) => { const el = document.getElementById(id); if (el) el.textContent = msg || ''; };
  const alive = () => FLOOR.hotelId === hotelId && document.getElementById(hostId || 'floor-settings') === host;

  if (!['pro', 'enterprise'].includes(hotel?.plan_tier)) {
    host.innerHTML = '<div class="floor-setup"><h2>Table monitoring</h2><p class="notice">Self-service AI CCTV and camera-based table monitoring are included in Pro / Growth (up to 2 active feeds) and Enterprise / Plus (unlimited feeds). Starter includes manual table and room status updates without AI CCTV.</p></div>';
    return;
  }
  const cameras = await db.rpc('floor_camera_list', { p_hotel: hotelId });
  if (!alive()) return;
  if (cameras.error) {
    host.innerHTML = '<div class="floor-setup"><h2>Table monitoring</h2><p class="error" role="status">Camera settings are unavailable for this account. Managers and the owner can change them.</p></div>';
    return;
  }
  FLOOR.cameras = cameras.data || [];
  const staffList = await db.from('hotel_staff').select('id,name,role,active').eq('hotel_id', hotelId).order('name');
  if (!alive()) return;
  FLOOR.staff = ((staffList.error ? [] : staffList.data) || [])
    .filter((m) => m.active !== false && (m.role === 'Waiter' || m.role === 'Manager'));
  const bounds = await db.rpc('floor_table_list', { p_hotel: hotelId });
  if (!alive()) return;
  const sites = bounds.error ? [] : (bounds.data || []);

  host.innerHTML = floorSettingsHTML();
  const form = document.getElementById('floor-camera-form');
  const listEl = document.getElementById('floor-camera-list');
  const frameSelect = document.getElementById('floor-frame-camera');
  const canvas = document.getElementById('floor-draw');

  const drawCameras = () => {
    listEl.innerHTML = FLOOR.cameras.length ? FLOOR.cameras.map((c) =>
      `<div class="floor-camera" data-camera="${esc(c.id)}">
        <div><b>${esc(c.label)}</b><span class="muted"> ${esc(c.stream_kind)}${c.active ? '' : ' · paused'}</span>
          <span class="muted floor-url">${esc(c.snapshot_url || c.stream_url)}</span>
          <span class="floor-test-result" data-cam-result="${esc(c.id)}" role="status"></span></div>
        <div class="floor-camera-actions">
          <button type="button" data-cam-test="${esc(c.id)}">Test</button>
          <button type="button" data-cam-remove="${esc(c.id)}">Remove</button>
        </div>
      </div>`).join('') : '<p class="muted">No camera yet. Save one above.</p>';
    frameSelect.innerHTML = FLOOR.cameras.length
      ? FLOOR.cameras.map((c) => `<option value="${esc(c.id)}">${esc(c.label)}</option>`).join('')
      : '<option value="">No camera</option>';
    if (FLOOR.cameraId && FLOOR.cameras.some((c) => c.id === FLOOR.cameraId)) frameSelect.value = FLOOR.cameraId;
    else FLOOR.cameraId = FLOOR.cameras[0] ? FLOOR.cameras[0].id : null;
    listEl.querySelectorAll('[data-cam-test]').forEach((b) => {
      b.onclick = async () => {
        const cam = FLOOR.cameras.find((c) => c.id === b.dataset.camTest);
        const out = listEl.querySelector(`[data-cam-result="${b.dataset.camTest}"]`);
        if (!cam) return;
        b.disabled = true;
        if (out) { out.dataset.state = 'checking'; out.textContent = 'Checking the picture…'; }
        const r = await floorLoadPicture(cam.snapshot_url || cam.stream_url, FLOOR.probeTimeout);
        if (!alive()) return;
        b.disabled = false;
        if (r.ok) r.readable = floorPixelsReadable(r.img);
        if (out) { out.dataset.state = r.ok ? 'ok' : 'bad'; out.textContent = floorPictureReport(r, cam.label, FLOOR.probeTimeout); }
      };
    });
    listEl.querySelectorAll('[data-cam-remove]').forEach((b) => {
      b.onclick = async () => {
        if (!confirm('Remove this camera? Tables keep their shapes but lose the camera link.')) return;
        b.disabled = true;
        const r = await db.rpc('floor_camera_remove', { p_hotel: hotelId, p_id: b.dataset.camRemove });
        if (r.error) { setError('floor-camera-error', r.error.message); b.disabled = false; return; }
        FLOOR.cameras = FLOOR.cameras.filter((c) => c.id !== b.dataset.camRemove);
        if (FLOOR.cameraId === b.dataset.camRemove) FLOOR.cameraId = null;
        drawCameras();
        if (typeof flash === 'function') flash('Camera removed');
      };
    });
  };

  const drawBounds = () => {
    const el = document.getElementById('floor-bounds-list');
    if (!el) return;
    el.innerHTML = sites.length ? sites.map((t) => {
      const meta = FLOOR_STATUS[t.status] || FLOOR_STATUS.READY;
      return `<div class="floor-bound" data-bound="${esc(t.id)}">
        <span><b>Table ${esc(t.table_number)}</b> <span class="floor-chip" style="--ink:${meta.ink};--wash:${meta.wash}">${meta.label}</span>
          ${t.points && t.points.length ? '' : '<span class="muted floor-noshape">no shape</span>'}</span>
        <label class="floor-waiter-pick">Waiter
          <select data-bound-waiter="${esc(t.id)}">
            <option value="">Unassigned</option>
            ${FLOOR.staff.map((m) => `<option value="${esc(m.id)}" ${t.waiter_id === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}
          </select>
        </label>
        <button type="button" data-bound-remove="${esc(t.id)}">Remove</button>
      </div>`;
    }).join('') : '<p class="muted">No tables yet. Use your table list above, or draw the first shape.</p>';
    el.querySelectorAll('[data-bound-waiter]').forEach((sel) => {
      sel.onchange = async () => {
        const id = sel.dataset.boundWaiter;
        sel.disabled = true;
        const r = await db.rpc('floor_table_assign', {
          p_hotel: hotelId, p_id: id, p_waiter: sel.value || null
        });
        sel.disabled = false;
        if (r.error) { setError('floor-table-error', r.error.message); return; }
        const row = sites.find((t) => t.id === id);
        if (row) { row.waiter_id = sel.value || null; row.waiter_name = FLOOR.staff.find((m) => m.id === sel.value)?.name || null; }
        if (typeof flash === 'function') flash(sel.value ? `Table assigned to ${row?.waiter_name || 'waiter'}` : 'Table left unassigned');
      };
    });
    el.querySelectorAll('[data-bound-remove]').forEach((b) => {
      b.onclick = async () => {
        if (!confirm('Remove this table shape from the floor plan?')) return;
        b.disabled = true;
        const r = await db.rpc('floor_table_remove', { p_hotel: hotelId, p_id: b.dataset.boundRemove });
        if (r.error) { setError('floor-table-error', r.error.message); b.disabled = false; return; }
        const i = sites.findIndex((t) => t.id === b.dataset.boundRemove);
        if (i >= 0) sites.splice(i, 1);
        drawBounds();
        if (typeof flash === 'function') flash('Table shape removed');
      };
    });
  };

  const setPoints = (p) => {
    FLOOR.points = p.slice(0, 12);
    const count = document.getElementById('floor-point-count');
    if (count) count.textContent = `${FLOOR.points.length} corner${FLOOR.points.length === 1 ? '' : 's'} placed.`;
    paintDrawCanvas();
  };

  const paintDrawCanvas = () => {
    if (!canvas) return;
    const ctx = canvas.getContext && canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width, h = canvas.height;
    if (!w || !h) return;
    ctx.clearRect(0, 0, w, h);
    if (FLOOR.frame && FLOOR.frame.ok) {
      ctx.drawImage(FLOOR.frame.img, 0, 0, w, h);
    } else {
      ctx.fillStyle = '#f3f2ed';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#dcdcd2';
      ctx.lineWidth = 1;
      for (let x = 0; x <= w; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
      for (let y = 0; y <= h; y += 40) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
    }
    if (FLOOR.points.length) {
      ctx.beginPath();
      FLOOR.points.forEach((p, i) => { const x = p.x * w, y = p.y * h; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
      ctx.closePath();
      ctx.fillStyle = 'rgba(22,120,76,.16)';
      ctx.fill();
      ctx.strokeStyle = '#16784c';
      ctx.lineWidth = 2;
      ctx.stroke();
      FLOOR.points.forEach((p) => {
        ctx.beginPath();
        ctx.arc(p.x * w, p.y * h, 5, 0, Math.PI * 2);
        ctx.fillStyle = '#16784c';
        ctx.fill();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        ctx.stroke();
      });
    }
  };

  const sizeDrawCanvas = (ratio) => {
    if (!canvas) return;
    const parent = canvas.parentElement;
    const width = Math.max(240, Math.min(760, parent && parent.clientWidth ? parent.clientWidth : 640));
    const height = Math.round(width * (ratio || 0.5625));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const previous = canvas.width ? canvas.width / (canvas.height || 1) : ratio;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = width + 'px';
    canvas.style.height = height + 'px';
    if (previous && Math.abs(previous - ratio) > 0.001) FLOOR.points = [];
    paintDrawCanvas();
  };

  const loadFrame = async () => {
    const note = document.getElementById('floor-frame-note');
    const cam = FLOOR.cameras.find((c) => c.id === frameSelect.value);
    FLOOR.cameraId = cam ? cam.id : null;
    if (!cam) { if (note) note.textContent = 'Save a camera first, then load its frame.'; return; }
    const url = cam.snapshot_url || cam.stream_url;
    if (!url) { if (note) note.textContent = 'This camera has no picture address.'; return; }
    if (note) note.textContent = 'Loading the frame…';
    const probe = await floorLoadPicture(url, FLOOR.probeTimeout);
    if (!alive()) return;
    const result = document.getElementById('floor-test-result');
    if (result) {
      result.dataset.state = probe.ok ? 'ok' : 'bad';
      if (probe.ok) probe.readable = floorPixelsReadable(probe.img);
      result.textContent = floorPictureReport(probe, cam.label, FLOOR.probeTimeout);
    }
    FLOOR.frame = { img: probe.img, ok: probe.ok, w: probe.w, h: probe.h };
    const ratio = probe.ok ? (probe.h / probe.w) : 0.5625;
    FLOOR.points = [];
    sizeDrawCanvas(ratio);
    if (note) note.textContent = probe.ok
      ? `Frame loaded from ${cam.label}. Press on the picture to place table corners.`
      : 'The camera picture could not be loaded here. Drawing on the grid still works: shapes are stored as fractions of the picture, so they line up once the picture is visible.';
  };

  const testCamera = async () => {
    const cam = FLOOR.cameras.find((c) => c.id === frameSelect.value);
    const result = document.getElementById('floor-test-result');
    const btn = document.getElementById('floor-test-camera');
    if (!cam) { if (result) { result.dataset.state = 'bad'; result.textContent = 'Save a camera first, then test it.'; } return; }
    if (btn) btn.disabled = true;
    if (result) { result.dataset.state = 'checking'; result.textContent = `Asking ${cam.label} for a picture…`; }
    const r = await floorLoadPicture(cam.snapshot_url || cam.stream_url, FLOOR.probeTimeout);
    if (!alive()) return;
    if (btn) btn.disabled = false;
    if (r.ok) r.readable = floorPixelsReadable(r.img);
    if (result) { result.dataset.state = r.ok ? 'ok' : 'bad'; result.textContent = floorPictureReport(r, cam.label, FLOOR.probeTimeout); }
  };

  /* ── camera form ── */
  form.onsubmit = async (e) => {
    e.preventDefault();
    setError('floor-camera-error', '');
    const btn = form.querySelector('button.primary');
    const body = Object.fromEntries(new FormData(form));
    btn.disabled = true;
    btn.textContent = 'Saving…';
    const r = await db.rpc('floor_camera_save', {
      p_hotel: hotelId, p_id: null, p_label: String(body.cam_label || '').trim(),
      p_stream_url: String(body.cam_stream || '').trim(),
      p_snapshot_url: String(body.cam_snapshot || '').trim() || null,
      p_stream_kind: body.cam_kind || 'snapshot', p_active: true
    });
    btn.disabled = false;
    btn.textContent = 'Save camera';
    if (r.error) { setError('floor-camera-error', r.error.message); return; }
    FLOOR.cameras = FLOOR.cameras.concat([{ id: r.data.id, ...body, label: String(body.cam_label).trim(), stream_url: String(body.cam_stream).trim(), snapshot_url: String(body.cam_snapshot || '').trim() || null, stream_kind: body.cam_kind, active: true }]);
    form.reset();
    drawCameras();
    if (typeof flash === 'function') flash('Camera saved · now freeze a frame');
  };

  /* ── drawing ── */
  if (canvas) {
    canvas.addEventListener('pointerdown', (ev) => {
      if (!FLOOR.points && FLOOR.points.length === 0) setPoints([]);
      if (FLOOR.points.length >= 12) { setError('floor-table-error', 'Twelve corners is the limit. Save this shape or clear it.'); return; }
      const r = canvas.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const x = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width));
      const y = Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height));
      setPoints(FLOOR.points.concat([{ x: Math.round(x * 10000) / 10000, y: Math.round(y * 10000) / 10000 }]));
      setError('floor-table-error', '');
    });
  }
  const undo = document.getElementById('floor-undo-point');
  if (undo) undo.onclick = () => setPoints(FLOOR.points.slice(0, -1));
  const clear = document.getElementById('floor-clear-points');
  if (clear) clear.onclick = () => { setPoints([]); setError('floor-table-error', ''); };
  document.getElementById('floor-load-frame').onclick = loadFrame;
  const testBtn = document.getElementById('floor-test-camera');
  if (testBtn) testBtn.onclick = testCamera;

  const tableForm = document.getElementById('floor-table-form');
  tableForm.onsubmit = async (e) => {
    e.preventDefault();
    const number = String(new FormData(tableForm).get('floor_table_number') || '').trim();
    if (!number) { setError('floor-table-error', 'Give the table a number or name.'); return; }
    if (FLOOR.points.length < 3) { setError('floor-table-error', 'Place at least three corners on the picture.'); return; }
    const btn = tableForm.querySelector('button.primary');
    btn.disabled = true;
    btn.textContent = 'Saving…';
    const r = await db.rpc('floor_table_save', {
      p_hotel: hotelId, p_id: null, p_table_number: number, p_camera: FLOOR.cameraId || null, p_points: FLOOR.points
    });
    btn.disabled = false;
    btn.textContent = 'Save shape';
    if (r.error) { setError('floor-table-error', r.error.message); return; }
    const i = sites.findIndex((t) => t.id === r.data.id);
    const row = { ...r.data, status: r.data.status || 'READY', alert_at: null };
    if (i >= 0) sites[i] = row; else sites.push(row);
    tableForm.reset();
    setPoints([]);
    drawBounds();
    if (typeof flash === 'function') flash(`Table ${number} added to the floor plan`);
  };

  drawCameras();
  drawBounds();
  sizeDrawCanvas(0.5625);

  const importBtn = document.getElementById('floor-import-tables');
  if (importBtn) importBtn.onclick = async () => {
    const out = document.getElementById('floor-import-result');
    importBtn.disabled = true;
    if (out) { out.dataset.state = 'checking'; out.textContent = 'Copying your table list…'; }
    const r = await db.rpc('floor_import_tables', { p_hotel: hotelId });
    importBtn.disabled = false;
    if (!alive()) return;
    if (r.error) { if (out) { out.dataset.state = 'bad'; out.textContent = r.error.message; } return; }
    const again = await db.rpc('floor_table_list', { p_hotel: hotelId });
    if (!alive()) return;
    sites.length = 0;
    (again.data || []).forEach((row) => sites.push(row));
    drawBounds();
    if (out) {
      out.dataset.state = 'ok';
      out.textContent = r.data.imported
        ? `${r.data.imported} table${r.data.imported === 1 ? '' : 's'} copied, with their waiters.`
        : 'Every table you manage is already on the floor plan.';

    }
    if (typeof flash === 'function') flash('Table list copied');
  };

  /* ── step 4: automatic detection, run by iHotel's server ────────────────── */
  let vision = null;

  const visionText = (h) => {
    if (!h) return { state: 'unknown', label: 'Detection is unavailable for this account',
      detail: 'Managers and the owner can see and change it.' };
    const ago = floorAgo(h.last_run_at);
    if (h.enabled === false) return { state: 'off', label: 'Detection is off',
      detail: 'The floor is kept accurate by your staff alone.', action: 'Turn on' };
    if (h.state === 'error') return { state: 'error', label: 'The camera is not answering',
      detail: `${h.last_error || 'No picture came back.'}${h.last_ok_at ? ' Last good check ' + floorAgo(h.last_ok_at) + '.' : ''}`, action: 'Turn off' };
    if (h.state === 'stale') return { state: 'stale', label: 'Checks have stopped',
      detail: `Last check ${ago || 'a while ago'}. The service is not running — nothing is being read from the camera.`, action: 'Turn off' };
    if (h.state === 'waiting') return { state: 'waiting', label: 'Waiting for the first check',
      detail: 'Checks start within a minute of a camera and a table being saved.', action: 'Turn off' };
    return { state: 'watching', label: 'Watching this camera',
      detail: `Checked ${ago || 'just now'} · ${h.runs} check${h.runs === 1 ? '' : 's'}${h.last_changed ? ` · ${h.last_changed} table move${h.last_changed === 1 ? '' : 's'} last time` : ''}`,
      action: 'Turn off' };
  };

  const drawVision = () => {
    const wrap = document.getElementById('floor-vision');
    if (!wrap) return;
    const t = visionText(vision);
    wrap.dataset.state = t.state;
    const label = document.getElementById('floor-vision-label');
    const detail = document.getElementById('floor-vision-detail');
    const btn = document.getElementById('floor-vision-toggle');
    if (label) label.textContent = t.label;
    if (detail) detail.textContent = t.detail ? ' — ' + t.detail : '';
    if (btn) {
      btn.hidden = !t.action;
      btn.textContent = t.action || '';
      btn.disabled = false;
      btn.dataset.next = t.action === 'Turn on' ? 'on' : 'off';
    }
    const note = document.getElementById('floor-vision-gate');
    if (note) {
      note.textContent = vision && vision.min_confidence != null
        ? `Confidence gate ${Number(vision.min_confidence).toFixed(2)}`
        : '';
    }
  };

  const loadVision = async () => {
    const r = await db.rpc('floor_vision_health', { p_hotel: hotelId });
    if (!alive()) return;
    vision = r.error ? null : (r.data || null);
    drawVision();
  };

  const visionBtn = document.getElementById('floor-vision-toggle');
  if (visionBtn) {
    visionBtn.onclick = async () => {
      const turningOn = visionBtn.dataset.next === 'on';
      visionBtn.disabled = true;
      visionBtn.textContent = turningOn ? 'Turning on…' : 'Turning off…';
      const r = await db.rpc('floor_vision_set', {
        p_hotel: hotelId, p_enabled: turningOn, p_min_confidence: null
      });
      if (!alive()) return;
      if (r.error) {
        visionBtn.disabled = false;
        visionBtn.textContent = 'Try again';
        const detail = document.getElementById('floor-vision-detail');
        if (detail) detail.textContent = ' — ' + r.error.message;
        return;
      }
      vision = r.data || null;
      drawVision();
      if (typeof flash === 'function') flash(turningOn ? 'Automatic detection on' : 'Automatic detection off');
    };
  }

  await loadVision();
}

/* ───────────────────────────── Workspace: live floor ─────────────────────── */

function floorCanvasPoint(ev, canvas) {
  const r = canvas.getBoundingClientRect();
  if (!r.width || !r.height) return null;
  return { x: (ev.clientX - r.left) / r.width, y: (ev.clientY - r.top) / r.height };
}

function floorSizeCanvas() {
  const canvas = document.getElementById('floor-canvas');
  if (!canvas) return false;
  const width = Math.max(280, Math.min(880, canvas.parentElement.clientWidth || 640));
  const ratio = FLOOR.frame && FLOOR.frame.ok ? (FLOOR.frame.h / FLOOR.frame.w) : 0.5625;
  const height = Math.round(width * ratio);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const nextW = Math.round(width * dpr), nextH = Math.round(height * dpr);
  if (canvas.width !== nextW || canvas.height !== nextH) { canvas.width = nextW; canvas.height = nextH; }
  canvas.style.width = width + 'px';
  canvas.style.height = height + 'px';
  return true;
}

function floorPaint() {
  const canvas = document.getElementById('floor-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext && canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width, h = canvas.height;
  if (!w || !h) return;
  const reduced = FLOOR.reduced;
  ctx.clearRect(0, 0, w, h);
  if (FLOOR.frame && FLOOR.frame.ok) {
    ctx.drawImage(FLOOR.frame.img, 0, 0, w, h);
    ctx.fillStyle = 'rgba(12,28,23,.18)';
    ctx.fillRect(0, 0, w, h);
  } else {
    ctx.fillStyle = '#12211c';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,.06)';
    ctx.lineWidth = 1;
    const step = Math.max(28, Math.round(w / 16));
    for (let x = 0; x <= w; x += step) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
    for (let y = 0; y <= h; y += step) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
  }

  const now = Date.now();
  const blinkOn = Math.floor(now / 620) % 2 === 0;
  FLOOR.tables.forEach((t) => {
    const pts = Array.isArray(t.points) ? t.points : [];
    if (pts.length < 3) return;  // a table with no drawn shape lives in the list only
    const meta = FLOOR_STATUS[t.status] || FLOOR_STATUS.READY;
    ctx.beginPath();
    pts.forEach((p, i) => { const x = p.x * w, y = p.y * h; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
    ctx.closePath();
    ctx.fillStyle = meta.ink + (t.status === 'OCCUPIED' ? 'cc' : t.status === 'SERVICE_ALERT' ? 'd9' : 'b3');
    ctx.fill();
    const alarmed = t.status === 'SERVICE_ALERT';
    ctx.setLineDash(alarmed ? [8, 6] : []);
    ctx.lineWidth = alarmed ? (reduced || blinkOn ? 5 : 2) : 3;
    ctx.strokeStyle = alarmed ? (reduced || blinkOn ? '#ffd9d4' : 'rgba(255,255,255,.45)') : 'rgba(255,255,255,.9)';
    ctx.stroke();
    ctx.setLineDash([]);

    const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length * w;
    const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length * h;
    const size = Math.max(11, Math.min(18, Math.round(w / 44)));
    ctx.textAlign = 'center';
    ctx.font = `700 ${size}px system-ui,sans-serif`;
    ctx.fillStyle = '#fff';
    ctx.shadowColor = 'rgba(0,0,0,.55)';
    ctx.shadowBlur = 4;
    ctx.fillText(String(t.table_number), cx, cy);
    if (t.status === 'OCCUPIED' || t.status === 'SERVICE_ALERT') {
      ctx.font = `600 ${Math.max(10, size - 3)}px system-ui,sans-serif`;
      ctx.fillText(floorClock(now - new Date(floorOccupiedSince(t)).getTime()), cx, cy + size + 2);
    }
    ctx.shadowBlur = 0;
  });
}

function floorRenderList() {
  const el = document.getElementById('floor-list');
  if (!el) return;
  const now = Date.now();
  if (!FLOOR.tables.length) {
    el.innerHTML = '<p class="muted">No tables yet. Add them in Hotel settings → Table monitoring, or press “Use my table list”.</p>';
    return;
  }
  const visible = (FLOOR.myStaffId && FLOOR.showMine)
    ? FLOOR.tables.filter((t) => t.waiter_id === FLOOR.myStaffId)
    : FLOOR.tables;
  if (!visible.length) {
    el.innerHTML = '<p class="muted">No tables are assigned to you yet. Ask your manager in Hotel settings → Table monitoring, or switch to all tables.</p>';
    return;
  }
  el.innerHTML = visible.map((t) => {
    const meta = FLOOR_STATUS[t.status] || FLOOR_STATUS.READY;
    const since = floorOccupiedSince(t);
    const elapsed = (t.status === 'OCCUPIED' || t.status === 'SERVICE_ALERT') && since ? floorClock(now - new Date(since).getTime()) : '';
    const alertAt = floorAlertAt(t);
    const due = (t.status === 'OCCUPIED' && alertAt) ? Math.round((alertAt - now) / 1000) : null;
    const actions = [];
    if (t.status === 'OCCUPIED' || t.status === 'SERVICE_ALERT') actions.push(`<button type="button" data-floor-service="${esc(t.id)}">Service check</button>`);
    floorAllowed(t.status).forEach((next) => {
      const words = { OCCUPIED: 'Seat guests', TO_CLEAN: 'Needs cleaning', READY: 'Cleaned' }[next] || next;
      actions.push(`<button type="button" data-floor-status="${esc(t.id)}" data-to="${esc(next)}">${words}</button>`);
    });
    const mine = FLOOR.myStaffId && t.waiter_id === FLOOR.myStaffId;
    return `<article class="floor-row" data-status="${esc(t.status)}" data-floor-row="${esc(t.id)}" data-mine="${mine}">
      <div class="floor-row-main">
        <b>Table ${esc(t.table_number)}</b>
        <span class="floor-chip" style="--ink:${meta.ink};--wash:${meta.wash}">${meta.label}</span>
        ${elapsed ? `<span class="floor-timer" data-since="${esc(since)}">${elapsed}</span>` : ''}
        ${due !== null ? `<span class="muted floor-due">${due > 0 ? 'check in ' + floorClock(due * 1000) : 'check overdue'}</span>` : ''}
        <span class="muted floor-waiter">${t.waiter_name ? esc(t.waiter_name) : 'unassigned'}${mine ? ' · you' : ''}</span>
      </div>
      <div class="floor-row-actions">${actions.join('')}</div>
    </article>`;
  }).join('');

  el.querySelectorAll('[data-floor-status]').forEach((b) => {
    b.onclick = () => floorSetStatus(b.dataset.floorStatus, b.dataset.to, b);
  });
  el.querySelectorAll('[data-floor-service]').forEach((b) => {
    b.onclick = () => floorServiceCheck(b.dataset.floorService, b);
  });
}

function floorTick() {
  const now = Date.now();
  document.querySelectorAll('[data-since]').forEach((el) => {
    el.textContent = floorClock(now - new Date(el.dataset.since).getTime());
  });
  floorPaint();
}

function floorStrip() {
  const el = document.getElementById('floor-strip');
  if (!el) return;
  const counts = { READY: 0, OCCUPIED: 0, TO_CLEAN: 0, SERVICE_ALERT: 0 };
  const source = (FLOOR.myStaffId && FLOOR.showMine)
    ? FLOOR.tables.filter((t) => t.waiter_id === FLOOR.myStaffId) : FLOOR.tables;
  source.forEach((t) => { if (counts[t.status] !== undefined) counts[t.status] += 1; });
  el.innerHTML = Object.keys(counts).map((k) => {
    const meta = FLOOR_STATUS[k];
    return `<span class="floor-count" style="--ink:${meta.ink};--wash:${meta.wash}"><b>${counts[k]}</b>${meta.label}</span>`;
  }).join('');
}

function floorLive(state, text) {
  const box = document.getElementById('floor-live');
  if (!box) return;
  box.dataset.state = state;
  const label = document.getElementById('floor-live-text');
  if (label) label.textContent = text;
}

function floorUpsert(row) {
  if (!row || row.hotel_id !== FLOOR.hotelId) return;
  const i = FLOOR.tables.findIndex((t) => t.id === row.id);
  const previous = i >= 0 ? FLOOR.tables[i].status : null;
  if (i >= 0) FLOOR.tables[i] = { ...FLOOR.tables[i], ...row };
  else FLOOR.tables.push(row);
  FLOOR.tables.sort((a, b) => String(a.table_number).localeCompare(String(b.table_number), undefined, { numeric: true }));
  if (row.status === 'SERVICE_ALERT' && previous !== 'SERVICE_ALERT' && typeof flash === 'function') {
    flash(`Table ${row.table_number} needs attention`);
  }
  floorStrip();
  floorRenderList();
  floorPaint();
}

async function floorRefresh() {
  const hotelId = FLOOR.hotelId;
  const r = await db.rpc('floor_table_list', { p_hotel: hotelId });
  if (FLOOR.hotelId !== hotelId || !document.getElementById('floor-list')) return;
  if (r.error) { floorLive('offline', 'Not syncing'); return; }
  FLOOR.tables = (r.data || []).slice();
  FLOOR.lastSync = Date.now();
  floorStrip();
  floorRenderList();
  floorPaint();
}

function floorStartPoll(ms) {
  floorStopPoll();
  FLOOR.pollTimer = setInterval(() => { if (document.getElementById('floor-list')) floorRefresh(); }, ms);
}

function floorStopPoll() {
  if (FLOOR.pollTimer) { clearInterval(FLOOR.pollTimer); FLOOR.pollTimer = null; }
}

function floorSubscribe() {
  if (!db || typeof db.channel !== 'function') { floorLive('polling', 'Refreshing every 30 s'); floorStartPoll(30000); return; }
  try {
    const channel = db.channel('floor-' + FLOOR.hotelId)
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'table_polygons', filter: 'hotel_id=eq.' + FLOOR.hotelId },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            FLOOR.tables = FLOOR.tables.filter((t) => t.id !== (payload.old || {}).id);
            floorStrip(); floorRenderList(); floorPaint();
            return;
          }
          floorUpsert(payload.new);
          FLOOR.lastSync = Date.now();
        })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          FLOOR.subscribed = true;
          floorLive('live', 'Live');
          floorStartPoll(120000);
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          FLOOR.subscribed = false;
          floorLive('polling', 'Refreshing every 30 s');
          floorStartPoll(30000);
        }
      });
    FLOOR.channel = channel;
  } catch (err) {
    floorLive('polling', 'Refreshing every 30 s');
    floorStartPoll(30000);
  }
}

function teardownFloorPlan() {
  floorStopPoll();
  if (FLOOR.tickTimer) { clearInterval(FLOOR.tickTimer); FLOOR.tickTimer = null; }
  if (FLOOR.channel && db && typeof db.removeChannel === 'function') {
    try { db.removeChannel(FLOOR.channel); } catch (err) { /* already gone */ }
  }
  if (FLOOR.onResize) { window.removeEventListener('resize', FLOOR.onResize); FLOOR.onResize = null; }
  FLOOR.channel = null;
  FLOOR.subscribed = false;
  FLOOR.frame = null;
}

/* Managers see the camera picture behind the board; everyone sees whether it
   is actually arriving, so a dead camera is never mistaken for a calm floor. */
async function floorAttachPicture(hotelId) {
  const show = (state, text, retry) => {
    const el = document.getElementById('floor-health');
    if (!el) return;
    el.dataset.state = state;
    el.innerHTML = `<span class="floor-health-dot" aria-hidden="true"></span>${esc(text)}` +
      (retry ? ' <button type="button" id="floor-health-retry">Retry</button>' : '');
    const b = document.getElementById('floor-health-retry');
    if (b) b.onclick = () => floorAttachPicture(hotelId);
  };
  const cam = await db.rpc('floor_camera_list', { p_hotel: hotelId });
  if (FLOOR.hotelId !== hotelId) return;
  if (cam.error) { show('none', 'Table statuses only. Camera settings are managed by the owner or a manager.', false); return; }
  const camera = (cam.data || []).find((c) => c.active);
  if (!camera) { show('none', 'No camera connected yet. Add one in Hotel settings → Table monitoring.', true); return; }
  const url = camera.snapshot_url || camera.stream_url;
  show('checking', `Checking the picture from ${camera.label}…`, false);
  const probe = await floorLoadPicture(url, FLOOR.probeTimeout);
  if (FLOOR.hotelId !== hotelId || !document.getElementById('floor-canvas')) return;
  if (!probe.ok) {
    FLOOR.frame = null;
    floorSizeCanvas();
    floorPaint();
    show('bad', `No picture from ${camera.label}. Table statuses still work; the board is drawn on the grid.`, true);
    return;
  }
  FLOOR.frame = { img: probe.img, ok: true, w: probe.w, h: probe.h };
  floorSizeCanvas();
  floorPaint();
  show('ok', `Picture from ${camera.label} · ${probe.w}×${probe.h} · ${probe.ms} ms`, true);
}

async function renderFloorPlan() {
  const panel = document.getElementById('floor-panel');
  if (!panel || !hotel) return;
  const hotelId = hotel.id;
  FLOOR.hotelId = hotelId;
  FLOOR.reduced = floorReduced();
  teardownFloorPlan();

  panel.innerHTML = `<div class="floor-head">
      <div><h2>Floor plan</h2><p class="muted">Table statuses for ${esc(hotel.name)}. Press a table to change it; the board updates by itself when anyone on the team makes a change.</p></div>
      <p class="floor-live" id="floor-live" data-state="connecting"><span class="floor-dot" aria-hidden="true"></span><span id="floor-live-text">Connecting…</span></p>
    </div>
    <div class="floor-strip" id="floor-strip" aria-live="polite"></div>
    <div class="floor-filter" id="floor-filter" hidden>
      <button type="button" data-floor-only="1" aria-pressed="true">My tables</button>
      <button type="button" data-floor-only="0" aria-pressed="false">All tables</button>
    </div>
    <p class="floor-health" id="floor-health" role="status"></p>
    <div class="floor-stage" id="floor-stage">
      <canvas id="floor-canvas" aria-hidden="true"></canvas>
      <p class="floor-empty" id="floor-empty" hidden>No table shapes yet. Draw them in Hotel settings → Table monitoring.</p>
    </div>
    <ul class="floor-legend" aria-hidden="true">
      ${Object.keys(FLOOR_STATUS).map((k) => `<li><span style="background:${FLOOR_STATUS[k].ink}"></span>${FLOOR_STATUS[k].label}</li>`).join('')}
    </ul>
    <div id="floor-list" class="floor-rows"><p class="muted">Loading table statuses…</p></div>`;

  if (isManagement()) {
    await floorAttachPicture(hotelId);
    if (FLOOR.hotelId !== hotelId) return;
  }

  // which staff row belongs to the signed-in user, so "my tables" is exact
  FLOOR.myStaffId = null;
  if (role === 'Waiter' || role === 'Manager') {
    const me = await db.from('hotel_staff').select('id,name')
      .eq('hotel_id', hotelId).eq('auth_user_id', session?.user?.id).eq('active', true).maybeSingle();
    if (FLOOR.hotelId !== hotelId) return;
    FLOOR.myStaffId = (!me.error && me.data && me.data.id) ? me.data.id : null;
  }
  if (FLOOR.myStaffId) {
    const filter = document.getElementById('floor-filter');
    if (filter) {
      filter.hidden = false;
      filter.querySelectorAll('[data-floor-only]').forEach((b) => {
        b.setAttribute('aria-pressed', String((b.dataset.floorOnly === '1') === FLOOR.showMine));
        b.onclick = () => {
          FLOOR.showMine = b.dataset.floorOnly === '1';
          filter.querySelectorAll('[data-floor-only]').forEach((x) =>
            x.setAttribute('aria-pressed', String(x === b)));
          floorStrip(); floorRenderList(); floorPaint();
        };
      });
    }
  }

  floorSizeCanvas();
  await floorRefresh();
  if (FLOOR.hotelId !== hotelId || !document.getElementById('floor-canvas')) return;
  floorTick();
  if (!FLOOR.tickTimer) FLOOR.tickTimer = setInterval(floorTick, 1000);
  floorSubscribe();

  const empty = document.getElementById('floor-empty');
  const drawn = FLOOR.tables.some((t) => Array.isArray(t.points) && t.points.length >= 3);
  if (empty) {
    empty.hidden = drawn;
    if (!drawn) empty.textContent = FLOOR.tables.length
      ? 'Tables are listed below. Draw shapes in Hotel settings → Table monitoring to see them on a picture.'
      : 'No tables yet. Add them in Hotel settings → Table monitoring.';
  }
  if (!FLOOR.onResize) {
    FLOOR.onResize = () => { if (document.getElementById('floor-canvas')) { floorSizeCanvas(); floorPaint(); } };
    window.addEventListener('resize', FLOOR.onResize, { passive: true });
  }
}

async function floorSetStatus(id, status, button) {
  if (button) button.disabled = true;
  const r = await db.rpc('floor_table_status', { p_hotel: FLOOR.hotelId, p_id: id, p_status: status });
  if (button) button.disabled = false;
  if (r.error) { if (typeof flash === 'function') flash(r.error.message); else alert(r.error.message); return; }
  if (r.data && r.data.changed === false) { await floorRefresh(); return; }
  await floorRefresh();
  if (typeof flash === 'function') flash('Table updated');
}

async function floorServiceCheck(id, button) {
  if (button) button.disabled = true;
  const r = await db.rpc('floor_service_check', { p_hotel: FLOOR.hotelId, p_id: id });
  if (button) button.disabled = false;
  if (r.error) { if (typeof flash === 'function') flash(r.error.message); else alert(r.error.message); return; }
  await floorRefresh();
  if (typeof flash === 'function') flash('Service check recorded');
}


/* ───────────────────────────── Floor analytics ───────────────────────────── */

const floorMins = (m) => (m == null ? '—' : (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${Math.round(m % 60)} min`));

function floorReportHTML() {
  return `<section class="panel floor-report" id="floor-report">
    <div class="floor-head">
      <div><h2>Table performance</h2>
        <p class="muted">Seatings, how long guests stayed, how quickly tables were cleared and how fast staff answered a service alert. Measured only from table status changes — nothing here is estimated.</p></div>
      <div class="floor-window" role="group" aria-label="Report period">
        <button type="button" data-floor-window="7">7 days</button>
        <button type="button" data-floor-window="30" aria-pressed="true">30 days</button>
      </div>
    </div>
    <div id="floor-report-body" aria-live="polite"><p class="muted">Loading table numbers…</p></div>
  </section>`;
}

function floorReportBody(a) {
  const card = (label, value, note) => `<div class="floor-metric"><span>${esc(label)}</span><b>${esc(value)}</b>${note ? `<em>${esc(note)}</em>` : ''}</div>`;
  const totals = `<div class="floor-metrics">
      ${card('Seatings', String(a.seatings ?? 0), `${a.window_days ?? 0} days · ${(a.by_day || []).length} serving days`)}
      ${card('Average stay', floorMins(a.avg_seated_minutes), `${a.sessions_closed ?? 0} finished sittings`)}
      ${card('Average clear time', floorMins(a.avg_turnaround_minutes), 'cleaned → ready again')}
      ${card('Service alerts', String(a.alerts ?? 0), a.alerts_open ? `${a.alerts_open} still open` : 'all answered')}
      ${card('Alert response', floorMins(a.avg_service_response_minutes), 'alert → waiter at table')}
    </div>`;

  const hourMax = Math.max(1, ...(a.by_hour || [0]));
  const hours = `<div class="floor-hours" role="img" aria-label="Seatings by hour of day, Nairobi time">
      ${(a.by_hour || []).map((n, h) => `<span class="floor-hour" data-n="${n}" title="${h}:00 — ${n} seating${n === 1 ? '' : 's'}"><i style="height:${Math.round((n / hourMax) * 100)}%"></i><u>${h % 3 === 0 ? h : ''}</u></span>`).join('')}
    </div>
    <p class="muted floor-hour-note">Seatings by hour, Nairobi time. Busiest hour: ${(() => {
      const arr = a.by_hour || [];
      let best = -1, bestN = 0;
      arr.forEach((n, h) => { if (n > bestN) { bestN = n; best = h; } });
      return best >= 0 && bestN > 0 ? `${String(best).padStart(2, '0')}:00 · ${bestN} seating${bestN === 1 ? '' : 's'}` : 'no seatings recorded yet';
    })()}.</p>`;

  const rows = (a.tables || []).map((t) => {
    const meta = FLOOR_STATUS[t.current_status] || FLOOR_STATUS.READY;
    return `<tr>
      <th scope="row">Table ${esc(t.table_number)}</th>
      <td>${t.seatings ?? 0}</td>
      <td>${floorMins(t.avg_seated_minutes)}</td>
      <td>${floorMins(t.avg_turnaround_minutes)}</td>
      <td>${t.alerts ?? 0}</td>
      <td><span class="floor-chip" style="--ink:${meta.ink};--wash:${meta.wash}">${meta.label}</span></td>
    </tr>`;
  }).join('');
  const table = `<div class="floor-table-wrap"><table class="floor-table">
      <caption>Per table, strongest signal first in your own room</caption>
      <thead><tr><th scope="col">Table</th><th scope="col">Seatings</th><th scope="col">Average stay</th><th scope="col">Clear time</th><th scope="col">Alerts</th><th scope="col">Now</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="6">No tables drawn yet.</td></tr>'}</tbody>
    </table></div>`;

  const actions = a.actions || { staff: 0, vision: 0, system: 0 };
  const split = `<p class="floor-split">Recorded changes: <b>${actions.staff || 0}</b> by staff · <b>${actions.system || 0}</b> by the five-minute sweeper · <b>${actions.vision || 0}</b> by camera detection.</p>`;

  const recent = (a.recent || []).slice(0, 6).map((r) =>
    `<li><b>Table ${esc(r.table_number)}</b> ${esc(r.from || 'new')} → ${esc(r.to)} <span class="muted">${esc(floorAgo(r.at))} · ${esc(r.source)}</span></li>`).join('');

  return totals + hours + table + split +
    `<p class="floor-source">${esc(a.source_note || '')} Report generated ${esc(new Date(a.generated_at).toLocaleString())}.</p>` +
    (recent ? `<details class="optional"><summary>Latest table changes</summary><ul class="floor-recent">${recent}</ul></details>` : '');
}

async function floorLoadReport(days) {
  const host = document.getElementById('floor-report-body');
  if (!host || !hotel) return;
  const hotelId = hotel.id;
  const body = document.getElementById('floor-report-body');
  if (body) body.innerHTML = '<p class="muted">Loading table numbers…</p>';
  const r = await db.rpc('floor_analytics', { p_hotel: hotelId, p_days: days || 30 });
  if (!document.getElementById('floor-report-body') || hotel?.id !== hotelId) return;
  if (r.error) {
    host.innerHTML = `<p class="error" role="status">Table numbers are unavailable right now. ${esc(r.error.message)}</p>`;
    return;
  }
  host.innerHTML = floorReportBody(r.data || {});
  document.querySelectorAll('[data-floor-window]').forEach((b) => {
    b.setAttribute('aria-pressed', String(Number(b.dataset.floorWindow) === Number((r.data || {}).window_days)));
    b.onclick = () => floorLoadReport(Number(b.dataset.floorWindow));
  });
}

async function renderFloorReport() {
  const view = document.getElementById('view');
  if (!view || !hotel || document.getElementById('floor-report')) return;
  const panel = document.createElement('div');
  panel.innerHTML = floorReportHTML();
  view.appendChild(panel.firstElementChild);
  await floorLoadReport(30);
}

window.iHotelFloor = {
  settingsHTML: floorSettingsHTML,
  bindSettings: bindFloorSettings,
  render: renderFloorPlan,
  renderReport: renderFloorReport,
  loadReport: floorLoadReport,
  teardown: teardownFloorPlan,
  state: FLOOR
};
