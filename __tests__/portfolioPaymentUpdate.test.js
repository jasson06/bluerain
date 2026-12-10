const fs = require('fs');
const path = require('path');
const vm = require('vm');

const source = name => fs.readFileSync(path.join(__dirname, '../dist/property-management/js', name), 'utf8');

function row(id, legacy = false) {
    return {
        dataset: legacy ? {tenantId:id, balance:'with-balance'} : {},
        cells: Array.from({length:8}, () => ({textContent:'unchanged',innerHTML:'unchanged'})),
        querySelector: () => legacy ? null : {dataset:{portfolioRentTenant:id}}
    };
}

function setup() {
    const tenant = {_id:'alice',projectId:'property',baseRent:1000,leaseStatus:'active'};
    const rows = [row('alice'),row('bob'),row('alice',true)];
    const form = {
        dataset:{editMode:'false'},reset:jest.fn(),
        querySelector:() => ({textContent:''})
    };
    const values = {
        paymentProperty:'property',paymentTenant:'alice',paymentUnit:'unit',paymentAmount:'400',
        paymentType:'payment',paymentApplyTo:'rent',paymentPeriodMonth:'2020-06',
        paymentDate:'2020-06-10',paymentLateFee:'0'
    };
    const nodes = {portfolioComparisonSearch:{value:'alice'},portfolioWorkspaceFilter:{value:'unpaid'}};
    const state = {
        portfolioPaymentsLoaded:true, portfolioPayments:[], payments:[], currentProperty:{_id:'property'},
        portfolioMode:true,currentTab:'payments',currentPortfolioDetailsType:'rent',
        portfolioRentMonth:'2020-06',portfolioComparisonPage:3,
        portfolioTenantsWithBalance:[
            {tenant,expectedMonthly:1000,paidThisMonth:0,remainingRent:1000},
            {tenant:{...tenant,_id:'bob'},expectedMonthly:1000,paidThisMonth:0,remainingRent:1000}
        ]
    };
    const payment = {_id:'payment',tenantId:'alice',projectId:'property',amount:400,applyTo:'rent',date:'2020-06-10',periodMonth:'2020-06'};
    const context = vm.createContext({
        state,API_URL:'/api',console:{error:jest.fn()},
        document:{
            querySelectorAll:() => rows,
            getElementById:id => nodes[id] || (id in values || id.startsWith('payment')
                ? {value:values[id] || '',checked:false} : null)
        },
        fetch:jest.fn().mockResolvedValue({ok:true,json:async()=>({payment})}),
        showNotification:jest.fn(),showLoader:jest.fn(),hideLoader:jest.fn(),
        closeModal:jest.fn(),invalidateCache:jest.fn(),refreshContent:jest.fn(),
        dateInputToISOAtNoon:value=>value,
        renderPortfolioOverview:jest.fn(),renderPortfolioDetails:jest.fn()
    });
    vm.runInContext(source('shared-utilities.js'), context);
    vm.runInContext(source('portfolio-dashboard.js'), context);
    vm.runInContext(source('payments-charges.js'), context);
    context.portfolioMoney = value => `$${value.toFixed(2)}`;
    context.renderPortfolioOverview = jest.fn();
    return {context,state,rows,nodes,form,payment};
}

test('Coming Rent payment options include the clicked tenant and unit with populated property references', () => {
    const {context,state,nodes} = setup();
    state.allTenants = [{_id:'alice',projectId:{_id:'property'}},{_id:'bob',projectId:'other'}];
    state.allUnits = [{_id:'unit',projectId:{_id:'property'}},{_id:'other-unit',projectId:'other'}];
    nodes.paymentTenant = {};
    nodes.paymentUnit = {};
    context.populatePaymentTenantSelect();
    context.populatePaymentUnitSelect();
    expect(nodes.paymentTenant.innerHTML).toContain('value="alice"');
    expect(nodes.paymentTenant.innerHTML).not.toContain('value="bob"');
    expect(nodes.paymentUnit.innerHTML).toContain('value="unit"');
    expect(nodes.paymentUnit.innerHTML).not.toContain('value="other-unit"');
});

