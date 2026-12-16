// Property management: notes.
// Classic script: declarations share the page scope; startup runs in property-management.js.

// ===== Notes Drawer Logic (Applications, Invites & Tenants) =====

function renderTenantNoteAttachmentControls() {
    return `<label class="tenant-note-attach" title="Attach files"><i class="fas fa-paperclip" aria-hidden="true"></i><span class="sr-only">Attach PDF, JPG, PNG or Word files (up to 5 files, 5 MB each)</span><input type="file" name="attachments" accept=".pdf,.jpg,.jpeg,.png,.doc,.docx" multiple onchange="updateTenantNoteAttachmentSelection(this)"></label><div class="tenant-note-attachment-selection" hidden><span aria-live="polite"></span> <button type="button" onclick="clearTenantNoteAttachments(this)">Remove attachments</button></div>`;
}

function updateTenantNoteAttachmentSelection(input) {
    const selection = input.form.querySelector('.tenant-note-attachment-selection');
    const label = selection.querySelector('span');
    const files = Array.from(input.files);
    if (files.length > 5 || files.some(file => file.size > 5 * 1024 * 1024)) {
        input.value = '';
        label.textContent = '';
        selection.hidden = true;
        showNotification('Choose up to 5 files, each no larger than 5 MB.', 'error');
        return;
    }
    label.textContent = files.map(file => file.name).join(', ');
    selection.hidden = !files.length;
}

function clearTenantNoteAttachments(button) {
    const input = button.form.querySelector('input[name="attachments"]');
    input.value = '';
    updateTenantNoteAttachmentSelection(input);
}

function renderTenantNoteAttachments(tenantId, note) {
    if (!note._id || !Array.isArray(note.attachments) || !note.attachments.length) return '';
    return `<div class="tenant-note-attachments">${note.attachments.map(file => {
        const thumbnail = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(file.thumbnail || '') ? `<img src="${file.thumbnail}" alt="">` : '<i class="fas fa-file" aria-hidden="true"></i>';
        const action = file.mime === 'application/msword' || file.mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ? 'Download' : 'Preview';
        return `<button type="button" class="tenant-note-attachment" data-tenant-id="${escapeHtml(tenantId)}" data-note-id="${escapeHtml(note._id)}" data-file-id="${escapeHtml(file.fileId)}" data-file-name="${escapeHtml(file.name)}" data-file-mime="${escapeHtml(file.mime)}" title="${action} ${escapeHtml(file.name)}" onclick="openTenantNoteAttachment(this)">${thumbnail}<span>${escapeHtml(file.name)}</span><small>${action}</small></button>`;
    }).join('')}</div>`;
}

function renderTenantCardNotes(tenantId, notes) {
    if (!notes.length) return '<div class="maintenance-updates-empty">No notes yet. Start the conversation below.</div>';
    return notes.slice().sort((a, b) => new Date(a.createdAt || 0) - new Date(b.createdAt || 0)).slice(-8).map(note => {
        const noteId = note._id || '';
        const author = note.authorName || note.createdByName || note.managerName || note.createdBy || note.managerId || (note.authorRole === 'tenant' ? 'Tenant' : 'Management');
        const timestamp = note.createdAt ? new Date(note.createdAt).toLocaleString('en-US') : '';
        const deleteButton = noteId ? `<button type="button" class="tenant-card-note-delete" data-tenant-id="${escapeHtml(tenantId)}" data-note-id="${escapeHtml(noteId)}" onclick="deleteTenantCardNote(this.dataset.tenantId, this.dataset.noteId, event)" title="Delete note" aria-label="Delete note"><i class="fas fa-trash" aria-hidden="true"></i></button>` : '';
        return `<div class="tenant-card-note" data-note-id="${escapeHtml(noteId)}"><div class="tenant-card-note-bubble" data-author-role="${note.authorRole === 'tenant' ? 'tenant' : 'office'}">
            ${renderTenantNoteEditButton(tenantId, noteId)}${deleteButton}
            <div class="tenant-note-byline"><span>${escapeHtml(author)}</span><span>${escapeHtml(timestamp)}</span></div>
            <div class="tenant-note-body" data-tenant-note-text data-tenant-id="${escapeHtml(tenantId)}" data-note-id="${escapeHtml(noteId)}">${escapeHtml(note.text || note.note || note.content || '')}</div>
            ${renderTenantNoteAttachments(tenantId, note)}
        </div></div>`;
    }).join('');
}

function updateTenantCardNotes(tenantId, notes, card, scrollToEnd = false) {
    state.tenants = (state.tenants || []).map(tenant =>
        String(tenant._id) === String(tenantId) ? { ...tenant, notesHistory: notes } : tenant
    );
    state.allTenants = (state.allTenants || []).map(tenant =>
        String(tenant._id) === String(tenantId) ? { ...tenant, notesHistory: notes } : tenant
    );
    for (const key of Object.keys(state.portfolioPageCache || {})) {
        if (key.startsWith('/api/portfolio/tenants?')) delete state.portfolioPageCache[key];
    }
    invalidateCache('tenants');
    const messages = card?.querySelector('.tenant-card-thread .maintenance-thread-messages');
    if (messages) {
        messages.innerHTML = renderTenantCardNotes(tenantId, notes);
        if (scrollToEnd) messages.scrollTop = messages.scrollHeight;
    }
    const count = card?.querySelector('[data-tenant-card-note-count]');
    if (count) count.textContent = notes.length;
    const badge = card?.querySelector('.portfolio-note-count');
    if (badge) badge.innerHTML = `<i class="fas fa-note-sticky"></i> ${notes.length}`;
    if (state.portfolioNotesContext?.type === 'tenant' && String(state.portfolioNotesContext.id) === String(tenantId)) renderPortfolioNotesPanel();
    if (state.notesDrawerContext?.type === 'tenant' && String(state.notesDrawerContext.id) === String(tenantId)) renderNotesDrawerMessages(notes);
}

async function openTenantNoteAttachment(button) {
    if (button.disabled) return;
    button.disabled = true;
    try {
        const { tenantId, noteId, fileId, fileName, fileMime } = button.dataset;
        const response = await managerSessionRequest(`/api/tenants/${encodeURIComponent(tenantId)}/notes/${encodeURIComponent(noteId)}/attachments/${encodeURIComponent(fileId)}`, {});
        if (!response.ok) throw new Error('Unable to load attachment.');
        const url = URL.createObjectURL(await response.blob());
        if (!['image/jpeg', 'image/png', 'application/pdf'].includes(fileMime)) {
            const link = document.createElement('a');
            link.href = url;
            link.download = fileName;
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            return;
        }
        const dialog = document.createElement('dialog');
        dialog.className = 'tenant-note-preview';
        const header = document.createElement('header');
        const title = document.createElement('strong');
        title.textContent = fileName;
        const close = document.createElement('button');
        close.type = 'button';
        close.setAttribute('aria-label', 'Close attachment preview');
        close.textContent = 'Close';
        close.onclick = () => dialog.close();
        header.append(title, close);
        const content = document.createElement(fileMime === 'application/pdf' ? 'iframe' : 'img');
        if (fileMime === 'application/pdf') content.title = fileName;
        else content.alt = fileName;
        content.src = url;
        dialog.append(header, content);
        dialog.addEventListener('close', () => { URL.revokeObjectURL(url); dialog.remove(); button.focus(); }, { once: true });
        document.body.append(dialog);
        dialog.showModal();
    } catch (error) {
        console.error('Tenant note attachment error:', error);
        showNotification(error.message || 'Unable to load attachment.', 'error');
    } finally {
        button.disabled = false;
    }
}

