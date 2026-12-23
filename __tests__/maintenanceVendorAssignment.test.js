jest.mock('../server/manager-notifications', () => ({ ...jest.requireActual('../server/manager-notifications'), notifyManagers: jest.fn() }));
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const mongoose = require('mongoose');
const createEstimates = require('../server/flows/maintenance-estimates');
const createSchedules = require('../server/flows/maintenance-schedules');

const source = fs.readFileSync(path.join(__dirname, '../server.js'), 'utf8');
function loadSchema(name, end) {
  const definition = source.slice(source.indexOf(`const ${name} =`), source.indexOf(end));
  return vm.runInNewContext(`${definition}\n${name}`, { mongoose });
}
const Vendor = mongoose.model('MaintenanceAssignmentTestVendor', loadSchema('vendorSchema', '// Project schema'));
const Estimate = mongoose.model('MaintenanceAssignmentTestEstimate', loadSchema('estimateSchema', '// Additional domain schemas'));
const Project = mongoose.model('Project', new mongoose.Schema({ name: String }));

function setup() {
  const project = new Project({ name: 'Test property' });
  const vendor = new Vendor({ name: 'Landscaper' });
  vendor.save = jest.fn(async () => { await vendor.validate(); return vendor; });
  const estimate = new Estimate({
    projectId: project._id, invoiceNumber: 'MS-test',
    title: 'Maintenance: Landscaping Maintenance', lineItems: [], total: 0
  });
  estimate.save = jest.fn(async () => { await estimate.validate(); return estimate; });
  const schedule = {
    _id: new mongoose.Types.ObjectId(), projectId: project, assignedVendor: vendor,
    title: 'Landscaping Maintenance', frequency: 'monthly', status: 'pending', cost: 50,
    startDate: new Date(), nextScheduledDate: new Date(), history: []
  };
  schedule.save = jest.fn(async () => schedule);
  const context = {
    Vendor: {
      findById: jest.fn(async () => vendor),
      updateMany: jest.fn(async () => ({ modifiedCount: 0 }))
    },
    Estimate: {
      findById: jest.fn(async () => estimate),
      findOne: jest.fn(async () => estimate)
    },
    MaintenanceSchedule: {
      find: jest.fn()
        .mockReturnValueOnce({ populate: async () => [schedule] })
        .mockReturnValueOnce({ populate: async () => [] })
    },
    getRecurringMaintenanceUnitLabel: async () => ''
  };
  Object.assign(context, createSchedules(context), createEstimates(context));
  context.sendTodayMaintenanceReminder = jest.fn();
  return { context, project, vendor, estimate, schedule };
}

test.each(['string', 'ObjectId', 'plain object', 'document'])(
  'vendor project assignments accept %s references without duplicates',
  async representation => {
    const { context, project, vendor } = setup();
    const reference = doc => {
      if (representation === 'string') return String(doc._id);
      if (representation === 'ObjectId') return doc._id;
      if (representation === 'plain object') return doc.toObject();
      return doc;
    };
    await context.ensureVendorProjectAssignment(reference(vendor), reference(project));
    await context.ensureVendorProjectAssignment(reference(vendor), reference(project));
    expect(vendor.assignedProjects).toHaveLength(1);
    expect(String(vendor.assignedProjects[0].projectId)).toBe(String(project._id));
    expect(vendor.assignedProjects[0].status).toBe('new');
    expect(vendor.save).toHaveBeenCalledTimes(1);
    expect(String(context.Vendor.findById.mock.calls[0][0])).toBe(String(vendor._id));
    await expect(vendor.validate()).resolves.toBeUndefined();
  }
);

test('an existing populated project assignment is not duplicated or reset', async () => {
  const { context, project, vendor } = setup();
  vendor.assignedProjects.push({ projectId: project._id, status: 'in-progress' });
  vendor.assignedProjects[0].projectId = project;
  expect(vendor.assignedProjects[0].projectId).toBe(project);
  await context.ensureVendorProjectAssignment(vendor, project);
  expect(vendor.assignedProjects).toHaveLength(1);
  expect(vendor.assignedProjects[0].status).toBe('in-progress');
  expect(vendor.save).not.toHaveBeenCalled();
});

