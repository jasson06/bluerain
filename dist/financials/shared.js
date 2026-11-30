/* Financials source segment 0. */

// TTL-based in-memory JSON cache to speed up tab switches
window._pfCache = window._pfCache || { store: {}, ttlMs: 90000 };
function cachedFetchJson(url, ttlMs) {
  const now = Date.now();
  const ttl = typeof ttlMs === 'number' ? ttlMs : (window._pfCache.ttlMs || 90000);
  const entry = window._pfCache.store[url];
  if (entry && (now - entry.time) < ttl && entry.data) {
    return Promise.resolve(entry.data);
  }
  // Timeout-safe fetch with AbortController (10s)
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), 10000);
  return fetch(url, { signal: controller.signal }).then(r => {
    clearTimeout(t);
    if (!r.ok) throw new Error('Network error ' + r.status + ' for ' + url);
    return r.json();
  }).then(json => {
    window._pfCache.store[url] = { data: json, time: now };
    return json;
  });
}
    
    const projectId = new URLSearchParams(window.location.search).get("projectId");

    // Unified projects fetch: merges all categories into one list
    async function fetchAllProjects() {
      try {
        const responses = await Promise.all([
          fetch('/api/projects').then(r => r.ok ? r.json() : []),
          fetch('/api/on-market-projects').then(r => r.ok ? r.json() : []),
          fetch('/api/upcoming-projects').then(r => r.ok ? r.json() : []),
          fetch('/api/completed-projects').then(r => r.ok ? r.json() : [])
        ]);

        // Normalize each response to array
        const arrays = responses.map(resp => {
          if (!resp) return [];
          if (Array.isArray(resp)) return resp;
          if (resp.projects && Array.isArray(resp.projects)) return resp.projects;
          return [];
        });

        // Merge and de-duplicate by _id or id
        const all = [].concat(...arrays);
        const seen = new Set();
        const merged = [];
        for (const p of all) {
          const key = p._id || p.id || p.projectId || p.name;
          if (!key || seen.has(key)) continue;
          seen.add(key);
          merged.push(p);
        }
        return merged;
      } catch (e) {
        console.error('Failed to fetch projects:', e);
        return [];
      }
    }
  
    function showToast(msg, duration = 3000, options = {}) {
  const container = document.getElementById('toast-container');
  if (!container) return null;
  if (!window.__activeToasts) window.__activeToasts = {};

  const closeToast = toast => {
    if (!toast || toast.dataset.closing === '1') return;
    toast.dataset.closing = '1';
    if (toast.__timer) clearTimeout(toast.__timer);
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(-10px)';
    setTimeout(() => {
      if (toast.__key && window.__activeToasts?.[toast.__key] === toast) {
        delete window.__activeToasts[toast.__key];
      }
      toast.remove();
    }, 250);
  };

  let clean = String(msg || '').replace(/[^\x00-\x7F]+/g, '').trim();
  if (!clean) clean = 'Done';
  let type = options.type || 'info';
  if (!options.type) {
    if (/^(saved|updated|submitted|approved|deleted|success|bill added|expense saved|expense updated|file uploaded|email configuration saved)/i.test(clean)) type = 'success';
    if (/^(error|failed|could not)/i.test(clean)) type = 'error';
    if (/^(warning|please|no items|receipt reference not found)/i.test(clean)) type = 'warning';
  }
  const labels = { success: 'Success', error: 'Error', warning: 'Warning', info: 'Info' };
  const colors = {
    success: { bg: 'var(--brand-soft)', border: 'var(--brand-border)', color: 'var(--brand-hover)' },
    error: { bg: '#fdecec', border: '#f4b8b2', color: '#b42318' },
    warning: { bg: '#fff4e5', border: '#ffd9a3', color: '#a15c08' },
    info: { bg: '#e9f2fb', border: '#bfd8ee', color: '#255e9b' }
  };
  const c = colors[type] || colors.info;
  let toast = options.key ? window.__activeToasts[options.key] : null;

  if (!toast) {
    toast = document.createElement('div');
    toast.className = 'toast';
    toast.style = `background:${c.bg};color:${c.color};border:1px solid ${c.border};padding:12px 16px;border-radius:8px;box-shadow:0 12px 28px rgba(15,23,42,.12);font-size:14px;min-width:220px;max-width:420px;pointer-events:auto;display:flex;gap:10px;align-items:flex-start;font-weight:500;animation:toastIn .24s ease both;transition:opacity .2s, transform .2s;`;
    container.appendChild(toast);
    if (options.key) {
      toast.__key = options.key;
      window.__activeToasts[options.key] = toast;
    }
  } else {
    if (toast.__timer) clearTimeout(toast.__timer);
    toast.dataset.closing = '0';
    toast.style.background = c.bg;
    toast.style.color = c.color;
    toast.style.border = `1px solid ${c.border}`;
    toast.style.opacity = '1';
    toast.style.transform = 'translateY(0)';
  }

  toast.innerHTML = `<strong style="font-size:12px;text-transform:uppercase;letter-spacing:.04em;">${labels[type] || labels.info}</strong><span>${clean.replace(/^Error:\s*Error:\s*/i, 'Error: ')}</span>`;

  if (!options.persist) {
    toast.__timer = setTimeout(() => closeToast(toast), duration || 3200);
  }

  if (!document.getElementById('toast-anim-style')) {
    const style = document.createElement('style');
    style.id = 'toast-anim-style';
    style.textContent = '@keyframes toastIn{from{opacity:0;transform:translateY(12px);}to{opacity:1;transform:translateY(0);}}';
    document.head.appendChild(style);
  }

  return {
    close: () => closeToast(toast),
    element: toast
  };
}

    function showLoader(show = true) {
      document.getElementById("loader").style.display = show ? "flex" : "none";
    }

