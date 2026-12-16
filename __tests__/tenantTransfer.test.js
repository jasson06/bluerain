const fs = require('fs');
const vm = require('vm');
const mongoose = new (require('mongoose').Mongoose)();
const server = fs.readFileSync(require.resolve('../server.js'), 'utf8');
const schema = vm.runInNewContext(server.slice(server.indexOf('const tenantSchema ='),server.indexOf('const MAINTENANCE_WORKFLOW_STAGES =')) + '\ntenantSchema', {mongoose});
const Tenant = mongoose.model('TransferTestTenant', schema);
const id = () => String(new mongoose.Types.ObjectId());
const plain = object => JSON.parse(JSON.stringify(object));
const response = () => ({statusCode:200,status(code){this.statusCode=code;return this;},json(data){this.body=plain(data);return this;}});

function harness() {
  const [a,b,c,one,two,three,managerId] = Array.from({length:7},id);
  const original = new Tenant({projectId:a,unitId:one,name:'Resident',phone:'5551234',email:'r@example.com',
    baseRent:1200,deposit:800,depositPaid:590,parking:'Bay 9',accessCode:'Old code',
    leaseStart:'2025-01-01',leaseEnd:'2025-12-31', leaseStatus:'active',notesHistory:[{text:'Private note'}],
    monthlyOverrides:{'2025-05':{expectedRent:950},'2025-06':{lateFee:25}},
    quickBooks:{connection:{customerId:'only-at-origin'}},moveInChecklistCompleted:['old'],
    leaseHistory:[{leaseStart:'2024-01-01',leaseEnd:'2024-12-31',baseRent:1000}]});
  const src = String(original._id);
  const receipt = id();
  let state = {payments:{[receipt]:{_id:receipt,tenantId:src,projectId:a,unitId:one,applyTo:'rent',type:'rent',
    date:'2025-06-02',periodMonth:'2025-06',amount:500,balance:700}},tenants:{[src]:plain(original)},units:{
    [one]:{_id:one,projectId:a,number:'101',status:'occupied',tenant:src},
    [two]:{_id:two,projectId:b,number:'202',status:'vacant',tenant:null},
    [three]:{_id:three,projectId:c,number:'303',status:'vacant',tenant:null}}};
  const manager = {_id:managerId};
  let queue = Promise.resolve(), handler;
  const match = (row, filter) => !!row && Object.entries(filter).every(([key,v]) =>
    v?.$nin ? !v.$nin.includes(row[key]) : String(row[key]) === String(v));
  const query = read => {
    let active;
    return {select(){return this;}, lean(){return this;}, session(s){active=s;return this;},
      then(resolve,reject){return Promise.resolve().then(() => read(active.data)).then(resolve,reject);}};
  };
  class Model extends Tenant {
    async save({session}) {
      await this.validate();
      session.data.tenants[String(this._id)] = plain(this);
    }
    static findOne(filter) {return query(data => {
      const row = Object.values(data.tenants).find(t => match(t,filter));
      return row && new Model(row);
    });}
    static findById(_id) {return this.findOne({_id});}
    static exists(filter) {return query(data => Object.values(data.tenants).some(t => match(t,filter)));}
  }
  const updateUnit = (filter, update, {session}) => {
    const row = session.data.units[String(filter._id)];
    return match(row,filter) ? Object.assign(row,plain(update.$set)) : null;
  };
  const context = {
    app:{post:(url,auth,fn) => {handler=fn;}},
    authenticateManagerProfile:jest.fn(), Tenant:Model,
    Manager:{findById:id => query(() => manager._id === id && manager)},
    Project:{find:filter => query(() => [a,b,c].filter(pid => filter._id.$in.includes(pid)).map(pid => ({_id:pid,name:`Property ${pid}`})))},
    Unit:{findOne:filter => query(data => Object.values(data.units).find(u => match(u,filter))),
      findOneAndUpdate:jest.fn(updateUnit), updateOne:jest.fn((...args) => ({matchedCount:updateUnit(...args) ? 1 : 0}))},
    Payment:{find:jest.fn(filter=>query(data=>Object.values(data.payments).filter(row=>match(row,filter)).map(plain))),
      bulkWrite:jest.fn(async(writes,{session}) => {
        for (const {updateOne:{filter,update}} of writes) Object.assign(session.data.payments[filter._id],update.$set);
      })},
    mongoose:{startSession:async () => {
      const session = {endSession:jest.fn(), withTransaction:work => {
        const run = queue.then(async () => {session.data=plain(state);await work();state=session.data;});
        queue=run.catch(() => {});return run;
      }};
      return session;
    }}
  };
  Object.assign(context, require('../server/flows/payments')(context));
  require('../server/flows/tenants')(context).post_api_properties_projectId_tenants_tenantId_transfer();
  const body = {destinationPropertyId:b,tenant:{unitId:two,name:'Resident',email:'r@example.com',phone:'5551234',
    baseRent:1600,deposit:900,leaseStart:'2025-06-16',leaseEnd:'2026-06-15'},
    firstMonthRent:765,termination:{effectiveDate:'2025-06-15',finalRent:650,possessionReturned:true,returnedAt:'2025-06-15',unitDisposition:'maintenance'}};
  const call = async (input=body,projectId=a,tenantId=src) => {
    const res=response();await handler({body:input,params:{projectId,tenantId},profileManagerId:managerId},res);return res;
  };
  return {a,b,c,one,two,three,src,manager,context,body,call,state:() => state};
}

