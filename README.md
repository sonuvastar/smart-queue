# 🎟️ SmartQueue — AI-Powered Queue Management System

A full-stack web app to manage digital queues with live tracking, notifications, and an admin panel.

---

## 🚀 Quick Start (5 minutes)

### 1. Install dependencies
```bash
npm install
```

### 2. Configure environment (optional)
Edit `.env` to add email/SMS:
```
PORT=3000
JWT_SECRET=change_this_to_something_secret

# Gmail (use App Password, not your real password)
EMAIL_USER=your@gmail.com
EMAIL_PASS=your_app_password

# Twilio SMS (optional)
TWILIO_SID=ACxxx
TWILIO_AUTH=your_token
TWILIO_PHONE=+1xxxxxxxxxx
```

### 3. Run the app
```bash
npm start         # production
npm run dev       # with auto-reload (needs nodemon)
```

### 4. Open in browser
```
http://localhost:3000
```

---

## 🔑 Default Admin Login
```
Email:    admin@smartqueue.com
Password: admin123
```

---

## 📁 Project Structure
```
smartqueue/
├── server.js              # Express + Socket.io entry point
├── db.js                  # SQLite setup, schema, seed data
├── notifications.js       # Email (Nodemailer) + SMS (Twilio)
├── middleware/
│   └── auth.js            # JWT authentication middleware
├── routes/
│   ├── auth.js            # Register, Login, Logout
│   ├── queues.js          # Book token, track, cancel, history
│   └── admin.js           # Queue management, call next, analytics
└── public/
    ├── css/style.css      # Full dark theme design system
    ├── js/app.js          # Shared JS utilities, API helper, auth
    └── pages/
        ├── index.html     # Landing page
        ├── login.html     # Sign in
        ├── register.html  # Create account
        ├── dashboard.html # Browse & book queues
        ├── token.html     # Live token tracker
        ├── history.html   # My past tokens
        └── admin.html     # Admin panel
```

---

## 🧩 Features

### User
- ✅ Register / Login with JWT auth (cookie-based)
- ✅ Browse all open queues with live stats
- ✅ Book a token — see your position instantly
- ✅ Live queue position tracking (auto-refresh + WebSocket)
- ✅ Estimated wait time calculation
- ✅ Cancel token
- ✅ Full booking history

### Admin
- ✅ Create queues with custom category & avg service time
- ✅ Manage multiple counters per queue
- ✅ Call next token (marks current as served, calls next)
- ✅ Open / Pause / Close queues
- ✅ View all waiting tokens per queue
- ✅ Analytics dashboard (total, served today, avg wait, etc.)
- ✅ Delete queues

### Real-time
- ✅ Socket.io — all clients see live updates instantly
- ✅ When admin calls next → all users' positions update
- ✅ Notification triggered at 3 positions away

### Notifications
- ✅ Email on token booking (confirmation)
- ✅ Email + SMS when your turn is 3 positions away
- ✅ Email + SMS when your token is called
- Works without config (logs to console if not set up)

---

## 🌐 API Endpoints

### Auth
| Method | Route | Description |
|--------|-------|-------------|
| POST | /api/auth/register | Create account |
| POST | /api/auth/login | Sign in, returns JWT |
| POST | /api/auth/logout | Clear session |
| GET  | /api/auth/me | Get current user |

### Queues (user)
| Method | Route | Description |
|--------|-------|-------------|
| GET  | /api/queues | List all open queues |
| GET  | /api/queues/:id | Queue detail + counters |
| POST | /api/queues/:id/book | Book a token |
| GET  | /api/queues/token/:id | Get my token status |
| DELETE | /api/queues/token/:id | Cancel token |
| GET  | /api/queues/my/tokens | Booking history |

### Admin
| Method | Route | Description |
|--------|-------|-------------|
| GET  | /api/admin/queues | List all queues |
| POST | /api/admin/queues | Create queue |
| DELETE | /api/admin/queues/:id | Delete queue |
| PUT  | /api/admin/queues/:id/status | Open/Pause/Close |
| GET  | /api/admin/queues/:id/tokens | Active tokens in queue |
| POST | /api/admin/counters/:id/call-next | Call next token |
| PUT  | /api/admin/counters/:id/status | Enable/disable counter |
| GET  | /api/admin/analytics | Dashboard stats |

---

## 🗄️ Database
Uses **SQLite** via `better-sqlite3` — no setup needed. DB file `queue.db` is created automatically on first run.

**Tables:** `users`, `queues`, `counters`, `tokens`, `notification_logs`

---

## ☁️ Deploy to Railway (free)
1. Push code to GitHub
2. Go to [railway.app](https://railway.app) → New Project → Deploy from GitHub
3. Add environment variables in Railway dashboard
4. It's live! Railway auto-detects Node.js

---

## 📧 Gmail App Password Setup
1. Go to Google Account → Security
2. Enable 2-Step Verification
3. Search "App Passwords" → Generate for "Mail"
4. Use that 16-char password as `EMAIL_PASS`
