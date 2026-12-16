// Property management: maintenance requests.
// Classic script: declarations share the page scope; startup runs in property-management.js.

let maintenanceManagerSignIn = null;

function getMaintenanceViewToggleMeta(isListView) {
    return {
        iconClass: isListView ? 'fas fa-th-large' : 'fas fa-list',
        label: isListView ? 'Card View' : 'List View',
        title: isListView ? 'Switch to card view' : 'Switch to list view'
    };
}

function updatePropertyMaintenanceViewToggle() {
    const button = document.getElementById('toggleScheduleViewBtn');
    const icon = document.getElementById('scheduleViewIcon');
    const label = document.getElementById('scheduleViewLabel');
    if (!button || !icon || !label) return;
    const isListView = currentMaintenanceTab === 'schedules' ? scheduleListView : maintenanceRequestListView;
    const meta = getMaintenanceViewToggleMeta(isListView);
    icon.className = meta.iconClass;
    label.textContent = meta.label;
    button.title = meta.title;
    button.setAttribute('aria-label', meta.title);
}

function getPropertyMaintenanceFilterTab(tabName = currentMaintenanceTab) {
    return tabName === 'schedules' ? 'schedules' : 'requests';
}

function getPropertyMaintenanceFilterState(tabName = currentMaintenanceTab) {
    const key = getPropertyMaintenanceFilterTab(tabName);
    if (!state.propertyMaintenanceFilters) {
        state.propertyMaintenanceFilters = {
            requests: { query: '', status: '', unit: '' },
            schedules: { query: '', status: '', unit: '' }
        };
    }
    if (!state.propertyMaintenanceFilters[key]) {
        state.propertyMaintenanceFilters[key] = { query: '', status: '', unit: '' };
    }
    return state.propertyMaintenanceFilters[key];
}

function presetPropertyMaintenanceStatusFilters(requestsStatus = 'in-progress', schedulesStatus = '') {
    getPropertyMaintenanceFilterState('requests').status = requestsStatus;
    getPropertyMaintenanceFilterState('schedules').status = schedulesStatus;
}

function getPropertyMaintenanceUnitOption(item, tabName = currentMaintenanceTab) {
    if (!item) return ['', 'No unit assigned'];
    if (tabName === 'schedules') {
        if (item.unitId && typeof item.unitId === 'object' && item.unitId._id) {
            return [String(item.unitId._id), `Unit ${item.unitId.number || '—'}`];
        }
        if (item.unitId) {
            const unitObj = (state.units || []).find(u => String(u._id) === String(item.unitId));
            return [String(item.unitId), unitObj?.number ? `Unit ${unitObj.number}` : `Unit ${item.unitId}`];
        }
        return ['', 'No unit assigned'];
    }
    const unit = typeof item.unitId === 'object' ? item.unitId : (state.units || []).find(u => String(u._id) === String(item.unitId));
    if (!unit) return ['', 'No unit assigned'];
    return [String(unit._id || item.unitId), `Unit ${unit.number || '—'}`];
}

function getPropertyMaintenanceStatusValue(item, tabName = currentMaintenanceTab) {
    const rawStatus = String(item?.status || 'pending').toLowerCase();
    if (tabName === 'schedules') {
        return rawStatus;
    }
    return ['pending', 'in-progress'].includes(rawStatus) ? 'in-progress' : rawStatus;
}

function getPropertyMaintenanceStatusLabel(status, tabName = currentMaintenanceTab) {
    if (tabName === 'schedules') {
        return getRecurringMaintenanceStatusLabel(status);
    }
    if (status === 'in-progress') return 'In Progress';
    if (status === 'completed') return 'Completed';
    if (status === 'closed') return 'Closed';
    return String(status || 'pending').charAt(0).toUpperCase() + String(status || 'pending').slice(1);
}

function parseMaintenanceSearch(value) {
    const text = String(value || '').trim();
    const prefix = /^(property|vendor):\s*/i.exec(text);
    return { field: prefix ? prefix[1].toLowerCase() : '', term: text.slice(prefix?.[0].length || 0).trim() };
}

function maintenanceSearchNames(item, propertyFallback) {
    const propertyId = item.projectId?._id || item.projectId;
    const property = item.projectId?.name || (state.properties || []).find(p => String(p._id) === String(propertyId))?.name || propertyFallback || '';
    const vendor = item.assignedVendor?.name || getMaintenanceVendorDisplayName(getMaintenanceVendorId(item)) || item.assignedTo || '';
    return { property, vendor };
}

function getPropertyMaintenanceSearchText(item, tabName = currentMaintenanceTab, field = '') {
    const names = maintenanceSearchNames(item, state.currentProperty?.name);
    if (field) return names[field].toLowerCase();
    const [unitKey, unitLabel] = getPropertyMaintenanceUnitOption(item, tabName);
    const statusLabel = getPropertyMaintenanceStatusLabel(getPropertyMaintenanceStatusValue(item, tabName), tabName);
    return [
        item?.title || item?.issue || '',
        item?.description || '',
        unitKey,
        unitLabel,
        statusLabel,
        item?.status || '',
        item?.priority || '',
        names.property,
        names.vendor,
        item.assignedTo || '',
        tabName === 'requests' ? getMaintenanceVendorLabel(item) : ''
    ].join(' ').toLowerCase();
}

function getFilteredPropertyMaintenanceItems(tabName = currentMaintenanceTab) {
    const key = getPropertyMaintenanceFilterTab(tabName);
    const filters = getPropertyMaintenanceFilterState(key);
    const items = key === 'schedules' ? (state.maintenanceSchedules || []) : (state.maintenanceRequests || []);
    const { field, term } = parseMaintenanceSearch(filters.query);
    const query = term.toLowerCase();
    return items.filter(item => {
        if (filters.status) {
            const matches = key === 'schedules' ? window.RecurringMaintenanceHistory.matchesStatusFilter(item, filters.status)
                : getPropertyMaintenanceStatusValue(item, key) === filters.status;
            if (!matches) return false;
        }
        if (filters.unit) {
            const [unitKey] = getPropertyMaintenanceUnitOption(item, key);
            if (String(unitKey || '') !== String(filters.unit)) return false;
        }
        if (query && !getPropertyMaintenanceSearchText(item, key, field).includes(query)) return false;
        return true;
    });
}

function getPortfolioMaintenanceFilterState(type = state.portfolioMaintenanceType || 'request') {
    const key = type === 'recurring' ? 'recurring' : 'request';
    if (!state.portfolioMaintenanceFilters) {
        state.portfolioMaintenanceFilters = {
            request: { status: 'in-progress' },
            recurring: { status: 'pending' }
        };
    }
    if (!state.portfolioMaintenanceFilters[key]) {
        state.portfolioMaintenanceFilters[key] = { status: key === 'recurring' ? 'pending' : 'in-progress' };
    }
    return state.portfolioMaintenanceFilters[key];
}

function presetPortfolioMaintenanceStatusFilters(requestStatus = 'in-progress', recurringStatus = 'pending') {
    getPortfolioMaintenanceFilterState('request').status = requestStatus;
    getPortfolioMaintenanceFilterState('recurring').status = recurringStatus;
}

function getPortfolioMaintenanceStatusValue(item, type = state.portfolioMaintenanceType || 'request') {
    const rawStatus = String(item?.status || 'pending').toLowerCase();
    if (type === 'recurring') {
        return rawStatus;
    }
    return ['pending', 'in-progress'].includes(rawStatus) ? 'in-progress' : rawStatus;
}

function getPortfolioMaintenanceStatusLabel(status, type = state.portfolioMaintenanceType || 'request') {
    if (type === 'recurring') {
        return getRecurringMaintenanceStatusLabel(status);
    }
    if (status === 'in-progress') return 'In Progress';
    if (status === 'completed') return 'Completed';
    if (status === 'closed') return 'Closed';
    return String(status || 'pending').charAt(0).toUpperCase() + String(status || 'pending').slice(1);
}

function renderPortfolioMaintenanceWorkspaceFilter(filterElement, items, type = state.portfolioMaintenanceType || 'request') {
    if (!filterElement) return '';
    const filterState = getPortfolioMaintenanceFilterState(type);
    const shouldUseDefaultStatus = !!state.portfolioMaintenanceUseDefaultStatus;
    if (!shouldUseDefaultStatus) {
        const domValue = filterElement.value === 'all' ? '' : String(filterElement.value || '').trim();
        filterState.status = domValue;
    }
    state.portfolioMaintenanceUseDefaultStatus = false;
    const statuses = Array.from(new Set((items || []).map(item => getPortfolioMaintenanceStatusValue(item, type)).filter(Boolean)));
    const preferredStatuses = type === 'recurring'
        ? ['in-progress', 'pending', 'completed', 'awaiting-qc']
        : ['in-progress', 'completed', 'closed'];
    const orderedStatuses = [
        ...preferredStatuses,
        ...statuses.filter(value => !preferredStatuses.includes(value)).sort()
    ];
    if (filterState.status && !orderedStatuses.includes(filterState.status)) {
        filterState.status = orderedStatuses.includes('in-progress') ? 'in-progress' : '';
    }
    filterElement.innerHTML = `<option value="">All statuses</option>${orderedStatuses.map(status => `<option value="${status}" ${filterState.status === status ? 'selected' : ''}>${getPortfolioMaintenanceStatusLabel(status, type)}</option>`).join('')}`;
    filterElement.value = filterState.status || '';
    return filterState.status || '';
}

function renderPropertyMaintenanceFilterBar() {
    const searchInput = document.getElementById('propertyMaintenanceSearchBar');
    const statusSelect = document.getElementById('propertyMaintenanceStatusFilter');
    const unitSelect = document.getElementById('propertyMaintenanceUnitFilter');
    if (!searchInput || !statusSelect || !unitSelect) return;
    const tabName = getPropertyMaintenanceFilterTab();
    const filters = getPropertyMaintenanceFilterState(tabName);
    const items = tabName === 'schedules' ? (state.maintenanceSchedules || []) : (state.maintenanceRequests || []);
    const statuses = Array.from(new Set(items.map(item => getPropertyMaintenanceStatusValue(item, tabName)).filter(Boolean)));
    const preferredStatuses = tabName === 'schedules'
        ? ['in-progress', 'pending', 'completed']
        : ['in-progress', 'completed', 'closed'];
    const orderedStatuses = [...preferredStatuses.filter(value => statuses.includes(value)), ...statuses.filter(value => !preferredStatuses.includes(value)).sort()];
    if (tabName === 'schedules') orderedStatuses.push('awaiting-qc');
    const unitOptions = Array.from(new Map(items.map(item => getPropertyMaintenanceUnitOption(item, tabName)).filter(([key]) => key)).entries()).map(([key, label]) => [key, label]).sort((a, b) => String(a[1]).localeCompare(String(b[1])));
    searchInput.placeholder = 'Search title, property, vendor, unit or status';
    searchInput.title = 'Type a name, or narrow your search with property: or vendor:';
    searchInput.value = filters.query || '';
    statusSelect.innerHTML = `<option value="">All statuses</option>${orderedStatuses.map(status => `<option value="${status}" ${filters.status === status ? 'selected' : ''}>${getPropertyMaintenanceStatusLabel(status, tabName)}</option>`).join('')}`;
    unitSelect.innerHTML = `<option value="">All units</option>${unitOptions.map(([key, label]) => `<option value="${key}" ${filters.unit === key ? 'selected' : ''}>${label}</option>`).join('')}`;
}

