const express = require('express');
const db = require('../db');
const { adminMiddleware } = require('../middleware/auth');
const { notifyTurnSoon, notifyTokenCalled } = require('../notifications');
const router = express.Router();

// All admin routes require admin role
router.use(adminMiddleware);

// GET /api/admin/queues
router.get('/queues', (req, res) => {
  const queues = db.prepare(`
    SELECT q.*,
      (SELECT COUNT(*) FROM tokens t WHERE t.queue_id = q.id AND t.status = 'waiting') as waiting_count,
      (SELECT COUNT(*) FROM tokens t WHERE t.queue_id = q.id AND t.status = 'served') as served_today,
      (SELECT COUNT(*) FROM counters c WHERE c.queue_id = q.id) as counter_count
    FROM queues q ORDER BY q.created_at DESC
  `).all();
  res.json(queues);
});

// POST /api/admin/queues - create queue
router.post('/queues', (req, res) => {
  const { name, description, category, avg_service_time } = req.body;
  if (!name) return res.status(400).json({ error: 'Queue name required' });

  const result = db.prepare('INSERT INTO queues (name, description, category, avg_service_time) VALUES (?, ?, ?, ?)')
    .run(name, description || '', category || 'general', avg_service_time || 5);

  // Auto-create 2 counters
  db.prepare('INSERT INTO counters (queue_id, name) VALUES (?, ?)').run(result.lastInsertRowid, 'Counter 1');
  db.prepare('INSERT INTO counters (queue_id, name) VALUES (?, ?)').run(result.lastInsertRowid, 'Counter 2');

  res.json({ success: true, queue_id: result.lastInsertRowid });
});

