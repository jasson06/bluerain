// Property management: tenants.
// Classic script: declarations share the page scope; startup runs in property-management.js.

function renderTenantCardActions(tenant) {
    const tenantId = escapeHtml(tenant._id);
    const actions = [
        ['edit','fa-pen','Edit tenant'],
        ['delete','fa-trash','Delete tenant'],
        ...(tenant.leaseStatus === 'terminated' ? [] : [['renew','fa-file-contract','Renew lease']]),
        ...((tenant.leaseStatus || 'active') === 'active' && !tenant.transferTo ? [['transfer','fa-right-left','Transfer tenant']] : []),
        ['prior','fa-plus','Add previous lease'],
        ['terminate','fa-file-circle-xmark',tenant.leaseStatus === 'terminated' ? 'Review termination / move-out' : 'Terminate lease'],
        ['eviction','fa-gavel','Start eviction']
    ];
    return `<details class="tenant-card-actions"><summary aria-label="Tenant actions" title="Tenant actions"><i class="fas fa-ellipsis-vertical" aria-hidden="true"></i></summary><div class="tenant-card-actions-menu">${actions.map(([action,icon,label]) => `<button type="button" data-tenant-id="${tenantId}" data-tenant-action="${action}" onclick="runTenantCardAction(this)"><i class="fas ${icon}" aria-hidden="true"></i> ${label}</button>`).join('')}</div></details>`;
}

async function runTenantCardAction(button) {
    const tenantId = button.dataset.tenantId;
    const action = button.dataset.tenantAction;
    const menu = button.closest('.tenant-card-actions');
    if (menu) menu.open = false;
    const tenant = getWorkspaceTenantRecord(tenantId);
    if (!tenant) return showNotification('Tenant not found','error');
    if (['edit','delete','renew','terminate'].includes(action) && (!state.portfolioMode || action === 'delete')) {
        const propertyId = portfolioPropertyId(tenant);
        if (!propertyId) return showNotification('Tenant property not found','error');
        if (String(state.currentProperty?._id || '') !== String(propertyId) || !(state.tenants || []).some(record => String(record._id) === String(tenantId))) {
            try { await selectProperty(propertyId); }
            catch (error) { return showNotification('Unable to load tenant property','error'); }
        }
        if (String(state.currentProperty?._id || '') !== String(propertyId) || !(state.tenants || []).some(record => String(record._id) === String(tenantId))) return showNotification('Unable to load tenant property','error');
    }
    if (action === 'edit') return editTenant(tenantId);
    if (action === 'delete') return deleteTenant(tenantId);
    if (action === 'renew') return openTenantRenewal(tenantId);
    if (action === 'transfer') return openTenantForm(tenantId, null, true);
    if (action === 'prior') return openTenantPriorLease(tenantId);
    if (action === 'terminate') return openTenantTermination(tenantId);
    if (action === 'eviction') return openEvictionCases(tenantId);
}

if (typeof document.addEventListener === 'function') {
    document.addEventListener('click', event => {
        document.querySelectorAll('.tenant-card-actions[open]').forEach(menu => {
            if (!menu.contains(event.target)) menu.open = false;
        });
    });
    document.addEventListener('keydown', event => {
        if (event.key !== 'Escape') return;
        document.querySelectorAll('.tenant-card-actions[open]').forEach(menu => {
            menu.open = false;
            menu.querySelector('summary')?.focus();
        });
    });
}

function renderTenantLeaseHistory(tenant, showCommands = true) {
    const history = [...(tenant.leaseHistory || [])].sort((left,right) => new Date(right.leaseStart)-new Date(left.leaseStart));
    const rows = history.map(lease => {
        const fees = (Number(lease.waterFee)||0)+(Number(lease.trashFee)||0)+(Number(lease.adminFee)||0)
            +(Number(lease.additionalFee?.amount)||0)+(lease.pets?.hasPets ? Number(lease.pets.monthlyRent)||0 : 0);
        const actions = lease._id ? `<details class="tenant-lease-actions"><summary aria-label="Lease actions" title="Lease actions"><i class="fas fa-ellipsis-vertical" aria-hidden="true"></i></summary><div class="tenant-lease-actions-menu"><button type="button" data-tenant-id="${escapeHtml(tenant._id)}" data-lease-id="${escapeHtml(lease._id)}" onclick="openTenantPriorLease(this.dataset.tenantId,this.dataset.leaseId)"><i class="fas fa-pen" aria-hidden="true"></i> Edit</button><button type="button" data-tenant-id="${escapeHtml(tenant._id)}" data-lease-id="${escapeHtml(lease._id)}" onclick="deleteTenantPriorLease(this.dataset.tenantId,this.dataset.leaseId,this)"><i class="fas fa-trash" aria-hidden="true"></i> Delete</button></div></details>` : '';
        const dates = `${escapeHtml(formatDateDisplay(lease.leaseStart))} - ${escapeHtml(formatDateDisplay(lease.leaseEnd))}`;
        const entry = lease._id ? `<button type="button" class="overview-row-action" data-tenant-id="${escapeHtml(tenant._id)}" data-lease-id="${escapeHtml(lease._id)}" onclick="${lease.tenantForm ? 'openTenantForm' : 'openTenantPriorLease'}(this.dataset.tenantId,this.dataset.leaseId)" title="${lease.tenantForm ? 'View tenant form at renewal' : 'View saved lease terms only'}">${dates}</button>` : `<strong>${dates}</strong>`;
        return `<div class="tenant-lease-history-entry"><div class="tenant-lease-history-entry-heading">${entry}${actions}</div><span>Base rent: ${tenantCurrency(lease.baseRent)} / month</span><span>Recurring fees: ${tenantCurrency(fees)} / month</span></div>`;
    }).join('');
    const renew = tenant.leaseStatus === 'terminated' ? '' : `<button type="button" class="overview-row-action" data-tenant-id="${escapeHtml(tenant._id)}" onclick="openTenantRenewal(this.dataset.tenantId)"><i class="fas fa-file-contract" aria-hidden="true"></i> Renew lease</button>`;
    const commands = showCommands ? `<div class="tenant-lease-history-heading">${renew}<button type="button" class="overview-row-action" data-tenant-id="${escapeHtml(tenant._id)}" onclick="openTenantPriorLease(this.dataset.tenantId)"><i class="fas fa-plus" aria-hidden="true"></i> Add previous lease</button></div>` : '';
    const transfers = [['Transferred from',tenant.transferFrom],['Transferred to',tenant.transferTo]].filter(([,link]) => link?.tenantId).map(([label,link]) =>
        `<button type="button" class="overview-row-action" data-property="${escapeHtml(link.propertyId)}" data-tenant="${escapeHtml(link.tenantId)}" onclick="openLinkedTenancy(this)">${label} ${escapeHtml(link.propertyName)} / ${escapeHtml(link.unitName)}</button>`
    ).join('');
    const stay = tenant.transferTo?.tenantForm ? `<p>Last lease at this property: ${escapeHtml(formatDateDisplay(tenant.transferTo.tenantForm.leaseStart))} - ${escapeHtml(formatDateDisplay(tenant.termination?.effectiveDate))} (actual move-out).</p><button type="button" class="overview-row-action" data-tenant="${escapeHtml(tenant._id)}" onclick="openTenantForm(this.dataset.tenant,'transfer')">View form before transfer</button>` : '';
    return `${transfers || stay ? `<section class="tenant-section">${transfers}${stay}</section>` : ''}<details class="tenant-lease-history"><summary><i class="fas fa-clock-rotate-left" aria-hidden="true"></i> Lease history (${history.length})</summary>${commands}${rows || '<p class="task-meta">No previous leases recorded.</p>'}</details>`;
}

async function openLinkedTenancy(button) {
    const {property,tenant} = button.dataset;
    await selectProperty(property);
    if (String(state.currentProperty?._id) !== property || !state.tenants?.some(record => String(record._id) === tenant)) {
        return showNotification('This linked tenancy is not available in your workspace.', 'error');
    }
    return viewTenantDetails(tenant);
}

async function openTenantRenewal(tenantId) {
    const tenant = getWorkspaceTenantRecord(tenantId);
    if (!tenant?.leaseEnd || Number.isNaN(new Date(tenant.leaseEnd).getTime())) return showNotification('Set a valid lease end before renewing','error');
    await editTenant(tenantId);
    const form = document.getElementById('addTenantForm');
    if (form.dataset.tenantId !== String(tenantId)) return;
    const start = new Date(`${formatDateForInput(tenant.leaseEnd)}T12:00:00`);
    start.setDate(start.getDate()+1);
    const end = new Date(start);
    end.setFullYear(end.getFullYear()+1);
    end.setDate(end.getDate()-1);
    document.getElementById('leaseStart').value = formatDateForInput(start);
    document.getElementById('leaseEnd').value = formatDateForInput(end);
    document.getElementById('leaseStatus').value = 'active';
    document.getElementById('leaseRenewal').value = 'renew';
    form.querySelector('button[type="submit"]').textContent = 'Save renewal';
}

function openTenantPriorLease(tenantId, leaseId) {
    const tenant = getWorkspaceTenantRecord(tenantId);
    if (!tenant) return showNotification('Tenant not found','error');
    const lease = leaseId ? (tenant.leaseHistory || []).find(item => String(item._id) === String(leaseId)) : null;
    if (leaseId && !lease) return showNotification('Previous lease not found','error');
    let modal = document.getElementById('tenantPriorLeaseModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'tenantPriorLeaseModal';
        modal.className = 'modal';
        document.body.appendChild(modal);
    }
    const charges = [['baseRent','Base rent'],['waterFee','Water fee'],['trashFee','Trash fee'],['adminFee','Admin fee'],['additionalFee','Other recurring fee'],['petRent','Monthly pet rent'],['hubContribution','HUB contribution'],['tenantContribution','Tenant contribution']];
    const values = {...lease,additionalFee:lease?.additionalFee?.amount,petRent:lease?.pets?.monthlyRent};
    modal.innerHTML = `<div class="modal-content"><div class="modal-header"><h2>${lease ? 'Edit' : 'Add'} previous lease</h2><button type="button" class="btn-icon" onclick="closeModal('tenantPriorLeaseModal')" aria-label="Close"><i class="fas fa-xmark" aria-hidden="true"></i></button></div><h3>${escapeHtml(tenant.name)}</h3><form onsubmit="saveTenantPriorLease(event)" data-tenant-id="${escapeHtml(tenantId)}" data-lease-id="${escapeHtml(leaseId || '')}"><div class="form-row"><div class="form-group"><label for="priorLeaseStart">Lease start</label><input id="priorLeaseStart" name="leaseStart" type="date" required value="${lease ? escapeHtml(formatDateForInput(lease.leaseStart)) : ''}"></div><div class="form-group"><label for="priorLeaseEnd">Lease end</label><input id="priorLeaseEnd" name="leaseEnd" type="date" required value="${lease ? escapeHtml(formatDateForInput(lease.leaseEnd)) : ''}"></div></div><div class="form-group"><label for="priorLeaseType">Lease type</label><select id="priorLeaseType" name="leaseType"><option value="fmr" ${lease?.leaseType !== 'section8' ? 'selected' : ''}>Free Market Rent</option><option value="section8" ${lease?.leaseType === 'section8' ? 'selected' : ''}>Section 8</option></select></div><div class="profile-form-grid">${charges.map(([name,label]) => `<div class="form-group"><label for="priorLease_${name}">${label} ($)</label><input id="priorLease_${name}" name="${name}" type="number" min="0" step="0.01" required value="${escapeHtml(String(values[name] ?? 0))}"></div>`).join('')}</div><p role="alert" id="tenantPriorLeaseError"></p><div class="modal-buttons"><button type="button" class="btn-secondary" onclick="closeModal('tenantPriorLeaseModal')">Cancel</button><button type="submit" class="btn-primary"><i class="fas fa-save" aria-hidden="true"></i> Save previous lease</button></div></form></div>`;
    openModal('tenantPriorLeaseModal');
}

