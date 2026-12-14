'use strict';

const events = {
  taskAdded: 'Task added',
  maintenanceRequest: 'Maintenance request created',
  maintenanceCompleted: 'Maintenance request completed',
  maintenanceSchedule: 'Recurring maintenance schedule created',
  maintenanceOccurrence: 'Recurring maintenance work item created',
  tenantAdded: 'Tenant added',
  evictionStarted: 'Eviction case started',
  paymentRecorded: 'Payment recorded'
};

const targets = {
  maintenanceRequest: ['maintenance', 'maintenance'],
  maintenanceCompleted: ['maintenance', 'maintenance'],
  maintenanceSchedule: ['schedule', 'maintenance'],
  maintenanceOccurrence: ['schedule', 'maintenance'],
  tenantAdded: ['tenant', 'tenants'],
  evictionStarted: ['eviction', 'evictions'],
  paymentRecorded: ['payment', 'payments']
};
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char]);

function notificationUrl(event, { projectId, recordId, taskType }) {
  const [type, section] = event === 'taskAdded'
    ? [taskType, '']
    : targets[event];
  if (!recordId || !type || (event === 'taskAdded' && !['portfolio-task', 'project-task'].includes(type))) {
    throw new Error(`Missing notification target for "${event}"`);
  }
  if (section && !projectId) throw new Error(`Missing property for "${event}" notification`);
  const base = process.env.MANAGER_NOTIFICATION_BASE_URL || 'https://bluerainrealestate.com';
  const url = new URL('/property-management.html', base);
  if (!['https:', 'http:'].includes(url.protocol)) throw new Error('Invalid manager notification base URL');
  url.searchParams.set('notification', type);
  url.searchParams.set('record', String(recordId));
  if (section) {
    url.searchParams.set('property', String(projectId?._id || projectId));
    url.searchParams.set('section', section);
  }
  return url.toString();
}

function notifyManagers(context, event, { projectId, recordId, taskType, detail }) {
  if (!Object.hasOwn(events, event)) throw new Error(`Unknown manager notification event: ${event}`);
  void (async () => {
    const managers = await context.Manager.find({ [`notificationSettings.${event}`]: true })
      .select('_id email').lean();
    if (!managers.length) return;
    const rawProjectId = projectId?._id || projectId;
    const project = rawProjectId
      ? await context.Project.findById(rawProjectId).select('name').lean()
      : null;
    const url = notificationUrl(event, { projectId: rawProjectId, recordId, taskType });
    const property = project?.name || (rawProjectId ? `Property ID: ${rawProjectId}` : 'Portfolio-wide event');
    const text = [
      events[event],
      project?.name ? `Property: ${property}` : property,
      detail ? `Details: ${detail}` : '',
      '',
      `View in BlueRain: ${url}`,
      '',
      'BlueRain Team'
    ].filter((line, index) => line || index === 3).join('\n');
    const html = `<!doctype html><html><body style="margin:0;padding:0;background:#f1f5f9;font-family:Arial,sans-serif;color:#17364a">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f1f5f9"><tr><td align="center" style="padding:32px 16px">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden">
      <tr><td style="background:#0b496a;padding:24px 30px;color:#ffffff;font-size:20px;font-weight:bold">BlueRain <span style="font-size:12px;font-weight:normal;letter-spacing:1px">PROPERTY MANAGEMENT</span></td></tr>
      <tr><td style="padding:32px 30px"><p style="margin:0 0 10px;color:#1380a6;font-size:12px;font-weight:bold;letter-spacing:1px;text-transform:uppercase">Portfolio update</p>
      <h1 style="margin:0 0 20px;font-size:24px;line-height:1.3;color:#12364b">${escapeHtml(events[event])}</h1>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f9fc;border:1px solid #dcebf2;border-radius:10px"><tr><td style="padding:18px">
      <p style="margin:0 0 6px;font-size:12px;color:#628091">PROPERTY</p><p style="margin:0;font-size:16px;font-weight:bold;overflow-wrap:anywhere">${escapeHtml(property)}</p>
      ${detail ? `<p style="margin:16px 0 6px;font-size:12px;color:#628091">DETAILS</p><p style="margin:0;font-size:15px;line-height:1.5;overflow-wrap:anywhere">${escapeHtml(detail)}</p>` : ''}
      </td></tr></table><p style="margin:26px 0 10px"><a href="${escapeHtml(url)}" style="display:inline-block;background:#0879a1;color:#ffffff;text-decoration:none;padding:13px 22px;border-radius:8px;font-weight:bold">View in BlueRain &rarr;</a></p>
      <p style="margin:20px 0 0;color:#6b8493;font-size:12px;line-height:1.5">Sign in to view this update. Manage your email preferences in your manager profile.</p></td></tr>
      <tr><td style="padding:16px 30px;border-top:1px solid #e5eef3;color:#7a929f;font-size:12px">BlueRain Team</td></tr></table></td></tr></table></body></html>`;
    const results = await Promise.allSettled(managers.map(manager => Promise.resolve().then(() => context.transporter.sendMail({
      from: `"BlueRain Team" <${process.env.EMAIL_USER}>`,
      to: manager.email,
      subject: `BlueRain notification: ${events[event]}`,
      text,
      html
    }))));
    results.forEach((result, index) => {
      if (result.status === 'rejected') {
        console.error(`Manager notification "${event}" failed for manager ${managers[index]._id}:`, result.reason);
      }
    });
  })().catch(error => console.error(`Manager notification "${event}" failed:`, error));
}

module.exports = { events, notifyManagers };