function applyPropertyMaintenanceFilters() {
    renderPropertyMaintenanceFilterBar();
    if (currentMaintenanceTab === 'schedules') {
        const filteredSchedules = getFilteredPropertyMaintenanceItems('schedules');
        if (scheduleListView) renderMaintenanceSchedulesList(filteredSchedules);
        else renderMaintenanceSchedules(filteredSchedules);
        if (document.getElementById('recurringCalendarContainer')?.style.display === 'block') renderActiveMaintenanceCalendar();
    } else {
        const filteredRequests = getFilteredPropertyMaintenanceItems('requests');
        if (maintenanceRequestListView) renderMaintenanceRequestsList(filteredRequests);
        else renderMaintenanceRequests(filteredRequests);
    }
}

function refreshPropertyMaintenanceView(options = {}) {
    applyPropertyMaintenanceFilters();
    updatePropertyMaintenanceViewToggle();
    updateMaintenanceTabBadge();
    renderWorkspaceSidebar();
}

function initializePropertyMaintenanceFilterBar() {
    const searchInput = document.getElementById('propertyMaintenanceSearchBar');
    const statusSelect = document.getElementById('propertyMaintenanceStatusFilter');
    const unitSelect = document.getElementById('propertyMaintenanceUnitFilter');
    const clearButton = document.getElementById('clearPropertyMaintenanceFiltersBtn');
    if (!searchInput || !statusSelect || !unitSelect || !clearButton || searchInput.dataset.bound === 'true') return;
    const updateFilters = () => {
        const filters = getPropertyMaintenanceFilterState();
        filters.query = searchInput.value || '';
        filters.status = statusSelect.value || '';
        filters.unit = unitSelect.value || '';
        applyPropertyMaintenanceFilters();
    };
    searchInput.addEventListener('input', updateFilters);
    statusSelect.addEventListener('change', updateFilters);
    unitSelect.addEventListener('change', updateFilters);
    clearButton.addEventListener('click', () => {
        const filters = getPropertyMaintenanceFilterState();
        filters.query = '';
        filters.status = '';
        filters.unit = '';
        applyPropertyMaintenanceFilters();
    });
    searchInput.dataset.bound = 'true';
    renderPropertyMaintenanceFilterBar();
}

// Maintenance Request Management
async function handleAddMaintenance(event) {
    event.preventDefault();

    const formEl = event.target;
    const propertySelect = document.getElementById('maintenanceProperty');
    let projectId = '';
    if (propertySelect && propertySelect.value) {
        projectId = propertySelect.value;
    } else if (state.currentProperty && state.currentProperty._id) {
        projectId = state.currentProperty._id;
    }

    if (!projectId) {
        showNotification('Please select a property first', 'error');
        return;
    }

    const photosInput = document.getElementById('maintenancePhotos');
    const preview = document.getElementById('maintenancePhotosPreview');
    if (MaintenanceMedia.isBusy()) { showNotification('Wait for the photo uploads to finish.', 'info'); return; }
    const hasPhotos = photosInput && photosInput.files && photosInput.files.length;
    // If photos were uploaded earlier as temp, they are stored in form dataset
    const tempPhotosPaths = (event.target.dataset.tempPhotosPaths ? JSON.parse(event.target.dataset.tempPhotosPaths) : []);
    let response;
    showLoader();
    try {
        if (tempPhotosPaths.length) {
            const formData = new FormData();
            formData.append('title', document.getElementById('maintenanceTitle').value.trim());
            formData.append('description', document.getElementById('maintenanceDescription').value.trim());
            formData.append('priority', document.getElementById('maintenancePriority').value);
            formData.append('workflowStage', document.getElementById('maintenanceWorkflowStage').value);
            formData.append('unitId', document.getElementById('maintenanceUnit').value);
            formData.append('assignedVendor', document.getElementById('maintenanceVendor').value);
            formData.append('scheduledFor', document.getElementById('maintenanceScheduledFor').value);
            formData.append('cost', document.getElementById('maintenanceCost').value);
            formData.append('accessNotes', document.getElementById('maintenanceAccessNotes').value.trim());
            formData.append('status', 'pending');
            formData.append('tempPhotosPaths', JSON.stringify(tempPhotosPaths));
            response = await fetch(`${API_URL}/properties/${projectId}/maintenance`, {
                method: 'POST',
                body: formData
            });
        } else {
            const maintenanceData = {
                title: document.getElementById('maintenanceTitle').value.trim(),
                description: document.getElementById('maintenanceDescription').value.trim(),
                priority: document.getElementById('maintenancePriority').value,
                workflowStage: document.getElementById('maintenanceWorkflowStage').value,
                unitId: document.getElementById('maintenanceUnit').value,
                assignedVendor: document.getElementById('maintenanceVendor').value,
                scheduledFor: document.getElementById('maintenanceScheduledFor').value,
                cost: document.getElementById('maintenanceCost').value,
                accessNotes: document.getElementById('maintenanceAccessNotes').value.trim(),
                status: 'pending'
            };
            response = await fetch(`${API_URL}/properties/${projectId}/maintenance`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(maintenanceData)
            });
        }

        if (!response.ok) {
            const error = await response.json();
            throw new Error(error.message || 'Failed to create maintenance request');
        }

        // Reset form before loading new data
        event.target.reset();
        event.target.dataset.tempPhotosPaths = JSON.stringify([]);
        if (preview) preview.innerHTML = '';
        closeModal('addMaintenanceModal');
        
        const ctx = formEl && formEl.dataset ? formEl.dataset.context || '' : '';
        if (ctx === 'portfolio') {
            try {
                await renderPortfolioOverview();
                renderPortfolioDetails('maintenance');
            } catch (e) {
                console.warn('Error refreshing portfolio maintenance after new request:', e);
            }
        } else {
            invalidateCache('maintenance');
            await refreshContent('maintenance');
        }
        showNotification('Maintenance request created successfully', 'success');
        

    } catch (error) {
        console.error('Error creating maintenance request:', error);
        showNotification(error.message || 'Error creating maintenance request', 'error');
            } finally {
        hideLoader();
    }
}

function updateMaintenanceTabBadge() {
    const badge = document.getElementById('maintenancePendingBadge');
    const pendingCount = state.maintenanceRequests.filter(r =>
        r.status === 'pending' || r.status === 'in-progress'
    ).length;
    if (pendingCount > 0) {
        badge.textContent = pendingCount > 9 ? '9+' : pendingCount;
        badge.style.display = '';
    } else {
        badge.style.display = 'none';
    }
}

async function loadMaintenanceRequests(propertyId, force = false) {
    try {
        const response = await fetch(`${API_URL}/properties/${propertyId}/maintenance${force ? `?_=${Date.now()}` : ''}`);
        if (!response.ok) throw new Error('Failed to fetch maintenance requests');

        const requests = await response.json();
        try {
            await loadMaintenanceVendors();
        } catch (vendorError) {
            console.warn('Error loading vendors for maintenance requests:', vendorError);
        }
        state.maintenanceRequests = requests;
        propertyMaintenancePhotoHydrationStarted = false;
        propertyMaintenancePhotoHydrationComplete = false;
        console.log('Loaded maintenance requests:', state.maintenanceRequests);
        renderPropertyMaintenanceFilterBar();
        applyPropertyMaintenanceFilters();
        if (currentMaintenanceTab === 'requests' && document.getElementById('recurringCalendarContainer')?.style.display === 'block') {
            renderActiveMaintenanceCalendar();
        }
        updatePropertyMaintenanceViewToggle();
        updateMaintenanceTabBadge();
    } catch (error) {
        console.error('Error loading maintenance requests:', error);
        showNotification('Error loading maintenance requests', 'error');
    }
}

function openMaintenancePhotoUpload(requestId, source = 'property') {
    const items = source === 'portfolio' ? state.portfolioMaintenance : state.maintenanceRequests;
    const request = (items || []).find(item => String(item._id) === String(requestId));
    const projectId = portfolioPropertyId(request) || (source === 'property' ? state.currentProperty?._id : '');
    if (!request || !projectId) { showNotification('Could not find the property for this request', 'error'); return; }
    state.maintenancePhotoUploads = state.maintenancePhotoUploads || {};
    if (state.maintenancePhotoUploads[requestId]) { showNotification('Photos are already uploading for this request', 'info'); return; }
    const input = document.createElement('input');
    input.type = 'file'; input.accept = 'image/*'; input.multiple = true;
    input.onchange = async () => {
        const files = Array.from(input.files || []);
        if (!files.length) return;
        if (files.length > 10) { showNotification('Select up to 10 photos at a time', 'error'); return; }
        if (files.some(file => file.type && !file.type.startsWith('image/'))) { showNotification('Please select image files only', 'error'); return; }
        if (state.maintenancePhotoUploads[requestId]) return;
        state.maintenancePhotoUploads[requestId] = true;
        showNotification('Uploading photos…', 'info');
        try {
            const body = new FormData();
            files.forEach(file => body.append('photos', file));
            const response = await MaintenanceMedia.upload(`${API_URL}/properties/${encodeURIComponent(projectId)}/maintenance/${encodeURIComponent(requestId)}`, { method:'PUT', body }, Array.from(document.querySelectorAll('[data-maint-photo-upload]')).find(node => node.dataset.requestId === String(requestId) && node.dataset.source === source));
            if (!response.ok) throw new Error('Could not upload photos. Please try again.');
            const updated = await response.json();
            // Preserve populated unit/vendor objects used by the cards.
            [state.maintenanceRequests, state.portfolioMaintenance].forEach(list => (list || []).forEach(item => {
                if (String(item._id) !== String(requestId)) return;
                if (Array.isArray(updated.photos)) item.photos = updated.photos;
                if (Array.isArray(updated.afterPhotos)) item.afterPhotos = updated.afterPhotos;
                if (updated.updatedAt) item.updatedAt = updated.updatedAt;
            }));
            invalidateCache('maintenance');
            if (source === 'portfolio' && state.portfolioWorkspaceMode === 'maintenance') {
                renderUnifiedPortfolioWorkspace(false);
                scheduleMaintenancePhotoHydration('portfolio');
            } else if (source === 'property' && String(state.currentProperty?._id) === String(projectId) && state.currentTab === 'maintenance') {
                applyPropertyMaintenanceFilters();
                scheduleMaintenancePhotoHydration('property');
            }
            showNotification(`${files.length} photo${files.length === 1 ? '' : 's'} uploaded`, 'success');
        } catch (error) { showNotification(error.message || 'Could not upload photos', 'error'); }
        finally { delete state.maintenancePhotoUploads[requestId]; }
    };
    input.click();
}

function renderMaintenancePhotoGallery(request, source = 'property') {
    const beforePhotos = Array.isArray(request?.photos) ? request.photos : [];
    const afterPhotos = Array.isArray(request?.afterPhotos) ? request.afterPhotos : [];

    const requestId = String(request?._id || '').trim();
    const deferPhotos = shouldDeferMaintenancePhotos(source);

    const uploadAction = requestId ? `<button type="button" class="overview-row-action" onclick="event.stopPropagation();openMaintenancePhotoUpload(decodeURIComponent('${encodeURIComponent(requestId)}'),'${source}')"><i class="fas fa-camera" aria-hidden="true"></i> + Upload photos</button>` : '';
    return `
        <div data-maint-photo-upload="true" data-request-id="${requestId}" data-source="${source}">
            ${uploadAction}
            ${beforePhotos.length || afterPhotos.length ? `
                <div data-maint-photo-gallery="true" data-request-id="${requestId}" data-source="${source}" style="display:grid;gap:0;">
                    ${deferPhotos ? renderMaintenancePhotoGalleryLoadingState(beforePhotos, afterPhotos) : renderMaintenancePhotoGalleryContent(request, source)}
                </div>
            ` : ''}
        </div>
    `;
}

