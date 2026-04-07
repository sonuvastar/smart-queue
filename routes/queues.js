const express = require('express');
const db = require('../db');
const { authMiddleware } = require('../middleware/auth');
const { notifyTokenBooked } = require('../notifications');
const router = express.Router();

// GET /api/queues - list all open queues
router.get('/', (req, res) => {
  const queues = db.prepare(`
    SELECT q.*,
      (SELECT COUNT(*) FROM tokens t WHERE t.queue_id = q.id AND t.status = 'waiting') as waiting_count,
      (SELECT COUNT(*) FROM counters c WHERE c.queue_id = q.id AND c.status = 'active') as active_counters
    FROM queues q WHERE q.status = 'open' ORDER BY q.name
  `).all();
  res.json(queues);
});

// GET /api/queues/:id - queue detail + live stats
router.get('/:id', (req, res) => {
  const queue = db.prepare('SELECT * FROM queues WHERE id = ?').get(req.params.id);
  if (!queue) return res.status(404).json({ error: 'Queue not found' });

  const waiting = db.prepare(`SELECT COUNT(*) as count FROM tokens WHERE queue_id = ? AND status = 'waiting'`).get(req.params.id).count;
  const activeCounters = db.prepare(`SELECT COUNT(*) as count FROM counters WHERE queue_id = ? AND status = 'active'`).get(req.params.id).count;
  const counters = db.prepare('SELECT * FROM counters WHERE queue_id = ?').all(req.params.id);
  const lastServed = db.prepare(`SELECT MAX(token_number) as last FROM tokens WHERE queue_id = ? AND status = 'served'`).get(req.params.id).last || 0;

  res.json({ ...queue, waiting_count: waiting, active_counters: activeCounters, counters, last_served: lastServed });
});

// POST /api/queues/:id/book - book a token
router.post('/:id/book', authMiddleware, async (req, res) => {
  const queueId = req.params.id;
  const userId = req.user.id;

  const queue = db.prepare('SELECT * FROM queues WHERE id = ? AND status = ?').get(queueId, 'open');
  if (!queue) return res.status(400).json({ error: 'Queue is not open' });

  // Check if user already has active token in this queue
  const existing = db.prepare(`SELECT id FROM tokens WHERE user_id = ? AND queue_id = ? AND status IN ('waiting','called')`).get(userId, queueId);
  if (existing) return res.status(409).json({ error: 'You already have an active token in this queue' });

  // Get next token number
  const lastToken = db.prepare('SELECT MAX(token_number) as max FROM tokens WHERE queue_id = ?').get(queueId);
  const tokenNumber = (lastToken.max || 0) + 1;

  // Count waiting people ahead
  const position = db.prepare(`SELECT COUNT(*) as count FROM tokens WHERE queue_id = ? AND status = 'waiting'`).get(queueId).count + 1;
  const activeCounters = db.prepare(`SELECT COUNT(*) as count FROM counters WHERE queue_id = ? AND status = 'active'`).get(queueId).count || 1;
  const estimatedWait = Math.ceil((position / activeCounters) * queue.avg_service_time);

  const result = db.prepare('INSERT INTO tokens (user_id, queue_id, token_number, status) VALUES (?, ?, ?, ?)').run(userId, queueId, tokenNumber, 'waiting');
  const token = { id: result.lastInsertRowid, token_number: tokenNumber, position, estimated_wait: estimatedWait };

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);

  // Send booking confirmation (async, don't block response)
  notifyTokenBooked(user, token, queue).catch(() => {});

  // Emit socket event
  if (req.app.get('io')) {
    req.app.get('io').to(`queue_${queueId}`).emit('queue_update', { type: 'token_booked', queue_id: queueId });
  }

  res.json({ success: true, token_id: token.id, token_number: tokenNumber, position, estimated_wait: estimatedWait });
});

// GET /api/queues/token/:tokenId - get my token status
router.get('/token/:tokenId', authMiddleware, (req, res) => {
  const token = db.prepare(`
    SELECT t.*, q.name as queue_name, q.avg_service_time, q.status as queue_status,
      c.name as counter_name
    FROM tokens t
    JOIN queues q ON q.id = t.queue_id
    LEFT JOIN counters c ON c.id = t.counter_id
    WHERE t.id = ? AND t.user_id = ?
  `).get(req.params.tokenId, req.user.id);

  if (!token) return res.status(404).json({ error: 'Token not found' });

  // Calculate live position
  const position = db.prepare(`SELECT COUNT(*) as count FROM tokens WHERE queue_id = ? AND status = 'waiting' AND token_number < ?`).get(token.queue_id, token.token_number).count + 1;
  const activeCounters = db.prepare(`SELECT COUNT(*) as count FROM counters WHERE queue_id = ? AND status = 'active'`).get(token.queue_id).count || 1;
  const estimatedWait = token.status === 'waiting' ? Math.ceil((position / activeCounters) * token.avg_service_time) : 0;
  const lastServed = db.prepare(`SELECT MAX(token_number) as last FROM tokens WHERE queue_id = ? AND status = 'served'`).get(token.queue_id).last || 0;

  res.json({ ...token, position: token.status === 'waiting' ? position : 0, estimated_wait: estimatedWait, last_served: lastServed });
});

// DELETE /api/queues/token/:tokenId - cancel token
router.delete('/token/:tokenId', authMiddleware, (req, res) => {
  const token = db.prepare(`SELECT * FROM tokens WHERE id = ? AND user_id = ?`).get(req.params.tokenId, req.user.id);
  if (!token) return res.status(404).json({ error: 'Token not found' });
  if (token.status !== 'waiting') return res.status(400).json({ error: 'Cannot cancel a token that is not waiting' });

  db.prepare('UPDATE tokens SET status = ? WHERE id = ?').run('cancelled', token.id);

  if (req.app.get('io')) {
    req.app.get('io').to(`queue_${token.queue_id}`).emit('queue_update', { type: 'token_cancelled', queue_id: token.queue_id });
  }

  res.json({ success: true });
});

// GET /api/queues/my/tokens - user's token history
router.get('/my/tokens', authMiddleware, (req, res) => {
  const tokens = db.prepare(`
    SELECT t.*, q.name as queue_name, q.category
    FROM tokens t JOIN queues q ON q.id = t.queue_id
    WHERE t.user_id = ?
    ORDER BY t.booked_at DESC LIMIT 20
  `).all(req.user.id);
  res.json(tokens);
});

module.exports = router;
