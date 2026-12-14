const fs = require('fs');
const path = require('path');
const vm = require('vm');
const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');

const ids = {
  vendor: '680ee4eaf3b3192a3eb639a1',
  project: '680ee4eaf3b3192a3eb639a2',
  estimate: '680ee4eaf3b3192a3eb639a3',
  item: '680ee4eaf3b3192a3eb639a4'
};

function setupApi(projects = []) {
  const vendor = {
    _id: ids.vendor, name: 'Unactivated vendor', email: '', isActive: false, isInvited: false,
    status: 'inactive', assignedProjects: projects, assignedItems: [], save: jest.fn().mockResolvedValue()
  };
  const estimate = {
    projectId: ids.project,
    lineItems: [{ items: [{ _id: new mongoose.Types.ObjectId(ids.item), laborCost: 25, costCode: 'Painting' }] }]
  };
  const context = {
    app: express(), mongoose,
    Vendor: { findById: jest.fn().mockResolvedValue(vendor) },
    Estimate: { findById: jest.fn().mockResolvedValue(estimate), bulkWrite: jest.fn().mockResolvedValue({}) },
    Project: { findById: jest.fn(() => ({ select: jest.fn().mockResolvedValue({ name: 'Project' }) })) },
    logDailyUpdate: jest.fn().mockResolvedValue(),
    sendNewUserInviteEmail: jest.fn(),
    syncLinkedMaintenanceRecordsFromEstimateItem: jest.fn()
  };
  context.app.use(express.json());
  require('../server/flows/vendors')(context).post_api_assign_items();
  const body = {
    vendorId: ids.vendor, projectId: ids.project, estimateId: ids.estimate,
    items: [{ itemId: ids.item, name: 'Paint', quantity: 1, unitPrice: 25, total: 25 }]
  };
  return { context, vendor, estimate, body };
}

describe('estimate assignment API', () => {
  let log;
  beforeEach(() => { log = jest.spyOn(console, 'log').mockImplementation(() => {}); });
  afterEach(() => { log.mockRestore(); });

  test('links an inactive vendor with no email to the project and assigns work without inviting the account', async () => {
    const { context, vendor, body } = setupApi();
    await request(context.app).post('/api/assign-items').send(body).expect(200);
    expect(vendor.assignedProjects).toEqual([{ projectId: ids.project, status: 'new' }]);
    expect(vendor.assignedItems).toEqual([expect.objectContaining({ itemId: ids.item, projectId: ids.project, name: 'Paint' })]);
    expect(vendor).toMatchObject({ isActive: false, isInvited: false, status: 'inactive' });
    expect(context.sendNewUserInviteEmail).not.toHaveBeenCalled();
    expect(context.Estimate.bulkWrite).toHaveBeenCalledTimes(1);
    expect(vendor.save).toHaveBeenCalledTimes(1);
  });

  test('keeps existing project progress and avoids duplicates on repeated assignment', async () => {
    const { context, vendor, body } = setupApi([{ projectId: new mongoose.Types.ObjectId(ids.project), status: 'in-progress' }]);
    await request(context.app).post('/api/assign-items').send(body).expect(200);
    await request(context.app).post('/api/assign-items').send(body).expect(200);
    expect(vendor.assignedProjects).toHaveLength(1);
    expect(vendor.assignedProjects[0].status).toBe('in-progress');
    expect(vendor.assignedItems).toHaveLength(1);
  });

  test('a later account invitation activates the same vendor without losing assigned work', async () => {
    const { context, vendor, body } = setupApi();
    await request(context.app).post('/api/assign-items').send(body).expect(200);
    let invitation;
    context.Vendor.findOne = jest.fn().mockResolvedValue(vendor);
    context.Vendor.updateOne = jest.fn(async () => { vendor.isInvited = true; });
    context.bcrypt = { hash: jest.fn().mockResolvedValue('$2b$hashed-password') };
    context.crypto = require('crypto');
    context.Invitation = function Invitation(data) {
      Object.assign(this, data);
      this.save = async () => { invitation = this; };
    };
    context.Invitation.findOne = jest.fn(async ({ token }) => invitation?.token === token ? invitation : null);
    context.Invitation.deleteOne = jest.fn(async () => { invitation = null; });
    context.sendNewUserInviteEmail.mockResolvedValue(true);
    vendor.email = 'vendor@example.test';
    const auth = require('../server/flows/auth')(context);
    auth.post_api_invite();
    auth.post_api_invite_accept();
    await request(context.app).post('/api/invite').send({ emails: [vendor.email], role: 'vendor' }).expect(200);
    const token = invitation.token;
    await request(context.app).post('/api/invite/accept').send({
      token, name: 'Vendor', password: 'valid-password'
    }).expect(200);
    expect(vendor).toMatchObject({ isActive: true, isInvited: false, status: 'active' });
    expect(vendor.assignedProjects).toEqual([{ projectId: ids.project, status: 'new' }]);
    expect(vendor.assignedItems).toEqual([expect.objectContaining({ itemId: ids.item })]);
  });

  test('rejects a project mismatch or invalid item before changing the vendor', async () => {
    const { context, vendor, body } = setupApi();
    const mismatch = await request(context.app).post('/api/assign-items').send({ ...body, projectId: new mongoose.Types.ObjectId().toString() }).expect(400);
    expect(mismatch.body.message).toMatch(/does not belong/);
    const missing = await request(context.app).post('/api/assign-items').send({
      ...body, items: [...body.items, { ...body.items[0], itemId: new mongoose.Types.ObjectId().toString() }]
    }).expect(400);
    expect(missing.body.message).toMatch(/line items/);
    expect(vendor.assignedProjects).toEqual([]);
    expect(vendor.assignedItems).toEqual([]);
    expect(vendor.save).not.toHaveBeenCalled();
  });

  test('does not update the estimate when saving the vendor assignment fails', async () => {
    const { context, vendor, body } = setupApi();
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      vendor.save.mockRejectedValue(new Error('Database error'));
      await request(context.app).post('/api/assign-items').send(body).expect(500);
      expect(context.Estimate.bulkWrite).not.toHaveBeenCalled();
    } finally {
      error.mockRestore();
    }
  });
});

