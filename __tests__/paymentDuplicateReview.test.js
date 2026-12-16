const {candidates,register} = require('../server/payment-duplicate-review');
const id = n => String(n).padStart(24,'0');
const propertyId = id(1), tenantId = id(2), managerId = id(3);
function fixture() {
  const local = {_id:id(4),projectId:propertyId,tenantId,date:'2026-12-06',applyTo:'deposit',amount:1000,duplicateReviews:[]};
  const root = {...local,_id:id(5),date:'2026-12-14',source:'quickbooks',amount:600,quickBooks:{
    entityId:'receipt',entityType:'Payment',manualAllocation:true,allocationRootId:id(5),allocationTotal:1000
  }};
  const child = {...root,_id:id(6),amount:400,quickBooks:{...root.quickBooks,entityId:'receipt:allocation:1'}};
  return {local,root,child,rows:[local,root,child]};
}

test('only the whole active imported receipt can be reviewed, including multi-invoice receipts', () => {
  const {local,root,child,rows}=fixture();
  for (const p of [root,child]) p.quickBooks={entityType:'Payment',entityId:p===root?'r':'r:invoice:b',parentPaymentId:'r',parentPaymentTotal:1000};
  expect(candidates([...rows,{...local,_id:id(7),amount:600},{...local,_id:id(8),projectId:id(9)},
    {...local,_id:id(10),tenantId:id(11)},{...local,_id:id(12),postingStatus:'voided'}]))
    .toEqual([expect.objectContaining({localId:local._id,importId:root._id,total:1000,imported:expect.any(Array)})]);
  expect(candidates([local,root])).toEqual([]);
  child.postingStatus='voided';
  expect(candidates(rows)).toEqual([]);
});

function setup() {
  const {local,root,child,rows}=fixture();
  const session={withTransaction:jest.fn(fn=>fn()),endSession:jest.fn()};
  const tenant={depositPaid:2000,save:jest.fn()};
  const q = value => ({select(){return this;},session(){return this;},lean:async()=>value,
    then(resolve,reject){return Promise.resolve(value).then(resolve,reject);}});
  const manager={assignedProjects:[{projectId:propertyId}]};
  let handler;
  const context={app:{post:(_path,_auth,h)=>{handler=h;}},Manager:{findById:()=>q(manager)},Tenant:{
    findOne:()=>q(tenant),findById:()=>q(tenant)
  },Payment:{db:{startSession:async()=>session},findOne:()=>q(local),find:()=>q(rows),
    updateMany:jest.fn(),updateOne:jest.fn((_filter,update)=>Object.assign(root,update.$set)),bulkWrite:jest.fn()}};
  local.save=jest.fn();
  register(context);
  const pair=candidates(rows)[0];
  const submit=async(decision,overrides={})=>{
    const res={status:jest.fn().mockReturnThis(),json:jest.fn()};
    await handler({profileManagerId:managerId,params:{propertyId},body:{...pair,decision,reason:'Checked deposit receipt',...overrides}},res);
    return res;
  };
  return {submit,pair,local,root,child,rows,tenant,manager,context,session};
}

test('flags the $675 postings eleven days apart when the synced receipt has local provenance',()=>{
  const {local}=fixture();
  Object.assign(local,{amount:675,date:'2026-12-03',method:'cash',quickBooks:{syncStatus:'pending'}});
  const linked={...local,_id:id(5),date:'2026-12-14',source:'local',method:'online',
    quickBooks:{entityType:'Payment',entityId:'payment-675',syncStatus:'synced'}};
  expect(candidates([linked,local])).toEqual([expect.objectContaining({localId:local._id,importId:linked._id,total:675,days:11})]);
  linked.quickBooks.syncStatus='pending';
  expect(candidates([linked,local])).toEqual([]);
});

test('confirmation retains both allocation rows, counts the deposit once and is safe to repeat',async()=>{
  const {submit,local,root,rows,tenant,session,context}=setup();
  expect((await submit('duplicate',{reason:undefined})).json).toHaveBeenCalledWith({success:true});
  expect(local).toMatchObject({postingStatus:'voided',voidReason:expect.stringContaining(root._id),
    duplicateReviews:[expect.objectContaining({reviewer:managerId,at:expect.any(Date),importId:root._id,reason:''})]});
  expect(root.duplicateLocalId).toBe(local._id);
  expect(local.duplicateReviews[0].evidence.imported.map(p=>p.amount)).toEqual([600,400]);
  expect(rows.filter(p=>p.postingStatus!=='voided').map(p=>p.amount)).toEqual([600,400]);
  expect(tenant.depositPaid).toBe(1000);
  expect(tenant.save).toHaveBeenCalledWith({session});
  expect(local.save).toHaveBeenCalledWith({session});
  expect(context.Payment.bulkWrite).toHaveBeenCalledWith(expect.any(Array),{ordered:true,session});
  expect(candidates(rows)).toEqual([]);
  expect((await submit('duplicate')).json).toHaveBeenCalledWith({success:true});
  expect(local.duplicateReviews).toHaveLength(1);
  expect(tenant.save).toHaveBeenCalledTimes(1);
});

