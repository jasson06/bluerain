const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const createAuth = require('../server/flows/auth');
const createTenants = require('../server/flows/tenants');

const serverSource = fs.readFileSync(path.join(__dirname, '../server.js'), 'utf8');
const tenantSchema = vm.runInNewContext(
    `${serverSource.slice(serverSource.indexOf('const tenantSchema ='), serverSource.indexOf('const MAINTENANCE_WORKFLOW_STAGES ='))}\ntenantSchema`,
    { mongoose }
);
const TenantNotesModel = mongoose.model('TenantNoteAuthorsTest', tenantSchema);

function api() {
    const tenantId = String(new mongoose.Types.ObjectId());
    const noteId = String(new mongoose.Types.ObjectId());
    const notes = [
        { _id: noteId, text: 'Original', authorRole: 'manager', authorName: 'Original Manager', createdAt: '2026-11-01T00:00:00.000Z' },
        { _id: String(new mongoose.Types.ObjectId()), text: 'Other note' }
    ];
    const app = express();
    app.use(express.json());
    const lean = jest.fn(async () => ({ notesHistory: notes }));
    const select = jest.fn(() => ({ lean }));
    const managerId = String(new mongoose.Types.ObjectId());
    const managerLean = jest.fn(async () => ({ name: 'Posting Manager' }));
    const context = {
        app, mongoose, jwt, JWT_SECRET: 'tenant-notes-test-secret',
        Manager: { findById: jest.fn(() => ({ select: () => ({ lean: managerLean }) })) },
        Tenant: { findOneAndUpdate: jest.fn((filter, update) => {
            const note = filter._id === tenantId && notes.find(item => item._id === filter['notesHistory._id']);
            if (!note) return { select: () => ({ lean: async () => null }) };
            note.text = update.$set['notesHistory.$.text'];
            return { select };
        }), findByIdAndUpdate: jest.fn((id, patch) => {
            const doc = new TenantNotesModel({ notesHistory: [patch.$push.notesHistory] });
            notes.push(doc.toObject().notesHistory[0]);
            return { select };
        }) }
    };
    Object.assign(context, createAuth(context));
    const flow = createTenants(context);
    flow.patch_api_tenants_id_notes_noteId();
    flow.post_api_tenants_id_notes();
    flow.delete_api_tenants_id_notes_noteId();
    const token = jwt.sign({ managerId }, context.JWT_SECRET);
    return { app, context, token, managerId, managerLean, tenantId, noteId, notes, lean, select, endpoint: `/api/tenants/${tenantId}/notes/${noteId}` };
}

test('posting a tenant note persists the authenticated manager name and role through the real schema', async () => {
    const { app, context, token, managerId, tenantId, notes } = api();
    const oldNotes = notes.slice();
    const response = await request(app).post(`/api/tenants/${tenantId}/notes`).set('Authorization', `Bearer ${token}`)
        .send({ text: '  New note  ', authorRole: 'tenant', authorName: 'Impersonated Manager', managerId: 'other' }).expect(200);
    expect(context.Manager.findById).toHaveBeenCalledWith(managerId);
    expect(context.Tenant.findByIdAndUpdate).toHaveBeenCalledWith(tenantId, {
        $push: { notesHistory: { text: 'New note', authorRole: 'manager', authorName: 'Posting Manager', createdAt: expect.any(Date) } }
    }, { new: true, runValidators: true });
    expect(response.body.notes.slice(0, 2)).toEqual(oldNotes);
    expect(response.body.notes[2]).toMatchObject({ text: 'New note', authorRole: 'manager', authorName: 'Posting Manager' });
    expect(response.body.notes[2]._id).toBeTruthy();
    expect(response.body.notes[2].createdAt).toBeTruthy();
});

test.each(['', ' ', null, 123, {}, []])('posting rejects invalid note text %p', async text => {
    const { app, context, token, tenantId } = api();
    await request(app).post(`/api/tenants/${tenantId}/notes`).set('Authorization', `Bearer ${token}`).send({ text }).expect(400);
    expect(context.Tenant.findByIdAndUpdate).not.toHaveBeenCalled();
});