function renderTenantNoteEditButton(tenantId, noteId, surface = 'tenant-card-note') {
    if (!tenantId || !noteId) return '';
    return `<button type="button" class="${surface}-edit tenant-note-edit" data-tenant-id="${escapeHtml(tenantId)}" onclick="editTenantNote(event, this)" title="Edit note" aria-label="Edit note"><i class="fas fa-pen" aria-hidden="true"></i></button>`;
}

function editTenantNote(event, button) {
    event.preventDefault();
    event.stopPropagation();
    const message = button.closest('[data-note-id]');
    if (message.dataset.editing === 'true') return;
    const tenantId = button.dataset.tenantId;
    const noteId = message.dataset.noteId;
    const original = message.querySelector('[data-tenant-note-text]');
    const deleteButton = message.querySelector('.tenant-card-note-delete, .notes-drawer-delete, .portfolio-notes-delete');
    const form = document.createElement('form');
    form.className = 'tenant-note-editor';
    form.innerHTML = '<textarea aria-label="Edit tenant note" required></textarea><div><button type="submit" class="btn-primary">Save</button><button type="button" class="btn-secondary">Cancel</button></div>';
    const input = form.querySelector('textarea');
    input.value = original.textContent;
    message.dataset.editing = 'true';
    button.disabled = true;
    if (deleteButton) deleteButton.disabled = true;
    const restore = () => {
        form.replaceWith(original);
        delete message.dataset.editing;
        button.disabled = false;
        if (deleteButton) deleteButton.disabled = false;
        button.focus({ preventScroll: true });
    };
    form.querySelector('[type="button"]').onclick = restore;
    form.addEventListener('click', e => e.stopPropagation());
    form.addEventListener('keydown', e => {
        if (e.key === 'Escape' && form.dataset.saving !== 'true') {
            e.preventDefault();
            e.stopPropagation();
            restore();
        }
    });
    form.onsubmit = async e => {
        e.preventDefault();
        e.stopPropagation();
        if (form.dataset.saving === 'true') return;
        const text = input.value.trim();
        if (!text) {
            showNotification('Note text is required', 'error');
            input.focus();
            return;
        }
        form.dataset.saving = 'true';
        form.querySelectorAll('textarea, button').forEach(control => { control.disabled = true; });
        try {
            const response = await managerSessionRequest(`${API_URL}/tenants/${encodeURIComponent(tenantId)}/notes/${encodeURIComponent(noteId)}`, {
                method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text })
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.message || data.error || 'Could not edit tenant note');
            const updated = Array.isArray(data.notes) && data.notes.find(note => String(note._id) === String(noteId));
            if (!updated || typeof updated.text !== 'string') throw new Error('The server did not return the edited note.');
            ['tenants', 'allTenants'].forEach(key => {
                state[key] = (state[key] || []).map(tenant =>
                    String(tenant._id) === String(tenantId) ? { ...tenant, notesHistory: data.notes } : tenant
                );
            });
            original.textContent = updated.text;
            restore();
            document.querySelectorAll('[data-tenant-note-text]').forEach(target => {
                if (target.dataset.tenantId === tenantId && target.dataset.noteId === noteId) target.textContent = updated.text;
            });
            invalidateCache('tenants');
            showNotification('Tenant note updated', 'success');
        } catch (error) {
            console.error('Edit tenant note error:', error);
            showNotification(error.message || 'Could not edit tenant note', 'error');
        } finally {
            delete form.dataset.saving;
            form.querySelectorAll('textarea, button').forEach(control => { control.disabled = false; });
        }
    };
    original.replaceWith(form);
    input.focus({ preventScroll: true });
}

function getNotesDrawerElements() {
    return {
        root: document.getElementById('notesDrawer'),
        overlay: document.getElementById('notesDrawerOverlay'),
        loaderEl: document.getElementById('notesDrawerLoader'),
        closeBtn: document.getElementById('notesDrawerClose'),
        titleEl: document.getElementById('notesDrawerTitle'),
        subtitleEl: document.getElementById('notesDrawerSubtitle'),
        bodyEl: document.getElementById('notesDrawerBody'),
        formEl: document.getElementById('notesDrawerForm'),
        inputEl: document.getElementById('notesDrawerInput')
    };
}

function setNotesDrawerLoading(isLoading) {
    const { loaderEl } = getNotesDrawerElements();
    if (!loaderEl) return;
    loaderEl.style.display = isLoading ? 'flex' : 'none';
}

function renderNotesDrawerMessages(notes) {
    const { bodyEl } = getNotesDrawerElements();
    if (!bodyEl) return;
    const items = Array.isArray(notes) ? notes : [];
    if (!items.length) {
        bodyEl.innerHTML = '<div class="notes-drawer-empty">No notes yet. Start the conversation below.</div>';
        return;
    }
    const rows = items
        .slice()
        .sort((a, b) => new Date(a.createdAt || 0) - new Date(b.createdAt || 0))
        .map(n => {
            const ts = n.createdAt ? new Date(n.createdAt).toLocaleString('en-US') : '';
            const safeText = (n.text || '').replace(/</g,'&lt;').replace(/>/g,'&gt;');
            const noteId = n._id || '';
            return `
                <div class="notes-drawer-message" data-note-id="${noteId}">
                    <div class="notes-drawer-bubble">
                        ${state.notesDrawerContext?.type === 'tenant' ? renderTenantNoteEditButton(state.notesDrawerContext.id, noteId, 'notes-drawer') : ''}
                        <button type="button" class="notes-drawer-delete" data-note-id="${noteId}" title="Delete note">
                            <i class="fas fa-trash"></i>
                        </button>
                        ${state.notesDrawerContext?.type === 'tenant' ? `<strong>${escapeHtml(n.authorName || (n.authorRole === 'tenant' ? 'Tenant' : 'Management'))}</strong>` : ''}
                        <div ${state.notesDrawerContext?.type === 'tenant' ? `data-tenant-note-text data-tenant-id="${escapeHtml(state.notesDrawerContext.id)}" data-note-id="${escapeHtml(noteId)}"` : ''}>${safeText}</div>
                        <span class="notes-drawer-timestamp">${ts}</span>
                    </div>
                </div>`;
        }).join('');
    bodyEl.innerHTML = rows;

    // Attach delete handlers for each note trash icon
    bodyEl.querySelectorAll('.notes-drawer-delete').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const noteId = btn.getAttribute('data-note-id');
            if (!noteId) return;
            deleteNoteFromDrawer(noteId);
        });
    });

    bodyEl.scrollTop = bodyEl.scrollHeight;
}

// ===== Portfolio Overview Inline Notes Panel (always visible in sidebar) =====

