const fs = require('fs');
const path = require('path');
const vm = require('vm');

const linked = () => ({ projectId: 'p1', estimateId: 'e1', itemId: 'i1', total: 25 });

const homeDepotCustomerReceipt = `Customer Receipt
11/24/2026, 12:15 PM CST
Store # 0001
Order # H0001-123456
Receipt # TBD after payment is processed
401 Example stPO / Job Name
Carryout
# Item Description Model # SKU # Unit Price Qty Subtotal
01\uFFFD Niagara 16.9 fl. oz. Purified Drinking Water (24-Pack) N/A 218340 $5.98 / case 1 $5.98
02\uFFFD BEHR PRO 1 gal. i100 White Base Eggshell Interior Paint
DISCOUNT $3.38 OFF EACH
DISCOUNT $5.00 OFF EACH
N/A 811499 $24.98 / gallon
$16.60 / gallon
10 $166.00
Pro Xtra 2026 Pro Xtra Spend Pro Xtra Savings
Member Statement $224,227.63 $42,774.62
Subtotal $255.78
Discounts -$83.80
Sales Tax $13.70
Order Total $185.68
Balance Due $0.00
Payment Method
11/24/2026 Charged $185.68`;

test('Home Depot Customer Receipt fields use net line totals and the value-first job without loyalty balances', () => {
  const html = fs.readFileSync(path.join(__dirname, '../dist/project-financials.html'), 'utf8');
  const context = setupOcrAssignments([], []);
  vm.runInContext(html.slice(html.indexOf('function parseReceiptCurrency('), html.indexOf('function extractLowesOrderDetailsItems(')), context);
  vm.runInContext(html.slice(html.indexOf('function detectReceiptDate('), html.indexOf('function getReceiptPdfPageText(')), context);
  vm.runInContext(html.slice(html.indexOf('function extractHomeDepotCustomerReceiptItems('), html.indexOf('function extractHomeDepotItems(')), context);
  vm.runInContext(html.slice(html.indexOf('function extractHomeDepotSummaryReceipt('), html.indexOf('function extractAmazonReceipt(')), context);
  expect(context.detectReceiptJobName(homeDepotCustomerReceipt)).toBe('401 Example st');
  expect(context.detectReceiptNumber(homeDepotCustomerReceipt)).toBe('H0001-123456');
  expect(context.detectReceiptDate(homeDepotCustomerReceipt)).toBe('2026-11-24');
  expect(context.extractReceiptTotals(homeDepotCustomerReceipt)).toMatchObject({ subtotal: 255.78, salesTax: 13.7, total: 185.68 });
  const items = context.extractHomeDepotCustomerReceiptItems(homeDepotCustomerReceipt);
  expect(items.map(item => item.amount)).toEqual([5.98, 166]);
  expect(context.extractHomeDepotSummaryReceipt(homeDepotCustomerReceipt).map(item => item.amount)).toEqual([5.98, 166]);
  expect(items[1].description).toBe('BEHR PRO 1 gal. i100 White Base Eggshell Interior Paint (10 x $16.60)');
  expect(items.reduce((sum, item) => sum + Math.round(item.amount * 100), 0) + 1370).toBe(18568);
  const withoutDiscount = homeDepotCustomerReceipt.replace('$24.98 / gallon\n$16.60', '$16.60')
    .replace('Subtotal $255.78\nDiscounts -$83.80', 'Subtotal $171.98');
  expect(context.extractHomeDepotCustomerReceiptItems(withoutDiscount).map(item => item.amount)).toEqual([5.98, 166]);
});

function setupOcrAssignments(projects, estimates) {
  const html = fs.readFileSync(path.join(__dirname, '../dist/project-financials.html'), 'utf8');
  const sandbox = vm.createContext({
    fetchAllProjects: jest.fn().mockResolvedValue(projects),
    fetch: jest.fn().mockResolvedValue({ ok: true, json: async () => ({ estimates }) })
  });
  vm.runInContext(html.slice(html.indexOf('function getReceiptPdfPageText('), html.indexOf('async function checkOcrDuplicates(')), sandbox);
  return sandbox;
}

function setupReceiptParsing() {
  const html = fs.readFileSync(path.join(__dirname, '../dist/project-financials.html'), 'utf8');
  const context = setupOcrAssignments([], []);
  context.console = { log: jest.fn(), warn: jest.fn(), error: jest.fn() };
  context.window = {};
  context.document = { getElementById: () => ({ innerHTML: '', style: {} }) };
  context.checkOcrDuplicates = jest.fn().mockResolvedValue([]);
  context.persistParsedOcrExpense = jest.fn(async (_, expense) => ({ _id: 'receipt', ...expense }));
  context.showMultiItemModal = jest.fn();
  vm.runInContext(
    html.slice(html.indexOf('async function extractText('), html.indexOf('async function persistParsedOcrExpense(')) +
    html.slice(html.indexOf('function isReceiptSummaryLine('), html.indexOf('function getReceiptPdfPageText(')) +
    html.slice(html.indexOf('function detectVendor('), html.indexOf('let expenseOverlayHandlersBound')),
    context
  );
  return context;
}

test.each([true, false])('all Home Depot PDF pages reach the saved expense, with repeated table headers: %s', async repeatedHeader => {
  const context = setupReceiptParsing();
  const header = '# Item Description Model # SKU # Unit Price Qty Subtotal';
  const pageBreak = repeatedHeader
    ? `Pro Xtra\nPage 1 of 2\nCustomer Receipt\n${header}\n`
    : 'Page 1 of 2\nCustomer Receipt continued\n';
  const receipt = `HOME DEPOT\n${homeDepotCustomerReceipt.replace('02\uFFFD BEHR', `${pageBreak}01\uFFFD BEHR`)}`;
  const saved = await context.extractText(receipt, {
    autoSaveOnly: true, expense: { _id: 'receipt', source: 'imap', status: 'missing info' }
  });
  expect(saved.lineItems.map(item => item.amount)).toEqual([5.98, 166]);
  expect(saved.lineItems[1].description).toContain('Eggshell Interior Paint (10 x $16.60)');
  expect(saved.amount).toBe(185.68);
  expect(saved.salesTax).toBe(13.7);
  expect(context.persistParsedOcrExpense).toHaveBeenCalledTimes(1);
});

test('legacy Home Depot tables include later pages instead of returning a fixed known-product list', () => {
  const context = setupReceiptParsing();
  const receipt = `HOME DEPOT
Order # H0001-123456
# Item Description Qty Subtotal
01  M18 FUEL Circular Saw $10.00
Pro Xtra
Page 1 of 2
Customer Receipt 11/24/2026
# Item Description Qty Subtotal
02  DIABLO Saw Blade $20.00
03  3M Masking Tape $5.00
Subtotal $35.00`;
  expect(context.extractHomeDepotSummaryReceipt(receipt).map(item => item.amount)).toEqual([10, 20, 5]);
});

test.each([
  ['non-breaking spaces', '\u00a0 '],
  ['replacement characters', '\uFFFD ']
])('Home Depot keeps all 16 items, including the roller before 3M, with %s', async (_, separator) => {
  const context = setupReceiptParsing();
  const products = [
    ['ALTMAN PLANTS Succulent', 5.86, 1],
    ['Wooster Angled Sash Brush', 6.35, 1],
    ['PRIVATE BRAND UNBRANDED Premium 4 in. x 3/8 in.\nHigh-Capacity Purple Knit Mini Paint Roller Cover (6 Pack)', 9.76, 1],
    ['3M Scotch Multi-Surface Masking Tape', 3.50, 1],
    ['Anvil Margin Trowel', 7.00, 1],
    ['Custom Building Products Sanded Grout', 7.01, 1],
    ['Rust-Oleum Spray Paint', 5.56, 1],
    ['DAP Acrylic Latex Caulk', 4.07, 4],
    ['HDX Microfiber Towel', 9.98, 1],
    ['Melnor Rear-Trigger Nozzle', 6.14, 1],
    ['Husky Caulk Gun', 19.98, 1],
    ['Pocket Hose Garden Hose', 26.38, 1],
    ['OdoBan Floor Cleaner', 5.98, 1],
    ['Lysol All-Purpose Cleaner', 6.48, 1],
    ['Libman Floor Scrub Brush', 19.97, 1],
    ['Home Decorators Collection Faux Wood Blinds', 41.38, 6]
  ];
  const header = '# Item Description Model # SKU # Unit Price Qty Subtotal';
  const rows = products.map(([description, price, quantity], index) =>
    `${String(index + 1).padStart(2, '0')}${separator}${description}\nN/A ${1000000 + index} $${price.toFixed(2)} / each\n${quantity} $${(price * quantity).toFixed(2)}`
  );
  const receipt = `HOME DEPOT\nCustomer Receipt\n${header}\n${rows.slice(0, 13).join('\n')}
Pro Xtra
Customer Receipt
${header}
${rows.slice(13).join('\n')}
Subtotal $445.98
Discounts -$41.47
Sales Tax $33.37
Order Total $437.88`;
  const parsed = context.extractHomeDepotCustomerReceiptItems(receipt);
  expect(parsed).toHaveLength(16);
  expect(parsed[2]).toMatchObject({ name: 'PRIVATE BRAND UNBRANDED Premium 4', amount: 9.76 });
  expect(parsed[2].description).toContain('Paint Roller Cover');
  expect(parsed[2].description).not.toContain('3M');
  expect(parsed[3]).toMatchObject({ name: '3M Scotch Multi-Surface Masking Tape', amount: 3.5 });
  expect(parsed.reduce((sum, item) => sum + Math.round(item.amount * 100), 0)).toBe(40451);
  const saved = await context.extractText(receipt, {
    autoSaveOnly: true, expense: { _id: 'receipt', source: 'imap' }
  });
  expect(saved.lineItems).toHaveLength(16);
  expect(saved.lineItems[2].amount).toBe(9.76);
  expect(saved.salesTax).toBe(33.37);
  expect(saved.amount).toBe(437.88);
});

