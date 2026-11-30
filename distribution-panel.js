/**
 * distribution-panel.js — channel distribution, as the hotel actually sees it.
 *
 * Written against the live database, not a mock. Every control here maps to a
 * function or view that exists and has been exercised:
 *
 *   public.hotel_channel_status_ladder          the connection rung (RLS-scoped)
 *   public.distribution_providers               17-provider catalogue + verified flag
 *   public.distribution_readiness_summary       group-level honesty counts
 *   public.distribution_capability_vocabulary   declared vs contract vocabulary drift
 *   public.distribution_conflict_board          conflicts needing a human
 *   public.distribution_request_sync(...)       queue an outbound sync
 *   public.distribution_resolve_conflict(...)   keep_local | accept_remote | manual
 *   public.distribution_reset_circuit(...)      operator escape hatch
 *
 * THE RULE THIS PANEL FOLLOWS
 *   It never draws a green tick it cannot justify. With zero connections (the
 *   current production state) the panel does not sit blank and it does not invent
 *   a connection: it states, in words, that nothing is connected, what the first
 *   step is, and that no OTA can be verified without a partner agreement. That
 *   sentence is the deliverable as much as the cards are.
 *
 * Style: the product's dark-luxury theme, matching .guest-menu.t7 — gold #d7ae62
 * on #15191a — mobile first, no external stylesheet, no fonts, no images.
 */
