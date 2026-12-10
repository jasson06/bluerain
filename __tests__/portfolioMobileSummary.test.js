const fs = require('fs');
const path = require('path');
const vm = require('vm');

const script = fs.readFileSync(path.join(__dirname, '../dist/property-management/js/portfolio-pagination.js'), 'utf8');
const styles = fs.readFileSync(path.join(__dirname, '../dist/property-management/css/mobile-compact-workspace.css'), 'utf8');

function classList() {
    const classes = new Set();
    return {add: (...names) => names.forEach(name => classes.add(name)), contains: name => classes.has(name)};
}

function setup(mode, count, invite = false) {
    const listeners = {};
    const attributes = {};
    const cells = Array.from({length: count}, (_, index) => ({
        classList: classList(),
        dataset: {},
        querySelector: selector => selector === 'input[type="radio"]' && mode === 'applications' && index === 0 ? {} : null
    }));
    const table = {
        classList: classList(),
        querySelectorAll: selector => selector === 'tbody tr' ? [row] : cells.map((_, index) => ({textContent: `Column ${index}`}))
    };
    const row = {
        children: cells, dataset: {}, classList: classList(),
        setAttribute: (name, value) => { attributes[name] = value; },
        closest: () => table,
        addEventListener: (type, handler, capture) => { listeners[type] = {handler, capture}; }
    };
    const state = {portfolioApplicationType: invite ? 'invite' : 'application'};
    const window = {innerWidth: 390};
    const context = vm.createContext({
        state, window,
        document: {
            querySelector: () => table,
            getElementById: () => null
        },
        renderPortfolioOverview() {},
        renderPortfolioExecutiveDashboard() {},
        renderUnifiedPortfolioWorkspace() {},
        renderGlobalSearchResults() {}
    });
    vm.runInContext(script, context);
    window.setupPortfolioCompactMobileRows(mode);
    return {window, table, row, cells, listeners, attributes};
}

async function setupRent(width) {
    const cells = Array.from({length: 8}, () => ({dataset: {}}));
    const attributes = {};
    const row = {
        dataset: {}, classList: classList(),
        querySelectorAll: () => cells,
        setAttribute: (name, value) => { attributes[name] = value; }
    };
    const table = {classList: classList(), querySelectorAll: () => [row]};
    const root = {innerHTML: ''};
    const state = {
        portfolioWorkspaceMode: 'rent', portfolioPageCache: {}, portfolioPageData: {},
        portfolioRentMonth: '2026-12', portfolioRowsPerPage: 15
    };
    const window = {innerWidth: width};
    const legacyRender = jest.fn();
    const context = vm.createContext({
        state, window, URL, URLSearchParams,
        location: {href: 'https://example.test/property-management.html'},
        history: {replaceState: jest.fn()},
        document: {
            querySelector: () => table,
            querySelectorAll: () => [],
            getElementById: id => id === 'portfolioComparisonTable' ? root : null
        },
        getPortfolioExecutiveRange: () => ({from: '2026-12-01', to: '2026-12-31', timeZone: 'UTC'}),
        fetch: jest.fn(async () => ({ok: true, json: async () => ({records: [{tenant: {_id: 't1'}, expectedRent: 100, remainingRent: 50}]})})),
        renderPortfolioOverview() {},
        renderPortfolioExecutiveDashboard() {},
        renderUnifiedPortfolioWorkspace: legacyRender,
        renderGlobalSearchResults() {},
        addPortfolioPageSizeToPagination() {},
        syncPortfolioComparisonAction() {},
        requestAnimationFrame() {},
        console
    });
    vm.runInContext(script, context);
    await context.renderUnifiedPortfolioWorkspace(false);
    return {window, table, row, cells, attributes, legacyRender, root, context, state};
}

