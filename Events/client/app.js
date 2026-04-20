const API_BASE = 'http://localhost:5000/api';
let currentUser = null;
let currentEvents = [];
let notificationInterval = null;

// DOM Elements
const loginView = document.getElementById('login-view');
const dashView = document.getElementById('dashboard-view');
const loginForm = document.getElementById('login-form');
const navItems = document.querySelectorAll('.nav-item');
const contentSections = document.querySelectorAll('.content-section');
const pageTitle = document.getElementById('page-title');

// On Load
document.addEventListener('DOMContentLoaded', () => {
    checkAuth();
    setupEventListeners();
});

function checkAuth() {
    const savedUser = sessionStorage.getItem('redbot_user');
    if (savedUser) {
        currentUser = JSON.parse(savedUser);
        showDashboard();
    } else {
        currentUser = null;
        showLogin();
    }
}

function showLogin() {
    loginView.classList.remove('hidden');
    dashView.classList.add('hidden');
}

function showDashboard() {
    loginView.classList.add('hidden');
    dashView.classList.remove('hidden');

    // Update User Info
    document.getElementById('current-user-name').textContent = currentUser.full_name;
    document.getElementById('current-user-role').textContent = currentUser.role;
    document.getElementById('profile-name').innerHTML = currentUser.full_name;
    document.getElementById('profile-role').innerHTML = currentUser.role;

    // Admin Specific features
    if (currentUser.role === 'admin') {
        document.querySelectorAll('.admin-only').forEach(el => el.classList.remove('hidden'));
        loadUsersForDropdown();
    } else {
        document.querySelectorAll('.admin-only').forEach(el => el.classList.add('hidden'));
    }

    // Load initial data
    loadEvents();
    loadPolls();
    initNotifications();

    // Default route
    navigateTo('home-section', 'Home');
}