test('completed transfer keeps independent forms, ledger, links, and reviewed charges across two moves', async () => {
  const h=harness();
  Object.assign(h.body.tenant,{depositPaid:590,leaseHistory:[{bad:true}],notesHistory:[{text:'bad'}],
    transferTo:{tenantId:h.src},monthlyOverrides:{'2025-07':{expectedRent:900}},quickBooks:{imposter:true}});
  const result=await h.call();
  expect(result.statusCode).toBe(201);
  const fresh=result.body.tenant, old=h.state().tenants[h.src];
  expect(fresh).toMatchObject({projectId:h.b,unitId:h.two,leaseStatus:'active',depositPaid:0,leaseHistory:[],
    parking:'',accessCode:'',notesHistory:[],moveInChecklistCompleted:[],transferFrom:{tenantId:h.src,propertyId:h.a,unitName:'101'}});
  expect(fresh.quickBooks?.imposter).toBeUndefined();
  expect(fresh.transferTo).toBeUndefined();
  expect(fresh.monthlyOverrides).toEqual({'2025-06':expect.objectContaining({expectedRent:765})});
  expect(old).toMatchObject({leaseStatus:'terminated',depositPaid:590,notesHistory:[{text:'Private note'}],
    quickBooks:{connection:{customerId:'only-at-origin'}},leaseHistory:[{baseRent:1000}],leaseEnd:'2025-12-31T00:00:00.000Z',
    monthlyOverrides:{'2025-05':{expectedRent:950},'2025-06':{expectedRent:650,lateFee:25}},
    transferTo:{tenantId:fresh._id,propertyId:h.b,unitName:'202',tenantForm:{leaseStatus:'active',accessCode:'Old code',unitId:h.one}}});
  expect(old.transferTo.tenantForm).not.toHaveProperty('depositPaid');
  expect(h.state().units[h.one]).toMatchObject({status:'maintenance',tenant:null});
  expect(h.state().units[h.two]).toMatchObject({status:'occupied',tenant:fresh._id});
  expect(h.context.Payment.find).toHaveBeenCalledTimes(1);
  expect(String(h.context.Payment.find.mock.calls[0][0].tenantId)).toBe(h.src);
  expect(Object.values(h.state().payments)).toEqual([expect.objectContaining({tenantId:h.src,projectId:h.a,unitId:h.one,
    amount:500,balance:175})]);
  const next=await h.call({...h.body,destinationPropertyId:h.c,firstMonthRent:0,
    tenant:{...h.body.tenant,unitId:h.three,leaseStart:'2025-09-01',leaseEnd:'2026-08-31'},
    termination:{...h.body.termination,effectiveDate:'2025-08-31',returnedAt:'2025-08-31'}},h.b,fresh._id);
  expect(next.statusCode).toBe(201);
  expect(h.state().tenants[fresh._id]).toMatchObject({transferFrom:{tenantId:h.src},transferTo:{tenantId:next.body.tenant._id}});
  expect(next.body.tenant.monthlyOverrides['2025-09'].expectedRent).toBe(0);
  expect(h.state().tenants[h.src]).toEqual(old);
});