test('opening a portfolio payment remembers the row action for focus restoration', () => {
    const {context,state,nodes,form} = setup();
    state.properties = [{_id:'property',name:'Property'}];
    const trigger = {closest:jest.fn(()=>({})),focus:jest.fn(),isConnected:true};
    context.document.activeElement = trigger;
    nodes.addPaymentForm = form;
    nodes.paymentProperty = {value:''};
    nodes.paymentTenant = {value:'',dispatchEvent:jest.fn()};
    nodes.paymentUnit = {value:''};
    nodes.paymentApplyTo = {dispatchEvent:jest.fn()};
    nodes.paymentType = {dispatchEvent:jest.fn()};
    context.Event = class {};
    context.currentPaymentPeriod = () => '2020-06';
    context.openModal = jest.fn();
    context.openPaymentModalForTenantAndProperty('alice','property',false);
    expect(form.portfolioPaymentTrigger).toBe(trigger);
});

test.each([false,true])('Coming Rent preselects the row tenant and unit with incomplete caches (stale: %s)', stale => {
    const {context,state,nodes,form} = setup();
    const tenant = {_id:'alice',name:'Alice',projectId:{_id:'property'},unitId:{_id:'unit',number:'101'}};
    state.portfolioTenantsWithBalance = [{tenant}];
    state.properties = [{_id:'property',name:'Property'}];
    state.allTenants = stale ? [{_id:'bob',projectId:'property'}] : [];
    state.allUnits = stale ? [{_id:'other-unit',projectId:'property'}] : [];
    state.tenants = [];
    state.units = [];
    nodes.addPaymentForm = form;
    nodes.paymentApplyTo = {dispatchEvent:jest.fn()};
    nodes.paymentType = {dispatchEvent:jest.fn()};
    for (const id of ['paymentProperty','paymentTenant','paymentUnit']) {
        let value = '';
        nodes[id] = {
            innerHTML:'',
            get value() { return value; },
            set value(next) { value = this.innerHTML.includes(`value="${next}"`) ? next : ''; },
            addEventListener(type,handler) { this.handler = handler; },
            dispatchEvent() { this.handler?.call(this); }
        };
    }
    const startup = source('property-management.js');
    vm.runInContext(startup.slice(startup.indexOf("document.getElementById('paymentTenant')?.addEventListener('change'"),startup.indexOf('// Auto-select assigned tenant when unit')),context);
    context.Event = class { constructor(type) { this.type = type; } };
    context.currentPaymentPeriod = () => '2020-06';
    context.openModal = jest.fn();
    context.openPaymentModalForTenantAndProperty('alice','property',false);
    expect(nodes.paymentProperty.value).toBe('property');
    expect(nodes.paymentTenant.value).toBe('alice');
    expect(nodes.paymentUnit.value).toBe('unit');
    expect(context.openModal).toHaveBeenCalledWith('addPaymentModal');
});

test('saving updates only the tenant row without refreshing the portfolio or losing controls', async () => {
    const {context,state,rows,nodes,form} = setup();
    const otherRow = JSON.stringify(rows[1]);
    await context.handleAddPayment({preventDefault:jest.fn(),target:form});
    expect(context.fetch).toHaveBeenCalledTimes(1);
    expect(context.renderPortfolioOverview).not.toHaveBeenCalled();
    expect(context.renderPortfolioDetails).not.toHaveBeenCalled();
    expect(context.refreshContent).not.toHaveBeenCalled();
    expect(state.portfolioTenantsWithBalance[0]).toMatchObject({paidThisMonth:400,remainingRent:600});
    expect(rows[0].cells[4].textContent).toBe('$400.00');
    expect(rows[0].cells[6].innerHTML).toBe('Partial');
    expect(rows[2].cells[5].innerHTML).toBe('$600.00');
    expect(JSON.stringify(rows[1])).toBe(otherRow);
    expect(rows[0].cells[7].textContent).toBe('unchanged');
    expect(state.portfolioComparisonPage).toBe(3);
    expect(nodes.portfolioComparisonSearch.value).toBe('alice');
    expect(nodes.portfolioWorkspaceFilter.value).toBe('unpaid');
    expect(form.reset).toHaveBeenCalled();
});

test('a deposit payment updates cached deposit paid and recalculated payment balances', async () => {
    const {context,state,nodes,form,payment} = setup();
    const tenant = {_id:'alice',projectId:'property',deposit:1000,depositPaid:100};
    state.tenants = [tenant];
    state.allTenants = [{...tenant}];
    state.payments = [{_id:'earlier',tenantId:'alice',projectId:'property',applyTo:'deposit',balance:900}];
    nodes.paymentApplyTo = {value:'deposit'};
    const updatedEarlier = {...state.payments[0],balance:700};
    const deposit = {...payment,applyTo:'deposit',balance:500};
    context.fetch.mockResolvedValue({ok:true,json:async()=>({payment:deposit,tenant:{_id:'alice',depositPaid:500},affectedPayments:[updatedEarlier,deposit]})});
    await context.handleAddPayment({preventDefault:jest.fn(),target:form});
    expect(state.tenants[0].depositPaid).toBe(500);
    expect(state.allTenants[0].depositPaid).toBe(500);
    expect(state.payments.find(item=>item._id==='earlier').balance).toBe(700);
    expect(state.payments.find(item=>item._id==='payment').balance).toBe(500);
});