async function saveTenantPriorLease(event) {
    event.preventDefault();
    const form = event.target;
    const tenant = getWorkspaceTenantRecord(form.dataset.tenantId);
    const propertyId = portfolioPropertyId(tenant);
    if (!tenant || !propertyId) return showNotification('Tenant property not found','error');
    const fields = form.elements;
    const priorLease = {leaseStart:dateInputToISOAtNoon(fields.leaseStart.value),leaseEnd:dateInputToISOAtNoon(fields.leaseEnd.value),leaseType:fields.leaseType.value};
    for (const key of ['baseRent','waterFee','trashFee','adminFee','hubContribution','tenantContribution']) priorLease[key] = Number(fields[key].value);
    priorLease.additionalFee = {amount:Number(fields.additionalFee.value)};
    priorLease.pets = {hasPets:Number(fields.petRent.value)>0,monthlyRent:Number(fields.petRent.value)};
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    const errorNode = document.getElementById('tenantPriorLeaseError');
    errorNode.textContent = '';
    let saved;
    try {
        const body = form.dataset.leaseId ? {leaseHistoryAction:{type:'edit',id:form.dataset.leaseId,lease:priorLease}} : {priorLease};
        const response = await fetch(`${API_URL}/properties/${propertyId}/tenants/${tenant._id}`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
        const result = await response.json();
        if (!response.ok) throw new Error(result.message || 'Unable to save previous lease');
        saved = result;
    } catch (error) {
        errorNode.textContent = error.message;
        return;
    } finally {
        button.disabled = false;
    }
    closeModal('tenantPriorLeaseModal');
    await refreshAfterTenantLeaseHistory(saved,propertyId,'Previous lease saved');
}

async function deleteTenantPriorLease(tenantId, leaseId, button) {
    const tenant = getWorkspaceTenantRecord(tenantId);
    const propertyId = portfolioPropertyId(tenant);
    if (!tenant || !propertyId) return showNotification('Tenant property not found','error');
    if (!confirm('Delete this previous lease? Its historical charges will be removed and payment balances recalculated.')) return;
    button.disabled = true;
    let saved;
    try {
        const response = await fetch(`${API_URL}/properties/${propertyId}/tenants/${tenant._id}`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({leaseHistoryAction:{type:'delete',id:leaseId}})});
        const result = await response.json();
        if (!response.ok) throw new Error(result.message || 'Unable to delete previous lease');
        saved = result;
    } catch (error) {
        showNotification(error.message,'error');
        return;
    } finally {
        button.disabled = false;
    }
    await refreshAfterTenantLeaseHistory(saved,propertyId,'Previous lease deleted');
}

function updateWorkspaceTenant(saved) {
    for (const key of ['tenants','allTenants']) state[key] = (state[key] || []).map(record => String(record._id) === String(saved._id) ? {...record,...saved} : record);
    state.portfolioTenantsWithBalance = (state.portfolioTenantsWithBalance || []).map(entry => String(entry.tenant?._id) === String(saved._id) ? {...entry,tenant:{...entry.tenant,...saved}} : entry);
}

async function refreshAfterTenantLeaseHistory(saved, propertyId, message) {
    updateWorkspaceTenant(saved);
    invalidateCache('tenants','payments');
    state.portfolioPaymentsLoaded = false;
    state.propertyOverviewData = null;
    showNotification(`${message} and payment balances recalculated`,'success');
    try {
        if (state.portfolioMode) await renderUnifiedPortfolioWorkspace(false);
        else {
            await loadPayments(propertyId,true);
            renderTenants();
            await viewTenantDetails(saved._id);
        }
    } catch (error) {
        showNotification(`${message}. Reload the workspace to see updated balances.`,'info');
    }
}

// Reset car fields on form reset
function resetTenantForm() {
    setTenantFormHistorical(false);
    document.getElementById('addTenantForm').reset();
    // Clear dynamic lease holders
    populateLeaseHolders([]);
    // Hide pets section
    document.getElementById('petDetails').style.display = 'none';
    // Hide car section
    document.getElementById('carDetails').style.display = 'none';
    document.getElementById('carFieldsContainer').innerHTML = '';
    // Hide lease type sections
    document.getElementById('fmrSection').style.display = 'none';
    document.getElementById('section8Section').style.display = 'none';
    // Reset submit button text
    const submitButton = document.getElementById('addTenantForm').querySelector('button[type="submit"]');
    if (submitButton) submitButton.textContent = 'Add Tenant';
    // Remove edit mode flags
    const form = document.getElementById('addTenantForm');
    form.dataset.editMode = 'false';
    form.dataset.tenantId = '';
    form.onsubmit = null;

    // Reset fallback property selector to current property (if any)
    const propSelect = document.getElementById('tenantProperty');
    if (propSelect) {
        propSelect.disabled = false;
        propSelect.innerHTML = '<option value="">Current property</option>' +
            (state.properties || []).map(p => `<option value="${p._id}">${p.name}</option>`).join('');
        if (state.currentProperty?._id) {
            propSelect.value = state.currentProperty._id;
        }
    }
}

function openTenantTermination(tenantId) {
    const tenant = getWorkspaceTenantRecord(tenantId);
    if (!tenant) { showNotification('Tenant not found', 'error'); return; }
    const propertyId = portfolioPropertyId(tenant);
    if (!propertyId) { showNotification('Tenant property not found', 'error'); return; }
    let modal = document.getElementById('tenantTerminationModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'tenantTerminationModal';
        modal.className = 'modal';
        document.body.appendChild(modal);
    }
    modal.dataset.tenantId = tenantId;
    modal.dataset.propertyId = propertyId;
    modal.dataset.portfolioMode = state.portfolioMode ? 'true' : 'false';
    const previous = tenant.termination || {};
    const today = new Date();
    const defaultDate = previous.effectiveDate || (tenant.leaseEnd && new Date(tenant.leaseEnd) < today ? tenant.leaseEnd : today);
    const dateValue = formatDateForInput(defaultDate);
    modal.innerHTML = `<div class="modal-content" style="max-width:650px">
        <div class="modal-header"><h2>${escapeHtml(tenant.name)}: terminate lease / move-out</h2><button type="button" class="btn-icon" aria-label="Close" onclick="closeModal('tenantTerminationModal')"><i class="fas fa-times"></i></button></div>
        <p>Keep the tenant, payments, receipts, and unpaid debt. Confirm the final rent charge; no automatic final-month proration or debt write-off is applied.</p>
        <form onsubmit="saveTenantTermination(event)">
            <div class="form-group"><label for="terminationDate">Effective termination date</label><input id="terminationDate" type="date" required max="${formatDateForInput(today)}" ${tenant.leaseStart ? `min="${formatDateForInput(tenant.leaseStart)}"` : ''} value="${dateValue}" ${previous.effectiveDate ? 'readonly' : ''} onchange="updateTerminationRentReview()"></div>
            <div class="form-group"><label for="terminationReason">Reason</label><textarea id="terminationReason" required maxlength="1200">${escapeHtml(previous.reason || '')}</textarea></div>
            <div class="form-group"><label for="terminationFinalRent">Final month's rent and recurring fees (excluding late fees)</label><input id="terminationFinalRent" type="number" min="0" step="0.01" required><p class="task-meta" id="terminationRentReview"></p></div>
            <div class="form-group"><label><input id="terminationPossession" type="checkbox" ${previous.possessionReturned ? 'checked disabled' : ''} onchange="document.getElementById('terminationPossessionFields').hidden=!this.checked"> Possession has been returned</label><p class="task-meta">Unchecked: leave the unit's occupancy unchanged.</p></div>
            <div id="terminationPossessionFields" ${previous.possessionReturned ? '' : 'hidden'}>
                <div class="form-group"><label for="terminationReturnedAt">Possession return date</label><input id="terminationReturnedAt" type="date" max="${formatDateForInput(today)}" value="${formatDateForInput(previous.returnedAt || today)}"></div>
                <div class="form-group"><label for="terminationUnitDisposition">Released unit status</label><select id="terminationUnitDisposition"><option value="maintenance" ${previous.unitDisposition !== 'vacant' ? 'selected' : ''}>Maintenance / turnover</option><option value="vacant" ${previous.unitDisposition === 'vacant' ? 'selected' : ''}>Vacant / ready</option></select></div>
            </div>
            <p>Security deposit: review the deposit ledger separately before settling the account. This action does not refund or apply a deposit.</p>
            <div class="modal-actions"><button type="button" class="btn-secondary" onclick="closeModal('tenantTerminationModal')">Cancel</button><button type="submit" class="btn-primary">Confirm reviewed termination</button></div>
        </form></div>`;
    updateTerminationRentReview();
    openModal('tenantTerminationModal');
}

function updateTerminationRentReview() {
    const modal = document.getElementById('tenantTerminationModal');
    const tenant = getWorkspaceTenantRecord(modal.dataset.tenantId);
    const date = document.getElementById('terminationDate').value;
    if (!date || !tenant) return;
    const periodDate = new Date(`${date}T12:00:00`);
    const amount = computeExpectedRentForMonth({...tenant,leaseStatus:'active'}, periodDate, 'rent');
    document.getElementById('terminationFinalRent').value = Number(amount).toFixed(2);
    document.getElementById('terminationRentReview').textContent = `Existing charge for ${date.slice(0,7)}: ${tenantCurrency(amount)}. Confirm it or enter an explicit override. Existing late-fee rules remain unchanged.`;
}

