const lifecycle = require('./tenant-lifecycle');
const paymentBalances = require('./payment-balances');

function fail(status, message) {
  throw Object.assign(new Error(message), {status});
}

function calendarDay(value, label) {
  const date = typeof value === 'string' && /^(\d{4}-\d{2}-\d{2})(?:T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z)?$/.exec(value);
  if (!date || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0,10) !== date[1]) {
    fail(400, `Choose a valid ${label}`);
  }
  return date[1];
}

function noon(day) {
  return new Date(`${day}T12:00:00.000Z`);
}

function money(value, label) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 ||
      !Number.isSafeInteger(Math.round(value * 100)) || Math.round(value * 100) / 100 !== value) {
    fail(400, `Confirm a non-negative ${label} with at most two decimal places`);
  }
}

function transferInput(body, projectId, tenantId, now) {
  const {destinationPropertyId, tenant, firstMonthRent, termination} = body || {};
  if (![projectId, tenantId, destinationPropertyId, tenant?.unitId].every(id => typeof id === 'string' && /^[a-f\d]{24}$/i.test(id))) {
    fail(400, 'Choose a valid property, tenant and unit');
  }
  if (projectId.toLowerCase() === destinationPropertyId.toLowerCase()) fail(400, 'Choose a different destination property');
  const start = calendarDay(tenant.leaseStart, 'new lease start');
  const end = calendarDay(tenant.leaseEnd, 'new lease end');
  const last = calendarDay(termination?.effectiveDate, 'last day at the old property');
  const today = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
  if (start <= last || start > today || end < start) fail(400, 'The new lease must start after move-out, on or before today, and end on or after its start');
  if (tenant.leaseStatus !== undefined && tenant.leaseStatus !== 'active') fail(400, 'The destination lease must be active');
  if (termination.possessionReturned !== true) fail(400, 'Confirm possession was returned before recording a completed move');
  money(tenant.baseRent, 'new base rent');
  money(tenant.deposit, 'new required deposit');
  money(firstMonthRent, 'first-month rent');
  money(termination.finalRent, 'final rent');
  const form = Object.fromEntries(lifecycle.formFields.filter(key => tenant[key] !== undefined).map(key => [key,tenant[key]]));
  for (const key of ['name','phone','email']) {
    if (typeof form[key] !== 'string' || !form[key].trim()) fail(400, `Enter the tenant ${key}`);
    form[key] = form[key].trim();
  }
  for (const [key,value] of Object.entries({
    baseRent:form.baseRent, deposit:form.deposit, waterFee:form.waterFee, trashFee:form.trashFee,
    adminFee:form.adminFee, hubContribution:form.hubContribution, tenantContribution:form.tenantContribution,
    additionalFee:form.additionalFee?.amount, petFee:form.pets?.fee, petRent:form.pets?.monthlyRent,
    petDeposit:form.pets?.depositIncrease, nonRefundableFee:form.pets?.nonRefundableFee
  })) if (value !== undefined) money(value, key);
  form.leaseStart = noon(start);
  form.leaseEnd = noon(end);
  const returnedAt = termination.possessionReturned ? noon(calendarDay(termination.returnedAt, 'possession return date')) : null;
  return {destinationPropertyId, form, firstMonthRent, firstPeriod:start.slice(0,7), finalPeriod:last.slice(0,7),
    review:{...termination, reason:termination.reason || 'Tenant transfer', effectiveDate:noon(last), returnedAt}};
}

function link(property, unit, tenant) {
  return {propertyId:property._id, propertyName:property.name, unitId:unit._id, unitName:unit.number, tenantId:tenant._id};
}