test('posting notes rejects unsigned, expired and nonmanager sessions', async () => {
    const { app, context, tenantId } = api();
    const endpoint = `/api/tenants/${tenantId}/notes`;
    await request(app).post(endpoint).send({ text: 'New note' }).expect(401);
    for (const claims of [
        { managerId: String(new mongoose.Types.ObjectId()), exp: 1 },
        { tenantPortalTenantId: 'tenant' }, { vendorId: 'vendor' }
    ]) {
        const token = jwt.sign(claims, context.JWT_SECRET);
        await request(app).post(endpoint).set('Authorization', `Bearer ${token}`).send({ text: 'New note' }).expect(401);
    }
    expect(context.Manager.findById).not.toHaveBeenCalled();
    expect(context.Tenant.findByIdAndUpdate).not.toHaveBeenCalled();
});

test('missing manager accounts or profile names cannot silently create unattributed notes', async () => {
    const { app, context, managerLean, token, tenantId } = api();
    managerLean.mockResolvedValueOnce(null).mockResolvedValueOnce({ name: '   ' });
    for (const status of [401, 400]) {
        await request(app).post(`/api/tenants/${tenantId}/notes`).set('Authorization', `Bearer ${token}`).send({ text: 'New note' }).expect(status);
    }
    expect(context.Tenant.findByIdAndUpdate).not.toHaveBeenCalled();
});

test('posting reports missing tenants and invalid IDs without a success fallback', async () => {
    const { app, token, lean, tenantId } = api();
    await request(app).post('/api/tenants/invalid/notes').set('Authorization', `Bearer ${token}`).send({ text: 'New note' }).expect(400);
    lean.mockResolvedValueOnce(null);
    await request(app).post(`/api/tenants/${tenantId}/notes`).set('Authorization', `Bearer ${token}`).send({ text: 'New note' }).expect(404);
});