async function saveTenantTermination(event) {
    event.preventDefault();
    const modal = document.getElementById('tenantTerminationModal');
    const tenantId = modal.dataset.tenantId;
    const propertyId = modal.dataset.propertyId;
    const button = event.target.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
        const response = await fetch(`${API_URL}/properties/${propertyId}/tenants/${tenantId}`, {
            method:'PUT', headers:{'Content-Type':'application/json'}, body:JSON.stringify({termination:{
                effectiveDate:dateInputToISOAtNoon(document.getElementById('terminationDate').value),
                reason:document.getElementById('terminationReason').value.trim(),
                finalRent:Number(document.getElementById('terminationFinalRent').value),
                possessionReturned:document.getElementById('terminationPossession').checked,
                returnedAt:dateInputToISOAtNoon(document.getElementById('terminationReturnedAt').value),
                unitDisposition:document.getElementById('terminationUnitDisposition').value
            }})
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.message || 'Unable to terminate lease');
        invalidateCache('tenants','units','payments');
        state.propertyOverviewData = null;
        closeModal('tenantTerminationModal');
        showNotification('Termination saved. Tenant history and outstanding debt are preserved.', 'success');
        try {
        if (modal.dataset.portfolioMode === 'true') {
            state.portfolioPaymentsLoaded = false;
            updateWorkspaceTenant(result);
            await renderUnifiedPortfolioWorkspace(false);
        } else {
            await Promise.all([loadTenants(propertyId,true),loadUnits(propertyId,true),loadPayments(propertyId,true),loadAllUnitsAndTenants()]);
            renderTenants();
        }
        if (modal.dataset.portfolioMode !== 'true' && state.currentTab === 'overview') await renderPropertyOverview(true);
        } catch (error) {
            showNotification('Termination was saved. Reload the workspace to see updated details.','info');
        }
    } catch (error) {
        console.error('Tenant termination error:',error);
        showNotification(error.message,'error');
    } finally {
        button.disabled = false;
    }
}

function openAddTenantModal() {
    if (!state.currentProperty) {
        showNotification('Please select a property first', 'error');
        return;
    }

    resetTenantForm();
    populateUnitSelect();
    openModal('addTenantModal');
}

// Tenant Management
async function handleAddTenant(event) {
    event.preventDefault();

    // Check if we're in edit mode - if so, don't proceed
    const form = event.target;
    if (form.dataset.editMode === 'true' || form.dataset.historical === 'true') {
        return;
    }

    if (!state.currentProperty) {
        showNotification('Please select a property first', 'error');
        return;
    }

    // Gather car info if "Has Car(s)" is checked
    let cars = [];
    if (document.getElementById('hasCar').checked) {
        const carCount = parseInt(document.getElementById('carCount').value) || 0;
        for (let i = 0; i < carCount; i++) {
            cars.push({
                make: document.querySelector(`.car-make[data-index="${i}"]`)?.value || '',
                model: document.querySelector(`.car-model[data-index="${i}"]`)?.value || '',
                color: document.querySelector(`.car-color[data-index="${i}"]`)?.value || '',
                licensePlate: document.querySelector(`.car-plate[data-index="${i}"]`)?.value || '',
                year: document.querySelector(`.car-year[data-index="${i}"]`).value || ''
            });
        }
    }

    // Gather pet info if "Has Pets" is checked
    let pets = {
        hasPets: document.getElementById('hasPets').checked,
        count: document.getElementById('hasPets').checked ? Number(document.getElementById('petCount').value) : 0,
        fee: document.getElementById('hasPets').checked ? Number(document.getElementById('petFee')?.value) || 0 : 0,
        nonRefundableFee: document.getElementById('hasPets').checked ? Number(document.getElementById('petNonRefundableFee')?.value) || 0 : 0,
        monthlyRent: document.getElementById('hasPets').checked ? Number(document.getElementById('petMonthlyRent')?.value) || 0 : 0,
        depositIncrease: document.getElementById('hasPets').checked ? Number(document.getElementById('petDepositIncrease')?.value) || 0 : 0,
        details: []
    };
    if (pets.hasPets) {
        pets.details = Array.from(document.querySelectorAll('.pet-field-group')).map((group, i) => ({
            type: group.querySelector('.pet-type')?.value || '',
            name: group.querySelector('.pet-name')?.value || '',
            breed: group.querySelector('.pet-breed')?.value || '',
            weight: group.querySelector('.pet-weight')?.value || '',
            age: group.querySelector('.pet-age')?.value || '',
            gender: group.querySelector('.pet-gender')?.value || '',
            vaccination: group.querySelector('.pet-vaccination')?.value || ''
        }));
    }

    const tenantData = {
        name: document.getElementById('tenantName').value,
        phone: document.getElementById('tenantPhone').value,
        email: document.getElementById('tenantEmail').value,
        parking: document.getElementById('tenantParking').value.trim(),
        accessCode: document.getElementById('tenantAccessCode').value.trim(),
        leaseHolders: getLeaseHoldersFromForm(),
        emergencyContact: {
            name: document.getElementById('emergencyContactName').value,
            phone: document.getElementById('emergencyContactPhone').value,
            email: document.getElementById('emergencyContactEmail').value,
            address: document.getElementById('emergencyContactAddress').value,
            relation: document.getElementById('emergencyContactRelation').value
        },
        authorizedOccupants: document.getElementById('authorizedOccupants').value
            .split('\n')
            .map(s => s.trim())
            .filter(Boolean),
        pets,
        cars: {
            hasCar: document.getElementById('hasCar').checked,
            count: document.getElementById('hasCar').checked ? (parseInt(document.getElementById('carCount').value) || 0) : 0,
            details: cars
        },
        additionalFee: {
            type: document.getElementById('additionalFeeType').value,
            label: document.getElementById('additionalFeeLabel').value,
            amount: Number(document.getElementById('additionalFeeAmount').value) || 0
        },
        leaseRenewal: document.getElementById('leaseRenewal').value,
        unitId: document.getElementById('tenantUnit').value,
    // Send ISO at local noon to avoid timezone shifting
    leaseStart: dateInputToISOAtNoon(document.getElementById('leaseStart').value),
    leaseEnd: dateInputToISOAtNoon(document.getElementById('leaseEnd').value),
        baseRent: Number(document.getElementById('baseRent').value),
        deposit: Number(document.getElementById('deposit').value) || 0,
        waterFee: Number(document.getElementById('waterFee').value) || 0,
        trashFee: Number(document.getElementById('trashFee').value) || 0,
        adminFee: Number(document.getElementById('adminFee').value) || 0,
        leaseType: document.getElementById('leaseType').value,
        fmrNotes: document.getElementById('leaseType').value === 'fmr' ? document.getElementById('fmrNotes').value : '',
        hubContribution: document.getElementById('leaseType').value === 'section8' ? Number(document.getElementById('hubContribution').value) : 0,
        tenantContribution: document.getElementById('leaseType').value === 'section8' ? Number(document.getElementById('tenantContribution').value) : 0,
        leaseStatus: document.getElementById('leaseStatus').value
    };

    // Validate lease dates
    if (new Date(tenantData.leaseStart) > new Date(tenantData.leaseEnd)) {
        showNotification('Lease end date must be after start date', 'error');
        return;
    }
    showLoader();
    try {
        const response = await fetch(`${API_URL}/properties/${state.currentProperty._id}/tenants`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(tenantData)
        });

        if (!response.ok) {
            const error = await response.json();
            throw new Error(error.message || 'Failed to add tenant');
        }

        // Update unit status to occupied if a unit was assigned
        if (tenantData.unitId) {
            await fetch(`${API_URL}/properties/${state.currentProperty._id}/units/${tenantData.unitId}`, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({ status: 'occupied' })
            });
        }

        // Bust caches and refresh tenants and units to reflect changes instantly
        invalidateCache('tenants', 'units');
        await Promise.all([
            refreshContent('tenants'),
            refreshContent('units')
        ]);
        
        closeModal('addTenantModal');
        showNotification('Tenant added successfully', 'success');
        event.target.reset();
    // Optional: refresh global summary lazily
    runWhenIdle(() => loadAllUnitsAndTenants());
    } catch (error) {
        console.error('Error adding tenant:', error);
        showNotification(error.message || 'Error adding tenant', 'error');
    } finally {
        hideLoader();
    }
}

function updateCarFields() {
    const count = parseInt(document.getElementById('carCount').value) || 0;
    const container = document.getElementById('carFieldsContainer');
    container.innerHTML = '';
    for (let i = 0; i < count; i++) {
        container.innerHTML += `
            <div class="car-field-group" style="margin-bottom:10px; padding:8px; background:#f6fafd00; border-radius:6px;">
                <label>Car #${i + 1} Make</label>
                <input type="text" class="car-make" data-index="${i}">
                <label>Model</label>
                <input type="text" class="car-model" data-index="${i}">
                <label>Color</label>
                <input type="text" class="car-color" data-index="${i}">
                <label>License Plate</label>
                <input type="text" class="car-plate" data-index="${i}">
                <label>Year</label>
                <input type="number" class="car-year" data-index="${i}" min="1900" max="2100">
            </div>
        `;
    }
}

function updatePetFields() {
    const count = parseInt(document.getElementById('petCount').value) || 0;
    const container = document.getElementById('petFieldsContainer');
    container.innerHTML = '';
    for (let i = 0; i < count; i++) {
        container.innerHTML += `
            <div class="pet-field-group" style="margin-bottom:10px; padding:8px; background:#f6fafd00; border-radius:6px;">
                <label>Pet #${i + 1} Type</label>
                <input type="text" class="pet-type" data-index="${i}" placeholder="e.g. Dog, Cat">
                <label>Name</label>
                <input type="text" class="pet-name" data-index="${i}">
                <label>Breed</label>
                <input type="text" class="pet-breed" data-index="${i}">
                <label>Weight/Size</label>
                <input type="text" class="pet-weight" data-index="${i}" placeholder="e.g. 25 lbs, Medium">
                <label>Age</label>
                <input type="text" class="pet-age" data-index="${i}">
                <label>Gender</label>
                <select class="pet-gender" data-index="${i}">
                    <option value="">Select</option>
                    <option value="male">Male</option>
                    <option value="female">Female</option>
                </select>
                <label>Vaccination/Licensing #</label>
                <input type="text" class="pet-vaccination" data-index="${i}">
            </div>
        `;
    }
}

// Update the loadTenants function
async function loadTenants(propertyId, force = false) {
    
    try {
        if (!force && shouldUseCache('tenants', propertyId)) {
            renderTenants();
            updateTabCounts();
            return;
        }
        const response = await fetch(`${API_URL}/properties/${propertyId}/tenants`);
        if (!response.ok) throw new Error('Failed to fetch tenants');
        
        const tenants = await response.json();
        // Update state with tenant data
        state.tenants = tenants;
        console.log('Loaded tenants:', state.tenants); // Debug log
        renderTenants();
        updateTabCounts(); 
        touchCache('tenants', propertyId);
    } catch (error) {
        console.error('Error loading tenants:', error);
        showNotification('Error loading tenants', 'error');

    }
}