test('Lowe’s items from multiple pages are all parsed, with delivery and tax counted once', async () => {
  const context = setupReceiptParsing();
  const saved = await context.extractText(`LOWE'S
Order Details
Kitchen PVC elbow Item # 1001 Model # ELBOW $10.00 /ea QTY 2 $20.00
Page 1 of 2
Order Details
Interior Paint Primer Item # 1002 Model # PAINT $30.00 /ea QTY 1 $30.00
Subtotal $50.00
Truck Delivery $5.00
Delivery Discount -$2.00
Sales Tax $4.24
Total Billed $57.24`, {
    autoSaveOnly: true, expense: { _id: 'receipt', source: 'imap' }
  });
  expect(saved.lineItems.map(item => item.amount)).toEqual([20, 30, 5, -2]);
  expect(saved.amount).toBe(57.24);
  expect(saved.salesTax).toBe(4.24);
});

describe.each(['upload', 'inbox'])('%s PDF page extraction', flow => {
  test.each(['short scanned page', 'short digital page with empty OCR'])('retains a %s after the first page', async mode => {
    const html = fs.readFileSync(path.join(__dirname, '../dist/project-financials.html'), 'utf8');
    const context = setupReceiptParsing();
    const firstPageText = 'Receipt items from the first PDF page with enough digital text to skip OCR.';
    const secondPageText = 'Primer $12.00';
    const pages = [firstPageText, mode === 'short scanned page' ? '' : secondPageText].map(text => ({
      getTextContent: jest.fn().mockResolvedValue({ items: [{ str: text, hasEOL: true }] }),
      getViewport: () => ({ width: 100, height: 100 }),
      render: jest.fn(() => ({ promise: Promise.resolve() }))
    }));
    const pdf = { numPages: 2, getPage: jest.fn(async number => pages[number - 1]) };
    context.window.pdfjsLib = { getDocument: () => ({ promise: Promise.resolve(pdf) }) };
    context.Tesseract = context.window.Tesseract = {
      recognize: jest.fn().mockResolvedValue({ data: { text: mode === 'short scanned page' ? secondPageText : '' } })
    };
    context.document.createElement = () => ({ getContext: () => ({}), toDataURL: () => 'data:image/png;base64,test' });
    context.extractText = jest.fn().mockResolvedValue({ _id: 'receipt' });
    context.normalizeAttachmentPath = value => value;
    context.fetch = jest.fn().mockResolvedValue({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) });
    vm.runInContext(
      html.slice(html.indexOf('async function processReceiptFileWithOcr('), html.indexOf('const receiptUploadInput')) +
      html.slice(html.indexOf('async function openOcrReviewForExpense('), html.indexOf('const expenseReceiptOcrStatuses')),
      context
    );
    if (flow === 'upload') {
      await context.processReceiptFileWithOcr({
        type: 'application/pdf', name: 'receipt.pdf', arrayBuffer: async () => new ArrayBuffer(0)
      }, { receiptPath: '/receipt.pdf' });
    } else {
      await context.openOcrReviewForExpense({ _id: 'receipt', receiptPath: '/receipt.pdf' }, { autoSaveOnly: true });
    }
    expect(pdf.getPage.mock.calls).toEqual([[1], [2]]);
    expect(context.Tesseract.recognize).toHaveBeenCalledTimes(1);
    expect(context.extractText).toHaveBeenCalledTimes(1);
    expect(context.extractText.mock.calls[0][0]).toContain(firstPageText);
    expect(context.extractText.mock.calls[0][0]).toContain(secondPageText);
  });
});

test('OCR finds the job from a PDF job code and links individual materials to that job’s estimate', async () => {
  const context = setupOcrAssignments(
    [{ _id: 'p1', name: 'Oak Remodel', code: 'OAK-17' }, { _id: 'p2', name: 'Other Remodel' }],
    [
      { _id: 'e1', projectId: { _id: 'p1' }, lineItems: [
        { category: 'Kitchen plumbing', items: [{ _id: 'k', name: 'Kitchen rough-in', costCode: '22-K' }] },
        { category: 'Bathroom plumbing', items: [{ _id: 'b', name: 'Bath rough-in', costCode: '22-B' }] },
        { category: 'Painting', items: [{ _id: 'p', name: 'Interior painting', costCode: '09-P' }] }
      ] },
      { _id: 'e2', projectId: 'p2', lineItems: [
        { category: 'Painting', items: [{ _id: 'other', name: 'Interior painting' }] }
      ] }
    ]
  );
  const text = context.getReceiptPdfPageText({ items: [
    { str: 'Order Summary', hasEOL: true }, { str: 'PO / JOB NAME:', hasEOL: true },
    { str: 'OAK-17', hasEOL: true }, { str: 'Receipt Total: $40.20' }
  ] });
  const result = await context.assignOcrExpenseItems(text, [
    { name: 'PVC elbow', description: 'Kitchen PVC elbow', amount: 10.2 },
    { name: 'Interior paint primer', amount: 30 },
    { name: 'PVC coupling', amount: 3 },
    { name: 'Bottled water', amount: 2 }
  ]);
  expect(result.projectId).toBe('p1');
  expect(context.fetch).toHaveBeenCalledWith('/api/estimates?projectId=p1&view=expense-items');
  expect(result.lineItems.map(({ projectId, estimateId, itemId, costCode }) => [projectId, estimateId, itemId, costCode]))
    .toEqual([['p1', 'e1', 'k', '22-K'], ['p1', 'e1', 'p', '09-P'], ['p1', '', '', '9999'], ['p1', '', '', '9999']]);
  expect(result.lineItems[0]).toMatchObject({ name: 'PVC elbow', description: 'Kitchen PVC elbow', amount: 10.2 });
});

test('OCR leaves conflicting job references unassigned and respects a job already chosen by the user', async () => {
  const context = setupOcrAssignments([{ _id: 'p1', name: 'Oak Remodel' }, { _id: 'p2', code: 'ELM-17' }], []);
  const text = 'Job: Oak Remodel\nProject code: ELM-17';
  const materials = [{ name: 'Primer', amount: 15 }];
  const ambiguous = await context.assignOcrExpenseItems(text, materials);
  expect(ambiguous).toMatchObject({ projectId: '', lineItems: [{ projectId: '', itemId: '', estimateId: '' }] });
  expect(context.fetch).not.toHaveBeenCalled();
  const existing = await context.assignOcrExpenseItems(text, materials, { projectId: 'p2' });
  expect(existing).toMatchObject({ projectId: 'p2', lineItems: [{ projectId: 'p2', itemId: '' }] });
  expect(context.fetch).toHaveBeenCalledWith('/api/estimates?projectId=p2&view=expense-items');
});

test('a shortened receipt street matches a uniquely identified project with a prefixed name and full address', async () => {
  const project = { _id: 'nopal', name: 'M-2035 NOPAL 413', address: { addressLine1: '413 Nopal Street' } };
  const context = setupOcrAssignments([project, {
    _id: 'unrelated', name: 'Other project', address: { addressLine1: '413 Oak Street' }
  }], []);
  expect(await context.findProjectMatchFromReceipt('PO / Job Name: Nopal St')).toEqual(project);
  expect(await context.findProjectMatchFromReceipt('Nopal StPO / Job Name')).toEqual(project);
  expect(await context.findProjectMatchFromReceipt('Job: 999 Nopal St')).toBeNull();
  expect(await context.findProjectMatchFromReceipt('Job: Nop St')).toBeNull();
  expect(await context.findProjectMatchFromReceipt('Job: Street')).toBeNull();
});

test('a street without a house number stays unassigned if multiple jobs match it', async () => {
  const projects = [
    { _id: 'first', name: 'NOPAL 413', address: { addressLine1: '413 Nopal Street' } },
    { _id: 'second', name: 'NOPAL 500', address: { addressLine1: '500 Nopal Street' } }
  ];
  const context = setupOcrAssignments(projects, []);
  expect(await context.findProjectMatchFromReceipt('Job: Nopal St')).toBeNull();
  expect(await context.findProjectMatchFromReceipt('Job: 413 Nopal St')).toEqual(projects[0]);
});

