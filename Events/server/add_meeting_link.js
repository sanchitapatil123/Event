const mysql = require('mysql2/promise');
require('dotenv').config();

async function addMeetingLinkColumn() {
    try {
        const connection = await mysql.createConnection({
            host: process.env.DB_HOST || 'localhost',
            user: process.env.DB_USER || 'root',
            password: process.env.DB_PASSWORD || '',
            database: process.env.DB_NAME || 'redbot_events'
        });

        console.log('Connecting to db...');
        try {
            await connection.query('ALTER TABLE polls ADD COLUMN meeting_link VARCHAR(500) DEFAULT NULL;');
            console.log('Successfully added meeting_link column to polls table');
        } catch (e) {
            console.log('Column meeting_link might already exist or error: ', e.message);
        }
        await connection.end();
        process.exit(0);
    } catch(err) {
        console.error('Error connecting to db:', err);
        process.exit(1);
    }
}

addMeetingLinkColumn();
