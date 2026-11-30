/* Financials source segment 8. */
window.showSection = showSection;

function applySidebarCollapseState(collapsed) {
  document.body.classList.toggle('sidebar-collapsed', !!collapsed);
  const toggle = document.querySelector('.sidebar-toggle');
  if (toggle) {
    toggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    toggle.setAttribute('title', collapsed ? 'Expand sidebar' : 'Collapse sidebar');
  }
}

function toggleSidebarCollapse() {
  const collapsed = !document.body.classList.contains('sidebar-collapsed');
  applySidebarCollapseState(collapsed);
  try {
    window.localStorage.setItem('besf.sidebar.collapsed', collapsed ? '1' : '0');
  } catch {}
}

window.toggleSidebarCollapse = toggleSidebarCollapse;

document.addEventListener("DOMContentLoaded", function() {
  const params = new URLSearchParams(window.location.search);
  const embedded = params.get('embedded') === '1' && window.parent !== window;
  document.body.classList.toggle('financials-embedded', embedded);
  if (!embedded) {
    try {
      applySidebarCollapseState(window.localStorage.getItem('besf.sidebar.collapsed') === '1');
    } catch {
      applySidebarCollapseState(false);
    }
  }
  const requestedSection = params.get('section');
  showSection(['jobs', 'bills', 'expenses'].includes(requestedSection) ? requestedSection : 'jobs');
  setupInlineDetailContainers();
  // Add bills section container if not present
  if (!document.getElementById('section-bills')) {
    const billsSection = document.createElement('div');
    billsSection.id = 'section-bills';

// --- Bulk Actions Dropdown Modernization and Select-All Logic ---
// Ensure updateBulkActions is called when select-all is clicked

// Listen for select-all checkbox changes in all bills tables
document.addEventListener('change', function(e) {
  if (e.target && e.target.classList && e.target.classList.contains('select-all-checkbox')) {
    if (typeof updateBulkActions === 'function') updateBulkActions();
  }
});

// Also support legacy IDs for select-all checkboxes
document.addEventListener('change', function(e) {
  if (e.target && e.target.id && (
    e.target.id === 'select-all-inbox' ||
    e.target.id === 'select-all-waiting' ||
    e.target.id === 'select-all-all')) {
    if (typeof updateBulkActions === 'function') updateBulkActions();
  }
});

// Modern vibrant style for the actions dropdown
const style = document.createElement('style');
style.textContent = `
.bulk-actions-dropdown {
  display: inline-block;
  position: relative;
  font-family: 'Segoe UI', sans-serif;
}
.bulk-actions-dropdown select {
  appearance: none;
  background: linear-gradient(90deg, var(--brand-accent) 0%, var(--brand-light) 100%);
  color: #fff;
  border: none;
  border-radius: 8px;
  padding: 10px 38px 10px 16px;
  font-size: 1.08em;
  font-weight: 600;
  box-shadow: 0 2px 12px 0 rgba(var(--brand-accent-rgb),0.10);
  cursor: pointer;
  transition: background 0.2s, box-shadow 0.2s;
  outline: none;
}
.bulk-actions-dropdown select:focus {
  background: linear-gradient(90deg, var(--brand-light) 0%, var(--brand-accent) 100%);
  box-shadow: 0 4px 16px 0 rgba(var(--brand-accent-rgb),0.18);
}
.bulk-actions-dropdown::after {
  content: '';
  position: absolute;
  right: 16px;
  top: 50%;
  transform: translateY(-50%) rotate(45deg);
  border: solid #fff;
  border-width: 0 3px 3px 0;
  padding: 4px;
  pointer-events: none;
}
.bulk-actions-dropdown select option {
  color: #222;
  background: #f1f5f9;
  font-weight: 500;
  padding: 8px 16px;
}
.bulk-actions-dropdown .dropdown-icon {
  margin-right: 8px;
  vertical-align: middle;
}
`;
document.head.appendChild(style);
    billsSection.className = 'main-section';
    billsSection.style.display = 'none';
    document.body.appendChild(billsSection);
  }
  setupBillsSection();
  if (embedded) {
    window.addEventListener('message', event => {
      if (event.source !== window.parent || event.origin !== window.location.origin
        || event.data?.type !== 'financials:select'
        || !['jobs', 'bills', 'expenses'].includes(event.data.section)) return;
      showSection(event.data.section);
    });
    window.parent.postMessage({ type: 'financials:ready' }, window.location.origin);
  }
});

// Setup the bills section with tabs and inbox table
