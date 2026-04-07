const nodemailer = require('nodemailer');
const db = require('./db');

// Email transporter
let transporter = null;
if (process.env.EMAIL_USER && process.env.EMAIL_PASS) {
  transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS }
  });
}

// Twilio SMS
let twilioClient = null;
if (process.env.TWILIO_SID && process.env.TWILIO_AUTH) {
  try {
    const twilio = require('twilio');
    twilioClient = twilio(process.env.TWILIO_SID, process.env.TWILIO_AUTH);
  } catch {}
}

async function sendEmail(to, subject, html) {
  if (!transporter) {
    console.log(`[EMAIL SKIP] No email config. Would send to ${to}: ${subject}`);
    return false;
  }
  try {
    await transporter.sendMail({
      from: `"SmartQueue" <${process.env.EMAIL_USER}>`,
      to, subject, html
    });
    return true;
  } catch (e) {
    console.error('Email error:', e.message);
    return false;
  }
}

async function sendSMS(to, message) {
  if (!twilioClient || !to) {
    console.log(`[SMS SKIP] Would send to ${to}: ${message}`);
    return false;
  }
  try {
    await twilioClient.messages.create({ body: message, from: process.env.TWILIO_PHONE, to });
    return true;
  } catch (e) {
    console.error('SMS error:', e.message);
    return false;
  }
}

async function notifyTokenBooked(user, token, queue) {
  const html = `
    <div style="font-family:sans-serif;max-width:500px;margin:auto;padding:24px;background:#f9f9f9;border-radius:12px">
      <h2 style="color:#6c47ff">🎟️ Token Booked!</h2>
      <p>Hi <strong>${user.name}</strong>, your token has been booked.</p>
      <div style="background:#fff;border-radius:8px;padding:20px;margin:16px 0;text-align:center">
        <div style="font-size:48px;font-weight:700;color:#6c47ff">#${token.token_number}</div>
        <div style="color:#666;margin-top:4px">${queue.name}</div>
      </div>
      <p>📍 Position in queue: <strong>${token.position}</strong></p>
      <p>⏱️ Estimated wait: <strong>~${token.estimated_wait} minutes</strong></p>
      <p style="color:#888;font-size:12px">You'll be notified when your turn is near.</p>
    </div>`;

  const sent = await sendEmail(user.email, `SmartQueue: Token #${token.token_number} booked`, html);
  db.prepare('INSERT INTO notification_logs (user_id, token_id, channel, message, status) VALUES (?, ?, ?, ?, ?)')
    .run(user.id, token.id, 'email', `Token booked #${token.token_number}`, sent ? 'sent' : 'skipped');
}

async function notifyTurnSoon(user, token, queue, positionsAway) {
  const msg = `SmartQueue: Your token #${token.token_number} at ${queue.name} is ${positionsAway} position(s) away. Head to the counter now!`;
  const html = `
    <div style="font-family:sans-serif;max-width:500px;margin:auto;padding:24px;background:#fff3cd;border-radius:12px;border:2px solid #ffc107">
      <h2 style="color:#ff6b00">⏰ Your Turn is Near!</h2>
      <p>Hi <strong>${user.name}</strong>,</p>
      <p>Token <strong>#${token.token_number}</strong> at <strong>${queue.name}</strong> is only <strong>${positionsAway} position(s)</strong> away!</p>
      <p style="font-size:18px;font-weight:700">👉 Please head to the counter now.</p>
    </div>`;

  await sendEmail(user.email, `⏰ SmartQueue: Your turn is near!`, html);
  await sendSMS(user.phone, msg);
  db.prepare('INSERT INTO notification_logs (user_id, token_id, channel, message, status) VALUES (?, ?, ?, ?, ?)')
    .run(user.id, token.id, 'sms+email', msg, 'sent');
}

async function notifyTokenCalled(user, token, queue, counter) {
  const msg = `SmartQueue: Token #${token.token_number} is NOW CALLED at ${counter.name}, ${queue.name}. Please proceed immediately!`;
  const html = `
    <div style="font-family:sans-serif;max-width:500px;margin:auto;padding:24px;background:#d4edda;border-radius:12px;border:2px solid #28a745">
      <h2 style="color:#155724">🔔 Your Token is Called!</h2>
      <p>Hi <strong>${user.name}</strong>,</p>
      <p>Token <strong>#${token.token_number}</strong> is being called at <strong>${counter.name}</strong>.</p>
      <p style="font-size:20px;font-weight:700;color:#155724">Please proceed to ${queue.name} immediately!</p>
    </div>`;

  await sendEmail(user.email, `🔔 SmartQueue: Your token is called!`, html);
  await sendSMS(user.phone, msg);
  db.prepare('INSERT INTO notification_logs (user_id, token_id, channel, message, status) VALUES (?, ?, ?, ?, ?)')
    .run(user.id, token.id, 'sms+email', msg, 'sent');
}

module.exports = { notifyTokenBooked, notifyTurnSoon, notifyTokenCalled };
