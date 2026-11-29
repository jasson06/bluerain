const fs = require('fs');
const path = require('path');
const vm = require('vm');

const source = fs.readFileSync(path.join(__dirname, '../dist/estimate-edit.js'), 'utf8');

function setup(expenses = []) {
  const elements = Object.fromEntries([
    'subtotal', 'total', 'total-labor-cost', 'total-material-cost',
    'projected-profit'
  ].map(id => [id, { textContent: '' }]));
  elements['tax-input'] = { value: '10' };
  const fields = {
    '.item-calc-mode': { value: 'each' },
    '.item-price': { value: '100' },
    '.item-quantity': { value: '2' },
    '.item-labor-cost': { value: '40' },
    '.item-material-cost': { value: '30' }
  };
  const cards = [{ querySelector: selector => fields[selector] }];
  const context = vm.createContext({
    window: { expenses },
    projectId: 'p1',
    document: {
      getElementById: id => elements[id],
      querySelectorAll: () => cards
    },
    formatEstimateCurrency: value => `$${value.toFixed(2)}`,
    renderProjectPhaseBar: jest.fn(),
    syncAllCategoryHeaderTotals: jest.fn(),
    isListViewActive: () => false,
    isGanttViewActive: () => false
  });
  vm.runInContext(source.slice(
    source.indexOf('function getProjectAssignedExpenseRows('),
    source.indexOf('function wireToggleViewButton(')
  ), context);
  vm.runInContext(source.slice(
    source.indexOf('function getProjectMaterialAllocationTotal('),
    source.indexOf('// ✅ Function to Calculate and Display Selected Labor Cost')
  ), context);
  return { context, elements, fields, cards };
}

test('project Material sums eligible receipt rows only once and never inherits first-row allocation', () => {
  const { context } = setup();
  const expenses = [
    {
      status: 'approved', projectId: 'p2', amount: 999,
      item: { allocation: 'material' },
      lineItems: [
        { projectId: 'p1', allocation: 'material', amount: 12.5 },
        { projectId: { _id: 'p1' }, allocation: 'material', amount: '7.25' },
        { projectId: 'p2', allocation: 'material', amount: 80 },
        { projectId: 'p1', itemId: 'real-item', amount: 40 },
        { allocation: 'material', amount: 60 }
      ]
    },
    { status: 'submitted', projectId: { _id: 'p1' }, item: { allocation: 'material' }, amount: 10 },
    { status: 'pending_review', lineItems: [{ projectId: 'p1', allocation: 'material', amount: -2 }] },
    ...['missing info', 'rejected', 'draft', ''].map(status => ({
      status, projectId: 'p1', item: { allocation: 'material' }, amount: 100
    }))
  ];
  expect(context.getProjectMaterialAllocationTotal(expenses, 'p1')).toBe(27.75);
  expect(context.getProjectMaterialAllocationTotal(expenses, 'p2')).toBe(80);
  expenses[0].lineItems[0] = { projectId: 'p1', itemId: 'real-item', amount: 12.5 };
  expect(context.getProjectMaterialAllocationTotal(expenses, 'p1')).toBe(15.25);
});

test('Material is included once in total material cost and projected profit without changing saved items', () => {
  const expenses = [{ status: 'approved', projectId: 'p1', item: { allocation: 'material' }, amount: 25 }];
  const { context, elements, fields, cards } = setup(expenses);
  context.updateSummary();
  expect(elements.subtotal.textContent).toBe('$200.00');
  expect(elements.total.textContent).toBe('$220.00');
  expect(elements['total-labor-cost'].textContent).toBe('$40.00');
  expect(elements['total-material-cost'].textContent).toBe('$55.00');
  expect(elements['projected-profit'].textContent).toBe('$125.00');
  context.updateSummary();
  expect(elements['total-material-cost'].textContent).toBe('$55.00');
  expect(elements['projected-profit'].textContent).toBe('$125.00');
  expect(fields['.item-material-cost'].value).toBe('30');
  expect(cards).toHaveLength(1);
  expect(expenses[0].item).toEqual({ allocation: 'material' });
  context.window.expenses = [];
  context.updateSummary();
  expect(elements['total-material-cost'].textContent).toBe('$30.00');
  expect(elements['projected-profit'].textContent).toBe('$150.00');
});

test('failed expense loading is reported and shown as unavailable instead of zero', async () => {
  const { context, elements } = setup(null);
  context.fetch = jest.fn().mockResolvedValue({ ok: false, json: jest.fn() });
  context.console = { error: jest.fn() };
  context.showToast = jest.fn();
  await vm.runInContext(`(async () => {
    ${source.slice(source.indexOf('window.expenses = null;'), source.indexOf('window.invoices = await fetch('))}
  })()`, context);
  context.updateSummary();
  expect(context.console.error).toHaveBeenCalled();
  expect(context.showToast).toHaveBeenCalledWith(
    'Unable to load expense costs. Refresh to try again.', { variant: 'error' }
  );
  expect(elements['total-material-cost'].textContent).toBe('Unavailable');
  expect(elements['projected-profit'].textContent).toBe('Unavailable');
  expect(elements.total.textContent).toBe('$220.00');
});