function getPortfolioNotesSourceForContext(ctx) {
    if (!ctx) return { notes: [], label: 'No item selected' };
    if (ctx.type === 'tenant') {
        const t = (state.allTenants || state.tenants || []).find(x => String(x._id) === String(ctx.id));
        if (!t) return { notes: [], label: 'Tenant not found' };
        const name = t.fullName || t.name || `${t.firstName || ''} ${t.lastName || ''}`.trim();
        const unitNumber = t.unitNumber || t.unit || '';
        const labelParts = [name, unitNumber && `Unit ${unitNumber}`].filter(Boolean);
        return { notes: t.notesHistory || [], label: labelParts.join(' \\u2022 ') || 'Tenant' };
    }
    if (ctx.type === 'application') {
        const a = (state.applications || []).find(x => String(x._id) === String(ctx.id));
        if (!a) return { notes: [], label: 'Application not found' };
        const labelParts = [a.name || '', a.email || ''].filter(Boolean);
        return { notes: a.notesHistory || [], label: labelParts.join(' \\u2022 ') || 'Application' };
    }
    if (ctx.type === 'invite') {
        const inv = (state.invites || []).find(x => String(x._id) === String(ctx.id));
        if (!inv) return { notes: [], label: 'Invite not found' };
        const labelParts = [inv.name || '', inv.email || ''].filter(Boolean);
        return { notes: inv.notesHistory || [], label: labelParts.join(' \\u2022 ') || 'Invite' };
    }
    return { notes: [], label: 'Unsupported item' };
}

function renderPortfolioNotesPanel() {
    const containerEl = document.getElementById('portfolioNotesSidebar');
    const metaEl = document.getElementById('portfolioNotesMeta');
    const listEl = document.getElementById('portfolioNotesList');
    const formEl = document.getElementById('portfolioNotesForm');
    const inputEl = document.getElementById('portfolioNotesInput');
    if (!containerEl || !metaEl || !listEl) return;

    const ctx = state.portfolioNotesContext;
    if (!ctx) {
        containerEl.style.display = 'none';
        metaEl.textContent = 'Select a row in the overview to see notes.';
        listEl.innerHTML = '<p style="font-size:0.8rem;color:#9ca3af;margin:4px 2px;">No item selected.</p>';
        if (formEl) formEl.style.display = 'none';
        return;
    }

    containerEl.style.display = 'flex';
    const src = getPortfolioNotesSourceForContext(ctx);
    metaEl.textContent = src.label || 'Selected item';
    if (formEl) formEl.style.display = '';

    const notes = Array.isArray(src.notes) ? src.notes : [];
    if (!notes.length) {
        listEl.innerHTML = '<p style="font-size:0.8rem;color:#9ca3af;margin:4px 2px;">No notes yet. Add one below.</p>';
    } else {
        const rows = notes
            .slice()
            .sort((a, b) => new Date(a.createdAt || 0) - new Date(b.createdAt || 0))
            .map(n => {
                const ts = n.createdAt ? new Date(n.createdAt).toLocaleString('en-US') : '';
                const safeText = (n.text || '').replace(/</g,'&lt;').replace(/>/g,'&gt;');
                const noteId = n._id || '';
                return `
                    <div class=\"portfolio-notes-item\" data-note-id=\"${noteId}\">\n                        <div class=\"portfolio-notes-bubble\">\n                            ${ctx.type === 'tenant' ? renderTenantNoteEditButton(ctx.id, noteId, 'portfolio-notes') : ''}\n                            <button type=\"button\" class=\"portfolio-notes-delete\" data-note-id=\"${noteId}\" title=\"Delete note\">\n                                <i class=\"fas fa-trash\"></i>\n                            </button>\n                            ${ctx.type === 'tenant' ? `<strong>${escapeHtml(n.authorName || (n.authorRole === 'tenant' ? 'Tenant' : 'Management'))}</strong>` : ''}\n                            <div ${ctx.type === 'tenant' ? `data-tenant-note-text data-tenant-id="${escapeHtml(ctx.id)}" data-note-id="${escapeHtml(noteId)}"` : ''}>${safeText}</div>\n                            <span class=\"portfolio-notes-timestamp\">${ts}</span>\n                        </div>\n                    </div>`;
            }).join('');
        listEl.innerHTML = rows;
        listEl.querySelectorAll('.portfolio-notes-delete').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                const id = btn.getAttribute('data-note-id');
                if (!id) return;
                deletePortfolioNote(id);
            });
        });
    }

    if (inputEl) inputEl.value = '';
}

async function savePortfolioNote(text) {
    const ctx = state.portfolioNotesContext;
    if (!ctx) {
        showNotification('Select an item in the overview first', 'error');
        return;
    }

    let url = '';
    if (ctx.type === 'tenant') {
        url = `/api/tenants/${ctx.id}/notes`;
    } else if (ctx.type === 'application') {
        url = `/api/rental-applications/${ctx.id}/notes`;
    } else if (ctx.type === 'invite') {
        url = `/api/application-invites/${ctx.id}/notes`;
    } else {
        showNotification('Notes are not supported for this item', 'error');
        return;
    }

    try {
        const options = {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text })
        };
        const res = await (ctx.type === 'tenant' ? managerSessionRequest(url, options) : fetch(url, options));
        if (!res.ok) throw new Error('Failed to add note');
        const data = await res.json();
        const notes = data.notes || [];

        if (ctx.type === 'tenant') {
            state.allTenants = (state.allTenants || []).map(t =>
                String(t._id) === String(ctx.id) ? { ...t, notesHistory: notes } : t
            );
            state.tenants = (state.tenants || []).map(t =>
                String(t._id) === String(ctx.id) ? { ...t, notesHistory: notes } : t
            );
        } else if (ctx.type === 'application') {
            state.applications = (state.applications || []).map(a =>
                String(a._id) === String(ctx.id) ? { ...a, notesHistory: notes } : a
            );
        } else if (ctx.type === 'invite') {
            state.invites = (state.invites || []).map(x =>
                String(x._id) === String(ctx.id) ? { ...x, notesHistory: notes } : x
            );
        }

        renderPortfolioNotesPanel();
    } catch (err) {
        console.error('Add portfolio note error:', err);
        showNotification('Could not add note', 'error');
    }
}

async function deletePortfolioNote(noteId) {
    const ctx = state.portfolioNotesContext;
    if (!ctx || !noteId) return;

    if (!confirm('Delete this note? This cannot be undone.')) return;

    let url = '';
    if (ctx.type === 'tenant') {
        url = `/api/tenants/${ctx.id}/notes/${noteId}`;
    } else if (ctx.type === 'application') {
        url = `/api/rental-applications/${ctx.id}/notes/${noteId}`;
    } else if (ctx.type === 'invite') {
        url = `/api/application-invites/${ctx.id}/notes/${noteId}`;
    } else {
        return;
    }

    try {
        const res = await fetch(url, { method: 'DELETE' });
        if (!res.ok) throw new Error('Failed to delete note');
        const data = await res.json();
        const notes = data.notes || [];

        if (ctx.type === 'tenant') {
            state.allTenants = (state.allTenants || []).map(t =>
                String(t._id) === String(ctx.id) ? { ...t, notesHistory: notes } : t
            );
            state.tenants = (state.tenants || []).map(t =>
                String(t._id) === String(ctx.id) ? { ...t, notesHistory: notes } : t
            );
        } else if (ctx.type === 'application') {
            state.applications = (state.applications || []).map(a =>
                String(a._id) === String(ctx.id) ? { ...a, notesHistory: notes } : a
            );
        } else if (ctx.type === 'invite') {
            state.invites = (state.invites || []).map(x =>
                String(x._id) === String(ctx.id) ? { ...x, notesHistory: notes } : x
            );
        }

        renderPortfolioNotesPanel();
    } catch (err) {
        console.error('Delete portfolio note error:', err);
        showNotification('Could not delete note', 'error');
    }
}