test('OCR matches interior paint to the related estimate scope instead of exterior work or another trade', async () => {
  const context = setupOcrAssignments([], [{
    _id: 'estimate-1', projectId: 'p1', lineItems: [{ category: 'Painting and drywall', items: [
      { _id: 'exterior', name: 'Paint outside walls' },
      { _id: 'interior', name: 'Paint inside walls', costCode: '09-PAINT' },
      { _id: 'drywall', name: 'Install sheetrock' }
    ] }]
  }]);
  const result = await context.assignOcrExpenseItems('', [
    { name: 'BEHR PRO 1 gal', description: 'White Base Eggshell Interior Paint (10 x $16.60)', amount: 166 }
  ], { projectId: 'p1' });
  expect(result.lineItems[0]).toMatchObject({
    projectId: 'p1', estimateId: 'estimate-1', itemId: 'interior', costCode: '09-PAINT', amount: 166
  });
  expect(context.matchOcrEstimateItem(
    { description: 'Interior paint' },
    [{ name: 'Interior painting', itemId: 'a' }, { name: 'Interior painting', itemId: 'b' }]
  )).toBeNull();
});

test('OCR defaults unmatched assigned jobs to Material, without overriding ambiguous or existing assignments', async () => {
  const context = setupOcrAssignments([], [{
    _id: 'e1', projectId: 'p1', lineItems: [{ items: [
      { _id: 'walls', name: 'Interior painting', description: 'Walls' },
      { _id: 'trim', name: 'Interior painting', description: 'Trim' }
    ] }]
  }]);
  const result = await context.assignOcrExpenseItems('', [
    { name: 'Bottled water', amount: 5 },
    { name: 'Interior paint', amount: 20 },
    { name: 'Chosen item', itemId: 'chosen', estimateId: 'e2', amount: 10 }
  ], { projectId: 'p1' });
  expect(result.lineItems[0]).toMatchObject({ projectId: 'p1', allocation: 'material', itemId: '', estimateId: '', amount: 5 });
  expect(result.lineItems[1].allocation).toBeUndefined();
  expect(result.lineItems[1].itemId).toBe('');
  expect(result.lineItems[2]).toMatchObject({ itemId: 'chosen', estimateId: 'e2' });
  const noEstimates = setupOcrAssignments([], []);
  expect((await noEstimates.assignOcrExpenseItems('', [{ name: 'Water', amount: 5 }], { projectId: 'p2' })).lineItems[0].allocation).toBe('material');
  expect((await noEstimates.assignOcrExpenseItems('', [{ name: 'Water', amount: 5 }])).lineItems[0].allocation).toBeUndefined();
  noEstimates.fetch.mockRejectedValueOnce(new Error('Unavailable'));
  expect((await noEstimates.assignOcrExpenseItems('', [{ name: 'Water', amount: 5 }], { projectId: 'p2' })).lineItems[0].allocation).toBeUndefined();
});

test('choosing a job with no matching items selects Material and saves it without synthetic ObjectIds', async () => {
  const html = fs.readFileSync(path.join(__dirname, '../dist/project-financials.html'), 'utf8');
  const context = setupOcrAssignments([], []);
  const inputs = {
    '.expense-project-select': { value: 'p1' },
    '.expense-lineitem-picker-input': { value: '' },
    '.expense-lineitem-select': { value: '' },
    '.expense-estimate-select': { value: '' },
    '.expense-desc-input': { value: 'Bottled water' },
    '.expense-amount-input': { value: '5.98' }
  };
  const row = { dataset: { ocrMaterialName: 'Water' }, querySelector: selector => inputs[selector] };
  context.renderExpenseLineItemOptions = jest.fn();
  context.document = { querySelectorAll: () => [row] };
  vm.runInContext(
    html.slice(html.indexOf('function setExpenseLineItemSelection('), html.indexOf('function renderExpenseLineItemOptions(')) +
    html.slice(html.indexOf('async function populateExpenseLineItemOptions('), html.indexOf('function populateExpenseProjectOptions(')) +
    html.slice(html.indexOf('function collectReceiptModalLineItems('), html.indexOf('function buildGroupedReceiptPayload(')),
    context
  );
  await context.populateExpenseLineItemOptions(row);
  expect(inputs['.expense-lineitem-picker-input'].value).toBe('Material (Project allocation)');
  expect(context.collectReceiptModalLineItems()[0]).toMatchObject({
    allocation: 'material', projectId: 'p1', itemId: '', estimateId: '', name: 'Material', description: 'Bottled water', amount: 5.98
  });
  context.setExpenseLineItemSelection(row, { itemId: 'walls', estimateId: 'e1', name: 'Paint' });
  expect(context.collectReceiptModalLineItems()[0]).toMatchObject({ itemId: 'walls', estimateId: 'e1' });
  expect(context.collectReceiptModalLineItems()[0].allocation).toBeUndefined();
});

test('reopening a Material expense does not inherit another line’s estimate allocation', async () => {
  const html = fs.readFileSync(path.join(__dirname, '../dist/project-financials.html'), 'utf8');
  const expense = { _id: 'receipt', projectId: 'p1', item: { itemId: 'walls', estimateId: 'e1' }, lineItems: [
    { projectId: 'p1', itemId: 'walls', estimateId: 'e1', amount: 10 },
    { projectId: 'p1', allocation: 'material', description: 'Water', amount: 5 },
    { projectId: 'p1', description: 'Ambiguous paint', amount: 20 }
  ] };
  const context = vm.createContext({
    fetch: jest.fn().mockResolvedValue({ ok: true, json: async () => ({ expense }) }),
    showMultiItemModal: jest.fn()
  });
  vm.runInContext(html.slice(html.indexOf('async function editExpense('), html.indexOf('async function saveExpense(')), context);
  await context.editExpense('receipt');
  const rows = context.showMultiItemModal.mock.calls[0][0];
  expect(rows[1]).toMatchObject({ allocation: 'material', itemId: '', estimateId: '', description: 'Water' });
  expect(rows[2]).toMatchObject({ itemId: '', estimateId: '', description: 'Ambiguous paint' });
});

test('choosing a job fills the related line item from the OCR description and keeps a preset selection', async () => {
  const html = fs.readFileSync(path.join(__dirname, '../dist/project-financials.html'), 'utf8');
  const context = setupOcrAssignments([], [{
    _id: 'e1', projectId: 'p1', title: 'Remodel estimate', lineItems: [{ category: 'Painting', items: [
      { _id: 'inside', name: 'Paint interior walls', costCode: '09-I' },
      { _id: 'outside', name: 'Paint exterior walls', costCode: '09-E' }
    ] }]
  }]);
  const inputs = {
    '.expense-project-select': { value: 'p1' },
    '.expense-lineitem-picker-input': { value: '' },
    '.expense-lineitem-select': { value: '' },
    '.expense-estimate-select': { value: '' },
    '.expense-desc-input': { value: 'BEHR White Base Eggshell Interior Paint' }
  };
  const row = { dataset: { ocrMaterialName: 'BEHR PRO Paint' }, querySelector: selector => inputs[selector] };
  context.renderExpenseLineItemOptions = jest.fn();
  vm.runInContext(html.slice(html.indexOf('function setExpenseLineItemSelection('), html.indexOf('function renderExpenseLineItemOptions(')), context);
  vm.runInContext(html.slice(html.indexOf('async function populateExpenseLineItemOptions('), html.indexOf('function populateExpenseProjectOptions(')), context);
  await context.populateExpenseLineItemOptions(row);
  expect(inputs['.expense-lineitem-select'].value).toBe('inside');
  expect(inputs['.expense-estimate-select'].value).toBe('e1');
  expect(inputs['.expense-lineitem-picker-input'].value).toContain('Paint interior walls');
  expect(row.dataset.costCode).toBe('09-I');
  inputs['.expense-lineitem-select'].value = 'outside';
  await context.populateExpenseLineItemOptions(row, 'outside');
  expect(inputs['.expense-lineitem-select'].value).toBe('outside');
  expect(context.renderExpenseLineItemOptions).toHaveBeenLastCalledWith(row, 'outside', expect.any(String));
});

test('nested saved estimates resolve actual item IDs, completed scopes, title context, and cost codes', async () => {
  const projectId = '680ee4eaf3b3192a3eb639a2';
  const estimateId = '682fb7ab5104532320c78247';
  const itemId = '682fb7ab5104532320c7824b';
  const record = {
    _id: estimateId, projectId: { _id: projectId }, title: 'EXTERIOR OVERALL',
    lineItems: [{ type: 'category', category: 'Exterior Overall', items: [{
      _id: itemId, type: 'item', name: 'Full exterior paint',
      description: 'Prep and painful exterior including stone facade. Remove any wires, cameras and lattices on rear side.',
      costCode: '06-045 Painting Exterior', status: 'completed'
    }] }]
  };
  const context = setupOcrAssignments([], [record]);
  const result = await context.assignOcrExpenseItems('', [
    { description: 'Exterior acrylic paint', amount: 25 },
    { description: 'Interior eggshell paint', amount: 30 }
  ], { projectId });
  expect(result.lineItems[0]).toMatchObject({ projectId, estimateId, itemId, costCode: '06-045 Painting Exterior' });
  expect(result.lineItems[1]).toMatchObject({ projectId, estimateId: '', itemId: '' });
  const candidates = context.getExpenseEstimateItems([record, { ...record, projectId: 'other-job' }], projectId);
  expect(candidates).toHaveLength(1);
  expect(candidates[0]).toMatchObject({ estimateName: 'EXTERIOR OVERALL', itemId, estimateId });
  expect(context.matchOcrEstimateItem({ description: 'Exterior acrylic paint' }, [{
    ...candidates[0], name: 'Finish coat', description: 'Prepare surfaces'
  }])).toMatchObject({ itemId });
  expect(context.matchOcrEstimateItem({ description: 'Interior acrylic paint' }, [{
    ...candidates[0], name: 'Painting', description: '', category: '', costCode: ''
  }])).toBeNull();
});