test('a payment from property overview refreshes that overview without using the payments tab', async () => {
    const {context,state,form} = setup();
    state.portfolioMode = false;
    state.currentTab = 'propertyOverview';
    state.propertyOverviewData = {stale:true};
    context.renderPropertyOverview = jest.fn();
    await context.handleAddPayment({preventDefault:jest.fn(),target:form});
    expect(state.propertyOverviewData).toBeNull();
    expect(context.renderPropertyOverview).toHaveBeenCalledWith(true);
    expect(context.refreshContent).not.toHaveBeenCalled();
});

test('a portfolio payment refreshes the paginated summary without rerendering the workspace', async () => {
    const {context,state,form,payment} = setup();
    state.portfolioWorkspaceMode = 'rent';
    context.refreshPortfolioSummaryForPayment = jest.fn().mockResolvedValue();
    context.fetch.mockResolvedValueOnce({ok:true,json:async()=>({payment})})
        .mockResolvedValueOnce({ok:true,json:async()=>({records:[{_id:'alice',expectedRent:1000,paid:400,outstanding:600}]})});
    await context.handleAddPayment({preventDefault:jest.fn(),target:form});
    expect(context.refreshPortfolioSummaryForPayment).toHaveBeenCalledTimes(1);
    expect(context.renderPortfolioOverview).not.toHaveBeenCalled();
    expect(context.renderPortfolioDetails).not.toHaveBeenCalled();
});

test('a summary refresh failure does not retry or report a saved payment as failed', async () => {
    const {context,state,form,payment} = setup();
    state.portfolioWorkspaceMode = 'rent';
    context.refreshPortfolioSummaryForPayment = jest.fn().mockRejectedValue(new Error('Summary unavailable'));
    context.fetch.mockResolvedValueOnce({ok:true,json:async()=>({payment})})
        .mockResolvedValueOnce({ok:true,json:async()=>({records:[{_id:'alice',expectedRent:1000,paid:400,outstanding:600}]})});
    await context.handleAddPayment({preventDefault:jest.fn(),target:form});
    expect(context.fetch).toHaveBeenCalledTimes(2);
    expect(context.showNotification).toHaveBeenCalledWith('Payment recorded successfully','success');
    expect(context.showNotification).toHaveBeenCalledWith('Payment saved. Portfolio summary could not refresh; use Refresh to update it.','error');
    expect(context.renderPortfolioOverview).not.toHaveBeenCalled();
});

test('refreshes only the paid tenant from the server when the portfolio payment cache is incomplete', async () => {
    const {context,state,rows,nodes,form,payment} = setup();
    state.portfolioWorkspaceMode = 'rent';
    state.portfolioPaymentsLoaded = false;
    state.portfolioTenantsWithBalance[0].paidThisMonth = 300;
    state.portfolioTenantsWithBalance[0].remainingRent = 700;
    state.portfolioPageCache = {'/api/portfolio/rent?month=2020-06':{data:{}},'/api/portfolio/tenants?page=1':{data:{}},'/api/portfolio/maintenance?page=1':{data:{}}};
    const trigger = {isConnected:true,focus:jest.fn()};
    form.portfolioPaymentTrigger = trigger;
    const otherRow = JSON.stringify(rows[1]);
    context.fetch.mockResolvedValueOnce({ok:true,json:async()=>({payment})})
        .mockResolvedValueOnce({ok:true,json:async()=>({records:[{tenant:state.portfolioTenantsWithBalance[0].tenant,expectedRent:1000,paidThisMonth:700,remainingRent:300,status:'partial'}]})});
    await context.handleAddPayment({preventDefault:jest.fn(),target:form});
    expect(context.fetch.mock.calls[1][0]).toBe(`/api/portfolio/rent?tenantId=alice&month=2020-06&timeZone=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)}`);
    expect(state.portfolioTenantsWithBalance[0]).toMatchObject({expectedMonthly:1000,paidThisMonth:700,remainingRent:300});
    expect(rows[0].cells[4].textContent).toBe('$700.00');
    expect(rows[0].cells[5].textContent).toBe('$300.00');
    expect(rows[0].cells[6].innerHTML).toBe('Partial');
    expect(JSON.stringify(rows[1])).toBe(otherRow);
    expect(state.portfolioComparisonPage).toBe(3);
    expect(nodes.portfolioComparisonSearch.value).toBe('alice');
    expect(nodes.portfolioWorkspaceFilter.value).toBe('unpaid');
    expect(context.renderPortfolioOverview).not.toHaveBeenCalled();
    expect(context.renderPortfolioDetails).not.toHaveBeenCalled();
    expect(context.refreshContent).not.toHaveBeenCalled();
    expect(trigger.focus).toHaveBeenCalledWith({preventScroll:true});
    expect(Object.keys(state.portfolioPageCache)).toEqual(['/api/portfolio/maintenance?page=1']);
});

