const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function setup(legacyVendor) {
  const instance = new mongoose.Mongoose();
  const source = fs.readFileSync(path.join(__dirname, '../server.js'), 'utf8');
  const bcrypt = { hash: jest.fn().mockResolvedValue('$2b$test-password'), compare: jest.fn().mockResolvedValue(true) };
  const schema = vm.runInNewContext(
    source.slice(source.indexOf('const vendorSchema ='), source.indexOf('// Project schema')) + '\nvendorSchema',
    { mongoose: instance, bcrypt }
  );
  const Vendor = instance.model('InvitationVendor', schema);
  const vendors = [];
  Vendor.prototype.save = jest.fn(async function () {
    await this.validate();
    if (!vendors.includes(this)) vendors.push(this);
    return this;
  });

  Vendor.findOne = jest.fn(async filter => vendors.find(vendor =>
    filter.email instanceof RegExp ? filter.email.test(vendor.email) : vendor.email === filter.email
  ) || null);
  Vendor.updateOne = jest.fn(async (filter, update) => {
    const vendor = vendors.find(item => String(item._id) === String(filter._id) && !item.isActive);
    if (vendor) Object.assign(vendor, update.$set);
    return { modifiedCount: vendor ? 1 : 0 };
  });
  if (legacyVendor) vendors.push(Vendor.hydrate({ _id: new instance.Types.ObjectId(), ...legacyVendor }));

  const invitations = [];
  function Invitation(data) {
    Object.assign(this, { status: 'pending' }, data);
    this.save = async () => { if (!invitations.includes(this)) invitations.push(this); };
  }
  Invitation.findOne = jest.fn(async ({ token }) => invitations.find(invite => invite.token === token));
  Invitation.deleteOne = jest.fn(async ({ token }) => {
    const index = invitations.findIndex(invite => invite.token === token);
    if (index !== -1) invitations.splice(index, 1);
  });
  const app = express();
  app.use(express.json());
  const context = {
    app, Vendor, Invitation, bcrypt, crypto: require('crypto'), mongoose: instance,
    jwt: { sign: jest.fn().mockReturnValue('session-token'), verify: jest.fn().mockReturnValue({}) },
    Project: { findById: jest.fn(() => ({ select: () => ({ lean: async () => ({ name: 'North Project' }) }) })) },
    Manager: { findById: jest.fn(() => ({ select: () => ({ lean: async () => ({ name: 'Project Manager' }) }) })), findOne: jest.fn().mockResolvedValue(null) },
    sendNewUserInviteEmail: jest.fn().mockResolvedValue(true),
    sendExistingUserEmail: jest.fn().mockResolvedValue(true)
  };
  const auth = require('../server/flows/auth')(context);
  auth.post_api_invite();
  auth.post_api_invite_accept();
  auth.post_api_signup();
  auth.post_api_signin();
  require('../server/flows/vendors')(context).post_api_add_vendor();
  return { app, Vendor, vendors, invitations, context };
}

test('invitation email uses escaped names instead of a project ID and detects rejected recipients', async () => {
  const sendMail = jest.fn().mockResolvedValueOnce({ messageId: 'message-1', rejected: [] })
    .mockResolvedValueOnce({ rejected: ['vendor@example.test'] });
  const emailFlow = require('../server/flows/email')({ transporter: { sendMail } });
  const error = jest.spyOn(console, 'error').mockImplementation(() => {});
  const log = jest.spyOn(console, 'log').mockImplementation(() => {});
  try {
    const sent = await emailFlow.sendNewUserInviteEmail('vendor@example.test', 'vendor', 'project-id', 'token', {
      managerName: 'Manager <One>', projectName: 'North & South'
    });
    expect(sent).toBe(true);
    const mail = sendMail.mock.calls[0][0];
    expect(mail.html).toContain('Manager &lt;One&gt;');
    expect(mail.html).toContain('North &amp; South');
    expect(mail.html).not.toContain('project <strong>project-id</strong>');
    expect(mail.html).toContain('Activate Account');
    await expect(emailFlow.sendExistingUserEmail('vendor@example.test', 'vendor', null)).resolves.toBe(false);
  } finally {
    error.mockRestore();
    log.mockRestore();
  }
});

