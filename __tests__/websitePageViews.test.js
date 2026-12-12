const fs = require('fs');
const path = require('path');
const vm = require('vm');
const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
const register = require('../server/website-page-views');

function setup() {
    let count = 0;
    const Counter = {
        updateOne: jest.fn(async (filter, update, options) => {
            expect(filter).toEqual({_id: 'index'});
            expect(update).toEqual({$inc: {pageViews: 1}});
            expect(options).toEqual({upsert: true});
            count += 1;
        }),
        findById: jest.fn(() => ({lean: async () => count ? {pageViews: count} : null}))
    };
    const m = new mongoose.Mongoose();
    m.models.WebsitePageViewCounter = Counter;
    const app = express();
    register({app, mongoose: m, authenticateManagerProfile: (req, res, next) =>
        req.get('Authorization') === 'Bearer manager' ? next() : res.sendStatus(401)});
    return {app, Counter};
}

test('homepage loads increment an aggregate counter visible only to managers', async () => {
    const {app, Counter} = setup();
    const read = () => request(app).get('/api/website/index-page-views').set('Authorization', 'Bearer manager');
    expect((await request(app).get('/api/website/index-page-views')).status).toBe(401);
    expect((await read()).body).toEqual({pageViews: 0});
    expect((await request(app).post('/api/public/index-page-views')).status).toBe(204);
    expect((await request(app).post('/api/public/index-page-views')).status).toBe(204);
    const result = await read();
    expect(result.body).toEqual({pageViews: 2});
    expect(result.headers['cache-control']).toBe('no-store');
    expect(Counter.updateOne).toHaveBeenCalledTimes(2);
});

test('database failures are reported rather than returning a successful count', async () => {
    const {app, Counter} = setup();
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
        Counter.updateOne.mockRejectedValueOnce(new Error('database unavailable'));
        expect((await request(app).post('/api/public/index-page-views')).status).toBe(500);
        Counter.findById.mockReturnValueOnce({lean: async () => { throw new Error('database unavailable'); }});
        expect((await request(app).get('/api/website/index-page-views').set('Authorization', 'Bearer manager')).status).toBe(500);
        expect(log).toHaveBeenCalledTimes(2);
    } finally {
        log.mockRestore();
    }
});

test('homepage records a page view on load and reports a failed request', async () => {
    const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
    const code = html.match(/<script>\s*(fetch\('\/api\/public\/index-page-views'[\s\S]*?)<\/script>/)[1];
    const fetch = jest.fn(async () => ({ok: false}));
    const console = {error: jest.fn()};
    vm.runInNewContext(code, {fetch, console});
    await new Promise(setImmediate);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][0]).toBe('/api/public/index-page-views');
    expect(fetch.mock.calls[0][1]).toMatchObject({method: 'POST', keepalive: true});
    expect(console.error).toHaveBeenCalledTimes(1);
});

function setupWebsiteCard(managerSessionRequest) {
    let card;
    const root = {
        set innerHTML(html) {
            if (card) card.isConnected = false;
            this.html = html;
            const value = {textContent: 'Loading…'};
            const trend = {textContent: 'All-time page views · Open website'};
            card = {isConnected: true, value, trend, querySelector: selector =>
                selector === '.portfolio-executive-value' ? value : trend};
        },
        get innerHTML() { return this.html; },
        querySelector: () => card
    };
    const window = {};
    const state = {};
    const context = vm.createContext({
        state, window, managerSessionRequest, console: {error: jest.fn()},
        document: {getElementById: id => id === 'portfolioExecutiveKpis' ? root : null},
        portfolioMoney: value => `$${value || 0}`,
        getPortfolioExecutiveRange: () => ({label: 'This month'}),
        renderPortfolioOverview() {}, renderPortfolioExecutiveDashboard() {},
        renderUnifiedPortfolioWorkspace() {}, renderGlobalSearchResults() {}
    });
    const source = fs.readFileSync(path.join(__dirname, '../dist/property-management/js/portfolio-pagination.js'), 'utf8');
    vm.runInContext(source.replace(/\}\)\(\);\s*$/, 'window.testRenderSummary = renderSummary;\n})();'), context);
    return {window, root, getCard: () => card, context};
}

test('website KPI displays the count and links directly to the homepage', async () => {
    const request = jest.fn(async () => ({ok: true, json: async () => ({pageViews: 1234})}));
    const {window, root, getCard} = setupWebsiteCard(request);
    window.testRenderSummary({});
    await new Promise(setImmediate);
    expect(root.innerHTML).toContain('href="/index.html"');
    expect(root.innerHTML).toContain('Website views');
    expect(getCard().value.textContent).toBe('1,234');
    expect(request.mock.calls[0][0]).toBe('/api/website/index-page-views');
});

test('website KPI reports errors and ignores responses for replaced cards', async () => {
    let finish;
    const request = jest.fn().mockReturnValueOnce(new Promise(resolve => { finish = resolve; }))
        .mockResolvedValueOnce({ok: false});
    const {window, getCard, context} = setupWebsiteCard(request);
    window.testRenderSummary({});
    const old = getCard();
    window.testRenderSummary({});
    await new Promise(setImmediate);
    expect(getCard().value.textContent).toBe('Unavailable');
    expect(getCard().trend.textContent).toContain('Refresh to retry');
    finish({ok: true, json: async () => ({pageViews: 99})});
    await new Promise(setImmediate);
    expect(old.value.textContent).toBe('Loading…');
    expect(getCard().value.textContent).toBe('Unavailable');
    expect(context.console.error).toHaveBeenCalledTimes(1);
});