describe('tenant note attachments', () => {
    let files;
    beforeEach(() => {
        files = {
            insertMany: jest.fn(async () => {}),
            deleteMany: jest.fn(async () => {}),
            findOne: jest.fn()
        };
        mongoose.models.TenantNoteFile = files;
    });
    afterEach(() => { delete mongoose.models.TenantNoteFile; });

    test('uploads attachments with the note and only returns their metadata', async () => {
        const { app, token, tenantId } = api();
        const response = await request(app).post(`/api/tenants/${tenantId}/notes`)
            .set('Authorization', `Bearer ${token}`)
            .field('text', 'Lease documents')
            .attach('attachments', Buffer.from('%PDF-1.4 test'), 'lease.pdf')
            .attach('attachments', Buffer.from([0x50, 0x4b, 0x03, 0x04]), 'letter.docx')
            .expect(200);
        const documents = files.insertMany.mock.calls[0][0];
        const note = response.body.notes[2];
        expect(note.text).toBe('Lease documents');
        expect(note.attachments.map(item => item.name)).toEqual(['lease.pdf', 'letter.docx']);
        expect(note.attachments[0].fileId).toBe(String(documents[0]._id));
        expect(note.attachments[0]).not.toHaveProperty('data');
        expect(String(documents[0].noteId)).toBe(note._id);
        expect(documents[0].data.toString()).toBe('%PDF-1.4 test');
    });

    test('generates a small photo thumbnail without returning the original image', async () => {
        const { app, token, tenantId } = api();
        const image = await require('sharp')({ create: { width: 400, height: 300, channels: 3, background: '#ff0000' } }).png().toBuffer();
        const response = await request(app).post(`/api/tenants/${tenantId}/notes`)
            .set('Authorization', `Bearer ${token}`)
            .field('text', 'Photo')
            .attach('attachments', image, 'photo.png')
            .expect(200);
        const attachment = response.body.notes[2].attachments[0];
        expect(attachment.thumbnail).toMatch(/^data:image\/jpeg;base64,/);
        const thumbnail = Buffer.from(attachment.thumbnail.split(',')[1], 'base64');
        expect(await require('sharp')(thumbnail).metadata()).toMatchObject({ width: 120, height: 90 });
        expect(attachment).not.toHaveProperty('data');
    });

    test('rejects invalid files and oversize attachments without creating a note', async () => {
        const { app, context, token, tenantId } = api();
        const url = `/api/tenants/${tenantId}/notes`;
        await request(app).post(url).set('Authorization', `Bearer ${token}`)
            .field('text', 'Note').attach('attachments', Buffer.from('not a PDF'), 'fake.pdf').expect(400);
        await request(app).post(url).set('Authorization', `Bearer ${token}`)
            .field('text', 'Note').attach('attachments', Buffer.alloc(5 * 1024 * 1024 + 1), 'large.pdf').expect(400);
        expect(files.insertMany).not.toHaveBeenCalled();
        expect(context.Tenant.findByIdAndUpdate).not.toHaveBeenCalled();
    });

    test('removes uploaded files if the tenant does not exist', async () => {
        const { app, token, tenantId, lean } = api();
        lean.mockResolvedValueOnce(null);
        await request(app).post(`/api/tenants/${tenantId}/notes`).set('Authorization', `Bearer ${token}`)
            .field('text', 'Note').attach('attachments', Buffer.from('%PDF-1.4 test'), 'lease.pdf').expect(404);
        expect(files.deleteMany).toHaveBeenCalledWith({ tenantId, noteId: expect.any(mongoose.Types.ObjectId) });
    });

    test('deleting a note also deletes its attachments', async () => {
        const { app, context, tenantId, noteId } = api();
        context.Tenant.findByIdAndUpdate.mockReturnValue({ select: () => ({ lean: async () => ({ notesHistory: [] }) }) });
        await request(app).delete(`/api/tenants/${tenantId}/notes/${noteId}`).expect(200);
        expect(files.deleteMany).toHaveBeenCalledWith({ tenantId, noteId });
    });

    test('serves attachments only to managers and only when linked to the requested note', async () => {
        const { app, context, token, tenantId, noteId } = api();
        const fileId = String(new mongoose.Types.ObjectId());
        const url = `/api/tenants/${tenantId}/notes/${noteId}/attachments/${fileId}`;
        context.Tenant.exists = jest.fn(async () => true);
        files.findOne.mockResolvedValue({ mime: 'application/pdf', data: Buffer.from('%PDF-1.4') });
        await request(app).get(url).expect(401);
        const response = await request(app).get(url).set('Authorization', `Bearer ${token}`).expect(200);
        expect(response.headers['content-type']).toContain('application/pdf');
        expect(response.headers['x-content-type-options']).toBe('nosniff');
        expect(response.body.toString()).toBe('%PDF-1.4');
        expect(context.Tenant.exists).toHaveBeenCalledWith({
            _id: tenantId, notesHistory: { $elemMatch: { _id: noteId, 'attachments.fileId': fileId } }
        });
        expect(files.findOne).toHaveBeenCalledWith({ _id: fileId, tenantId, noteId });
        context.Tenant.exists.mockResolvedValueOnce(false);
        await request(app).get(url).set('Authorization', `Bearer ${token}`).expect(404);
        expect(files.findOne).toHaveBeenCalledTimes(1);
    });
});

