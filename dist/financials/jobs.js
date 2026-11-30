/* Financials source segment 11. */


function showSection(section) {
  if (!['jobs', 'bills', 'expenses'].includes(section)) {
    console.error('Unknown financial section:', section);
    showToast('Could not open the requested financial section.');
    return;
  }
  // Hide all main sections
  document.querySelectorAll('.main-section').forEach(div => {
    div.classList.remove('active');
    div.style.display = 'none';
  });
  // Always clean up any lingering jobs loader when switching sections
  const lingeringSpinner = document.getElementById('jobs-loading-spinner');
  const lingeringContainer = document.getElementById('jobs-section-loader');
  if (lingeringSpinner) lingeringSpinner.style.display = 'none';
  if (lingeringContainer && lingeringContainer.parentElement) {
    try { lingeringContainer.parentElement.removeChild(lingeringContainer); } catch {}
  }
  // Show the selected section
  const mainSection = document.getElementById('section-' + section);
  if (mainSection) {
    mainSection.classList.add('active');
    mainSection.style.display = '';
  }
  // Update sidebar active state
  document.querySelectorAll('.sidebar-item').forEach(li => li.classList.remove('active'));
  const sidebarItem = document.querySelector('.sidebar-item[data-section="' + section + '"]');
  if (sidebarItem) sidebarItem.classList.add('active');

  // If jobs section, load all projects
  if (section === 'jobs') {
    if (mainSection) mainSection.innerHTML = '';
    loadAllProjects();
  }
  if (section === 'expenses') void refreshMissingInfoCount();
  if (document.body.classList.contains('financials-embedded') && window.parent !== window) {
    window.parent.postMessage({ type: 'financials:section', section }, window.location.origin);
  }
}

