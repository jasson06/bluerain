'use strict';

const createFlow = require('./flows/portfolio');
const pagination = require('./pagination');

class Query {
  constructor(values) { this.values = values; this.limitValue = Infinity; this.skipValue = 0; }
  sort(sort) { this.sortValue = sort; return this; }
  skip(skip) { this.skipValue = skip; return this; }
  limit(limit) { this.limitValue = Number(limit) || Infinity; return this; }
  populate(populate) { this.populateValue = populate; return this; }
  lean() { return Promise.resolve(this.values.slice(this.skipValue, this.skipValue + this.limitValue)); }
}

function model(values) {
  return {
    find: jest.fn(() => new Query(values)),
    countDocuments: jest.fn(async () => values.length),
    aggregate: jest.fn(async () => [])
  };
}

function response() {
  return {
    code: 200,
    status(code) { this.code = code; return this; },
    json(payload) { this.payload = payload; return this; }
  };
}

function contextWithData() {
  const property = { _id:'property-1', name:'North House', type:'Multifamily', status:'Active', propertyProfile:{ managementFeeRate:0, vacancyLossRate:0 } };
  const units = [
    { _id:'unit-1', projectId:'property-1', number:'1', status:'occupied', rent:1000 },
    { _id:'unit-2', projectId:'property-1', number:'2', status:'vacant', rent:900 }
  ];
  const tenants = [{
    _id:'tenant-1', projectId:'property-1', unitId:'unit-1', name:'Ada Tenant', email:'ada@example.com',
    phone:'555-0100', leaseStatus:'active', leaseStart:new Date('2026-01-01'), leaseEnd:new Date('2027-01-01'),
    baseRent:1000
  }];
  const payment = { _id:'payment-1', projectId:'property-1', tenantId:'tenant-1', unitId:'unit-1',
    applyTo:'rent', amount:1000, date:new Date('2026-05-02'), postingStatus:'posted', periodMonth:'2026-05' };
  return {
    app: { get: jest.fn() },
    mongoose: { Types: { ObjectId: { isValid: value => /^[a-f0-9-]{8,24}$/i.test(String(value)) } } },
    Project: model([property]), Unit: model(units), Tenant: model(tenants), Payment: model([payment]),
    MaintenanceRequest: model([]), MaintenanceSchedule: model([]), PortfolioTask: model([]),
    PropertyExpense: model([]), QuickBooksConnection: model([]),
    computeTenantPostedMonthlyRent: tenant => Number(tenant.baseRent) || 0,
    computeExpectedRentForMonth: tenant => Number(tenant.baseRent) || 0
  };
}

test('portfolio flow registers every backward-compatible route without eager model access', () => {
  const routes = [];
  const context = new Proxy({ app: { get: (path, handler) => routes.push([path, handler]) } }, {
    get(target, key) { if (key in target) return target[key]; throw new Error(`eager access: ${String(key)}`); }
  });
  const flow = createFlow(context);
  flow.register_portfolio_routes();
  expect(routes.map(route => route[0])).toEqual([
    '/api/portfolio/summary', '/api/portfolio/properties', '/api/portfolio/graphics', '/api/portfolio/tenants',
    '/api/portfolio/units', '/api/portfolio/maintenance', '/api/portfolio/applications', '/api/portfolio/rent',
    '/api/portfolio/upcoming', '/api/portfolio/search'
  ]);
});

test('shared pagination caps limits and adds a stable id tie-breaker', () => {
  expect(pagination.parsePagination({ page:'-2', limit:'500' })).toEqual({ page:1, limit:50, skip:0 });
  expect(pagination.parseSort({ sort:'name', order:'desc' }, { name:'name' }, 'name')).toEqual({ name:-1, _id:1 });
  expect(pagination.parseSort({ sort:'-name' }, { name:'name' }, 'name')).toEqual({ name:-1, _id:1 });
});

test('property records include table metrics and attention score with pagination metadata', async () => {
  const context = contextWithData();
  createFlow(context).register_portfolio_routes();
  const handler = context.app.get.mock.calls.find(([path]) => path === '/api/portfolio/properties')[1];
  const res = response();
  await handler({ query:{ from:'2026-05-01', to:'2026-06-01', page:'1', limit:'5' } }, res);
  expect(res.code).toBe(200);
  expect(res.payload.pagination).toMatchObject({ page:1, limit:5, total:1, totalPages:1 });
  expect(res.payload.records[0]).toMatchObject({
    _id:'property-1', units:2, occupied:1, vacant:1, rentRoll:1000,
    expectedRent:1000, rentCollected:1000, rentOutstanding:0, attentionScore:10
  });
});