module.exports = function registerTransfer(context) {
  context.app.post('/api/properties/:projectId/tenants/:tenantId/transfer', context.authenticateManagerProfile, async (req, res) => {
    let session;
    try {
      const {projectId, tenantId} = req.params;
      const now = new Date();
      const {destinationPropertyId, form, firstMonthRent, firstPeriod, finalPeriod, review} = transferInput(req.body, projectId, tenantId, now);
      session = await context.mongoose.startSession();
      let tenant;
      await session.withTransaction(async () => {
        // Managers in this workspace have portfolio-wide access. Honor restricted assignments if present.
        const manager = await context.Manager.findById(req.profileManagerId).select('_id assignedProjects').session(session).lean();
        if (!manager) fail(401, 'Sign in with an existing manager account');
        if (manager.assignedProjects != null && ![projectId,destinationPropertyId].every(id =>
          manager.assignedProjects.some(entry => String(entry.projectId || entry).toLowerCase() === id.toLowerCase()))) {
          fail(403, 'Manager access to both properties is required');
        }
        const source = await context.Tenant.findOne({_id:tenantId, projectId}).session(session);
        if (!source) fail(404, 'Source tenant not found');
        if (source.transferTo || source.leaseStatus !== 'active' || source.termination?.effectiveDate) fail(409, 'This tenancy is no longer active or has already transferred. Reload the tenant.');
        const projects = await context.Project.find({_id:{$in:[projectId,destinationPropertyId]},type:/^multifamily$/i}).select('_id name').session(session);
        const property = id => projects.find(project => String(project._id) === id.toLowerCase());
        const origin = property(projectId), destination = property(destinationPropertyId);
        if (!origin || !destination) fail(404, 'Source or destination property not found');
        let termination;
        try {
          termination = lifecycle.reviewedTermination({...source.toObject(),
            leaseStart:source.leaseStart && noon(source.leaseStart.toISOString().slice(0,10)),
            leaseEnd:source.leaseEnd && noon(source.leaseEnd.toISOString().slice(0,10))
          }, review, now);
        } catch (error) { fail(400, error.message); }
        const oldUnit = await context.Unit.findOne({_id:source.unitId,projectId,tenant:source._id}).session(session);
        if (!oldUnit) fail(409, 'The source unit assignment has changed. Reload the tenant.');
        const conflict = await context.Tenant.exists({projectId:destinationPropertyId,unitId:form.unitId,leaseStatus:{$nin:['expired','terminated']}}).session(session);
        if (conflict) fail(409, 'Another lease is assigned to the destination unit');
        tenant = new context.Tenant({...form, projectId:destinationPropertyId, transferFrom:link(origin,oldUnit,source),
          monthlyOverrides:{[firstPeriod]:{expectedRent:firstMonthRent}}});
        const newUnit = await context.Unit.findOneAndUpdate({_id:form.unitId,projectId:destinationPropertyId,status:'vacant',tenant:null},
          {$set:{status:'occupied',tenant:tenant._id}}, {new:true,session});
        if (!newUnit) fail(409, 'The destination unit is no longer available. No changes were saved.');
        source.transferTo = {...link(destination,newUnit,tenant),tenantForm:lifecycle.tenantFormSnapshot(source)};
        source.termination = termination;
        source.leaseStatus = 'terminated';
        source.leaseRenewal = 'terminate';
        if (!source.monthlyOverrides) source.monthlyOverrides = new Map();
        const previous = source.monthlyOverrides.get(finalPeriod);
        source.monthlyOverrides.set(finalPeriod,{...(previous?.toObject ? previous.toObject() : previous),expectedRent:termination.finalRent});
        if (termination.possessionReturned) {
          const release = await context.Unit.updateOne({_id:oldUnit._id, projectId, tenant:source._id},
            {$set:{status:termination.unitDisposition,tenant:null}}, {session});
          if (!release.matchedCount) fail(409, 'The source unit assignment has changed');
        }
        await tenant.save({session});
        await source.save({session});
        await paymentBalances(context).refreshTenant(source._id,session);
      });
      return res.status(201).json({tenant});
    } catch (error) {
      const status = error.status || (['ValidationError','CastError'].includes(error.name) ? 400 : 500);
      if (status === 500) console.error('Tenant transfer failed:', error);
      return res.status(status).json({message:status === 500 ? 'Unable to confirm the transfer. Reload the tenant before retrying.' : error.message});
    } finally {
      if (session) await session.endSession();
    }
  });
};