function shouldDeferMaintenancePhotos(source = 'property') {
    if (source === 'portfolio') {
        return !portfolioMaintenancePhotoHydrationComplete && !portfolioMaintenanceListView;
    }

    return !propertyMaintenancePhotoHydrationComplete && !maintenanceRequestListView;
}

function renderMaintenancePhotoGalleryLoadingState(beforePhotos = [], afterPhotos = []) {
    const renderPlaceholder = (photoType, label, count) => `
        <div style="margin-top:8px;">
            <div style="font-size:0.8rem;font-weight:700;letter-spacing:0.02em;text-transform:uppercase;color:${photoType === 'after' ? '#92400e' : '#334155'};margin-bottom:6px;">
                <i class="fas ${photoType === 'after' ? 'fa-flag-checkered' : 'fa-camera'}" style="margin-right:6px;"></i>${label}
            </div>
            <div style="display:flex;align-items:center;gap:10px;min-height:72px;padding:12px;border-radius:10px;background:linear-gradient(180deg, rgba(248,250,252,0.96), rgba(239,246,255,0.92));border:1px solid #dbeafe;">
                <span style="width:22px;height:22px;border:2px solid rgba(14,165,233,0.2);border-top-color:#0ea5e9;border-radius:50%;animation:spin 0.8s linear infinite;flex:0 0 auto;"></span>
                <span style="font-size:0.85rem;color:#475569;font-weight:600;">Loading ${count} ${label.toLowerCase()}...</span>
            </div>
        </div>
    `;

    return [
        beforePhotos.length ? renderPlaceholder('before', 'Request Photos', beforePhotos.length) : '',
        afterPhotos.length ? renderPlaceholder('after', 'After Photos', afterPhotos.length) : ''
    ].join('');
}

function renderMaintenancePhotoGalleryContent(request, source = 'property') {
    const beforePhotos = Array.isArray(request?.photos) ? request.photos : [];
    const afterPhotos = Array.isArray(request?.afterPhotos) ? request.afterPhotos : [];

    const renderThumbs = (photos, photoType, label) => `
        <div style="margin-top:8px;">
            <div style="font-size:0.8rem;font-weight:700;letter-spacing:0.02em;text-transform:uppercase;color:${photoType === 'after' ? '#92400e' : '#334155'};margin-bottom:6px;">
                <i class="fas ${photoType === 'after' ? 'fa-flag-checkered' : 'fa-camera'}" style="margin-right:6px;"></i>${label}
            </div>
            <div class="maintenance-photos" style="display:flex;flex-wrap:wrap;gap:6px;">
                ${photos.slice(0, 6).map((src, idx) => `
                    <div class="photo-thumb maintenance-photo-thumb-loading" style="position:relative;display:inline-flex;align-items:center;justify-content:center;width:64px;height:64px;border-radius:6px;overflow:hidden;box-shadow:0 1px 4px rgba(0,0,0,0.12);cursor:pointer;background:linear-gradient(180deg,#eff6ff,#dbeafe);">
                        <span class="maintenance-photo-thumb-overlay" style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:linear-gradient(180deg, rgba(239,246,255,0.92), rgba(219,234,254,0.88));z-index:1;pointer-events:none;">
                            <span style="width:18px;height:18px;border:2px solid rgba(14,165,233,0.22);border-top-color:#0ea5e9;border-radius:50%;animation:spin 0.8s linear infinite;"></span>
                        </span>
                        <img src="${MaintenanceMedia.preview(src)}" alt="${label} ${idx + 1}" loading="lazy" decoding="async" fetchpriority="low" style="width:100%;height:100%;object-fit:cover;opacity:0;transition:opacity 0.2s ease;" onclick="openMaintenancePhotoViewer('${request._id}', ${idx}, '${source}', '${photoType}')" onload="handlePropertyManagementMaintenancePhotoLoad(this)" onerror="handlePropertyManagementMaintenancePhotoLoad(this)">
                    </div>
                `).join('')}
                ${photos.length > 6 ? `<button type="button" class="btn-secondary" onclick="openMaintenancePhotoViewer('${request._id}', 6, '${source}', '${photoType}')">View all ${photos.length} photos</button>` : ''}
            </div>
        </div>
    `;

    return [
        beforePhotos.length ? renderThumbs(beforePhotos, 'before', 'Request Photos') : '',
        afterPhotos.length ? renderThumbs(afterPhotos, 'after', 'After Photos') : ''
    ].join('');
}

function handlePropertyManagementMaintenancePhotoLoad(imageElement) {
    const thumb = imageElement?.closest('.maintenance-photo-thumb-loading');
    if (!thumb) return;
    const overlay = thumb.querySelector('.maintenance-photo-thumb-overlay');
    if (overlay) overlay.style.display = 'none';
    imageElement.style.opacity = '1';
}

function getMaintenancePhotoSourceItems(source = 'property') {
    return source === 'portfolio' ? (state.portfolioMaintenance || []) : (state.maintenanceRequests || []);
}

function hydrateMaintenancePhotoGalleries(source = 'property', startIndex = 0, batchSize = 3) {
    const galleryNodes = Array.from(document.querySelectorAll(`[data-maint-photo-gallery="true"][data-source="${source}"]`));
    const isPortfolio = source === 'portfolio';

    if (!galleryNodes.length) {
        if (isPortfolio) {
            portfolioMaintenancePhotoHydrationComplete = true;
            portfolioMaintenancePhotoHydrationStarted = false;
        } else {
            propertyMaintenancePhotoHydrationComplete = true;
            propertyMaintenancePhotoHydrationStarted = false;
        }
        return;
    }

    const itemsById = new Map(getMaintenancePhotoSourceItems(source).map(item => [String(item?._id || ''), item]));
    const currentBatch = galleryNodes.slice(startIndex, startIndex + batchSize);
    currentBatch.forEach(node => {
        const requestId = String(node.getAttribute('data-request-id') || '');
        const item = itemsById.get(requestId);
        if (item) {
            node.innerHTML = renderMaintenancePhotoGalleryContent(item, source);
        }
    });

    const nextIndex = startIndex + batchSize;
    if (nextIndex >= galleryNodes.length) {
        if (isPortfolio) {
            portfolioMaintenancePhotoHydrationComplete = true;
            portfolioMaintenancePhotoHydrationStarted = false;
        } else {
            propertyMaintenancePhotoHydrationComplete = true;
            propertyMaintenancePhotoHydrationStarted = false;
        }
        return;
    }

    window.requestAnimationFrame(() => hydrateMaintenancePhotoGalleries(source, nextIndex, batchSize));
}

function scheduleMaintenancePhotoHydration(source = 'property') {
    const isPortfolio = source === 'portfolio';
    const isStarted = isPortfolio ? portfolioMaintenancePhotoHydrationStarted : propertyMaintenancePhotoHydrationStarted;
    const isComplete = isPortfolio ? portfolioMaintenancePhotoHydrationComplete : propertyMaintenancePhotoHydrationComplete;
    const items = getMaintenancePhotoSourceItems(source);

    if (isStarted || isComplete || !Array.isArray(items) || !items.length) {
        return;
    }

    if (isPortfolio) {
        portfolioMaintenancePhotoHydrationStarted = true;
    } else {
        propertyMaintenancePhotoHydrationStarted = true;
    }

    runWhenIdle(() => {
        window.requestAnimationFrame(() => hydrateMaintenancePhotoGalleries(source, 0, 3));
    });
}

function renderMaintenanceRequestsList(requests) {
    requests = propertyRecordPage('maintenanceList', requests || [], applyPropertyMaintenanceFilters, state.highlightMaintenanceId);
  const maintenanceList = document.getElementById('maintenanceList');
  if (!maintenanceList) return;

  if (!requests.length) {
    maintenanceList.innerHTML = `
      <div class="empty-state" style="text-align:center;padding:32px;">
        <i class="fas fa-tools" style="font-size:2.2em;color:#3498db;margin-bottom:12px;"></i>
        <p style="font-size:1.1em;color:#888;">No maintenance requests found.</p>
      </div>
    `;
    return;
  }

  maintenanceList.innerHTML = `
        <div class="maintenance-scroll-table">
            <table class="maintenance-table" style="width:100%;border-collapse:collapse;background:#fff;border-radius:12px;box-shadow:0 2px 8px rgba(44,62,80,0.07);margin-bottom:0;">
        <thead>
          <tr style="background:#f6fafd;">
                        <th style="padding:9px 8px;font-weight:600;color:#2980b9;">Title</th>
                        <th style="padding:9px 8px;font-weight:600;color:#2980b9;">Description</th>
                        <th style="padding:9px 8px;font-weight:600;color:#2980b9;">Priority</th>
                        <th style="padding:9px 8px;font-weight:600;color:#2980b9;">Unit</th>
                                                <th style="padding:9px 8px;font-weight:600;color:#2980b9;">Workflow</th>
                                                <th style="padding:9px 8px;font-weight:600;color:#2980b9;">Assigned</th>
                                                <th style="padding:9px 8px;font-weight:600;color:#2980b9;">Scheduled</th>
                                                <th style="padding:9px 8px;font-weight:600;color:#2980b9;">Cost</th>
                                                <th style="padding:9px 8px;font-weight:600;color:#2980b9;">Status</th>
                        <th style="padding:9px 8px;font-weight:600;color:#2980b9;">Created</th>
                        <th style="padding:9px 8px;font-weight:600;color:#2980b9;">Actions</th>
          </tr>
        </thead>
        <tbody>
                    ${requests.map(request => renderPropertyMaintenanceRequestListRow(request)).join('')}
        </tbody>
      </table>
    </div>
  `;

    // If we navigated here from the global overview, focus the selected request
    focusMaintenanceRequest();
}