function setupViews(expenses = []) {
  const { context } = setup(expenses);
  context.window.location = { search: '?projectId=p1' };
  context.URLSearchParams = URLSearchParams;
  context.window.updateSelectedLaborCost = jest.fn();
  const ids = [
    'toggle-view-btn', 'show-gantt-view-btn', 'show-material-view-btn',
    'toggle-view-icon', 'toggle-view-label', 'material-expenses-view',
    'line-items-cards', 'line-items-table-container', 'list-view-header',
    'list-view-footer', 'gantt-view-container'
  ];
  const elements = Object.fromEntries(ids.map(id => [id, {
    style: { display: id === 'line-items-cards' ? '' : 'none' },
    dataset: {},
    classList: { toggle: jest.fn(), remove: jest.fn(), add: jest.fn() },
    setAttribute: jest.fn(),
    addEventListener(event, handler) { this[event] = handler; }
  }]));
  context.document = {
    body: { classList: { toggle: jest.fn() } },
    getElementById: id => elements[id]
  };
  context.localStorage = { setItem: jest.fn() };
  context.DescriptionEditor = { render: value => `<p>${value}</p>` };
  context.escapeFilterHtml = value => String(value).replace(/</g, '&lt;').replace(/>/g, '&gt;');
  [
    'ensureListViewContainer', 'buildListViewFromCards', 'ensureGanttViewContainer',
    'buildGanttViewFromCards', 'syncMobileJumpToggleState', 'toggleSummaryVisibility',
    'updateSelectedLaborCost', 'scheduleStickyListCategoryHeader'
  ].forEach(name => { context[name] = jest.fn(); });
  vm.runInContext(source.slice(
    source.indexOf('function wireToggleViewButton('),
    source.indexOf('function parseGanttDateValue(')
  ), context);
  vm.runInContext(source.slice(
    source.indexOf('function showGanttView('),
    source.indexOf('// Debounced autosave helper for list-view edits')
  ), context);
  return { context, elements };
}

test('Material view lists every job allocation and status, with job-specific amounts and legacy receipts', () => {
  const expenses = [
    {
      status: 'approved', vendor: '<vendor>', amount: 999,
      lineItems: [
        { projectId: 'p1', allocation: 'material', description: 'Paint cans', amount: 25 },
        { projectId: 'p1', itemId: 'item1', name: 'Painting', description: 'Primer', amount: 15 },
        { projectId: 'p2', allocation: 'material', description: 'Other job', amount: 90 }
      ]
    },
    { status: 'missing info', projectId: 'p1', amount: 10, description: 'Legacy receipt' }
  ];
  const { context, elements } = setupViews(expenses);
  context.showMaterialView();
  const html = elements['material-expenses-view'].innerHTML;
  expect(html).toContain('$50.00');
  expect(html).toContain('Paint cans');
  expect(html).toContain('Painting');
  expect(html).toContain('Legacy receipt');
  expect(html).toContain('missing info');
  expect(html).toContain('&lt;vendor&gt;');
  expect(html).not.toContain('Other job');
  expect(html).not.toContain('$999.00');
  expect(context.getCurrentEstimateViewMode()).toBe('material');
  ['line-items-cards', 'line-items-table-container', 'list-view-header', 'list-view-footer', 'gantt-view-container']
    .forEach(id => expect(elements[id].style.display).toBe('none'));
  context.window.location.search = '?projectId=p2';
  context.showMaterialView();
  expect(elements['material-expenses-view'].innerHTML).toContain('Other job');
  expect(elements['material-expenses-view'].innerHTML).toContain('$90.00');
  expect(elements['material-expenses-view'].innerHTML).not.toContain('Legacy receipt');
});

test('Material button toggles back to cards and other view buttons leave the expense view', () => {
  const { context, elements } = setupViews();
  context.wireToggleViewButton();
  context.wireToggleViewButton();
  elements['show-material-view-btn'].click();
  expect(context.localStorage.setItem).toHaveBeenLastCalledWith('estimateViewMode', 'material');
  expect(elements['show-material-view-btn'].setAttribute).toHaveBeenLastCalledWith('aria-pressed', 'true');
  elements['toggle-view-btn'].click();
  expect(context.getCurrentEstimateViewMode()).toBe('list');
  expect(elements['material-expenses-view'].style.display).toBe('none');
  elements['show-material-view-btn'].click();
  elements['show-gantt-view-btn'].click();
  expect(context.getCurrentEstimateViewMode()).toBe('gantt');
  expect(elements['material-expenses-view'].style.display).toBe('none');
  elements['show-material-view-btn'].click();
  elements['show-material-view-btn'].click();
  expect(context.getCurrentEstimateViewMode()).toBe('card');
  expect(elements['line-items-cards'].style.display).toBe('');
  expect(elements['material-expenses-view'].style.display).toBe('none');
});

test('Material view distinguishes an empty job from unavailable expense data', () => {
  const { context, elements } = setupViews();
  context.showMaterialView();
  expect(elements['material-expenses-view'].innerHTML).toContain('No expenses assigned to this job yet.');
  context.window.expenses = null;
  context.showMaterialView();
  expect(elements['material-expenses-view'].innerHTML).toContain('Expense costs are unavailable.');
  expect(elements['material-expenses-view'].innerHTML).not.toContain('$0.00');
});

test('a remembered Material view restores expenses rather than the line-item views', () => {
  const { context, elements } = setupViews([
    { projectId: 'p1', status: 'approved', amount: 5, description: 'Saved expense' }
  ]);
  context.localStorage.getItem = () => 'material';
  const start = source.indexOf("const mode = (localStorage.getItem('estimateViewMode')");
  vm.runInContext(source.slice(start, source.indexOf('// After rendering filters', start)), context);
  expect(context.getCurrentEstimateViewMode()).toBe('material');
  expect(elements['material-expenses-view'].innerHTML).toContain('Saved expense');
  expect(elements['line-items-cards'].style.display).toBe('none');
});