test('recurring rent suggestions require nearby posting dates and no conflicting applied month',()=>{
  const {root,child,local}=fixture();
  for(const p of [root,child]) Object.assign(p,{date:new Date('2026-11-05T23:59:00Z'),applyTo:'rent',periodMonth:'2026-11'});
  const collection=(n,date,periodMonth)=>({...local,_id:id(n),date,applyTo:'rent',periodMonth});
  const eligible=collection(20,'2026-10-16','2026-11');
  const noPeriod=collection(21,'2026-11-07','');
  const rows=[root,child,eligible,noPeriod,
    collection(22,'2025-11-03','2025-11'),collection(23,'2025-10-03',''),
    collection(24,'2026-11-04','2026-03'),collection(25,'2026-10-15','2026-11'),
    collection(26,'bad-date','2026-11'),collection(27,null,'2026-11')];
  expect(candidates(rows).map(p=>[p.localId,p.days])).toEqual([[noPeriod._id,2],[eligible._id,20]]);
  child.periodMonth='2026-10';
  expect(candidates([root,child,eligible])).toEqual([]);
});

test('keeping separate suppresses only unchanged evidence and does not touch balances',async()=>{
  const {submit,local,child,rows,tenant}=setup();
  expect((await submit('separate',{reason:undefined})).json).toHaveBeenCalledWith({success:true});
  expect(local.postingStatus).not.toBe('voided');
  expect(tenant.save).not.toHaveBeenCalled();
  expect(candidates(rows)).toEqual([]);
  child.applyTo='rent';
  expect(candidates(rows)).toHaveLength(1);
  expect((await submit('duplicate')).status).toHaveBeenCalledWith(409);
});

test.each(['credit','stale','unauthorized'])('refuses %s confirmation without changing the ledger',async mode=>{
  const {submit,rows,manager,tenant,local}=setup();
  if(mode==='credit')rows.push({_id:id(7),creditSourceId:local._id,projectId:propertyId,tenantId});
  if(mode==='stale')rows[1].note='Changed since review';
  if(mode==='unauthorized')manager.assignedProjects=[];
  expect((await submit('duplicate')).status).toHaveBeenCalledWith(mode==='unauthorized'?403:409);
  expect(local.save).not.toHaveBeenCalled();
  expect(tenant.save).not.toHaveBeenCalled();
});

test('review screen shows both allocations and sends a decision only after explicit input',async()=>{
  const {pair}=setup();
  const data={possibleDuplicates:[pair],customers:[{tenantId,tenantName:'Test Tenant'}]};
  const ctx=require('vm').createContext({state:{currentProperty:{_id:propertyId},paymentWorkspace:data},API_URL:'/api',
    escapeHtml:String,formatDateDisplay:String,window:{confirm:jest.fn().mockReturnValueOnce(false).mockReturnValue(true)},
    localStorage:{getItem:()=> 'manager-token'},fetch:jest.fn(async()=>({ok:true,json:async()=>({success:true})})),
    loadPayments:jest.fn(),showNotification:jest.fn()});
  require('vm').runInContext(require('fs').readFileSync(require.resolve('../dist/property-management/js/notes.js'),'utf8'),ctx);
  const html=ctx.renderDuplicateReviews(data);
  for(const label of ['Test Tenant','$1000.00','$600.00','$400.00','Keep separate','Confirm match'])expect(html).toContain(label);
  const reviewed={_id:pair.localId,tenantId,duplicateReviews:[{decision:'duplicate',importId:pair.importId,
    evidence:{local:{...pair.local,date:'2026-12-03',method:'cash',note:'Money order collected'}}}]};
  const history=ctx.renderDuplicateReviews({...data,localPayments:[reviewed]});
  for(const label of ['Match history (1)','Original local collection','2026-12-03','cash','Money order collected'])expect(history).toContain(label);
  const other={...pair,localId:id(15),local:{...pair.local,note:'Unrelated local posting'},imported:[{...pair.imported[0],id:id(16)}]};
  ctx.state.duplicateReviewScope={propertyId,paymentId:pair.imported[1].id};
  const scoped=ctx.renderDuplicateReviews({...data,possibleDuplicates:[other,pair]});
  expect(scoped).not.toContain('Unrelated local posting');
  expect(scoped).toContain("decidePaymentDuplicate(1,'duplicate')");
  await ctx.decidePaymentDuplicate(0,'duplicate');
  expect(ctx.fetch).not.toHaveBeenCalled();
  await ctx.decidePaymentDuplicate(0,'duplicate');
  const [url,opts]=ctx.fetch.mock.calls[0];
  expect(url).toBe(`/api/properties/${propertyId}/quickbooks/payment-workspace/duplicate-review`);
  expect(opts.headers.Authorization).toBe('Bearer manager-token');
  expect(JSON.parse(opts.body)).toEqual({localId:pair.localId,importId:pair.importId,fingerprint:pair.fingerprint,decision:'duplicate'});
});