function clearPortfolioSelectionAndNotes() {
    const detailsBody = document.getElementById('portfolioDetailsBody');
    if (detailsBody) {
        detailsBody.querySelectorAll('tr.selected-portfolio-row').forEach(row => {
            row.classList.remove('selected-portfolio-row');
        });
    }
    if (state.portfolioNotesContext) {
        state.portfolioNotesContext = null;
        renderPortfolioNotesPanel();
    }
}

function openNotesDrawerForTenant(tenantId) {
    const { root, overlay, closeBtn, titleEl, subtitleEl, inputEl } = getNotesDrawerElements();
    if (!root) return;
    const tenant = (state.allTenants || state.tenants || []).find(t => String(t._id) === String(tenantId));
    if (!tenant) return;

    state.notesDrawerContext = {
        type: 'tenant',
        id: tenantId
    };

    if (titleEl) titleEl.textContent = 'Tenant Notes';
    if (subtitleEl) {
        const name = tenant.fullName || tenant.name || `${tenant.firstName || ''} ${tenant.lastName || ''}`.trim();
        const email = tenant.email || tenant.tenantEmail || '';
        const subtitle = [name, email].filter(Boolean).join(' \u2022 ');
        subtitleEl.textContent = subtitle;
    }

    renderNotesDrawerMessages(tenant.notesHistory || []);

    root.classList.add('open');
    if (inputEl) {
        inputEl.value = '';
        setTimeout(() => inputEl.focus(), 50);
    }

    if (overlay) {
        overlay.onclick = () => closeNotesDrawer();
    }
    if (closeBtn) {
        closeBtn.onclick = () => closeNotesDrawer();
    }
}

function openNotesDrawerForApplication(appId) {
    const { root, overlay, closeBtn, titleEl, subtitleEl, inputEl } = getNotesDrawerElements();
    if (!root) return;
    const app = (state.applications || []).find(a => String(a._id) === String(appId));
    if (!app) return;

    state.notesDrawerContext = {
        type: 'application',
        id: appId
    };

    if (titleEl) titleEl.textContent = 'Application Notes';
    if (subtitleEl) subtitleEl.textContent = `${app.name || ''} • ${app.email || ''}`.trim();

    renderNotesDrawerMessages(app.notesHistory || []);

    root.classList.add('open');
    if (inputEl) {
        inputEl.value = '';
        setTimeout(() => inputEl.focus(), 50);
    }

    if (overlay) {
        overlay.onclick = () => closeNotesDrawer();
    }
    if (closeBtn) {
        closeBtn.onclick = () => closeNotesDrawer();
    }
}

function openNotesDrawerForInvite(inviteId) {
    const { root, overlay, closeBtn, titleEl, subtitleEl, inputEl } = getNotesDrawerElements();
    if (!root) return;
    const invite = (state.invites || []).find(x => String(x._id) === String(inviteId));
    if (!invite) return;

    state.notesDrawerContext = {
        type: 'invite',
        id: inviteId
    };

    if (titleEl) titleEl.textContent = 'Invite Notes';
    if (subtitleEl) subtitleEl.textContent = `${invite.name || ''} • ${invite.email || ''}`.trim();

    renderNotesDrawerMessages(invite.notesHistory || []);

    root.classList.add('open');
    if (inputEl) {
        inputEl.value = '';
        setTimeout(() => inputEl.focus(), 50);
    }

    if (overlay) {
        overlay.onclick = () => closeNotesDrawer();
    }
    if (closeBtn) {
        closeBtn.onclick = () => closeNotesDrawer();
    }
}

function closeNotesDrawer() {
    const { root } = getNotesDrawerElements();
    if (!root) return;
    root.classList.remove('open');
    state.notesDrawerContext = null;
}

async function deleteNoteFromDrawer(noteId) {
    const ctx = state.notesDrawerContext;
    if (!ctx || !noteId) return;

    if (!confirm('Delete this note? This cannot be undone.')) return;

    let url = '';
    if (ctx.type === 'application') {
        url = `/api/rental-applications/${ctx.id}/notes/${noteId}`;
    } else if (ctx.type === 'invite') {
        url = `/api/application-invites/${ctx.id}/notes/${noteId}`;
    } else if (ctx.type === 'tenant') {
        url = `/api/tenants/${ctx.id}/notes/${noteId}`;
    } else {
        return;
    }

    try {
        setNotesDrawerLoading(true);
        const res = await fetch(url, { method: 'DELETE' });
        if (!res.ok) throw new Error('Failed to delete note');
        const data = await res.json();
        const notes = data.notes || [];

        if (ctx.type === 'application') {
            state.applications = (state.applications || []).map(a =>
                String(a._id) === String(ctx.id) ? { ...a, notesHistory: notes } : a
            );
        } else if (ctx.type === 'invite') {
            state.invites = (state.invites || []).map(x =>
                String(x._id) === String(ctx.id) ? { ...x, notesHistory: notes } : x
            );
        } else if (ctx.type === 'tenant') {
            state.allTenants = (state.allTenants || []).map(t =>
                String(t._id) === String(ctx.id) ? { ...t, notesHistory: notes } : t
            );
        }

        renderNotesDrawerMessages(notes);
    } catch (err) {
        console.error('Delete note error:', err);
        showNotification('Could not delete note', 'error');
    } finally {
        setNotesDrawerLoading(false);
    }
}

async function deleteDocument(docId) {
    if (!confirm('Are you sure you want to delete this document?')) {
        return;
    }
showLoader();
    try {
        const response = await fetch(`${API_URL}/properties/${state.currentProperty._id}/documents/${docId}`, {
            method: 'DELETE'
        });

        if (!response.ok) throw new Error('Failed to delete document');
        
    invalidateCache('documents');
    await refreshContent('documents');
        showNotification('Document deleted successfully', 'success');
    } catch (error) {
        console.error('Error deleting document:', error);
        showNotification('Error deleting document', 'error');
            } finally {
        hideLoader();
    }
}

let paymentWorkspaceLoadSequence=0;
async function loadPaymentWorkspace(propertyId,quiet=false){
 if(!propertyId)return;
 const sequence=++paymentWorkspaceLoadSequence;
 setQuickBooksProgress('payments','Loading QuickBooks payments and preparing balances. This may take a moment…');
 try{
  const response=await fetch(`${API_URL}/properties/${propertyId}/quickbooks/payment-workspace`),data=await response.json();
  if(!response.ok)throw new Error(data.message||'Unable to load payment workspace');
  if(sequence!==paymentWorkspaceLoadSequence||String(state.currentProperty?._id)!==String(propertyId))return;
  state.paymentWorkspace=data;state.quickBooksPaymentsConnected=!!data.connected;
  state.quickBooksPayments=Array.isArray(data.qbPayments)?data.qbPayments:[];state.quickBooksPaymentsError='';
  if(Array.isArray(data.localPayments)){state.payments=data.localPayments;renderPayments();updateTabCounts();}
  renderPaymentWorkspace();
  const review=Number(data.summary?.unmatched||0)+Number(data.summary?.conflicts||0);
  setQuickBooksProgress('payments',data.connected?`QuickBooks payments loaded. Balances are up to date.${review?' Some transactions need review in Unmatched or Conflicts.':''}`:'QuickBooks is not connected for this property.',data.connected?'success':'info');
  return data;
 }catch(error){
  if(sequence!==paymentWorkspaceLoadSequence||String(state.currentProperty?._id)!==String(propertyId))return;
  state.paymentWorkspace={connected:false,error:error.message,summary:{unmatched:0,conflicts:1,unmappedCustomers:0}};
  renderPaymentWorkspace();setQuickBooksProgress('payments','Unable to refresh QuickBooks payments. Existing rows may be out of date. '+error.message,'error');
  const banner=document.getElementById('qbPaymentsProgress');if(banner){const retry=document.createElement('button');retry.className='btn-secondary';retry.textContent='Retry';retry.onclick=()=>loadPaymentWorkspace(propertyId);banner.appendChild(retry);}
  if(!quiet)showNotification(error.message,'error');
 }
}

