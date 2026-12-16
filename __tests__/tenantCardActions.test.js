const fs = require('fs');
const path = require('path');
const vm = require('vm');

const readScript = name => fs.readFileSync(path.join(__dirname, '../dist/property-management/js', name), 'utf8');

function renderCard(mode, notesHistory = []) {
    const tenant = {_id: 'tenant-a', name: 'Alex & Sam <Smith>', leaseStatus: 'active', notesHistory};
    const list = {innerHTML: '', querySelectorAll: () => []};
    const context = vm.createContext({
        document: {getElementById: () => list},
        state: {tenants: [tenant], units: []},
        currentTenantTab: 'active',
        getUnifiedCurrentPropertyPayments: () => [],
        propertyRecordPage: (id, items) => items,
        localStorage: {getItem: () => 'Management'},
        computeTenantMonthTotals: () => ({paid: 0, expected: 0}),
        escapeHtml: text => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
        portfolioDate: () => 'Not set',
        portfolioMoney: () => '$0.00',
        renderPortfolioTenantNotesBadge: () => '',
        openPortfolioRecordDrawer: jest.fn(),
        viewTenantDetails: jest.fn(),
        editTenant: jest.fn()
    });

    const tenantSource = readScript('tenants.js');
    vm.runInContext(tenantSource.slice(0,tenantSource.indexOf('// Reset car fields on form reset')),context);
    context.formatDateDisplay = value => String(value || '');
    context.tenantCurrency = value => `$${Number(value || 0).toFixed(2)}`;
    vm.runInContext(readScript('notes.js'), context);
    if (mode === 'property') {
        const source = readScript('tenants.js');
        vm.runInContext(source.slice(source.indexOf('function renderTenants()'), source.indexOf('async function sendTenantCardNote(')), context);
        context.renderTenants();
        return {html: list.innerHTML, context};
    }
    const source = readScript('portfolio-dashboard.js');
    const start = source.indexOf('function renderPortfolioTenantGridCard(');
    vm.runInContext(source.slice(start, source.indexOf('\n', start)), context);
    if (mode === 'portfolio override') {
        const overrides = readScript('property-management.js');
        vm.runInContext(overrides.slice(
            overrides.indexOf('const renderPortfolioTenantGridCardBase='),
            overrides.indexOf('const renderTenantDetailsWithLedgerBase=')
        ), context);
    }
    return {html: context.renderPortfolioTenantGridCard({tenant, notesCount: 0}), context};
}

    describe.each(['property', 'portfolio override'])('%s tenant note deletion', mode => {
        function setupDeletion() {
            const notes = [{_id: 'note-a', text: 'Delete this'}, {_id: 'note-b', text: 'Keep this'}];
            const {html, context} = renderCard(mode, notes);
            const source = readScript('tenants.js');
            vm.runInContext(source.slice(source.indexOf('async function deleteTenantCardNote('), source.indexOf('async function viewTenantDetails(')), context);
            const other = {_id: 'tenant-b', notesHistory: [{_id: 'note-c', text: 'Other tenant'}]};
            context.state.tenants.push(other);
            context.state.allTenants = [...context.state.tenants];
            context.state.portfolioWorkspaceMode = mode === 'property' ? 'properties' : 'tenants';
            context.state.portfolioTenantView = 'grid';
            context.state.portfolioPageCache = {'/api/portfolio/tenants?page=1': {}, '/api/portfolio/rent?page=1': {}};
            context.state.portfolioNotesContext = {type: 'tenant', id: 'tenant-a'};
            context.state.notesDrawerContext = {type: 'tenant', id: 'tenant-a'};
            context.invalidateCache = jest.fn();
            context.renderPortfolioNotesPanel = jest.fn();
            context.renderNotesDrawerMessages = jest.fn();
            context.confirm = jest.fn(() => true);
            context.fetch = jest.fn(async () => ({ok: true, json: async () => ({notes: [notes[1]]})}));
            context.renderTenants = jest.fn();
            context.renderUnifiedPortfolioWorkspace = jest.fn();
            context.showNotification = jest.fn();
            context.console = {error: jest.fn()};
            const button = html.match(/<button[^>]*class="tenant-card-note-delete"[^>]*>/)[0];
            const handler = button.match(/onclick="([^"]+)"/)[1];
            const messages = {innerHTML: 'Delete this', scrollTop: 17};
            const count = {textContent: '2'};
            const badge = {innerHTML: '2'};
            const card = {querySelector: selector => ({
                '.tenant-card-thread .maintenance-thread-messages': messages,
                '[data-tenant-card-note-count]': count,
                '.portfolio-note-count': badge
            })[selector]};
            context.deleteButton = {dataset: {tenantId: 'tenant-a', noteId: 'note-a'}, closest: () => card};
            const event = {preventDefault: jest.fn(), stopPropagation: jest.fn(), currentTarget: context.deleteButton};
            context.clickEvent = event;
            const click = () => vm.runInContext(`(function(event) { return ${handler}; }).call(deleteButton, clickEvent)`, context);
            return {context, event, click, notes, other, messages, count, badge};
        }

        test('clicking the rendered trash control confirms once, deletes once, and updates the correct tenant', async () => {
            const {context, event, click, notes, other, messages, count, badge} = setupDeletion();
            await click();
            expect(event.preventDefault).toHaveBeenCalledTimes(1);
            expect(event.stopPropagation).toHaveBeenCalledTimes(1);
            expect(context.confirm).toHaveBeenCalledTimes(1);
            expect(context.fetch).toHaveBeenCalledTimes(1);
            expect(context.fetch).toHaveBeenCalledWith('/api/tenants/tenant-a/notes/note-a', {method: 'DELETE'});
            expect(context.state.tenants[0].notesHistory).toEqual([notes[1]]);
            expect(context.state.allTenants[0].notesHistory).toEqual([notes[1]]);
            expect(context.state.tenants[1]).toBe(other);
            expect(messages.innerHTML).toContain('Keep this');
            expect(messages.innerHTML).not.toContain('Delete this');
            expect(messages.scrollTop).toBe(17);
            expect(count.textContent).toBe(1);
            expect(badge.innerHTML).toContain('1');
            expect(context.state.portfolioPageCache['/api/portfolio/tenants?page=1']).toBeUndefined();
            expect(context.state.portfolioPageCache['/api/portfolio/rent?page=1']).toBeDefined();
            expect(context.renderPortfolioNotesPanel).toHaveBeenCalledTimes(1);
            expect(context.renderNotesDrawerMessages).toHaveBeenCalledWith([notes[1]]);
            expect(context.renderTenants).not.toHaveBeenCalled();
            expect(context.renderUnifiedPortfolioWorkspace).not.toHaveBeenCalled();
            expect(readScript('tenants.js')).not.toContain("querySelectorAll('.tenant-card-note-delete')");
        });

        test('cancelling the rendered delete action leaves all notes untouched', async () => {
            const {context, click, notes} = setupDeletion();
            context.confirm.mockReturnValue(false);
            await click();
            expect(context.fetch).not.toHaveBeenCalled();
            expect(context.state.tenants[0].notesHistory).toEqual(notes);
            expect(context.renderTenants).not.toHaveBeenCalled();
            expect(context.renderUnifiedPortfolioWorkspace).not.toHaveBeenCalled();
        });

        test('a failed delete keeps the notes and displays an error', async () => {
            const {context, click, notes, messages} = setupDeletion();
            context.fetch.mockResolvedValue({ok: false});
            await click();
            expect(context.state.tenants[0].notesHistory).toEqual(notes);
            expect(messages.innerHTML).toBe('Delete this');
            expect(context.showNotification).toHaveBeenCalledWith('Could not delete tenant note', 'error');
            expect(context.renderTenants).not.toHaveBeenCalled();
            expect(context.renderUnifiedPortfolioWorkspace).not.toHaveBeenCalled();
        });

        test('deleting the last note shows the empty state immediately', async () => {
            const {context, click, messages, count} = setupDeletion();
            context.fetch.mockResolvedValue({ok: true, json: async () => ({notes: []})});
            await click();
            expect(messages.innerHTML).toContain('No notes yet.');
            expect(count.textContent).toBe(0);
            expect(context.renderUnifiedPortfolioWorkspace).not.toHaveBeenCalled();
            expect(context.renderTenants).not.toHaveBeenCalled();
        });

        test('an invalid server response does not clear the visible notes', async () => {
            const {context, click, notes, messages} = setupDeletion();
            context.fetch.mockResolvedValue({ok: true, json: async () => ({})});
            await click();
            expect(messages.innerHTML).toBe('Delete this');
            expect(context.state.tenants[0].notesHistory).toEqual(notes);
            expect(context.showNotification).toHaveBeenCalledWith('Could not delete tenant note', 'error');
        });

        test('ignores repeated clicks while a delete is pending', async () => {
            const {context, click} = setupDeletion();
            let finish;
            context.fetch.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
            const first = click();
            await click();
            expect(context.fetch).toHaveBeenCalledTimes(1);
            expect(context.confirm).toHaveBeenCalledTimes(1);
            finish({ok: true, json: async () => ({notes: []})});
            await first;
            expect(context.deleteButton.disabled).toBe(false);
        });
    });
