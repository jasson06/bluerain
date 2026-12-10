const fs = require('fs');
const path = require('path');
const vm = require('vm');

test('portfolio Evictions workspace displays active and closed cases', () => {
    const source = fs.readFileSync(
        path.join(__dirname, '../dist/property-management/js/portfolio-dashboard.js'),
        'utf8'
    );
    const start = source.indexOf('async function renderPortfolioEvictionsWorkspace(');
    const end = source.indexOf('\nfunction addPortfolioPageSizeToPagination()', start);
    const elements = {
        portfolioComparisonTable: {innerHTML: '', querySelectorAll: () => []},
        portfolioComparisonPagination: {innerHTML: ''},
        portfolioWorkspaceTitle: {},
        portfolioWorkspaceSummary: {},
        portfolioWorkspaceFilter: {innerHTML: '', value: 'all', style: {}},
        portfolioComparisonSort: {style: {}},
        portfolioWorkspaceTypeToggle: {hidden: false},
        portfolioWorkspaceBack: {hidden: true},
        portfolioComparisonSearch: {style: {}, value: ''}
    };
    const context = vm.createContext({
        document: {
            getElementById: id => elements[id] || null,
            querySelectorAll: () => []
        },
        state: {
            properties: [{_id: 'property-a'}],
            portfolioEvictions: [
                {_id: 'active-case', projectId: 'property-a', active: true, stage: 'review', snapshot: {tenantName: 'Current Tenant', propertyName: 'Home'}},
                {_id: 'closed-case', projectId: 'property-a', active: false, stage: 'closed', snapshot: {tenantName: 'Former Tenant', propertyName: 'Home'}}
            ],
            portfolioComparisonPage: 1,
            portfolioRowsPerPage: 15
        },
        escapeHtml: value => String(value),
        portfolioStatus: value => value,
        portfolioPropertyName: () => 'Home',
        portfolioDate: () => '—',
        addPortfolioPageSizeToPagination: () => {},
        syncPortfolioComparisonAction: () => {}
    });

    vm.runInContext(source.slice(start, end), context);

    return context.renderPortfolioEvictionsWorkspace().then(() => {
        expect(elements.portfolioComparisonTable.innerHTML).toContain('Current Tenant');
        expect(elements.portfolioComparisonTable.innerHTML).toContain('Former Tenant');
        expect(elements.portfolioComparisonTable.innerHTML).toContain('closed-case');
        expect(elements.portfolioWorkspaceFilter.innerHTML).toContain('value="closed"');
        expect(elements.portfolioWorkspaceSummary.textContent).toBe('All eviction cases across all properties.');
        expect(elements.portfolioComparisonPagination.innerHTML).toContain('2 cases');
    });
});