describe('portfolio compact mobile summaries', () => {
    test('payment summary refresh updates KPI values without replacing the workspace or KPI elements', async () => {
        const {window,context,state,root} = await setupRent(1200);
        state.portfolioMode = true;
        state.portfolioPageCache['/api/portfolio/summary?old'] = {data:{},savedAt:Date.now()};
        const articles = Array.from({length:12}, () => {
            const value = {textContent:'old'};
            const trend = {textContent:'old',className:''};
            return {value,trend,querySelector:selector=>selector==='.portfolio-executive-value'?value:trend};
        });
        const kpis = {querySelectorAll:()=>articles,innerHTML:'preserved'};
        const amount = {textContent:'old'};
        context.document.getElementById = id => id==='portfolioExecutiveKpis'?kpis:id==='portfolioOpenRentAmount'?amount:id==='portfolioComparisonTable'?root:null;
        context.portfolioMoney = value => `$${Number(value || 0)}`;
        context.fetch = jest.fn(async () => ({ok:true,json:async()=>({summary:{rentRoll:1000,expectedRent:1000,rentCollected:400,rentOutstanding:600,collectionRate:40}})}));
        const tableBefore = root.innerHTML;
        await window.refreshPortfolioSummaryForPayment();
        expect(context.fetch.mock.calls[0][0]).toContain('/api/portfolio/summary?');
        expect(articles[3].value.textContent).toBe('$400');
        expect(articles[4].value.textContent).toBe('$600');
        expect(amount.textContent).toBe('$600');
        expect(kpis.innerHTML).toBe('preserved');
        expect(root.innerHTML).toBe(tableBefore);
        expect(state.portfolioWorkspaceMode).toBe('rent');
        expect(state.portfolioPageCache['/api/portfolio/summary?old']).toBeUndefined();
    });

    test('an older summary response cannot replace newer portfolio totals', async () => {
        const {window,context,state} = await setupRent(1200);
        state.portfolioMode = true;
        context.portfolioMoney = value => `$${Number(value || 0)}`;
        let finishFirst;
        context.fetch = jest.fn().mockReturnValueOnce(new Promise(resolve => {finishFirst=resolve;}))
            .mockResolvedValueOnce({ok:true,json:async()=>({summary:{rentCollected:700}})});
        const first = window.refreshPortfolioSummaryForPayment();
        await window.refreshPortfolioSummaryForPayment();
        finishFirst({ok:true,json:async()=>({summary:{rentCollected:400}})});
        await first;
        expect(state.portfolioSummary.rentCollected).toBe(700);
    });
    test.each([
        ['vacant', 8, false, 0, 2, 4, [5, 6, 7]],
        ['applications', 11, false, 1, 9, 7, [2, 3, 6, 8, 10]],
        ['applications', 10, true, 1, 5, 6, [2, 7, 8, 9]]
    ])('%s rows mark visible and expandable fields', (mode, count, invite, primary, status, summary, details) => {
        const {table, cells, row, attributes, listeners} = setup(mode, count, invite);
        expect(table.classList.contains('portfolio-mobile-summary-table')).toBe(true);
        expect(cells[primary].classList.contains('portfolio-mobile-primary')).toBe(true);
        expect(cells[status].classList.contains('portfolio-mobile-status')).toBe(true);
        expect(cells[summary].classList.contains('portfolio-mobile-summary-value')).toBe(true);
        details.forEach(index => expect(cells[index].classList.contains('portfolio-mobile-detail')).toBe(true));
        if (mode === 'applications') expect(cells[0].classList.contains('portfolio-mobile-selection')).toBe(true);
        expect(attributes['aria-expanded']).toBe('false');
        listeners.click.handler({target: {closest: () => null}, preventDefault() {}, stopPropagation() {}});
        expect(row.dataset.mobileExpanded).toBe('true');
        expect(attributes['aria-expanded']).toBe('true');
        listeners.click.handler({target: {closest: () => ({})}});
        expect(row.dataset.mobileExpanded).toBe('true');
    });

    test('application keyboard expansion does not open the existing row action and desktop keeps it', () => {
        const {window, row, listeners} = setup('applications', 10, true);
        const event = {target: row, key: 'Enter', preventDefault: jest.fn(), stopImmediatePropagation: jest.fn()};
        expect(listeners.keydown.capture).toBe(true);
        listeners.keydown.handler(event);
        expect(event.stopImmediatePropagation).toHaveBeenCalled();
        expect(row.dataset.mobileExpanded).toBe('true');
        window.innerWidth = 1200;
        event.stopImmediatePropagation.mockClear();
        listeners.keydown.handler(event);
        expect(event.stopImmediatePropagation).not.toHaveBeenCalled();
    });

    test('upcoming keeps its existing navigation instead of an empty expansion', () => {
        const {cells, listeners, attributes} = setup('upcoming', 5);
        expect(cells[3].classList.contains('portfolio-mobile-summary-value')).toBe(true);
        expect(attributes['aria-expanded']).toBeUndefined();
        expect(listeners.click).toBeUndefined();
        expect(listeners.keydown).toBeUndefined();
    });

    test('mobile stylesheet includes compact table, details and selection layouts', () => {
        expect(styles).toMatch(/@media \(max-width:900px\)[\s\S]*?#portfolioComparisonTable \.portfolio-mobile-summary-table\s*\{[^}]*min-width:0/);
        expect(styles).toMatch(/\.portfolio-mobile-summary-row \.portfolio-mobile-detail\s*\{[^}]*display:none/);
        expect(styles).toMatch(/\.portfolio-mobile-summary-row\[data-mobile-expanded="true"\] \.portfolio-mobile-detail\s*\{[^}]*display:flex/);
        expect(styles).toMatch(/\.portfolio-mobile-summary-applications \.portfolio-mobile-selection\s*\{[^}]*grid-column:1; grid-row:1/);
    });

    test('phone table font override excludes compact summary cells', () => {
        const phone = styles.slice(styles.indexOf('@media (max-width:600px)'));
        expect(phone).toMatch(/\.portfolio-performance-table:not\(\.portfolio-mobile-summary-table\) td\s*\{[^}]*font-size:\.70rem!important/);
        expect(phone).not.toMatch(/\.portfolio-performance-table td\s*\{[^}]*font-size:[^}]*!important/);
    });

    test.each([390, 768, 900])('coming rent initializes and expands at %ipx', async width => {
        const {table, row, cells, attributes, legacyRender, root} = await setupRent(width);
        expect(root.innerHTML).not.toContain('Retry');
        expect(legacyRender).toHaveBeenCalled();
        expect(table.classList.contains('portfolio-rent-mobile-table')).toBe(true);
        expect(row.classList.contains('portfolio-rent-row')).toBe(true);
        expect(cells[3].dataset.label).toBe('Expected');
        expect(cells[4].dataset.label).toBe('Collected');
        expect(cells[7].dataset.label).toBe('Actions');
        row.onclick({target: {closest: () => null}});
        expect(attributes['aria-expanded']).toBe('true');
        row.onclick({target: {closest: () => ({})}});
        expect(attributes['aria-expanded']).toBe('true');
        row.onkeydown({target: row, key: 'Enter', preventDefault() {}});
        expect(attributes['aria-expanded']).toBe('false');
    });

    test('coming rent preserves desktop keyboard behavior', async () => {
        const {row, attributes} = await setupRent(901);
        const preventDefault = jest.fn();
        row.onkeydown({target: row, key: ' ', preventDefault});
        expect(preventDefault).not.toHaveBeenCalled();
        expect(attributes['aria-expanded']).toBe('false');
    });

    test('coming rent styles cover the same mobile breakpoint as expansion', () => {
        const mobile = styles.slice(styles.indexOf('@media (max-width:900px)'), styles.indexOf('@media (max-width:600px)'));
        expect(mobile).toMatch(/\.portfolio-rent-mobile-table\s*\{[^}]*min-width:0!important/);
        expect(mobile).toMatch(/\.portfolio-rent-mobile-table thead\s*\{[^}]*display:none!important/);
        expect(mobile).toMatch(/\.portfolio-rent-row td:nth-child\(7\)\s*\{[^}]*grid-column:3; grid-row:1/);
        expect(mobile).toMatch(/\.portfolio-rent-row\[data-mobile-expanded="true"\] td:nth-child\(8\)\s*\{[^}]*display:flex!important/);
        expect(mobile).toMatch(/body\.dark-theme[^{]*\.portfolio-rent-row\s*\{[^}]*background:#1e293b!important/);
    });
});
