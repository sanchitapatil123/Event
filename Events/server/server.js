const express = require('express');
const cors = require('cors');
const mysql = require('mysql2/promise');
const dotenv = require('dotenv');
const path = require('path');
const apiRoutes = require('./routes/api');
const { exec } = require('child_process');

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors());
app.use(express.json());
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
app.use(express.static(path.join(__dirname, '../client'))); // Serve frontend

// Database pool setup
const pool = mysql.createPool({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
});

// Pass db connection to routes
app.use((req, res, next) => {
    req.db = pool;
    next();
});

// Silence favicon.ico 404 error in browser console
app.get('/favicon.ico', (req, res) => res.status(204).end());

// Routes
app.use('/api', apiRoutes);

// Fallback to serve index.html for SPA if needed
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, '../client/index.html'));
});

// Database connection test and server start
async function startServer() {
    try {
        const connection = await pool.getConnection();
        console.log('Connected to MySQL database');
        connection.release();

        app.listen(PORT, () => {
            console.log(`Server running on port ${PORT}`);
            startPaymentReminderWorker();

            const url = `http://localhost:${PORT}`;
            const startCmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'start' : 'xdg-open';
            exec(`${startCmd} ${url}`, (err) => {
                if (err) console.error('Failed to open browser automatically:', err);
            });
        });
    } catch (err) {
        console.error('Failed to connect to database:', err);
        process.exit(1);
    }
}

// Phase 8: Background worker to check for 23-hour payment reminders
function startPaymentReminderWorker() {
    console.log('Payment Reminder Worker started...');
    // Run every 60 seconds
    setInterval(async () => {
        try {
            // Find participants who haven't paid exactly 1 hour before the payment deadline
            const query = `
                SELECT ep.id, ep.user_id, ep.event_id, e.title 
                FROM event_participants ep
                JOIN events e ON ep.event_id = e.id
                WHERE ep.payment_status = 'pending' 
                  AND ep.reminder_sent = FALSE
                  AND e.payment_deadline IS NOT NULL
                  AND e.payment_deadline <= NOW() + INTERVAL 1 HOUR
                  AND e.payment_deadline > NOW()
            `;
            const [pendingUsers] = await pool.query(query);

            if (pendingUsers.length > 0) {
                for (let pu of pendingUsers) {
                    // 1. Send Notification
                    await pool.query(
                        'INSERT INTO notifications (user_id, message, type) VALUES (?, ?, ?)',
                        [pu.user_id, `URGENT: You have 1 hour left to complete your payment for: ${pu.title}`, 'payment_reminder']
                    );
                    // 2. Mark reminder as sent
                    await pool.query('UPDATE event_participants SET reminder_sent = TRUE WHERE id = ?', [pu.id]);
                    console.log(`Sent 1-hour payment deadline reminder to user ${pu.user_id} for event ${pu.event_id}`);
                }
            }
        } catch (err) {
            console.error('Error in Payment Reminder Worker:', err);
        }
    }, 60 * 1000); // 60 seconds
}

startServer();