// Fetch and display all projects in the jobs section
async function loadAllProjects() {
  const jobsSection = document.getElementById('section-jobs');
  if (!jobsSection) return;
  // Prepare for full-page centered loader
  jobsSection.style.minHeight = '60vh';

  // Use a global cache for project list HTML
  if (!window._projectListCache) window._projectListCache = { html: null, timestamp: 0 };
  let projectList = jobsSection.querySelector('.project-list');
  if (projectList) projectList.remove();

  // Add jobs search bar container
  let searchBar = jobsSection.querySelector('#jobsSearchBarContainer');
  if (!searchBar) {
    searchBar = document.createElement('div');
    searchBar.id = 'jobsSearchBarContainer';
    searchBar.style = 'display:flex;gap:8px;align-items:center;margin:10px 0 6px 0;';
    searchBar.innerHTML = `
      <input id="jobsSearchBar" type="text" placeholder="Search jobs by name, id, address" style="flex:0 1 420px;max-width:420px;border:1px solid #e5e7eb;border-radius:10px;padding:8px 10px;background:#fff;font-size:0.95rem;" />
      <button id="clearJobsSearchBtn" title="Reset" aria-label="Reset"
        style="display:inline-flex;align-items:center;justify-content:center;width:34px;height:34px;border:none;border-radius:10px;background:#eef2f7;color:#334155;box-shadow:0 2px 8px rgba(14,165,233,0.08);cursor:pointer;transition:background .2s, transform .15s;">
        <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="23 4 23 10 17 10"/>
          <polyline points="1 20 1 14 7 14"/>
          <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10"/>
          <path d="M20.49 15a9 9 0 0 1-14.85 3.36L1 14"/>
        </svg>
      </button>`;
    jobsSection.appendChild(searchBar);
    const jobsInput = searchBar.querySelector('#jobsSearchBar');
    const clearBtn = searchBar.querySelector('#clearJobsSearchBtn');
    const debounced = (function(){ let t=null; return function(){ if(t) clearTimeout(t); t=setTimeout(()=>{ if (window._projectsData) renderJobsTable(window._projectsData); }, 200); }; })();
    jobsInput?.addEventListener('input', debounced);
    clearBtn?.addEventListener('click', ()=>{ jobsInput.value=''; renderJobsTable(window._projectsData||[]); });
  }

  // Create or show a section-scoped modern loader
  let sectionLoader = document.getElementById('jobs-section-loader');
  if (!sectionLoader) {
    sectionLoader = document.createElement('div');
    sectionLoader.id = 'jobs-section-loader';
    sectionLoader.style = 'position:relative;';
    const overlay = document.createElement('div');
    overlay.id = 'jobs-loading-spinner';
    // Full-page fixed overlay centered
    overlay.style = 'position:fixed;top:0;left:0;right:0;bottom:0;z-index:999;display:flex;align-items:center;justify-content:center;background:rgba(255,255,255,0.6)';
    overlay.innerHTML = `
      <div style="display:flex;flex-direction:column;align-items:center;gap:10px;">
        <div style="width:44px;height:44px;border:4px solid #e5e7eb;border-top-color:var(--brand-accent);border-radius:50%;animation:spin 0.9s linear infinite"></div>
        <div style="color:var(--brand-accent);font-weight:600;letter-spacing:.02em;">Loading jobs...</div>
      </div>`;
    sectionLoader.appendChild(overlay);
    document.body.appendChild(sectionLoader);
    if (!document.getElementById('jobs-loading-style')) {
      const style = document.createElement('style');
      style.id = 'jobs-loading-style';
      style.textContent = '@keyframes spin{0%{transform:rotate(0deg)}100%{transform:rotate(360deg)}}';
      document.head.appendChild(style);
    }
  } else {
    const overlay = document.getElementById('jobs-loading-spinner');
    if (overlay) overlay.style.display = 'flex';
  }

  // Otherwise, fetch and build the project list
  projectList = document.createElement('div');
  projectList.className = 'project-list';
  projectList.style.marginTop = '30px';
  // Avoid duplicate loading text; rely on section spinner
  projectList.innerHTML = '';
  jobsSection.appendChild(projectList);

  try {
    // Batch fetch all projects, estimates, invoices, and expenses in parallel (cached)
const [projectsData, estimatesData, invoicesData, expensesData] = await Promise.all([
  cachedFetchJson('/api/projects'),
  cachedFetchJson('/api/estimates'),
  cachedFetchJson('/api/invoices'),
  cachedFetchJson('/api/expenses')
]);

const projects = projectsData.projects || projectsData || [];
const estimates = Array.isArray(estimatesData) ? estimatesData : estimatesData.estimates || [];
const expenses = Array.isArray(expensesData) ? expensesData : expensesData.expenses || [];
const invoices = Array.isArray(invoicesData) ? invoicesData : invoicesData.invoices || [];

    if (!Array.isArray(projects) || projects.length === 0) {
      projectList.innerHTML = '<div style="padding:20px;text-align:center;">No projects found.</div>';
      window._projectListCache.html = projectList.innerHTML;
      return;
    }

    // Precompute budget and cost for each project, persist maps across switches
    window._projectsTotals = window._projectsTotals || { budgetMap: {}, costMap: {} };
    const budgetMap = window._projectsTotals.budgetMap;
    const costMap = window._projectsTotals.costMap;
    projects.forEach(p => { budgetMap[p._id] = 0; costMap[p._id] = 0; });

// Sum budgets from estimates (already correct)
estimates.forEach(est => {
  const pid = typeof est.projectId === 'object' && est.projectId?._id ? est.projectId._id : est.projectId;
  if (pid && budgetMap.hasOwnProperty(pid)) {
    let estTotal = 0;
    if (Array.isArray(est.lineItems)) {
      est.lineItems.forEach(cat => {
        if (Array.isArray(cat.items)) {
          cat.items.forEach(item => {
            estTotal += (typeof item.total === 'number') ? item.total : (typeof item.amount === 'number' ? item.amount : 0);
          });
        }
      });
    }
    budgetMap[pid] += estTotal;
  }
});

// Sum costs to date: approved/paid bills + submitted/assigned expenses.
// 1. Bills
invoices.forEach(inv => {
  if (['approved', 'paid'].includes(String(inv.status).toLowerCase())) {
    getInvoiceLineAssignments(inv).forEach(li => {
      const pid = String(li.projectId || '');
      if (pid && costMap.hasOwnProperty(pid)) {
        costMap[pid] += (typeof li.total === 'number')
          ? li.total
          : ((li.quantity || 0) * (li.unitPrice || 0));
      }
    });
  }
});
// 2. Expenses (sum assigned expense line items for each project)
expenses.forEach(exp => {
  getExpenseLineAssignments(exp).forEach(li => {
    const pid = String(li.projectId || '');
    if (pid && costMap.hasOwnProperty(pid)) {
      costMap[pid] += li.amount || 0;
    }
  });
});

    // Store data for client-side filtering
    window._projectsData = projects.map(p=>({
      _id: p._id,
      name: p.name || p.projectName || 'Untitled Project',
      address: p.address || p.location || '',
      budget: budgetMap[p._id] || 0,
      costsToDate: costMap[p._id] || 0,
      status: (String(p.status||'').toLowerCase().includes('complete') ? 'completed' : 'in-progress')
    }));

    // Build tabs and project table (rendered via helper to support search)
    let html = `
      <div id="jobsTabsBar" style="display:flex;gap:8px;margin:6px 0 12px 0;">
        <button class="jobs-tab active" data-tab="in-progress" id="jobsTabInProgress" style="padding:8px 16px;border:none;border-radius:8px;background:var(--brand-accent);color:#fff;font-weight:600;cursor:pointer;">In Progress</button>
        <button class="jobs-tab" data-tab="completed" id="jobsTabCompleted" style="padding:8px 16px;border:none;border-radius:8px;background:#eef2f7;color:var(--brand-accent);font-weight:600;cursor:pointer;">Completed</button>
        <button class="jobs-tab" data-tab="all" id="jobsTabAll" style="padding:8px 16px;border:none;border-radius:8px;background:#eef2f7;color:var(--brand-accent);font-weight:600;cursor:pointer;">All</button>
      </div>
      <div class="flow-table-wrap"><table class="flow-table"><thead>
        <tr>
          <th style="padding:14px 16px;text-align:left;font-size:1em;color:var(--brand-accent);">Job Name</th>
          <th style="padding:14px 16px;text-align:right;font-size:1em;color:var(--brand-accent);">Budget</th>
          <th style="padding:14px 16px;text-align:right;font-size:1em;color:var(--brand-accent);">Costs to Date</th>
          <th style="padding:14px 16px;text-align:right;font-size:1em;color:var(--brand-accent);">Budget Remaining</th>
          <th style="padding:14px 16px;text-align:center;font-size:1em;color:var(--brand-accent);">Actions</th>
      </thead>
      <tbody id="jobs-projects-tbody"></tbody>`;
    projectList.innerHTML = html;
    window.__jobsActiveTab = 'in-progress';
    renderJobsTable(window._projectsData, window.__jobsActiveTab);
    updateJobsTabCounts(window._projectsData);
    // Adjust counts to reflect backend categories on initial load
    try {
      const [completedRes, onMarketRes, upcomingRes] = await Promise.all([
        cachedFetchJson('/api/completed-projects').catch(()=>[]),
        cachedFetchJson('/api/on-market-projects').catch(()=>[]),
        cachedFetchJson('/api/upcoming-projects').catch(()=>[])
      ]);
      const norm = (resp)=> Array.isArray(resp) ? resp : (resp.projects||[]);
      const completedArr = norm(completedRes);
      const onMarketArr = norm(onMarketRes);
      const upcomingArr = norm(upcomingRes);
      // Completed count should include completed + on-market
      const completedIds = new Set();
      [...completedArr, ...onMarketArr].forEach(p=>{ const k=p._id||p.id||p.projectId||p.name; if(k) completedIds.add(String(k)); });
      const tComp = document.getElementById('jobsTabCompleted');
      if (tComp) tComp.textContent = `Completed (${completedIds.size})`;
      // All count is union of projects (already loaded), on-market, upcoming, completed
      const allIds = new Set();
      (window._projectsData||[]).forEach(p=> allIds.add(String(p._id)));
      [...completedArr, ...onMarketArr, ...upcomingArr].forEach(p=>{ const k=p._id||p.id||p.projectId||p.name; if(k) allIds.add(String(k)); });
      const tAll = document.getElementById('jobsTabAll');
      if (tAll) tAll.textContent = `All (${allIds.size})`;
    } catch {}
    // Tab click handling (server-backed data per tab)
    projectList.querySelectorAll('.jobs-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        projectList.querySelectorAll('.jobs-tab').forEach(b => {
          b.classList.remove('active');
          b.style.background = '#eef2f7';
          b.style.color = 'var(--brand-accent)';
        });
        btn.classList.add('active');
        btn.style.background = 'var(--brand-accent)';
        btn.style.color = '#fff';
        window.__jobsActiveTab = btn.getAttribute('data-tab') || 'all';
        refreshJobsByTab(window.__jobsActiveTab);
      });
    });
    window._projectListCache.html = projectList.innerHTML;
  } catch (err) {
    projectList.innerHTML = `<div style="padding:20px;text-align:center;color:#ef4444;">Failed to load projects: ${err.message}</div>`;
    window._projectListCache.html = projectList.innerHTML;
  } finally {
    hideJobsLoadingSpinner();
  }
}

