const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { TextEncoder } = require('util');

const read = file => fs.readFileSync(path.join(__dirname, '../dist', file), 'utf8');

function setupForm() {
  const elements = Object.fromEntries(['vendorName', 'vendorTitle', 'vendorEmail', 'vendorPhone', 'vendorStatus'].map(id => [id, {
    value: '', style: {}, focus: jest.fn()
  }]));
  Object.assign(elements.vendorName, { value: 'New vendor' });
  Object.assign(elements.vendorEmail, { value: 'vendor@example.test' });
  elements.vendorStatus.value = 'inactive';
  const submitButtons = [{ disabled: false }, { disabled: false }];
  const handlers = {};
  const form = {
    addEventListener: (event, fn) => { handlers[event] = fn; },
    querySelectorAll: () => submitButtons,
    reset: jest.fn()
  };
  const feedback = { textContent: '', hidden: true, classList: { toggle: jest.fn() } };
  const context = vm.createContext({
    document: { getElementById: id => elements[id] },
    addVendorForm: form, vendorEditId: null, vendorFormSubmit: { textContent: '' },
    vendorFormInvite: { style: {} }, vendorFormCancel: { style: {} }, vendorOnboardingFeedback: feedback,
    addVendorPanel: { style: {} }, vendorsCache: [],
    localStorage: { getItem: () => 'manager-token' },
    fetch: jest.fn(), fetchVendors: jest.fn(), showLoader: jest.fn(), hideLoader: jest.fn(),
    showToast: jest.fn(), console: { error: jest.fn() }
  });
  const source = read('script.js');
  vm.runInContext(source.slice(source.indexOf('function showVendorOnboardingFeedback('), source.indexOf('// Toggle Add Vendor panel')), context);
  const submit = value => handlers.submit({ preventDefault() {}, submitter: { value } });
  return { context, elements, feedback, form, submit, submitButtons };
}

const response = (ok, data) => ({ ok, json: async () => data });

test('adding and inviting sends the saved email and reports success', async () => {
  const { context, feedback, form, submit, submitButtons } = setupForm();
  context.fetch.mockResolvedValueOnce(response(true, { vendor: { email: 'vendor@example.test' } }))
    .mockResolvedValueOnce(response(true, { success: true, invitedUsers: [{ status: 'invited-inactive' }] }));
  await submit('invite');
  expect(context.fetch.mock.calls.map(call => call[0])).toEqual(['/api/add-vendor', '/api/invite']);
  expect(context.fetch.mock.calls[1][1].headers.Authorization).toBe('Bearer manager-token');
  expect(feedback.textContent).toContain('Invitation sent to vendor@example.test');
  expect(form.reset).toHaveBeenCalledTimes(1);
  expect(submitButtons.every(button => !button.disabled)).toBe(true);
});

test('saving without inviting does not send an email', async () => {
  const { context, feedback, submit } = setupForm();
  context.fetch.mockResolvedValueOnce(response(true, { vendor: { email: 'vendor@example.test' } }));
  await submit('save');
  expect(context.fetch).toHaveBeenCalledTimes(1);
  expect(feedback.textContent).toContain('send an invitation later');
});

test('failed save preserves the form, while failed delivery preserves the saved record and offers retry', async () => {
  const failedSave = setupForm();
  failedSave.context.fetch.mockResolvedValueOnce(response(false, { message: 'Vendor already exists.' }));
  await failedSave.submit('invite');
  expect(failedSave.form.reset).not.toHaveBeenCalled();
  expect(failedSave.elements.vendorName.value).toBe('New vendor');
  expect(failedSave.feedback.textContent).toBe('Vendor already exists.');

  const failedDelivery = setupForm();
  failedDelivery.context.fetch.mockResolvedValueOnce(response(true, { vendor: { email: 'vendor@example.test' } }))
    .mockResolvedValueOnce(response(false, { success: false, message: 'Delivery failed' }));
  await failedDelivery.submit('invite');
  expect(failedDelivery.form.reset).toHaveBeenCalledTimes(1);
  expect(failedDelivery.feedback.textContent).toContain('Subcontractor saved');
  expect(failedDelivery.feedback.textContent).toContain('retry');
  expect(failedDelivery.context.fetchVendors).toHaveBeenCalledTimes(1);
});

