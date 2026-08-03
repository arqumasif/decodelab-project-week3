/* =====================================================================
   SOLARC API — Project 3: Database Integration
   -----------------------------------------------------------------
   Same "core modules only" philosophy as Project 2 — no Express.
   The only new dependency is db.js, which itself only uses Node's
   built-in node:sqlite module. No npm install required anywhere.

   Run with:  node server.js
   Then open: http://localhost:3000
   ===================================================================== */

const http = require('http');
const fs = require('fs');
const path = require('path');
const url = require('url');
const { Customers, Orders } = require('./db');

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');

const ORDER_STATUSES = ['pending', 'shipped', 'delivered', 'cancelled'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/* ---------------------------------------------------------------------
   HELPERS
--------------------------------------------------------------------- */

function sendJSON(res, statusCode, payload) {
  const body = JSON.stringify(payload, null, 2);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*'
  });
  res.end(body);
}

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1e6) {
        req.destroy();
        reject(new Error('Payload too large.'));
      }
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (err) {
        reject(new Error('Request body must be valid JSON.'));
      }
    });
    req.on('error', reject);
  });
}

/** Maps a thrown database error to a sensible HTTP status + message. */
function describeDbError(err) {
  const msg = err.message || '';
  if (msg.includes('UNIQUE constraint failed')) {
    return { status: 409, message: 'That email is already registered to another customer.' };
  }
  if (msg.includes('CHECK constraint failed')) {
    return { status: 400, message: 'One or more fields violate a database rule (e.g. quantity must be positive, status must be valid).' };
  }
  if (msg.includes('FOREIGN KEY constraint failed')) {
    return { status: 400, message: 'customer_id does not reference an existing customer.' };
  }
  if (err.code === 'HAS_DEPENDENTS') {
    return { status: 409, message: err.message };
  }
  return { status: 500, message: 'Internal server error.' };
}

/* ---------------------------------------------------------------------
   VALIDATION — The Gatekeeper (never trust the client)
--------------------------------------------------------------------- */

function validateCustomer(data, { partial = false } = {}) {
  const errors = [];
  if (!partial || data.name !== undefined) {
    if (typeof data.name !== 'string' || data.name.trim().length < 2) {
      errors.push('"name" is required and must be at least 2 characters.');
    }
  }
  if (!partial || data.email !== undefined) {
    if (typeof data.email !== 'string' || !EMAIL_RE.test(data.email)) {
      errors.push('"email" is required and must be a valid email address.');
    }
  }
  return errors;
}

function validateOrder(data, { partial = false } = {}) {
  const errors = [];
  if (!partial) {
    if (!Number.isInteger(data.customer_id)) {
      errors.push('"customer_id" is required and must be an integer.');
    }
  }
  if (!partial || data.product_name !== undefined) {
    if (typeof data.product_name !== 'string' || data.product_name.trim().length < 2) {
      errors.push('"product_name" is required and must be at least 2 characters.');
    }
  }
  if (!partial || data.quantity !== undefined) {
    if (!Number.isInteger(data.quantity) || data.quantity <= 0) {
      errors.push('"quantity" is required and must be a positive integer.');
    }
  }
  if (!partial || data.total_price !== undefined) {
    if (typeof data.total_price !== 'number' || Number.isNaN(data.total_price) || data.total_price < 0) {
      errors.push('"total_price" is required and must be a non-negative number.');
    }
  }
  if (data.status !== undefined && !ORDER_STATUSES.includes(data.status)) {
    errors.push(`"status" must be one of: ${ORDER_STATUSES.join(', ')}.`);
  }
  return errors;
}

/* ---------------------------------------------------------------------
   STATIC FILE SERVER
--------------------------------------------------------------------- */
const MIME_TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };

function serveStatic(req, res, pathname) {
  const safePath = pathname === '/' ? '/index.html' : pathname;
  const filePath = path.normalize(path.join(PUBLIC_DIR, safePath));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    return sendJSON(res, 403, { success: false, message: 'Forbidden.' });
  }
  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      return res.end('404 — Not Found');
    }
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    res.end(content);
  });
}

