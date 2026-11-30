/* Financials source segment 3. */


async function openInvoiceModal(invoiceId, options = {}) {
  const createMode = options?.mode === 'create';
  showInlineDetail('bills-inline-detail', 'invoice-modal', { type: 'bill', id: invoiceId || 'new' });
  const container = document.getElementById("invoice-details");
  container.innerHTML = `
    <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:220px;">
      <div class="spinner" style="border:6px solid #f3f3f3;border-top:6px solid var(--brand-accent);border-radius:50%;width:48px;height:48px;animation:spin 1s linear infinite;"></div>
      <div style="margin-top:18px;color:#64748b;font-size:1.1em;">${createMode ? 'Preparing bill form...' : 'Loading invoice details...'}</div>
    </div>
    <style>
      @keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }
    </style>
  `;

  try {
    const [invoiceResponse, projectsRes, vendorsRes] = await Promise.all([
      createMode
        ? Promise.resolve({
            ok: true,
            json: async () => ({
              invoice: {
                _id: '',
                projectId: '',
                vendorId: '',
                date: new Date().toISOString(),
                invoiceNumber: '',
                tax: 0,
                lineItems: [{ projectId: '', quantity: 1, unitPrice: 0, description: '', costCode: '', itemId: '', estimateId: '' }],
                attachmentPath: ''
              }
            })
          })
        : (async () => {
            const byNumber = await fetch(`/api/invoices/by-number/${invoiceId}`);
            if (byNumber.ok) return byNumber;
            const allInvoicesRes = await fetch('/api/invoices');
            if (!allInvoicesRes.ok) return byNumber;
            const allInvoicesData = await allInvoicesRes.json();
            const allInvoices = Array.isArray(allInvoicesData) ? allInvoicesData : (allInvoicesData.invoices || []);
            const invoice = allInvoices.find(item => String(item._id || '') === String(invoiceId) || String(item.invoiceNumber || '') === String(invoiceId));
            if (!invoice) return byNumber;
            return {
              ok: true,
              json: async () => ({ invoice })
            };
          })(),
      (async () => ({ json: async () => await fetchAllProjects() }))(),
      fetch('/api/vendors')
    ]);
    if (!invoiceResponse.ok) throw new Error("Invoice not found");

    const { invoice } = await invoiceResponse.json();
    const projects = await projectsRes.json();
    const vendorsData = await vendorsRes.json();
    const lineItems = Array.isArray(invoice.lineItems) && invoice.lineItems.length ? invoice.lineItems : [{ quantity: 1, unitPrice: 0, description: '', costCode: '' }];

    let vendors = [];
    if (Array.isArray(vendorsData)) vendors = vendorsData;
    else if (Array.isArray(vendorsData.vendors)) vendors = vendorsData.vendors;
    else if (vendorsData && typeof vendorsData === 'object') {
      for (const key in vendorsData) {
        if (Array.isArray(vendorsData[key]) && vendorsData[key].length && vendorsData[key][0].name) {
          vendors = vendorsData[key];
          break;
        }
      }
    }

    const vendorId = invoice.vendorId || '';
    const vendorName = vendors.find(v => v._id === vendorId)?.name || (typeof vendorId === 'string' ? vendorId : 'Vendor');
    const displayDate = invoice.date ? new Date(invoice.date).toISOString().split('T')[0] : "";
    const invoiceTax = Number(invoice.tax) || 0;
    const invoiceAttachmentPath = invoice.receiptPath || invoice.attachmentPath || invoice.filePath || invoice.pdfPath || invoice.documentPath || invoice.sourceFile || '';

    function buildInvoiceReviewRowMarkup(item = {}) {
      const selectedProjectId = item.projectId || invoice.projectId || '';
      const quantity = Number(item.quantity) || 0;
      const unitPrice = deriveInvoiceReviewUnitCost(item, quantity);
      return `
        <tr style="background:#fff;transition:background 0.2s;">
          <td style="text-align:center;vertical-align:middle;width:42px;">
            <input type="checkbox" class="invoice-lineitem-select-checkbox" aria-label="Select line item">
          </td>
          <td style="min-width:190px;">
            <div style="position:relative;">
              <input type="hidden" class="lineitem-project-select" value="${selectedProjectId}" />
              <input type="text" class="lineitem-project-picker-input" placeholder="Select project" autocomplete="off" />
              <div class="lineitem-project-suggest-box invoice-suggest-box" style="position:fixed;top:0;left:0;width:190px;z-index:10050;display:none;max-height:240px;overflow-y:auto;"></div>
            </div>
          </td>
          <td style="min-width:220px;">
            <div class="invoice-lineitem-search-wrapper" style="position:relative;">
              <input type="text" class="lineitem-picker-input" placeholder="Select line item" autocomplete="off" />
              <div class="lineitem-suggest-box invoice-suggest-box" style="position:fixed;top:0;left:0;width:220px;z-index:10050;display:none;max-height:240px;overflow-y:auto;"></div>
            </div>
          </td>
          <td style="min-width:130px;">
            <input type="text" class="lineitem-costcode" value="${item.costCode || ''}" />
          </td>
          <td style="min-width:180px;">
            <textarea class="lineitem-desc" wrap="soft">${item.description || ''}</textarea>
          </td>
          <td>
            <input type="number" class="lineitem-qty" min="0" step="1" value="${quantity}" />
          </td>
          <td>
            <input type="number" class="lineitem-unit" min="0" step="0.01" value="${unitPrice}" />
          </td>
          <td style="font-weight:600;color:var(--brand-accent);white-space:nowrap;" class="lineitem-total">$${(unitPrice * quantity).toFixed(2)}</td>
          <td style="text-align:center;vertical-align:middle;">
            <button type="button" class="remove-invoice-lineitem-btn" style="background:#ef4444;color:#fff;border:none;border-radius:6px;padding:5px 10px;font-size:1em;font-weight:600;cursor:pointer;">x</button>
          </td>
        </tr>
      `;
    }

    container.innerHTML = `
      <div style="font-family: 'Segoe UI', sans-serif; padding: 0; max-width: 950px;">
        <div style="background:linear-gradient(90deg,#f1f5f9 60%,var(--brand-soft) 100%);border-radius:18px 18px 0 0;padding:32px 32px 18px 32px;box-shadow:0 6px 32px 0 rgba(0,0,0,0.10);border-bottom:1px solid #e5e7eb;">
          <h2 style="color:var(--brand-accent);margin:0 0 8px 0;font-size:2em;letter-spacing:0.01em;">${createMode ? 'Add Bill' : 'Review & Edit Invoice'}</h2>
          <div style="display:grid;padding: 14px;gap: 38px;align-items:center;grid-template-columns: repeat(4, minmax(190px, 1fr));">
            <div style="flex:1;min-width:220px;">
              <label style="font-weight:600;color:#334155;">Vendor</label>
              <select id="review-invoice-vendor" style="width:100%;padding:10px 12px;margin-top:6px;border-radius:7px;border:1px solid #cbd5e1;background:#fff;font-size:0.9em;">
                <option value="">-- Select Vendor --</option>
                ${vendors.length > 0 ? vendors.map(v => `<option value="${v._id}" ${v._id === vendorId ? 'selected' : ''}>${v.name}</option>`).join('') : ''}
                ${vendors.length > 0 && typeof vendorId === 'string' && !vendors.some(v => v._id === vendorId) ? `<option value="${vendorId}" selected>${vendorName}</option>` : ''}
                ${vendors.length === 0 ? '<option value="" disabled>No vendors found</option>' : ''}
              </select>
            </div>
            <div style="flex:1;min-width:160px;">
              <label style="font-weight:600;color:#334155;">Date</label>
              <input id="review-invoice-date" type="date" value="${displayDate}" style="width:100%;padding:10px 12px;margin-top:6px;border-radius:7px;border:1px solid #cbd5e1;background:#fff;font-size:1.1em;" />
            </div>
            <div style="flex:1;min-width:150px;">
              <label style="font-weight:600;color:#334155;">Invoice #</label>
              <input id="review-invoice-number" type="text" value="${invoice.invoiceNumber || ''}" style="width:100%;padding:10px 12px;margin-top:6px;border-radius:7px;border:1px solid #cbd5e1;background:${createMode ? '#fff' : '#f1f5f9'};font-size:0.9em;" ${createMode ? '' : 'readonly'} />
            </div>
          </div>
        </div>
        <form id="review-invoice-form" data-mode="${createMode ? 'create' : 'edit'}" style="background:#fff;padding:12px 12px 8px 12px;border-radius:0 0 18px 18px;box-shadow:0 2px 12px 0 rgba(0,0,0,0.04);margin-top:-2px;">
          <input type="hidden" id="invoice-attachment-path" value="${invoiceAttachmentPath || ''}">
          <div style="margin-bottom:24px;">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
              <h4 style="margin:0;font-size:16px;color:#334155;font-weight:600;">Line Items</h4>
              <button type="button" id="add-invoice-lineitem-btn" title="Add new line item" style="background:none;border:none;color:var(--brand-accent);font-size:1.6em;cursor:pointer;display:flex;align-items:center;">
                <i class="fas fa-plus-circle"></i> <span style="font-size:14px;margin-left:6px;">Add Line Item</span>
              </button>
            </div>
            <div id="invoice-lineitem-bulk-bar" style="display:none;align-items:center;gap:10px;margin:10px 0;padding:10px 12px;border:1px solid #dbe3ef;border-radius:8px;background:#f8fbff;">
              <span id="invoice-lineitem-selected-count" style="font-size:13px;font-weight:700;color:#334155;">0 selected</span>
              <div id="invoice-bulk-project-wrap" style="min-width:210px;">
                <div style="position:relative;">
                  <input type="hidden" id="invoice-bulk-project-id" value="">
                  <input type="text" id="invoice-bulk-project-input" placeholder="Search project" autocomplete="off" style="padding:8px 10px;border-radius:6px;border:1px solid #cbd5e1;background:#fff;min-width:210px;">
                  <div id="invoice-bulk-project-suggest-box" class="invoice-suggest-box" style="position:fixed;top:0;left:0;width:210px;z-index:10060;display:none;max-height:240px;overflow-y:auto;"></div>
                </div>
              </div>
              <div id="invoice-bulk-lineitem-wrap" style="min-width:260px;">
                <div style="position:relative;">
                  <input type="hidden" id="invoice-bulk-lineitem-id" value="">
                  <input type="text" id="invoice-bulk-lineitem-input" placeholder="Search line item" autocomplete="off" disabled style="padding:8px 10px;border-radius:6px;border:1px solid #cbd5e1;background:#fff;min-width:260px;">
                  <div id="invoice-bulk-lineitem-suggest-box" class="invoice-suggest-box" style="position:fixed;top:0;left:0;width:260px;z-index:10060;display:none;max-height:240px;overflow-y:auto;"></div>
                </div>
              </div>
              <button type="button" id="invoice-run-lineitem-bulk-action" style="padding:8px 12px;border:none;border-radius:6px;background:var(--brand-accent);color:#fff;cursor:pointer;font-weight:600;">Apply</button>
              <button type="button" id="invoice-delete-selected-lineitems" title="Delete selected line items" style="padding:8px 10px;border:none;border-radius:6px;background:#ef4444;color:#fff;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;">
                <i class="fas fa-trash"></i>
              </button>
            </div>
            <div class="invoice-review-lineitems">
              <table>
                <thead>
                  <tr style="background:var(--brand-soft);">
                    <th style="width:42px;"><input type="checkbox" id="invoice-lineitems-select-all" aria-label="Select all line items"></th>
                    <th>PROJECT</th>
                    <th>LINE ITEM</th>
                    <th>COST CODE</th>
                    <th>DESCRIPTION</th>
                    <th>QTY</th>
                    <th>UNIT COST</th>
                    <th>TOTAL</th>
                    <th>ACTION</th>
                  </tr>
                </thead>
                <tbody id="review-invoice-lineitems-tbody">
                  ${lineItems.map(item => buildInvoiceReviewRowMarkup(item)).join('')}
                </tbody>
              </table>
            </div>
          </div>
          <div class="invoice-review-footer">
            <div class="invoice-review-total"><span>Subtotal</span><span id="review-invoice-subtotal">$0.00</span></div>
            <label>Sales Tax<br><input id="review-invoice-tax" type="number" min="0" step="0.01" value="${invoiceTax.toFixed(2)}" style="border-radius:7px;border:1px solid #cbd5e1;background:#fff;font-size:1.05em;" /></label>
            <div class="invoice-review-total"><span>Total</span><span id="review-invoice-total-display">$0.00</span><input id="review-invoice-total" type="hidden" value="" /></div>
            <div class="invoice-review-actions">
              <button type="button" class="btn-primary" id="save-invoice-btn" style="background:#fbbf24;color:#222;">${createMode ? 'Save Bill' : 'Save Changes'}</button>
              <button type="button" class="btn-primary" id="approve-invoice-btn">${createMode ? 'Save & Approve' : 'Approve Invoice'}</button>
            </div>
          </div>
        </form>
      </div>
    `;

    arrangeReviewAttachmentLayout(container, invoiceAttachmentPath, 'Bill attachment');
    wireAttachmentActions({
      content: container,
      title: 'Bill attachment',
      hiddenInputId: 'invoice-attachment-path',
      currentPath: invoiceAttachmentPath,
      onUploaded: createMode ? async (file, path) => {
        await processReceiptFileWithOcr(file, { source: 'bill-upload', receiptPath: path });
      } : undefined
    });

    function recalcInvoiceTotal() {
      const tbody = document.getElementById('review-invoice-lineitems-tbody');
      let subtotal = 0;
      Array.from(tbody.querySelectorAll('tr')).forEach(tr => {
        const qty = parseFloat(tr.querySelector('.lineitem-qty').value) || 0;
        const unit = parseFloat(tr.querySelector('.lineitem-unit').value) || 0;
        const lineTotal = qty * unit;
        tr.querySelector('.lineitem-total').textContent = `$${lineTotal.toFixed(2)}`;
        subtotal += lineTotal;
      });
      const tax = parseFloat(document.getElementById('review-invoice-tax')?.value) || 0;
      const total = subtotal + tax;
      const subtotalDisplay = document.getElementById('review-invoice-subtotal');
      const totalDisplay = document.getElementById('review-invoice-total-display');
      const totalInput = document.getElementById('review-invoice-total');
      if (subtotalDisplay) subtotalDisplay.textContent = `$${subtotal.toFixed(2)}`;
      if (totalDisplay) totalDisplay.textContent = `$${total.toFixed(2)}`;
      if (totalInput) totalInput.value = `$${total.toFixed(2)}`;
      return total;
    }

    function setInvoiceLineItemSelection(row, item) {
      row.__selectedInvoiceLineItem = item || null;
      const lineItemInput = row.querySelector('.lineitem-picker-input');
      const costCodeInput = row.querySelector('.lineitem-costcode');
      if (lineItemInput) {
        lineItemInput.value = item ? `${item.estimateName || 'Estimate'} / ${item.name} (${item.costCode || 'No Code'})` : '';
        lineItemInput.placeholder = 'Select line item';
      }
      if (item) row.__invoiceSuggestedMatches = [];
      if (costCodeInput) costCodeInput.value = item?.costCode || '';
    }

    let invoiceLineItemOverlayHandlersBound = false;

    function positionInvoiceSuggestionBox(anchorInput, suggestionBox) {
      if (!anchorInput || !suggestionBox) return;
      const rect = anchorInput.getBoundingClientRect();
      const viewportPadding = 12;
      const availableBelow = window.innerHeight - rect.bottom - viewportPadding;
      const availableAbove = rect.top - viewportPadding;
      const shouldOpenAbove = availableBelow < 160 && availableAbove > availableBelow;
      const maxHeight = Math.max(120, Math.min(240, (shouldOpenAbove ? availableAbove : availableBelow) - 8));
      const top = shouldOpenAbove
        ? Math.max(viewportPadding, rect.top - maxHeight - 6)
        : Math.min(window.innerHeight - viewportPadding - maxHeight, rect.bottom + 6);
      const left = Math.min(rect.left, window.innerWidth - viewportPadding - rect.width);

      suggestionBox.style.top = `${top}px`;
      suggestionBox.style.left = `${Math.max(viewportPadding, left)}px`;
      suggestionBox.style.width = `${Math.min(rect.width, window.innerWidth - viewportPadding * 2)}px`;
      suggestionBox.style.maxHeight = `${maxHeight}px`;
    }

    function positionInvoiceLineItemSuggestionBox(row) {
      const lineItemInput = row?.querySelector('.lineitem-picker-input');
      const suggestionBox = row?.querySelector('.lineitem-suggest-box');
      positionInvoiceSuggestionBox(lineItemInput, suggestionBox);
    }

    function showInvoiceLineItemSuggestionBox(row) {
      const suggestionBox = row?.querySelector('.lineitem-suggest-box');
      if (!suggestionBox) return;
      positionInvoiceLineItemSuggestionBox(row);
      suggestionBox.dataset.open = 'true';
      suggestionBox.style.display = 'block';
    }

    function hideInvoiceLineItemSuggestionBox(row) {
      const suggestionBox = row?.querySelector('.lineitem-suggest-box');
      if (!suggestionBox) return;
      suggestionBox.dataset.open = 'false';
      suggestionBox.style.display = 'none';
    }

    function positionInvoiceProjectSuggestionBox(row) {
      const projectInput = row?.querySelector('.lineitem-project-picker-input');
      const suggestionBox = row?.querySelector('.lineitem-project-suggest-box');
      positionInvoiceSuggestionBox(projectInput, suggestionBox);
    }

    function showInvoiceProjectSuggestionBox(row) {
      const suggestionBox = row?.querySelector('.lineitem-project-suggest-box');
      if (!suggestionBox) return;
      positionInvoiceProjectSuggestionBox(row);
      suggestionBox.dataset.open = 'true';
      suggestionBox.style.display = 'block';
    }

    function hideInvoiceProjectSuggestionBox(row) {
      const suggestionBox = row?.querySelector('.lineitem-project-suggest-box');
      if (!suggestionBox) return;
      suggestionBox.dataset.open = 'false';
      suggestionBox.style.display = 'none';
    }

    function ensureInvoiceLineItemOverlayHandlers() {
      if (invoiceLineItemOverlayHandlersBound) return;
      const syncOpenBoxes = () => {
        document.querySelectorAll('.lineitem-suggest-box[data-open="true"], .lineitem-project-suggest-box[data-open="true"]').forEach(box => {
          const row = box.closest('tr');
          if (!row) return;
          if (box.classList.contains('lineitem-project-suggest-box')) positionInvoiceProjectSuggestionBox(row);
          else positionInvoiceLineItemSuggestionBox(row);
        });
      };
      window.addEventListener('resize', syncOpenBoxes);
      window.addEventListener('scroll', syncOpenBoxes, true);
      invoiceLineItemOverlayHandlersBound = true;
    }

    function setInvoiceProjectSelection(row, project, { triggerChange = false } = {}) {
      row.__selectedInvoiceProject = project || null;
      const projectSelect = row.querySelector('.lineitem-project-select');
      const projectInput = row.querySelector('.lineitem-project-picker-input');
      const previousValue = projectSelect?.value || '';
      const nextValue = project?._id || '';
      if (projectSelect) projectSelect.value = nextValue;
      if (projectInput) projectInput.value = project?.name || '';
      if (triggerChange && projectSelect && previousValue !== nextValue) {
        projectSelect.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }

    function renderInvoiceProjectOptions(row, searchQuery = '') {
      const suggestionBox = row.querySelector('.lineitem-project-suggest-box');
      const allProjects = Array.isArray(row.__invoiceProjectOptions) ? row.__invoiceProjectOptions : [];
      const normalizedQuery = String(searchQuery || '').trim().toLowerCase();
      const filteredProjects = normalizedQuery
        ? allProjects.filter(project => String(project?.name || '').toLowerCase().includes(normalizedQuery))
        : allProjects;
      if (!suggestionBox) return;
      suggestionBox.innerHTML = '';
      if (!filteredProjects.length) {
        suggestionBox.innerHTML = '<div style="padding:10px 12px;color:#64748b;font-size:13px;">No matching projects</div>';
        return;
      }
      filteredProjects.forEach(project => {
        const option = document.createElement('button');
        option.type = 'button';
        option.className = 'vendor-suggest-item';
        option.innerHTML = `<div class="invoice-suggest-title">${escapeInlineHtml(project.name || 'Unnamed project')}</div>`;
        option.onclick = function() {
          setInvoiceProjectSelection(row, project, { triggerChange: true });
          hideInvoiceProjectSuggestionBox(row);
        };
        suggestionBox.appendChild(option);
      });
    }

    function populateInvoiceProjectOptions(row, presetProjectId = '') {
      const projectInput = row.querySelector('.lineitem-project-picker-input');
      const projectSelect = row.querySelector('.lineitem-project-select');
      row.__invoiceProjectOptions = Array.isArray(projects) ? projects : [];
      ensureInvoiceLineItemOverlayHandlers();
      if (projectInput && !projectInput.dataset.bound) {
        projectInput.dataset.bound = 'true';
        projectInput.addEventListener('focus', () => {
          renderInvoiceProjectOptions(row, projectInput.value);
          showInvoiceProjectSuggestionBox(row);
        });
        projectInput.addEventListener('input', () => {
          const hadProjectValue = Boolean(projectSelect?.value);
          row.__selectedInvoiceProject = null;
          if (projectSelect) projectSelect.value = '';
          renderInvoiceProjectOptions(row, projectInput.value);
          showInvoiceProjectSuggestionBox(row);
          if (hadProjectValue && projectSelect) {
            projectSelect.dispatchEvent(new Event('change', { bubbles: true }));
          }
        });
        projectInput.addEventListener('blur', () => {
          setTimeout(() => {
            hideInvoiceProjectSuggestionBox(row);
          }, 150);
        });
      }
      if (presetProjectId) {
        const presetProject = row.__invoiceProjectOptions.find(project => String(project._id) === String(presetProjectId));
        setInvoiceProjectSelection(row, presetProject || null);
      } else if (projectInput) {
        projectInput.value = '';
      }
    }

    function findInvoiceDescriptionMatches(description, items) {
      const normalize = value => DescriptionEditor.plain(value || '').replace(/\s+/g, ' ').trim();
      const invoiceDescription = normalize(description);
      if (!invoiceDescription) return [];
      return items.filter(item => item.itemId && item.estimateId
        && normalize(item.description) === invoiceDescription);
    }

    function updateInvoiceDescriptionSuggestions(row, { selectUnique = false } = {}) {
      const input = row.querySelector('.lineitem-picker-input');
      const description = row.querySelector('.lineitem-desc')?.value || '';
      const matches = findInvoiceDescriptionMatches(description, row.__invoiceLineItemOptions || []);
      row.__invoiceShowAllItems = false;
      if (selectUnique && matches.length === 1) {
        setInvoiceLineItemSelection(row, matches[0]);
      } else if (input) {
        input.value = '';
        input.placeholder = matches.length ? `${matches.length} related ${matches.length === 1 ? 'match' : 'matches'} - choose one` : 'Select line item';
      }
      row.__invoiceSuggestedMatches = matches;
    }

    function renderInvoiceLineItemOptions(row, presetItemId = '', searchQuery = '') {
      const suggestionBox = row.querySelector('.lineitem-suggest-box');
      const allItems = Array.isArray(row.__invoiceLineItemOptions) ? row.__invoiceLineItemOptions : [];
      if (!suggestionBox) return;
      suggestionBox.innerHTML = '';
      const matches = row.__invoiceSuggestedMatches || [];
      if (matches.length) {
        const toolbar = document.createElement('div');
        toolbar.className = 'expense-picker-toolbar';
        const filter = document.createElement('button');
        filter.type = 'button';
        filter.className = 'expense-picker-filter';
        const updateFilter = () => {
          filter.textContent = row.__invoiceShowAllItems ? 'Show related matches' : 'Related matches only \u00d7';
          filter.setAttribute('aria-pressed', String(!row.__invoiceShowAllItems));
          filter.setAttribute('aria-label', row.__invoiceShowAllItems ? 'Show related matches only' : 'Remove related matches filter');
        };
        filter.onclick = () => {
          row.__invoiceShowAllItems = !row.__invoiceShowAllItems;
          updateFilter();
          renderGroups();
        };
        updateFilter();
        toolbar.appendChild(filter);
        suggestionBox.appendChild(toolbar);
      }
      const results = document.createElement('div');
      suggestionBox.appendChild(results);
      function renderGroups() {
        const available = matches.length && !row.__invoiceShowAllItems ? matches : allItems;
        const filteredItems = filterExpenseEstimateItems(available, presetItemId ? '' : searchQuery);
        renderExpenseEstimateGroups(results, filteredItems, item => {
          setInvoiceLineItemSelection(row, item);
          hideInvoiceLineItemSuggestionBox(row);
          recalcInvoiceTotal();
        }, matches);
      }
      renderGroups();
    }

    async function populateInvoiceLineItemOptions(row, presetItemId = '', alternateItemId = '') {
      const projectSelect = row.querySelector('.lineitem-project-select');
      const lineItemInput = row.querySelector('.lineitem-picker-input');
      const suggestionBox = row.querySelector('.lineitem-suggest-box');
      const costCodeInput = row.querySelector('.lineitem-costcode');
      const selectedProjectId = projectSelect?.value || '';
      row.__invoiceLineItemOptions = [];
      row.__selectedInvoiceLineItem = null;
      row.__invoiceSuggestedMatches = [];
      row.__invoiceShowAllItems = false;
      ensureInvoiceLineItemOverlayHandlers();
      if (lineItemInput && !lineItemInput.dataset.bound) {
        lineItemInput.dataset.bound = 'true';
        lineItemInput.addEventListener('focus', () => {
          if (suggestionBox) {
            renderInvoiceLineItemOptions(row, row.__selectedInvoiceLineItem?.itemId || '', lineItemInput.value);
            showInvoiceLineItemSuggestionBox(row);
          }
        });
        lineItemInput.addEventListener('input', () => {
          row.__selectedInvoiceLineItem = null;
          if (costCodeInput) costCodeInput.value = '';
          renderInvoiceLineItemOptions(row, '', lineItemInput.value);
          showInvoiceLineItemSuggestionBox(row);
        });
        row.querySelector('.invoice-lineitem-search-wrapper').addEventListener('focusout', event => {
          if (!event.currentTarget.contains(event.relatedTarget)) hideInvoiceLineItemSuggestionBox(row);
        });
      }
      if (!selectedProjectId) {
        if (lineItemInput) {
          lineItemInput.value = '';
          lineItemInput.placeholder = 'Select line item';
        }
        hideInvoiceLineItemSuggestionBox(row);
        if (costCodeInput) costCodeInput.value = '';
        return;
      }
      const estimatesRes = await fetch(`/api/estimates?projectId=${encodeURIComponent(selectedProjectId)}&view=expense-items`);
      if (!estimatesRes.ok) throw new Error(`Bill estimate item lookup failed (${estimatesRes.status})`);
      const estimatesData = await estimatesRes.json();
      if (projectSelect.value !== selectedProjectId) return;
      if (!Array.isArray(estimatesData.estimates)) throw new Error('Bill estimate item lookup did not return a list');
      const estimates = estimatesData.estimates;
      const items = estimates.flatMap(estimate =>
        (estimate.lineItems || []).flatMap(category =>
          (category.items || []).map(item => ({
            estimateId: estimate._id,
            estimateName: estimate.name || estimate.title || estimate._id || 'Estimate',
            itemId: item._id || item.itemId || item.lineItemId || item.id,
            name: item.name,
            description: item.description || '',
            category: category.category || '',
            costCode: item.costCode || '',
            laborCost: Number(item.laborCost) || 0
          }))
        )
      );
      row.__invoiceLineItemOptions = items;
      const presetItem = [presetItemId, alternateItemId].filter(Boolean)
        .map(id => items.find(item => String(item.itemId) === String(id)))
        .find(Boolean);
      if (presetItem) setInvoiceLineItemSelection(row, presetItem);
      else updateInvoiceDescriptionSuggestions(row, { selectUnique: true });
      renderInvoiceLineItemOptions(row, row.__selectedInvoiceLineItem?.itemId || '', '');
    }

    function buildUpdatedInvoiceLineItems({ pruneEmpty = false } = {}) {
      const tbody = document.getElementById('review-invoice-lineitems-tbody');
      const items = Array.from(tbody.querySelectorAll('tr')).map(tr => {
        const sourceLineItem = tr.__sourceLineItem || {};
        const selectedItem = tr.__selectedInvoiceLineItem || null;
        const quantity = parseFloat(tr.querySelector('.lineitem-qty').value) || 0;
        const unitPrice = parseFloat(tr.querySelector('.lineitem-unit').value) || 0;
        const lineTotal = quantity * unitPrice;
        return {
          ...sourceLineItem,
          projectId: tr.querySelector('.lineitem-project-select').value,
          itemId: selectedItem?.itemId || '',
          estimateId: selectedItem?.estimateId || '',
          name: selectedItem?.name || sourceLineItem?.name || '',
          costCode: tr.querySelector('.lineitem-costcode').value,
          description: tr.querySelector('.lineitem-desc').value,
          quantity,
          unitPrice,
          laborCost: lineTotal,
          total: lineTotal
        };
      });
      if (!pruneEmpty) return items;
      return items.filter(item => item.projectId || item.itemId || item.description || item.costCode || Number(item.total) > 0);
    }

    function getInvoiceLineItemRows() {
      return Array.from(document.querySelectorAll('#review-invoice-lineitems-tbody tr'));
    }

    function getSelectedInvoiceLineItemRows() {
      return getInvoiceLineItemRows().filter(row => row.querySelector('.invoice-lineitem-select-checkbox')?.checked);
    }

    function updateInvoiceLineItemBulkBar() {
      const rows = getInvoiceLineItemRows();
      const selectedRows = getSelectedInvoiceLineItemRows();
      const bulkBar = document.getElementById('invoice-lineitem-bulk-bar');
      const countLabel = document.getElementById('invoice-lineitem-selected-count');
      const selectAll = document.getElementById('invoice-lineitems-select-all');
      if (countLabel) countLabel.textContent = `${selectedRows.length} selected`;
      if (bulkBar) bulkBar.style.display = selectedRows.length ? 'flex' : 'none';
      if (selectAll) {
        selectAll.checked = rows.length > 0 && selectedRows.length === rows.length;
        selectAll.indeterminate = selectedRows.length > 0 && selectedRows.length < rows.length;
      }
    }

    function populateInvoiceBulkProjectPicker(selectedProjectId = '') {
      const hiddenInput = document.getElementById('invoice-bulk-project-id');
      const textInput = document.getElementById('invoice-bulk-project-input');
      reviewForm.__bulkInvoiceProjectOptions = Array.isArray(projects) ? projects : [];
      const selectedProject = reviewForm.__bulkInvoiceProjectOptions.find(project => String(project._id || project.id || '') === String(selectedProjectId)) || null;
      if (hiddenInput) hiddenInput.value = selectedProject ? (selectedProject._id || selectedProject.id || '') : '';
      if (textInput) textInput.value = selectedProject?.name || selectedProject?.projectName || '';
    }

    async function populateInvoiceBulkLineItemPicker(projectId, selectedItemId = '') {
      const hiddenInput = document.getElementById('invoice-bulk-lineitem-id');
      const textInput = document.getElementById('invoice-bulk-lineitem-input');
      if (!projectId) {
        reviewForm.__bulkInvoiceLineItemOptions = [];
        if (hiddenInput) hiddenInput.value = '';
        if (textInput) {
          textInput.value = '';
          textInput.disabled = true;
        }
        hideInvoiceBulkLineItemSuggestionBox();
        return;
      }
      const estimatesRes = await fetch(`/api/estimates?projectId=${projectId}`);
      const estimatesData = await estimatesRes.json();
      const estimates = estimatesData.estimates || [];
      const items = estimates.flatMap(estimate =>
        (estimate.lineItems || []).flatMap(category =>
          (category.items || []).map(item => ({
            estimateId: estimate._id,
            estimateName: estimate.name || estimate.title || estimate._id || 'Estimate',
            itemId: item._id,
            name: item.name,
            description: item.description || '',
            category: category.category || '',
            costCode: item.costCode || '',
            laborCost: Number(item.laborCost) || 0
          }))
        )
      );
      reviewForm.__bulkInvoiceLineItemOptions = items;
      const selectedItem = items.find(item => String(item.itemId) === String(selectedItemId)) || null;
      if (hiddenInput) hiddenInput.value = selectedItem?.itemId || '';
      if (textInput) {
        textInput.disabled = false;
        textInput.value = selectedItem ? `${selectedItem.estimateName || 'Estimate'} / ${selectedItem.name} (${selectedItem.costCode || 'No Code'})` : '';
      }
    }

    function renderInvoiceBulkProjectOptions(searchQuery = '') {
      const suggestionBox = document.getElementById('invoice-bulk-project-suggest-box');
      const allProjects = Array.isArray(reviewForm.__bulkInvoiceProjectOptions) ? reviewForm.__bulkInvoiceProjectOptions : [];
      const normalizedQuery = String(searchQuery || '').trim().toLowerCase();
      const filteredProjects = normalizedQuery
        ? allProjects.filter(project => String(project?.name || project?.projectName || '').toLowerCase().includes(normalizedQuery))
        : allProjects;
      if (!suggestionBox) return;
      suggestionBox.innerHTML = '';
      if (!filteredProjects.length) {
        suggestionBox.innerHTML = '<div style="padding:10px 12px;color:#64748b;font-size:13px;">No matching projects</div>';
        return;
      }
      filteredProjects.forEach(project => {
        const option = document.createElement('button');
        option.type = 'button';
        option.className = 'vendor-suggest-item';
        option.innerHTML = `<div class="invoice-suggest-title">${escapeInlineHtml(project.name || project.projectName || 'Unnamed project')}</div>`;
        option.onclick = async function() {
          const projectId = project._id || project.id || '';
          document.getElementById('invoice-bulk-project-id').value = projectId;
          document.getElementById('invoice-bulk-project-input').value = project.name || project.projectName || '';
          document.getElementById('invoice-bulk-lineitem-id').value = '';
          const lineItemInput = document.getElementById('invoice-bulk-lineitem-input');
          if (lineItemInput) lineItemInput.value = '';
          hideInvoiceBulkProjectSuggestionBox();
          await populateInvoiceBulkLineItemPicker(projectId, '');
        };
        suggestionBox.appendChild(option);
      });
    }

    function renderInvoiceBulkLineItemOptions(searchQuery = '') {
      const suggestionBox = document.getElementById('invoice-bulk-lineitem-suggest-box');
      const allItems = Array.isArray(reviewForm.__bulkInvoiceLineItemOptions) ? reviewForm.__bulkInvoiceLineItemOptions : [];
      if (!suggestionBox) return;
      const selectedItemId = document.getElementById('invoice-bulk-lineitem-id')?.value || '';
      const filteredItems = filterExpenseEstimateItems(allItems, selectedItemId ? '' : searchQuery);
      renderExpenseEstimateGroups(suggestionBox, filteredItems, item => {
        document.getElementById('invoice-bulk-lineitem-id').value = item.itemId || '';
        document.getElementById('invoice-bulk-lineitem-input').value = `${item.estimateName || 'Estimate'} / ${item.name} (${item.costCode || 'No Code'})`;
        hideInvoiceBulkLineItemSuggestionBox();
      });
    }

    function showInvoiceBulkProjectSuggestionBox() {
      const input = document.getElementById('invoice-bulk-project-input');
      const suggestionBox = document.getElementById('invoice-bulk-project-suggest-box');
      if (!input || !suggestionBox) return;
      positionInvoiceSuggestionBox(input, suggestionBox);
      suggestionBox.dataset.open = 'true';
      suggestionBox.style.display = 'block';
    }

    function hideInvoiceBulkProjectSuggestionBox() {
      const suggestionBox = document.getElementById('invoice-bulk-project-suggest-box');
      if (!suggestionBox) return;
      suggestionBox.dataset.open = 'false';
      suggestionBox.style.display = 'none';
    }

    function showInvoiceBulkLineItemSuggestionBox() {
      const input = document.getElementById('invoice-bulk-lineitem-input');
      const suggestionBox = document.getElementById('invoice-bulk-lineitem-suggest-box');
      if (!input || !suggestionBox) return;
      positionInvoiceSuggestionBox(input, suggestionBox);
      suggestionBox.dataset.open = 'true';
      suggestionBox.style.display = 'block';
    }

    function hideInvoiceBulkLineItemSuggestionBox() {
      const suggestionBox = document.getElementById('invoice-bulk-lineitem-suggest-box');
      if (!suggestionBox) return;
      suggestionBox.dataset.open = 'false';
      suggestionBox.style.display = 'none';
    }

    async function handleInvoiceBulkActionChange() {
      populateInvoiceBulkProjectPicker(document.getElementById('invoice-bulk-project-id')?.value || '');
      await populateInvoiceBulkLineItemPicker(
        document.getElementById('invoice-bulk-project-id')?.value || '',
        document.getElementById('invoice-bulk-lineitem-id')?.value || ''
      );
    }

    async function applyInvoiceBulkProject() {
      const selectedRows = getSelectedInvoiceLineItemRows();
      const sourceProjectId = document.getElementById('invoice-bulk-project-id')?.value || '';
      if (!sourceProjectId) {
        showToast('Choose a project to apply.');
        return;
      }
      const sourceProject = (Array.isArray(projects) ? projects : []).find(project => String(project._id || project.id || '') === String(sourceProjectId)) || null;
      for (const row of selectedRows) {
        setInvoiceProjectSelection(row, sourceProject || null, { triggerChange: false });
        const projectSelect = row.querySelector('.lineitem-project-select');
        if (projectSelect) {
          projectSelect.value = sourceProjectId;
          projectSelect.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }
    }

    async function applyInvoiceBulkLineItem() {
      const selectedRows = getSelectedInvoiceLineItemRows();
      const sourceProjectId = document.getElementById('invoice-bulk-project-id')?.value || '';
      const sourceItemId = document.getElementById('invoice-bulk-lineitem-id')?.value || '';
      if (!sourceProjectId || !sourceItemId) {
        showToast('Choose a project and line item to apply.');
        return;
      }
      const sourceProject = (Array.isArray(projects) ? projects : []).find(project => String(project._id || project.id || '') === String(sourceProjectId)) || null;
      const sourceItem = (reviewForm.__bulkInvoiceLineItemOptions || []).find(item => String(item.itemId) === String(sourceItemId));
      if (!sourceItem) {
        showToast('Selected line item is not available for that project.');
        return;
      }
      for (const row of selectedRows) {
        const projectSelect = row.querySelector('.lineitem-project-select');
        if ((projectSelect?.value || '') !== sourceProjectId) {
          setInvoiceProjectSelection(row, sourceProject || null, { triggerChange: false });
          if (projectSelect) projectSelect.value = sourceProjectId;
          await populateInvoiceLineItemOptions(row, '');
        }
        setInvoiceLineItemSelection(row, sourceItem);
      }
      recalcInvoiceTotal();
    }

    function deleteSelectedInvoiceLineItems() {
      const selectedRows = getSelectedInvoiceLineItemRows();
      if (!selectedRows.length) {
        showToast('Select line items to delete.');
        return;
      }
      selectedRows.forEach(row => row.remove());
      recalcInvoiceTotal();
      updateInvoiceLineItemBulkBar();
    }

    async function runInvoiceLineItemBulkAction() {
      const sourceProjectId = document.getElementById('invoice-bulk-project-id')?.value || '';
      const sourceItemId = document.getElementById('invoice-bulk-lineitem-id')?.value || '';
      if (!sourceProjectId) {
        showToast('Choose a project to apply.');
        return;
      }
      if (sourceItemId) await applyInvoiceBulkLineItem();
      else await applyInvoiceBulkProject();
      await handleInvoiceBulkActionChange();
      updateInvoiceLineItemBulkBar();
    }

    function invoiceLineItemsReady(updatedLineItems) {
      return updatedLineItems.length > 0 && updatedLineItems.every(item => item.projectId && item.estimateId && item.itemId);
    }

    function getPrimaryProjectId(updatedLineItems) {
      return updatedLineItems.find(item => item.projectId)?.projectId || '';
    }

    recalcInvoiceTotal();
    document.querySelectorAll('.lineitem-desc,.lineitem-qty,.lineitem-unit').forEach(input => {
      input.addEventListener('input', recalcInvoiceTotal);
    });

    async function wireInvoiceLineItemRow(row, sourceLineItem = {}) {
      if (!row) return;
      row.__sourceLineItem = sourceLineItem;
      populateInvoiceProjectOptions(row, sourceLineItem.projectId || invoice.projectId || '');
      await populateInvoiceLineItemOptions(row, sourceLineItem.itemId || '', sourceLineItem.lineItemId || '');
      recalcInvoiceTotal();
      row.querySelector('.lineitem-project-select')?.addEventListener('change', async () => {
        const pickerInput = row.querySelector('.lineitem-picker-input');
        if (pickerInput) pickerInput.value = '';
        if (row.__selectedInvoiceLineItem) {
          const costCodeInput = row.querySelector('.lineitem-costcode');
          if (costCodeInput) costCodeInput.value = '';
        }
        try {
          await populateInvoiceLineItemOptions(row, '');
          recalcInvoiceTotal();
        } catch (error) {
          console.error('Could not load estimate items for bill:', error);
          showToast('Could not load the project estimate items. Please select the project again.');
        }
      });
      row.querySelector('.lineitem-qty')?.addEventListener('input', recalcInvoiceTotal);
      row.querySelector('.remove-invoice-lineitem-btn')?.addEventListener('click', () => {
        row.remove();
        recalcInvoiceTotal();
        updateInvoiceLineItemBulkBar();
      });
      row.querySelector('.invoice-lineitem-select-checkbox')?.addEventListener('change', updateInvoiceLineItemBulkBar);
      row.querySelectorAll('.lineitem-desc,.lineitem-qty,.lineitem-unit').forEach(input => {
        input.addEventListener('input', recalcInvoiceTotal);
      });
      row.querySelector('.lineitem-desc')?.addEventListener('input', () => {
        if (row.__selectedInvoiceLineItem || !row.querySelector('.lineitem-project-select')?.value) return;
        updateInvoiceDescriptionSuggestions(row);
        renderInvoiceLineItemOptions(row);
      });
    }

    const rows = Array.from(document.querySelectorAll('#review-invoice-lineitems-tbody tr'));
    for (const [idx, row] of rows.entries()) {
      await wireInvoiceLineItemRow(row, lineItems[idx] || {});
    }

    const reviewForm = document.getElementById('review-invoice-form');
    reviewForm.__setInvoiceLineItems = async function(items = []) {
      const tbody = document.getElementById('review-invoice-lineitems-tbody');
      if (!tbody) return;
      tbody.innerHTML = '';
      const nextItems = items.length ? items : [{ projectId: invoice.projectId || '', quantity: 1, unitPrice: 0, description: '', costCode: '' }];
      for (const item of nextItems) {
        const wrapper = document.createElement('tbody');
        wrapper.innerHTML = buildInvoiceReviewRowMarkup({
          ...item,
          projectId: item.projectId || invoice.projectId || '',
          quantity: Number(item.quantity) || 1,
          unitPrice: Number(item.unitPrice ?? item.amount) || 0,
          description: item.description || ''
        });
        const tr = wrapper.firstElementChild;
        if (!tr) continue;
        tbody.appendChild(tr);
        await wireInvoiceLineItemRow(tr, {
          ...item,
          projectId: item.projectId || invoice.projectId || '',
          itemId: item.itemId || item.lineItemId || '',
          quantity: Number(item.quantity) || 1,
          unitPrice: Number(item.unitPrice ?? item.amount) || 0,
          description: item.description || ''
        });
      }
      recalcInvoiceTotal();
    };
    reviewForm.__recalcInvoiceTotal = recalcInvoiceTotal;

    document.getElementById('add-invoice-lineitem-btn')?.addEventListener('click', async () => {
      const tbody = document.getElementById('review-invoice-lineitems-tbody');
      const wrapper = document.createElement('tbody');
      const blankItem = {
        projectId: invoice.projectId || '',
        quantity: 1,
        unitPrice: 0,
        description: '',
        costCode: ''
      };
      wrapper.innerHTML = buildInvoiceReviewRowMarkup(blankItem);
      const tr = wrapper.firstElementChild;
      if (!tr) return;
      tbody.appendChild(tr);
      await wireInvoiceLineItemRow(tr, blankItem);
      updateInvoiceLineItemBulkBar();
    });

    document.getElementById('invoice-lineitems-select-all')?.addEventListener('change', event => {
      getInvoiceLineItemRows().forEach(row => {
        const checkbox = row.querySelector('.invoice-lineitem-select-checkbox');
        if (checkbox) checkbox.checked = event.target.checked;
      });
      updateInvoiceLineItemBulkBar();
    });
    document.getElementById('invoice-run-lineitem-bulk-action')?.addEventListener('click', () => {
      runInvoiceLineItemBulkAction().catch(err => {
        console.error('Invoice bulk line item action failed:', err);
        showToast('Could not apply bill bulk line item changes.');
      });
    });
    document.getElementById('invoice-bulk-project-input')?.addEventListener('focus', () => {
      renderInvoiceBulkProjectOptions(document.getElementById('invoice-bulk-project-input')?.value || '');
      showInvoiceBulkProjectSuggestionBox();
    });
    document.getElementById('invoice-bulk-project-input')?.addEventListener('input', () => {
      const hiddenProjectId = document.getElementById('invoice-bulk-project-id');
      const hiddenLineItemId = document.getElementById('invoice-bulk-lineitem-id');
      if (hiddenProjectId) hiddenProjectId.value = '';
      if (hiddenLineItemId) hiddenLineItemId.value = '';
      const lineItemInput = document.getElementById('invoice-bulk-lineitem-input');
      if (lineItemInput) lineItemInput.value = '';
      reviewForm.__bulkInvoiceLineItemOptions = [];
      renderInvoiceBulkProjectOptions(document.getElementById('invoice-bulk-project-input')?.value || '');
      showInvoiceBulkProjectSuggestionBox();
      populateInvoiceBulkLineItemPicker('').catch(err => console.error('Invoice bulk line item reset failed:', err));
    });
    document.getElementById('invoice-bulk-project-input')?.addEventListener('blur', () => {
      setTimeout(() => hideInvoiceBulkProjectSuggestionBox(), 150);
    });
    document.getElementById('invoice-bulk-lineitem-input')?.addEventListener('focus', () => {
      renderInvoiceBulkLineItemOptions(document.getElementById('invoice-bulk-lineitem-input')?.value || '');
      showInvoiceBulkLineItemSuggestionBox();
    });
    document.getElementById('invoice-bulk-lineitem-input')?.addEventListener('input', () => {
      const hiddenLineItemId = document.getElementById('invoice-bulk-lineitem-id');
      if (hiddenLineItemId) hiddenLineItemId.value = '';
      renderInvoiceBulkLineItemOptions(document.getElementById('invoice-bulk-lineitem-input')?.value || '');
      showInvoiceBulkLineItemSuggestionBox();
    });
    document.getElementById('invoice-bulk-lineitem-wrap')?.addEventListener('focusout', event => {
      if (!event.currentTarget.contains(event.relatedTarget)) hideInvoiceBulkLineItemSuggestionBox();
    });
    document.getElementById('invoice-delete-selected-lineitems')?.addEventListener('click', deleteSelectedInvoiceLineItems);
    handleInvoiceBulkActionChange().catch(err => console.error('Invoice bulk inputs initialization failed:', err));
    updateInvoiceLineItemBulkBar();

    document.getElementById('review-invoice-tax')?.addEventListener('input', recalcInvoiceTotal);

    const saveBtn = document.getElementById('save-invoice-btn');
    const approveBtn = document.getElementById('approve-invoice-btn');
    const markPaidMode = !createMode && String(invoice.status).toLowerCase() === 'approved';
    const alreadyPaid = !createMode && String(invoice.status).toLowerCase() === 'paid';
    const approveButtonLabel = alreadyPaid ? 'Paid' : (markPaidMode ? 'Mark as Paid' : (createMode ? 'Save & Approve' : 'Approve Invoice'));
    approveBtn.textContent = approveButtonLabel;
    approveBtn.disabled = alreadyPaid;

    saveBtn.onclick = async function() {
      const vendor = document.getElementById('review-invoice-vendor').value;
      const totalVal = document.getElementById('review-invoice-total').value.replace(/[^\d.]/g, '');
      const taxVal = parseFloat(document.getElementById('review-invoice-tax')?.value) || 0;
      const dateVal = document.getElementById('review-invoice-date').value;
      if (!vendor || !dateVal) {
        showToast('Please verify all invoice details before saving.');
        return;
      }
      const updatedLineItems = buildUpdatedInvoiceLineItems({ pruneEmpty: createMode });
      if (!updatedLineItems.length) {
        showToast('Add at least one line item before saving.');
        return;
      }
      const readyForApproval = invoiceLineItemsReady(updatedLineItems);
      saveBtn.disabled = true;
      saveBtn.textContent = 'Saving...';
      try {
        const resp = createMode
          ? await fetch('/api/invoices', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                vendor,
                ref: document.getElementById('review-invoice-number')?.value.trim() || '',
                date: dateVal,
                attachmentPath: document.getElementById('invoice-attachment-path')?.value || invoiceAttachmentPath || '',
                tax: taxVal,
                total: parseFloat(totalVal) || 0,
                lineItems: updatedLineItems.map(item => ({
                  projectId: item.projectId,
                  estimateId: item.estimateId,
                  itemId: item.itemId,
                  lineItemId: item.itemId,
                  name: item.name || item.description || 'Bill item',
                  costCode: item.costCode || '',
                  description: item.description,
                  quantity: Number(item.quantity) || 1,
                  unitPrice: Number(item.unitPrice) || 0,
                  total: Number(item.total) || 0,
                  amount: Number(item.total) || 0
                }))
              })
            })
          : await fetch(`/api/invoices/${invoice._id || invoiceId}`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                projectId: getPrimaryProjectId(updatedLineItems),
                vendorId: vendor,
                date: dateVal,
                tax: taxVal,
                total: parseFloat(totalVal) || 0,
                attachmentPath: document.getElementById('invoice-attachment-path')?.value || invoiceAttachmentPath || '',
                status: invoice?.status || undefined,
                lineItems: updatedLineItems
              })
            });
        if (!resp.ok) throw new Error('Failed to save invoice');
        showToast(createMode ? 'Bill saved!' : 'Invoice changes saved!');
        if (createMode) {
          closeInvoiceModal();
          refreshFinancialSections({ expensesTab: document.querySelector('.expenses-tab.active')?.dataset.tab });
        } else if (window.rerenderBillsCurrentTab) {
          rerenderBillsCurrentTab();
        }
      } catch (err) {
        showToast(createMode ? 'Error saving bill.' : 'Error saving invoice.');
      } finally {
        saveBtn.disabled = false;
        saveBtn.textContent = createMode ? 'Save Bill' : 'Save Changes';
      }
    };

    approveBtn.onclick = async function() {
      const detailState = window.__inlineDetailState;
      const vendor = document.getElementById('review-invoice-vendor').value;
      const totalVal = document.getElementById('review-invoice-total').value.replace(/[^\d.]/g, '');
      const taxVal = parseFloat(document.getElementById('review-invoice-tax')?.value) || 0;
      const dateVal = document.getElementById('review-invoice-date').value;
      if (!vendor || !dateVal) {
        showToast(markPaidMode ? 'Please verify all invoice details before marking as Paid.' : 'Please verify all invoice details before approval.');
        return;
      }
      const updatedLineItems = buildUpdatedInvoiceLineItems({ pruneEmpty: createMode });
      if (!invoiceLineItemsReady(updatedLineItems)) {
        showToast(`Link every line item to a project, estimate, and item before ${markPaidMode ? 'marking as Paid' : 'approval'}.`, 6000, { type: 'warning' });
        return;
      }
      if (markPaidMode && !confirm('Mark this approved bill as Paid? This records payment status only; it does not send a payment.')) return;
      approveBtn.disabled = true;
      approveBtn.textContent = markPaidMode ? 'Marking as Paid...' : (createMode ? 'Saving...' : 'Approving...');
      try {
        let resp;
        if (createMode) {
          const createResp = await fetch('/api/invoices', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              vendor,
              ref: document.getElementById('review-invoice-number')?.value.trim() || '',
              date: dateVal,
              attachmentPath: document.getElementById('invoice-attachment-path')?.value || invoiceAttachmentPath || '',
              tax: taxVal,
              total: parseFloat(totalVal) || 0,
              lineItems: updatedLineItems.map(item => ({
                projectId: item.projectId,
                estimateId: item.estimateId,
                itemId: item.itemId,
                lineItemId: item.itemId,
                name: item.name || item.description || 'Bill item',
                costCode: item.costCode || '',
                description: item.description,
                quantity: Number(item.quantity) || 1,
                unitPrice: Number(item.unitPrice) || 0,
                total: Number(item.total) || 0,
                amount: Number(item.total) || 0
              }))
            })
          });
          if (!createResp.ok) throw new Error('Failed to create invoice');
          const createdData = await createResp.json().catch(() => ({}));
          const createdInvoiceId = createdData?.invoice?._id;
          if (!createdInvoiceId) throw new Error('Created invoice id missing');
          resp = await fetch(`/api/invoices/${createdInvoiceId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              status: 'Approved',
              projectId: getPrimaryProjectId(updatedLineItems),
              vendorId: vendor,
              date: dateVal,
              tax: taxVal,
              total: parseFloat(totalVal) || 0,
              attachmentPath: document.getElementById('invoice-attachment-path')?.value || invoiceAttachmentPath || '',
              lineItems: updatedLineItems
            })
          });
        } else {
          resp = await fetch(`/api/invoices/${invoice._id || invoiceId}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              status: markPaidMode ? 'Paid' : 'Approved',
              projectId: getPrimaryProjectId(updatedLineItems),
              vendorId: vendor,
              date: dateVal,
              tax: taxVal,
              total: parseFloat(totalVal) || 0,
              attachmentPath: document.getElementById('invoice-attachment-path')?.value || invoiceAttachmentPath || '',
              lineItems: updatedLineItems
            })
          });
        }
        if (!resp.ok) {
          const error = await resp.json();
          throw new Error(error.message || 'Unable to update bill status.');
        }
        showToast(markPaidMode ? 'Bill marked as Paid!' : (createMode ? 'Bill saved and approved!' : 'Invoice approved!'), 4000, { type: 'success' });
        if (!createMode && !markPaidMode) {
          await advanceAfterInvoiceApproval(detailState);
        } else {
          closeInvoiceModal();
          refreshFinancialSections({ expensesTab: document.querySelector('.expenses-tab.active')?.dataset.tab });
        }
      } catch (err) {
        console.error('Failed to update bill status:', err);
        showToast(err.message || 'Unable to update bill status.', 6000, { type: 'error' });
      } finally {
        approveBtn.disabled = false;
        approveBtn.textContent = approveButtonLabel;
      }
    };
  } catch (err) {
    console.error(" Error displaying invoice:", err);
    container.innerHTML = "<p style='color:red;'>Failed to load invoice.</p>";
  }
}



