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

function notifyManagers(context, event, { projectId, detail }) {
  if (!Object.hasOwn(events, event)) throw new Error(`Unknown manager notification event: ${event}`);
  void (async () => {
    const managers = await context.Manager.find({ [`notificationSettings.${event}`]: true })
      .select('_id email').lean();
    if (!managers.length) return;
    const rawProjectId = projectId?._id || projectId;
    const project = rawProjectId
      ? await context.Project.findById(rawProjectId).select('name').lean()
      : null;
    const text = [
      events[event],
      project?.name ? `Property: ${project.name}` : rawProjectId ? `Property ID: ${rawProjectId}` : 'Portfolio-wide event',
      detail ? `Details: ${detail}` : '',
      '',
      'Manage these emails in your manager profile notification settings.'
    ].filter((line, index) => line || index === 3).join('\n');
    const results = await Promise.allSettled(managers.map(manager => Promise.resolve().then(() => context.transporter.sendMail({
      from: `"BESF Team" <${process.env.EMAIL_USER}>`,
      to: manager.email,
      subject: `BESF notification: ${events[event]}`,
      text
    }))));
    results.forEach((result, index) => {
      if (result.status === 'rejected') {
        console.error(`Manager notification "${event}" failed for manager ${managers[index]._id}:`, result.reason);
      }
    });
  })().catch(error => console.error(`Manager notification "${event}" failed:`, error));
}

module.exports = { events, notifyManagers };
