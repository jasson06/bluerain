'use strict';

const tenantLifecycle = require('../tenant-lifecycle');
const paymentDayEnd = require('../payment-day');
const expenseAllocations = require('../property-expense-allocations');
const withMaintenanceInvoices = require('../maintenance-invoices');
const { parsePagination, paginatedResponse, parseSort } = require('../pagination');

module.exports = function createFlow(serverContext) {
  const amount = value => Math.max(0, Number(value) || 0);
  const idOf = value => String(value?._id || value || '');
  const listFrom = value => String(value || '').split(',').map(item => item.trim()).filter(Boolean);
  const escapeRegex = value => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = value => new RegExp(escapeRegex(String(value).trim()), 'i');
  const dayMs = 86400000;

  function rangeFrom(query = {}) {
    const now = new Date();
    const from = query.from ? new Date(query.from) : new Date(now.getFullYear(), now.getMonth(), 1);
    const to = query.to ? new Date(query.to) : new Date(now.getFullYear(), now.getMonth() + 1, 1);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from >= to) {
      const error = new Error('Choose a valid portfolio date range');
      error.status = 400;
      throw error;
    }
    let calendarFrom = from;
    let calendarTo = to;
    let calendarNow = now;
    if (query.timeZone !== undefined) {
      if (typeof query.timeZone !== 'string' || !query.timeZone) {
        const error = new Error('Choose a valid portfolio time zone');
        error.status = 400;
        throw error;
      }
      let formatter;
      try {
        formatter = new Intl.DateTimeFormat('en-US', {
          timeZone: query.timeZone, year: 'numeric', month: 'numeric', day: 'numeric',
          hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23'
        });
      } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        const invalid = new Error('Choose a valid portfolio time zone');
        invalid.status = 400;
        throw invalid;
      }
      const calendarDate = value => {
        const parts = Object.fromEntries(formatter.formatToParts(value).map(part => [part.type, part.value]));
        return new Date(Number(parts.year), Number(parts.month) - 1, Number(parts.day),
          Number(parts.hour), Number(parts.minute), Number(parts.second), value.getUTCMilliseconds());
      };
      calendarFrom = calendarDate(from);
      calendarTo = calendarDate(to);
      calendarNow = calendarDate(now);
    }
    return { now, from, to, calendarFrom, calendarTo, calendarNow, paymentCutoff: paymentDayEnd(now, query.timeZone) };
  }

  async function lean(query, sort = null) {
    if (!query) return [];
    if (sort && typeof query.sort === 'function') query = query.sort(sort);
    return typeof query.lean === 'function' ? query.lean() : Promise.resolve(query);
  }

  async function loadPortfolioData(range, options = {}) {
    const projectFilter = { type: /^multifamily$/i };
    if (options.projectId) projectFilter._id = options.projectId;
    const projects = await lean(serverContext.Project.find(projectFilter));
    const projectIds = projects.map(project => project._id);
    if (!projectIds.length) {
      return { projects, units: [], tenants: [], payments: [], maintenance: [], schedules: [], tasks: [],
        expenses: [], connections: [], projectIds };
    }
    const scope = { projectId: { $in: projectIds } };
    const [units, tenants, payments, maintenance, schedules, tasks, expenses, connections] = await Promise.all([
      lean(serverContext.Unit.find(scope)),
      lean(serverContext.Tenant.find(scope)),
      lean(serverContext.Payment.find({ ...scope, date: { $lt: range.to } })),
      lean(serverContext.MaintenanceRequest.find(scope)),
      lean(serverContext.MaintenanceSchedule.find(scope)),
      lean(serverContext.PortfolioTask.find(scope)),
      lean(serverContext.PropertyExpense.find({ ...scope, status: 'approved' })),
      lean(serverContext.QuickBooksConnection.find(scope))
    ]);
    return { projects, units, tenants, payments, maintenance, schedules, tasks, expenses, connections, projectIds };
  }

  async function qbOnlyPayments(data, range) {
    if (!serverContext.fetchQuickBooksPaymentRecords || !serverContext.buildUnifiedQuickBooksPaymentEntries) return [];
    const unitsById = new Map(data.units.map(unit => [idOf(unit), unit]));
    const tenantsByProperty = new Map();
    const paymentsByProperty = new Map();
    data.tenants.forEach(tenant => tenantsByProperty.set(idOf(tenant.projectId), [...(tenantsByProperty.get(idOf(tenant.projectId)) || []), tenant]));
    data.payments.forEach(payment => paymentsByProperty.set(idOf(payment.projectId), [...(paymentsByProperty.get(idOf(payment.projectId)) || []), payment]));
    const connected = data.connections.filter(connection => connection.status === 'connected');
    const results = await Promise.allSettled(connected.map(async connection => {
      if (!serverContext.getQbConnection) return [];
      const projectId = idOf(connection.projectId);
      const fullConnection = await serverContext.getQbConnection(projectId);
      const records = await serverContext.fetchQuickBooksPaymentRecords(fullConnection);
      return serverContext.buildUnifiedQuickBooksPaymentEntries({
        localPayments: paymentsByProperty.get(projectId) || [],
        qbRecords: records,
        connectionId: fullConnection?._id,
        tenants: tenantsByProperty.get(projectId) || [],
        unitById: unitsById,
        projectId
      }).filter(payment => new Date(payment.date) < range.to);
    }));
    return results.flatMap(result => result.status === 'fulfilled' ? result.value : []);
  }

  function buildMetrics(data, range, unifiedQbPayments = []) {
    const allPayments = [...data.payments, ...unifiedQbPayments];
    const inRange = value => {
      const date = new Date(value);
      return !Number.isNaN(date.getTime()) && date >= range.from && date < range.to;
    };
    const in90Days = new Date(range.now.getTime() + 90 * dayMs);
    const in60Days = new Date(range.now.getTime() + 60 * dayMs);
    const byProject = id => ({
      units: data.units.filter(item => idOf(item.projectId) === id),
      tenants: data.tenants.filter(item => idOf(item.projectId) === id),
      maintenance: data.maintenance.filter(item => idOf(item.projectId) === id),
      schedules: data.schedules.filter(item => idOf(item.projectId) === id),
      expenses: data.expenses.filter(item => idOf(item.projectId) === id),
      payments: allPayments.filter(item => idOf(item.projectId) === id)
    });

    return data.projects.map(property => {
      const projectId = idOf(property._id);
      const asOf = new Date(Math.min(range.now.getTime(), range.to.getTime() - 1));
      const scoped = byProject(projectId);
      const unitsById = new Map(scoped.units.map(unit => [idOf(unit), unit]));
      const activeTenants = scoped.tenants.filter(tenant => ['active', 'pending'].includes(tenant.leaseStatus || 'active'));
      const rentTenants = scoped.tenants.filter(tenant => String(tenant.leaseStatus || 'active').toLowerCase() === 'active');
      const rentRoll = rentTenants.reduce((sum, tenant) => sum + serverContext.computeTenantPostedMonthlyRent(tenant), 0);
      const grossPotentialMonthly = rentRoll;
      const historicalPayments = scoped.payments.filter(payment => {
        const date = new Date(payment.date);
        return payment.postingStatus !== 'voided' && !Number.isNaN(date.getTime()) && date < range.to
          && date <= range.paymentCutoff && (payment.applyTo || 'rent') === 'rent' && idOf(payment.tenantId);
      });
      const periodPayments = scoped.payments.filter(payment => payment.postingStatus !== 'voided' && inRange(payment.date));
      let expectedRent = 0, rentCollected = 0, rentOutstanding = 0, periodMonths = 0, grossPotentialRent = 0;
      const singleMonthRange = range.to.getTime() - range.from.getTime() <= 35 * dayMs;
      let cursor = singleMonthRange
        ? new Date(range.calendarTo.getFullYear(), range.calendarTo.getMonth() - 1, 1)
        : new Date(range.calendarFrom.getFullYear(), range.calendarFrom.getMonth(), 1);
      const chargeEnd = singleMonthRange
        ? new Date(range.calendarTo.getFullYear(), range.calendarTo.getMonth(), 1)
        : range.calendarTo;
      while (cursor < chargeEnd) {
        periodMonths++;
        scoped.tenants.filter(tenant => tenant.leaseStatus !== 'pending').forEach(tenant => {
          const totals = tenantLifecycle.tenantMonthTotals(tenant, cursor, historicalPayments, serverContext.computeExpectedRentForMonth);
          expectedRent += totals.expected;
          rentCollected += totals.paid;
          rentOutstanding += totals.outstanding;
        });
        grossPotentialRent += grossPotentialMonthly;
        cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
      }
      const connection = data.connections.find(item => idOf(item.projectId) === projectId);
      const mappedGroups = new Set((connection?.expenseMappings || []).map(row => row.group));
      const actuals = scoped.expenses.map(row => expenseAllocations.projectRecord(row, connection)).filter(Boolean).filter(expense => {
        if (/^\d{4}-\d{2}-\d{2}$/.test(expense.date || '')) {
          const [year, month, day] = expense.date.split('-').map(Number);
          return inRange(new Date(year, month - 1, day));
        }
        return inRange(expense.date || expense.createdAt);
      });
      const groupTotals = {};
      actuals.forEach(expense => expense.allocations.forEach(line => {
        groupTotals[line.group] = (groupTotals[line.group] || 0) + Number(line.amount || 0);
      }));
      const postedExpenses = Object.entries(groupTotals).reduce((sum, [group, value]) =>
        sum + (expenseAllocations.nonOperating.has(group) ? 0 : value), 0);
      const profile = property.propertyProfile || {};
      const manual = {
        contractServices: amount(profile.contractServicesMonthly) * periodMonths,
        payroll: amount(profile.payrollMonthly) * periodMonths,
        administrative: amount(profile.administrativeMonthly) * periodMonths,
        monthlyDebt: amount(profile.monthlyDebt) * periodMonths,
        propertyTax: amount(profile.annualPropertyTax) / 12 * periodMonths,
        insurance: amount(profile.insurancePremium) / 12 * periodMonths
      };
      const manualDebt = mappedGroups.has('monthlyDebt') ? groupTotals.monthlyDebt || 0 : manual.monthlyDebt;
      manual.monthlyDebt = 0;
      Object.keys(manual).forEach(group => { if (mappedGroups.has(group)) manual[group] = 0; });
      const loggedUtilities = { electricity: 0, water: 0, gas: 0 };
      scoped.units.forEach(unit => (unit.utilityBills || []).forEach(bill => {
        const responsibility = String(bill.paidBy || unit.utilityAccounts?.[bill.type]?.under || '').toLowerCase();
        if (responsibility === 'landlord' && inRange(bill.dueDate) && loggedUtilities[bill.type] != null) loggedUtilities[bill.type] += amount(bill.amount);
      }));
      const utilities = {
        electricity: Math.max(amount(profile.electricalMonthly) * periodMonths, loggedUtilities.electricity),
        water: Math.max(amount(profile.waterMonthly) * periodMonths, loggedUtilities.water),
        trashSewer: amount(profile.trashSewerMonthly) * periodMonths,
        gas: Math.max(amount(profile.gasMonthly) * periodMonths, loggedUtilities.gas),
        internet: amount(profile.internetMonthly) * periodMonths
      };
      Object.keys(utilities).forEach(group => { if (mappedGroups.has(group)) utilities[group] = 0; });
      const trackedMaintenance = scoped.maintenance.reduce((sum, item) => {
        const date = item.completedAt || item.scheduledFor || item.updatedAt || item.createdAt;
        return sum + (inRange(date) ? amount(item.cost) : 0);
      }, 0) + scoped.schedules.reduce((sum, schedule) => {
        const entries = (Array.isArray(schedule.history) ? schedule.history : []).filter(entry => entry?.completedAt);
        const completionTimes = new Set(entries.map(entry => new Date(entry.completedAt).getTime()));
        if (schedule.completedAt && !completionTimes.has(new Date(schedule.completedAt).getTime())) {
          entries.push({ completedAt: schedule.completedAt, cost: schedule.cost });
        }
        return sum + entries.filter(entry => inRange(entry.completedAt)).reduce((entrySum, entry) => entrySum + amount(entry.cost), 0);
      }, 0);
      const maintenanceExpenses = (mappedGroups.has('maintenance') ? 0 : trackedMaintenance) + (groupTotals.maintenance || 0);
      const nonRentPayments = periodPayments.filter(payment => (payment.applyTo || 'rent') !== 'deposit');
      const otherIncome = nonRentPayments.filter(payment => (payment.applyTo || 'rent') !== 'rent')
        .reduce((sum, payment) => sum + amount(payment.amount), 0);
      const managementFeeRate = Number.isFinite(Number(profile.managementFeeRate)) ? Math.max(0, Number(profile.managementFeeRate)) : 3;
      const vacancyLossRate = Number.isFinite(Number(profile.vacancyLossRate)) ? Math.max(0, Number(profile.vacancyLossRate)) : 3;
      const income = rentCollected + otherIncome;
      const managementFee = mappedGroups.has('managementFee') ? 0 : income * managementFeeRate / 100;
      const vacancyLoss = grossPotentialRent * vacancyLossRate / 100;
      const operatingExpenses = postedExpenses - (groupTotals.maintenance || 0)
        + Object.values(manual).reduce((sum, value) => sum + value, 0)
        + Object.values(utilities).reduce((sum, value) => sum + value, 0)
        + maintenanceExpenses + managementFee + vacancyLoss;
      const occupied = scoped.units.filter(unit => ['occupied', 'leased', 'rented'].includes(String(unit.status).toLowerCase())).length;
      const vacant = scoped.units.filter(unit => String(unit.status).toLowerCase() === 'vacant').length;
      const openMaintenance = scoped.maintenance.filter(item => !['completed', 'closed', 'cancelled'].includes(String(item.status).toLowerCase()));
      const delinquentTenants = new Set();
      let formerTenantBalance = 0, formerTenantCount = 0, formerTenantNeedsReview = 0;
      scoped.tenants.forEach(tenant => {
        const former = tenantLifecycle.isFormerTenant(tenant);
        const leaseStarts = [...(tenant.leaseHistory || []),tenant].map(lease => lease.leaseStart && new Date(lease.leaseStart)).filter(Boolean);
        const start = leaseStarts.length ? new Date(Math.min(...leaseStarts.map(date => date.getTime()))) : new Date(asOf.getFullYear(), asOf.getMonth(), 1);
        const end = tenantLifecycle.leaseEndForCharges(tenant);
        if (former && (!end || !tenant.leaseStart)) {
          formerTenantNeedsReview++;
          return;
        }
        if (Number.isNaN(start.getTime()) || start > asOf) return;
        let month = new Date(start.getFullYear(), start.getMonth(), 1);
        let totalBalance = 0;
        while (month <= asOf && (!end || month <= end)) {
          totalBalance += tenantLifecycle.tenantMonthTotals(tenant, month, historicalPayments, serverContext.computeExpectedRentForMonth).outstanding;
          month = new Date(month.getFullYear(), month.getMonth() + 1, 1);
        }
        if (former && totalBalance > .005) {
          formerTenantBalance += totalBalance;
          formerTenantCount++;
        } else if (!former && totalBalance > .005) {
          delinquentTenants.add(idOf(tenant._id));
        }
      });
      const occupancy = scoped.units.length ? occupied / scoped.units.length * 100 : 0;
      const qbConnected = connection?.status === 'connected';
      const attentionScore = (100 - occupancy) / 10 + openMaintenance.length * 2 + delinquentTenants.size * 3 + (qbConnected ? 0 : 2);
      return {
        property,
        propertyId: projectId,
        name: property.name,
        status: property.status,
        type: property.type,
        address: property.address,
        units: scoped.units.length,
        occupied,
        vacant,
        maintenanceUnits: scoped.units.filter(unit => unit.status === 'maintenance').length,
        tenants: activeTenants.filter(tenant => tenant.leaseStatus !== 'pending').length,
        activeTenants: activeTenants.length,
        occupancy,
        occupancyRate: Math.round(occupancy * 10) / 10,
        expectedRent,
        rentRoll,
        collected: rentCollected,
        rentCollected,
        outstanding: rentOutstanding,
        rentOutstanding,
        collectionRate: expectedRent ? Math.min(100, rentCollected / expectedRent * 100) : 0,
        totalCashCollected: periodPayments.filter(payment => (payment.applyTo || 'rent') !== 'deposit').reduce((sum, payment) => sum + amount(payment.amount), 0),
        expenses: operatingExpenses,
        operatingExpenses,
        estimatedNOI: rentCollected + otherIncome - operatingExpenses,
        noi: rentCollected + otherIncome - operatingExpenses,
        openMaintenance: openMaintenance.length,
        maintenance: openMaintenance.length,
        urgentMaintenance: openMaintenance.filter(item => item.priority === 'urgent').length,
        delinquent: delinquentTenants.size,
        formerTenantBalance,
        formerTenantCount,
        formerTenantNeedsReview,
        qbConnected,
        quickBooksConnected: qbConnected,
        attentionScore,
        attention: attentionScore,
        health: attentionScore < 3 ? 'healthy' : attentionScore < 8 ? 'watch' : 'attention',
        expiringLeases90: activeTenants.filter(tenant => new Date(tenant.leaseEnd) >= range.now && new Date(tenant.leaseEnd) <= in90Days).length,
        upcomingMoveIns60: activeTenants.filter(tenant => new Date(tenant.leaseStart) >= range.now && new Date(tenant.leaseStart) <= in60Days).length
      };
    });
  }

  function propertyFilter(query) {
    const filter = { type: /^multifamily$/i };
    const requestedStatus = query.status || (!['all','healthy','watch','attention'].includes(String(query.filter || '').toLowerCase()) ? query.filter : '');
    if (requestedStatus) filter.status = { $in: listFrom(requestedStatus) };
    if (query.search) filter.$or = ['name', 'code', 'address.addressLine1', 'address.city', 'address.state'].map(field => ({ [field]: regex(query.search) }));
    if (query.propertyId) {
      if (!serverContext.mongoose?.Types?.ObjectId?.isValid?.(query.propertyId)) {
        const error = new Error('Invalid property id'); error.status = 400; throw error;
      }
      filter._id = query.propertyId;
    }
    return filter;
  }

  async function listProperties(req, res, graphics = false) {
    try {
      const range = rangeFrom(req.query);
      const filter = propertyFilter(req.query);
      const total = graphics ? 0 : await serverContext.Project.countDocuments(filter);
      const paging = parsePagination(req.query);
      const sortInput = { ...req.query };
      if (!sortInput.sort && !sortInput.sortBy) {
        sortInput.sort = 'attention';
        sortInput.direction = sortInput.direction || 'desc';
      }
      const sort = parseSort(sortInput, {
        name: 'name', status: 'status', createdAt: 'createdAt', updatedAt: 'updatedAt',
        attention: 'attentionScore', occupancy: 'occupancyRate', collection: 'collectionRate',
        collected: 'collected', noi: 'estimatedNOI'
      }, 'attention');
      const computedSort = Object.keys(sort).some(key => !['name', 'status', 'createdAt', 'updatedAt', '_id'].includes(key));
      const projects = await lean(serverContext.Project.find(filter).sort(computedSort ? { _id: 1 } : sort)
        .skip(graphics || computedSort ? 0 : paging.skip).limit(graphics || computedSort ? 0 : paging.limit));
      const selectedData = await loadPortfolioData(range);
      const selectedIds = new Set(projects.map(item => idOf(item)));
      const data = { ...selectedData, projects: selectedData.projects.filter(item => selectedIds.has(idOf(item))) };
      const metrics = buildMetrics(data, range, await qbOnlyPayments(data, range));
      const sortField = Object.keys(sort)[0];
      metrics.sort((left, right) => {
        const value = Number(left[sortField] ?? left[sortField.replace('Rate', '')] ?? left[sortField]);
        const other = Number(right[sortField] ?? right[sortField.replace('Rate', '')] ?? right[sortField]);
        const compared = Number.isNaN(value) || Number.isNaN(other)
          ? String(left[sortField] || '').localeCompare(String(right[sortField] || ''))
          : value - other;
        return (sort[sortField] || 1) * compared || String(left.propertyId).localeCompare(String(right.propertyId));
      });
      const healthFilter = ['healthy','watch','attention'].includes(String(req.query.filter || '').toLowerCase())
        ? String(req.query.filter).toLowerCase() : '';
      const filteredMetrics = healthFilter ? metrics.filter(metric => metric.health === healthFilter) : metrics;
      if (graphics) return res.json({ records: filteredMetrics.map(metric => ({ ...metric.property, ...metric, property: metric.property })) });
      const actualTotal = healthFilter ? filteredMetrics.length : total;
      const records = computedSort || healthFilter ? filteredMetrics.slice(paging.skip, paging.skip + paging.limit) : filteredMetrics;
      return res.json(paginatedResponse(records.map(metric => ({ ...metric.property, ...metric, property: metric.property })), actualTotal, paging));
    } catch (error) {
      console.error('Error fetching portfolio properties:', error);
      return res.status(error.status || 500).json({ message: error.status ? error.message : 'Unable to fetch portfolio properties' });
    }
  }

  async function summary(req, res) {
    try {
      const range = rangeFrom(req.query);
      const data = await loadPortfolioData(range);
      const aggregate = async (model, pipeline, fallback) => {
        if (typeof model?.aggregate !== 'function') return fallback;
        try { return await model.aggregate(pipeline); } catch { return fallback; }
      };
      const scopeMatch = data.projectIds.length ? { $match: { projectId: { $in: data.projectIds } } } : { $match: { projectId: null } };
      const [unitGroups, tenantGroups, maintenanceGroups, pendingApplications, pendingInvites] = await Promise.all([
        aggregate(serverContext.Unit, [scopeMatch, { $group: { _id: '$status', count: { $sum: 1 } } }], []),
        aggregate(serverContext.Tenant, [scopeMatch, { $group: { _id: '$leaseStatus', count: { $sum: 1 } } }], []),
        aggregate(serverContext.MaintenanceRequest, [scopeMatch, { $group: { _id: { status: '$status', priority: '$priority' }, count: { $sum: 1 } } }], []),
        serverContext.Application?.countDocuments
          ? serverContext.Application.countDocuments({ status: { $in: ['pending', null, ''] } })
          : 0,
        serverContext.ApplicationInvite?.countDocuments
          ? serverContext.ApplicationInvite.countDocuments({ status: { $nin: ['accepted', 'expired', 'cancelled'] } })
          : 0
      ]);
      const metrics = buildMetrics(data, range, await qbOnlyPayments(data, range));
      const totals = metrics.reduce((result, row) => {
        ['units','occupied','vacant','maintenanceUnits','activeTenants','expectedRent','rentCollected','rentOutstanding',
          'totalCashCollected','operatingExpenses','estimatedNOI','openMaintenance','urgentMaintenance','delinquent',
          'formerTenantBalance','formerTenantCount','formerTenantNeedsReview',
          'expiringLeases90','upcomingMoveIns60'].forEach(key => result[key] += Number(row[key]) || 0);
        result.quickBooksConnected += row.qbConnected ? 1 : 0;
        return result;
      }, { units: 0, occupied: 0, vacant: 0, maintenanceUnits: 0, activeTenants: 0, expectedRent: 0,
        rentCollected: 0, rentOutstanding: 0, totalCashCollected: 0, operatingExpenses: 0, estimatedNOI: 0,
        openMaintenance: 0, urgentMaintenance: 0, delinquent: 0, formerTenantBalance:0, formerTenantCount:0,
        formerTenantNeedsReview:0, expiringLeases90: 0, upcomingMoveIns60: 0, quickBooksConnected: 0 });
      if (unitGroups.length) {
        totals.units = unitGroups.reduce((sum, row) => sum + row.count, 0);
        totals.occupied = unitGroups.filter(row => ['occupied','leased','rented'].includes(row._id)).reduce((sum, row) => sum + row.count, 0);
        totals.vacant = unitGroups.filter(row => row._id === 'vacant').reduce((sum, row) => sum + row.count, 0);
        totals.maintenanceUnits = unitGroups.filter(row => row._id === 'maintenance').reduce((sum, row) => sum + row.count, 0);
      }
      if (tenantGroups.length) totals.activeTenants = tenantGroups.filter(row => ['active', 'pending', null, ''].includes(row._id)).reduce((sum, row) => sum + row.count, 0);
      if (maintenanceGroups.length) {
        totals.openMaintenance = maintenanceGroups.filter(row => !['completed','closed','cancelled'].includes(row._id?.status)).reduce((sum, row) => sum + row.count, 0);
        totals.urgentMaintenance = maintenanceGroups.filter(row => !['completed','closed','cancelled'].includes(row._id?.status) && row._id?.priority === 'urgent').reduce((sum, row) => sum + row.count, 0);
      }
      const payload = {
        ...totals,
        generatedAt: new Date(),
        range: { from: range.from, to: range.to },
        properties: data.projects.length,
        totalProperties: data.projects.length,
        totalUnits: totals.units,
        tenants: data.tenants.length,
        totalTenants: data.tenants.length,
        occupancyRate: totals.units ? totals.occupied / totals.units * 100 : 0,
        collectionRate: totals.expectedRent ? Math.min(100, totals.rentCollected / totals.expectedRent * 100) : 0,
        rentRoll: metrics.reduce((sum, row) => sum + row.rentRoll, 0),
        delinquentTenants: totals.delinquent
      };
      payload.summary = {
        properties: payload.properties,
        totalProperties: payload.totalProperties,
        units: payload.units,
        totalUnits: payload.totalUnits,
        occupied: payload.occupied,
        vacant: payload.vacant,
        maintenanceUnits: payload.maintenanceUnits,
        activeTenants: payload.activeTenants,
        occupancyRate: payload.occupancyRate,
        rentRoll: payload.rentRoll,
        expectedRent: payload.expectedRent,
        rentCollected: payload.rentCollected,
        rentOutstanding: payload.rentOutstanding,
        collectionRate: payload.collectionRate,
        totalCashCollected: payload.totalCashCollected,
        openMaintenance: payload.openMaintenance,
        urgentMaintenance: payload.urgentMaintenance,
        operatingExpenses: payload.operatingExpenses,
        estimatedNOI: payload.estimatedNOI,
        delinquentTenants: payload.delinquentTenants,
        formerTenantBalance: payload.formerTenantBalance,
        formerTenantCount: payload.formerTenantCount,
        formerTenantNeedsReview: payload.formerTenantNeedsReview,
        expiringLeases90: payload.expiringLeases90,
        upcomingMoveIns60: payload.upcomingMoveIns60,
        quickBooksConnected: payload.quickBooksConnected,
        pendingApplications,
        pendingInvites
      };
      payload.financials = {
        expectedRent: payload.expectedRent, rentalIncome: payload.rentCollected,
        rentOutstanding: payload.rentOutstanding, totalCashCollected: payload.totalCashCollected,
        operatingExpenses: payload.operatingExpenses, estimatedNOI: payload.estimatedNOI
      };
      return res.json(payload);
    } catch (error) {
      console.error('Error fetching portfolio summary:', error);
      return res.status(error.status || 500).json({ message: error.status ? error.message : 'Unable to fetch portfolio summary' });
    }
  }

  function referenceFilter(query, field = 'projectId') {
    const filter = {};
    const propertyId = query.propertyId || query.projectId;
    if (propertyId && !serverContext.mongoose?.Types?.ObjectId?.isValid?.(propertyId)) {
      const error = new Error('Invalid property id'); error.status = 400; throw error;
    }
    if (propertyId) filter[field] = propertyId;
    return filter;
  }

  async function pagedQuery(Model, filter, req, config) {
    const paging = parsePagination(req.query);
    const sortQuery = { ...req.query };
    if (!sortQuery.sort && !sortQuery.sortBy && config.defaultDirection && !sortQuery.order && !sortQuery.direction) {
      sortQuery.direction = config.defaultDirection;
    }
    const sort = parseSort(sortQuery, config.sort, config.defaultSort || '_id');
    const [total, records] = await Promise.all([
      Model.countDocuments(filter),
      lean(Model.find(filter).sort(sort).skip(paging.skip).limit(paging.limit)
        .populate(config.populate))
    ]);
    return paginatedResponse(records, total, paging);
  }

  async function tenants(req, res) {
    try {
      const filter = referenceFilter(req.query);
      if (req.query.unitId) filter.unitId = req.query.unitId;
      const requestedStatus = req.query.status || req.query.leaseStatus || (req.query.filter !== 'all' ? req.query.filter : '');
      if (requestedStatus) filter.leaseStatus = { $in: listFrom(requestedStatus) };
      if (req.query.search) filter.$or = ['name','email','phone'].map(field => ({ [field]: regex(req.query.search) }));
      const result = await pagedQuery(serverContext.Tenant, filter, req, {
        defaultSort: 'property',
        sort: { property:'projectId', name:'name', email:'email', status:'leaseStatus', leaseEnd:'leaseEnd', leaseStart:'leaseStart', createdAt:'createdAt' },
        populate: [
          { path: 'projectId', select: 'name address status type' },
          { path: 'unitId', select: 'number floor bedrooms bathrooms sqft rent status' }
        ]
      });
      return res.json(result);
    } catch (error) {
      console.error('Error fetching portfolio tenants:', error);
      return res.status(error.status || 500).json({ message: error.status ? error.message : 'Unable to fetch portfolio tenants' });
    }
  }

  async function units(req, res) {
    try {
      const filter = referenceFilter(req.query);
      if (req.query.unitId) filter._id = req.query.unitId;
      const requestedStatus = req.query.status || (req.query.filter !== 'all' ? req.query.filter : '');
      if (requestedStatus) filter.status = { $in: listFrom(requestedStatus) };
      if (req.query.search) {
        const matcher = regex(req.query.search);
        const [matchingProjects, matchingTenants] = await Promise.all([
          lean(serverContext.Project.find({ $or: ['name', 'code', 'address.addressLine1', 'address.city'].map(field => ({ [field]: matcher })) }).select('_id')),
          lean(serverContext.Tenant.find({ $or: ['name', 'email', 'phone'].map(field => ({ [field]: matcher })) }).select('unitId'))
        ]);
        const projectIds = matchingProjects.map(project => project._id);
        const unitIds = matchingTenants.map(tenant => tenant.unitId).filter(Boolean);
        filter.$or = [
          { number: matcher },
          ...(projectIds.length ? [{ projectId: { $in: projectIds } }] : []),
          ...(unitIds.length ? [{ _id: { $in: unitIds } }] : [])
        ];
      }
      return res.json(await pagedQuery(serverContext.Unit, filter, req, {
        defaultSort: 'number',
        sort: { number:'number', status:'status', rent:'rent', bedrooms:'bedrooms', bathrooms:'bathrooms', updatedAt:'updatedAt' },
        populate: [
          { path: 'projectId', model: serverContext.Project, select: 'name address status type' },
          { path: 'tenant', select: 'name email phone leaseStatus leaseEnd baseRent' }
        ]
      }));
    } catch (error) {
      console.error('Error fetching portfolio units:', error);
      return res.status(error.status || 500).json({ message: error.status ? error.message : 'Unable to fetch portfolio units' });
    }
  }

  async function maintenance(req, res) {
    try {
      const filter = referenceFilter(req.query);
      if (req.query.unitId) filter.unitId = req.query.unitId;
      const requestedStatus = req.query.status || (req.query.filter !== 'all' ? req.query.filter : '');
      if (req.query.kind === 'recurring' && requestedStatus === 'awaiting-qc') {
        filter['history.qcStatus'] = 'awaiting-qc';
      } else if (requestedStatus) {
        const statuses = listFrom(requestedStatus);
        if (req.query.kind !== 'recurring' && (statuses.includes('in-progress') || statuses.includes('current'))) {
          statuses.push('pending');
        }
        filter.status = { $in: [...new Set(statuses)] };
      }
      if (req.query.priority) filter.priority = { $in: listFrom(req.query.priority) };
      if (req.query.workflowStage) filter.workflowStage = { $in: listFrom(req.query.workflowStage) };
      if (req.query.search) {
        const field = req.query.searchField;
        if (field && !['property', 'vendor'].includes(field)) return res.status(400).json({message: 'Invalid maintenance search field'});
        const matcher = regex(req.query.search);
        const [projects, vendors] = await Promise.all([
          field === 'vendor' ? [] : lean(serverContext.Project.find({name: matcher}).select('_id')),
          field === 'property' ? [] : lean(serverContext.Vendor.find({name: matcher}).select('_id'))
        ]);
        filter.$or = [];
        if (!field) filter.$or.push({title: matcher}, {description: matcher});
        if (field !== 'vendor') filter.$or.push({projectId: {$in: projects.map(project => project._id)}});
        if (field !== 'property') {
          filter.$or.push({assignedVendor: {$in: vendors.map(vendor => vendor._id)}});
          filter.$or.push(field ? {assignedVendor: null, assignedTo: matcher} : {assignedTo: matcher});
        }
      }
      const kind = req.query.kind === 'recurring' ? 'recurring' : 'request';
      const Model = kind === 'recurring' ? serverContext.MaintenanceSchedule : serverContext.MaintenanceRequest;
      const result = await pagedQuery(Model, filter, req, {
        defaultSort: 'createdAt',
        defaultDirection: 'desc',
        sort: { createdAt:'createdAt', updatedAt:'updatedAt', scheduledFor:'scheduledFor', status:'status', priority:'priority', cost:'cost' },
        populate: [
          { path: 'projectId', select: 'name address status type' },
          { path: 'unitId', select: 'number floor bedrooms bathrooms status rent' },
          { path: 'assignedVendor', select: 'name email phone trade specialty' }
        ]
      });
      result.records = await withMaintenanceInvoices(serverContext.Invoice, result.records);
      result.records = result.records.map(record => ({ ...record, portfolioKind: kind }));
      return res.json(result);
    } catch (error) {
      console.error('Error fetching portfolio maintenance:', error);
      return res.status(error.status || 500).json({ message: error.status ? error.message : 'Unable to fetch portfolio maintenance' });
    }
  }

  async function applications(req, res) {
    try {
      const kind = req.query.kind === 'invite' ? 'invite' : 'application';
      const Model = kind === 'invite' ? serverContext.ApplicationInvite : serverContext.Application;
      const filter = {};
      const requestedStatus = req.query.status || (req.query.filter !== 'all' ? req.query.filter : '');
      if (requestedStatus) filter.status = { $in: listFrom(requestedStatus) };
      if (req.query.search) {
        filter.$or = ['name', 'email', 'phone', 'propertyName', 'unit', 'unitNumber']
          .map(field => ({ [field]: regex(req.query.search) }));
      }
      const result = await pagedQuery(Model, filter, req, {
        defaultSort: kind === 'invite' ? 'sentAt' : 'submitted',
        defaultDirection: 'desc',
        sort: kind === 'invite'
          ? { sentAt:'sentAt', openedAt:'openedAt', status:'status', name:'name', email:'email' }
          : { submitted:'submitted', createdAt:'createdAt', status:'status', name:'name', email:'email' }
      });
      result.records = result.records.map(record => ({ ...record, portfolioKind: kind }));
      return res.json(result);
    } catch (error) {
      console.error('Error fetching portfolio applications:', error);
      return res.status(error.status || 500).json({ message: error.status ? error.message : 'Unable to fetch portfolio applications' });
    }
  }

  async function rent(req, res) {
    try {
      const rangeQuery = { ...req.query };
      if (/^\d{4}-(0[1-9]|1[0-2])$/.test(req.query.month || '')) {
        const [year, monthNumber] = req.query.month.split('-').map(Number);
        rangeQuery.from = new Date(year, monthNumber - 1, 1).toISOString();
        rangeQuery.to = new Date(year, monthNumber, 1).toISOString();
      }
      const range = rangeFrom(rangeQuery);
      const filter = { ...referenceFilter(req.query), leaseStatus: 'active' };
      if (req.query.tenantId) {
        if (typeof req.query.tenantId !== 'string') return res.status(400).json({message:'Choose a valid tenant'});
        filter._id = req.query.tenantId;
      }
      if (req.query.unitId) filter.unitId = req.query.unitId;
      const tenants = await lean(serverContext.Tenant.find(filter).populate([
        { path:'projectId', select:'name address status type' },
        { path:'unitId', select:'number floor bedrooms bathrooms rent status' }
      ]));
      const tenantIds = tenants.map(tenant => tenant._id);
      const paymentFilter = { tenantId: { $in: tenantIds }, date: { $lte: range.paymentCutoff } };
      const payments = await lean(serverContext.Payment.find(paymentFilter));
      const month = req.query.month && /^\d{4}-\d{2}$/.test(req.query.month)
        ? req.query.month : `${new Date(range.calendarTo.getFullYear(), range.calendarTo.getMonth(), 0).getFullYear()}-${String(new Date(range.calendarTo.getFullYear(), range.calendarTo.getMonth(), 0).getMonth()+1).padStart(2,'0')}`;
      const [year, monthNumber] = month.split('-').map(Number);
      const period = new Date(year, monthNumber - 1, 15);
      let records = tenants.map(tenant => {
        const tenantPayments = payments.filter(payment => idOf(payment.tenantId) === idOf(tenant._id));
        const totals = tenantLifecycle.tenantMonthTotals(tenant, period, tenantPayments, serverContext.computeExpectedRentForMonth);
        const outOfLease = !tenantLifecycle.isChargeableMonth(tenant, period);
        const expected = outOfLease ? 0 : totals.expected;
        const paid = outOfLease ? 0 : totals.paid;
        const outstanding = Math.max(0, expected - paid);
        const status = outOfLease ? 'not-due' : expected <= .005 || outstanding <= .005 ? 'paid' : paid > 0 ? 'partial' : 'unpaid';
        return { ...tenant, tenant, expectedRent: expected, paid, paidThisMonth: paid, outstanding, remainingRent: outstanding, month, rentStatus: status, status };
      });
      const requestedStatus = req.query.status || (req.query.filter !== 'all' ? req.query.filter : '');
      if (requestedStatus) {
        const statuses = new Set(requestedStatus === 'outstanding' ? ['unpaid', 'partial'] : listFrom(requestedStatus));
        records = records.filter(record => statuses.has(record.status));
      }
      if (req.query.balance === 'with-balance') records = records.filter(record => record.outstanding > .005);
      if (req.query.balance === 'no-balance') records = records.filter(record => record.outstanding <= .005);
      if (req.query.search) {
        const text = String(req.query.search).toLowerCase();
        records = records.filter(record => [record.name, record.email, record.phone, record.projectId?.name, record.unitId?.number]
          .some(value => String(value || '').toLowerCase().includes(text)));
      }
      const sort = parseSort(req.query, { name:'name', property:'property', unit:'unit', expectedRent:'expectedRent', paid:'paid', outstanding:'outstanding', status:'status' }, 'property');
      const field = Object.keys(sort)[0], direction = sort[field];
      records.sort((left, right) => {
        const leftValue = field === 'property' ? left.projectId?.name : field === 'unit' ? left.unitId?.number : left[field];
        const rightValue = field === 'property' ? right.projectId?.name : field === 'unit' ? right.unitId?.number : right[field];
        const compared = typeof leftValue === 'number' ? leftValue - Number(rightValue || 0) : String(leftValue || '').localeCompare(String(rightValue || ''), undefined, { numeric:true });
        return direction * compared || idOf(left._id).localeCompare(idOf(right._id));
      });
      const paging = parsePagination(req.query);
      return res.json(paginatedResponse(records.slice(paging.skip, paging.skip + paging.limit), records.length, paging));
    } catch (error) {
      console.error('Error fetching portfolio rent records:', error);
      return res.status(error.status || 500).json({ message: error.status ? error.message : 'Unable to fetch portfolio rent records' });
    }
  }

  async function upcoming(req, res) {
    try {
      const now = new Date();
      const days = Math.min(365, Math.max(1, Number.parseInt(req.query.days, 10) || 60));
      const limitDate = new Date(now.getTime() + days * dayMs);
      const filter = referenceFilter(req.query);
      const propertyIds = filter.projectId ? [filter.projectId] : undefined;
      const scope = propertyIds ? { projectId: { $in: propertyIds } } : {};
      const typeInput = req.query.type || (req.query.filter !== 'all' ? req.query.filter : '');
      const requestedTypes = new Set(listFrom(typeInput).length ? listFrom(typeInput) : ['lease-expiring','move-in','maintenance']);
      const [tenants, schedules, requests] = await Promise.all([
        requestedTypes.has('lease-expiring') || requestedTypes.has('move-in')
          ? lean(serverContext.Tenant.find(scope).populate([
              { path:'projectId', select:'name address status type' },
              { path:'unitId', select:'number status rent' }
            ])) : [],
        requestedTypes.has('maintenance')
          ? lean(serverContext.MaintenanceSchedule.find({ ...scope, nextScheduledDate: { $gte: now, $lte: limitDate } }).populate([
              { path:'projectId', select:'name address status type' }, { path:'unitId', select:'number status rent' },
              { path:'assignedVendor', select:'name email phone trade' }
            ])) : [],
        requestedTypes.has('maintenance')
          ? lean(serverContext.MaintenanceRequest.find({ ...scope, scheduledFor: { $gte: now, $lte: limitDate }, status: { $ne: 'completed' } }).populate([
              { path:'projectId', select:'name address status type' }, { path:'unitId', select:'number status rent' },
              { path:'assignedVendor', select:'name email phone trade' }
            ])) : []
      ]);
      const records = [];
      tenants.forEach(tenant => {
        const leaseEnd = tenant.leaseEnd ? new Date(tenant.leaseEnd) : null;
        const leaseStart = tenant.leaseStart ? new Date(tenant.leaseStart) : null;
        if (requestedTypes.has('lease-expiring') && leaseEnd >= now && leaseEnd <= limitDate && ['active','pending'].includes(tenant.leaseStatus)) {
          records.push({ _id:`lease-${idOf(tenant._id)}`, type:'lease-expiring', date:leaseEnd, status:tenant.leaseStatus,
            property:tenant.projectId, propertyId:idOf(tenant.projectId), unit:tenant.unitId, tenant, daysUntil:Math.ceil((leaseEnd-now)/dayMs) });
        }

        if (requestedTypes.has('move-in') && leaseStart >= now && leaseStart <= limitDate && ['active','pending'].includes(tenant.leaseStatus)) {
          records.push({ _id:`move-${idOf(tenant._id)}`, type:'move-in', date:leaseStart, status:tenant.leaseStatus,
            property:tenant.projectId, propertyId:idOf(tenant.projectId), unit:tenant.unitId, tenant, daysUntil:Math.ceil((leaseStart-now)/dayMs) });
        }
      });
      schedules.forEach(schedule => records.push({ ...schedule, source:'schedule', type:'maintenance', date:schedule.nextScheduledDate,
        property:schedule.projectId, propertyId:idOf(schedule.projectId), unit:schedule.unitId, status:schedule.status || 'pending' }));
      requests.forEach(request => records.push({ ...request, source:'request', type:'maintenance', date:request.scheduledFor,
        property:request.projectId, propertyId:idOf(request.projectId), unit:request.unitId, status:request.status || 'pending' }));
      let filtered = records;
      if (req.query.status) {
        const statuses = new Set(listFrom(req.query.status));
        filtered = filtered.filter(record => statuses.has(record.status));
      }
      if (req.query.search) {
        const text = String(req.query.search).toLowerCase();
        filtered = filtered.filter(record => [record.title, record.description, record.tenant?.name, record.property?.name, record.unit?.number]
          .some(value => String(value || '').toLowerCase().includes(text)));
      }
      const sort = parseSort(req.query, { date:'date', type:'type', status:'status', property:'property' }, 'date');
      const field = Object.keys(sort)[0], direction = sort[field];
      filtered.sort((left, right) => {
        const leftValue = field === 'property' ? left.property?.name : field === 'date' ? new Date(left.date).getTime() : left[field];
        const rightValue = field === 'property' ? right.property?.name : field === 'date' ? new Date(right.date).getTime() : right[field];
        const compared = typeof leftValue === 'number' ? leftValue - Number(rightValue || 0) : String(leftValue || '').localeCompare(String(rightValue || ''));
        return direction * compared || String(left._id).localeCompare(String(right._id));
      });
      const paging = parsePagination(req.query);
      return res.json(paginatedResponse(filtered.slice(paging.skip, paging.skip + paging.limit), filtered.length, paging));
    } catch (error) {
      console.error('Error fetching portfolio upcoming records:', error);
      return res.status(error.status || 500).json({ message: error.status ? error.message : 'Unable to fetch portfolio upcoming records' });
    }
  }

  async function search(req, res) {
    try {
      const text = String(req.query.search || req.query.q || '').trim();
      if (text.length < 2) return res.json({ records: [] });
      const limit = Math.min(10, Math.max(1, Number.parseInt(req.query.limit, 10) || 5));
      const matcher = regex(text);
      const projectFilter = {
        type: /^multifamily$/i,
        $or: ['name', 'code', 'address.addressLine1', 'address.city', 'address.state']
          .map(field => ({ [field]: matcher }))
      };
      const [projects, units, tenants, apps, invites] = await Promise.all([
        lean(serverContext.Project.find(projectFilter).limit(limit)),
        lean(serverContext.Unit.find({ number: matcher }).populate({ path: 'projectId', select: 'name address' }).limit(limit)),
        lean(serverContext.Tenant.find({ $or: ['name', 'email', 'phone'].map(field => ({ [field]: matcher })) }).populate([
          { path: 'projectId', select: 'name address' }, { path: 'unitId', select: 'number' }
        ]).limit(limit)),
        lean(serverContext.Application.find({ $or: ['name', 'email', 'phone', 'propertyName', 'unit'].map(field => ({ [field]: matcher })) }).limit(limit)),
        lean(serverContext.ApplicationInvite.find({ $or: ['name', 'email', 'phone', 'propertyName', 'unitNumber'].map(field => ({ [field]: matcher })) }).limit(limit))
      ]);
      const records = [
        ...projects.map(project => ({ kind: 'property', id: idOf(project._id), propId: idOf(project._id), type: 'Property', title: project.name, subtitle: [project.address?.city, project.address?.state].filter(Boolean).join(', ') })),
        ...units.map(unit => ({ kind: 'unit', id: idOf(unit._id), propId: idOf(unit.projectId), type: 'Unit', title: `Unit ${unit.number || ''}`, subtitle: `Property: ${unit.projectId?.name || ''}` })),
        ...tenants.map(tenant => ({ kind: 'tenant', id: idOf(tenant._id), propId: idOf(tenant.projectId), type: 'Tenant', title: tenant.name, subtitle: [`Property: ${tenant.projectId?.name || ''}`, tenant.unitId?.number ? `Unit ${tenant.unitId.number}` : ''].filter(Boolean).join(' · ') })),
        ...apps.map(application => ({ kind: 'application', id: idOf(application._id), propId: '', type: 'Application', title: application.name, subtitle: [application.email, application.propertyName, application.unit].filter(Boolean).join(' · ') })),
        ...invites.map(invite => ({ kind: 'invite', id: idOf(invite._id), propId: '', type: 'Invite', title: invite.name, subtitle: [invite.email, invite.propertyName, invite.unitNumber].filter(Boolean).join(' · ') }))
      ];
      return res.json({ records: records.slice(0, 25) });
    } catch (error) {
      console.error('Error searching portfolio:', error);
      return res.status(500).json({ message: 'Unable to search portfolio' });
    }
  }

  function register() {
    serverContext.app.get('/api/portfolio/summary', summary);
    serverContext.app.get('/api/portfolio/properties', (req, res) => listProperties(req, res));
    serverContext.app.get('/api/portfolio/graphics', (req, res) => listProperties(req, res, true));
    serverContext.app.get('/api/portfolio/tenants', tenants);
    serverContext.app.get('/api/portfolio/units', units);
    serverContext.app.get('/api/portfolio/maintenance', maintenance);
    serverContext.app.get('/api/portfolio/applications', applications);
    serverContext.app.get('/api/portfolio/rent', rent);
    serverContext.app.get('/api/portfolio/upcoming', upcoming);
    serverContext.app.get('/api/portfolio/search', search);
  }

  return { register_portfolio_routes: register, parsePagination, parseSort };
};