// Global Event Listeners
function setupEventListeners() {
    // Login
    loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const user = document.getElementById('login-username').value;
        const pass = document.getElementById('login-password').value;

        try {
            const res = await fetch(`${API_BASE}/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username: user, password: pass })
            });
            const data = await res.json();

            if (data.success) {
                sessionStorage.setItem('redbot_user', JSON.stringify(data.user));
                currentUser = data.user;
                showToast('Login successful', 'success');
                showDashboard();
            } else {
                showToast(data.message || 'Login failed', 'error');
            }
        } catch (err) {
            console.error(err);
            showToast('Network error', 'error');
        }
    });

    // Logout
    document.getElementById('btn-logout').addEventListener('click', () => {
        sessionStorage.removeItem('redbot_user'); // Original key
        localStorage.removeItem('token'); // Keep cleanup for legacy keys just in case
        localStorage.removeItem('user'); 
        currentUser = null;
        if (notificationInterval) {
            clearInterval(notificationInterval);
            notificationInterval = null;
        }
        showLogin();
    });

    // Profile target
    document.getElementById('profile-trigger').addEventListener('click', () => {
        navigateTo('profile-section', 'Profile');
    });

    // Navigation
    navItems.forEach(item => {
        item.addEventListener('click', (e) => {
            const target = e.currentTarget.getAttribute('data-target');
            const title = e.currentTarget.textContent.trim();
            navigateTo(target, title);
        });
    });

    // Modals
    setupModals();
}

function navigateTo(targetId, title) {
    navItems.forEach(item => item.classList.remove('active'));
    document.querySelectorAll(`.nav-item[data-target="${targetId}"]`).forEach(item => item.classList.add('active'));

    contentSections.forEach(section => {
        section.classList.add('hidden');
        if (section.id === targetId) section.classList.remove('hidden');
    });

    pageTitle.textContent = title;

    // Refresh specific section data if needed
    if (targetId === 'ongoing-section' || targetId === 'upcoming-section' || targetId === 'history-section') {
        loadEvents();
    }
    if (targetId === 'home-section') {
        loadPolls();
    }
    if (targetId === 'leaderboard-section') {
        renderLeaderboardSelect();
    }
}

// ----- DATA FETCHING -----
async function loadEvents() {
    try {
        const res = await fetch(`${API_BASE}/events`);
        const data = await res.json();
        if (data.success) {
            currentEvents = data.events;
            renderEvents();
        }
    } catch (err) {
        console.error(err);
    }
}

async function loadPolls() {
    try {
        const res = await fetch(`${API_BASE}/polls?user_id=${currentUser?.id || ''}`);
        const data = await res.json();
        if (data.success) {
            renderPolls(data.polls);
        }
    } catch (err) {
        console.error(err);
    }
}

async function loadUsersForDropdown() {
    try {
        const res = await fetch(`${API_BASE}/users`);
        const data = await res.json();
        if (data.success) {
            const select = document.getElementById('event-participants');
            select.innerHTML = '';
            data.users.forEach(u => {
                if (u.id !== currentUser.id) { // Usually don't add yourself
                    const opt = document.createElement('option');
                    opt.value = u.id;
                    opt.textContent = `${u.full_name} (${u.role})`;
                    select.appendChild(opt);
                }
            });
        }
    } catch (err) {
        console.error(err);
    }
}

// ----- RENDERING -----
function renderEvents() {
    const ongoingList = document.getElementById('ongoing-events-list');
    const upcomingList = document.getElementById('upcoming-events-list');
    const historyList = document.getElementById('history-events-list');

    let ongoingHtml = '';
    let upcomingHtml = '';
    let historyHtml = '';

    currentEvents.forEach(e => {
        const date = new Date(e.event_date).toLocaleDateString();
        let adminActions = '';
        if (currentUser.role === 'admin' && e.status !== 'completed') {
            adminActions += `<button class="btn-primary" style="padding: 8px 16px; font-size: 0.85rem; background: transparent; color: var(--primary-red); border: 1px solid var(--primary-red);" onclick="deleteEvent(${e.id})"><i class="fas fa-trash-alt"></i> Delete</button> `;
        }
        
        let checkboxHtml = '';
        if (currentUser.role === 'admin' && e.status === 'completed') {
            checkboxHtml = `<input type="checkbox" class="bulk-delete-checkbox" value="${e.id}">`;
        }

        if (e.status === 'completed') {
            const photoBtn = currentUser.role === 'admin' ? `<button class="btn-primary" style="padding: 8px 16px; font-size: 0.85rem;" onclick="openPhotoUpload(${e.id})"><i class="fas fa-camera"></i> Upload Photo</button>` : '';
            
            adminActions += `
                <button class="btn-primary" style="padding: 8px 16px; font-size: 0.85rem; background: #333;" onclick="viewEventPhotos(${e.id})"><i class="fas fa-images"></i> View Gallery</button>
                ${photoBtn}
            `;
        }

        const card = `
            <div class="glass-card event-card">
                <div class="event-header">
                    <div>
                        <h3 style="margin-bottom: 5px;">${e.title}</h3>
                        <div style="font-size: 0.85rem; color: var(--text-muted);">
                            <i class="far fa-calendar-alt"></i> ${date}
                        </div>
                    </div>
                    <div style="display: flex; align-items: center; gap: 15px;">
                        <span class="event-type-badge">${e.status} ${e.type}</span>
                        ${checkboxHtml}
                    </div>
                </div>
                <p style="color: var(--text-muted); font-size: 0.95rem; margin-top: 5px;">${e.description || 'No description provided.'}</p>
                <div style="margin-top: 15px; display: flex; justify-content: space-between; align-items: center;">
                    <div style="font-weight: bold; color: var(--primary-red);">
                        Budget: Rs. ${e.total_budget}
                    </div>
                    <div style="display: flex; gap: 10px;">
                        ${adminActions}
                        <button class="btn-primary" style="padding: 8px 16px; font-size: 0.85rem;" onclick="viewEventDetails(${e.id})">
                            View Details
                        </button>
                    </div>
                </div>
                <div id="gallery-${e.id}" style="margin-top: 15px; display: none; gap: 10px; flex-wrap: wrap;"></div>
            </div>
        `;

        if (e.status === 'ongoing') ongoingHtml += card;
        else if (e.status === 'upcoming') upcomingHtml += card;
        else if (e.status === 'completed') historyHtml += card;
    });

    if (ongoingHtml) ongoingList.innerHTML = ongoingHtml;
    if (upcomingHtml) upcomingList.innerHTML = upcomingHtml;
    if (historyHtml) historyList.innerHTML = historyHtml;

    // Reset history selection UI if admin
    if (currentUser?.role === 'admin') {
        const selectAllBtn = document.getElementById('history-select-all');
        if (selectAllBtn) selectAllBtn.checked = false;
        const eventsList = document.getElementById('history-events-list');
        const footerActions = document.getElementById('history-footer-actions');
        if (eventsList) eventsList.classList.remove('history-selection-active');
        if (footerActions) footerActions.classList.add('hidden');
    }
}

function renderPolls(polls) {
    const container = document.getElementById('active-polls-container');
    if (!polls || polls.length === 0) {
        container.innerHTML = '';
        return;
    }

    let html = '<h3 style="margin-bottom: 20px; border-bottom: 1px solid var(--border-color); padding-bottom: 10px;">Active Polls</h3>';

    polls.forEach(poll => {
        let optionsHtml = '';
        poll.options.forEach(opt => {
            const isChecked = opt.my_vote ? 'checked' : '';
            const highlightStyle = opt.my_vote ? 'background: rgba(229, 9, 20, 0.15); border: 1px solid var(--primary-red);' : 'background: rgba(0,0,0,0.03);';

            optionsHtml += `
                <label style="${highlightStyle} padding: 12px; border-radius: 8px; margin-bottom: 10px; cursor: pointer; display: flex; justify-content: space-between; transition: all 0.3s; align-items: center;">
                    <div style="display: flex; align-items: center; gap: 10px;">
                        <input type="radio" name="poll_${poll.id}" value="${opt.id}" ${isChecked} onchange="votePoll(${poll.id}, ${opt.id})" style="cursor: pointer; transform: scale(1.2);">
                        <span style="${opt.my_vote ? 'font-weight:bold;' : ''}">${opt.option_text}</span>
                    </div>
                    <span style="color: var(--primary-red); font-weight: bold;">${opt.vote_count} votes</span>
                </label>
            `;
        });

        let adminAction = '';
        if (currentUser && currentUser.role === 'admin') {
            adminAction = `<button class="btn-primary" style="margin-top: 10px; flex: 1; background: transparent; color: var(--primary-red); border: 1px solid var(--primary-red);" onclick="deletePoll(${poll.id})"><i class="fas fa-trash-alt"></i> Delete Poll</button>`;
        }

        let meetingAction = '';
        if (poll.meeting_link) {
            meetingAction = `<a href="${poll.meeting_link}" target="_blank" class="btn-primary" style="margin-top: 10px; flex: 1; text-align: center; text-decoration: none; display: inline-block; background: #2ecc71; border: none;"><i class="fas fa-video"></i> Join Meeting</a>`;
        }

        html += `
            <div class="glass-card mb-4" style="border-left: 4px solid var(--primary-red);">
                <h4 style="margin-bottom: 15px;"><i class="fas fa-question-circle" style="color: var(--primary-red);"></i> ${poll.question}</h4>
                <div class="poll-options">
                    ${optionsHtml}
                </div>
                <div style="display: flex; gap: 10px;">
                    ${meetingAction}
                    ${adminAction}
                </div>
            </div>
        `;
    });

    container.innerHTML = html;
}

// ----- EVENT ACTIONS -----
async function deletePoll(pollId) {
    if (!confirm('Are you sure you want to delete this poll? This action cannot be undone.')) return;

    try {
        const res = await fetch(`${API_BASE}/polls/${pollId}`, {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ admin_id: currentUser.id })
        });
        const data = await res.json();
        if (data.success) {
            showToast('Poll deleted successfully.', 'success');
            loadPolls();
        } else {
            showToast(data.message, 'error');
        }
    } catch (err) {
        console.error(err);
        showToast('Error deleting poll.', 'error');
    }
}

async function deleteEvent(eventId) {
    if (!confirm('Are you sure you want to delete this event? This action cannot be undone.')) return;

    try {
        const res = await fetch(`${API_BASE}/events/${eventId}`, {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ admin_id: currentUser.id })
        });
        const data = await res.json();
        if (data.success) {
            showToast('Event deleted successfully.', 'success');
            loadEvents();
        } else {
            showToast(data.message, 'error');
        }
    } catch (err) {
        console.error(err);
        showToast('Error deleting event.', 'error');
    }
}

async function viewEventDetails(eventId) {
    try {
        const res = await fetch(`${API_BASE}/events/${eventId}/participants/${currentUser.id}`);
        const data = await res.json();

        if (currentUser.role === 'admin') {
            navigateTo('leaderboard-section', 'Leaderboard');
            document.getElementById('leaderboard-event-select').value = eventId;
            loadLeaderboardData();
        } else {
            if (data.participant) {
                const p = data.participant;
                if (p.payment_status === 'pending') {
                    // Redirect to payment gateway section instead of a modal
                    document.getElementById('gateway-event-id').value = eventId;
                    document.getElementById('gateway-amount-due').value = p.amount_due;
                    document.getElementById('gateway-amount-display').textContent = p.amount_due;
                    navigateTo('payment-gateway-section', 'Secure Checkout');
                } else {
                    showToast('You have already paid for this event.', 'success');
                }
            } else {
                showToast('You are not a participant in this event.', 'error');
            }
        }
    } catch (err) {
        console.error(err);
    }
}

function openPhotoUpload(eventId) {
    document.getElementById('photo-event-id').value = eventId;
    openModal('add-photo-modal');
}

async function viewEventPhotos(eventId) {
    const gallery = document.getElementById(`gallery-${eventId}`);
    if (gallery.style.display === 'flex') {
        gallery.style.display = 'none';
        return;
    }

    try {
        const res = await fetch(`${API_BASE}/events/${eventId}/photos`);
        const data = await res.json();

        if (data.success && data.photos.length > 0) {
            gallery.innerHTML = data.photos.map(p => `<img src="http://localhost:5000${p.photo_url}" style="width: 150px; height: 100px; object-fit: cover; border-radius: 8px; border: 2px solid var(--border-color);">`).join('');
            gallery.style.display = 'flex';
        } else {
            showToast('No photos uploaded for this event yet.', 'info');
        }
    } catch (err) {
        console.error(err);
    }
}

// votePoll handles the direct auto-submit click
async function votePoll(pollId, optionId) {
    try {
        const res = await fetch(`${API_BASE}/polls/vote`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ poll_id: pollId, option_id: optionId, user_id: currentUser.id })
        });
        const data = await res.json();
        if (data.success) {
            showToast(data.message, 'success');
            loadPolls();
        } else {
            showToast(data.message, 'error');
        }
    } catch (err) {
        console.error(err);
    }
}

// ----- ADMIN ACTIONS -----
function setupModals() {
    // Open Modals
    document.getElementById('btn-add-event')?.addEventListener('click', () => {
        document.getElementById('add-event-form').reset();
        openModal('add-event-modal');
    });

    document.getElementById('btn-add-poll')?.addEventListener('click', () => {
        document.getElementById('add-poll-form').reset();
        openModal('add-poll-modal');
    });

    // Close Modals
    document.querySelectorAll('[data-close]').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const modalId = e.currentTarget.getAttribute('data-close');
            closeModal(modalId);
        });
    });

    // Generate AI Description
    document.getElementById('btn-generate-ai')?.addEventListener('click', async (e) => {
        const title = document.getElementById('event-title').value;
        const type = document.getElementById('event-type').value;

        if (!title || !type) {
            return showToast('Please enter a Title and Type first to generate an AI description!', 'error');
        }

        const btn = e.currentTarget;
        const originalText = btn.innerHTML;
        btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Generating...';
        btn.disabled = true;

        try {
            const res = await fetch(`${API_BASE}/generate-description`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ title, type })
            });
            const data = await res.json();

            if (data.success) {
                document.getElementById('event-desc').value = data.description;
                showToast('AI Description Generated!', 'success');
            } else {
                showToast(data.message || 'Error generating description', 'error');
            }
        } catch (err) {
            console.error(err);
            showToast('Network error connecting to AI', 'error');
        } finally {
            btn.innerHTML = originalText;
            btn.disabled = false;
        }
    });

    // Add Event Submit
    document.getElementById('add-event-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const title = document.getElementById('event-title').value;
        const type = document.getElementById('event-type').value;
        const event_date = document.getElementById('event-date').value;
        const total_budget = document.getElementById('event-budget').value;
        const payment_deadline = document.getElementById('event-payment-deadline').value;
        const description = document.getElementById('event-desc').value;

        const selectOptions = document.getElementById('event-participants').selectedOptions;
        const participants = Array.from(selectOptions).map(opt => parseInt(opt.value));

        try {
            const res = await fetch(`${API_BASE}/events`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ title, type, event_date, total_budget, description, payment_deadline, participants, created_by: currentUser.id })
            });
            const data = await res.json();
            if (data.success) {
                showToast('Event created successfully', 'success');
                closeModal('add-event-modal');
                loadEvents();
            }
        } catch (err) {
            console.error(err);
        }
    });

    // Add Poll Submit
    document.getElementById('add-poll-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const question = document.getElementById('poll-question').value;
        const meeting_link = document.getElementById('poll-meeting-link').value;
        const opt1 = document.getElementById('poll-opt-1').value;
        const opt2 = document.getElementById('poll-opt-2').value;
        const opt3 = document.getElementById('poll-opt-3').value;

        const options = [opt1, opt2];
        if (opt3) options.push(opt3);

        try {
            const res = await fetch(`${API_BASE}/polls`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ question, options, meeting_link, admin_id: currentUser.id })
            });
            const data = await res.json();
            if (data.success) {
                showToast('Poll created successfully', 'success');
                closeModal('add-poll-modal');
                loadPolls();
            }
        } catch (err) {
            console.error(err);
        }
    });

    // Gateway Payment Submit
    document.getElementById('gateway-payment-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const eventId = document.getElementById('gateway-event-id').value;
        const amountDue = document.getElementById('gateway-amount-due').value;
        const fileInput = document.getElementById('gateway-screenshot');

        if (!fileInput.files[0]) {
            return showToast('Please upload a payment screenshot first!', 'error');
        }

        // Simulate some loading time for realism
        const btn = e.submitter;
        const originalText = btn.innerHTML;
        btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Processing...';
        btn.disabled = true;

        const formData = new FormData();
        formData.append('event_id', eventId);
        formData.append('user_id', currentUser.id);
        formData.append('amount', amountDue);
        formData.append('payment_proof', fileInput.files[0]);

        setTimeout(async () => {
            try {
                const res = await fetch(`${API_BASE}/payment/pay-online`, {
                    method: 'POST',
                    body: formData
                });
                const data = await res.json();

                btn.innerHTML = originalText;
                btn.disabled = false;

                if (data.success) {
                    showToast('Payment Processing Successful!', 'success');
                    // Reset form and go back to ongoing events
                    e.target.reset();
                    navigateTo('ongoing-section', 'Ongoing Events');
                } else {
                    showToast(data.message, 'error');
                }
            } catch (err) {
                console.error(err);
                btn.innerHTML = originalText;
                btn.disabled = false;
            }
        }, 1500); // 1.5 second simulated delay
    });

    // Event Photo Upload Submit
    document.getElementById('add-photo-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const eventId = document.getElementById('photo-event-id').value;
        const fileInput = document.getElementById('event-photo-file');

        if (!fileInput.files[0]) return showToast('Please select a photo', 'error');

        const formData = new FormData();
        formData.append('photo', fileInput.files[0]);

        try {
            const res = await fetch(`${API_BASE}/events/${eventId}/photos`, {
                method: 'POST',
                body: formData
            });
            const data = await res.json();
            if (data.success) {
                showToast('Photo uploaded to Event History!', 'success');
                closeModal('add-photo-modal');
                // Refresh history view photos
                loadEvents();
            } else {
                showToast(data.message, 'error');
            }
        } catch (err) {
            console.error(err);
        }
    });
}

function openModal(id) {
    document.getElementById(id).classList.add('active');
}

function closeModal(id) {
    document.getElementById(id).classList.remove('active');
}

// ----- LEADERBOARD -----
function renderLeaderboardSelect() {
    const select = document.getElementById('leaderboard-event-select');
    select.innerHTML = '<option value="">Select an event...</option>';
    currentEvents.forEach(e => {
        const opt = document.createElement('option');
        opt.value = e.id;
        opt.textContent = `${e.title} (${e.status})`;
        select.appendChild(opt);
    });

    select.addEventListener('change', loadLeaderboardData);
}

async function loadLeaderboardData() {
    const eventId = document.getElementById('leaderboard-event-select').value;
    const container = document.getElementById('leaderboard-data-container');

    if (!eventId) {
        container.classList.add('hidden');
        return;
    }

    try {
        const res = await fetch(`${API_BASE}/leaderboard/${eventId}`);
        const data = await res.json();

        if (data.success) {
            container.classList.remove('hidden');
            let html = `
                <div style="display: flex; gap: 20px; margin-bottom: 20px;">
                    <div class="glass-card" style="flex: 1; text-align: center; border-color: #2ecc71;">
                        <h4 style="color: var(--text-muted);">Total Collected</h4>
                        <h2 style="color: #2ecc71;">Rs. ${data.total_collected.toFixed(2)}</h2>
                    </div>
                    <div class="glass-card" style="flex: 1; text-align: center; border-color: #f1c40f;">
                        <h4 style="color: var(--text-muted);">Pending Amount</h4>
                        <h2 style="color: #f1c40f;">Rs. ${data.pending_amount.toFixed(2)}</h2>
                    </div>
                    <div class="glass-card" style="flex: 1; display:flex; align-items:center; justify-content:center;">
                        <button class="btn-primary" onclick="downloadPDF(${eventId})"><i class="fas fa-download"></i> Download PDF</button>
                    </div>
                </div>
            `;

            // Pending List (Needs Action to confirm)
            if (data.pending_list.length > 0) {
                html += `<h3 style="margin-bottom: 15px; color: #f1c40f;">Pending Payments</h3><div class="glass-card table-wrapper mb-4"><table><thead><tr><th>User</th><th>Amount Due</th><th>Screenshot</th></tr></thead><tbody>`;
                data.pending_list.forEach(p => {
                    const proofHtml = p.screenshot_url
                        ? `<a href="http://localhost:5000${p.screenshot_url}" target="_blank" style="color: #3498db; text-decoration: underline;"><i class="fas fa-image"></i> View Proof</a>`
                        : `<span style="color: var(--text-muted); font-size: 0.8rem;">Pending Upload</span>`;

                    html += `<tr>
                        <td>${p.full_name} (${p.username})</td>
                        <td>Rs. ${p.amount_due}</td>
                        <td>${proofHtml}</td>
                    </tr>`;
                });
                html += `</tbody></table></div>`;
            }

            // Paid List
            if (data.paid_list.length > 0) {
                html += `<h3 style="margin-bottom: 15px; color: #2ecc71;">Confirmed Payments</h3><div class="glass-card table-wrapper"><table><thead><tr><th>User</th><th>Amount Paid</th><th>Screenshot</th><th>Status</th></tr></thead><tbody>`;
                data.paid_list.forEach(p => {
                    const proofHtml = p.screenshot_url
                        ? `<a href="http://localhost:5000${p.screenshot_url}" target="_blank" style="color: #3498db; text-decoration: underline;"><i class="fas fa-image"></i> View Proof</a>`
                        : `-`;

                    html += `<tr>
                        <td>${p.full_name}</td>
                        <td style="color: #2ecc71;">Rs. ${p.amount_paid}</td>
                        <td>${proofHtml}</td>
                        <td style="color: #2ecc71; font-weight: bold;"><i class="fas fa-check-circle"></i> Paid</td>
                    </tr>`;
                });
                html += `</tbody></table></div>`;
            }

            container.innerHTML = html;
        }
    } catch (err) {
        console.error(err);
    }
}

function downloadPDF(eventId) {
    window.open(`${API_BASE}/leaderboard/${eventId}/download`, '_blank');
}

// ----- UTILS -----
function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    const color = type === 'success' ? '#2ecc71' : (type === 'error' ? '#e74c3c' : '#3498db');

    toast.style.background = 'rgba(26,26,26,0.95)';
    toast.style.color = '#fff';
    toast.style.padding = '12px 20px';
    toast.style.borderRadius = '8px';
    toast.style.borderLeft = `4px solid ${color}`;
    toast.style.boxShadow = '0 5px 15px rgba(0,0,0,0.5)';
    toast.style.display = 'flex';
    toast.style.alignItems = 'center';
    toast.style.gap = '10px';
    toast.style.animation = 'fadeUp 0.3s forwards';

    toast.innerHTML = `<i class="fas fa-${type === 'success' ? 'check-circle' : 'exclamation-circle'}" style="color:${color};"></i> ${message}`;

    container.appendChild(toast);

    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateY(10px)';
        toast.style.transition = 'all 0.3s';
        setTimeout(() => toast.remove(), 300);
    }, 4000);
}

// ----- NOTIFICATIONS (Real-Time Polling) -----
function initNotifications() {
    if (notificationInterval) clearInterval(notificationInterval);
    fetchNotifications();
    notificationInterval = setInterval(fetchNotifications, 5000);
    // Setup Bell Click Toggle moved to global setupEventListeners
}

async function fetchNotifications() {
    if (!currentUser) return;
    try {
        const res = await fetch(`${API_BASE}/notifications/${currentUser.id}`);
        const data = await res.json();
        if (data.success) {
            renderNotifications(data.notifications);
        }
    } catch (err) {
        console.error('Error fetching notifications:', err);
    }
}

function renderNotifications(notifications) {
    const badge = document.getElementById('notification-badge');
    const list = document.getElementById('notification-list');

    const unreadCount = notifications.filter(n => !n.is_read).length;

    if (unreadCount > 0) {
        badge.textContent = unreadCount;
        badge.classList.remove('hidden');
    } else {
        badge.classList.add('hidden');
    }

    if (notifications.length === 0) {
        list.innerHTML = '<div style="padding: 10px; text-align: center; color: var(--text-muted); font-size: 0.9rem;">No new notifications</div>';
        return;
    }

    list.innerHTML = notifications.map(n => `
        <div style="padding: 12px 15px; border-bottom: 1px solid rgba(255,255,255,0.05); display: flex; align-items: flex-start; gap: 10px; background: ${n.is_read ? 'transparent' : 'rgba(230,0,0,0.1)'}; transition: background 0.2s;">
            <div style="color: ${n.is_read ? 'var(--text-muted)' : 'var(--primary-red)'}; margin-top: 2px;">
                ${getIconForNotification(n.type)}
            </div>
            <div style="flex: 1;">
                <div style="font-size: 0.9rem; color: ${n.is_read ? 'var(--text-light)' : '#fff'}; line-height: 1.3;">
                    ${n.message}
                </div>
                <div style="font-size: 0.75rem; color: var(--text-muted); margin-top: 5px;">
                    ${new Date(n.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </div>
            </div>
        </div>
    `).join('');
}

async function markNotificationsRead() {
    if (!currentUser) return;
    try {
        await fetch(`${API_BASE}/notifications/${currentUser.id}/read`, { method: 'POST' });
        fetchNotifications();
    } catch (err) {
        console.error(err);
    }
}

function getIconForNotification(type) {
    switch (type) {
        case 'event_invite': return '<i class="fas fa-calendar-plus"></i>';
        case 'poll_created': return '<i class="fas fa-poll"></i>';
        case 'payment_reminder': return '<i class="fas fa-exclamation-circle"></i>';
        default: return '<i class="fas fa-bell"></i>';
    }
}

// ----- BULK DELETE HISTORY -----
function toggleHistorySelectionMode(source) {
    const list = document.getElementById('history-events-list');
    const footer = document.getElementById('history-footer-actions');
    const checkboxes = document.querySelectorAll('.bulk-delete-checkbox');
    
    if (source.checked) {
        list.classList.add('history-selection-active');
        footer.classList.remove('hidden');
        checkboxes.forEach(cb => cb.checked = true);
    } else {
        list.classList.remove('history-selection-active');
        footer.classList.add('hidden');
        checkboxes.forEach(cb => cb.checked = false);
    }
}

async function bulkDeleteHistoryEvents() {
    const checked = document.querySelectorAll('.bulk-delete-checkbox:checked');
    const ids = Array.from(checked).map(cb => parseInt(cb.value));

    if (ids.length === 0) {
        return showToast('No events selected.', 'info');
    }

    if (!confirm(`Are you sure you want to delete ${ids.length} selected event(s)? This action cannot be undone.`)) {
        return;
    }

    try {
        const res = await fetch(`${API_BASE}/events/bulk-delete`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ event_ids: ids, admin_id: currentUser.id })
        });
        const data = await res.json();
        
        if (data.success) {
            showToast(data.message, 'success');
            loadEvents();
        } else {
            showToast(data.message, 'error');
        }
    } catch (err) {
        console.error(err);
        showToast('Network error during bulk delete', 'error');
    }
}