function selectPaymentWorkspace(tab,paymentId=''){state.duplicateReviewScope=paymentId?{propertyId:state.currentProperty._id,paymentId}:null;state.paymentWorkspaceTab=tab||'transactions';document.querySelectorAll('.payment-workspace-tab').forEach(b=>b.classList.toggle('active',b.dataset.paymentWorkspace===state.paymentWorkspaceTab));const t=document.getElementById('paymentWorkspaceTransactions'),o=document.getElementById('paymentWorkspaceOperational');if(t)t.style.display=state.paymentWorkspaceTab==='transactions'?'block':'none';if(o)o.style.display=state.paymentWorkspaceTab==='transactions'?'none':'block';renderPaymentWorkspace();}

function currentPaymentPeriod(){const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;}

function initializePaymentPeriodFilter(){const input=document.getElementById('paymentPeriodFilter');if(!input||input.dataset.ready)return;if(!input.value)input.value=currentPaymentPeriod();input.dataset.ready='1';input.addEventListener('change',()=>{state.paymentPage=1;renderPayments();});}

function setPaymentPeriodFilter(mode){const input=document.getElementById('paymentPeriodFilter');if(!input)return;input.value=mode==='all'?'':currentPaymentPeriod();state.paymentPage=1;renderPayments();}

function changePaymentPage(delta){state.paymentPage=Math.max(1,(Number(state.paymentPage)||1)+delta);renderPayments();}

function setPaymentPageSize(value){state.paymentPageSize=Math.max(10,Number(value)||50);state.paymentPage=1;renderPayments();}

function generatePaymentNote(){const tenant=(state.tenants||[]).find(t=>String(t._id)===String(document.getElementById('paymentTenant')?.value)),amount=Number(document.getElementById('paymentAmount')?.value||0),apply=document.getElementById('paymentApplyTo')?.selectedOptions?.[0]?.textContent||'Payment',method=document.getElementById('paymentMethod')?.selectedOptions?.[0]?.textContent||'',date=document.getElementById('paymentDate')?.value,period=document.getElementById('paymentPeriodMonth')?.value;const parts=[`${apply} payment${Number.isFinite(amount)?` of $${amount.toFixed(2)}`:''}`,tenant?.name?`for ${tenant.name}`:'',period?`applied to ${period}`:'',method?`received via ${method}`:'',date?`posted ${date}`:''].filter(Boolean);document.getElementById('paymentNote').value=parts.join(' · ');}

function showTenantLedgerInline(){const modal=document.getElementById('tenantBalanceModal'),content=modal?.querySelector('.modal-content'),ledger=document.getElementById('paymentWorkspaceLedger');if(!content||!ledger)return openModal('tenantBalanceModal');paymentLedgerOriginalParent=paymentLedgerOriginalParent||modal;document.getElementById('paymentWorkspaceTabs').style.display='none';document.getElementById('paymentWorkspaceTransactions').style.display='none';document.getElementById('paymentWorkspaceOperational').style.display='none';ledger.style.display='block';ledger.innerHTML='';content.style.maxWidth='none';content.style.width='100%';content.style.boxShadow='none';content.style.margin='0';ledger.appendChild(content);}

function closeTenantLedgerInline(){const modal=document.getElementById('tenantBalanceModal'),content=document.querySelector('#paymentWorkspaceLedger .modal-content'),ledger=document.getElementById('paymentWorkspaceLedger');if(content&&modal){content.style.maxWidth='1000px';content.style.width='';content.style.boxShadow='';content.style.margin='';modal.appendChild(content);}if(ledger){ledger.innerHTML='';ledger.style.display='none';}document.getElementById('paymentWorkspaceTabs').style.display='flex';selectPaymentWorkspace('transactions');}

function closeTenantLedgerView(){if(document.querySelector('#paymentWorkspaceLedger .modal-content'))closeTenantLedgerInline();else closeModal('tenantBalanceModal');}

function paymentWorkspaceEmpty(icon,title,text,action=''){return `<div class="empty-state" style="padding:38px 20px"><i class="fas ${icon}" style="font-size:28px;color:#64748b"></i><h3>${escapeHtml(title)}</h3><p>${escapeHtml(text)}</p>${action}</div>`;}

function paymentWorkspaceDate(v){return v?formatDateDisplay(v):'—';}

function selectPaymentMatchStatus(status){state.paymentWorkspaceMatchStatus=status==='matched'?'matched':'unmatched';renderPaymentWorkspace();}

function paymentMatchDetail(p) {
 return `<div><strong>$${Number(p.amount).toFixed(2)}</strong> · ${escapeHtml(paymentWorkspaceDate(p.date))} · ${escapeHtml(p.method||'—')} · ${escapeHtml([p.applyTo,p.period,p.fee].filter(Boolean).join(' '))}<br>${escapeHtml(p.note||'No note')}<br><small>${escapeHtml([p.reference,p.invoice&&`Invoice ${p.invoice}`,`Ledger ID ${p.id}`].filter(Boolean).join(' · '))}</small></div>`;
}

