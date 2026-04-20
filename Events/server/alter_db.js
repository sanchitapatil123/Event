const mysql = require('mysql2/promise');
require('dotenv').config();

async function alterDb() {
    try {
        const connection = await mysql.createConnection({
            host: process.env.DB_HOST || 'localhost',
            user: process.env.DB_USER || 'root',
            password: process.env.DB_PASSWORD || 'Root@123',
            database: process.env.DB_NAME || 'redbot_events'
        });

        console.log('Connected to MySQL server.');

        try {
            await connection.query('ALTER TABLE event_participants ADD COLUMN reminder_sent BOOLEAN DEFAULT FALSE;');
            console.log('Added reminder_sent column to event_participants');
        } catch (e) {
            console.log('Column reminder_sent might already exist or error: ', e.message);
        }

        try {
            await connection.query('ALTER TABLE events ADD COLUMN payment_deadline DATETIME;');
            console.log('Added payment_deadline column to events');
        } catch (e) {
            console.log('Column payment_deadline might already exist or error: ', e.message);
        }

        await connection.end();
        console.log('Database alterations complete.');
        process.exit(0);
    } catch (err) {
        console.error('Error connecting to database:', err.message);
        process.exit(1);
    }
}

alterDb();