test('graphics loads all properties and computes their metrics in one request', async () => {
  const context = contextWithData();
  context.Project = model(Array.from({length: 75}, (_, i) => ({
    _id: `property-${i}`, name: `Property ${i}`, type: 'Multifamily', status: 'Active'
  })));
  createFlow(context).register_portfolio_routes();
  const handler = context.app.get.mock.calls.find(([path]) => path === '/api/portfolio/graphics')[1];
  const res = response();
  await handler({query:{from:'2026-05-01', to:'2026-06-01', limit:'5'}}, res);
  expect(res.code).toBe(200);
  expect(res.payload.records).toHaveLength(75);
  expect(res.payload.records.find(record => record.propertyId === 'property-1')).toMatchObject({
    units: 2, expectedRent: 1000, rentCollected: 1000
  });
  expect(context.Project.countDocuments).not.toHaveBeenCalled();
  expect(context.Unit.find).toHaveBeenCalledTimes(1);
  expect(context.Payment.find).toHaveBeenCalledTimes(1);
});

test('portfolio summary preserves overview-style financial totals', async () => {
  const context = contextWithData();
  createFlow(context).register_portfolio_routes();
  const handler = context.app.get.mock.calls.find(([path]) => path === '/api/portfolio/summary')[1];
  const res = response();
  await handler({ query:{ from:'2026-05-01', to:'2026-06-01' } }, res);
  expect(res.code).toBe(200);
  expect(res.payload).toMatchObject({
    properties:1, totalUnits:2, occupied:1, expectedRent:1000,
    rentCollected:1000, operatingExpenses:0, estimatedNOI:1000
  });
  expect(res.payload.summary.rentCollected).toBe(1000);
  expect(res.payload.financials.estimatedNOI).toBe(1000);
});

test('tenant detail paginates populated references and never returns more than max limit', async () => {
  const context = contextWithData();
  context.Tenant = model(Array.from({ length:80 }, (_, index) => ({
    _id:`tenant-${index}`, name:`Tenant ${index}`, projectId:'property-1', unitId:'unit-1', leaseStatus:'active'
  })));
  createFlow(context).register_portfolio_routes();
  const handler = context.app.get.mock.calls.find(([path]) => path === '/api/portfolio/tenants')[1];
  const res = response();
  await handler({ query:{ page:'2', limit:'100', sort:'-name' } }, res);
  expect(res.payload.pagination).toMatchObject({ page:2, limit:50, total:80, totalPages:2, hasPrevPage:true });
  expect(res.payload.records).toHaveLength(30);
  const query = context.Tenant.find.mock.results[0].value;
  expect(query.populateValue).toEqual(expect.arrayContaining([
    expect.objectContaining({ path:'projectId' }), expect.objectContaining({ path:'unitId' })
  ]));
});

test('maintenance current filter includes pending requests but not unrelated recurring statuses', async () => {
  const context = contextWithData();
  createFlow(context).register_portfolio_routes();
  const handler = context.app.get.mock.calls.find(([path]) => path === '/api/portfolio/maintenance')[1];
  const res = response();
  await handler({ query: { kind: 'request', status: 'in-progress', limit: '15' } }, res);
  expect(context.MaintenanceRequest.find).toHaveBeenCalledWith({
    status: { $in: ['in-progress', 'pending'] }
  });
});

test('recurring maintenance keeps its own pending status filter', async () => {
  const context = contextWithData();
  createFlow(context).register_portfolio_routes();
  const handler = context.app.get.mock.calls.find(([path]) => path === '/api/portfolio/maintenance')[1];
  const res = response();
  await handler({ query: { kind: 'recurring', status: 'pending', limit: '15' } }, res);
  expect(context.MaintenanceSchedule.find).toHaveBeenCalledWith({
    status: { $in: ['pending'] }
  });
});

test('paginated portfolio maintenance requests include their matching invoices', async () => {
  const context = contextWithData();
  context.MaintenanceRequest = model([
    { _id: 'request-1', linkedEstimateId: 'estimate-1', linkedEstimateItemId: 'item-1' },
    { _id: 'request-2' }
  ]);
  const invoices = [{
    _id: 'invoice-1', invoiceNumber: 'INV-123', status: 'Paid',
    lineItems: [{ estimateId: 'estimate-1', itemId: 'item-1', total: 50 }]
  }];
  context.Invoice = { find: jest.fn(() => ({ select: () => ({ sort: () => ({ lean: async () => invoices }) }) })) };
  createFlow(context).register_portfolio_routes();
  const handler = context.app.get.mock.calls.find(([path]) => path === '/api/portfolio/maintenance')[1];
  const res = response();
  await handler({ query: { kind: 'request', limit: '15' } }, res);
  expect(res.code).toBe(200);
  expect(res.payload.records).toMatchObject([
    { _id: 'request-1', portfolioKind: 'request', invoices: [{ _id: 'invoice-1', invoiceNumber: 'INV-123', status: 'Paid', amount: 50 }] },
    { _id: 'request-2', portfolioKind: 'request', invoices: [] }
  ]);
  expect(res.payload.pagination.total).toBe(2);
});