test('two related estimate items remain unassigned and both are offered with their descriptions', async () => {
  const html = fs.readFileSync(path.join(__dirname, '../dist/project-financials.html'), 'utf8');
  const context = setupOcrAssignments([], [{
    _id: 'main-estimate', projectId: 'selected-project', title: 'Main estimate',
    lineItems: [{ category: 'Interior Overall', items: [
      { _id: 'walls', name: 'Interior Paint (50%)', costCode: '09-150 Interior Paint Labor', description: 'Prep and paint full interior to paint walls, ceilings.' },
      { _id: 'trim', name: 'Interior Paint (50%)', costCode: '09-150 Interior Paint Labor', description: 'Prep and paint full interior to paint doors and trims.' }
    ] }]
  }]);
  const inputs = {
    '.expense-project-select': { value: 'selected-project' },
    '.expense-lineitem-picker-input': { value: '' },
    '.expense-lineitem-select': { value: '' },
    '.expense-estimate-select': { value: '' },
    '.expense-desc-input': { value: 'BEHR PRO White Base Eggshell Interior Paint' }
  };
  const row = { dataset: { ocrMaterialName: 'BEHR PRO Paint' }, querySelector: selector => inputs[selector] };
  context.renderExpenseLineItemOptions = jest.fn();
  context.showExpenseLineItemSuggestionBox = jest.fn();
  context.syncExpenseLineItemClearButton = jest.fn();
  vm.runInContext(html.slice(html.indexOf('async function populateExpenseLineItemOptions('), html.indexOf('function populateExpenseProjectOptions(')), context);
  await context.populateExpenseLineItemOptions(row);
  expect(inputs['.expense-lineitem-select'].value).toBe('');
  expect(inputs['.expense-estimate-select'].value).toBe('');
  expect(inputs['.expense-lineitem-picker-input'].placeholder).toBe('2 related matches - choose one');
  expect(row.__expenseSuggestedMatches.map(item => item.itemId)).toEqual(['walls', 'trim']);
  expect(row.__expenseSuggestedMatches[0].description).toContain('walls, ceilings');
  expect(row.__expenseSuggestedMatches[1].description).toContain('doors and trims');
  expect(context.renderExpenseLineItemOptions).toHaveBeenLastCalledWith(row);
  expect(context.showExpenseLineItemSuggestionBox).not.toHaveBeenCalled();
});

test('opening a row picker closes other row suggestions without changing their selections', () => {
  const html = fs.readFileSync(path.join(__dirname, '../dist/project-financials.html'), 'utf8');
  const previous = { dataset: { open: 'true' }, style: { display: 'block' } };
  const current = { dataset: { open: 'true' }, style: { display: 'block' } };
  const context = vm.createContext({
    document: { querySelectorAll: () => [previous, current] }
  });
  vm.runInContext(html.slice(html.indexOf('function closeOtherExpenseSuggestionBoxes('), html.indexOf('function ensureExpenseOverlayHandlers(')), context);
  context.closeOtherExpenseSuggestionBoxes(current);
  expect(previous).toEqual({ dataset: { open: 'false' }, style: { display: 'none' } });
  expect(current).toEqual({ dataset: { open: 'true' }, style: { display: 'block' } });
  context.closeOtherExpenseSuggestionBoxes(null);
  expect(current.dataset.open).toBe('false');
});

test('the line item search uses related matches by default and can toggle the filter to search all items', () => {
  const html = fs.readFileSync(path.join(__dirname, '../dist/project-financials.html'), 'utf8');
  function element() {
    return {
      children: [], events: {},
      set innerHTML(value) { this.children = []; this.html = value; },
      get innerHTML() { return this.html; },
      appendChild(child) { this.children.push(child); },
      setAttribute() {},
      addEventListener(name, callback) { this.events[name] = callback; }
    };
  }
  const box = element();
  const related = [
    { estimateId: 'main', estimateName: 'Main estimate', itemId: 'walls', name: 'Interior Paint', description: '<p>Walls and <strong>ceilings</strong></p>' },
    { estimateId: 'main', estimateName: 'Main estimate', itemId: 'trim', name: 'Interior Paint', description: 'Doors and trim' }
  ];
  const row = {
    dataset: {},
    __expenseSuggestedMatches: related,
    __expenseLineItemOptions: [
      ...related,
      { estimateId: 'main', estimateName: 'Main estimate', itemId: 'pipe', name: 'Unrelated plumbing' },
      { estimateId: 'other', estimateName: 'Other estimate', itemId: 'roof', name: 'Unrelated roofing' }
    ],
    querySelector: () => box
  };
  const context = vm.createContext({
    document: { createElement: element },
    expenseEstimateAccordionId: 0,
    escapeInlineHtml: value => String(value),
    DescriptionEditor: {
      render: jest.fn(value => value),
      plain: value => String(value || '').replace(/<[^>]*>/g, '')
    },
    syncExpenseLineItemClearButton: jest.fn()
  });
  vm.runInContext(html.slice(html.indexOf('function renderExpenseLineItemOptions('), html.indexOf('async function populateExpenseLineItemOptions(')), context);
  context.renderExpenseLineItemOptions(row);
  let results = box.children[1];
  expect(results.children).toHaveLength(1);
  expect(results.children[0].children[0].textContent).toBe('Main estimate (2) - 2 related');
  expect(results.children[0].children).toHaveLength(3);
  context.renderExpenseLineItemOptions(row, '', 'walls and ceilings');
  results = box.children[1];
  expect(results.children[0].children).toHaveLength(2);
  expect(results.children[0].children[1].innerHTML).toContain('<p>Walls and <strong>ceilings</strong></p>');
  expect(context.DescriptionEditor.render).toHaveBeenCalledWith(related[0].description);
  context.renderExpenseLineItemOptions(row, '', 'Unrelated');
  results = box.children[1];
  expect(results.children).toHaveLength(0);
  expect(results.textContent).toBe('No matching line items');
  const filter = box.children[0].children[0];
  filter.onclick();
  expect(results.children).toHaveLength(2);
  expect(row.__expenseShowAllItems).toBe(true);
  expect(filter.textContent).toBe('Show related matches');
  filter.onclick();
  expect(results.children).toHaveLength(0);
  expect(row.__expenseShowAllItems).toBe(false);
  expect(box.children[0].children).toHaveLength(1);
});

test('bulk line item picker collapses estimates, searches formatted descriptions, and preserves selection', () => {
  const html = fs.readFileSync(path.join(__dirname, '../dist/project-financials.html'), 'utf8');
  function element(tag) {
    return {
      tag, children: [], events: {},
      set innerHTML(value) { this.children = []; this.html = value; },
      get innerHTML() { return this.html; },
      appendChild(child) { this.children.push(child); },
      addEventListener(name, callback) { this.events[name] = callback; },
      querySelectorAll: function() { return this.children.filter(child => child.tag === 'details'); }
    };
  }
  const box = element('div');
  const hidden = { value: '' };
  const input = { value: '' };
  const elements = {
    'expense-bulk-lineitem-suggest-box': box,
    'expense-bulk-lineitem-id': hidden,
    'expense-bulk-lineitem-input': input
  };
  const context = vm.createContext({
    window: { __expenseBulkLineItemOptions: [
      { estimateId: 'main', estimateName: 'Main', itemId: 'walls', name: 'Interior Paint', costCode: '09-150', description: '<p>Walls and <strong>ceilings</strong></p>' },
      { estimateId: 'main', estimateName: 'Main', itemId: 'trim', name: 'Trim Paint', description: 'Doors and trim' },
      { estimateId: 'other', estimateName: 'Other', itemId: 'pipe', name: 'Plumbing', description: 'Water supply' }
    ] },
    document: { createElement: element, getElementById: id => elements[id] },
    expenseEstimateAccordionId: 0,
    DescriptionEditor: { render: value => value, plain: value => String(value || '').replace(/<[^>]*>/g, '') },
    escapeInlineHtml: value => String(value),
    hideExpenseBulkLineItemSuggestionBox: jest.fn()
  });
  vm.runInContext(
    html.slice(html.indexOf('function filterExpenseEstimateItems('), html.indexOf('async function populateExpenseLineItemOptions(')) +
    html.slice(html.indexOf('function renderExpenseBulkLineItemOptions('), html.indexOf('function showExpenseBulkProjectSuggestionBox(')),
    context
  );
  context.renderExpenseBulkLineItemOptions();
  expect(box.children.map(group => group.children[0].textContent)).toEqual(['Main (2)', 'Other (1)']);
  const [main, other] = box.children;
  expect(main.open).toBeFalsy();
  expect(other.open).toBeFalsy();
  expect(main.name).toBe(other.name);
  main.open = true;
  other.open = true;
  other.events.toggle();
  expect(main.open).toBe(false);
  expect(other.open).toBe(true);
  context.renderExpenseBulkLineItemOptions('walls and ceilings');
  expect(box.children).toHaveLength(1);
  expect(box.children[0].children).toHaveLength(2);
  const option = box.children[0].children[1];
  expect(option.innerHTML).toContain('<p>Walls and <strong>ceilings</strong></p>');
  option.onclick();
  expect(hidden.value).toBe('walls');
  expect(input.value).toBe('Main / Interior Paint (09-150)');
  expect(context.hideExpenseBulkLineItemSuggestionBox).toHaveBeenCalledTimes(1);
  context.renderExpenseBulkLineItemOptions(input.value);
  expect(box.children).toHaveLength(2);
  hidden.value = '';
  context.renderExpenseBulkLineItemOptions('no matching scope');
  expect(box.children).toHaveLength(0);
  expect(box.textContent).toBe('No matching line items');
});