test.each(['property', 'portfolio'])('%s tenant card posts attachments and updates the notes without reloading', async mode => {
    const source = fs.readFileSync(path.join(__dirname, '../dist/property-management/js/tenants.js'), 'utf8');
    const input = { value: 'A photo' };
    const attachment = new Blob(['image'], { type: 'image/png' });
    const fileInput = { files: [attachment], value: 'photo.png' };
    const button = {};
    const label = { textContent: 'photo.png' };
    const selection = { hidden: false, querySelector: () => label };
    const messages = { innerHTML: '', scrollHeight: 100, scrollTop: 0 };
    const count = { textContent: '0' };
    const badge = { innerHTML: '' };
    const card = { querySelector: selector => ({
        '.tenant-card-thread .maintenance-thread-messages': messages,
        '[data-tenant-card-note-count]': count,
        '.portfolio-note-count': badge
    })[selector] };
    const form = {
        dataset: {},
        closest: () => card,
        querySelector: selector => selector === 'input[name="message"]' ? input : selector === 'input[name="attachments"]' ? fileInput : selector === '.tenant-note-attachment-selection' ? selection : button
    };
    fileInput.form = form;
    const notes = [{ _id: 'note-a', text: 'A photo', authorName: 'Manager', attachments: [{ fileId: 'file-a', name: 'photo.png', mime: 'image/png' }] }];
    const context = vm.createContext({
        state: {
            tenants: [{ _id: 'tenant-a' }], allTenants: [{ _id: 'tenant-a' }],
            portfolioWorkspaceMode: mode === 'portfolio' ? 'tenants' : 'properties',
            portfolioTenantView: 'grid',
            portfolioPageCache: { '/api/portfolio/tenants?page=1': {}, '/api/portfolio/rent?page=1': {} },
            portfolioNotesContext: { type: 'tenant', id: 'tenant-a' }
        },
        FormData, console,
        managerSessionRequest: jest.fn(async () => ({ ok: true, json: async () => ({ notes }) })),
        escapeHtml: value => String(value),
        invalidateCache: jest.fn(), renderPortfolioNotesPanel: jest.fn(),
        renderTenants: jest.fn(), renderUnifiedPortfolioWorkspace: jest.fn(), showNotification: jest.fn()
    });
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../dist/property-management/js/notes.js'), 'utf8'), context);
    context.renderPortfolioNotesPanel = jest.fn();
    vm.runInContext(source.slice(source.indexOf('async function sendTenantCardNote('), source.indexOf('async function deleteTenantCardNote(')), context);
    await context.sendTenantCardNote({ preventDefault() {}, currentTarget: form }, 'tenant-a');
    const options = context.managerSessionRequest.mock.calls[0][1];
    expect(options.body.get('text')).toBe('A photo');
    expect(options.body.getAll('attachments')).toHaveLength(1);
    expect(options.headers).toBeUndefined();
    expect(messages.innerHTML).toContain('A photo');
    expect(messages.innerHTML).toContain('photo.png');
    expect(messages.scrollTop).toBe(100);
    expect(count.textContent).toBe(1);
    expect(badge.innerHTML).toContain('1');
    expect(input.value).toBe('');
    expect(fileInput.value).toBe('');
    expect(context.state.tenants[0].notesHistory).toEqual(notes);
    expect(context.state.allTenants[0].notesHistory).toEqual(notes);
    expect(context.state.portfolioPageCache['/api/portfolio/tenants?page=1']).toBeUndefined();
    expect(context.state.portfolioPageCache['/api/portfolio/rent?page=1']).toBeDefined();
    expect(context.renderPortfolioNotesPanel).toHaveBeenCalled();
    expect(context.renderTenants).not.toHaveBeenCalled();
    expect(context.renderUnifiedPortfolioWorkspace).not.toHaveBeenCalled();
    expect(context.showNotification).not.toHaveBeenCalled();
});

test('a failed card note keeps the draft and existing messages', async () => {
    const source = fs.readFileSync(path.join(__dirname, '../dist/property-management/js/tenants.js'), 'utf8');
    const input = { value: 'Draft' };
    const fileInput = { files: [], value: '' };
    const messages = { innerHTML: 'Existing notes' };
    const form = {
        dataset: {},
        closest: () => ({ querySelector: () => messages }),
        querySelector: selector => selector === 'input[name="message"]' ? input : selector === 'input[name="attachments"]' ? fileInput : {}
    };
    const context = vm.createContext({
        state: { tenants: [], allTenants: [] }, console: { error: jest.fn() },
        managerSessionRequest: jest.fn(async () => ({ ok: false, json: async () => ({ message: 'Upload failed' }) })),
        showNotification: jest.fn(), renderTenants: jest.fn(), renderUnifiedPortfolioWorkspace: jest.fn()
    });
    vm.runInContext(source.slice(source.indexOf('async function sendTenantCardNote('), source.indexOf('async function deleteTenantCardNote(')), context);
    await context.sendTenantCardNote({ preventDefault() {}, currentTarget: form }, 'tenant-a');
    expect(input.value).toBe('Draft');
    expect(messages.innerHTML).toBe('Existing notes');
    expect(context.showNotification).toHaveBeenCalledWith('Upload failed', 'error');
    expect(context.renderUnifiedPortfolioWorkspace).not.toHaveBeenCalled();
});

