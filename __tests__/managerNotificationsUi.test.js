const fs = require('fs');
const path = require('path');
const vm = require('vm');

function setup(fetch) {
  const fields = ['taskAdded', 'maintenanceRequest', 'maintenanceCompleted', 'maintenanceSchedule', 'maintenanceOccurrence', 'tenantAdded', 'evictionStarted', 'paymentRecorded']
    .map(name => ({ name, checked: false }));
  const nodes = {};
  for (const id of ['managerNotificationsForm', 'managerNotificationChoices', 'managerNotificationsSave', 'managerNotificationsMessage', 'managerNotificationsRetry', 'managerProfileBack', 'managerPasswordMenuItem', 'managerLogoutMenuItem', 'managerPasswordForm']) {
    nodes[id] = { dataset: {}, addEventListener(type, handler) { this[type] = handler; } };
  }
  nodes.managerNotificationsForm.querySelectorAll = () => fields;
  const document = { getElementById: id => nodes[id], querySelectorAll: () => [], addEventListener() {} };
  const context = vm.createContext({ document, window: { addEventListener() {} }, localStorage: { getItem: () => 'manager-token' }, fetch, console });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../dist/property-management/js/property-management-account.js'), 'utf8'), context);
  context.initializeManagerProfileContainer();
  return { context, nodes, fields };
}

test('loads choices and saves the manager selections through the authenticated API', async () => {
  const fetch = jest.fn()
    .mockResolvedValueOnce({ ok: true, json: async () => ({ settings: { taskAdded: true } }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ settings: {} }) });
  const { context, nodes, fields } = setup(fetch);
  await context.loadManagerNotificationSettings();
  expect(fields[0].checked).toBe(true);
  expect(nodes.managerNotificationsSave.disabled).toBe(false);
  fields[2].checked = true;
  await nodes.managerNotificationsForm.submit({ preventDefault() {}, currentTarget: nodes.managerNotificationsForm });
  const [url, options] = fetch.mock.calls[1];
  expect(url).toBe('/api/manager/notification-settings');
  expect(options.headers.Authorization).toBe('Bearer manager-token');
  expect(JSON.parse(options.body).settings).toMatchObject({ taskAdded: true, maintenanceCompleted: true, paymentRecorded: false });
  expect(nodes.managerNotificationsMessage.textContent).toBe('Notification settings saved.');
});

test('failed loading leaves choices disabled and offers a retry', async () => {
  const { context, nodes } = setup(jest.fn().mockResolvedValue({ ok: false, status: 500, json: async () => ({ error: 'Could not load settings.' }) }));
  await context.loadManagerNotificationSettings();
  expect(nodes.managerNotificationChoices.disabled).toBe(true);
  expect(nodes.managerNotificationsSave.disabled).toBe(true);
  expect(nodes.managerNotificationsRetry.hidden).toBe(false);
  expect(nodes.managerNotificationsMessage.textContent).toBe('Could not load settings.');
});
