const {createHash} = require('crypto');
const credits = require('./payment-credit-values');
const {MAX_MATCH_DAYS, paymentDayDistance} = require('./payment-match-dates');

const cents = n => Math.round(n * 100);
const posted = p => !p.postingStatus || p.postingStatus === 'posted';
const hasCredit = p => !!(p.creditSourceId || p.creditApplicationKey || p.carryForward || p.appliedCredit || credits.consumedCredit(p));
const fail = (status, message) => { throw Object.assign(new Error(message), {status}); };

function evidence(p) {
  const qb = p.quickBooks || {};
  return {id:String(p._id), unit:String(p.unitId || ''), date:p.date, amount:p.amount, method:p.method,
    note:p.note || '', applyTo:p.applyTo, period:p.periodMonth || '', fee:p.feeLabel || '', lateFee:p.lateFee || 0,
    reference:qb.docNumber || qb.entityId || '', entity:qb.entityId || '', invoice:qb.invoiceNumber || '',
    realm:qb.realmId || '', entityType:qb.entityType || '', customerId:qb.customerId || '',
    allocationVersion:qb.allocationVersion || 0, credit:hasCredit(p)};
}

function candidates(payments) {
  const groups = new Map(), locals = new Map(), pairs = [];
  const key = (p, amount) => JSON.stringify([String(p.projectId), String(p.tenantId), cents(amount)]);
  for (const p of payments) {
    const qb = p.quickBooks || {};
    if (qb.entityId && (p.source === 'quickbooks' || qb.syncStatus === 'synced')) {
      const id = JSON.stringify([String(p.projectId),String(qb.connectionId),qb.realmId,qb.entityType,
        qb.parentPaymentId || qb.allocationRootId || String(p._id)]);
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id).push(p);
    } else if (!qb.entityId && (!p.source || p.source === 'local') && posted(p) && p.amount > 0) {
      const id = key(p,p.amount);
      if (!locals.has(id)) locals.set(id, []);
      locals.get(id).push(p);
    }
  }
  for (const parts of groups.values()) {
    const root = parts.find(p => (!p.quickBooks.parentPaymentId || p.quickBooks.parentPaymentId === p.quickBooks.entityId)
      && (!p.quickBooks.allocationRootId || String(p._id) === p.quickBooks.allocationRootId));
    if (!root || root.duplicateLocalId || parts.some(p => !posted(p) || p.amount <= 0 || String(p.tenantId) !== String(root.tenantId))) continue;
    const total = root.quickBooks.parentPaymentTotal ?? root.quickBooks.allocationTotal ?? root.amount;
    if (parts.reduce((sum,p) => sum + cents(p.amount),0) !== cents(total)) continue;
    const imported = parts.map(evidence).sort((a,b) => a.id.localeCompare(b.id));
    const rentPeriods = new Set(parts.filter(p => (p.applyTo || 'rent') === 'rent' && p.periodMonth).map(p => p.periodMonth));
    for (const local of locals.get(key(root,total)) || []) {
      const days = paymentDayDistance(root.date, local.date);
      if (!Number.isFinite(days) || days > MAX_MATCH_DAYS) continue;
      if ((local.applyTo || 'rent') === 'rent' && local.periodMonth && rentPeriods.size
        && (rentPeriods.size !== 1 || !rentPeriods.has(local.periodMonth))) continue;
      const localEvidence = evidence(local);
      const fingerprint = createHash('sha256').update(JSON.stringify([String(root.tenantId),localEvidence,imported])).digest('hex');
      if (local.duplicateReviews?.some(r => r.fingerprint === fingerprint && r.decision === 'separate')) continue;
      pairs.push({localId:String(local._id), importId:String(root._id), tenantId:String(root.tenantId),
        total, local:localEvidence, imported, fingerprint, hasCredit:localEvidence.credit || imported.some(p => p.credit),
        days});
    }
  }
  return pairs.sort((a,b) => a.days - b.days);
}

