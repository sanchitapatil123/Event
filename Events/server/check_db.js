const mysql = require('mysql2/promise');
require('dotenv').config();

async function checkDb() {
    try {
        const connection = await mysql.createConnection({
            host: process.env.DB_HOST || 'localhost',
            user: process.env.DB_USER || 'root',
            password: process.env.DB_PASSWORD || 'Root@123',
            database: process.env.DB_NAME || 'redbot_events'
        });

        console.log('Connected to MySQL server.');

        const [eventsCols] = await connection.query('SHOW COLUMNS FROM events');
        console.log('events columns:', eventsCols.map(c => c.Field));

        const [epCols] = await connection.query('SHOW COLUMNS FROM event_participants');
        console.log('event_participants columns:', epCols.map(c => c.Field));

        await connection.end();
        process.exit(0);
    } catch (err) {
        console.error('Error connecting to database:', err.message);
        process.exit(1);
    }
}

checkDb();
