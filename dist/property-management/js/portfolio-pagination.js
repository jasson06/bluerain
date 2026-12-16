// Server-paginated portfolio loading. This script runs after the existing
// portfolio renderers so it can replace only their data-loading behavior.
(function installPortfolioPagination() {
    if (typeof state === 'undefined') return;

    const legacyRenderOverview = renderPortfolioOverview;
    const legacyRenderExecutive = renderPortfolioExecutiveDashboard;
    const legacyRenderWorkspace = renderUnifiedPortfolioWorkspace;
    const pagedModes = new Set(['properties', 'tenants', 'maintenance', 'applications', 'rent', 'vacant', 'upcoming']);
    const cacheTtl = 30 * 1000;
    let workspaceRequest = 0;

    window.restorePortfolioUrlState = function restorePortfolioUrlState() {
        const params = new URLSearchParams(location.search);
        const validModes = new Set(['properties', 'graphics', 'tenants', 'evictions', 'maintenance', 'applications', 'rent', 'vacant', 'upcoming']);
        const mode = params.get('view');
        state.portfolioWorkspaceMode = validModes.has(mode) ? mode : 'properties';
        state.portfolioMaintenanceType = params.get('type') === 'recurring' ? 'recurring' : 'request';
        state.portfolioApplicationType = params.get('type') === 'invite' ? 'invite' : 'application';
        state.portfolioUnitType = params.get('unitType') === 'vacant' ? 'vacant' : 'all';
        state.portfolioComparisonPage = Math.max(1, Number.parseInt(params.get('page'), 10) || 1);
        state.portfolioRowsPerPage = [10, 15, 25, 50].includes(Number(params.get('limit')))
            ? Number(params.get('limit')) : 15;
        if (/^\d{4}-(0[1-9]|1[0-2])$/.test(params.get('month') || '')) {
            state.portfolioRentMonth = params.get('month');
        }

        const days = Number(params.get('days'));
        if ([30, 60, 90].includes(days)) {
            const upcomingPeriod = document.getElementById('portfolioUpcomingPeriod');
            if (upcomingPeriod) upcomingPeriod.value = String(days);
        }
        const search = document.getElementById('portfolioComparisonSearch');
        if (search) search.value = params.get('q') || '';
        const filter = document.getElementById('portfolioWorkspaceFilter');
        if (filter && params.get('filter')) filter.dataset.restoreValue = params.get('filter');
        const sort = document.getElementById('portfolioComparisonSort');
        if (sort && params.get('sort') && [...sort.options].some(option => option.value === params.get('sort'))) {
            sort.value = params.get('sort');
        }
        if (state.portfolioWorkspaceMode === 'maintenance') {
            const status = params.get('filter');
            presetPortfolioMaintenanceStatusFilters(status && status !== 'awaiting-qc' ? status : 'in-progress', status || 'pending');
        }
    };

    function tableHeaderLabel(row, index) {
        const header = row.closest('table')?.querySelectorAll('thead th')[index];
        return header?.textContent.trim() || '';
    }

    function markCompactRow(row, mode, primaryIndex, secondaryIndexes, statusIndex, summaryIndex, detailIndexes) {
        row.classList.add('portfolio-mobile-summary-row', `portfolio-mobile-summary-${mode}`);
        row.tabIndex = 0;
        if (detailIndexes.length) row.setAttribute('aria-expanded', 'false');
        const cells = [...row.children];
        const selectionCell = cells.find(cell => cell.querySelector('input[type="radio"]'));
        selectionCell?.classList.add('portfolio-mobile-selection');
        cells[primaryIndex]?.classList.add('portfolio-mobile-primary');
        secondaryIndexes.forEach(index => cells[index]?.classList.add('portfolio-mobile-secondary'));
        if (statusIndex != null) cells[statusIndex]?.classList.add('portfolio-mobile-status');
        if (summaryIndex != null) cells[summaryIndex]?.classList.add('portfolio-mobile-summary-value');
        detailIndexes.forEach(index => cells[index]?.classList.add('portfolio-mobile-detail'));
        cells.forEach((cell, index) => {
            if (!cell.dataset.label && cell !== cells[primaryIndex] && index !== summaryIndex && index !== statusIndex) {
                cell.dataset.label = tableHeaderLabel(row, index);
            }
        });
        if (!detailIndexes.length) return;
        const toggle = () => {
            if (window.innerWidth > 900) return;
            const expanded = row.dataset.mobileExpanded !== 'true';
            row.dataset.mobileExpanded = String(expanded);
            row.setAttribute('aria-expanded', String(expanded));
        };
        row.addEventListener('click', event => {
            if (event.target.closest('button,a,input,select,textarea')) return;
            if (window.innerWidth <= 900 && mode === 'applications') {
                event.preventDefault();
                event.stopPropagation();
            }
            toggle();
        }, mode === 'applications');
        row.addEventListener('keydown', event => {
            if (event.target !== row || !['Enter', ' '].includes(event.key)) return;
            if (window.innerWidth > 900) return;
            event.preventDefault();
            if (mode === 'applications') event.stopImmediatePropagation();
            toggle();
        }, mode === 'applications');
    }

    function setupPortfolioCompactMobileRows(mode) {
        const table = document.querySelector('#portfolioComparisonTable .portfolio-performance-table');
        if (!table) return;
        table.classList.add('portfolio-mobile-summary-table');
        if (mode === 'vacant') {
            table.querySelectorAll('tbody tr').forEach(row => markCompactRow(row, mode, 0, [1, 3], 2, 4, [5, 6, 7]));
        } else if (mode === 'upcoming') {
            table.querySelectorAll('tbody tr').forEach(row => markCompactRow(row, mode, 0, [1, 2], 4, 3, []));
        } else if (mode === 'applications') {
            const invite = state.portfolioApplicationType === 'invite';
            table.querySelectorAll('tbody tr').forEach(row => invite
                ? markCompactRow(row, mode, 1, [3, 4], 5, 6, [2, 7, 8, 9])
                : markCompactRow(row, mode, 1, [4, 5], 9, 7, [2, 3, 6, 8, 10]));
        }
    }

    window.setupPortfolioCompactMobileRows = setupPortfolioCompactMobileRows;

    function setPortfolioRentMobileRows() {
        const table = document.querySelector('#portfolioComparisonTable .portfolio-performance-table');
        if (!table) return;
        table.classList.add('portfolio-rent-mobile-table');
        const labels = ['Tenant', 'Property', 'Unit', 'Expected', 'Collected', 'Remaining', 'Status', 'Actions'];
        table.querySelectorAll('tbody tr').forEach(row => {
            row.classList.add('portfolio-rent-row');
            row.setAttribute('aria-expanded', 'false');
            row.tabIndex = 0;
            row.querySelectorAll('td').forEach((cell, index) => {
                if (labels[index]) cell.dataset.label = labels[index];
            });
            const toggle = () => {
                if (window.innerWidth > 900) return;
                const expanded = row.dataset.mobileExpanded !== 'true';
                row.dataset.mobileExpanded = String(expanded);
                row.setAttribute('aria-expanded', String(expanded));
            };
            row.onclick = event => { if (!event.target.closest('button,a,input,select,textarea')) toggle(); };
            row.onkeydown = event => {
                if (window.innerWidth > 900 || event.target !== row || !['Enter', ' '].includes(event.key)) return;
                event.preventDefault();
                toggle();
            };
        });
    }

    function syncPortfolioWorkspaceUrl() {
        const mode = state.portfolioWorkspaceMode || 'properties';
        const url = new URL(location.href);
        url.searchParams.delete('property');
        url.searchParams.delete('panel');
        url.searchParams.set('section', 'portfolio');
        url.searchParams.set('view', mode);
        const type = mode === 'maintenance'
            ? state.portfolioMaintenanceType || 'request'
            : mode === 'applications' ? state.portfolioApplicationType || 'application' : '';
        if (type) url.searchParams.set('type', type); else url.searchParams.delete('type');
        const filter = document.getElementById('portfolioWorkspaceFilter')?.value || 'all';
        if (filter && filter !== 'all') url.searchParams.set('filter', filter); else url.searchParams.delete('filter');
        const page = Math.max(1, Number(state.portfolioComparisonPage) || 1);
        if (page > 1) url.searchParams.set('page', String(page)); else url.searchParams.delete('page');
        const limit = Number(state.portfolioRowsPerPage) || 15;
        if (limit !== 15) url.searchParams.set('limit', String(limit)); else url.searchParams.delete('limit');
        const search = document.getElementById('portfolioComparisonSearch')?.value?.trim() || '';
        if (search) url.searchParams.set('q', search); else url.searchParams.delete('q');
        const sort = document.getElementById('portfolioComparisonSort')?.value;
        if (mode === 'properties' && sort && sort !== 'attention') url.searchParams.set('sort', sort);
        else url.searchParams.delete('sort');
        if (mode === 'upcoming') url.searchParams.set('days', document.getElementById('portfolioUpcomingPeriod')?.value || '60');
        else url.searchParams.delete('days');
        if (mode === 'rent' && /^\d{4}-(0[1-9]|1[0-2])$/.test(state.portfolioRentMonth || '')) {
            url.searchParams.set('month', state.portfolioRentMonth);
        } else {
            url.searchParams.delete('month');
        }
        if (mode === 'vacant' && state.portfolioUnitType === 'vacant') url.searchParams.set('unitType', 'vacant');
        else url.searchParams.delete('unitType');
        history.replaceState({ section: 'portfolio', view: mode }, '', url);
    }

    function portfolioRangeParams() {
        const range = getPortfolioExecutiveRange();
        return { from: range.from, to: range.to, timeZone: range.timeZone };
    }

    function portfolioQuery(mode) {
        const filter = document.getElementById('portfolioWorkspaceFilter')?.value || 'all';
        const property = document.getElementById('portfolioExecutiveProperty')?.value || 'all';
        const search = document.getElementById('portfolioComparisonSearch')?.value || '';
        const sort = document.getElementById('portfolioComparisonSort')?.value || 'attention';
        const query = {
            page: state.portfolioComparisonPage || 1,
            limit: state.portfolioRowsPerPage || 15,
            search,
            filter
        };
        if (mode === 'properties') query.sort = sort;
        if (property !== 'all') query.propertyId = property;
        if (mode === 'vacant') query.filter = (state.portfolioUnitType || 'all') === 'vacant' ? 'vacant' : filter;
        if (mode === 'maintenance') {
            query.kind = state.portfolioMaintenanceType || 'request';
            const { field, term } = parseMaintenanceSearch(search);
            query.search = term;
            if (field) query.searchField = field;
            const selectedStatus = filter === 'all'
                ? ''
                : filter || state.portfolioMaintenanceFilters?.[query.kind]?.status;
            query.status = selectedStatus === 'in-progress' && query.kind === 'request'
                ? 'pending,in-progress'
                : selectedStatus;
        }
        if (mode === 'applications') query.kind = state.portfolioApplicationType || 'application';
        if (mode === 'upcoming') query.days = document.getElementById('portfolioUpcomingPeriod')?.value || 60;
        if (mode === 'rent') query.month = state.portfolioRentMonth || currentPortfolioRentMonth();
        return Object.fromEntries(Object.entries(query).filter(([, value]) => value !== '' && value !== null));
    }

    function endpointFor(mode) {
        if (mode === 'vacant') return '/api/portfolio/units';
        return `/api/portfolio/${mode}`;
    }

    function currentPortfolioRentMonth() {
        const now = new Date();
        return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    }

    async function loadPortfolioPage(mode, force = false) {
        const query = portfolioQuery(mode);
        const endpoint = endpointFor(mode);
        const params = new URLSearchParams({ ...portfolioRangeParams(), ...query });
        const key = `${endpoint}?${params.toString()}`;
        const cached = state.portfolioPageCache[key];
        if (!force && cached && Date.now() - cached.savedAt < cacheTtl) return cached.data;

        state.portfolioPageRequests = state.portfolioPageRequests || {};
        if (!state.portfolioPageRequests[key]) {
            state.portfolioPageRequests[key] = fetch(key, { headers: { Accept: 'application/json' } })
                .then(response => {
                    if (!response.ok) return response.json().then(error => { throw new Error(error.message || 'Unable to load portfolio records'); });
                    return response.json();
                })
                .finally(() => { delete state.portfolioPageRequests[key]; });
        }
        const data = await state.portfolioPageRequests[key];
        state.portfolioPageCache[key] = { data, savedAt: Date.now() };
        return data;
    }

    function normalizePropertyRow(record) {
        const property = record.property || record;
        return {
            ...record,
            property,
            expected: Number(record.rentRoll || 0),
            collected: Number(record.rentCollected || 0),
            outstanding: Number(record.rentOutstanding || 0),
            expenses: Number(record.operatingExpenses || 0),
            noi: Number(record.estimatedNOI || 0),
            collection: Number(record.collectionRate || 0),
            occupancy: Number(record.occupancyRate || 0),
            maintenance: Number(record.openMaintenance || 0),
            delinquent: Number(record.delinquent || 0),
            qbConnected: Boolean(record.quickBooksConnected),
            attention: Number(record.attentionScore || 0),
            overviewAvailable: true
        };
    }

    function renderPagination(data) {
        const pager = document.getElementById('portfolioComparisonPagination');
        if (!pager) return;
        const paging = data.pagination || { page: 1, limit: 15, total: 0, totalPages: 0 };
        state.portfolioComparisonPage = paging.page;
        const previousDisabled = !paging.hasPrevPage;
        const nextDisabled = !paging.hasNextPage;
        pager.innerHTML = `<label class="portfolio-page-size">Rows per page <select id="portfolioPageSize" class="pm-page-size" aria-label="Rows per page">${[10, 15, 25, 50].map(limit => `<option value="${limit}" ${limit === paging.limit ? 'selected' : ''}>${limit}</option>`).join('')}</select></label><button type="button" ${previousDisabled ? 'disabled' : ''} data-portfolio-page-step="-1" aria-label="Previous page"><i class="fas fa-chevron-left"></i></button><span class="task-meta" aria-live="polite">Page ${paging.page} of ${Math.max(1, paging.totalPages)} · ${paging.total} records</span><button type="button" ${nextDisabled ? 'disabled' : ''} data-portfolio-page-step="1" aria-label="Next page"><i class="fas fa-chevron-right"></i></button>`;
    }

    async function loadPropertyCovers(root, records) {
        const ids = [...new Set(records.map(row => String(row.property._id)))];
        if (!ids.length) return;
        const request = workspaceRequest;
        const isCurrent = () => request === workspaceRequest && root.isConnected &&
            state.portfolioMode && state.portfolioWorkspaceMode === 'properties';
        try {
            const response = await managerSessionRequest(`/api/marketing-galleries/property-covers?projectIds=${encodeURIComponent(ids.join(','))}`, {});
            if (!response.ok) throw new Error('Unable to load property photos.');
            const data = await response.json();
            if (!Array.isArray(data.covers)) throw new Error('Invalid property photo response.');
            const covers = new Map(data.covers.map(cover => [cover.projectId, cover.thumbnail]));
            if (ids.some(id => !covers.has(id))) throw new Error('Incomplete property photo response.');
            if (!isCurrent()) return;
            root.querySelectorAll('[data-portfolio-property-id]').forEach(row => {
                const placeholder = row.querySelector('.portfolio-property-cover');
                const url = covers.get(row.dataset.portfolioPropertyId);
                placeholder.title = 'No property photo';
                if (!url) return;
                const image = document.createElement('img');
                image.alt = '';
                image.loading = 'lazy';
                image.decoding = 'async';
                image.addEventListener('error', () => {
                    image.remove();
                    placeholder.title = 'Property photo unavailable';
                });
                image.src = url;
                placeholder.appendChild(image);
                placeholder.title = '';
            });
        } catch (error) {
            if (!isCurrent()) return;
            console.error('Portfolio property photos error:', error);
            root.querySelectorAll('.portfolio-property-cover').forEach(placeholder => {
                placeholder.title = 'Property photo unavailable';
            });
            const notice = document.createElement('div');
            notice.className = 'portfolio-cover-error';
            notice.setAttribute('role', 'status');
            notice.textContent = 'Unable to load property photos. ';
            const retry = document.createElement('button');
            retry.type = 'button';
            retry.textContent = 'Retry';
            retry.addEventListener('click', () => {
                notice.remove();
                loadPropertyCovers(root, records);
            });
            notice.appendChild(retry);
            root.prepend(notice);
        }
    }

    function renderPropertyRows(data) {
        const root = document.getElementById('portfolioComparisonTable');
        if (!root) return;
        const records = (data.records || []).map(normalizePropertyRow);
        state.portfolioComparisonRows = records;
        state.portfolioComparisonMasterRows = records;
        state.portfolioPageData.properties = data;
        root.innerHTML = records.length ? `<table class="portfolio-performance-table"><thead><tr><th>Property</th><th>Units</th><th>Occupancy</th><th>Rent roll</th><th>Collected</th><th>Outstanding</th><th>Expenses</th><th>NOI</th><th>Maintenance</th><th>QuickBooks</th><th>Health</th><th></th></tr></thead><tbody>${records.map(row => {
            const property = row.property;
            const health = row.attention < 3 ? 'good' : row.attention < 8 ? 'warn' : 'danger';
            return `<tr data-portfolio-property-id="${property._id}" tabindex="0" style="cursor:pointer" onclick="selectProperty('${property._id}')"><td><div class="portfolio-property-identity"><span class="portfolio-property-cover" title="No property photo" aria-hidden="true"><i class="fas fa-building"></i></span><div><strong>${escapeHtml(property.name || 'Property')}</strong><div class="task-meta">${row.tenants} active tenants</div></div></div></td><td>${row.units}</td><td>${row.occupancy.toFixed(1)}%</td><td>${portfolioMoney(row.expected)}</td><td>${portfolioMoney(row.collected)}<div class="task-meta">${row.collection.toFixed(1)}%</div></td><td>${portfolioMoney(row.outstanding)}</td><td>${portfolioMoney(row.expenses)}</td><td>${portfolioMoney(row.noi)}</td><td>${row.maintenance}</td><td><span class="portfolio-health ${row.qbConnected ? 'good' : 'warn'}">${row.qbConnected ? 'Connected' : 'Local only'}</span></td><td><span class="portfolio-health ${health}">${health === 'good' ? 'Healthy' : health === 'warn' ? 'Watch' : 'Attention'}</span></td><td><button class="overview-row-action" onclick="event.stopPropagation();openPortfolioPropertySnapshot('${property._id}')">Detail</button></td></tr>`;
        }).join('')}</tbody></table>` : '<div class="empty-compact">No properties match the current filters.</div>';
        renderPagination(data);
        loadPropertyCovers(root, records);
    }

    function recordReference(record, key) {
        return record?.[key] && typeof record[key] === 'object' ? record[key] : null;
    }

    function renderDetailRows(mode, data) {
        const root = document.getElementById('portfolioComparisonTable');
        if (!root) return;
        const records = data.records || [];
        state.portfolioPageData[mode] = data;
        let columns = [];
        let rows = [];
        if (mode === 'tenants') {
            state.allTenants = records;
            columns = ['Tenant', 'Property', 'Unit', 'Status', 'Lease start', 'Lease end', 'Rent', ''];
            rows = records.map(tenant => {
                const property = recordReference(tenant, 'projectId');
                const unit = recordReference(tenant, 'unitId');
                return [`<span class="portfolio-record-primary">${escapeHtml(tenant.name || 'Unnamed tenant')}</span><div class="portfolio-record-secondary">${escapeHtml(tenant.email || tenant.phone || 'No contact')}</div>`, escapeHtml(property?.name || '—'), escapeHtml(unit?.number || '—'), portfolioStatus(tenant.leaseStatus), portfolioDate(tenant.leaseStart), portfolioDate(tenant.leaseEnd), portfolioMoney(tenant.baseRent), `<button class="overview-row-action" onclick="openPortfolioRecordDrawer('tenant','${tenant._id}')">Open</button>`];
            });
        } else if (mode === 'vacant') {
            state.allUnits = records;
            columns = ['Unit', 'Property', 'Status', 'Tenant', 'Rent', 'Equipment', 'Condition', ''];
            rows = records.map(unit => {
                const property = recordReference(unit, 'projectId');
                const tenant = recordReference(unit, 'tenant');
                return [`<span class="portfolio-record-primary" data-unit-id="${escapeHtml(unit._id)}">Unit ${escapeHtml(unit.number || '—')}</span>`, escapeHtml(property?.name || '—'), portfolioStatus(unit.status), escapeHtml(tenant?.name || '—'), portfolioMoney(unit.rent), `${(unit.equipment || []).length} items`, escapeHtml(unit.profile?.condition || 'Not rated'), `<button class="overview-row-action" onclick="openPortfolioRecordDrawer('unit','${unit._id}')">Open</button>`];
            });
        } else if (mode === 'maintenance') {
            if ((state.portfolioMaintenanceType || 'request') === 'recurring') state.portfolioRecurringMaintenance = records;
            else state.portfolioMaintenance = records;
            columns = ['Maintenance', 'Property', 'Unit', 'Status', 'Priority', 'Scheduled', 'Vendor', ''];
            rows = records.map(item => [`<span class="portfolio-record-primary">${escapeHtml(item.title || 'Maintenance request')}</span><div class="portfolio-record-secondary">${escapeHtml(item.description || '')}</div>`, escapeHtml(item.projectId?.name || portfolioPropertyName(portfolioPropertyId(item))), escapeHtml(item.unitId?.number || '—'), portfolioStatus(item.status), escapeHtml(item.priority || '—'), portfolioDate(item.scheduledFor || item.createdAt), escapeHtml(item.assignedVendor?.name || '—'), `<button class="overview-row-action" onclick="openPortfolioRecordDrawer('maintenance','${item._id}')">Open</button>`]);
        } else if (mode === 'applications') {
            const isInvite = (state.portfolioApplicationType || 'application') === 'invite';
            state[isInvite ? 'invites' : 'applications'] = records;
            columns = ['Applicant / Invitee', 'Type', 'Property', 'Unit', 'Status', 'Sent / Submitted', 'Last opened', ''];
            rows = records.map(record => [
                `<span class="portfolio-record-primary">${escapeHtml(record.name || (isInvite ? 'Invitee' : 'Applicant'))}</span><div class="portfolio-record-secondary">${escapeHtml(record.email || '')}</div>`,
                isInvite ? 'Invite' : 'Application',
                escapeHtml(record.propertyName || '—'),
                escapeHtml(record.unitNumber || record.unit || '—'),
                portfolioStatus(record.status || (isInvite ? 'sent' : 'pending')),
                portfolioDate(record.sentAt || record.submitted || record.createdAt),
                isInvite && record.openedAt ? portfolioDate(record.openedAt) : 'Never',
                `<button class="overview-row-action" onclick="openPortfolioRecordDrawer('${isInvite ? 'invite' : 'application'}','${record._id}')">Open</button>`
            ]);
        } else if (mode === 'rent') {
            state.portfolioTenantsWithBalance = records.map(record => ({
                tenant: record.tenant || record,
                expectedMonthly: Number(record.expectedRent || 0),
                paidThisMonth: Number(record.paidThisMonth || 0),
                remainingRent: Number(record.remainingRent || 0),
                outOfLease: record.status === 'not-due'
            }));
            columns = ['Tenant', 'Property', 'Unit', 'Expected', 'Collected', 'Remaining', 'Status', ''];
            rows = records.map(record => {
                const tenant = record.tenant || record;
                return [`<span class="portfolio-record-primary">${escapeHtml(tenant.name || 'Tenant')}</span>`, escapeHtml(tenant.projectId?.name || '—'), escapeHtml(tenant.unitId?.number || '—'), portfolioMoney(record.expectedRent), portfolioMoney(record.paidThisMonth), portfolioMoney(record.remainingRent), portfolioStatus(record.status), `<button class="overview-row-action" onclick="openPortfolioTenantLedger('${tenant._id}')">Ledger</button>`];
            });
        } else if (mode === 'upcoming') {
            columns = ['Event', 'Type', 'Property', 'Date', 'Status'];
            state.portfolioUpcomingRecords = records;
            rows = records.map(record => {
                const primary = record.type === 'lease-expiring' ? `Lease expires · ${record.tenant?.name || 'Tenant'}` : record.type === 'move-in' ? `Move-in · ${record.tenant?.name || 'Tenant'}` : record.title || 'Scheduled maintenance';
                return [`<span class="portfolio-record-primary">${escapeHtml(primary)}</span>`, portfolioStatus(record.type), escapeHtml(record.property?.name || '—'), portfolioDate(record.date), portfolioStatus(record.status)];
            });
        }

        window.openPortfolioUpcomingRecord = async function openPortfolioUpcomingRecord(recordId) {
            const record = (state.portfolioUpcomingRecords || []).find(item => String(item._id) === String(recordId));
            if (!record) {
                showNotification('That upcoming record is no longer available. Refresh and try again.', 'error');
                return;
            }
            const propertyId = String(record.propertyId || portfolioPropertyId(record.property) || '');
            const type = String(record.type || '');
            if (type === 'lease-expiring' || type === 'move-in') {
                await setPortfolioUpcomingTenantFocus(record.tenant?._id);
                return;
            }
            if (type === 'maintenance') {
                const recurring = record.source === 'schedule';
                state.portfolioMaintenanceType = recurring ? 'recurring' : 'request';
                state.portfolioHighlightId = String(record._id || '');
                setPortfolioWorkspaceMode('maintenance');
                setTimeout(focusPortfolioUpcomingRecord, 100);
                return;
            }
            if (type === 'availability' || type === 'equipment') {
                state.portfolioUnitType = 'all';
                state.portfolioHighlightId = String(record.unit?._id || record.unitId || record._id || '');
                setPortfolioWorkspaceMode('vacant');
                setTimeout(focusPortfolioUpcomingRecord, 100);
                return;
            }
            if (type === 'task') {
                togglePortfolioTasksDrawer(true);
                setTimeout(focusPortfolioUpcomingRecord, 100);
                return;
            }
            if (propertyId) {
                setPortfolioWorkspaceMode('properties');
            }
        };

        async function setPortfolioUpcomingTenantFocus(tenantId) {
            state.portfolioHighlightId = String(tenantId || '');
            setPortfolioWorkspaceMode('tenants');
            setTimeout(focusPortfolioUpcomingRecord, 100);
        }

        function focusPortfolioUpcomingRecord() {
            const id = String(state.portfolioHighlightId || '');
            if (!id) return;
            const selector = [
                `[data-maint-id="${CSS.escape(id)}"]`,
                `[data-maint-schedule-id="${CSS.escape(id)}"]`,
                `[data-tenant-id="${CSS.escape(id)}"]`,
                `[data-portfolio-tenant-card="${CSS.escape(id)}"]`,
                `[data-unit-id="${CSS.escape(id)}"]`,
                `[data-portfolio-property-id="${CSS.escape(id)}"]`,
                `[data-task-id="${CSS.escape(id)}"]`
            ].join(',');
            const find = () => document.querySelector(selector);
            const apply = () => {
                const element = find();
                if (!element) return false;
                element.classList.add('maintenance-highlight');
                element.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
                setTimeout(() => element.classList.remove('maintenance-highlight'), 2200);
                state.portfolioHighlightId = null;
                return true;
            };
            if (apply()) return;
            let attempts = 0;
            const timer = setInterval(() => {
                attempts++;
                if (apply() || attempts >= 20) clearInterval(timer);
            }, 100);
        }
        root.innerHTML = rows.length ? `<table class="portfolio-performance-table"><thead><tr>${columns.map(column => `<th>${column}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr>${row.map(cell => `<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '<div class="empty-compact">No records match the current portfolio filters.</div>';
        if (mode === 'upcoming') {
            root.querySelectorAll('tbody tr').forEach((row, index) => {
                const record = records[index];
                if (!record) return;
                row.tabIndex = 0;
                row.style.cursor = 'pointer';
                row.addEventListener('click', () => openPortfolioUpcomingRecord(record._id));
                row.addEventListener('keydown', event => {
                    if (!['Enter', ' '].includes(event.key)) return;
                    event.preventDefault();
                    openPortfolioUpcomingRecord(record._id);
                });
            });
        }
        renderPagination(data);
        if (['vacant', 'upcoming'].includes(mode)) setupPortfolioCompactMobileRows(mode);
    }

    function configureWorkspace(mode, resetFilter) {
        const search = document.getElementById('portfolioComparisonSearch');
        if (search) {
            search.placeholder = mode === 'maintenance' ? 'Search title, property or vendor' : 'Search portfolio…';
            search.title = mode === 'maintenance' ? 'Type a name, or narrow your search with property: or vendor:' : '';
        }
        const title = document.getElementById('portfolioWorkspaceTitle');
        const summary = document.getElementById('portfolioWorkspaceSummary');
        const filter = document.getElementById('portfolioWorkspaceFilter');
        const definitions = {
            properties: ['Properties', 'Compare portfolio health and open the property that needs attention.', [['all', 'All properties'], ['healthy', 'Healthy'], ['watch', 'Watch'], ['attention', 'Needs attention']]],
            tenants: ['All tenants', 'Tenant records across the portfolio.', [['all', 'All tenants'], ['active', 'Active'], ['pending', 'Pending'], ['expired', 'Expired'], ['terminated', 'Terminated']]],
            maintenance: ['Maintenance', 'Current maintenance activity across the portfolio.', [['all', 'All statuses'], ['pending', 'Pending'], ['in-progress', 'In progress'], ['completed', 'Completed']]],
            applications: [(state.portfolioApplicationType || 'application') === 'invite' ? 'Invitations' : 'Applications', 'Application and invitation records across the portfolio.', [['all', 'All statuses'], ['pending', 'Pending'], ['approved', 'Approved'], ['sent', 'Sent'], ['opened', 'Opened'], ['expired', 'Expired']]],
            rent: ['Coming rent', 'Expected charges, payments, and balances for the selected page.', [['all', 'All rent'], ['outstanding', 'All outstanding'], ['paid', 'Paid'], ['partial', 'Partially paid'], ['unpaid', 'Unpaid']]],
            vacant: ['Units & vacancies', 'Unit records across the portfolio.', [['all', 'All units'], ['vacant', 'Vacant'], ['occupied', 'Occupied'], ['maintenance', 'Maintenance']]],
            upcoming: ['Upcoming events', 'Lease, move-in, and maintenance events.', [['all', 'All events'], ['lease-expiring', 'Lease expirations'], ['move-in', 'Move-ins'], ['maintenance', 'Maintenance']]]
        };
        const definition = definitions[mode];
        if (definition) {
            const recurring = mode === 'maintenance' && state.portfolioMaintenanceType === 'recurring';
            if (recurring) definition[2].push(['awaiting-qc', 'Awaiting QC']);
            if (title) title.textContent = definition[0];
            if (summary) summary.textContent = definition[1];
            if (filter && (resetFilter || (mode === 'maintenance' && state.portfolioMaintenanceRenderedFilterType !== (state.portfolioMaintenanceType || 'request')))) {
                filter.innerHTML = definition[2].map(([value, label]) => `<option value="${value}">${label}</option>`).join('');
                if (mode === 'maintenance') {
                    const kind = state.portfolioMaintenanceType || 'request';
                    filter.value = state.portfolioMaintenanceFilters?.[kind]?.status || 'all';
                    state.portfolioMaintenanceRenderedFilterType = kind;
                }
            }
        }
        const typeToggle = document.getElementById('portfolioWorkspaceTypeToggle');
        if (typeToggle) {
            typeToggle.hidden = !['applications', 'maintenance', 'tenants', 'rent', 'upcoming', 'vacant'].includes(mode);
            typeToggle.innerHTML = mode === 'applications'
                ? `<button class="${(state.portfolioApplicationType || 'application') === 'application' ? 'active' : ''}" data-workspace-type="application">Applications</button><button class="${state.portfolioApplicationType === 'invite' ? 'active' : ''}" data-workspace-type="invite">Invites</button>`
                : mode === 'maintenance'
                    ? `<button class="${(state.portfolioMaintenanceType || 'request') === 'request' ? 'active' : ''}" data-workspace-type="request">Requests</button><button class="${state.portfolioMaintenanceType === 'recurring' ? 'active' : ''}" data-workspace-type="recurring">Recurring</button>`
                    : mode === 'upcoming'
                        ? [30, 60, 90].map(days => `<button class="${Number(document.getElementById('portfolioUpcomingPeriod')?.value || 60) === days ? 'active' : ''}" data-workspace-type="upcoming-${days}">${days} days</button>`).join('')
                        : mode === 'rent'
                            ? `<label class="portfolio-rent-period-control">Period <input type="month" id="portfolioWorkspaceRentMonth" value="${state.portfolioRentMonth || currentPortfolioRentMonth()}" max="${currentPortfolioRentMonth()}" aria-label="Rent month"></label>`
                        : mode === 'vacant'
                            ? `<button class="${(state.portfolioUnitType || 'all') === 'all' ? 'active' : ''}" data-workspace-type="unit-all"><i class="fas fa-building"></i> All units</button><button class="${state.portfolioUnitType === 'vacant' ? 'active' : ''}" data-workspace-type="unit-vacant"><i class="fas fa-door-open"></i> Vacant</button>`
                            : '';
        }
        document.querySelectorAll('[data-portfolio-view]').forEach(button => button.classList.toggle('active', button.dataset.portfolioView === mode));
        const sort = document.getElementById('portfolioComparisonSort');
        if (sort) sort.style.display = mode === 'properties' ? '' : 'none';
    }

    async function renderServerWorkspace(resetFilter = true) {
        const mode = state.portfolioWorkspaceMode || 'properties';
        if (!pagedModes.has(mode)) return legacyRenderWorkspace(resetFilter);
        configureWorkspace(mode, resetFilter);
        const root = document.getElementById('portfolioComparisonTable');
        const request = ++workspaceRequest;
        if (root) root.innerHTML = '<div class="portfolio-table-loader"><i class="fas fa-circle-notch fa-spin"></i><span>Loading portfolio records…</span></div>';
        try {
            const data = await loadPortfolioPage(mode);
            if (request !== workspaceRequest || state.portfolioWorkspaceMode !== mode) return;
            if (mode === 'properties') renderPropertyRows(data);
            else if (mode === 'tenants') {
                state.allTenants = data.records || [];
                state.portfolioPageData.tenants = data;
                const serverPage = state.portfolioComparisonPage;
                state.portfolioComparisonPage = 1;
                legacyRenderWorkspace(false);
                state.portfolioComparisonPage = serverPage;
                renderPagination(data);
            } else if (mode === 'rent') {
                state.portfolioTenantsWithBalance = (data.records || []).map(record => ({
                    tenant: record.tenant || record,
                    expectedMonthly: Number(record.expectedRent || 0),
                    paidThisMonth: Number(record.paidThisMonth || record.paid || 0),
                    remainingRent: Number(record.remainingRent ?? record.outstanding ?? 0),
                    outOfLease: record.status === 'not-due'
                }));
                state.portfolioPageData.rent = data;
                const serverPage = state.portfolioComparisonPage;
                state.portfolioComparisonPage = 1;
                legacyRenderWorkspace(false);
                state.portfolioComparisonPage = serverPage;
                renderPagination(data);
                setPortfolioRentMobileRows();
            } else if (mode === 'maintenance') {
                const records = data.records || [];
                state.portfolioPageData.maintenance = data;
                if ((state.portfolioMaintenanceType || 'request') === 'recurring') state.portfolioRecurringMaintenance = records;
                else state.portfolioMaintenance = records;
                const serverPage = state.portfolioComparisonPage;
                state.portfolioComparisonPage = 1;
                legacyRenderWorkspace(false);
                state.portfolioComparisonPage = serverPage;
                renderPagination(data);
            } else if (mode === 'applications') {
                const records = data.records || [];
                const invite = (state.portfolioApplicationType || 'application') === 'invite';
                state[invite ? 'invites' : 'applications'] = records;
                state.portfolioPageData.applications = data;
                const serverPage = state.portfolioComparisonPage;
                state.portfolioComparisonPage = 1;
                legacyRenderWorkspace(false);
                state.portfolioComparisonPage = serverPage;
                renderPagination(data);
                setupPortfolioCompactMobileRows('applications');
            } else renderDetailRows(mode, data);
            addPortfolioPageSizeToPagination();
        } catch (error) {
            if (request !== workspaceRequest) return;
            console.error('Portfolio page error:', error);
            if (root) root.innerHTML = `<div class="empty-compact">${escapeHtml(error.message)} <button class="btn-secondary" onclick="renderUnifiedPortfolioWorkspace(false)">Retry</button></div>`;
        }

    }

    let graphicsRequest;
    let graphicsCacheVersion = 0;
    window.invalidatePortfolioGraphicsCache = function invalidatePortfolioGraphicsCache() {
        graphicsCacheVersion++;
        for (const key of Object.keys(state.portfolioPageCache || {})) {
            if (key.startsWith('/api/portfolio/graphics?')) delete state.portfolioPageCache[key];
        }
    };
    async function loadAllPortfolioPropertyRows() {
        const params = new URLSearchParams(portfolioRangeParams());
        const property = document.getElementById('portfolioExecutiveProperty')?.value;
        const status = document.getElementById('portfolioExecutiveStatus')?.value;
        if (property && property !== 'all') params.set('propertyId', property);
        if (status && status !== 'all') params.set('status', status);
        const key = `/api/portfolio/graphics?${params}`;
        const cache = state.portfolioPageCache;
        const version = graphicsCacheVersion;
        const cached = cache[key];
        if (cached && Date.now() - cached.savedAt < cacheTtl) return cached.data;
        if (!graphicsRequest || graphicsRequest.key !== key || graphicsRequest.cache !== cache || graphicsRequest.version !== version) {
            const promise = fetch(key).then(async response => {
                if (!response.ok) throw new Error('Unable to load portfolio graphics data');
                const data = await response.json();
                if (!Array.isArray(data.records)) throw new Error('Invalid portfolio graphics data');
                const rows = data.records.map(record => ({
                    ...normalizePropertyRow(record),
                    expected: Number(record.expectedRent ?? record.rentRoll ?? 0)
                }));
                if (state.portfolioPageCache === cache && graphicsCacheVersion === version) cache[key] = {data: rows, savedAt: Date.now()};
                return rows;
            });
            graphicsRequest = {key, cache, version, promise};
            promise.then(() => {
                if (graphicsRequest?.promise === promise) graphicsRequest = null;
            }, () => {
                if (graphicsRequest?.promise === promise) graphicsRequest = null;
            });
        }
        const rows = await graphicsRequest.promise;
        if (state.portfolioWorkspaceMode === 'graphics' && (version !== graphicsCacheVersion || cache !== state.portfolioPageCache)) {
            return loadAllPortfolioPropertyRows();
        }
        return rows;
    }

    function summaryCards(summary) {
        const money = portfolioMoney;
        const collection = Number(summary.collectionRate || 0);
        return [
            ['properties', 'fa-city', 'Properties', summary.properties || 0, `${summary.quickBooksConnected || 0} QuickBooks connected`, 'good'],
            ['vacant', 'fa-building-user', 'Occupancy', `${Number(summary.occupancyRate || 0).toFixed(1)}%`, `${summary.occupied || 0} occupied · ${summary.vacant || 0} vacant`, summary.occupancyRate >= 85 ? 'good' : 'warn'],
            ['rent', 'fa-sack-dollar', 'Rent roll', money(summary.rentRoll ?? summary.expectedRent), getPortfolioExecutiveRange().label, ''],
            ['rent', 'fa-money-bill-trend-up', 'Collected', money(summary.rentCollected), `${collection.toFixed(1)}% collection rate`, collection >= 85 ? 'good' : 'warn'],
            ['rent', 'fa-triangle-exclamation', 'Outstanding', money(summary.rentOutstanding), `${summary.delinquentTenants || 0} delinquent tenants`, summary.rentOutstanding ? 'danger' : 'good'],
            ['properties', 'fa-receipt', 'Operating expenses', money(summary.operatingExpenses), getPortfolioExecutiveRange().label, ''],
            ['properties', 'fa-chart-line', 'Estimated NOI', money(summary.estimatedNOI), 'Income less operating expenses', summary.estimatedNOI >= 0 ? 'good' : 'danger'],
            ['maintenance', 'fa-screwdriver-wrench', 'Open maintenance', summary.openMaintenance || 0, `${summary.urgentMaintenance || 0} urgent`, summary.openMaintenance ? 'warn' : 'good'],
            ['leases', 'fa-file-contract', 'Lease events', (summary.expiringLeases90 || 0) + (summary.upcomingMoveIns60 || 0), 'Upcoming 60–90 days', ''],
            ['vacant', 'fa-door-open', 'Total units', summary.units || 0, `${summary.vacant || 0} currently vacant`, ''],
            ['tenants', 'fa-users', 'Active tenants', summary.activeTenants || 0, 'Across all properties', ''],
            ['properties', 'fa-link', 'QuickBooks', `${summary.quickBooksConnected || 0}/${summary.properties || 0}`, 'Connected properties', summary.quickBooksConnected === summary.properties ? 'good' : 'warn']
        ];
    }

    function renderSummary(summary) {
        const root = document.getElementById('portfolioExecutiveKpis');
        if (!root) return;
        root.innerHTML = `<a class="portfolio-executive-card portfolio-website-views" href="/index.html"><span class="portfolio-executive-icon"><i class="fas fa-globe"></i></span><div class="portfolio-executive-label">Website views</div><div class="portfolio-executive-value">Loading…</div><div class="portfolio-executive-trend">All-time page views · Open website</div></a>` +
            summaryCards(summary).map(card => `<article class="portfolio-executive-card" data-portfolio-drill="${card[0]}" tabindex="0"><span class="portfolio-executive-icon"><i class="fas ${card[1]}"></i></span><div class="portfolio-executive-label">${card[2]}</div><div class="portfolio-executive-value">${card[3]}</div><div class="portfolio-executive-trend ${card[5]}">${card[4]}</div></article>`).join('');
        loadWebsitePageViews(root.querySelector('.portfolio-website-views'));
        document.getElementById('portfolioExpiringLeasesCount')?.replaceChildren(String((summary.expiringLeases90 || 0) + (summary.upcomingMoveIns60 || 0)));
        document.getElementById('portfolioTenantsCount')?.replaceChildren(String(summary.activeTenants || 0));
        document.getElementById('portfolioOpenMaintenanceCount')?.replaceChildren(String(summary.openMaintenance || 0));
        document.getElementById('portfolioVacantUnitsCount')?.replaceChildren(String(summary.vacant || 0));
        document.getElementById('portfolioOpenRentAmount')?.replaceChildren(portfolioMoney(summary.rentOutstanding));
        document.getElementById('portfolioApplicationsCount')?.replaceChildren(String(summary.pendingApplications || 0));
        document.getElementById('portfolioApplicationsSummary')?.replaceChildren(`${summary.pendingApplications || 0} pending applications · ${summary.pendingInvites || 0} active invites`);
        document.getElementById('portfolioTotalRentSummary')?.replaceChildren(`Estimated rent roll: ${portfolioMoney(summary.expectedRent)}`);
        const collection = Number(summary.collectionRate || 0);
        document.getElementById('portfolioRentCollectedSummary')?.replaceChildren(`Collected ${collection.toFixed(1)}% of expected rent`);
        const bar = document.getElementById('portfolioOccupancyBar');
        if (bar) bar.style.width = `${Math.max(0, Math.min(100, summary.occupancyRate || 0))}%`;
        const range = getPortfolioExecutiveRange();
        const meta = document.getElementById('portfolioExecutiveMeta');
        if (meta) meta.textContent = `${summary.properties || 0} properties · ${range.label} · Updated ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
    }

    async function loadWebsitePageViews(card) {
        try {
            const response = await managerSessionRequest('/api/website/index-page-views', {});
            if (!response.ok) throw new Error('Unable to load website page views');
            const data = await response.json();
            if (!Number.isSafeInteger(data.pageViews) || data.pageViews < 0) throw new Error('Invalid website page view count');
            if (card?.isConnected) card.querySelector('.portfolio-executive-value').textContent = data.pageViews.toLocaleString();
        } catch (error) {
            console.error('Website page views error:', error);
            if (card?.isConnected) {
                card.querySelector('.portfolio-executive-value').textContent = 'Unavailable';
                card.querySelector('.portfolio-executive-trend').textContent = 'Refresh to retry · Open website';
            }
        }
    }

    async function loadPortfolioSummary(force = false) {
        const params = new URLSearchParams(portfolioRangeParams());
        const key = `/api/portfolio/summary?${params}`;
        const cached = state.portfolioPageCache[key];
        if (!force && cached && Date.now() - cached.savedAt < cacheTtl) return cached.data;
        const response = await fetch(key);
        if (!response.ok) throw new Error('Unable to load portfolio summary');
        const data = await response.json();
        state.portfolioPageCache[key] = { data, savedAt: Date.now() };
        return data;
    }

    let paymentSummaryRequest = 0;
    window.refreshPortfolioSummaryForPayment = async function refreshPortfolioSummaryForPayment() {
        const request = ++paymentSummaryRequest;
        const params = new URLSearchParams(portfolioRangeParams()).toString();
        const key = `/api/portfolio/summary?${params}`;
        for (const cachedKey of Object.keys(state.portfolioPageCache || {})) {
            if (cachedKey.startsWith('/api/portfolio/summary?')) delete state.portfolioPageCache[cachedKey];
        }
        const response = await fetch(key);
        if (!response.ok) throw new Error('Unable to load portfolio summary');
        const data = await response.json();
        if (request !== paymentSummaryRequest || !state.portfolioMode || new URLSearchParams(portfolioRangeParams()).toString() !== params) return;
        const summary = data.summary || data;
        if (!summary || typeof summary !== 'object') throw new Error('Invalid portfolio summary');
        state.portfolioPageCache = state.portfolioPageCache || {};
        state.portfolioPageCache[key] = {data,savedAt:Date.now()};
        state.portfolioSummary = summary;
        const root = document.getElementById('portfolioExecutiveKpis');
        const elements = root?.querySelectorAll('.portfolio-executive-card[data-portfolio-drill]') || [];
        const cards = summaryCards(summary);
        if (elements.length === cards.length) cards.forEach((card,index) => {
            const value = elements[index].querySelector('.portfolio-executive-value');
            const trend = elements[index].querySelector('.portfolio-executive-trend');
            if (value) value.textContent = card[3];
            if (trend) { trend.textContent = card[4]; trend.className = `portfolio-executive-trend ${card[5]}`; }
        });
        const amount = document.getElementById('portfolioOpenRentAmount');
        if (amount) amount.textContent = portfolioMoney(summary.rentOutstanding);
        const collected = document.getElementById('portfolioRentCollectedSummary');
        if (collected) collected.textContent = `Collected ${Number(summary.collectionRate || 0).toFixed(1)}% of expected rent`;
        const bar = document.getElementById('portfolioRentCollectedBar');
        if (bar) bar.style.width = `${Math.max(0,Math.min(100,Number(summary.collectionRate) || 0))}%`;
    };

    renderPortfolioOverview = async function renderServerPortfolioOverview() {
        setupPortfolioExecutiveControls();
        setPortfolioInitialLoadingState();
        const graphics = state.portfolioWorkspaceMode === 'graphics' ? renderUnifiedPortfolioWorkspace(true) : null;
        try {
            const [summary, properties] = await Promise.all([loadPortfolioSummary(), loadPortfolioPage('properties')]);
            state.portfolioSummary = summary.summary || summary;
            renderSummary(state.portfolioSummary);
            state.portfolioOverviewLoaded = true;
            if ((state.portfolioWorkspaceMode || 'properties') === 'properties') {
                renderPropertyRows(properties);
            } else if (state.portfolioWorkspaceMode === 'graphics' && graphics) {
                await graphics;
            } else {
                await renderUnifiedPortfolioWorkspace(true);
            }
            syncPortfolioWorkspaceUrl();
            clearPortfolioLocalLoaders();
        } catch (error) {
            console.error('Unable to render portfolio overview:', error);
            showNotification(error.message, 'error');
            return legacyRenderOverview();
        }
    };

    renderPortfolioExecutiveDashboard = async function renderPaginatedExecutiveDashboard() {
        await renderUnifiedPortfolioWorkspace(true);
    };

    renderUnifiedPortfolioWorkspace = async function renderPaginatedPortfolioWorkspace(resetFilter = true) {
        const mode = state.portfolioWorkspaceMode || 'properties';
        if (mode === 'graphics') {
            const request = ++workspaceRequest;
            const root = document.getElementById('portfolioComparisonTable');
            const kpis = document.getElementById('portfolioExecutiveKpis');
            if (kpis) kpis.style.display = 'none';
            document.querySelectorAll('[data-portfolio-view]').forEach(button => button.classList.toggle('active', button.dataset.portfolioView === mode));
            const title = document.getElementById('portfolioWorkspaceTitle');
            const summary = document.getElementById('portfolioWorkspaceSummary');
            const back = document.getElementById('portfolioWorkspaceBack');
            const toggle = document.getElementById('portfolioWorkspaceTypeToggle');
            const pager = document.getElementById('portfolioComparisonPagination');
            if (title) title.innerHTML = '<i class="fas fa-chart-line"></i> Portfolio graphics';
            if (summary) summary.textContent = 'Explore performance, compare properties, and follow up on what needs attention.';
            if (back) back.hidden = true;
            if (toggle) toggle.hidden = true;
            if (pager) pager.innerHTML = '';
            ['portfolioRecordPayment', 'portfolioComparisonSearch', 'portfolioWorkspaceFilter', 'portfolioComparisonSort'].forEach(id => {
                const element = document.getElementById(id);
                if (element) element.style.display = 'none';
            });
            if (root) root.innerHTML = '<div class="portfolio-table-loader" role="status"><i class="fas fa-circle-notch fa-spin" aria-hidden="true"></i><span>Loading portfolio graphics…</span></div>';
            syncPortfolioWorkspaceUrl();
            try {
                const rows = await loadAllPortfolioPropertyRows();
                if (request !== workspaceRequest || state.portfolioWorkspaceMode !== mode) return;
                state.portfolioComparisonMasterRows = rows;
                state.portfolioComparisonRows = rows;
                legacyRenderWorkspace(resetFilter);
                syncPortfolioWorkspaceUrl();
            } catch (error) {
                if (request !== workspaceRequest || state.portfolioWorkspaceMode !== mode) return;
                console.error('Portfolio graphics error:', error);
                if (root) root.innerHTML = `<div class="empty-compact">${escapeHtml(error.message)} <button class="btn-secondary" onclick="renderUnifiedPortfolioWorkspace(false)">Retry</button></div>`;
            }
            return;
        }
        const kpis = document.getElementById('portfolioExecutiveKpis');
        if (kpis) kpis.style.display = '';
        if (!pagedModes.has(mode)) {
            ++workspaceRequest;
            legacyRenderWorkspace(resetFilter);
            syncPortfolioWorkspaceUrl();
            syncPortfolioComparisonAction?.(mode);
            return;
        }
        await renderServerWorkspace(resetFilter);
        syncPortfolioWorkspaceUrl();
        if (mode === 'rent') {
            configureWorkspace('rent', false);
            requestAnimationFrame(() => configureWorkspace('rent', false));
        }
        syncPortfolioComparisonAction?.(mode);
    };

    const legacyGlobalSearch = renderGlobalSearchResults;
    let searchRequest = 0;
    renderGlobalSearchResults = async function renderServerGlobalSearchResults() {
        const input = document.getElementById('globalSearchInput');
        if (!input) return;
        const query = input.value.trim();
        if (query.length < 2) return legacyGlobalSearch();
        const request = ++searchRequest;
        const box = ensureGlobalSearchResultsBox();
        box.innerHTML = '<div class="global-search-empty">Searching…</div>';
        showGlobalSearchResults(true);
        try {
            const response = await fetch(`/api/portfolio/search?${new URLSearchParams({ search: query, limit: 8 })}`);
            if (!response.ok) throw new Error('Search failed');
            const data = await response.json();
            if (request !== searchRequest || input.value.trim() !== query) return;
            const matches = data.records || [];
            box.innerHTML = matches.length ? matches.map(match => `<div class="global-search-item" data-kind="${escapeHtml(match.kind || '')}" data-id="${escapeHtml(match.id || '')}" data-prop="${escapeHtml(match.propId || '')}"><div class="global-search-main"><span class="global-search-type">${escapeHtml(match.type || '')}</span><span>${escapeHtml(match.title || '')}</span></div>${match.subtitle ? `<div class="global-search-sub">${escapeHtml(match.subtitle)}</div>` : ''}</div>`).join('') : '<div class="global-search-empty">No matches found</div>';
        } catch (error) {
            console.error('Portfolio search error:', error);
            if (request === searchRequest) {
                box.innerHTML = '<div class="global-search-empty">Search is unavailable. Try again.</div>';
            }
        }
    };

    document.getElementById('portfolioComparisonPagination')?.addEventListener('click', event => {
        const button = event.target.closest('[data-portfolio-page-step]');
        if (!button) return;
        state.portfolioComparisonPage = Math.max(1, Number(state.portfolioComparisonPage || 1) + Number(button.dataset.portfolioPageStep));
        renderUnifiedPortfolioWorkspace(false);
    });

    document.getElementById('portfolioExecutiveRefresh')?.addEventListener('click', async () => {
        state.portfolioPageCache = {};
        state.portfolioOverviewLoaded = false;
        await renderPortfolioOverview();
    }, true);
    document.getElementById('portfolioWorkspaceTypeToggle')?.addEventListener('change', event => {
        if (event.target.id !== 'portfolioWorkspaceRentMonth') return;
        const month = event.target.value;
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month || '')) return;
        state.portfolioRentMonth = month;
        state.portfolioComparisonPage = 1;
        renderUnifiedPortfolioWorkspace(false);
    });
})();
