const fs = require('fs');
const path = require('path');
const vm = require('vm');

function setupHost() {
  const elements = [];
  const listeners = new Map();
  function element(tag) {
    const result = {
      tag, children: [], removed: false,
      setAttribute: jest.fn(),
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      dispatchEvent: jest.fn(),
      append(...children) { this.children.push(...children); },
      remove() { this.removed = true; },
      contentWindow: { postMessage: jest.fn() }
    };
    elements.push(result);
    return result;
  }
  const context = vm.createContext({
    URL, WeakMap, Set, setTimeout, clearTimeout,
    CustomEvent: class { constructor(type, options) { this.type = type; this.detail = options.detail; } },
    console: { error: jest.fn() },
    document: { createElement: element },
    window: {
      addEventListener: (type, listener) => listeners.set(type, listener),
      removeEventListener: (type, listener) => {
        if (listeners.get(type) === listener) listeners.delete(type);
      }
    }
  });
  const source = fs.readFileSync(path.join(__dirname, '../dist/financials/host.js'), 'utf8')
    .replace('export function mountFinancials', 'function mountFinancials')
    .replace('import.meta.url', "'http://localhost:5500/financials/host.js'");
  vm.runInContext(source, context);
  const container = element('section');
  return {
    context, container, elements, listeners,
    mount: options => context.mountFinancials(container, options),
    message(frame, data, origin = 'http://localhost:5500', source = frame.contentWindow) {
      listeners.get('message')?.({ data, origin, source });
    }
  };
}

afterEach(() => jest.useRealTimers());

test('financial host mounts the selected job scope, isolates messages and switches sections without reloading', () => {
  jest.useFakeTimers();
  const host = setupHost();
  const instance = host.mount({ section: 'jobs', projectId: 'p1' });
  const frame = host.elements.find(el => el.tag === 'iframe');
  const url = new URL(frame.src);
  expect(url.pathname).toBe('/project-financials.html');
  expect(Object.fromEntries(url.searchParams)).toEqual({ embedded: '1', section: 'jobs', projectId: 'p1' });
  instance.select('expenses');
  host.message(frame, { type: 'financials:ready' }, 'https://other.example');
  host.message(frame, { type: 'financials:ready' }, undefined, {});
  expect(frame.hidden).toBe(true);
  host.message(frame, { type: 'financials:section', section: 'jobs' });
  host.message(frame, { type: 'financials:ready' });
  expect(frame.hidden).toBe(false);
  expect(frame.contentWindow.postMessage).toHaveBeenLastCalledWith(
    { type: 'financials:select', section: 'expenses' }, 'http://localhost:5500'
  );
  instance.select('bills');
  expect(frame.src).toBe(url.href);
  expect(frame.title).toBe('Bills financial workspace');
  host.message(frame, { type: 'financials:section', section: 'bills' });
  expect(host.container.dispatchEvent).toHaveBeenCalledWith(expect.objectContaining({
    type: 'financials-section-change', detail: { section: 'bills' }
  }));
  expect(() => instance.select('invalid')).toThrow('Unknown financial section');
  instance.unmount();
  instance.unmount();
  expect(frame.removed).toBe(true);
  expect(host.listeners.size).toBe(0);
  expect(jest.getTimerCount()).toBe(0);
  expect(() => instance.select('jobs')).toThrow('unmounted');
});

test('a remount removes the old iframe and does not leave duplicate message listeners or timers', () => {
  jest.useFakeTimers();
  const host = setupHost();
  host.mount({ section: 'expenses' });
  const first = host.elements.find(el => el.tag === 'iframe');
  const instance = host.mount({ section: 'bills' });
  expect(first.removed).toBe(true);
  expect(host.listeners.size).toBe(1);
  expect(jest.getTimerCount()).toBe(1);
  instance.unmount();
  expect(jest.getTimerCount()).toBe(0);
});

test('failed initialization shows an error rather than a permanently blank successful view', () => {
  jest.useFakeTimers();
  const host = setupHost();
  const instance = host.mount({ section: 'expenses' });
  jest.advanceTimersByTime(30000);
  expect(host.context.console.error).toHaveBeenCalled();
  const status = host.elements.find(el => el.tag === 'p');
  expect(status.textContent).toContain('Unable to load');
  const frame = host.elements.find(el => el.tag === 'iframe');
  host.message(frame, { type: 'financials:ready' });
  expect(status.removed).toBe(true);
  expect(frame.hidden).toBe(false);
  instance.unmount();
});

test('Home sidebar reuses the mounted feature view and unmounts it on dashboard navigation', () => {
  const classList = () => {
    const values = new Set();
    return {
      add: name => values.add(name),
      remove: name => values.delete(name),
      contains: name => values.has(name),
      toggle: (name, enabled) => enabled ? values.add(name) : values.delete(name)
    };
  };
  const links = ['jobs', 'bills', 'expenses'].map(section => ({
    dataset: { financialsSection: section }, classList: classList(),
    setAttribute: jest.fn(), removeAttribute: jest.fn()
  }));
  const main = { classList: classList() };
  const workspace = { hidden: true, addEventListener: jest.fn() };
  const home = { dataset: {}, classList: classList() };
  const sidebar = {
    querySelectorAll: () => links,
    addEventListener: jest.fn()
  };
  const instance = { select: jest.fn(), unmount: jest.fn() };
  const context = vm.createContext({
    mountFinancials: jest.fn(() => instance),
    document: {
      querySelector: selector => selector === '.main-content' ? main : sidebar,
      getElementById: id => id === 'home-financials-workspace' ? workspace : home
    },
    window: { showDashboardFromAnySection: jest.fn(), addEventListener: jest.fn() }
  });
  const source = fs.readFileSync(path.join(__dirname, '../dist/home-financials.js'), 'utf8');
  vm.runInContext(source.replace(/^import .+;\r?\n/, ''), context);
  const handle = sidebar.addEventListener.mock.calls[0][1];
  const click = link => {
    const event = { target: { closest: () => link }, preventDefault: jest.fn() };
    handle(event);
    return event;
  };
  expect(click(links[2]).preventDefault).toHaveBeenCalled();
  expect(context.mountFinancials).toHaveBeenCalledWith(workspace, { section: 'expenses' });
  expect(main.classList.contains('home-financials-active')).toBe(true);
  expect(workspace.hidden).toBe(false);
  click(links[1]);
  expect(context.mountFinancials).toHaveBeenCalledTimes(1);
  expect(instance.select).toHaveBeenLastCalledWith('bills');
  expect(links[1].classList.contains('active')).toBe(true);
  click(home);
  expect(instance.unmount).toHaveBeenCalledTimes(1);
  expect(workspace.hidden).toBe(true);
  expect(main.classList.contains('home-financials-active')).toBe(false);
  expect(home.classList.contains('active')).toBe(true);
  context.window.closeHomeFinancials();
  expect(instance.unmount).toHaveBeenCalledTimes(1);
});