/* ---------------------------------------------------------------------
   CUSTOMERS ROUTES  →  /api/customers[/:id]
--------------------------------------------------------------------- */
async function handleCustomers(req, res, segments) {
  const method = req.method;

  if (segments.length === 2) {
    if (method === 'GET') {
      return sendJSON(res, 200, { success: true, data: Customers.all() });
    }
    if (method === 'POST') {
      const body = await readRequestBody(req);
      const errors = validateCustomer(body);
      if (errors.length) return sendJSON(res, 400, { success: false, message: 'Validation failed.', errors });
      if (Customers.emailExists(body.email)) {
        return sendJSON(res, 409, { success: false, message: 'That email is already registered to another customer.' });
      }
      try {
        const created = Customers.create({ name: body.name.trim(), email: body.email.trim() });
        return sendJSON(res, 201, { success: true, message: 'Customer created.', data: created });
      } catch (err) {
        const { status, message } = describeDbError(err);
        return sendJSON(res, status, { success: false, message });
      }
    }
    return sendJSON(res, 405, { success: false, message: `Method ${method} not allowed on /api/customers.` });
  }

  if (segments.length === 3) {
    const id = Number(segments[2]);
    if (!Number.isInteger(id)) return sendJSON(res, 400, { success: false, message: 'Customer id must be an integer.' });

    if (method === 'GET') {
      const customer = Customers.findWithOrders(id);
      if (!customer) return sendJSON(res, 404, { success: false, message: `Customer ${id} not found.` });
      return sendJSON(res, 200, { success: true, data: customer });
    }

    if (method === 'PUT') {
      if (!Customers.find(id)) return sendJSON(res, 404, { success: false, message: `Customer ${id} not found.` });
      const body = await readRequestBody(req);
      const errors = validateCustomer(body, { partial: true });
      if (errors.length) return sendJSON(res, 400, { success: false, message: 'Validation failed.', errors });
      if (body.email && Customers.emailExists(body.email, id)) {
        return sendJSON(res, 409, { success: false, message: 'That email is already registered to another customer.' });
      }
      try {
        const updated = Customers.update(id, body);
        return sendJSON(res, 200, { success: true, message: 'Customer updated.', data: updated });
      } catch (err) {
        const { status, message } = describeDbError(err);
        return sendJSON(res, status, { success: false, message });
      }
    }

    if (method === 'DELETE') {
      try {
        const deleted = Customers.delete(id);
        if (!deleted) return sendJSON(res, 404, { success: false, message: `Customer ${id} not found.` });
        return sendJSON(res, 200, { success: true, message: 'Customer deleted.' });
      } catch (err) {
        const { status, message } = describeDbError(err);
        return sendJSON(res, status, { success: false, message });
      }
    }

    return sendJSON(res, 405, { success: false, message: `Method ${method} not allowed on /api/customers/:id.` });
  }

  return sendJSON(res, 404, { success: false, message: 'Route not found.' });
}

/* ---------------------------------------------------------------------
   ORDERS ROUTES  →  /api/orders[/:id]
--------------------------------------------------------------------- */
async function handleOrders(req, res, segments) {
  const method = req.method;

  if (segments.length === 2) {
    if (method === 'GET') {
      return sendJSON(res, 200, { success: true, data: Orders.all() });
    }
    if (method === 'POST') {
      const body = await readRequestBody(req);
      const errors = validateOrder(body);
      if (errors.length) return sendJSON(res, 400, { success: false, message: 'Validation failed.', errors });
      if (!Customers.find(body.customer_id)) {
        return sendJSON(res, 400, { success: false, message: `customer_id ${body.customer_id} does not exist.` });
      }
      try {
        const created = Orders.create(body);
        return sendJSON(res, 201, { success: true, message: 'Order created.', data: created });
      } catch (err) {
        const { status, message } = describeDbError(err);
        return sendJSON(res, status, { success: false, message });
      }
    }
    return sendJSON(res, 405, { success: false, message: `Method ${method} not allowed on /api/orders.` });
  }

  if (segments.length === 3) {
    const id = Number(segments[2]);
    if (!Number.isInteger(id)) return sendJSON(res, 400, { success: false, message: 'Order id must be an integer.' });

    if (method === 'GET') {
      const order = Orders.find(id);
      if (!order) return sendJSON(res, 404, { success: false, message: `Order ${id} not found.` });
      return sendJSON(res, 200, { success: true, data: order });
    }

    if (method === 'PUT') {
      if (!Orders.find(id)) return sendJSON(res, 404, { success: false, message: `Order ${id} not found.` });
      const body = await readRequestBody(req);
      const errors = validateOrder(body, { partial: true });
      if (errors.length) return sendJSON(res, 400, { success: false, message: 'Validation failed.', errors });
      try {
        const updated = Orders.update(id, body);
        return sendJSON(res, 200, { success: true, message: 'Order updated.', data: updated });
      } catch (err) {
        const { status, message } = describeDbError(err);
        return sendJSON(res, status, { success: false, message });
      }
    }

    if (method === 'DELETE') {
      const deleted = Orders.delete(id);
      if (!deleted) return sendJSON(res, 404, { success: false, message: `Order ${id} not found.` });
      return sendJSON(res, 200, { success: true, message: 'Order deleted.' });
    }

    return sendJSON(res, 405, { success: false, message: `Method ${method} not allowed on /api/orders/:id.` });
  }

  return sendJSON(res, 404, { success: false, message: 'Route not found.' });
}

/* ---------------------------------------------------------------------
   SERVER
--------------------------------------------------------------------- */
const server = http.createServer(async (req, res) => {
  const parsedUrl = url.parse(req.url, true);
  const segments = parsedUrl.pathname.split('/').filter(Boolean);

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type'
    });
    return res.end();
  }

  try {
    if (segments[0] === 'api' && segments[1] === 'customers') {
      return await handleCustomers(req, res, segments);
    }
    if (segments[0] === 'api' && segments[1] === 'orders') {
      return await handleOrders(req, res, segments);
    }
    if (segments[0] === 'api') {
      return sendJSON(res, 404, { success: false, message: `Route ${parsedUrl.pathname} not found.` });
    }
  } catch (err) {
    return sendJSON(res, 400, { success: false, message: err.message || 'Bad request.' });
  }

  serveStatic(req, res, parsedUrl.pathname);
});

server.listen(PORT, () => {
  console.log(`\nSOLARC database-backed API is running → http://localhost:${PORT}`);
  console.log(`Try it:  GET  http://localhost:${PORT}/api/customers`);
  console.log(`Data persists in: ${path.join(__dirname, 'solarc.db')}\n`);
});
