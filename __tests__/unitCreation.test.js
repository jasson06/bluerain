const fs = require('fs');
const path = require('path');
const vm = require('vm');

function setup() {
    const oldUnits = Array.from({length: 15}, (_, index) => ({
        _id: `unit-${index}`, projectId: 'property-1', number: String(index + 1), bedrooms: 1, bathrooms: 1
    }));
    const unit = {_id: 'unit-new', projectId: 'property-1', number: '16', bedrooms: 1, bathrooms: 1};
    const elements = {};
    for (const [id, value] of Object.entries({
        unitNumber: '16', unitFloor: '1', unitSqft: '1000', unitRent: '1000',
        unitBedrooms: '1', unitBathrooms: '1', unitStatus: 'vacant',
        waterAccountNumber: '', waterProvider: '', waterStatus: '', waterUnder: '',
        gasAccountNumber: '', gasProvider: '', gasStatus: '', gasUnder: '',
        electricityAccountNumber: '', electricityProvider: '', electricityStatus: '', electricityUnder: ''
    })) elements[id] = {value};
    const pager = {
        setAttribute: jest.fn(), querySelector: () => ({}), querySelectorAll: () => []
    };
    const grid = {
        innerHTML: '', classList: {add: jest.fn()},
        insertAdjacentElement: (position, node) => {elements[node.id] = node;}
    };
    elements.unitsGrid = grid;
    const form = {
        dataset: {}, reset: jest.fn(), addEventListener: jest.fn(),
        querySelector: () => ({textContent: ''})
    };
    elements.addUnitForm = form;
    const state = {
        currentProperty: {_id: 'property-1'}, currentTab: 'units',
        units: [...oldUnits], allUnits: [...oldUnits], propertyOverviewData: {},
        portfolioOverviewLoaded: true,
        portfolioPageCache: {
            '/api/portfolio/summary?a=1': {}, '/api/portfolio/properties?a=1': {},
            '/api/portfolio/units?a=1': {}, '/api/portfolio/tenants?a=1': {}
        }
    };
    const fetch = jest.fn()
        .mockResolvedValueOnce({ok: true, json: async () => ({unit})})
        .mockResolvedValueOnce({ok: true, json: async () => ({property: {units: [...oldUnits, unit]}})});
    const context = vm.createContext({
        state, API_URL: '/api', fetch, document: {
            getElementById: id => elements[id] || null,
            createElement: () => pager,
            querySelectorAll: () => []
        },
        console: {log: jest.fn(), error: jest.fn()},
        shouldUseCache: jest.fn(() => true), touchCache: jest.fn(), invalidateCache: jest.fn(),
        invalidatePortfolioGraphicsCache: jest.fn(),
        getUnitProfileFormData: () => ({}), collectUnitEquipment: () => [],
        showLoader: jest.fn(), hideLoader: jest.fn(), closeModal: jest.fn(),
        showNotification: jest.fn(), populateUnitSelect: jest.fn(),
        populateMaintenanceUnitSelect: jest.fn(), updateTabCounts: jest.fn(),
        loadUnitCardPhotos: jest.fn(), escapeHtml: String
    });
    for (const file of ['shared-utilities.js', 'units.js']) {
        vm.runInContext(fs.readFileSync(path.join(__dirname, '../dist/property-management/js', file), 'utf8'), context);
    }
    const submit = () => context.handleAddUnit({preventDefault: jest.fn(), target: form});
    return {context, state, form, grid, fetch, unit, submit};
}