function hideJobsLoadingSpinner() {
  document.querySelectorAll('#jobs-loading-spinner').forEach(spinner => {
    spinner.style.display = 'none';
  });
  document.querySelectorAll('#jobs-section-loader').forEach(loader => {
    loader.remove();
  });
}

function refreshFinancialSections(options = {}) {
  if (window._pfCache && window._pfCache.store) {
    window._pfCache.store = {};
  }
  let billsRefresh;
  if (typeof window.rerenderBillsCurrentTab === 'function') {
    billsRefresh = window.rerenderBillsCurrentTab();
  }
  const expensesTab = options.expensesTab || document.querySelector('.expenses-tab.active')?.dataset.tab;
  if (expensesTab) {
    showExpensesTab(expensesTab);
  }
  return billsRefresh;
}
/* Financials source segment 2. */


function getFlowPaginationState(key) {
  if (!window.__flowPaginationState) window.__flowPaginationState = {};
  if (!window.__flowPaginationState[key]) {
    window.__flowPaginationState[key] = { page: 1, pageSize: 10 };
  }
  return window.__flowPaginationState[key];
}

function paginateFlowRows(rows, key) {
  const state = getFlowPaginationState(key);
  const pageSize = Number(state.pageSize) || 10;
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize) || 1);
  if (state.page > totalPages) state.page = totalPages;
  if (state.page < 1) state.page = 1;
  const start = (state.page - 1) * pageSize;
  return {
    pageRows: rows.slice(start, start + pageSize),
    totalPages,
    totalCount: rows.length,
    page: state.page,
    pageSize
  };
}

function renderFlowPaginationControls(containerId, key, totalCount, rerender) {
  const container = document.getElementById(containerId);
  if (!container) return;
  const state = getFlowPaginationState(key);
  const pageSize = Number(state.pageSize) || 10;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize) || 1);
  if (state.page > totalPages) state.page = totalPages;
  container.innerHTML = `
    <div class="flow-pagination-page-size">
      <span>Rows</span>
      <select data-role="page-size" aria-label="Page size">
        <option value="10" ${pageSize === 10 ? 'selected' : ''}>10</option>
        <option value="25" ${pageSize === 25 ? 'selected' : ''}>25</option>
        <option value="50" ${pageSize === 50 ? 'selected' : ''}>50</option>
      </select>
    </div>
    <div class="flow-pagination-nav">
      <button type="button" class="flow-pagination-btn" data-role="prev" aria-label="Previous page" ${state.page <= 1 ? 'disabled' : ''}><i class="fas fa-chevron-left"></i></button>
      <span class="flow-pagination-indicator">Page ${state.page} of ${totalPages}</span>
      <button type="button" class="flow-pagination-btn" data-role="next" aria-label="Next page" ${state.page >= totalPages ? 'disabled' : ''}><i class="fas fa-chevron-right"></i></button>
    </div>
  `;
  const pageSizeSelect = container.querySelector('[data-role="page-size"]');
  const prevBtn = container.querySelector('[data-role="prev"]');
  const nextBtn = container.querySelector('[data-role="next"]');
  pageSizeSelect?.addEventListener('change', () => {
    state.pageSize = Number(pageSizeSelect.value) || 10;
    state.page = 1;
    rerender();
  });
  prevBtn?.addEventListener('click', () => {
    if (state.page <= 1) return;
    state.page -= 1;
    rerender();
  });
  nextBtn?.addEventListener('click', () => {
    if (state.page >= totalPages) return;
    state.page += 1;
    rerender();
  });
}