test.each([
  ['different properties',h=>{h.body.destinationPropertyId=h.a;}],
  ['overlapping dates',h=>{h.body.tenant.leaseStart='2025-06-15T23:59:00Z';}],
  ['future move',h=>{h.body.tenant.leaseStart='2099-01-01';h.body.tenant.leaseEnd='2099-12-31';}],
  ['bad lease end',h=>{h.body.tenant.leaseEnd='2025-06-01';}],
  ['invalid calendar day',h=>{h.body.termination.effectiveDate='2025-02-30';}],
  ['missing first charge',h=>{delete h.body.firstMonthRent;}],
  ['fractional cents',h=>{h.body.firstMonthRent=1.001;}],
  ['negative charge',h=>{h.body.firstMonthRent=-1;}],
  ['missing lease rent',h=>{delete h.body.tenant.baseRent;}],
  ['missing possession review',h=>{h.body.termination.possessionReturned=false;}],
  ['unreviewed final charge',h=>{h.body.termination.finalRent=null;}],
  ['unit belongs to other property',h=>{h.body.tenant.unitId=h.three;}],
  ['restricted destination',h=>{h.manager.assignedProjects=[{projectId:h.a}];}],
  ['restricted source',h=>{h.manager.assignedProjects=[{projectId:h.b}];}],
  ['missing manager',h=>{delete h.manager._id;}],
  ['occupied unit',h=>{h.state().units[h.two].status='occupied';}],
  ['repair unit',h=>{h.state().units[h.two].status='maintenance';}],
  ['other active lease despite vacant unit',h=>{h.state().tenants[id()]={unitId:h.two,projectId:h.b,leaseStatus:'active'};}]
])('rejects %s without changing either property', async (_,change) => {
  const h=harness();change(h);const previous=plain(h.state());
  expect((await h.call()).statusCode).toBeGreaterThanOrEqual(400);
  expect(h.state()).toEqual(previous);
});

test('a late write failure rolls back unit claims, source closeout and new lease', async () => {
  const h=harness(), previous=plain(h.state());
  h.context.Payment.find.mockImplementationOnce(() => {throw Object.assign(new Error('simulated failure'),{status:503});});
  expect((await h.call()).statusCode).toBe(503);
  expect(h.state()).toEqual(previous);
  expect((await h.call()).statusCode).toBe(201);
});

test('two confirmations of the same source produce just one new tenancy', async () => {
  const h=harness();
  expect((await Promise.all([h.call(),h.call()])).map(r=>r.statusCode).sort()).toEqual([201,409]);
  expect(Object.keys(h.state().tenants)).toHaveLength(2);
});

test('competing sources for one destination cannot displace the winner', async () => {
  const h=harness(), other=id();
  h.state().tenants[other]={...h.state().tenants[h.src],_id:other,projectId:h.c,unitId:h.three};
  Object.assign(h.state().units[h.three],{tenant:other,status:'occupied'});
  const results=await Promise.all([h.call(),h.call(h.body,h.c,other)]);
  expect(results.map(r=>r.statusCode)).toEqual([201,409]);
  expect(h.state().units[h.two].tenant).toBe(results[0].body.tenant._id);
  expect(h.state().tenants[other].leaseStatus).toBe('active');
});

test.each([{transferFrom:{}},{transferTo:null},{'transferTo.tenantForm.name':'changed'},{$unset:{transferTo:1}},[{ $set:{transferTo:null} }]])(
  'normal create and update cannot supply transfer metadata', async body => {
    const context={app:{post:jest.fn(),put:jest.fn()}}, flow=require('../server/flows/tenants')(context);
    flow.post_api_properties_propertyId_tenants();flow.put_api_properties_propertyId_tenants_tenantId();
    for (const method of ['put','post']) {
      const res=response();await context.app[method].mock.calls[0][1]({body,params:{propertyId:id(),tenantId:id()}},res);
      expect(res.statusCode).toBe(400);
    }
  }
);

