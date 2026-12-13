
function managerInitials(name) {
    const words = String(name || '').trim().split(/\s+/).filter(Boolean);
    return words.length ? Array.from(words[0])[0].toLocaleUpperCase() + (words.length > 1 ? Array.from(words[words.length - 1])[0].toLocaleUpperCase() : '') : 'M';
}
function updateManagerMenuIdentity(name) {
    document.getElementById('managerAvatarInitials').textContent = managerInitials(name);
    document.getElementById('managerMenuName').textContent = name || 'Manager';
    document.getElementById('managerMenuButton').setAttribute('aria-label', `Account menu for ${name || 'Manager'}`);
}
function setManagerMenuOpen(open, restoreFocus = false) {
    const button = document.getElementById('managerMenuButton'), menu = document.getElementById('managerAccountMenu');
    menu.hidden = !open; button.setAttribute('aria-expanded', String(open));
    if (open) document.getElementById('managerProfileMenuItem').focus();
    else if (restoreFocus) button.focus();
}
async function managerProfileRequest(method = 'GET', payload) {
    const token = localStorage.getItem('token');
    if (!token) throw new Error('Please sign in again to access your profile.');
    const response = await fetch('/api/manager/profile', { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, ...(payload ? { body: JSON.stringify(payload) } : {}) });
    const data = await response.json();
    if (!response.ok) throw new Error(response.status === 401 ? 'Your session expired. Please sign in again to edit your profile.' : data.error || 'Unable to update profile.');
    return data.manager;
}
function initializeManagerAccountMenu() {
    const container = document.getElementById('managerAccount'), trigger = document.getElementById('managerMenuButton'), menu = document.getElementById('managerAccountMenu');
    if (!container || container.dataset.bound) return; container.dataset.bound = 'true';
    updateManagerMenuIdentity(localStorage.getItem('managerName') || localStorage.getItem('userName') || '');
    trigger.addEventListener('click', () => setManagerMenuOpen(menu.hidden));
    trigger.addEventListener('keydown', event => { if (event.key === 'ArrowDown') { event.preventDefault(); setManagerMenuOpen(true); } });
    document.getElementById('managerProfileMenuItem').addEventListener('click', openManagerProfileSettings);
    document.addEventListener('pointerdown', event => { if (!container.contains(event.target)) setManagerMenuOpen(false); });
    // iOS Safari blurs without focusing tapped buttons (relatedTarget is null); outside taps are handled by pointerdown.
    container.addEventListener('focusout', event => { if (event.relatedTarget && !container.contains(event.relatedTarget)) setManagerMenuOpen(false); });
    menu.addEventListener('keydown', event => {
        const items = Array.from(menu.querySelectorAll('[role=menuitem]'));
        if (event.key === 'Escape') { event.preventDefault(); setManagerMenuOpen(false, true); }
        else if (['ArrowDown','ArrowUp','Home','End'].includes(event.key)) {
            event.preventDefault(); const index = items.indexOf(document.activeElement);
            items[event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
        }
    });
    document.getElementById('managerProfileForm').addEventListener('submit', async event => {
        event.preventDefault(); const save = document.getElementById('managerProfileSave'); if (save.disabled) return;
        const name = document.getElementById('managerProfileName').value.trim(); if (!name) return;
        save.disabled = true; const error = document.getElementById('managerProfileError'); error.textContent = '';
        try { const manager = await managerProfileRequest('PUT', { name }); localStorage.setItem('managerName', manager.name); updateManagerMenuIdentity(manager.name); setPortfolioWelcomeText(); showNotification('Profile updated', 'success'); }
        catch (err) { error.textContent = err.message; }
        finally { save.disabled = false; }
    });
    window.addEventListener('storage', event => { if (event.key === 'managerName') updateManagerMenuIdentity(event.newValue); });
}
document.addEventListener('DOMContentLoaded', initializeManagerAccountMenu);
function closeManagerProfileContainer() {
    document.body.classList.remove('manager-profile-active');
    const section = document.getElementById('managerProfileSection'); if (section) section.hidden = true;
    document.getElementById('managerPasswordForm')?.reset();
    const notifications = document.getElementById('managerNotificationsForm');
    if (notifications) { notifications.dataset.loaded = ''; notifications.dataset.request = String(Number(notifications.dataset.request || 0) + 1); }
}
function logoutManager() {
    ['token', 'managerId', 'managerName', 'userName', 'managerEmail'].forEach(key => localStorage.removeItem(key));
    document.getElementById('managerPasswordForm')?.reset();
    window.location.replace('project-manager-auth.html');
}
function showManagerProfileContainer(tab = 'profile') {
    setManagerMenuOpen(false);
    const section = document.getElementById('managerProfileSection');
    section.hidden = false; document.body.classList.add('manager-profile-active');
    document.querySelectorAll('[data-manager-profile-tab]').forEach(button => {
        const active = button.dataset.managerProfileTab === tab;
        button.setAttribute('aria-selected', String(active));
        document.getElementById(button.getAttribute('aria-controls')).hidden = !active;
    });
    section.scrollIntoView({ block: 'start', behavior: 'auto' });
    document.getElementById(tab === 'security' ? 'managerCurrentPassword' : tab === 'notifications' ? 'managerNotificationsTab' : 'managerProfileName')?.focus({ preventScroll: true });
    if (tab === 'notifications' && document.getElementById('managerNotificationsForm').dataset.loaded !== 'true') loadManagerNotificationSettings();
}
async function managerNotificationRequest(method = 'GET', settings) {
    const token = localStorage.getItem('token');
    if (!token) throw new Error('Please sign in again to access notification settings.');
    const response = await fetch('/api/manager/notification-settings', {
        method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        ...(settings ? { body: JSON.stringify({ settings }) } : {})
    });
    const data = await response.json();
    if (!response.ok) throw new Error(response.status === 401 ? 'Your session expired. Please sign in again.' : data.error || 'Unable to update notification settings.');
    return data.settings;
}
async function loadManagerNotificationSettings() {
    const form = document.getElementById('managerNotificationsForm'), choices = document.getElementById('managerNotificationChoices');
    const save = document.getElementById('managerNotificationsSave'), message = document.getElementById('managerNotificationsMessage'), retry = document.getElementById('managerNotificationsRetry');
    const request = String(Number(form.dataset.request || 0) + 1); form.dataset.request = request;
    choices.disabled = true; save.disabled = true; retry.hidden = true; message.textContent = 'Loading notification settings…';
    try {
        const settings = await managerNotificationRequest();
        if (form.dataset.request !== request) return;
        form.querySelectorAll('input[type="checkbox"]').forEach(input => { input.checked = settings[input.name] === true; });
        form.dataset.loaded = 'true'; choices.disabled = false; save.disabled = false; message.textContent = '';
    } catch (error) {
        if (form.dataset.request !== request) return;
        message.textContent = error.message; retry.hidden = false;
    }
}
async function openManagerProfileSettings(tab = 'profile') {
    showManagerProfileContainer(typeof tab === 'string' ? tab : 'profile');
    const error = document.getElementById('managerProfileError'), save = document.getElementById('managerProfileSave');
    document.getElementById('managerProfileName').value = localStorage.getItem('managerName') || localStorage.getItem('userName') || '';
    error.textContent = 'Loading profile…'; save.disabled = true;
    try {
        const manager = await managerProfileRequest();
        if (document.getElementById('managerProfileSection').hidden) return;
        document.getElementById('managerProfileName').value = manager.name || '';
        document.getElementById('managerProfileEmail').value = manager.email || '';
        document.querySelector('#managerPasswordForm [name="username"]').value = manager.email || '';
        localStorage.setItem('managerName', manager.name || ''); updateManagerMenuIdentity(manager.name); setPortfolioWelcomeText();
        error.textContent = ''; save.disabled = false;
    } catch (err) { error.textContent = err.message; }
}
function initializeManagerProfileContainer() {
    document.getElementById('managerProfileBack').addEventListener('click', () => { closeManagerProfileContainer(); document.getElementById('managerMenuButton').focus(); });
    document.getElementById('managerPasswordMenuItem').addEventListener('click', () => openManagerProfileSettings('security'));
    document.getElementById('managerLogoutMenuItem').addEventListener('click', logoutManager);
    document.querySelectorAll('[data-manager-profile-tab]').forEach(button => button.addEventListener('click', () => showManagerProfileContainer(button.dataset.managerProfileTab)));
    document.getElementById('managerNotificationsRetry').addEventListener('click', loadManagerNotificationSettings);
    document.getElementById('managerNotificationsForm').addEventListener('submit', async event => {
        event.preventDefault();
        const form = event.currentTarget, save = document.getElementById('managerNotificationsSave');
        if (save.disabled || form.dataset.loaded !== 'true') return;
        const choices = document.getElementById('managerNotificationChoices'), message = document.getElementById('managerNotificationsMessage');
        const settings = Object.fromEntries(Array.from(form.querySelectorAll('input[type="checkbox"]'), input => [input.name, input.checked]));
        const request = form.dataset.request;
        save.disabled = true; choices.disabled = true; message.textContent = '';
        try { await managerNotificationRequest('PUT', settings); if (form.dataset.request === request) message.textContent = 'Notification settings saved.'; }
        catch (error) { if (form.dataset.request === request) message.textContent = error.message; }
        finally { if (form.dataset.request === request) { choices.disabled = false; save.disabled = false; } }
    });
    document.getElementById('managerPasswordForm').addEventListener('submit', async event => {
        event.preventDefault(); const button = document.getElementById('managerPasswordSave'); if (button.disabled) return;
        const form = event.currentTarget, message = document.getElementById('managerPasswordError');
        const currentPassword = form.elements.currentPassword.value, newPassword = form.elements.newPassword.value;
        if (newPassword !== form.elements.confirmPassword.value) { message.textContent = 'New passwords do not match.'; return; }
        if (new TextEncoder().encode(newPassword).length > 72) { message.textContent = 'Use a password of at most 72 bytes.'; return; }
        button.disabled = true; message.textContent = '';
        try {
            const response = await fetch('/api/manager/password', { method: 'PUT', headers: { Authorization: `Bearer ${localStorage.getItem('token') || ''}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ currentPassword, newPassword }) });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || 'Unable to change password.');
            form.reset(); logoutManager();
        } catch (err) { message.textContent = err.message; }
        finally { button.disabled = false; }
    });
    window.addEventListener('storage', event => { if (event.key === 'token' && !event.newValue) window.location.replace('project-manager-auth.html'); });
}
document.addEventListener('DOMContentLoaded', initializeManagerProfileContainer);