test.each([
    ['image/jpeg', 'img'],
    ['application/pdf', 'iframe']
])('opens %s attachments in a full-screen dialog and releases the preview', async (mime, tag) => {
    const nodes = [];
    const document = {
        createElement: jest.fn(type => {
            const node = {
                type, children: [], setAttribute: jest.fn(),
                append(...items) { this.children.push(...items); },
                addEventListener(name, handler) { this[name] = handler; },
                showModal: jest.fn(), remove: jest.fn()
            };
            nodes.push(node);
            return node;
        }),
        body: { append: jest.fn() }
    };
    const url = { createObjectURL: jest.fn(() => 'blob:preview'), revokeObjectURL: jest.fn() };
    const button = { dataset: { tenantId: 'tenant', noteId: 'note', fileId: 'file', fileName: 'file', fileMime: mime }, focus: jest.fn() };
    const context = vm.createContext({
        document, URL: url, console,
        managerSessionRequest: jest.fn(async () => ({ ok: true, blob: async () => new Blob(['content']) })),
        showNotification: jest.fn()
    });
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../dist/property-management/js/notes.js'), 'utf8'), context);
    await context.openTenantNoteAttachment(button);
    const dialog = nodes.find(node => node.type === 'dialog');
    expect(dialog.className).toBe('tenant-note-preview');
    expect(dialog.showModal).toHaveBeenCalled();
    expect(dialog.children[1]).toMatchObject({ type: tag, src: 'blob:preview' });
    dialog.close();
    expect(url.revokeObjectURL).toHaveBeenCalledWith('blob:preview');
    expect(button.focus).toHaveBeenCalled();
});

test('editing a tenant note changes only its text and preserves its ID, timestamp, and other notes', async () => {
    const { app, context, token, tenantId, noteId, notes, select, endpoint } = api();
    const other = { ...notes[1] };
    const response = await request(app).patch(endpoint).set('Authorization', `Bearer ${token}`)
        .send({ text: '  Corrected  ', createdAt: '2000-01-01', _id: 'replacement' }).expect(200);
    expect(response.body.notes).toEqual([
        { _id: noteId, text: 'Corrected', authorRole: 'manager', authorName: 'Original Manager', createdAt: '2026-11-01T00:00:00.000Z' }, other
    ]);
    expect(context.Tenant.findOneAndUpdate).toHaveBeenCalledWith(
        { _id: tenantId, 'notesHistory._id': noteId },
        { $set: { 'notesHistory.$.text': 'Corrected' } },
        { new: true, runValidators: true }
    );
    expect(select).toHaveBeenCalledWith('notesHistory');
});

test.each(['', '   ', null, 123, {}, []])('tenant note edits reject invalid text %p', async text => {
    const { app, context, token, endpoint } = api();
    await request(app).patch(endpoint).set('Authorization', `Bearer ${token}`).send({ text }).expect(400);
    expect(context.Tenant.findOneAndUpdate).not.toHaveBeenCalled();
});

test('tenant note edits scope the note ID to its tenant and validate both IDs', async () => {
    const { app, token, tenantId, noteId } = api();
    for (const [id, note, status] of [
        ['invalid', noteId, 400], [tenantId, 'invalid', 400],
        [tenantId, String(new mongoose.Types.ObjectId()), 404],
        [String(new mongoose.Types.ObjectId()), noteId, 404]
    ]) {
        await request(app).patch(`/api/tenants/${id}/notes/${note}`)
            .set('Authorization', `Bearer ${token}`).send({ text: 'Changed' }).expect(status);
    }
});