describe.each(['property', 'portfolio', 'portfolio override'])('%s tenant card actions', mode => {
    test('notes show their saved author, never the currently signed-in viewer for legacy notes', () => {
        const {html} = renderCard(mode, [
            {_id: 'note-a', text: 'Authored note', authorRole: 'manager', authorName: 'Original <Manager>'},
            {_id: 'note-b', text: 'Legacy note'}
        ]);
        expect(html).toContain('Original &lt;Manager&gt;');
        expect(html).toContain('Management');
        const {html: legacy, context} = renderCard(mode, [{_id: 'old', text: 'Legacy note'}]);
        context.localStorage.getItem = () => 'Different Viewer';
        const rerendered = mode === 'property'
            ? (context.renderTenants(), context.document.getElementById().innerHTML)
            : context.renderPortfolioTenantGridCard({tenant: {_id: 'tenant-a', name: 'Tenant', notesHistory: [{_id: 'old', text: 'Legacy note'}]}});
        expect(legacy).toContain('Management');
        expect(rerendered).not.toContain('Different Viewer');
    });
    test('tenant name is an escaped, keyboard-accessible details button', () => {
        const {html, context} = renderCard(mode);
        const nameButton = html.match(/<button[^>]*class="tenant-name-button"[^>]*>[^]*?<\/button>/)[0];
        expect(nameButton).toContain('type="button"');
        expect(nameButton).toContain('Alex &amp; Sam &lt;Smith&gt;');
        vm.runInContext(nameButton.match(/onclick="([^"]+)"/)[1], context);
        if (mode === 'property') {
            expect(context.viewTenantDetails).toHaveBeenCalledWith('tenant-a');
        } else {
            expect(context.openPortfolioRecordDrawer).toHaveBeenCalledWith('tenant', 'tenant-a');
        }
        expect(html).not.toMatch(/<button[^>]*>[^<]*<i class="fas fa-eye"[^]*?Details\s*<\/button>/);
    });

    test.each(['property', 'portfolio override'])('%s tenant notes have separate hover edit and delete controls', mode => {
        const {html} = renderCard(mode, [{_id: 'note-a', text: '<b>Note</b>', createdAt: '2026-11-11'}]);
        expect(html).toContain('class="tenant-card-note-edit tenant-note-edit"');
        expect(html).toContain('aria-label="Edit note"');
        expect(html).toContain('onclick="editTenantNote(event, this)"');
        expect(html).toContain('class="tenant-card-note-delete"');
        expect(html).toContain('data-tenant-note-text data-tenant-id="tenant-a" data-note-id="note-a"');
        expect(html).toContain('&lt;b&gt;Note&lt;/b&gt;');
    });

    test('edit action remains available', async () => {
        const {html, context} = renderCard(mode);
        if (mode !== 'portfolio') {
            expect(html).toContain('aria-label="Tenant actions"');
            expect(html).toContain('data-tenant-action="edit"');
            context.getWorkspaceTenantRecord = () => ({_id:'tenant-a',projectId:'property-a'});
            context.portfolioPropertyId = () => 'property-a';
            context.state.currentProperty = {_id:'property-a'};
            await context.runTenantCardAction({dataset:{tenantId:'tenant-a',tenantAction:'edit'},closest:()=>({open:true})});
            expect(context.editTenant).toHaveBeenCalledWith('tenant-a');
            return;
        }
        const editButton = html.match(/<button[^>]*onclick="editTenant\('[^']+'\)"[^>]*>[^]*?<\/button>/)[0];
        expect(editButton).toContain('type="button"');
        expect(editButton).toContain('aria-label="Edit tenant"');
        expect(editButton).toContain('title="Edit tenant"');
        expect(editButton).toContain('aria-hidden="true"');
        expect(editButton.replace(/<[^>]+>/g, '').trim()).toBe('');
        vm.runInContext(editButton.match(/onclick="([^"]+)"/)[1], context);
        expect(context.editTenant).toHaveBeenCalledWith('tenant-a');
    });
});