function getInvoiceLineAssignments(invoice) {
  const lineItems = Array.isArray(invoice?.lineItems) ? invoice.lineItems : [];
  const normalizeId = value => {
    if (!value) return '';
    if (typeof value === 'object') return String(value._id || value.id || value.projectId || value.itemId || '');
    return String(value);
  };
  const invoiceProjectId = normalizeId(invoice?.projectId);
  return lineItems.map(item => ({
    allocation: item?.allocation,
    projectId: normalizeId(item?.projectId) || invoiceProjectId,
    estimateId: normalizeId(item?.estimateId || item?.item?.estimateId),
    itemId: normalizeId(item?.itemId || item?.lineItemId || item?.item?.itemId),
    lineItemId: normalizeId(item?.lineItemId || item?.itemId || item?.item?.itemId),
    total: Number(item?.total) || 0,
    quantity: Number(item?.quantity) || 0,
    unitPrice: Number(item?.unitPrice) || 0,
    description: item?.description || '',
    name: item?.name || item?.description || ''
  }));
}

function isInvoiceReadyForApproval(invoice) {
  const assignments = getInvoiceLineAssignments(invoice);
  return assignments.length > 0 && assignments.every(item => item.projectId && item.estimateId && item.itemId);
}

// Builds the "Line Items" cell for bills tables: count badge with a warning
// when any line item is missing its project/estimate/item link, plus a hover
// tooltip listing the linked line items.
function buildBillLineItemsCellHtml(invoice, emptyMessage = 'No line items on this bill.', allowProjectAllocation = false) {
  const esc = value => String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
  const assignments = getInvoiceLineAssignments(invoice);
  const isLinked = item => !!(item.projectId && ((allowProjectAllocation && item.allocation === 'material') || (item.estimateId && item.itemId)));
  const missingCount = assignments.filter(item => !isLinked(item)).length;
  const warn = !assignments.length || missingCount > 0;
  const fmtAmount = value => {
    const num = Number(value);
    return Number.isFinite(num) && num !== 0 ? `$${num.toFixed(2)}` : '';
  };
  let tipHtml = '';
  if (!assignments.length) {
    tipHtml = `<div class="bill-li-tip-empty"><i class="fas fa-exclamation-triangle"></i> ${esc(emptyMessage)}</div>`;
  } else {
    const header = warn
      ? `<div class="bill-li-tip-head warn"><i class="fas fa-exclamation-triangle"></i> ${missingCount} of ${assignments.length} line item(s) missing project/estimate link</div>`
      : `<div class="bill-li-tip-head ok"><i class="fas fa-check-circle"></i> All ${assignments.length} line item(s) linked</div>`;
    const rows = assignments.map(item => {
      const linked = isLinked(item);
      const icon = linked
        ? '<i class="fas fa-check-circle" style="color:#16a34a;"></i>'
        : '<i class="fas fa-exclamation-triangle" style="color:#d97706;"></i>';
      const note = linked ? '' : '<span style="color:#b45309;font-weight:600;"> — not linked</span>';
      const amount = fmtAmount(item.total || (item.quantity * item.unitPrice));
      return `<li>${icon}<span class="bill-li-tip-name">${esc(item.name || item.description || 'Line item')}${note}</span><span class="bill-li-tip-amt">${amount}</span></li>`;
    }).join('');
    tipHtml = `${header}<ul class="bill-li-tip-list">${rows}</ul>`;
  }
  const badgeIcon = warn ? '<i class="fas fa-exclamation-triangle"></i>' : '<i class="fas fa-list-ul"></i>';
  const label = assignments.length ? String(assignments.length) : 'None';
  return `<span class="bill-li-badge${warn ? ' warn' : ''}" tabindex="0" data-bill-li-tip="${esc(tipHtml)}" onmouseenter="showBillLineItemsTooltip(this)" onmouseleave="scheduleBillLineItemsTooltipHide()" onfocus="showBillLineItemsTooltip(this)" onblur="scheduleBillLineItemsTooltipHide()">${badgeIcon} ${label}</span>`;
}