function register(context) {
  const balances = require('./payment-balances')(context);
  context.app.post('/api/properties/:propertyId/quickbooks/payment-workspace/duplicate-review', context.authenticateManagerProfile, async (req,res) => {
    let session;
    try {
      const {propertyId} = req.params;
      const {localId,importId,fingerprint,decision,reason=''} = req.body || {};
      if (![localId,importId,propertyId].every(v => typeof v === 'string' && /^[a-f\d]{24}$/i.test(v))
        || !['separate','duplicate'].includes(decision) || typeof fingerprint !== 'string'
        || typeof reason !== 'string' || reason.trim().length > 500) fail(400,'Select a valid pair and decision. Notes must be at most 500 characters.');
      session = await context.Payment.db.startSession();
      await session.withTransaction(async () => {
        const manager = await context.Manager.findById(req.profileManagerId).select('assignedProjects').session(session).lean();
        if (!manager || (manager.assignedProjects != null && !manager.assignedProjects.some(p => String(p.projectId || p) === propertyId))) fail(403,'Manager access to this property is required.');
        const local = await context.Payment.findOne({_id:localId,projectId:propertyId}).session(session);
        if (!local) fail(404,'Local payment not found.');
        if (local.duplicateReviews?.some(r => String(r.importId) === importId && r.fingerprint === fingerprint && r.decision === decision)) return;
        const payments = await context.Payment.find({projectId:propertyId,tenantId:local.tenantId}).session(session).lean();
        const pair = candidates(payments).find(p => p.localId === localId && p.importId === importId && p.fingerprint === fingerprint);
        if (!pair) fail(409,'These payments changed. Refresh Payment matches and review them again.');
        const now = new Date();
        if (decision === 'duplicate') {
          const ids = new Set([localId,...pair.imported.map(p => p.id)]);
          if (pair.hasCredit || payments.some(p => ids.has(String(p.creditSourceId)))) fail(409,'Resolve credit allocations before consolidating these payments.');
          // Take write locks on the reviewed split as well as the local entry.
          await context.Payment.updateMany({_id:{$in:pair.imported.map(p => p.id)},projectId:propertyId}, {$inc:{duplicateReviewRevision:1}}, {session});
          await context.Payment.updateOne({_id:importId,projectId:propertyId}, {$set:{duplicateLocalId:localId}}, {session});
          local.preVoidPostingStatus = local.postingStatus || 'posted';
          local.postingStatus = 'voided';
          local.voidedAt = now;
          local.voidReason = `Matched to QuickBooks-linked payment ${importId}${reason.trim()?`: ${reason.trim()}`:''}`;
          local.reinstatedAt = null;
          if (local.applyTo === 'deposit' || pair.imported.some(p => p.applyTo === 'deposit')) {
            const tenant = await context.Tenant.findOne({_id:local.tenantId,projectId:propertyId}).session(session);
            if (!tenant) fail(409,'Deposit tenant no longer exists.');
            const remaining = payments.filter(p => String(p._id) !== localId && p.applyTo === 'deposit')
              .reduce((sum,p) => sum + cents(credits.appliedValue(p)),0);
            const removed = local.applyTo === 'deposit' ? cents(local.amount) : 0;
            tenant.depositPaid = Math.max(remaining,cents(tenant.depositPaid || 0) - removed) / 100;
            await tenant.save({session});
          }
        }
        local.duplicateReviews.push({importId,decision,fingerprint,reason:reason.trim(),reviewer:req.profileManagerId,at:now,
          evidence:{tenantId:pair.tenantId,local:pair.local,imported:pair.imported}});
        await local.save({session});
        if (decision === 'duplicate') await balances.refreshTenant(local.tenantId,session);
      });
      res.json({success:true});
    } catch (error) {
      if (!error.status) console.error('Payment duplicate review failed:',error);
      res.status(error.status || 500).json({message:error.status ? error.message : 'Unable to save the payment match review.'});
    } finally { if (session) await session.endSession(); }
  });
}

module.exports = {candidates,register};
