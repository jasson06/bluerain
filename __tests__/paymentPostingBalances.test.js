jest.mock('../server/manager-notifications', () => ({ ...jest.requireActual('../server/manager-notifications'), notifyManagers: jest.fn() }));
const { notifyManagers } = require('../server/manager-notifications');
const createPaymentsFlow = require('../server/flows/payments');

function setup(previousPayments) {
    let handler;
    const tenant = {
        _id: 'tenant-1', baseRent: 43, leaseStatus: 'active',
        leaseStart: '2026-09-01', leaseEnd: '2026-12-31',deposit:100,depositPaid:20,
        save:jest.fn().mockResolvedValue()
    };
    const records = previousPayments.map((payment,index) => ({
        _id:`old-${index}`,tenantId:'tenant-1',type:'rent',applyTo:'rent',periodMonth:'2026-10',date:'2026-10-05',...payment
    }));
    const query = value => ({session:jest.fn(async()=>value),then:(resolve,reject)=>Promise.resolve(value).then(resolve,reject)});
    const session = {withTransaction:jest.fn(async callback=>callback()),endSession:jest.fn()};
    function Payment(data) {
        Object.assign(this, {_id:'new-payment'}, data);
        this.save = jest.fn(async()=>{if (!records.includes(this)) records.push(this);});
    }
    Payment.find = jest.fn(filter => query(filter.carryForward ? [] : records.filter(payment => !filter.applyTo || payment.applyTo === filter.applyTo)));
    Payment.findOne = jest.fn(filter => query(records.find(payment=>String(payment._id)===String(filter._id))));
    Payment.bulkWrite = jest.fn(async writes => {for (const write of writes) Object.assign(records.find(payment=>payment._id===write.updateOne.filter._id),write.updateOne.update.$set);});
    const context = {
        app: {post: (url, callback) => {handler = callback;}},
        Payment,
        Tenant: {findById: jest.fn(()=>query(tenant))},
        mongoose: {startSession:jest.fn(async()=>session)},
        scheduleAutomaticQuickBooksPaymentSync: jest.fn()
    };
    Object.assign(context, createPaymentsFlow(context));
    context.post_api_properties_propertyId_payments();
    const res = {
        code: 200,
        status(code) {this.code = code; return this;},
        json(payload) {this.payload = payload; return this;}
    };
    const req = {
        params: {propertyId: 'property-1'},
        body: {
            tenantId: 'tenant-1', unitId: 'unit-1', type: 'rent',
            applyTo: 'rent', amount: 43, method: 'cash',
            date: '2026-10-06', periodMonth: '2026-10'
        }
    };
    return {handler, req, res, records, session, context, tenant};
}