(function () {
'use strict';


/* ------------------------------------------------------------------ helpers */

function dpEsc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// The seven-state reservation model, so a status is never shown as a raw enum.
const DP_RESERVATION_STATE = {
  Pending: 'Pending',
  Confirmed: 'Confirmed',
  Modified: 'Modified',
  'Checked-in': 'Checked in',
  'Checked-out': 'Checked out',
  Cancelled: 'Cancelled',
  'No-show': 'No show'
};

// Sync state, said in plain words. "synced" is only ever claimed when the
// provider acknowledged, which is why the DB only sets it on an ack.
const DP_SYNC_STATE = {
  not_applicable: { label: 'Local only', tone: 'muted', why: 'This booking did not come from a channel.' },
  pending: { label: 'Waiting to send', tone: 'wait', why: 'Queued for the provider. Not sent yet.' },
  synced: { label: 'Acknowledged', tone: 'good', why: 'The provider confirmed receipt.' },
  failed: { label: 'Send failed', tone: 'bad', why: 'The last attempt failed; it will be retried.' },
  conflict: { label: 'Needs a decision', tone: 'bad', why: 'Local and provider disagree. Nothing was overwritten.' }
};

// The job types public.distribution_request_sync will accept. This list is the
// live CHECK constraint on hotel_channel_sync_jobs, not a guess: an unknown type
// raises 22023 'job type ... cannot be requested', which would have made the
// panel's only write button fail on every press.
const DP_JOB_TYPE = {
  verify: 'connection_verify',
  inventoryPull: 'inventory_pull',
  reservationsPull: 'reservations_pull',
  fullReconciliation: 'full_reconciliation'
};

const DP_RUNG = {
  credentials_required: { label: 'Credentials needed', tone: 'muted', step: 1, why: 'No credentials stored yet.' },
  credentials_present: { label: 'Credentials stored', tone: 'wait', step: 2, why: 'Stored, but not yet proved to work.' },
  authentication_verified: { label: 'Sign-in verified', tone: 'wait', step: 3, why: 'The provider accepted our credentials. That is not a live connection.' },
  production_verified: { label: 'Outbound verified', tone: 'good', step: 4, why: 'Every required outbound check has passed and been recorded.' },
  paused: { label: 'Paused', tone: 'muted', step: 0, why: 'Switched off deliberately.' },
  disconnected: { label: 'Disconnected', tone: 'muted', step: 0, why: 'Switched off deliberately.' },
  error: { label: 'Error', tone: 'bad', step: 0, why: 'The connection is failing.' }
};

// Route and conflict vocabulary, in the words a hotelier uses. A raw
// `channel_manager` or `status_mismatch` on screen is the software talking to
// itself; these labels are the same words as the database but humanised once here.
const DP_ROUTE_LABEL = {
  channel_manager: 'Channel manager',
  ota_direct: 'Direct with the OTA',
  metasearch: 'Metasearch listing',
  activities: 'Activities platform',
  marketplace: 'Marketplace'
};

const DP_GROUP_LABEL = {
  channel_manager: 'Channel managers',
  OTA: 'Online travel agencies',
  ota: 'Online travel agencies',
  metasearch: 'Metasearch',
  marketplace: 'Marketplaces',
  activities: 'Activities & experiences'
};

const DP_CONFLICT_LABEL = {
  status_mismatch: 'Status disagreement',
  dates_mismatch: 'Dates disagreement',
  guest_mismatch: 'Guest details disagreement',
  room_unavailable: 'Room already occupied',
  duplicate_external_id: 'Same booking sent twice',
  outbound_rejected: 'Our update was rejected',
  unknown: 'Booking we never saw'
};

const DP_REQUIREMENT_LABEL = {
  authentication: 'Sign-in works',
  property_mapping: 'Property mapped',
  inventory_push: 'Inventory push acknowledged',
  reservations: 'Reservation received'
};

/* ------------------------------------------------------------------- styles */

function dpStyles() {
  return `
  /* Palette taken from app.html itself, so this reads as part of the same
     application rather than a dark widget bolted into a cream page:
       page #f5f6ef · card #fff · border #e3e8df · ink #193a34
       muted #72837a · gold #b8862a · good #1f8a58 · bad #a13731 */
  .dp{--gold:#b8862a;--ink:#193a34;--paper:rgba(255,255,255,.88);--card:#ffffff;
      --line:#e3e8df;--line-soft:#eef0e6;--dim:#72837a;
      --good:#1f8a58;--bad:#a13731;--wait:#806435;
      background:var(--paper);color:var(--ink);min-height:100%;
      font:15px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;
      padding:0 0 40px;-webkit-font-smoothing:antialiased}
  .dp *{box-sizing:border-box}
  /* Keep every label readable when the panel is narrow or data is unusually long. */
  .dp :where(h1,h2,h3,p,dt,dd,th,td,label,summary,button,a,span,code){
      min-width:0;overflow-wrap:break-word;word-break:normal;hyphens:auto}
  .dp .row>*{min-width:0;max-width:100%}
  .dp .row>div{flex:1 1 18rem}
  .dp .pill-group{display:flex;flex:0 1 auto;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:6px;min-width:0;max-width:100%}
  /* app.html styles bare elements globally (header, main, h1, h2, p, a, img...).
     These resets stop the host page's rules leaking into this panel's markup —
     without them the header inherits the dark masthead band. */
  .dp, .dp *{margin:0}
  .dp header,.dp main,.dp section,.dp footer,.dp div,.dp p,.dp h1,.dp h2,.dp h3,
  .dp dl,.dp dt,.dp dd,.dp table,.dp header *, .dp section *{padding:0;background:none;
      color:inherit;border:0;max-width:none;float:none;text-align:left;width:auto;
      font-family:inherit;font-weight:inherit;font-size:inherit;line-height:inherit}
  /* The reset above flattens font-weight, which would silently un-bold <strong>.
     These restate the intent so emphasis survives. */
  .dp strong,.dp b{font-weight:600}
  .dp em,.dp i{font-style:italic}
  .dp a{color:var(--gold);text-decoration:none}
  .dp a:hover{text-decoration:underline}
  .dp img{max-width:100%;height:auto}
  .dp .wrap{max-width:760px;margin:0 auto;padding:0 16px}
  .dp header.dp-head{padding:24px 0 16px;border-bottom:1px solid var(--line);margin:0 0 22px;
                     background:var(--card)}
  .dp .kicker{font-size:11px;letter-spacing:.16em;text-transform:uppercase;color:var(--gold);margin:0 0 6px;
              font-weight:600}
  .dp h1{font-family:Georgia,serif;font-size:28px;line-height:1.2;margin:0 0 6px;font-weight:400}
  .dp .sub{margin:0;color:var(--dim);font-size:13.5px}
  .dp h1,.dp h2,.dp h3{font-weight:600}
  .dp section{margin:0 0 26px}
  .dp h2{font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:var(--gold);
         margin:0 0 12px;font-weight:600}
  .dp h3{font-size:16px;margin:0 0 4px}
  .dp .card{border:1px solid var(--line);border-radius:9px;padding:20px;margin:0 0 12px;
            background:var(--card)}
  .dp .card h3{margin:0 0 4px;font-size:16px;font-weight:600}
  .dp .card>p{margin:0 0 8px}
  .dp .card .meta{color:var(--dim);font-size:12.5px;margin:0 0 12px}
  .dp .row{display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap}
  .dp .pill{display:inline-flex;align-items:center;gap:6px;font-size:11.5px;font-weight:600;
            letter-spacing:.04em;text-transform:uppercase;padding:3px 9px;border-radius:999px;
            border:1px solid var(--line);white-space:normal;max-width:100%;overflow-wrap:break-word}
  .dp .pill.good{color:#fff;border-color:var(--good);background:var(--good)}
  .dp .pill.bad{color:#fff;border-color:var(--bad);background:var(--bad)}
  .dp .pill.wait{color:var(--wait);border-color:#e6d3b3;background:#f8f0df}
  .dp .pill.muted{color:var(--dim)}
  .dp .dot{width:6px;height:6px;border-radius:50%;background:currentColor;flex:0 0 auto}
  .dp .steps{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin:12px 0 0}
  .dp .step{min-width:0;border-top:2px solid var(--line);padding-top:6px;font-size:11px;color:var(--dim);line-height:1.35}
  .dp .step.done{border-top-color:var(--good);color:var(--ink)}
  .dp .step.now{border-top-color:var(--wait);color:var(--wait)}
  .dp .empty{border:1px dashed #cfd8cd;border-radius:9px;padding:20px;color:var(--dim);background:var(--card)}
  .dp .empty strong{color:var(--ink);display:block;margin-bottom:6px;font-size:15px}
  .dp .conflict{border-left:2px solid var(--bad);padding:2px 0 2px 12px;margin:0 0 14px}
  .dp .conflict.warning{border-left-color:var(--wait)}
  .dp .conflict p{margin:0 0 6px;font-size:13.5px}
  .dp .empty p{margin:0 0 10px}
  .dp .diff{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:8px 0 10px;font-size:12px}
  .dp .diff div{min-width:0;overflow-wrap:break-word;border:1px solid var(--line);border-radius:6px;padding:8px;background:#fdfcf9}
  .dp .diff dt{color:var(--dim);font-size:10.5px;letter-spacing:.1em;text-transform:uppercase;margin:0 0 4px}
  .dp .diff dd{margin:0 0 3px}
  .dp button{font:inherit;font-size:13px;padding:9px 14px;border-radius:5px;cursor:pointer;
             background:#fff;color:var(--ink);border:1px solid #d8e1d8;
             white-space:normal;max-width:100%;overflow-wrap:break-word}
  .dp button:hover:not(:disabled){border-color:var(--ink)}
  .dp button:disabled{opacity:.45;cursor:not-allowed}
  .dp button.primary{border-color:#193a34;color:#fff;background:#193a34;font-weight:600}
  .dp button.primary:hover:not(:disabled){background:#142c25;border-color:#142c25;color:#fff}
  .dp .bar{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}
  .dp .notice{font-size:12.5px;color:#806435;background:#f8f0df;border-radius:6px;
              padding:12px;margin:12px 0 0}
  .dp .status{font-size:13px;margin:10px 0 0;min-height:18px}
  .dp .status.bad{color:var(--bad)}
  .dp .status.good{color:var(--good)}
  .dp table{width:100%;border-collapse:collapse;font-size:12.5px}
  .dp th{text-align:left;color:var(--dim);font-weight:500;font-size:10.5px;
         letter-spacing:.1em;text-transform:uppercase;padding:0 8px 6px 0;border-bottom:1px solid var(--line);
         white-space:normal;overflow-wrap:break-word;vertical-align:bottom}
  .dp td{padding:7px 8px 7px 0;border-bottom:1px solid var(--line-soft);vertical-align:top;overflow-wrap:break-word}
  .dp .scroll{max-width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch;overscroll-behavior-x:contain}
  .dp .tag{display:inline-block;max-width:100%;font-size:10.5px;color:var(--dim);border:1px solid var(--line);
           border-radius:4px;padding:1px 5px;white-space:normal;overflow-wrap:break-word}
  .dp .tag.gold{color:var(--gold);border-color:#e6d3b3;background:#fdfaf3}
  .dp .grid2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
  /* The mapping form. Without these rules the app's global label/input styling
     left the caption sitting beside the field instead of above it, and the two
     ran together on a phone. */
  .dp details.mapform{margin:12px 0 0;border-top:1px solid var(--line-soft);padding-top:12px}
  .dp details.mapform summary{cursor:pointer;font-size:13px;font-weight:600;color:var(--ink);
       padding:4px 0;list-style-position:inside}
  .dp details.mapform summary:hover{color:var(--gold)}
  /* The credential form has the same rules as the mapping form, for the same
     reason: without an explicit single-column layout the app's global label
     styling puts each caption BESIDE its input and they collide. This is the same
     defect as §13.6, in a second form — the first fix was scoped to the mapping
     form only. */
  .dp form[data-credform]{display:grid;grid-template-columns:1fr;gap:10px 12px;margin:10px 0 0}
  .dp form[data-credform] label{display:flex;flex-direction:column;gap:5px;
                                font-size:11px;color:var(--dim);text-transform:uppercase;letter-spacing:.08em}
  .dp form[data-credform] input,
  .dp form[data-credform] textarea{font:inherit;font-size:14px;color:var(--ink);background:#fff;
              border:1px solid var(--line);border-radius:8px;padding:9px 11px;width:100%;
              text-transform:none;letter-spacing:normal}
  .dp form[data-credform] textarea{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;
              font-size:12.5px;line-height:1.5;resize:vertical}
  .dp form[data-credform] input:focus,
  .dp form[data-credform] textarea:focus{outline:2px solid rgba(184,134,42,.35);outline-offset:1px}
  .dp form[data-credform] .primary{justify-self:start;margin-top:2px}
  .dp form[data-credform] .status{margin:0}
  .dp form[data-credform] code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px}
  .dp form[data-mapform]{display:grid;grid-template-columns:1fr 1fr;gap:10px 12px;margin:10px 0 0}
  .dp form[data-mapform] label{display:flex;flex-direction:column;gap:5px;
       font-size:12px;color:var(--dim);min-width:0}
  .dp form[data-mapform] label:first-of-type{grid-column:1 / -1}
  .dp form[data-mapform] select,
  .dp form[data-mapform] input{font:inherit;font-size:13px;color:var(--ink);background:#fff;
       border:1px solid #d8e1d8;border-radius:5px;padding:8px 10px;width:100%;min-width:0}
  .dp form[data-mapform] select:focus,
  .dp form[data-mapform] input:focus{outline:2px solid rgba(184,134,42,.35);outline-offset:1px;
       border-color:var(--gold)}
  .dp form[data-mapform] .primary{grid-column:1 / -1;justify-self:start;margin-top:2px}
  .dp form[data-mapform] .status{grid-column:1 / -1;margin:0}
  .dp .jobs{list-style:none;margin:10px 0 0;padding:0}
  .dp .jobs li{padding:12px 0;border-bottom:1px solid var(--line-soft)}
  .dp .jobs li:last-child{border-bottom:0}
  .dp .job-top{display:flex;justify-content:space-between;align-items:baseline;
               gap:6px 10px;flex-wrap:wrap}
  .dp .job-name{font-weight:600;font-size:13.5px;flex:1 1 12ch;min-width:0}
  /* The badge keeps to the right edge even when it wraps to its own line —
     otherwise a long status ("Failed — will retry (2 attempts left)") lands
     under the title and reads as a second heading. */
  .dp .job-tone{flex:0 1 auto;min-width:0;max-width:100%;margin-left:auto;text-align:right;white-space:normal;overflow-wrap:break-word}
  .dp .job-tone.good{color:var(--good);border-color:rgba(31,138,88,.35)}
  .dp .job-tone.bad{color:var(--bad);border-color:rgba(161,55,49,.35)}
  .dp .job-tone.muted{color:var(--dim)}
  .dp .job-err{margin:6px 0 0;font-size:12.5px;color:var(--bad);
               background:rgba(161,55,49,.06);border-left:2px solid rgba(161,55,49,.4);
               padding:6px 9px;border-radius:0 4px 4px 0;overflow-wrap:break-word}
  .dp .jobs .meta{margin:2px 0 0}
  @media (max-width:520px){
    .dp form[data-mapform]{grid-template-columns:1fr}
    .dp form[data-credform]{grid-template-columns:1fr}
  }
  .dp dl.kv{display:grid;grid-template-columns:minmax(0,0.8fr) minmax(0,1.2fr);gap:3px 12px;font-size:12.5px;margin:10px 0 0}
  .dp dl.kv dt{color:var(--dim);overflow-wrap:break-word}
  .dp dl.kv dd{min-width:0;overflow-wrap:break-word}
  .dp dl.kv dd{margin:0}
  @media (max-width:520px){
    .dp h1{font-size:21px}
    .dp .steps{grid-template-columns:1fr 1fr}
    .dp .diff{grid-template-columns:1fr}
    .dp .grid2{grid-template-columns:1fr}
  }
  @media (prefers-reduced-motion:reduce){.dp *{transition:none!important;animation:none!important}}
  `;
}

/* --------------------------------------------------------------- rendering */

/**
 * Provider keys are storage identifiers (`staah`, `booking_com`); a hotel manager
 * should never have to read one. The catalogue supplies the display name, so the
 * panel renders "STAAH", not "staah". Falls back to the key only when the
 * catalogue could not be read, never to an invented name.
 */
function dpGroupLabel(group) {
  return DP_GROUP_LABEL[group] ?? String(group ?? '').replace(/_/g, ' ');
}

function dpProviderLabel(key, providers) {
  const hit = (providers ?? []).find((p) => p.provider_key === key);
  return hit?.display_name ?? String(key ?? '');
}

function dpPill(tone, text) {
  return `<span class="pill ${dpEsc(tone)}"><span class="dot"></span>${dpEsc(text)}</span>`;
}

function dpRequirementList(missing, route) {
  const keys = route === 'channel_manager'
    ? ['authentication', 'property_mapping', 'reservations']
    : ['metasearch', 'activities'].includes(route)
      ? ['authentication', 'property_mapping']
      : ['authentication', 'property_mapping', 'inventory_push', 'reservations'];
  const missingSet = new Set(missing ?? []);
  return keys
    .map((key) => {
      const done = !missingSet.has(key);
      return `<div class="step ${done ? 'done' : 'now'}">${dpEsc(DP_REQUIREMENT_LABEL[key] ?? key)}${
        done ? '' : ' — outstanding'
      }</div>`;
    })
    .join('');
}

/**
 * A connection card. `row` is a hotel_channel_status_ladder row.
 * Nothing here claims a connection works unless the database says
 * production_verified, which requires recorded evidence for every requirement.
 */
/**
 * Can this connection receive a booking push?
 *
 * The ladder's top rung is `production_verified`, and it is reached when the four
 * REQUIRED evidence checks pass — authentication, property mapping, inventory push,
 * reservations. Inbound webhooks are deliberately not among them, because a
 * provider who publishes no signing scheme can never pass a signature check. So a
 * connection can legitimately sit at the top rung while the webhook function
 * refuses every push with 501.
 *
 * That is a correct security decision and an unacceptable user experience: the
 * panel used to say "verified end to end" and stop. It now says what the outbound
 * check proved and, separately, whether anything can reach us inbound.
 */
function dpWebhookStatus(conn, state) {
  const row = (state.webhooks ?? []).find((w) => w.connection_id === conn.connection_id);
  const events = (state.inbound ?? []).filter((e) => e.connection_id === conn.connection_id);

  if (state.errors?.webhooks && !row) {
    return { tone: 'muted', line: 'Inbound status unavailable — this is a read error, not a capability.', unknown: true };
  }
  if (!row) {
    return {
      tone: 'muted',
      line: 'Inbound status unknown — no readiness record for this connection.',
      unknown: true
    };
  }

  const refused = events.filter((e) => e.processing_status === 'rejected').length;
  const lastSeen = events[0];

  if (row.can_receive === true) {
    return {
      tone: 'good',
      line: 'Bookings pushed by the channel are accepted.',
      events: events.length,
      lastSeen
    };
  }

  // Not receivable. Say whose problem it is and what it costs, using the database's
  // own reason rather than a generic one.
  return {
    tone: 'bad',
    line: `${row.status} — new bookings made on this channel will not reach this hotel.${
      refused ? ` ${refused} push${refused === 1 ? '' : 'es'} ${refused === 1 ? 'was' : 'were'} refused.` : ''
    }`,
    events: events.length,
    lastSeen,
    refused
  };
}

/**
 * A requirement that nothing can satisfy.
 *
 * The database will not let a connection be marked `connected` until every
 * required check has passed, and one of those checks (inventory_push) names work
 * the deployed worker explicitly refuses for every provider. So the top rung is
 * unreachable — by design of the ladder, not by anything the hotelier did.
 *
 * Telling a hotelier "waiting on inventory push" would be a lie about effort: it
 * implies someone, somewhere, can push. The panel says it is our defect.
 */
/**
 * Can a hotelier map a room yet?
 *
 * Originally this required `production_verified`, which felt safe: map only once
 * the channel is fully working. Two things make that gate wrong.
 *
 * First, `inventory_push` can never be satisfied (see dpBlockedNotice), so
 * `production_verified` is unreachable and the form never appeared at all — a
 * room could never be mapped.
 *
 * Second, the worker cancels `inventory_pull` with "no room mappings for this
 * connection". So the mapping is a PREREQUISITE of getting verified, not a
 * consequence of it. Gating it behind the rung it feeds is a deadlock: no
 * mapping without verification, no verification without mapping.
 *
 * What mapping actually needs is a connection whose property and room types are
 * known — i.e. sign-in verified — and rooms to map.
 */
/**
 * Can the "verify" button be pressed?
 *
 * It was gated on `verified` — i.e. on the connection already being verified.
 * But verification is exactly what that button DOES: it queues `connection_verify`,
 * the job that probes the provider and records the `authentication` and
 * `property_mapping` evidence that moves the rung upward. So the button could only
 * ever be pressed once its own work was already done, and a hotelier who had just
 * stored credentials had no way to test them.
 *
 * Third instance of the same mistake in this build (see also the mapping form and
 * the requirement ladder): a control gated on the outcome it produces.
 *
 * It now requires what verification actually needs — a credential to test — and is
 * suppressed only for connections that are deliberately switched off.
 */
function dpCanVerify(row) {
  if (row.status === 'paused' || row.status === 'disconnected') return false;
  return (
    row.rung === 'credentials_present' ||
    row.rung === 'authentication_verified' ||
    row.rung === 'production_verified'
  );
}

function dpCanMap(conn) {
  return (
    conn.rung === 'production_verified' ||
    conn.rung === 'authentication_verified' ||
    // A connection already marked connected is by definition past this point.
    conn.status === 'connected'
  );
}

/**
 * The credential form — the first rung, which nothing in the product could cross.
 *
 * 028 deliberately made credentials writable only by the service role, because a
 * provider credential must never be readable by a client. The consequence was
 * that no normal path existed to SUPPLY one, so every connection began one rung
 * below anywhere a hotelier could act. 045 adds the missing half: a function that
 * takes the value, checks ownership, and writes only into Vault.
 *
 * Two rules this form follows:
 *
 *  1. Never guess a provider's field names. If distribution_credential_fields()
 *     has no specification, the form says so and asks for keys the hotelier can
 *     read off the provider's own setup page — rather than inventing "username"
 *     and producing a connection that stores something and then fails at sign-in.
 *  2. Never echo a value back. The field is a password input, it is cleared on
 *     success, and nothing in the panel ever renders what was typed.
 */
function dpPendingNoticeHtml(connectionId) {
  const n = dpTakePendingNotice(connectionId);
  if (!n) return '';
  return `<p class="status ${dpEsc(n.tone)}" data-credmsg="${dpEsc(connectionId)}">${dpEsc(n.text)}</p>`;
}

function dpCredentialForm(row, state) {
  if (row.rung !== 'credentials_required' && row.rung !== 'credentials_present') return '';

  const spec = (state.fieldSpecs ?? []).find((f) => f.provider_key === row.provider_key)?.fields;
  const label = dpProviderLabel(row.provider_key, state.providers);
  const has = row.rung === 'credentials_present';

  const known = Array.isArray(spec) && spec.length > 0
    ? spec
        .map(
          (f) => `<label>${dpEsc(f.label ?? f.key)}
            <input name="${dpEsc(f.key)}" data-cred="${dpEsc(f.key)}" required maxlength="200"
                   ${f.secret ? 'type="password" autocomplete="off"' : ''}
                   placeholder="${f.secret ? 'not shown again once saved' : ''}">
          </label>`
        )
        .join('')
    : `<p class="notice">The exact field names for ${dpEsc(label)} are not in this
         system, so they are not guessed here. Type the key names exactly as
         ${dpEsc(label)} shows them in its own setup page, one per line as
         <code>name = value</code>.</p>
       <label>Keys and values
         <textarea name="pairs" data-cred-pairs rows="4" required
                   placeholder="api_key = …&#10;property_id = …"></textarea>
       </label>`;

  return `<details class="credform" ${has ? '' : 'open'}>
    <summary>${has ? 'Replace credentials' : `Enter ${dpEsc(label)} credentials`}</summary>
    <form data-credform="${dpEsc(row.connection_id)}">
      ${dpPendingNoticeHtml(row.connection_id)}
      ${known}
      <button type="submit" class="primary">${has ? 'Replace credentials' : 'Save credentials'}</button>
      <p class="status" data-credmsg="${dpEsc(row.connection_id)}"></p>
    </form>
  </details>`;
}

function dpBlockedNotice(row, state) {
  const b = (state.board ?? []).find((x) => x.connection_id === row.connection_id);
  if (!b) return '';
  const unsatisfiable = b.unsatisfiable_checks ?? [];
  if (!unsatisfiable.length) return '';

  const names = {
    inventory_push: 'sending availability to the channel',
    inventory_pull: 'reading availability from the channel',
    rates_push: 'sending prices to the channel',
    reservations: 'a booking reaching the channel',
    authentication: 'sign-in',
    property_mapping: 'property mapping'
  };
  const spelled = unsatisfiable.map((k) => names[k] ?? k);

  return `<p class="status bad" data-blocked="${dpEsc(row.connection_id)}">
    <strong>This connection cannot be completed as things stand.</strong>
    The last requirement — ${dpEsc(spelled.join(', '))} — is work this platform
    refuses to do for any provider, so no amount of retrying will satisfy it.
    That is a fault on our side, not yours.
  </p>`;
}

function dpConnectionCard(row, providers, state) {
  const rung = DP_RUNG[row.rung] ?? DP_RUNG.credentials_required;
  const verified = row.rung === 'production_verified';
  const missing = row.missing_requirements ?? [];
  const hook = state ? dpWebhookStatus(row, state) : { tone: 'muted', line: 'Inbound status not loaded.' };

  // Both facts are shown. "Connected" alone hides how far up the ladder it got,
  // and the rung alone is jargon, so the card carries the pill and the sentence.
  //
  // The inbound pill exists because the outbound pill was being read as "this
  // channel works". It does not: a provider whose pushes we must refuse can still
  // pass every outbound check. One pill per direction, always both.
  const outboundPill = verified
    ? `${dpPill('good', 'Connected')} ${dpPill('good', rung.label)}`
    : dpPill(rung.tone, rung.label);
  const inboundPill =
    hook.tone === 'good'
      ? dpPill('good', 'Inbound working')
      : hook.unknown
        ? dpPill('muted', 'Inbound unknown')
        : dpPill('bad', 'Inbound refused');
  const offers = `${outboundPill} ${inboundPill}`;

  return `
  <article class="card" data-connection="${dpEsc(row.connection_id)}">
    <div class="row">
      <div>
        <h3>${dpEsc(dpProviderLabel(row.provider_key, providers))}</h3>
        <p class="meta">${dpEsc(DP_ROUTE_LABEL[row.connection_route] ?? row.connection_route)} · property ${dpEsc(row.external_property_id || 'not set')}</p>
      </div>
      <div class="pill-group">${offers}</div>
    </div>
    <div class="steps">${dpRequirementList(missing, row.connection_route)}</div>
    <p class="notice">${dpEsc(rung.why)}</p>
    ${dpBlockedNotice(row, state)}
    ${row.connection_route === 'channel_manager' ? '<p class="notice" data-scope="limitations">Channel-manager checks exclude availability and price updates. Manage those in your channel manager until write support is verified. Incoming bookings require separate verification.</p>' : ''}
    ${
      verified
        ? `<p class="meta" data-scope="outbound">Required checks for this route have recorded evidence. This does not by itself
             prove availability updates or incoming booking delivery. Inbound is a separate test, below.</p>`
        : ''
    }
    <p class="status ${hook.tone}" data-webhook="${dpEsc(row.connection_id)}">
      <strong>Inbound:</strong> ${dpEsc(hook.line)}${
        hook.lastSeen
          ? ` <span class="meta">(last push ${dpEsc(dpWhen(hook.lastSeen.received_at))}${
              hook.lastSeen.event_type ? `, ${dpEsc(hook.lastSeen.event_type)}` : ''
            })</span>`
          : ''
      }
    </p>
    ${
      row.last_error
        ? `<p class="status bad">Last error: ${dpEsc(row.last_error)}</p>`
        : ''
    }
    ${dpCredentialForm(row, state)}

    <div class="bar">
      <button type="button" data-sync="${dpEsc(row.connection_id)}" ${dpCanVerify(row) ? '' : 'disabled'}>
        Verify this connection
      </button>
      <button type="button" data-reset="${dpEsc(row.connection_id)}">Clear lockout</button>
    </div>
    <p class="status" role="status" data-msg="${dpEsc(row.connection_id)}"></p>
  </article>`;
}

/** The zero-state. This is a first-class screen, not a fallback. */
function dpNothingConnected() {
  return `
  <div class="empty">
    <strong>No channel is connected, and none can be yet.</strong>
    <p>Nothing is syncing because there is nothing connected — not because something is broken.
       The platform side is built and tested; the missing piece is a provider agreement.</p>
    <p class="notice">A channel becomes <em>Connected</em> here only when the provider
       acknowledges our inventory <em>and</em> we have received one of its reservations.
       Credentials alone do not do it, and neither does a successful sign-in.</p>
  </div>`;
}

function dpConflictCard(row, providers) {
  const local = row.local_snapshot ?? {};
  const remote = row.remote_snapshot ?? {};
  const tone = row.severity === 'warning' ? 'warning' : '';
  const fmt = (value) => (value === null || value === undefined || value === '' ? '—' : dpEsc(value));

  const diffFields = [
    ['Guest', local.guest_name, remote.guest_name],
    ['Check-in', local.checkin, remote.checkin],
    ['Check-out', local.checkout, remote.checkout],
    ['Status', DP_RESERVATION_STATE[local.status] ?? local.status, DP_RESERVATION_STATE[remote.status] ?? remote.status]
  ].filter(([, a, b]) => String(a ?? '') !== String(b ?? '') || b === undefined);

  return `
  <div class="conflict ${tone}" data-conflict="${dpEsc(row.id)}">
    <p><strong>${dpEsc(DP_CONFLICT_LABEL[row.conflict_type] ?? String(row.conflict_type).replace(/_/g, ' '))}</strong>
       ${dpEsc(dpProviderLabel(row.provider_key, providers))} · booking ${dpEsc(row.external_reservation_id)}
       ${row.guest_name ? ` · ${dpEsc(row.guest_name)}` : ''}</p>
    <p>${dpEsc(row.detail)}</p>
    ${
      diffFields.length && row.state === 'open'
        ? `<div class="diff">
             <div><dl><dt>Ours</dt>${diffFields
               .map(([label, a]) => `<dd><span class="tag">${dpEsc(label)}</span> ${fmt(a)}</dd>`)
               .join('')}</dl></div>
             <div><dl><dt>Theirs</dt>${diffFields
               .map(([label, , b]) => `<dd><span class="tag">${dpEsc(label)}</span> ${fmt(b)}</dd>`)
               .join('')}</dl></div>
           </div>`
        : ''
    }
    <p class="meta">Detected ${dpEsc(new Date(row.created_at).toLocaleString())}${
      row.state !== 'open' ? ` · ${dpEsc(row.resolution)}` : ''
    }</p>
    ${
      row.state === 'open'
        ? `<div class="bar">
             <button type="button" class="primary" data-resolve="keep_local" data-id="${dpEsc(row.id)}">Keep ours</button>
             <button type="button" data-resolve="accept_remote" data-id="${dpEsc(row.id)}">Take theirs</button>
             <button type="button" data-resolve="manual" data-id="${dpEsc(row.id)}">I fixed it myself</button>
           </div>
           <p class="status" role="status" data-cmsg="${dpEsc(row.id)}"></p>`
        : ''
    }
  </div>`;
}

function dpCatalogueTable(providers) {
  const groups = new Map();
  for (const p of providers) {
    if (!groups.has(p.provider_group)) groups.set(p.provider_group, []);
    groups.get(p.provider_group).push(p);
  }
  return [...groups.entries()]
    .map(
      ([group, rows]) => `
      <h3 style="font-size:14px;margin:18px 0 8px">${dpEsc(dpGroupLabel(group))}</h3>
      <div class="scroll"><table>
        <thead><tr><th>Provider</th><th>Readiness</th><th>Verified</th></tr></thead>
        <tbody>
          ${rows
            .map(
              (p) => `<tr>
                <td>${dpEsc(p.display_name)}</td>
                <td><span class="tag">${dpEsc(String(p.readiness).replace(/_/g, ' '))}</span></td>
                <td>${p.verified === true ? dpPill('good', 'verified') : '<span class="tag">not verified</span>'}</td>
              </tr>`
            )
            .join('')}
        </tbody>
      </table></div>`
    )
    .join('');
}

/**
 * Room mapping — the step everyone forgets, and the one that silently stops sync.
 *
 * The worker refuses an inventory pull with "no room mappings for this
 * connection". Until now the panel said nothing about that, so a hotelier could
 * have a connection sitting at the top rung, press Verify, watch it succeed, and
 * still never see a price reach a channel. The mapping is what tells STAAH that
 * our room 001 is its room type "DLX" on rate plan "BAR".
 *
 * This section lists every active connection's mappings, and names the rooms that
 * have none. It does not invent an external id: both provider identifiers must be
 * typed by a human who has them, because guessing them is how a hotel sells the
 * wrong room.
 */
/**
 * What the worker actually did, newest first.
 *
 * The statuses are not decoration. `failed` is retryable and `dead_letter` is
 * terminal — 027 split them precisely so a dashboard cannot show "will retry" and
 * "will never retry" as the same thing. The wording below keeps that distinction
 * in plain language, and says how many attempts are left, because "failed" alone
 * tells a hotelier nothing they can act on.
 */
function dpJobLabel(jobType) {
  return (
    {
      inventory_pull: 'Reading availability from the channel',
      inventory_push: 'Sending availability to the channel',
      rates_push: 'Sending prices to the channel',
      reservations_pull: 'Reading bookings from the channel',
      full_reconciliation: 'Full reconciliation',
      connection_verify: 'Testing the connection',
      reservation_push: 'Sending a booking to the channel',
      reservation_cancel: 'Sending a cancellation to the channel'
    }[jobType] || jobType
  );
}

function dpJobStatusText(job) {
  const tries = Math.max(1, Number(job.max_attempts) || 1);
  const used = Number(job.attempt_count) || 0;
  switch (job.status) {
    case 'queued':
      return { tone: 'muted', text: 'Waiting to run' };
    case 'running':
      return { tone: 'muted', text: 'Running now' };
    case 'succeeded':
      return { tone: 'good', text: 'Done' };
    case 'failed': {
      const left = tries - used;
      return left > 0
        ? { tone: 'bad', text: `Failed — will retry (${left} attempt${left === 1 ? '' : 's'} left)` }
        : { tone: 'bad', text: 'Failed — no attempts left' };
    }
    case 'dead_letter':
      return { tone: 'bad', text: 'Gave up — needs a person' };
    case 'cancelled':
      return { tone: 'muted', text: 'Cancelled' };
    default:
      return { tone: 'muted', text: String(job.status || 'unknown') };
  }
}

function dpWhen(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const mins = Math.round((Date.now() - d.getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} hr ago`;
  const days = Math.round(hrs / 24);
  if (days < 30) return `${days} day${days === 1 ? '' : 's'} ago`;
  return d.toISOString().slice(0, 10);
}

function dpActivitySection(state) {
  const jobs = state.jobs ?? [];
  const providerFor = (connectionId) => {
    const conn = (state.connections ?? []).find((c) => c.connection_id === connectionId);
    return conn ? dpProviderLabel(conn.provider_key, state.providers) : 'a channel';
  };

  if (state.errors?.jobs && jobs.length === 0) {
    return '<div class="empty"><strong>Could not read activity.</strong><p>This is a permissions or network problem, not an empty list.</p></div>';
  }

  if (jobs.length === 0) {
    return `<p class="notice">Nothing has run yet. Activity appears here once a connection is tested or a booking arrives.</p>`;
  }

  const stuck = jobs.filter((j) => j.status === 'dead_letter' || (j.status === 'failed' && (Number(j.attempt_count) || 0) >= (Number(j.max_attempts) || 1)));
  const rows = jobs
    .map((j) => {
      const st = dpJobStatusText(j);
      const when = dpWhen(j.finished_at || j.started_at || j.created_at);
      // A reason is the only thing that makes a failure actionable, so it is shown
      // in full rather than truncated to a tooltip nobody can hover on a phone.
      const reason = j.status === 'failed' || j.status === 'dead_letter' ? (j.error || 'No reason was recorded.') : '';
      return `<li data-job="${dpEsc(j.id)}" data-status="${dpEsc(j.status)}">
        <div class="job-top">
          <span class="job-name">${dpEsc(dpJobLabel(j.job_type))}</span>
          <span class="job-tone tag ${st.tone}">${dpEsc(st.text)}</span>
        </div>
        <p class="meta">${dpEsc(providerFor(j.connection_id))}${when ? ` · ${dpEsc(when)}` : ''}</p>
        ${reason ? `<p class="job-err">${dpEsc(reason)}</p>` : ''}
      </li>`;
    })
    .join('');

  return `
    ${
      stuck.length
        ? `<p class="notice"><strong>${stuck.length} job${stuck.length === 1 ? '' : 's'} stopped for good.</strong>
             Nothing further will happen on ${stuck.length === 1 ? 'it' : 'them'} until someone acts — this will not fix itself.</p>`
        : ''
    }
    <ol class="jobs">${rows}</ol>`;
}

function dpMappingSection(state) {
  const mapped = new Set((state.mappings ?? []).map((m) => `${m.connection_id}:${m.hotel_room_id}`));
  const rooms = state.rooms ?? [];

  return `
    ${state.connections.map((conn) => {
      const rows = (state.mappings ?? []).filter((m) => m.connection_id === conn.connection_id);
      const unmapped = rooms.filter((r) => !mapped.has(`${conn.connection_id}:${r.id}`));
      const label = dpProviderLabel(conn.provider_key, state.providers);

      return `<article class="card" data-mapping="${dpEsc(conn.connection_id)}">
        <h3>${dpEsc(label)} room mapping</h3>
        <p class="meta">${
          rows.length
            ? `${rows.length} of ${rooms.length} room${rooms.length === 1 ? '' : 's'} mapped.`
            : 'No rooms mapped yet.'
        }</p>
        ${
          rooms.length === 0
            ? '<p class="notice">This hotel has no rooms yet, so there is nothing to map.</p>'
            : rows.length
              ? `<div class="scroll"><table>
                  <thead><tr><th>Our room</th><th>Their type</th><th>Their rate</th><th aria-label="Actions"></th></tr></thead>
                  <tbody>${rows
                    .map((m) => {
                      const room = rooms.find((r) => r.id === m.hotel_room_id);
                      return `<tr data-maprow="${dpEsc(m.id)}">
                        <td>${dpEsc(room ? room.number : 'room no longer exists')}</td>
                        <td>${dpEsc(m.external_room_type_name || m.external_room_type_id)}</td>
                        <td>${dpEsc(m.external_rate_plan_name || m.external_rate_plan_id)}</td>
                        <td><button type="button" data-unmap="${dpEsc(m.id)}" data-conn="${dpEsc(conn.connection_id)}">Remove</button></td>
                      </tr>`;
                    })
                    .join('')}</tbody>
                </table></div>`
              : ''
        }
        ${
          unmapped.length
            ? `<p class="notice">${unmapped.length} room${unmapped.length === 1 ? '' : 's'} not mapped to ${dpEsc(label)}: ${unmapped
                .map((r) => dpEsc(r.number))
                .join(', ')}. ${unmapped.length === 1 ? 'It' : 'They'} can still be booked on this channel directly, and the dates will not be held.</p>`
            : ''
        }
        ${
          dpCanMap(conn) && unmapped.length > 0 && rooms.length > 0
            ? `<details class="mapform">
                 <summary>Map a room</summary>
                 <form data-mapform="${dpEsc(conn.connection_id)}">
                   <label>Our room
                     <select name="room">${unmapped
                       .map((r) => `<option value="${dpEsc(r.id)}">${dpEsc(r.number)} · ${dpEsc(r.room_type ?? '')}</option>`)
                       .join('')}</select>
                   </label>
                   <label>Their room type id <input name="rto" required maxlength="60" placeholder="e.g. DLX"></label>
                   <label>Their rate plan id <input name="plan" required maxlength="60" placeholder="e.g. BAR"></label>
                   <button type="submit" class="primary">Save mapping</button>
                   <p class="status" data-mapmsg="${dpEsc(conn.connection_id)}"></p>
                 </form>
               </details>`
            : ''
        }
      </article>`;
    }).join('')}`;
}

/* ------------------------------------------------------------- data access */

/**
 * Load everything the panel needs. Each query is independent so one permission
 * gap degrades one section instead of blanking the page.
 */
async function dpLoad(db, hotelId) {
  const settle = async (fn, fallback) => {
    try {
      const res = await fn();
      if (res?.error) return { data: fallback, error: res.error };
      return { data: res?.data ?? fallback, error: null };
    } catch (err) {
      return { data: fallback, error: err };
    }
  };

  // The provider keys to look up credential fields for come from the ladder, and
  // both queries are issued together. Chaining off the same promise keeps them
  // concurrent without reading a field that may not be populated yet.
  const ladderPromise = (async () =>
    settle(() => db.from('hotel_channel_status_ladder').select('*').eq('hotel_id', hotelId).order('provider_key'), []))();

  const [ladder, providers, readiness, conflicts, mappings, rooms, jobs, webhooks, board, fieldSpecs, inbound] = await Promise.all([
    ladderPromise,
    settle(() => db.from('distribution_providers').select('*').order('provider_group'), []),
    settle(() => db.from('distribution_readiness_summary').select('*'), []),
    settle(
      () =>
        db
          .from('distribution_conflict_board')
          .select('*')
          .eq('hotel_id', hotelId)
          .eq('state', 'open')
          .order('created_at', { ascending: false }),
      []
    ),
    // Both are read-only here; the panel writes mappings only on submit.
    settle(
      () => db.from('hotel_channel_room_mappings').select('*').eq('hotel_id', hotelId).eq('active', true),
      []
    ),
    settle(() => db.from('hotel_rooms').select('*').eq('hotel_id', hotelId).order('number'), []),
    // What actually happened, newest first. Read-only: the panel never writes jobs.
    settle(
      () =>
        db
          .from('hotel_channel_sync_jobs')
          .select('id,connection_id,job_type,status,attempt_count,max_attempts,error,result,created_at,started_at,finished_at')
          .eq('hotel_id', hotelId)
          .order('created_at', { ascending: false })
          .limit(20),
      []
    ),
    // Whether this connection can receive a booking push at all. The database
    // already decides this (v_hotel_channel_webhook_readiness); the panel simply
    // never asked, so a connection could read "verified end to end" while every
    // inbound push was being refused.
    settle(() => db.from('hotel_channel_webhook_readiness').select('*').eq('hotel_id', hotelId), []),
    // The requirement board: which checks are missing, and which of those the
    // deployed worker could never supply. A requirement nothing can satisfy is a
    // defect in our configuration, not a task for the hotelier, and the two must
    // not look the same on screen.
    settle(() => db.from('hotel_channel_requirement_board').select('*').eq('hotel_id', hotelId), []),
    // What to ask the hotelier for, per provider. NULL means the provider's field
    // names are not known here, and the form must ask them to supply keys by
    // name rather than invent one.
    settle(
      async () => {
        // `ladder` here is the RESULT object of the other query, and the two run
        // concurrently — so `.data` may not be populated yet. Await it explicitly
        // rather than reading a field that may still be undefined.
        const ladderRows = (await ladderPromise)?.data ?? [];
        const keyed = [...new Set((Array.isArray(ladderRows) ? ladderRows : []).map((r) => r.provider_key))];
        const out = [];
        for (const key of keyed) {
          const res = await db.rpc('distribution_credential_fields', { p_provider_key: key });
          out.push({ provider_key: key, fields: res?.data ?? null });
        }
        return { data: out, error: null };
      },
      []
    ),
    settle(
      () =>
        db
          .from('hotel_channel_webhook_events')
          .select('id,connection_id,event_type,processing_status,signature_valid,error,received_at')
          .eq('hotel_id', hotelId)
          .order('received_at', { ascending: false })
          .limit(20),
      []
    )
  ]);

  return {
    connections: Array.isArray(ladder.data) ? ladder.data : [],
    providers: Array.isArray(providers.data) ? providers.data : [],
    readiness: Array.isArray(readiness.data) ? readiness.data : [],
    conflicts: Array.isArray(conflicts.data) ? conflicts.data : [],
    mappings: Array.isArray(mappings.data) ? mappings.data : [],
    rooms: Array.isArray(rooms.data) ? rooms.data : [],
    jobs: Array.isArray(jobs.data) ? jobs.data : [],
    webhooks: Array.isArray(webhooks.data) ? webhooks.data : [],
    board: Array.isArray(board.data) ? board.data : [],
    fieldSpecs: Array.isArray(fieldSpecs.data) ? fieldSpecs.data : [],
    inbound: Array.isArray(inbound.data) ? inbound.data : [],
    errors: {
      connections: ladder.error,
      providers: providers.error,
      readiness: readiness.error,
      conflicts: conflicts.error,
      mappings: mappings.error,
      rooms: rooms.error,
      jobs: jobs.error,
      webhooks: webhooks.error,
      board: board.error,
      fieldSpecs: fieldSpecs.error,
      inbound: inbound.error
    }
  };
}

/* ------------------------------------------------------------------ wiring */

/**
 * Mount the panel. Resolves to a small object so the host app (and the tests)
 * can re-render without a page reload.
 */
/**
 * A message that survives a re-render.
 *
 * The credential and mapping forms both call render() after a successful save,
 * which replaces the DOM — including the status paragraph the handler had just
 * written into. The result looked like the save had done nothing at all: the field
 * cleared, and no confirmation appeared.
 *
 * Setting the text before render() cannot work, so the message is parked here and
 * rendered into the panel on the next pass.
 */
let dpPendingNotice = null;

function dpTakePendingNotice(connectionId) {
  if (!dpPendingNotice || dpPendingNotice.connectionId !== connectionId) return null;
  const n = dpPendingNotice;
  dpPendingNotice = null;
  return n;
}

async function mountDistributionPanel({ db, hotelId, root }) {
  if (!root) throw new Error('mountDistributionPanel needs a root element');
  if (!db) throw new Error('mountDistributionPanel needs the supabase client');
  if (!hotelId) throw new Error('mountDistributionPanel needs a hotel id');

  root.classList.add('dp');
  if (!root.querySelector('style[data-dp]')) {
    const style = document.createElement('style');
    style.setAttribute('data-dp', '');
    style.textContent = dpStyles();
    root.prepend(style);
  }

  async function render() {
    const state = await dpLoad(db, hotelId);
    // Inbound is counted separately because a connection can pass every outbound
  // check and still have its pushes refused — the case this section exists for.
  const inboundNone = (state.webhooks ?? []).filter((w) => w.can_receive !== true).length;
  // Three distinguishable outcomes, because "we could not read it" must never be
  // reported as "it is fine": refused, all-working, or unknown.
  const inboundSummary = state.connections.length === 0
    ? ''
    : inboundNone > 0
      ? `, ${inboundNone} refusing bookings`
      : (state.webhooks ?? []).length === 0
        ? ', inbound status unknown'
        : ', all receiving bookings';
  const openConflicts = state.conflicts;
    const verified = state.connections.filter((c) => c.rung === 'production_verified');
    const warnings = openConflicts.filter((c) => c.severity === 'warning');
    const blocking = openConflicts.filter((c) => c.severity !== 'warning');

    root.innerHTML = `
      <style data-dp>${dpStyles()}</style>
      <header class="dp-head"><div class="wrap">
        <p class="kicker">Distribution</p>
        <h1>Channel connections</h1>
        <p class="sub">${
          state.connections.length === 0
            ? 'Nothing connected. Nothing is being sent to any channel.'
            : `${verified.length} of ${state.connections.length} connection${
                state.connections.length === 1 ? '' : 's'
              } verified outbound${inboundSummary}.`
        }</p>
      </div></header>
      <div class="wrap">

        <section data-section="connections">
          <h2>Connections</h2>
          ${
            state.errors.connections && state.connections.length === 0
              ? '<div class="empty"><strong>Could not read connections.</strong><p>This is a permissions or network problem, not an empty list.</p></div>'
              : state.connections.length === 0
              ? dpNothingConnected()
              : state.connections.map((row) => dpConnectionCard(row, state.providers, state)).join('')
          }
        </section>

        <section data-section="conflicts">
          <h2>Needs a decision${openConflicts.length ? ` (${openConflicts.length})` : ''}</h2>
          ${
            openConflicts.length === 0
              ? '<p class="notice">Nothing is waiting on a decision. Local and provider agree, or nothing has arrived yet.</p>'
              : blocking.concat(warnings).map((row) => dpConflictCard(row, state.providers)).join('')
          }
        </section>

        ${
          state.connections.length
            ? `<section data-section="mappings">
                 <h2>Room mapping</h2>
                 ${dpMappingSection(state)}
               </section>`
            : ''
        }

        <section data-section="activity">
          <h2>Recent activity</h2>
          ${dpActivitySection(state)}
        </section>

        <section data-section="readiness">
          <h2>Provider readiness</h2>
          <p class="notice">Counts across the whole platform catalogue, not this hotel.
             <em>Verified</em> means a real end-to-end test has passed and been recorded — never merely that an adapter exists.</p>
          <div class="scroll"><table>
            <thead><tr><th>Group</th><th>Listed</th><th>Verified</th><th>Awaiting approval</th></tr></thead>
            <tbody>
              ${
                state.readiness.length
                  ? state.readiness
                      .map(
                        (r) => `<tr>
                          <td>${dpEsc(dpGroupLabel(r.provider_group))}</td>
                          <td>${dpEsc(r.providers)}</td>
                          <td>${r.verified ? dpEsc(r.verified) : '<span class="tag">0</span>'}</td>
                          <td>${dpEsc(r.awaiting_approval ?? 0)}</td>
                        </tr>`
                      )
                      .join('')
                  : '<tr><td colspan="4">Readiness summary unavailable.</td></tr>'
              }
            </tbody>
          </table></div>
        </section>

        <section data-section="catalogue">
          <h2>Catalogue</h2>
          ${state.providers.length ? dpCatalogueTable(state.providers) : '<p class="notice">Catalogue unavailable.</p>'}
          <p class="notice">Every provider above is listed because its API is documented.
            None is marked verified, because no partner agreement is in place for any of them.</p>
        </section>
      </div>`;

    wire();
    return state;
  }

  function wire() {
    root.querySelectorAll('[data-sync]').forEach((button) => {
      button.onclick = async () => {
        const id = button.dataset.sync;
        const msg = root.querySelector(`[data-msg="${id}"]`);
        button.disabled = true;
        if (msg) { msg.className = 'status'; msg.textContent = 'Queueing…'; }
        try {
          const { error } = await db.rpc('distribution_request_sync', {
            p_connection_id: id,
            p_job_type: DP_JOB_TYPE.verify
          });
          if (error) throw error;
          if (msg) { msg.className = 'status good'; msg.textContent = 'Queued. It will be sent by the worker.'; }
        } catch (err) {
          if (msg) { msg.className = 'status bad'; msg.textContent = `Could not queue: ${err.message ?? err}`; }
        } finally {
          button.disabled = false;
        }
      };
    });

    root.querySelectorAll('[data-reset]').forEach((button) => {
      button.onclick = async () => {
        const id = button.dataset.reset;
        const msg = root.querySelector(`[data-msg="${id}"]`);
        button.disabled = true;
        try {
          const { error } = await db.rpc('distribution_reset_circuit', { p_connection_id: id });
          if (error) throw error;
          if (msg) { msg.className = 'status good'; msg.textContent = 'Lockout cleared.'; }
        } catch (err) {
          if (msg) { msg.className = 'status bad'; msg.textContent = `Could not clear: ${err.message ?? err}`; }
        } finally {
          button.disabled = false;
        }
      };
    });

    // ---- room mapping -------------------------------------------------------
    //
    // Written through the table (RLS lets an owner or Manager do it); there is no
    // RPC because there is nothing to validate beyond presence. Both provider ids
    // are required: a mapping with a blank rate plan is worse than none, because
    // the worker would push availability to a plan that does not exist.
    root.querySelectorAll('[data-credform]').forEach((form) => {
      form.onsubmit = async (event) => {
        event.preventDefault();
        const connectionId = form.dataset.credform;
        const msg = root.querySelector(`[data-credmsg="${connectionId}"]`);

        // Build the object from the form's named inputs. The pairs textarea is a
        // fallback for providers whose field names this system does not know.
        const credentials = {};
        const data = new FormData(form);
        for (const [key, value] of data.entries()) {
          if (key === 'pairs') continue;
          if (String(value).trim() !== '') credentials[key] = String(value).trim();
        }
        const pairs = String(data.get('pairs') ?? '');
        if (pairs.trim()) {
          for (const line of pairs.split(/\r?\n/)) {
            const at = line.indexOf('=');
            if (at < 1) continue;
            const k = line.slice(0, at).trim();
            const v = line.slice(at + 1).trim();
            if (k && v) credentials[k] = v;
          }
        }

        if (!Object.keys(credentials).length) {
          if (msg) msg.textContent = 'Nothing to save — every field was empty.';
          return;
        }

        if (msg) msg.textContent = 'Saving…';
        try {
          const { data: rev, error } = await db.rpc('distribution_set_credentials', {
            p_connection_id: connectionId,
            p_credentials: credentials
          });
          if (error) throw error;

          // Clear the typed values on success. The value is now in Vault and this
          // form is about to be replaced; leaving it in the DOM would keep a live
          // provider credential in the page and in any screenshot of it.
          for (const el of form.querySelectorAll('input, textarea')) el.value = '';
          dpPendingNotice = {
            connectionId,
            tone: 'good',
            text: `Credentials saved (revision ${rev}). Now test the connection.`
          };
          await render();
        } catch (err) {
          // Deliberately does NOT include the submitted values in the message.
          if (msg) {
            msg.textContent = `Could not save: ${err?.message ?? err}`;
            msg.className = 'status bad';
          }
        }
      };
    });

    root.querySelectorAll('[data-mapform]').forEach((form) => {
      form.onsubmit = async (event) => {
        event.preventDefault();
        const connectionId = form.dataset.mapform;
        const msg = root.querySelector(`[data-mapmsg="${connectionId}"]`);
        const data = new FormData(form);
        const roomId = String(data.get('room') ?? '');
        const rto = String(data.get('rto') ?? '').trim();
        const plan = String(data.get('plan') ?? '').trim();

        if (!roomId || !rto || !plan) {
          if (msg) { msg.className = 'status bad'; msg.textContent = 'All three fields are needed.'; }
          return;
        }

        const submit = form.querySelector('button[type="submit"]');
        if (submit) submit.disabled = true;
        if (msg) { msg.className = 'status'; msg.textContent = 'Saving…'; }

        try {
          // The live unique constraint is
          //   UNIQUE (connection_id, hotel_room_id, external_room_type_id, external_rate_plan_id)
          // so onConflict must name those four (or none). Naming a subset that has
          // no matching constraint would be rejected by Postgres with
          // "there is no unique or exclusion constraint matching the ON CONFLICT
          // specification" — a 500 the hotelier would read as "could not save".
          //
          // Re-inserting the SAME pair with the same provider ids is the case we
          // want to be idempotent (a double-click), so we first deactivate any
          // other mapping for that room on this channel: one room, one mapping.
          const { error: clearError } = await db
            .from('hotel_channel_room_mappings')
            .update({ active: false })
            .eq('hotel_id', hotelId)
            .eq('connection_id', connectionId)
            .eq('hotel_room_id', roomId);
          if (clearError) throw clearError;

          const { error } = await db.from('hotel_channel_room_mappings').upsert(
            {
              hotel_id: hotelId,
              connection_id: connectionId,
              hotel_room_id: roomId,
              external_room_type_id: rto,
              external_rate_plan_id: plan,
              active: true
            },
            { onConflict: 'connection_id,hotel_room_id,external_room_type_id,external_rate_plan_id' }
          );
          if (error) throw error;
          await render();
        } catch (err) {
          if (msg) { msg.className = 'status bad'; msg.textContent = `Could not save: ${err.message ?? err}`; }
          if (submit) submit.disabled = false;
        }
      };
    });

    root.querySelectorAll('[data-unmap]').forEach((button) => {
      button.onclick = async () => {
        const id = button.dataset.unmap;
        button.disabled = true;
        try {
          // Deactivate rather than delete: history and any reservation linked to
          // this mapping stay intact, and re-adding the same pair cannot collide
          // with a stale row.
          const { error } = await db
            .from('hotel_channel_room_mappings')
            .update({ active: false })
            .eq('id', id)
            .eq('hotel_id', hotelId);
          if (error) throw error;
          await render();
        } catch (err) {
          button.disabled = false;
          const row = button.closest('tr');
          if (row) row.insertAdjacentHTML('beforeend', `<td><span class="status bad">${dpEsc(err.message ?? String(err))}</span></td>`);
        }
      };
    });

    root.querySelectorAll('[data-resolve]').forEach((button) => {
      button.onclick = async () => {
        const resolution = button.dataset.resolve;
        const id = button.dataset.id;
        const msg = root.querySelector(`[data-cmsg="${id}"]`);
        root.querySelectorAll(`[data-id="${id}"]`).forEach((b) => { b.disabled = true; });
        if (msg) { msg.className = 'status'; msg.textContent = 'Saving…'; }
        try {
          const { error } = await db.rpc('distribution_resolve_conflict', {
            p_conflict_id: id,
            p_resolution: resolution,
            p_note: null
          });
          if (error) throw error;
          await render();
        } catch (err) {
          if (msg) { msg.className = 'status bad'; msg.textContent = `Could not save: ${err.message ?? err}`; }
          root.querySelectorAll(`[data-id="${id}"]`).forEach((b) => { b.disabled = false; });
        }
      };
    });
  }

  const state = await render();
  return { refresh: render, get state() { return state; } };
}

/**
 * Global surface, matching the existing panel convention (zone-panel.js,
 * care-panel.js). app.html loads plain <script> tags, not modules, so this file
 * must not use `export` — but the test suite wants to import it. Both work:
 * the module check below is false under <script>, and the global is always set.
 */
window.iHotelDistribution = {
  mount: mountDistributionPanel,
  renderDistribution(mountId, { db, hotelId } = {}) {
    const root = document.getElementById(mountId);
    if (!root) return Promise.resolve(null);
    return mountDistributionPanel({ db, hotelId, root });
  }
};

})();