test('anonymous, expired, tenant, and vendor sessions cannot edit tenant notes', async () => {
    const { app, context, endpoint } = api();
    await request(app).patch(endpoint).send({ text: 'Changed' }).expect(401);
    for (const claims of [
        { managerId: String(new mongoose.Types.ObjectId()), exp: 1 },
        { tenantPortalTenantId: 'tenant' }, { vendorId: 'vendor' }
    ]) {
        const token = jwt.sign(claims, context.JWT_SECRET);
        await request(app).patch(endpoint).set('Authorization', `Bearer ${token}`).send({ text: 'Changed' }).expect(401);
    }
    expect(context.Tenant.findOneAndUpdate).not.toHaveBeenCalled();
});

test('database failures are logged and surfaced rather than reported as a successful edit', async () => {
    const { app, token, lean, endpoint } = api();
    const error = new Error('Database unavailable');
    lean.mockRejectedValueOnce(error);
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
        const response = await request(app).patch(endpoint).set('Authorization', `Bearer ${token}`).send({ text: 'Changed' }).expect(500);
        expect(response.body.message).toBe('Internal server error');
        expect(log).toHaveBeenCalledWith('Edit tenant note error:', error);
    } finally {
        log.mockRestore();
    }
});

function ui() {
    const original = { textContent: 'Original', replaceWith: jest.fn(), dataset: { tenantId: 'tenant-a', noteId: 'note-a' } };
    const copy = { textContent: 'Original', dataset: { tenantId: 'tenant-a', noteId: 'note-a' } };
    const other = { textContent: 'Other', dataset: { tenantId: 'tenant-b', noteId: 'note-a' } };
    const input = { value: '', focus: jest.fn() };
    const save = {}, cancel = {}, deleteButton = {};
    const listeners = {};
    const form = {
        dataset: {}, replaceWith: jest.fn(),
        querySelector: selector => selector === 'textarea' ? input : cancel,
        querySelectorAll: () => [input, save, cancel],
        addEventListener: (name, handler) => { listeners[name] = handler; }
    };
    const message = {
        dataset: { noteId: 'note-a' },
        querySelector: selector => selector === '[data-tenant-note-text]' ? original : deleteButton
    };
    const button = { dataset: { tenantId: 'tenant-a' }, closest: () => message, focus: jest.fn() };
    const notes = [{ _id: 'note-a', text: 'Corrected <note>', createdAt: '2026-11-01' }];
    const compose = { value: 'Unsent new note' };
    const otherTenant = { _id: 'tenant-b', notesHistory: [] };
    const context = vm.createContext({
        state: {
            tenants: [{ _id: 'tenant-a', notesHistory: [] }, otherTenant],
            allTenants: [{ _id: 'tenant-a', notesHistory: [] }, otherTenant]
        },
        document: {
            createElement: jest.fn(() => form),
            querySelectorAll: jest.fn(() => [original, copy, other]),
            getElementById: jest.fn(() => compose)
        },
        API_URL: '/api', console: { error: jest.fn() },
        managerSessionRequest: jest.fn(async () => ({ ok: true, json: async () => ({ notes }) })),
        showNotification: jest.fn(), invalidateCache: jest.fn(),
        escapeHtml: value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
    });
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../dist/property-management/js/notes.js'), 'utf8'), context);
    const event = () => ({ preventDefault: jest.fn(), stopPropagation: jest.fn() });
    return { context, original, copy, other, input, save, cancel, deleteButton, listeners, form, message, button, notes, compose, otherTenant, event };
}