function openPaymentMatchSuggestion(paymentId) {
 const propertyId=state.currentProperty?._id, data=state.paymentWorkspace;
 const pairs=(data?.possibleDuplicates||[]).filter(pair=>pair.localId===paymentId||pair.imported.some(p=>p.id===paymentId));
 if(!propertyId||!pairs.length)return showNotification('This payment no longer has a suggested match. Refresh Payments to check again.','info');
 const row=document.querySelector(`[data-notification-payment="${CSS.escape(paymentId)}"]`);
 if(!row)return showNotification('Open this payment in the payment list to review the suggestion.','info');
 const dialog=document.createElement('section');
 dialog.className='payment-match-suggestion';
 dialog.setAttribute('popover','auto');
 dialog.setAttribute('role','dialog');
 dialog.setAttribute('aria-labelledby','paymentMatchSuggestionTitle');
 const tenantName=data.customers?.find(t=>String(t.tenantId)===pairs[0].tenantId)?.tenantName||pairs[0].tenantId;
 dialog.innerHTML=`<form><header><h2 id="paymentMatchSuggestionTitle">Review payment match</h2><button class="btn-secondary" type="button" data-close autofocus>Close</button></header>
 <p><strong>${escapeHtml(tenantName)}</strong> · ${pairs.length===1?'1 suggested match':`${pairs.length} suggested matches`}</p>
 <p>Same collection? Confirm to count the QuickBooks receipt once and keep the local posting in history.</p>
 ${pairs.map((pair,i)=>`<section><div class="payment-match-comparison"><div><h3>Local collection</h3>${paymentMatchDetail(pair.local)}</div><div><h3>QuickBooks receipt (kept)</h3>${pair.imported.map(paymentMatchDetail).join('')}</div></div>
 ${pair.hasCredit?'<p>Resolve credit allocations before confirming this match.</p>':''}
 <footer><button type="submit" class="btn-secondary" data-pair="${i}" value="separate">Keep separate</button> <button type="submit" class="btn-primary" data-pair="${i}" value="duplicate" ${pair.hasCredit?'disabled':''}>Confirm match</button></footer></section>`).join('')}
 <p role="alert"></p></form>`;
 const form=dialog.querySelector('form'),alert=dialog.querySelector('[role="alert"]');
 let saving=false;
 const position=()=>{
   if(!row.isConnected){dialog.hidePopover();return;}
   const rect=row.getBoundingClientRect(),gap=6;
   const paneRect=row.closest('.table-responsive')?.getBoundingClientRect();
   if(rect.bottom<=Math.max(0,paneRect?.top??0)||rect.top>=Math.min(window.innerHeight,paneRect?.bottom??window.innerHeight)){dialog.hidePopover();return;}
   const below=window.innerHeight-rect.bottom-gap-8,above=rect.top-gap-8;
   const useBelow=below>=dialog.scrollHeight+2 || below>=above;
   dialog.style.maxHeight=`${Math.max(0,useBelow?below:above)}px`;
   dialog.style.left=`${Math.max(8,Math.min(rect.right-dialog.offsetWidth,window.innerWidth-dialog.offsetWidth-8))}px`;
   dialog.style.top=`${useBelow?rect.bottom+gap:rect.top-gap-dialog.offsetHeight}px`;
 };
 dialog.querySelector('[data-close]').onclick=()=>dialog.hidePopover();
 const onScroll=e=>{if(e.target===window||!dialog.contains(e.target))position();};
 dialog.addEventListener('toggle',e=>{
   if(e.newState!=='closed')return;
   window.removeEventListener('scroll',onScroll,true);
   window.removeEventListener('resize',position);
   dialog.remove();
 });
 form.onsubmit=async e=>{
   e.preventDefault();
   const button=e.submitter;
   if(saving||!button||!button.value)return;
   const reason=button.value==='separate'?window.prompt('Why should these payments stay separate?'):'';
   if(reason===null)return;
   if(button.value==='separate'&&(!reason.trim()||reason.trim().length>500)){alert.textContent='Enter a reason of 1–500 characters to keep the payments separate.';return;}
   if(state.currentProperty?._id!==propertyId){alert.textContent='The selected property changed. Close this review.';return;}
   const pair=pairs[Number(button.dataset.pair)];
   const scrollPane=()=>document.querySelector('#paymentsList > .table-responsive');
   const pane=scrollPane(),top=pane?.scrollTop,left=pane?.scrollLeft;
   saving=true;
   const controls=[...form.querySelectorAll('button:not(:disabled)')];
   controls.forEach(b=>b.disabled=true);
   alert.textContent='';
   try {
     await savePaymentMatchDecision(propertyId,pair,button.value,reason);
     dialog.hidePopover();
     if(state.currentProperty?._id===propertyId){
       const refreshed=scrollPane();
       if(refreshed && pane){refreshed.scrollTop=top;refreshed.scrollLeft=left;}
       const focusId=button.value==='duplicate'&&paymentId===pair.localId?pair.importId:paymentId;
       document.querySelector(`[data-notification-payment="${CSS.escape(focusId)}"]`)?.focus({preventScroll:true});
     }
   } catch(error){alert.textContent=error.message;}
   finally {saving=false;controls.forEach(b=>b.disabled=false);}
 };
 document.body.append(dialog);
 dialog.showPopover();
 position();
 window.addEventListener('scroll',onScroll,true);
 window.addEventListener('resize',position);
}

function renderDuplicateReviews(data) {
 const scope=state.duplicateReviewScope;
 const paymentId=scope && scope.propertyId===state.currentProperty?._id ? scope.paymentId : '';
 const pairs=(data.possibleDuplicates||[]).map((pair,index)=>({pair,index})).filter(({pair})=>
   !paymentId || pair.localId===paymentId || pair.imported.some(p=>p.id===paymentId));
 const tenantName=id=>data.customers?.find(t=>String(t.tenantId)===String(id))?.tenantName||String(id);
 const detail=paymentMatchDetail;
 const history=(data.localPayments||[]).flatMap(p=>(p.duplicateReviews||[]).map(r=>`<li>${escapeHtml(paymentWorkspaceDate(r.at))} · ${escapeHtml(tenantName(p.tenantId))} · ${r.decision==='duplicate'?'Matched to QuickBooks':'Kept separate'}${r.reason?`: ${escapeHtml(r.reason)}`:''} <small>(manager ${escapeHtml(String(r.reviewer))}; local ${escapeHtml(String(p._id))}; import ${escapeHtml(String(r.importId))})</small>${r.decision==='duplicate'?`<details><summary>Original local collection</summary>${detail(r.evidence?.local||{...p,id:p._id,period:p.periodMonth})}</details>`:''}</li>`));
 return `<div class="payments-header"><div><h3>Payment matches</h3><p>Cash or money orders recorded at collection may appear in QuickBooks after deposit. Compare each local collection with the QuickBooks receipt and its allocations. Confirm a match only if both record the same payment.</p></div><button class="btn-secondary" onclick="loadPaymentWorkspace(state.currentProperty._id)">Refresh</button></div>
 ${paymentId?`<p>Showing reviews for the selected payment. <button class="overview-row-action" onclick="selectPaymentWorkspace('duplicates')">Show all payment matches</button></p>`:''}
 ${pairs.length?`<div class="overview-table-wrap"><table class="overview-table"><thead><tr><th>Tenant / total</th><th>Unlinked local posting</th><th>QuickBooks-linked receipt and allocations (kept)</th><th>Review</th></tr></thead><tbody>${pairs.map(({pair:p,index:i})=>`<tr><td>${escapeHtml(tenantName(p.tenantId))}<br>$${Number(p.total).toFixed(2)}</td><td>${detail(p.local)}</td><td>${p.imported.map(detail).join('')}</td><td><button class="overview-row-action" onclick="decidePaymentDuplicate(${i},'separate')">Keep separate</button> <button class="overview-row-action" onclick="decidePaymentDuplicate(${i},'duplicate')" ${p.hasCredit?'disabled':''}>Confirm match</button>${p.hasCredit?'<p>Resolve credit allocations first.</p>':''}</td></tr>`).join('')}</tbody></table></div>`:paymentWorkspaceEmpty('fa-circle-check','No payment matches to review','No unreviewed local and QuickBooks-linked payment pairs match.')}
 ${history.length?`<details><summary>Match history (${history.length})</summary><ul>${history.join('')}</ul></details>`:''}`;
}

async function decidePaymentDuplicate(index,decision) {
 const propertyId=state.currentProperty._id,pair=state.paymentWorkspace?.possibleDuplicates?.[index];
 if(!pair)return showNotification('Refresh and review the pair again.','error');
 if(decision==='duplicate'&&!window.confirm('Match these payments? The QuickBooks receipt will count once and the local posting will stay in history.'))return;
 const reason=decision==='separate'?window.prompt('Keep both payments posted? Enter the reason these are separate receipts.'):'';
 if(reason===null)return;
 if(decision==='separate'&&(!reason.trim()||reason.trim().length>500))return showNotification('Enter a reason of 1–500 characters.','error');
 try {await savePaymentMatchDecision(propertyId,pair,decision,reason.trim());}
 catch(error){showNotification(error.message,'error');}
}

