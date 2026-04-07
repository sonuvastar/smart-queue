const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, 'queue.db');

// Compatibility wrapper — exposes the same API as better-sqlite3
// so all routes/middleware work without changes.
const db = {};

function saveToDisk(sqlDb) {
  const data = sqlDb.export();
  fs.writeFileSync(DB_PATH, Buffer.from(data));
}

db.init = async function () {
  const SQL = await initSqlJs();

  let sqlDb;
  if (fs.existsSync(DB_PATH)) {
    const buffer = fs.readFileSync(DB_PATH);
    sqlDb = new SQL.Database(buffer);
  } else {
    sqlDb = new SQL.Database();
  }

  // --- better-sqlite3 compatible API ---

  db.prepare = function (sql) {
    return {
      run(...params) {
        sqlDb.run(sql, params);
        const lastId = sqlDb.exec('SELECT last_insert_rowid()')[0]?.values[0][0] || 0;
        const changes = sqlDb.getRowsModified();
        saveToDisk(sqlDb);
        return { lastInsertRowid: lastId, changes };
      },
      get(...params) {
        let stmt;
        try {
          stmt = sqlDb.prepare(sql);
          if (params.length > 0) stmt.bind(params);
          if (stmt.step()) {
            const row = stmt.getAsObject();
            stmt.free();
            return row;
          }
          stmt.free();
          return undefined;
        } catch (e) {
          if (stmt) stmt.free();
          throw e;
        }
      },
      all(...params) {
        const results = [];
        let stmt;
        try {
          stmt = sqlDb.prepare(sql);
          if (params.length > 0) stmt.bind(params);
          while (stmt.step()) {
            results.push(stmt.getAsObject());
          }
          stmt.free();
          return results;
        } catch (e) {
          if (stmt) stmt.free();
          throw e;
        }
      }
    };
  };

  db.exec = function (sql) {
    sqlDb.exec(sql);
    saveToDisk(sqlDb);
  };

  db.pragma = function (pragmaStr) {
    try {
      sqlDb.exec(`PRAGMA ${pragmaStr}`);
    } catch {
      // sql.js doesn't support WAL mode — safe to ignore
    }
  };

  // --- Schema creation ---
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      phone TEXT,
      password TEXT NOT NULL,
      role TEXT DEFAULT 'user',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS queues (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT,
      category TEXT DEFAULT 'general',
      avg_service_time INTEGER DEFAULT 5,
      status TEXT DEFAULT 'open',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS counters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      queue_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      status TEXT DEFAULT 'active',
      current_token INTEGER DEFAULT 0,
      FOREIGN KEY (queue_id) REFERENCES queues(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      queue_id INTEGER NOT NULL,
      counter_id INTEGER,
      token_number INTEGER NOT NULL,
      status TEXT DEFAULT 'waiting',
      priority INTEGER DEFAULT 0,
      booked_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      served_at DATETIME,
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (queue_id) REFERENCES queues(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS notification_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      token_id INTEGER,
      channel TEXT,
      message TEXT,
      status TEXT DEFAULT 'sent',
      sent_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // --- Seed data ---
  const bcrypt = require('bcryptjs');
  const adminExists = db.prepare('SELECT id FROM users WHERE role = ?').get('admin');
  if (!adminExists) {
    const hash = bcrypt.hashSync('admin123', 10);
    db.prepare('INSERT INTO users (name, email, phone, password, role) VALUES (?, ?, ?, ?, ?)')
      .run('Admin', 'admin@smartqueue.com', '+1234567890', hash, 'admin');
    console.log('✅ Default admin created: admin@smartqueue.com / admin123');
  }

  const queueCount = db.prepare('SELECT COUNT(*) as count FROM queues').get();
  if (queueCount.count === 0) {
    const queues = [
      { name: 'Hospital OPD', description: 'Outpatient Department', category: 'hospital', avg: 7 },
      { name: 'Bank Counter', description: 'General banking services', category: 'bank', avg: 5 },
      { name: 'Food Court - KFC', description: 'KFC order counter', category: 'food', avg: 3 },
    ];
    const insertQ = db.prepare('INSERT INTO queues (name, description, category, avg_service_time) VALUES (?, ?, ?, ?)');
    const insertC = db.prepare('INSERT INTO counters (queue_id, name) VALUES (?, ?)');
    queues.forEach(q => {
      const r = insertQ.run(q.name, q.description, q.category, q.avg);
      insertC.run(r.lastInsertRowid, 'Counter 1');
      insertC.run(r.lastInsertRowid, 'Counter 2');
    });
    console.log('✅ Sample queues seeded');
  }

  return db;
};

module.exports = db;