describe('vendor invitation identity', () => {
  let log;
  beforeEach(() => { log = jest.spyOn(console, 'log').mockImplementation(() => {}); });
  afterEach(() => { log.mockRestore(); });

  test.each(['Sub.Contractor+team@Example.test', 'sub.contractor+team@example.test'])(
    'activates the original vendor stored as %s without losing assignments or profile data',
    async email => {
      const projectId = String(new mongoose.Types.ObjectId());
      const { app, vendors, invitations, context } = setup({
        name: 'PM-created subcontractor', email, phone: '555-0100', title: 'Plumber',
        assignedProjects: [{ projectId, status: 'in-progress' }],
        assignedItems: [{ itemId: 'original-item', name: 'Repair', quantity: 1, unitPrice: 10, total: 10 }],
        documents: { w9Path: '/uploads/existing-w9.pdf' }
      });
      const originalVendor = vendors[0];
      const originalId = String(originalVendor._id);
      const invited = await request(app).post('/api/invite').send({
        emails: ['  SUB.CONTRACTOR+TEAM@example.test  '], role: 'vendor', projectId
      }).expect(200);
      expect(invited.body.invitedUsers[0].status).toBe('invited-inactive');
      expect(originalVendor.isInvited).toBe(true);
      expect(context.sendNewUserInviteEmail).toHaveBeenCalledWith(
        'sub.contractor+team@example.test', 'vendor', projectId, invitations[0].token, { projectName: 'North Project' }
      );
      const token = invitations[0].token;
      await request(app).post('/api/invite/accept').send({ token, name: 'Activated subcontractor', password: 'new-password' }).expect(200);

      expect(vendors).toHaveLength(1);
      expect(vendors[0]).toBe(originalVendor);
      expect(String(vendors[0]._id)).toBe(originalId);
      expect(vendors[0]).toMatchObject({
        name: 'Activated subcontractor', phone: '555-0100', title: 'Plumber',
        password: '$2b$test-password', isActive: true, isInvited: false, status: 'active'
      });
      expect(vendors[0].documents.w9Path).toBe('/uploads/existing-w9.pdf');
      expect(vendors[0].assignedItems[0].itemId).toBe('original-item');
      expect(vendors[0].assignedProjects).toHaveLength(1);
      expect(vendors[0].assignedProjects[0].status).toBe('in-progress');
      expect(invitations).toHaveLength(0);
      await request(app).post('/api/invite/accept').send({ token, name: 'Retry', password: 'new-password' }).expect(404);
      expect(vendors).toHaveLength(1);
    }
  );

  test('normalizes newly added vendor emails and prevents case-variant duplicates in add and signup', async () => {
    const { app, vendors } = setup();
    await request(app).post('/api/add-vendor').send({
      name: 'Subcontractor', email: '  SubContractor@Example.test  '
    }).expect(201);
    expect(vendors[0].email).toBe('subcontractor@example.test');
    await request(app).post('/api/add-vendor').send({
      name: 'Duplicate', email: 'SUBCONTRACTOR@EXAMPLE.TEST'
    }).expect(400);
    await request(app).post('/api/signup').send({
      name: 'Duplicate', email: 'SUBCONTRACTOR@EXAMPLE.TEST', password: 'new-password'
    }).expect(400);
    expect(vendors).toHaveLength(1);
  });

  test('an invitation issued before the fix activates a mixed-case vendor and adds only the new project', async () => {
    const { app, vendors, invitations } = setup({ name: 'Existing vendor', email: 'Existing@Example.test' });
    const projectId = String(new mongoose.Types.ObjectId());
    invitations.push({ token: 'legacy-invite', email: 'existing@example.test', role: 'vendor', projectId });
    await request(app).post('/api/invite/accept').send({
      token: 'legacy-invite', name: 'Activated vendor', password: 'new-password'
    }).expect(200);
    expect(vendors).toHaveLength(1);
    expect(vendors[0].assignedProjects).toHaveLength(1);
    expect(String(vendors[0].assignedProjects[0].projectId)).toBe(projectId);
  });

  test('sign-in accepts different email casing after normalization', async () => {
    const { app, vendors, context } = setup();
    await request(app).post('/api/add-vendor').send({ name: 'Vendor', email: 'Vendor@Example.test' }).expect(201);
    vendors[0].password = '$2b$test-password';
    const result = await request(app).post('/api/signin').send({
      email: '  VENDOR@EXAMPLE.TEST  ', password: 'new-password'
    }).expect(200);
    expect(result.body.vendorId).toBe(String(vendors[0]._id));
    expect(context.bcrypt.compare).toHaveBeenCalledWith('new-password', '$2b$test-password');
  });

  test('creates a vendor for a genuinely new email without matching regex-like email characters', async () => {
    const { app, vendors, invitations } = setup({ name: 'Other vendor', email: 'subXcontractor@example.test' });
    const projectId = String(new mongoose.Types.ObjectId());
    await request(app).post('/api/invite').send({
      emails: ['sub.contractor@example.test'], role: 'vendor', projectId
    }).expect(200);
    const token = invitations[0].token;
    await request(app).post('/api/invite/accept').send({ token, name: 'New vendor', password: 'new-password' }).expect(200);
    expect(vendors).toHaveLength(2);
    expect(vendors[0].name).toBe('Other vendor');
    expect(vendors[1]).toMatchObject({ email: 'sub.contractor@example.test', status: 'active', isActive: true });
    expect(String(vendors[1].assignedProjects[0].projectId)).toBe(projectId);
  });

  test('delivery failure does not mark a new invitation sent and retry uses the saved vendor', async () => {
    const { app, vendors, invitations, context } = setup({ name: 'Vendor', email: 'vendor@example.test' });
    context.sendNewUserInviteEmail.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const body = { emails: ['vendor@example.test'], role: 'vendor' };
    const failed = await request(app).post('/api/invite').send(body).expect(502);
    expect(failed.body.invitedUsers).toEqual([{ email: 'vendor@example.test', status: 'delivery-failed' }]);
    expect(vendors[0].isInvited).toBe(false);
    expect(invitations).toHaveLength(0);
    await request(app).post('/api/invite').send(body).expect(200);
    expect(vendors).toHaveLength(1);
    expect(vendors[0].isInvited).toBe(true);
    expect(invitations).toHaveLength(1);
  });

  test('a failed resend preserves the earlier successful invitation', async () => {
    const { app, vendors, invitations, context } = setup({ name: 'Vendor', email: 'vendor@example.test' });
    const body = { emails: ['vendor@example.test'], role: 'vendor' };
    await request(app).post('/api/invite').send(body).expect(200);
    const firstToken = invitations[0].token;
    context.sendNewUserInviteEmail.mockResolvedValueOnce(false);
    await request(app).post('/api/invite').send(body).expect(502);
    expect(vendors[0].isInvited).toBe(true);
    expect(invitations.map(invite => invite.token)).toEqual([firstToken]);
  });

  test('delivery completing after activation does not put the vendor back into invited state', async () => {
    const { app, vendors, context } = setup({ name: 'Vendor', email: 'vendor@example.test' });
    context.sendNewUserInviteEmail.mockImplementationOnce(async () => {
      vendors[0].isActive = true;
      vendors[0].isInvited = false;
      return true;
    });
    await request(app).post('/api/invite').send({ emails: ['vendor@example.test'], role: 'vendor' }).expect(200);
    expect(vendors[0].isInvited).toBe(false);
  });

  test('reports mixed delivery results without retrying successful recipients', async () => {
    const { app, invitations, context } = setup();
    context.sendNewUserInviteEmail.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const response = await request(app).post('/api/invite').send({
      emails: ['one@example.test', 'two@example.test'], role: 'vendor'
    }).expect(502);
    expect(response.body.invitedUsers).toEqual([
      { email: 'one@example.test', status: 'invited-new' },
      { email: 'two@example.test', status: 'delivery-failed' }
    ]);
    expect(invitations.map(invite => invite.email)).toEqual(['one@example.test']);
  });

  test('reports existing-user delivery failures and uses verified manager and project names', async () => {
    const { app, context } = setup({ name: 'Active vendor', email: 'vendor@example.test', status: 'active', isActive: true });
    const managerId = String(new mongoose.Types.ObjectId());
    const projectId = String(new mongoose.Types.ObjectId());
    context.jwt.verify.mockReturnValue({ managerId });
    context.sendExistingUserEmail.mockResolvedValueOnce(false);
    await request(app).post('/api/invite').set('Authorization', 'Bearer verified-token').send({
      emails: ['vendor@example.test'], role: 'vendor', projectId
    }).expect(502);
    expect(context.sendExistingUserEmail).toHaveBeenCalledWith(
      'vendor@example.test', 'vendor', projectId, { managerName: 'Project Manager', projectName: 'North Project' }
    );
  });

  test('manual active status without an account still sends an activation invite', async () => {
    const { app, context } = setup({ name: 'Vendor', email: 'vendor@example.test', status: 'active' });
    const response = await request(app).post('/api/invite').send({ emails: ['vendor@example.test'], role: 'vendor' }).expect(200);
    expect(response.body.invitedUsers[0].status).toBe('invited-inactive');
    expect(context.sendNewUserInviteEmail).toHaveBeenCalledTimes(1);
  });

  test('activation explains invalid links and rejects passwords outside the supported range', async () => {
    const { app, invitations } = setup();
    invitations.push({ token: 'valid-invite', email: 'new@example.test', role: 'vendor' });
    for (const password of ['short', 'x'.repeat(73)]) {
      const response = await request(app).post('/api/invite/accept').send({ token: 'valid-invite', name: 'Vendor', password }).expect(400);
      expect(response.body.message).toMatch(/at least 8 characters/);
    }
    expect(invitations).toHaveLength(1);
    const invalid = await request(app).post('/api/invite/accept').send({ token: 'missing', name: 'Vendor', password: 'valid-password' }).expect(404);
    expect(invalid.body.message).toMatch(/ask your manager/);
  });
});