test('saving edits updates all visible copies and tenant stores without resetting the section or new-note draft', async () => {
    const { context, button, event, input, form, original, copy, other, compose, notes, otherTenant, deleteButton } = ui();
    context.editTenantNote(event(), button);
    expect(input.value).toBe('Original');
    expect(deleteButton.disabled).toBe(true);
    input.value = '  Corrected <note>  ';
    await form.onsubmit(event());
    expect(context.managerSessionRequest).toHaveBeenCalledWith('/api/tenants/tenant-a/notes/note-a', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'Corrected <note>' })
    });
    expect(context.state.tenants[0].notesHistory).toEqual(notes);
    expect(context.state.allTenants[0].notesHistory).toEqual(notes);
    expect(context.state.tenants[1]).toBe(otherTenant);
    expect(original.textContent).toBe('Corrected <note>');
    expect(copy.textContent).toBe('Corrected <note>');
    expect(other.textContent).toBe('Other');
    expect(compose.value).toBe('Unsent new note');
    expect(context.document.getElementById).not.toHaveBeenCalled();
    expect(form.replaceWith).toHaveBeenCalledWith(original);
    expect(deleteButton.disabled).toBe(false);
    expect(button.focus).toHaveBeenCalledWith({ preventScroll: true });
});

test.each(['cancel', 'escape'])('%s leaves the original tenant note unchanged', action => {
    const { context, event, button, input, cancel, listeners, form, original, message } = ui();
    context.editTenantNote(event(), button);
    input.value = 'Unsaved correction';
    if (action === 'cancel') cancel.onclick();
    else listeners.keydown({ key: 'Escape', ...event() });
    expect(form.replaceWith).toHaveBeenCalledWith(original);
    expect(original.textContent).toBe('Original');
    expect(message.dataset.editing).toBeUndefined();
    expect(context.managerSessionRequest).not.toHaveBeenCalled();
});

test('failed edits preserve the draft and permit retry; duplicate saves are blocked', async () => {
    const { context, button, event, input, save, form, original } = ui();
    context.editTenantNote(event(), button);
    input.value = 'Correction draft';
    let finish;
    context.managerSessionRequest.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    const pending = form.onsubmit(event());
    await form.onsubmit(event());
    expect(context.managerSessionRequest).toHaveBeenCalledTimes(1);
    expect(save.disabled).toBe(true);
    finish({ ok: false, json: async () => ({ message: 'Save failed' }) });
    await pending;
    expect(input.value).toBe('Correction draft');
    expect(save.disabled).toBe(false);
    expect(original.textContent).toBe('Original');
    expect(form.replaceWith).not.toHaveBeenCalled();
    expect(context.showNotification).toHaveBeenLastCalledWith('Save failed', 'error');
    expect(context.invalidateCache).not.toHaveBeenCalled();
});

test('blank notes and invalid response shapes never report success', async () => {
    const { context, button, event, input, form } = ui();
    context.editTenantNote(event(), button);
    input.value = '   ';
    await form.onsubmit(event());
    expect(context.managerSessionRequest).not.toHaveBeenCalled();
    expect(context.showNotification).toHaveBeenLastCalledWith('Note text is required', 'error');
    input.value = 'Correction';
    context.managerSessionRequest.mockResolvedValue({ ok: true, json: async () => ({ notes: [] }) });
    await form.onsubmit(event());
    expect(context.showNotification).toHaveBeenLastCalledWith('The server did not return the edited note.', 'error');
    expect(form.replaceWith).not.toHaveBeenCalled();
});

test('only tenant notes get edit controls in shared drawers and the sidebar', () => {
    const { context } = ui();
    const body = { innerHTML: '', querySelectorAll: () => [] };
    const list = { innerHTML: '', querySelectorAll: () => [] };
    const nodes = {
        notesDrawerBody: body, portfolioNotesList: list,
        portfolioNotesSidebar: { style: {} }, portfolioNotesMeta: {},
        portfolioNotesForm: { style: {} }, portfolioNotesInput: {}
    };
    context.document.getElementById.mockImplementation(id => nodes[id]);
    const notes = [{ _id: 'note-a', text: '<note>', authorRole: 'manager', authorName: 'Saved <Manager>' }];
    context.state.notesDrawerContext = { type: 'tenant', id: 'tenant-a' };
    context.renderNotesDrawerMessages(notes);
    expect(body.innerHTML).toContain('class="notes-drawer-edit tenant-note-edit"');
    expect(body.innerHTML).toContain('data-tenant-note-text');
    expect(body.innerHTML).toContain('Saved &lt;Manager&gt;');
    context.state.notesDrawerContext = { type: 'application', id: 'application-a' };
    context.renderNotesDrawerMessages(notes);
    expect(body.innerHTML).not.toContain('tenant-note-edit');
    context.state.allTenants[0].notesHistory = notes;
    context.state.portfolioNotesContext = { type: 'tenant', id: 'tenant-a' };
    context.renderPortfolioNotesPanel();
    expect(list.innerHTML).toContain('class="portfolio-notes-edit tenant-note-edit"');
    expect(list.innerHTML).toContain('data-tenant-note-text');
    expect(list.innerHTML).toContain('Saved &lt;Manager&gt;');
});

