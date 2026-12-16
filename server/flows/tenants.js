// tenants flow. Shared dependencies remain live through serverContext.
// Route registration is invoked by server.js in its original order.
const { notifyManagers } = require('../manager-notifications');
module.exports = function createFlow(serverContext) {
const tenantLifecycle = require('../tenant-lifecycle');
const paymentBalances = require('../payment-balances')(serverContext);

const noteUpload = require('multer')({
  storage: require('multer').memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 5, fields: 1 }
}).array('attachments', 5);

function tenantNoteFiles() {
  const mongoose = serverContext.mongoose;
  return mongoose.models.TenantNoteFile || mongoose.model('TenantNoteFile', new mongoose.Schema({
    tenantId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    noteId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    name: String,
    mime: String,
    data: Buffer
  }));
}

function noteFileType(file) {
  const name = file.originalname.toLowerCase();
  const bytes = file.buffer;
  if (name.endsWith('.pdf') && bytes.subarray(0, 5).toString() === '%PDF-') return 'application/pdf';
  if (/\.(jpg|jpeg)$/.test(name) && bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (name.endsWith('.png') && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (name.endsWith('.docx') && bytes.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]))) return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (name.endsWith('.doc') && bytes.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))) return 'application/msword';
  return null;
}

function parseNoteAttachments(req, res, next) {
  if (!req.is('multipart/form-data')) return next();
  noteUpload(req, res, err => {
    if (err) return res.status(400).json({ message: 'Choose up to 5 files, each no larger than 5 MB.' });
    next();
  });
}

function invalidTenantUpdate(body, propertyId) {
  return !body || Array.isArray(body) || typeof body !== 'object' ||
    (body.projectId !== undefined && String(body.projectId) !== propertyId) ||
    Object.keys(body).some(key => key.includes('.') || key.startsWith('$') ||
      ['transferFrom','transferTo','__proto__','constructor','prototype'].includes(key));
}

function get_api_properties_propertyId_tenants() {
// Tenant Routes
serverContext.app.get('/api/properties/:propertyId/tenants', async (req, res) => {
  try {
    const tenants = await serverContext.Tenant.find({ projectId: req.params.propertyId })
      .populate('unitId');
    res.json(tenants);
  } catch (error) {
    console.error('Error fetching tenants:', error);
    res.status(500).json({ message: 'Server error' });
  }
});
}

function post_api_properties_propertyId_tenants() {
serverContext.app.post('/api/properties/:propertyId/tenants', async (req, res) => {
  let session;
  try {
    if (invalidTenantUpdate(req.body, req.params.propertyId)) return res.status(400).json({message:'Transfer links and property assignments cannot be set here'});
    if (req.body.leaseStatus === 'terminated') return res.status(400).json({ message: 'Create the tenant first, then use Terminate lease to review the final charge and possession' });
    // Ensure leaseHolders is always an array of objects
    const leaseHolders = Array.isArray(req.body.leaseHolders)
      ? req.body.leaseHolders.filter(h => h && h.name)
      : [];

    const data = {
      ...req.body,
      projectId: req.params.propertyId,
      leaseHolders,
      leaseHistory: []
    };
    let tenant;
    if (data.unitId) {
      session = await serverContext.mongoose.startSession();
      await session.withTransaction(async () => {
        tenant = new serverContext.Tenant(data);
        const result = await serverContext.Unit.updateOne({_id:data.unitId,projectId:data.projectId,status:'vacant',tenant:null},
          {$set:{status:'occupied',tenant:tenant._id}}, {session});
        if (!result.matchedCount) throw Object.assign(new Error('Choose an available unit in this property'),{status:409});
        await tenant.save({session});
      });
    } else {
      tenant = new serverContext.Tenant(data);
      await tenant.save();
    }
    notifyManagers(serverContext, 'tenantAdded', { projectId: tenant.projectId, recordId: tenant._id, detail: tenant.name });
    res.status(201).json(tenant);
  } catch (error) {
    if (error.status) return res.status(error.status).json({message:error.message});
    console.error('Error creating tenant:', error);
    res.status(500).json({ message: 'Server error' });
  } finally {
    if (session) await session.endSession();
  }
});
}

