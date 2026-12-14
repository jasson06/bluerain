// Notification links open only known record types and never execute URL content.
function notificationTargetFromUrl() {
    const params = new URLSearchParams(window.location.search);
    if (!params.has('notification')) return null;
    const type = params.get('notification'), id = params.get('record'), property = params.get('property');
    const sections = { maintenance: 'maintenance', schedule: 'maintenance', tenant: 'tenants', payment: 'payments', eviction: 'evictions', 'portfolio-task': '', 'project-task': '' };
    if (!Object.hasOwn(sections, type) || !/^[a-f\d]{24}$/i.test(id || '') || (sections[type] && !/^[a-f\d]{24}$/i.test(property || ''))) {
        throw new Error('This notification link is invalid.');
    }
    return { type, id, property, section: sections[type] };
}

function notificationSignInUrl() {
    const destination = window.location.pathname + window.location.search;
    return '/project-manager-auth.html?returnTo=' + encodeURIComponent(destination);
}

async function ensureNotificationSession() {
    const token = (localStorage.getItem('token') || '').trim();
    if (!token) { window.location.href = notificationSignInUrl(); return false; }
    try {
        const response = await fetch('/api/manager/profile', { headers: { Authorization: `Bearer ${token}` } });
        if (response.status === 401 || response.status === 404) { window.location.href = notificationSignInUrl(); return false; }
        if (!response.ok) throw new Error('Unable to verify your manager session.');
        return true;
    } catch (error) {
        console.error('Unable to verify notification session:', error);
        showNotification('Unable to verify your session. Refresh and try again.', 'error');
        return false;
    }
}

function focusNotificationRecord(target) {
    const element = typeof target === 'string' ? document.querySelector(target) : target;
    if (!element) return false;
    element.classList.add('notification-record-highlight');
    if (!element.hasAttribute('tabindex')) element.setAttribute('tabindex', '-1');
    element.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
    element.focus({ preventScroll: true });
    setTimeout(() => element.classList.remove('notification-record-highlight'), 5000);
    return true;
}

async function openNotificationProjectTask(id) {
    const response = await fetch(`/api/task/${encodeURIComponent(id)}`);
    if (!response.ok) throw new Error('This project task is no longer available.');
    const { task } = await response.json();
    if (!task || !/^[a-f\d]{24}$/i.test(String(task.projectId || ''))) throw new Error('This project task is no longer available.');
    let modal = document.getElementById('notificationTaskModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'notificationTaskModal'; modal.className = 'modal';
        modal.setAttribute('role', 'dialog'); modal.setAttribute('aria-modal', 'true'); modal.setAttribute('aria-labelledby', 'notificationTaskTitle');
        modal.innerHTML = '<div class="modal-content"><div class="modal-header"><h2 id="notificationTaskTitle"></h2><button type="button" class="btn-icon" aria-label="Close">&times;</button></div><p data-task-description></p><p data-task-status></p><a class="btn-primary" data-task-link>Open project task</a></div>';
        document.body.appendChild(modal);
        modal.querySelector('button').addEventListener('click', () => closeModal('notificationTaskModal'));
    }
    modal.querySelector('#notificationTaskTitle').textContent = task.title || 'Project task';
    modal.querySelector('[data-task-description]').textContent = task.description || 'No description provided.';
    modal.querySelector('[data-task-status]').textContent = task.completed ? 'Completed' : 'Not completed';
    modal.querySelector('[data-task-link]').href = `/details/projects/${encodeURIComponent(task.projectId)}?taskId=${encodeURIComponent(id)}#task-details`;
    openModal('notificationTaskModal');
    focusNotificationRecord('#notificationTaskModal .modal-content');
}

async function openNotificationTarget(target) {
    try {
        const { type, id, property, section } = target;
        if (type === 'project-task') {
            await openNotificationProjectTask(id);
        } else if (type === 'portfolio-task') {
            await loadPortfolioTasks(true);
            const task = (state.portfolioTasks || []).find(item => String(item._id) === id);
            if (!task) throw new Error('This task is no longer available.');
            state.portfolioTaskView = task.status === 'completed' ? 'completed' : 'active';
            openGlobalPortfolioTasksDrawer();
            renderPortfolioTasksList();
            const button = document.querySelector(`#portfolioTasksList [data-task-id="${id}"]`);
            if (!button || !focusNotificationRecord(button.closest('.task-flow-item'))) throw new Error('This task could not be displayed.');
        } else {
            if (String(state.currentProperty?._id || '') !== property) throw new Error('This property is no longer available in the workspace.');
            await navigateWorkspaceTab(section, { history: false });
            if (type === 'eviction') {
                await window.openEvictionCase(id, () => navigateWorkspaceTab('evictions'));
                if (!document.querySelector('#evictionCaseWorkspace .ec-error')) focusNotificationRecord('#evictionCaseWorkspace .ec-sticky-navigation');
            } else if (type === 'maintenance' || type === 'schedule') {
                const isSchedule = type === 'schedule';
                const records = isSchedule ? state.maintenanceSchedules : state.maintenanceRequests;
                if (!(records || []).some(item => String(item._id) === id)) throw new Error('This maintenance record is no longer available.');
                Object.assign(getPropertyMaintenanceFilterState(isSchedule ? 'schedules' : 'requests'), { query: '', status: '', unit: '' });
                if (isSchedule) state.highlightMaintenanceScheduleId = id; else state.highlightMaintenanceId = id;
                document.getElementById(isSchedule ? 'recurringMaintenanceTab' : 'maintenanceRequestsTab').click();
                if (!focusNotificationRecord(isSchedule ? `[data-maint-schedule-id="${id}"]` : `[data-maint-id="${id}"]`)) throw new Error('This maintenance record could not be displayed.');
            } else if (type === 'tenant') {
                const tenant = (state.tenants || []).find(item => String(item._id) === id);
                if (!tenant) throw new Error('This tenant is no longer available.');
                state.notificationFocusTenant = id;
                document.getElementById(['terminated', 'expired'].includes(tenant.leaseStatus) ? 'inactiveTenantsTab' : 'activeTenantsTab').click();
                if (!document.querySelector(`[data-notification-tenant="${id}"]`)) throw new Error('This tenant could not be displayed.');
            } else if (type === 'payment') {
                if (!(state.payments || []).some(item => String(item._id) === id)) throw new Error('This payment is no longer available.');
                document.getElementById('paymentPeriodFilter').value = '';
                document.getElementById('paymentSearchBar').value = '';
                window.__accumulatedQuery = '';
                selectPaymentWorkspace('transactions');
                state.notificationFocusPayment = id;
                renderPayments();
                if (!document.querySelector(`[data-notification-payment="${id}"]`)) throw new Error('This payment could not be displayed.');
            }
        }
    } catch (error) {
        console.error('Unable to open notification:', error);
        showNotification(error.message || 'Unable to open this notification.', 'error');
    } finally {
        const url = new URL(window.location.href);
        url.searchParams.delete('notification'); url.searchParams.delete('record');
        history.replaceState(history.state, '', url);
    }
}