test('clearing a line item removes its selection and search but preserves the receipt description and related filter', () => {
  const html = fs.readFileSync(path.join(__dirname, '../dist/project-financials.html'), 'utf8');
  const inputs = {
    '.expense-lineitem-picker-input': { value: 'Interior paint' },
    '.expense-lineitem-select': { value: 'walls' },
    '.expense-estimate-select': { value: 'main' },
    '.expense-lineitem-clear': { hidden: false },
    '.expense-desc-input': { value: 'BEHR Interior Paint (10 x $16.60)' }
  };
  const related = [{ itemId: 'walls' }, { itemId: 'trim' }];
  const row = {
    dataset: { itemId: 'walls', itemName: 'Interior paint', costCode: '09-150' },
    __expenseSuggestedMatches: related,
    querySelector: selector => inputs[selector]
  };
  const context = vm.createContext({});
  vm.runInContext(html.slice(html.indexOf('function setExpenseLineItemSelection('), html.indexOf('function renderExpenseLineItemOptions(')), context);
  context.setExpenseLineItemSelection(row, null);
  expect(inputs['.expense-lineitem-picker-input'].value).toBe('');
  expect(inputs['.expense-lineitem-select'].value).toBe('');
  expect(inputs['.expense-estimate-select'].value).toBe('');
  expect(inputs['.expense-lineitem-clear'].hidden).toBe(true);
  expect(inputs['.expense-desc-input'].value).toBe('BEHR Interior Paint (10 x $16.60)');
  expect(row.__expenseSuggestedMatches).toBe(related);
  expect(row.dataset).toEqual({ itemId: '', itemName: '', costCode: '' });
});

function setupMissingInfoBadge(fetch, visibleMissingTab = false) {
  const html = fs.readFileSync(path.join(__dirname, '../dist/project-financials.html'), 'utf8');
  const badge = { textContent: 'Missing Info (2)' };
  const search = { value: 'vendor:Acme' };
  const cache = { '/api/expenses/missing-info': {}, '/api/expenses': {}, '/api/invoices': {} };
  const noReload = jest.fn();
  const refreshRows = jest.fn();
  const context = vm.createContext({
    fetch,
    AbortSignal,
    console: { warn: jest.fn(), error: jest.fn() },
    document: {
      activeElement: search,
      getElementById: id => id === 'expense-edit-id' ? { value: 'receipt-1' } : null,
      querySelector: selector => selector === '#section-expenses .expenses-tab[data-tab="missing"]' ? badge
        : selector === '#section-expenses.active #expenses-missing-tbody' && visibleMissingTab ? {} : null
    },
    window: { _pfCache: { store: cache }, __expensesTabCounts: { missing: 2, review: 1 } },
    buildGroupedReceiptPayload: () => ({ payload: { vendor: 'Acme', date: '2026-11-25' }, lineItems: [{}] }),
    closeExpenseModal: jest.fn(),
    showLoader: jest.fn(),
    showToast: jest.fn(),
    loadFinancials: noReload,
    showExpensesTab: noReload,
    fetchAndRenderExpenses: refreshRows
  });
  const badgeCode = html.slice(html.indexOf('let missingInfoCountRequest'), html.indexOf('function setupExpensesSection()'));
  const saveCode = html.slice(html.indexOf('async function saveMultiExpenses('), html.indexOf('function updateGrandTotal()'));
  vm.runInContext(badgeCode + saveCode, context);
  return { context, badge, search, cache, noReload, refreshRows };
}

test('saving a grouped receipt refreshes the Missing Info label without resetting the section', async () => {
  const fetch = jest.fn().mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({
    ok: true, json: async () => ({ expenses: [{ _id: 'remaining' }] })
  });
  const { context, badge, search, cache, noReload } = setupMissingInfoBadge(fetch);
  await context.saveMultiExpenses();
  await new Promise(resolve => setImmediate(resolve));
  expect(fetch.mock.calls.map(([url]) => url)).toEqual(['/api/expenses/receipt-1', '/api/expenses/missing-info']);
  expect(badge.textContent).toBe('Missing Info (1)');
  expect(context.window.__expensesTabCounts).toEqual({ missing: 1, review: 1 });
  expect(context.document.activeElement).toBe(search);
  expect(search.value).toBe('vendor:Acme');
  expect(noReload).not.toHaveBeenCalled();
  expect(cache['/api/expenses']).toBeUndefined();
  expect(cache['/api/invoices']).toEqual({});
});

test.each(['saveMultiExpenses', 'updateReceiptGroup'])('%s preserves explicit draft and approval actions', async functionName => {
  const html = fs.readFileSync(path.join(__dirname, '../dist/project-financials.html'), 'utf8');
  const inputs = {
    'expense-edit-id': { value: 'receipt-1' },
    'expense-modal-mode': { value: 'review' }
  };
  const lineItems = [{ projectId: 'p1', allocation: 'material', amount: 12 }];
  const context = vm.createContext({
    document: { getElementById: id => inputs[id] },
    buildGroupedReceiptPayload: jest.fn(({ status }) => ({
      lineItems, payload: { vendor: '', date: '', lineItems, amount: 12, status }
    })),
    fetch: jest.fn().mockResolvedValue({ ok: true }),
    closeExpenseModal: jest.fn(),
    refreshMissingInfoAfterSave: jest.fn(),
    showLoader: jest.fn(),
    showToast: jest.fn(),
    console: { error: jest.fn() }
  });
  vm.runInContext(
    html.slice(html.indexOf('async function saveMultiExpenses('), html.indexOf('function updateGrandTotal(')) +
    html.slice(html.indexOf('async function updateReceiptGroup('), html.indexOf('function resetExpenseForm(')),
    context
  );
  await context[functionName]('missing info');
  expect(context.fetch).toHaveBeenCalledWith('/api/expenses/receipt-1', expect.objectContaining({
    method: 'PUT',
    body: JSON.stringify({ vendor: '', date: '', lineItems, amount: 12, status: 'missing info' })
  }));
  expect(context.showToast).toHaveBeenLastCalledWith('Draft saved in Missing Info.');
  await context[functionName]('pending_review');
  expect(context.fetch).toHaveBeenCalledTimes(1);
  expect(context.showToast).toHaveBeenLastCalledWith('Please enter vendor name and date');
  context.buildGroupedReceiptPayload.mockImplementation(({ status }) => ({
    lineItems, payload: { vendor: 'Acme', date: '2026-11-28', lineItems, amount: 12, status }
  }));
  await context[functionName]('pending_review');
  expect(JSON.parse(context.fetch.mock.calls[1][1].body)).toMatchObject({
    status: 'pending_review', lineItems, amount: 12
  });
  expect(context.showToast).toHaveBeenLastCalledWith('Expense saved in Approved Expenses.');
  context.fetch.mockResolvedValueOnce({ ok: false });
  await context[functionName]('missing info');
  expect(context.closeExpenseModal).toHaveBeenCalledTimes(2);
  expect(context.console.error).toHaveBeenCalled();
});

test('a fresh Missing Info response passes new receipts to the visible table without switching tabs', async () => {
  const expenses = [{ _id: 'new-receipt', source: 'imap', receiptPath: '/uploads/receipt.pdf' }];
  const fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ expenses }) });
  const { context, badge, cache, noReload, refreshRows } = setupMissingInfoBadge(fetch, true);
  await context.refreshMissingInfoCount();
  expect(badge.textContent).toBe('Missing Info (1)');
  expect(refreshRows).toHaveBeenCalledWith('missing', 'expenses-missing-tbody', { scroll: false, snapshot: expenses });
  expect(cache['/api/expenses/missing-info'].data.expenses).toEqual(expenses);
  expect(noReload).not.toHaveBeenCalled();
});

test('a late Missing Info response cannot overwrite a more recent count', async () => {
  let resolveInitial;
  const fetch = jest.fn().mockImplementationOnce(() => new Promise(resolve => { resolveInitial = resolve; }))
    .mockResolvedValueOnce({ ok: true, json: async () => ({ expenses: [] }) });
  const { context, badge } = setupMissingInfoBadge(fetch);
  const initial = context.refreshMissingInfoCount();
  await context.refreshMissingInfoAfterSave();
  resolveInitial({ ok: true, json: async () => ({ expenses: [{ _id: 'already-saved' }] }) });
  await initial;
  expect(badge.textContent).toBe('Missing Info (0)');
});