// Update the renderTenants function
function renderTenants() {
    const tenantsList = document.getElementById('tenantsList');
    const unifiedPropertyPayments = getUnifiedCurrentPropertyPayments();
    let tenantsToShow = [];
    if (currentTenantTab === 'active') {
        tenantsToShow = (state.tenants || []).filter(t => t.leaseStatus !== 'terminated' && t.leaseStatus !== 'expired');
    } else {
        tenantsToShow = (state.tenants || []).filter(t => t.leaseStatus === 'terminated' || t.leaseStatus === 'expired');
    }
    tenantsToShow = propertyRecordPage('tenantsList', tenantsToShow, renderTenants, state.notificationFocusTenant);
    if (!tenantsToShow.length) {
        tenantsList.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-users"></i>
                <p>No ${currentTenantTab === 'active' ? 'active' : 'former'} tenants found</p>
                ${currentTenantTab === 'active' ? `<button onclick="openAddTenantModal()" class="btn-primary">Add Your First Tenant</button>` : ''}
            </div>`;
        return;
    }

    tenantsList.innerHTML = tenantsToShow.map(tenant => {
        // Get tenant initials for avatar
        const initials = tenant.name
            .split(' ')
            .map(n => n[0])
            .join('')
            .toUpperCase();

        // Find the associated unit
        const assignedUnit = typeof tenant.unitId === 'object' ? tenant.unitId : 
            state.units.find(u => u._id === tenant.unitId || u._id?.toString() === tenant.unitId?.toString());
        const parkingAssignment = tenant.parking ? String(tenant.parking).trim() : '';
        const isFormer = ['terminated','expired'].includes(tenant.leaseStatus);
        const formerRentBalance = isFormer ? computeTenantRentBalance(tenant._id) : null;

        // Format lease dates
        const leaseStart = tenant.leaseStart ? formatDateDisplay(tenant.leaseStart, 'en-US') : 'Not set';
        const leaseEnd = tenant.leaseEnd ? formatDateDisplay(tenant.leaseEnd, 'en-US') : 'Not set';

        // Only sum monthly pet rent for totals
        const petFees = (tenant.pets?.hasPets ? (Number(tenant.pets.monthlyRent) || 0) : 0);

        // Calculate additional fees (including custom "Other" fee)
        const additionalFees = 
            (Number(tenant.waterFee) || 0) +
            (Number(tenant.trashFee) || 0) +
            (Number(tenant.adminFee) || 0) +
            (tenant.additionalFee?.amount || 0) +
            petFees;

        // Total rent calculation (base rent + additional fees)
        const totalRent = (Number(tenant.baseRent) || 0) + additionalFees;

        // --- Rent payment status for current month ---
        const now = new Date();
        const periodMonth = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`;
        const monthTotals = computeTenantMonthTotals(tenant, now, unifiedPropertyPayments.filter(p => p.date && new Date(p.date) <= now));
        const totalPaidThisMonth = monthTotals.paid;
        const overrideMap = tenant?.monthlyOverrides || null;
        const monthOverride = overrideMap
            ? (typeof overrideMap.get === 'function' ? overrideMap.get(periodMonth) : overrideMap[periodMonth])
            : null;
        const expectedMonthly = monthTotals.expected;
        const remainingRent = Math.max(0, expectedMonthly - totalPaidThisMonth);
        // Assume due date = 1st of month (can be extended later with tenant.rentDueDay)
        const dueDate = new Date(now.getFullYear(), now.getMonth(), 1);
        const daysUntilDue = Math.floor((dueDate - now) / (1000*60*60*24));
        let rentStatusBadge = '';
        if (remainingRent > 0) {
            if (daysUntilDue < 0) {
                rentStatusBadge = `<span class="rent-badge overdue" title="Rent overdue${monthOverride && monthOverride.expectedRent!=null ? ' • override active' : ''}"><i class="fas fa-exclamation-circle"></i> OVERDUE • $${remainingRent.toFixed(2)}</span>`;
            } else if (daysUntilDue <= 3) {
                rentStatusBadge = `<span class="rent-badge due-soon" title="Rent due soon${monthOverride && monthOverride.expectedRent!=null ? ' • override active' : ''}"><i class="fas fa-clock"></i> DUE IN ${daysUntilDue}d • $${remainingRent.toFixed(2)}</span>`;
            } else if (totalPaidThisMonth > 0 && remainingRent > 0) {
                rentStatusBadge = `<span class="rent-badge partial" title="Partial rent paid${monthOverride && monthOverride.expectedRent!=null ? ' • override active' : ''}"><i class="fas fa-adjust"></i> PARTIAL • ${((totalPaidThisMonth/expectedMonthly)*100).toFixed(0)}%</span>`;
            }
        }
        // If fully paid (or credit making it negative), optional badge skipped for cleanliness

        // Emergency contact (just name and phone)
        const emergency = tenant.emergencyContact
            ? `<div class="tenant-detail-row" style="overflow-x:auto; white-space:nowrap; gap:18px;">
                    <span><i class="fas fa-user-shield"></i> ${tenant.emergencyContact.name || 'N/A'}</span>
                    <span><i class="fas fa-phone"></i> ${tenant.emergencyContact.phone || 'N/A'}</span>
                </div>`
            : '<span class="tenant-detail-value">N/A</span>';

    // Lease countdown logic
    let leaseCountdownHtml = '';
    if (tenant.leaseEnd) {
        const today = new Date();
        const leaseEndDate = new Date(tenant.leaseEnd);
        const diffMs = leaseEndDate - today;
        const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
        if (diffDays <= 60 && diffDays > 0 && (tenant.leaseStatus === 'active' || tenant.leaseStatus === 'pending')) {
            leaseCountdownHtml = `
                <div class="tenant-detail-row" style="margin-top:8px;">
                    <span style="color:#f39c12; font-weight:600;">
                        <i class="fas fa-hourglass-half"></i>
                        Lease expires in <span style="font-size:1.08em; color:#d35400;">${diffDays} day${diffDays !== 1 ? 's' : ''}</span>
                    </span>
                </div>
            `;
        }
    }

    // Tenant notes badge (shared style with portfolio tenants table)
    const notesHistory = Array.isArray(tenant.notesHistory) ? tenant.notesHistory : [];
    const notesCount = notesHistory.length;
    const notesBadge = `<button class="portfolio-tenant-notes-link" data-tenant-id="${tenant._id}" style="background:none;border:none;padding:0;margin:0;font:inherit;cursor:pointer;">
                <span style="display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:999px;background:#eef2ff;color:#4f46e5;font-size:0.8rem;">
                    <i class=\"fas fa-sticky-note\"></i>
                    ${notesCount}
                </span>
            </button>`;
    const tenantNotesMessages = renderTenantCardNotes(tenant._id, notesHistory);

    return `
        <div class="tenant-card" data-notification-tenant="${escapeHtml(String(tenant._id))}">
            <div class="tenant-header">
                <div class="tenant-avatar-small">${initials}</div>
                <h3><button type="button" class="tenant-name-button" onclick="viewTenantDetails('${tenant._id}')" title="View tenant details">${escapeHtml(tenant.name)}</button></h3>
                ${renderTenantCardActions(tenant)}
            </div>
            <div class="tenant-card-scroll">
                <div class="tenant-card-layout">
                    <div class="tenant-card-main">
                        <div class="tenant-info">
                            <div class="tenant-section">
                                <div class="tenant-section-title"><i class="fas fa-home"></i> Unit</div>
                                <div class="tenant-detail-row">
                                    ${assignedUnit ? 
                                        `Unit ${assignedUnit.number} (${assignedUnit.bedrooms} bed, ${assignedUnit.bathrooms} bath)` : 
                                        'No unit assigned'}
                                </div>
                                <div class="tenant-detail-row"><span>Parking:</span> <span>${parkingAssignment || 'Unassigned'}</span></div>
                                <div class="tenant-detail-row"><span>Access Code:</span> <span>${tenant.accessCode || 'Not set'}</span></div>
                            </div>
                            <div class="tenant-section">
                                <div class="tenant-section-title"><i class="fas fa-calendar-alt"></i> Lease</div>
                                <div class="tenant-detail-row"><span>Lease:</span> <span>${leaseStart} - ${leaseEnd}</span></div>
                                ${leaseCountdownHtml}
                                ${rentStatusBadge ? `<div class="tenant-detail-row">${rentStatusBadge}</div>` : ''}
                                <div class="tenant-detail-row"><span>Deposit:</span> <span>$${(tenant.deposit ?? 0).toFixed(2)}</span></div>
                                <div class="tenant-detail-row"><span>Base Rent:</span> <span>$${(Number(tenant.baseRent) || 0).toFixed(2)}</span></div>
                                <div class="tenant-detail-row"><span>Total Fees:</span> <span style="font-weight:600; color:#2980b9;">$${additionalFees.toFixed(2)}</span></div>
                                <div class="tenant-detail-row">
                                    <span>Total Rent:</span>
                                    <span class="tenant-total-rent">
                                        $${totalRent.toFixed(2)}
                                    </span>
                                </div>
                                <div class="tenant-detail-row">
                                    <span>Status:</span>
                                    <span class="lease-badge ${tenant.leaseStatus || 'active'}">
                                        <i class="fas fa-circle"></i>
                                        ${(tenant.leaseStatus || 'active').charAt(0).toUpperCase() + (tenant.leaseStatus || 'active').slice(1)}
                                    </span>
                                </div>
                            </div>
                            <div class="tenant-section">
                                <div class="tenant-section-title"><i class="fas fa-user-shield"></i> Emergency</div>
                                ${emergency}
                            </div>
                            ${renderTenantLeaseHistory(tenant,false)}
                        </div>
                        ${isFormer ? `<div class="tenant-actions"><button type="button" class="btn-secondary" onclick="openTenantBalanceModal('${tenant._id}')">Former rent balance: ${formerRentBalance === null ? 'Needs lease-date review' : tenantCurrency(formerRentBalance)}</button><span class="task-meta">${tenant.termination?.effectiveDate ? `Terminated ${formatDateDisplay(tenant.termination.effectiveDate)} · ${tenant.termination.possessionReturned ? 'Possession returned' : 'Possession not confirmed'}` : 'Review lease end and possession'} · ${formerRentBalance === 0 ? 'Rent settled (deposit review separate)' : 'Ledger remains open'}</span></div>` : ''}
                    </div>
                    <div class="maintenance-thread compact-maintenance-thread tenant-card-thread">
                        <div class="tenant-card-thread-header">
                            <span><i class="fas fa-comments" style="color:#2563eb;margin-right:6px;"></i>Tenant Notes</span>
                            
                        </div>
                        <div class="maintenance-thread-messages" style="display:grid;gap:6px;margin-bottom:6px;max-height:220px;overflow-y:auto;padding-right:4px;align-content:start;scrollbar-width:none;">
                            ${tenantNotesMessages}
                        </div>
                        <form onsubmit="sendTenantCardNote(event, '${tenant._id}')" class="tenant-card-thread-form">
                            ${renderTenantNoteAttachmentControls()}
                            <input name="message" type="text" maxlength="1200" placeholder="Add tenant note or reply" style="border:1px solid #cbd5e1;border-radius:8px;padding:7px 9px;background:#fff;">
                            <button type="submit" class="btn-secondary"><i class="fas fa-paper-plane"></i> Send</button>
                        </form>
                    </div>
                </div>
            </div>
        </div>
    `;

    }).join('');

    if (state.notificationFocusTenant) {
        focusNotificationRecord(`[data-notification-tenant="${state.notificationFocusTenant}"]`);
        state.notificationFocusTenant = null;
    }

    // Wire tenant notes badge clicks to open shared notes drawer
    tenantsList.querySelectorAll('.portfolio-tenant-notes-link').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const id = btn.getAttribute('data-tenant-id');
            if (!id) return;
            if (typeof openNotesDrawerForTenant === 'function') {
                openNotesDrawerForTenant(id);
            } else {
                const tenant = (state.allTenants || []).find(t => String(t._id) === String(id));
                if (!tenant) return;
                const { root, overlay, closeBtn, titleEl, subtitleEl, inputEl } = getNotesDrawerElements();
                if (!root) return;
                state.notesDrawerContext = { type: 'tenant', id };
                if (titleEl) titleEl.textContent = 'Tenant Notes';
                if (subtitleEl) subtitleEl.textContent = `${tenant.fullName || tenant.name || ''} • ${tenant.email || tenant.tenantEmail || ''}`.trim();
                renderNotesDrawerMessages(tenant.notesHistory || []);
                root.classList.add('open');
                if (inputEl) {
                    inputEl.value = '';
                    setTimeout(() => inputEl.focus(), 50);
                }
                if (overlay) overlay.onclick = () => closeNotesDrawer();
                if (closeBtn) closeBtn.onclick = () => closeNotesDrawer();
            }
        });
    });

}