function post_api_properties_projectId_tenants_tenantId_transfer() {
  require('../tenant-transfer')(serverContext);
}

function put_api_properties_propertyId_tenants_tenantId() {
serverContext.app.put('/api/properties/:propertyId/tenants/:tenantId', async (req, res) => {
  let session;
  try {
    if (invalidTenantUpdate(req.body, req.params.propertyId)) return res.status(400).json({message:'Transfer links and property assignments cannot be edited'});
    const scope = { _id: req.params.tenantId, projectId: req.params.propertyId };
    const existing = await serverContext.Tenant.findOne(scope);
    if (!existing) return res.status(404).json({ message: 'Tenant not found' });
    if (req.body.termination !== undefined) {
      let termination;
      try { termination = tenantLifecycle.reviewedTermination(existing, req.body.termination); }
      catch (error) { return res.status(400).json({ message: error.message }); }
      session = await serverContext.mongoose.startSession();
      await session.withTransaction(async () => {
        const tenant = await serverContext.Tenant.findOne(scope).session(session);
        if (!tenant) throw new Error('Tenant no longer exists');
        termination = tenantLifecycle.reviewedTermination(tenant, req.body.termination);
        if (tenant.termination?.possessionReturned && !termination.possessionReturned) throw new Error('Possession return cannot be undone through termination');
        if (tenant.termination?.effectiveDate && new Date(tenant.termination.effectiveDate).getTime() !== termination.effectiveDate.getTime()) throw new Error('The reviewed termination date cannot be changed');
        tenant.termination = termination;
        tenant.leaseStatus = 'terminated';
        tenant.leaseRenewal = 'terminate';
        const period = `${termination.effectiveDate.getFullYear()}-${String(termination.effectiveDate.getMonth() + 1).padStart(2, '0')}`;
        if (!tenant.monthlyOverrides) tenant.monthlyOverrides = new Map();
        const previous = tenant.monthlyOverrides.get(period);
        tenant.monthlyOverrides.set(period, { ...(previous?.toObject ? previous.toObject() : previous), expectedRent: termination.finalRent });
        await tenant.save({ session });
        if (termination.possessionReturned && tenant.unitId) {
          await serverContext.Unit.updateOne(
            { _id: tenant.unitId, projectId: req.params.propertyId, tenant: tenant._id },
            { $set: { status: termination.unitDisposition, tenant: null } }, { session }
          );
        }
        await paymentBalances.refreshTenant(tenant._id, session);
      });
      return res.json(await serverContext.Tenant.findOne(scope));
    }
    if (req.body.leaseStatus === 'terminated' && existing.leaseStatus !== 'terminated') return res.status(400).json({ message: 'Use Terminate lease to review the final charge and possession' });
    if (existing.termination?.effectiveDate && req.body.leaseStatus && req.body.leaseStatus !== 'terminated') return res.status(400).json({ message: 'Create a new lease record instead of reactivating a terminated lease' });
    if (existing.termination?.effectiveDate) {
      const changedHistory = ['unitId','leaseStart','leaseEnd','baseRent','waterFee','trashFee','adminFee'].some(key => {
        if (req.body[key] === undefined) return false;
        if (key === 'leaseStart' || key === 'leaseEnd') return String(req.body[key] || '').slice(0,10) !== (existing[key] ? new Date(existing[key]).toISOString().slice(0,10) : '');
        return String(req.body[key] ?? '') !== String(existing[key] ?? '');
      });
      const oldRent = serverContext.computeTenantPostedMonthlyRent(existing);
      const newRent = serverContext.computeTenantPostedMonthlyRent({...existing.toObject(),...req.body});
      if (changedHistory || oldRent !== newRent) return res.status(400).json({message:'Keep the terminated lease charges and unit history unchanged. Use Review termination for final rent or possession.'});
    }
    try { tenantLifecycle.updatedLeaseHistory(existing, req.body); }
    catch (error) { return res.status(400).json({message:error.message}); }
    const desiredUnit = req.body.unitId === undefined ? existing.unitId : req.body.unitId;
    const desiredStatus = req.body.leaseStatus || existing.leaseStatus;
    if (desiredUnit && !['terminated','expired'].includes(desiredStatus)) {
      const unit = await serverContext.Unit.findOne({_id:desiredUnit,projectId:req.params.propertyId});
      if (!unit || (unit.tenant && String(unit.tenant) !== String(existing._id))) return res.status(409).json({message:'Choose a unit in this property that is not assigned to another tenant'});
    }
    // Ensure leaseHolders is always an array of objects
    const leaseHolders = Array.isArray(req.body.leaseHolders)
      ? req.body.leaseHolders.filter(h => h && h.name)
      : (existing.leaseHolders || []);

    session = await serverContext.mongoose.startSession();
    let tenant;
    await session.withTransaction(async () => {
      const current = await serverContext.Tenant.findOne(scope).session(session);
      if (!current) throw new Error('Tenant no longer exists');
      if (current.termination?.effectiveDate && (!existing.termination?.effectiveDate || desiredStatus !== 'terminated')) throw new Error('The lease was terminated. Reload the tenant before editing.');
      const leaseHistory = tenantLifecycle.updatedLeaseHistory(current, req.body);
      const updates = {...req.body,leaseHolders,leaseHistory};
      delete updates.priorLease;
      delete updates.leaseHistoryAction;
      tenant = await serverContext.Tenant.findOneAndUpdate(
        scope, updates, { new: true, runValidators: true, session }
      );
      if (req.body.leaseHistoryAction || leaseHistory.length !== (current.leaseHistory || []).length) await paymentBalances.refreshTenant(tenant._id, session);
      const oldUnitId = String(current.unitId || ''), newUnitId = String(tenant.unitId || '');
      if (oldUnitId !== newUnitId && oldUnitId && !tenantLifecycle.isFormerTenant(current)) {
        await serverContext.Unit.updateOne({ _id: oldUnitId, projectId: req.params.propertyId, tenant: current._id }, { $set: { status: 'vacant', tenant: null } }, {session});
      }
      if (newUnitId && !tenantLifecycle.isFormerTenant(tenant)) {
        const result = await serverContext.Unit.updateOne(
          { _id: newUnitId, projectId: req.params.propertyId, $or: [{ tenant: tenant._id }, { tenant: null }] },
          { $set: { status: 'occupied', tenant: tenant._id } }, {session}
        );
        if (!result.matchedCount) throw new Error('Unit belongs to another tenant. No changes were saved.');
      }
    });
    res.json(tenant);
  } catch (error) {
    console.error('Error updating tenant:', error);
    res.status(500).json({ message: error.message || 'Unable to update tenant' });
  } finally {
    if (session) await session.endSession();
  }
});
}