test('reports a row refresh failure without retrying or claiming the saved payment failed', async () => {
    const {context,state,rows,form,payment} = setup();
    state.portfolioWorkspaceMode = 'rent';
    state.portfolioPaymentsLoaded = false;
    context.fetch.mockResolvedValueOnce({ok:true,json:async()=>({payment})}).mockResolvedValueOnce({ok:false});
    await context.handleAddPayment({preventDefault:jest.fn(),target:form});
    expect(context.fetch).toHaveBeenCalledTimes(2);
    expect(form.reset).toHaveBeenCalled();
    expect(rows[0].cells[4].textContent).toBe('unchanged');
    expect(context.showNotification).toHaveBeenCalledWith('Payment saved. Tenant rent could not refresh; use Refresh to update it.','error');
    expect(context.renderPortfolioOverview).not.toHaveBeenCalled();
});

test('a late rent refresh does not overwrite a newly selected month', async () => {
    const {context,state,rows,payment} = setup();
    state.portfolioWorkspaceMode = 'rent';
    let resolveResponse;
    context.fetch.mockReturnValue(new Promise(resolve => {resolveResponse = resolve;}));
    const refresh = context.refreshPortfolioRentTenant(payment);
    state.portfolioRentMonth = '2020-07';
    resolveResponse({ok:true,json:async()=>({records:[{_id:'alice',expectedRent:1000,paid:400,outstanding:600}]})});
    await refresh;
    expect(rows[0].cells[4].textContent).toBe('unchanged');
    expect(state.portfolioTenantsWithBalance[0].paidThisMonth).toBe(0);
});

test('newer refreshes win when two payments complete out of order', async () => {
    const {context,state,rows,payment} = setup();
    state.portfolioWorkspaceMode = 'rent';
    let finishFirst;
    context.fetch.mockReturnValueOnce(new Promise(resolve => {finishFirst = resolve;}))
        .mockResolvedValueOnce({ok:true,json:async()=>({records:[{_id:'alice',expectedRent:1000,paid:700,outstanding:300}]})});
    const first = context.refreshPortfolioRentTenant(payment);
    await context.refreshPortfolioRentTenant(payment);
    finishFirst({ok:true,json:async()=>({records:[{_id:'alice',expectedRent:1000,paid:400,outstanding:600}]})});
    await first;
    expect(rows[0].cells[4].textContent).toBe('$700.00');
    expect(state.portfolioTenantsWithBalance[0].remainingRent).toBe(300);
});

test('updating a row to paid preserves the row and its action controls', async () => {
    const {context,state,rows,payment} = setup();
    state.portfolioWorkspaceMode = 'rent';
    context.fetch.mockResolvedValue({ok:true,json:async()=>({records:[{_id:'alice',expectedRent:1000,paid:1000,outstanding:0}]})});
    const actionCell = rows[0].cells[7];
    await context.refreshPortfolioRentTenant(payment);
    expect(rows[0].cells[5].textContent).toBe('$0.00');
    expect(rows[0].cells[6].innerHTML).toContain('Paid');
    expect(rows[0].cells[7]).toBe(actionCell);
    expect(rows[0].cells[7].textContent).toBe('unchanged');
});

test('upserts edited payments and keeps the selected month rather than the receipt month', () => {
    const {context,state,rows,payment} = setup();
    context.updatePortfolioTenantAfterPayment(payment);
    context.updatePortfolioTenantAfterPayment({...payment,amount:1000});
    expect(state.portfolioPayments).toHaveLength(1);
    expect(state.portfolioTenantsWithBalance[0].remainingRent).toBe(0);
    expect(rows[0].cells[6].innerHTML).toContain('Paid');
    expect(rows[2].dataset.balance).toBe('no-balance');
    context.updatePortfolioTenantAfterPayment({...payment,amount:1000,periodMonth:'2020-05'});
    expect(state.portfolioTenantsWithBalance[0].paidThisMonth).toBe(0);
    expect(rows[0].cells[6].innerHTML).toBe('Unpaid');
});