function getExpenseDisplayLineItems(expense) {
  const rows = Array.isArray(expense.lineItems) && expense.lineItems.length
    ? expense.lineItems
    : (expense.item ? [{ ...expense.item, amount: expense.amount, description: expense.description }] : []);
  return getInvoiceLineAssignments({
    ...expense,
    lineItems: rows.map(item => ({
      ...item,
      allocation: item.allocation || item.item?.allocation,
      estimateId: item.allocation === 'material' ? '' : item.estimateId || item.item?.estimateId,
      itemId: item.allocation === 'material' ? '' : item.itemId || item.lineItemId || item.item?.itemId,
      name: item.allocation === 'material' ? `Material: ${item.description || item.name || 'Receipt item'}` : item.name || item.item?.name || expense.item?.name || item.description,
      total: item.amount ?? item.total ?? 0
    }))
  });
}

let billLineItemsTooltipHideTimer;

function cancelBillLineItemsTooltipHide() {
  clearTimeout(billLineItemsTooltipHideTimer);
}

function scheduleBillLineItemsTooltipHide() {
  cancelBillLineItemsTooltipHide();
  billLineItemsTooltipHideTimer = setTimeout(hideBillLineItemsTooltip, 200);
}

function handleBillLineItemsTooltipScroll(event) {
  const tip = document.getElementById('bill-li-tooltip');
  if (tip && !tip.contains(event.target)) hideBillLineItemsTooltip();
}

function showBillLineItemsTooltip(el) {
  hideBillLineItemsTooltip();
  const html = el.getAttribute('data-bill-li-tip');
  if (!html) return;
  const tip = document.createElement('div');
  tip.className = 'bill-li-tooltip';
  tip.id = 'bill-li-tooltip';
  tip.setAttribute('role', 'tooltip');
  tip.onmouseenter = cancelBillLineItemsTooltipHide;
  tip.onmouseleave = scheduleBillLineItemsTooltipHide;
  tip.innerHTML = html;
  document.body.appendChild(tip);
  const rect = el.getBoundingClientRect();
  const tipRect = tip.getBoundingClientRect();
  let left = rect.left;
  let top = rect.bottom + 8;
  if (left + tipRect.width > window.innerWidth - 12) left = window.innerWidth - tipRect.width - 12;
  if (top + tipRect.height > window.innerHeight - 12) top = rect.top - tipRect.height - 8;
  tip.style.left = `${Math.max(8, left)}px`;
  tip.style.top = `${Math.max(8, top)}px`;
  window.addEventListener('scroll', handleBillLineItemsTooltipScroll, true);
}

function hideBillLineItemsTooltip() {
  cancelBillLineItemsTooltipHide();
  window.removeEventListener('scroll', handleBillLineItemsTooltipScroll, true);
  document.getElementById('bill-li-tooltip')?.remove();
}

