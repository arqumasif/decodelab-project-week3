/* =====================================================================
   SOLARC Database — Project 3: Database Integration
   -----------------------------------------------------------------
   Uses Node.js's BUILT-IN `node:sqlite` module (stable in Node 22.5+).
   Zero npm packages — no better-sqlite3, no ORM. The database lives
   in a real file (solarc.db) next to this script, so data survives
   server restarts — the whole point of this milestone.

   Schema (One-to-Many relationship, per the "Relational Geometry"
   brief): one Customer can place many Orders.
   ===================================================================== */

const { DatabaseSync } = require('node:sqlite');
const path = require('path');

const DB_PATH = path.join(__dirname, 'solarc.db');
const db = new DatabaseSync(DB_PATH);

/* Foreign keys are OFF by default in SQLite — must be turned on explicitly,
   otherwise referential integrity (Pillar 4: The Shield) is not enforced. */
db.exec('PRAGMA foreign_keys = ON;');

/* ---------------------------------------------------------------------
   SCHEMA — The Blueprint
   - PRIMARY KEY  → uniquely identifies every row
   - UNIQUE       → no two customers can share an email
   - NOT NULL     → critical fields can never be left empty
   - CHECK        → enforces valid values at the database level itself,
                    so the database never trusts application code blindly
   - FOREIGN KEY  → binds every order to a real, existing customer
--------------------------------------------------------------------- */
db.exec(`
  CREATE TABLE IF NOT EXISTS customers (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT NOT NULL,
    email      TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS orders (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id  INTEGER NOT NULL,
    product_name TEXT NOT NULL,
    quantity     INTEGER NOT NULL CHECK (quantity > 0),
    total_price  REAL NOT NULL CHECK (total_price >= 0),
    status       TEXT NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending','shipped','delivered','cancelled')),
    created_at   TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (customer_id) REFERENCES customers(id)
  );
`);

/* ---------------------------------------------------------------------
   SEED DATA — only runs once, when the customers table is empty,
   so restarting the server never duplicates data.
--------------------------------------------------------------------- */
function seedIfEmpty() {
  const { count } = db.prepare('SELECT COUNT(*) AS count FROM customers').get();
  if (count > 0) return;

  const insertCustomer = db.prepare('INSERT INTO customers (name, email) VALUES (?, ?)');
  const insertOrder = db.prepare(
    'INSERT INTO orders (customer_id, product_name, quantity, total_price, status) VALUES (?, ?, ?, ?, ?)'
  );

  const alice = insertCustomer.run('Alice Fernandes', 'alice@email.com');
  const bilal = insertCustomer.run('Bilal Ahmed', 'bilal@email.com');

  insertOrder.run(Number(alice.lastInsertRowid), 'Aero Runner', 1, 129, 'delivered');
  insertOrder.run(Number(alice.lastInsertRowid), 'Urban Slate', 2, 178, 'shipped');
  insertOrder.run(Number(bilal.lastInsertRowid), 'Oxford Classic', 1, 150, 'pending');
}
seedIfEmpty();

/* =======================================================================
   REPOSITORY FUNCTIONS
   Every query below uses `?` PARAMETERIZED PLACEHOLDERS — never raw
   string concatenation — so user input can never be interpreted as SQL.
   This is the exact fix for the SQL Injection threat covered in Pillar 4.
   ======================================================================= */

const Customers = {
  all() {
    return db.prepare('SELECT * FROM customers ORDER BY id').all();
  },

  find(id) {
    return db.prepare('SELECT * FROM customers WHERE id = ?').get(id) || null;
  },

  /** Returns a customer with their orders nested — a manual "join". */
  findWithOrders(id) {
    const customer = this.find(id);
    if (!customer) return null;
    const orders = db.prepare('SELECT * FROM orders WHERE customer_id = ? ORDER BY id').all(id);
    return { ...customer, orders };
  },

  create({ name, email }) {
    const result = db.prepare('INSERT INTO customers (name, email) VALUES (?, ?)').run(name, email);
    return this.find(Number(result.lastInsertRowid));
  },

  update(id, fields) {
    const existing = this.find(id);
    if (!existing) return null;
    const name = fields.name !== undefined ? fields.name : existing.name;
    const email = fields.email !== undefined ? fields.email : existing.email;
    db.prepare('UPDATE customers SET name = ?, email = ? WHERE id = ?').run(name, email, id);
    return this.find(id);
  },

  /** Returns true if deleted, false if not found. Throws if orders still reference it. */
  delete(id) {
    const existing = this.find(id);
    if (!existing) return false;
    const { count } = db.prepare('SELECT COUNT(*) AS count FROM orders WHERE customer_id = ?').get(id);
    if (count > 0) {
      const err = new Error(`Cannot delete customer ${id}: ${count} order(s) still reference them.`);
      err.code = 'HAS_DEPENDENTS';
      throw err;
    }
    db.prepare('DELETE FROM customers WHERE id = ?').run(id);
    return true;
  },

  emailExists(email, excludeId = null) {
    const row = excludeId
      ? db.prepare('SELECT id FROM customers WHERE email = ? AND id != ?').get(email, excludeId)
      : db.prepare('SELECT id FROM customers WHERE email = ?').get(email);
    return Boolean(row);
  }
};

const Orders = {
  all() {
    return db.prepare(`
      SELECT orders.*, customers.name AS customer_name
      FROM orders
      JOIN customers ON customers.id = orders.customer_id
      ORDER BY orders.id
    `).all();
  },

  find(id) {
    return db.prepare(`
      SELECT orders.*, customers.name AS customer_name
      FROM orders
      JOIN customers ON customers.id = orders.customer_id
      WHERE orders.id = ?
    `).get(id) || null;
  },

  create({ customer_id, product_name, quantity, total_price, status }) {
    const result = db.prepare(`
      INSERT INTO orders (customer_id, product_name, quantity, total_price, status)
      VALUES (?, ?, ?, ?, ?)
    `).run(customer_id, product_name, quantity, total_price, status || 'pending');
    return this.find(Number(result.lastInsertRowid));
  },

  update(id, fields) {
    const existing = this.find(id);
    if (!existing) return null;
    const product_name = fields.product_name !== undefined ? fields.product_name : existing.product_name;
    const quantity = fields.quantity !== undefined ? fields.quantity : existing.quantity;
    const total_price = fields.total_price !== undefined ? fields.total_price : existing.total_price;
    const status = fields.status !== undefined ? fields.status : existing.status;
    db.prepare(`
      UPDATE orders SET product_name = ?, quantity = ?, total_price = ?, status = ?
      WHERE id = ?
    `).run(product_name, quantity, total_price, status, id);
    return this.find(id);
  },

  delete(id) {
    const existing = this.find(id);
    if (!existing) return false;
    db.prepare('DELETE FROM orders WHERE id = ?').run(id);
    return true;
  }
};

module.exports = { db, Customers, Orders };
