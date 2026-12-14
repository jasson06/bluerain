const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const { events, notifyManagers } = require('../server/manager-notifications');
const createAuth = require('../server/flows/auth');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const flush = () => new Promise(resolve => setImmediate(resolve));
const query = value => ({ select: () => ({ lean: async () => value }) });

test('new managers have all notification choices disabled', () => {
  const instance = new mongoose.Mongoose();
  const source = fs.readFileSync(path.join(__dirname, '../server.js'), 'utf8');
  const schema = vm.runInNewContext(source.slice(source.indexOf('const managerSchema ='), source.indexOf('// Hash password before saving')) + '\nmanagerSchema', { mongoose: instance });
  const manager = new (instance.model('NotificationManagerTest', schema))({ name: 'Manager', email: 'manager@example.test', password: 'password' });
  expect(manager.notificationSettings.toObject()).toEqual(Object.fromEntries(Object.keys(events).map(key => [key, false])));
});

test('only opted-in managers receive separate emails with the property and event details', async () => {
  const context = {
    Manager: { find: jest.fn(() => query([{ _id: 'one', email: 'one@example.test' }, { _id: 'two', email: 'two@example.test' }])) },
    Project: { findById: jest.fn(() => query({ name: 'North property' })) },
    transporter: { sendMail: jest.fn().mockResolvedValue({}) }
  };
  notifyManagers(context, 'maintenanceCompleted', { projectId: 'property-id', recordId: 'request-id', detail: 'Repair <leak>' });
  await flush();
  expect(context.Manager.find).toHaveBeenCalledWith({ 'notificationSettings.maintenanceCompleted': true });
  expect(context.transporter.sendMail).toHaveBeenCalledTimes(2);
  expect(context.transporter.sendMail.mock.calls.map(([mail]) => mail.to)).toEqual(['one@example.test', 'two@example.test']);
  expect(context.transporter.sendMail.mock.calls[0][0]).toMatchObject({
    subject: 'BlueRain notification: Maintenance request completed',
    text: expect.stringContaining('Property: North property\nDetails: Repair <leak>')
  });
  const mail = context.transporter.sendMail.mock.calls[0][0];
  const link = new URL(mail.text.match(/View in BlueRain: (.+)/)[1]);
  expect(link.origin).toBe('https://bluerainrealestate.com');
  expect(link.pathname).toBe('/property-management.html');
  expect(Object.fromEntries(link.searchParams)).toEqual({ notification: 'maintenance', record: 'request-id', property: 'property-id', section: 'maintenance' });
  expect(mail.html).toContain('Repair &lt;leak&gt;');
  expect(mail.html).not.toContain('Repair <leak>');
  expect(mail.html).toContain('View in BlueRain');
});

test('no email or property lookup occurs when nobody opted in', async () => {
  const context = { Manager: { find: jest.fn(() => query([])) }, Project: { findById: jest.fn() }, transporter: { sendMail: jest.fn() } };
  notifyManagers(context, 'taskAdded', { recordId: 'task-id', taskType: 'portfolio-task', detail: 'Task' });
  await flush();
  expect(context.Project.findById).not.toHaveBeenCalled();
  expect(context.transporter.sendMail).not.toHaveBeenCalled();
});