async function sendTenantCardNote(event, tenantId) {
    event.preventDefault();
    const form = event.currentTarget;
    const input = form?.querySelector('input[name="message"]');
    const attachmentInput = form?.querySelector('input[name="attachments"]');
    const text = (input?.value || '').trim();
    if (!tenantId || !input) return;
    if (!text) {
        showNotification('Add note text before sending.', 'error');
        input.focus();
        return;
    }
    if (form.dataset.isSaving === 'true') return;

    try {
        form.dataset.isSaving = 'true';
        input.disabled = true;
        if (attachmentInput) attachmentInput.disabled = true;
        const button = form.querySelector('button[type="submit"]');
        if (button) button.disabled = true;
        const files = Array.from(attachmentInput?.files || []);
        let options = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) };
        if (files.length) {
            const body = new FormData();
            body.append('text', text);
            files.forEach(file => body.append('attachments', file));
            options = { method: 'POST', body };
        }
        const res = await managerSessionRequest(`/api/tenants/${encodeURIComponent(tenantId)}/notes`, options);
        if (!res.ok) {
            const data = await res.json();
            throw new Error(data.message || 'Failed to add note');
        }

        const data = await res.json();
        if (!Array.isArray(data.notes)) throw new Error('The server did not return tenant notes.');
        updateTenantCardNotes(tenantId, data.notes, form.closest('.tenant-card'), true);
        input.value = '';
        if (attachmentInput) {
            attachmentInput.value = '';
            updateTenantNoteAttachmentSelection(attachmentInput);
        }
    } catch (error) {
        console.error('Error adding tenant note from card:', error);
        showNotification(error.message || 'Could not add tenant note', 'error');
    } finally {
        delete form.dataset.isSaving;
        input.disabled = false;
        if (attachmentInput) attachmentInput.disabled = false;
        const button = form.querySelector('button[type="submit"]');
        if (button) button.disabled = false;
    }
}

async function deleteTenantCardNote(tenantId, noteId, event) {
    event?.preventDefault();
    event?.stopPropagation();
    if (!tenantId || !noteId) return;
    const button = event?.currentTarget;
    if (button?.disabled) return;
    if (!confirm('Delete this note? This cannot be undone.')) return;

    const card = button?.closest('.tenant-card');
    if (button) button.disabled = true;
    try {
        const res = await fetch(`/api/tenants/${tenantId}/notes/${noteId}`, {
            method: 'DELETE'
        });
        if (!res.ok) throw new Error('Failed to delete note');

        const data = await res.json();
        if (!Array.isArray(data.notes)) throw new Error('The server did not return tenant notes.');
        updateTenantCardNotes(tenantId, data.notes, card);
    } catch (error) {
        console.error('Error deleting tenant note from card:', error);
        showNotification('Could not delete tenant note', 'error');
    } finally {
        if (button) button.disabled = false;
    }
}