describe('tenant lease history controls', () => {
    test('portfolio lease history appears at the end of the scrollable tenant info column', () => {
        const {html} = renderCard('portfolio override');
        expect(html.indexOf('Lease history (0)')).toBeGreaterThan(html.indexOf('Emergency'));
        expect(html.indexOf('Lease history (0)')).toBeLessThan(html.indexOf('portfolio-tenant-card-notes'));
        expect(html).toMatch(/Lease history \(0\)[\s\S]*?<\/details><\/div><\/div><div class="maintenance-thread compact-maintenance-thread tenant-card-thread portfolio-tenant-card-notes"/);
        const styles = fs.readFileSync(path.join(__dirname,'../dist/property-management/css/tenant-details-shared-layout.css'),'utf8');
        expect(styles).toMatch(/\.tenant-card \.portfolio-tenant-card-details\s*\{[^}]*max-height:\s*500px[^}]*overflow-y:\s*auto/);
    });

    test.each(['property', 'portfolio override'])('%s tenant card shows attachment controls and thumbnails', mode => {
        const {html} = renderCard(mode, [{
            _id: 'note-a',
            text: 'See attached',
            attachments: [
                {fileId: 'file-a', name: 'photo.jpg', mime: 'image/jpeg', thumbnail: 'data:image/jpeg;base64,YQ=='},
                {fileId: 'file-b', name: 'lease.pdf', mime: 'application/pdf'}
            ]
        }]);
        expect(html).toContain('name="attachments"');
        expect(html).toContain('fa-paperclip');
        expect(html).toContain('data:image/jpeg;base64,YQ==');
        expect(html).toContain('data-file-id="file-b"');
        expect(html).toContain('lease.pdf');
        expect(html).toContain('openTenantNoteAttachment(this)');
    });
    function setupPortfolioTenantForms() {
        const {context} = renderCard('portfolio override');
        const tenant = {_id:'tenant-b',name:'Tenant B',projectId:'property-b',unitId:'unit-b',leaseStatus:'active',leaseType:'fmr',leaseStart:'2025-01-01',leaseEnd:'2025-12-31',baseRent:900};
        const fields = {};
        const submit = {textContent:'',disabled:false};
        const form = {dataset:{},reset:jest.fn(),querySelector:()=>submit};
        const terminationModal = {dataset:{}};
        const nodes = {addTenantForm:form,tenantTerminationModal:terminationModal};
        context.document.getElementById = id => nodes[id] || (fields[id] ||= {value:'',checked:false,style:{},dispatchEvent:jest.fn()});
        context.document.querySelector = () => null;
        context.document.querySelectorAll = () => [];
        context.state.portfolioMode = true;
        context.state.currentProperty = {_id:'property-a'};
        context.state.properties = [{_id:'property-a',name:'A'},{_id:'property-b',name:'B'}];
        context.state.tenants = [];
        context.state.allTenants = [tenant];
        context.getWorkspaceTenantRecord = () => tenant;
        context.portfolioPropertyId = record => record?.projectId;
        context.API_URL = '/api';
        context.Event = class { constructor(type) { this.type = type; } };
        context.formatDateForInput = value => String(typeof value?.toISOString === 'function' ? value.toISOString() : value || '').slice(0,10);
        context.dateInputToISOAtNoon = value => value;
        for (const name of ['populateLeaseHolders','updatePetFields','updateCarFields','showNotification','openModal','closeModal','invalidateCache','showLoader','hideLoader','runWhenIdle','selectProperty']) context[name] = jest.fn();
        context.getLeaseHoldersFromForm = () => [];
        context.renderTenantUnitOptions = jest.fn();
        context.renderUnifiedPortfolioWorkspace = jest.fn().mockResolvedValue();
        context.refreshContent = jest.fn();
        context.fetch = jest.fn(async (url,options) => options
            ? {ok:true,json:async()=>({...tenant,baseRent:1000})}
            : {ok:true,json:async()=>({property:{units:[{_id:'unit-b',number:'101',status:'occupied'}]}})});
        const source = readScript('tenants.js');
        vm.runInContext(source.slice(source.indexOf('async function editTenant('),source.indexOf('// Add this function to populate unit select')),context);
        vm.runInContext(source.slice(source.indexOf('function openTenantTermination('),source.indexOf('function openAddTenantModal(')),context);
        return {context,tenant,fields,form,terminationModal};
    }

    test.each(['edit','renew'])('portfolio %s opens and saves using the tenant property without navigating', async action => {
        const {context,tenant,fields,form} = setupPortfolioTenantForms();
        await context.runTenantCardAction({dataset:{tenantId:'tenant-b',tenantAction:action},closest:()=>({open:true})});
        expect(context.selectProperty).not.toHaveBeenCalled();
        expect(context.fetch).toHaveBeenCalledWith('/api/properties/property-b/units');
        expect(context.renderTenantUnitOptions).toHaveBeenCalledWith([{_id:'unit-b',number:'101',status:'occupied'}],'unit-b');
        expect(context.openModal).toHaveBeenCalledWith('addTenantModal');
        expect(form.dataset).toMatchObject({tenantId:'tenant-b',propertyId:'property-b',portfolioMode:'true'});
        if (action === 'renew') expect(fields.leaseStart.value).toBe('2026-01-01');
        context.document.getElementById('tenantUnit').value = 'unit-b';
        fields.baseRent.value = '1000';
        await context.handleUpdateTenant('tenant-b');
        expect(context.fetch.mock.calls[1][0]).toBe('/api/properties/property-b/tenants/tenant-b');
        expect(context.renderUnifiedPortfolioWorkspace).toHaveBeenCalledWith(false);
        expect(context.refreshContent).not.toHaveBeenCalled();
        expect(context.state.currentProperty._id).toBe('property-a');
        expect(context.state.portfolioMode).toBe(true);
        expect(tenant.baseRent).toBe(900);
    });

    test('a renewal history entry opens the archived form read-only and leaves live editing available', async () => {
        const {context,tenant,fields,form} = setupPortfolioTenantForms();
        tenant.leaseHistory = [{_id:'lease-a',tenantForm:{...tenant,name:'Former name',unitId:'old-unit',baseRent:700}}];
        expect(context.renderTenantLeaseHistory(tenant)).toContain('openTenantForm(this.dataset.tenantId,this.dataset.leaseId)');
        await context.openTenantForm(tenant._id,'lease-a');
        expect(context.openModal).toHaveBeenCalledWith('addTenantModal');
        expect(fields.tenantName.value).toBe('Former name');
        expect(fields.baseRent.value).toBe(700);
        expect(fields.tenantUnit.innerHTML).toContain('old-unit');
        expect(fields.tenantFormFields.disabled).toBe(true);
        expect(form.querySelector().disabled).toBe(true);
        await form.onsubmit({preventDefault:jest.fn()});
        expect(context.fetch).not.toHaveBeenCalled();
        await context.editTenant(tenant._id);
        expect(fields.tenantName.value).toBe(tenant.name);
        expect(fields.tenantFormFields.disabled).toBe(false);
        expect(form.querySelector().disabled).toBe(false);
    });

    test('transfer reviews a new lease separately and submits one transfer, not an edit or a second add', async () => {
        const {context, tenant, fields, form} = setupPortfolioTenantForms();
        Object.assign(tenant, {parking:'Old garage', accessCode:'Old gate', deposit:900, phone:'555-1234', notesHistory:[{text:'Private note'}]});
        context.computeExpectedRentForMonth = () => 900;
        await context.runTenantCardAction({dataset:{tenantId:tenant._id,tenantAction:'transfer'},closest:()=>null});
        expect(context.fetch).not.toHaveBeenCalled();
        expect(fields.tenantTransferReview.disabled).toBe(false);
        expect(fields.tenantProperty.innerHTML).toContain('property-a');
        expect(fields.tenantProperty.innerHTML).not.toContain('property-b');
        expect(fields.tenantPhone.value).toBe(tenant.phone);
        for (const id of ['tenantParking','tenantAccessCode','baseRent','deposit','leaseEnd','transferFirstRent']) expect(fields[id].value).toBe('');
        expect(fields.leaseStart.value).toBe('2026-01-01');
        fields.tenantProperty.value = 'property-a';
        context.document.getElementById('tenantUnit').value = 'unit-c';
        fields.leaseEnd.value = '2026-12-31';
        fields.baseRent.value = '950';
        fields.deposit.value = '950';
        fields.transferFirstRent.value = '450';
        context.fetch.mockResolvedValue({ok:false,json:async()=>({message:'Destination unit is no longer vacant'})});
        await Promise.all([form.onsubmit({preventDefault:jest.fn()}),form.onsubmit({preventDefault:jest.fn()})]);
        expect(context.fetch).toHaveBeenCalledTimes(1);
        const [url, options] = context.fetch.mock.calls[0];
        expect([url,options.method]).toEqual(['/api/properties/property-b/tenants/tenant-b/transfer','POST']);
        expect(options.headers.Authorization).toBe('Bearer Management');
        const payload = JSON.parse(options.body);
        expect(payload).toMatchObject({destinationPropertyId:'property-a',firstMonthRent:450,termination:{effectiveDate:'2025-12-31',finalRent:900,possessionReturned:true},tenant:{unitId:'unit-c',baseRent:950,deposit:950,parking:'',accessCode:''}});
        expect(payload.tenant.notesHistory).toBeUndefined();
        expect(context.showNotification).toHaveBeenCalledWith('Destination unit is no longer vacant','error');
        expect(context.closeModal).not.toHaveBeenCalled();
        context.fetch.mockResolvedValue({ok:true,json:async()=>({tenant:{_id:'new-tenant'}})});
        context.state.portfolioPageCache = {'/api/portfolio/tenants?page=1':{},'/api/portfolio/units?page=1':{}};
        for (const name of ['loadAllUnitsAndTenants','loadTenants','loadUnits','loadPayments']) context[name] = jest.fn().mockResolvedValue();
        await form.onsubmit({preventDefault:jest.fn()});
        expect(context.state.portfolioPageCache).toEqual({});
        expect(context.renderUnifiedPortfolioWorkspace).toHaveBeenCalledWith(false);
        expect(context.closeModal).toHaveBeenCalledWith('addTenantModal');
        context.fetch.mockResolvedValue({ok:true,json:async()=>({property:{units:[]}})});
        await context.editTenant(tenant._id);
        expect(form.dataset.transfer).toBeUndefined();
        expect(fields.tenantTransferReview.disabled).toBe(true);
        expect(fields.leaseStatus.disabled).toBe(false);
        expect(fields.tenantParking.value).toBe('Old garage');
    });

    test('transfer ignores units returned for a previously selected destination and excludes occupied units', async () => {
        const {context,fields,form} = setupPortfolioTenantForms();
        form.dataset.transfer = 'true';
        fields.tenantProperty = {value:'first'};
        let finish;
        context.fetch.mockImplementationOnce(() => new Promise(resolve => {finish = resolve;}));
        const pending = context.loadTenantTransferUnits(form,'first');
        fields.tenantProperty.value = 'second';
        context.fetch.mockResolvedValue({ok:true,json:async()=>({property:{units:[{_id:'available',status:'vacant'},{_id:'taken',status:'occupied'}]}})});
        await context.loadTenantTransferUnits(form,'second');
        finish({ok:true,json:async()=>({property:{units:[{_id:'wrong',status:'vacant'}]}})});
        await pending;
        expect(context.renderTenantUnitOptions).toHaveBeenLastCalledWith([{_id:'available',status:'vacant'}]);
    });

    test('a subsequent transfer keeps both links and shows the original form read-only', async () => {
        const {context,tenant,fields} = setupPortfolioTenantForms();
        tenant.leaseStatus = 'terminated';
        tenant.termination = {effectiveDate:'2025-07-14'};
        tenant.transferFrom = {tenantId:'a',propertyId:'p1',propertyName:'A',unitName:'101'};
        tenant.transferTo = {tenantId:'c',propertyId:'p3',propertyName:'C',unitName:'103',tenantForm:{...tenant,name:'Name at move-out'}};
        const history = context.renderTenantLeaseHistory(tenant);
        for (const text of ['Transferred from A / 101','Transferred to C / 103','2025-07-14','View form before transfer']) expect(history).toContain(text);
        expect(context.renderTenantCardActions(tenant)).not.toContain('data-tenant-action="transfer"');
        await context.openTenantForm(tenant._id,'transfer');
        expect(fields.tenantName.value).toBe('Name at move-out');
        expect(fields.tenantFormFields.disabled).toBe(true);
        expect(context.fetch).not.toHaveBeenCalled();
    });

    test('portfolio termination reviews and saves the correct tenant without changing selected property', async () => {
        const {context,fields,terminationModal} = setupPortfolioTenantForms();
        context.computeExpectedRentForMonth = jest.fn(() => 900);
        fields.terminationDate = {value:'2025-12-15'};
        fields.terminationReason = {value:'Move-out'};
        fields.terminationFinalRent = {value:'900'};
        fields.terminationPossession = {checked:false};
        fields.terminationReturnedAt = {value:''};
        fields.terminationUnitDisposition = {value:'maintenance'};
        await context.runTenantCardAction({dataset:{tenantId:'tenant-b',tenantAction:'terminate'},closest:()=>({open:true})});
        expect(context.selectProperty).not.toHaveBeenCalled();
        expect(terminationModal.dataset).toMatchObject({tenantId:'tenant-b',propertyId:'property-b',portfolioMode:'true'});
        expect(context.openModal).toHaveBeenCalledWith('tenantTerminationModal');
        await context.saveTenantTermination({preventDefault:jest.fn(),target:{querySelector:()=>({})}});
        expect(context.fetch.mock.calls[0][0]).toBe('/api/properties/property-b/tenants/tenant-b');
        expect(context.renderUnifiedPortfolioWorkspace).toHaveBeenCalledWith(false);
        expect(context.state.currentProperty._id).toBe('property-a');
        expect(context.state.portfolioMode).toBe(true);
    });

    test('portfolio edit reports a failed unit load without opening an incomplete form', async () => {
        const {context} = setupPortfolioTenantForms();
        context.fetch.mockResolvedValue({ok:false});
        await context.runTenantCardAction({dataset:{tenantId:'tenant-b',tenantAction:'edit'},closest:()=>({open:true})});
        expect(context.openModal).not.toHaveBeenCalled();
        expect(context.showNotification).toHaveBeenCalledWith('Unable to load tenant property units','error');
        expect(context.state.currentProperty._id).toBe('property-a');
    });

    test('portfolio previous lease saves without opening a different tenant view', async () => {
        const {context,tenant} = setupPortfolioTenantForms();
        const values = {leaseStart:'2024-01-01',leaseEnd:'2024-12-31',leaseType:'fmr',baseRent:'800',waterFee:'0',trashFee:'0',adminFee:'0',additionalFee:'0',petRent:'0',hubContribution:'0',tenantContribution:'0'};
        const form = {dataset:{tenantId:'tenant-b'},elements:Object.fromEntries(Object.entries(values).map(([name,value])=>[name,{value}])),querySelector:()=>({})};
        await context.saveTenantPriorLease({preventDefault:jest.fn(),target:form});
        expect(context.fetch.mock.calls[0][0]).toBe('/api/properties/property-b/tenants/tenant-b');
        expect(context.renderUnifiedPortfolioWorkspace).toHaveBeenCalledWith(false);
        expect(context.viewTenantDetails).not.toHaveBeenCalled();
        expect(context.state.currentProperty._id).toBe('property-a');
        expect(tenant.baseRent).toBe(900);
    });

    test('a portfolio refresh failure reports that the tenant save succeeded', async () => {
        const {context,fields} = setupPortfolioTenantForms();
        await context.editTenant('tenant-b');
        context.document.getElementById('tenantUnit').value = 'unit-b';
        fields.baseRent.value = '1000';
        context.renderUnifiedPortfolioWorkspace.mockRejectedValue(new Error('Refresh failed'));
        await context.handleUpdateTenant('tenant-b');
        expect(context.showNotification).toHaveBeenCalledWith('Tenant updated successfully','success');
        expect(context.showNotification).toHaveBeenCalledWith('Tenant was saved. Reload the workspace to see updated details.','info');
        expect(context.showNotification).not.toHaveBeenCalledWith('Refresh failed','error');
    });

    test.each(['property','portfolio override'])('%s card places tenant commands in one header menu', mode => {
        const {html} = renderCard(mode);
        expect(html).toContain('class="tenant-card-actions-menu"');
        expect(html).toContain('aria-label="Tenant actions"');
        for (const action of ['edit','delete','renew','transfer','prior','terminate','eviction']) {
            expect(html).toContain(`data-tenant-action="${action}"`);
        }
        expect(html).not.toContain('class="tenant-lease-history-heading"');
    });
    test.each(['property','portfolio override'])('%s cards expose renewal and previous lease actions', mode => {
        const {html,context} = renderCard(mode);
        expect(html).toContain('Lease history (0)');
        expect(html).toContain('data-tenant-action="renew"');
        expect(html).toContain('data-tenant-action="prior"');
        const tenant = {...context.state.tenants[0],leaseHistory:[{_id:'lease-a',leaseStart:'2025-01-01',leaseEnd:'2025-12-31',baseRent:900,waterFee:30}]};
        const history = context.renderTenantLeaseHistory(tenant);
        expect(history).toContain('<details class="tenant-lease-history">');
        expect(history).toContain('aria-label="Lease actions"');
        expect(history).toContain('data-lease-id="lease-a"');
        expect(history).toContain('openTenantPriorLease(this.dataset.tenantId,this.dataset.leaseId)');
        expect(history).toContain('deleteTenantPriorLease(this.dataset.tenantId,this.dataset.leaseId,this)');
        expect(history).toContain('Lease history (1)');
        expect(history).toContain('2025-01-01');
        expect(history).toContain('$900.00');
        expect(history).toContain('$30.00');
    });

    test.each(['edit','renew','prior','terminate'])('%s opens in portfolio without selecting another property', async action => {
        const {context} = renderCard('portfolio override');
        const tenant = {_id:'tenant-b',projectId:'property-b'};
        const handlers = {edit:'editTenant',renew:'openTenantRenewal',prior:'openTenantPriorLease',terminate:'openTenantTermination'};
        context.state.portfolioMode = true;
        context.state.currentProperty = {_id:'property-a'};
        context.getWorkspaceTenantRecord = () => tenant;
        context.portfolioPropertyId = record => record.projectId;
        context.selectProperty = jest.fn(async () => {context.state.currentProperty = {_id:'property-b'};context.state.tenants = [tenant];});
        context[handlers[action]] = jest.fn();
        await context.runTenantCardAction({dataset:{tenantId:'tenant-b',tenantAction:action},closest:()=>({open:true})});
        expect(context.selectProperty).not.toHaveBeenCalled();
        expect(context[handlers[action]]).toHaveBeenCalledWith('tenant-b');
        expect(context.state.currentProperty._id).toBe('property-a');
    });

    test.each(['delete'])('%s selects the tenant property before opening the action', async action => {
        const {context} = renderCard('portfolio override');
        const tenant = {_id:'tenant-b',projectId:'property-b'};
        const handlers = {edit:'editTenant',delete:'deleteTenant',renew:'openTenantRenewal',terminate:'openTenantTermination'};
        context.state.currentProperty = {_id:'property-a'};
        context.getWorkspaceTenantRecord = () => tenant;
        context.portfolioPropertyId = record => record.projectId;
        context.selectProperty = jest.fn(async () => {context.state.currentProperty = {_id:'property-b'};context.state.tenants = [tenant];});
        context[handlers[action]] = jest.fn();
        const menu = {open:true};
        await context.runTenantCardAction({dataset:{tenantId:'tenant-b',tenantAction:action},closest:()=>menu});
        expect(menu.open).toBe(false);
        expect(context.selectProperty).toHaveBeenCalledWith('property-b');
        expect(context[handlers[action]]).toHaveBeenCalledWith('tenant-b');
    });

    test.each([['prior','openTenantPriorLease'],['eviction','openEvictionCases']])('%s opens directly for the selected tenant', async (action,handler) => {
        const {context} = renderCard('property');
        context.getWorkspaceTenantRecord = () => ({_id:'tenant-a'});
        context[handler] = jest.fn();
        await context.runTenantCardAction({dataset:{tenantId:'tenant-a',tenantAction:action},closest:()=>null});
        expect(context[handler]).toHaveBeenCalledWith('tenant-a');
    });

    test('edit form is populated with the selected lease and preserves the other fee types', () => {
        const {context} = renderCard('property');
        const tenant = {...context.state.tenants[0],leaseHistory:[{_id:'lease-a',leaseStart:'2025-01-01',leaseEnd:'2025-12-31',leaseType:'section8',baseRent:900,waterFee:30,additionalFee:{type:'parking',label:'Garage',amount:40},pets:{hasPets:true,monthlyRent:25}}]};
        const modal = {};
        context.getWorkspaceTenantRecord = () => tenant;
        context.document.getElementById = () => modal;
        context.formatDateForInput = value => String(value).slice(0,10);
        context.openModal = jest.fn();
        context.openTenantPriorLease('tenant-a','lease-a');
        expect(modal.innerHTML).toContain('Edit previous lease');
        expect(modal.innerHTML).toContain('data-lease-id="lease-a"');
        expect(modal.innerHTML).toContain('value="2025-01-01"');
        expect(modal.innerHTML).toContain('value="section8" selected');
        expect(modal.innerHTML).toContain('name="additionalFee" type="number" min="0" step="0.01" required value="40"');
        expect(context.openModal).toHaveBeenCalledWith('tenantPriorLeaseModal');
    });

    test.each([false,true])('deleting previous lease requires confirmation (%s)', async confirmed => {
        const {context} = renderCard('property');
        const tenant = {...context.state.tenants[0],projectId:'property-a',leaseHistory:[{_id:'lease-a'}]};
        context.state.tenants = [tenant];
        context.state.allTenants = [tenant];
        context.getWorkspaceTenantRecord = () => tenant;
        context.portfolioPropertyId = () => 'property-a';
        context.API_URL = '/api';
        context.confirm = jest.fn(() => confirmed);
        context.fetch = jest.fn(async () => ({ok:true,json:async()=>({...tenant,leaseHistory:[]})}));
        for (const name of ['invalidateCache','showNotification','renderTenants','loadPayments']) context[name] = jest.fn();
        const button = {};
        await context.deleteTenantPriorLease('tenant-a','lease-a',button);
        if (!confirmed) {
            expect(context.fetch).not.toHaveBeenCalled();
            expect(context.state.tenants[0].leaseHistory).toHaveLength(1);
        } else {
            expect(JSON.parse(context.fetch.mock.calls[0][1].body)).toEqual({leaseHistoryAction:{type:'delete',id:'lease-a'}});
            expect(context.state.tenants[0].leaseHistory).toHaveLength(0);
            expect(button.disabled).toBe(false);
        }
    });

    test('a rejected delete reports the error and keeps the existing lease', async () => {
        const {context} = renderCard('property');
        const tenant = {...context.state.tenants[0],projectId:'property-a',leaseHistory:[{_id:'lease-a'}]};
        context.state.tenants = [tenant];
        context.getWorkspaceTenantRecord = () => tenant;
        context.portfolioPropertyId = () => 'property-a';
        context.API_URL = '/api';
        context.confirm = () => true;
        context.fetch = jest.fn(async () => ({ok:false,json:async()=>({message:'Lease not found'})}));
        context.showNotification = jest.fn();
        const button = {};
        await context.deleteTenantPriorLease('tenant-a','lease-a',button);
        expect(context.state.tenants[0].leaseHistory).toHaveLength(1);
        expect(context.showNotification).toHaveBeenCalledWith('Lease not found','error');
        expect(button.disabled).toBe(false);
    });

    test('renewal prefills the next term without replacing the saved tenant', async () => {
        const {context} = renderCard('property');
        const tenant = {...context.state.tenants[0],leaseEnd:'2026-12-31T12:00:00',baseRent:1000};
        const button = {};
        const form = {dataset:{tenantId:'tenant-a'},querySelector:()=>button};
        const nodes = {addTenantForm:form,leaseStart:{},leaseEnd:{},leaseStatus:{},leaseRenewal:{}};
        context.document.getElementById = id => nodes[id];
        context.getWorkspaceTenantRecord = () => tenant;
        context.formatDateForInput = value => new Date(value).toISOString().slice(0,10);
        await context.openTenantRenewal('tenant-a');
        expect(context.editTenant).toHaveBeenCalledWith('tenant-a');
        expect(nodes.leaseStart.value).toBe('2027-01-01');
        expect(nodes.leaseEnd.value).toBe('2027-12-31');
        expect(button.textContent).toBe('Save renewal');
        expect(tenant.baseRent).toBe(1000);
        expect(tenant.leaseEnd).toBe('2026-12-31T12:00:00');
    });

    test.each([true,false])('previous lease save updates cached history only on success (%s)', async ok => {
        const {context} = renderCard('property');
        const tenant = {...context.state.tenants[0],projectId:'property-a'};
        context.state.tenants = [tenant];
        context.state.allTenants = [tenant];
        context.getWorkspaceTenantRecord = () => tenant;
        context.portfolioPropertyId = () => 'property-a';
        context.API_URL = '/api';
        context.dateInputToISOAtNoon = value => value;
        const values = {leaseStart:'2025-01-01',leaseEnd:'2025-12-31',leaseType:'fmr',baseRent:'900',waterFee:'30',trashFee:'0',adminFee:'0',additionalFee:'0',petRent:'0',hubContribution:'0',tenantContribution:'0'};
        const elements = Object.fromEntries(Object.entries(values).map(([name,value])=>[name,{value}]));
        const button = {};
        const form = {dataset:{tenantId:'tenant-a'},elements,querySelector:()=>button};
        const errorNode = {};
        context.document.getElementById = () => errorNode;
        const saved = {...tenant,leaseHistory:[{baseRent:900}]};
        context.fetch = jest.fn(async () => ({ok,json:async()=>ok?saved:{message:'Previous lease overlaps'}}));
        for (const name of ['invalidateCache','closeModal','showNotification','renderTenants','loadPayments']) context[name] = jest.fn();
        await context.saveTenantPriorLease({preventDefault:jest.fn(),target:form});
        expect(JSON.parse(context.fetch.mock.calls[0][1].body).priorLease).toMatchObject({baseRent:900,waterFee:30});
        expect(button.disabled).toBe(false);
        if (ok) {
            expect(context.state.tenants[0].leaseHistory).toEqual(saved.leaseHistory);
            expect(context.state.allTenants[0].leaseHistory).toEqual(saved.leaseHistory);
            expect(context.closeModal).toHaveBeenCalledWith('tenantPriorLeaseModal');
        } else {
            expect(context.state.tenants[0]).toBe(tenant);
            expect(errorNode.textContent).toBe('Previous lease overlaps');
            expect(context.closeModal).not.toHaveBeenCalled();
        }
    });

    test('editing submits a targeted lease action rather than adding a second lease', async () => {
        const {context} = renderCard('property');
        const tenant = {...context.state.tenants[0],projectId:'property-a'};
        context.getWorkspaceTenantRecord = () => tenant;
        context.portfolioPropertyId = () => 'property-a';
        context.API_URL = '/api';
        context.dateInputToISOAtNoon = value => value;
        const values = {leaseStart:'2025-01-01',leaseEnd:'2025-12-31',leaseType:'fmr',baseRent:'950',waterFee:'30',trashFee:'0',adminFee:'0',additionalFee:'0',petRent:'0',hubContribution:'0',tenantContribution:'0'};
        const form = {dataset:{tenantId:'tenant-a',leaseId:'lease-a'},elements:Object.fromEntries(Object.entries(values).map(([name,value])=>[name,{value}])),querySelector:()=>({})};
        context.document.getElementById = () => ({});
        context.fetch = jest.fn(async () => ({ok:true,json:async()=>({...tenant,leaseHistory:[]})}));
        for (const name of ['invalidateCache','closeModal','showNotification','renderTenants','loadPayments']) context[name] = jest.fn();
        await context.saveTenantPriorLease({preventDefault:jest.fn(),target:form});
        const body = JSON.parse(context.fetch.mock.calls[0][1].body);
        expect(body).toMatchObject({leaseHistoryAction:{type:'edit',id:'lease-a',lease:{baseRent:950,waterFee:30}}});
        expect(body).not.toHaveProperty('priorLease');
    });
});
