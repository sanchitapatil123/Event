const mysql = require('mysql2/promise');
const fs = require('fs');
const path = require('path');

async function setup() {
    try {
        // Connect without database selected first
        const connection = await mysql.createConnection({
            host: 'localhost',
            user: 'root',
            password: 'root1234',
            multipleStatements: true
        });

        console.log('Connected to MySQL server.');

        // Read schema.sql
        const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf-8');

        await connection.query(schema);
        console.log('Database and tables created successfully.');

        await connection.end();
        process.exit(0);
    } catch (err) {
        console.error('Error setting up database:', err.message);
        process.exit(1);
    }
}

setup();