test('sending an invitation requires an email before creating a record', async () => {
  const { context, elements, feedback, submit } = setupForm();
  elements.vendorEmail.value = '';
  await submit('invite');
  expect(context.fetch).not.toHaveBeenCalled();
  expect(elements.vendorEmail.focus).toHaveBeenCalled();
  expect(feedback.textContent).toContain('Enter an email');
});

function setupVendorTable(mobile = false) {
  const createElement = tag => {
    const classes = new Set();
    const nodes = {};
    return {
      tag, children: [], dataset: {}, style: {}, attributes: {},
      classList: {
        add: value => classes.add(value),
        toggle: (value, enabled) => enabled ? classes.add(value) : classes.delete(value),
        contains: value => classes.has(value)
      },
      setAttribute(name, value) { this.attributes[name] = value; },
      appendChild(child) { this.children.push(child); },
      addEventListener(event, handler) { this[event] = handler; },
      querySelector(selector) {
        if (!nodes[selector]) nodes[selector] = createElement(selector);
        return nodes[selector];
      },
      querySelectorAll: () => []
    };
  };
  const tbody = createElement('tbody');
  tbody.querySelectorAll = () => tbody.children;
  const inviteVendor = jest.fn().mockResolvedValue();
  const openVendorDetailsModal = jest.fn();
  const window = { addEventListener: jest.fn() };
  const context = vm.createContext({
    document: { createElement }, vendorTableBody: tbody, vendorsCache: [],
    fetch: jest.fn().mockResolvedValue(response(true, [
      { _id: 'one', name: 'One', status: 'inactive' },
      { _id: 'two', name: 'Two', status: 'inactive', isInvited: true },
      { _id: 'three', name: 'Three', status: 'active', isActive: true }
    ])),
    applyStatusSelectStyle() {}, inviteVendor, activeVendorDetailsId: null, activeVendorDetailsTab: null,
    expandedMobileVendors: new Set(), isMobileView: () => mobile, openVendorDetailsModal, window,
    console: { error: jest.fn() }
  });
  const source = read('script.js');
  vm.runInContext(source.slice(source.indexOf('async function fetchVendors()'), source.indexOf('// Inline status update')), context);
  return { context, tbody, inviteVendor, openVendorDetailsModal, window, setMobile: value => { mobile = value; } };
}

test('the account column shows onboarding progress and a visible resend action', async () => {
  const { context, tbody, inviteVendor } = setupVendorTable();
  await context.fetchVendors();
  const accounts = tbody.children.map(row => row.children[3]);
  expect(accounts.map(cell => cell.children[0].textContent)).toEqual(['Not invited', 'Invitation sent', 'Account activated']);
  expect(accounts.map(cell => cell.children[0].className)).toEqual([
    'vendor-account-status is-not-invited',
    'vendor-account-status is-invited',
    'vendor-account-status is-activated'
  ]);
  expect(accounts[0].children[1].textContent).toBe('Send invitation');
  expect(accounts[1].children[1].textContent).toBe('Resend invitation');
  expect(accounts[2].children).toHaveLength(1);
  const stopPropagation = jest.fn();
  accounts[1].children[1].keydown({ stopPropagation });
  expect(stopPropagation).toHaveBeenCalled();
  await accounts[1].children[1].click({ stopPropagation() {} });
  expect(inviteVendor).toHaveBeenCalledWith('two');
});

