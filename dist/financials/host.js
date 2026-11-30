const mountedHosts = new WeakMap();
const sections = new Set(['jobs', 'bills', 'expenses']);

export function mountFinancials(container, { section = 'jobs', projectId = '' } = {}) {
  if (!sections.has(section)) throw new Error(`Unknown financial section: ${section}`);
  mountedHosts.get(container)?.unmount();
  const url = new URL('../project-financials.html', import.meta.url);
  url.searchParams.set('embedded', '1');
  url.searchParams.set('section', section);
  if (projectId) url.searchParams.set('projectId', projectId);

  const status = document.createElement('p');
  status.className = 'financials-host-status';
  status.setAttribute('role', 'status');
  status.textContent = 'Loading financial workspace...';
  const frame = document.createElement('iframe');
  frame.className = 'financials-host-frame';
  frame.title = `${section[0].toUpperCase() + section.slice(1)} financial workspace`;
  frame.src = url.href;
  frame.hidden = true;
  let ready = false;
  let disposed = false;
  let selected = section;

  function reportFailure() {
    if (disposed || ready) return;
    console.error('Financial workspace did not initialize:', url.pathname);
    status.textContent = 'Unable to load the financial workspace. Refresh the page to try again.';
  }

  const timer = setTimeout(reportFailure, 30000);
  function sendSelection() {
    frame.contentWindow.postMessage({ type: 'financials:select', section: selected }, url.origin);
  }
  function handleMessage(event) {
    if (disposed || event.source !== frame.contentWindow || event.origin !== url.origin) return;
    if (event.data?.type === 'financials:ready') {
      ready = true;
      clearTimeout(timer);
      status.remove();
      frame.hidden = false;
      if (selected !== section) sendSelection();
    } else if (ready && event.data?.type === 'financials:section' && sections.has(event.data.section)) {
      selected = event.data.section;
      frame.title = `${selected[0].toUpperCase() + selected.slice(1)} financial workspace`;
      container.dispatchEvent(new CustomEvent('financials-section-change', { detail: { section: selected } }));
    }
  }
  window.addEventListener('message', handleMessage);
  frame.addEventListener('error', reportFailure);
  container.append(status, frame);

  const instance = {
    select(nextSection) {
      if (disposed) throw new Error('Financial workspace has been unmounted');
      if (!sections.has(nextSection)) throw new Error(`Unknown financial section: ${nextSection}`);
      selected = nextSection;
      frame.title = `${selected[0].toUpperCase() + selected.slice(1)} financial workspace`;
      if (ready) sendSelection();
    },
    unmount() {
      if (disposed) return;
      disposed = true;
      clearTimeout(timer);
      window.removeEventListener('message', handleMessage);
      frame.removeEventListener('error', reportFailure);
      frame.remove();
      status.remove();
      mountedHosts.delete(container);
    }
  };
  mountedHosts.set(container, instance);
  return instance;
}
