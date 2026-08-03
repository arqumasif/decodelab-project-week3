/* ===================================================================
   SOLARC Database Console — script.js
   Talks to the backend using fetch(). No frameworks, no libraries.
   ================================================================= */

(function () {
  'use strict';

  const CUSTOMERS_URL = '/api/customers';
  const ORDERS_URL = '/api/orders';

  const customerList  = document.getElementById('customerList');
  const orderList      = document.getElementById('orderList');
  const orderCustomerSelect = document.getElementById('orderCustomer');
  const createCustomerForm  = document.getElementById('createCustomerForm');
  const createOrderForm     = document.getElementById('createOrderForm');
  const refreshCustomersBtn = document.getElementById('refreshCustomersBtn');
  const refreshOrdersBtn    = document.getElementById('refreshOrdersBtn');

  const statusBadge    = document.getElementById('statusBadge');
  const responseRoute  = document.getElementById('responseRoute');
  const responseBody   = document.getElementById('responseBody');
  const serverDot      = document.getElementById('serverDot');
  const serverStatusText = document.getElementById('serverStatusText');

  /* ---------------- Response Viewer ---------------- */
  function showResponse(method, path, status, data) {
    responseRoute.textContent = `${method} ${path}`;
    let group = 's-2xx';
    if (status >= 400 && status < 500) group = 's-4xx';
    if (status >= 500) group = 's-5xx';
    statusBadge.textContent = status || 'ERR';
    statusBadge.className = `status-badge ${group}`;
    responseBody.textContent = JSON.stringify(data, null, 2);
  }

  function setServerStatus(online) {
    serverDot.classList.remove('is-online', 'is-offline');
    serverDot.classList.add(online ? 'is-online' : 'is-offline');
    serverStatusText.textContent = online ? 'Database online' : 'Database unreachable';
  }

  /* ---------------- Fetch Wrapper ---------------- */
  async function apiRequest(method, path, body) {
    const options = { method, headers: { 'Content-Type': 'application/json' } };
    if (body !== undefined) options.body = JSON.stringify(body);

    try {
      const res = await fetch(path, options);
      const data = await res.json().catch(() => ({}));
      showResponse(method, path, res.status, data);
      setServerStatus(true);
      return { ok: res.ok, status: res.status, data };
    } catch (err) {
      setServerStatus(false);
      showResponse(method, path, 0, { success: false, message: 'Could not reach the server. Is server.js running?' });
      return { ok: false, status: 0, data: null };
    }
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str == null ? '' : String(str);
    return div.innerHTML;
  }

  /* ---------------- Customers ---------------- */
  async function loadCustomers() {
    customerList.innerHTML = '<li class="loading-row">Loading customers…</li>';
    const { ok, data } = await apiRequest('GET', CUSTOMERS_URL);

    if (!ok || !data || !data.data) {
      customerList.innerHTML = '<li class="empty-row">Couldn\'t load customers. Is the server running?</li>';
      return;
    }

    const customers = data.data;

    if (customers.length === 0) {
      customerList.innerHTML = '<li class="empty-row">No customers yet — add one below.</li>';
    } else {
      customerList.innerHTML = customers.map((c) => `
        <li class="record-row" data-id="${c.id}">
          <div class="record-info">
            <strong>${escapeHtml(c.name)}</strong>
            <span>${escapeHtml(c.email)} &middot; #${c.id}</span>
          </div>
          <div class="record-actions">
            <button class="delete-btn" data-type="customer" data-id="${c.id}">DELETE</button>
          </div>
        </li>
      `).join('');
    }

    /* Keep the order form's customer dropdown in sync */
    orderCustomerSelect.innerHTML = '<option value="" disabled selected>Choose a customer</option>' +
      customers.map((c) => `<option value="${c.id}">${escapeHtml(c.name)} (#${c.id})</option>`).join('');
  }

  createCustomerForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('custName').value.trim();
    const email = document.getElementById('custEmail').value.trim();

    const { ok } = await apiRequest('POST', CUSTOMERS_URL, { name, email });
    if (ok) {
      createCustomerForm.reset();
      loadCustomers();
    }
  });

  customerList.addEventListener('click', async (e) => {
    const btn = e.target.closest('.delete-btn[data-type="customer"]');
    if (!btn) return;
    const { ok } = await apiRequest('DELETE', `${CUSTOMERS_URL}/${btn.dataset.id}`);
    if (ok) loadCustomers();
    // 409s (customer still has orders) intentionally left visible in the response viewer
  });

  refreshCustomersBtn.addEventListener('click', loadCustomers);

  /* ---------------- Orders ---------------- */
  async function loadOrders() {
    orderList.innerHTML = '<li class="loading-row">Loading orders…</li>';
    const { ok, data } = await apiRequest('GET', ORDERS_URL);

    if (!ok || !data || !data.data) {
      orderList.innerHTML = '<li class="empty-row">Couldn\'t load orders. Is the server running?</li>';
      return;
    }

    if (data.data.length === 0) {
      orderList.innerHTML = '<li class="empty-row">No orders yet — add one below.</li>';
      return;
    }

    orderList.innerHTML = data.data.map((o) => `
      <li class="record-row" data-id="${o.id}">
        <div class="record-info">
          <strong>${escapeHtml(o.product_name)}</strong>
          <span>${escapeHtml(o.customer_name)} &middot; qty ${o.quantity} &middot; $${o.total_price}</span>
        </div>
        <div class="record-actions">
          <span class="record-badge ${escapeHtml(o.status)}">${escapeHtml(o.status)}</span>
          <button class="delete-btn" data-type="order" data-id="${o.id}">DELETE</button>
        </div>
      </li>
    `).join('');
  }

  createOrderForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const customer_id = Number(orderCustomerSelect.value);
    const product_name = document.getElementById('orderProduct').value.trim();
    const quantity = Number(document.getElementById('orderQty').value);
    const total_price = Number(document.getElementById('orderPrice').value);

    const { ok } = await apiRequest('POST', ORDERS_URL, { customer_id, product_name, quantity, total_price });
    if (ok) {
      createOrderForm.reset();
      document.getElementById('orderQty').value = 1;
      loadOrders();
    }
  });

  orderList.addEventListener('click', async (e) => {
    const btn = e.target.closest('.delete-btn[data-type="order"]');
    if (!btn) return;
    const { ok } = await apiRequest('DELETE', `${ORDERS_URL}/${btn.dataset.id}`);
    if (ok) loadOrders();
  });

  refreshOrdersBtn.addEventListener('click', loadOrders);

  /* ---------------- Init ---------------- */
  loadCustomers();
  loadOrders();

})();