function delete_api_properties_propertyId_tenants_tenantId() {
// Add this route with your other tenant routes
serverContext.app.delete('/api/properties/:propertyId/tenants/:tenantId', async (req, res) => {
    try {
        const { propertyId, tenantId } = req.params;

        // Find tenant to get unitId before deletion
        const tenant = await serverContext.Tenant.findOne({_id:tenantId,projectId:propertyId});
        if (!tenant) {
            return res.status(404).json({ message: 'Tenant not found' });
        }
        if (tenant.transferFrom || tenant.transferTo || tenantLifecycle.isFormerTenant(tenant) || await serverContext.Payment.exists({tenantId:tenant._id})) return res.status(409).json({message:'Keep tenants with transfer, former lease or payment history. Use termination instead of deleting the ledger.'});

        // Store unitId for updating unit status
        const unitId = tenant.unitId;

        // Delete the tenant
        const removed = await serverContext.Tenant.findOneAndDelete({_id:tenantId,projectId:propertyId,transferFrom:null,transferTo:null,
          leaseStatus:{$nin:['terminated','expired']}});
        if (!removed) return res.status(409).json({message:'This tenancy has changed. Reload the tenant.'});
        if (tenant.notesHistory?.some(note => note.attachments?.length)) await tenantNoteFiles().deleteMany({ tenantId });

        // If tenant was assigned to a unit, update unit status to vacant
        if (unitId) {
            await serverContext.Unit.updateOne({_id:unitId,projectId:propertyId,tenant:tenant._id}, {$set:{status:'vacant',tenant:null}});
        }

        res.json({ message: 'Tenant deleted successfully' });
    } catch (error) {
        console.error('Error deleting tenant:', error);
        res.status(500).json({ message: 'Server error' });
    }
});
}