test('adding a unit bypasses the cache and shows the new unit on its page without changing sections', async () => {
    const {context, state, grid, fetch, unit, submit} = setup();
    await submit();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[0][1].method).toBe('POST');
    expect(fetch.mock.calls[1][0]).toBe('/api/properties/property-1/units');
    expect(context.shouldUseCache).not.toHaveBeenCalled();
    expect(state.units).toHaveLength(16);
    expect(state.allUnits).toContainEqual(unit);
    expect(state.propertyRecordPages.unitsGrid.page).toBe(2);
    expect(grid.innerHTML).toContain('Unit 16');
    expect(state.currentTab).toBe('units');
    expect(context.updateTabCounts).toHaveBeenCalled();
    expect(context.populateUnitSelect).toHaveBeenCalled();
    expect(context.closeModal).toHaveBeenCalledWith('addUnitModal');
    expect(context.showNotification).toHaveBeenCalledWith('Unit added successfully', 'success');
    expect(state.propertyOverviewData).toBeNull();
    expect(state.portfolioOverviewLoaded).toBe(false);
    expect(Object.keys(state.portfolioPageCache)).toEqual(['/api/portfolio/tenants?a=1']);
    expect(context.invalidatePortfolioGraphicsCache).toHaveBeenCalled();
});

test('a failed refresh reports the saved unit without inviting a duplicate submission', async () => {
    const {context, form, fetch, submit} = setup();
    fetch.mockReset()
        .mockResolvedValueOnce({ok: true, json: async () => ({unit: {_id: 'new'}})})
        .mockResolvedValueOnce({ok: false});
    await submit();
    expect(context.closeModal).toHaveBeenCalledWith('addUnitModal');
    expect(form.reset).toHaveBeenCalled();
    expect(context.showNotification).toHaveBeenCalledWith(
        'Unit added, but the units list could not refresh. Reopen Units to retry.', 'error'
    );
    expect(context.showNotification).not.toHaveBeenCalledWith('Unit added successfully', 'success');
});

test('a failed creation keeps the form open and does not reload units', async () => {
    const {context, form, fetch, submit} = setup();
    fetch.mockReset().mockResolvedValue({ok: false, json: async () => ({message: 'Unit already exists'})});
    await submit();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(context.closeModal).not.toHaveBeenCalled();
    expect(form.reset).not.toHaveBeenCalled();
    expect(context.showNotification).toHaveBeenCalledWith('Unit already exists', 'error');
});

test('a late units response does not replace a different property', async () => {
    const {context, state, fetch, submit} = setup();
    let finish;
    fetch.mockReset()
        .mockResolvedValueOnce({ok: true, json: async () => ({unit: {_id: 'new', projectId: 'property-1'}})})
        .mockReturnValueOnce(new Promise(resolve => {finish = resolve;}));
    const pending = submit();
    await new Promise(setImmediate);
    state.currentProperty = {_id: 'property-2'};
    state.units = [{_id: 'other', number: 'Other'}];
    finish({ok: true, json: async () => ({property: {units: [{_id: 'new'}]}})});
    await pending;
    expect(state.units).toEqual([{_id: 'other', number: 'Other'}]);
    expect(context.closeModal).not.toHaveBeenCalled();
    expect(context.showNotification).toHaveBeenCalledWith('Unit added successfully', 'success');
});

test('an older units load cannot overwrite the refreshed list after creation', async () => {
    const {context, state, fetch, unit, submit} = setup();
    let finishOld;
    fetch.mockReset()
        .mockReturnValueOnce(new Promise(resolve => {finishOld = resolve;}))
        .mockResolvedValueOnce({ok: true, json: async () => ({unit})})
        .mockResolvedValueOnce({ok: true, json: async () => ({property: {units: [...state.units, unit]}})});
    const oldLoad = context.loadUnits('property-1', true);
    await submit();
    finishOld({ok: true, json: async () => ({property: {units: []}})});
    await oldLoad;
    expect(state.units).toHaveLength(16);
    expect(state.units[15]._id).toBe('unit-new');
});

test('opening a new unit after cancelling an edit restores the create handler', () => {
    const {context, form} = setup();
    form.onsubmit = jest.fn();
    form.dataset.editMode = 'true';
    context.resetUnitForm();
    expect(form.onsubmit).toBeNull();
    expect(form.dataset.editMode).toBe('false');
    expect(form.addEventListener).toHaveBeenCalledWith('submit', context.handleAddUnit);
});