test('paginated portfolio recurring maintenance includes invoices for each completion', async () => {
  const context = contextWithData();
  context.MaintenanceSchedule = model([{
    _id: 'schedule-1', history: [
      { _id: 'visit-1', estimateId: 'estimate-1', estimateItemId: 'item-1', qcStatus: 'approved' },
      { _id: 'visit-2', estimateId: 'estimate-2', estimateItemId: 'item-2' }
    ]
  }]);
  const invoices = [{
    _id: 'invoice-1', invoiceNumber: 'INV-5056-20261026', status: 'Paid',
    lineItems: [{ estimateId: 'estimate-1', itemId: 'item-1', total: 50 }]
  }];
  context.Invoice = { find: jest.fn(() => ({ select: () => ({ sort: () => ({ lean: async () => invoices }) }) })) };
  createFlow(context).register_portfolio_routes();
  const handler = context.app.get.mock.calls.find(([path]) => path === '/api/portfolio/maintenance')[1];
  const res = response();
  await handler({ query: { kind: 'recurring', limit: '15' } }, res);
  expect(res.code).toBe(200);
  expect(res.payload.records[0]).toMatchObject({
    portfolioKind: 'recurring', history: [
      { _id: 'visit-1', invoices: [{ _id: 'invoice-1', invoiceNumber: 'INV-5056-20261026', status: 'Paid', amount: 50 }] },
      { _id: 'visit-2', invoices: [] }
    ]
  });
});

test('rent records use ledger semantics and return a paginated balance', async () => {
  const context = contextWithData();
  createFlow(context).register_portfolio_routes();
  const handler = context.app.get.mock.calls.find(([path]) => path === '/api/portfolio/rent')[1];
  const res = response();
  await handler({ query:{ month:'2026-05', limit:'10' } }, res);
  expect(res.payload.records[0]).toMatchObject({
    _id:'tenant-1', month:'2026-05', expectedRent:1000, paid:1000,
    outstanding:0, rentStatus:'paid'
  });
  expect(res.payload.pagination).toMatchObject({ page:1, limit:10, total:1 });
});

test('portfolio rent outstanding filter includes unpaid and partially paid records only', async () => {
  const context = contextWithData();
  const tenants = context.Tenant.find().values;
  tenants.push(
    { ...tenants[0], _id:'tenant-2', unitId:'unit-2', name:'Bea Tenant' },
    { ...tenants[0], _id:'tenant-3', unitId:'unit-3', name:'Cal Tenant' }
  );
  const paidPayment = context.Payment.find().values[0];
  context.Payment = model([
    paidPayment,
    { ...paidPayment, _id:'payment-2', tenantId:'tenant-2', amount:400 }
  ]);
  createFlow(context).register_portfolio_routes();
  const handler = context.app.get.mock.calls.find(([path]) => path === '/api/portfolio/rent')[1];
  const res = response();
  await handler({ query:{ month:'2026-05', filter:'outstanding', limit:'10' } }, res);
  expect(res.payload.records.map(record => [record._id, record.status])).toEqual([
    ['tenant-2', 'partial'],
    ['tenant-3', 'unpaid']
  ]);
  expect(res.payload.pagination.total).toBe(2);
});

test('portfolio rent can query a single tenant and its applied-period payments', async () => {
  const context = contextWithData();
  createFlow(context).register_portfolio_routes();
  const handler = context.app.get.mock.calls.find(([path]) => path === '/api/portfolio/rent')[1];
  const res = response();
  await handler({query:{tenantId:'tenant-1',month:'2026-05'}},res);
  expect(res.code).toBe(200);
  expect(context.Tenant.find).toHaveBeenCalledWith(expect.objectContaining({_id:'tenant-1',leaseStatus:'active'}));
  expect(context.Payment.find).toHaveBeenCalledWith(expect.objectContaining({tenantId:{$in:['tenant-1']}}));
  expect(res.payload.records[0]).toMatchObject({_id:'tenant-1',expectedRent:1000,paidThisMonth:1000,remainingRent:0});
});