test('excludes deposits, voids and future receipts from the selected rent month', () => {
    const {context,state,payment} = setup();
    for (const change of [{applyTo:'deposit'},{postingStatus:'voided'},{date:'2099-06-10'}]) {
        context.updatePortfolioTenantAfterPayment({...payment,...change});
        expect(state.portfolioTenantsWithBalance[0].paidThisMonth).toBe(0);
    }
});

test('legacy rent rows include a later posted receipt applied to the selected month', () => {
    const {context,state,rows,payment} = setup();
    context.updatePortfolioTenantAfterPayment({...payment,date:'2020-07-10',periodMonth:'2020-06'});
    expect(state.portfolioTenantsWithBalance[0]).toMatchObject({paidThisMonth:400,remainingRent:600});
    expect(rows[0].cells[4].textContent).toBe('$400.00');
});

test('does not seed an unloaded portfolio cache with an incomplete payment list', () => {
    const {context,state,payment} = setup();
    state.portfolioPaymentsLoaded = false;
    state.portfolioTenantsWithBalance = [];
    context.updatePortfolioTenantAfterPayment(payment);
    expect(state.portfolioPayments).toEqual([]);
    expect(state.payments).toHaveLength(1);
});

test('a failed save leaves portfolio rows unchanged and reports an error', async () => {
    const {context,state,rows,form} = setup();
    context.fetch.mockResolvedValue({ok:false});
    await context.handleAddPayment({preventDefault:jest.fn(),target:form});
    expect(state.portfolioPayments).toHaveLength(0);
    expect(rows[0].cells[4].textContent).toBe('unchanged');
    expect(context.showNotification).toHaveBeenCalledWith('Failed to save payment','error');
    expect(form.reset).not.toHaveBeenCalled();
});

test('preserves the property Payments tab refresh outside the portfolio', async () => {
    const {context,state,form} = setup();
    state.portfolioMode = false;
    await context.handleAddPayment({preventDefault:jest.fn(),target:form});
    expect(context.refreshContent).toHaveBeenCalledWith('payments');
    expect(context.renderPortfolioOverview).not.toHaveBeenCalled();
});

test('refreshes only the affected property summary and never replaces the workspace', async () => {
    const {context,state} = setup();
    state.portfolioOverviewByProperty = new Map([['property',{}]]);
    context.getPortfolioExecutiveRange = () => ({});
    context.overviewRangeQuery = () => 'period=month';
    const value = {textContent:'old'};
    const card = {querySelector:selector => selector === '.portfolio-executive-value' ? value : {}};
    context.document.getElementById = id => id === 'portfolioExecutiveKpis'
        ? {querySelector:()=>card,querySelectorAll:()=>[]} : null;
    context.fetch.mockResolvedValue({ok:true,json:async()=>({summary:{rentCollected:400,expectedRent:1000,rentOutstanding:600}})});
    await context.refreshPortfolioPaymentSummary('property');
    expect(context.fetch).toHaveBeenCalledTimes(1);
    expect(context.fetch).toHaveBeenCalledWith('/api/properties/property/overview?period=month');
    expect(state.portfolioOverviewByProperty.get('property').summary.rentCollected).toBe(400);
    expect(context.renderPortfolioOverview).not.toHaveBeenCalled();
});

test('a summary refresh failure reports that the payment was saved without retrying it', async () => {
    const {context,state,form} = setup();
    state.portfolioOverviewByProperty = new Map([['property',{}]]);
    context.getPortfolioExecutiveRange = () => ({});
    context.overviewRangeQuery = () => 'period=month';
    context.fetch.mockResolvedValueOnce({ok:true,json:async()=>({payment:{
        _id:'saved',tenantId:'alice',projectId:'property',amount:400,date:'2020-06-10',periodMonth:'2020-06'
    }})}).mockResolvedValueOnce({ok:false});
    await context.handleAddPayment({preventDefault:jest.fn(),target:form});
    expect(context.fetch).toHaveBeenCalledTimes(2);
    expect(state.portfolioPayments).toHaveLength(1);
    expect(form.reset).toHaveBeenCalled();
    expect(context.showNotification).toHaveBeenLastCalledWith(
        'Payment saved. Portfolio summary could not refresh; use Refresh to update it.', 'error'
    );
    expect(context.renderPortfolioOverview).not.toHaveBeenCalled();
});
