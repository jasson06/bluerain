const creditValues = require('./payment-credit-values');

const formFields = ['unitId','name','phone','email','parking','accessCode','leaseHolders',
  'emergencyContact','authorizedOccupants','pets','cars','leaseStart','leaseEnd','leaseRenewal',
  'leaseStatus','leaseType','fmrNotes','hubContribution','tenantContribution','baseRent',
  'deposit','waterFee','trashFee','adminFee','additionalFee'];

function tenantFormSnapshot(tenant) {
  const data = tenant.toObject ? tenant.toObject() : tenant;
  return JSON.parse(JSON.stringify(Object.fromEntries(['projectId', ...formFields].map(key => [key, data[key]]))));
}

function leaseForMonth(tenant, dateLike) {
  if (!tenant?.leaseHistory?.length) return tenant;
  const date = new Date(dateLike);
  const monthStart = new Date(date.getFullYear(), date.getMonth(), 1);
  const nextMonth = new Date(date.getFullYear(), date.getMonth() + 1, 1);
  const leases = [...tenant.leaseHistory, tenant].filter(lease => lease.leaseStart && new Date(lease.leaseStart) < nextMonth
    && (!lease.leaseEnd || new Date(lease.leaseEnd) >= monthStart));
  leases.sort((left, right) => new Date(right.leaseStart) - new Date(left.leaseStart));
  const lease = leases[0];
  return lease && lease !== tenant
    ? {...(tenant.toObject ? tenant.toObject() : tenant),...(lease.toObject ? lease.toObject() : lease),termination:null,leaseHistory:[],monthlyOverrides:tenant.monthlyOverrides}
    : tenant;
}

function updatedLeaseHistory(tenant, input) {
  const history = (tenant.leaseHistory || []).map(lease => lease.toObject ? lease.toObject() : {...lease});
  if (input.leaseHistoryAction !== undefined) {
    const action = input.leaseHistoryAction;
    if (!action || !['edit','delete'].includes(action.type) || !action.id || input.priorLease || input.leaseStart || input.leaseEnd) throw new Error('Invalid previous lease action');
    const index = history.findIndex(lease => String(lease._id) === String(action.id));
    if (index < 0) throw new Error('Previous lease not found');
    const previous = history.splice(index,1)[0];
    if (action.type === 'delete') return history;
    if (!action.lease || typeof action.lease !== 'object' || Array.isArray(action.lease)) throw new Error('Provide previous lease details');
    const allowed = ['leaseStart','leaseEnd','leaseType','baseRent','waterFee','trashFee','adminFee','hubContribution','tenantContribution'];
    const changes = Object.fromEntries(allowed.filter(key => action.lease[key] !== undefined).map(key => [key,action.lease[key]]));
    const prior = {...previous,...changes,
      additionalFee:{...previous.additionalFee,...action.lease.additionalFee},
      pets:{...previous.pets,...action.lease.pets}};
    const base = tenant.toObject ? tenant.toObject() : tenant;
    const updated = updatedLeaseHistory({...base,leaseHistory:history},{priorLease:prior});
    const snapshot = updated.find(lease => !lease._id && new Date(lease.leaseStart).getTime() === new Date(prior.leaseStart).getTime());
    snapshot._id = previous._id;
    snapshot.recordedAt = previous.recordedAt;
    if (previous.tenantForm) snapshot.tenantForm = previous.tenantForm;
    return updated;
  }
  let prior = input.priorLease;
  const oldStart = new Date(tenant.leaseStart);
  const newStart = new Date(input.leaseStart);
  if ((input.leaseStart || input.leaseEnd) && history.some(lease => new Date(input.leaseStart || tenant.leaseStart) <= new Date(lease.leaseEnd)
    && new Date(input.leaseEnd || tenant.leaseEnd) >= new Date(lease.leaseStart))) throw new Error('Current lease dates overlap a saved previous lease');
  if (input.leaseStart && tenant.leaseStart && newStart > oldStart) {
    if (prior) throw new Error('Save the prior lease separately from a renewal');
    const oldEnd = new Date(tenant.leaseEnd);
    const newEnd = new Date(input.leaseEnd || tenant.leaseEnd);
    if (!tenant.leaseEnd || !Number.isFinite(oldEnd.getTime()) || newStart <= oldEnd || !Number.isFinite(newEnd.getTime()) || newEnd < newStart) {
      throw new Error('A renewal must start after the previous lease ends and have a valid end date');
    }
    prior = tenant.toObject ? tenant.toObject() : tenant;
  }
  if (!prior) return history;
  const start = new Date(prior.leaseStart);
  const end = new Date(prior.leaseEnd);
  const nextStart = input.priorLease ? oldStart : newStart;
  if (!prior.leaseStart || !prior.leaseEnd || !Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end < start || !Number.isFinite(nextStart.getTime()) || end >= nextStart) {
    throw new Error('The previous lease needs valid dates ending before the current lease starts');
  }
  if (history.some(lease => start <= new Date(lease.leaseEnd) && end >= new Date(lease.leaseStart))) throw new Error('The previous lease overlaps a saved lease');
  const snapshot = {leaseStart:start,leaseEnd:end,recordedAt:new Date(),leaseStatus:prior.leaseStatus || 'expired'};
  if (!input.priorLease) {
    // Archive only form data, never the ledger, notes, or earlier snapshots.
    snapshot.tenantForm = tenantFormSnapshot(prior);
  }
  for (const key of ['baseRent','waterFee','trashFee','adminFee','deposit','hubContribution','tenantContribution']) {
    const value = Number(prior[key] ?? 0);
    if (!Number.isFinite(value) || value < 0) throw new Error('Previous lease charges must be non-negative numbers');
    snapshot[key] = value;
  }
  snapshot.unitId = prior.unitId?._id || prior.unitId || tenant.unitId;
  snapshot.leaseType = prior.leaseType || 'fmr';
  snapshot.additionalFee = {...prior.additionalFee,amount:Number(prior.additionalFee?.amount || 0)};
  snapshot.pets = {hasPets:!!prior.pets?.hasPets,monthlyRent:Number(prior.pets?.monthlyRent || 0)};
  if (![snapshot.additionalFee.amount,snapshot.pets.monthlyRent].every(value => Number.isFinite(value) && value >= 0)) throw new Error('Previous lease fees must be non-negative numbers');
  history.push(snapshot);
  return history.sort((left,right) => new Date(left.leaseStart) - new Date(right.leaseStart));
}