// DELETE /api/admin/queues/:id
router.delete('/queues/:id', (req, res) => {
  db.prepare('DELETE FROM queues WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

// PUT /api/admin/queues/:id/status - open/close/pause
router.put('/queues/:id/status', (req, res) => {
  const { status } = req.body;
  if (!['open', 'closed', 'paused'].includes(status)) return res.status(400).json({ error: 'Invalid status' });

  db.prepare('UPDATE queues SET status = ? WHERE id = ?').run(status, req.params.id);

  if (req.app.get('io')) {
    req.app.get('io').to(`queue_${req.params.id}`).emit('queue_update', { type: 'status_change', status, queue_id: req.params.id });
  }
  res.json({ success: true });
});

// GET /api/admin/queues/:id/tokens - all waiting tokens for a queue
router.get('/queues/:id/tokens', (req, res) => {
  const tokens = db.prepare(`
    SELECT t.*, u.name as user_name, u.email, u.phone, c.name as counter_name
    FROM tokens t
    JOIN users u ON u.id = t.user_id
    LEFT JOIN counters c ON c.id = t.counter_id
    WHERE t.queue_id = ? AND t.status IN ('waiting', 'called')
    ORDER BY t.token_number ASC
  `).all(req.params.id);
  res.json(tokens);
});

// POST /api/admin/counters/:counterId/call-next - call next token
router.post('/counters/:counterId/call-next', async (req, res) => {
  const counter = db.prepare('SELECT * FROM counters WHERE id = ?').get(req.params.counterId);
  if (!counter) return res.status(404).json({ error: 'Counter not found' });

  // Mark current called token as served
  if (counter.current_token > 0) {
    db.prepare('UPDATE tokens SET status = ?, served_at = CURRENT_TIMESTAMP WHERE queue_id = ? AND token_number = ? AND status = ?')
      .run('served', counter.queue_id, counter.current_token, 'called');
  }

  // Get next waiting token
  const nextToken = db.prepare(`SELECT t.*, u.name as user_name, u.email, u.phone FROM tokens t JOIN users u ON u.id = t.user_id WHERE t.queue_id = ? AND t.status = 'waiting' ORDER BY t.priority DESC, t.token_number ASC LIMIT 1`)
    .get(counter.queue_id);

  if (!nextToken) {
    db.prepare('UPDATE counters SET current_token = 0 WHERE id = ?').run(counter.id);
    return res.json({ success: true, message: 'No more waiting tokens', token: null });
  }

  // Update token to called
  db.prepare('UPDATE tokens SET status = ?, counter_id = ? WHERE id = ?').run('called', counter.id, nextToken.id);
  db.prepare('UPDATE counters SET current_token = ? WHERE id = ?').run(nextToken.token_number, counter.id);

  const queue = db.prepare('SELECT * FROM queues WHERE id = ?').get(counter.queue_id);

  // Notify the called user
  notifyTokenCalled({ name: nextToken.user_name, email: nextToken.email, phone: nextToken.phone }, nextToken, queue, counter).catch(() => {});

  // Notify users who are now 3 positions away
  const nearbyTokens = db.prepare(`
    SELECT t.token_number, u.name, u.email, u.phone, t.id
    FROM tokens t JOIN users u ON u.id = t.user_id
    WHERE t.queue_id = ? AND t.status = 'waiting'
    ORDER BY t.token_number ASC LIMIT 5
  `).all(counter.queue_id);

  nearbyTokens.forEach((t, idx) => {
    if (idx === 2) { // 3rd position = 3 away
      notifyTurnSoon({ name: t.name, email: t.email, phone: t.phone }, t, queue, 3).catch(() => {});
    }
  });

  // Emit socket event to all clients watching this queue
  if (req.app.get('io')) {
    req.app.get('io').to(`queue_${counter.queue_id}`).emit('token_called', {
      token_number: nextToken.token_number,
      user_name: nextToken.user_name,
      counter_name: counter.name,
      queue_id: counter.queue_id
    });
  }

  res.json({ success: true, token: { ...nextToken, counter_name: counter.name } });
});

// PUT /api/admin/counters/:id/status
router.put('/counters/:id/status', (req, res) => {
  const { status } = req.body;
  db.prepare('UPDATE counters SET status = ? WHERE id = ?').run(status, req.params.id);
  res.json({ success: true });
});

// POST /api/admin/counters - add counter to queue
router.post('/counters', (req, res) => {
  const { queue_id, name } = req.body;
  const result = db.prepare('INSERT INTO counters (queue_id, name) VALUES (?, ?)').run(queue_id, name);
  res.json({ success: true, counter_id: result.lastInsertRowid });
});

// GET /api/admin/analytics
router.get('/analytics', (req, res) => {
  const totalTokens = db.prepare('SELECT COUNT(*) as count FROM tokens').get().count;
  const servedToday = db.prepare(`SELECT COUNT(*) as count FROM tokens WHERE status = 'served' AND DATE(served_at) = DATE('now')`).get().count;
  const waiting = db.prepare(`SELECT COUNT(*) as count FROM tokens WHERE status = 'waiting'`).get().count;
  const avgWaitRaw = db.prepare(`SELECT AVG((JULIANDAY(served_at) - JULIANDAY(booked_at)) * 1440) as avg FROM tokens WHERE status = 'served' AND served_at IS NOT NULL`).get().avg;
  const avgWait = avgWaitRaw ? Math.round(avgWaitRaw) : 0;
  const totalUsers = db.prepare(`SELECT COUNT(*) as count FROM users WHERE role = 'user'`).get().count;
  const noShows = db.prepare(`SELECT COUNT(*) as count FROM tokens WHERE status = 'cancelled'`).get().count;

  // Queue-wise breakdown
  const queueStats = db.prepare(`
    SELECT q.name, q.category,
      COUNT(CASE WHEN t.status = 'waiting' THEN 1 END) as waiting,
      COUNT(CASE WHEN t.status = 'served' THEN 1 END) as served,
      q.status
    FROM queues q LEFT JOIN tokens t ON t.queue_id = q.id
    GROUP BY q.id
  `).all();

  res.json({ totalTokens, servedToday, waiting, avgWait, totalUsers, noShows, queueStats });
});

module.exports = router;