test('mobile summaries expand independently, retain state on refresh, and open the full profile', async () => {
  const { context, tbody, openVendorDetailsModal, window, setMobile } = setupVendorTable(true);
  await context.fetchVendors();
  const [first, second] = tbody.children;
  const firstButton = first.children[8].children[0];
  const secondButton = second.children[8].children[0];
  expect(first.tabIndex).toBe(-1);
  expect(firstButton.attributes['aria-expanded']).toBe('false');
  expect(firstButton.children[0].children[0].textContent).toBe('One');
  const status = first.children[2].children[0];
  expect(status.className).toBe('vendor-status-select');
  expect(status.attributes['aria-label']).toBe('Status for One');
  expect(status.children.find(option => option.selected).value).toBe('inactive');
  expect(second.children[2].children[0].children.find(option => option.selected).value).toBe('inactive');
  expect(tbody.children[2].children[2].children[0].children.find(option => option.selected).value).toBe('active');
  expect(first.children[3].children[0].textContent).toBe('Not invited');
  firstButton.click({ stopPropagation() {} });
  expect(first.classList.contains('is-expanded')).toBe(true);
  expect(firstButton.attributes['aria-expanded']).toBe('true');
  expect(secondButton.attributes['aria-expanded']).toBe('false');
  first.children[7].querySelector('.vendor-mobile-profile').click();
  expect(openVendorDetailsModal).toHaveBeenCalledWith('one');
  first.click();
  expect(openVendorDetailsModal).toHaveBeenCalledTimes(1);
  first.children[7].querySelector('.vendor-dropdown-menu').style.display = 'flex';
  first.children[7].querySelector('.vendor-menu-toggle').setAttribute('aria-expanded', 'true');
  firstButton.click({ stopPropagation() {} });
  expect(first.classList.contains('is-expanded')).toBe(false);
  expect(firstButton.attributes['aria-expanded']).toBe('false');
  expect(first.children[7].querySelector('.vendor-dropdown-menu').style.display).toBe('none');
  expect(first.children[7].querySelector('.vendor-menu-toggle').attributes['aria-expanded']).toBe('false');
  firstButton.click({ stopPropagation() {} });
  tbody.children = [];
  await context.fetchVendors();
  expect(tbody.children[0].classList.contains('is-expanded')).toBe(true);
  expect(tbody.children[0].children[8].children[0].attributes['aria-expanded']).toBe('true');
  setMobile(false);
  window.addEventListener.mock.calls.find(([event]) => event === 'resize')[1]();
  expect(tbody.children[0].tabIndex).toBe(0);
  tbody.children[0].click();
  expect(openVendorDetailsModal).toHaveBeenCalledTimes(2);
});

test.each(['rejected', 'network'])('status select reverts when saving fails: %s', async failure => {
  const row = { dataset: { status: 'active' } };
  const select = {
    value: 'inactive',
    classList: { add: jest.fn(), remove: jest.fn() }
  };
  const context = vm.createContext({
    fetch: failure === 'network'
      ? jest.fn().mockRejectedValue(new Error('Network failed'))
      : jest.fn().mockResolvedValue(response(false, { message: 'Save failed' })),
    showToast: jest.fn(), console: { error: jest.fn() }
  });
  const source = read('script.js');
  vm.runInContext(source.slice(source.indexOf('async function updateVendorStatus('), source.indexOf('function showVendorOnboardingFeedback(')), context);
  await context.updateVendorStatus('one', 'inactive', row, select);
  expect(select.value).toBe('active');
  expect(select.classList.add).toHaveBeenCalledWith('status-active');
  expect(context.showToast).toHaveBeenCalledWith(failure === 'network' ? 'Error updating status' : 'Save failed');
});

test('action menus keep their expanded state in sync when switching or closing', () => {
  const menus = ['one', 'two'].map(id => ({ id: `vendor-menu-${id}`, style: {} }));
  const buttons = menus.map(() => ({
    attributes: {},
    setAttribute(name, value) { this.attributes[name] = value; }
  }));
  let close;
  const document = {
    getElementById: id => menus.find(menu => menu.id === id),
    querySelectorAll: selector => selector === '.vendor-dropdown-menu' ? menus : buttons,
    addEventListener: (_, handler) => { close = handler; }
  };
  const context = vm.createContext({ document });
  const source = read('script.js');
  vm.runInContext(source.slice(source.indexOf('function toggleVendorMenu('), source.indexOf('// Delete vendor by ID')), context);
  const event = index => ({ stopPropagation() {}, currentTarget: buttons[index] });
  context.toggleVendorMenu(event(0), 'one');
  expect(menus[0].style.display).toBe('flex');
  expect(buttons[0].attributes['aria-expanded']).toBe('true');
  context.toggleVendorMenu(event(1), 'two');
  expect(menus[0].style.display).toBe('none');
  expect(buttons[0].attributes['aria-expanded']).toBe('false');
  expect(buttons[1].attributes['aria-expanded']).toBe('true');
  close();
  expect(menus[1].style.display).toBe('none');
  expect(buttons[1].attributes['aria-expanded']).toBe('false');
});