async function viewTenantDetails(tenantId) {
    try {
        const tenant = state.tenants.find(t => t._id === tenantId);
        if (!tenant) throw new Error('Tenant not found');

        // Get tenant initials for avatar
        const initials = tenant.name
            .split(' ')
            .map(n => n[0])
            .join('')
            .toUpperCase();

        // Lease holders
        const leaseHoldersHtml = (tenant.leaseHolders && tenant.leaseHolders.length)
            ? `<ul>
                ${tenant.leaseHolders.map(holder => `
                    <li>
                        <strong>${holder.name}</strong>
                        ${holder.phone ? ` | <i class="fas fa-phone"></i> ${holder.phone}` : ''}
                        ${holder.email ? ` | <i class="fas fa-envelope"></i> ${holder.email}` : ''}
                    </li>
                `).join('')}
              </ul>`
            : '<span class="tenant-detail-value">None listed</span>';

        // Format dates
        const leaseStart = tenant.leaseStart ? formatDateDisplay(tenant.leaseStart, 'en-US') : 'Not set';
        const leaseEnd = tenant.leaseEnd ? formatDateDisplay(tenant.leaseEnd, 'en-US') : 'Not set';

        // Unit info
        let unitInfoHtml = '<p>No unit assigned</p>';
        if (tenant.unitId && typeof tenant.unitId === 'object') {
            unitInfoHtml = `
                <p><i class="fas fa-home"></i> Unit ${tenant.unitId.number}</p>
                <p><i class="fas fa-bed"></i> ${tenant.unitId.bedrooms} Bedrooms, ${tenant.unitId.bathrooms} Bathrooms</p>
                <p><i class="fas fa-ruler-combined"></i> ${tenant.unitId.sqft || 'N/A'} sq ft</p>
                <p><i class="fas fa-building"></i> Floor ${tenant.unitId.floor || '1'}</p>
            `;
        }

        // Lease type details
        let leaseTypeDetails = '';
        if (tenant.leaseType === 'fmr') {
            leaseTypeDetails = `<p><i class="fas fa-sticky-note"></i> FMR Notes: ${tenant.fmrNotes || 'None'}</p>`;
        } else if (tenant.leaseType === 'section8') {
            leaseTypeDetails = `
                <p><i class="fas fa-building"></i> HUB Contribution: $${tenant.hubContribution?.toFixed(2) || '0.00'}</p>
                <p><i class="fas fa-user"></i> Tenant Contribution: $${tenant.tenantContribution?.toFixed(2) || '0.00'}</p>
            `;
        }

        // Only sum monthly pet rent for totals
        const petFees = (tenant.pets?.hasPets ? (Number(tenant.pets.monthlyRent) || 0) : 0);

        // Calculate additional fees (including custom "Other" fee)
        const additionalFees = 
            (Number(tenant.waterFee) || 0) +
            (Number(tenant.trashFee) || 0) +
            (Number(tenant.adminFee) || 0) +
            (tenant.additionalFee?.amount || 0) +
            petFees;

        // Additional fees HTML
        const additionalFeesHtml = `
            <p><i class="fas fa-tint"></i> Water Fee: $${tenant.waterFee?.toFixed(2) || '0.00'}</p>
            <p><i class="fas fa-trash"></i> Trash Fee: $${tenant.trashFee?.toFixed(2) || '0.00'}</p>
            <p><i class="fas fa-user-cog"></i> Admin Fee: $${tenant.adminFee?.toFixed(2) || '0.00'}</p>
            <p><i class="fas fa-square-parking"></i> Parking: ${tenant.parking || 'Unassigned'}</p>
            <p><i class="fas fa-key"></i> Access Code: ${tenant.accessCode || 'Not set'}</p>
            ${
                tenant.additionalFee?.amount
                    ? `<p><i class="fas fa-coins"></i> ${
                        tenant.additionalFee.type === 'other' && tenant.additionalFee.label
                            ? tenant.additionalFee.label
                            : tenant.additionalFee.type === 'parking'
                                ? 'Parking Fee'
                                : tenant.additionalFee.type === 'storage'
                                    ? 'Storage Fee'
                                    : (tenant.additionalFee.label || 'Other Fee')
                    }: $${Number(tenant.additionalFee.amount).toFixed(2)}</p>`
                    : ''
            }
            ${tenant.pets?.hasPets && tenant.pets.monthlyRent ? `<p><i class="fas fa-dog"></i> Monthly Pet Rent: $${(Number(tenant.pets.monthlyRent) || 0).toFixed(2)}</p>` : ''}
            <p style="margin-top:8px; font-weight:600; color:#2980b9;">
              <i class="fas fa-plus-circle"></i> Total Fees: $${additionalFees.toFixed(2)}
            </p>
        `;

        // Total rent calculation (base rent + all additional fees)
        const totalRent =
            (Number(tenant.baseRent) || 0) +
            additionalFees;

        // Authorized occupants
        const occupantsHtml = (tenant.authorizedOccupants || []).length
            ? `<ul>${tenant.authorizedOccupants.map(o => `<li>${o}</li>`).join('')}</ul>`
            : '<li>None listed</li>';

        // Pets
        let petsHtml = 'No';
        if (tenant.pets?.hasPets) {
            petsHtml = `<div>
                Yes (${tenant.pets.count} pet${tenant.pets.count > 1 ? 's' : ''})
                ${tenant.pets.fee ? `, Fee: $${tenant.pets.fee}` : ''}
                ${tenant.pets.nonRefundableFee ? `<br>Non-refundable Fee: $${tenant.pets.nonRefundableFee}` : ''}
                ${tenant.pets.monthlyRent ? `<br>Monthly Pet Rent: $${tenant.pets.monthlyRent}` : ''}
                ${tenant.pets.depositIncrease ? `<br>Deposit Increase: $${tenant.pets.depositIncrease}` : ''}
                ${Array.isArray(tenant.pets.details) && tenant.pets.details.length ? `
                    <ul>
                        ${tenant.pets.details.map((pet, idx) => `
                            <li>
                                <strong>Pet #${idx + 1}:</strong>
                                ${pet.type ? `Type: ${pet.type}, ` : ''}
                                ${pet.name ? `Name: ${pet.name}, ` : ''}
                                ${pet.breed ? `Breed: ${pet.breed}, ` : ''}
                                ${pet.weight ? `Weight/Size: ${pet.weight}, ` : ''}
                                ${pet.age ? `Age: ${pet.age}, ` : ''}
                                ${pet.gender ? `Gender: ${pet.gender}, ` : ''}
                                ${pet.vaccination ? `Vaccination/Licensing #: ${pet.vaccination}` : ''}
                            </li>
                        `).join('')}
                    </ul>
                ` : ''}
            </div>`;
        }

        // Cars
        let carsHtml = '<span class="tenant-detail-value">No cars listed</span>';
        if (tenant.cars?.hasCar && Array.isArray(tenant.cars.details) && tenant.cars.details.length) {
            carsHtml = `<ul class="tenant-list">${tenant.cars.details.map((car, idx) => `
                <li>
                    <strong>Car #${idx + 1}:</strong>
                    ${car.year || ''} ${car.make || ''} ${car.model || ''} (${car.color || ''}) - Plate: ${car.licensePlate || ''}
                </li>
            `).join('')}</ul>`;
        }

        // Emergency contact
        const emergencyHtml = tenant.emergencyContact
            ? `
                <p><i class="fas fa-user-shield"></i> ${tenant.emergencyContact.name || 'N/A'}</p>
                <p><i class="fas fa-phone"></i> ${tenant.emergencyContact.phone || 'N/A'}</p>
                <p><i class="fas fa-envelope"></i> ${tenant.emergencyContact.email || 'N/A'}</p>
                <p><i class="fas fa-map-marker-alt"></i> ${tenant.emergencyContact.address || 'N/A'}</p>
                <p><i class="fas fa-user-friends"></i> Relation: ${tenant.emergencyContact.relation || 'N/A'}</p>
            `
            : '<span class="tenant-detail-value">N/A</span>';

        // Lease status badge
        const leaseStatus = tenant.leaseStatus || 'active';
        const leaseStatusText = leaseStatus.charAt(0).toUpperCase() + leaseStatus.slice(1);

        // Dates for created/updated
        const createdAt = tenant.createdAt ? new Date(tenant.createdAt).toLocaleDateString('en-US', {
            year: 'numeric', month: 'long', day: 'numeric'
        }) : '';
        const updatedAt = tenant.updatedAt ? new Date(tenant.updatedAt).toLocaleDateString('en-US', {
            year: 'numeric', month: 'long', day: 'numeric'
        }) : '';

        const detailsHtml = `
            <div class="modal-content tenant-details-modal">
                <div class="tenant-details-header">
                    <div class="tenant-avatar">${initials}</div>
                    <h2>${tenant.name}</h2>
                </div>
                <div class="tenant-details-content">
                    <div class="detail-group">
                        <label>Contact Information</label>
                        <p><i class="fas fa-phone"></i> ${tenant.phone}</p>
                        <p><i class="fas fa-envelope"></i> ${tenant.email}</p>
                    </div>
                    <div class="detail-group">
                        <label>Additional Lease Holders</label>
                        ${leaseHoldersHtml}
                    </div>
                    <div class="detail-group">
                        <label>Unit Information</label>
                        ${unitInfoHtml}
                    </div>
                    <div class="detail-group">
                        <label>Lease Information</label>
                        <p><i class="fas fa-calendar-alt"></i> Start Date: ${leaseStart}</p>
                        <p><i class="fas fa-calendar-check"></i> End Date: ${leaseEnd}</p>
                        <p><i class="fas fa-dollar-sign"></i> Deposit: $${tenant.deposit?.toFixed(2) || '0.00'}</p>
                        <p><i class="fas fa-dollar-sign"></i> Base Rent: $${tenant.baseRent?.toFixed(2) || '0.00'}</p>
                        ${additionalFeesHtml}
                        <p style="margin-top:10px;">
                          <strong><i class="fas fa-calculator"></i> Total Rent:</strong>
                          <span class="tenant-total-rent">
                            $${totalRent.toFixed(2)}
                          </span>
                        </p>
                        <p><i class="fas fa-file-contract"></i> Lease Type: 
                            ${tenant.leaseType === 'fmr' ? 'Free Market Rent' : tenant.leaseType === 'section8' ? 'Section 8' : 'N/A'}
                        </p>
                        ${leaseTypeDetails}
                        <p>
                          <i class="fas fa-info-circle"></i> Lease Status:
                          <span class="lease-badge ${leaseStatus}">
                            ${leaseStatusText}
                          </span>
                        </p>
                        <p><i class="fas fa-redo"></i> Renewal: ${tenant.leaseRenewal === 'renew' ? 'Will Renew' : 'Will Terminate'}</p>
                    </div>
                    <div class="detail-group">
                        <label>Emergency Contact</label>
                        ${emergencyHtml}
                    </div>
                    <div class="detail-group">
                        <label>Authorized Occupants</label>
                        <ul>
                            ${occupantsHtml}
                        </ul>
                    </div>
                    <div class="detail-group">
                        <label>Pets</label>
                        <p>${petsHtml}</p>
                    </div>
                    <div class="detail-group">
                        <label>Cars</label>
                        ${carsHtml}
                    </div>
                    <div class="detail-group">
                        <label>Additional Information</label>
                        <p><i class="fas fa-clock"></i> Added: ${createdAt}</p>
                        <p><i class="fas fa-sync"></i> Last Updated: ${updatedAt}</p>
                    </div>
                </div>
                <div class="modal-footer">
                    <button onclick="editTenant('${tenant._id}')" class="btn-primary">
                        <i class="fas fa-edit"></i> Edit Tenant
                    </button>
                    <button onclick="closeModal('tenantDetailsModal')" class="btn-secondary">
                        <i class="fas fa-times"></i> Close
                    </button>
                </div>
            </div>
        `;

        let modal = document.getElementById('tenantDetailsModal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'tenantDetailsModal';
            modal.className = 'modal';
            document.body.appendChild(modal);
        }

        modal.innerHTML = detailsHtml;
        openModal('tenantDetailsModal');

    } catch (error) {
        console.error('Error viewing tenant details:', error);
        showNotification('Error loading tenant details', 'error');
    }
}

async function editTenant(tenantId) {
    return openTenantForm(tenantId);
}

function setTenantFormHistorical(historical) {
    const form = document.getElementById('addTenantForm');
    const review = document.getElementById('tenantTransferReview');
    review.hidden = review.disabled = true;
    delete form.dataset.transfer;
    document.getElementById('leaseStatus').disabled = false;
    document.getElementById('deposit').required = false;
    document.getElementById('leaseStart').min = '';
    document.getElementById('leaseStart').max = '';
    form.dataset.historical = String(historical);
    document.getElementById('tenantFormFields').disabled = historical;
    document.getElementById('tenantFormHeading').textContent = historical ? 'Previous lease: tenant form at renewal' : 'Add/Edit Tenant';
    document.getElementById('tenantFormClose').textContent = historical ? 'Close' : 'Cancel';
    const submit = form.querySelector('button[type="submit"]');
    submit.hidden = historical;
    submit.disabled = historical;
}

async function openTenantForm(tenantId, leaseId, transfer = false) {
    try {
        const current = getWorkspaceTenantRecord(tenantId);
        if (!current) throw new Error('Tenant not found');
        const tenant = leaseId === 'transfer' ? current.transferTo?.tenantForm : leaseId ? current.leaseHistory?.find(lease => String(lease._id) === String(leaseId))?.tenantForm : current;
        if (!tenant) throw new Error('Historical tenant form not found');
        if (transfer && ((tenant.leaseStatus || 'active') !== 'active' || tenant.transferTo || !tenant.leaseStart || !tenant.unitId)) throw new Error('Transfer requires an active tenancy with a unit and a lease start date');
        const propertyId = portfolioPropertyId(tenant);
        if (!propertyId) throw new Error('Tenant property not found');
        const portfolioMode = state.portfolioMode === true;
        let tenantUnits = state.units || [];
        if (portfolioMode && !leaseId && !transfer) {
            const response = await fetch(`${API_URL}/properties/${propertyId}/units`);
            if (!response.ok) throw new Error('Unable to load tenant property units');
            const data = await response.json();
            if (!Array.isArray(data.property?.units)) throw new Error('Unable to load tenant property units');
            tenantUnits = data.property.units;
        }

        // Populate form fields (defensive: check if element exists before setting value)
        const setVal = (id, val) => {
            const el = document.getElementById(id);
            if (el) el.value = val ?? '';
        };

        setVal('tenantName', tenant.name);
        setVal('tenantPhone', tenant.phone);
        setVal('tenantEmail', tenant.email);
        setVal('tenantParking', tenant.parking || '');
        setVal('tenantAccessCode', tenant.accessCode || '');

        populateLeaseHolders(tenant.leaseHolders || []);

        setVal('leaseStart', tenant.leaseStart ? new Date(tenant.leaseStart).toISOString().split('T')[0] : '');
        setVal('leaseEnd', tenant.leaseEnd ? new Date(tenant.leaseEnd).toISOString().split('T')[0] : '');
        setVal('baseRent', tenant.baseRent);
        setVal('deposit', tenant.deposit);
        setVal('waterFee', tenant.waterFee);
        setVal('trashFee', tenant.trashFee);
        setVal('adminFee', tenant.adminFee);
        setVal('leaseType', tenant.leaseType);
        setVal('leaseStatus', tenant.leaseStatus || 'active');

        // Additional Fee fields
        setVal('additionalFeeType', tenant.additionalFee?.type || '');
        setVal('additionalFeeLabel', tenant.additionalFee?.label || '');
        setVal('additionalFeeAmount', tenant.additionalFee?.amount ?? '');
        document.getElementById('additionalFeeType')?.dispatchEvent(new Event('change'));

        // Lease type sections
        if (tenant.leaseType === 'fmr') {
            document.getElementById('fmrSection').style.display = 'block';
            document.getElementById('section8Section').style.display = 'none';
            setVal('fmrNotes', tenant.fmrNotes);
        } else if (tenant.leaseType === 'section8') {
            document.getElementById('fmrSection').style.display = 'none';
            document.getElementById('section8Section').style.display = 'flex';
            setVal('hubContribution', tenant.hubContribution);
            setVal('tenantContribution', tenant.tenantContribution);
        } else {
            document.getElementById('fmrSection').style.display = 'none';
            document.getElementById('section8Section').style.display = 'none';
            setVal('fmrNotes', '');
            setVal('hubContribution', '');
            setVal('tenantContribution', '');
        }

        // Emergency contact
        setVal('emergencyContactName', tenant.emergencyContact?.name || '');
        setVal('emergencyContactPhone', tenant.emergencyContact?.phone || '');
        setVal('emergencyContactEmail', tenant.emergencyContact?.email || '');
        setVal('emergencyContactAddress', tenant.emergencyContact?.address || '');
        setVal('emergencyContactRelation', tenant.emergencyContact?.relation || '');

        // Authorized occupants
        setVal('authorizedOccupants', (tenant.authorizedOccupants || []).join('\n'));

        // Pets
        const hasPets = !!(tenant.pets && tenant.pets.hasPets);
        const petsCheckbox = document.getElementById('hasPets');
        if (petsCheckbox) petsCheckbox.checked = hasPets;
        const petDetailsDiv = document.getElementById('petDetails');
        if (petDetailsDiv) petDetailsDiv.style.display = hasPets ? 'block' : 'none';
        setVal('petCount', tenant.pets?.count ?? '');
        setVal('petFee', tenant.pets?.fee ?? '');
        setVal('petNonRefundableFee', tenant.pets?.nonRefundableFee ?? '');
        setVal('petMonthlyRent', tenant.pets?.monthlyRent ?? '');
        setVal('petDepositIncrease', tenant.pets?.depositIncrease ?? '');
        updatePetFields();
        if (tenant.pets && Array.isArray(tenant.pets.details)) {
            tenant.pets.details.forEach((pet, i) => {
                const setPetVal = (cls, val) => {
                    const el = document.querySelector(`.${cls}[data-index="${i}"]`);
                    if (el) el.value = val ?? '';
                };
                setPetVal('pet-type', pet.type);
                setPetVal('pet-name', pet.name);
                setPetVal('pet-breed', pet.breed);
                setPetVal('pet-weight', pet.weight);
                setPetVal('pet-age', pet.age);
                setPetVal('pet-gender', pet.gender);
                setPetVal('pet-vaccination', pet.vaccination);
            });
        }

        // Lease renewal
        setVal('leaseRenewal', tenant.leaseRenewal || 'renew');

        // Cars
        const hasCar = !!(tenant.cars && tenant.cars.hasCar);
        const hasCarCheckbox = document.getElementById('hasCar');
        if (hasCarCheckbox) hasCarCheckbox.checked = hasCar;
        const carDetailsDiv = document.getElementById('carDetails');
        if (carDetailsDiv) carDetailsDiv.style.display = hasCar ? 'block' : 'none';
        setVal('carCount', tenant.cars?.count || 1);
        updateCarFields();
        if (tenant.cars && Array.isArray(tenant.cars.details)) {
            tenant.cars.details.forEach((car, i) => {
                const setCarVal = (cls, val) => {
                    const el = document.querySelector(`.${cls}[data-index="${i}"]`);
                    if (el) el.value = val ?? '';
                };
                setCarVal('car-make', car.make);
                setCarVal('car-model', car.model);
                setCarVal('car-color', car.color);
                setCarVal('car-plate', car.licensePlate);
                setCarVal('car-year', car.year);
            });
        }

        const propertySelect = document.getElementById('tenantProperty');
        if (leaseId) {
            const property = (state.properties || []).find(item => String(item._id) === propertyId);
            propertySelect.innerHTML = `<option value="${escapeHtml(propertyId)}">${escapeHtml(property?.name || propertyId)}</option>`;
            const unitId = String(tenant.unitId?._id || tenant.unitId || '');
            const unit = [...tenantUnits,...(state.allUnits || [])].find(item => String(item._id) === unitId);
            document.getElementById('tenantUnit').innerHTML = `<option value="${escapeHtml(unitId)}">${escapeHtml(unit ? `Unit ${unit.number}` : unitId || 'No unit')}</option>`;
        } else {
            if (propertySelect) {
                propertySelect.innerHTML = '<option value="">Current property</option>' + (state.properties || []).map(property => `<option value="${escapeHtml(property._id)}">${escapeHtml(property.name)}</option>`).join('');
                propertySelect.value = propertyId;
                propertySelect.disabled = portfolioMode;
            }
            renderTenantUnitOptions(tenantUnits, tenant.unitId);
        }

        setTenantFormHistorical(!!leaseId);
        // Update form handler for edit mode
        const form = document.getElementById('addTenantForm');
        if (leaseId) {
            if (leaseId === 'transfer') document.getElementById('tenantFormHeading').textContent = 'Previous tenancy: form before transfer';
            form.dataset.editMode = 'false';
            delete form.dataset.tenantId;
            form.onsubmit = event => event.preventDefault();
            openModal('addTenantModal');
            return;
        }
        const submitButton = form.querySelector('button[type="submit"]');
        if (submitButton) submitButton.textContent = 'Update Tenant';

        // Store the tenantId for update and mark as edit mode
        form.dataset.editMode = 'true';
        form.dataset.tenantId = tenantId;
        form.dataset.propertyId = propertyId;
        form.dataset.portfolioMode = portfolioMode ? 'true' : 'false';
        if (transfer) configureTenantTransfer(tenant, propertyId, form);

        // Remove the previous event listener and add new one
        form.onsubmit = null;
        form.onsubmit = async (e) => {
            e.preventDefault();
            if (transfer) await submitTenantTransfer(tenantId, form);
            else await handleUpdateTenant(tenantId);
        };
        openModal('addTenantModal');
    } catch (error) {
        console.error('Error editing tenant:', error);
        showNotification(error.message || 'Error editing tenant', 'error');
    }
}

function configureTenantTransfer(tenant, propertyId, form) {
    const destinations = (state.properties || []).filter(property => String(property._id) !== propertyId);
    if (!destinations.length) throw new Error('No other managed property is available for this transfer');
    const field = id => document.getElementById(id);
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const lastDay = field('transferLastDay');
    lastDay.min = String(tenant.leaseStart).slice(0,10);
    lastDay.max = [formatDateForInput(yesterday), String(tenant.leaseEnd || '9999-12-31').slice(0,10)].sort()[0];
    if (lastDay.max < lastDay.min) throw new Error('Only completed moves with separate move-out and move-in dates can be recorded');
    lastDay.value = lastDay.max;
    form.dataset.transfer = 'true';
    const source = state.properties.find(property => String(property._id) === propertyId);
    const unitId = tenant.unitId?._id || tenant.unitId;
    const unit = [tenant.unitId,...(state.units || []),...(state.allUnits || [])].find(item => String(item?._id) === String(unitId));
    field('tenantTransferOrigin').textContent = `Moving ${tenant.name} from ${source?.name || propertyId}, unit ${unit?.number || unitId}.`;
    field('tenantFormHeading').textContent = 'Transfer tenant';
    field('tenantTransferReview').hidden = field('tenantTransferReview').disabled = false;
    const property = field('tenantProperty');
    property.disabled = false;
    property.innerHTML = '<option value="">Select destination property</option>' + destinations.map(p => `<option value="${escapeHtml(p._id)}">${escapeHtml(p.name)}</option>`).join('');
    property.value = '';
    renderTenantUnitOptions([]);
    field('leaseStart').max = field('transferReturnedAt').max = formatDateForInput(new Date());
    field('transferReturnedAt').min = lastDay.min;
    field('transferDisposition').value = 'maintenance';
    for (const id of ['leaseEnd','deposit','baseRent','leaseType','fmrNotes','hubContribution','tenantContribution','additionalFeeType','additionalFeeLabel','additionalFeeAmount','waterFee','trashFee','adminFee','tenantParking','tenantAccessCode','petNonRefundableFee','petMonthlyRent','petDepositIncrease','transferFirstRent']) field(id).value = '';
    field('leaseType').dispatchEvent(new Event('change'));
    field('additionalFeeType').dispatchEvent(new Event('change'));
    field('deposit').required = true;
    field('leaseRenewal').value = 'renew';
    field('leaseStatus').value = 'active';
    field('leaseStatus').disabled = true;
    form.querySelector('button[type="submit"]').textContent = 'Confirm transfer';
    updateTenantTransferDates();
}

function updateTenantTransferDates() {
    const date = document.getElementById('transferLastDay').value;
    if (!date) return;
    const period = new Date(`${date}T12:00:00`);
    const tenant = getWorkspaceTenantRecord(document.getElementById('addTenantForm').dataset.tenantId);
    document.getElementById('transferFinalRent').value = computeExpectedRentForMonth(tenant, period, 'rent').toFixed(2);
    document.getElementById('transferReturnedAt').value = date;
    period.setDate(period.getDate() + 1);
    const start = document.getElementById('leaseStart');
    start.min = start.value = formatDateForInput(period);
}

async function loadTenantTransferUnits(form, property) {
    renderTenantUnitOptions([]);
    if (!property) return;
    try {
        const response = await fetch(`${API_URL}/properties/${property}/units`);
        if (!response.ok) throw new Error('Unable to load destination units');
        const data = await response.json();
        if (!Array.isArray(data.property?.units)) throw new Error('Unable to load destination units');
        if (!form.dataset.transfer || document.getElementById('tenantProperty').value !== property) return;
        const vacant = data.property.units.filter(unit => unit.status === 'vacant');
        renderTenantUnitOptions(vacant);
        if (!vacant.length) showNotification('This property has no vacant units.', 'info');
    } catch (error) {
        if (form.dataset.transfer && document.getElementById('tenantProperty').value === property) showNotification(error.message, 'error');
    }
}

async function submitTenantTransfer(tenantId, form) {
    const submit = form.querySelector('button[type="submit"]');
    if (submit.disabled) return;
    submit.disabled = true;
    const field = id => document.getElementById(id).value;
    const propertyId = form.dataset.propertyId;
    try {
        const tenant = readTenantEditForm(getWorkspaceTenantRecord(tenantId));
        tenant.leaseStart = field('leaseStart');
        tenant.leaseEnd = field('leaseEnd');
        const destinationPropertyId = field('tenantProperty');
        if (!destinationPropertyId || !tenant.unitId) throw new Error('Select a destination property and a vacant unit');
        if (tenant.leaseEnd < tenant.leaseStart) throw new Error('Lease end cannot precede the new lease start');
        const token = localStorage.getItem('token');
        if (!token) throw new Error('Sign in as a manager to transfer a tenant');
        const response = await fetch(`${API_URL}/properties/${propertyId}/tenants/${tenantId}/transfer`, {
            method:'POST', headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`}, body:JSON.stringify({
                destinationPropertyId, tenant, firstMonthRent:Number(field('transferFirstRent')),
                termination:{effectiveDate:field('transferLastDay'), finalRent:Number(field('transferFinalRent')),
                    possessionReturned:true, returnedAt:field('transferReturnedAt'), unitDisposition:field('transferDisposition')}
            })
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.message || 'Transfer could not be completed');
        closeModal('addTenantModal');
        invalidateCache('tenants','units','payments');
        if (typeof invalidatePortfolioGraphicsCache === 'function') invalidatePortfolioGraphicsCache();
        for (const key of Object.keys(state.portfolioPageCache || {})) {
            if (/^\/api\/portfolio\/(summary|properties|tenants|units|rent|upcoming)\?/.test(key)) delete state.portfolioPageCache[key];
        }
        state.portfolioOverviewLoaded = false;
        state.portfolioPaymentsLoaded = false;
        state.propertyOverviewData = null;
        showNotification('Tenant transferred. The original tenancy and ledger have been preserved.', 'success');
        try {
            await loadAllUnitsAndTenants();
            if (state.currentProperty?._id) await Promise.all([loadTenants(state.currentProperty._id,true),loadUnits(state.currentProperty._id,true),loadPayments(state.currentProperty._id,true)]);
            if (state.portfolioMode) await renderUnifiedPortfolioWorkspace(false);
            else renderTenants();
        } catch (error) {
            showNotification('Transfer saved. Reload the workspace to see both records.', 'info');
        }
    } catch (error) {
        showNotification(error.message, 'error');
    } finally {
        submit.disabled = false;
    }
}

