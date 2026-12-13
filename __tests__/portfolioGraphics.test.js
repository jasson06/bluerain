const fs = require('fs');
const path = require('path');
const vm = require('vm');

const script = fs.readFileSync(path.join(__dirname, '../dist/property-management/js/portfolio-pagination.js'), 'utf8');

function setup(fetch) {
    const root = {innerHTML: ''};
    const elements = {
        portfolioComparisonTable: root,
        portfolioExecutiveKpis: {style: {}},
        portfolioWorkspaceTitle: {},
        portfolioWorkspaceSummary: {},
        portfolioWorkspaceBack: {},
        portfolioWorkspaceTypeToggle: {addEventListener() {}},
        portfolioComparisonPagination: {innerHTML: '', addEventListener() {}}
    };
    const tabs = ['graphics', 'evictions'].map(mode => ({
        dataset: {portfolioView: mode},
        classList: {toggle: jest.fn()}
    }));
    const state = {portfolioMode: true, portfolioWorkspaceMode: 'graphics', portfolioPageCache: {}, portfolioPageData: {}};
    let month = '2026-05';
    const legacy = jest.fn(() => {
        root.innerHTML = state.portfolioWorkspaceMode === 'graphics' ? 'Charts rendered' : 'Other tab';
    });
    const context = vm.createContext({
        state, window: {}, URL, URLSearchParams, fetch,
        location: {href: 'https://example.test/property-management.html'},
        history: {replaceState: jest.fn()},
        document: {
            getElementById: id => elements[id] || null,
            querySelectorAll: selector => selector === '[data-portfolio-view]' ? tabs : []
        },
        getPortfolioExecutiveRange: () => ({from: `${month}-01`, to: '2027-01-01', timeZone: 'UTC'}),
        renderPortfolioOverview() {}, renderPortfolioExecutiveDashboard() {},
        renderUnifiedPortfolioWorkspace: legacy, renderGlobalSearchResults() {},
        syncPortfolioComparisonAction() {}, escapeHtml: String, console
    });
    vm.runInContext(script, context);
    return {context, state, root, legacy, tabs, setMonth: value => {month = value;}};
}

const response = records => ({ok: true, json: async () => ({records})});
const record = {property: {_id: 'p1', name: 'First'}, rentRoll: 100, expectedRent: 300};

test('shows a loading state immediately, shares requests, caches complete graphics and reloads for a new period', async () => {
    let resolve;
    const fetch = jest.fn().mockReturnValueOnce(new Promise(done => {resolve = done;}))
        .mockResolvedValue(response([record]));
    const {context, state, root, legacy, setMonth} = setup(fetch);
    const first = context.renderUnifiedPortfolioWorkspace();
    expect(root.innerHTML).toContain('role="status"');
    expect(root.innerHTML).toContain('Loading portfolio graphics');
    const second = context.renderUnifiedPortfolioWorkspace();
    expect(fetch).toHaveBeenCalledTimes(1);
    resolve(response([record]));
    await Promise.all([first, second]);
    expect(root.innerHTML).toBe('Charts rendered');
    expect(legacy).toHaveBeenCalledTimes(1);
    expect(state.portfolioComparisonMasterRows[0].expected).toBe(300);
    await context.renderUnifiedPortfolioWorkspace();
    expect(fetch).toHaveBeenCalledTimes(1);
    setMonth('2026-06');
    await context.renderPortfolioExecutiveDashboard();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[1][0]).toContain('from=2026-06-01');
    context.window.invalidatePortfolioGraphicsCache();
    await context.renderUnifiedPortfolioWorkspace();
    expect(fetch).toHaveBeenCalledTimes(3);
});

test('late graphics responses and errors do not overwrite a different tab', async () => {
    let reject;
    const fetch = jest.fn(() => new Promise((resolve, fail) => {reject = fail;}));
    const {context, state, root, legacy} = setup(fetch);
    const pending = context.renderUnifiedPortfolioWorkspace();
    state.portfolioWorkspaceMode = 'evictions';
    await context.renderUnifiedPortfolioWorkspace();
    reject(new Error('Network failed'));
    await pending;
    expect(root.innerHTML).toBe('Other tab');
    expect(legacy).toHaveBeenCalledTimes(1);
});

test('invalidating while graphics are loading fetches fresh data before rendering', async () => {
    let resolve;
    const updated = {...record, expectedRent: 400};
    const fetch = jest.fn().mockReturnValueOnce(new Promise(done => {resolve = done;}))
        .mockResolvedValueOnce(response([updated]));
    const {context, state, root} = setup(fetch);
    const pending = context.renderUnifiedPortfolioWorkspace();
    context.window.invalidatePortfolioGraphicsCache();
    resolve(response([record]));
    await pending;
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(state.portfolioComparisonMasterRows[0].expected).toBe(400);
    expect(root.innerHTML).toBe('Charts rendered');
});

test('a failed graphics request offers retry and does not cache the failure', async () => {
    const fetch = jest.fn().mockResolvedValueOnce({ok: false}).mockResolvedValueOnce(response([record]));
    const {context, root} = setup(fetch);
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
        await context.renderUnifiedPortfolioWorkspace();
        expect(root.innerHTML).toContain('Unable to load portfolio graphics data');
        expect(root.innerHTML).toContain('Retry');
        await context.renderUnifiedPortfolioWorkspace();
        expect(root.innerHTML).toBe('Charts rendered');
        expect(fetch).toHaveBeenCalledTimes(2);
    } finally {
        error.mockRestore();
    }
});
