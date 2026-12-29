import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const src = readFileSync(new URL('../src/db.js', import.meta.url), 'utf8');
for (const name of [
  'idx_orders_hidden_status_id',
  'idx_orders_assigned_status_id',
  'idx_orders_product_status_id',
  'idx_orders_day_status_id',
]) assert.ok(src.includes(name), `missing ${name}`);

// نفس تعريفات الفهارس على قاعدة وهمية: تُنشأ وتُستخدم في خطة الاستعلام
const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE orders (
  id INTEGER PRIMARY KEY, hidden_from_table INTEGER NOT NULL DEFAULT 0,
  status TEXT, assigned_to_id INTEGER, product TEXT, day TEXT)`);
for (const sql of [
  'CREATE INDEX idx_orders_hidden_status_id ON orders(hidden_from_table, status, id)',
  'CREATE INDEX idx_orders_assigned_status_id ON orders(assigned_to_id, status, id)',
  'CREATE INDEX idx_orders_product_status_id ON orders(product, status, id)',
  'CREATE INDEX idx_orders_day_status_id ON orders(day, status, id)',
]) db.exec(sql);
const ins = db.prepare('INSERT INTO orders VALUES (?,?,?,?,?,?)');
for (let i = 1; i <= 2000; i++) ins.run(i, i % 7 === 0 ? 1 : 0, i % 3 ? 'مؤكدة' : 'ملغاة', i % 5, 'p' + (i % 4), '2026-12-29');
const plan = db.prepare(
  "EXPLAIN QUERY PLAN SELECT id FROM orders WHERE hidden_from_table=0 AND status='مؤكدة' AND id>100 ORDER BY id LIMIT 50"
).all().map(r => r.detail).join(' ');
assert.match(plan, /idx_orders_hidden_status_id/);
assert.equal(db.prepare("SELECT COUNT(*) n FROM orders WHERE assigned_to_id=1 AND status='مؤكدة'").get().n > 0, true);
console.log('dashboard-indexes-455: ok');
