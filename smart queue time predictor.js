require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cookieParser = require('cookie-parser');
const path = require('path');
const db = require('./db');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

// Make io available in routes
app.set('io', io);

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, 'public')));

// Socket.io: clients join queue rooms for real-time updates
io.on('connection', (socket) => {
    socket.on('join_queue', (queueId) => {
        socket.join(`queue_${queueId}`);
    });
    socket.on('leave_queue', (queueId) => {
        socket.leave(`queue_${queueId}`);
    });
});

// Serve HTML pages
const pages = ['', 'login', 'register', 'dashboard', 'token', 'admin', 'history'];
pages.forEach(page => {
    app.get(`/${page}`, (req, res) => {
        const file = page === '' ? 'index' : page;
        res.sendFile(path.join(__dirname, 'public', 'pages', `${file}.html`));
    });
});

// Initialize DB (async for sql.js WASM loading), then start server
(async () => {
    await db.init();
    console.log('✅ Database initialized');

    // API Routes (registered after DB is ready)
    app.use('/api/auth', require('./routes/auth'));
    app.use('/api/queues', require('./routes/queues'));
    app.use('/api/admin', require('./routes/admin'));

    const PORT = process.env.PORT || 3000;
    server.listen(PORT, () => {
        console.log(`\n🚀 SmartQueue running at http://localhost:${PORT}`);
        console.log(`   Admin login: queue.comadmin@smart / admin123\n`);
    });
})();