test('automatic activation with populated references syncs one estimate item and vendor assignment', async () => {
  const { context, project, vendor, estimate, schedule } = setup();
  const log = jest.spyOn(console, 'log').mockImplementation(() => {});
  const error = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const activated = await context.updateNextScheduledDates();
    expect(error).not.toHaveBeenCalled();
    expect(activated).toBe(true);
    const result = await context.syncMaintenanceScheduleToEstimate(schedule, { createIfMissing: true });
    expect(result.itemCreated).toBe(false);
    expect(error).not.toHaveBeenCalled();
    expect(schedule.status).toBe('in-progress');
    expect(context.sendTodayMaintenanceReminder).toHaveBeenCalledTimes(1);
    expect(estimate.lineItems[0].items).toHaveLength(1);
    const item = estimate.lineItems[0].items[0];
    expect(String(item.assignedTo)).toBe(String(vendor._id));
    expect(String(schedule.linkedEstimateItemId)).toBe(String(item._id));
    expect(vendor.assignedProjects).toHaveLength(1);
    expect(vendor.assignedItems).toHaveLength(1);
    expect(String(vendor.assignedItems[0].projectId)).toBe(String(project._id));
    expect(vendor.assignedItems[0].itemId).toBe(String(item._id));
    expect(vendor.assignedItems[0].status).toBe('in-progress');
    expect(vendor.assignedItems[0].total).toBe(50);
    expect(context.Vendor.updateMany).toHaveBeenCalledWith(
      { _id: { $ne: String(vendor._id) }, 'assignedItems.itemId': String(item._id) },
      { $pull: { assignedItems: { itemId: String(item._id) } } }
    );
    await expect(vendor.validate()).resolves.toBeUndefined();
  } finally {
    log.mockRestore();
    error.mockRestore();
  }
});

test('vendor persistence errors are propagated by project assignment', async () => {
  const { context, project, vendor } = setup();
  const error = new Error('Vendor persistence failed');
  vendor.save.mockRejectedValue(error);
  await expect(context.ensureVendorProjectAssignment(vendor._id, project._id)).rejects.toBe(error);
});