function updateJobsTabCounts(projectsData) {
  try {
    const inProgress = (projectsData||[]).filter(p => (p.status||'in-progress') === 'in-progress').length;
    const completed = (projectsData||[]).filter(p => (p.status||'in-progress') === 'completed').length;
    const all = (projectsData||[]).length;
    const tIn = document.getElementById('jobsTabInProgress');
    const tComp = document.getElementById('jobsTabCompleted');
    const tAll = document.getElementById('jobsTabAll');
    if (tIn) tIn.textContent = `In Progress (${inProgress})`;
    if (tComp) tComp.textContent = `Completed (${completed})`;
    if (tAll) tAll.textContent = `All (${all})`;
  } catch {}
}

// Fetch projects from server based on selected tab and re-render
async function refreshJobsByTab(tab) {
  try {
    // Show full-page centered loading overlay (fixed) during tab switch
    let spinner = document.getElementById('jobs-loading-spinner');
    if (!spinner) {
      spinner = document.createElement('div');
      spinner.id = 'jobs-loading-spinner';
      spinner.style = 'position:fixed;top:0;left:0;right:0;bottom:0;z-index:999;display:flex;align-items:center;justify-content:center;background:rgba(255,255,255,0.6)';
      spinner.innerHTML = `
        <div style="display:flex;flex-direction:column;align-items:center;gap:10px;">
          <div style="width:44px;height:44px;border:4px solid #e5e7eb;border-top-color:var(--brand-accent);border-radius:50%;animation:spin 0.9s linear infinite"></div>
          <div style="color:var(--brand-accent);font-weight:600;letter-spacing:.02em;">Loading jobs...</div>
        </div>
      `;
      document.body.appendChild(spinner);
      if (!document.getElementById('jobs-loading-style')) {
        const style = document.createElement('style');
        style.id = 'jobs-loading-style';
        style.textContent = '@keyframes spin{0%{transform:rotate(0deg)}100%{transform:rotate(360deg)}}';
        document.head.appendChild(style);
      }
    } else {
      spinner.style.display = 'flex';
    }
    const endpoints = [];
    if (tab === 'completed') {
      endpoints.push('/api/completed-projects');
      endpoints.push('/api/on-market-projects');
    } else if (tab === 'all') {
      endpoints.push('/api/projects');
      endpoints.push('/api/on-market-projects');
      endpoints.push('/api/upcoming-projects');
      endpoints.push('/api/completed-projects');
    } else { // in-progress (exclude on-market per requirement)
      endpoints.push('/api/projects');
      endpoints.push('/api/upcoming-projects');
    }
    const responses = await Promise.all(endpoints.map(u => cachedFetchJson(u).catch(()=>[])));
    const arrays = responses.map(resp => Array.isArray(resp) ? resp : (resp.projects || []));
    const all = arrays.flat();
    const seen = new Set();
    const merged = [];
    for (const p of all) {
      const key = p._id || p.id || p.projectId || p.name;
      if (!key || seen.has(key)) continue; seen.add(key); merged.push(p);
    }
    // Recompute budget/cost for merged ids by fetching estimates, invoices, and expenses
    const [estimatesData, invoicesData, expensesData] = await Promise.all([
      cachedFetchJson('/api/estimates'),
      cachedFetchJson('/api/invoices'),
      cachedFetchJson('/api/expenses')
    ]);
    const estimates = Array.isArray(estimatesData) ? estimatesData : (estimatesData.estimates || []);
    const invoices = Array.isArray(invoicesData) ? invoicesData : (invoicesData.invoices || []);
    const expenses = Array.isArray(expensesData) ? expensesData : (expensesData.expenses || []);
    // Reuse persisted totals maps
    window._projectsTotals = window._projectsTotals || { budgetMap: {}, costMap: {} };
    const budgetMap = window._projectsTotals.budgetMap; const costMap = window._projectsTotals.costMap;
    const projectIds = new Set(merged.map(p => String(p._id||p.id||p.projectId)));
    projectIds.forEach(pid => { budgetMap[pid] = 0; costMap[pid] = 0; });
    // Sum budgets from estimates
    estimates.forEach(est => {
      const pid = typeof est.projectId === 'object' && est.projectId?._id ? est.projectId._id : est.projectId;
      const spid = String(pid||'');
      if (spid && budgetMap.hasOwnProperty(spid)) {
        let estTotal = 0;
        if (Array.isArray(est.lineItems)) {
          est.lineItems.forEach(cat => {
            if (Array.isArray(cat.items)) {
              cat.items.forEach(item => {
                estTotal += (typeof item.total === 'number') ? item.total : (typeof item.amount === 'number' ? item.amount : 0);
              });
            }
          });
        }
        budgetMap[spid] += estTotal;
      }
    });
    // Sum costs to date from approved and paid invoices
    invoices.forEach(inv => {
      if (['approved', 'paid'].includes(String(inv.status).toLowerCase())) {
        getInvoiceLineAssignments(inv).forEach(li => {
          const spid = String(li.projectId || '');
          if (spid && costMap.hasOwnProperty(spid)) {
            costMap[spid] += (typeof li.total === 'number') ? li.total : ((li.quantity || 0) * (li.unitPrice || 0));
          }
        });
      }
    });
    // Sum assigned expense line items for each project
    expenses.forEach(exp => {
      getExpenseLineAssignments(exp).forEach(li => {
        const spid = String(li.projectId || '');
        if (spid && costMap.hasOwnProperty(spid)) {
          costMap[spid] += li.amount || 0;
        }
      });
    });
    window._projectsData = merged.map(p=>({
      _id: p._id || p.id || p.projectId,
      name: p.name || p.projectName || 'Untitled Project',
      address: p.address || p.location || '',
      budget: budgetMap[String(p._id||p.id||p.projectId)] || 0,
      costsToDate: costMap[String(p._id||p.id||p.projectId)] || 0,
      status: (tab === 'completed'
               ? 'completed'
               : (String(p.status||'').toLowerCase().includes('complete') ? 'completed' : 'in-progress'))
    }));
    renderJobsTable(window._projectsData, tab);
  } catch (e) {
    console.warn('Failed to refresh jobs by tab', e);
  } finally {
    hideJobsLoadingSpinner();
  }
}