function setupActivation(url) {
  let ready;
  const handlers = {};
  const button = { disabled: false };
  const elements = Object.fromEntries([
    'signin-email', 'activate-email', 'activate-name', 'activate-password', 'activate-error'
  ].map(id => [id, { value: '', textContent: '' }]));
  elements['activate-name'].value = 'Vendor';
  elements['activate-password'].value = 'valid-password';
  elements['activate-form'] = {
    addEventListener: (event, fn) => { handlers[event] = fn; },
    querySelector: () => button
  };
  const context = vm.createContext({
    document: {
      addEventListener: (_, fn) => { ready = fn; },
      getElementById: id => elements[id],
      querySelector: () => ({})
    },
    window: { location: { search: url, href: '' } }, URLSearchParams, TextEncoder,
    toggleForm: jest.fn(), showSpinner: jest.fn(), hideSpinner: jest.fn(), showToast: jest.fn(),
    fetch: jest.fn(), setTimeout: jest.fn(), console: { error: jest.fn() }
  });
  const source = read('sign-inpage.html');
  vm.runInContext(source.slice(source.indexOf('document.addEventListener("DOMContentLoaded"'), source.indexOf('  function toggleForm(')), context);
  ready();
  return { context, elements, button, submit: () => handlers.submit({ preventDefault() {}, currentTarget: elements['activate-form'] }) };
}

test('activation displays the invited email and actionable link errors', async () => {
  const { context, elements, button, submit } = setupActivation('?token=old&role=vendor&email=vendor%40example.test');
  expect(elements['activate-email'].textContent).toBe('Invitation for vendor@example.test');
  context.fetch.mockResolvedValue(response(false, { message: 'Ask your manager for a new invitation.' }));
  await submit();
  expect(elements['activate-error'].textContent).toBe('Ask your manager for a new invitation.');
  expect(button.disabled).toBe(false);
  expect(elements['signin-email'].value).toBe('vendor@example.test');
});

test('activation rejects short and overlong passwords before sending', async () => {
  const { context, elements, submit } = setupActivation('?token=valid&role=vendor');
  for (const password of ['short', 'x'.repeat(73)]) {
    elements['activate-password'].value = password;
    await submit();
    expect(elements['activate-error'].textContent).toContain('at least 8 characters');
  }
  expect(context.fetch).not.toHaveBeenCalled();
});

test('a partially failed project invite leaves only failed recipients ready to retry', async () => {
  const email = { value: 'one@example.test, two@example.test' };
  const role = { value: 'vendor' };
  const context = vm.createContext({
    document: { getElementById: id => id === 'invite-email' ? email : role },
    window: { location: { pathname: '/details/projects/project-id', search: '' } },
    URLSearchParams, localStorage: { getItem: () => 'manager-token' },
    showLoader: jest.fn(), hideLoader: jest.fn(), showToast: jest.fn(), closeInviteModal: jest.fn(),
    console: { error: jest.fn() },
    fetch: jest.fn().mockResolvedValue(response(false, {
      message: 'Some invitations could not be sent.',
      invitedUsers: [
        { email: 'one@example.test', status: 'invited-new' },
        { email: 'two@example.test', status: 'delivery-failed' }
      ]
    }))
  });
  const source = read('details-project.js');
  const start = source.indexOf('async function sendInvite()');
  vm.runInContext(source.slice(start, source.indexOf('// Close Invite Modal', start)), context);
  await context.sendInvite();
  expect(email.value).toBe('two@example.test');
  expect(context.showToast).toHaveBeenCalledWith(expect.stringContaining('two@example.test: delivery-failed'));
  expect(context.closeInviteModal).not.toHaveBeenCalled();
});
