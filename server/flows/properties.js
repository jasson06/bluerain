const expenseAllocations = require('../property-expense-allocations');
// properties flow. Shared dependencies remain live through serverContext.
// Route registration is invoked by server.js in its original order.
module.exports = function createFlow(serverContext) {
const tenantLifecycle = require('../tenant-lifecycle');



function post_api_properties() {
// Property Management API Routes


// Add new property
serverContext.app.post('/api/properties', async (req, res) => {
  try {
    const property = new serverContext.Property(req.body);
    await property.save();
    res.status(201).json(property);
  } catch (error) {
    console.error('Error creating property:', error);
    res.status(500).json({ message: 'Server error' });
  }
});
}

function get_api_properties_id() {
// Get property details
serverContext.app.get('/api/properties/:id', async (req, res) => {
  try {
    const property = await serverContext.Property.findById(req.params.id)
      .populate('units');
    if (!property) {
      return res.status(404).json({ message: 'Property not found' });
    }
    res.json(property);
  } catch (error) {
    console.error('Error fetching property:', error);
    res.status(500).json({ message: 'Server error' });
  }
});
}

function get_api_properties_multifamily() {
// Update the property routes
serverContext.app.get('/api/properties/multifamily', async (req, res) => {
  try {
    console.log('Fetching multifamily properties...');
    
    const properties = await serverContext.Property.find({ type: 'Multifamily' })
      .populate({
        path: 'units',
        populate: [
          { path: 'tenant' },
          { path: 'lease' }
        ]
      });

    console.log(`Found ${properties.length} multifamily properties`);
    res.json(properties);
  } catch (error) {
    console.error('Error fetching properties:', error);
    res.status(500).json({ message: 'Server error' });
  }
});
}

function put_api_properties_id_profile() {
// Update the rental-specific profile for a Project-backed property.
serverContext.app.put('/api/properties/:id/profile', async (req, res) => {
  try {
    if (!serverContext.mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid property ID' });
    }
    const propertyProfile = req.body?.propertyProfile || {};
    const buildingEquipment = Array.isArray(req.body?.buildingEquipment) ? req.body.buildingEquipment : [];
    const property = await serverContext.Project.findByIdAndUpdate(
      req.params.id,
      { $set: { propertyProfile, buildingEquipment } },
      { new: true, runValidators: true }
    );
    if (!property) return res.status(404).json({ message: 'Property not found' });
    res.json({ message: 'Property profile updated', property });
  } catch (error) {
    console.error('Error updating property profile:', error);
    res.status(500).json({ message: 'Unable to update property profile' });
  }
});
}

const paymentDayEnd = require('../payment-day');

function get_api_properties_id_overview() {
// Consolidated operational snapshot for the interactive property dashboard.
serverContext.app.get('/api/properties/:id/overview', async (req, res) => {
  try {
    const { id } = req.params;
    if (!serverContext.mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ message: 'Invalid property ID' });
    const property = await serverContext.Project.findById(id).lean();
    if (!property) return res.status(404).json({ message: 'Property not found' });

    const now = new Date();
    const from = req.query.from ? new Date(req.query.from) : new Date(now.getFullYear(), now.getMonth(), 1);
    const to = req.query.to ? new Date(req.query.to) : new Date(now.getFullYear(), now.getMonth() + 1, 1);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from >= to) return res.status(400).json({message:'Choose a valid overview date range'});
    const timeZone = req.query.timeZone;
    let calendarFrom = from, calendarTo = to, calendarNow = now;
    if (timeZone !== undefined) {
      if (typeof timeZone !== 'string' || !timeZone) return res.status(400).json({message:'Choose a valid overview time zone'});
      let formatter;
      try {
        formatter = new Intl.DateTimeFormat('en-US', {
          timeZone, year:'numeric', month:'numeric', day:'numeric',
          hour:'numeric', minute:'numeric', second:'numeric', hourCycle:'h23'
        });
      } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        return res.status(400).json({message:'Choose a valid overview time zone'});
      }
      const calendarDate = date => {
        const parts = Object.fromEntries(formatter.formatToParts(date).map(part => [part.type, part.value]));
        return new Date(Number(parts.year), Number(parts.month) - 1, Number(parts.day),
          Number(parts.hour), Number(parts.minute), Number(parts.second), date.getUTCMilliseconds());
      };
      // Cash uses absolute timestamps; rent months use the calendar that selected the range.
      calendarFrom = calendarDate(from);
      calendarTo = calendarDate(to);
      calendarNow = calendarDate(now);
    }
    const in90Days = new Date(now.getTime() + 90 * 86400000);
    const units = await serverContext.Unit.find({ projectId: id }).lean();
    const unitIds = units.map(unit => unit._id).filter(Boolean);
    const maintenanceScopeQuery = unitIds.length
      ? { $or: [{ projectId: id }, { unitId: { $in: unitIds } }] }
      : { projectId: id };
    const [tenants, localPaymentsToDate, maintenance, schedules, tasks, expenses] = await Promise.all([
      serverContext.Tenant.find({ projectId: id }).lean(),
      serverContext.Payment.find({ projectId: id, date: { $lt: to } }).lean(),
      serverContext.MaintenanceRequest.find(maintenanceScopeQuery).sort({ createdAt: -1 }).lean(),
      serverContext.MaintenanceSchedule.find(maintenanceScopeQuery).sort({ nextScheduledDate: 1 }).lean(),
      serverContext.PortfolioTask.find({ projectId: id }).sort({ pinned: -1, dueDate: 1, createdAt: -1 }).lean(),
      serverContext.PropertyExpense.find({ projectId: id, status: 'approved' }).lean()
    ]);

    const amountOrZero = value => Math.max(0, Number(value) || 0);
    const isDateWithinPeriod = value => {
      const date = value ? new Date(value) : null;
      return !!date && !Number.isNaN(date.getTime()) && date >= from && date < to;
    };
    const activeTenants = tenants.filter(t => ['active', 'pending'].includes(t.leaseStatus || 'active'));
    // Rent metrics include active leases only; pending tenants remain in operational lists.
    const rentTenants = tenants.filter(tenant => String(tenant.leaseStatus || 'active').toLowerCase() === 'active');
    const rentedUnitIds = new Set(rentTenants.filter(tenant => tenant.unitId)
      .map(tenant => String(tenant.unitId._id || tenant.unitId)));
    const unitById = new Map(units.map(unit => [String(unit._id), unit]));
    const localPeriodPayments = (localPaymentsToDate || []).filter(payment => payment.postingStatus !== 'voided' && isDateWithinPeriod(payment?.date));
    let quickBooksConnection = await serverContext.QuickBooksConnection.findOne({ projectId: id }).lean();
    let quickBooksOnlyPaymentsToDate = [];
    if (quickBooksConnection?.status === 'connected') {
      try {
        const connection = await (0, serverContext.getQbConnection)(id);
        const qbRecords = await (0, serverContext.fetchQuickBooksPaymentRecords)(connection);
        quickBooksOnlyPaymentsToDate = (0, serverContext.buildUnifiedQuickBooksPaymentEntries)({
          localPayments: localPaymentsToDate,
          qbRecords,
        connectionId: connection._id,
          tenants,
          unitById,
          projectId: id
        }).filter(payment => {
          const paymentDate = payment?.date ? new Date(payment.date) : null;
          return !!paymentDate && !Number.isNaN(paymentDate.getTime()) && paymentDate < to;
        });
      } catch (error) {
        console.warn(`Unable to include QuickBooks-only payments in overview for property ${id}:`, error.message);
      }
    }
    const payments = [...localPeriodPayments, ...quickBooksOnlyPaymentsToDate.filter(payment => isDateWithinPeriod(payment?.date))];
    const paymentCutoff = paymentDayEnd(now, timeZone);
    const historicalRentPayments = [...localPaymentsToDate, ...quickBooksOnlyPaymentsToDate].filter(payment => {
      if(payment.postingStatus==='voided') return false;
      const paymentDate = payment?.date ? new Date(payment.date) : null;
      if (!paymentDate || Number.isNaN(paymentDate.getTime()) || paymentDate >= to || paymentDate > paymentCutoff) return false;
      if (!String(payment?.tenantId || '')) return false;
      return (payment.applyTo || 'rent') === 'rent';
    });
    let periodMonths = 0;
    // Contract rent (base plus recurring fees) is the rent roll and expected rent.
    // A zero-rent tenant still occupies the unit: never substitute its asking rent.
    const monthlyRentRoll = rentTenants.reduce((sum, tenant) => sum + (0, serverContext.computeTenantPostedMonthlyRent)(tenant), 0);
    const monthlyGrossPotentialRent = monthlyRentRoll + units.reduce((sum, unit) =>
      sum + (rentedUnitIds.has(String(unit._id)) ? 0 : amountOrZero(unit.rent)), 0);
    let expectedRent = 0, rentCollected = 0, rentOutstanding = 0;
    const expectedPayments = [];
    let grossPotentialRent = 0;
    let cursor = new Date(calendarFrom.getFullYear(), calendarFrom.getMonth(), 1);
    while (cursor < calendarTo) {
      periodMonths++;
      tenants.filter(tenant => tenant.leaseStatus !== 'pending').forEach(tenant => {
        const totals = tenantLifecycle.tenantMonthTotals(tenant, cursor, historicalRentPayments, serverContext.computeExpectedRentForMonth);
        expectedRent += totals.expected;
        rentCollected += totals.paid;
        rentOutstanding += totals.outstanding;
        if (tenantLifecycle.isChargeableMonth(tenant,cursor)) {
          const unitId = String(tenant.unitId?._id || tenant.unitId || '');
          const status = totals.expected <= 0 ? 'no-charge' : totals.outstanding <= 0.005 ? 'paid'
            : totals.paid > 0 ? 'partial' : cursor > calendarNow ? 'scheduled' : 'unpaid';
          expectedPayments.push({
            tenantId:tenant._id,tenantName:tenant.name,unitNumber:unitById.get(unitId)?.number ?? '',
            period:`${cursor.getFullYear()}-${String(cursor.getMonth()+1).padStart(2,'0')}`,
            ...totals,status
          });
        }
      });
      grossPotentialRent += monthlyGrossPotentialRent;
      cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
    }
    const rentRoll = monthlyRentRoll;
    const scheduledRent = monthlyRentRoll;
    const rentPayments = payments.filter(p => (p.applyTo || 'rent') === 'rent');
    const nonDepositPayments = payments.filter(p => (p.applyTo || 'rent') !== 'deposit');
    const cashRentCollected = rentPayments.reduce((sum, payment) => sum + amountOrZero(payment.amount), 0);
    const rentalIncome = rentCollected;
    const otherIncome = nonDepositPayments
      .filter(payment => (payment.applyTo || 'rent') !== 'rent')
      .reduce((sum, payment) => sum + amountOrZero(payment.amount), 0);
    const depositCollections = payments
      .filter(payment => (payment.applyTo || 'rent') === 'deposit')
      .reduce((sum, payment) => sum + amountOrZero(payment.amount), 0);
    const expenseAmountForProperty = expense => Number(expense.amount) || 0;
    const mappedGroups = new Set((quickBooksConnection?.expenseMappings || []).map(row => row.group));
    const groupTotals = {};
    const periodExpenses = expenses.map(row => expenseAllocations.projectRecord(row, quickBooksConnection)).filter(Boolean).filter(expense => {
      if (/^\d{4}-\d{2}-\d{2}$/.test(expense.date || '')) {
        const [y,m,d] = expense.date.split('-').map(Number);
        const date = new Date(y,m-1,d);
        return date >= calendarFrom && date < calendarTo;
      }
      const date = new Date(expense.date || expense.createdAt);
      return !Number.isNaN(date.getTime()) && date >= from && date < to;
    });
    periodExpenses.forEach(expense => expense.allocations.forEach(line => { groupTotals[line.group] = (groupTotals[line.group] || 0) + line.amount; }));
    const postedExpenses = Object.entries(groupTotals).reduce((sum, [group, amount]) => sum + (expenseAllocations.nonOperating.has(group) ? 0 : amount), 0);
    const postedMaintenanceExpenses = groupTotals.maintenance || 0;
    const sourceFor = group => mappedGroups.has(group) ? 'QuickBooks actuals' : 'Property estimate';
    const dateKey = date => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
    const lastDay = new Date(calendarTo.getTime()-1);
    const lastImport = (quickBooksConnection?.expenseImportHistory || []).slice(-1)[0];
    const coverage = lastImport?.status !== 'failed' && quickBooksConnection?.status !== 'disconnected' && (quickBooksConnection?.expenseImportHistory || []).some(row => row.status === 'synced'
      && Number(row.mappingVersion || 0) === Number(quickBooksConnection?.expenseMappingVersion || 0)
      && row.from <= dateKey(calendarFrom) && row.to >= dateKey(lastDay));
    const expenseActualsStatus = !mappedGroups.size ? 'No QuickBooks categories mapped.' : coverage
      ? 'QuickBooks actuals replace saved amounts for mapped categories.'
      : periodExpenses.length ? 'Cached QuickBooks actuals; this range needs a successful refresh. Totals may be incomplete.' : 'QuickBooks actuals unavailable for this range. Open Expenses to sync; mapped estimates are excluded.';
    const propertyProfile = property.propertyProfile || {};
    const managementFeeRate = Number.isFinite(Number(propertyProfile.managementFeeRate)) ? Math.max(0, Number(propertyProfile.managementFeeRate)) : 3;
    const vacancyLossRate = Number.isFinite(Number(propertyProfile.vacancyLossRate)) ? Math.max(0, Number(propertyProfile.vacancyLossRate)) : 3;
    const propertyExpenseBreakdown = {
      contractServices: amountOrZero(propertyProfile.contractServicesMonthly) * periodMonths,
      payroll: amountOrZero(propertyProfile.payrollMonthly) * periodMonths,
      administrative: amountOrZero(propertyProfile.administrativeMonthly) * periodMonths,
      monthlyDebt: amountOrZero(propertyProfile.monthlyDebt) * periodMonths,
      propertyTax: (amountOrZero(propertyProfile.annualPropertyTax) / 12) * periodMonths,
      insurance: (amountOrZero(propertyProfile.insurancePremium) / 12) * periodMonths
    };
    const manualDebt = propertyExpenseBreakdown.monthlyDebt;
    Object.keys(propertyExpenseBreakdown).forEach(key => { if (mappedGroups.has(key)) propertyExpenseBreakdown[key] = 0; });
    const debtPayments = mappedGroups.has('monthlyDebt') ? groupTotals.monthlyDebt || 0 : manualDebt;
    propertyExpenseBreakdown.monthlyDebt = 0; // Debt is displayed separately from operating expenses.
    const loggedUtilityExpensesByType = units.reduce((totals, unit) => {
      (unit.utilityBills || []).forEach(bill => {
        if (!isDateWithinPeriod(bill?.dueDate)) return;
        const utilityType = String(bill?.type || '').toLowerCase();
        const responsibility = String(bill?.paidBy || unit.utilityAccounts?.[utilityType]?.under || '').toLowerCase();
        if (responsibility !== 'landlord') return;
        if (!Object.prototype.hasOwnProperty.call(totals, utilityType)) totals[utilityType] = 0;
        totals[utilityType] += amountOrZero(bill.amount);
      });
      return totals;
    }, { electricity: 0, water: 0, gas: 0 });
    const utilityExpenseBreakdown = {
      electricity: Math.max(amountOrZero(propertyProfile.electricalMonthly) * periodMonths, loggedUtilityExpensesByType.electricity || 0),
      water: Math.max(amountOrZero(propertyProfile.waterMonthly) * periodMonths, loggedUtilityExpensesByType.water || 0),
      trashSewer: amountOrZero(propertyProfile.trashSewerMonthly) * periodMonths,
      gas: Math.max(amountOrZero(propertyProfile.gasMonthly) * periodMonths, loggedUtilityExpensesByType.gas || 0),
      internet: amountOrZero(propertyProfile.internetMonthly) * periodMonths
    };
    Object.keys(utilityExpenseBreakdown).forEach(key => { if (mappedGroups.has(key)) utilityExpenseBreakdown[key] = 0; });
    const landlordUtilityExpenses = Object.values(utilityExpenseBreakdown).reduce((sum, amount) => sum + amountOrZero(amount), 0);
    const trackedMaintenanceRequestExpenses = maintenance.reduce((sum, item) => {
      if (!Number.isFinite(Number(item?.cost)) || Number(item.cost) <= 0) return sum;
      const activityDate = item.completedAt || item.scheduledFor || item.updatedAt || item.createdAt;
      return isDateWithinPeriod(activityDate) ? sum + amountOrZero(item.cost) : sum;
    }, 0);
    const sameCompletionStamp = (left, right) => {
      const leftDate = left ? new Date(left) : null;
      const rightDate = right ? new Date(right) : null;
      if (!leftDate || !rightDate || Number.isNaN(leftDate.getTime()) || Number.isNaN(rightDate.getTime())) return false;
      return leftDate.getTime() === rightDate.getTime();
    };
    const scheduleCompletionEntries = schedule => {
      const history = (Array.isArray(schedule?.history) ? schedule.history : []).filter(entry => entry?.completedAt);
      const entries = history.map(entry => ({completedAt:entry.completedAt,cost:amountOrZero(entry.cost)}));
      // Older schedules may have a completion without a history entry.
      if (schedule?.completedAt && !history.some(entry => sameCompletionStamp(entry.completedAt,schedule.completedAt))) {
        entries.push({completedAt:schedule.completedAt,cost:amountOrZero(schedule.cost),legacy:true});
      }
      return entries;
    };
    const scheduleCompletionCostTotal = (schedule, matcher = null) => scheduleCompletionEntries(schedule)
      .filter(entry => !matcher || matcher(entry.completedAt))
      .reduce((sum,entry) => sum + entry.cost, 0);
    const trackedMaintenanceScheduleExpenses = schedules.reduce((sum, item) => sum + scheduleCompletionCostTotal(item, isDateWithinPeriod), 0);
    const trackedMaintenanceExpenses = trackedMaintenanceRequestExpenses + trackedMaintenanceScheduleExpenses;
    const maintenanceExpensesInPeriod = (mappedGroups.has('maintenance') ? 0 : trackedMaintenanceExpenses) + postedMaintenanceExpenses;
    const maintenanceExpenses = maintenanceExpensesInPeriod;
    const nonMaintenancePostedExpenses = postedExpenses - postedMaintenanceExpenses;
    const totalOperatingIncome = rentalIncome + otherIncome;
    const managementFeeExpense = mappedGroups.has('managementFee') ? 0 : totalOperatingIncome * (managementFeeRate / 100);
    const vacancyLossExpense = grossPotentialRent * (vacancyLossRate / 100);
    const recurringPropertyExpenses = Object.values(propertyExpenseBreakdown).reduce((sum, amount) => sum + amountOrZero(amount), 0) + managementFeeExpense + vacancyLossExpense;
    const operatingExpenses = nonMaintenancePostedExpenses + recurringPropertyExpenses + landlordUtilityExpenses + maintenanceExpenses;
    const expenseDetails = periodExpenses.flatMap(expense => expense.allocations.filter(line => !expenseAllocations.nonOperating.has(line.group)).map(line => ({
      date: expense.date, description: line.description || expense.description, source: 'QuickBooks actuals',
      category: expenseAllocations.groups[line.group], status: expense.status, amount: line.amount
    })));
    if (!mappedGroups.has('maintenance')) maintenance.forEach(item => {
      const date = item.completedAt || item.scheduledFor || item.updatedAt || item.createdAt;
      if (amountOrZero(item.cost) > 0 && isDateWithinPeriod(date)) expenseDetails.push({date, description:item.title || item.issue || 'Maintenance request',source:'Maintenance request',category:'Maintenance',status:item.status,amount:amountOrZero(item.cost)});
    });
    if (!mappedGroups.has('maintenance')) schedules.forEach(schedule => scheduleCompletionEntries(schedule).forEach(entry => {
      if (isDateWithinPeriod(entry.completedAt)) expenseDetails.push({date:entry.completedAt,description:schedule.title || 'Recurring maintenance',source:entry.legacy?'Recurring maintenance (legacy cost)':'Recurring maintenance completion',category:'Maintenance',status:'completed',amount:amountOrZero(entry.cost)});
    }));
    const addCalculatedExpense = (description,amount,source='Property estimate',category='Operating expense') => {
      if (amount) expenseDetails.push({date:null,description,source,category,status:'Calculated for period',amount});
    };
    const expenseLabels={contractServices:'Contract services',payroll:'Payroll',administrative:'Administrative',monthlyDebt:'Debt service',propertyTax:'Property tax',insurance:'Insurance'};
    Object.entries(propertyExpenseBreakdown).forEach(([key,amount])=>addCalculatedExpense(expenseLabels[key]||key,amount));
    addCalculatedExpense(`Management fee (${managementFeeRate}%)`,managementFeeExpense);
    addCalculatedExpense(`Vacancy loss (${vacancyLossRate}%)`,vacancyLossExpense);
    Object.entries(utilityExpenseBreakdown).forEach(([key,amount])=>addCalculatedExpense(key,amount,'Utility total (saved assumption or logged bills)','Utilities'));

    const annualOperatingBudget = Number(property.propertyProfile?.annualOperatingBudget) || 0;
    const operatingBudget = annualOperatingBudget ? annualOperatingBudget / 12 * periodMonths : null;
    const estimatedNOI = rentalIncome + otherIncome - operatingExpenses;
    const budgetVariance = operatingBudget === null ? null : operatingBudget - operatingExpenses;

    const asOf = new Date(Math.min(now.getTime(), to.getTime() - 1));
    const delinquencyRows = [];
    const formerTenantRows = [];
    const aging = { current: 0, days31to60: 0, days61to90: 0, days90plus: 0 };
    tenants.forEach(tenant => {
      const leaseStart = tenant.leaseStart ? new Date(tenant.leaseStart) : new Date(asOf.getFullYear(), asOf.getMonth(), 1);
      const leaseEnd = tenantLifecycle.leaseEndForCharges(tenant);
      const former = tenantLifecycle.isFormerTenant(tenant);
      if (former && (!leaseEnd || !tenant.leaseStart)) {
        formerTenantRows.push({tenantId:tenant._id,tenantName:tenant.name,balance:null,needsReview:true,message:'Record lease start and termination/end dates to calculate the final balance'});
        return;
      }
      if (Number.isNaN(leaseStart.getTime()) || leaseStart > asOf) return;
      const tenantPayments = historicalRentPayments.filter(payment => String(payment.tenantId?._id || payment.tenantId) === String(tenant._id));
      let totalBalance = 0;
      const tenantAging = { current: 0, days31to60: 0, days61to90: 0, days90plus: 0 };
      let cursor = new Date(leaseStart.getFullYear(), leaseStart.getMonth(), 1);
      while (cursor <= asOf && (!leaseEnd || cursor <= leaseEnd)) {
        const balance = tenantLifecycle.tenantMonthTotals(tenant, cursor, tenantPayments, serverContext.computeExpectedRentForMonth).outstanding;
        if (balance > 0.005) {
          const ageDays = Math.max(0, Math.floor((asOf - cursor) / 86400000));
          const bucket = ageDays <= 30 ? 'current' : ageDays <= 60 ? 'days31to60' : ageDays <= 90 ? 'days61to90' : 'days90plus';
          tenantAging[bucket] += balance; if (!former) aging[bucket] += balance; totalBalance += balance;
        }
        cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
      }
      if (former || totalBalance > 0.005) {
        const unit = unitById.get(String(tenant.unitId || ''));
        const row = { tenantId: tenant._id, tenantName: tenant.name, unitId: tenant.unitId, unitNumber: unit?.number || '', balance: totalBalance, aging: tenantAging };
        (former ? formerTenantRows : delinquencyRows).push(row);
      }
    });
    delinquencyRows.sort((a, b) => b.balance - a.balance);
    const delinquentTotal = delinquencyRows.reduce((sum, row) => sum + row.balance, 0);
    const equipment = units.flatMap(unit => (unit.equipment || []).map(item => ({ ...item, unitId: unit._id, unitNumber: unit.number })));
    const openMaintenance = maintenance.filter(item => !['completed', 'closed', 'cancelled'].includes(String(item.status || '').toLowerCase()));
    const unitsRequiringAttention = units.map(unit => {
      const reasons = [];
      if (unit.status === 'vacant') reasons.push('Vacant');
      if (unit.status === 'maintenance') reasons.push('Offline for maintenance');
      if (!unit.profile?.condition) reasons.push('Condition not rated');
      const due = (unit.equipment || []).filter(item => item.nextServiceDate && new Date(item.nextServiceDate) <= in90Days).length;
      if (due) reasons.push(`${due} equipment service item${due === 1 ? '' : 's'} due`);
      return reasons.length ? { unitId: unit._id, number: unit.number, status: unit.status, rent: unit.rent, condition: unit.profile?.condition || '', reasons } : null;
    }).filter(Boolean);

    const quickBooksSyncedPayments = localPeriodPayments.filter(payment => payment.quickBooks?.syncStatus === 'synced');
    const quickBooksFailedPayments = localPeriodPayments.filter(payment => payment.quickBooks?.syncStatus === 'failed');
    const quickBooksPendingPayments = localPeriodPayments.filter(payment => !['synced', 'failed'].includes(payment.quickBooks?.syncStatus));
    const quickBooksOnlyPaymentsInPeriod = quickBooksOnlyPaymentsToDate.filter(payment => isDateWithinPeriod(payment?.date));

    res.json({
      generatedAt: new Date(), range: { from, to, timeZone }, property, expenseDetails, expectedPayments,
      summary: {
        totalUnits: units.length,
        occupied: units.filter(u => u.status === 'occupied').length,
        vacant: units.filter(u => u.status === 'vacant').length,
        maintenanceUnits: units.filter(u => u.status === 'maintenance').length,
        occupancyRate: units.length ? Math.round(units.filter(u => u.status === 'occupied').length / units.length * 100) : 0,
        rentRoll, expectedRent, periodMonths, rentCollected, rentOutstanding, cashRentCollected,
        totalCashCollected: nonDepositPayments.reduce((sum, payment) => sum + amountOrZero(payment.amount), 0),
        formerTenantBalance: formerTenantRows.reduce((sum, row) => sum + (row.balance || 0), 0),
        collectionRate: expectedRent ? Math.min(100, Math.round(rentCollected / expectedRent * 100)) : 0,
        openMaintenance: openMaintenance.length,
        urgentMaintenance: openMaintenance.filter(item => item.priority === 'urgent').length,
        activeTenants: activeTenants.length,
        expiringLeases90: activeTenants.filter(t => t.leaseEnd && new Date(t.leaseEnd) >= now && new Date(t.leaseEnd) <= in90Days).length,
        equipmentServiceDue90: equipment.filter(item => item.nextServiceDate && new Date(item.nextServiceDate) <= in90Days).length,
        warrantiesExpiring90: equipment.filter(item => item.warrantyExpires && new Date(item.warrantyExpires) <= in90Days).length
      },
      financials: {
        rentalIncome,
        cashRentCollected,
        otherIncome,
        depositCollections,
        operatingExpenses,
        debtPayments, returnedRentAdjustments: groupTotals.returnedRent || 0, depositTransfers: groupTotals.depositTransfer || 0,
        expenseActualsStatus, expenseActualsUnavailable: mappedGroups.size > 0 && !coverage && !periodExpenses.length,
        expenseSources: Object.fromEntries(Object.keys(expenseAllocations.groups).map(key => [key, sourceFor(key)])),
        maintenanceExpenses,
        estimatedNOI,
        operatingBudget,
        budgetVariance,
        expenseCount: periodExpenses.length,
        postedExpenses,
        postedMaintenanceExpenses,
        recurringPropertyExpenses,
        landlordUtilityExpenses,
        trackedMaintenanceExpenses,
        maintenanceExpensesInPeriod,
        expenseBreakdown: {
          contractServices: propertyExpenseBreakdown.contractServices + (groupTotals.contractServices || 0),
          payroll: propertyExpenseBreakdown.payroll + (groupTotals.payroll || 0),
          managementFee: managementFeeExpense + (groupTotals.managementFee || 0),
          vacancyLoss: vacancyLossExpense,
          administrative: propertyExpenseBreakdown.administrative + (groupTotals.administrative || 0),
          monthlyDebt: debtPayments,
          propertyTax: propertyExpenseBreakdown.propertyTax + (groupTotals.propertyTax || 0),
          insurance: propertyExpenseBreakdown.insurance + (groupTotals.insurance || 0),
          electrical: utilityExpenseBreakdown.electricity + (groupTotals.electricity || 0),
          water: utilityExpenseBreakdown.water + (groupTotals.water || 0),
          trashSewer: utilityExpenseBreakdown.trashSewer + (groupTotals.trashSewer || 0),
          gas: utilityExpenseBreakdown.gas + (groupTotals.gas || 0),
          internet: utilityExpenseBreakdown.internet + (groupTotals.internet || 0),
          utilitiesTotal: landlordUtilityExpenses + ['electricity','water','gas','trashSewer','internet'].reduce((sum, key) => sum + (groupTotals[key] || 0), 0),
          recurringFixedTotal: recurringPropertyExpenses,
          scheduledRent,
          grossPotentialRent,
          managementFeeRate,
          vacancyLossRate
        }
      },
      delinquency: { total: delinquentTotal, tenantCount: delinquencyRows.length, aging, tenants: delinquencyRows },
      formerTenants: {total:formerTenantRows.reduce((sum,row)=>sum+(row.balance||0),0),tenantCount:formerTenantRows.filter(row=>row.balance>0.005).length,needsReview:formerTenantRows.filter(row=>row.needsReview).length,tenants:formerTenantRows},
      quickBooks: {
        connected: quickBooksConnection?.status === 'connected',
        status: quickBooksConnection?.status || 'not-connected',
        companyName: quickBooksConnection?.companyName || '',
        lastSuccessfulSyncAt: quickBooksConnection?.lastSuccessfulSyncAt || null,
        syncedPayments: quickBooksSyncedPayments.length,
        pendingPayments: quickBooksPendingPayments.length,
        failedPayments: quickBooksFailedPayments.length,
        localPaymentTotal: localPeriodPayments.reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0),
        syncedPaymentTotal: quickBooksSyncedPayments.reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0),
        quickBooksOnlyPaymentTotal: quickBooksOnlyPaymentsInPeriod.reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0),
        effectivePaymentTotal: payments.reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0)
      },
      tenants: activeTenants,
      payments, maintenance, schedules, equipment, tasks, unitsRequiringAttention
    });
  } catch (error) {
    console.error('Error building property overview:', error);
    res.status(500).json({ message: 'Unable to build property overview' });
  }
});
}

return {
  post_api_properties,
  get_api_properties_id,
  get_api_properties_multifamily,
  put_api_properties_id_profile,
  get_api_properties_id_overview
};
};