test.each(['card', 'sidebar', 'drawer'])('%s tenant note posting uses the manager session and keeps returned authorship', async surface => {
    const notes = [{ _id: 'note-a', text: 'New note', authorRole: 'manager', authorName: 'Posting Manager' }];
    const input = { value: 'New note' };
    const submit = {};
    const form = {
        dataset: {},
        closest: () => null,
        querySelector: selector => selector === 'input[name="attachments"]' ? null : selector.startsWith('input') ? input : submit,
        addEventListener: jest.fn()
    };
    let drawerSubmit;
    const context = vm.createContext({
        state: {
            tenants: [{ _id: 'tenant-a', notesHistory: [] }],
            allTenants: [{ _id: 'tenant-a', notesHistory: [] }],
            notesDrawerContext: { type: 'tenant', id: 'tenant-a' },
            portfolioNotesContext: { type: 'tenant', id: 'tenant-a' }
        },
        document: { getElementById: () => ({ addEventListener: (name, handler) => { drawerSubmit = handler; } }) },
        managerSessionRequest: jest.fn(async () => ({ ok: true, json: async () => ({ notes }) })),
        fetch: jest.fn(), console: { error: jest.fn() }, showNotification: jest.fn(), invalidateCache: jest.fn(),
        localStorage: { getItem: () => 'Different Viewer' },
        renderTenants: jest.fn(), renderUnifiedPortfolioWorkspace: jest.fn(),
        renderNotesDrawerMessages: jest.fn(), setNotesDrawerLoading: jest.fn()
    });
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../dist/property-management/js/notes.js'), 'utf8'), context);
    context.renderPortfolioNotesPanel = jest.fn();
    context.getNotesDrawerElements = () => ({ inputEl: input });
    context.setNotesDrawerLoading = jest.fn();
    context.renderNotesDrawerMessages = jest.fn();
    const source = fs.readFileSync(path.join(__dirname, '../dist/property-management/js/tenants.js'), 'utf8');
    vm.runInContext(source.slice(source.indexOf('async function sendTenantCardNote('), source.indexOf('async function deleteTenantCardNote(')), context);
    if (surface === 'card') {
        await context.sendTenantCardNote({ preventDefault() {}, currentTarget: form }, 'tenant-a');
    } else if (surface === 'sidebar') {
        await context.savePortfolioNote('New note');
    } else {
        const startup = fs.readFileSync(path.join(__dirname, '../dist/property-management/js/property-management.js'), 'utf8');
        vm.runInContext(startup.slice(startup.indexOf("document.getElementById('notesDrawerForm')?.addEventListener"), startup.indexOf('// Handle Edit Invite modal submit')), context);
        await drawerSubmit({ preventDefault() {} });
    }
    expect(context.fetch).not.toHaveBeenCalled();
    expect(context.managerSessionRequest).toHaveBeenCalledTimes(1);
    const [url, options] = context.managerSessionRequest.mock.calls[0];
    expect(url).toBe('/api/tenants/tenant-a/notes');
    expect(options.method).toBe('POST');
    expect(JSON.parse(options.body).text).toBe('New note');
    expect(context.state.tenants[0].notesHistory).toEqual(notes);
    expect(context.state.allTenants[0].notesHistory).toEqual(notes);
});