async function savePaymentMatchDecision(propertyId,pair,decision,reason) {
   const response=await fetch(`${API_URL}/properties/${propertyId}/quickbooks/payment-workspace/duplicate-review`,{
     method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${localStorage.getItem('token')||''}`},
     body:JSON.stringify({localId:pair.localId,importId:pair.importId,fingerprint:pair.fingerprint,decision,...(reason.trim()?{reason:reason.trim()}:{})})
   });
   const result=await response.json();
   if(!response.ok)throw new Error(result.message||result.error||'Unable to save review');
   if(String(state.currentProperty?._id)===String(propertyId))await loadPayments(propertyId,true);
   showNotification(decision==='duplicate'?'Payment matched. The QuickBooks receipt counts once; the local posting is retained in history.':'Payments kept separate.','success');
}

function renderWorkspaceUnmatchedRows(rows,tenantOptions){return rows.length?`<div class="overview-table-wrap"><table class="overview-table"><thead><tr><th>Date</th><th>Customer</th><th>Reference</th><th>Amount</th><th>Resolution</th></tr></thead><tbody>${rows.map(r=>{const candidates=(state.payments||[]).filter(p=>!p.quickBooks?.entityId&&Math.abs(Number(p.amount||0)-Number(r.totalAmt||0))<.005);return `<tr><td>${paymentWorkspaceDate(r.txnDate)}</td><td>${escapeHtml(r.customerName||'Unassigned')}</td><td>${escapeHtml(r.docNumber||r.id||'—')}<div class="task-meta">${escapeHtml(r.periodError|| (r.invoiceId ? `Invoice ${r.invoiceNumber} · ${r.periodMonth}` : ''))}</div></td><td>$${Number(r.totalAmt||0).toFixed(2)}</td><td>${candidates.length?`<select id="qbMatch-${r.sourceType}-${r.id}"><option value="">Local payment…</option>${candidates.map(p=>`<option value="${escapeHtml(p._id)}">${paymentWorkspaceDate(p.date)} · $${Number(p.amount).toFixed(2)}</option>`).join('')}</select><button class="overview-row-action" onclick="linkWorkspacePayment('${r.sourceType}','${r.id}')">Link</button>`:''}<select id="qbImport-${r.sourceType}-${r.id}"><option value="">Tenant to import…</option>${tenantOptions}</select><button class="overview-row-action" onclick="importWorkspacePayment('${r.sourceType}','${r.id}')">Import</button></td></tr>`;}).join('')}</tbody></table></div>`:paymentWorkspaceEmpty('fa-circle-check','No unmatched payments','Every QuickBooks payment is linked or imported.');}

function renderWorkspaceMatchedRows(rows,data){return rows.length?`<div class="overview-table-wrap"><table class="overview-table"><thead><tr><th>Date</th><th>Customer</th><th>Reference</th><th>Amount</th><th>Matched local payment</th></tr></thead><tbody>${rows.map(r=>{const payment=(data.localPayments||[]).find(p=>String(p._id)===String(r.localPaymentId));return `<tr><td>${paymentWorkspaceDate(r.txnDate)}</td><td>${escapeHtml(r.customerName||'Unassigned')}</td><td>${escapeHtml(r.docNumber||r.id||'—')}${r.periodError?`<div class="task-meta">${escapeHtml(r.periodError)}</div>`:''}</td><td>$${Number(r.totalAmt||0).toFixed(2)}</td><td>${payment?`${paymentWorkspaceDate(payment.date)} · $${Number(payment.amount||0).toFixed(2)}`:'Linked local payment'}${payment?.tenantId?.name?`<div class="task-meta">${escapeHtml(payment.tenantId.name)}</div>`:''}</td></tr>`;}).join('')}</tbody></table></div>`:paymentWorkspaceEmpty('fa-circle-check','No matched payments','Matched QuickBooks payments will appear here.');}

function renderPaymentWorkspace(){const data=state.paymentWorkspace||{},summary=data.summary||{},put=(id,v)=>{const e=document.getElementById(id);if(e)e.textContent=Number(v)||0;};put('paymentDuplicateCount',data.possibleDuplicates?.length);put('paymentUnmatchedCount',summary.unmatched);put('paymentConflictCount',summary.conflicts);put('paymentCustomerCount',summary.unmappedCustomers);const root=document.getElementById('paymentWorkspaceOperational');if(!root||state.paymentWorkspaceTab==='transactions')return;if(data.error){root.innerHTML=paymentWorkspaceEmpty('fa-triangle-exclamation','Workspace unavailable',data.error,'<button class="btn-secondary" onclick="loadPaymentWorkspace(state.currentProperty._id)">Try again</button>');return;}if(!data.connected){root.innerHTML=paymentWorkspaceEmpty('fa-link','Connect QuickBooks','Connect this property to review payments, customers, and synchronization status.','<button class="btn-primary" onclick="openQuickBooksSettings()">Connect QuickBooks</button>');return;}
if(state.paymentWorkspaceTab==='duplicates'){root.innerHTML=renderDuplicateReviews(data);return;}
if(state.paymentWorkspaceTab==='unmatched'){const unmatched=(data.unmatched||[]).filter(r=>!r.localPaymentId),matched=(data.qbPayments||[]).filter(r=>r.localPaymentId),status=state.paymentWorkspaceMatchStatus||'unmatched',rows=status==='matched'?matched:unmatched,tenantOptions=(state.tenants||[]).map(t=>`<option value="${escapeHtml(t._id)}">${escapeHtml(t.name)}</option>`).join('');root.innerHTML=`<div class="payments-header"><div><h3>QuickBooks payments</h3><p class="task-meta">Review unmatched payments or confirm payments linked to local records.</p></div><button class="btn-secondary" onclick="loadPaymentWorkspace(state.currentProperty._id)">Refresh</button></div><div class="payment-match-status-tabs" role="tablist" aria-label="QuickBooks payment match status"><button class="btn-secondary ${status==='unmatched'?'active':''}" type="button" role="tab" aria-selected="${status==='unmatched'}" onclick="selectPaymentMatchStatus('unmatched')">Unmatched <span class="badge badge-warning">${unmatched.length}</span></button><button class="btn-secondary ${status==='matched'?'active':''}" type="button" role="tab" aria-selected="${status==='matched'}" onclick="selectPaymentMatchStatus('matched')">Matched <span class="badge badge-success">${matched.length}</span></button></div>${status==='matched'?renderWorkspaceMatchedRows(rows,data):renderWorkspaceUnmatchedRows(rows,tenantOptions)}`;}
else if(state.paymentWorkspaceTab==='conflicts'){const rows=data.conflicts||[];root.innerHTML=`<div class="payments-header"><div><h3>Conflicts &amp; errors</h3><p class="task-meta">Resolve mapping problems, then retry the affected payment.</p></div><button class="btn-secondary" onclick="loadPaymentWorkspace(state.currentProperty._id)">Refresh</button></div>${rows.length?`<div class="overview-table-wrap"><table class="overview-table"><thead><tr><th>Type</th><th>Problem</th><th>Updated</th><th>Action</th></tr></thead><tbody>${rows.map(x=>`<tr><td>${escapeHtml(x.kind||'sync')}</td><td>${escapeHtml(x.message||'Synchronization error')}</td><td>${paymentWorkspaceDate(x.updatedAt)}</td><td>${x.localEntityId?`<button class="overview-row-action" onclick="retryWorkspacePayment('${x.localEntityId}')">Retry</button>`:'Review mappings'}</td></tr>`).join('')}</tbody></table></div>`:paymentWorkspaceEmpty('fa-circle-check','No conflicts','Payment synchronization has no unresolved errors.')}`;}
else if(state.paymentWorkspaceTab==='customers'){
  const rows=data.customers||[],options=data.qbCustomers||[];
  root.innerHTML=`<div class="payments-header"><div><h3>Customer mapping</h3><p class="task-meta">Select all QuickBooks customers for each tenant. Choose one default for new outgoing payments.</p></div><button class="btn-secondary" onclick="loadPaymentWorkspace(state.currentProperty._id)">Refresh</button></div><div class="overview-table-wrap"><table class="overview-table"><thead><tr><th>Tenant</th><th>Unit</th><th>Incoming customers</th><th>Outgoing default</th><th></th></tr></thead><tbody>${rows.map(x=>{
    const linked=x.customers|| (x.customerId?[{customerId:x.customerId,customerDisplayName:x.customerDisplayName}]:[]);
    const ids=new Set(linked.map(c=>String(c.customerId)));
    const choices=[...new Map([...linked.map(c=>({id:c.customerId,name:c.customerDisplayName||c.customerId})),...options].map(c=>[String(c.id),c])).values()];
    return `<tr><td><strong>${escapeHtml(x.tenantName)}</strong></td><td>${escapeHtml(x.unitNumber||'—')}</td><td><div id="qbCustomers-${x.tenantId}" style="max-height:180px;overflow:auto">${choices.map(c=>`<label style="display:block"><input type="checkbox" value="${escapeHtml(c.id)}" ${ids.has(String(c.id))?'checked':''} onchange="updateWorkspaceCustomerDefault('${x.tenantId}')"> ${escapeHtml(c.name)}</label>`).join('')}</div></td><td><select id="qbCustomer-${x.tenantId}"><option value="">Not mapped</option>${choices.filter(c=>ids.has(String(c.id))).map(c=>`<option value="${escapeHtml(c.id)}" ${String(c.id)===String(x.customerId)?'selected':''}>${escapeHtml(c.name)}</option>`).join('')}</select></td><td><button class="overview-row-action" id="qbSaveCustomer-${x.tenantId}" onclick="saveWorkspaceCustomer('${x.tenantId}')">Save</button></td></tr>`;
  }).join('')}</tbody></table></div>`;
}
else if(state.paymentWorkspaceTab==='mappings'){const groups=[['Income items',data.mappingHealth?.incomeItems||[]],['Accounts',data.mappingHealth?.accounts||[]]];root.innerHTML=`<div class="payments-header"><div><h3>Accounts &amp; items</h3><p class="task-meta">Review mapping health here. Use the mapping modal to make changes.</p></div><button class="btn-primary" onclick="openQuickBooksSettings()">Edit mappings</button></div><div class="overview-grid">${groups.map(([name,items])=>`<section class="property-panel overview-span-6"><h3>${name}</h3>${items.map(x=>`<div class="overview-row"><span>${escapeHtml(x.label)}</span><strong>${x.mapped?escapeHtml(x.name||'Mapped'):'Not mapped'}</strong></div>`).join('')}</section>`).join('')}</div>`;}
else{const rows=data.activity||[];root.innerHTML=`<div class="payments-header"><div><h3>QuickBooks activity</h3><p class="task-meta">Recent synchronization attempts for this property.</p></div><button class="btn-secondary" onclick="loadPaymentWorkspace(state.currentProperty._id)">Refresh</button></div>${rows.length?`<div class="overview-table-wrap"><table class="overview-table"><thead><tr><th>Record</th><th>Operation</th><th>Status</th><th>QuickBooks ID</th><th>Updated</th></tr></thead><tbody>${rows.map(x=>`<tr><td>${escapeHtml(x.localEntityType||'Record')} ${escapeHtml(String(x.localEntityId||'').slice(-6))}</td><td>${escapeHtml(x.operation||'sync')}</td><td>${escapeHtml(x.status||'pending')}</td><td>${escapeHtml(x.quickBooksEntityId||'—')}</td><td>${paymentWorkspaceDate(x.updatedAt)}</td></tr>`).join('')}</tbody></table></div>`:paymentWorkspaceEmpty('fa-clock-rotate-left','No activity','No QuickBooks synchronization attempts are recorded.')}`;}}

async function linkWorkspacePayment(sourceType,entityId){const paymentId=document.getElementById(`qbMatch-${sourceType}-${entityId}`)?.value;if(!paymentId)return showNotification('Select a local payment','error');await resolveWorkspaceAction('link',{sourceType,entityId,paymentId},'Payment linked without creating a duplicate');}

async function importWorkspacePayment(sourceType,entityId){const tenantId=document.getElementById(`qbImport-${sourceType}-${entityId}`)?.value;if(!tenantId)return showNotification('Select a tenant','error');if(!confirm('Import this QuickBooks payment into the local ledger?'))return;await resolveWorkspaceAction('import',{sourceType,entityId,tenantId,applyTo:'rent'},'QuickBooks payment imported');}

async function resolveWorkspaceAction(action,body,message){try{const response=await fetch(`${API_URL}/properties/${state.currentProperty._id}/quickbooks/payment-workspace/${action}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),data=await response.json();if(!response.ok)throw new Error(data.message||'Unable to resolve payment');await loadPayments(state.currentProperty._id,true);showNotification(message,'success');}catch(error){showNotification(error.message,'error');}}

