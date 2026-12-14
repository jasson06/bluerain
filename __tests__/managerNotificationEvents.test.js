jest.mock('../server/manager-notifications', () => ({ ...jest.requireActual('../server/manager-notifications'), notifyManagers: jest.fn() }));
jest.mock('../server/maintenance-invoices', () => jest.fn(async (_invoice, value) => value));
const { notifyManagers } = require('../server/manager-notifications');

function setup(factory, registration, additions = {}) {
  let handler;
  const context = {
    app: { post: (_path, ...handlers) => { handler = handlers.at(-1); } },
    ...additions
  };
  Object.assign(context, factory(context));
  context[registration]();
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() };
  return { context, handler, res };
}

beforeEach(() => notifyManagers.mockClear());

test('portfolio task creation emits an event only after the task is saved', async () => {
  function PortfolioTask(data) { Object.assign(this, data, { _id: 'portfolio-task-id' }); this.save = jest.fn(async () => {}); }
  const { context, handler, res } = setup(require('../server/flows/tasks'), 'post_api_portfolio_tasks', { PortfolioTask });
  await handler({ body: { title: 'Inspect building' } }, res);
  expect(notifyManagers).toHaveBeenCalledWith(context, 'taskAdded', { projectId: null, recordId: 'portfolio-task-id', taskType: 'portfolio-task', detail: 'Inspect building' });
  expect(res.status).toHaveBeenCalledWith(201);
  notifyManagers.mockClear();
  await handler({ body: { title: '' } }, res);
  expect(notifyManagers).not.toHaveBeenCalled();
});

test('project task creation also emits an event', async () => {
  function Task(data) { Object.assign(this, data, { _id: 'project-task-id' }); this.save = jest.fn(async () => {}); }
  const { context, handler, res } = setup(require('../server/flows/tasks'), 'post_api_tasks', { Task, logDailyUpdate: jest.fn() });
  await handler({ body: { projectId: 'property', title: 'Review work' } }, res);
  expect(notifyManagers).toHaveBeenCalledWith(context, 'taskAdded', { projectId: 'property', recordId: 'project-task-id', taskType: 'project-task', detail: 'Review work' });
});

test('tenant creation emits an event for the saved tenant', async () => {
  function Tenant(data) { Object.assign(this, data, { _id: 'tenant-id' }); this.save = jest.fn(async () => {}); }
  const { context, handler, res } = setup(require('../server/flows/tenants'), 'post_api_properties_propertyId_tenants', { Tenant });
  await handler({ params: { propertyId: 'property' }, body: { name: 'Resident' } }, res);
  expect(notifyManagers).toHaveBeenCalledWith(context, 'tenantAdded', { projectId: 'property', recordId: 'tenant-id', detail: 'Resident' });
});

test('schedule creation emits a separate event from its recurring work', async () => {
  function MaintenanceSchedule(data) { Object.assign(this, data, { _id: 'schedule-id' }); this.save = jest.fn(async () => {}); }
  const { context, handler, res } = setup(require('../server/flows/maintenance-schedules'), 'post_api_properties_propertyId_maintenance_schedules', { MaintenanceSchedule });
  await handler({ params: { propertyId: 'property' }, body: { title: 'Inspection', frequency: 'monthly', startDate: '2026-01-01' } }, res);
  expect(notifyManagers).toHaveBeenCalledWith(context, 'maintenanceSchedule', { projectId: 'property', recordId: 'schedule-id', detail: 'Inspection' });
});

test('tenant portal maintenance request emits an event only on creation', async () => {
  const MaintenanceRequest = { create: jest.fn(async data => ({ ...data, _id: 'request-id' })) };
  const Tenant = { findById: () => ({ lean: async () => ({ projectId: 'property', name: 'Resident' }) }) };
  const { context, handler, res } = setup(require('../server/flows/tenant-portal'), 'post_api_tenant_portal_maintenance', {
    Tenant, MaintenanceRequest, authTenantPortal: () => {}, maintenancePhotoUpload: { array: () => () => {} },
    syncMaintenanceRequestToEstimate: jest.fn()
  });
  await handler({ tenantPortalTenantId: 'tenant', body: { title: 'Leak', description: 'Kitchen' } }, res);
  expect(notifyManagers).toHaveBeenCalledWith(context, 'maintenanceRequest', { projectId: 'property', recordId: 'request-id', detail: 'Leak' });
  notifyManagers.mockClear();
  await handler({ tenantPortalTenantId: 'tenant', body: { title: '' } }, res);
  expect(notifyManagers).not.toHaveBeenCalled();
});

test('manager-created maintenance requests also emit an event', async () => {
  function MaintenanceRequest(data) { Object.assign(this, data, { _id: 'request-id' }); this.save = jest.fn(async () => {}); }
  const { context, handler, res } = setup(require('../server/flows/maintenance'), 'post_api_properties_propertyId_maintenance', {
    MaintenanceRequest, MAINTENANCE_WORKFLOW_STAGES: ['new', 'scheduled', 'waiting', 'in-progress', 'completed', 'closed'],
    maintenancePhotoUpload: { array: () => () => {} }, syncMaintenanceRequestToEstimate: jest.fn()
  });
  await handler({ params: { propertyId: 'property' }, body: { title: 'Leak', scheduledFor: '', cost: '' } }, res);
  expect(notifyManagers).toHaveBeenCalledWith(context, 'maintenanceRequest', { projectId: 'property', recordId: 'request-id', detail: 'Leak' });
});

test('completion through a linked estimate notifies once per completion transition', async () => {
  const maintenance = { _id: 'request-id', projectId: 'property', title: 'Repair', status: 'pending', save: jest.fn() };
  const context = {
    MaintenanceRequest: { findById: async () => maintenance },
    getMaintenanceStatusFromEstimateItemStatus: status => status,
    normalizeMaintenanceWorkflowStage: () => 'completed',
    syncVendorAssignedEstimateItem: jest.fn()
  };
  const flow = require('../server/flows/maintenance-estimates')(context);
  const estimate = { _id: 'estimate' }, item = { _id: 'item', maintenanceRequestId: 'request', status: 'completed' };
  await flow.syncMaintenanceRequestFromEstimateItem(estimate, item);
  await flow.syncMaintenanceRequestFromEstimateItem(estimate, item);
  expect(notifyManagers).toHaveBeenCalledTimes(1);
  expect(notifyManagers).toHaveBeenCalledWith(context, 'maintenanceCompleted', { projectId: 'property', recordId: 'request-id', detail: 'Repair' });
});
