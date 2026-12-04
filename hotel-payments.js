(function () {
  'use strict';

  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);

  const money = value => 'KES ' + Number(value || 0).toLocaleString('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });

  const errorMessage = error =>
    error?.message || 'The payment record could not be saved. Refresh and try again.';

  function receiptMarkup(receipt, hotel) {
    const date = receipt.created_at
      ? new Date(receipt.created_at).toLocaleString('en-KE', { timeZone: 'Africa/Nairobi' })
      : new Date().toLocaleString('en-KE', { timeZone: 'Africa/Nairobi' });
    const target = receipt.order_id
      ? (receipt.order_label || 'Order')
      : (receipt.room_number ? 'Room ' + receipt.room_number : 'Room payment');
    return '<article class="panel" id="manual-payment-receipt">' +
      '<p class="muted">iHOTEL · MANUAL PAYMENT RECEIPT</p>' +
      '<h2>' + esc(receipt.receipt_number) + '</h2>' +
      '<div class="grid">' +
      '<div>Property: <strong>' + esc(hotel.name) + '</strong></div>' +
      '<div>Received: <strong>' + esc(date) + '</strong></div>' +
      '<div>For: <strong>' + esc(target) + '</strong></div>' +
      '<div>Method: <strong>' + esc(receipt.payment_method_label || receipt.payment_method) + '</strong></div>' +
      '<div>Amount: <strong>' + esc(money(receipt.amount)) + '</strong></div>' +
      '<div>Reference: <strong>' + esc(receipt.reference_number || '—') + '</strong></div>' +
      '</div>' +
      (receipt.notes ? '<p>Notes: ' + esc(receipt.notes) + '</p>' : '') +
      '<p class="notice">This receipt records a payment manually entered by hotel staff. It is not an automated M-Pesa confirmation, card processor receipt, or bank settlement confirmation.</p>' +
      '<button type="button" class="primary" id="manual-payment-print">Print receipt</button>' +
      '</article>';
  }

  function printReceipt(receipt, hotel) {
    const printWindow = window.open('', '_blank', 'noopener,noreferrer,width=760,height=720');
    if (!printWindow) return false;
    const date = receipt.created_at
      ? new Date(receipt.created_at).toLocaleString('en-KE', { timeZone: 'Africa/Nairobi' })
      : new Date().toLocaleString('en-KE', { timeZone: 'Africa/Nairobi' });
    const target = receipt.order_id
      ? (receipt.order_label || 'Order')
      : (receipt.room_number ? 'Room ' + receipt.room_number : 'Room payment');
    const html = '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>' + esc(receipt.receipt_number) + '</title>' +
      '<style>body{font:16px/1.5 Arial,sans-serif;color:#171717;margin:36px auto;max-width:680px;padding:0 20px}h1{font-size:24px;margin:8px 0 24px}.muted{color:#666;font-size:12px;letter-spacing:.12em}.details{display:grid;grid-template-columns:1fr 1fr;gap:14px;border-top:1px solid #ddd;border-bottom:1px solid #ddd;padding:20px 0;margin:20px 0}.details span{display:block;color:#666;font-size:12px}.amount{font-size:24px;font-weight:700}.notice{font-size:12px;color:#555;margin-top:30px;border-top:1px solid #ddd;padding-top:14px}@media print{body{margin:0;max-width:none}}</style>' +
      '</head><body><p class="muted">iHOTEL · MANUAL PAYMENT RECEIPT</p>' +
      '<h1>' + esc(receipt.receipt_number) + '</h1>' +
      '<p><strong>' + esc(hotel.name) + '</strong></p>' +
      '<div class="details"><div><span>Received</span>' + esc(date) + '</div>' +
      '<div><span>For</span>' + esc(target) + '</div>' +
      '<div><span>Payment method</span>' + esc(receipt.payment_method_label || receipt.payment_method) + '</div>' +
      '<div><span>Reference</span>' + esc(receipt.reference_number || '—') + '</div>' +
      '<div class="amount"><span>Amount</span>' + esc(money(receipt.amount)) + '</div>' +
      '<div><span>Received by</span>Hotel staff</div></div>' +
      (receipt.notes ? '<p>Notes: ' + esc(receipt.notes) + '</p>' : '') +
      '<p class="notice">This receipt records a payment manually entered by hotel staff. It is not an automated M-Pesa confirmation, card processor receipt, or bank settlement confirmation.</p>' +
      '</body></html>';
    printWindow.document.open();
    printWindow.document.write(html);
    printWindow.document.close();
    printWindow.focus();
    printWindow.print();
    return true;
  }

  async function render(mountId, context) {
    const root = document.getElementById(mountId);
    if (!root) return;
    const { db, hotel, role, session } = context || {};
    if (!db || !hotel?.id || !session?.user?.id) {
      root.innerHTML = '<section class="panel error">Your signed-in workspace could not be verified.</section>';
      return;
    }
    const allowed = hotel.owner_id === session.user.id ||
      ['Admin', 'Manager', 'Reception'].includes(role);
    if (!allowed) {
      root.innerHTML = '<section class="panel"><h2>Manual payments</h2><p>Your workspace role cannot record or view payment receipts. Ask the hotel owner or manager.</p></section>';
      return;
    }

    root.innerHTML = '<section class="panel"><p class="muted">PAYMENTS &amp; RECEIPTS</p><h2>Manual payment records</h2><p>Record money received by staff, issue a receipt, and keep a property-scoped audit trail.</p><p class="notice">Manual M-Pesa means staff have checked the payment outside iHotel and are entering it here. This does not send an STK Push or verify a transaction automatically. Card and bank transfer records are also manual entries. A room-only receipt is not a guest folio, reservation, or room invoice.</p><p data-payment-status role="status" aria-live="polite"></p><p class="muted">Loading rooms, outstanding orders, and recent receipts…</p></section>';
    const result = await db.rpc('hotel_manual_payment_options', { p_hotel: hotel.id });
    if (result.error) {
      root.innerHTML = '<section class="panel error"><h2>Manual payments</h2><p>' + esc(errorMessage(result.error)) + '</p><button type="button" id="manual-payment-retry">Retry</button></section>';
      root.querySelector('#manual-payment-retry')?.addEventListener('click', () => render(mountId, context));
      return;
    }

    const data = result.data || {};
    const rooms = Array.isArray(data.rooms) ? data.rooms : [];
    const orders = Array.isArray(data.orders) ? data.orders : [];
    const receipts = Array.isArray(data.recent_receipts) ? data.recent_receipts : [];
    const orderLabel = order => {
      if (order.source === 'room_pos') return 'Room ' + (order.table_code || '');
      if (order.source === 'staff_pos') return 'Staff POS';
      return 'Table ' + (order.table_code || '');
    };
    const orderOptions = orders.map(order =>
      '<option value="' + esc(order.id) + '">' +
      esc(orderLabel(order)) + ' · ' + esc(money(order.total)) +
      ' · ' + esc(order.payment_status || 'unpaid') + '</option>'
    ).join('');
    const roomOptions = rooms.map(room =>
      '<option value="' + esc(room.id) + '">Room ' + esc(room.number) +
      ' · ' + esc(room.room_type || '') + ' · ' + esc(room.status || '') + '</option>'
    ).join('');
    const methodOptions = [
      ['cash', 'Cash received'],
      ['mpesa_manual', 'M-Pesa (manually checked)'],
      ['card_manual', 'Card (manually checked)'],
      ['bank_transfer', 'Bank transfer (manually checked)'],
      ['other', 'Other manual payment']
    ].map(([value, label]) => '<option value="' + value + '">' + label + '</option>').join('');

    root.innerHTML =
      '<section class="panel"><p class="muted">PAYMENTS &amp; RECEIPTS</p><h2>Record a payment</h2>' +
      '<p class="notice">Select either an unpaid order or a room-only receipt. For partial order payments, enter the amount received now. The database checks the outstanding balance and prevents overpayment.</p>' +
      '<p data-payment-status role="status" aria-live="polite"></p>' +
      '<form id="manual-payment-form">' +
      '<div class="grid">' +
      '<div class="field"><label for="manual-payment-target">Payment is for</label><select id="manual-payment-target" name="target" required>' +
      '<option value="">Choose an unpaid order or room-only receipt</option>' +
      '<optgroup label="Unpaid orders">' + orderOptions + '</optgroup>' +
      '<optgroup label="Room-only receipt">' + roomOptions.map((unused) => unused).join('') + '</optgroup>' +
      '</select><p class="muted">Room-only receipts do not create a folio or reservation.</p></div>' +
      '<div class="field"><label for="manual-payment-method">Payment method</label><select id="manual-payment-method" name="method">' + methodOptions + '</select></div>' +
      '<div class="field"><label for="manual-payment-amount">Amount received (KES)</label><input id="manual-payment-amount" name="amount" type="number" min="0.01" max="1000000" step="0.01" required></div>' +
      '<div class="field"><label for="manual-payment-reference">Reference (optional)</label><input id="manual-payment-reference" name="reference" maxlength="120" placeholder="M-Pesa receipt / bank reference"></div>' +
      '<div class="field"><label for="manual-payment-notes">Notes (optional)</label><textarea id="manual-payment-notes" name="notes" rows="2" maxlength="500"></textarea></div>' +
      '</div><button class="primary" type="submit" ' + (orders.length || rooms.length ? '' : 'disabled') + '>Save payment and issue receipt</button>' +
      '</form><div id="manual-payment-receipt-result"></div></section>' +
      '<section class="panel"><h2>Recent manual receipts</h2><p class="muted">Latest 20 manual payment records for this property.</p>' +
      (receipts.length ? receipts.map(receipt =>
        '<div class="item"><div><strong>' + esc(receipt.receipt_number) + ' · ' + esc(money(receipt.amount)) + '</strong>' +
        '<div class="muted">' + esc(receipt.order_label || (receipt.room_number ? 'Room ' + receipt.room_number : 'Room receipt')) +
        ' · ' + esc(receipt.payment_method) + ' · ' + esc(new Date(receipt.created_at).toLocaleString('en-KE')) + '</div>' +
        '<div class="muted">Reference: ' + esc(receipt.reference_number || '—') + '</div></div></div>'
      ).join('') : '<p class="muted">No manual payment receipts have been recorded for this property yet.</p>') +
      '</section>';

    const target = root.querySelector('#manual-payment-target');
    const roomOnlyGroup = document.createElement('optgroup');
    roomOnlyGroup.label = 'Room-only receipt';
    roomOptions && rooms.forEach(room => {
      const option = document.createElement('option');
      option.value = 'room:' + room.id;
      option.textContent = 'Room ' + room.number + ' · ' + (room.room_type || '') + ' · ' + (room.status || '');
      roomOnlyGroup.appendChild(option);
    });
    target.querySelector('optgroup[label="Room-only receipt"]')?.replaceWith(roomOnlyGroup);

    const form = root.querySelector('#manual-payment-form');
    form?.addEventListener('submit', async event => {
      event.preventDefault();
      const formData = new FormData(form);
      const selected = String(formData.get('target') || '');
      if (!selected) {
        const status = root.querySelector('[data-payment-status]');
        status.textContent = 'Choose an unpaid order or room-only receipt.';
        return;
      }
      const isRoomOnly = selected.startsWith('room:');
      const orderId = isRoomOnly ? null : selected;
      const roomId = isRoomOnly ? selected.slice(5) : null;
      const amount = Number(formData.get('amount'));
      if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000) {
        root.querySelector('[data-payment-status]').textContent = 'Enter a valid amount greater than zero.';
        return;
      }
      const button = form.querySelector('button[type="submit"]');
      button.disabled = true;
      root.querySelector('[data-payment-status]').textContent = 'Saving manual payment and generating receipt…';
      const saved = await db.rpc('record_hotel_manual_payment', {
        p_hotel: hotel.id,
        p_order_id: orderId,
        p_room_id: roomId,
        p_amount: amount,
        p_payment_method: String(formData.get('method') || 'cash'),
        p_reference_number: String(formData.get('reference') || '').trim(),
        p_notes: String(formData.get('notes') || '').trim()
      });
      if (saved.error) {
        root.querySelector('[data-payment-status]').textContent = errorMessage(saved.error);
        button.disabled = false;
        return;
      }
      const receipt = {
        ...saved.data,
        order_label: isRoomOnly ? null : orderLabel(orders.find(order => order.id === orderId) || {}),
        room_number: isRoomOnly ? rooms.find(room => room.id === roomId)?.number : null,
        payment_method_label: formData.get('method') === 'mpesa_manual'
          ? 'M-Pesa (manually checked)'
          : formData.get('method') === 'card_manual'
            ? 'Card (manually checked)'
            : String(formData.get('method') || '').replaceAll('_', ' ')
      };
      const receiptHost = root.querySelector('#manual-payment-receipt-result');
      receiptHost.innerHTML = receiptMarkup(receipt, hotel);
      receiptHost.querySelector('#manual-payment-print')?.addEventListener('click', () => {
        if (!printReceipt(receipt, hotel)) {
          root.querySelector('[data-payment-status]').textContent = 'The receipt window was blocked. Allow pop-ups for this site and try Print receipt again.';
        }
      });
      root.querySelector('[data-payment-status]').textContent =
        (saved.data?.order_paid === true
          ? 'Payment recorded. The order balance is fully covered and its payment status is now Paid. '
          : 'Payment recorded. ') +
        'Receipt ' + (saved.data?.receipt_number || '') + ' issued.';
      await render(mountId, context);
      const refreshedReceiptHost = document.getElementById(mountId)?.querySelector('#manual-payment-receipt-result');
      if (refreshedReceiptHost) {
        refreshedReceiptHost.innerHTML = receiptMarkup(receipt, hotel);
        refreshedReceiptHost.querySelector('#manual-payment-print')?.addEventListener('click', () => {
          if (!printReceipt(receipt, hotel)) {
            const message = document.getElementById(mountId)?.querySelector('[data-payment-status]');
            if (message) message.textContent = 'The receipt window was blocked. Allow pop-ups for this site and try Print receipt again.';
          }
        });
      }
    });
  }

  window.iHotelPayments = { render };
})();