test.each([
  ['taskAdded', 'portfolio-task', 'portfolio-task', null],
  ['taskAdded', 'project-task', 'project-task', null],
  ['maintenanceRequest', null, 'maintenance', 'maintenance'],
  ['maintenanceCompleted', null, 'maintenance', 'maintenance'],
  ['maintenanceSchedule', null, 'schedule', 'maintenance'],
  ['maintenanceOccurrence', null, 'schedule', 'maintenance'],
  ['tenantAdded', null, 'tenant', 'tenants'],
  ['evictionStarted', null, 'eviction', 'evictions'],
  ['paymentRecorded', null, 'payment', 'payments']
])('email for %s links to its %s record', async (event, taskType, target, section) => {
  const context = {
    Manager: { find: () => query([{ _id: 'one', email: 'one@example.test' }]) },
    Project: { findById: () => query({ name: 'Property' }) },
    transporter: { sendMail: jest.fn().mockResolvedValue({}) }
  };
  notifyManagers(context, event, { projectId: 'property-id', recordId: 'record-id', taskType, detail: 'Details' });
  await flush();
  const link = new URL(context.transporter.sendMail.mock.calls[0][0].text.match(/View in BlueRain: (.+)/)[1]);
  expect(link.searchParams.get('notification')).toBe(target);
  expect(link.searchParams.get('record')).toBe('record-id');
  expect(link.searchParams.get('section')).toBe(section);
  expect(link.searchParams.get('property')).toBe(section ? 'property-id' : null);
});

test('a failed delivery is logged without preventing other recipients from receiving their email', async () => {
  const error = jest.spyOn(console, 'error').mockImplementation(() => {});
  const context = {
    Manager: { find: () => query([{ _id: 'one', email: 'one@example.test' }, { _id: 'two', email: 'two@example.test' }]) },
    transporter: { sendMail: jest.fn().mockRejectedValueOnce(new Error('SMTP failed')).mockResolvedValueOnce({}) }
  };
  try {
    notifyManagers(context, 'taskAdded', { recordId: 'task-id', taskType: 'portfolio-task', detail: 'Task' });
    await flush();
    expect(context.transporter.sendMail).toHaveBeenCalledTimes(2);
    expect(error).toHaveBeenCalledWith(expect.stringContaining('manager one'), expect.any(Error));
  } finally { error.mockRestore(); }
});

function settingsApi() {
  const id = String(new mongoose.Types.ObjectId());
  const app = express(); app.use(express.json());
  const Manager = {
    findById: jest.fn(() => query({ notificationSettings: { taskAdded: true } })),
    findByIdAndUpdate: jest.fn((_, update) => query({ notificationSettings: update.$set.notificationSettings }))
  };
  const context = { app, Manager, mongoose, jwt, JWT_SECRET: 'notification-test-secret' };
  Object.assign(context, createAuth(context));
  context.get_api_manager_notification_settings();
  context.put_api_manager_notification_settings();
  return { app, Manager, id, token: jwt.sign({ managerId: id }, context.JWT_SECRET) };
}

test('settings default to off for older accounts and require a manager session', async () => {
  const { app, Manager, token } = settingsApi();
  await request(app).get('/api/manager/notification-settings').expect(401);
  expect(Manager.findById).not.toHaveBeenCalled();
  const result = await request(app).get('/api/manager/notification-settings').set('Authorization', `Bearer ${token}`).expect(200);
  expect(result.body.settings).toEqual(Object.fromEntries(Object.keys(events).map(key => [key, key === 'taskAdded'])));
});

test('settings updates validate all choices and only update the authenticated manager', async () => {
  const { app, Manager, id, token } = settingsApi();
  const settings = Object.fromEntries(Object.keys(events).map(key => [key, key === 'paymentRecorded']));
  await request(app).put('/api/manager/notification-settings').set('Authorization', `Bearer ${token}`).send({ settings: { ...settings, taskAdded: 'true' } }).expect(400);
  await request(app).put('/api/manager/notification-settings').set('Authorization', `Bearer ${token}`).send({ settings: { ...settings, extra: true } }).expect(400);
  expect(Manager.findByIdAndUpdate).not.toHaveBeenCalled();
  const result = await request(app).put('/api/manager/notification-settings').set('Authorization', `Bearer ${token}`).send({ settings }).expect(200);
  expect(result.body.settings).toEqual(settings);
  expect(Manager.findByIdAndUpdate).toHaveBeenCalledWith(id, { $set: { notificationSettings: settings } }, { new: true, runValidators: true });
});