function setupUi() {
  const fields = Object.fromEntries(Object.entries({
    '.item-name': 'Paint', '.item-description': 'Wall', '.item-quantity': '1',
    '.item-price': '25', '.item-labor-cost': '25', '.item-material-cost': '0'
  }).map(([selector, value]) => [selector, { value }]));
  const vendorLabel = { textContent: '', setAttribute: jest.fn() };
  const checkbox = { checked: true };
  const card = {
    attributes: { 'data-item-id': ids.item },
    getAttribute(name) { return this.attributes[name]; },
    setAttribute(name, value) { this.attributes[name] = value; },
    querySelector(selector) {
      if (selector === '.vendor-name') return vendorLabel;
      if (selector === '.line-item-select') return checkbox;
      if (selector === '.unassign-item') return {};
      return fields[selector] || null;
    },
    closest: () => null
  };
  checkbox.closest = () => card;
  const context = vm.createContext({
    window: { vendorMap: { [ids.vendor]: { name: 'Vendor', email: '' } } },
    document: {
      getElementById: () => ({ value: ids.vendor }),
      querySelectorAll: () => [checkbox],
      querySelector: () => card
    },
    projectId: ids.project, estimateId: ids.estimate,
    HTMLInputElement: class HTMLInputElement {},
    isCardAssigned: () => false, isListViewActive: () => false,
    showToast: jest.fn(), fetch: jest.fn().mockResolvedValue({ ok: true }),
    setListAssignedLoading: jest.fn(), ensureAssignSpinnerStyles: jest.fn(),
    setAssignLoading: jest.fn(), syncVendorTriggerState: jest.fn(), populateFilterOptions: jest.fn(),
    scheduleListViewRebuild: jest.fn(), updateSelectedLaborCost: jest.fn(), updatePage: jest.fn(),
    getVendorInitials: () => 'V', console: { error: jest.fn() }
  });
  const source = fs.readFileSync(path.join(__dirname, '../dist/estimate-edit.js'), 'utf8');
  vm.runInContext(source.slice(source.indexOf('function buildVendorAssignmentItem('), source.indexOf('function unassignItem(')), context);
  return { context, card, checkbox };
}

test.each(['single', 'batch'])('%s assignment posts work directly without an account invitation', async mode => {
  const { context, card } = setupUi();
  if (mode === 'single') expect(await context.assignSingleLineItemToVendor(card, ids.vendor)).toBe(true);
  else await context.assignItemsToVendor();
  expect(context.fetch).toHaveBeenCalledTimes(1);
  expect(context.fetch.mock.calls[0][0]).toBe('/api/assign-items');
  expect(JSON.parse(context.fetch.mock.calls[0][1].body)).toMatchObject({
    vendorId: ids.vendor, projectId: ids.project, estimateId: ids.estimate, items: [{ itemId: ids.item }]
  });
  expect(card.attributes['data-assigned-to']).toBe(ids.vendor);
});

test.each(['single', 'batch'])('%s assignment reports API failures without marking the card assigned', async mode => {
  const { context, card } = setupUi();
  context.fetch.mockResolvedValue({ ok: false, json: async () => ({ message: 'Project not found.' }) });
  if (mode === 'single') expect(await context.assignSingleLineItemToVendor(card, ids.vendor)).toBe(false);
  else await context.assignItemsToVendor();
  expect(card.attributes['data-assigned-to']).toBeUndefined();
  expect(context.showToast).toHaveBeenCalledWith('Project not found.', ...mode === 'single' ? [{ variant: 'error' }] : []);
});

test('batch assignment with no selected items does not create a project assignment', async () => {
  const { context } = setupUi();
  context.document.querySelectorAll = () => [];
  await context.assignItemsToVendor();
  expect(context.fetch).not.toHaveBeenCalled();
  expect(context.showToast).toHaveBeenCalledWith('No items selected for assignment.');
});
