const fs = require('fs');
const path = require('path');
const vm = require('vm');
const source = fs.readFileSync(path.join(__dirname, '../dist/property-management/js/notification-links.js'), 'utf8');
const id = '111111111111111111111111', property = '222222222222222222222222';

function setup(type = 'tenant') {
  const search = `?notification=${type}&record=${id}&property=${property}&section=tenants`;
  const element = { classList: { add: jest.fn(), remove: jest.fn() }, hasAttribute: () => false, setAttribute: jest.fn(), scrollIntoView: jest.fn(), focus: jest.fn() };
  const nodes = {
    paymentPeriodFilter: { value: '2026-01' }, paymentSearchBar: { value: 'old filter' },
    activeTenantsTab: { click: jest.fn() }, inactiveTenantsTab: { click: jest.fn() },
    recurringMaintenanceTab: { click: jest.fn() }, maintenanceRequestsTab: { click: jest.fn() }
  };
  const filters = { requests: { query: 'old', status: 'in-progress', unit: '1' }, schedules: { query: 'old', status: 'pending', unit: '1' } };
  const document = { getElementById: name => nodes[name], querySelector: jest.fn(() => element) };
  const location = { origin: 'https://bluerainrealestate.com', pathname: '/property-management.html', search, href: 'https://bluerainrealestate.com/property-management.html' + search };
  const state = { currentProperty: { _id: property }, tenants: [], payments: [], maintenanceRequests: [], maintenanceSchedules: [], portfolioTasks: [] };
  const window = { location, matchMedia: () => ({ matches: true }), openEvictionCase: jest.fn(async () => {}) };
  const context = vm.createContext({
    window, document, state, URL, URLSearchParams, Object, setTimeout: jest.fn(),
    history: { state: null, replaceState: jest.fn() }, localStorage: { getItem: () => 'token' },
    fetch: jest.fn(), showNotification: jest.fn(), console: { error: jest.fn() },
    navigateWorkspaceTab: jest.fn(async () => {}),
    getPropertyMaintenanceFilterState: key => filters[key],
    renderPayments: jest.fn(), selectPaymentWorkspace: jest.fn(), loadPortfolioTasks: jest.fn(async () => {}),
    renderPortfolioTasksList: jest.fn(), openGlobalPortfolioTasksDrawer: jest.fn()
  });
  vm.runInContext(source, context);
  return { context, nodes, state, element, filters, location };
}

test('rejects malformed notification identifiers before using them as selectors', () => {
  const { context, location } = setup();
  location.search = `?notification=tenant&record=${encodeURIComponent('"] *')}&property=${property}`;
  expect(() => context.notificationTargetFromUrl()).toThrow('invalid');
});

test('tenant link selects the former tenant view and targets the correct record', async () => {
  const { context, nodes, state } = setup();
  state.tenants = [{ _id: id, leaseStatus: 'terminated' }];
  const target = context.notificationTargetFromUrl();
  await context.openNotificationTarget(target);
  expect(context.navigateWorkspaceTab).toHaveBeenCalledWith('tenants', { history: false });
  expect(nodes.inactiveTenantsTab.click).toHaveBeenCalledTimes(1);
  expect(state.notificationFocusTenant).toBe(id);
});

test.each([['maintenance', 'requests', 'maintenanceRequests', 'maintenanceRequestsTab'], ['schedule', 'schedules', 'maintenanceSchedules', 'recurringMaintenanceTab']])(
  '%s link clears filters before showing and highlighting the requested record', async (type, group, stateKey, tab) => {
    const { context, nodes, state, filters } = setup(type);
    state[stateKey] = [{ _id: id }];
    await context.openNotificationTarget(context.notificationTargetFromUrl());
    expect(filters[group]).toEqual({ query: '', status: '', unit: '' });
    expect(nodes[tab].click).toHaveBeenCalledTimes(1);
    expect(state[type === 'schedule' ? 'highlightMaintenanceScheduleId' : 'highlightMaintenanceId']).toBe(id);
  }
);

test('payment link clears period and search filters before rendering its row', async () => {
  const { context, nodes, state } = setup('payment');
  state.payments = [{ _id: id }];
  await context.openNotificationTarget(context.notificationTargetFromUrl());
  expect(nodes.paymentPeriodFilter.value).toBe('');
  expect(nodes.paymentSearchBar.value).toBe('');
  expect(state.notificationFocusPayment).toBe(id);
  expect(context.renderPayments).toHaveBeenCalled();
  expect(context.selectPaymentWorkspace).toHaveBeenCalledWith('transactions');
});