function syncInvoiceReadyStatus(invoiceId, nextStatus) {
  if (!invoiceId || !nextStatus) return;
  if (!window.__invoiceStatusSyncing) window.__invoiceStatusSyncing = new Set();
  if (window.__invoiceStatusSyncing.has(invoiceId)) return;
  window.__invoiceStatusSyncing.add(invoiceId);
  fetch(`/api/invoices/${invoiceId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: nextStatus })
  }).catch(err => console.warn('Failed to sync invoice status', err))
    .finally(() => window.__invoiceStatusSyncing.delete(invoiceId));
}

function getInvoiceProjectDisplay(invoice, projectCache, idOf, looksLikeObjectId) {
  const projectIds = Array.from(new Set(getInvoiceLineAssignments(invoice).map(item => idOf(item.projectId)).filter(Boolean)));
  if (projectIds.length) {
    return formatCompactProjectDisplay(projectIds.map(id => projectCache[id] || (looksLikeObjectId(id) ? '' : id)).filter(Boolean));
  }
  const projectId = invoice?.projectId;
  const id = idOf(projectId);
  if (projectId && typeof projectId === 'object') {
    return formatCompactProjectDisplay([projectId.name || projectId.projectName || projectCache[id] || ''].filter(Boolean));
  }
  return formatCompactProjectDisplay([projectCache[id] || (looksLikeObjectId(id) ? '' : id)].filter(Boolean));
}

function formatCompactProjectDisplay(projectNames) {
  const uniqueNames = Array.from(new Set((projectNames || []).map(name => String(name || '').trim()).filter(Boolean)));
  if (!uniqueNames.length) return '';
  const escapeText = value => String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
  const primary = escapeText(uniqueNames[0]);
  if (uniqueNames.length === 1) return primary;
  const rows = uniqueNames.map(name =>
    `<li><i class="fas fa-project-diagram" aria-hidden="true"></i><span class="bill-li-tip-name">${escapeText(name)}</span></li>`
  ).join('');
  const tipHtml = `<div class="bill-li-tip-head">${uniqueNames.length} linked projects</div><ul class="bill-li-tip-list">${rows}</ul>`;
  return `<span class="bill-li-badge" tabindex="0" data-bill-li-tip="${escapeText(tipHtml)}" onmouseenter="showBillLineItemsTooltip(this)" onmouseleave="scheduleBillLineItemsTooltipHide()" onfocus="showBillLineItemsTooltip(this)" onblur="scheduleBillLineItemsTooltipHide()">${primary} +${uniqueNames.length - 1}</span>`;
}

function deriveInvoiceReviewUnitCost(lineItem, quantityOverride) {
  const quantity = Number(quantityOverride ?? lineItem?.quantity) || 0;
  const postedLineTotal = Number(lineItem?.total ?? lineItem?.amount);
  if (quantity > 0 && Number.isFinite(postedLineTotal) && postedLineTotal > 0) {
    return postedLineTotal / quantity;
  }
  const laborTotal = Number(lineItem?.laborCost);
  if (quantity > 0 && Number.isFinite(laborTotal) && laborTotal > 0) {
    return laborTotal / quantity;
  }
  return Number(lineItem?.unitPrice) || 0;
}
/* Financials source segment 4. */

  

  

    async function fetchProjectName(projectId) {
  try {
    const res = await fetch(`/api/details/projects/${projectId}`);
    const data = await res.json();
    return data?.project?.name || "N/A";
  } catch (err) {
    console.error("Failed to fetch project name:", err);
    return "N/A";
  }
}


async function loadFinancials() {
  try {
    showLoader(true);
    const projectName = await fetchProjectName(projectId);

    // Fetch data
    const [estimatesRes, invoicesRes, expensesRes] = await Promise.all([
      fetch(`/api/estimates?projectId=${projectId}`),
      fetch(`/api/invoices?projectId=${projectId}`),
      fetch(`/api/expenses?projectId=${projectId}`)
    ]);

    const [{ estimates }, invoicesData, expensesData] = await Promise.all([
      estimatesRes.json(),
      invoicesRes.json(),
      expensesRes.json()
    ]);

    const invoices = Array.isArray(invoicesData) ? invoicesData : invoicesData.invoices || [];
    const expenses = Array.isArray(expensesData) ? expensesData : expensesData.expenses || [];

  } catch (err) {
    console.error("Error loading financials:", err);
    showToast(" Failed to load financial data.");
  } finally {
    showLoader(false);
  }
}
/* Financials source segment 6. */







function setupInlineDetailContainers() {
  const billsSlot = document.getElementById('bills-inline-detail');
  const expensesSlot = document.getElementById('expenses-inline-detail');
  const invoice = document.getElementById('invoice-modal');
  const expense = document.getElementById('expense-modal');
  if (billsSlot && invoice && !billsSlot.contains(invoice)) {
    invoice.classList.add('inline-panel');
    billsSlot.appendChild(invoice);
  }
  if (expensesSlot && expense && !expensesSlot.contains(expense)) {
    expense.classList.add('inline-panel');
    expensesSlot.appendChild(expense);
  }
}

function getInlineDetailConfig(slotId) {
  if (slotId === 'bills-inline-detail') {
    return {
      type: 'bill',
      listId: 'bills-tab-content',
      label: 'Bill',
      ids: window.__billDetailRefs || []
    };
  }
  if (slotId === 'expenses-inline-detail') {
    return {
      type: 'expense',
      listId: 'expenses-tab-content',
      label: 'Expense',
      ids: window.__expenseDetailIds || []
    };
  }
  return { type: '', listId: '', label: 'Record', ids: [] };
}

function renderInlineDetailNav(slot, slotId, panelId, options = {}) {
  const config = getInlineDetailConfig(slotId);
  const ids = Array.isArray(config.ids) ? config.ids.filter(Boolean) : [];
  const id = options.id || '';
  const index = id ? ids.findIndex(item => String(item) === String(id)) : -1;
  const hasJump = index >= 0 && ids.length > 1;
  let nav = slot.querySelector('.inline-detail-nav');
  if (!nav) {
    nav = document.createElement('div');
    nav.className = 'inline-detail-nav';
    slot.insertBefore(nav, slot.firstChild);
  }
  const context = hasJump ? config.label + ' ' + (index + 1) + ' of ' + ids.length : config.label;
  const prevDisabled = !hasJump || index === 0 ? 'disabled' : '';
  const nextDisabled = !hasJump || index === ids.length - 1 ? 'disabled' : '';
  nav.innerHTML =
    '<div class="inline-detail-nav-left">' +
      '<button type="button" class="inline-detail-back" onclick="closeInlineDetailView(\'' + slotId + '\', \'' + panelId + '\')"><i class="fas fa-arrow-left"></i> Back</button>' +
      '<span class="inline-detail-context">' + context + '</span>' +
    '</div>' +
    '<div class="inline-detail-nav-right">' +
      '<button type="button" class="inline-detail-jump" title="Previous ' + config.label.toLowerCase() + '" onclick="jumpInlineDetail(-1)" ' + prevDisabled + '><i class="fas fa-step-backward"></i></button>' +
      '<button type="button" class="inline-detail-jump" title="Next ' + config.label.toLowerCase() + '" onclick="jumpInlineDetail(1)" ' + nextDisabled + '><i class="fas fa-step-forward"></i></button>' +
    '</div>';
  window.__inlineDetailState = { slotId, panelId, type: options.type || config.type, id, index, ids };
}

function showInlineDetail(slotId, panelId, options = {}) {
  setupInlineDetailContainers();
  const slot = document.getElementById(slotId);
  const panel = document.getElementById(panelId);
  if (!slot || !panel) return panel;
  const config = getInlineDetailConfig(slotId);
  if ((options.type || config.type) === 'bill') {
    document.querySelectorAll('.bills-tabs-bar.flow-tabs').forEach(el => {
      if (!Object.prototype.hasOwnProperty.call(el.dataset, 'prevDisplay')) {
        el.dataset.prevDisplay = el.style.display || '';
      }
      el.style.setProperty('display', 'none', 'important');
    });
  }
  if (config.listId) {
    const list = document.getElementById(config.listId);
    if (list) list.style.display = 'none';
  }
  Array.from(slot.querySelectorAll('.inline-panel')).forEach(existing => {
    if (existing.id !== panelId) {
      existing.classList.remove('show');
      existing.style.display = 'none';
    }
  });
  slot.classList.add('has-content');
  panel.classList.add('inline-panel');
  panel.style.display = 'block';
  panel.classList.add('show');
  renderInlineDetailNav(slot, slotId, panelId, options);
  setTimeout(() => slot.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  return panel;
}

function closeInlineDetailView(slotId, panelId) {
  const config = getInlineDetailConfig(slotId || '');
  const panel = document.getElementById(panelId);
  if (panel) {
    panel.classList.remove('show');
    panel.style.display = 'none';
  }
  if (config.type === 'bill') {
    document.querySelectorAll('.bills-tabs-bar.flow-tabs').forEach(el => {
      if (el.dataset.prevDisplay) el.style.setProperty('display', el.dataset.prevDisplay);
      else el.style.removeProperty('display');
      delete el.dataset.prevDisplay;
    });
  }
  const slot = document.getElementById(slotId) || panel?.closest('.inline-detail-shell');
  if (slot) slot.classList.remove('has-content');
  const resolvedConfig = getInlineDetailConfig(slotId || slot?.id || '');
  if (resolvedConfig.listId) {
    const list = document.getElementById(resolvedConfig.listId);
    if (list) list.style.display = '';
  }
  window.__inlineDetailState = null;

  if (window._pfCache && window._pfCache.store && (config.type === 'bill' || config.type === 'expense')) {
    window._pfCache.store = {};
  }
  if (config.type === 'bill' && typeof window.rerenderBillsCurrentTab === 'function') {
    window.rerenderBillsCurrentTab();
  }
  if (config.type === 'expense') {
    const activeTab = document.querySelector('.expenses-tab.active')?.dataset.tab || 'missing';
    showExpensesTab(activeTab);
  }
}

function hideInlineDetail(panelId) {
  const panel = document.getElementById(panelId);
  if (!panel) return;
  const slot = panel.closest('.inline-detail-shell');
  closeInlineDetailView(slot?.id || '', panelId);
}

function jumpInlineDetail(direction) {
  const state = window.__inlineDetailState;
  if (!state || !Array.isArray(state.ids) || state.index < 0) return;
  const nextIndex = Math.max(0, Math.min(state.ids.length - 1, state.index + direction));
  if (nextIndex === state.index) return;
  const nextId = state.ids[nextIndex];
  if (state.type === 'bill') openInvoiceModal(nextId);
  if (state.type === 'expense') openExpenseFromRow(nextId);
}

function openBillFromRow(invoiceId, event) {
  if (event && event.target.closest('input, button, a, img, canvas, select, textarea')) return;
  openInvoiceModal(invoiceId);
}

function escapeInlineHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeAttachmentPath(value) {
  let normalized = String(value || '').trim();
  if (!normalized) return '';
  if (/^(data:|blob:|https?:)/i.test(normalized)) return normalized;
  normalized = normalized.replace(/\\/g, '/');
  if (!normalized.startsWith('/') && normalized.includes('/')) normalized = `/${normalized}`;
  const parts = normalized.split('/');
  const filename = parts.pop() || '';
  const encodedFilename = encodeURIComponent(filename);
  return `${parts.join('/')}${parts.length ? '/' : ''}${encodedFilename}`;
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error('Failed to read attachment blob'));
    reader.readAsDataURL(blob);
  });
}

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Failed to decode image for OCR'));
    image.src = src;
  });
}

async function blobToOcrImageDataUrl(blob) {
  const sourceUrl = await blobToDataUrl(blob);
  if (!String(blob?.type || '').toLowerCase().startsWith('image/')) {
    return sourceUrl;
  }
  const image = await loadImageElement(sourceUrl);
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth || image.width || 1;
  canvas.height = image.naturalHeight || image.height || 1;
  const context = canvas.getContext('2d');
  if (!context) {
    return sourceUrl;
  }
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}

function buildAttachmentPreview(path, title = 'Attachment') {
  const cleanPath = normalizeAttachmentPath(path);
  const safeTitle = escapeInlineHtml(title);
  if (!cleanPath) {
    return `
      <div class="detail-attachment-preview">
        <div class="detail-attachment-topbar">
          <h4 class="detail-attachment-title">${safeTitle}</h4>
        </div>
        <div class="detail-attachment-empty">No attachment available</div>
      </div>`;
  }
  const safePath = escapeInlineHtml(cleanPath);
  const fileName = escapeInlineHtml(cleanPath.split('/').pop() || cleanPath);
  const fileKind = /\.pdf(\?|#|$)/i.test(cleanPath) ? 'PDF preview' : 'Image preview';
  const toolbar = `
    <div class="detail-attachment-topbar">
      <h4 class="detail-attachment-title">${safeTitle}</h4>
      <div class="detail-attachment-toolbar">
        <a class="detail-attachment-tool" href="${safePath}" target="_blank" rel="noopener">
          <i class="fas fa-up-right-from-square"></i>
          <span>Open</span>
        </a>
        <a class="detail-attachment-tool" href="${safePath}" download>
          <i class="fas fa-download"></i>
          <span>Download</span>
        </a>
      </div>
    </div>
    <div class="detail-attachment-meta">
      <i class="fas fa-file-alt"></i>
      <span>${fileName}</span>
      <strong>${fileKind}</strong>
    </div>`;
  if (/\.pdf(\?|#|$)/i.test(cleanPath)) {
    return `
      <div class="detail-attachment-preview">
        ${toolbar}
        <div class="detail-attachment-canvas">
          <iframe class="detail-attachment-frame" src="${safePath}#view=FitH" title="${safeTitle}"></iframe>
        </div>
      </div>`;
  }
  return `
    <div class="detail-attachment-preview">
      ${toolbar}
      <img src="${safePath}" alt="${safeTitle}" onclick="window.open('${safePath}', '_blank')" onerror="this.style.display='none';this.nextElementSibling.style.display='inline-flex';" />
      <a class="detail-attachment-link" href="${safePath}" target="_blank" rel="noopener" style="display:none;">
        <i class="fas fa-paperclip"></i>
        <span>${fileName}</span>
      </a>
    </div>`;
}

function arrangeReviewAttachmentLayout(content, attachmentPath, title) {
  if (!content || content.querySelector('.detail-two-column-layout')) return;
  const close = content.querySelector('.modal-close');
  const heading = content.querySelector('h2, h3');
  const directHeading = heading && heading.parentElement === content ? heading : null;
  const layout = document.createElement('div');
  layout.className = 'detail-two-column-layout invoice-review-layout';
  const left = document.createElement('div');
  left.className = 'detail-attachment-pane';
  left.innerHTML = buildAttachmentPreview(attachmentPath, title);
  const right = document.createElement('div');
  right.className = 'detail-record-pane';
  Array.from(content.children).forEach(child => {
    if (child !== close && child !== directHeading && child !== layout) right.appendChild(child);
  });
  layout.appendChild(left);
  layout.appendChild(right);
  if (directHeading) directHeading.insertAdjacentElement('afterend', layout);
  else content.appendChild(layout);
  if (/Review & Edit Invoice|Edit Receipt Items/i.test(content.textContent || '')) {
    if (close) close.remove();
    const cancelBtn = Array.from(content.querySelectorAll('button')).find(btn => String(btn.textContent || '').trim().toLowerCase() === 'cancel');
    if (cancelBtn) cancelBtn.remove();
  }
}

function wireAttachmentActions({
  content,
  title,
  hiddenInputId,
  currentPath = '',
  uploadEndpoint = '/api/expenses/upload-receipt',
  onUploaded,
  onRemoved
}) {
  if (!content || !hiddenInputId) return;
  const pane = content.querySelector('.detail-attachment-pane') || content.querySelector('.detail-attachment-card');
  if (!pane) return;
  const existing = pane.querySelector('.detail-attachment-actions');
  if (existing) existing.remove();
  let hiddenInput = content.querySelector(`#${hiddenInputId}`);
  if (!hiddenInput) {
    hiddenInput = document.createElement('input');
    hiddenInput.type = 'hidden';
    hiddenInput.id = hiddenInputId;
    hiddenInput.value = currentPath || '';
    content.appendChild(hiddenInput);
  } else if (typeof currentPath === 'string') {
    hiddenInput.value = currentPath || hiddenInput.value || '';
  }

  const actions = document.createElement('div');
  actions.className = 'detail-attachment-actions';
  actions.style = 'display:flex;gap:10px;align-items:center;margin-top:12px;flex-wrap:wrap;';
  actions.innerHTML = `
    <input type="file" class="detail-attachment-upload" accept="image/*,application/pdf" style="display:none;">
    <button type="button" class="flow-btn detail-attachment-upload-btn"><i class="fas fa-paperclip"></i> Upload</button>
    <button type="button" class="flow-btn detail-attachment-remove-btn" ${hiddenInput.value ? '' : 'style="display:none;"'}><i class="fas fa-trash"></i> Remove</button>
  `;
  pane.appendChild(actions);

  const fileInput = actions.querySelector('.detail-attachment-upload');
  const uploadBtn = actions.querySelector('.detail-attachment-upload-btn');
  const removeBtn = actions.querySelector('.detail-attachment-remove-btn');

  const rerender = nextPath => {
    const previewHost = pane.querySelector('.detail-attachment-preview');
    if (previewHost) {
      pane.innerHTML = buildAttachmentPreview(nextPath, title);
      pane.appendChild(actions);
    }
    removeBtn.style.display = nextPath ? '' : 'none';
  };

  uploadBtn.onclick = () => fileInput.click();
  fileInput.onchange = async function() {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      showLoader(true);
      const formData = new FormData();
      formData.append('receipt', file);
      const uploadRes = await fetch(uploadEndpoint, {
        method: 'POST',
        body: formData
      });
      const uploadData = await uploadRes.json().catch(() => ({}));
      if (!uploadRes.ok || !uploadData.path) throw new Error('Failed to upload attachment');
      hiddenInput.value = uploadData.path;
      rerender(uploadData.path);
      if (typeof onUploaded === 'function') await onUploaded(file, uploadData.path, hiddenInput);
      showToast('File uploaded!');
    } catch (err) {
      console.error('Attachment upload failed:', err);
      showToast('Error uploading file.');
    } finally {
      showLoader(false);
      fileInput.value = '';
    }
  };

  removeBtn.onclick = async function() {
    hiddenInput.value = '';
    rerender('');
    if (typeof onRemoved === 'function') await onRemoved(hiddenInput);
  };
}