test('Coming Rent includes posted tenant payments through the reporting day for their applied month', async () => {
  jest.useFakeTimers().setSystemTime(new Date('2026-07-15T12:00:00Z'));
  try {
    const context = contextWithData();
    const payments = [
      {tenantId:'tenant-1',applyTo:'rent',date:new Date('2026-07-16T04:59:59.999Z'),periodMonth:'2026-06',amount:400},
      {tenantId:'tenant-1',applyTo:'rent',date:new Date('2026-07-16T05:00:00Z'),periodMonth:'2026-06',amount:600}
    ];
    context.Payment.find = jest.fn(filter => new Query(payments.filter(payment => payment.date <= filter.date.$lte)));
    createFlow(context).register_portfolio_routes();
    const handler = context.app.get.mock.calls.find(([path]) => path === '/api/portfolio/rent')[1];
    const res = response();
    await handler({query:{tenantId:'tenant-1',month:'2026-06',timeZone:'America/Chicago'}},res);
    expect(res.code).toBe(200);
    expect(res.payload.records[0]).toMatchObject({expectedRent:1000,paidThisMonth:400,remainingRent:600});
  } finally { jest.useRealTimers(); }
});

test('coming rent excludes pending and out-of-lease tenants', async () => {
  const context = contextWithData();
  context.Tenant = model([{
    ...contextWithData().Tenant.find().values[0],
    leaseStatus: 'pending'
  }]);
  createFlow(context).register_portfolio_routes();
  const handler = context.app.get.mock.calls.find(([path]) => path === '/api/portfolio/rent')[1];
  const res = response();
  await handler({ query: { month: '2026-05', limit: '10' } }, res);
  expect(context.Tenant.find).toHaveBeenCalledWith({ leaseStatus: 'active' });
  expect(res.payload.pagination.total).toBe(1);
});

test('portfolio rent roll counts tenant rent without adding vacant unit rent', async () => {
  const context = contextWithData();
  context.Tenant.find = jest.fn(() => new Query([{
    ...contextWithData().Tenant.find().values[0],
    baseRent: 1000
  }]));
  context.Unit.find = jest.fn(() => new Query([
    { _id: 'unit-1', projectId: 'property-1', number: '1', status: 'occupied', rent: 1000 },
    { _id: 'unit-2', projectId: 'property-1', number: '2', status: 'vacant', rent: 900 }
  ]));
  createFlow(context).register_portfolio_routes();
  const handler = context.app.get.mock.calls.find(([path]) => path === '/api/portfolio/properties')[1];
  const res = response();
  await handler({ query: { from: '2026-05-01', to: '2026-06-01', limit: '5' } }, res);
  expect(res.payload.records[0].rentRoll).toBe(1000);
});

test('portfolio collection uses the requested timezone calendar month', async () => {
  const context = contextWithData();
  createFlow(context).register_portfolio_routes();
  const handler = context.app.get.mock.calls.find(([path]) => path === '/api/portfolio/properties')[1];
  const res = response();
  await handler({
    query: {
      from: '2026-10-01T05:00:00Z',
      to: '2026-11-01T05:00:00Z',
      timeZone: 'America/Chicago',
      limit: '5'
    }
  }, res);
  expect(res.payload.records[0]).toMatchObject({
    expectedRent: 1000,
    rentCollected: 0
  });
});

test('single-month collected and outstanding never include a second month', async () => {
  const context = contextWithData();
  const tenant = contextWithData().Tenant.find().values[0];
  tenant._id = 'tenant-1';
  context.Payment.find = jest.fn(() => new Query([{
    _id:'payment-1', projectId:'property-1', tenantId:'tenant-1', unitId:'unit-1',
    applyTo:'rent', amount:4250, date:new Date('2026-05-02'), postingStatus:'posted', periodMonth:'2026-05'
  }]));
  createFlow(context).register_portfolio_routes();
  const handler = context.app.get.mock.calls.find(([path]) => path === '/api/portfolio/properties')[1];
  const res = response();
  await handler({ query: { from:'2026-05-01', to:'2026-06-01', timeZone:'UTC', limit:'5' } }, res);
  expect(res.payload.records[0]).toMatchObject({
    expectedRent: 1000,
    rentCollected: 1000,
    rentOutstanding: 0
  });
});

test('upcoming records combine populated lease and maintenance events', async () => {
  const context = contextWithData();
  const tomorrow = new Date(Date.now() + 86400000);
  context.Tenant = model([{ ...contextWithData().Tenant.find().values[0], leaseEnd:tomorrow }]);
  context.MaintenanceSchedule = model([{ _id:'schedule-1', projectId:'property-1', unitId:'unit-1', title:'Inspection',
    nextScheduledDate:tomorrow, status:'pending' }]);
  createFlow(context).register_portfolio_routes();
  const handler = context.app.get.mock.calls.find(([path]) => path === '/api/portfolio/upcoming')[1];
  const res = response();
  await handler({ query:{ days:'30', limit:'10' } }, res);
  expect(res.payload.records.map(record => record.type)).toEqual(['lease-expiring','maintenance']);
  expect(res.payload.pagination.total).toBe(2);
});