test('maintenance separates actionable orders from dated, read-only visits, including schedules without work orders', async () => {
  const { project, vendor } = setup();
  const items = [
    { id: 'current', maintenanceScheduleId: 'schedule' },
    { id: 'rework', maintenanceScheduleId: 'schedule', status: 'rework' },
    { id: 'closed', maintenanceScheduleId: 'schedule', status: 'completed' },
    { id: 'request', maintenanceRequestId: 'request-id' },
    { id: 'ordinary' }
  ];
  const estimateId = new mongoose.Types.ObjectId();
  const estimates = [{ _id: estimateId.toString(), lineItems: [{ items: items.map(({ id, ...fields }) => ({ _id: id, ...fields })) }] }];
  for (const { id, status } of items) {
    vendor.assignedItems.push({ itemId: id, projectId: project._id, estimateId, name: id, status: status || 'new' });
  }
  const app = { get: jest.fn() };
  require('../server/flows/vendors')({
    app, Vendor: { findById: async () => vendor }, Estimate: { find: async () => estimates },
    MaintenanceRequest: { find: () => ({ select: () => ({ lean: async () => [] }) }) },
    MaintenanceSchedule: { find: () => ({ select: () => ({ lean: async () => [{
      _id: 'schedule', linkedEstimateItemId: null, nextScheduledDate: '2026-12-25T00:00:00Z',
      history: [{ estimateItemId: 'rework', scheduledFor: '2026-12-20', cost: 0 }]
    }] }) }) }
  }).get_api_vendors_vendorId_assigned_items_projectId();
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  await app.get.mock.calls[0][1]({ params: { vendorId: String(vendor._id), projectId: String(project._id) }, query: {} }, res);
  expect(res.status).toHaveBeenCalledWith(200);
  const assigned = JSON.parse(JSON.stringify(res.json.mock.calls[0][0]));
  const page = fs.readFileSync(path.join(__dirname, '../dist/Subcontractor Page.html'), 'utf8');
  const schedules = [
    { _id: 'later', nextScheduledDate: '2027-01-10', title: 'Later' },
    { _id: 'schedule', frequency: 'custom', intervalDays: 15, nextScheduledDate: '2026-12-26T18:00:00Z',
      cost: 60, title: 'Inspection' },
    { _id: 'same-day', nextScheduledDate: '2026-12-26', title: 'Other inspection' }
  ];
  const elements = {};
  const element = id => elements[id] ||= { classList: { remove: jest.fn() }, setAttribute: jest.fn() };
  const clock = class extends Date {
    constructor(...args) { super(...(args.length ? args : ['2026-12-23T04:00:00Z'])); }
  };
  const context = vm.createContext({
    Date: clock, document: { getElementById: element, addEventListener: jest.fn(), querySelector: () => null, querySelectorAll: () => [] },
    DescriptionEditor: {}, fetch: async url => ({ ok: true, json: async () => url.endsWith('/maintenance-schedules') ? { schedules }
      : url.startsWith('/api/vendors/') ? assigned : { estimates } })
  });
  vm.runInContext(page.match(/<script>([\s\S]*?)<\/script>/)[1], context);
  await context.fetchMaintenanceAssignments(String(vendor._id), [{ projectId: project }]);
  const due = element('maintenance-container').innerHTML;
  const upcoming = element('upcoming-container').innerHTML;
  expect(due).toContain('id="maintenance-card-request"');
  expect(due).toContain('Overdue by 2 days');
  expect(due).toMatch(/\$0 <small>per visit<\/small><\/span>\s*<span class="maintenance-status-badge status-rework/);
  expect(due).not.toMatch(/maintenance-card-(ordinary|closed|current)/);
  expect(due).toContain('toggleMaintenanceItemStatus');
  expect(upcoming).toContain('Sat, Dec 26 · in 4 days');
  expect(upcoming).toContain('Every 15 days · Next after this: Sun, Jan 10');
  expect(upcoming).toMatch(/\$60 <small>per visit<\/small><\/span>\s*<span class="maintenance-status-badge status-scheduled/);
  expect(upcoming.match(/class="maintenance-date-group"/g)).toHaveLength(2);
  expect(upcoming.indexOf('Sat, Dec 26')).toBeLessThan(upcoming.indexOf('scheduled-later'));
  expect(upcoming).not.toMatch(/<button|type="file"/);
  expect(element('due-count').textContent).toBe(2);
  expect(element('upcoming-count').textContent).toBe(3);
  context.selectMaintenanceView(true);
  expect(element('maintenance-container').hidden).toBe(true);
  expect(element('upcoming-container').hidden).toBe(false);
  expect(element('upcoming-view').setAttribute).toHaveBeenCalledWith('aria-pressed', 'true');
  expect(context.chicagoDay('2027-03-15T05:01:00Z') - context.chicagoDay('2027-03-14T06:01:00Z')).toBe(1);
  expect(context.visitDetails({ scheduledFor: '2026-12-22' }, context.chicagoDay(new clock()))).toContain('Due today');

  const bundle = await context.fetchProjectAssignmentBundle(String(vendor._id), String(project._id));
  const groups = [{ projectId: project }];
  const current = assigned.items.find(item => item.itemId === 'current');
  current.status = 'in-progress';
  schedules[1].nextScheduledDate = '2026-12-22';
  await context.fetchMaintenanceAssignments(String(vendor._id), groups);
  expect(element('maintenance-container').innerHTML).toContain('maintenance-card-current');
  expect(element('upcoming-count').textContent).toBe(2);
  const fetchData = context.fetch;
  context.fetch = async (url, options) => {
    if (options?.method === 'PUT') {
      expect(JSON.parse(options.body)).toEqual({ itemId: 'current', status: 'completed' });
      schedules[1].nextScheduledDate = '2027-01-06';
      return { ok: true };
    }
    return fetchData(url, options);
  };
  context.localStorage = { getItem: () => String(vendor._id) };
  context.showToast = jest.fn();
  context.setMaintenanceItemBusy = jest.fn();
  context.fetchAssignedProjects = id => context.fetchMaintenanceAssignments(id, groups);
  await context.toggleMaintenanceItemStatus('current', 'in-progress');
  expect(element('maintenance-container').innerHTML).not.toContain('maintenance-card-current');
  expect(element('upcoming-container').innerHTML).toContain('Wed, Jan 6 · in 15 days');
  expect(element('due-count').textContent).toBe(2);
  expect(element('upcoming-count').textContent).toBe(3);

  const forceBundle = () => context.fetchProjectAssignmentBundle(String(vendor._id), String(project._id), { force: true });
  expect(bundle.hasAssignedEstimate).toBe(true);
  assigned.items = bundle.assignedItems.filter(item => item.maintenanceScheduleId);
  expect((await forceBundle()).hasAssignedEstimate).toBe(false);

  await context.fetchMaintenanceAssignments(String(vendor._id), []);
  expect(element('due-count').textContent).toBe(0);
  expect(element('upcoming-count').textContent).toBe(3);
});

test.each([
  ['iPhone', 'https://maps.apple.com/?q='],
  ['Macintosh', 'https://maps.apple.com/?q='],
  ['Android', 'https://www.google.com/maps/search/?api=1&amp;query=']
])('project address links open a map search on %s', (userAgent, base) => {
  const page = fs.readFileSync(path.join(__dirname, '../dist/Subcontractor Page.html'), 'utf8');
  const context = vm.createContext({
    document: { addEventListener: jest.fn(), querySelectorAll: () => [] },
    navigator: { userAgent }
  });
  vm.runInContext(page.match(/<script>([\s\S]*?)<\/script>/)[1], context);
  const address = context.formatProjectAddress({ addressLine1: '10 A & B St', addressLine2: 'Unit #2', city: 'Austin', state: 'TX', zip: '78701' });
  const link = context.renderProjectAddressLink(address);
  expect(link).toContain(`href="${base}${encodeURIComponent('10 A & B St, Unit #2, Austin, TX, 78701')}"`);
  expect(link).toContain('>10 A &amp; B St, Unit #2, Austin, TX, 78701</a>');
  expect(context.renderProjectAddressLink(context.formatProjectAddress({ addressLine1: ' ' }))).toBe('N/A');
});