// Update the renderMaintenanceRequests function
function renderMaintenanceRequests(requests = getFilteredPropertyMaintenanceItems('requests')) {
    requests = propertyRecordPage('maintenanceList', requests || [], applyPropertyMaintenanceFilters, state.highlightMaintenanceId);
  const maintenanceList = document.getElementById('maintenanceList');
    if (!requests?.length) {
    maintenanceList.innerHTML = `
      <div class="empty-state" style="text-align:center;padding:32px;">
        <i class="fas fa-tools" style="font-size:2.2em;color:#3498db;margin-bottom:12px;"></i>
                <p style="font-size:1em;color:#888;">No maintenance requests match the current filters.</p>
      </div>
    `;
    return;
  }

    maintenanceList.innerHTML = requests.map(request => {
    // Find the associated unit
    const unit = typeof request.unitId === 'object' ? request.unitId : 
      state.units.find(u => u._id === request.unitId);
        const workflowStage = getMaintenanceWorkflowStage(request);
        const workflowLabel = getMaintenanceWorkflowStageLabel(workflowStage);
        const accessNotes = String(request.accessNotes || '').trim();
        const costLabel = formatMaintenanceCost(request.cost, 'Not logged');

    // Format creation date
    const createdDate = new Date(request.createdAt).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });

    // Priority badge
    const priorityBadge = `<span class="badge badge-info" style="background:#fff3cd;color:#856404;padding:2px 10px;border-radius:10px;font-size:0.92em;">
      <i class="fas fa-exclamation-circle"></i> ${request.priority.charAt(0).toUpperCase() + request.priority.slice(1)} Priority
    </span>`;

    // Status badge with icon
    let statusIcon = '<i class="fas fa-clock"></i>';
    if (request.status === 'completed') statusIcon = '<i class="fas fa-check-circle"></i>';
    else if (request.status === 'in-progress') statusIcon = '<i class="fas fa-spinner"></i>';
    const statusBadge = `<span class="status-badge ${request.status}" style="padding:4px 12px;border-radius:15px;font-size:0.82em;font-weight:600;">
      ${statusIcon} ${request.status.charAt(0).toUpperCase() + request.status.slice(1)}
    </span>`;
        const workflowBadge = `<span class="badge badge-info" style="background:#ecfeff;color:#155e75;padding:2px 10px;border-radius:10px;font-size:0.92em;">
            <i class="fas fa-diagram-project"></i> ${workflowLabel}
        </span>`;

    // --- Make description stand out ---
        const descriptionHtml = renderMaintenanceDescriptionPanel(request.description);

        const savingIndicator = getPropertyMaintenanceSavingIndicator(request._id, 'card');
        return `
            <div class="maintenance-card compact-maintenance-card" data-maint-id="${request._id}" style="position:relative;border:1.5px solid #e1e8ed;box-shadow:0 2px 8px rgba(44,62,80,0.07);margin-bottom:12px;font-size:0.93em;border-radius:8px;">
        ${savingIndicator}
        <div class="maintenance-header" style="padding:10px 14px;border-bottom:1px solid #e1e8ed;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
          <div>
            <strong style="font-size:1.08em;color:#2c3e50;"><i class="fas fa-tools" style="color:#217dbb;margin-right:8px;"></i>${request.title}</strong>
            <span style="margin-left:12px;">${priorityBadge}</span>
                        <span style="margin-left:8px;">${workflowBadge}</span>
          </div>
          ${renderMaintenanceActions(`
                        <button onclick="openMaintenanceEstimate('${request._id}', '${state.currentProperty?._id || ''}', 'property')" class="btn-secondary" style="margin-right:6px;">
                            <i class="fas fa-arrow-up-right-from-square"></i> Estimate
                        </button>
            <button onclick="editMaintenance('${request._id}')" class="btn-secondary" style="margin-right:6px;">
              <i class="fas fa-edit"></i> Edit
            </button>
            <button onclick="deleteMaintenance('${request._id}')" class="btn-icon delete-btn" title="Delete Request" style="font-size:0.97em;">
              <i class="fas fa-trash"></i>
            </button>
          `)}
        </div>
        <div class="maintenance-content" style="padding:10px 14px;">
                <div class="compact-maintenance-grid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:10px;align-items:start;">
            <div class="compact-maintenance-panel" style="max-height:400px;overflow-y:auto;padding-right:4px;">
              ${descriptionHtml}
              <div style="margin-bottom:8px;"><strong><i class="fas fa-calendar-alt"></i> Created:</strong> <span style="color:#217dbb;">${createdDate}</span></div>
              <div style="margin-bottom:8px;"><strong><i class="fas fa-dollar-sign"></i> Cost:</strong> <span style="color:#0f172a;">${costLabel}</span></div>
              ${window.RecurringMaintenanceHistory.renderInvoices(request.invoices)}
              <div style="margin-bottom:8px;"><strong><i class="fas fa-info-circle"></i> Status:</strong> ${statusBadge}</div>
                            ${accessNotes ? `<div style="margin-bottom:8px;"><strong><i class="fas fa-key"></i> Access:</strong> <span style="color:#475569;white-space:pre-line;">${accessNotes}</span></div>` : ''}
                            <div style="margin-bottom:8px;"> ${unit ? `<i class="fas fa-door-open"></i> Unit ${unit.number}` : '<span style="color:#888;font-size:0.97em;"><i class="fas fa-door-closed"></i> None</span>'}</div>
                            ${renderMaintenanceInlineEditor(request)}
                            
                            ${renderMaintenancePhotoGallery(request)}
            </div>
                        <div class="maintenance-thread compact-maintenance-thread" style="border:1px solid #e5e7eb;border-radius:10px;padding:10px;background:#f8fafc;display:grid;gap:6px;">
                                <div style="font-weight:700;color:#0f172a;font-size:0.88rem;margin-bottom:6px;"><i class="fas fa-comments" style="color:#2563eb;margin-right:6px;"></i>Maintenance Chat / Updates</div>
                                <div class="maintenance-thread-messages" data-maintenance-updates data-request-id="${request._id}" data-project-id="${state.currentProperty?._id || ''}" style="display:grid;gap:6px;margin-bottom:6px;max-height:220px;overflow-y:auto;padding-right:4px;align-content:start;scrollbar-width: none;">
                                    ${renderMaintenanceUpdates(request)}
                                </div>
                                <form onsubmit="sendManagerMaintenanceMessage(event, '${request._id}')" style="display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px;">
                                    <input name="message" type="text" maxlength="1200" placeholder="Reply to tenant or add office update" style="border:1px solid #cbd5e1;border-radius:8px;padding:7px 9px;background:#fff;">
                                    <button type="submit" class="btn-secondary"><i class="fas fa-paper-plane"></i> Send</button>
                                </form>
                        </div>
          </div>
        </div>
      </div>
    `;
  }).join('');

    // If we navigated here from the global overview, focus the selected request
    focusMaintenanceRequest();
        scheduleMaintenancePhotoHydration('property');
}

function focusMaintenanceRequest() {
    try {
        const targetId = state.highlightMaintenanceId;
        if (!targetId) return;
        const el = document.querySelector(`[data-maint-id="${targetId}"]`);
        if (!el) {
            state.highlightMaintenanceId = null;
            return;
        }
        el.classList.add('maintenance-highlight');
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setTimeout(() => {
            el.classList.remove('maintenance-highlight');
        }, 2200);
        state.highlightMaintenanceId = null;
    } catch (_) {
        state.highlightMaintenanceId = null;
    }
}

function focusMaintenanceSchedule() {
    try {
        const targetId = state.highlightMaintenanceScheduleId;
        if (!targetId) return;
        const el = document.querySelector(`[data-maint-schedule-id="${targetId}"]`);
        if (!el) {
            state.highlightMaintenanceScheduleId = null;
            return;
        }
        el.classList.add('maintenance-highlight');
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setTimeout(() => {
            el.classList.remove('maintenance-highlight');
        }, 2200);
        state.highlightMaintenanceScheduleId = null;
    } catch (_) {
        state.highlightMaintenanceScheduleId = null;
    }
}