function post_api_tenants_id_notes() {
// Tenant Notes Routes (portfolio-level, not scoped by property)
serverContext.app.post('/api/tenants/:id/notes', serverContext.authenticateManagerProfile, parseNoteAttachments, async (req, res) => {
  let noteId;
  try {
    const { id } = req.params;
    if (!serverContext.mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid tenant ID.' });
    }
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text) {
      return res.status(400).json({ message: 'Note text is required' });
    }
    const files = req.files || [];
    const types = files.map(noteFileType);
    if (types.some(type => !type)) return res.status(400).json({ message: 'Attach PDF, JPG, PNG, DOC or DOCX files only.' });
    const manager = await serverContext.Manager.findById(req.profileManagerId).select('name').lean();
    if (!manager) return res.status(401).json({ message: 'Manager account not found. Sign in again.' });
    const authorName = typeof manager.name === 'string' ? manager.name.trim() : '';
    if (!authorName) return res.status(400).json({ message: 'Set your manager profile name before posting a tenant note.' });

    const note = { text, authorRole: 'manager', authorName, createdAt: new Date() };
    if (files.length) {
      noteId = new serverContext.mongoose.Types.ObjectId();
      note._id = noteId;
      const documents = files.map((file, index) => ({
        _id: new serverContext.mongoose.Types.ObjectId(), tenantId: id, noteId,
        name: file.originalname.replace(/[\\/]/g, '_').slice(0, 255), mime: types[index], data: file.buffer
      }));
      note.attachments = await Promise.all(documents.map(async file => {
        const attachment = { fileId: file._id, name: file.name, mime: file.mime };
        if (file.mime.startsWith('image/')) {
          try {
            const thumbnail = await require('sharp')(file.data, { limitInputPixels: 40000000 }).rotate().resize(120, 120, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 70 }).toBuffer();
            attachment.thumbnail = `data:image/jpeg;base64,${thumbnail.toString('base64')}`;
          } catch (error) {
            const invalid = new Error('Unable to read the attached image.');
            invalid.status = 400;
            throw invalid;
          }
        }
        return attachment;
      }));
      await tenantNoteFiles().insertMany(documents);
    }
    const updated = await serverContext.Tenant.findByIdAndUpdate(
      id,
      { $push: { notesHistory: note } },
      { new: true, runValidators: true }
    ).select('notesHistory').lean();

    if (!updated) {
      if (noteId) await tenantNoteFiles().deleteMany({ tenantId: id, noteId });
      return res.status(404).json({ message: 'Tenant not found' });
    }

    return res.json({ notes: updated.notesHistory || [] });
  } catch (err) {
    if (noteId) {
      try { await tenantNoteFiles().deleteMany({ tenantId: req.params.id, noteId }); }
      catch (cleanupError) { console.error('Tenant note attachment cleanup error:', cleanupError); }
    }
    console.error('Append tenant note error:', err);
    return res.status(err.status || 500).json({ message: err.status ? err.message : 'Internal server error' });
  }
});