// Render jobs table rows based on search input
function renderJobsTable(projectsData, statusFilter) {
  const tbody = document.getElementById('jobs-projects-tbody');
  if (!tbody) return;
  const input = document.getElementById('jobsSearchBar');
  const q = ((input?.value) || '').toLowerCase();
  const fmt = (n)=> `$${Number(n||0).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})}`;
  let filtered = (projectsData||[]).filter(p => {
    if (!q) return true;
    const fields = [p.name, p._id, p.address];
    return fields.some(f => String(f||'').toLowerCase().includes(q));
  });
  if (statusFilter && statusFilter!== 'all') {
    filtered = filtered.filter(p => (p.status || 'in-progress') === statusFilter);
  }
  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="5" style="padding:16px;text-align:center;color:#64748b;">No jobs match your search.</td></tr>`;
    return;
  }
  tbody.innerHTML = filtered.map(p => {
    const remaining = (p.budget||0) - (p.costsToDate||0);
    const safeName = String(p.name||'Untitled Project').replace(/'/g, "&#39;");
    return `<tr style="border-bottom:1px solid #e5e7eb;">
      <td style="padding:12px 16px;">
        <a href="#" style="color:var(--brand-accent);font-weight:600;text-decoration:none;" onclick="showProjectDetails('${p._id}', '${safeName}'); return false;">${safeName}</a>
      </td>
      <td style="padding:12px 16px;text-align:right;">${fmt(p.budget)}</td>
      <td style="padding:12px 16px;text-align:right;">${fmt(p.costsToDate)}</td>
      <td style="padding:12px 16px;text-align:right;">${fmt(remaining)}</td>
      <td style="padding:12px 16px;text-align:center;">
        <button class="btn-primary" style="padding:7px 16px;font-size:13px;" onclick="showProjectDetails('${p._id}', '${safeName}')">View Details</button>
      </td>
    </tr>`;
  }).join('');
}

// Show project details with line items, categories, budget, actual cost, and budget remaining
async function showProjectDetails(projectId, projectName) {
  const jobsSection = document.getElementById('section-jobs');
  if (!jobsSection) return;
  jobsSection.innerHTML = '';

  // Back arrow and filter section
  const filterDiv = document.createElement('div');
  filterDiv.className = 'project-filter-bar';
  filterDiv.innerHTML = `
    <div class="filter-controls">
      <span id="back-to-jobs" class="back-arrow" title="Back to Jobs">&#8592;</span>
      <label>Category: <select id="lineitem-category-filter"><option value="">All</option></select></label>
      <label style="margin-left:16px;">Line Item: <input id="lineitem-name-filter" type="text" placeholder="Search line item" /></label>
    </div>
  `;
  jobsSection.appendChild(filterDiv);

  // Table container
  const tableDiv = document.createElement('div');
  tableDiv.className = 'project-details-table-scroll';
  tableDiv.style.maxHeight = '580px';
  tableDiv.style.overflowY = 'auto';
  tableDiv.style.background = '#fff';
  tableDiv.style.borderRadius = '10px';
  tableDiv.style.boxShadow = '0 2px 8px rgba(0,0,0,0.04)';
  tableDiv.innerHTML = `<h2 style="margin-bottom:10px;">${projectName} - Details</h2>
    <table class="sticky-footer-table" style="width:100%;border-collapse:collapse;">
      <thead style="background:#f1f5f9;">
        <tr>
          <th style="padding:14px 16px;">Line Item</th>
          <th style="padding:14px 16px;">Category</th>
          <th style="padding:14px 16px;text-align:right;">Budget</th>
          <th style="padding:14px 16px;text-align:right;">Actual Cost to Date</th>
          <th style="padding:14px 16px;text-align:right;">Material Cost to Date</th>
          <th style="padding:14px 16px;text-align:right;">Labor Cost to Date</th>
          <th style="padding:14px 16px;text-align:right;">Budget Remaining</th>
        </tr>
      </thead>
      <tbody id="project-details-tbody"></tbody>
      <tfoot>
        <tr class="sticky-tfoot-row">
          <td colspan="2" style="font-weight:bold;text-align:right;padding:14px 16px;background:#f1f5f9;border-top:2px solid #e5e7eb;">Totals:</td>
          <td id="totals-budget" style="font-weight:bold;text-align:right;padding:14px 16px;background:#f1f5f9;border-top:2px solid #e5e7eb;">$0.00</td>
          <td id="totals-actual" style="font-weight:bold;text-align:right;padding:14px 16px;background:#f1f5f9;border-top:2px solid #e5e7eb;">$0.00</td>
          <td id="totals-material" style="font-weight:bold;text-align:right;padding:14px 16px;background:#f1f5f9;border-top:2px solid #e5e7eb;">$0.00</td>
          <td id="totals-labor" style="font-weight:bold;text-align:right;padding:14px 16px;background:#f1f5f9;border-top:2px solid #e5e7eb;">$0.00</td>
          <td id="totals-remaining" style="font-weight:bold;text-align:right;padding:14px 16px;background:#f1f5f9;border-top:2px solid #e5e7eb;">$0.00</td>
        </tr>
      </tfoot>
    </table>
    <style>
      .sticky-footer-table tfoot tr.sticky-tfoot-row {
        position: sticky;
        bottom: 0;
        background: #f1f5f9;
        z-index: 2;
        display: table-row;
        border-top: 2px solid #e5e7eb;
      }
      .project-details-table-scroll {
        max-height: 480px;
        overflow-y: auto;
        background: #fff;
        border-radius: 10px;
        box-shadow: 0 2px 8px rgba(0,0,0,0.04);
        padding-bottom: 0;
      }
      .sticky-footer-table {
        width: 100%;
        border-collapse: collapse;
      }
  </style>`;
  jobsSection.appendChild(tableDiv);

  // Back arrow event
  document.getElementById('back-to-jobs').onclick = function() {
    jobsSection.innerHTML = '';
    hideJobsLoadingSpinner();
    loadAllProjects();
  };

  // Fetch estimates, expenses, and invoices for the project
  let estimates = [], expenses = [], invoices = [], vendors = [];
  try {
    const [estRes, expRes, invRes, vendorRes] = await Promise.all([
      fetch(`/api/estimates?projectId=${projectId}`),
      fetch(`/api/expenses?projectId=${projectId}`),
      fetch(`/api/invoices?projectId=${projectId}`),
      fetch('/api/vendors')
    ]);
    if (estRes.ok) {
      const estData = await estRes.json();
      estimates = estData.estimates || [];
    }
    if (expRes.ok) {
      const expData = await expRes.json();
      expenses = expData.expenses || [];
    }
    if (invRes.ok) {
      const invData = await invRes.json();
      invoices = invData.invoices || [];
    }
    if (vendorRes.ok) {
      const vendorData = await vendorRes.json();
      vendors = Array.isArray(vendorData) ? vendorData : (vendorData.vendors || []);
    }
  } catch {}

  const vendorNameById = new Map((vendors || []).map(v => [String(v._id || v.id || ''), v.name || v.vendorName || '']));

  // Flatten all line items from all estimates
  let lineItems = [];
  let categoriesSet = new Set();
  estimates.forEach(est => {
    if (Array.isArray(est.lineItems)) {
      est.lineItems.forEach(cat => {
        if (Array.isArray(cat.items)) {
          cat.items.forEach(item => {
            const budget = (typeof item.total === 'number') ? item.total : (typeof item.amount === 'number' ? item.amount : 0);
            const itemId = item.itemId || item._id || item.id || '';
            lineItems.push({
              name: item.name,
              costCode: item.costCode,
              category: cat.category || '',
              budget: budget,
              itemId
            });
            if (cat.category) categoriesSet.add(cat.category);
          });
        }
      });
    }
  });

  lineItems.push({ name: 'Material', costCode: '', category: 'Project allocation', budget: 0, itemId: 'material' });
  categoriesSet.add('Project allocation');

  // Fill category filter
  const catFilter = document.getElementById('lineitem-category-filter');
  if (catFilter) {
    categoriesSet.forEach(cat => {
      const opt = document.createElement('option');
      opt.value = cat;
      opt.textContent = cat;
      catFilter.appendChild(opt);
    });
  }


  // Helper to get actual cost for a line item (sum of bills + expenses)
  function getActualCost(itemId) {
    return getLaborCost(itemId) + getMaterialCost(itemId);
  }

  function getInvoiceLineAssignmentsForItem(invoicesList, itemId) {
    return (invoicesList || [])
      .flatMap(inv => getInvoiceLineAssignments(inv).map(lineItem => ({
        invoice: inv,
        ...lineItem
      })))
      .filter(li => String(li.itemId || li.lineItemId || '') === String(itemId) && String(li.projectId || '') === String(projectId));
  }

  // Helper to get material cost (expenses only)
  function getMaterialCost(itemId) {
    return getExpenseLineAssignmentsForItem(expenses, itemId).reduce((sum, e) => sum + (e.amount || 0), 0);
  }

  // Helper to get labor cost (bills only)
  function getLaborCost(itemId) {
    return getInvoiceLineAssignmentsForItem(invoices, itemId).reduce((sum, li) => {
      const lineTotal = Number(li.total);
      if (Number.isFinite(lineTotal) && lineTotal > 0) return sum + lineTotal;
      const quantity = Number(li.quantity) || 0;
      const unitPrice = Number(li.unitPrice) || 0;
      return sum + (quantity * unitPrice);
    }, 0);
  }

  function getExpenseLineAssignmentsForItem(expensesList, itemId) {
    return (expensesList || [])
      .flatMap(exp => getExpenseLineAssignments(exp))
      .filter(li => String(li.projectId) === String(projectId)
        && String(li.allocation === 'material' ? 'material' : li.itemId) === String(itemId));
  }

  // Helper to get actual cost details for a line item (bills + expenses)
  function getActualCostDetails(itemId) {
    const bills = [];
    getInvoiceLineAssignmentsForItem(invoices, itemId).forEach(li => {
      const inv = li.invoice || {};
      const rawVendor = inv.vendorId;
      const vendorKey = typeof rawVendor === 'object' ? String(rawVendor._id || rawVendor.id || '') : String(rawVendor || '');
      bills.push({
        type: 'Bill',
        source: inv.invoiceNumber || inv._id,
        linkId: inv.invoiceNumber || inv._id,
        vendor: (typeof rawVendor === 'object' ? rawVendor.name : '') || vendorNameById.get(vendorKey) || inv.header?.companyName || rawVendor || '',
        status: inv.status || 'Billed',
        date: inv.date || inv.createdAt,
        description: li.description || '',
        amount: Number(li.total) || ((Number(li.quantity) || 0) * (Number(li.unitPrice) || 0)) || 0
      });
    });
    const exp = getExpenseLineAssignmentsForItem(expenses, itemId).map(li => ({
      type: 'Expense',
      source: li.expense?._id,
      linkId: li.expense?._id,
      vendor: li.expense?.vendor || '',
      status: li.expense?.status || 'Expense',
      date: li.expense?.date,
      description: li.description || '',
      amount: li.amount || 0
    }));
    return bills.concat(exp);
  }
  window.getActualCostDetails = getActualCostDetails;
  window.openCostDetailsEntry = function(type, linkId) {
    if (!linkId) return;
    closeCostDetailsModal();
    if (type === 'Bill') {
      showSection('bills');
      setTimeout(() => openInvoiceModal(linkId), 0);
      return;
    }
    if (type === 'Expense') {
      showSection('expenses');
      setTimeout(() => openExpenseFromRow(linkId), 0);
    }
  };

  // Modal for cost details
function showCostDetailsModal(itemName, details) {
  let modal = document.getElementById('cost-details-modal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'cost-details-modal';
    modal.className = 'modal';
    modal.innerHTML = `
      <div class="modal-content" style="max-width:1000px;">
        <div class="modal-close"><button onclick="closeCostDetailsModal()">x</button></div>
        <div id="cost-details-content"></div>
      </div>
    `;
    document.body.appendChild(modal);
    modal.addEventListener('click', event => {
      if (event.target === modal) closeCostDetailsModal();
    });
    const closeBtn = modal.querySelector('.modal-close button');
    closeBtn?.addEventListener('click', event => {
      event.preventDefault();
      closeCostDetailsModal();
    });
  }
  const content = modal.querySelector('#cost-details-content');
  // Calculate total amount
  const totalAmount = details.reduce((sum, d) => sum + (d.amount || 0), 0);
  content.innerHTML = `
    <h3 style="margin-bottom:12px;">Cost Details for <span style="color:var(--brand-accent);">${itemName}</span></h3>
    <table style="width:100%;border-collapse:collapse;">
      <thead>
        <tr style="background:#f1f5f9;">
          <th style="padding:10px 8px;">Reference</th>
          <th style="padding:10px 8px;">Vendor / Subcontractor</th>
          <th style="padding:10px 8px;">Status</th>
          <th style="padding:10px 8px;">Type</th>
          <th style="padding:10px 8px;text-align:right;">Amount</th>
          <th style="padding:10px 8px;">Date</th>
        </tr>
      </thead>
      <tbody>
        ${details.length ? details.map(d => `
          <tr ${d.linkId ? `onclick="openCostDetailsEntry('${d.type}', '${String(d.linkId).replace(/'/g, "\\'")}')" style="cursor:pointer;"` : ''}>
            <td style="padding:8px 6px;color:${d.linkId ? 'var(--brand-accent)' : '#334155'};font-weight:${d.linkId ? '600' : '400'};text-decoration:${d.linkId ? 'underline' : 'none'};">${d.source || ''}</td>
            <td style="padding:8px 6px;">${d.vendor || ''}</td>
            <td style="padding:8px 6px;">${d.status || (d.type === 'Bill' ? 'Billed' : 'Expense')}</td>
            <td style="padding:8px 6px;">${d.type}</td>
            <td style="padding:8px 6px;text-align:right;">$${(d.amount || 0).toLocaleString(undefined, {minimumFractionDigits:2, maximumFractionDigits:2})}</td>
            <td style="padding:8px 6px;">${d.date ? new Date(d.date).toLocaleDateString() : ''}</td>
          </tr>
        `).join('') : `<tr><td colspan="6" style="text-align:center;padding:18px;color:#64748b;">No costs found for this line item.</td></tr>`}
      </tbody>
      <tfoot>
        <tr style="background:#f1f5f9;font-weight:bold;">
          <td colspan="4" style="text-align:right;padding:10px 8px;">Total:</td>
          <td style="padding:10px 8px;text-align:right;">$${totalAmount.toLocaleString(undefined, {minimumFractionDigits:2, maximumFractionDigits:2})}</td>
          <td></td>
        </tr>
      </tfoot>
    </table>
  `;
  modal.style.display = "block";
  modal.classList.add("show");
}
window.showCostDetailsModal = showCostDetailsModal;

  function closeCostDetailsModal() {
    const modal = document.getElementById('cost-details-modal');
    if (modal) {
      modal.classList.remove("show");
      modal.style.display = "none";
    }
  }
  window.closeCostDetailsModal = closeCostDetailsModal;

  // Render table rows and update sticky totals bar
  function renderTable() {
    const nameFilter = document.getElementById('lineitem-name-filter').value.toLowerCase();
    const catValue = document.getElementById('lineitem-category-filter').value;
    const tbody = document.getElementById('project-details-tbody');
    tbody.innerHTML = '';
    let filtered = lineItems.filter(li => {
      return (!catValue || li.category === catValue) && (!nameFilter || li.name.toLowerCase().includes(nameFilter));
    });
    let totalBudget = 0, totalActual = 0, totalMaterial = 0, totalLabor = 0, totalRemaining = 0;
    filtered.forEach(li => {
      const actual = getActualCost(li.itemId);
      const material = getMaterialCost(li.itemId);
      const labor = getLaborCost(li.itemId);
      const remaining = li.budget - actual;
      totalBudget += li.budget;
      totalActual += actual;
      totalMaterial += material;
      totalLabor += labor;
      totalRemaining += remaining;
      tbody.innerHTML += `
        <tr>
          <td style="padding:12px 16px;">${li.name}</td>
          <td style="padding:12px 16px;">${li.category}</td>
          <td style="padding:12px 16px;text-align:right;">$${li.budget.toLocaleString(undefined, {minimumFractionDigits:2, maximumFractionDigits:2})}</td>
          <td style="padding:12px 16px;text-align:right;cursor:pointer;color:var(--brand-accent);font-weight:600;text-decoration:underline;" onclick="showCostDetailsModal('${li.name.replace(/'/g, "\\'")}', getActualCostDetails('${li.itemId}'))">$${actual.toLocaleString(undefined, {minimumFractionDigits:2, maximumFractionDigits:2})}</td>
          <td style="padding:12px 16px;text-align:right;">$${material.toLocaleString(undefined, {minimumFractionDigits:2, maximumFractionDigits:2})}</td>
          <td style="padding:12px 16px;text-align:right;">$${labor.toLocaleString(undefined, {minimumFractionDigits:2, maximumFractionDigits:2})}</td>
          <td style="padding:12px 16px;text-align:right;">$${remaining.toLocaleString(undefined, {minimumFractionDigits:2, maximumFractionDigits:2})}</td>
        </tr>`;
    });
    document.getElementById('totals-budget').textContent = `$${totalBudget.toLocaleString(undefined, {minimumFractionDigits:2, maximumFractionDigits:2})}`;
    document.getElementById('totals-actual').textContent = `$${totalActual.toLocaleString(undefined, {minimumFractionDigits:2, maximumFractionDigits:2})}`;
    document.getElementById('totals-material').textContent = `$${totalMaterial.toLocaleString(undefined, {minimumFractionDigits:2, maximumFractionDigits:2})}`;
    document.getElementById('totals-labor').textContent = `$${totalLabor.toLocaleString(undefined, {minimumFractionDigits:2, maximumFractionDigits:2})}`;
    document.getElementById('totals-remaining').textContent = `$${totalRemaining.toLocaleString(undefined, {minimumFractionDigits:2, maximumFractionDigits:2})}`;
  }

  renderTable();
  document.getElementById('lineitem-category-filter').addEventListener('change', renderTable);
  document.getElementById('lineitem-name-filter').addEventListener('input', renderTable);
}