function requiredDeposit(tenant) {
  return Math.max(0,Number(tenant?.deposit) || 0)
    + Math.max(0,Number(tenant?.pets?.depositIncrease) || Number(tenant?.depositIncrease) || 0);
}

function leaseEndForCharges(tenant) {
  const dates = [tenant?.leaseEnd, tenant?.termination?.effectiveDate].filter(Boolean).map(value => new Date(value));
  return dates.length ? new Date(Math.min(...dates.map(date => date.getTime()))) : null;
}

function isFormerTenant(tenant) {
  return ['terminated', 'expired'].includes(tenant?.leaseStatus);
}

function isChargeableMonth(tenant, dateLike) {
  tenant = leaseForMonth(tenant, dateLike);
  const date = new Date(dateLike);
  const start = tenant?.leaseStart ? new Date(tenant.leaseStart) : null;
  const end = leaseEndForCharges(tenant);
  if (Number.isNaN(date.getTime())) throw new Error('Invalid rent period');
  if (isFormerTenant(tenant) && !end) return false;
  const monthStart = new Date(date.getFullYear(), date.getMonth(), 1);
  const nextMonth = new Date(date.getFullYear(), date.getMonth() + 1, 1);
  return (!start || start < nextMonth) && (!end || end >= monthStart);
}

function paymentPeriod(payment) {
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(payment.periodMonth || '')) return payment.periodMonth;
  const date = new Date(payment.date);
  if (Number.isNaN(date.getTime())) throw new Error('Payment has an invalid date');
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function tenantMonthTotals(tenant, date, payments, computeExpected) {
  const period = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
  const rows = payments.filter(payment => String(payment.tenantId?._id || payment.tenantId) === String(tenant._id)
    && payment.postingStatus !== 'voided'
    && (payment.applyTo || 'rent') === 'rent' && paymentPeriod(payment) === period);
  const paid = rows.reduce((sum, payment) => sum + creditValues.appliedValue(payment), 0);
  let expected = 0;
  if (isChargeableMonth(tenant, date)) {
    expected = computeExpected(tenant, date, 'rent');
    const overrides = tenant.monthlyOverrides;
    const override = overrides && (typeof overrides.get === 'function' ? overrides.get(period) : overrides[period]);
    const lateFee = override?.lateFee;
    expected += lateFee != null ? (override.lateFeeMode === 'percent' ? expected * Number(lateFee) / 100 : Number(lateFee))
      : rows.reduce((sum, payment) => sum + Math.max(0, Number(payment.lateFee) || 0), 0);
  }
  return {expected, paid: Math.min(expected, paid), outstanding: Math.max(0, expected - paid)};
}

function reviewedTermination(tenant, input, now = new Date()) {
  const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const effectiveDate = new Date(input?.effectiveDate);
  const reason = String(input?.reason || '').trim();
  const finalRent = input?.finalRent;
  if (!tenant.leaseStart) throw new Error('Record the lease start date before reviewing termination');
  if (!input?.effectiveDate || Number.isNaN(effectiveDate.getTime()) || effectiveDate >= endOfToday) throw new Error('Choose a valid termination date that is not in the future');
  if (tenant.leaseStart && effectiveDate < new Date(tenant.leaseStart)) throw new Error('Termination cannot precede the lease start');
  if (tenant.leaseEnd && effectiveDate > new Date(tenant.leaseEnd)) throw new Error('Termination cannot follow the lease end');
  if (!reason || reason.length > 1200) throw new Error('Provide a termination reason (up to 1200 characters)');
  if (typeof finalRent !== 'number' || !Number.isFinite(finalRent) || finalRent < 0) throw new Error('Review and confirm a non-negative final rent charge');
  if (typeof input.possessionReturned !== 'boolean') throw new Error('Confirm whether possession has been returned');
  let returnedAt = null;
  if (input.possessionReturned) {
    returnedAt = new Date(input.returnedAt);
    if (!input.returnedAt || Number.isNaN(returnedAt.getTime()) || returnedAt >= endOfToday || (tenant.leaseStart && returnedAt < new Date(tenant.leaseStart))) throw new Error('Choose a valid possession return date');
    if (!['vacant', 'maintenance'].includes(input.unitDisposition)) throw new Error('Choose vacant or maintenance for the released unit');
  }
  return {
    effectiveDate, reason, finalRent: Math.round(finalRent * 100) / 100,
    possessionReturned: input.possessionReturned, returnedAt,
    unitDisposition: input.possessionReturned ? input.unitDisposition : null, reviewedAt: now
  };
}

module.exports = {formFields, tenantFormSnapshot, leaseForMonth, updatedLeaseHistory, requiredDeposit, leaseEndForCharges, isFormerTenant, isChargeableMonth, paymentPeriod, tenantMonthTotals, reviewedTermination};