test.each([
  [{ _id: 'receipt-1' }, ''],
  [null, 'File saved - OCR needs manual review']
])('shows the saved file while OCR is running and reports the save result', async (savedReceipt, finalStatus) => {
  const html = fs.readFileSync(path.join(__dirname, '../dist/project-financials.html'), 'utf8');
  const status = { textContent: 'File saved', parentElement: { hidden: false } };
  const receipt = { _id: 'receipt-1', source: 'imap', status: 'missing info', receiptPath: '/uploads/receipt.pdf' };
  let finishScan;
  const openOcrReviewForExpense = jest.fn(() => new Promise(resolve => { finishScan = resolve; }));
  const fetchAndRenderExpenses = jest.fn();
  const context = vm.createContext({
    window: { _pfCache: { store: { '/api/expenses/missing-info': {}, '/api/vendors': {} } } },
    document: {
      getElementById: id => id === 'expense-receipt-ocr-receipt-1' ? status : null,
      querySelector: () => ({ dataset: { tab: 'missing' } })
    },
    openOcrReviewForExpense,
    fetchAndRenderExpenses,
    setTimeout: callback => callback()
  });
  vm.runInContext(html.slice(html.indexOf('const expenseReceiptOcrStatuses'), html.indexOf('async function fetchAndRenderExpenses(')), context);
  const scan = context.autoProcessMissingExpenses([receipt], 'missing', 'expenses-missing-tbody');
  expect(status.textContent).toBe('File saved - Scanning with OCR...');
  expect(status.parentElement.hidden).toBe(false);
  expect(fetchAndRenderExpenses).not.toHaveBeenCalled();
  await context.autoProcessMissingExpenses([receipt], 'missing', 'expenses-missing-tbody');
  expect(openOcrReviewForExpense).toHaveBeenCalledTimes(1);
  finishScan(savedReceipt);
  await scan;
  expect(status.textContent).toBe(finalStatus);
  expect(status.parentElement.hidden).toBe(Boolean(savedReceipt));
  expect(context.getExpenseReceiptOcrStatus({ ...receipt, _id: 'scanned-before-reload', amount: 25 })).toBe('');
  if (savedReceipt) {
    expect(fetchAndRenderExpenses).toHaveBeenCalledWith('missing', 'expenses-missing-tbody', { scroll: false });
    expect(Object.keys(context.window._pfCache.store)).toEqual(['/api/vendors']);
  } else {
    expect(fetchAndRenderExpenses).not.toHaveBeenCalled();
  }
});

function setupTable(invoices, tab = 'waiting') {
  const html = fs.readFileSync(path.join(__dirname, '../dist/project-financials.html'), 'utf8');
  const boxes = invoices.map(invoice => ({ getAttribute: () => invoice._id }));
  const tbody = {
    innerHTML: '',
    querySelectorAll: () => boxes,
    addEventListener: jest.fn()
  };
  const dropdown = { value: 'approve', style: {} };
  const elements = {
    [`bills-${tab}-tbody`]: tbody,
    [`bulk-actions-dropdown-${tab}`]: dropdown
  };
  const context = vm.createContext({
    window: { __vendorsCache: [{ _id: 'v1', name: 'Vendor' }], __projectsCache: [{ _id: 'p1', name: 'Project' }] },
    document: {
      getElementById: id => elements[id],
      querySelector: () => null
    },
    cachedFetchJson: jest.fn().mockResolvedValue(invoices),
    getBillsSearch: () => ({ tokens: {} }),
    syncInvoiceReadyStatus: jest.fn(),
    renderBillsTabCounts: jest.fn(),
    getInvoiceProjectDisplay: () => 'Project',
    buildBillLineItemsCellHtml: () => 'Line items',
    paginateFlowRows: rows => ({ pageRows: rows }),
    renderFlowPaginationControls: jest.fn(),
    confirm: () => true,
    fetch: jest.fn().mockResolvedValue({ ok: true, status: 200 }),
    showToast: jest.fn(() => ({ close: jest.fn() })),
    refreshFinancialSections: jest.fn(),
    console
  });
  vm.runInContext(
    html.slice(html.indexOf('function getInvoiceLineAssignments('), html.indexOf('function syncInvoiceReadyStatus(')) +
    html.slice(html.indexOf('async function fetchAndRenderInvoices('), html.indexOf('// ===== Bills Smart Filter Logic')),
    context
  );
  return { context, tbody, dropdown };
}

test('marking approved bills Paid persists their status and moves them out of Approved and Inbox', async () => {
  const invoices = [{ _id: 'approved', invoiceNumber: 'BILL-PAID', status: 'Approved', lineItems: [linked()] }];
  const { context, tbody, dropdown } = setupTable(invoices, 'approved');
  context.fetch.mockImplementation(async (url, options) => {
    invoices[0].status = JSON.parse(options.body).status;
    return { ok: true, status: 200 };
  });
  await context.fetchAndRenderInvoices('Approved', 'bills-approved-tbody');
  dropdown.value = 'pay';
  await dropdown.onchange();
  expect(context.fetch).toHaveBeenCalledWith('/api/invoices/approved', expect.objectContaining({
    method: 'PATCH', body: JSON.stringify({ status: 'Paid' })
  }));
  expect(context.showToast).toHaveBeenLastCalledWith('Marked as Paid: 1, Failed: 0.', 4000, { type: 'success' });
  await context.fetchAndRenderInvoices('Approved', 'bills-approved-tbody');
  expect(tbody.innerHTML).toContain('No invoices found.');
  await context.fetchAndRenderInvoices('__inbox__', 'bills-approved-tbody');
  expect(tbody.innerHTML).not.toContain('BILL-PAID');
  await context.fetchAndRenderInvoices('Paid', 'bills-approved-tbody');
  expect(tbody.innerHTML).toContain('BILL-PAID');
  expect(context.renderBillsTabCounts).toHaveBeenLastCalledWith({
    inbox: 0, waiting: 0, approved: 0, paid: 1, all: 1
  });
  expect(context.syncInvoiceReadyStatus).not.toHaveBeenCalled();
});

test('bulk payment skips stale or ineligible bills and continues after errors', async () => {
  const invoices = ['stale', 'failed', 'ready'].map(id => ({
    _id: id, invoiceNumber: id, status: 'Approved', lineItems: [linked()]
  }));
  invoices.push({ _id: 'pending', status: 'Pending', lineItems: [linked()] });
  const { context, dropdown } = setupTable(invoices, 'approved');
  context.fetch
    .mockResolvedValueOnce({ ok: false, status: 400, json: async () => ({ code: 'INVOICE_NOT_APPROVED' }) })
    .mockRejectedValueOnce(new Error('Network failed'));
  await context.fetchAndRenderInvoices('Approved', 'bills-approved-tbody');
  dropdown.value = 'pay';
  await dropdown.onchange();
  expect(context.fetch).toHaveBeenCalledTimes(3);
  expect(context.showToast).toHaveBeenLastCalledWith(
    expect.stringContaining('Marked as Paid: 1, Failed: 1. Skipped 2 (stale, pending)'),
    10000, { type: 'warning' }
  );
});

test('Paid tab refresh preserves Paid filtering and does not offer re-approval', () => {
  const html = fs.readFileSync(path.join(__dirname, '../dist/project-financials.html'), 'utf8');
  const content = {};
  const context = vm.createContext({
    document: {
      getElementById: () => content,
      querySelector: () => ({ getAttribute: () => 'paid' }),
      querySelectorAll: () => []
    },
    fetchAndRenderInvoices: jest.fn()
  });
  vm.runInContext(
    html.slice(html.indexOf('function buildBillsTableHtml('), html.indexOf('// Show Add Bill Modal')) +
    html.slice(html.indexOf('function rerenderBillsCurrentTab('), html.indexOf('const expenseItemElem')),
    context
  );
  context.showBillsTab('paid');
  expect(content.innerHTML).toContain('id="bills-paid-tbody"');
  expect(content.innerHTML).not.toContain('value="approve"');
  expect(content.innerHTML).not.toContain('value="pay"');
  expect(context.fetchAndRenderInvoices).toHaveBeenLastCalledWith('Paid', 'bills-paid-tbody');
  context.rerenderBillsCurrentTab();
  expect(context.fetchAndRenderInvoices).toHaveBeenLastCalledWith('Paid', 'bills-paid-tbody');
  context.showBillsTab('approved');
  expect(content.innerHTML).toContain('value="pay">Mark as Paid');
  expect(content.innerHTML).not.toContain('value="approve"');
});

