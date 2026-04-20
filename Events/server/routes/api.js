const express = require('express');
const router = express.Router();
const multer = require('multer');
const PDFDocument = require('pdfkit');
const path = require('path');
const fs = require('fs');
const { GoogleGenAI } = require('@google/genai');

// Configure Multer for file uploads
const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        cb(null, path.join(__dirname, '../uploads'));
    },
    filename: function (req, file, cb) {
        cb(null, Date.now() + '-' + file.originalname);
    }
});
const upload = multer({ storage: storage });

// ----- LOGIN -----
router.post('/login', async (req, res) => {
    const { username, password } = req.body;
    try {
        const [rows] = await req.db.query('SELECT id, username, role, full_name FROM users WHERE username = ? AND password = ?', [username, password]);
        if (rows.length > 0) {
            res.json({ success: true, user: rows[0] });
        } else {
            res.status(401).json({ success: false, message: 'Invalid credentials' });
        }
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

// ----- GET ALL USERS (for generic dropdowns) -----
router.get('/users', async (req, res) => {
    try {
        const [rows] = await req.db.query('SELECT id, username, full_name, role FROM users');
        res.json({ success: true, users: rows });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

// ----- EVENTS -----
router.get('/events', async (req, res) => {
    try {
        const [events] = await req.db.query('SELECT * FROM events ORDER BY event_date DESC');

        // Dynamically update status based on current date
        const today = new Date();
        today.setHours(0, 0, 0, 0);

        for (let e of events) {
            const eDate = new Date(e.event_date);
            eDate.setHours(0, 0, 0, 0);

            if (eDate < today) {
                e.status = 'completed';
            } else if (eDate.getTime() === today.getTime()) {
                e.status = 'ongoing';
            } else {
                e.status = 'upcoming';
            }
        }

        res.json({ success: true, events });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

router.post('/events', async (req, res) => {
    const { title, type, event_date, total_budget, description, payment_deadline, created_by, participants } = req.body;
    try {
        await req.db.query('START TRANSACTION');

        // Insert event
        const [result] = await req.db.query(
            'INSERT INTO events (title, type, event_date, total_budget, description, payment_deadline, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [title, type, event_date, total_budget, description, payment_deadline || null, created_by]
        );
        const eventId = result.insertId;

        // Auto split budget
        // Auto split budget and create notifications
        if (participants && participants.length > 0) {
            const splitAmount = (total_budget / participants.length).toFixed(2);
            for (let userId of participants) {
                await req.db.query(
                    'INSERT INTO event_participants (event_id, user_id, amount_due) VALUES (?, ?, ?)',
                    [eventId, userId, splitAmount]
                );

                // Add Notification for invited user
                await req.db.query(
                    'INSERT INTO notifications (user_id, message, type) VALUES (?, ?, ?)',
                    [userId, `You have been invited to a new event: ${title}`, 'event_invite']
                );
            }
        }

        await req.db.query('COMMIT');
        res.json({ success: true, eventId });
    } catch (err) {
        await req.db.query('ROLLBACK');
        console.error("EVENT CREATION ERROR:", err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

router.delete('/events/:id', async (req, res) => {
    const eventId = req.params.id;
    const { admin_id } = req.body;

    try {
        // Verify Admin Privileges First
        const [adminCheck] = await req.db.query('SELECT role FROM users WHERE id = ?', [admin_id]);
        if (adminCheck.length === 0 || adminCheck[0].role !== 'admin') {
            return res.status(403).json({ success: false, message: 'Unauthorized. Only admins can delete events.' });
        }

        await req.db.query('START TRANSACTION');

        // Remove related participants, photos, and the event itself
        // (Assuming foreign keys with ON DELETE CASCADE aren't strictly guaranteed, clean up manually)
        await req.db.query('DELETE FROM event_participants WHERE event_id = ?', [eventId]);
        await req.db.query('DELETE FROM event_photos WHERE event_id = ?', [eventId]);
        await req.db.query('DELETE FROM events WHERE id = ?', [eventId]);

        await req.db.query('COMMIT');
        res.json({ success: true, message: 'Event successfully deleted.' });
    } catch (err) {
        await req.db.query('ROLLBACK');
        console.error(err);
        res.status(500).json({ success: false, message: 'Server error during deletion.' });
    }
});

router.get('/events/:id/history', async (req, res) => {
    const eventId = req.params.id;
    try {
        const [event] = await req.db.query('SELECT * FROM events WHERE id = ?', [eventId]);
        if (event.length === 0) return res.status(404).json({ success: false, message: 'Event not found' });

        const [participants] = await req.db.query('SELECT COUNT(*) as total FROM event_participants WHERE event_id = ?', [eventId]);

        const [collected] = await req.db.query('SELECT SUM(amount_paid) as total_collected FROM event_participants WHERE event_id = ?', [eventId]);

        res.json({
            success: true,
            event: event[0],
            total_participants: participants[0].total,
            total_collected: collected[0].total_collected || 0,
            contribution_per_person: participants[0].total > 0 ? (event[0].total_budget / participants[0].total).toFixed(2) : 0
        });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

router.get('/events/:eventId/participants/:userId', async (req, res) => {
    const { eventId, userId } = req.params;
    try {
        const [rows] = await req.db.query('SELECT * FROM event_participants WHERE event_id = ? AND user_id = ?', [eventId, userId]);
        if (rows.length > 0) {
            res.json({ success: true, participant: rows[0] });
        } else {
            res.json({ success: true, participant: null });
        }
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

// ----- PAYMENTS -----
router.post('/payment/pay-online', upload.single('payment_proof'), async (req, res) => {
    const { event_id, user_id, amount } = req.body;
    let screenshotUrl = null;
    if (req.file) {
        screenshotUrl = '/uploads/' + req.file.filename;
    } else {
        return res.status(400).json({ success: false, message: 'Screenshot is required.' });
    }

    try {
        // Update database with screenshot and set status to paid automatically
        await req.db.query(
            'UPDATE event_participants SET payment_status = ?, amount_paid = ?, screenshot_url = ? WHERE event_id = ? AND user_id = ?',
            ['paid', amount, screenshotUrl, event_id, user_id]
        );
        res.json({ success: true, message: 'Payment confirmed successfully!' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, message: 'Server error during payment submission' });
    }
});

router.post('/payment/confirm', async (req, res) => {
    const { event_id, user_id, amount_paid } = req.body;
    try {
        await req.db.query(
            'UPDATE event_participants SET payment_status = ?, amount_paid = ? WHERE event_id = ? AND user_id = ?',
            ['paid', amount_paid, event_id, user_id]
        );
        res.json({ success: true, message: 'Payment confirmed' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

// ----- LEADERBOARD -----
router.get('/leaderboard/:eventId', async (req, res) => {
    const eventId = req.params.eventId;
    try {
        const [participants] = await req.db.query(`
            SELECT ep.*, u.full_name, u.username 
            FROM event_participants ep 
            JOIN users u ON ep.user_id = u.id 
            WHERE ep.event_id = ?
        `, [eventId]);

        let total_collected = 0;
        let pending_amount = 0;
        const paid_list = [];
        const pending_list = [];

        participants.forEach(p => {
            if (p.payment_status === 'paid') {
                total_collected += parseFloat(p.amount_paid);
                paid_list.push(p);
            } else {
                pending_amount += parseFloat(p.amount_due);
                pending_list.push(p);
            }
        });

        res.json({
            success: true,
            total_collected,
            pending_amount,
            paid_list,
            pending_list
        });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

router.get('/leaderboard/:eventId/download', async (req, res) => {
    const eventId = req.params.eventId;
    try {
        const [event] = await req.db.query('SELECT title FROM events WHERE id = ?', [eventId]);
        if (event.length === 0) return res.status(404).send('Event not found');

        const [participants] = await req.db.query(`
            SELECT ep.*, u.full_name 
            FROM event_participants ep 
            JOIN users u ON ep.user_id = u.id 
            WHERE ep.event_id = ?
        `, [eventId]);

        const doc = new PDFDocument();
        let filename = `Leaderboard_${eventId}.pdf`;
        res.setHeader('Content-disposition', `attachment; filename="${filename}"`);
        res.setHeader('Content-type', 'application/pdf');

        doc.pipe(res);

        doc.fontSize(20).text(`Leaderboard: ${event[0].title}`, { align: 'center' });
        doc.moveDown();

        const paid = participants.filter(p => p.payment_status === 'paid');
        const pending = participants.filter(p => p.payment_status !== 'paid');

        doc.fontSize(16).text('Paid List:', { underline: true });
        paid.forEach(p => {
            doc.fontSize(12).text(`${p.full_name}: Rs.${p.amount_paid}`);
        });

        doc.moveDown();
        if (pending.length > 0) {
            doc.fontSize(16).text('Pending List:', { underline: true });
            pending.forEach(p => {
                doc.fontSize(12).text(`${p.full_name}: Rs.${p.amount_due} (Pending)`);
            });
        }

        doc.end();
    } catch (err) {
        console.error(err);
        res.status(500).send('Server Error generating PDF');
    }
});

// ----- POLLS -----
router.post('/polls', async (req, res) => {
    const { question, options, admin_id, meeting_link } = req.body;
    try {
        await req.db.query('START TRANSACTION');
        const [pollResult] = await req.db.query('INSERT INTO polls (question, created_by, meeting_link) VALUES (?, ?, ?)', [question, admin_id, meeting_link || null]);
        const pollId = pollResult.insertId;

        for (let opt of options) {
            if (opt.trim() !== '') {
                await req.db.query('INSERT INTO poll_options (poll_id, option_text) VALUES (?, ?)', [pollId, opt]);
            }
        }

        // Notify all users about the new poll (except the admin themselves)
        const [users] = await req.db.query('SELECT id FROM users WHERE id != ?', [admin_id]);
        for (let u of users) {
            await req.db.query(
                'INSERT INTO notifications (user_id, message, type) VALUES (?, ?, ?)',
                [u.id, `A new poll has been created: "${question}"`, 'poll_created']
            );
        }

        await req.db.query('COMMIT');
        res.json({ success: true, pollId });
    } catch (err) {
        await req.db.query('ROLLBACK');
        console.error(err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

router.get('/polls', async (req, res) => {
    const userId = req.query.user_id;
    try {
        // Only get polls from the last 24 hours
        const [polls] = await req.db.query('SELECT * FROM polls WHERE is_active = TRUE AND created_at >= NOW() - INTERVAL 24 HOUR ORDER BY created_at DESC');
        for (let poll of polls) {
            const [options] = await req.db.query('SELECT * FROM poll_options WHERE poll_id = ?', [poll.id]);
            for (let opt of options) {
                const [votes] = await req.db.query('SELECT COUNT(*) as vote_count FROM poll_votes WHERE option_id = ?', [opt.id]);
                opt.vote_count = votes[0].vote_count;

                // Check if CURRENT USER voted for this option
                let myVote = [];
                if (userId) {
                    [myVote] = await req.db.query('SELECT id FROM poll_votes WHERE option_id = ? AND user_id = ?', [opt.id, userId]);
                }
                opt.my_vote = myVote.length > 0;
            }
            poll.options = options;
        }
        res.json({ success: true, polls });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

router.delete('/polls/:id', async (req, res) => {
    const pollId = req.params.id;
    const { admin_id } = req.body;

    try {
        const [adminCheck] = await req.db.query('SELECT role FROM users WHERE id = ?', [admin_id]);
        if (adminCheck.length === 0 || adminCheck[0].role !== 'admin') {
            return res.status(403).json({ success: false, message: 'Unauthorized. Only admins can delete polls.' });
        }

        await req.db.query('START TRANSACTION');
        await req.db.query('DELETE FROM poll_votes WHERE poll_id = ?', [pollId]);
        await req.db.query('DELETE FROM poll_options WHERE poll_id = ?', [pollId]);
        await req.db.query('DELETE FROM polls WHERE id = ?', [pollId]);
        await req.db.query('COMMIT');

        res.json({ success: true, message: 'Poll successfully deleted.' });
    } catch (err) {
        await req.db.query('ROLLBACK');
        console.error(err);
        res.status(500).json({ success: false, message: 'Server error during deletion.' });
    }
});

router.post('/polls/vote', async (req, res) => {
    const { poll_id, option_id, user_id } = req.body;
    try {
        // Check if user already voted on this poll
        const [existing] = await req.db.query('SELECT id, option_id FROM poll_votes WHERE poll_id = ? AND user_id = ?', [poll_id, user_id]);

        if (existing.length > 0) {
            // If they clicked the exact same option they already voted for, DESELECT it
            if (existing[0].option_id === parseInt(option_id)) {
                await req.db.query('DELETE FROM poll_votes WHERE id = ?', [existing[0].id]);
                return res.json({ success: true, message: 'Vote removed.' });
            } else {
                // Otherwise, change their vote to the new option
                await req.db.query('UPDATE poll_votes SET option_id = ? WHERE id = ?', [option_id, existing[0].id]);
                return res.json({ success: true, message: 'Vote updated successfully!' });
            }
        } else {
            // First time voting on this poll
            await req.db.query('INSERT INTO poll_votes (poll_id, option_id, user_id) VALUES (?, ?, ?)', [poll_id, option_id, user_id]);
            res.json({ success: true, message: 'Vote recorded successfully!' });
        }
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

// ----- EVENT PHOTOS (HISTORY) -----
router.post('/events/:id/photos', upload.single('photo'), async (req, res) => {
    const eventId = req.params.id;
    const fileUrl = req.file ? `/uploads/${req.file.filename}` : null;
    if (!fileUrl) return res.status(400).json({ success: false, message: 'No file uploaded' });

    try {
        await req.db.query('INSERT INTO event_photos (event_id, photo_url) VALUES (?, ?)', [eventId, fileUrl]);
        res.json({ success: true, message: 'Photo uploaded successfully', url: fileUrl });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

router.get('/events/:id/photos', async (req, res) => {
    const eventId = req.params.id;
    try {
        const [photos] = await req.db.query('SELECT * FROM event_photos WHERE event_id = ?', [eventId]);
        res.json({ success: true, photos });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, message: 'Server error' });
    }
});

// ----- NOTIFICATIONS (Phase 8) -----
router.get('/notifications/:userId', async (req, res) => {
    try {
        const [notifications] = await req.db.query(
            'SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50',
            [req.params.userId]
        );
        res.json({ success: true, notifications });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, message: 'Server error fetching notifications' });
    }
});

router.post('/notifications/:userId/read', async (req, res) => {
    try {
        await req.db.query('UPDATE notifications SET is_read = TRUE WHERE user_id = ? AND is_read = FALSE', [req.params.userId]);
        res.json({ success: true });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, message: 'Server error updating notifications' });
    }
});

// ----- AI DESCRIPTION GENERATOR (Phase 9) -----
router.post('/generate-description', async (req, res) => {
    const { title, type } = req.body;

    if (!process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEY === 'your_api_key_here') {
        return res.json({
            success: true,
            description: "Hey team! Join us for a fun and exciting event. (Note: Please add your Gemini API Key in the server/.env file to auto-generate creative descriptions!)"
        });
    }

    try {
        const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
        const prompt = `Write a short, engaging, and professional 3-sentence invitation description for a company event. The event title is "${title}" and the event type is "${type}". It should sound enthusiastic but suitable for a corporate team setting. Do not include placeholders like [Date] or [Time]. Just write the description paragraph.`;

        const response = await ai.models.generateContent({
            model: 'gemini-2.5-flash',
            contents: prompt,
        });

        res.json({ success: true, description: response.text });
    } catch (err) {
        console.error("AI Generation Error:", err);
        res.status(500).json({ success: false, message: err.message, stack: err.stack });
    }
});

module.exports = router;