function updateWorkspaceCustomerDefault(tenantId){
  const select=document.getElementById(`qbCustomer-${tenantId}`),previous=select.value;
  const checked=[...document.querySelectorAll(`#qbCustomers-${tenantId} input:checked`)];
  select.innerHTML=checked.length ? checked.map(input=>`<option value="${escapeHtml(input.value)}">${escapeHtml(input.parentElement.textContent.trim())}</option>`).join('') : '<option value="">Not mapped</option>';
  if(checked.some(input=>input.value===previous))select.value=previous;
}

async function saveWorkspaceCustomer(tenantId){
  const propertyId=state.currentProperty?._id,button=document.getElementById(`qbSaveCustomer-${tenantId}`);if(button?.disabled)return;
  if(button){button.disabled=true;button.textContent='Saving…';}
  setQuickBooksProgress('payments','Saving customer mapping…');
  const customerId=document.getElementById(`qbCustomer-${tenantId}`)?.value||'';
  const customerIds=[...document.querySelectorAll(`#qbCustomers-${tenantId} input:checked`)].map(input=>input.value);
  let mappingSaved=false;
  try{
    const response=await fetch(`${API_URL}/properties/${propertyId}/quickbooks/customer-mapping/${tenantId}`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({customerId,customerIds})}),data=await response.json();
    if(!response.ok)throw new Error(data.message||'Unable to save customer mapping');mappingSaved=true;
    if(String(state.currentProperty?._id)!==String(propertyId))return;
    if(button)button.textContent='Preparing payments…';
    const workspace=await loadPaymentWorkspace(propertyId,true);
    if(!workspace)throw new Error('Mapping saved, but payments could not refresh. Use Retry in the payment section.');
    showNotification(customerIds.length?'Customers mapped. Payments updated.':'Mapping removed. Payments updated.','success');
  }catch(error){if(!mappingSaved)setQuickBooksProgress('payments',error.message,'error');showNotification(error.message,'error');}
  finally{if(button){button.disabled=false;button.textContent='Save';}}
}

async function retryWorkspacePayment(paymentId){await syncPaymentQuickBooks(paymentId);await loadPaymentWorkspace(state.currentProperty._id,true);}
