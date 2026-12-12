const fs = require('fs');
const path = require('path');
const vm = require('vm');

function setup() {
    const headings = ['Payments Workspace', 'Units', 'Tenants', 'Unrelated heading'].map(textContent => ({
        textContent, dataset: {}, classList: {add: jest.fn()}
    }));
    const dashboard = {
        querySelectorAll: () => headings,
        classList: {toggle: jest.fn()}
    };
    const context = vm.createContext({
        state: {currentProperty: {name: 'B-2019 KENDALL 401'}},
        document: {getElementById: () => dashboard}
    });
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../dist/property-management/js/navigation-properties.js'), 'utf8'), context);
    return {context, headings, dashboard};
}

describe('property section headings', () => {
    test('payments header includes the property name in the requested order', () => {
        const {context, headings} = setup();
        context.updatePropertySectionHeadings();
        expect(headings[0].textContent).toBe('Payments-B-2019 KENDALL 401');
        expect(headings[0].dataset.propertySectionLabel).toBe('Payments Workspace');
        expect(headings[0].classList.add).toHaveBeenCalledWith('property-context-heading');
        expect(headings[1].textContent).toBe('B-2019 KENDALL 401 – Units');
        expect(headings[2].textContent).toBe('B-2019 KENDALL 401 – Tenants');
        expect(headings[3].textContent).toBe('Unrelated heading');
    });

    test('repeated updates and switching properties do not duplicate the name', () => {
        const {context, headings} = setup();
        context.updatePropertySectionHeadings();
        context.updatePropertySectionHeadings();
        expect(headings[0].textContent).toBe('Payments-B-2019 KENDALL 401');
        context.state.currentProperty = {name: '  Second Property  '};
        context.updatePropertySectionHeadings();
        expect(headings[0].textContent).toBe('Payments-Second Property');
        expect(headings[1].textContent).toBe('Second Property – Units');
    });

    test('clearing the property restores the original headings', () => {
        const {context, headings, dashboard} = setup();
        context.updatePropertySectionHeadings();
        context.state.currentProperty = null;
        context.updatePropertySectionHeadings();
        expect(headings[0].textContent).toBe('Payments Workspace');
        expect(headings[1].textContent).toBe('Units');
        expect(dashboard.classList.toggle).toHaveBeenLastCalledWith('property-combined-headings', false);
    });

    test('the property tab loads its photo section without a separate photos destination', () => {
        const {context} = setup();
        const gallery = {};
        context.document.getElementById = id => id === 'propertyMarketingGallery' ? gallery : null;
        context.document.querySelectorAll = () => [];
        context.state.currentProperty._id = 'property-1';
        context.loadMarketingGallery = jest.fn();
        context.renderPropertyProfile = jest.fn();
        context.showTabContent = jest.fn();
        context.updateWorkspaceUrl = jest.fn();
        context.renderWorkspaceSidebar = jest.fn();
        context.closeManagerProfileContainer = jest.fn();
        context.localStorage = {setItem: jest.fn()};
        context.navigateWorkspaceTab('propertyInfo');
        expect(context.showTabContent).toHaveBeenCalledWith('propertyInfo');
        expect(context.renderPropertyProfile).toHaveBeenCalled();
        expect(context.loadMarketingGallery).toHaveBeenCalledWith(gallery, 'property-1');

        const html = fs.readFileSync(path.join(__dirname, '../dist/property-management.html'), 'utf8');
        const propertyPane = html.slice(html.indexOf('id="propertyInfo"'), html.indexOf('<!-- Units Tab -->'));
        expect(propertyPane).toMatch(/class="property-info-grid"[\s\S]*?<section class="property-info-card" id="propertyMarketingGallery"[^>]*><\/section>\s*<div id="propertyProfileView" style="display:contents"/);
        expect(html).not.toMatch(/data-tab="propertyPhotos"|id="propertyPhotos"/);
        const source = fs.readFileSync(path.join(__dirname, '../dist/property-management/js/property-management.js'), 'utf8');
        const groups = source.slice(source.indexOf('const workspaceNavigationGroups='), source.indexOf("window.addEventListener('popstate'"));
        expect(vm.runInNewContext(`${groups}; workspaceNavigationGroups.find(group => group.id === 'management').items.some(item => item.tab === 'propertyPhotos')`)).toBe(false);
        context.navigateWorkspaceTab('propertyPhotos');
        expect(context.showTabContent).toHaveBeenLastCalledWith('propertyInfo');
    });

    test('rendering property cards leaves the photo section outside the replaced profile content', () => {
        const {context} = setup();
        const root = {innerHTML: ''};
        context.document.getElementById = id => id === 'propertyProfileView' ? root : null;
        context.state.currentProperty = {name: 'Building', address: {}};
        context.propertyProfileFields = [];
        context.escapeHtml = value => String(value);
        context.loadQuickBooksStatus = jest.fn();
        vm.runInContext(fs.readFileSync(path.join(__dirname, '../dist/property-management/js/property-profile.js'), 'utf8'), context);
        context.renderPropertyProfile();
        expect(root.innerHTML.trimStart()).toMatch(/^<section class="property-info-card"/);
        expect(root.innerHTML).toContain('Identity & address');
        expect(root.innerHTML).not.toContain('propertyMarketingGallery');
    });

    test('switching properties clears and invalidates the previous photo gallery before loading', async () => {
        const {context} = setup();
        const gallery = {dataset: {galleryRequest: 'old-request'}, innerHTML: 'old photos'};
        const pane = {classList: {contains: () => true}};
        const name = {};
        context.document.getElementById = id => ({
            propertyMarketingGallery: gallery, propertyInfo: pane, propertyName: name
        }[id] || null);
        context.document.querySelectorAll = () => [];
        context.document.querySelector = () => null;
        context.state.currentProperty = {_id: 'old'};
        context.state.properties = [{_id: 'new', name: 'New property'}];
        context.state.currentTab = 'propertyInfo';
        context.closeExpenseMappings = () => true;
        context.closeManagerProfileContainer = jest.fn();
        context.location = {search: '?property=new&section=propertyPhotos'};
        context.URLSearchParams = URLSearchParams;
        context.localStorage = {getItem: () => '', setItem: jest.fn()};
        context.window = {innerWidth: 1200};
        context.updatePropertySectionHeadings = jest.fn();
        let finishUnits;
        context.loadUnits = () => new Promise(resolve => { finishUnits = resolve; });
        context.loadTenants = jest.fn();
        context.showTabContent = jest.fn();
        context.loadTabContent = jest.fn();
        context.runWhenIdle = jest.fn();
        context.showNotification = jest.fn();
        context.renderPropertyList = jest.fn();
        context.setMobileTasksDrawerOpen = jest.fn();
        context.syncMobilePortfolioUi = jest.fn();
        const selecting = context.selectProperty('new', {silentLoader: true, history: false});
        expect(gallery.dataset.galleryRequest).toBe('');
        expect(gallery.innerHTML).toContain('Loading photos');
        finishUnits();
        await selecting;
        expect(context.loadTabContent).toHaveBeenCalledWith('propertyInfo');
    });
});