async function updateMaintenanceInlineFields(projectId, requestId, payload, options = {}) {
    const { refreshProperty = true, refreshPortfolio = true, refreshOverview = false } = options;
    const response = await managerSessionRequest(`${API_URL}/properties/${projectId}/maintenance/${requestId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
    }, (url, options) => MaintenanceMedia.upload(url, options));
    if (!response.ok) {
        throw new Error('Failed to update maintenance request');
    }
    const updatedRequest = await response.json();

    if (Array.isArray(state.maintenanceRequests)) {
        state.maintenanceRequests = state.maintenanceRequests.map(item =>
            String(item._id) === String(requestId) ? updatedRequest : item
        );
    }
    if (Array.isArray(state.portfolioMaintenance)) {
        state.portfolioMaintenance = state.portfolioMaintenance.map(item =>
            String(item._id) === String(requestId) ? { ...item, ...updatedRequest } : item
        );
    }

    if (refreshProperty && state.currentProperty && String(state.currentProperty._id) === String(projectId)) {
            refreshPropertyMaintenanceView();
    }
    if (refreshPortfolio) {
        try {
            await refreshPortfolioMaintenanceItem(requestId, 'request');
        } catch (error) {
            console.warn('Error refreshing portfolio maintenance after inline update:', error);
        }
    }
    if (refreshOverview) {
        await renderGlobalMaintenanceOverview(false);
    }

    return updatedRequest;
}

// Add before the window exports

async function deleteMaintenance(requestId) {
    await deleteMaintenanceRequestLocally(requestId, state.currentProperty?._id);
}

function openMaintenanceEstimate(requestId, projectId = '', source = 'property') {
    const sourceItems = source === 'portfolio'
        ? (state.portfolioMaintenance || [])
        : (source === 'overview' ? (globalMaintenanceOverviewState.requests || []) : (state.maintenanceRequests || []));
    const request = sourceItems.find(item => String(item._id) === String(requestId));
    const resolvedProjectId = projectId || state.currentProperty?._id || request?.projectId?._id || request?.projectId || '';
    const estimateId = request?.linkedEstimateId || '';
    const lineItemId = request?.linkedEstimateItemId || '';
    if (!resolvedProjectId || !estimateId) {
        showNotification('No linked estimate was found for this maintenance request', 'error');
        return;
    }

    const params = new URLSearchParams({ projectId: String(resolvedProjectId), estimateId: String(estimateId) });
    if (lineItemId) {
        params.set('lineItemId', String(lineItemId));
    }
    window.location.href = `/estimate-edit.html?${params.toString()}`;
}

function getRecurringMaintenanceEstimateLink(schedule, projectId = '') {
    if (!schedule) return null;
    const resolvedProjectId = projectId || schedule.projectId?._id || schedule.projectId || state.currentProperty?._id || '';
    const estimateId = schedule.linkedEstimateId || schedule.estimateId || '';
    const lineItemId = schedule.linkedEstimateItemId || schedule.lineItemId || '';
    if (!resolvedProjectId || !estimateId) return null;
    return {
        projectId: String(resolvedProjectId),
        estimateId: String(estimateId),
        lineItemId: lineItemId ? String(lineItemId) : ''
    };
}

function syncRecurringMaintenanceScheduleState(updatedSchedule) {
    if (!updatedSchedule?._id) return;
    state.maintenanceSchedules = (state.maintenanceSchedules || []).map(item =>
        String(item._id) === String(updatedSchedule._id) ? { ...item, ...updatedSchedule } : item
    );
    state.portfolioRecurringMaintenance = (state.portfolioRecurringMaintenance || []).map(item =>
        String(item._id) === String(updatedSchedule._id) ? { ...item, ...updatedSchedule } : item
    );
    window.lastLoadedSchedules = state.maintenanceSchedules;
}

async function openRecurringMaintenanceEstimate(scheduleId, projectId = '', source = 'property') {
    const sourceItems = source === 'portfolio'
        ? (state.portfolioRecurringMaintenance || [])
        : (source === 'overview' ? (globalMaintenanceOverviewState.schedules || []) : (state.maintenanceSchedules || []));
    let schedule = sourceItems.find(item => String(item._id) === String(scheduleId));
    const resolvedProjectId = projectId || schedule?.projectId?._id || schedule?.projectId || state.currentProperty?._id || '';
    let estimateLink = getRecurringMaintenanceEstimateLink(schedule, resolvedProjectId);
    if (!estimateLink) {
        if (!scheduleId || !resolvedProjectId) {
            showNotification('No linked estimate was found for this recurring maintenance item', 'error');
            return;
        }
        showLoader();
        try {
            const response = await fetch(`${API_URL}/properties/${resolvedProjectId}/maintenance-schedules/${scheduleId}/estimate`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' }
            });
            const result = await response.json().catch(() => ({}));
            if (!response.ok) {
                throw new Error(result.message || 'Failed to create recurring maintenance estimate');
            }
            if (result.schedule) {
                syncRecurringMaintenanceScheduleState(result.schedule);
                schedule = result.schedule;
            }
            estimateLink = getRecurringMaintenanceEstimateLink(schedule, resolvedProjectId) || {
                projectId: String(resolvedProjectId),
                estimateId: String(result.estimateId || ''),
                lineItemId: result.lineItemId ? String(result.lineItemId) : ''
            };
        } catch (error) {
            console.error('Error creating recurring maintenance estimate:', error);
            showNotification(error.message || 'Could not create recurring maintenance estimate', 'error');
            return;
        } finally {
            hideLoader();
        }
    }

    if (!estimateLink?.estimateId) {
        showNotification('No linked estimate was found for this recurring maintenance item', 'error');
        return;
    }

    const params = new URLSearchParams({
        projectId: estimateLink.projectId,
        estimateId: estimateLink.estimateId
    });
    if (estimateLink.lineItemId) {
        params.set('lineItemId', estimateLink.lineItemId);
    }
    window.location.href = `/estimate-edit.html?${params.toString()}`;
}

async function ensureVendorInvitedToProject(vendorId, projectId) {
    const normalizedVendorId = String(vendorId || '').trim();
    const normalizedProjectId = String(projectId || '').trim();
    if (!normalizedVendorId || !normalizedProjectId) return;

    const vendorFallback = window.vendorMap?.[normalizedVendorId]
        || (Array.isArray(state.vendors) ? state.vendors.find(item => String(item?._id || '') === normalizedVendorId) : null)
        || null;
    const vendorResponse = await fetch(`/api/vendors/${normalizedVendorId}`);
    const vendorDetails = vendorResponse.ok ? await vendorResponse.json() : vendorFallback;
    const vendorIsInvited = Array.isArray(vendorDetails?.assignedProjects)
        && vendorDetails.assignedProjects.some((entry) => String(entry?.projectId?._id || entry?.projectId || '') === normalizedProjectId);
    if (vendorIsInvited) return;

    const inviteResponse = await fetch('/api/invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(localStorage.getItem('token') ? { Authorization: `Bearer ${localStorage.getItem('token')}` } : {}) },
        body: JSON.stringify({
            emails: [vendorDetails?.email || vendorFallback?.email || ''],
            role: 'vendor',
            projectId: normalizedProjectId
        })
    });
    if (!inviteResponse.ok) {
        throw new Error('Failed to invite vendor to this project.');
    }
}

async function sendManagerMaintenanceMessage(event, requestId) {
    await postMaintenanceMessage(event, requestId, state.currentProperty?._id);
}

function syncMaintenanceRequestUpdates(projectId, requestId, updates) {
    const updateItems = items => (items || []).map(item =>
        String(item._id) === String(requestId) ? { ...item, updates } : item
    );
    state.maintenanceRequests = updateItems(state.maintenanceRequests);
    state.portfolioMaintenance = updateItems(state.portfolioMaintenance);
    globalMaintenanceOverviewState.requests = updateItems(globalMaintenanceOverviewState.requests);
    invalidateCache('maintenance');
    document.querySelectorAll('[data-maintenance-updates]').forEach(messages => {
        if (messages.dataset.requestId !== String(requestId) || messages.dataset.projectId !== String(projectId)) return;
        const scrollTop = messages.scrollTop;
        const atBottom = messages.scrollHeight - messages.clientHeight - scrollTop < 8;
        messages.innerHTML = renderMaintenanceUpdates({ updates });
        messages.scrollTop = atBottom ? messages.scrollHeight : scrollTop;
    });
}

function reauthenticateMaintenanceManager() {
    if (maintenanceManagerSignIn) return maintenanceManagerSignIn;
    maintenanceManagerSignIn = new Promise((resolve, reject) => {
        const dialog = document.createElement('dialog');
        dialog.className = 'rm-history-dialog';
        dialog.setAttribute('aria-labelledby', 'maintenanceSignInTitle');
        dialog.innerHTML = `<form class="rm-history-form">
            <h3 id="maintenanceSignInTitle">Sign in to continue</h3>
            <p>Your manager session needs to be renewed. Your update will stay here while you sign in.</p>
            <label class="rm-selector">Email<input name="email" type="email" autocomplete="username" required></label>
            <label class="rm-selector">Password<input name="password" type="password" autocomplete="current-password" required></label>
            <label class="rm-save-login"><span><i class="fas fa-key" aria-hidden="true"></i> Save login in this browser</span><input type="checkbox" name="saveLogin" role="switch" aria-describedby="maintenanceSaveLoginHint"><span class="rm-save-login-switch" aria-hidden="true"></span></label>
            <p class="rm-save-login-hint" id="maintenanceSaveLoginHint"></p>
            <div class="rm-error" role="alert"></div>
            <div class="rm-actions"><button type="button" class="btn-secondary" data-cancel>Cancel</button><button type="submit" class="btn-primary">Sign in and retry</button></div>
        </form>`;
        const form = dialog.querySelector('form');
        const email = form.querySelector('[name="email"]');
        const password = form.querySelector('[name="password"]');
        const saveLogin = form.querySelector('[name="saveLogin"]');
        const saveHint = form.querySelector('#maintenanceSaveLoginHint');
        const errorBox = form.querySelector('.rm-error');
        const submit = form.querySelector('[type="submit"]');
        const cancel = form.querySelector('[data-cancel]');
        email.value = localStorage.getItem('managerEmail') || '';
        const credentials = window.isSecureContext && typeof window.PasswordCredential === 'function' && navigator.credentials
            && typeof navigator.credentials.get === 'function' && typeof navigator.credentials.store === 'function'
            ? navigator.credentials : null;
        saveLogin.disabled = !credentials;
        saveLogin.checked = !!credentials && localStorage.getItem('managerSaveLogin') === 'true';
        saveHint.textContent = credentials
            ? 'Your browser controls saved passwords. Turning this off does not delete an existing saved login.'
            : 'This browser cannot use the save switch. Use your browser’s password manager instead.';
        saveLogin.onchange = () => {
            if (!saveLogin.checked) localStorage.removeItem('managerSaveLogin');
        };
        let signingIn = false;
        let authenticated = false;
        let closed = false;
        cancel.onclick = () => dialog.close();
        dialog.addEventListener('cancel', event => { if (signingIn) event.preventDefault(); });
        dialog.addEventListener('close', () => {
            closed = true;
            password.value = '';
            dialog.remove();
            if (!authenticated) reject(new Error('Sign-in cancelled. Your update has not been changed.'));
        });
        form.onsubmit = async event => {
            event.preventDefault();
            if (signingIn || !form.reportValidity()) return;
            signingIn = true;
            submit.disabled = true;
            cancel.disabled = true;
            saveLogin.disabled = true;
            errorBox.textContent = '';
            const signInEmail = email.value.trim();
            const signInPassword = password.value;
            try {
                const response = await fetch(`${API_URL}/manager/signin`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ email: signInEmail, password: signInPassword })
                });
                const data = await response.json();
                if (!response.ok) throw new Error(data.message || 'Could not sign in. Please try again.');
                if (typeof data.token !== 'string' || !data.token || typeof data.managerId !== 'string' || !data.managerId) {
                    throw new Error('Sign-in did not return a valid manager session.');
                }
                localStorage.setItem('token', data.token);
                localStorage.setItem('managerId', data.managerId);
                if (typeof data.managerName === 'string') localStorage.setItem('managerName', data.managerName);
                if (saveLogin.checked && credentials) {
                    try {
                        await credentials.store(new window.PasswordCredential({id: signInEmail, password: signInPassword}));
                        localStorage.setItem('managerSaveLogin', 'true');
                    } catch (error) {
                        localStorage.removeItem('managerSaveLogin');
                        console.warn('Unable to save manager login in browser:', error);
                        showNotification('Signed in, but the browser could not save your login.', 'error');
                    }
                }
                authenticated = true;
                dialog.close();
                resolve(data.token);
            } catch (error) {
                errorBox.textContent = error.message || 'Could not sign in. Please try again.';
            } finally {
                password.value = '';
                signingIn = false;
                submit.disabled = false;
                cancel.disabled = false;
                saveLogin.disabled = !credentials;
            }
        };
        document.body.append(dialog);
        dialog.showModal();
        if (saveLogin.checked) {
            const initialEmail = email.value;
            (async () => {
                try {
                    const saved = await credentials.get({password: true, mediation: 'silent'});
                    if (!closed && !signingIn && saveLogin.checked && !password.value && email.value === initialEmail
                        && saved && typeof saved.id === 'string' && typeof saved.password === 'string'
                        && (!initialEmail || initialEmail.toLowerCase() === saved.id.toLowerCase())) {
                        email.value = saved.id;
                        password.value = saved.password;
                    }
                } catch (error) {
                    console.warn('Unable to retrieve saved manager login:', error);
                    if (!closed && saveLogin.checked && !signingIn) saveHint.textContent = 'Could not retrieve the saved login. Enter it manually or use your browser’s password manager.';
                }
            })();
        }
    }).finally(() => { maintenanceManagerSignIn = null; });
    return maintenanceManagerSignIn;
}

async function managerSessionRequest(url, options, sendRequest = fetch) {
    let token = (localStorage.getItem('token') || '').trim().replace(/^Bearer\s+/i, '');
    let renewedSession = false;
    if (!token) {
        token = await reauthenticateMaintenanceManager();
        renewedSession = true;
    }
    const send = () => sendRequest(url, { ...options, headers: { ...options.headers, Authorization: `Bearer ${token}` } });
    let response = await send();
    if (response.status === 401 && !renewedSession) {
        token = await reauthenticateMaintenanceManager();
        response = await send();
    }
    return response;
}

async function maintenanceMessageRequest(projectId, requestId, method, payload, updateId = '') {
    const endpoint = `${API_URL}/properties/${encodeURIComponent(projectId)}/maintenance/${encodeURIComponent(requestId)}/messages${updateId ? `/${encodeURIComponent(updateId)}` : ''}`;
    const options = { method, headers: { 'Content-Type': 'application/json' }, ...(payload ? { body: JSON.stringify(payload) } : {}) };
    const response = await (method === 'POST' ? fetch(endpoint, options) : managerSessionRequest(endpoint, options));
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || data.error || 'Could not change maintenance update.');
    if (!Array.isArray(data.updates)) throw new Error('The server did not return maintenance updates.');
    syncMaintenanceRequestUpdates(projectId, requestId, data.updates);
}

async function postMaintenanceMessage(event, requestId, projectId) {
    event.preventDefault();
    const form = event.currentTarget;
    if (form.dataset.saving === 'true') return;
    if (!projectId || !requestId) {
        showNotification('Cannot send update: maintenance request context is missing.', 'error');
        return;
    }
    const input = form.querySelector('input[name="message"]');
    const text = (input?.value || '').trim();
    if (!text) {
        showNotification('Type a maintenance update first', 'error');
        return;
    }
    const submit = form.querySelector('button[type="submit"]');
    form.dataset.saving = 'true';
    if (submit) submit.disabled = true;
    try {
        await maintenanceMessageRequest(projectId, requestId, 'POST', {
            text,
            authorName: localStorage.getItem('managerName') || localStorage.getItem('userName') || 'Management'
        });
        if (input.value.trim() === text) input.value = '';
        input.focus({ preventScroll: true });
        showNotification('Maintenance update sent to tenant portal', 'success');
    } catch (error) {
        console.error('Error sending maintenance update:', error);
        showNotification(error.message || 'Error sending maintenance update', 'error');
    } finally {
        delete form.dataset.saving;
        if (submit) submit.disabled = false;
    }
}

function editMaintenanceUpdate(button) {
    const message = button.closest('[data-maintenance-update-id]');
    if (message.dataset.editing === 'true') return;
    const messages = message.closest('[data-maintenance-updates]');
    const original = message.querySelector('.maintenance-update-text');
    const actions = message.querySelector('.maintenance-update-actions');
    const form = document.createElement('form');
    form.className = 'maintenance-update-editor';
    form.innerHTML = '<textarea maxlength="1200" rows="3" required aria-label="Update text"></textarea><div><button type="submit" class="btn-secondary">Save</button><button type="button" class="btn-secondary" data-cancel>Cancel</button></div>';
    const input = form.querySelector('textarea');
    input.value = original.textContent;
    let saving = false;
    const cancel = () => {
        if (saving) return;
        form.replaceWith(original);
        actions.hidden = false;
        delete message.dataset.editing;
        button.focus({ preventScroll: true });
    };
    form.querySelector('[data-cancel]').onclick = cancel;
    form.addEventListener('keydown', event => {
        if (event.key === 'Escape') { event.preventDefault(); cancel(); }
    });
    form.onsubmit = async event => {
        event.preventDefault();
        if (saving) return;
        const text = input.value.trim();
        if (!text || text.length > 1200) {
            showNotification('Enter an update of 1 to 1200 characters.', 'error');
            return;
        }
        saving = true;
        form.querySelectorAll('button, textarea').forEach(field => { field.disabled = true; });
        try {
            await maintenanceMessageRequest(messages.dataset.projectId, messages.dataset.requestId, 'PATCH', { text }, message.dataset.maintenanceUpdateId);
            messages.querySelector(`[data-maintenance-update-id="${message.dataset.maintenanceUpdateId}"] .maintenance-update-action`)?.focus({ preventScroll: true });
            showNotification('Maintenance update saved', 'success');
        } catch (error) {
            console.error('Error editing maintenance update:', error);
            showNotification(error.message || 'Error editing maintenance update', 'error');
        } finally {
            saving = false;
            form.querySelectorAll('button, textarea').forEach(field => { field.disabled = false; });
        }
    };
    message.dataset.editing = 'true';
    actions.hidden = true;
    original.replaceWith(form);
    input.focus({ preventScroll: true });
}

async function deleteMaintenanceUpdate(button) {
    const message = button.closest('[data-maintenance-update-id]');
    if (message.dataset.saving === 'true' || !confirm('Delete this maintenance update?')) return;
    const messages = message.closest('[data-maintenance-updates]');
    message.dataset.saving = 'true';
    const controls = message.querySelectorAll('button');
    controls.forEach(control => { control.disabled = true; });
    try {
        await maintenanceMessageRequest(messages.dataset.projectId, messages.dataset.requestId, 'DELETE', null, message.dataset.maintenanceUpdateId);
        messages.closest('.maintenance-thread')?.querySelector('input[name="message"]')?.focus({ preventScroll: true });
        showNotification('Maintenance update deleted', 'success');
    } catch (error) {
        console.error('Error deleting maintenance update:', error);
        showNotification(error.message || 'Error deleting maintenance update', 'error');
    } finally {
        delete message.dataset.saving;
        controls.forEach(control => { control.disabled = false; });
    }
}

async function editPortfolioMaintenance(requestId, projectId) {
    if (!requestId || !projectId) return;
    try {
        const request = (state.portfolioMaintenance || []).find(item => String(item._id) === String(requestId));
        if (!request) {
            showNotification('Could not find maintenance request', 'error');
            return;
        }
        await editMaintenance(requestId, {
            projectId,
            request,
            source: 'portfolio'
        });
    } catch (error) {
        console.error('Error opening portfolio maintenance request:', error);
        showNotification('Could not open maintenance request', 'error');
    }
}

async function deletePortfolioMaintenance(requestId, projectId) {
    await deleteMaintenanceRequestLocally(requestId, projectId);
}

async function deleteMaintenanceRequestLocally(requestId, projectId) {
    if (!requestId || !projectId) {
        showNotification('Cannot delete maintenance: request context is missing.', 'error');
        return;
    }
    if (!confirm('Are you sure you want to delete this maintenance request?')) {
        return;
    }
    try {
        const response = await fetch(`${API_URL}/properties/${projectId}/maintenance/${requestId}`, {
            method: 'DELETE'
        });
        if (!response.ok) {
            const data = await response.json();
            throw new Error(data.message || 'Failed to delete maintenance request');
        }
        const withoutRequest = items => (items || []).filter(item => String(item._id) !== String(requestId));
        state.maintenanceRequests = withoutRequest(state.maintenanceRequests);
        state.portfolioMaintenance = withoutRequest(state.portfolioMaintenance);
        globalMaintenanceOverviewState.requests = withoutRequest(globalMaintenanceOverviewState.requests);
        invalidateCache('maintenance');
        document.querySelectorAll('[data-maint-id]').forEach(node => {
            if (node.dataset.maintId === String(requestId) && node.dataset.maintSource !== 'recurring') node.remove();
        });
        const propertyList = document.getElementById('maintenanceList');
        if (propertyList && !propertyList.querySelector('[data-maint-id]')) {
            propertyList.innerHTML = '<div class="empty-state"><p>No maintenance requests match the current filters.</p></div>';
        }
        const details = state.currentPortfolioDetailsType === 'maintenance' ? document.getElementById('portfolioDetailsTbody') : null;
        if (details && !details.querySelector('[data-maint-id]')) {
            details.innerHTML = details.tagName === 'TBODY'
                ? '<tr><td colspan="10" class="empty-compact">No maintenance requests match the current filters.</td></tr>'
                : '<div class="empty-compact">No maintenance requests match the current filters.</div>';
        }
        updateMaintenanceTabBadge();
        syncPortfolioMaintenanceOverviewSummary();
        syncPortfolioMaintenanceExecutiveCards();
        refreshPortfolioMaintenanceWorkspaceAfterRemoval();
        void preloadGlobalMaintenanceCount();
        showNotification('Maintenance request deleted successfully', 'success');
    } catch (error) {
        console.error('Error deleting portfolio maintenance request:', error);
        showNotification(error.message || 'Error deleting maintenance request', 'error');
    }
}

async function sendPortfolioMaintenanceMessage(event, requestId, projectId) {
    await postMaintenanceMessage(event, requestId, projectId);
}

async function openPortfolioRecurringMaintenance(scheduleId, projectId) {
    if (!scheduleId || !projectId) return;
    try {
        state.highlightMaintenanceScheduleId = scheduleId;
        await selectProperty(projectId);
        document.querySelector('.tab-btn[data-tab="maintenance"]')?.click();
        document.getElementById('recurringMaintenanceTab')?.click();
    } catch (error) {
        console.error('Error opening recurring maintenance schedule:', error);
        showNotification('Could not open recurring maintenance view', 'error');
    }
}

async function editPortfolioRecurringMaintenance(scheduleId, projectId) {
    if (!scheduleId || !projectId) return;
    try {
        const schedule = (state.portfolioRecurringMaintenance || []).find(item => String(item._id) === String(scheduleId));
        if (!schedule) {
            showNotification('Could not find recurring maintenance schedule', 'error');
            return;
        }
        await editMaintenanceSchedule(scheduleId, {
            projectId,
            schedule,
            source: 'portfolio'
        });
    } catch (error) {
        console.error('Error opening recurring maintenance schedule editor:', error);
        showNotification('Could not open recurring maintenance editor', 'error');
    }
}

function getMaintenanceScheduleUpdateMessage(response, fallback = 'Recurring maintenance updated') {
    return response.headers.get('X-Maintenance-Line-Item-Created') === 'true'
        ? 'Maintenance created and sent to the linked estimate'
        : fallback;
}

async function updatePortfolioRecurringMaintenanceSchedule(scheduleId, projectId, updates = {}, options = {}) {
    const isCurrentProperty = state.currentProperty && String(state.currentProperty._id) === String(projectId);
    const schedule = (isCurrentProperty && (state.maintenanceSchedules || []).find(item => String(item._id) === String(scheduleId)))
        || (state.portfolioRecurringMaintenance || []).find(item => String(item._id) === String(scheduleId));
    if (!schedule || !projectId) {
        throw new Error('Recurring maintenance schedule not found');
    }

    const unitId = schedule.unitId && (schedule.unitId._id || schedule.unitId);
    const assignedVendorId = schedule.assignedVendor && (schedule.assignedVendor._id || schedule.assignedVendor);
    const payload = {
        title: schedule.title || '',
        description: schedule.description || '',
        frequency: schedule.frequency || 'monthly',
        intervalDays: schedule.frequency === 'custom' ? Number(schedule.intervalDays) || null : null,
        startDate: schedule.startDate || '',
        assignedVendor: assignedVendorId || null,
        unitId: unitId || null,
        status: schedule.status || 'pending',
        cost: Number.isFinite(Number(schedule.cost)) ? Number(schedule.cost) : 0,
        expectedNextScheduledDate: schedule.nextScheduledDate,
        ...updates
    };

    const nextAssignedVendorId = String(payload.assignedVendor || '').trim();
    const currentAssignedVendorId = String(assignedVendorId || '').trim();
    if (nextAssignedVendorId && nextAssignedVendorId !== currentAssignedVendorId) {
        await ensureVendorInvitedToProject(nextAssignedVendorId, projectId);
    }

    const response = await fetch(`${API_URL}/properties/${projectId}/maintenance-schedules/${scheduleId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
    });
    if (!response.ok) {
        throw new Error('Failed to update recurring maintenance schedule');
    }

    const updatedSchedule = await response.json();
    state.portfolioRecurringMaintenance = (state.portfolioRecurringMaintenance || []).map(item =>
        String(item._id) === String(scheduleId) ? updatedSchedule : item
    );

    if (isCurrentProperty) {
            state.maintenanceSchedules = (state.maintenanceSchedules || []).map(item =>
                String(item._id) === String(scheduleId) ? updatedSchedule : item
            );
            window.lastLoadedSchedules = state.maintenanceSchedules;
            refreshPropertyMaintenanceView();
    }

    if (options.refreshPortfolio !== false) {
        await refreshPortfolioMaintenanceItem(scheduleId, 'recurring');
    }

    showNotification(getMaintenanceScheduleUpdateMessage(response), 'success');
    return updatedSchedule;
}