function readTenantEditForm(tenant) {
    const newUnitId = document.getElementById('tenantUnit').value;

    // Gather car info if "Has Car(s)" is checked
    let cars = [];
    if (document.getElementById('hasCar').checked) {
        const carCount = parseInt(document.getElementById('carCount').value) || 0;
        for (let i = 0; i < carCount; i++) {
            cars.push({
                make: document.querySelector(`.car-make[data-index="${i}"]`)?.value || '',
                model: document.querySelector(`.car-model[data-index="${i}"]`)?.value || '',
                color: document.querySelector(`.car-color[data-index="${i}"]`)?.value || '',
                licensePlate: document.querySelector(`.car-plate[data-index="${i}"]`)?.value || '',
                year: document.querySelector(`.car-year[data-index="${i}"]`).value || ''
            });
        }
    }

    // Gather pet info if "Has Pets" is checked
    let pets = {
        hasPets: document.getElementById('hasPets').checked,
        count: document.getElementById('hasPets').checked ? Number(document.getElementById('petCount').value) : 0,
        fee: document.getElementById('hasPets').checked ? Number(document.getElementById('petFee')?.value) || 0 : 0,
        nonRefundableFee: document.getElementById('hasPets').checked ? Number(document.getElementById('petNonRefundableFee')?.value) || 0 : 0,
        monthlyRent: document.getElementById('hasPets').checked ? Number(document.getElementById('petMonthlyRent')?.value) || 0 : 0,
        depositIncrease: document.getElementById('hasPets').checked ? Number(document.getElementById('petDepositIncrease')?.value) || 0 : 0,
        details: []
    };
    if (pets.hasPets) {
        pets.details = Array.from(document.querySelectorAll('.pet-field-group')).map((group, i) => ({
            type: group.querySelector('.pet-type')?.value || '',
            name: group.querySelector('.pet-name')?.value || '',
            breed: group.querySelector('.pet-breed')?.value || '',
            weight: group.querySelector('.pet-weight')?.value || '',
            age: group.querySelector('.pet-age')?.value || '',
            gender: group.querySelector('.pet-gender')?.value || '',
            vaccination: group.querySelector('.pet-vaccination')?.value || ''
        }));
    }

    return {
        name: document.getElementById('tenantName').value,
        phone: document.getElementById('tenantPhone').value,
        email: document.getElementById('tenantEmail').value,
        parking: document.getElementById('tenantParking').value.trim(),
        accessCode: document.getElementById('tenantAccessCode').value.trim(),
        leaseHolders: getLeaseHoldersFromForm(),
        emergencyContact: {
            name: document.getElementById('emergencyContactName').value,
            phone: document.getElementById('emergencyContactPhone').value,
            email: document.getElementById('emergencyContactEmail').value,
            address: document.getElementById('emergencyContactAddress').value, 
            relation: document.getElementById('emergencyContactRelation').value
        },
        authorizedOccupants: document.getElementById('authorizedOccupants').value
            .split('\n')
            .map(s => s.trim())
            .filter(Boolean),
        pets,
        cars: {
            hasCar: document.getElementById('hasCar').checked,
            count: document.getElementById('hasCar').checked ? (parseInt(document.getElementById('carCount').value) || 0) : 0,
            details: cars
        },
        additionalFee: {
            type: document.getElementById('additionalFeeType').value,
            label: document.getElementById('additionalFeeLabel').value,
            amount: Number(document.getElementById('additionalFeeAmount').value) || 0
        },
        leaseRenewal: document.getElementById('leaseRenewal').value,
        unitId: newUnitId,
    leaseStart: dateInputToISOAtNoon(document.getElementById('leaseStart').value),
    leaseEnd: dateInputToISOAtNoon(document.getElementById('leaseEnd').value),
        baseRent: Number(document.getElementById('baseRent').value),
        deposit: Number(document.getElementById('deposit').value) || 0,
        waterFee: Number(document.getElementById('waterFee').value) || 0,
        trashFee: Number(document.getElementById('trashFee').value) || 0,
        adminFee: Number(document.getElementById('adminFee').value) || 0,
        leaseType: document.getElementById('leaseType').value,
        fmrNotes: document.getElementById('leaseType').value === 'fmr' ? document.getElementById('fmrNotes').value : '',
        hubContribution: document.getElementById('leaseType').value === 'section8' ? Number(document.getElementById('hubContribution').value) : 0,
        tenantContribution: document.getElementById('leaseType').value === 'section8' ? Number(document.getElementById('tenantContribution').value) : 0,
        leaseStatus: document.getElementById('leaseStatus').value,
        status: tenant.status || 'active'
    };
}