test('portfolio task link opens the right active or completed task', async () => {
  const { context, state, element } = setup('portfolio-task');
  state.portfolioTasks = [{ _id: id, status: 'completed' }];
  context.document.querySelector = jest.fn(() => ({ closest: () => element }));
  await context.openNotificationTarget(context.notificationTargetFromUrl());
  expect(state.portfolioTaskView).toBe('completed');
  expect(context.openGlobalPortfolioTasksDrawer).toHaveBeenCalled();
  expect(element.classList.add).toHaveBeenCalledWith('notification-record-highlight');
  expect(element.scrollIntoView).toHaveBeenCalledWith({ behavior: 'auto', block: 'center' });
});

test('eviction link opens the requested case', async () => {
  const { context } = setup('eviction');
  context.document.querySelector = jest.fn(() => null);
  await context.openNotificationTarget(context.notificationTargetFromUrl());
  expect(context.window.openEvictionCase).toHaveBeenCalledWith(id, expect.any(Function));
});

test('missing records show an error instead of opening a different item', async () => {
  const { context } = setup('payment');
  await context.openNotificationTarget(context.notificationTargetFromUrl());
  expect(context.showNotification).toHaveBeenCalledWith('This payment is no longer available.', 'error');
  expect(context.renderPayments).not.toHaveBeenCalled();
});

test('expired sessions return to the exact notification after sign-in', async () => {
  const { context, location } = setup();
  context.fetch.mockResolvedValue({ status: 401 });
  expect(await context.ensureNotificationSession()).toBe(false);
  const redirect = new URL(location.href, location.origin);
  expect(redirect.pathname).toBe('/project-manager-auth.html');
  expect(redirect.searchParams.get('returnTo')).toBe(location.pathname + location.search);
});

test('project task notifications show the saved task and link to its existing project details', async () => {
  const { context, element } = setup('project-task');
  const fields = Object.fromEntries(['#notificationTaskTitle', '[data-task-description]', '[data-task-status]', '[data-task-link]'].map(selector => [selector, {}]));
  context.document.getElementById = name => name === 'notificationTaskModal' ? { querySelector: selector => fields[selector] } : null;
  context.fetch.mockResolvedValue({ ok: true, json: async () => ({ task: { title: '<Repair>', description: 'Inspect roof', projectId: property, completed: false } }) });
  context.openModal = jest.fn();
  await context.openNotificationTarget(context.notificationTargetFromUrl());
  expect(fields['#notificationTaskTitle'].textContent).toBe('<Repair>');
  expect(fields['[data-task-link]'].href).toBe(`/details/projects/${property}?taskId=${id}#task-details`);
  expect(context.openModal).toHaveBeenCalledWith('notificationTaskModal');
  expect(element.classList.add).toHaveBeenCalledWith('notification-record-highlight');
});

test('missing tokens redirect to sign-in without requesting record data', async () => {
  const { context, location } = setup();
  context.localStorage.getItem = () => null;
  expect(await context.ensureNotificationSession()).toBe(false);
  expect(location.href).toContain('/project-manager-auth.html?returnTo=');
  expect(context.fetch).not.toHaveBeenCalled();
});

test('sign-in accepts only same-origin notification destinations', () => {
  const html = fs.readFileSync(path.join(__dirname, '../dist/project-manager-auth.html'), 'utf8');
  const functionSource = html.slice(html.indexOf('  function managerSignInDestination()'), html.indexOf('  async function handleManagerSignIn()'));
  const window = { location: { origin: 'https://bluerainrealestate.com', search: '' } };
  const context = vm.createContext({ window, URL, URLSearchParams, console });
  vm.runInContext(functionSource, context);
  const destination = `/property-management.html?notification=tenant&record=${id}&property=${property}`;
  window.location.search = '?returnTo=' + encodeURIComponent(destination);
  expect(context.managerSignInDestination()).toBe(destination);
  for (const unsafe of ['https://evil.example/property-management.html?notification=tenant', '//evil.example/property-management.html?notification=tenant', '/home.html?notification=tenant', '/property-management.html']) {
    window.location.search = '?returnTo=' + encodeURIComponent(unsafe);
    expect(context.managerSignInDestination()).toBe('/home.html');
  }
});