async function updateMaintenanceStatus(requestId) {
    try {
        const request = state.maintenanceRequests.find(r => r._id === requestId);
        if (!request) throw new Error('Maintenance request not found');

        // Wait for user to select a status (no loader here)
        const newStatus = await showStatusDialog(request.status);
        if (!newStatus) return; // User cancelled

        showLoader(); // Only show loader for the network request
        const response = await managerSessionRequest(
            `${API_URL}/properties/${state.currentProperty._id}/maintenance/${requestId}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ status: newStatus })
            }
        );

        if (!response.ok) throw new Error('Failed to update maintenance status');
        
    invalidateCache('maintenance');
    await refreshContent('maintenance');
        showNotification('Maintenance status updated successfully', 'success');
    } catch (error) {
        console.error('Error updating maintenance status:', error);
        showNotification('Error updating maintenance status', 'error');
    } finally {
        hideLoader();
    }
}

// Full edit (all fields + photos append)
async function editMaintenance(requestId, options = {}) {
        try {
        const projectId = options.projectId || state.currentProperty?._id;
        const request = options.request || state.maintenanceRequests.find(r => r._id === requestId) || (state.portfolioMaintenance || []).find(r => r._id === requestId);
                if (!request) throw new Error('Maintenance request not found');
        if (!projectId) throw new Error('Property context is required');

                let modal = document.getElementById('editMaintenanceModal');
                if (!modal) {
                        const html = `
                        <div class="modal" id="editMaintenanceModal" style="display:none;">
                            <div class="modal-content">
                                <h2>Edit Maintenance Request</h2>
                                <form id="editMaintenanceForm">
                                    <div class="form-group">
                                        <label>Property</label>
                                        <select id="editMaintenanceProperty" required></select>
                                    </div>
                                    <div class="form-group">
                                        <label>Title</label>
                                        <input type="text" id="editMaintenanceTitle" required>
                                    </div>
                                    <div class="form-group">
                                        <label>Description</label>
                                        <textarea id="editMaintenanceDescription" required style="min-height:110px;"></textarea>
                                    </div>
                                    <div class="form-row">
                                        <div class="form-group">
                                            <label>Priority</label>
                                            <select id="editMaintenancePriority" required>
                                                <option value="urgent">Urgent</option>
                                                <option value="high">High</option>
                                                <option value="medium">Medium</option>
                                                <option value="low">Low</option>
                                            </select>
                                        </div>
                                        <div class="form-group">
                                            <label>Workflow Stage</label>
                                            <select id="editMaintenanceWorkflowStage" required>
                                                <option value="new">New</option>
                                                <option value="scheduled">Scheduled</option>
                                                <option value="waiting">Waiting</option>
                                                <option value="in-progress">In Progress</option>
                                                <option value="completed">Completed</option>
                                                <option value="closed">Closed</option>
                                            </select>
                                        </div>
                                        <div class="form-group">
                                            <label>Unit</label>
                                            <select id="editMaintenanceUnit"><option value="">None</option></select>
                                        </div>
                                    </div>
                                    <div class="form-row">
                                        <div class="form-group">
                                            <label>Status</label>
                                            <select id="editMaintenanceStatus" required>
                                                <option value="pending">Pending</option>
                                                <option value="in-progress">In Progress</option>
                                                <option value="completed">Completed</option>
                                            </select>
                                        </div>
                                        <div class="form-group">
                                            <label>Assign Vendor</label>
                                            <div class="maintenance-vendor-combobox" data-placeholder="Search vendor" data-empty-label="Unassigned" style="position:relative;">
                                                <input type="hidden" id="editMaintenanceVendor" value="">
                                                <input type="text" class="maintenance-vendor-search-input" placeholder="Search vendor" autocomplete="off" spellcheck="false" role="combobox" aria-autocomplete="list" aria-expanded="false" style="width:100%;padding:6px 8px;border-radius:8px;border:1px solid #cbd5e1;color:#0f172a;background:#fff;">
                                                <div class="maintenance-vendor-suggestion-box" hidden style="position:absolute;top:calc(100% + 4px);left:0;right:0;max-height:220px;overflow-y:auto;background:#fff;border:1px solid #cbd5e1;border-radius:10px;box-shadow:0 12px 28px rgba(15,23,42,0.14);z-index:60;padding:4px;"></div>
                                            </div>
                                        </div>
                                        <div class="form-group">
                                            <label>Scheduled For</label>
                                            <input type="datetime-local" id="editMaintenanceScheduledFor">
                                        </div>
                                        <div class="form-group">
                                            <label>Cost</label>
                                            <input type="number" id="editMaintenanceCost" min="0" step="0.01" placeholder="0.00">
                                        </div>
                                    </div>
                                    <div class="form-group">
                                        <label>Access Notes</label>
                                        <textarea id="editMaintenanceAccessNotes" style="min-height:82px;" placeholder="Gate codes, permission to enter, pet instructions, preferred contact window"></textarea>
                                    </div>
                                    <div class="form-group">
                                        <label>Photos (add more)</label>
                                        <input type="file" id="editMaintenancePhotos" multiple accept="image/*">
                                    </div>
                                    <div id="existingMaintenancePhotos" style="display:flex;flex-wrap:wrap;gap:6px;margin:10px 0;"></div>
                                    <div style="font-size:0.82rem;font-weight:700;letter-spacing:0.02em;text-transform:uppercase;color:#92400e;margin:6px 0 4px;">After Photos</div>
                                    <div id="existingMaintenanceAfterPhotos" style="display:flex;flex-wrap:wrap;gap:6px;margin:0 0 10px;"></div>
                                    <div class="modal-buttons">
                                        <button type="button" id="cancelEditMaintenanceBtn" class="btn-secondary">Cancel</button>
                                        <button type="submit" class="btn-primary">Save Changes</button>
                                    </div>
                                </form>
                            </div>
                        </div>`;
                        document.body.insertAdjacentHTML('beforeend', html);
                        modal = document.getElementById('editMaintenanceModal');
                }

                // Populate fields
                document.getElementById('editMaintenanceTitle').value = request.title || '';
                document.getElementById('editMaintenanceDescription').value = request.description || '';
                document.getElementById('editMaintenancePriority').value = request.priority || 'medium';
                document.getElementById('editMaintenanceStatus').value = request.status || 'pending';
                document.getElementById('editMaintenanceWorkflowStage').value = getMaintenanceWorkflowStage(request);
                document.getElementById('editMaintenanceScheduledFor').value = formatMaintenanceDateTimeInput(request.scheduledFor);
                document.getElementById('editMaintenanceCost').value = Number.isFinite(Number(request.cost)) ? Number(request.cost) : '';
                document.getElementById('editMaintenanceAccessNotes').value = request.accessNotes || '';
                const propertySelect = document.getElementById('editMaintenanceProperty');
                propertySelect.innerHTML = (state.properties || []).map(property =>
                    `<option value="${property._id}" ${String(property._id) === String(projectId) ? 'selected' : ''}>${escapeHtml(property.name || 'Property')}</option>`
                ).join('');
                const loadEditMaintenanceUnits = async selectedPropertyId => {
                    const unitSelect = document.getElementById('editMaintenanceUnit');
                    if (!unitSelect) return;
                    unitSelect.disabled = true;
                    unitSelect.innerHTML = '<option value="">Loading units…</option>';
                    try {
                        let units = getUnitsForPropertyId(selectedPropertyId);
                        if (!units.length || String(selectedPropertyId) === String(state.currentProperty?._id)) {
                            const response = await fetch(`${API_URL}/properties/${encodeURIComponent(selectedPropertyId)}/units`);
                            if (!response.ok) throw new Error('Unable to load property units');
                            const data = await response.json();
                            units = data.property?.units || [];
                        }
                        const currentUnitId = String(request.unitId?._id || request.unitId || '');
                        unitSelect.innerHTML = `<option value="">None</option>` + units.map(unit =>
                            `<option value="${unit._id}" ${String(unit._id) === currentUnitId ? 'selected' : ''}>Unit ${escapeHtml(unit.number || '—')}</option>`
                        ).join('');
                    } finally {
                        unitSelect.disabled = false;
                    }
                };
                propertySelect.onchange = () => loadEditMaintenanceUnits(propertySelect.value).catch(error => {
                    showNotification(error.message, 'error');
                });
                const currentAssignedVendorId = request.assignedVendor && (request.assignedVendor._id || request.assignedVendor);
                await populateMaintenanceVendorSelect('editMaintenanceVendor', currentAssignedVendorId, {
                    emptyLabel: 'Unassigned',
                    placeholder: 'Search vendor'
                });

                // Units
                await loadEditMaintenanceUnits(projectId);

                                // Existing photos preview with remove controls
                                const existing = document.getElementById('existingMaintenancePhotos');
                                const existingAfter = document.getElementById('existingMaintenanceAfterPhotos');
                                const photos = request.photos || [];
                                const afterPhotos = request.afterPhotos || [];
                                const thumbStyle = 'position:relative;display:inline-block;width:72px;height:72px;border-radius:6px;overflow:hidden;box-shadow:0 0 4px rgba(0,0,0,0.15);';
                                const closeStyle = 'position:absolute;top:4px;right:4px;width:18px;height:18px;border:none;border-radius:50%;background:rgba(0,0,0,0.65);color:#fff;font-size:12px;line-height:18px;text-align:center;cursor:pointer;';
                                existing.innerHTML = photos.length ? photos.map(p => `
                                    <div class="maint-thumb" data-url="${p}" style="${thumbStyle}">
                                        <img src="${MaintenanceMedia.preview(p)}" loading="lazy" style="width:100%;height:100%;object-fit:cover;">
                                        <button type="button" class="thumb-remove" title="Remove" style="${closeStyle}">×</button>
                                    </div>
                                `).join('') : '<em style="color:#888;">No photos yet.</em>';
                                if (existingAfter) {
                                    existingAfter.innerHTML = afterPhotos.length ? afterPhotos.map((p, idx) => `
                                        <div class="maint-thumb" data-url="${p}" style="${thumbStyle}">
                                            <img src="${MaintenanceMedia.preview(p)}" loading="lazy" alt="After photo ${idx + 1}" style="width:100%;height:100%;object-fit:cover;cursor:pointer;" onclick="openMaintenancePhotoViewer('${request._id}', ${idx}, '${options.source || 'property'}', 'after')">
                                        </div>
                                    `).join('') : '<em style="color:#888;">No after photos yet.</em>';
                                }
                                existing.querySelectorAll('.thumb-remove').forEach(btn => {
                                    btn.addEventListener('click', (e) => {
                                        const wrap = e.currentTarget.closest('.maint-thumb');
                                        const url = wrap?.getAttribute('data-url');
                                        if (!url) return;
                                        if (!confirm('Delete this photo permanently?')) return;
                                        (async () => {
                                            const useItemLoader = options.source === 'portfolio';
                                            try {
                                                if (useItemLoader) {
                                                    setPortfolioMaintenanceItemSaving(requestId, 'request', true);
                                                } else {
                                                    showLoader();
                                                }
                                                const resp = await fetch(`${API_URL}/properties/${projectId}/maintenance/${requestId}/photos`, {
                                                    method: 'DELETE',
                                                    headers: { 'Content-Type': 'application/json' },
                                                    body: JSON.stringify({ url })
                                                });
                                                if (!resp.ok) throw new Error('Failed to delete photo');
                                                wrap.remove();
                                                const idx = (request.photos || []).indexOf(url);
                                                if (idx >= 0) request.photos.splice(idx, 1);
                                                state.portfolioMaintenance = (state.portfolioMaintenance || []).map(item => {
                                                    if (String(item._id) !== String(requestId)) return item;
                                                    return { ...item, photos: (item.photos || []).filter(photoUrl => photoUrl !== url) };
                                                });
                                                showNotification('Photo deleted', 'success');
                                                // Refresh global list so cards reflect changes immediately
                                                try {
                                                    if (state.currentProperty && String(state.currentProperty._id) === String(projectId)) {
                                                        invalidateCache('maintenance');
                                                        await refreshContent('maintenance');
                                                    }
                                                    if (options.source === 'portfolio') {
                                                        await refreshPortfolioMaintenanceItem(requestId, 'request');
                                                    }
                                                } catch {}
                                            } catch (err) {
                                                console.error('Photo delete error:', err);
                                                showNotification(err.message || 'Error deleting photo', 'error');
                                            } finally {
                                                if (useItemLoader) {
                                                    setPortfolioMaintenanceItemSaving(requestId, 'request', false);
                                                } else {
                                                    hideLoader();
                                                }
                                            }
                                        })();
                                    });
                                });

                // Show modal as the shared property drawer
                openModal('editMaintenanceModal');

                document.getElementById('cancelEditMaintenanceBtn').onclick = () => {
                        closeModal('editMaintenanceModal');
                };

                const form = document.getElementById('editMaintenanceForm');
                form.dataset.projectId = projectId;
                form.dataset.source = options.source || 'property';
                form.dataset.tempPhotosPaths = JSON.stringify([]);
                form.onsubmit = async (e) => {
                        e.preventDefault();
                        const useItemLoader = options.source === 'portfolio';
                        if (useItemLoader) {
                            setPortfolioMaintenanceItemSaving(requestId, 'request', true);
                        } else {
                            showLoader();
                        }
                        try {
                                const fd = new FormData();
                                fd.append('title', document.getElementById('editMaintenanceTitle').value.trim());
                                fd.append('description', document.getElementById('editMaintenanceDescription').value.trim());
                                fd.append('projectId', document.getElementById('editMaintenanceProperty').value);
                                fd.append('priority', document.getElementById('editMaintenancePriority').value);
                                fd.append('status', document.getElementById('editMaintenanceStatus').value);
                fd.append('workflowStage', document.getElementById('editMaintenanceWorkflowStage').value);
                                fd.append('unitId', document.getElementById('editMaintenanceUnit').value);
                fd.append('assignedVendor', document.getElementById('editMaintenanceVendor').value);
                fd.append('scheduledFor', document.getElementById('editMaintenanceScheduledFor').value);
                fd.append('cost', document.getElementById('editMaintenanceCost').value);
                fd.append('accessNotes', document.getElementById('editMaintenanceAccessNotes').value.trim());
                                const photoInput = document.getElementById('editMaintenancePhotos');
                                if (photoInput && photoInput.files.length) {
                                        Array.from(photoInput.files).forEach(f => fd.append('photos', f));
                                }
                        // Include any temp-uploaded new photos collected before save
                        const tempNew = form.dataset.tempPhotosPaths ? JSON.parse(form.dataset.tempPhotosPaths) : [];
                        if (tempNew.length) {
                            fd.append('tempPhotosPaths', JSON.stringify(tempNew));
                        }
                                const resp = await managerSessionRequest(`${API_URL}/properties/${projectId}/maintenance/${requestId}`, {
                                        method: 'PUT',
                                        body: fd
                                }, (url, options) => MaintenanceMedia.upload(url, options, form));
                                if (!resp.ok) throw new Error('Failed to update maintenance request');
                                const updatedRequest = await resp.json();
                                closeModal('editMaintenanceModal');
                                state.maintenanceRequests = (state.maintenanceRequests || []).map(item => String(item._id) === String(requestId) ? updatedRequest : item);
                                state.portfolioMaintenance = (state.portfolioMaintenance || []).map(item => String(item._id) === String(requestId) ? updatedRequest : item);
                                const updatedPropertyId = String(updatedRequest.projectId?._id || updatedRequest.projectId || document.getElementById('editMaintenanceProperty')?.value || projectId);
                                if (state.currentProperty && String(state.currentProperty._id) === updatedPropertyId) {
                                        refreshPropertyMaintenanceView();
                                } else if (state.currentProperty && String(state.currentProperty._id) === String(projectId)) {
                                        state.maintenanceRequests = (state.maintenanceRequests || []).filter(item => String(item._id) !== String(requestId));
                                        refreshPropertyMaintenanceView();
                                }
                                if (options.source === 'portfolio') {
                                    invalidatePortfolioPageCache?.('maintenance');
                                    await refreshPortfolioMaintenanceItem(requestId, 'request');
                                }
                                showNotification('Maintenance request updated', 'success');
                        } catch (err) {
                                console.error('Error updating maintenance request:', err);
                                showNotification(err.message || 'Error updating maintenance', 'error');
                        } finally {
                            if (useItemLoader) {
                                setPortfolioMaintenanceItemSaving(requestId, 'request', false);
                            } else {
                                hideLoader();
                            }
                        }
                };
                // Instant temp upload on new photo selection in edit modal
                const editInput = document.getElementById('editMaintenancePhotos');
                // Avoid attaching duplicate listeners if modal reopened
                if (!modal.dataset.photosListenerAttached && editInput) {
                modal.dataset.photosListenerAttached = 'true';
                editInput.addEventListener('change', async function() {
                    if (!this.files || !this.files.length) return;
                    try {
                        const activeForm = document.getElementById('editMaintenanceForm');
                        if (JSON.parse(activeForm?.dataset.tempPhotosPaths || '[]').length + this.files.length > 10) throw new Error('Attach up to 10 new photos before saving this request.');
                        const activeProjectId = activeForm?.dataset.projectId || projectId;
                        if (!activeProjectId) throw new Error('Property context is required');
                        const fd = new FormData();
                        Array.from(this.files).forEach(f => fd.append('photos', f));
                        const resp = await MaintenanceMedia.upload(`${API_URL}/properties/${activeProjectId}/maintenance/temp-photos`, { method: 'POST', body: fd }, document.getElementById('existingMaintenancePhotos'));
                        if (!resp.ok) throw new Error('Failed to upload photos');
                        const data = await resp.json();
                        const current = activeForm?.dataset.tempPhotosPaths ? JSON.parse(activeForm.dataset.tempPhotosPaths) : [];
                        const all = Array.from(new Set(current.concat(data.photos || [])));
                        if (activeForm) {
                            activeForm.dataset.tempPhotosPaths = JSON.stringify(all);
                        }
                        // Render appended previews right in the existing section
                        const existing = document.getElementById('existingMaintenancePhotos');
                        const thumbStyle = 'position:relative;display:inline-block;width:72px;height:72px;border-radius:6px;overflow:hidden;box-shadow:0 0 4px rgba(0,0,0,0.15);';
                        const closeStyle = 'position:absolute;top:4px;right:4px;width:18px;height:18px;border:none;border-radius:50%;background:rgba(0,0,0,0.65);color:#fff;font-size:12px;line-height:18px;text-align:center;cursor:pointer;';
                        (data.photos || []).forEach(url => {
                            // If placeholder text is present, clear it before adding real thumbnails
                            if (existing && existing.textContent && existing.textContent.includes('No photos yet')) {
                                existing.innerHTML = '';
                            }
                            const wrap = document.createElement('div');
                            wrap.className = 'maint-thumb';
                            wrap.setAttribute('data-url', url);
                            wrap.style = thumbStyle;
                            wrap.innerHTML = `<img src="${MaintenanceMedia.preview(url)}" loading="lazy" style="width:100%;height:100%;object-fit:cover;"><button type="button" class="thumb-remove" title="Remove" style="${closeStyle}">×</button>`;
                            existing.appendChild(wrap);
                            wrap.querySelector('.thumb-remove')?.addEventListener('click', (e) => {
                                if (!confirm('Remove this photo from the update?')) return;
                                const currentForm = document.getElementById('editMaintenanceForm');
                                const list = JSON.parse(currentForm?.dataset.tempPhotosPaths || '[]').filter(p => p !== url);
                                if (currentForm) {
                                    currentForm.dataset.tempPhotosPaths = JSON.stringify(list);
                                }
                                wrap.remove();
                                // No server delete required; these are temp files not yet committed if removed
                            });
                        });
                        this.value = '';
                    } catch (err) {
                        console.error('Temp upload error:', err);
                        showNotification(err.message || 'Error uploading photos', 'error');
                    }
                });
                }
        } catch (error) {
                console.error('Error preparing maintenance edit:', error);
                showNotification('Error loading maintenance request for edit', 'error');
        }
}

// Update the showStatusDialog function
function showStatusDialog(currentStatus) {
    return new Promise(resolve => {
        const statuses = [
            { value: 'pending', icon: 'clock', label: 'Pending' },
            { value: 'in-progress', icon: 'tools', label: 'In Progress' },
            { value: 'completed', icon: 'check-circle', label: 'Completed' }
        ];

        const dialog = document.createElement('div');
        dialog.className = 'modal status-dialog';
        
        dialog.innerHTML = `
            <div class="modal-content">
                <h3>Update Maintenance Status</h3>
                <div class="status-options">
                    ${statuses.map(status => `
                        <button class="status-option ${status.value} ${status.value === currentStatus ? 'active' : ''}"
                                onclick="updateStatus('${status.value}')">
                            <i class="fas fa-${status.icon}"></i>
                            ${status.label}
                            ${status.value === currentStatus ? 
                                '<i class="fas fa-check" style="margin-left: auto"></i>' : 
                                ''}
                        </button>
                    `).join('')}
                </div>
                <div class="dialog-footer">
                    <button onclick="cancelStatusUpdate()" class="btn-secondary">
                        <i class="fas fa-times"></i> Cancel
                    </button>
                </div>
            </div>
        `;
        
        document.body.appendChild(dialog);
        dialog.classList.add('property-drawer-open');
        dialog.style.display = 'flex';
        dialog.setAttribute('aria-hidden', 'false');
        document.body.classList.add('property-drawer-lock');

        // Close dialog if clicking outside
        dialog.addEventListener('click', (e) => {
            if (e.target === dialog) {
                cancelStatusUpdate();
            }
        });

        window.updateStatus = (status) => {
            dialog.setAttribute('aria-hidden', 'true');
            document.body.removeChild(dialog);
            document.body.classList.remove('property-drawer-lock');
            delete window.updateStatus;
            delete window.cancelStatusUpdate;
            resolve(status);
        };

        window.cancelStatusUpdate = () => {
            dialog.setAttribute('aria-hidden', 'true');
            document.body.removeChild(dialog);
            document.body.classList.remove('property-drawer-lock');
            delete window.updateStatus;
            delete window.cancelStatusUpdate;
            resolve(null);
        };
    });
}

function focusApplication() {
    try {
        const targetId = state.highlightApplicationId;
        if (!targetId) return;
        const row = document.querySelector(`[data-app-id="${targetId}"]`);
        if (!row) {
            state.highlightApplicationId = null;
            return;
        }
        row.classList.add('application-highlight');
        row.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setTimeout(() => {
            row.classList.remove('application-highlight');
        }, 2200);
        state.highlightApplicationId = null;
    } catch (_) {
        state.highlightApplicationId = null;
    }
}

function initializeMaintenanceScheduleViewToggle() {
        const button = document.getElementById('toggleScheduleViewBtn');
        if (!button || button.dataset.bound === 'true') return;
        button.addEventListener('click', () => {
                if (currentMaintenanceTab === 'schedules') {
                        scheduleListView = !scheduleListView;
                        updatePropertyMaintenanceViewToggle();
            applyPropertyMaintenanceFilters();
                } else {
                        maintenanceRequestListView = !maintenanceRequestListView;
                        updatePropertyMaintenanceViewToggle();
            applyPropertyMaintenanceFilters();
                }
        });
        button.dataset.bound = 'true';
}
