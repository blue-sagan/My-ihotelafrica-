/* Guest checkout and authenticated hotel M-Pesa configuration. Payment secrets
   are sent only to the authenticated payment-config function and never stored
   in browser storage or returned by its read endpoint. */
(() => {
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[ch]);

  function paymentUrl(path, hotelId, apiBase) {
    return apiBase + '/functions/v1/' + path + (hotelId ? '?hotel_id=' + encodeURIComponent(hotelId) : '');
  }

  async function settingsRequest(method, hotel, session, body, apiBase, publishableKey) {
    const response = await fetch(paymentUrl('payment-config', method === 'GET' ? hotel.id : '', apiBase), {
      method,
      credentials: 'omit',
      cache: 'no-store',
      headers: {
        apikey: publishableKey,
        Authorization: 'Bearer ' + session.access_token,
        ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(method === 'POST' ? { body: JSON.stringify(body) } : {}),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) {
      const error = new Error('Payment settings could not be ' + (method === 'GET' ? 'loaded.' : 'saved.'));
      error.code = response.status;
      throw error;
    }
    return data;
  }

  const accountField = (type, label, name, value = '', inputType = 'text', extra = '') => `
    <div class="field"><label for="pay-${type}-${name}">${label}</label>
      <input id="pay-${type}-${name}" data-pay-field="${name}" type="${inputType}" value="${esc(value)}" maxlength="${name === 'business_shortcode' || name === 'till_number' ? '12' : '250'}" ${extra}></div>`;

  function accountPanel(type, label, account, draft = {}) {
    const existing = account || {};
    const sandbox = existing.environment === 'sandbox';
    const values = { ...existing, ...draft };
    return `<fieldset class="ihotel-pay-account" data-pay-account="${type}">
      <legend>${label}</legend>
      ${accountField(type, 'Daraja business shortcode', 'business_shortcode', values.business_shortcode || '', 'text', 'inputmode="numeric" autocomplete="off"')}
      ${type === 'till' ? accountField(type, 'Customer-facing Buy Goods Till number', 'till_number', values.till_number || '', 'text', 'inputmode="numeric" autocomplete="off"') : ''}
      <p class="muted">${sandbox ? 'This account is currently sandbox-only. Re-enter live Daraja credentials before enabling real payments.' : existing.credentials_configured ? 'Credentials are saved securely. Leave the fields blank to keep them.' : 'Enter the Daraja credentials for this merchant account.'}</p>
      ${accountField(type, 'Daraja consumer key', 'consumer_key', values.consumer_key || '', 'password', 'autocomplete="off" spellcheck="false"')}
      ${accountField(type, 'Daraja consumer secret', 'consumer_secret', values.consumer_secret || '', 'password', 'autocomplete="off" spellcheck="false"')}
      ${accountField(type, 'Daraja passkey', 'passkey', values.passkey || '', 'password', 'autocomplete="off" spellcheck="false"')}
      <p class="muted">Live payments send a real M-Pesa request to a guest’s phone. Verify that this is your hotel’s merchant account before enabling it.</p>
    </fieldset>`;
  }

  function readAccounts(form, saved, selectedType) {
    const paymentsEnabled = form.elements.payments_enabled.checked;
    const accountTypes = [selectedType, ...saved.map((account) => account.account_type).filter((type) => type !== selectedType)];
    return [...new Set(accountTypes)].flatMap((type) => {
      const group = form.querySelector(`[data-pay-account="${type}"]`);
      const previous = saved.find((account) => account.account_type === type);
      const value = (name) => type === selectedType ? group?.querySelector(`[data-pay-field="${name}"]`)?.value.trim() || '' : '';
      const businessShortcode = value('business_shortcode');
      const tillNumber = type === 'till' ? (type === selectedType ? value('till_number') : previous?.till_number || '') : '';
      const credentials = {
        consumer_key: value('consumer_key'),
        consumer_secret: value('consumer_secret'),
        passkey: value('passkey'),
      };
      const provided = Object.values(credentials).some(Boolean);
      if (!previous && !businessShortcode && !tillNumber && !provided && !(type === selectedType && paymentsEnabled)) return [];
      return [{
        account_type: type,
        business_shortcode: type === selectedType ? businessShortcode : previous?.business_shortcode || '',
        till_number: tillNumber,
        environment: previous?.environment === 'sandbox' && !(type === selectedType && paymentsEnabled) ? 'sandbox' : 'production',
        enabled: type === selectedType && paymentsEnabled,
        credentials,
      }];
    });
  }

  async function mountSettings(mount, db, hotel, session, apiBase, publishableKey) {
    if (!mount) return;
    mount.innerHTML = '<p class="muted">Loading secure payment settings…</p>';
    if (!hotel?.id || !session?.access_token) {
      mount.innerHTML = '<p class="notice">Sign in again to manage payment settings.</p>';
      return;
    }
    try {
      const config = await settingsRequest('GET', hotel, session, undefined, apiBase, publishableKey);
      const saved = Array.isArray(config.mpesa_accounts) ? config.mpesa_accounts : [];
      const hasLiveAccount = saved.some((account) => account.environment !== 'sandbox' && (account.enabled === true || account.enabled === 1 || account.enabled === 'true'));
      const enabled = config.settings?.enabled === true && config.settings?.mpesa_enabled === true && hasLiveAccount;
      const configuredType = config.settings?.mpesa_account_type;
      const selectedType = ['paybill', 'till'].includes(configuredType)
        ? configuredType
        : saved.find((account) => account.enabled === true || account.enabled === 1 || account.enabled === 'true')?.account_type || saved[0]?.account_type || 'paybill';
      mount.innerHTML = `<p class="muted">Configure your hotel’s own Daraja M-Pesa merchant account. Credentials are encrypted and kept on the server. They are never shown again after saving. iHotel does not collect or hold guest funds.</p>
        <form id="ihotel-payment-config" novalidate>
          <label class="ihotel-pay-toggle"><input type="checkbox" name="payments_enabled" ${enabled ? 'checked' : ''}> Enable guest M-Pesa payments</label>
          <div class="field"><label for="ihotel-pay-account-type">Which M-Pesa account do you use?</label><select id="ihotel-pay-account-type" name="account_type"><option value="paybill" ${selectedType === 'paybill' ? 'selected' : ''}>Paybill</option><option value="till" ${selectedType === 'till' ? 'selected' : ''}>Buy Goods Till</option></select></div>
          <div id="ihotel-pay-account-fields">${accountPanel(selectedType, selectedType === 'till' ? 'Buy Goods Till' : 'Paybill', saved.find((account) => account.account_type === selectedType))}</div>
          <label class="ihotel-pay-confirm"><input type="checkbox" name="live_confirm"> I verified these are my hotel’s live M-Pesa credentials and authorize real guest payments.</label>
          <p class="muted">This screen supports live M-Pesa checkout. Card payments need separate provider onboarding and are not enabled here.</p>
          <div class="actions"><button class="primary" type="submit">Save M-Pesa settings</button></div>
          <p id="ihotel-payment-config-status" class="muted" role="status" aria-live="polite"></p>
        </form>`;
      const form = mount.querySelector('#ihotel-payment-config');
      const status = mount.querySelector('#ihotel-payment-config-status');
      const accountType = form.elements.account_type;
      const accountFields = mount.querySelector('#ihotel-pay-account-fields');
      let activeType = accountType.value;
      const drafts = new Map();
      accountType.addEventListener('change', () => {
        const current = form.querySelector(`[data-pay-account="${activeType}"]`);
        if (current) drafts.set(activeType, Object.fromEntries([...current.querySelectorAll('[data-pay-field]')].map((input) => [input.dataset.payField, input.value])));
        activeType = accountType.value;
        const account = saved.find((item) => item.account_type === activeType);
        accountFields.innerHTML = accountPanel(activeType, activeType === 'till' ? 'Buy Goods Till' : 'Paybill', account, drafts.get(activeType));
      });
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const active = form.elements.payments_enabled.checked;
        const accounts = readAccounts(form, saved, accountType.value);
        if (active && !accounts.some((account) => account.account_type === accountType.value && account.enabled)) {
          status.textContent = 'Choose and configure your hotel’s M-Pesa account first.';
          return;
        }
        if (active && !form.elements.live_confirm.checked) {
          status.textContent = 'Confirm that you verified your own merchant details before enabling live payments.';
          return;
        }
        if (active && !window.confirm('Enable real M-Pesa payments to this hotel’s merchant account?')) return;
        const button = form.querySelector('button[type="submit"]');
        button.disabled = true;
        status.textContent = 'Saving securely…';
        try {
          await settingsRequest('POST', hotel, session, {
            hotel_id: hotel.id,
            connection_mode: 'daraja',
            enabled: active,
            mpesa_accounts: accounts,
          }, apiBase, publishableKey);
          await mountSettings(mount, db, hotel, session, apiBase, publishableKey);
          const updated = mount.querySelector('#ihotel-payment-config-status');
          if (updated) updated.textContent = 'Settings saved. Merchant credentials are not displayed.';
        } catch {
          status.textContent = 'Settings could not be saved. Check the merchant details and try again.';
          button.disabled = false;
        }
      });
    } catch {
      mount.innerHTML = '<p class="notice">Secure payment settings are unavailable. Refresh the page or contact support.</p>';
    }
  }

  function createGuestToken() {
    if (!crypto?.getRandomValues || !crypto?.subtle) throw new Error('Secure checkout is unavailable in this browser.');
    return Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, '0')).join('');
  }

  async function hashGuestToken(token) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  }

  function mountGuestCheckout(mount, db, order, options) {
    if (!mount) return;
    const accounts = Array.isArray(options) ? options.filter((item) => ['paybill', 'till'].includes(item?.account_type)) : [];
    const token = typeof order?.guest_token === 'string' && /^[a-f0-9]{64}$/.test(order.guest_token) ? order.guest_token : '';
    if (!accounts.length) {
      mount.innerHTML = '<p class="muted">M-Pesa checkout is not enabled for this hotel. Please ask staff how to pay.</p>';
      return;
    }
    if (!token) {
      mount.innerHTML = '<p class="muted">For your security, payment access lasts for this browser session. If this page was refreshed, ask staff to confirm payment.</p>';
      return;
    }
    let intentId = '', busy = false;
    mount.innerHTML = `<section class="ihotel-pay-panel" aria-labelledby="ihotel-pay-title">
      <h3 id="ihotel-pay-title">iHotel Pay · M-Pesa</h3>
      <p>Pay the order total of <strong>KSh ${esc(Number(order.total).toFixed(2))}</strong>. The amount is verified by iHotel from the saved order.</p>
      <form id="ihotel-pay-form">
        ${accounts.length > 1 ? `<div class="field"><label for="ihotel-pay-account">Pay to</label><select id="ihotel-pay-account" name="account_type">${accounts.map((item) => `<option value="${esc(item.account_type)}">${esc(item.label || (item.account_type === 'till' ? 'Buy Goods Till' : 'Paybill'))}</option>`).join('')}</select></div>` : `<input type="hidden" id="ihotel-pay-account" value="${esc(accounts[0].account_type)}"><p class="muted">Paying to this hotel’s ${esc(accounts[0].label || (accounts[0].account_type === 'till' ? 'Buy Goods Till' : 'Paybill'))}.</p>`}
        <div class="field"><label for="ihotel-pay-phone">M-Pesa phone number</label><input id="ihotel-pay-phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="16" placeholder="07XX XXX XXX" required></div>
        <button type="submit" class="primary" id="ihotel-pay-start">Send M-Pesa request</button>
      </form>
      <p class="muted">Approve the amount shown on your phone. iHotel marks this order paid only after the payment provider confirms it.</p>
      <p id="ihotel-pay-status" role="status" aria-live="polite"></p>
      <button type="button" id="ihotel-pay-check" hidden>Check payment status</button>
    </section>`;
    const form = mount.querySelector('#ihotel-pay-form');
    const start = mount.querySelector('#ihotel-pay-start');
    const status = mount.querySelector('#ihotel-pay-status');
    const check = mount.querySelector('#ihotel-pay-check');
    const setBusy = (value) => { busy = value; start.disabled = value; };
    const inspectStatus = async () => {
      if (!intentId || busy) return;
      setBusy(true);
      status.textContent = 'Checking with iHotel…';
      try {
        const result = await db.functions.invoke('payment-status', { body: { intent_id: intentId, guest_token: token } });
        const current = result.data?.status;
        if (result.error || !['pending', 'succeeded', 'failed', 'cancelled', 'refunded'].includes(current)) {
          status.textContent = 'Payment status is still being confirmed. Check again shortly or ask staff.';
        } else if (current === 'succeeded') {
          status.textContent = 'Payment confirmed. Please show this order bill to hotel staff.';
          check.hidden = true;
          form.hidden = true;
        } else if (current === 'pending') {
          status.textContent = 'Still waiting for M-Pesa confirmation. Approve the request on your phone, then check again.';
          check.hidden = false;
        } else {
          status.textContent = 'Payment was not confirmed. Ask staff to check the order before trying again.';
          check.hidden = true;
          form.hidden = true;
        }
      } catch {
        status.textContent = 'Payment status is still being confirmed. Check again shortly or ask staff.';
      } finally {
        setBusy(false);
      }
    };
    check.addEventListener('click', inspectStatus);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (busy) return;
      const phone = form.elements.phone.value.replace(/[\s()-]/g, '');
      if (!/^(?:0[17]\d{8}|254[17]\d{8})$/.test(phone)) {
        status.textContent = 'Enter a valid Kenyan M-Pesa number.';
        form.elements.phone.focus();
        return;
      }
      if (!window.confirm('Send an M-Pesa payment request for KSh ' + Number(order.total).toFixed(2) + ' to ' + phone + '?')) return;
      setBusy(true);
      status.textContent = 'Contacting the secure payment service…';
      try {
        const result = await db.functions.invoke('payment-start', { body: {
          order_id: order.order_id,
          guest_token: token,
          phone,
          payment_method: 'mpesa',
          mpesa_account_type: mount.querySelector('#ihotel-pay-account').value,
        } });
        if (result.error || !result.data?.intent_id || result.data.status !== 'pending') {
          status.textContent = 'M-Pesa checkout could not start. Ask hotel staff to verify this order and its payment setup.';
          return;
        }
        intentId = result.data.intent_id;
        if (result.data.checkout_url) {
          const checkout = new URL(result.data.checkout_url);
          if (checkout.protocol !== 'https:' || !['pay.pesapal.com', 'cybqa.pesapal.com'].includes(checkout.hostname)) {
            status.textContent = 'Secure card checkout could not be opened. Ask hotel staff for help.';
            return;
          }
          location.assign(checkout.href);
          return;
        }
        status.textContent = result.data.message || 'M-Pesa request sent. Approve it on your phone, then check payment status.';
        check.hidden = false;
        setBusy(false);
        window.setTimeout(inspectStatus, 3000);
      } catch {
        status.textContent = 'M-Pesa checkout could not start. Ask hotel staff to verify this order and its payment setup.';
      } finally {
        setBusy(false);
      }
    });
  }

  window.IHotelPay = { mountSettings, mountGuestCheckout, createGuestToken, hashGuestToken };
})();
