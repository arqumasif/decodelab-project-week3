# SOLARC Database — Customers & Orders API

**Project 3: Database Integration** for the DecodeLabs Full Stack Development Internship (Batch 2026).

> Project 2 kept data in memory — it vanished the moment the server restarted. This is the persistence phase: a real SQLite database with an enforced schema, where Customers and Orders live in a genuine one-to-many relationship.

---

## 📌 Project Overview

This project connects the SOLARC backend to a real, file-based SQL database. It focuses on schema design, relationships, keys, constraints, and full CRUD (Create, Read, Update, Delete) operations — the "persistence phase" of this internship track.

| Requirement | Status |
|---|---|
| Design a simple database schema | ✅ Two related tables — `customers` and `orders` |
| Perform basic CRUD operations | ✅ Full Create/Read/Update/Delete on both resources |
| Ensure proper data handling | ✅ Validation in code **and** constraints enforced by the database itself |

---

## 🗂️ File Structure

```
solarc-database/
├── server.js          # HTTP server & routing — Node.js core modules only, no Express
├── db.js               # Schema, seed data, and all SQL queries (the "repository" layer)
├── package.json         # Project metadata (zero external dependencies)
├── .gitignore            # Excludes the generated solarc.db file
├── solarc.db              # Created automatically on first run (not included — see below)
└── public/
    ├── index.html          # Database Console — a frontend to browse & test the data
    ├── style.css             # Styling for the console
    └── script.js              # Fetch calls to the API, renders live responses
```

---

## 🚀 How to Run