serverContext.app.get('/api/tenants/:id/notes/:noteId/attachments/:fileId', serverContext.authenticateManagerProfile, async (req, res) => {
  try {
    const { id, noteId, fileId } = req.params;
    if (![id, noteId, fileId].every(value => serverContext.mongoose.Types.ObjectId.isValid(value))) return res.status(400).json({ message: 'Invalid attachment ID.' });
    const tenant = await serverContext.Tenant.exists({ _id: id, notesHistory: { $elemMatch: { _id: noteId, 'attachments.fileId': fileId } } });
    if (!tenant) return res.status(404).json({ message: 'Attachment not found.' });
    const file = await tenantNoteFiles().findOne({ _id: fileId, tenantId: id, noteId });
    if (!file) return res.status(404).json({ message: 'Attachment not found.' });
    res.set({ 'Content-Type': file.mime, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store', 'Content-Security-Policy': "sandbox; default-src 'none'" });
    return res.send(file.data);
  } catch (err) {
    console.error('Tenant note attachment error:', err);
    return res.status(500).json({ message: 'Unable to load attachment.' });
  }
});
}

function patch_api_tenants_id_notes_noteId() {
serverContext.app.patch('/api/tenants/:id/notes/:noteId', serverContext.authenticateManagerProfile, async (req, res) => {
  try {
    const { id, noteId } = req.params;
    if (![id, noteId].every(value => serverContext.mongoose.Types.ObjectId.isValid(value))) {
      return res.status(400).json({ message: 'Invalid tenant or note ID.' });
    }
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text) return res.status(400).json({ message: 'Note text is required' });
    const updated = await serverContext.Tenant.findOneAndUpdate(
      { _id: id, 'notesHistory._id': noteId },
      { $set: { 'notesHistory.$.text': text } },
      { new: true, runValidators: true }
    ).select('notesHistory').lean();
    if (!updated) return res.status(404).json({ message: 'Tenant or note not found' });
    return res.json({ notes: updated.notesHistory || [] });
  } catch (err) {
    console.error('Edit tenant note error:', err);
    return res.status(500).json({ message: 'Internal server error' });
  }
});
}

function delete_api_tenants_id_notes_noteId() {
serverContext.app.delete('/api/tenants/:id/notes/:noteId', async (req, res) => {
  try {
    const { id, noteId } = req.params;
    const updated = await serverContext.Tenant.findByIdAndUpdate(
      id,
      { $pull: { notesHistory: { _id: noteId } } },
      { new: true }
    ).select('notesHistory').lean();

    if (!updated) {
      return res.status(404).json({ message: 'Tenant not found' });
    }

    await tenantNoteFiles().deleteMany({ tenantId: id, noteId });
    return res.json({ notes: updated.notesHistory || [] });
  } catch (err) {
    console.error('Delete tenant note error:', err);
    return res.status(500).json({ message: 'Internal server error' });
  }
});
}

function put_api_tenants_id_move_in_checklist() {
// PUT: update move-in readiness checklist for a tenant
serverContext.app.put('/api/tenants/:id/move-in-checklist', async (req, res) => {
  try {
    const { id } = req.params;
    const { completedIds, notes } = req.body || {};

    const update = {};
    if (Array.isArray(completedIds)) {
      update.moveInChecklistCompleted = completedIds.filter(v => typeof v === 'string' && v.trim().length > 0);
    }
    if (notes && typeof notes === 'object') {
      const cleanNotes = {};
      for (const [key, val] of Object.entries(notes)) {
        if (typeof val === 'string') {
          const trimmed = val.trim();
          if (trimmed) cleanNotes[key] = trimmed;
        }
      }
      update.moveInChecklistNotes = cleanNotes;
    }

    const updated = await serverContext.Tenant.findByIdAndUpdate(
      id,
      { $set: update },
      { new: true }
    ).select('moveInChecklistCompleted moveInChecklistNotes');

    if (!updated) {
      return res.status(404).json({ message: 'Tenant not found' });
    }

    return res.json({
      message: 'Move-in checklist updated',
      completedIds: updated.moveInChecklistCompleted || [],
      notes: updated.moveInChecklistNotes || {}
    });
  } catch (err) {
    console.error('Update tenant move-in checklist error:', err);
    return res.status(500).json({ message: 'Internal server error' });
  }
});
}

return {
  get_api_properties_propertyId_tenants,
  post_api_properties_propertyId_tenants,
  post_api_properties_projectId_tenants_tenantId_transfer,
  put_api_properties_propertyId_tenants_tenantId,
  delete_api_properties_propertyId_tenants_tenantId,
  post_api_tenants_id_notes,
  patch_api_tenants_id_notes_noteId,
  delete_api_tenants_id_notes_noteId,
  put_api_tenants_id_move_in_checklist
};
};
