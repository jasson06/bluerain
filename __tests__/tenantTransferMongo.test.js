// Opt in with TENANT_TRANSFER_MONGOD=/absolute/path/to/mongod. Never use an existing Mongo URI.
const fs = require('fs');
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');
const { randomUUID } = require('crypto');
const { once } = require('events');
const vm = require('vm');
const { MongoClient } = require('mongodb');
const mongoose = new (require('mongoose').Mongoose)();
const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');

const binary = process.env.TENANT_TRANSFER_MONGOD;
(binary ? describe : describe.skip)('tenant transfer on a disposable Mongo replica set', () => {
  const name = `transfer_test_${randomUUID().replace(/-/g,'')}`;
  const dbPath = path.resolve(`.${name}`);
  const ctx = { mongoose, app:express(), jwt, JWT_SECRET:randomUUID() };
  let proc, closed, http, admin, created = false;
  jest.setTimeout(45000);

  beforeAll(async () => {
    fs.accessSync(binary, fs.constants.X_OK);
    fs.mkdirSync(dbPath,{mode:0o700});
    created = true;
    const probe = net.createServer();
    await new Promise(resolve => probe.listen(0,'127.0.0.1',resolve));
    const addr = `127.0.0.1:${probe.address().port}`;
    const port = String(probe.address().port);
    await new Promise(resolve => probe.close(resolve));
    proc = spawn(binary,['--bind_ip','127.0.0.1','--port',port,'--replSet',name,'--dbpath',dbPath,
      '--nounixsocket','--wiredTigerCacheSizeGB','0.25','--logpath',path.join(dbPath,'mongo.log')],{stdio:'ignore'});
    closed = new Promise(resolve => proc.once('close',resolve));
    admin = new MongoClient(`mongodb://${addr}/?directConnection=true`,{serverSelectionTimeoutMS:8000});
    await admin.connect();
    const cmd = await admin.db('admin').command({getCmdLineOpts:1});
    expect(cmd.parsed.storage.dbPath).toBe(dbPath);
    await admin.db('admin').command({replSetInitiate:{_id:name,members:[{_id:0,host:addr}]}});
    await mongoose.connect(`mongodb://${addr}/${name}?replicaSet=${name}`,{serverSelectionTimeoutMS:12000});

    const source = fs.readFileSync(require.resolve('../server.js'),'utf8');
    const schema = (from,to,key) => vm.runInNewContext(source.slice(source.indexOf(from),source.indexOf(to))+`\n${key}`,{mongoose});
    ctx.Project = mongoose.model('Project',schema('const projectSchema =','const invitationSchema =','projectSchema'));
    ctx.Unit = mongoose.model('Unit',schema('const utilityAccountSchema =','const tenantSchema =','unitSchema'));
    ctx.Tenant = mongoose.model('Tenant',schema('const tenantSchema =','const MAINTENANCE_WORKFLOW_STAGES =','tenantSchema'));
    ctx.Manager = mongoose.model('Manager',schema('const managerSchema =','// Hash password before saving','managerSchema'));
    ctx.Payment = mongoose.model('Payment',schema('const paymentSchema =','const roomPackageSchema =','paymentSchema'));
    await Promise.all(Object.values(mongoose.models).map(model=>model.init()));
    ctx.app.use(express.json());
    ctx.authenticateManagerProfile = require('../server/flows/auth')(ctx).authenticateManagerProfile;
    Object.assign(ctx, require('../server/flows/payments')(ctx));
    require('../server/flows/tenants')(ctx).post_api_properties_projectId_tenants_tenantId_transfer();
    require('../server/flows/units')(ctx).get_api_public_availability();
    http = ctx.app.listen(0,'127.0.0.1');
    await once(http,'listening');
  });

  afterAll(async () => {
    try {
      if (http) await new Promise(resolve=>http.close(resolve));
      if (mongoose.connection.readyState === 1) await mongoose.connection.dropDatabase();
    } finally {
      await mongoose.disconnect();
      if (admin) await admin.close();
      if (proc && proc.exitCode === null && proc.signalCode === null) {
        proc.kill('SIGTERM');
        const timer = setTimeout(()=>proc.kill('SIGKILL'),8000);
        try { await closed; } finally { clearTimeout(timer); }
      }
      if (created) fs.rmSync(dbPath,{recursive:true});
    }
  });

  test('concurrent claims, retry, late rollback and a second move preserve ledger and unit availability', async () => {
    const [a,b,c] = await ctx.Project.create(['A','B','C'].map(name=>({name,type:'Multifamily',status:'Active',code:name,address:{city:'Test',state:'IL'}})));
    const [one,two,three] = await ctx.Unit.create([a,b,c].map((p,i)=>({projectId:p._id,number:String(i+1)})));
    const manager = await ctx.Manager.create({email:'manager@example.test',name:'Manager',password:'fixture',
      assignedProjects:[a,b,c].map(p=>({projectId:p._id}))});
    const token = jwt.sign({managerId:manager.id},ctx.JWT_SECRET);
    const form = {name:'Resident',phone:'5551234',email:'resident@example.test',baseRent:1000,deposit:800};
    async function occupant(project,unit,name) {
      const tenant = await ctx.Tenant.create({...form,name,unitId:unit._id,projectId:project._id,leaseStart:'2024-01-01',leaseEnd:'2024-12-31',
        depositPaid:650,monthlyOverrides:{'2024-06':{lateFee:10}},notesHistory:[{text:'Private history'}]});
      await ctx.Unit.updateOne({_id:unit._id},{$set:{tenant:tenant._id,status:'occupied'}});
      return tenant;
    }
    const source=await occupant(a,one,'Resident A'), rival=await occupant(c,three,'Resident C');
    const inputs=[[a,source,one],[c,rival,three]];
    const receipts=await ctx.Payment.create(inputs.map(([project,resident,unit]) => ({
      projectId:project._id,tenantId:resident._id,unitId:unit._id,type:'rent',applyTo:'rent',
      amount:150,method:'cash',balance:850,date:'2024-06-02',periodMonth:'2024-06'
    })));
    const post = (project,tenant,body) => request(http).post(`/api/properties/${project.id}/tenants/${tenant.id}/transfer`).set('Authorization',`Bearer ${token}`).send(body);
    const body = {destinationPropertyId:b.id,firstMonthRent:345,tenant:{...form,unitId:two.id,leaseStart:'2024-06-16',leaseEnd:'2025-06-15'},
      termination:{effectiveDate:'2024-06-15',finalRent:650,possessionReturned:true,returnedAt:'2024-06-15',unitDisposition:'vacant'}};
    // Schema validation fails after both unit writes; the database must roll them back.
    await post(a,source,{...body,tenant:{...body.tenant,leaseType:'not-a-lease-type'}}).expect(400);
    expect(await ctx.Tenant.countDocuments()).toBe(2);
    expect((await ctx.Unit.findById(one._id)).status).toBe('occupied');
    expect((await ctx.Unit.findById(two._id)).status).toBe('vacant');

    const attempts=await Promise.all(inputs.map(([project,tenant])=>post(project,tenant,body)));
    expect(attempts.map(r=>r.status).sort()).toEqual([201,409]);
    const winner=attempts.findIndex(r=>r.status===201), [origin,old,oldUnit]=inputs[winner], [loserProject,loser]=inputs[1-winner];
    const fresh=await ctx.Tenant.findById(attempts[winner].body.tenant._id);
    expect(String(fresh.transferFrom.tenantId)).toBe(old.id);
    expect(fresh.depositPaid).toBe(0);
    expect(fresh.notesHistory).toHaveLength(0);
    expect(fresh.monthlyOverrides.get('2024-06').expectedRent).toBe(345);
    expect(await ctx.Payment.countDocuments({tenantId:fresh._id})).toBe(0);
    expect((await ctx.Tenant.findById(old._id)).transferTo.tenantForm.leaseStatus).toBe('active');
    expect((await ctx.Payment.findById(receipts[winner]._id)).balance).toBe(510);
    expect((await ctx.Payment.findById(receipts[1-winner]._id)).balance).toBe(850);
    await post(origin,old,body).expect(409);
    expect((await ctx.Tenant.findById(loser.id)).leaseStatus).toBe('active');
    expect(await ctx.Tenant.countDocuments()).toBe(3);

    const availability = async () => (await request(http).get('/api/public/availability').expect(200)).body.projects
      .flatMap(p=>p.units).reduce((out,u)=>({...out,[u._id]:u.status}),{});
    expect(await availability()).toMatchObject({[oldUnit.id]:'vacant',[two.id]:'occupied'});
    // The vacant released unit can be claimed again; a historical tenant referencing it is not an occupant.
    const next={...body,destinationPropertyId:origin.id,tenant:{...body.tenant,unitId:oldUnit.id,leaseStart:'2024-09-01'},
      termination:{...body.termination,effectiveDate:'2024-08-31',returnedAt:'2024-08-31',unitDisposition:'maintenance'}};
    const final=await post(b,fresh,next).expect(201);
    const middle=await ctx.Tenant.findById(fresh.id);
    expect(String(middle.transferFrom.tenantId)).toBe(old.id);
    expect(String(middle.transferTo.tenantId)).toBe(final.body.tenant._id);
    expect(String((await ctx.Tenant.findById(old.id)).transferTo.tenantId)).toBe(middle.id);
    expect(await availability()).toMatchObject({[oldUnit.id]:'occupied',[two.id]:'maintenance'});
    await post(loserProject,loser,body).expect(409);
    expect(await ctx.Tenant.countDocuments()).toBe(4);
  });
});