function setupDetail(status) {
  const html = fs.readFileSync(path.join(__dirname, '../dist/project-financials.html'), 'utf8');
  const saveBtn = {};
  const approveBtn = {};
  const elements = {
    'save-invoice-btn': saveBtn,
    'approve-invoice-btn': approveBtn,
    'review-invoice-vendor': { value: 'v1' },
    'review-invoice-total': { value: '$25.00' },
    'review-invoice-date': { value: '2026-11-12' }
  };
  const context = vm.createContext({
    createMode: false,
    invoice: { _id: 'bill', status },
    invoiceId: 'bill',
    invoiceAttachmentPath: '',
    window: {},
    document: { getElementById: id => elements[id], querySelector: () => null },
    buildUpdatedInvoiceLineItems: () => [linked()],
    invoiceLineItemsReady: () => true,
    getPrimaryProjectId: () => 'p1',
    confirm: jest.fn(() => true),
    fetch: jest.fn().mockResolvedValue({ ok: true }),
    showToast: jest.fn(),
    closeInvoiceModal: jest.fn(),
    refreshFinancialSections: jest.fn(),
    console
  });
  const end = html.indexOf('    console.error(" Error displaying invoice:');
  vm.runInContext(
    html.slice(html.indexOf("    const saveBtn = document.getElementById('save-invoice-btn');"), html.lastIndexOf('  } catch (err) {', end)),
    context
  );
  return { context, approveBtn };
}

test('approved bill detail offers Mark as Paid and persists the next status', async () => {
  const { context, approveBtn } = setupDetail('Approved');
  expect(approveBtn.textContent).toBe('Mark as Paid');
  await approveBtn.onclick();
  expect(JSON.parse(context.fetch.mock.calls[0][1].body).status).toBe('Paid');
  expect(context.closeInvoiceModal).toHaveBeenCalled();
  expect(context.refreshFinancialSections).toHaveBeenCalled();
});

test('canceling Mark as Paid does not update the bill and paid details cannot re-approve', async () => {
  const { context, approveBtn } = setupDetail('Approved');
  context.confirm.mockReturnValue(false);
  await approveBtn.onclick();
  expect(context.fetch).not.toHaveBeenCalled();
  const paidDetail = setupDetail('Paid');
  expect(paidDetail.approveBtn.disabled).toBe(true);
  expect(paidDetail.approveBtn.textContent).toBe('Paid');
});

test('waiting bills remain visible and bulk approval skips incomplete bills while continuing', async () => {
  const invoices = [
    { _id: 'partial', invoiceNumber: 'PARTIAL', status: 'Pending', lineItems: [linked(), { projectId: 'p1' }] },
    { _id: 'empty', invoiceNumber: 'EMPTY', status: 'Pending', lineItems: [] },
    { _id: 'ready', invoiceNumber: 'READY', status: 'Pending', lineItems: [linked()] }
  ];
  const { context, tbody, dropdown } = setupTable(invoices);
  await context.fetchAndRenderInvoices('Pending', 'bills-waiting-tbody');
  expect(tbody.innerHTML).toContain('PARTIAL');
  expect(tbody.innerHTML).toContain('EMPTY');
  expect(context.syncInvoiceReadyStatus).not.toHaveBeenCalled();
  dropdown.value = 'approve';
  await dropdown.onchange();
  expect(context.fetch).toHaveBeenCalledTimes(1);
  expect(context.fetch.mock.calls[0][0]).toBe('/api/invoices/ready');
  expect(context.showToast).toHaveBeenLastCalledWith(
    expect.stringContaining('Approve: 1, Failed: 0. Skipped 2 (PARTIAL, EMPTY)'),
    10000, { type: 'warning' }
  );
  expect(dropdown.disabled).toBe(false);
});

test('bulk approval continues after the server detects newly unlinked items or a request fails', async () => {
  const invoices = ['stale', 'failed', 'ready'].map(id => ({
    _id: id, invoiceNumber: id, status: 'Pending', lineItems: [linked()]
  }));
  const { context, dropdown } = setupTable(invoices);
  context.fetch
    .mockResolvedValueOnce({ ok: false, status: 400, json: async () => ({ code: 'INVOICE_LINE_ITEMS_UNLINKED' }) })
    .mockRejectedValueOnce(new Error('Network failed'));
  await context.fetchAndRenderInvoices('Pending', 'bills-waiting-tbody');
  dropdown.value = 'approve';
  await dropdown.onchange();
  expect(context.fetch).toHaveBeenCalledTimes(3);
  expect(context.showToast).toHaveBeenLastCalledWith(
    expect.stringContaining('Approve: 1, Failed: 1. Skipped 1 (stale)'),
    10000, { type: 'warning' }
  );
});

test('rejecting an incomplete bill is not blocked by the approval guard', async () => {
  const { context, dropdown } = setupTable([
    { _id: 'partial', status: 'Pending', lineItems: [] }
  ]);
  await context.fetchAndRenderInvoices('Pending', 'bills-waiting-tbody');
  dropdown.value = 'reject';
  await dropdown.onchange();
  expect(context.fetch).toHaveBeenCalledWith('/api/invoices/partial', expect.objectContaining({
    body: JSON.stringify({ status: 'Rejected' })
  }));
  expect(context.showToast).toHaveBeenLastCalledWith('Reject: 1, Failed: 0.', 4000, { type: 'success' });
});

function setupProjectDisplay() {
  const html = fs.readFileSync(path.join(__dirname, '../dist/project-financials.html'), 'utf8');
  const context = vm.createContext({});
  vm.runInContext(
    html.slice(html.indexOf('function formatCompactProjectDisplay('), html.indexOf('function deriveInvoiceReviewUnitCost(')),
    context
  );
  return context;
}

function setupHoverCards(overrides = {}) {
  const html = fs.readFileSync(path.join(__dirname, '../dist/project-financials.html'), 'utf8');
  const context = vm.createContext({ setTimeout, clearTimeout, ...overrides });
  vm.runInContext(
    html.slice(html.indexOf('function getInvoiceLineAssignments('), html.indexOf('function syncInvoiceReadyStatus(')),
    context
  );
  return context;
}

test('expense hover cards include incomplete and zero-amount rows even in missing-info status', () => {
  const context = setupHoverCards();
  const items = context.getExpenseDisplayLineItems({
    status: 'missing info',
    lineItems: [
      { ...linked(), name: 'Paint', amount: 25 },
      { projectId: 'p2', name: 'Materials <pending>', amount: 0 }
    ]
  });
  expect(Array.from(items, item => item.projectId)).toEqual(['p1', 'p2']);
  const markup = context.buildBillLineItemsCellHtml({ lineItems: items });
  expect(markup).toContain('bill-li-badge warn');
  expect(markup).toContain('1 of 2 line item(s) missing');
  expect(markup).toContain('Paint');
  expect(markup).toContain('Materials &amp;lt;pending&amp;gt;');
  expect(markup).toContain('not linked');
});

test('expense hover cards support legacy linked items, project fallback, and empty expenses', () => {
  const context = setupHoverCards();
  const items = context.getExpenseDisplayLineItems({
    projectId: { _id: 'p1' }, amount: 30,
    item: { estimateId: 'e1', itemId: 'i1', name: 'Legacy item' }
  });
  expect(items[0]).toMatchObject({ projectId: 'p1', estimateId: 'e1', itemId: 'i1', name: 'Legacy item', total: 30 });
  expect(context.buildBillLineItemsCellHtml({ lineItems: items })).not.toContain('bill-li-badge warn');
  const empty = context.getExpenseDisplayLineItems({});
  expect(empty).toHaveLength(0);
  expect(context.buildBillLineItemsCellHtml({ lineItems: empty }, 'No line items on this expense.'))
    .toContain('No line items on this expense.');
});

test('Material is a valid expense allocation in costs and display but never bypasses bill approval requirements', () => {
  const html = fs.readFileSync(path.join(__dirname, '../dist/project-financials.html'), 'utf8');
  const context = setupHoverCards();
  vm.runInContext(html.slice(html.indexOf('function getExpenseLineAssignments('), html.indexOf('function collectReceiptModalLineItems(')), context);
  const expense = { projectId: 'p1', status: 'pending_review', lineItems: [
    { projectId: 'p1', allocation: 'material', name: 'Material', description: 'Water', amount: 5 }
  ] };
  expect(context.getExpenseLineAssignments(expense)).toHaveLength(1);
  expect(context.getExpenseLineAssignments({ ...expense, status: 'missing info' })).toHaveLength(0);
  const rows = context.getExpenseDisplayLineItems(expense);
  expect(rows[0]).toMatchObject({ allocation: 'material', name: 'Material: Water' });
  expect(context.buildBillLineItemsCellHtml({ lineItems: rows }, '', true)).not.toContain('bill-li-badge warn');
  expect(context.buildBillLineItemsCellHtml({ lineItems: rows })).toContain('bill-li-badge warn');
  expect(context.isInvoiceReadyForApproval({ lineItems: rows })).toBe(false);
});