test('old portal credentials no longer authorize the source token, and fresh login opens only the destination', async () => {
  const h=harness(), fresh=(await h.call()).body.tenant;
  const context={app:{post:jest.fn()},JWT_SECRET:'test',jwt:require('jsonwebtoken'), Tenant:{
    exists:async ({_id,projectId,transferTo}) => {
      const row=h.state().tenants[_id];
      return transferTo === null && row && row.projectId === projectId && !row.transferTo;
    },
    find:filter=>({sort:()=>({lean:async()=>Object.values(h.state().tenants).filter(t=>
      filter.email.test(t.email) && (filter.transferTo !== null || !t.transferTo))})})
  },buildTenantPortalPayload:jest.fn(async tenantId=>({tenant:{id:tenantId}}))};
  const portal=require('../server/flows/tenant-portal')(context);
  context.normalizePhoneDigits=portal.normalizePhoneDigits;
  const auth=async token => {
    const next=jest.fn(),res=response();await portal.authTenantPortal({headers:{authorization:`Bearer ${token}`}},res,next);
    return next.mock.calls.length;
  };
  const token=(tenant,projectId)=>context.jwt.sign({tenantPortalTenantId:tenant,projectId},'test');
  expect(await auth(token(h.src,h.a))).toBe(0);
  expect(await auth(token(fresh._id,h.a))).toBe(0);
  portal.post_api_tenant_portal_login();
  const res=response();await context.app.post.mock.calls[0][1]({body:{email:fresh.email,phoneLast4:'1234'}},res);
  expect(res.body.portal).toEqual({tenant:{id:fresh._id}});
  expect(await auth(res.body.token)).toBe(1);
});

test('transferred-in portal limits payments, orders, documents and announcements to the correct tenancy', async () => {
  const h=harness(), fresh=(await h.call()).body.tenant;
  const read=value=>({sort(){return this;},select(){return this;},populate(){return this;},limit(){return this;},lean:async()=>value});
  const find=()=>jest.fn(()=>read([]));
  const transferredAt = new Date();
  const context={Tenant:{findById:()=>read({...fresh,createdAt:transferredAt,unitId:{_id:h.two,number:'202'}})},
    Project:{findById:()=>read({})},Payment:{find:find()},MaintenanceRequest:{find:find()},
    Document:{find:find()},Announcement:{find:find()},QuickBooksConnection:{findOne:()=>read(null)},
    getStartOfToday:()=>new Date(),computeExpectedRentForMonth:()=>0,normalizeAddressForTenantPortal:()=>({}),
    buildTenantPortalPaymentLedger:()=>[]};
  const portal=require('../server/flows/tenant-portal')(context);
  const data=await portal.buildTenantPortalPayload(fresh._id);
  expect(data.tenant.id).toBe(fresh._id);
  expect(data.tenant).not.toHaveProperty('transferFrom');
  expect(context.Payment.find).toHaveBeenCalledWith({tenantId:fresh._id});
  expect(context.MaintenanceRequest.find).toHaveBeenCalledWith({projectId:h.b,unitId:h.two,
    $or:[{tenantId:fresh._id},{tenantId:null,createdAt:{$gte:transferredAt}}]});
  expect(context.Document.find).toHaveBeenCalledWith({projectId:h.b,$or:[{tenantId:fresh._id},{tenantId:null,type:{$in:['notice','other']}}]});
  expect(context.Announcement.find.mock.calls[0][0].$and[0].$or).toContainEqual({targetTenantIds:fresh._id});

  const qb=require('../server/flows/quickbooks')({normalizeQbPaymentText:v=>String(v||'').toLowerCase()});
  expect(qb.matchTenantForQuickBooksPaymentRecord({customerName:fresh.name,customerId:'old'},[fresh])).toBeNull();
});