test.each(['duplicate','separate'])('floating review submits %s for the selected suggestion without leaving the payment list',async decision=>{
  const {pair}=setup();
  const second={...pair,importId:id(21),fingerprint:'other-snapshot'};
  const unrelated={...pair,localId:id(22),imported:[{...pair.imported[0],id:id(23),note:'Unrelated receipt'}]};
  const state={currentProperty:{_id:propertyId},paymentPage:2,paymentWorkspaceTab:'transactions',
    paymentWorkspace:{possibleDuplicates:[unrelated,pair,second]}};
  const button={dataset:{pair:'1'},value:decision},alert={},close={};
  const form={querySelectorAll:()=>[close,button]};
  const dialog={querySelector:s=>s==='form'?form:s==='[data-close]'?close:alert,
    style:{},offsetWidth:450,offsetHeight:236,scrollHeight:234,
    setAttribute:jest.fn(),addEventListener:jest.fn(),showPopover:jest.fn(),hidePopover:jest.fn()};
  const rowTop=decision==='duplicate'?90:665;
  const pane={scrollTop:480,scrollLeft:20},row={focus:jest.fn(),closest:()=>null,isConnected:true,
    getBoundingClientRect:()=>({top:rowTop,bottom:rowTop+40,right:720})};
  const ctx=require('vm').createContext({state,API_URL:'/api',escapeHtml:String,formatDateDisplay:String,
    window:{innerHeight:750,innerWidth:1000,addEventListener:jest.fn(),prompt:jest.fn(()=>'Compared receipts')},
    document:{createElement:()=>dialog,body:{append:jest.fn()},querySelector:s=>s.includes('table-responsive')?pane:row},
    CSS:{escape:String},localStorage:{getItem:()=> 'manager-token'},showNotification:jest.fn(),
    fetch:jest.fn().mockResolvedValueOnce({ok:false,json:async()=>({message:'Review changed'})})
      .mockResolvedValueOnce({ok:true,json:async()=>({success:true})}),loadPayments:jest.fn(async()=>{pane.scrollTop=0;pane.scrollLeft=0;})});
  require('vm').runInContext(require('fs').readFileSync(require.resolve('../dist/property-management/js/notes.js'),'utf8'),ctx);
  ctx.openPaymentMatchSuggestion(pair.localId);
  expect(dialog.showPopover).toHaveBeenCalled();
  expect(dialog.style.top).toBe(`${decision==='duplicate'?rowTop+46:rowTop-242}px`);
  expect(dialog.innerHTML).not.toContain('textarea');
  expect(dialog.innerHTML).toContain('2 suggested matches');
  expect(dialog.innerHTML).not.toContain('Unrelated receipt');
  expect(ctx.fetch).not.toHaveBeenCalled();
  const event={preventDefault:jest.fn(),submitter:button};
  await form.onsubmit(event);
  expect(alert.textContent).toBe('Review changed');
  expect(dialog.hidePopover).not.toHaveBeenCalled();
  await form.onsubmit(event);
  expect(JSON.parse(ctx.fetch.mock.calls[1][1].body)).toMatchObject({importId:second.importId,fingerprint:second.fingerprint,decision});
  expect(ctx.window.prompt).not.toHaveBeenCalled();
  expect(JSON.parse(ctx.fetch.mock.calls[1][1].body)).not.toHaveProperty('reason');
  expect(dialog.hidePopover).toHaveBeenCalledTimes(1);
  expect(state).toMatchObject({paymentPage:2,paymentWorkspaceTab:'transactions'});
  expect(pane).toEqual({scrollTop:480,scrollLeft:20});
  expect(row.focus).toHaveBeenCalledWith({preventScroll:true});
});