async function advanceAfterInvoiceApproval(detailState) {
  const ids = detailState?.type === 'bill' && Array.isArray(detailState.ids) ? detailState.ids : [];
  const index = ids.findIndex(id => String(id) === String(detailState?.id));
  const candidates = index < 0 ? [] : ids.slice(index + 1).concat(ids.slice(0, index));
  const refreshed = await refreshFinancialSections({ expensesTab: document.querySelector('.expenses-tab.active')?.dataset.tab });
  if (window.__inlineDetailState !== detailState) return;
  if (refreshed === false) {
    showToast('Bill approved, but the bill list could not be refreshed.', 6000, { type: 'error' });
    closeInvoiceModal();
    return;
  }
  const available = new Set((window.__billDetailRefs || []).map(id => String(id)));
  const nextId = candidates.find(id => available.has(String(id)));
  if (nextId) await openInvoiceModal(nextId);
  else closeInvoiceModal();
}

function closeInvoiceModal() {
  hideInlineDetail('invoice-modal');
}

  
    function exportInvoicesCSV() {
      const rows = [["Date", "Client", "Status", "Total"]];
      document.querySelectorAll("#invoice-table-body tr").forEach(tr => {
        const cols = Array.from(tr.children).map(td => td.textContent.trim());
        rows.push(cols.slice(0, 4));
      });
      const csv = rows.map(r => r.join(",")).join("\n");
      const blob = new Blob([csv], { type: "text/csv" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "invoices.csv";
      a.click();
    }
/* Financials source segment 7. */


function populateAddBillFormFromOcr({ vendor, receiptRef, date, receiptPath, salesTax = 0, items }) {
  const reviewForm = document.getElementById('review-invoice-form');
  if (reviewForm?.dataset.mode !== 'create') return;
  const vendorSelect = document.getElementById('review-invoice-vendor');
  const refInput = document.getElementById('review-invoice-number');
  const dateInput = document.getElementById('review-invoice-date');
  const attachmentInput = document.getElementById('invoice-attachment-path');
  if (vendorSelect && vendor) {
    const normalizedVendor = String(vendor).trim().toLowerCase();
    const match = Array.from(vendorSelect.options || []).find(option => {
      const text = String(option.textContent || '').trim().toLowerCase();
      return option.value && (text === normalizedVendor || text.includes(normalizedVendor) || normalizedVendor.includes(text));
    });
    if (match) vendorSelect.value = match.value;
  }
  if (refInput && receiptRef) refInput.value = receiptRef;
  if (dateInput && date) dateInput.value = date;
  if (attachmentInput) attachmentInput.value = receiptPath || '';
  const taxInput = document.getElementById('review-invoice-tax');
  if (taxInput) taxInput.value = Number(salesTax || 0).toFixed(2);
  if (typeof reviewForm.__setInvoiceLineItems === 'function') {
    Promise.resolve(reviewForm.__setInvoiceLineItems((items || []).map(item => ({
      quantity: 1,
      unitPrice: Number(item.amount) || 0,
      amount: Number(item.amount) || 0,
      description: item.description || item.name || ''
    })))).then(() => {
      if (typeof reviewForm.__recalcInvoiceTotal === 'function') reviewForm.__recalcInvoiceTotal();
    }).catch(err => console.error('Failed to populate bill OCR items:', err));
  }
  const attachmentPane = reviewForm.closest('#invoice-details');
  if (attachmentPane) {
    wireAttachmentActions({
      content: attachmentPane,
      title: 'Bill attachment',
      hiddenInputId: 'invoice-attachment-path',
      currentPath: receiptPath || '',
      onUploaded: async (file, path) => {
        await processReceiptFileWithOcr(file, { source: 'bill-upload', receiptPath: path });
      }
    });
  }
}

// Make showSection global so it can be called from inline onclick handlers

/* Financials source segment 9. */

function setupBillsSection() {
  const billsSection = document.getElementById('section-bills');
  if (!billsSection) return;
  billsSection.innerHTML = `
    <div class="section bills-expenses-flow">
      <div class="flow-head">
        <div class="flow-title-row">
          <div class="flow-title-icon"><i class="fas fa-file-invoice-dollar"></i></div>
          <div>
            <h2>Bills and Expenses</h2>
            <div class="flow-subhead">Review invoice inbox activity, approvals, vendor costs, and project bill status.</div>
          </div>
        </div>
        <div class="flow-actions">
          <button id="add-bill-btn" class="flow-btn primary"><i class="fas fa-plus"></i> Add Bill</button>
        </div>
      </div>
      <div id="billsFilterBar" class="flow-filters">
        <label class="flow-search-field"><i class="fas fa-search"></i><input id="billsSearchBar" type="text" placeholder="Search vendor, project, status, ref, date, or amount" title="Supported tokens: vendor:, project:, status:, date:, amount:, ref:" /></label>
        <select aria-label="Bill status" onchange="document.getElementById('billsSearchBar').value = this.value ? 'status:' + this.value : ''; rerenderBillsCurrentTab();"><option value="">All statuses</option><option value="Pending">Pending</option><option value="Approved">Approved</option><option value="Paid">Paid</option><option value="Rejected">Rejected</option></select>
        <select aria-label="Bill tab" onchange="showBillsTab(this.value || 'inbox')"><option value="inbox">Inbox</option><option value="waiting">Waiting approval</option><option value="approved">Approved bills</option><option value="paid">Paid</option><option value="all">All bills</option></select>
        <select aria-label="Date range"><option>This month</option><option>Quarter to date</option><option>Year to date</option></select>
        <button id="clearBillsFiltersBtn" class="flow-tool" title="Reset filters" aria-label="Reset filters"><i class="fas fa-sync-alt"></i></button>
        <div id="billsActiveFilterChips" style="display:flex;flex-wrap:wrap;gap:6px;grid-column:1 / -1;"></div>
        <div id="billsSearchSuggestions" style="position:absolute;top:54px;left:18px;right:auto;min-width:280px;max-width:520px;background:#fff;border:1px solid #e5e7eb;border-radius:10px;box-shadow:0 12px 32px rgba(0,0,0,0.15);padding:4px 0;display:none;z-index:1000;max-height:300px;overflow:auto;"><div id="billsSuggestHeader" style="padding:8px 12px;font-size:.9em;color:#374151;border-bottom:1px solid #eef2f7;display:flex;justify-content:space-between;align-items:center;"><span id="billsSuggestTitle">Choose a filter</span><button id="billsSuggestBack" style="display:none;background:transparent;border:none;color:var(--brand-accent);cursor:pointer;font-weight:600;">Back</button></div><ul id="billsSuggestList" style="list-style:none;margin:0;padding:4px 0;"></ul><ul id="billsSuggestValues" style="list-style:none;margin:0;padding:4px 0;display:none;"></ul></div>
      </div>
<div class="bills-tabs-bar flow-tabs"><button class="bills-tab active" data-tab="inbox">Inbox</button><button class="bills-tab" data-tab="waiting">Waiting Approval</button><button class="bills-tab" data-tab="approved">Approved bills</button><button class="bills-tab" data-tab="paid">Paid</button><button class="bills-tab" data-tab="all">All</button></div>
      <div id="bills-inline-detail" class="inline-detail-shell" aria-live="polite"></div>
      <div id="bills-tab-content"></div>
    </div>
  `;
  const addBillBtn = document.getElementById('add-bill-btn');
  if (addBillBtn) addBillBtn.onclick = showAddBillModal;
  billsSection.querySelectorAll('.bills-tab').forEach(tab => {
    tab.onclick = function() {
      billsSection.querySelectorAll('.bills-tab').forEach(t => t.classList.remove('active'));
      this.classList.add('active');
      showBillsTab(this.dataset.tab);
    };
  });
  initializeBillsSmartFilter();
  showBillsTab('inbox');
}

function renderBillsTabCounts(counts) {
  window.__billsTabCounts = counts;
  const labels = { inbox: 'Inbox', waiting: 'Waiting Approval', approved: 'Approved bills', paid: 'Paid', all: 'All' };
  document.querySelectorAll('.bills-tab').forEach(btn => {
    const key = btn.getAttribute('data-tab');
    if (key && labels[key] !== undefined) {
      btn.textContent = `${labels[key]} (${window.__billsTabCounts[key] ?? 0})`;
    }
  });
}

// Show content for the selected bills tab
function buildBillsTableHtml(tab, tbodyId, selectAllId, actionsId, dropdownId, emptyText) {
  const statusActions = tab === 'approved'
    ? '<option value="pay">Mark as Paid</option><option value="reject">Reject</option>'
    : (tab === 'paid' ? '' : '<option value="approve">Approve</option><option value="reject">Reject</option>');
  return `
    <div id="${actionsId}" style="margin:10px 18px;display:none;"><select id="${dropdownId}" class="flow-btn primary" style="display:none;"><option value="">Actions</option>${statusActions}<option value="expense">Re-categorize as Expense</option><option value="delete">Delete</option></select></div>
    <div class="flow-table-wrap flow-table-scroll"><table class="flow-table"><thead><tr><th style="width:42px;text-align:center;"><input type="checkbox" id="${selectAllId}"></th><th>Vendor</th><th>Reference</th><th class="flow-amount">Amount</th><th>Bill Date</th><th>Project</th><th>Line Items</th><th>Status</th></tr></thead><tbody id="${tbodyId}"><tr><td colspan="8" style="text-align:center;padding:24px;color:#64748b;">${emptyText}</td></tr></tbody></table></div>
    <div id="${tbodyId}-pagination" class="flow-pagination"></div>
  `;
}

// Show content for the selected bills tab
function showBillsTab(tab) {
  const content = document.getElementById('bills-tab-content');
  if (!content) return;
  document.querySelectorAll('.bills-tab').forEach(btn => btn.classList.toggle('active', btn.dataset.tab === tab));
  if (tab === 'inbox') {
    content.innerHTML = buildBillsTableHtml(tab, 'bills-inbox-tbody', 'select-all-inbox', 'bulk-actions-container-inbox', 'bulk-actions-dropdown-inbox', 'Loading bills...');
    fetchAndRenderInvoices('__inbox__', 'bills-inbox-tbody');
  } else if (tab === 'waiting') {
    content.innerHTML = buildBillsTableHtml(tab, 'bills-waiting-tbody', 'select-all-waiting', 'bulk-actions-container-waiting', 'bulk-actions-dropdown-waiting', 'Loading bills...');
    fetchAndRenderInvoices('Pending', 'bills-waiting-tbody');
  } else if (tab === 'approved') {
    content.innerHTML = buildBillsTableHtml(tab, 'bills-approved-tbody', 'select-all-approved', 'bulk-actions-container-approved', 'bulk-actions-dropdown-approved', 'Loading approved bills...');
    fetchAndRenderInvoices('Approved', 'bills-approved-tbody');
  } else if (tab === 'paid') {
    content.innerHTML = buildBillsTableHtml(tab, 'bills-paid-tbody', 'select-all-paid', 'bulk-actions-container-paid', 'bulk-actions-dropdown-paid', 'Loading paid bills...');
    fetchAndRenderInvoices('Paid', 'bills-paid-tbody');
  } else if (tab === 'all') {
    content.innerHTML = buildBillsTableHtml(tab, 'bills-all-tbody', 'select-all-all', 'bulk-actions-container-all', 'bulk-actions-dropdown-all', 'Loading bills...');
    fetchAndRenderInvoices(null, 'bills-all-tbody');
  }
}

// Show Add Bill Modal
 function showAddBillModal() {
   return openInvoiceModal(null, { mode: 'create' });
}

// Fetch invoices from API and render them in the given tbody
async function fetchAndRenderInvoices(status, tbodyId) {
  try {
    const data = await cachedFetchJson('/api/invoices');
    const invoices = (Array.isArray(data) ? data : data.invoices || []).map(inv => {
      const statusValue = String(inv.status || '').toLowerCase();
      const terminalStatus = ['approved', 'rejected', 'paid', 'overdue'].includes(statusValue);
      const readyForApproval = isInvoiceReadyForApproval(inv);
      if (!terminalStatus && statusValue !== 'pending' && readyForApproval) {
        if (inv._id) syncInvoiceReadyStatus(inv._id, 'Pending');
        return { ...inv, status: 'Pending' };
      }
      return inv;
    }).sort((a, b) => {
      const aTime = new Date(a.date || a.createdAt || 0).getTime() || 0;
      const bTime = new Date(b.date || b.createdAt || 0).getTime() || 0;
      return bTime - aTime;
    });
    let filtered = invoices;

    // Prepare caches early so free-text filtering can use names safely
    const vendorCache = {};
    const projectCache = {};
    const idOf = value => {
      if (!value) return '';
      if (typeof value === 'object') return String(value._id || value.id || value.projectId || value.vendorId || '');
      return String(value);
    };
    const seedVendor = vendor => {
      if (!vendor) return;
      const id = idOf(vendor);
      const name = typeof vendor === 'object' ? (vendor.name || vendor.vendorName || vendor.companyName || '') : '';
      if (id && name) vendorCache[id] = name;
    };
    const seedProject = project => {
      if (!project) return;
      const id = idOf(project);
      const name = typeof project === 'object' ? (project.name || project.projectName || project.address || '') : '';
      if (id && name) projectCache[id] = name;
    };
    const looksLikeObjectId = value => /^[a-f0-9]{24}$/i.test(String(value || ''));
// Collect unique vendor and project IDs from all invoices (not just filtered yet)
    const allVendorIds = new Set();
    const allProjectIds = new Set();
    invoices.forEach(inv => {
      if (inv.vendorId && typeof inv.vendorId === 'string') allVendorIds.add(inv.vendorId);
      if (inv.projectId && typeof inv.projectId === 'string') allProjectIds.add(inv.projectId);
    });

    // Seed caches from any existing global caches to avoid name lookups failing
    try {
      const existingVendors = Array.isArray(window.__vendorsCache) ? window.__vendorsCache : [];
      existingVendors.forEach(v => { if (v && v._id) vendorCache[v._id] = v.name || v.vendorName || ''; });
      const existingProjects = Array.isArray(window.__projectsCache) ? window.__projectsCache : [];
      existingProjects.forEach(p => {
        const pid = p && (p._id || p.id || p.projectId);
        const pname = p && (p.name || p.projectName || pid || '');
        if (pid) projectCache[pid] = pname;
      });
    } catch {}

    // Apply smart filter from bills search bar (defensive)
    const searchObj = getBillsSearch() || { tokens: {} };
    const tokens = searchObj.tokens || {};
    try {
      if (!Array.isArray(window.__vendorsCache) || !window.__vendorsCache.length) {
        const vendorData = await cachedFetchJson('/api/vendors');
        window.__vendorsCache = Array.isArray(vendorData) ? vendorData : (vendorData.vendors || []);
      }
      (window.__vendorsCache || []).forEach(seedVendor);
    } catch {}
    try {
      if (!Array.isArray(window.__projectsCache) || !window.__projectsCache.length) {
        window.__projectsCache = await fetchAllProjects();
      }
      (window.__projectsCache || []).forEach(seedProject);
    } catch {}

    const safeStr = (v) => (v === null || v === undefined) ? '' : String(v);
    const safeLower = (v) => safeStr(v).toLowerCase();
    const safeIncludes = (arr, q) => {
      const qq = safeLower(q);
      return (arr || []).some(f => safeLower(f).includes(qq));
    };
    if (tokens.vendorId) {
      const set = new Set(tokens.vendorIdList.map(v=>String(v)));
      filtered = filtered.filter(inv => set.has(idOf(inv.vendorId)));
    } else if (tokens.vendor) {
      const set = new Set(tokens.vendorList.map(v=>v.toLowerCase()));
      filtered = filtered.filter(inv => {
        const name = (getVendorName(inv.vendorId, inv) || '').toLowerCase();
        return!set.size || set.has(name);
      });
    }
    if (tokens.projectId) {
      const set = new Set(tokens.projectIdList.map(v=>String(v)));
      filtered = filtered.filter(inv => set.has(idOf(inv.projectId)));
    } else if (tokens.project) {
      const set = new Set(tokens.projectList.map(v=>String(v)));
      filtered = filtered.filter(inv => set.has(idOf(inv.projectId)));
    }
    if (tokens.status) {
      const set = new Set(tokens.statusList.map(v=>v.toLowerCase()));
      filtered = filtered.filter(inv => set.has(String(inv.status||'').toLowerCase()));
    }
    if (tokens.ref) {
      const set = new Set(tokens.refList.map(v=>String(v).toLowerCase()));
      filtered = filtered.filter(inv => set.has(String(inv.invoiceNumber||inv.ref||'').toLowerCase()));
    }
    if (tokens.date) {
      // Supports YYYY-MM prefix
      const prefix = tokens.date.toLowerCase();
      filtered = filtered.filter(inv => {
        const d = inv.date || inv.createdAt;
        if (!d) return false;
        const iso = new Date(d).toISOString().slice(0,7).toLowerCase();
        return iso.startsWith(prefix);
      });
    }
    if (tokens.amountOp && tokens.amountVal) {
      const val = Number(tokens.amountVal) || 0;
      filtered = filtered.filter(inv => {
        const amt = Number(inv.total) || 0;
        switch (tokens.amountOp) {
          case '>': return amt > val;
          case '>=': return amt >= val;
          case '<': return amt < val;
          case '<=': return amt <= val;
          default: return amt === val;
        }
      });
    }
    // Free-text search across common fields
    if (tokens.text) {
      const q = tokens.text;
      try {
        filtered = filtered.filter(inv => {
          const vendorNameCache = vendorCache[idOf(inv.vendorId)] || '';
          const projectNameCache = projectCache[idOf(inv.projectId)] || '';
          let dateStr = '';
          try {
            const d = inv.date || inv.createdAt;
            if (d) {
              const dt = new Date(d);
              if (!isNaN(dt)) dateStr = dt.toISOString().slice(0,10);
            }
          } catch {}
          const fields = [
            inv.invoiceNumber,
            inv.status,
            inv.projectId,
            inv.vendorId,
            inv?.header?.companyName,
            vendorNameCache,
            projectNameCache,
            inv.ref,
            dateStr,
            inv.total
          ];
          return safeIncludes(fields, q);
        });
      } catch (e) {
        console.warn('Bills free-text filter skipped due to error:', e);
      }
    }
    // Track counts for tabs based on current search filters
    const countsByStatus = {
      inbox: 0,
      waiting: 0,
      approved: 0,
      paid: 0,
      all: 0
    };
    try {
      // Apply counts after smart filtering but before final status narrowing
      const f = filtered || [];
      countsByStatus.all = f.length;
      countsByStatus.waiting = f.filter(inv => String(inv.status||'').toLowerCase() === 'pending').length;
      countsByStatus.approved = f.filter(inv => String(inv.status||'').toLowerCase() === 'approved').length;
      countsByStatus.paid = f.filter(inv => String(inv.status||'').toLowerCase() === 'paid').length;
      // Inbox excludes bills already in the approval/payment workflow.
      countsByStatus.inbox = f.filter(inv => {
        const s = String(inv.status||'').toLowerCase();
        return!s || !['approved', 'pending', 'rejected', 'paid'].includes(s);
      }).length;
      renderBillsTabCounts(countsByStatus);
    } catch {}
    if (status === '__inbox__') {
      filtered = filtered.filter(inv => {
        const s = String(inv.status || '').toLowerCase();
        return !s || !['approved', 'pending', 'rejected', 'paid'].includes(s);
      });
    } else if (status) {
      filtered = filtered.filter(inv => (inv.status || '').toLowerCase() === status.toLowerCase());
    }
    window.__billDetailRefs = filtered.map(inv => inv.invoiceNumber || inv.ref || inv._id || '').filter(Boolean);
    const tbody = document.getElementById(tbodyId);
    const paginationContainer = document.getElementById(`${tbodyId}-pagination`);
    if (!tbody) return false;
    if (!filtered.length) {
      tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;padding:24px;color:#64748b;">No invoices found.</td></tr>`;
      if (paginationContainer) paginationContainer.innerHTML = '';
      return true;
    }
    // Use preloaded caches to avoid refetching vendors/projects on every switch
    try {
      (window.__vendorsCache || []).forEach(seedVendor);
    } catch {}
    try {
      (window.__projectsCache || []).forEach(p => {
        const pid = p && (p._id || p.id || p.projectId);
        const pname = p && (p.name || p.projectName || pid || '');
        if (pid) projectCache[pid] = pname;
      });
    } catch {}

    // Helper to get vendor name
    function getVendorName(vendorId, inv) {
      const id = idOf(vendorId);
      if (vendorId && typeof vendorId === 'object') {
        return vendorId.name || vendorId.vendorName || vendorId.companyName || vendorCache[id] || inv.header?.companyName || '';
      }
      return vendorCache[id] || inv.vendorName || inv.vendor?.name || inv.header?.companyName || (looksLikeObjectId(id) ? '' : id);
    }

    // Render rows synchronously (all names are now cached)
    const rows = filtered.map(inv => {
      let vendor = getVendorName(inv.vendorId, inv);
      let job = getInvoiceProjectDisplay(inv, projectCache, idOf, looksLikeObjectId);
      const invNum = inv.invoiceNumber || inv.ref || inv._id || '';
      const amount = typeof inv.total === 'number' ? `$${inv.total.toFixed(2)}` : '';
      const created = inv.date ? new Date(inv.date).toLocaleDateString() : (inv.createdAt ? new Date(inv.createdAt).toLocaleDateString() : '');
      const statusVal = inv.status || '';
      const lineItemsCell = buildBillLineItemsCellHtml(inv);
      // Add a checkbox for selection
      return `<tr style="cursor:pointer;" onclick="openBillFromRow('${invNum}', event)">
        <td style="padding:10px 8px;text-align:center;"><input type="checkbox" class="invoice-select" data-invoice-id="${inv._id}" onclick="event.stopPropagation();"></td>
        <td style="padding:10px 8px;">${vendor}</td>
        <td style="padding:10px 8px;color:var(--brand-accent);text-decoration:underline;">${invNum}</td>
        <td style="padding:10px 8px;text-align:right;">${amount}</td>
        <td style="padding:10px 8px;">${created}</td>
        <td style="padding:10px 8px;">${job}</td>
        <td style="padding:10px 8px;">${lineItemsCell}</td>
        <td style="padding:10px 8px;">${statusVal}</td>
      </tr>`;
    });
    const paginationKey = tbodyId.replace('-tbody', '');
    const paged = paginateFlowRows(rows, paginationKey);
    tbody.innerHTML = paged.pageRows.join('');
    renderFlowPaginationControls(`${tbodyId}-pagination`, paginationKey, rows.length, () => fetchAndRenderInvoices(status, tbodyId));

    // Do not update tab label counts here; counts remain static from initial load

    // Show/hide bulk actions dropdown (container always visible, dropdown hidden until selection)
    let actionsContainerId = 'bulk-actions-container-inbox';
    let actionsDropdownId = 'bulk-actions-dropdown-inbox';
    if (tbodyId === 'bills-waiting-tbody') {
      actionsContainerId = 'bulk-actions-container-waiting';
      actionsDropdownId = 'bulk-actions-dropdown-waiting';
    }
    if (tbodyId === 'bills-all-tbody') {
      actionsContainerId = 'bulk-actions-container-all';
      actionsDropdownId = 'bulk-actions-dropdown-all';
    }
    if (tbodyId === 'bills-approved-tbody') {
      actionsContainerId = 'bulk-actions-container-approved';
      actionsDropdownId = 'bulk-actions-dropdown-approved';
    }
    if (tbodyId === 'bills-paid-tbody') {
      actionsContainerId = 'bulk-actions-container-paid';
      actionsDropdownId = 'bulk-actions-dropdown-paid';
    }
    const actionsContainer = document.getElementById(actionsContainerId);
    const actionsDropdown = document.getElementById(actionsDropdownId);
    if (actionsContainer) actionsContainer.style.display = filtered.length ? '' : 'none';
    if (actionsDropdown) actionsDropdown.style.display = 'none';

    // Select all logic
    let selectAllId = 'select-all-inbox';
    if (tbodyId === 'bills-waiting-tbody') selectAllId = 'select-all-waiting';
    if (tbodyId === 'bills-all-tbody') selectAllId = 'select-all-all';
    if (tbodyId === 'bills-approved-tbody') selectAllId = 'select-all-approved';
    if (tbodyId === 'bills-paid-tbody') selectAllId = 'select-all-paid';
    const selectAll = document.getElementById(selectAllId);
    if (selectAll) {
      selectAll.onclick = function() {
        const boxes = tbody.querySelectorAll('.invoice-select');
        for (const box of boxes) box.checked = selectAll.checked;
        if (typeof updateBulkActions === 'function') updateBulkActions();
      };
    }

    // Show/hide and handle bulk actions dropdown
    function updateBulkActions() {
      const checked = tbody.querySelectorAll('.invoice-select:checked').length;
      if (actionsDropdown) {
        actionsDropdown.style.display = checked ? '' : 'none';
        actionsDropdown.value = '';
      }
    }
    tbody.addEventListener('change', updateBulkActions);
    updateBulkActions();

    // Bulk actions logic (trigger on dropdown change)
    if (actionsDropdown) {
      actionsDropdown.onchange = async function() {
        const checked = tbody.querySelectorAll('.invoice-select:checked');
        const action = actionsDropdown.value;
        if (!checked.length ||!action) return;
        let confirmMsg = '';
        if (action === 'approve') confirmMsg = `Approve ${checked.length} selected invoice(s)?`;
        if (action === 'pay') confirmMsg = `Mark ${checked.length} selected approved bill(s) as Paid? This records payment status only; it does not send a payment.`;
        if (action === 'reject') confirmMsg = `Reject ${checked.length} selected invoice(s)?`;
        if (action === 'expense') confirmMsg = `Re-categorize ${checked.length} invoice(s) as expense?`;
        if (action === 'delete') confirmMsg = `Delete ${checked.length} selected invoice(s)?`;
        if (!confirm(confirmMsg)) { actionsDropdown.value = ''; return; }
        actionsDropdown.disabled = true;
        let success = 0, fail = 0;
        const skipped = [];
        const total = checked.length;
        const progressToast = showToast(`Processing ${action} for 0 of ${total} invoices...`, 0, {
          key: `bill-batch-${tbodyId}`,
          persist: true,
          type: 'info'
        });
        for (const cb of checked) {
          const invoiceId = cb.getAttribute('data-invoice-id');
          try {
            let resp;
            let skipStatusChange = false;
            if (action === 'approve' || action === 'pay') {
              const invoice = invoices.find(inv => String(inv._id) === invoiceId);
              const invoiceStatus = String(invoice?.status || '').toLowerCase();
              if (!invoice || !isInvoiceReadyForApproval(invoice) || invoiceStatus === 'paid' || (action === 'pay' && invoiceStatus !== 'approved')) {
                skipped.push(invoice?.invoiceNumber || invoice?.ref || invoiceId);
                skipStatusChange = true;
              } else {
                resp = await fetch(`/api/invoices/${invoiceId}`, {
                  method: 'PATCH',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ status: action === 'pay' ? 'Paid' : 'Approved' })
                });
                if (resp.status === 400) {
                  const error = await resp.json();
                  if (['INVOICE_LINE_ITEMS_UNLINKED', 'INVOICE_NOT_APPROVED', 'INVOICE_ALREADY_PAID'].includes(error.code)) {
                    skipped.push(invoice.invoiceNumber || invoice.ref || invoiceId);
                    skipStatusChange = true;
                  }
                }
              }
            } else if (action === 'reject') {
              resp = await fetch(`/api/invoices/${invoiceId}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ status: 'Rejected' })
              });
            } else if (action === 'expense') {
              resp = await fetch(`/api/invoices/${invoiceId}/recategorize-expense`, {
                method: 'POST'
              });
            } else if (action === 'delete') {
              resp = await fetch(`/api/invoices/${invoiceId}`, {
                method: 'DELETE'
              });
            }
            if (resp?.ok) success++;
            else if (!skipStatusChange) fail++;
          } catch (err) { fail++; }
          showToast(`Processing ${action} for ${success + fail + skipped.length} of ${total} invoices...`, 0, {
            key: `bill-batch-${tbodyId}`,
            persist: true,
            type: 'info'
          });
        }
        if (progressToast) progressToast.close();
        const skippedMessage = skipped.length
          ? ` Skipped ${skipped.length} (${skipped.join(', ')}): ${action === 'pay' ? 'only approved bills with all line items linked can be marked Paid.' : 'link every line item to a project, estimate, and item before approval. Paid bills cannot be re-approved.'}`
          : '';
        showToast(`${action === 'pay' ? 'Marked as Paid' : action.charAt(0).toUpperCase() + action.slice(1)}: ${success}, Failed: ${fail}.${skippedMessage}`, skipped.length ? 10000 : 4000, {
          type: skipped.length || fail ? 'warning' : 'success'
        });
        actionsDropdown.disabled = false;
        actionsDropdown.value = '';
        refreshFinancialSections({ expensesTab: document.querySelector('.expenses-tab.active')?.dataset.tab });
      };
    }
    return true;
  } catch (err) {
    console.error('Failed to load bills:', err);
    const tbody = document.getElementById(tbodyId);
    if (tbody) tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;padding:24px;color:#ef4444;">Failed to load invoices.</td></tr>`;
    return false;
  }
}

// ===== Bills Smart Filter Logic (modeled after payments) =====
function initializeBillsSmartFilter() {
  const search = document.getElementById('billsSearchBar');
  if (search) {
    // Debounced rerender on input to avoid refetching every keystroke
    const debouncedRerender = (function(){
      let t = null;
      return function() {
        if (t) clearTimeout(t);
        t = setTimeout(()=>{ rerenderBillsCurrentTab(); }, 200);
      };
    })();
    search.addEventListener('input', ()=> { positionBillsSearchSuggestions(); autoSuggestBills(); showBillsSearchSuggestions(true); debouncedRerender(); });
    search.addEventListener('change', ()=> { positionBillsSearchSuggestions(); rerenderBillsCurrentTab(); });
    search.addEventListener('focus', ()=> { positionBillsSearchSuggestions(); showBillsSearchSuggestions(true); });
    search.addEventListener('blur', ()=> setTimeout(()=>showBillsSearchSuggestions(false), 120));
    search.addEventListener('keydown', (e)=>{
      const list = document.getElementById('billsSuggestList');
      const box = document.getElementById('billsSearchSuggestions');
      if (!list || box.style.display === 'none') return;
      const items = Array.from(list.querySelectorAll('.suggest-item'));
      if (!items.length) return;
      window.__billsSuggestIndex = (typeof window.__billsSuggestIndex === 'number') ? window.__billsSuggestIndex : -1;
      if (e.key === 'ArrowDown') { e.preventDefault(); window.__billsSuggestIndex = Math.min(items.length-1, window.__billsSuggestIndex + 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); window.__billsSuggestIndex = Math.max(0, window.__billsSuggestIndex - 1); }
      else if (e.key === 'Enter') {
        if (window.__billsSuggestIndex >= 0) {
          e.preventDefault();
          const item = items[window.__billsSuggestIndex];
          const token = item.getAttribute('data-token') || '';
          const acc = (window.__billsAccumulatedQuery || '').trim();
          const sep = acc ? ' ' : '';
          window.__billsAccumulatedQuery = `${acc}${sep}${token}`;
          search.value='';
          rerenderBillsCurrentTab();
          showBillsSearchSuggestions(false);
          window.__billsSuggestIndex = -1;
          search.blur();
        }
      }
      items.forEach((li, idx) => li.style.background = idx === window.__billsSuggestIndex ? '#f1f5f9' : 'transparent');
    });
  }
  const clr = document.getElementById('clearBillsFiltersBtn');
  if (clr) clr.onclick = ()=>{ if (search) search.value=''; window.__billsAccumulatedQuery=''; rerenderBillsCurrentTab(); showBillsSearchSuggestions(false); };

  const sug = document.getElementById('billsSearchSuggestions');
  if (sug) {
    renderBillsSuggestionTokens();
    sug.addEventListener('mousedown', (e)=>{
      const item = e.target.closest('.suggest-item');
      const valItem = e.target.closest('.suggest-value');
      e.preventDefault();
      if (item) {
        const token = item.getAttribute('data-token') || '';
        showBillsValueSuggestions(token);
      } else if (valItem) {
        const token = valItem.getAttribute('data-token') || '';
        const value = valItem.getAttribute('data-value') || '';
        if (search) {
          const acc = (window.__billsAccumulatedQuery || '').trim();
          const sep = acc ? ' ' : '';
          window.__billsAccumulatedQuery = `${acc}${sep}${token}${value}`;
          search.value='';
          rerenderBillsCurrentTab();
          showBillsSearchSuggestions(false);
          search.blur();
        }
      }
    });
    const backBtn = document.getElementById('billsSuggestBack');
    if (backBtn) backBtn.addEventListener('mousedown', (e)=>{ e.preventDefault(); renderBillsSuggestionTokens(); });
    sug.addEventListener('mousemove', (e)=>{
      const item = e.target.closest('.suggest-item');
      const valItem = e.target.closest('.suggest-value');
      document.querySelectorAll('#billsSuggestList .suggest-item').forEach(li => { li.style.background = li === item ? '#f8fafc' : 'transparent'; });
      document.querySelectorAll('#billsSuggestValues .suggest-value').forEach(li => { li.style.background = li === valItem ? '#f8fafc' : 'transparent'; });
    });
  }
}

function parseBillsSearch(queryStr) {
  const tokens = { vendor:'', project:'', status:'', date:'', amountOp:'', amountVal:'', ref:'', text:'',
                   vendorList:[], vendorIdList:[], projectList:[], projectIdList:[], statusList:[], refList:[] };
  const q = (queryStr || '').trim();
  if (!q) return { tokens };
  const parts = q.split(/\s+/);
  const rest = [];
  for (const part of parts) {
    const low = part.toLowerCase();
    const takeVal = (pfx) => part.slice(pfx.length);
    if (low.startsWith('vendor:')) { const v = takeVal('vendor:').toLowerCase(); tokens.vendorList.push(...v.split(',').filter(Boolean)); }
    else if (low.startsWith('vendorid:')) { const v = takeVal('vendorid:'); tokens.vendorIdList.push(...v.split(',').filter(Boolean)); }
    else if (low.startsWith('project:')) { const v = takeVal('project:'); tokens.projectList.push(...v.split(',').filter(Boolean)); }
    else if (low.startsWith('projectid:')) { const v = takeVal('projectid:'); tokens.projectIdList.push(...v.split(',').filter(Boolean)); }
    else if (low.startsWith('status:')) { const v = takeVal('status:').toLowerCase(); tokens.statusList.push(...v.split(',').filter(Boolean)); }
    else if (low.startsWith('date:')) tokens.date = takeVal('date:');
    else if (low.startsWith('amount:')) {
      const val = takeVal('amount:');
      const m = val.match(/^(>=|<=|>|<|=)?\s*(\-?\d+(?:\.\d+)?)$/);
      if (m) { tokens.amountOp = m[1] || '='; tokens.amountVal = m[2]; }
    }
    else if (low.startsWith('ref:')) { const v = takeVal('ref:'); tokens.refList.push(...v.split(',').filter(Boolean)); }
    else rest.push(part);
  }
  const dedupe = (arr)=>Array.from(new Set(arr.map(v=>String(v).trim()).filter(Boolean)));
  tokens.vendorList = dedupe(tokens.vendorList);
  tokens.vendorIdList = dedupe(tokens.vendorIdList);
  tokens.projectList = dedupe(tokens.projectList);
  tokens.projectIdList = dedupe(tokens.projectIdList);
  tokens.statusList = dedupe(tokens.statusList);
  tokens.refList = dedupe(tokens.refList);
  tokens.vendor = tokens.vendorList.join(',');
  tokens.vendorId = tokens.vendorIdList.join(',');
  tokens.project = tokens.projectList.join(',');
  tokens.projectId = tokens.projectIdList.join(',');
  tokens.status = tokens.statusList.join(',');
  tokens.ref = tokens.refList.join(',');
  tokens.text = rest.join(' ').toLowerCase();
  return { tokens };
}

function getBillsSearch() {
  const currentInput = document.getElementById('billsSearchBar')?.value || '';
  const combined = `${(window.__billsAccumulatedQuery || '').trim()} ${currentInput.trim()}`.trim();
  const query = parseBillsSearch(combined);
  renderBillsActiveFilterChips(query.tokens);
  return query;
}

function renderBillsActiveFilterChips(tokens) {
  const container = document.getElementById('billsActiveFilterChips');
  if (!container) return;
  const chipHtml = [];
  const pushChip = (key, value, displayLabel, friendlyKey) => {
    chipHtml.push(`
      <span class="filter-chip" data-key="${key}" data-value="${value}" style="display:inline-flex;align-items:center;gap:6px;padding:6px 10px;border-radius:999px;background:#eef2f7;color:#374151;border:1px solid #e5e7eb;font-size:.9em;">
        <span style="color:#0b5cab;font-weight:600">${friendlyKey || key}</span>
        <span>${displayLabel ?? value}</span>
        <button class="chip-remove" title="Remove" style="background:transparent;border:none;color:#6b7280;cursor:pointer;font-weight:700;"></button>
      </span>`);
  };
  // Prefer ID-based chips with display labels
  if (tokens.vendorIdList && tokens.vendorIdList.length) {
    const byId = new Map((window.__vendorsCache||[]).map(v => [String(v._id||''), v]));
    tokens.vendorIdList.forEach(id => {
      const label = byId.get(String(id))?.name || String(id);
      pushChip('vendorid:', String(id), label, 'Vendor');
    });
  } else {
    (tokens.vendorList || []).forEach(v => pushChip('vendor:', v, undefined, 'Vendor'));
  }
  if (tokens.projectIdList && tokens.projectIdList.length) {
    const byId = new Map((window.__projectsCache||[]).map(p => [String(p._id||p.id||p.projectId||''), p]));
    tokens.projectIdList.forEach(id => {
      const p = byId.get(String(id));
      const label = p?.name || p?.projectName || String(id);
      pushChip('projectid:', String(id), label, 'Project');
    });
  } else {
    (tokens.projectList || []).forEach(v => pushChip('project:', v, undefined, 'Project'));
  }
  (tokens.statusList || []).forEach(v => pushChip('status:', v, undefined, 'status'));
  if (tokens.date) pushChip('date:', tokens.date, undefined, 'date');
  if (tokens.amountOp) pushChip('amount:', `${tokens.amountOp}${tokens.amountVal}`, undefined, 'amount');
  (tokens.refList || []).forEach(v => pushChip('ref:', v, undefined, 'ref'));
  container.innerHTML = chipHtml.join('');
  container.querySelectorAll('.chip-remove').forEach(btn=>{
    btn.addEventListener('click', (e)=>{
      const chip = e.target.closest('.filter-chip');
      if (!chip) return;
      const key = chip.getAttribute('data-key') || '';
      const value = chip.getAttribute('data-value') || '';
      removeBillsFilterToken(key, value);
    });
  });
}

function removeBillsFilterToken(key, value) {
  const currentInput = document.getElementById('billsSearchBar')?.value || '';
  const combined = `${(window.__billsAccumulatedQuery || '').trim()} ${currentInput.trim()}`.trim();
  const { tokens } = parseBillsSearch(combined);
  const normVal = (value || '').toLowerCase();
  const removeFrom = (list) => {
    const idx = list.findIndex(v => v.toLowerCase() === normVal);
    if (idx >= 0) list.splice(idx, 1);
  };
  switch (key) {
    case 'vendor:': removeFrom(tokens.vendorList); break;
    case 'vendorid:': removeFrom(tokens.vendorIdList); break;
    case 'project:': removeFrom(tokens.projectList); break;
    case 'projectid:': removeFrom(tokens.projectIdList); break;
    case 'status:': removeFrom(tokens.statusList); break;
    case 'ref:': removeFrom(tokens.refList); break;
    case 'date:': tokens.date = ''; break;
    case 'amount:': tokens.amountOp = ''; tokens.amountVal = ''; break;
  }
  const parts = [];
  if (tokens.vendorIdList.length) parts.push(`vendorid:${tokens.vendorIdList.join(',')}`);
  else if (tokens.vendorList.length) parts.push(`vendor:${tokens.vendorList.join(',')}`);
  if (tokens.projectIdList.length) parts.push(`projectid:${tokens.projectIdList.join(',')}`);
  else if (tokens.projectList.length) parts.push(`project:${tokens.projectList.join(',')}`);
  if (tokens.statusList.length) parts.push(`status:${tokens.statusList.join(',')}`);
  if (tokens.refList.length) parts.push(`ref:${tokens.refList.join(',')}`);
  if (tokens.date) parts.push(`date:${tokens.date}`);
  if (tokens.amountOp) parts.push(`amount:${tokens.amountOp}${tokens.amountVal}`);
  window.__billsAccumulatedQuery = parts.join(' ').trim();
  const search = document.getElementById('billsSearchBar');
  if (search) search.value = '';
  rerenderBillsCurrentTab();
}

function showBillsSearchSuggestions(show) {
  const box = document.getElementById('billsSearchSuggestions');
  if (!box) return;
  if (show) renderBillsSuggestionTokens();
  box.style.display = show ? 'block' : 'none';
}

function positionBillsSearchSuggestions() {
  const bar = document.getElementById('billsFilterBar');
  const input = document.getElementById('billsSearchBar');
  const box = document.getElementById('billsSearchSuggestions');
  if (!bar ||!input ||!box) return;
  const barRect = bar.getBoundingClientRect();
  const inRect = input.getBoundingClientRect();
  const left = inRect.left - barRect.left;
  const top = inRect.bottom - barRect.top + 6;
  box.style.left = `${left}px`;
  box.style.top = `${top}px`;
  box.style.minWidth = `${Math.max(inRect.width, 320)}px`;
}

function renderBillsSuggestionTokens() {
  const list = document.getElementById('billsSuggestList');
  const title = document.getElementById('billsSuggestTitle');
  const values = document.getElementById('billsSuggestValues');
  const backBtn = document.getElementById('billsSuggestBack');
  if (!list) return;
  const tokens = ['vendorid:','projectid:','status:','date:','amount:','ref:'];
  list.innerHTML = tokens.map(k => {
    const display = k === 'vendorid:' ? 'Vendor' : (k === 'projectid:' ? 'Project' : k.replace(':',''));
    return `
    <li class='suggest-item' data-token='${k}' style='padding:8px 12px;cursor:pointer;display:flex;gap:8px;align-items:center;'>
      <span style='font-weight:600;color:#1f2937'>${display}</span>
      <span style='font-size:.85em;color:#6b7280'>Add ${display} filter</span>
    </li>`;
  }).join('');
  if (title) title.textContent = 'Choose a filter';
  if (backBtn) backBtn.style.display = 'none';
  if (values) { values.style.display = 'none'; values.innerHTML = ''; }
  list.style.display = 'block';
}

function showBillsValueSuggestions(token) {
  const list = document.getElementById('billsSuggestList');
  const values = document.getElementById('billsSuggestValues');
  const title = document.getElementById('billsSuggestTitle');
  const backBtn = document.getElementById('billsSuggestBack');
  if (!list ||!values ||!title) return;
  let items = [];
  if (token === 'vendorid:') {
    items = (window.__vendorsCache || []).map(v=>({label: v.name || 'Unknown', value: String(v._id||'')}));
  } else if (token === 'projectid:') {
    const projects = window.__projectsCache || [];
    items = projects.map(p=>({label: p.name || p.projectName || (p._id||p.id||''), value: String(p._id||p.id||p.projectId||'')}));
  } else if (token === 'status:') {
    items = ['Pending','Approved','Paid','Rejected'].map(v=>({label:v, value:v.toLowerCase()}));
  } else if (token === 'date:') {
    const now = new Date();
    items = Array.from({length:6}, (_,i)=>{
      const d = new Date(now.getFullYear(), now.getMonth()-i, 1);
      const label = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
      return {label, value:label};
    });
  } else if (token === 'amount:') {
    items = ['>100','>500','>1000','<100','<500','=0'].map(v=>({label:v, value:v}));
  } else if (token === 'ref:') {
    items = []; // leave empty; user types specific refs
  }
  if (title) title.textContent = `Choose a value for ${token}`;
  if (backBtn) backBtn.style.display = 'inline';
  list.style.display = 'none';
  values.innerHTML = items.map(it=>`<li class='suggest-value' data-token='${token}' data-value='${it.value}' style='padding:8px 12px;cursor:pointer;display:flex;gap:8px;align-items:center;'>
    <span style='font-weight:600;color:#1f2937'>${it.label}</span>
  </li>`).join('');
  values.style.display = items.length ? 'block' : 'none';
}

function autoSuggestBills() {
  const inp = document.getElementById('billsSearchBar');
  const val = (inp?.value || '').trim();
  const match = val.match(/(vendorid:|projectid:|status:|date:|amount:|ref:)([^\s]*)$/i);
  if (match) {
    const token = match[1].toLowerCase();
    const partial = match[2].toLowerCase();
    showBillsValueSuggestions(token);
    const values = document.getElementById('billsSuggestValues');
    if (values && partial) {
      Array.from(values.querySelectorAll('.suggest-value')).forEach(li => {
        const v = (li.getAttribute('data-value') || '').toLowerCase();
        li.style.display = v.includes(partial) ? 'flex' : 'none';
      });
    }
  } else {
    renderBillsSuggestionTokens();
  }
}

function rerenderBillsCurrentTab() {
  const active = document.querySelector('.bills-tab.active')?.getAttribute('data-tab') || 'inbox';
  if (active === 'waiting') return fetchAndRenderInvoices('Pending', 'bills-waiting-tbody');
  if (active === 'approved') return fetchAndRenderInvoices('Approved', 'bills-approved-tbody');
  if (active === 'paid') return fetchAndRenderInvoices('Paid', 'bills-paid-tbody');
  if (active === 'all') return fetchAndRenderInvoices(null, 'bills-all-tbody');
  return fetchAndRenderInvoices('__inbox__', 'bills-inbox-tbody');
}




