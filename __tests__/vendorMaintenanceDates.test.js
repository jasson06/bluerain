const express = require('express');
const mongoose = require('mongoose');
const request = require('supertest');
const createVendors = require('../server/flows/vendors');
const { getNextScheduledDateForCompletion } = require('../server/flows/maintenance-schedules')({});

test.each([
  ['daily', '2026-03-07T18:00:00Z', '2026-03-06T12:00:00Z', '2026-03-08T17:00:00.000Z'],
  ['weekly', '2026-10-30T12:00:00Z', '2026-11-01T04:30:00Z', '2026-11-07T06:00:00.000Z'],
  ['monthly', '2026-02-01T03:00:00Z', '2026-01-30T12:00:00Z', '2026-03-04T03:00:00.000Z'],
  ['yearly', '2024-02-29T18:00:00Z', '2024-02-20T12:00:00Z', '2025-03-01T18:00:00.000Z']
])('%s recurrence advances from the later Chicago day with calendar rollover', (frequency, nextScheduledDate, completedAt, expected) => {
  expect(getNextScheduledDateForCompletion({ frequency, nextScheduledDate }, completedAt).toISOString()).toBe(expected);
});

test('pending future schedules are scoped to the vendor and need no work item', async () => {
  const vendorId = new mongoose.Types.ObjectId();
  const project = { _id: new mongoose.Types.ObjectId().toString(), name: 'North', address: '12 Oak St' };
  const schedule = {
    _id: 'recurring', title: 'Inspection', description: 'Annual inspection', frequency: 'yearly',
    intervalDays: null, nextScheduledDate: '2099-01-01', cost: 30, projectId: project
  };
  const query = {
    select: jest.fn().mockReturnThis(), populate: jest.fn().mockReturnThis(), sort: jest.fn().mockReturnThis(),
    lean: async () => [schedule]
  };
  const app = express();
  const find = jest.fn(() => query);
  createVendors({ app, mongoose, MaintenanceSchedule: { find } }).get_api_vendors_vendorId_maintenance_schedules();
  const id = vendorId.toString().toUpperCase();
  const result = await request(app).get(`/api/vendors/${id}/maintenance-schedules`).expect(200);
  expect(find).toHaveBeenCalledWith({ assignedVendor: id, status: { $ne: 'completed' } });
  expect(query.populate).toHaveBeenCalledWith('projectId', '_id name address');
  expect(result.body).toEqual({ schedules: [schedule] });
});

test('assigned request items return the appointment or null without enriching unrelated items', async () => {
  const app = express();
  const scheduledFor = '2026-02-04T15:00:00.000Z';
  const items = [
    { _id: 'booked', maintenanceRequestId: 'r1' }, { _id: 'unscheduled', maintenanceRequestId: 'r2' },
    { _id: 'ordinary' }, { _id: 'not-assigned', maintenanceRequestId: 'r3' }
  ];
  const assignedItems = ['booked', 'unscheduled', 'ordinary'].map(itemId => ({
    itemId, projectId: 'project', toObject() { return { ...this }; }
  }));
  const find = jest.fn(() => ({ select: () => ({ lean: async () => [
    { _id: 'r1', scheduledFor }, { _id: 'r2', scheduledFor: null }
  ] }) }));
  createVendors({
    app, Vendor: { findById: async () => ({ assignedItems }) }, Estimate: { find: async () => [{ lineItems: [{ items }] }] },
    MaintenanceRequest: { find }
  }).get_api_vendors_vendorId_assigned_items_projectId();
  const result = await request(app).get('/api/vendors/vendor/assigned-items/project').expect(200);
  expect(find).toHaveBeenCalledWith({ projectId: 'project', assignedVendor: 'vendor', _id: { $in: ['r1', 'r2'] } });
  expect(result.body.items.map(({ itemId }) => itemId)).toEqual(['booked', 'unscheduled', 'ordinary']);
  expect(result.body.items[0].scheduledFor).toBe(scheduledFor);
  expect(result.body.items[1].scheduledFor).toBeNull();
  expect(result.body.items[2]).not.toHaveProperty('scheduledFor');
});