describe('posting replacement payments after a void', () => {
    test('a backdated receipt recalculates both its own and later running balances in a transaction', async () => {
        notifyManagers.mockClear();
        const {handler,req,res,records,session,context} = setup([{_id:'later',date:'2026-10-20',amount:20,balance:23}]);
        Object.assign(req.body,{date:'2026-10-05',amount:23});
        await handler(req,res);
        expect(res.code).toBe(201);
        expect(res.payload.payment.balance).toBe(20);
        expect(records.find(payment=>payment._id==='later').balance).toBe(0);
        expect(context.Payment.bulkWrite).toHaveBeenCalledWith(expect.any(Array),{ordered:true,session});
        expect(session.endSession).toHaveBeenCalled();
        expect(notifyManagers).toHaveBeenCalledWith(context, 'paymentRecorded', expect.objectContaining({ projectId: 'property-1', detail: 'Tenant: $23.00' }));
    });
    test('deposit posting saves tenant deposit paid and refreshes running balances in one transaction', async () => {
        notifyManagers.mockClear();
        const {handler,req,res,records,session,context} = setup([{_id:'later',applyTo:'deposit',date:'2026-10-20',amount:20,balance:80}]);
        Object.assign(req.body,{applyTo:'deposit',date:'2026-10-05',amount:30});
        await handler(req,res);
        expect(res.code).toBe(201);
        expect(res.payload.payment).toMatchObject({applyTo:'deposit',balance:70});
        expect(res.payload.tenant.depositPaid).toBe(50);
        expect(records.find(payment=>payment._id==='later').balance).toBe(50);
        expect(context.Tenant.findById.mock.results[1].value.session).toHaveBeenCalledWith(session);
        expect(session.endSession).toHaveBeenCalled();
        expect(notifyManagers).toHaveBeenCalledWith(context, 'paymentRecorded', expect.objectContaining({ detail: 'Tenant: $30.00' }));
    });
    test('deposit balances include the pet deposit increase shown on the balance sheet', async () => {
        const {handler,req,res,tenant} = setup([{applyTo:'deposit',amount:20}]);
        tenant.pets = {depositIncrease:25};
        Object.assign(req.body,{applyTo:'deposit',amount:30});
        await handler(req,res);
        expect(res.code).toBe(201);
        expect(res.payload.payment.balance).toBe(75);
        expect(res.payload.calculationDetails.expectedDeposit).toBe(125);
    });
    test('a balance update failure aborts the transaction and does not report a saved payment', async () => {
        notifyManagers.mockClear();
        const {handler,req,res,session,context} = setup([{_id:'later',date:'2026-10-20',amount:20,balance:23}]);
        context.Payment.bulkWrite.mockRejectedValue(new Error('Balance write failed'));
        const errorLog = jest.spyOn(console,'error').mockImplementation(()=>{});
        try {
            Object.assign(req.body,{date:'2026-10-05',amount:23});
            await handler(req,res);
            expect(res.code).toBe(500);
            expect(session.endSession).toHaveBeenCalled();
            expect(context.scheduleAutomaticQuickBooksPaymentSync).not.toHaveBeenCalled();
            expect(notifyManagers).not.toHaveBeenCalled();
        } finally { errorLog.mockRestore(); }
    });
    test.each(['partial','adjustment','custom'])('%s rent payment uses the tenant monthly charge', async type => {
        const {handler,req,res} = setup([]);
        Object.assign(req.body,{type,amount:20});
        await handler(req,res);
        expect(res.code).toBe(201);
        expect(res.payload.payment).toMatchObject({type,applyTo:'rent',amount:20,balance:23});
    });
    test.each(['water','electric','trash','admin','late','other'])('%s payment keeps its selected category and has no rent balance', async category => {
        notifyManagers.mockClear();
        const {handler,req,res} = setup([]);
        Object.assign(req.body,{applyTo:category,amount:20});
        await handler(req,res);
        expect(res.code).toBe(201);
        expect(res.payload.payment).toMatchObject({applyTo:category,amount:20,balance:0});
        expect(notifyManagers).toHaveBeenCalledTimes(1);
    });
    test('restoring the prior lease repairs false credit while preserving payment amounts', async () => {
        const payment = {_id:'old-payment',tenantId:'tenant-1',type:'rent',applyTo:'rent',periodMonth:'2026-10',date:'2026-10-06',amount:1000,balance:-1000};
        const context = {
            Payment:{find:jest.fn().mockResolvedValue([payment]),bulkWrite:jest.fn().mockResolvedValue({})},
            Tenant:{findById:jest.fn().mockResolvedValue({
                baseRent:1200,leaseStatus:'active',leaseStart:'2027-01-01',leaseEnd:'2027-12-31',
                leaseHistory:[{leaseStart:'2026-01-01',leaseEnd:'2026-12-31',baseRent:1000}]
            })}
        };
        Object.assign(context,createPaymentsFlow(context));
        await require('../server/payment-balances')(context).refreshTenant('tenant-1');
        expect(payment).toMatchObject({amount:1000,balance:0});
        expect(context.Payment.bulkWrite).toHaveBeenCalledWith([
            {updateOne:{filter:{_id:'old-payment'},update:{$set:{balance:0}}}}
        ],{ordered:true});
    });
    test('posting cash does not silently consume a carry-forward credit', async () => {
        const source = {amount: -100, carryForward: true, appliedCredit: 0};
        const {handler, req, res} = setup([source]);
        await handler(req, res);
        expect(res.code).toBe(201);
        expect(res.payload.payment).toMatchObject({amount: 43, appliedCredit: 0, balance: 0});
        expect(source.appliedCredit).toBe(0);
    });
    test('tenant balance refresh repairs an existing false credit without changing payment amounts or statuses', async () => {
        const payments = [
            {_id: 'returned', tenantId: 'tenant-1', type: 'rent', applyTo: 'rent', periodMonth: '2026-10', date: '2026-10-06', amount: 43, balance: 0, postingStatus: 'voided'},
            {_id: 'replacement', tenantId: 'tenant-1', type: 'rent', applyTo: 'rent', periodMonth: '2026-10', date: '2026-10-06', amount: 43, balance: -43, postingStatus: 'posted'}
        ];
        const context = {
            Payment: {
                find: jest.fn().mockResolvedValue(payments),
                bulkWrite: jest.fn().mockResolvedValue({})
            },
            Tenant: {findById: jest.fn().mockResolvedValue({
                baseRent: 43, leaseStatus: 'active',
                leaseStart: '2026-09-01', leaseEnd: '2026-12-31'
            })}
        };
        Object.assign(context, createPaymentsFlow(context));

        await require('../server/payment-balances')(context).refreshTenant('tenant-1');

        expect(payments[1]).toMatchObject({balance: 0, amount: 43, postingStatus: 'posted'});
        expect(payments[0]).toMatchObject({balance: 0, amount: 43, postingStatus: 'voided'});
        expect(context.Payment.bulkWrite).toHaveBeenCalledWith([
            {updateOne: {filter: {_id: 'replacement'}, update: {$set: {balance: 0}}}}
        ], {ordered: true});
    });

    test('a $43 replacement settles $43 rent without counting the returned payment or its late fee', async () => {
        const {handler, req, res} = setup([
            {amount: 43, lateFee: 10, postingStatus: 'voided'}
        ]);
        await handler(req, res);
        expect(res.code).toBe(201);
        expect(res.payload.payment.balance).toBe(0);
        expect(res.payload.calculationDetails).toMatchObject({
            totalPaidPreviously: 0, totalMonthlyCharges: 43, balance: 0
        });
    });

    test('still counts successful prior payments when calculating an actual overpayment', async () => {
        const {handler, req, res} = setup([
            {amount: 43, lateFee: 0, postingStatus: 'voided'},
            {amount: 20, lateFee: 0, postingStatus: 'posted'}
        ]);
        await handler(req, res);
        expect(res.code).toBe(201);
        expect(res.payload.calculationDetails.totalPaidPreviously).toBe(20);
        expect(res.payload.payment.balance).toBe(-20);
    });
});