**Requirements:** [Node.js **v22.5.0 or later**](https://nodejs.org) — this project uses Node's built-in `node:sqlite` module, which needs that minimum version. Check your version with `node -v`. Nothing else needs installing — no `npm install` step, no separate database server to set up.

**Steps:**

1. Download the whole `solarc-database` folder (keep `server.js`, `db.js`, `package.json`, and the `public` folder together).
2. Open a terminal in that folder.
3. Run:
   ```bash
   node server.js
   ```
4. You'll see:
   ```
   SOLARC database-backed API is running → http://localhost:3000
   Try it:  GET  http://localhost:3000/api/customers
   Data persists in: /your/path/solarc.db
   ```
   On this first run, a `solarc.db` file is created automatically and seeded with 2 sample customers and 3 sample orders.
5. Open **http://localhost:3000** in your browser — this loads the Database Console.
6. Stop the server anytime with `Ctrl + C`. **Your data stays saved** in `solarc.db` — start the server again later and it will still be there. That's the whole point of this milestone versus Project 2.

---

## 🛠️ Why `node:sqlite` and No ORM?

Project 2 used only Node's core modules instead of Express, to understand what a framework does before reaching for one. This project applies the same idea to the database layer: `node:sqlite` is Node's own built-in SQLite driver (stable since Node 22.5), so there's no ORM (Prisma, Sequelize, Mongoose) and no separate database server to install and manage. Every query in `db.js` is written by hand with parameterized placeholders — the same approach a native driver like `pg` would use — which is exactly what the brief's "Native Drivers vs ORMs" comparison describes, just applied to SQLite instead of Postgres.

A real production app might reach for an ORM once the schema grows more complex — that trade-off (developer speed vs. raw control) is deliberate here, not an oversight.

---

## 🧬 Database Schema

**One customer can place many orders — a classic One-to-Many relationship.**

```
customers                          orders
┌─────────────┬──────────┐        ┌─────────────┬─────────────────────┐
│ id (PK)     │ INTEGER  │        │ id (PK)     │ INTEGER             │
│ name        │ NOT NULL │        │ customer_id │ FK → customers.id   │
│ email       │ UNIQUE   │◄───────│ product_name│ NOT NULL            │
│ created_at  │ TEXT     │   1:N  │ quantity    │ CHECK > 0           │
└─────────────┴──────────┘        │ total_price │ CHECK >= 0          │
                                   │ status      │ CHECK IN (...)      │
                                   │ created_at  │ TEXT                │
                                   └─────────────┴─────────────────────┘
```

- **Primary Key (`id`)** — uniquely identifies every row in both tables.
- **Foreign Key (`customer_id`)** — every order must point to a real, existing customer.
- **`UNIQUE` on `email`** — two customers can never share an email, enforced at the database level, not just in application code.
- **`CHECK` constraints** — `quantity` must be positive, `total_price` can't be negative, `status` must be one of `pending`, `shipped`, `delivered`, `cancelled`. The database refuses bad data even if the application layer somehow lets it through.

---

## 📡 API Reference

Base URL: `http://localhost:3000/api`

### Customers

| Method | Endpoint | Description | Success | Errors |
|---|---|---|---|---|
| `GET` | `/customers` | List all customers | `200` | — |
| `GET` | `/customers/:id` | Get one customer **with their orders nested** | `200` | `404` |
| `POST` | `/customers` | Create a customer | `201` | `400`, `409` (duplicate email) |
| `PUT` | `/customers/:id` | Update a customer | `200` | `400`, `404`, `409` |
| `DELETE` | `/customers/:id` | Delete a customer | `200` | `404`, `409` (still has orders) |

**Request body:**
```json
{ "name": "Zainab Malik", "email": "zainab@email.com" }
```

### Orders

| Method | Endpoint | Description | Success | Errors |
|---|---|---|---|---|
| `GET` | `/orders` | List all orders, joined with customer name | `200` | — |
| `GET` | `/orders/:id` | Get one order | `200` | `404` |
| `POST` | `/orders` | Create an order for a customer | `201` | `400` (bad data or unknown customer) |
| `PUT` | `/orders/:id` | Update an order (e.g. change status) | `200` | `400`, `404` |
| `DELETE` | `/orders/:id` | Delete an order | `200` | `404` |

**Request body:**
```json
{
  "customer_id": 1,
  "product_name": "Momentum Sprint",
  "quantity": 1,
  "total_price": 135,
  "status": "pending"
}
```
`status` is optional on creation and defaults to `"pending"`. Valid values: `pending`, `shipped`, `delivered`, `cancelled`.

### Example: referential integrity in action

**Request:** `DELETE /api/customers/1` (a customer who still has 2 orders)

**Response:** `409 Conflict`
```json
{
  "success": false,
  "message": "Cannot delete customer 1: 2 order(s) still reference them."
}
```

---

## 🛡️ Data Integrity & Security

- **Parameterized queries everywhere** — every SQL statement in `db.js` uses `?` placeholders (e.g. `db.prepare('SELECT * FROM customers WHERE id = ?').get(id)`), never string concatenation. User input is always passed as data, never as part of the SQL text — this is the standard defense against SQL injection.
- **Validation happens twice, on purpose** — once in `server.js` (friendly, specific error messages) and again by the database schema itself (`UNIQUE`, `NOT NULL`, `CHECK`, `FOREIGN KEY`). The application layer is a courtesy to the client; the schema is the actual guarantee. If application validation is ever bypassed or has a bug, the database still won't accept bad data.
- **Foreign keys are explicitly enabled** — SQLite has them off by default; `db.js` turns them on with `PRAGMA foreign_keys = ON`, otherwise the relationship between customers and orders would exist only in name.
- **Honest status codes** — `200` / `201` for success, `400` for invalid input, `404` for missing resources, `409` for conflicts (duplicate email, or deleting a customer who still has dependent orders), `500` for genuine server errors.

---

## ⚠️ Current Limitations (by design, for this milestone)

- **No authentication** — anyone can create, update, or delete records. Identity and permissions are a later milestone.
- **SQLite, not a client-server database** — perfect for learning schema design and CRUD; a larger production system might move to PostgreSQL or MySQL, which this project's query style would translate to directly.
- **No pagination** — `GET /customers` and `GET /orders` return everything. Fine at this scale; a growing dataset would need `LIMIT`/`OFFSET`.

---

## 👤 Credits

Built for **DecodeLabs Internship Program — Project 3**
📧 decodelabs.tech@gmail.com | 🌍 www.decodelabs.tech | 📍 Greater Lucknow, India