async function handleUpdateTenant(tenantId) {
    const tenant = getWorkspaceTenantRecord(tenantId);
    if (!tenant) return showNotification('Tenant not found', 'error');
    const tenantData = readTenantEditForm(tenant);
    if (tenantData.leaseStatus === 'terminated' && tenant.leaseStatus !== 'terminated') {
        showNotification('Use Terminate lease on the tenant card to review final rent and possession', 'error');
        return;
    }
    // Validate lease dates
    if (new Date(tenantData.leaseStart) > new Date(tenantData.leaseEnd)) {
        showNotification('Lease end date must be after start date', 'error');
        return;
    }
    showLoader();
    try {
        // Update tenant
        const form = document.getElementById('addTenantForm');
        const propertyId = form.dataset.propertyId || portfolioPropertyId(tenant);
        const portfolioMode = form.dataset.portfolioMode === 'true';
        const response = await fetch(`${API_URL}/properties/${propertyId}/tenants/${tenantId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(tenantData)
        });

        const result = await response.json();
        if (!response.ok) throw new Error(result.message || 'Failed to update tenant');

        invalidateCache('tenants','units','payments');
        state.portfolioPaymentsLoaded = false;
        state.propertyOverviewData = null;
        // Reset form and close modal
        form.reset();
        form.dataset.editMode = 'false';
        form.dataset.tenantId = '';
        form.dataset.propertyId = '';
        form.dataset.portfolioMode = 'false';
        form.onsubmit = null;
        const propertySelect = document.getElementById('tenantProperty');
        if (propertySelect) propertySelect.disabled = false;
        
        // Reset the submit button text
        const submitButton = form.querySelector('button[type="submit"]');
        submitButton.textContent = 'Add Tenant';
        
    // The original global addEventListener('submit', handleAddTenant) remains.
    // Avoid assigning form.onsubmit here to prevent duplicate submission handlers
    // which caused double tenant creation.
        
        closeModal('addTenantModal');
        showNotification('Tenant updated successfully', 'success');
        try {
            if (portfolioMode) {
                updateWorkspaceTenant(result);
                await renderUnifiedPortfolioWorkspace(false);
            } else {
                await Promise.all([
                    refreshContent('tenants'),
                    refreshContent('units'),
                    refreshContent('payments')
                ]);
                runWhenIdle(() => loadAllUnitsAndTenants());
            }
        } catch (error) {
            showNotification('Tenant was saved. Reload the workspace to see updated details.','info');
        }
    } catch (error) {
        console.error('Error updating tenant:', error);
        showNotification(error.message || 'Error updating tenant', 'error');
    } finally {
        hideLoader();
    }
}

// Add this function to populate unit select when opening the tenant modal
function renderTenantUnitOptions(unitsSource = [], selectedUnitId = '') {
    const unitSelect = document.getElementById('tenantUnit');
    const statusHint = document.getElementById('tenantUnitStatusHint');
    if (!unitSelect) return;

    const selectedId = selectedUnitId ? String(selectedUnitId._id || selectedUnitId) : '';
    const relevantUnits = unitsSource.filter(unit => {
        const unitId = String(unit._id || '');
        return ['vacant', 'maintenance', 'occupied'].includes(unit.status) || (selectedId && unitId === selectedId);
    });

    unitSelect.innerHTML = `
        <option value="">Select a unit</option>
        ${relevantUnits.map(unit => {
            const unitId = String(unit._id || '');
            const isSelected = selectedId && unitId === selectedId;
            const isMaintenance = unit.status === 'maintenance';
            const isOccupied = unit.status === 'occupied';
            const isDisabled = (isMaintenance || isOccupied) && !isSelected;
            const statusLabel = isMaintenance
                ? ' - Unit in Maintenance'
                : (isOccupied ? ' - Unit Occupied' : '');
            return `
                <option value="${unit._id}" ${isSelected ? 'selected' : ''} ${isDisabled ? 'disabled' : ''}>
                    Unit ${unit.number} - ${unit.bedrooms} bed, ${unit.bathrooms} bath${statusLabel}
                </option>
            `;
        }).join('')}
    `;

    if (statusHint) {
        statusHint.style.display = relevantUnits.some(unit => unit.status === 'maintenance' || unit.status === 'occupied') ? 'block' : 'none';
    }
}

function populateUnitSelect() {
    const propSelect = document.getElementById('tenantProperty');
    const form = document.getElementById('addTenantForm');
    if (form?.dataset?.transfer === 'true') return loadTenantTransferUnits(form, propSelect.value);

    // Determine which property's units to show: selected fallback property, else current property
    let unitsSource = state.units || [];
    const allUnits = state.allUnits || [];
    const selectedPropId = propSelect?.value || '';
    if (selectedPropId && Array.isArray(allUnits) && allUnits.length) {
        const pid = selectedPropId;
        unitsSource = allUnits.filter(u => {
            const upid = u.projectId || u.propertyId || u.project;
            return upid && String(upid) === String(pid);
        });
    }

    renderTenantUnitOptions(unitsSource);
}

//  deleteTenant function
async function deleteTenant(tenantId) {
    if (!confirm('Are you sure you want to delete this tenant?')) {
        return;
    }
   showLoader();
    try {
        const tenant = state.tenants.find(t => t._id === tenantId);
        if (!tenant) throw new Error('Tenant not found');

        const response = await fetch(`${API_URL}/properties/${state.currentProperty._id}/tenants/${tenantId}`, {
            method: 'DELETE'
        });

        const result = await response.json();
        if (!response.ok) throw new Error(result.message || 'Failed to delete tenant');

        // Reload both tenants and units using universal refresh
        invalidateCache('tenants', 'units');
        await Promise.all([
            refreshContent('tenants'),
            refreshContent('units')
        ]);

        showNotification('Tenant deleted successfully', 'success');
    } catch (error) {
        console.error('Error deleting tenant:', error);
        showNotification(error.message || 'Error deleting tenant', 'error');
           } finally {
        hideLoader(); 
    }
}