test('job cost breakdown keeps Material expenses scoped to their assigned project', () => {
  const html = fs.readFileSync(path.join(__dirname, '../dist/project-financials.html'), 'utf8');
  const context = vm.createContext({ projectId: 'p1' });
  vm.runInContext(
    html.slice(html.indexOf('function getExpenseLineAssignments('), html.indexOf('function collectReceiptModalLineItems(')) +
    html.slice(html.indexOf('function getExpenseLineAssignmentsForItem('), html.indexOf('// Helper to get actual cost details')),
    context
  );
  const expenses = [{ status: 'pending_review', lineItems: [
    { projectId: 'p1', allocation: 'material', amount: 5 },
    { projectId: 'p2', allocation: 'material', amount: 30 },
    { projectId: 'p1', itemId: 'paint', amount: 10 }
  ] }];
  const rows = context.getExpenseLineAssignmentsForItem(expenses, 'material');
  expect(rows).toHaveLength(1);
  expect(rows[0].amount).toBe(5);
  expect(context.getExpenseLineAssignmentsForItem(expenses, 'paint')).toHaveLength(1);
});

test('moving into a hover card cancels dismissal; leaving both dismisses it', () => {
  jest.useFakeTimers();
  try {
    const tip = { remove: jest.fn() };
    const context = setupHoverCards({
      document: { getElementById: () => tip },
      window: { removeEventListener: jest.fn() }
    });
    context.scheduleBillLineItemsTooltipHide();
    jest.advanceTimersByTime(100);
    context.cancelBillLineItemsTooltipHide();
    jest.advanceTimersByTime(500);
    expect(tip.remove).not.toHaveBeenCalled();
    context.scheduleBillLineItemsTooltipHide();
    jest.advanceTimersByTime(200);
    expect(tip.remove).toHaveBeenCalledTimes(1);
    expect(context.window.removeEventListener).toHaveBeenCalled();
  } finally {
    jest.useRealTimers();
  }
});

test('scrolling a hover card list keeps it open while scrolling outside closes it', () => {
  const list = {};
  const tip = { contains: target => target === list, remove: jest.fn() };
  const context = setupHoverCards({
    document: { getElementById: () => tip },
    window: { removeEventListener: jest.fn() }
  });
  context.handleBillLineItemsTooltipScroll({ target: list });
  expect(tip.remove).not.toHaveBeenCalled();
  context.handleBillLineItemsTooltipScroll({ target: {} });
  expect(tip.remove).toHaveBeenCalledTimes(1);
});

test('multiple projects use the line item hover card and list every unique project safely', () => {
  const context = setupProjectDisplay();
  const markup = context.formatCompactProjectDisplay([' Maple House ', 'Oak & Pine', '<Other>', 'Maple House']);
  expect(markup).toContain('class="bill-li-badge"');
  expect(markup).toContain('Maple House +2</span>');
  expect(markup).toContain('onmouseenter="showBillLineItemsTooltip(this)"');
  expect(markup).toContain('onfocus="showBillLineItemsTooltip(this)"');
  expect(markup).not.toContain('title=');
  const tooltip = markup.match(/data-bill-li-tip="([^"]*)"/)[1]
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
  expect(tooltip).toContain('class="bill-li-tip-head">3 linked projects');
  expect(tooltip.match(/<li>/g)).toHaveLength(3);
  expect(tooltip).toContain('Oak &amp; Pine');
  expect(tooltip).toContain('&lt;Other&gt;');
});

test('single and empty project displays retain their existing behavior', () => {
  const context = setupProjectDisplay();
  expect(context.formatCompactProjectDisplay([])).toBe('');
  expect(context.formatCompactProjectDisplay([' ', null])).toBe('');
  expect(context.formatCompactProjectDisplay(['Oak & Pine', 'Oak & Pine'])).toBe('Oak &amp; Pine');
});

function setupApi(invoice) {
  let handler;
  const context = {
    app: { patch: (url, fn) => { handler = fn; } },
    Invoice: {
      findById: jest.fn(() => ({ lean: async () => invoice })),
      findByIdAndUpdate: jest.fn().mockResolvedValue(invoice),
      find: jest.fn().mockResolvedValue([])
    },
    Estimate: { updateOne: jest.fn() }
  };
  Object.assign(context, require('../server/flows/shared')(context));
  const flow = require('../server/flows/invoices')(context);
  Object.assign(context, flow);
  flow.patch_api_invoices_id();
  const res = {
    code: 200,
    status(code) { this.code = code; return this; },
    json(payload) { this.payload = payload; return this; }
  };
  return { context, handler, res };
}

test.each([
  [],
  [linked(), { projectId: 'p1', estimateId: 'e1' }],
  [{ projectId: 'p1', itemId: 'i1' }],
  [{ estimateId: 'e1', itemId: 'i1' }]
].map(lineItems => ({ lineItems })))('API rejects approval with incomplete assignments: %j', async invoice => {
  const { context, handler, res } = setupApi(invoice);
  await handler({ params: { id: 'bill' }, body: { status: 'Approved' } }, res);
  expect(res.code).toBe(400);
  expect(res.payload.code).toBe('INVOICE_LINE_ITEMS_UNLINKED');
  expect(context.Invoice.findByIdAndUpdate).not.toHaveBeenCalled();
});

test('API allows fully linked approval and uses the invoice project fallback', async () => {
  const { context, handler, res } = setupApi({
    projectId: 'p1', lineItems: [{ estimateId: 'e1', lineItemId: 'i1' }]
  });
  await handler({ params: { id: 'bill' }, body: { status: 'Approved' } }, res);
  expect(res.code).toBe(200);
  expect(context.Invoice.findByIdAndUpdate).toHaveBeenCalledTimes(1);
});

test('API validates submitted edits instead of old links and still permits saving incomplete drafts', async () => {
  const { context, handler, res } = setupApi({ lineItems: [linked()] });
  await handler({ params: { id: 'bill' }, body: { status: 'Approved', lineItems: [{ projectId: 'p1' }] } }, res);
  expect(res.code).toBe(400);
  expect(context.Invoice.findByIdAndUpdate).not.toHaveBeenCalled();
  await handler({ params: { id: 'bill' }, body: { status: 'Draft', lineItems: [{ projectId: 'p1' }] } }, res);
  expect(context.Invoice.findByIdAndUpdate).toHaveBeenCalledTimes(1);
});

test('API returns not found for a missing bill without attempting approval', async () => {
  const { context, handler, res } = setupApi(null);
  await handler({ params: { id: 'missing' }, body: { status: 'Approved' } }, res);
  expect(res.code).toBe(404);
  expect(context.Invoice.findByIdAndUpdate).not.toHaveBeenCalled();
});

test.each(['Draft', 'Pending', 'Rejected'])('API prevents marking %s bills Paid', async status => {
  const { context, handler, res } = setupApi({ status, lineItems: [linked()] });
  await handler({ params: { id: 'bill' }, body: { status: 'Paid' } }, res);
  expect(res.code).toBe(400);
  expect(res.payload.code).toBe('INVOICE_NOT_APPROVED');
  expect(context.Invoice.findByIdAndUpdate).not.toHaveBeenCalled();
});

test('API persists Approved to Paid and allows idempotent Paid updates', async () => {
  const invoice = { status: 'Approved', lineItems: [linked()] };
  const { context, handler, res } = setupApi(invoice);
  context.Invoice.findByIdAndUpdate.mockImplementation(async (id, fields) => Object.assign(invoice, fields));
  await handler({ params: { id: 'bill' }, body: { status: 'Paid' } }, res);
  expect(res.code).toBe(200);
  expect(res.payload.invoice.status).toBe('Paid');
  await handler({ params: { id: 'bill' }, body: { status: 'Paid' } }, res);
  expect(res.code).toBe(200);
  expect(context.Invoice.findByIdAndUpdate).toHaveBeenCalledTimes(2);
  await handler({ params: { id: 'bill' }, body: { status: 'Approved' } }, res);
  expect(res.code).toBe(400);
  expect(res.payload.code).toBe('INVOICE_ALREADY_PAID');
  expect(context.Invoice.findByIdAndUpdate).toHaveBeenCalledTimes(2);
});

test('API cannot bypass the line item linkage requirement by marking a bill Paid', async () => {
  const { context, handler, res } = setupApi({ status: 'Approved', lineItems: [linked(), { projectId: 'p1' }] });
  await handler({ params: { id: 'bill' }, body: { status: 'Paid' } }, res);
  expect(res.code).toBe(400);
  expect(res.payload.code).toBe('INVOICE_LINE_ITEMS_UNLINKED');
  expect(context.Invoice.findByIdAndUpdate).not.toHaveBeenCalled();
});

test('both project cost calculations retain paid bills without counting drafts', () => {
  const html = fs.readFileSync(path.join(__dirname, '../dist/project-financials.html'), 'utf8');
  const calculationBlocks = [
    html.slice(html.indexOf('// 1. Bills'), html.indexOf('// 2. Expenses')),
    html.slice(html.indexOf('// Sum costs to date from approved and paid invoices'), html.indexOf('// Sum assigned expense line items'))
  ];
  for (const block of calculationBlocks) {
    const context = vm.createContext({
      costMap: { p1: 0 },
      invoices: [
        { status: 'Approved', lineItems: [linked()] },
        { status: 'Paid', lineItems: [{ ...linked(), total: 40 }] },
        { status: 'Draft', lineItems: [{ ...linked(), total: 90 }] }
      ],
      getInvoiceLineAssignments: invoice => invoice.lineItems
    });
    vm.runInContext(block, context);
    expect(context.costMap.p1).toBe(65);
  }
});
