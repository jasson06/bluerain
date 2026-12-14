
    function showLoader() {
      document.getElementById('loader').style.display = 'flex';
    }
    
    function hideLoader() {
      document.getElementById('loader').style.display = 'none';
    }


        function showToast(message) {
      let toast = document.getElementById('toast');
      
      // If toast element doesn't exist, create it dynamically
      if (!toast) {
        toast = document.createElement('div');
        toast.id = 'toast';
        toast.style.cssText = `
          position: fixed;
          top: 30px;
          left: 50%;
          transform: translateX(-50%);
          background: linear-gradient(to right, #0ea5e9, #3b82f6);
          color: white;
          padding: 14px 24px;
          border-radius: 8px;
          display: none;
          z-index: 9999;
          font-weight: 500;
          font-size: 15px;
          box-shadow: 0 4px 12px rgba(0,0,0,0.15);
          transition: opacity 0.3s ease, transform 0.3s ease;
          pointer-events: none;
        `;
        document.body.appendChild(toast);
      }
      
      toast.textContent = message;
      toast.style.display = 'block';
      setTimeout(() => { toast.style.display = 'none'; }, 3000);
    }
    

let projectSearchInput = null;
let projectSearchClearBtn = null;
let projectNoResultsEl = null;
const projectSearchState = { activeTabIndex: 0, isSearchActive: false };

// Keep Google Maps callback globally available immediately.
window.__dashboardMapsLoaded = false;
window.__dashboardDomReady = false;
window.__dashboardInitMap = null;
window.initMap = function () {
  window.__dashboardMapsLoaded = true;
  if (window.__dashboardDomReady && typeof window.__dashboardInitMap === "function") {
    window.__dashboardInitMap();
  }
};

function restoreProjectColumnsToActiveTab() {
  const columns = document.querySelectorAll('.column');
  const tabs = document.querySelectorAll('.tab');

  columns.forEach((column, idx) => {
    column.style.display = idx === projectSearchState.activeTabIndex ? 'block' : 'none';
  });

  tabs.forEach((tab, idx) => {
    if (idx === projectSearchState.activeTabIndex) {
      tab.classList.add('active');
    } else {
      tab.classList.remove('active');
    }
  });
}

function applyProjectSearchFilter() {
  const columns = document.querySelectorAll('.column');
  if (!columns.length) return;

  const query = (projectSearchInput ? projectSearchInput.value : '').trim().toLowerCase();
  const hasQuery = query.length > 0;
  const tabs = document.querySelectorAll('.tab');

  if (projectSearchClearBtn) {
    projectSearchClearBtn.style.display = hasQuery ? 'inline-flex' : 'none';
  }

  let totalMatches = 0;

  columns.forEach(column => {
    const items = column.querySelectorAll('.item');
    let columnMatches = 0;

    items.forEach(item => {
      const hay = String(item.dataset.search || item.textContent || '').toLowerCase();
      const isMatch = !hasQuery || hay.includes(query);
      item.style.display = isMatch ? '' : 'none';
      if (isMatch) {
        columnMatches++;
        totalMatches++;
      }
    });

    if (hasQuery) {
      column.style.display = columnMatches > 0 ? 'block' : 'none';
    } else {
      column.style.display = '';
    }
  });

  if (!hasQuery) {
    projectSearchState.isSearchActive = false;
    if (projectNoResultsEl) {
      projectNoResultsEl.style.display = 'none';
    }
    restoreProjectColumnsToActiveTab();
    return;
  }

  projectSearchState.isSearchActive = true;
  tabs.forEach(tab => tab.classList.remove('active'));

  if (projectNoResultsEl) {
    projectNoResultsEl.style.display = totalMatches === 0 ? 'block' : 'none';
  }
}



document.addEventListener('DOMContentLoaded', async () => {

    // ✅ Check if managerId is in localStorage, if not, redirect to login page
    const managerId = localStorage.getItem("managerId");
    if (!managerId) {
        console.warn("❌ No Manager ID found. Redirecting to login...");
        window.location.href = "/project-manager-auth.html"; // Redirect to login page
        return;
    }

   

    // ✅ Fetch manager name and display in header label
    try {
        const res = await fetch(`/api/managers/${managerId}?t=${Date.now()}`);
        if (res.ok) {
            const data = await res.json();
            const name = data.name || data.managername || data.manager?.name || "";
            const label = document.getElementById("manager-name-label");
            if (label && name) {
                label.textContent = `Welcome (${name})`;
                label.style.display = "block";
            }
        }
    } catch (e) {
        console.warn("Could not fetch manager name.", e);
    }

    setTimeout(() => {
        updateProjectCounts(); // Give time for API responses
    }, 500);

    projectSearchInput = document.getElementById('project-search-input');
    projectSearchClearBtn = document.getElementById('project-search-clear');
    projectNoResultsEl = document.getElementById('project-search-no-results');

    if (projectSearchInput) {
      projectSearchInput.addEventListener('input', applyProjectSearchFilter);
    }

    if (projectSearchClearBtn) {
      projectSearchClearBtn.addEventListener('click', () => {
        if (!projectSearchInput) return;
        projectSearchInput.value = '';
        applyProjectSearchFilter();
        projectSearchInput.focus();
      });
    }

    
    // Tab Navigation
    const tabs = document.querySelectorAll('.tab');
    const columns = document.querySelectorAll('.column');

    if (tabs.length && columns.length) {
      let activeProjectsIndex = 0;

      tabs.forEach((tab, index) => {
        if (tab.textContent.includes('Active') || tab.textContent.includes('In Progress')) {
          activeProjectsIndex = index;
        }

        tab.addEventListener('click', () => {
          if (projectSearchInput && projectSearchInput.value.trim() !== '') {
            projectSearchInput.value = '';
          }
          projectSearchState.activeTabIndex = index;
          projectSearchState.isSearchActive = false;
          applyProjectSearchFilter();
        });
      });

      projectSearchState.activeTabIndex = activeProjectsIndex;
      restoreProjectColumnsToActiveTab();
      applyProjectSearchFilter();
    }

    // Drag and Drop for Columns
    let draggedCard = null;

    document.querySelectorAll('.card').forEach((card) => {
        card.addEventListener('dragstart', () => {
            draggedCard = card;
        });

        card.addEventListener('dragend', () => {
            draggedCard = null; // Clear after drag ends
        });
    });

    document.querySelectorAll('.column').forEach((column) => {
        column.addEventListener('dragover', (e) => e.preventDefault());

        column.addEventListener('drop', async () => {
            if (draggedCard) {
                const taskId = draggedCard.dataset.id;
                const newStatus = column.dataset.status;

                if (!taskId || !newStatus) {
                    console.error('Missing task ID or column status.');
                    return;
                }

                try {
                    const response = await fetch(`/api/update-task/${taskId}`, {
                        method: 'PUT',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ status: newStatus }),
                    });

                    if (response.ok) {
                        column.appendChild(draggedCard);
                    } else {
                        const errorData = await response.json();
                        console.error('Error updating task:', errorData.error);
                        alert('Failed to update task status!');
                    }
                } catch (error) {
                    console.error('Error updating task status:', error);
                }
            }
        });
    });


    let map;
  let geocoder;
let markers = [];
let markerCluster;
const geocodeCache = new Map();
const projectFilters = {
  active: true,
  upcoming: true,
  completed: true,
  onMarket: true
};

const projectTypeFilters = {
  residential: true,
  multifamily: true
};

function normalizeProjectType(typeValue) {
  const normalized = String(typeValue || "").trim().toLowerCase();
  if (normalized.includes("res")) return "residential";
  if (normalized.includes("multi")) return "multifamily";
  return "";
}

function passesProjectTypeFilter(project) {
  const normalizedType = normalizeProjectType(project?.type);
  if (!normalizedType) return true;
  return !!projectTypeFilters[normalizedType];
}







    // Form Submissions
    const formConfigurations = [
        { formId: 'add-project-form', apiEndpoint: '/api/add-project' },
        { formId: 'add-client-form', apiEndpoint: '/api/add-client' },
        { formId: 'add-estimate-form', apiEndpoint: '/api/add-estimate' },
        { formId: 'add-task-form', apiEndpoint: '/api/add-task' },
        { formId: 'add-vendor-form', apiEndpoint: '/api/add-vendor' },
    ];

    formConfigurations.forEach(({ formId, apiEndpoint }) => {
        const form = document.getElementById(formId);
        if (form) {
            form.addEventListener('submit', async (event) => {
                event.preventDefault();

                const formData = new FormData(form);
                const payload = Object.fromEntries(formData.entries());

                // Handle specific payload restructuring
                if (formId === 'add-project-form') {
                    payload.address = {
                        addressLine1: payload.addressLine1 || '',
                        addressLine2: payload.addressLine2 || '',
                        city: payload.city || '',
                        state: payload.state || '',
                        zip: payload.zip || '',
                    };
                    delete payload.addressLine1;
                    delete payload.addressLine2;
                    delete payload.city;
                    delete payload.state;
                    delete payload.zip;
                }

                // Validate form data before submission
                if (!validatePayload(payload, formId)) return;

                try {
                    const response = await fetch(`${apiEndpoint}`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(payload),
                    });

                    if (response.ok) {
                      showToast(`${formId.replace('-', ' ')} submitted successfully!`);
                        form.reset();
                    } else {
                        const error = await response.json();
                        showToast(`Error: ${error.error || 'An unexpected error occurred.'}`);
                    }
                } catch (error) {
                    console.error(`Error submitting form ${formId}:`, error);
                    showToast('An error occurred while submitting the form. Please try again.');
                }
            });
        }
    });

    /**
     * Validate the form payload before sending it to the server.
     * @param {Object} payload - The form data.
     * @param {string} formId - The ID of the form being validated.
     * @returns {boolean} - Returns true if valid, false otherwise.
     */
    function validatePayload(payload, formId) {
        const errors = [];

        if (formId === 'add-project-form') {
            if (!payload.name) errors.push('Project name is required.');   
            if (!payload.type) errors.push('Project type is required.');
            
        }

        if (formId === 'add-client-form') {
          payload.address = payload.address || '';
      
          if (!payload.name) errors.push('Client name is required.');
          if (!payload.email) errors.push('Client email is required.');
          if (!payload.phone) errors.push('Client phone is required.');
          if (!payload.address) errors.push('Client address is required.');
      }
      

        if (formId === 'add-estimate-form') {
            if (!payload.name) errors.push('Estimate name is required.');
            if (!payload.amount || isNaN(payload.amount)) errors.push('A valid amount is required.');
        }

        if (formId === 'add-task-form') {
            if (!payload.title) errors.push('Task title is required.');
        }

        if (formId === 'add-vendor-form') {
            if (!payload.name) errors.push('Vendor name is required.');
            if (!payload.email) errors.push('Vendor email is required.');
        }

        if (errors.length > 0) {
          showToast(`Please fix the following errors:\n- ${errors.join('\n- ')}`);
            return false;
        }

        return true;
    }

    
function renderUtilityIconsForProject(project) {
  // Example: expects project.utilityAccounts = { water: {status}, gas: {status}, electricity: {status} }
  if (!project.utilityAccounts) return '';
  const utilities = [
    { key: 'water', icon: 'fa-tint', label: 'Water' },
    { key: 'gas', icon: 'fa-fire', label: 'Gas' },
    { key: 'electricity', icon: 'fa-bolt', label: 'Electricity' }
  ];
  return `
    <span class="project-utilities-icons" style="display:inline-flex;gap:8px;vertical-align:middle;">
      ${utilities.map(util => {
        const acc = project.utilityAccounts[util.key] || {};
        let color = '#bdbdbd'; // default gray
        let tooltip = util.label;
        if (util.key === 'water') {
          if (acc.status === 'active' || acc.status === 'on') {
            color = '#27ae60';
            tooltip = 'Water Connected';
          } else if (acc.status === 'disconnected' || acc.status === 'off') {
            color = '#e74c3c';
            tooltip = 'Water Disconnected';
          } else {
            tooltip = 'Water Status Unknown';
          }
        }
        if (util.key === 'gas') {
          if (acc.status === 'active' || acc.status === 'on') {
            color = '#27ae60';
            tooltip = 'Gas Active';
          } else if (acc.status === 'disconnected' || acc.status === 'off') {
            color = '#e74c3c';
            tooltip = 'Gas Disconnected';
          } else {
            tooltip = 'Gas Status Unknown';
          }
        }
        if (util.key === 'electricity') {
          if (acc.status === 'active' || acc.status === 'on') {
            color = '#27ae60';
            tooltip = 'Electricity On';
          } else if (acc.status === 'disconnected' || acc.status === 'off') {
            color = '#e74c3c';
            tooltip = 'Electricity Off';
          } else {
            tooltip = 'Electricity Status Unknown';
          }
        }
        return `<i class="fas ${util.icon}" title="${tooltip}" style="color:${color};font-size:1.2em;cursor:help;"></i>`;
      }).join('')}
    </span>
  `;
}



// Function to navigate to the details page
function navigateToDetails(section, id) {
    const baseURL = window.location.origin; // Automatically detects the current base URL
    const fullURL = `${baseURL}/details/${section}/${id}`;
 
    window.location.href = fullURL; // Navigate to the constructed URL
  }
  
  // Function to load projects dynamically
async function loadProjects() {
  const projectsList = document.getElementById('projects-list');
    projectsList.innerHTML = `<div id="projects-list-loader" style="display:flex;justify-content:center;align-items:center;height:120px;">
    <div style="border:5px solid #e5e7eb;border-top:5px solid #3b82f6;border-radius:50%;width:38px;height:38px;animation:spin 0.8s linear infinite;"></div>
  </div>`;

  // 📅 Get today's date in YYYY-MM-DD
  const today = new Date().toISOString().split("T")[0];

  

  try {
    // Fetch projects, today's updates, and all estimates
    const [projectsRes, updatesRes, estimatesRes] = await Promise.all([
      fetch('/api/projects'),
      fetch(`/api/daily-updates?date=${today}`),
      fetch('/api/estimates')
    ]);

    if (!projectsRes.ok || !updatesRes.ok || !estimatesRes.ok) throw new Error('Failed to fetch data');

    const projectsData = await projectsRes.json();
    const updatesData = await updatesRes.json();
    const estimatesData = await estimatesRes.json();

    // Count updates by projectId
    const updateCounts = {};
    updatesData.updates.forEach(update => {
      const id = update.projectId;
      updateCounts[id] = (updateCounts[id] || 0) + 1;
    });

    projectsList.innerHTML = '';

    if (!projectsData.projects.length) {
      projectsList.innerHTML = '<p>No projects found.</p>';
    } else {
      projectsData.projects.forEach((project) => {
        const count = updateCounts[project._id] || 0;

        // Find all estimates for this project
        const projectEstimates = estimatesData.estimates
          ? estimatesData.estimates.filter(e => {
              // Support both string and object for projectId
              if (typeof e.projectId === 'object' && e.projectId?._id) {
                return e.projectId._id.toString() === project._id.toString();
              }
              return e.projectId?.toString() === project._id.toString();
            })
          : [];

        // Calculate progress (robust, like details-project.js)
        let totalItems = 0, completedItems = 0;
        projectEstimates.forEach(est => {
          (est.lineItems || []).forEach(cat => {
            (cat.items || []).forEach(item => {
              totalItems++;
              if (item.status === "completed" || item.status === "approved") completedItems++;
            });
          });
        });
        const percent = totalItems ? Math.round((completedItems / totalItems) * 100) : 0;

        const itemDiv = document.createElement('div');
        itemDiv.className = 'item';
        itemDiv.addEventListener('click', () => navigateToDetails('projects', project._id));

        const projectAddress = project.address || {};
        const searchAddressParts = [
          projectAddress.addressLine1,
          projectAddress.addressLine2,
          projectAddress.city,
          projectAddress.state,
          projectAddress.zip
        ].filter(Boolean).join(' ');
        itemDiv.dataset.search = [project.name || '', searchAddressParts, project.code || '', 'in progress'].join(' ').toLowerCase();
        itemDiv.dataset.status = 'in-progress';

        itemDiv.innerHTML = `
          <div class="project-item-header">
            <p>${project.name} ${renderUtilityIconsForProject(project)}</p>
            ${count > 0 ? `
              <span class="activity-badge" style="position:absolute;top:10px;right:55px;z-index:2;" data-tooltip="${count} update${count > 1 ? 's' : ''} today">
                ${count}
              </span>` : ''
            }
          </div>

          <small>${project.address.addressLine1}, ${project.address.city}, ${project.address.state}, ${project.address.zip}</small>
          <small>Lockbox Code: ${project.code || 'N/A'}</small>
                    <div class="project-progress-bar">
            <div class="project-progress-label">
              
              <span>${percent}%</span>
            </div>
            <div class="project-progress-bar-bg">
              <div class="project-progress-bar-fill" style="width:${percent}%;"></div>
            </div>
          </div>
        `;

        addEditIconToProjectCard(itemDiv, project);
        projectsList.appendChild(itemDiv);
      });

      // Enable mobile tap support for tooltips
      document.addEventListener('click', (e) => {
        const allBadges = document.querySelectorAll('.activity-badge');
        allBadges.forEach(badge => badge.classList.remove('tooltip-visible'));

        const isBadge = e.target.classList.contains('activity-badge');
        if (isBadge) {
          e.stopPropagation();
          e.target.classList.add('tooltip-visible');
          setTimeout(() => {
            e.target.classList.remove('tooltip-visible');
          }, 2000);
        }
      });
    }
  } catch (error) {
    console.error('Error loading projects:', error);
    projectsList.innerHTML = '<p>Error loading projects. Please try again later.</p>';
  } finally {
       // Remove loader from projects list panel only
    const loaderDiv = document.getElementById("projects-list-loader");
    if (loaderDiv) loaderDiv.remove();
    applyProjectSearchFilter();
  }
}
  
  
  



  
// ✅ Function to load upcoming and on-hold projects dynamically
async function loadUpcomingProjects() {
    const projectsList = document.getElementById("Upcoming-projects-list");
    projectsList.innerHTML = "<p>Loading...</p>";
  
    const today = new Date().toISOString().split("T")[0];
  
    

    try {
      // Fetch upcoming projects and today's updates
      const [projectsRes, updatesRes] = await Promise.all([
        fetch("/api/upcoming-projects"),
        fetch(`/api/daily-updates?date=${today}`)
      ]);
  
      if (!projectsRes.ok || !updatesRes.ok) throw new Error("Failed to fetch data");
  
      const { projects } = await projectsRes.json();
      const { updates } = await updatesRes.json();
  
      // Count updates by projectId
      const updateCounts = {};
      updates.forEach(update => {
        const id = update.projectId;
        updateCounts[id] = (updateCounts[id] || 0) + 1;
      });
  
      projectsList.innerHTML = "";
  
      if (!projects || projects.length === 0) {
        projectsList.innerHTML = "<p>No upcoming or on-hold projects found.</p>";
        return;
      }
  
      projects.forEach((project) => {
        const count = updateCounts[project._id] || 0;
  
        const itemDiv = document.createElement("div");
        itemDiv.className = "item";
        itemDiv.addEventListener("click", () => navigateToDetails("projects", project._id));

        const projectAddress = project.address || {};
        const searchAddressParts = [
          projectAddress.addressLine1,
          projectAddress.addressLine2,
          projectAddress.city,
          projectAddress.state,
          projectAddress.zip
        ].filter(Boolean).join(' ');
        itemDiv.dataset.search = [project.name || '', searchAddressParts, project.code || '', 'upcoming'].join(' ').toLowerCase();
        itemDiv.dataset.status = 'upcoming';
  
        const fullAddress = `${project.address.addressLine1 || ""} ${project.address.addressLine2 || ""}, ${project.address.city}, ${project.address.state} ${project.address.zip || ""}`;
  
        itemDiv.innerHTML = `
          <div class="project-item-header">
            <p>${project.name}</p>
    ${count > 0 ? `
      <span class="activity-badge" style="position:absolute;top:10px;right:55px;z-index:2;" data-tooltip="${count} update${count > 1 ? 's' : ''} today">
        ${count}
      </span>` : ''
    }
          </div>
          <small>${fullAddress}</small>
          <small>Lockbox Code: ${project.code || 'N/A'}</small>
        `;
        
        addEditIconToProjectCard(itemDiv, project);
        projectsList.appendChild(itemDiv);
      });
  
      // Reuse tooltip tap support
      document.addEventListener("click", (e) => {
        const allBadges = document.querySelectorAll(".activity-badge");
        allBadges.forEach(badge => badge.classList.remove("tooltip-visible"));
  
        if (e.target.classList.contains("activity-badge")) {
          e.stopPropagation();
          e.target.classList.add("tooltip-visible");
          setTimeout(() => {
            e.target.classList.remove("tooltip-visible");
          }, 2000);
        }
      });
  
    } catch (error) {
      console.error("❌ Error loading upcoming projects:", error);
      projectsList.innerHTML = "<p>Error loading upcoming projects. Please try again later.</p>";
    } finally {
      
      applyProjectSearchFilter();
    }
  }
  
  
  // ✅ Function to Load on market Projects Dynamically
  async function loadOnMarketProjects() {
    const projectsList = document.getElementById("on-market-projects-list");
    projectsList.innerHTML = "<p>Loading...</p>";
  
    const today = new Date().toISOString().split("T")[0];
  
   

    try {
      const [projectsRes, updatesRes] = await Promise.all([
        fetch("/api/on-market-projects"),
        fetch(`/api/daily-updates?date=${today}`)
      ]);
  
      if (!projectsRes.ok || !updatesRes.ok) throw new Error("Failed to fetch data");
  
      const { projects } = await projectsRes.json();
      const { updates } = await updatesRes.json();
  
      // Count updates by projectId
      const updateCounts = {};
      updates.forEach(update => {
        const id = update.projectId;
        updateCounts[id] = (updateCounts[id] || 0) + 1;
      });
  
      projectsList.innerHTML = "";
  
      if (!projects || projects.length === 0) {
        projectsList.innerHTML = "<p>No 'On Market' projects found.</p>";
        return;
      }
  
      projects.forEach((project) => {
        const count = updateCounts[project._id] || 0;
  
        const itemDiv = document.createElement("div");
        itemDiv.className = "item";
        itemDiv.addEventListener("click", () => navigateToDetails("projects", project._id));

        const projectAddress = project.address || {};
        const searchAddressParts = [
          projectAddress.addressLine1,
          projectAddress.addressLine2,
          projectAddress.city,
          projectAddress.state,
          projectAddress.zip
        ].filter(Boolean).join(' ');
        itemDiv.dataset.search = [project.name || '', searchAddressParts, project.code || '', 'on market'].join(' ').toLowerCase();
        itemDiv.dataset.status = 'on-market';
  
        const fullAddress = `${project.address.addressLine1 || ""} ${project.address.addressLine2 || ""}, ${project.address.city}, ${project.address.state} ${project.address.zip || ""}`;
  
        itemDiv.innerHTML = `
          <div class="project-item-header">
            <p>${project.name} ${renderUtilityIconsForProject(project)}</p>
    ${count > 0 ? `
      <span class="activity-badge" style="position:absolute;top:10px;right:55px;z-index:2;" data-tooltip="${count} update${count > 1 ? 's' : ''} today">
        ${count}
      </span>` : ''
    }
          </div>
          <small>${fullAddress}</small>
          <small>Lockbox Code: ${project.code || 'N/A'}</small>
        `;
        
        addEditIconToProjectCard(itemDiv, project);
        projectsList.appendChild(itemDiv);
      });
  
      // Tooltip tap support
      document.addEventListener("click", (e) => {
        const allBadges = document.querySelectorAll(".activity-badge");
        allBadges.forEach(badge => badge.classList.remove("tooltip-visible"));
  
        if (e.target.classList.contains("activity-badge")) {
          e.stopPropagation();
          e.target.classList.add("tooltip-visible");
          setTimeout(() => {
            e.target.classList.remove("tooltip-visible");
          }, 2000);
        }
      });
  
    } catch (error) {
      console.error("❌ Error loading 'On Market' projects:", error);
      projectsList.innerHTML = "<p>Error loading 'On Market' projects. Please try again later.</p>";
    } finally {
      
      applyProjectSearchFilter();
    }
  }
  


  // ✅ Function to Load Completed Projects Dynamically
  async function loadCompletedProjects() {
    const projectsList = document.getElementById("completed-projects-list");
    projectsList.innerHTML = "<p>Loading...</p>"; // Show loading message
  
    const today = new Date().toISOString().split("T")[0];
  
   

    try {
      // Fetch completed projects and today's updates
      const [projectsRes, updatesRes] = await Promise.all([
        fetch("/api/completed-projects"),
        fetch(`/api/daily-updates?date=${today}`)
      ]);
  
      if (!projectsRes.ok || !updatesRes.ok) throw new Error("Failed to fetch data");
  
      const { projects } = await projectsRes.json();
      const { updates } = await updatesRes.json();
  
      // Count updates by projectId
      const updateCounts = {};
      updates.forEach(update => {
        const id = update.projectId;
        updateCounts[id] = (updateCounts[id] || 0) + 1;
      });
  
      projectsList.innerHTML = "";
  
      if (!projects || projects.length === 0) {
        projectsList.innerHTML = "<p>No completed projects found.</p>";
      } else {
        projects.forEach((project) => {
          const count = updateCounts[project._id] || 0;
  
          const itemDiv = document.createElement("div");
          itemDiv.className = "item";
          itemDiv.addEventListener("click", () => navigateToDetails("projects", project._id));

          const projectAddress = project.address || {};
          const searchAddressParts = [
            projectAddress.addressLine1,
            projectAddress.addressLine2,
            projectAddress.city,
            projectAddress.state,
            projectAddress.zip
          ].filter(Boolean).join(' ');
          itemDiv.dataset.search = [project.name || '', searchAddressParts, project.code || '', 'completed'].join(' ').toLowerCase();
          itemDiv.dataset.status = 'completed';
  
          itemDiv.innerHTML = `
            <div class="project-item-header">
              <p>${project.name} ${renderUtilityIconsForProject(project)}</p>
    ${count > 0 ? `
      <span class="activity-badge" style="position:absolute;top:10px;right:55px;z-index:2;" data-tooltip="${count} update${count > 1 ? 's' : ''} today">
        ${count}
      </span>` : ''
    }
            </div>
            <small>${project.address.addressLine1}, ${project.address.city}, ${project.address.state}, ${project.address.zip}</small>
            <small>Lockbox Code: ${project.code || 'N/A'}</small>
            <span class="status">✔ Completed</span>
          `;

          addEditIconToProjectCard(itemDiv, project);
          projectsList.appendChild(itemDiv);
        });
  
        // Enable mobile tap support for tooltips
        document.addEventListener("click", (e) => {
          const allBadges = document.querySelectorAll(".activity-badge");
          allBadges.forEach(badge => badge.classList.remove("tooltip-visible"));
  
          if (e.target.classList.contains("activity-badge")) {
            e.stopPropagation();
            e.target.classList.add("tooltip-visible");
            setTimeout(() => {
              e.target.classList.remove("tooltip-visible");
            }, 2000);
          }
        });
      }
    } catch (error) {
      console.error("❌ Error loading completed projects:", error);
      projectsList.innerHTML = "<p>Error loading completed projects. Please try again later.</p>";
    } finally {
      
      applyProjectSearchFilter();
    }
  }
  

// ✅ Call function on page load
document.addEventListener("DOMContentLoaded", () => {
    loadCompletedProjects();
});


function openNewProjectModal() {
  openProjectEditModal({});
}

window.openNewProjectModal = openNewProjectModal;

function openNewClientModal() {
  let modal = document.getElementById('clientCreateModal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'clientCreateModal';
    modal.className = 'modal';
    modal.innerHTML = `
      <div class="modal-content client-modal-content">
        <span class="close" id="closeClientCreateModal">&times;</span>
        <div class="client-modal-header">
          <p class="client-modal-kicker">Client Workspace</p>
          <h3>Create Client</h3>
          <p class="client-modal-subtitle">Add a client profile without leaving the dashboard.</p>
        </div>
        <form id="clientCreateForm">
          <div class="client-modal-grid">
            <section class="client-modal-section client-modal-section-full">
              <div class="client-modal-section-header">
                <h4>Contact Details</h4>
                <p>Save the information you need for jobs, estimates, and communication.</p>
              </div>
              <div class="client-modal-fields">
                <div class="client-field client-field-span-2">
                  <label for="newClientName">Client Name</label>
                  <input id="newClientName" name="name" type="text" required />
                </div>
                <div class="client-field client-field-span-2">
                  <label for="newClientAddress">Address</label>
                  <input id="newClientAddress" name="address" type="text" required />
                </div>
                <div class="client-field">
                  <label for="newClientEmail">Email</label>
                  <input id="newClientEmail" name="email" type="email" required />
                </div>
                <div class="client-field">
                  <label for="newClientPhone">Phone</label>
                  <input id="newClientPhone" name="phone" type="tel" required />
                </div>
              </div>
            </section>
          </div>
          <div class="client-modal-actions">
            <button type="button" class="btn-secondary" id="cancelClientCreateButton">Cancel</button>
            <button type="submit" class="btn-primary">Create Client</button>
          </div>
        </form>
      </div>
    `;
    document.body.appendChild(modal);

    const closeClientModal = () => {
      modal.style.display = 'none';
    };

    document.getElementById('closeClientCreateModal').onclick = closeClientModal;
    document.getElementById('cancelClientCreateButton').onclick = closeClientModal;
    modal.onclick = (e) => { if (e.target === modal) closeClientModal(); };

    document.getElementById('clientCreateForm').onsubmit = async function(e) {
      e.preventDefault();

      const payload = {
        name: document.getElementById('newClientName').value.trim(),
        address: document.getElementById('newClientAddress').value.trim(),
        email: document.getElementById('newClientEmail').value.trim(),
        phone: document.getElementById('newClientPhone').value.trim()
      };

      if (!payload.name || !payload.address || !payload.email || !payload.phone) {
        showToast('Please complete all client fields.');
        return;
      }

      try {
        const response = await fetch('/api/add-client', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });

        if (!response.ok) {
          throw new Error('Failed to create client');
        }

        modal.style.display = 'none';
        this.reset();
        showToast('Client created!');

        if (typeof fetchClients === 'function' && window.location.pathname.includes('clients')) {
          fetchClients();
        }
      } catch (err) {
        showToast('Failed to create client.');
      }
    };
  }

  document.getElementById('clientCreateForm').reset();
  modal.style.display = 'flex';
}

window.openNewClientModal = openNewClientModal;



// --- Add this function to open the edit modal ---
function openProjectEditModal(project) {
  const projectRecord = project || {};
  const isEditing = Boolean(projectRecord._id);

  // Use the same modal and form IDs as before
  let modal = document.getElementById('projectEditModal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'projectEditModal';
    modal.className = 'modal';
    modal.innerHTML = `
      <div class="modal-content project-modal-content">
        <span class="close" id="closeProjectEditModal" style="position:absolute;top:12px;right:18px;font-size:1.5rem;cursor:pointer;">&times;</span>
        <div class="project-modal-header">
          <p class="project-modal-kicker">Project Workspace</p>
          <h3 id="projectEditModalTitle">Edit Project & Utilities</h3>
          <p class="project-modal-subtitle">Manage the project profile, address, and utility tracking from one place.</p>
        </div>
        <form id="projectEditForm">
          <div class="project-modal-grid project-modal-grid-main">
            <section class="project-modal-section project-modal-section-primary">
              <div class="project-modal-section-header">
                <h4>Project Details</h4>
                <p>Core naming, workflow, and type settings.</p>
              </div>
              <div class="project-modal-grid project-modal-grid-fields">
                <div class="project-field project-field-span-2">
                  <label for="editProjectName">Name</label>
                  <input id="editProjectName" type="text" required />
                </div>
                <div class="project-field">
                  <label for="editProjectStatus">Status</label>
                  <select id="editProjectStatus" required>
                    <option value="Upcoming">Upcoming</option>
                    <option value="In Progress">In Progress</option>
                    <option value="On Market">On Market</option>
                    <option value="completed">Completed</option>
                  </select>
                </div>
                <div class="project-field project-field-color">
                  <label for="editProjectColor">Color</label>
                  <input id="editProjectColor" type="color" />
                </div>
                <div class="project-field">
                  <label for="editProjectType">Project Type</label>
                  <select id="editProjectType" class="form-control" required>
                    <option value="Residential">Residential</option>
                    <option value="Multifamily">Multifamily</option>
                  </select>
                </div>
                <div class="project-field">
                  <label for="editProjectCode" id="editProjectCodeLabel">Lockbox Code</label>
                  <input id="editProjectCode" type="text" />
                </div>
              </div>
            </section>

            <section class="project-modal-section">
              <div class="project-modal-section-header">
                <h4>Address</h4>
                <p>Property location and mailing details.</p>
              </div>
              <div class="project-modal-grid project-modal-grid-fields">
                <div class="project-field project-field-span-2">
                  <label for="editProjectAddressLine1">Address Line 1</label>
                  <input id="editProjectAddressLine1" type="text" />
                </div>
                <div class="project-field project-field-span-2">
                  <label for="editProjectAddressLine2">Address Line 2</label>
                  <input id="editProjectAddressLine2" type="text" />
                </div>
                <div class="project-field">
                  <label for="editProjectCity">City</label>
                  <input id="editProjectCity" type="text" required />
                </div>
                <div class="project-field">
                  <label for="editProjectState">State</label>
                  <input id="editProjectState" type="text" required />
                </div>
                <div class="project-field">
                  <label for="editProjectZip">Zip Code</label>
                  <input id="editProjectZip" type="text" />
                </div>
              </div>
            </section>

            <section class="project-modal-section project-modal-section-primary">
              <div class="project-modal-section-header">
                <h4>Utilities</h4>
                <p>Track readiness before vendors or residents arrive.</p>
              </div>
              <div class="project-modal-grid project-modal-grid-fields project-modal-grid-utilities">
                <div class="project-field">
                  <label for="editWaterStatus">Water Status</label>
                  <select id="editWaterStatus">
                    <option value="unknown">Unknown</option>
                    <option value="active">Active</option>
                    <option value="disconnected">Disconnected</option>
                  </select>
                </div>
                <div class="project-field">
                  <label for="editGasStatus">Gas Status</label>
                  <select id="editGasStatus">
                    <option value="unknown">Unknown</option>
                    <option value="active">Active</option>
                    <option value="disconnected">Disconnected</option>
                  </select>
                </div>
                <div class="project-field">
                  <label for="editElectricityStatus">Electricity Status</label>
                  <select id="editElectricityStatus">
                    <option value="unknown">Unknown</option>
                    <option value="active">Active</option>
                    <option value="disconnected">Disconnected</option>
                  </select>
                </div>
              </div>
            </section>

            <section class="project-modal-section project-modal-section-full">
              <div class="project-modal-section-header">
                <h4>Description</h4>
                <p>Capture scope, notes, or special access instructions.</p>
              </div>
              <div class="project-field project-field-span-2">
                <label for="editProjectDescription">Description</label>
                <textarea id="editProjectDescription"></textarea>
              </div>
            </section>
          </div>
          <div class="project-modal-actions">
            <button type="submit" class="btn-primary" id="projectEditSubmitButton">Save</button>
          </div>
        </form>
      </div>
    `;
    document.body.appendChild(modal);

    // Close logic
    document.getElementById('closeProjectEditModal').onclick = () => modal.style.display = 'none';
    modal.onclick = (e) => { if (e.target === modal) modal.style.display = 'none'; };
  }

  document.getElementById('projectEditModalTitle').textContent = isEditing ? 'Edit Project & Utilities' : 'Create Project';
  document.getElementById('projectEditSubmitButton').textContent = isEditing ? 'Save' : 'Create Project';
  document.getElementById('editProjectCode').required = isEditing;

  // Populate form with project data
  document.getElementById('editProjectName').value = projectRecord.name || '';
  document.getElementById('editProjectStatus').value = projectRecord.status || 'Upcoming';
  document.getElementById('editProjectColor').value = projectRecord.color || '#2563eb';
  document.getElementById('editProjectType').value = projectRecord.type || 'Residential';
  document.getElementById('editProjectCode').value = projectRecord.code || '';
  document.getElementById('editProjectAddressLine1').value = projectRecord.address?.addressLine1 || '';
  document.getElementById('editProjectAddressLine2').value = projectRecord.address?.addressLine2 || '';
  document.getElementById('editProjectCity').value = projectRecord.address?.city || '';
  document.getElementById('editProjectState').value = projectRecord.address?.state || '';
  document.getElementById('editProjectZip').value = projectRecord.address?.zip || '';
  document.getElementById('editProjectDescription').value = projectRecord.description || '';
  document.getElementById('editWaterStatus').value = projectRecord.utilityAccounts?.water?.status || 'unknown';
  document.getElementById('editGasStatus').value = projectRecord.utilityAccounts?.gas?.status || 'unknown';
  document.getElementById('editElectricityStatus').value = projectRecord.utilityAccounts?.electricity?.status || 'unknown';

  // Submit handler
  document.getElementById('projectEditForm').onsubmit = async function(e) {
    e.preventDefault();
    const projectPayload = {
      name: document.getElementById('editProjectName').value,
      status: document.getElementById('editProjectStatus').value,
      color: document.getElementById('editProjectColor').value,
      type: document.getElementById('editProjectType').value,
      code: document.getElementById('editProjectCode').value,
      address: {
        addressLine1: document.getElementById('editProjectAddressLine1').value,
        addressLine2: document.getElementById('editProjectAddressLine2').value,
        city: document.getElementById('editProjectCity').value,
        state: document.getElementById('editProjectState').value,
        zip: document.getElementById('editProjectZip').value
      },
      description: document.getElementById('editProjectDescription').value,
      utilityAccounts: {
        water: { ...projectRecord.utilityAccounts?.water, status: document.getElementById('editWaterStatus').value },
        gas: { ...projectRecord.utilityAccounts?.gas, status: document.getElementById('editGasStatus').value },
        electricity: { ...projectRecord.utilityAccounts?.electricity, status: document.getElementById('editElectricityStatus').value }
      }
    };

    try {
      if (isEditing) {
        const updateResponse = await fetch(`/api/projects/${projectRecord._id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(projectPayload)
        });

        if (!updateResponse.ok) {
          throw new Error('Failed to update project');
        }

        const utilitiesResponse = await fetch(`/api/projects/${projectRecord._id}/utilities`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ utilityAccounts: projectPayload.utilityAccounts })
        });

        if (!utilitiesResponse.ok) {
          throw new Error('Failed to update utilities');
        }
      } else {
        const createResponse = await fetch('/api/add-project', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(projectPayload)
        });

        if (!createResponse.ok) {
          throw new Error('Failed to create project');
        }
      }

      modal.style.display = 'none';
      showToast(isEditing ? 'Project updated!' : 'Project created!');
      loadProjects();
      loadUpcomingProjects();
      loadOnMarketProjects();
      loadCompletedProjects();
    } catch (err) {
      showToast(isEditing ? 'Failed to update project.' : 'Failed to create project.');
    }
  };

  modal.style.display = 'block';
}

// --- Add the edit icon to each project card (upper right corner) ---
// Example for main projects list (repeat for other lists as needed)
function addEditIconToProjectCard(itemDiv, project) {
  const editIcon = document.createElement('span');
  editIcon.innerHTML = '<i class="fas fa-edit"></i>';
  editIcon.title = 'Edit Project & Utilities';
  editIcon.style.cssText = `
    position: absolute; top: 10px; right: 14px; color: #2563eb; font-size: 1.3em; cursor: pointer; z-index: 2;
    background: #fff; border-radius: 50%; padding: 4px 7px; box-shadow: 0 1px 4px rgba(0,0,0,0.07);
  `;
  editIcon.onclick = (e) => {
    e.stopPropagation();
    openProjectEditModal(project);
  };
  itemDiv.style.position = 'relative';
  itemDiv.appendChild(editIcon);
}

    


// 📍 Marker Icon Based on Type
function getMarkerIcon(type) {
  const colors = {
    active: "http://maps.google.com/mapfiles/ms/icons/green-dot.png",
    upcoming: "http://maps.google.com/mapfiles/ms/icons/orange-dot.png",
    completed: "http://maps.google.com/mapfiles/ms/icons/blue-dot.png",
    onMarket: "http://maps.google.com/mapfiles/ms/icons/red-dot.png"
  };
  return colors[type] || null;
}

// 🧽 Clear Existing Markers
function clearMarkers() {
  markers.forEach(m => m.setMap(null));
  markers = [];
  if (markerCluster) markerCluster.clearMarkers();
}

// 📍 Create Marker + InfoWindow
function createMarker(lat, lng, title, markerType) {
  const marker = new google.maps.Marker({
    position: { lat, lng },
    map,
    title,
    icon: getMarkerIcon(markerType)
  });

  const infoWindow = new google.maps.InfoWindow({
    content: `
      <div style="
        font-size: 10px;
        font-weight: bold;
        color: #ffffff;
        background: #0f4c75;
        padding: 6px 16px;
        border-radius: 6px;
        text-align: center;
        white-space: nowrap;
        box-shadow: 0 4px 12px rgba(0,0,0,0.3);
        backdrop-filter: blur(2px);
      ">
        📍 ${title}
      </div>`,
    maxWidth: 140
  });

  marker.addListener("click", () => {
    infoWindow.open(map, marker);
    const destination = `${lat},${lng}`;
    const isAppleDevice = /iPad|iPhone|iPod|Macintosh/.test(navigator.userAgent);
    setTimeout(() => {
      if (confirm("🧭 Open directions?")) {
        const url = isAppleDevice
          ? `https://maps.apple.com/?daddr=${destination}`
          : `https://www.google.com/maps/dir/?api=1&destination=${destination}`;
        window.open(url, "_blank");
      }
    }, 500);
  });

  return marker;
}


// 🗺️ Convert Address → Lat/Lng (with cache + fallback variants)
async function getLatLngFromAddress(address) {
  const normalizedAddress = address
    .replace(/\s+/g, " ")
    .replace(/\s*,\s*/g, ", ")
    .trim();

  if (geocodeCache.has(normalizedAddress)) return geocodeCache.get(normalizedAddress);

  const addressVariants = [
    normalizedAddress,
    normalizedAddress
      .replace(/\bNorth\b/gi, "N")
      .replace(/\bSouth\b/gi, "S")
      .replace(/\bEast\b/gi, "E")
      .replace(/\bWest\b/gi, "W")
  ];

  const uniqueVariants = [...new Set(addressVariants)];

  for (const variant of uniqueVariants) {
    try {
      if (geocoder && typeof geocoder.geocode === "function") {
        const geocodeResult = await new Promise((resolve) => {
          geocoder.geocode({ address: variant }, (results, status) => {
            resolve({ results, status });
          });
        });

        if (geocodeResult.status === "OK" && geocodeResult.results?.[0]?.geometry?.location) {
          const loc = geocodeResult.results[0].geometry.location;
          const location = {
            lat: typeof loc.lat === "function" ? loc.lat() : loc.lat,
            lng: typeof loc.lng === "function" ? loc.lng() : loc.lng
          };
          geocodeCache.set(normalizedAddress, location);
          return location;
        }
      }

      // Fallback: REST geocoder if the Google Maps Geocoder object is unavailable.
      const apiKey = "AIzaSyCvzkKpCkAY2PHwU8I8zZiM_FLMzMj1bbg";
      const url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(variant)}&key=${apiKey}`;
      const res = await fetch(url);
      const data = await res.json();

      if (data.status === "OK") {
        const location = data.results[0].geometry.location;
        geocodeCache.set(normalizedAddress, location);
        return location;
      }
    } catch (err) {
      console.warn(`Geocode attempt failed for: ${variant}`, err);
    }
  }

  console.warn(`Geocode failed for all variants of: ${normalizedAddress}`);
  return null;
}

// ✅ Load All Project Locations
async function loadProjectLocations() {
  
  

  try {
    const [activeRes, upcomingRes, completedRes, onMarketRes] = await Promise.all([
      fetch("/api/projects"),
      fetch("/api/upcoming-projects"),
      fetch("/api/completed-projects"),
      fetch("/api/on-market-projects")
    ]);

    if (![activeRes, upcomingRes, completedRes, onMarketRes].every(r => r.ok)) {
      throw new Error("Failed to fetch one or more project groups.");
    }

    const [active, upcoming, completed, onMarket] = await Promise.all([
      activeRes.json(),
      upcomingRes.json(),
      completedRes.json(),
      onMarketRes.json()
    ]);

    const allProjects = [
      ...active.projects.map(p => ({ ...p, markerType: "active" })),
      ...upcoming.projects.map(p => ({ ...p, markerType: "upcoming" })),
      ...completed.projects.map(p => ({ ...p, markerType: "completed" })),
      ...onMarket.projects.map(p => ({ ...p, markerType: "onMarket" }))
    ]
      .filter(p => projectFilters[p.markerType])
      .filter(p => passesProjectTypeFilter(p));

    if (allProjects.length === 0) {
      showToast("⚠️ No project locations available.");
      clearMarkers();
      return;
    }

    clearMarkers();

    for (const project of allProjects) {
      if (!project.address?.addressLine1) continue;

      const fullAddress = `${project.address.addressLine1}, ${project.address.city}, ${project.address.state} ${project.address.zip}`;

      try {
        const coords = await getLatLngFromAddress(fullAddress);
        if (coords) {
          const marker = createMarker(coords.lat, coords.lng, project.name, project.markerType);
          markers.push(marker);
        } else {
          console.warn(`No geocode result for: ${fullAddress}`);
        }
      } catch (err) {
        console.error(`Geocoding failed for: ${fullAddress}`, err);
      }
    }

    // ✅ Modern MarkerClusterer instantiation
    if (markerCluster) markerCluster.clearMarkers();
    markerCluster = new markerClusterer.MarkerClusterer({ map, markers });

    
  } catch (err) {
    console.error("Error loading project locations:", err);
    showToast("❌ Error loading locations.");
  }
}


// ✅ Init Map
function initMap() {
  const mapEl = document.getElementById("map");
  if (!mapEl) return;

  map = new google.maps.Map(mapEl, {
    center: { lat: 29.4241, lng: -98.4936 },
    zoom: 10,
    gestureHandling: "greedy",
    zoomControl: true,
    streetViewControl: false,
    fullscreenControl: false
  });

  geocoder = new google.maps.Geocoder();

  loadProjectLocations();
  setupFilterCheckboxes();
}

// ✅ Setup Filter Checkboxes
function setupFilterCheckboxes() {
  document.querySelectorAll("#projectFilters input[type='checkbox']").forEach(cb => {
    cb.addEventListener("change", () => {
      const filterGroup = cb.dataset.filterGroup || "status";
      if (filterGroup === "type") {
        projectTypeFilters[cb.value] = cb.checked;
      } else {
        projectFilters[cb.value] = cb.checked;
      }
      loadProjectLocations();
    });
  });
}

// ✅ Resolve loader + DOM race for Google Maps callback
window.__dashboardInitMap = initMap;
window.__dashboardDomReady = true;
if (window.__dashboardMapsLoaded) {
  window.__dashboardInitMap();
}



  
  // Sidebar Toggle with Hamburger
  const hamburger = document.querySelector('.hamburger');
  const sidebar = document.querySelector('.sidebar');

  // Hamburger button functionality
  hamburger.addEventListener('click', () => {
    sidebar.classList.toggle('open');
  });

  
  async function updateProjectCounts() {
    try {
      
  
      const timestamp = new Date().getTime(); // Prevent caching
  
      // ✅ Fetch Upcoming and On-Hold Projects
      const upcomingResponse = await fetch(`/api/upcoming-projects?t=${timestamp}`);
      if (!upcomingResponse.ok) throw new Error("Failed to fetch upcoming projects");
      const upcomingData = await upcomingResponse.json();
      const upcomingCount = upcomingData.projects.length || 0;
  
      // ✅ Fetch In-Progress Projects
      const inProgressResponse = await fetch(`/api/projects?t=${timestamp}`);
      if (!inProgressResponse.ok) throw new Error("Failed to fetch in-progress projects");
      const inProgressData = await inProgressResponse.json();
      const inProgressCount = inProgressData.projects.length || 0;
  
      // ✅ Fetch Completed Projects
      const completedResponse = await fetch(`/api/completed-projects?t=${timestamp}`);
      if (!completedResponse.ok) throw new Error("Failed to fetch completed projects");
      const completedData = await completedResponse.json();
      const completedCount = completedData.projects.length || 0;
  
      // ✅ Fetch On Market Projects
      const onMarketResponse = await fetch(`/api/on-market-projects?t=${timestamp}`);
      if (!onMarketResponse.ok) throw new Error("Failed to fetch on-market projects");
      const onMarketData = await onMarketResponse.json();
      const onMarketCount = onMarketData.projects.length || 0;
  

  
      // ✅ Update DOM Elements
      const upcomingElement = document.getElementById("upcoming-count");
      const inProgressElement = document.getElementById("in-progress-count");
      const completedElement = document.getElementById("completed-count");
      const onMarketElement = document.getElementById("on-market-count");
  
      if (upcomingElement) upcomingElement.textContent = upcomingCount;
      if (inProgressElement) inProgressElement.textContent = inProgressCount;
      if (completedElement) completedElement.textContent = completedCount;
      if (onMarketElement) onMarketElement.textContent = onMarketCount;
  
    } catch (error) {
      console.error("❌ Error updating project counts:", error);
    }
  }
  


        
// ✅ Function to Load Daily Updates from Multiple Projects (with Manager ID)
async function loadTeamDailyUpdates(selectedDate = null) {
  const updatesFeed = document.getElementById("daily-updates-feed");
  // Show loader only inside the daily updates panel
  updatesFeed.innerHTML = `<div id="daily-updates-loader" style="display:flex;justify-content:center;align-items:center;height:120px;"><div style="border:5px solid #e5e7eb;border-top:5px solid #3b82f6;border-radius:50%;width:38px;height:38px;animation:spin 0.8s linear infinite;"></div></div>`;
    try {
        const managerId = localStorage.getItem("managerId"); // ✅ Retrieve Manager ID
        if (!managerId) {
            console.error("❌ No Manager ID found in localStorage.");
            updatesFeed.innerHTML = "<p>Error: Manager ID is required to fetch updates.</p>";
            return;
        }

        let formattedDate = selectedDate || new Date().toISOString().split("T")[0]; // Default to today

        // ✅ Fetch updates with managerId included
        let response = await fetch(`/api/daily-updates?date=${formattedDate}&managerId=${managerId}`);
        if (!response.ok) throw new Error("Failed to fetch daily updates");

        const { updates } = await response.json();
        updatesFeed.innerHTML = "";

        if (!updates || updates.length === 0) {
            updatesFeed.innerHTML = `<p>No updates for ${formattedDate}.</p>`;
            return;
        }

        // ✅ Sort updates by latest timestamp
        updates.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

        // ✅ Display updates with corrected local time
        updates.forEach((update) => {
            const updateItem = document.createElement("div");
            updateItem.classList.add("daily-update-item");

            // ✅ Convert UTC timestamp to Local Time
            let localTime = new Date(update.timestamp).toLocaleString();

            // ✅ Ensure 'update.timestamp' is properly defined
            const formattedDate = update.timestamp ? new Date(update.timestamp).toLocaleString() : "Unknown Date";

            // ✅ Ensure project name is properly formatted
            const projectName = update.projectName ? update.projectName : "Unknown Project";
            
            // ✅ Fix the author display issue
            const authorName = update.author && update.author.trim() !== "" ? update.author : "System Update"; 


        updateItem.innerHTML = `
    <div class="update-card">
        <p class="update-project">
            🔗 <strong>Project:</strong>
            <a href="/details/projects/${update.projectId}" class="project-link">${projectName}</a>
        </p>


        
        <p class="update-text">📌 ${update.text || "No details provided."}</p>
        
        <div class="update-header">
            
            <span class="update-timestamp">🕒 ${formattedDate}</span>
        </div>
    </div>

  
`;

            updatesFeed.appendChild(updateItem);
        });

    } catch (error) {
        console.error("❌ Error loading team updates:", error);
        updatesFeed.innerHTML = "<p>Error loading updates.</p>";
      } finally {
        // Remove loader from daily updates panel only
        const loaderDiv = document.getElementById("daily-updates-loader");
        if (loaderDiv) loaderDiv.remove();
    }
}

// Expose globally for event handlers
window.loadTeamDailyUpdates = loadTeamDailyUpdates;


  // --- Tab switching logic for Updates/Tasks tabs ---
 

// ✅ Event Listener for Date Picker
document.getElementById("date-picker").addEventListener("change", function() {
    const selectedDate = this.value; // Get selected date from input (YYYY-MM-DD)
    
    loadTeamDailyUpdates(selectedDate); // Fetch updates for selected date
});

// ✅ Initialize date picker and load today's updates on page load (inside main DOMContentLoaded)
{
  const today = new Date();
  const yyyy = today.getFullYear();
  const mm = String(today.getMonth() + 1).padStart(2, '0');
  const dd = String(today.getDate()).padStart(2, '0');
  const todayStr = `${yyyy}-${mm}-${dd}`;
  const datePicker = document.getElementById('date-picker');
  if (datePicker) {
    datePicker.value = todayStr;
  }
  // Always load updates for today once on page load
  loadTeamDailyUpdates(todayStr);
}

// ✅ Refresh Updates Periodically Every 90 Seconds (Only for Today's Date)
setInterval(() => {
    const today = new Date().toISOString().split("T")[0];
    loadTeamDailyUpdates(today);
}, 300000);



  // Expose the function globally
  window.navigateToDetails = navigateToDetails;
      // Call loadProjects to populate the Projects column on page load
      loadProjects();
      loadUpcomingProjects();
      loadOnMarketProjects();
      loadCompletedProjects();
      updateProjectCounts();
      initMap();
});





// ✅ Sign In As Vendor Function
function signInAsVendor(vendorId) {
  if (!vendorId) {
    showToast("Vendor ID missing.");
    return;
  }

  fetch(`/api/vendors/login-direct/${vendorId}`)
    .then(res => res.json())
    .then(data => {
      if (!data.vendorId) throw new Error("Invalid response from server.");
      localStorage.setItem("vendorId", data.vendorId);
      window.location.href = "/Subcontractor%20Page.html";
    })
    .catch(err => {
      console.error("Sign-in error:", err);
      showToast("Unable to sign in as this vendor.");
    });
}




// Subcontractors inline section (replaces modal)
const subcontractorsSection = document.getElementById("subcontractors-section");
const addVendorForm = document.getElementById("addVendorForm");
// Table body for vendors
const vendorTableBody = document.getElementById("vendorTableBody");
// Toolbar controls
const vendorSearch = document.getElementById("vendorSearch");
const addVendorPanel = document.getElementById("addVendorPanel");
const toggleAddVendor = document.getElementById("toggleAddVendor");
const vendorFormSubmit = document.getElementById('vendorFormSubmit');
const vendorFormInvite = document.getElementById('vendorFormInvite');
const vendorOnboardingFeedback = document.getElementById('vendorOnboardingFeedback');
const vendorFormCancel = document.getElementById('vendorFormCancel');
const vendorDetailsModal = document.getElementById('vendorDetailsModal');
const vendorDetailsBackdrop = document.getElementById('vendorDetailsBackdrop');
const vendorDetailsCloseBtn = document.getElementById('closeVendorDetailsModal');
const vendorDetailsTitle = document.getElementById('vendorDetailsTitle');
const vendorDetailsSubtitle = document.getElementById('vendorDetailsSubtitle');
const vendorBasicInfoContent = document.getElementById('vendorBasicInfoContent');
const vendorAssignmentsContent = document.getElementById('vendorAssignmentsContent');
const vendorDocumentsContent = document.getElementById('vendorDocumentsContent');
const vendorDetailTabs = Array.from(document.querySelectorAll('.vendor-details-tab'));
const vendorDetailPanels = Array.from(document.querySelectorAll('.vendor-details-panel'));

// Editing state
let vendorEditId = null;
let vendorsCache = [];
let activeVendorDetailsId = null;
let activeVendorDetailsTab = 'basic';
const expandedMobileVendors = new Set();
const vendorProjectLookupCache = new Map();

function isMobileView() {
  return window.matchMedia('(max-width: 768px)').matches;
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatVendorDate(dateLike) {
  if (!dateLike) return '—';
  const date = new Date(dateLike);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });
}

function formatVendorCurrency(amount) {
  const value = Number(amount || 0);
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(Number.isFinite(value) ? value : 0);
}

function formatVendorDateInput(dateLike) {
  if (!dateLike) return '';
  const date = new Date(dateLike);
  if (Number.isNaN(date.getTime())) return '';
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getVendorById(vendorId) {
  return vendorsCache.find(vendor => String(vendor._id) === String(vendorId)) || null;
}

function upsertVendorCache(updatedVendor) {
  if (!updatedVendor || !updatedVendor._id) return;
  const vendorId = String(updatedVendor._id);
  const index = vendorsCache.findIndex(vendor => String(vendor._id) === vendorId);
  if (index >= 0) {
    vendorsCache[index] = updatedVendor;
  } else {
    vendorsCache.push(updatedVendor);
  }
}

function rerenderActiveVendorDetails() {
  if (!activeVendorDetailsId || !vendorDetailsModal || !vendorDetailsModal.classList.contains('is-open')) return;
  const vendor = getVendorById(activeVendorDetailsId);
  if (!vendor) return;
  renderVendorDetailsModal(vendor, vendorProjectLookupCache.get(activeVendorDetailsId) || new Map(), false);
}

async function getVendorProjectLookup(vendorId) {
  if (!vendorId) return new Map();
  if (vendorProjectLookupCache.has(vendorId)) return vendorProjectLookupCache.get(vendorId);

  try {
    const response = await fetch(`/api/vendors/${vendorId}/assigned-projects`);
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.message || 'Failed to fetch vendor projects');

    const lookup = new Map();
    ['newJobs', 'inProgress', 'rework', 'completed'].forEach(key => {
      (payload[key] || []).forEach(entry => {
        if (entry && entry.projectId && entry.projectId._id) {
          lookup.set(String(entry.projectId._id), entry.projectId);
        }
      });
    });

    vendorProjectLookupCache.set(vendorId, lookup);
    return lookup;
  } catch (error) {
    console.error('Error fetching vendor project lookup:', error);
    return new Map();
  }
}

function setVendorModalTab(tabName) {
  activeVendorDetailsTab = tabName;
  vendorDetailTabs.forEach(tab => {
    const isActive = tab.dataset.vendorTab === tabName;
    tab.classList.toggle('is-active', isActive);
    tab.setAttribute('aria-selected', String(isActive));
  });
  vendorDetailPanels.forEach(panel => {
    const isActive = panel.dataset.vendorPanel === tabName;
    panel.classList.toggle('is-active', isActive);
    panel.hidden = !isActive;
  });
}

function renderVendorBasicInfo(vendor) {
  if (!vendorBasicInfoContent) return;

  vendorBasicInfoContent.innerHTML = `
    <form class="vendor-basic-form" id="vendorBasicInfoForm">
      <div class="vendor-info-grid vendor-info-grid-editable">
        <label class="vendor-field vendor-info-card">
          <span>Vendor Name</span>
          <input type="text" name="name" value="${escapeHtml(vendor.name || '')}" placeholder="Vendor name">
        </label>
        <label class="vendor-field vendor-info-card">
          <span>Email</span>
          <input type="email" name="email" value="${escapeHtml(vendor.email || '')}" placeholder="Email address">
        </label>
        <label class="vendor-field vendor-info-card">
          <span>Phone</span>
          <input type="tel" name="phone" value="${escapeHtml(vendor.phone || '')}" placeholder="Phone number">
        </label>
        <label class="vendor-field vendor-info-card">
          <span>Trade</span>
          <input type="text" name="title" value="${escapeHtml(vendor.title || '')}" placeholder="Trade or title">
        </label>
        <label class="vendor-field vendor-info-card vendor-field-full">
          <span>Status</span>
          <select name="status">
            <option value="inactive" ${String(vendor.status || 'inactive').toLowerCase() === 'inactive' ? 'selected' : ''}>Inactive</option>
            <option value="active" ${String(vendor.status || '').toLowerCase() === 'active' ? 'selected' : ''}>Active</option>
          </select>
        </label>
      </div>
      <div class="vendor-form-actions">
        <button type="submit" class="vendor-inline-save">Save Basic Information</button>
      </div>
    </form>
  `;

  const form = document.getElementById('vendorBasicInfoForm');
  if (!form) return;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const formData = new FormData(form);
    const payload = {
      name: String(formData.get('name') || '').trim(),
      email: String(formData.get('email') || '').trim(),
      phone: String(formData.get('phone') || '').trim(),
      title: String(formData.get('title') || '').trim(),
      status: String(formData.get('status') || 'inactive').trim().toLowerCase()
    };

    showLoader();
    try {
      const response = await fetch(`/api/vendors/${vendor._id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const json = await response.json();
      if (!response.ok) {
        showToast(json.message || 'Failed to update vendor details');
        return;
      }

      upsertVendorCache(json.vendor || { ...vendor, ...payload });
      showToast('Vendor details updated');
      await fetchVendors();
    } catch (error) {
      console.error('Error updating vendor details:', error);
      showToast('Error updating vendor details');
    } finally {
      hideLoader();
    }
  });
}

function createPhotoThumb(url, photoUrls, startIndex) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'vendor-photo-thumb';
  button.title = 'Open photo';

  const loader = document.createElement('span');
  loader.className = 'vendor-photo-thumb-loader';
  button.appendChild(loader);

  const img = document.createElement('img');
  img.loading = 'lazy';
  img.decoding = 'async';
  img.fetchPriority = 'low';
  img.alt = 'Assignment photo';
  let settled = false;
  const onDone = () => {
    if (settled) return;
    settled = true;
    loader.classList.add('is-hidden');
    button.classList.add('is-loaded');
  };
  img.addEventListener('load', onDone, { once: true });
  img.addEventListener('error', onDone, { once: true });
  img.src = url;
  button.appendChild(img);

  button.addEventListener('click', () => {
    if (typeof openPhotoFullView === 'function') {
      openPhotoFullView(photoUrls, startIndex);
    } else {
      window.open(url, '_blank', 'noopener');
    }
  });

  return button;
}

function createPhotoStrip(photoUrls) {
  const wrap = document.createElement('div');
  wrap.className = 'vendor-assignment-photos';

  const BATCH_SIZE = 8;
  let cursor = 0;

  function appendBatch() {
    const end = Math.min(cursor + BATCH_SIZE, photoUrls.length);
    for (let idx = cursor; idx < end; idx += 1) {
      wrap.appendChild(createPhotoThumb(photoUrls[idx], photoUrls, idx));
    }
    cursor = end;
  }

  function onScrollLoadMore() {
    if (cursor >= photoUrls.length) {
      wrap.removeEventListener('scroll', onScrollLoadMore);
      return;
    }
    const nearEnd = (wrap.scrollWidth - wrap.clientWidth - wrap.scrollLeft) < 120;
    if (nearEnd) appendBatch();
  }

  appendBatch();
  if (cursor < photoUrls.length) {
    wrap.addEventListener('scroll', onScrollLoadMore, { passive: true });
  }

  return wrap;
}

async function persistVendorAssignmentUpdate(vendor, item, updates) {
  showLoader();
  try {
    const response = await fetch(`/api/vendors/${vendor._id}/assigned-items/update`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId: item.projectId,
        estimateId: item.estimateId,
        item: {
          itemId: item.itemId,
          name: updates.name,
          description: updates.description,
          status: updates.status,
          photos: item.photos || { before: [], after: [] }
        }
      })
    });
    const json = await response.json();
    if (!response.ok) {
      showToast(json.message || 'Failed to update assignment');
      return false;
    }

    showToast('Assignment updated');
    await fetchVendors();
    return true;
  } catch (error) {
    console.error('Error updating assignment:', error);
    showToast('Error updating assignment');
    return false;
  } finally {
    hideLoader();
  }
}

function renderVendorAssignments(vendor, projectLookup, isLoading) {
  if (!vendorAssignmentsContent) return;

  if (isLoading) {
    vendorAssignmentsContent.innerHTML = '<div class="vendor-empty-state">Loading assignments...</div>';
    return;
  }

  const assignments = Array.isArray(vendor.assignedItems) ? vendor.assignedItems : [];
  if (!assignments.length) {
    vendorAssignmentsContent.innerHTML = '<div class="vendor-empty-state">No line items are currently assigned to this subcontractor.</div>';
    return;
  }

  const uniqueProjects = Array.from(new Set(assignments.map(item => {
    const projectId = item && item.projectId ? String(item.projectId) : '';
    return projectLookup.get(projectId)?.name || 'Unassigned project';
  }))).sort((left, right) => left.localeCompare(right));

  vendorAssignmentsContent.innerHTML = `
    <div class="vendor-assignment-filters">
      <input type="text" class="vendor-assignment-filter-search" placeholder="Search line items, description, or project">
      <select class="vendor-assignment-filter-project">
        <option value="">All Projects</option>
        ${uniqueProjects.map(projectName => `<option value="${escapeHtml(projectName)}">${escapeHtml(projectName)}</option>`).join('')}
      </select>
      <select class="vendor-assignment-filter-status">
        <option value="">All Statuses</option>
        <option value="new">New</option>
        <option value="in-progress">In Progress</option>
        <option value="completed">Completed</option>
        <option value="approved">Approved</option>
        <option value="rework">Rework</option>
      </select>
    </div>
    <div class="vendor-assignment-table-wrap">
      <table class="vendor-assignment-table">
        <thead>
          <tr>
            <th>Project</th>
            <th>Line Item</th>
            <th>Status</th>
            <th>Labor $</th>
            <th>Photos</th>
            <th>Completed</th>
          </tr>
        </thead>
        <tbody></tbody>
      </table>
    </div>
  `;

  const assignmentFilterSearch = vendorAssignmentsContent.querySelector('.vendor-assignment-filter-search');
  const assignmentFilterProject = vendorAssignmentsContent.querySelector('.vendor-assignment-filter-project');
  const assignmentFilterStatus = vendorAssignmentsContent.querySelector('.vendor-assignment-filter-status');
  const tbody = vendorAssignmentsContent.querySelector('tbody');

  function applyAssignmentFilters() {
    const searchValue = String(assignmentFilterSearch?.value || '').trim().toLowerCase();
    const projectValue = String(assignmentFilterProject?.value || '').trim().toLowerCase();
    const statusValue = String(assignmentFilterStatus?.value || '').trim().toLowerCase();

    Array.from(tbody.querySelectorAll('tr')).forEach(row => {
      const rowProject = String(row.dataset.project || '').toLowerCase();
      const rowStatus = String(row.dataset.status || '').toLowerCase();
      const rowSearch = String(row.dataset.search || '').toLowerCase();

      const projectMatch = !projectValue || rowProject === projectValue;
      const statusMatch = !statusValue || rowStatus === statusValue;
      const searchMatch = !searchValue || rowSearch.includes(searchValue);

      row.style.display = (projectMatch && statusMatch && searchMatch) ? '' : 'none';
    });
  }

  function refreshRowSearchIndex(row, projectName, nameInput, descriptionInput) {
    row.dataset.search = `${projectName} ${String(nameInput.value || '')} ${String(descriptionInput.value || '')}`.toLowerCase();
  }

  assignments.forEach(item => {
    const row = document.createElement('tr');
    const projectId = item && item.projectId ? String(item.projectId) : '';
    const projectName = projectLookup.get(projectId)?.name || 'Unassigned project';
    const status = String(item.status || 'new').toLowerCase();
    const completedText = status === 'completed' ? formatVendorDate(item.endDate) : '—';
    const photoUrls = [
      ...((item.photos && Array.isArray(item.photos.before)) ? item.photos.before : []),
      ...((item.photos && Array.isArray(item.photos.after)) ? item.photos.after : [])
    ].filter(Boolean);

    const projectCell = document.createElement('td');
    projectCell.textContent = projectName;

    const itemCell = document.createElement('td');
    itemCell.innerHTML = `
      <label class="vendor-field vendor-assignment-field">
        <span>Line Item</span>
        <input type="text" class="vendor-assignment-input" value="${escapeHtml(item.name || '')}" placeholder="Line item name">
      </label>
      <label class="vendor-field vendor-assignment-field">
        <span>Description</span>
        <textarea class="vendor-assignment-textarea" rows="3" placeholder="Description">${escapeHtml(item.description || '')}</textarea>
      </label>
    `;

    const nameInput = itemCell.querySelector('.vendor-assignment-input');
    const descriptionInput = itemCell.querySelector('.vendor-assignment-textarea');

  row.dataset.project = projectName;
  row.dataset.status = status;
  refreshRowSearchIndex(row, projectName, nameInput, descriptionInput);

    const statusCell = document.createElement('td');
    statusCell.innerHTML = `
      <label class="vendor-field vendor-assignment-field vendor-assignment-status-field">
        <span>Status</span>
        <select class="vendor-assignment-select">
          <option value="new" ${status === 'new' ? 'selected' : ''}>New</option>
          <option value="in-progress" ${status === 'in-progress' ? 'selected' : ''}>In Progress</option>
          <option value="completed" ${status === 'completed' ? 'selected' : ''}>Completed</option>
          <option value="approved" ${status === 'approved' ? 'selected' : ''}>Approved</option>
          <option value="rework" ${status === 'rework' ? 'selected' : ''}>Rework</option>
        </select>
      </label>
     
    `;

    const statusSelect = statusCell.querySelector('.vendor-assignment-select');

    const laborCell = document.createElement('td');
    laborCell.innerHTML = `
      <div class="vendor-field vendor-assignment-field vendor-assignment-labor-field">
        <span>Labor Amount</span>
        <div class="vendor-assignment-current-date">${escapeHtml(formatVendorCurrency(item.laborCost))}</div>
      </div>
    `;

    const photosCell = document.createElement('td');
    if (photoUrls.length) {
      const photoWrap = createPhotoStrip(photoUrls);
      photosCell.appendChild(photoWrap);
    } else {
      photosCell.textContent = 'No photos';
    }

    const completedCell = document.createElement('td');
    completedCell.innerHTML = `
      <div class="vendor-field vendor-assignment-field vendor-assignment-date-field">
        <span>Completion Date</span>
        <div class="vendor-assignment-current-date">${escapeHtml(completedText)}</div>
      </div>
    `;

    let lastSavedState = JSON.stringify({
      name: String(item.name || '').trim(),
      description: String(item.description || '').trim(),
      status
    });

    async function saveAssignmentIfChanged() {
      const nextState = {
        name: String(nameInput.value || '').trim(),
        description: String(descriptionInput.value || '').trim(),
        status: statusSelect.value
      };
      const serializedState = JSON.stringify(nextState);
      if (serializedState === lastSavedState) return;
      const saved = await persistVendorAssignmentUpdate(vendor, item, nextState);
      if (saved) lastSavedState = serializedState;
    }

    statusSelect.addEventListener('change', () => {
      const nextStatus = statusSelect.value;
      row.dataset.status = nextStatus;
      saveAssignmentIfChanged();
      applyAssignmentFilters();
    });

    nameInput.addEventListener('input', () => {
      refreshRowSearchIndex(row, projectName, nameInput, descriptionInput);
      applyAssignmentFilters();
    });
    descriptionInput.addEventListener('input', () => {
      refreshRowSearchIndex(row, projectName, nameInput, descriptionInput);
      applyAssignmentFilters();
    });
    nameInput.addEventListener('blur', saveAssignmentIfChanged);
    descriptionInput.addEventListener('blur', saveAssignmentIfChanged);

    row.appendChild(projectCell);
    row.appendChild(itemCell);
    row.appendChild(statusCell);
    row.appendChild(laborCell);
    row.appendChild(photosCell);
    row.appendChild(completedCell);
    tbody.appendChild(row);
  });

  if (assignmentFilterSearch) {
    assignmentFilterSearch.addEventListener('input', applyAssignmentFilters);
  }
  if (assignmentFilterProject) {
    assignmentFilterProject.addEventListener('change', applyAssignmentFilters);
  }
  if (assignmentFilterStatus) {
    assignmentFilterStatus.addEventListener('change', applyAssignmentFilters);
  }

  applyAssignmentFilters();
}

function renderVendorDocuments(vendor) {
  if (!vendorDocumentsContent) return;

  const w9Path = vendor.documents && vendor.documents.w9Path ? vendor.documents.w9Path : '';
  const uploadedAt = vendor.documents && vendor.documents.w9UploadedAt ? vendor.documents.w9UploadedAt : null;

  if (!w9Path) {
    vendorDocumentsContent.innerHTML = `
      <div class="vendor-document-card">
        <div>
          <span class="vendor-document-meta-label">W9</span>
          <strong class="vendor-document-title">No W9 on file</strong>
          <p class="vendor-side-modal-subtitle">Upload a W9 here to keep compliance records complete.</p>
        </div>
        <div class="vendor-document-actions">
          <div class="vendor-document-status is-missing">Missing</div>
          <button type="button" class="vendor-document-btn" id="vendorDrawerUploadW9">Upload W9</button>
        </div>
      </div>
    `;
    const uploadButton = document.getElementById('vendorDrawerUploadW9');
    if (uploadButton) {
      uploadButton.addEventListener('click', () => uploadVendorW9(vendor._id));
    }
    return;
  }

  vendorDocumentsContent.innerHTML = `
    <div class="vendor-document-card">
      <div>
        <span class="vendor-document-meta-label">W9</span>
        <strong class="vendor-document-title">Form available</strong>
        <p class="vendor-side-modal-subtitle">Uploaded ${escapeHtml(formatVendorDate(uploadedAt))}</p>
      </div>
      <div class="vendor-document-actions">
        <div class="vendor-document-status">On file</div>
        <a class="vendor-document-link" href="${escapeHtml(w9Path)}" target="_blank" rel="noopener">Open W9</a>
        <button type="button" class="vendor-document-btn" id="vendorDrawerReplaceW9">Replace</button>
        <button type="button" class="vendor-document-btn vendor-document-btn-secondary" id="vendorDrawerDeleteW9">Remove</button>
      </div>
    </div>
  `;

  const replaceButton = document.getElementById('vendorDrawerReplaceW9');
  const deleteButton = document.getElementById('vendorDrawerDeleteW9');
  if (replaceButton) {
    replaceButton.addEventListener('click', () => uploadVendorW9(vendor._id));
  }
  if (deleteButton) {
    deleteButton.addEventListener('click', () => deleteVendorW9(vendor._id));
  }
}

function renderVendorDetailsModal(vendor, projectLookup, isLoadingAssignments = false) {
  if (!vendor || !vendorDetailsModal) return;

  if (vendorDetailsTitle) vendorDetailsTitle.textContent = vendor.name || 'Vendor details';
  if (vendorDetailsSubtitle) {
    const subtitleParts = [vendor.email, vendor.phone].filter(Boolean);
    vendorDetailsSubtitle.textContent = subtitleParts.length ? subtitleParts.join(' • ') : 'No email or phone on file.';
  }

  renderVendorBasicInfo(vendor);
  renderVendorAssignments(vendor, projectLookup || new Map(), isLoadingAssignments);
  renderVendorDocuments(vendor);
  setVendorModalTab(activeVendorDetailsTab || 'basic');
}

async function openVendorDetailsModal(vendorId) {
  const vendor = getVendorById(vendorId);
  if (!vendor || !vendorDetailsModal) return;

  activeVendorDetailsId = vendorId;
  renderVendorDetailsModal(vendor, new Map(), true);
  vendorDetailsModal.classList.add('is-open');
  vendorDetailsModal.setAttribute('aria-hidden', 'false');

  const projectLookup = await getVendorProjectLookup(vendorId);
  if (activeVendorDetailsId !== vendorId) return;

  const currentVendor = getVendorById(vendorId);
  if (currentVendor) renderVendorDetailsModal(currentVendor, projectLookup, false);
}

function closeVendorDetailsModal() {
  if (!vendorDetailsModal) return;
  vendorDetailsModal.classList.remove('is-open');
  vendorDetailsModal.setAttribute('aria-hidden', 'true');
  activeVendorDetailsId = null;
}

// Open inline section and load vendors
function openSubcontractorsModal() {
  if (!subcontractorsSection) return;

  const mainContent = document.querySelector('.main-content');
  const dailyUpdatesPanel = document.getElementById('daily-updates-panel');
  const hideDailyUpdates = isMobileView();

  // Hide all main content children except Daily Updates panel and Subcontractors section
  if (mainContent) {
    mainContent.classList.add('only-subcontractors');
    Array.from(mainContent.children).forEach(el => {
      const id = el.id || '';
      const tag = (el.tagName || '').toLowerCase();
      const keep = id === 'daily-updates-panel' || id === 'subcontractors-section' || tag === 'header';
      if (!keep) el.style.display = 'none';
    });

    // Explicitly hide known sections as a fallback
    const toHideSelectors = [
      '.columns-container', '.tab-container', '#projectFilters', '#map-section', '#assignments-section', '#lineItemsModal', '#todoModal', '#customReportModal'
    ];
    toHideSelectors.forEach(sel => {
      const node = mainContent.querySelector(sel);
      if (node) node.style.display = 'none';
    });
    // Ensure these are visible
    if (subcontractorsSection) subcontractorsSection.style.display = 'block';
    if (dailyUpdatesPanel) dailyUpdatesPanel.style.display = hideDailyUpdates ? 'none' : '';
  }

  // Ensure Daily Updates panel remains visible
  if (dailyUpdatesPanel) dailyUpdatesPanel.style.display = hideDailyUpdates ? 'none' : '';

  // Show Subcontractors section and load data
  subcontractorsSection.style.display = 'block';
  // Show modern loading spinner in vendor table while loading
  if (vendorTableBody) {
    vendorTableBody.innerHTML = `<tr><td colspan="8" style="text-align:center;padding:32px 0;">
      <div style="display:inline-flex;align-items:center;justify-content:center;gap:16px;">
        <div style="width:38px;height:38px;border:5px solid #e5e7eb;border-top:5px solid #3b82f6;border-radius:50%;animation:spin 0.8s linear infinite;"></div>
        <span style="font-size:1.1em;color:#3b82f6;font-weight:500;">Loading vendors...</span>
      </div>
      <style>@keyframes spin{0%{transform:rotate(0deg);}100%{transform:rotate(360deg);}}</style>
    </td></tr>`;
  }
  fetchVendors();

  // Scroll into view for better UX
  subcontractorsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });

  // Only add Back to Dashboard button to subcontractors section if not present
  if (!document.getElementById('backToDashboardSubcontractors')) {
    const backBtn = document.createElement('button');
    backBtn.id = 'backToDashboardSubcontractors';
    backBtn.textContent = '← Back to Dashboard';
    backBtn.style.cssText = 'margin-bottom:18px;margin-top:8px;padding:7px 18px;font-size:1rem;border-radius:7px;background:#3282b8;color:#fff;border:none;cursor:pointer;font-weight:600;box-shadow:0 2px 8px rgba(37,99,235,0.08);';
    subcontractorsSection.insertBefore(backBtn, subcontractorsSection.firstChild);
    backBtn.addEventListener('click', () => {
      closeVendorDetailsModal();
      const mainContent = document.querySelector('.main-content');
      if (mainContent) {
        mainContent.classList.remove('only-subcontractors');
        Array.from(mainContent.children).forEach(el => {
          // Restore all sections including those we previously hid
          // Do NOT restore the assignments section; keep it hidden
          if (el.id === 'assignments-section') return;
          el.style.display = '';
        });
        // Also clear explicit display on known sections
        ['.columns-container', '.tab-container', '#projectFilters', '#map-section', '#lineItemsModal', '#todoModal', '#customReportModal']
          .forEach(sel => {
            const node = mainContent.querySelector(sel);
            if (node) node.style.display = '';
          });
      }
      // Ensure assignments section explicitly remains hidden
      const assignmentSection = document.getElementById('assignments-section');
      if (assignmentSection) assignmentSection.style.display = 'none';
      if (subcontractorsSection) subcontractorsSection.style.display = 'none';
    });
  }
}

// Fetch vendors and render the table
async function fetchVendors() {
  try {
    const res = await fetch('/api/vendors');
    const data = await res.json();
    const vendors = data.vendors || data || [];
    vendorsCache = Array.isArray(vendors) ? vendors : [];

    if (vendorTableBody) vendorTableBody.innerHTML = '';

    vendors.forEach(vendor => {
      const tr = document.createElement('tr');
      tr.className = 'vendor-row-clickable';
      tr.tabIndex = isMobileView() ? -1 : 0;
      if (expandedMobileVendors.has(String(vendor._id))) tr.classList.add('is-expanded');
      tr.dataset.name = (vendor.name || '').toLowerCase();
      tr.dataset.email = (vendor.email || '').toLowerCase();
      tr.dataset.phone = (vendor.phone || '').toLowerCase();
      tr.dataset.title = (vendor.title || '').toLowerCase();
      tr.dataset.status = (vendor.status || 'inactive').toLowerCase();

      const nameTd = document.createElement('td');
      nameTd.className = 'vendor-mobile-name';
      nameTd.textContent = vendor.name || '';

      const titleTd = document.createElement('td');
      titleTd.className = 'vendor-mobile-title';
      titleTd.textContent = vendor.title || '';

      const statusTd = document.createElement('td');
      statusTd.className = 'vendor-mobile-status';
      statusTd.dataset.label = 'Status';
      const statusValue = vendor.status || 'inactive';
      // Inline editable status dropdown
      const statusSelect = document.createElement('select');
      statusSelect.className = 'vendor-status-select';
      statusSelect.setAttribute('aria-label', `Status for ${vendor.name || 'subcontractor'}`);
      ['inactive','active'].forEach(opt => {
        const o = document.createElement('option');
        o.value = opt; o.textContent = opt.charAt(0).toUpperCase() + opt.slice(1);
        if (opt === statusValue) o.selected = true;
        statusSelect.appendChild(o);
      });
      // apply initial styling class based on value
      applyStatusSelectStyle(statusSelect);
      statusSelect.onclick = (event) => event.stopPropagation();
      statusSelect.onchange = (e) => {
        applyStatusSelectStyle(statusSelect);
        updateVendorStatus(vendor._id, e.target.value, tr, statusSelect);
      };
      statusTd.appendChild(statusSelect);

      const accountTd = document.createElement('td');
      accountTd.dataset.label = 'Account';
      const accountStatus = document.createElement('span');
      const accountActivated = vendor.isActive || (vendor.status === 'active' && !!vendor.password);
      accountStatus.className = `vendor-account-status ${accountActivated ? 'is-activated' : vendor.isInvited ? 'is-invited' : 'is-not-invited'}`;
      accountStatus.textContent = accountActivated ? 'Account activated' : vendor.isInvited ? 'Invitation sent' : 'Not invited';
      accountTd.appendChild(accountStatus);
      if (!accountActivated) {
        const inviteButton = document.createElement('button');
        inviteButton.type = 'button';
        inviteButton.className = 'vendor-account-action';
        inviteButton.textContent = vendor.isInvited ? 'Resend invitation' : 'Send invitation';
        inviteButton.addEventListener('keydown', event => event.stopPropagation());
        inviteButton.addEventListener('click', async event => {
          event.stopPropagation();
          inviteButton.disabled = true;
          try { await inviteVendor(vendor._id); } finally { inviteButton.disabled = false; }
        });
        accountTd.appendChild(inviteButton);
      }

      const emailTd = document.createElement('td');
      emailTd.dataset.label = 'Email';
      emailTd.textContent = vendor.email || '';

      const phoneTd = document.createElement('td');
      phoneTd.dataset.label = 'Phone';
      phoneTd.textContent = vendor.phone || '';

      const w9Td = document.createElement('td');
      w9Td.dataset.label = 'W9';
      const w9Path = vendor.documents && vendor.documents.w9Path ? vendor.documents.w9Path : '';
      if (w9Path) {
        // Green pill with check icon and link
        const pill = document.createElement('span');
        pill.className = 'w9-status-pill';
        pill.style.display = 'inline-flex';
        pill.style.alignItems = 'center';
        pill.style.gap = '0px';
        
        pill.style.color = '#fff';
        pill.style.padding = '4px 12px';
        pill.style.borderRadius = '20px';
        pill.style.fontSize = '0.85em';
        pill.style.fontWeight = '600';
        // Check icon
        const check = document.createElement('span');
        check.textContent = '✓';
        check.style.display = 'inline-flex';
        check.style.justifyContent = 'center';
        check.style.alignItems = 'center';
        check.style.width = '20px';
        check.style.height = '20px';
        check.style.borderRadius = '50%';
        check.style.background = '#10b981';
        check.style.color = '#fff';
        check.style.fontSize = '1em';
        check.style.boxShadow = '0 0 0 2px #03b800ff, 0 1px 3px rgba(0,0,0,0.15)';
        pill.appendChild(check);
        // Link
        const a = document.createElement('a');
        a.href = w9Path;
        a.target = '_blank';
        a.rel = 'noopener';
        a.textContent = 'View W9';
        a.style.color = '#2563eb';
        a.style.textDecoration = 'underline';
        a.style.marginLeft = '6px';
        a.onclick = (e) => e.stopPropagation();
        pill.appendChild(a);
        w9Td.appendChild(pill);
        // Delete icon (optional, keep as before)
        const del = document.createElement('span');
        del.textContent = '×';
        del.title = 'Remove W9';
        del.style.cursor = 'pointer';
        del.style.color = '#ff0000ff';
        del.style.fontWeight = 'bold';
        del.style.padding = '0 0px';
        del.setAttribute('aria-label', 'Remove W9');
        del.onclick = (e) => { e.stopPropagation(); deleteVendorW9(vendor._id); };
        pill.appendChild(del);
      } else {
        // Red text for missing W9
        const missing = document.createElement('span');
        missing.textContent = 'Missing';
        missing.style.color = '#dc2626';
        missing.style.fontWeight = '600';
        missing.style.fontSize = '0.95em';
        w9Td.appendChild(missing);
      }

      const actionsTd = document.createElement('td');
      actionsTd.className = 'vendor-actions-cell';
      actionsTd.addEventListener('click', (event) => event.stopPropagation());
      actionsTd.innerHTML = `
        <button type="button" class="vendor-mobile-profile">View full profile</button>
        <button type="button" class="vendor-menu-toggle" aria-label="Subcontractor actions" aria-expanded="false" aria-controls="vendor-menu-${vendor._id}" onclick="toggleVendorMenu(event, '${vendor._id}')">⋮</button>
        <div class="vendor-dropdown-menu" id="vendor-menu-${vendor._id}">
          <button onclick="event.stopPropagation(); openEditVendor('${vendor._id}')">✏️ Edit</button>
          <button onclick="event.stopPropagation(); deleteVendor('${vendor._id}')">🗑️ Delete</button>
          <button onclick="event.stopPropagation(); inviteVendor('${vendor._id}')">✉️ Invite</button>
          <button onclick="event.stopPropagation(); uploadVendorW9('${vendor._id}')">📄 Upload W9</button>
          <button onclick="event.stopPropagation(); signInAsVendor('${vendor._id}')">🔐 Sign In</button>
        </div>`;
      actionsTd.querySelector('.vendor-mobile-profile').addEventListener('click', () => {
        activeVendorDetailsTab = 'basic';
        openVendorDetailsModal(vendor._id);
      });

      const mobileSummary = document.createElement('td');
      mobileSummary.className = 'vendor-mobile-summary';
      mobileSummary.colSpan = 8;
      const expandButton = document.createElement('button');
      expandButton.type = 'button';
      expandButton.className = 'vendor-mobile-expand';
      expandButton.setAttribute('aria-expanded', String(expandedMobileVendors.has(String(vendor._id))));
      const summaryText = document.createElement('span');
      summaryText.className = 'vendor-mobile-summary-text';
      const summaryName = document.createElement('span');
      summaryName.className = 'vendor-mobile-summary-name';
      summaryName.textContent = vendor.name || 'Unnamed subcontractor';
      summaryText.appendChild(summaryName);
      if (vendor.title) {
        const summaryTitle = document.createElement('span');
        summaryTitle.className = 'vendor-mobile-summary-title';
        summaryTitle.textContent = vendor.title;
        summaryText.appendChild(summaryTitle);
      }
      const chevron = document.createElement('span');
      chevron.className = 'vendor-mobile-chevron';
      chevron.setAttribute('aria-hidden', 'true');
      expandButton.appendChild(summaryText);
      expandButton.appendChild(chevron);
      expandButton.addEventListener('click', event => {
        event.stopPropagation();
        const expanded = !expandedMobileVendors.has(String(vendor._id));
        if (expanded) expandedMobileVendors.add(String(vendor._id));
        else {
          expandedMobileVendors.delete(String(vendor._id));
          actionsTd.querySelector('.vendor-dropdown-menu').style.display = 'none';
          actionsTd.querySelector('.vendor-menu-toggle').setAttribute('aria-expanded', 'false');
        }
        tr.classList.toggle('is-expanded', expanded);
        expandButton.setAttribute('aria-expanded', String(expanded));
      });
      mobileSummary.appendChild(expandButton);

      tr.appendChild(nameTd);
      tr.appendChild(titleTd);
      tr.appendChild(statusTd);
      tr.appendChild(accountTd);
      tr.appendChild(emailTd);
      tr.appendChild(phoneTd);
      tr.appendChild(w9Td);
      tr.appendChild(actionsTd);
      tr.appendChild(mobileSummary);

      tr.addEventListener('click', () => {
        if (isMobileView()) return;
        activeVendorDetailsTab = 'basic';
        openVendorDetailsModal(vendor._id);
      });
      tr.addEventListener('keydown', (event) => {
        if (!isMobileView() && event.target === tr && (event.key === 'Enter' || event.key === ' ')) {
          event.preventDefault();
          activeVendorDetailsTab = 'basic';
          openVendorDetailsModal(vendor._id);
        }
      });

      if (vendorTableBody) vendorTableBody.appendChild(tr);
    });

    if (activeVendorDetailsId && vendorDetailsModal && vendorDetailsModal.classList.contains('is-open')) {
      const activeVendor = getVendorById(activeVendorDetailsId);
      if (activeVendor) {
        renderVendorDetailsModal(activeVendor, vendorProjectLookupCache.get(activeVendorDetailsId) || new Map(), false);
      }
    }
  } catch (err) {
    console.error("Error fetching vendors:", err);
    showVendorOnboardingFeedback('Unable to load subcontractors. Please refresh the page and try again.', true);
  }
}

window.addEventListener('resize', () => {
  if (!vendorTableBody) return;
  vendorTableBody.querySelectorAll('tr.vendor-row-clickable').forEach(row => {
    row.tabIndex = isMobileView() ? -1 : 0;
  });
});

// Inline status update
async function updateVendorStatus(id, newStatus, rowEl, selectEl) {
  try {
    const resp = await fetch(`/api/vendors/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: newStatus })
    });
    const json = await resp.json();
    if (!resp.ok) {
      showToast(json.message || 'Failed to update status');
      // revert select to previous dataset status
      const prev = rowEl.dataset.status || 'inactive';
      selectEl.value = prev;
      applyStatusSelectStyle(selectEl);
      return;
    }
    // Success: update dataset + toast
    rowEl.dataset.status = newStatus.toLowerCase();
    const vendor = getVendorById(id);
    if (vendor) vendor.status = newStatus.toLowerCase();
    applyStatusSelectStyle(selectEl);
    rerenderActiveVendorDetails();
    showToast('Status updated');
  } catch (e) {
    console.error('Status update error', e);
    selectEl.value = rowEl.dataset.status || 'inactive';
    applyStatusSelectStyle(selectEl);
    showToast('Error updating status');
  }
}

// Helper to toggle color classes for status selects
function applyStatusSelectStyle(select) {
  const val = (select.value || '').toLowerCase();
  select.classList.remove('status-active','status-inactive');
  if (val === 'active') {
    select.classList.add('status-active');
  } else {
    select.classList.add('status-inactive');
  }
}

function showVendorOnboardingFeedback(message, isError = false) {
  if (!vendorOnboardingFeedback) return;
  vendorOnboardingFeedback.textContent = message;
  vendorOnboardingFeedback.classList.toggle('is-error', isError);
  vendorOnboardingFeedback.hidden = false;
}

async function sendVendorInvitation(email) {
  const token = localStorage.getItem('token');
  const res = await fetch('/api/invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ emails: [email], role: 'vendor', projectId: null })
  });
  const json = await res.json();
  if (!res.ok || !json.success) throw new Error(json.message || 'Failed to send invitation.');
  return json;
}

// Handle form submission to add vendor
addVendorForm.addEventListener('submit', async (e) => {
  e.preventDefault();

  const shouldInvite = !vendorEditId && e.submitter?.value === 'invite';
  const vendorPayload = {
    name: document.getElementById("vendorName").value.trim(),
    title: document.getElementById("vendorTitle").value.trim(),
    email: document.getElementById("vendorEmail").value.trim(),
    phone: document.getElementById("vendorPhone").value.trim(),
    status: (document.getElementById("vendorStatus")?.value || 'inactive')
  };
  if (shouldInvite && !vendorPayload.email) {
    showVendorOnboardingFeedback('Enter an email address to send an invitation, or save without inviting.', true);
    document.getElementById('vendorEmail').focus();
    return;
  }
  const buttons = addVendorForm.querySelectorAll('button[type="submit"]');
  buttons.forEach(button => { button.disabled = true; });
  showLoader();
  try {
    if (vendorEditId) {
      // Edit flow
      const putRes = await fetch(`/api/vendors/${vendorEditId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(vendorPayload)
      });
      const putJson = await putRes.json();
      if (!putRes.ok) {
        throw new Error(putJson.message || putJson.error || 'Failed to update vendor.');
      }
      showVendorOnboardingFeedback('Subcontractor updated.');
    } else {
      const addRes = await fetch('/api/add-vendor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(vendorPayload)
      });
      const addedVendor = await addRes.json();
      if (!addRes.ok) {
        throw new Error(addedVendor.message || addedVendor.error || 'Failed to add subcontractor.');
      }
      if (shouldInvite) {
        try {
          await sendVendorInvitation(addedVendor.vendor.email);
          showVendorOnboardingFeedback(`Subcontractor added. Invitation sent to ${addedVendor.vendor.email}.`);
        } catch (error) {
          console.error('Subcontractor saved but invitation failed:', error);
          showVendorOnboardingFeedback('Subcontractor saved, but the invitation could not be sent. Use Send invitation in the account column to retry.', true);
        }
      } else {
        showVendorOnboardingFeedback('Subcontractor saved. You can send an invitation later.');
      }
    }

    // Reset to add mode
    vendorEditId = null;
    if (vendorFormSubmit) vendorFormSubmit.textContent = 'Save without inviting';
    if (vendorFormInvite) vendorFormInvite.style.display = '';
    document.getElementById('vendorStatus').style.display = 'none';
    if (vendorFormCancel) vendorFormCancel.style.display = 'none';
    addVendorForm.reset();
    if (addVendorPanel) addVendorPanel.style.display = 'none';
    fetchVendors();
  } catch (error) {
    console.error("Error saving subcontractor:", error);
    showVendorOnboardingFeedback(error.message || "Failed to save subcontractor.", true);
  } finally {
    buttons.forEach(button => { button.disabled = false; });
    hideLoader();
  }
});

async function inviteVendor(id) {
  try {
    const v = vendorsCache.find(x => x._id === id);
    if (!v) return;
    let email = v.email || '';
    if (!email) {
      email = prompt('Enter email to invite this subcontractor:') || '';
      email = email.trim();
      if (!email) {
        showToast('Email is required to send invite.');
        return;
      }
      // basic email sanity check
      const emailOk = /.+@.+\..+/.test(email);
      if (!emailOk) {
        showToast('Please enter a valid email.');
        return;
      }
      // Update vendor with email before inviting
      const putRes = await fetch(`/api/vendors/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email })
      });
      if (!putRes.ok) {
        const j = await putRes.json().catch(() => ({}));
        showToast(j.message || 'Failed to set email on vendor.');
        return;
      }
    }

    const result = await sendVendorInvitation(email);
    const existing = result.invitedUsers?.[0]?.status === 'existing-active';
    showVendorOnboardingFeedback(existing ? `Sign-in information sent to ${email}.` : `Invitation sent to ${email}.`);
    await fetchVendors();
  } catch (e) {
    console.error('Error sending invite:', e);
    showVendorOnboardingFeedback(e.message || 'Unable to send the invitation. Please retry.', true);
  }
}

// Toggle Add Vendor panel
if (toggleAddVendor && addVendorPanel) {
  toggleAddVendor.addEventListener('click', () => {
    const isHidden = addVendorPanel.style.display === 'none' || !addVendorPanel.style.display;
    // Switch to add mode when toggling from toolbar
    vendorEditId = null;
    if (vendorFormSubmit) vendorFormSubmit.textContent = 'Save without inviting';
    if (vendorFormInvite) vendorFormInvite.style.display = '';
    if (vendorFormCancel) vendorFormCancel.style.display = 'none';
    addVendorForm.reset();
    const statusEl = document.getElementById('vendorStatus');
    if (statusEl) { statusEl.value = 'inactive'; statusEl.style.display = 'none'; }
    addVendorPanel.style.display = isHidden ? 'block' : 'none';
  });
}

// Search filter for vendors table
if (vendorSearch && vendorTableBody) {
  vendorSearch.addEventListener('input', () => {
    const q = vendorSearch.value.toLowerCase().trim();
    Array.from(vendorTableBody.querySelectorAll('tr')).forEach(row => {
      const hay = `${row.dataset.name} ${row.dataset.title} ${row.dataset.status} ${row.dataset.email} ${row.dataset.phone}`;
      row.style.display = hay.includes(q) ? '' : 'none';
    });
  });
}

vendorDetailTabs.forEach(tab => {
  tab.addEventListener('click', () => {
    setVendorModalTab(tab.dataset.vendorTab || 'basic');
  });
});

if (vendorDetailsBackdrop) {
  vendorDetailsBackdrop.addEventListener('click', closeVendorDetailsModal);
}

if (vendorDetailsCloseBtn) {
  vendorDetailsCloseBtn.addEventListener('click', closeVendorDetailsModal);
}

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && vendorDetailsModal && vendorDetailsModal.classList.contains('is-open')) {
    closeVendorDetailsModal();
  }
});

function toggleVendorMenu(event, id) {
  event.stopPropagation();
  const menu = document.getElementById(`vendor-menu-${id}`);
  const opening = menu.style.display !== 'flex';
  document.querySelectorAll('.vendor-dropdown-menu').forEach(menu => {
    menu.style.display = 'none';
  });
  document.querySelectorAll('.vendor-menu-toggle').forEach(button => button.setAttribute('aria-expanded', 'false'));
  if (opening) {
    menu.style.display = 'flex';
    event.currentTarget.setAttribute('aria-expanded', 'true');
  }
}

document.addEventListener('click', () => {
  document.querySelectorAll('.vendor-dropdown-menu').forEach(menu => {
    menu.style.display = 'none';
  });
  document.querySelectorAll('.vendor-menu-toggle').forEach(button => button.setAttribute('aria-expanded', 'false'));
});


// Delete vendor by ID with confirmation
async function deleteVendor(id) {
  const confirmDelete = confirm("Are you sure you want to delete this vendor? This action cannot be undone.");
  
  if (confirmDelete) {
    try {
      const response = await fetch(`/api/vendors/${id}`, { method: 'DELETE' });
      
      if (response.ok) {
        showToast("Vendor deleted successfully.");
        fetchVendors();
      } else {
        const errorData = await response.json();
        console.error("Error deleting vendor:", errorData.message);
        alert(`Error: ${errorData.message}`);
      }

    } catch (error) {
      console.error("Error:", error);
     showToast("An error occurred while deleting the vendor.");
    }
  }
}


// Edit vendor info
function openEditVendor(id) {
  const v = vendorsCache.find(x => x._id === id);
  if (!v) return;
  document.querySelectorAll('.vendor-dropdown-menu').forEach(menu => menu.style.display = 'none');
  document.querySelectorAll('.vendor-menu-toggle').forEach(button => button.setAttribute('aria-expanded', 'false'));
  vendorEditId = id;
  // populate form
  document.getElementById('vendorName').value = v.name || '';
  document.getElementById('vendorTitle').value = v.title || '';
  document.getElementById('vendorEmail').value = v.email || '';
  document.getElementById('vendorPhone').value = v.phone || '';
  const statusEl = document.getElementById('vendorStatus');
  if (statusEl) { statusEl.value = (v.status || 'inactive'); statusEl.style.display = ''; }
  if (vendorFormSubmit) vendorFormSubmit.textContent = 'Save';
  if (vendorFormInvite) vendorFormInvite.style.display = 'none';
  if (vendorFormCancel) vendorFormCancel.style.display = 'inline-block';
  if (addVendorPanel) addVendorPanel.style.display = 'block';
  // Smoothly bring the panel into view and focus the first field
  setTimeout(() => {
    if (addVendorPanel) {
      addVendorPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    const firstField = document.getElementById('vendorName');
    if (firstField) {
      firstField.focus();
      firstField.select();
    }
  }, 0);
}

if (vendorFormCancel) {
  vendorFormCancel.addEventListener('click', () => {
    vendorEditId = null;
    if (vendorFormSubmit) vendorFormSubmit.textContent = 'Save without inviting';
    if (vendorFormInvite) vendorFormInvite.style.display = '';
    vendorFormCancel.style.display = 'none';
    addVendorForm.reset();
    const statusEl = document.getElementById('vendorStatus');
    if (statusEl) { statusEl.value = 'inactive'; statusEl.style.display = 'none'; }
    addVendorPanel.style.display = 'none';
  });
}

async function uploadVendorW9(id) {
  try {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.pdf,.png,.jpg,.jpeg';
    input.style.display = 'none';
    document.body.appendChild(input);
    input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      if (!file) {
        document.body.removeChild(input);
        return;
      }
      const formData = new FormData();
      formData.append('w9', file);
      showLoader();
      try {
        const resp = await fetch(`/api/vendors/${id}/upload-w9`, {
          method: 'POST',
          body: formData
        });
        const json = await resp.json();
        if (!resp.ok) {
          console.error('Upload failed', json);
          showToast(json.message || 'Failed to upload W9');
        } else {
          showToast('W9 uploaded successfully');
          fetchVendors();
        }
      } catch (e) {
        console.error('Error uploading W9', e);
        showToast('Error uploading W9');
      } finally {
        hideLoader();
        document.body.removeChild(input);
      }
    });
    input.click();
  } catch (e) {
    console.error('Upload init error:', e);
    showToast('Unable to start upload');
  }
}

async function deleteVendorW9(id) {
  const confirmed = confirm('Remove W9 document for this vendor?');
  if (!confirmed) return;
  showLoader();
  try {
    const resp = await fetch(`/api/vendors/${id}/w9`, { method: 'DELETE' });
    const json = await resp.json();
    if (!resp.ok) {
      console.error('Delete W9 failed', json);
      showToast(json.message || 'Failed to remove W9');
    } else {
      showToast('W9 removed');
      fetchVendors();
    }
  } catch (e) {
    console.error('Error deleting W9', e);
    showToast('Error deleting W9');
  } finally {
    hideLoader();
  }
}

// ✅ NEW: Show vendor details in the modal
// Details panel removed – no separate details view.


// --- Assignments & Project Analyzer Section Logic ---

const sidebarNav = document.querySelector('.sidebar nav ul');
if (sidebarNav && !document.getElementById('assignment-nav-item')) {
  const assignmentLi = document.createElement('li');
  assignmentLi.id = 'assignment-nav-item';
  assignmentLi.innerHTML = `<a href="#" id="open-assignment-section"><i class="fas fa-clipboard-check"></i> Assignments</a>`;
  sidebarNav.insertBefore(assignmentLi, sidebarNav.lastElementChild);
}

// --- Assignment / Analyzer Show/Hide Logic ---
const mainContent = document.querySelector('.main-content');
const assignmentSection = document.getElementById('assignments-section');
const columnsContainer = document.querySelector('.columns-container');
const mapSection = document.getElementById('map-section');
const dailyUpdatesPanel = document.getElementById('daily-updates-panel');
const projectAnalyzerWrapper = document.getElementById('project-analyzer-wrapper');
const navProjectAnalyzer = document.getElementById('nav-project-analyzer');

// Shared cleanup: undo openSubcontractorsModal state
function cleanupSubcontractorsState() {
  window.closeHomeFinancials?.();
  closeVendorDetailsModal();
  const mainContentEl = document.querySelector('.main-content');
  if (mainContentEl && mainContentEl.classList.contains('only-subcontractors')) {
    mainContentEl.classList.remove('only-subcontractors');
    // Restore all children that openSubcontractorsModal hid
    Array.from(mainContentEl.children).forEach(el => {
      el.style.display = '';
    });
  }
  const subcontractorsSectionEl = document.getElementById('subcontractors-section');
  if (subcontractorsSectionEl) subcontractorsSectionEl.style.display = 'none';
}

function showAssignmentsSection() {
  cleanupSubcontractorsState();
  if (columnsContainer) columnsContainer.style.display = 'none';
  if (mapSection) mapSection.style.display = 'none';
  if (dailyUpdatesPanel) dailyUpdatesPanel.style.display = isMobileView() ? 'none' : '';
  const tabContainer = document.querySelector('.tab-container');
  if (tabContainer) tabContainer.style.display = 'none';
  const mapFilter = document.getElementById('projectFilters');
  if (mapFilter) mapFilter.style.display = 'none';
  if (projectAnalyzerWrapper) projectAnalyzerWrapper.style.display = 'none';
  if (assignmentSection) assignmentSection.style.display = 'block';
  loadAssignments();
}
window.showAssignmentsSection = showAssignmentsSection;

function showDashboardFromAnySection() {
  cleanupSubcontractorsState();
  if (columnsContainer) columnsContainer.style.display = '';
  if (mapSection) mapSection.style.display = '';
  if (dailyUpdatesPanel) dailyUpdatesPanel.style.display = '';
  const tabContainer = document.querySelector('.tab-container');
  if (tabContainer) tabContainer.style.display = '';
  const mapFilter = document.getElementById('projectFilters');
  if (mapFilter) mapFilter.style.display = '';
  if (assignmentSection) assignmentSection.style.display = 'none';
  if (projectAnalyzerWrapper) projectAnalyzerWrapper.style.display = 'none';
}

function showProjectAnalyzer() {
  if (!projectAnalyzerWrapper) return;
  cleanupSubcontractorsState();
  if (columnsContainer) columnsContainer.style.display = 'none';
  if (mapSection) mapSection.style.display = 'none';
  const tabContainer = document.querySelector('.tab-container');
  if (tabContainer) tabContainer.style.display = 'none';
  const mapFilter = document.getElementById('projectFilters');
  if (mapFilter) mapFilter.style.display = 'none';
  if (assignmentSection) assignmentSection.style.display = 'none';
  if (dailyUpdatesPanel) dailyUpdatesPanel.style.display = isMobileView() ? 'none' : '';
  projectAnalyzerWrapper.style.display = 'block';
  projectAnalyzerWrapper.scrollIntoView({ behavior: 'smooth', block: 'start' });
  // Trigger BRRR calculator render on-demand
  if (typeof window.brrrCalculate === 'function') window.brrrCalculate();
}

// Hook up sidebar nav click for Project Analyzer
if (navProjectAnalyzer) {
  navProjectAnalyzer.addEventListener('click', (e) => {
    e.preventDefault();
    showProjectAnalyzer();
  });
}

// Add Back to Dashboard button to Project Analyzer section if not present
if (projectAnalyzerWrapper && !document.getElementById('backToDashboardAnalyzer')) {
  const backBtn = document.createElement('button');
  backBtn.id = 'backToDashboardAnalyzer';
  backBtn.textContent = '\u2190 Back to Dashboard';
  backBtn.style.cssText = 'margin-bottom:18px;margin-top:8px;padding:7px 18px;font-size:1rem;border-radius:7px;background:#3282b8;color:#fff;border:none;cursor:pointer;font-weight:600;box-shadow:0 2px 8px rgba(37,99,235,0.08);';
  projectAnalyzerWrapper.insertBefore(backBtn, projectAnalyzerWrapper.firstChild);
  backBtn.addEventListener('click', () => {
    showDashboardFromAnySection();
  });
}

// Add Back to Dashboard button to assignments section if not present
if (assignmentSection && !document.getElementById('backToDashboardAssignments')) {
  const backBtn = document.createElement('button');
  backBtn.id = 'backToDashboardAssignments';
  backBtn.textContent = '← Back to Dashboard';
  backBtn.style.cssText = 'margin-bottom:18px;margin-top:8px;padding:7px 18px;font-size:1rem;border-radius:7px;background:#3282b8;color:#fff;border:none;cursor:pointer;font-weight:600;box-shadow:0 2px 8px rgba(37,99,235,0.08);';
  assignmentSection.insertBefore(backBtn, assignmentSection.firstChild);
  backBtn.addEventListener('click', () => {
    showDashboardFromAnySection();
  });
}

// Hide assignment section by default
if (assignmentSection) assignmentSection.style.display = 'none';

// Show assignments and hide main dashboard when clicked
document.getElementById('open-assignment-section').addEventListener('click', (e) => {
  e.preventDefault();
  showAssignmentsSection();
});

// Optionally, add a way to go back to dashboard (e.g., clicking "Home" or another tab)
document.querySelectorAll('.sidebar nav ul li a').forEach(link => {
    if (link.id !== 'open-assignment-section' && link.id !== 'nav-project-analyzer'
        && !link.hasAttribute('data-financials-section')
        && !(link.getAttribute('onclick') || '').includes('openSubcontractorsModal')) {
      link.addEventListener('click', () => {
        // Show dashboard columns and other main sections and hide secondary sections
        showDashboardFromAnySection();
      });
    }
});


document.getElementById('filter-assignment-name').addEventListener('input', () => { 
  filterAssignmentsTable();
  renderAssignmentsActiveFilters();
});
document.getElementById('filter-assignment-address').addEventListener('input', () => {
  filterAssignmentsTable();
  renderAssignmentsActiveFilters();
});
document.getElementById('filter-assignment-estimate').addEventListener('input', () => {
  filterAssignmentsTable();
  renderAssignmentsActiveFilters();
});

// Add event listener for status filter (dropdown)
let statusFilterEl = document.getElementById('filter-assignment-status');
if (!statusFilterEl) {
  // Create the dropdown if it doesn't exist
  statusFilterEl = document.createElement('select');
  statusFilterEl.id = 'filter-assignment-status';
  statusFilterEl.style.margin = '0 8px';
  statusFilterEl.innerHTML = `
    <option value="">All Statuses</option>
    <option value="in-progress">In Progress</option>
    <option value="completed">Completed</option>
    <option value="approved">Approved</option>
    <option value="rework">Rework</option>
  `;
  const filterBar = document.getElementById('assignments-filter-bar') || document.querySelector('.assignments-filter-bar');
  if (filterBar) {
    filterBar.appendChild(statusFilterEl);
  } else {
    // fallback: insert before table
    const assignmentsTable = document.getElementById('assignments-table');
    if (assignmentsTable && assignmentsTable.parentNode) {
      assignmentsTable.parentNode.insertBefore(statusFilterEl, assignmentsTable);
    }
  }
}
statusFilterEl.addEventListener('change', () => {
  loadAssignments();
  renderAssignmentsActiveFilters();
});

// Render an active filter badge for the status filter
function renderAssignmentsActiveFilters() {
  const filtersWrap = document.getElementById('assignments-filters');
  if (!filtersWrap) return;

  let badgeWrap = document.getElementById('assignments-active-filters');
  if (!badgeWrap) {
    badgeWrap = document.createElement('div');
    badgeWrap.id = 'assignments-active-filters';
    badgeWrap.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:6px;';
  }

  // Ensure badges render directly below the filters row
  if (filtersWrap.parentNode) {
    filtersWrap.parentNode.insertBefore(badgeWrap, filtersWrap.nextSibling);
  }

  // Clear previous badges
  badgeWrap.innerHTML = '';

  const statusEl = document.getElementById('filter-assignment-status');
  const hasStatus = !!(statusEl && statusEl.value);
  if (hasStatus) {
    const label = statusEl.options[statusEl.selectedIndex]?.text || 'Selected';
    const badge = document.createElement('span');
    badge.style.cssText = [
      'display:inline-flex',
      'align-items:center',
      'gap:8px',
      'padding:6px 10px',
      'border-radius:6px',
      'background:#eef2ff',
      'border:1px solid #c7d2fe',
      'color:#3730a3',
      'font-weight:500',
      'height:30px'
    ].join(';');
    badge.innerHTML = `<span>Status: ${label}</span>`;

    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.setAttribute('aria-label', 'Clear status filter');
    clearBtn.title = 'Clear';
    clearBtn.textContent = '×';
    clearBtn.style.cssText = 'border:none;background:transparent;color:#3730a3;cursor:pointer;font-size:16px;line-height:1;padding:0 2px;';
    clearBtn.addEventListener('click', () => {
      statusEl.value = '';
      loadAssignments();
      renderAssignmentsActiveFilters();
    });

    badge.appendChild(clearBtn);
    badgeWrap.appendChild(badge);
  }

  // Name filter badge
  const nameEl = document.getElementById('filter-assignment-name');
  const nameVal = (nameEl?.value || '').trim();
  if (nameVal) {
    const badge = document.createElement('span');
    badge.style.cssText = [
      'display:inline-flex',
      'align-items:center',
      'gap:8px',
      'padding:6px 10px',
      'border-radius:6px',
      'background:#ecfeff',
      'border:1px solid #a5f3fc',
      'color:#155e75',
      'font-weight:500',
      'height:30px'
    ].join(';');
    badge.innerHTML = `<span>Name: ${nameVal}</span>`;
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.setAttribute('aria-label', 'Clear name filter');
    clearBtn.title = 'Clear';
    clearBtn.textContent = '×';
    clearBtn.style.cssText = 'border:none;background:transparent;color:#155e75;cursor:pointer;font-size:16px;line-height:1;padding:0 2px;';
    clearBtn.addEventListener('click', () => {
      nameEl.value = '';
      filterAssignmentsTable();
      renderAssignmentsActiveFilters();
    });
    badge.appendChild(clearBtn);
    badgeWrap.appendChild(badge);
  }

  // Address filter badge
  const addressEl = document.getElementById('filter-assignment-address');
  const addressVal = (addressEl?.value || '').trim();
  if (addressVal) {
    const badge = document.createElement('span');
    badge.style.cssText = [
      'display:inline-flex',
      'align-items:center',
      'gap:8px',
      'padding:6px 10px',
      'border-radius:6px',
      'background:#fef3c7',
      'border:1px solid #fde68a',
      'color:#92400e',
      'font-weight:500',
      'height:30px'
    ].join(';');
    badge.innerHTML = `<span>Address: ${addressVal}</span>`;
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.setAttribute('aria-label', 'Clear address filter');
    clearBtn.title = 'Clear';
    clearBtn.textContent = '×';
    clearBtn.style.cssText = 'border:none;background:transparent;color:#92400e;cursor:pointer;font-size:16px;line-height:1;padding:0 2px;';
    clearBtn.addEventListener('click', () => {
      addressEl.value = '';
      filterAssignmentsTable();
      renderAssignmentsActiveFilters();
    });
    badge.appendChild(clearBtn);
    badgeWrap.appendChild(badge);
  }

  // Estimate filter badge
  const estimateEl = document.getElementById('filter-assignment-estimate');
  const estimateVal = (estimateEl?.value || '').trim();
  if (estimateVal) {
    const badge = document.createElement('span');
    badge.style.cssText = [
      'display:inline-flex',
      'align-items:center',
      'gap:8px',
      'padding:6px 10px',
      'border-radius:6px',
      'background:#f1f5f9',
      'border:1px solid #cbd5e1',
      'color:#0f172a',
      'font-weight:500',
      'height:30px'
    ].join(';');
    badge.innerHTML = `<span>Estimate: ${estimateVal}</span>`;
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.setAttribute('aria-label', 'Clear estimate filter');
    clearBtn.title = 'Clear';
    clearBtn.textContent = '×';
    clearBtn.style.cssText = 'border:none;background:transparent;color:#0f172a;cursor:pointer;font-size:16px;line-height:1;padding:0 2px;';
    clearBtn.addEventListener('click', () => {
      estimateEl.value = '';
      filterAssignmentsTable();
      renderAssignmentsActiveFilters();
    });
    badge.appendChild(clearBtn);
    badgeWrap.appendChild(badge);
  }

  // Clear all filters pill (only show if at least one filter is active)
  const anyActive = (hasStatus || !!nameVal || !!addressVal || !!estimateVal);
  if (anyActive) {
    const clearAll = document.createElement('button');
    clearAll.type = 'button';
    clearAll.setAttribute('aria-label', 'Reset all filters');
    clearAll.title = 'Reset all filters';
    clearAll.innerHTML = '<i class="fas fa-sync-alt"></i>';
    clearAll.style.cssText = [
      'margin-left:6px',
      'padding:6px 10px',
      'border-radius:9999px',
      'border:1px solid #e5e7eb',
      'background:#ffffff',
      'color:#374151',
      'cursor:pointer',
      'font-weight:500',
      'display:inline-flex',
      'align-items:center',
      'gap:6px'
    ].join(';');
    clearAll.addEventListener('click', () => {
      const sEl = document.getElementById('filter-assignment-status');
      const nEl = document.getElementById('filter-assignment-name');
      const aEl = document.getElementById('filter-assignment-address');
      const eEl = document.getElementById('filter-assignment-estimate');
      if (sEl) sEl.value = '';
      if (nEl) nEl.value = '';
      if (aEl) aEl.value = '';
      if (eEl) eEl.value = '';
      // Reload assignments (status is server-filtered) and re-apply client filters
      loadAssignments();
      filterAssignmentsTable();
      renderAssignmentsActiveFilters();
    });
    badgeWrap.appendChild(clearAll);
  }
}

function filterAssignmentsTable() {
  const nameVal = document.getElementById('filter-assignment-name').value.toLowerCase();
  const addressVal = document.getElementById('filter-assignment-address').value.toLowerCase();
  const estimateVal = document.getElementById('filter-assignment-estimate').value.toLowerCase();
  const statusVal = (document.getElementById('filter-assignment-status')?.value || '').toLowerCase();
  const rows = document.querySelectorAll('#assignments-table tbody tr');
  rows.forEach(row => {
    // Columns: 0=name, 1=address, 2=estimate, 3=line items (not status), so status is not in col 3
    // Find status from line items modal or add a data-status attribute to each row if needed
    // For now, skip status filter in this function, as status is already filtered in loadAssignments
    const name = row.children[0]?.textContent.toLowerCase() || '';
    const address = row.children[1]?.textContent.toLowerCase() || '';
    const estimate = row.children[2]?.textContent.toLowerCase() || '';
    // Combine filters: all must match
    const matches =
      name.includes(nameVal) &&
      address.includes(addressVal) &&
      estimate.includes(estimateVal);
    if (matches) {
      row.style.display = '';
    } else {
      row.style.display = 'none';
    }
  });
}

async function loadAssignments() {
  // Only set default status filter to 'in-progress' on initial page load
  const statusFilterEl = document.getElementById('filter-assignment-status');
  if (statusFilterEl && typeof loadAssignments._initialLoad === 'undefined') {
    statusFilterEl.value = 'in-progress';
    loadAssignments._initialLoad = true;
  }
  // Reflect the current status selection with an active filter badge
  renderAssignmentsActiveFilters();
  const tableBody = document.querySelector("#assignments-table tbody");
  tableBody.innerHTML = `<tr><td colspan="9" style="text-align:center;padding:32px 0;">
    <div style="display:inline-flex;align-items:center;justify-content:center;gap:16px;">
      <div style="width:38px;height:38px;border:5px solid #e5e7eb;border-top:5px solid #3b82f6;border-radius:50%;animation:spin 0.8s linear infinite;"></div>
      <span style="font-size:1.1em;color:#3b82f6;font-weight:500;">Loading assignments...</span>
    </div>
    <style>@keyframes spin{0%{transform:rotate(0deg);}100%{transform:rotate(360deg);}}</style>
  </td></tr>`;
  

  try {
    // Fetch all vendors with their assigned projects/items
    const res = await fetch('/api/vendors');
    const vendors = await res.json();

    // Fetch all projects for address lookup
    const projectsRes = await fetch('/api/projects');
    const projectsData = await projectsRes.json();
    const projects = projectsData.projects || [];

    // Fetch all estimates for lookup
    const estimatesRes = await fetch('/api/estimates');
    const estimatesData = await estimatesRes.json();
    const estimates = estimatesData.estimates || [];

    // Build lookup maps
const projectMap = {};
projects.forEach(p => projectMap[p._id.toString()] = p);

const estimateMap = {};
estimates.forEach(e => estimateMap[e._id.toString()] = e);

    let rows = [];
    // Get status filter value (for assignments)
    const statusFilter = (document.getElementById('filter-assignment-status')?.value || '').toLowerCase();

    vendors.forEach(vendor => {
      if (!vendor.assignedItems || vendor.assignedItems.length === 0) return;

      // Group assigned items by estimateId
      const itemsByEstimate = {};
      vendor.assignedItems.forEach(item => {
        if (!item.estimateId) return;
        const key = item.estimateId.toString();
        if (!itemsByEstimate[key]) itemsByEstimate[key] = [];
        itemsByEstimate[key].push(item);
      });

      Object.entries(itemsByEstimate).forEach(([estimateId, items]) => {
        const estimate = estimateMap[estimateId.toString()];
        if (!estimate) return;

        // Handle populated projectId or plain ObjectId
        let projectId = '';
        if (estimate.projectId && typeof estimate.projectId === 'object' && estimate.projectId._id) {
          projectId = estimate.projectId._id.toString();
        } else if (estimate.projectId) {
          projectId = estimate.projectId.toString();
        }
        const project = projectMap[projectId];
        if (!project) return;

 

        // If status filter is set, only show assignments with at least one matching line item
        let hasStatusMatch = true;
        if (statusFilter) {
          hasStatusMatch = items.some(i => {
            const s = (i.status || '').toLowerCase();
            if (statusFilter === 'in-progress') {
              return s === 'in-progress' || s === 'new';
            }
            return s === statusFilter;
          });
        }
        if (!hasStatusMatch) return;

        const totalAssignment = items.reduce((sum, i) => sum + (i.total || 0), 0);

        // Assignment-level dates (across all items in this estimate)
        const requestedDates = items.map(i => i.createdAt).filter(Boolean).map(d => new Date(d));
        const startDates = items.map(i => i.startDate).filter(Boolean).map(d => new Date(d));
        const endDates = items.map(i => i.endDate).filter(Boolean).map(d => new Date(d));

        const assignmentRequestedDate = requestedDates.length
          ? new Date(Math.min(...requestedDates)).toLocaleDateString()
          : '';
        const assignmentStartDate = startDates.length
          ? new Date(Math.min(...startDates)).toLocaleDateString()
          : '';
        const assignmentEndDate = endDates.length
          ? new Date(Math.max(...endDates)).toLocaleDateString()
          : '';

        // Assignment duration in days (if both start and end exist)
        let duration = '';
        if (startDates.length && endDates.length) {
          const minStart = Math.min(...startDates);
          const maxEnd = Math.max(...endDates);
          duration = Math.max(1, Math.ceil((maxEnd - minStart) / (1000 * 60 * 60 * 24)));
        }

        rows.push(`
          <tr>
            <td>${vendor.name}</td>
            <td>${project.address?.addressLine1 || ''}, ${project.address?.city || ''}, ${project.address?.state || ''}</td>
            <td>${estimate.title || estimate.invoiceNumber || 'Untitled Estimate'}</td>
            <td>
              <a href="#" class="line-items-link" data-vendor="${vendor._id}" data-project="${project._id}" data-estimate="${estimate._id}">
                ${items.length}
              </a>
            </td>
            <td>${assignmentRequestedDate}</td>
            <td>${assignmentStartDate}</td>
            <td>${assignmentEndDate}</td>
            <td>${duration}</td>
            <td>$${totalAssignment.toFixed(2)}</td>
          </tr>
        `);
      });
    });

    tableBody.innerHTML = rows.length ? rows.join('') : `<tr><td colspan="9">No assignments found.</td></tr>`;

    // Add click listeners for line items
    document.querySelectorAll('.line-items-link').forEach(link => {
      link.addEventListener('click', function(e) {
        e.preventDefault();
        showLineItemsModal(this.dataset.vendor, this.dataset.project, this.dataset.estimate);
      });
    });

  } catch (err) {
    tableBody.innerHTML = `<tr><td colspan="9">Error loading assignments.</td></tr>`;
    console.error(err);

  }
}

// Modal logic for line item details
function showLineItemsModal(vendorId, projectId, estimateId) {
  const modal = document.getElementById('lineItemsModal');
  const table = document.getElementById('lineItemsDetailsTable').querySelector('tbody');
  table.innerHTML = `<tr><td colspan="7" style="text-align:center;padding:32px 0;">
    <div style="display:inline-flex;align-items:center;justify-content:center;gap:16px;">
      <div style="width:38px;height:38px;border:5px solid #e5e7eb;border-top:5px solid #3b82f6;border-radius:50%;animation:spin 0.8s linear infinite;"></div>
      <span style="font-size:1.1em;color:#3b82f6;font-weight:500;">Loading line items...</span>
    </div>
    <style>@keyframes spin{0%{transform:rotate(0deg);}100%{transform:rotate(360deg);}}</style>
  </td></tr>`;
  modal.style.display = 'block';

  fetch(`/api/vendors/${vendorId}`)
    .then(res => res.json())
    .then(vendor => {
      // Filter items by both projectId and estimateId
      const items = (vendor.assignedItems || []).filter(i =>
        i.projectId?.toString() === projectId?.toString() &&
        i.estimateId?.toString() === estimateId?.toString()
      );
      if (!items.length) {
        table.innerHTML = `<tr><td colspan="7">No line items found.</td></tr>`;
        return;
      }
      table.innerHTML = items.map((item, idx) => {
        // Calculate duration in days if both dates exist
        let duration = '';
        if (item.startDate && item.endDate) {
          const start = new Date(item.startDate);
          const end = new Date(item.endDate);
          duration = Math.max(1, Math.ceil((end - start) / (1000 * 60 * 60 * 24)));
        }
        // Prepare photos HTML
        let photosHtml = '';
        if (item.photos && (item.photos.before?.length || item.photos.after?.length)) {
          photosHtml += '<div class="lineitem-photos">';
          if (item.photos.before?.length) {
            photosHtml += `<div><strong>Before:</strong> ${item.photos.before.map(url => `<img src="${url}" class="lineitem-photo-thumb" />`).join(' ')}</div>`;
          }
          if (item.photos.after?.length) {
            photosHtml += `<div><strong>After:</strong> ${item.photos.after.map(url => `<img src="${url}" class="lineitem-photo-thumb" />`).join(' ')}</div>`;
          }
          photosHtml += '</div>';
        }
        // Details row (hidden by default)
        const detailsRow = `
          <tr class="lineitem-details-row" id="details-row-${idx}" style="display:none;">
            <td colspan="7" style="background:#f8fafc;">
              <div style="padding:10px 8px;">
                <strong>Description:</strong> ${item.description || 'No description.'}<br>
                ${photosHtml}
              </div>
            </td>
          </tr>
        `;
        // Main row with hover/click
        return `
          <tr class="lineitem-main-row" data-details-row="details-row-${idx}" style="cursor:pointer;">
            <td>${item.name || ''}</td>
            <td>${item.status || ''}</td>
            <td>${item.createdAt ? new Date(item.createdAt).toLocaleDateString() : ''}</td>
            <td>${item.startDate ? new Date(item.startDate).toLocaleDateString() : ''}</td>
            <td>${item.endDate ? new Date(item.endDate).toLocaleDateString() : ''}</td>
            <td>${duration}</td>
            <td>$${item.total?.toFixed(2) || '0.00'}</td>
          </tr>
          ${detailsRow}
        `;
      }).join('');

      // Add hover and click events for slide down details
      document.querySelectorAll('.lineitem-main-row').forEach(row => {
        row.addEventListener('mouseenter', function() {
          this.style.background = '#e0e7ef';
        });
        row.addEventListener('mouseleave', function() {
          this.style.background = '';
        });
        row.addEventListener('click', function() {
          const detailsId = this.getAttribute('data-details-row');
          const detailsRow = document.getElementById(detailsId);
          if (detailsRow) {
            if (detailsRow.style.display === 'none') {
              detailsRow.style.display = '';
              detailsRow.style.animation = 'slideDown 0.2s';
            } else {
              detailsRow.style.display = 'none';
            }
          }
        });
      });

      // Add click event for photo thumbs to open full view modal
      document.querySelectorAll('.lineitem-photo-thumb').forEach(img => {
        img.style.cursor = 'zoom-in';
        img.addEventListener('click', function(e) {
          e.stopPropagation();
          openPhotoFullView(this.src);
        });
      });

    })
    .catch(() => {
      table.innerHTML = `<tr><td colspan="7">Error loading line items.</td></tr>`;
    });
}

// --- Add this function at the end of your script.js ---
function openPhotoFullView(src) {
  // Create modal if not exists
  let photoModal = document.getElementById('photoFullViewModal');
  if (!photoModal) {
    photoModal = document.createElement('div');
    photoModal.id = 'photoFullViewModal';
    photoModal.style.cssText = `
      position: fixed; z-index: 99999; left: 0; top: 0; width: 100vw; height: 100vh;
      background: rgba(30,41,59,0.85); display: flex; align-items: center; justify-content: center;
    `;
    photoModal.innerHTML = `
      <img id="photoFullViewImg" src="" style="max-width:90vw; max-height:90vh; border-radius:10px; box-shadow:0 8px 32px rgba(0,0,0,0.25);" />
      <span id="photoFullViewClose" style="position:absolute;top:24px;right:40px;font-size:2.5rem;color:#fff;cursor:pointer;font-weight:bold;z-index:2;">&times;</span>
    `;
    document.body.appendChild(photoModal);
    // Close logic
    document.getElementById('photoFullViewClose').onclick = () => photoModal.style.display = 'none';
    photoModal.onclick = (e) => {
      if (e.target === photoModal) photoModal.style.display = 'none';
    };
  }
  document.getElementById('photoFullViewImg').src = src;
  photoModal.style.display = 'flex';
}


// Modal close logic
document.getElementById('closeLineItemsModal').onclick = function() {
  document.getElementById('lineItemsModal').style.display = 'none';
};
window.onclick = function(event) {
  if (event.target == document.getElementById('lineItemsModal')) {
    document.getElementById('lineItemsModal').style.display = 'none';
  }
};

// Assignments are loaded on-demand when the section is opened (showAssignmentsSection)



// --- Custom Report Modal Logic (improved) ---
const customReportModal = document.getElementById('customReportModal');
const closeCustomReportModal = document.getElementById('closeCustomReportModal');
const openCustomReportBtn = document.getElementById('openCustomReport');
const reportProjectSelect = document.getElementById('reportProjectSelect');
const customReportForm = document.getElementById('customReportForm');
const customReportResult = document.getElementById('customReportResult');
let reportStatusFilter = null;
let reportSubcontractorFilter = null;

const moneyFmt = new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

let cachedProjects = null;     // { active: [], completed: [] }
let projectMap = new Map();    // projectId -> project
let vendorMap = new Map();     // vendorId -> vendorName
const estimatesCache = new Map(); // projectId -> estimates array

function openModal() {
  customReportModal.style.display = 'block';
  customReportResult.innerHTML = '';
  // Optional: focus first field
  setTimeout(() => reportProjectSelect?.focus?.(), 0);
}
function closeModal() {
  customReportModal.style.display = 'none';
}

async function fetchJSON(url, opts) {
  const res = await fetch(url, opts);
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Request failed: ${res.status} ${res.statusText}${text ? ` - ${text}` : ''}`);
  }
  return res.json();
}

function resetProjectSelect() {
  reportProjectSelect.innerHTML = '';
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = '-- Select Project --';
  reportProjectSelect.appendChild(placeholder);
}

function addProjectGroup(label, projects) {
  if (!projects?.length) return;

  const group = document.createElement('optgroup');
  group.label = label;

  for (const p of projects) {
    const opt = document.createElement('option');
    opt.value = p._id;
    opt.textContent = p.name + (label.includes('Completed') ? ' (Completed)' : '');
    group.appendChild(opt);

    // cache lookup
    projectMap.set(String(p._id), p);
  }

  reportProjectSelect.appendChild(group);
}

async function loadProjectsOnce() {
  if (cachedProjects) return cachedProjects;

  const [activeData, completedData] = await Promise.all([
    fetchJSON('/api/projects'),
    fetchJSON('/api/completed-projects')
  ]);

  const active = activeData.projects || [];
  const completed = completedData.projects || [];

  cachedProjects = { active, completed };

  // build map (also used by addProjectGroup, but ensure it includes both)
  projectMap = new Map();
  for (const p of [...active, ...completed]) projectMap.set(String(p._id), p);

  return cachedProjects;
}

async function loadVendorsOnce() {
  if (vendorMap.size) return vendorMap;

  const vendorsData = await fetchJSON('/api/vendors');
  const vendors = vendorsData.vendors || vendorsData || [];
  vendorMap = new Map();
  for (const v of vendors) vendorMap.set(String(v._id), v.name);

  return vendorMap;
}

function ensureReportFiltersUI() {
  if (!customReportForm) return;

  if (!document.getElementById('report-filters-row')) {
    const row = document.createElement('div');
    row.id = 'report-filters-row';
    row.style.margin = '8px 0 12px 0';
    row.style.display = 'flex';
    row.style.flexWrap = 'wrap';
    row.style.gap = '12px';

    const statusWrap = document.createElement('div');
    const statusLabel = document.createElement('label');
    statusLabel.textContent = 'Filter by Status:';
    statusLabel.style.display = 'block';
    const statusSelect = document.createElement('select');
    statusSelect.id = 'reportStatusFilter';
    statusSelect.innerHTML = [
      { value: '', text: 'All Statuses' },
      { value: 'in-progress', text: 'In Progress' },
      { value: 'completed', text: 'Completed' },
      { value: 'approved', text: 'Approved' },
      { value: 'rework', text: 'Rework' }
    ].map(o => `<option value="${o.value}">${o.text}</option>`).join('');
    statusSelect.style.minHeight = '32px';
    statusWrap.appendChild(statusLabel);
    statusWrap.appendChild(statusSelect);

    const subWrap = document.createElement('div');
    const subLabel = document.createElement('label');
    subLabel.textContent = 'Filter by Subcontractor:';
    subLabel.style.display = 'block';
    const subSelect = document.createElement('select');
    subSelect.id = 'reportSubcontractorFilter';
    subSelect.innerHTML = `<option value="">All Subcontractors</option>`;
    subSelect.style.minHeight = '32px';
    subWrap.appendChild(subLabel);
    subWrap.appendChild(subSelect);

    row.appendChild(statusWrap);
    row.appendChild(subWrap);

    const placeholder = customReportForm.querySelector('#reportFiltersPlaceholder');
    if (placeholder) {
      placeholder.appendChild(row);
    } else {
      const submitBtn = customReportForm.querySelector('button[type="submit"]');
      if (submitBtn) {
        customReportForm.insertBefore(row, submitBtn);
      } else {
        customReportForm.appendChild(row);
      }
    }
  }

  reportStatusFilter = document.getElementById('reportStatusFilter');
  reportSubcontractorFilter = document.getElementById('reportSubcontractorFilter');
}

async function populateSubcontractorFilterForProject(projectId) {
  if (!projectId) {
    if (reportSubcontractorFilter) reportSubcontractorFilter.innerHTML = `<option value="">All Subcontractors</option>`;
    return;
  }

  await loadVendorsOnce();

  let estimates = estimatesCache.get(projectId);
  if (!estimates) {
    try {
      const data = await fetchJSON(`/api/estimates?projectId=${encodeURIComponent(projectId)}`);
      estimates = data.estimates || [];
      estimatesCache.set(projectId, estimates);
    } catch (e) {
      estimates = [];
    }
  }

  const ids = new Set();
  for (const est of estimates) {
    for (const cat of (est.lineItems || [])) {
      for (const item of (cat.items || [])) {
        const assignedId = typeof item.assignedTo === 'object' && item.assignedTo?._id
          ? String(item.assignedTo._id)
          : item.assignedTo ? String(item.assignedTo) : '';
        if (assignedId) ids.add(assignedId);
      }
    }
  }

  const options = [`<option value="">All Subcontractors</option>`];
  Array.from(ids).sort((a,b) => (vendorMap.get(a)||'').localeCompare(vendorMap.get(b)||''))
    .forEach(id => {
      const name = vendorMap.get(id) || id;
      options.push(`<option value="${id}">${name}</option>`);
    });

  if (reportSubcontractorFilter) reportSubcontractorFilter.innerHTML = options.join('');
}

function normalizeStatus(raw) {
  const s = String(raw || '').toLowerCase().trim();
  if (['completed', 'approved', 'done'].includes(s)) return 'completed';
  if (['in-progress', 'in progress', 'new', 'started'].includes(s)) return 'in-progress';
  if (['on-hold', 'hold', 'paused'].includes(s)) return 'on-hold';
  return s || 'unknown';
}

function getSelectedValues(form, selector) {
  return Array.from(form.querySelectorAll(selector))
    .filter(el => el.checked)
    .map(el => el.value);
}

function formatAddress(project) {
  const a = project?.address;
  if (!a) return '';
  const line1 = a.addressLine1 || '';
  const line2 = a.addressLine2 ? ` ${a.addressLine2}` : '';
  const city = a.city || '';
  const state = a.state || '';
  const zip = a.zip || '';
  return `${line1}${line2}, ${city}, ${state} ${zip}`.replace(/\s+/g, ' ').trim();
}


async function openCustomReportModalLogic() {
  try {
    if (openCustomReportBtn) openCustomReportBtn.disabled = true;

    openModal();
    resetProjectSelect();
    ensureReportFiltersUI();

    const { active, completed } = await loadProjectsOnce();

    addProjectGroup('Active Projects', active);
    addProjectGroup('Completed Projects', completed);

    reportProjectSelect.addEventListener('change', (e) => {
      const pid = e.target.value;
      populateSubcontractorFilterForProject(pid);
    });

  } catch (err) {
    console.error(err);
    customReportResult.innerHTML = `<div style="color:#b91c1c;">Failed to load projects. ${err.message}</div>`;
  } finally {
    if (openCustomReportBtn) openCustomReportBtn.disabled = false;
  }
}

openCustomReportBtn.onclick = openCustomReportModalLogic;

// Close modal
closeCustomReportModal.onclick = closeModal;
window.addEventListener('click', (e) => { if (e.target === customReportModal) closeModal(); });
window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && customReportModal.style.display === 'block') closeModal(); });

customReportForm.onsubmit = async (e) => {
  e.preventDefault();
  customReportResult.innerHTML = 'Loading...';

  const projectId = reportProjectSelect.value;
  if (!projectId) {
    customReportResult.innerHTML = 'Please select a project.';
    return;
  }

  const statusFilterVal = (document.getElementById('reportStatusFilter')?.value || '').trim();
  const subFilterVal = (document.getElementById('reportSubcontractorFilter')?.value || '').trim();

  // Columns selected
  const columns = getSelectedValues(customReportForm, 'input[name="columns"]:checked');

  // Summary options selected (base set + user choices)
  const userSummary = getSelectedValues(customReportForm, 'input[name="summary"]:checked');
  const summaryOptions = new Set([
    'address',
    'totalItems',
    'completed',
    'inProgress',
    ...userSummary
  ]);

  // Optional: auto-enable summary metrics if columns include them
  if (columns.includes('laborCost')) summaryOptions.add('laborCost');
  if (columns.includes('materialCost')) summaryOptions.add('materialCost');
  if (columns.includes('profit')) summaryOptions.add('profit');

  try {
    // Make sure caches exist
    await loadProjectsOnce();
    await loadVendorsOnce();

    // Fetch estimates for project
    const data = await fetchJSON(`/api/estimates?projectId=${encodeURIComponent(projectId)}`);
    const estimates = data.estimates || [];

    // Flatten items
    let lineItems = [];
    let totalBudget = 0;

    for (const est of estimates) {
      for (const cat of (est.lineItems || [])) {
        for (const item of (cat.items || [])) {
          lineItems.push(item);
          totalBudget += Number(item.total) || 0;
        }
      }
    }

    // Apply filters
    const passesFilters = (item) => {
      let ok = true;
      if (statusFilterVal) {
        const raw = String(item.status || '').toLowerCase().trim();
        if (statusFilterVal === 'in-progress' || statusFilterVal === 'completed' || statusFilterVal === 'on-hold') {
          ok = ok && normalizeStatus(raw) === statusFilterVal;
        } else {
          ok = ok && raw === statusFilterVal;
        }
      }
      if (subFilterVal) {
        const assignedId = typeof item.assignedTo === 'object' && item.assignedTo?._id
          ? String(item.assignedTo._id)
          : item.assignedTo ? String(item.assignedTo) : '';
        ok = ok && assignedId === subFilterVal;
      }
      return ok;
    };

    const filteredItems = lineItems.filter(passesFilters);

    // Status buckets based on filtered items
    const completedItems = filteredItems.filter(i => normalizeStatus(i.status) === 'completed');
    const inProgressItems = filteredItems.filter(i => normalizeStatus(i.status) === 'in-progress');

    const completedCount = completedItems.length;
    const inProgressCount = inProgressItems.length;

    const percentComplete = filteredItems.length
      ? Math.round((completedCount / filteredItems.length) * 100)
      : 0;

    // Costs based on completed items
    const actualCost = completedItems.reduce((sum, i) => sum + (Number(i.total) || 0), 0);
    const budgetRemaining = totalBudget - actualCost;

    const laborCostToDate = completedItems.reduce((sum, i) => sum + (Number(i.laborCost) || 0), 0);
    const materialCostToDate = completedItems.reduce((sum, i) => sum + (Number(i.materialCost) || 0), 0);

    const totalProfit = completedItems.reduce((sum, i) => {
      const t = Number(i.total) || 0;
      const l = Number(i.laborCost) || 0;
      const m = Number(i.materialCost) || 0;
      return sum + (t - l - m);
    }, 0);

    // Build HTML table (for on-screen view)
    const headerLabel = (col) => {
      if (col === 'laborCost') return 'Labor AC';
      if (col === 'materialCost') return 'Material AC';
      return col.charAt(0).toUpperCase() + col.slice(1).replace(/([A-Z])/g, ' $1').trim();
    };

    let tableHtml = `
      <table border="1" style="border-collapse:collapse;width:100%;margin-top:12px;">
        <thead><tr>${columns.map(c => `<th>${headerLabel(c)}</th>`).join('')}</tr></thead>
        <tbody>
    `;

    // Also build PDF rows in parallel (avoids scraping HTML + fixes colspan row issue)
    const pdfHeaders = columns.map(headerLabel);
    const pdfRows = [];

    for (const est of estimates) {
      const items = [];
      for (const cat of (est.lineItems || [])) for (const item of (cat.items || [])) items.push(item);
      const visibleItems = items.filter(passesFilters);
      if (!visibleItems.length) continue;

      const estTitle = est.title || est.name || est.invoiceNumber || est._id;

      // HTML group header row
      tableHtml += `
        <tr style="background:#e0e7ef;">
          <td colspan="${columns.length}" style="font-weight:bold;color:#2563eb;font-size:1.08rem;">
            EST: ${String(estTitle)}
          </td>
        </tr>
      `;

      // PDF group header row (pad to column count)
      const headerRow = new Array(columns.length).fill('');
      headerRow[0] = `EST: ${String(estTitle)}`;
      pdfRows.push(headerRow);

      for (const item of visibleItems) {
        const profit = (Number(item.total) || 0) - (Number(item.laborCost) || 0) - (Number(item.materialCost) || 0);

        const assignedId =
          typeof item.assignedTo === 'object' && item.assignedTo?._id
            ? String(item.assignedTo._id)
            : item.assignedTo
              ? String(item.assignedTo)
              : '';

        const rowValues = columns.map(col => {
          switch (col) {
            case 'name': return item.name || '';
            case 'description': return item.description || '';
            case 'status': return item.status || '';
            case 'subcontractor': return assignedId ? (vendorMap.get(assignedId) || '') : '';
            case 'laborCost': return `$${moneyFmt.format(Number(item.laborCost) || 0)}`;
            case 'materialCost': return `$${moneyFmt.format(Number(item.materialCost) || 0)}`;
            case 'total': return `$${moneyFmt.format(Number(item.total) || 0)}`;
            case 'profit': return `$${moneyFmt.format(profit)}`;
            default: return item[col] ?? '';
          }
        });

        // HTML row
        tableHtml += `<tr>${rowValues.map(v => `<td>${String(v)}</td>`).join('')}</tr>`;

        // PDF row
        pdfRows.push(rowValues);
      }
    }

    tableHtml += `</tbody></table>`;

    // Project summary info
    const selectedProject = projectMap.get(String(projectId));
    const projectAddress = formatAddress(selectedProject);

    let summary = `<div class="summary">`;

    if (statusFilterVal || subFilterVal) {
      const parts = [];
      if (statusFilterVal) parts.push(`Status: ${statusFilterVal}`);
      if (subFilterVal) {
        const name = vendorMap.get(subFilterVal) || subFilterVal;
        parts.push(`Subcontractor: ${name}`);
      }
      
    }

    if (summaryOptions.has('address')) {
      summary += `
        <div class="summary-address">
          <span class="summary-address-label"><i class="fas fa-map-marker-alt"></i> Project Address:</span>
          <span class="summary-address-value">${projectAddress}</span>
        </div>`;
    }

    if (summaryOptions.has('totalItems')) {
      summary += `
        <div class="summary-metric">
          <span class="metric-icon"><i class="fas fa-tasks"></i></span>
          <span class="metric-value">${lineItems.length.toLocaleString()}</span>
          <span class="metric-label">Total Items</span>
        </div>`;
    }

    if (summaryOptions.has('completed')) {
      summary += `
        <div class="summary-metric">
          <span class="metric-icon" style="color:#22c55e;background:#e7fbe9;"><i class="fas fa-check-circle"></i></span>
          <span class="metric-value" style="color:#22c55e;">${completedCount.toLocaleString()}</span>
          <span class="metric-label">Completed</span>
        </div>`;
    }

    if (summaryOptions.has('inProgress')) {
      summary += `
        <div class="summary-metric">
          <span class="metric-icon" style="color:#f59e42;background:#fff7e6;"><i class="fas fa-spinner"></i></span>
          <span class="metric-value" style="color:#f59e42;">${inProgressCount.toLocaleString()}</span>
          <span class="metric-label">In Progress</span>
        </div>`;
    }

    if (summaryOptions.has('laborCost')) {
      summary += `
        <div class="summary-metric">
          <span class="metric-icon" style="color:#0ea5e9;background:#e0f7fa;"><i class="fas fa-user-cog"></i></span>
          <span class="metric-value">$${moneyFmt.format(laborCostToDate)}</span>
          <span class="metric-label">Total Labor Cost to Date</span>
        </div>`;
    }

    if (summaryOptions.has('materialCost')) {
      summary += `
        <div class="summary-metric">
          <span class="metric-icon" style="color:#f59e42;background:#fff7e6;"><i class="fas fa-cubes"></i></span>
          <span class="metric-value">$${moneyFmt.format(materialCostToDate)}</span>
          <span class="metric-label">Total Material Cost to Date</span>
        </div>`;
    }

    if (summaryOptions.has('profit')) {
      summary += `
        <div class="summary-metric">
          <span class="metric-icon" style="color:#22c55e;background:#e7fbe9;"><i class="fas fa-chart-line"></i></span>
          <span class="metric-value">$${moneyFmt.format(totalProfit)}</span>
          <span class="metric-label">Total Profit</span>
        </div>`;
    }

    if (summaryOptions.has('actualCost')) {
      summary += `
        <div class="summary-metric">
          <span class="metric-icon" style="color:#0284c7;background:#e0f2fe;"><i class="fas fa-dollar-sign"></i></span>
          <span class="metric-value">$${moneyFmt.format(actualCost)}</span>
          <span class="metric-label">Completed Budget to Date</span>
        </div>`;
    }

    if (summaryOptions.has('totalBudget')) {
      summary += `
        <div class="summary-metric">
          <span class="metric-icon" style="color:#6366f1;background:#e0e7ff;"><i class="fas fa-coins"></i></span>
          <span class="metric-value">$${moneyFmt.format(totalBudget)}</span>
          <span class="metric-label">Estimate At Completion</span>
        </div>`;
    }

    if (summaryOptions.has('budgetRemaining')) {
      summary += `
        <div class="summary-metric">
          <span class="metric-icon" style="color:#ef4444;background:#fee2e2;"><i class="fas fa-wallet"></i></span>
          <span class="metric-value">$${moneyFmt.format(budgetRemaining)}</span>
          <span class="metric-label">Budget Remaining</span>
        </div>`;
    }

    if (summaryOptions.has('percentComplete')) {
      summary += `
        <div class="summary-progress">
          <div class="summary-progress-bar">
            <div class="summary-progress-bar-inner" style="width:${percentComplete}%;"></div>
          </div>
          <span class="summary-progress-label">${percentComplete}% Completed</span>
        </div>`;
    }

    summary += `</div>`;

    const pdfBtn = `<button id="downloadReportPdf" style="margin-bottom:12px;">Download PDF</button>`;
    customReportResult.innerHTML = pdfBtn + summary + tableHtml;

    // PDF generation logic (uses pdfHeaders/pdfRows; no scraping table DOM)
    document.getElementById('downloadReportPdf').onclick = async () => {
      const { jsPDF } = window.jspdf;

      // Render summary as image (header)
      const summaryNode = customReportResult.querySelector('.summary');
      const summaryClone = summaryNode.cloneNode(true);
      const summaryWrapper = document.createElement('div');
      summaryWrapper.style.background = '#fff';
      summaryWrapper.style.padding = '24px';
      summaryWrapper.style.width = '800px';
      summaryWrapper.appendChild(summaryClone);
      summaryWrapper.style.position = 'fixed';
      summaryWrapper.style.left = '-9999px';
      document.body.appendChild(summaryWrapper);

      const summaryCanvas = await html2canvas(summaryWrapper, { scale: 2, useCORS: true });
      const summaryImg = summaryCanvas.toDataURL('image/png');

      document.body.removeChild(summaryWrapper);

      const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
      const pageWidth = pdf.internal.pageSize.getWidth();

      const summaryImgWidth = pageWidth - 40;
      const summaryImgHeight = summaryCanvas.height * summaryImgWidth / summaryCanvas.width;

      pdf.addImage(summaryImg, 'PNG', 20, 20, summaryImgWidth, summaryImgHeight);

      pdf.autoTable({
        head: [pdfHeaders],
        body: pdfRows,
        startY: 40 + summaryImgHeight,
        margin: { left: 20, right: 20 },
        styles: { fontSize: 10, cellPadding: 4, overflow: 'linebreak', valign: 'middle' },
        headStyles: { fillColor: [37, 99, 235], textColor: 255, fontStyle: 'bold' },
        alternateRowStyles: { fillColor: [243, 246, 250] },
        tableLineColor: [224, 231, 235],
        tableLineWidth: 0.5,
        theme: 'striped',
        didParseCell: (data) => {
          // Style "EST:" rows (we put the text in the first cell only)
          const row = data.row.raw;
          if (Array.isArray(row) && typeof row[0] === 'string' && row[0].startsWith('EST:')) {
            data.cell.styles.fillColor = [224, 231, 239];
            data.cell.styles.textColor = [37, 99, 235];
            data.cell.styles.fontStyle = 'bold';
            // Clear other cells on the row for cleaner look
            if (data.column.index !== 0) data.cell.text = '';
          }
        }
      });

      const safeProjectName = (selectedProject?.name || "project").replace(/[^a-z0-9_\-]+/gi, "_");
      pdf.save(`project-report-${safeProjectName}.pdf`);
    };

  } catch (err) {
    console.error(err);
    customReportResult.innerHTML = `<div style="color:#b91c1c;">Failed to generate report. ${err.message}</div>`;
  }
};


//bottom toolbar logic



// Highlight active toolbar icon based on page
function setMobileToolbarState(activeId) {
  document.querySelectorAll('.bottom-toolbar .toolbar-icon').forEach(icon => icon.classList.remove('active', 'is-open'));
  if (!activeId) return;
  const target = document.getElementById(activeId);
  if (!target) return;
  target.classList.add('active');
  if (activeId === 'toolbar-add' || activeId === 'toolbar-more') {
    target.classList.add('is-open');
  }
}

function closeMobileAddMenu() {
  const addModal = document.getElementById('mobileAddModal');
  if (addModal) addModal.style.display = 'none';
  document.body.classList.remove('mobile-toolbar-modal-open');
  setActiveToolbarIcon();
}

function closeMobileMenu() {
  const menuModal = document.getElementById('mobileMenuModal');
  if (menuModal) {
    menuModal.style.display = 'none';
    menuModal.querySelectorAll('details').forEach(group => { group.open = false; });
  }
  document.body.classList.remove('mobile-toolbar-modal-open');
  setActiveToolbarIcon();
}

function closeMobileToolbarOverlays() {
  closeMobileAddMenu();
  closeMobileMenu();
}

let lastMobileToolbarScrollY = window.scrollY;

function syncMobileToolbarScrollState() {
  if (window.innerWidth > 768 || document.body.classList.contains('mobile-toolbar-modal-open')) {
    document.body.classList.remove('mobile-toolbar-scrolled');
    lastMobileToolbarScrollY = window.scrollY;
    return;
  }

  const currentScrollY = window.scrollY;
  const scrollDelta = currentScrollY - lastMobileToolbarScrollY;

  if (currentScrollY <= 24 || scrollDelta < -6) {
    document.body.classList.remove('mobile-toolbar-scrolled');
  } else if (currentScrollY > 48 && scrollDelta > 6) {
    document.body.classList.add('mobile-toolbar-scrolled');
  }

  lastMobileToolbarScrollY = currentScrollY;
}

function setActiveToolbarIcon() {
  document.querySelectorAll('.bottom-toolbar .toolbar-icon').forEach(icon => icon.classList.remove('active', 'is-open'));
  const path = window.location.pathname;
  if (path.endsWith('/') || path.endsWith('/index.html') || path.endsWith('index.html') || path === '/') {
    document.getElementById('toolbar-home')?.classList.add('active');
  } else if (path.includes('quotes.html')) {
    document.getElementById('toolbar-quotes')?.classList.add('active');
  } else if (path.includes('daily')) {
    document.getElementById('toolbar-daily')?.classList.add('active');
  }
}

// Run on page load
document.addEventListener('DOMContentLoaded', setActiveToolbarIcon);

function openAddMenu() {
  const existingModal = document.getElementById('mobileAddModal');
  if (existingModal && existingModal.style.display === 'flex') {
    closeMobileAddMenu();
    return;
  }

  closeMobileMenu();

  let addModal = document.getElementById('mobileAddModal');
  if (!addModal) {
    addModal = document.createElement('div');
    addModal.id = 'mobileAddModal';
    addModal.style.cssText = `
      position: fixed; left: 0; right: 0; bottom: 0; top: 0;
      z-index: 999999; background: rgba(30,41,59,0.18);
      display: flex; align-items: flex-end; justify-content: center;
    `;
    addModal.innerHTML = `
      <div style="
        background: #fff;
        border-radius: 22px 22px 0 0;
        box-shadow: 0 -8px 32px rgba(30,64,175,0.13);
        width: 100vw; max-width: 370px; min-height: 180px;
        padding: 28px 18px 32px 18px;
        position: relative;
        animation: slideUpMenu 0.22s cubic-bezier(.4,1.4,.6,1);
      ">
        <span id="closeMobileAddMenu" style="
          position: absolute; top: 16px; right: 22px; font-size: 2rem; color: #2563eb; cursor: pointer; font-weight: bold; opacity: 0.85; transition: color 0.2s;
        ">&times;</span>
        <h3 style="margin-bottom:18px; color:#2563eb; font-size:1.18rem;">Quick Add</h3>
        <div style="display: flex; flex-direction: column; gap: 16px;">
          <a href="createquote.html" class="toolbar-icon menu-link"><i class="fas fa-file-invoice-dollar"></i> <span>New Quote</span></a>
          <a href="#" class="toolbar-icon menu-link" onclick="closeMobileAddMenu(); showDashboardFromAnySection(); openNewProjectModal(); return false;"><i class="fas fa-tasks"></i> <span>New Job</span></a>
          <a href="#" class="toolbar-icon menu-link" onclick="closeMobileAddMenu(); showDashboardFromAnySection(); openNewClientModal(); return false;"><i class="fas fa-user-plus"></i> <span>New Client</span></a>
        </div>
      </div>
      <style>
        @keyframes slideUpMenu {
          from { transform: translateY(100%) scale(0.98); opacity: 0; }
          to { transform: translateY(0) scale(1); opacity: 1; }
        }
        #mobileAddModal .menu-link {
          font-size: 1.12em;
          color: #334155;
          text-decoration: none;
          padding: 12px 0 12px 6px;
          border-radius: 8px;
          display: flex;
          align-items: center;
          gap: 14px;
          transition: background 0.18s, color 0.18s;
        }
        #mobileAddModal .menu-link:hover {
          background: #f3f6fa;
          color: #2563eb;
        }
        #mobileAddModal .menu-link i {
          font-size: 1.18em;
          min-width: 28px;
          text-align: center;
        }
        #mobileAddModal .menu-link span {
          font-size: 1em;
          font-weight: 500;
        }
        #closeMobileAddMenu:hover {
          color: #1e293b;
        }
      </style>
    `;
    document.body.appendChild(addModal);

    document.getElementById('closeMobileAddMenu').onclick = () => closeMobileAddMenu();
    addModal.onclick = (e) => {
      if (e.target === addModal) closeMobileAddMenu();
    };
  }

  addModal.style.display = 'flex';
  document.body.classList.add('mobile-toolbar-modal-open');
  setMobileToolbarState('toolbar-add');
}

function navigateToDailyUpdates() {
  closeMobileToolbarOverlays();
  window.closeHomeFinancials?.();
  setMobileToolbarState('toolbar-daily');

  const dailyUpdatesPanelEl = document.getElementById('daily-updates-panel');
  if (dailyUpdatesPanelEl) {
    dailyUpdatesPanelEl.style.display = '';
    dailyUpdatesPanelEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  if (columnsContainer) columnsContainer.style.display = 'none';
  if (assignmentSection) assignmentSection.style.display = 'none';
  const tabContainer = document.querySelector('.tab-container');
  if (tabContainer) tabContainer.style.display = 'none';
  if (mapSection) mapSection.style.display = 'none';
  const mapFilter = document.getElementById('projectFilters');
  if (mapFilter) mapFilter.style.display = 'none';

  const mainContentEl = document.querySelector('.main-content');
  if (mainContentEl && mainContentEl.classList.contains('only-subcontractors')) {
    mainContentEl.classList.remove('only-subcontractors');
  }

  const subcontractorsSectionEl = document.getElementById('subcontractors-section');
  if (subcontractorsSectionEl) subcontractorsSectionEl.style.display = 'none';

  const datePicker = document.getElementById('date-picker');
  if (datePicker) {
    const today = new Date().toISOString().split('T')[0];
    datePicker.value = today;
    datePicker.dispatchEvent(new Event('change'));
  }
}

// Attach toolbar events
document.addEventListener('DOMContentLoaded', function() {
  const toolbarHome = document.getElementById('toolbar-home');
  if (toolbarHome) {
    toolbarHome.addEventListener('click', function(e) {
      e.preventDefault();
      closeMobileToolbarOverlays();
      showDashboardFromAnySection();
      setMobileToolbarState('toolbar-home');
    });
  }
  const toolbarAdd = document.getElementById('toolbar-add');
  if (toolbarAdd) {
    toolbarAdd.addEventListener('click', function(e) {
      e.preventDefault();
      openAddMenu();
    });
  }
  const toolbarMore = document.getElementById('toolbar-more');
  if (toolbarMore) {
    toolbarMore.addEventListener('click', function(e) {
      e.preventDefault();
      openMobileMenu();
    });
  }


   const toolbarDaily = document.getElementById('toolbar-daily');
  if (toolbarDaily) {
    toolbarDaily.addEventListener('click', function(e) {
      e.preventDefault();
      navigateToDailyUpdates();
    });
  }

  document.addEventListener('keydown', function(e) {
    if (e.key === 'Escape') {
      closeMobileToolbarOverlays();
    }
  });

  window.addEventListener('scroll', syncMobileToolbarScrollState, { passive: true });
  window.addEventListener('resize', syncMobileToolbarScrollState);
  syncMobileToolbarScrollState();
});

// --- Mobile "More" Toolbar Menu ---
function openMobileMenu() {
  const existingModal = document.getElementById('mobileMenuModal');
  if (existingModal && existingModal.style.display === 'flex') {
    closeMobileMenu();
    return;
  }

  closeMobileAddMenu();

  let menuModal = document.getElementById('mobileMenuModal');
  if (!menuModal) {
    menuModal = document.createElement('div');
    menuModal.id = 'mobileMenuModal';
    menuModal.className = 'mobile-menu-modal';
    menuModal.innerHTML = `
      <div class="mobile-menu-content">
        <h3 class="mobile-menu-title">Menu</h3>
        <div class="mobile-menu-links">
          <a href="index.html" class="toolbar-icon menu-link"><i class="fas fa-home"></i> <span>Bluerain</span></a>
          <details class="mobile-menu-group">
            <summary class="menu-link"><i class="fas fa-plus"></i> <span>Create New</span></summary>
            <div class="mobile-menu-submenu">
              <a href="#" class="menu-link" onclick="showDashboardFromAnySection(); openNewClientModal(); return false;"><i class="fas fa-user-plus"></i> <span>Add Client</span></a>
              <a href="#" class="menu-link" onclick="showDashboardFromAnySection(); openNewProjectModal(); return false;"><i class="fas fa-folder-plus"></i> <span>Add New Project</span></a>
              <a href="createquote.html" class="menu-link"><i class="fas fa-file-invoice-dollar"></i> <span>Create Quote</span></a>
            </div>
          </details>
          <a href="#projects-column" class="toolbar-icon menu-link"><i class="fas fa-tasks"></i> <span>Projects</span></a>
          <a href="files.html" class="toolbar-icon menu-link"><i class="fas fa-folder-open"></i> <span>Files</span></a>
          <a href="clients.html" class="toolbar-icon menu-link"><i class="fas fa-list-alt"></i> <span>Clients</span></a>
          <a href="quotes.html" class="toolbar-icon menu-link"><i class="fas fa-list-alt"></i> <span>Quotes</span></a>
          <a href="pricinglist.html" class="toolbar-icon menu-link"><i class="fas fa-tasks"></i> <span>Pricing List</span></a>
          <a href="#" class="toolbar-icon menu-link" data-action="assignments"><i class="fas fa-clipboard-check"></i> <span>Assignments</span></a>
          <a href="#" onclick="openSubcontractorsModal();return false;" class="toolbar-icon menu-link"><i class="fas fa-users-cog"></i> <span>Subcontractors</span></a>
          <a href="property-management.html" class="toolbar-icon menu-link"><i class="fas fa-building"></i> <span>Rental Management</span></a>
          <details class="mobile-menu-group">
            <summary class="menu-link"><i class="fas fa-briefcase"></i> <span>Job Financials</span></summary>
            <div class="mobile-menu-submenu">
              <a href="#" class="menu-link" data-financials-section="jobs"><i class="fas fa-briefcase"></i> <span>Jobs</span></a>
              <a href="#" class="menu-link" data-financials-section="bills"><i class="fas fa-file-invoice-dollar"></i> <span>Bills</span></a>
              <a href="#" class="menu-link" data-financials-section="expenses"><i class="fas fa-receipt"></i> <span>Expenses</span></a>
            </div>
          </details>
          <a href="selection-Board.html" class="toolbar-icon menu-link"><i class="fas fa-list-alt"></i> <span>Selection Boards</span></a>
          <a href="#" id="openCustomReportMobile" class="toolbar-icon menu-link"><i class="fas fa-chart-line"></i> <span>Reports</span></a>
          <a href="#" class="toolbar-icon menu-link"><i class="fas fa-calendar-alt"></i> <span>Schedule</span></a>
          <a href="#" class="toolbar-icon menu-link" data-action="daily-updates"><i class="fas fa-sync-alt"></i> <span>Daily Updates</span></a>
        </div>
      </div>
    `;
    document.body.appendChild(menuModal);

    // Swipe down to close logic
    let startY = null;
    let currentY = null;
    let isDragging = false;
    let allowSwipeClose = false;
    const content = menuModal.querySelector('.mobile-menu-content');

    content.addEventListener('touchstart', function(e) {
      if (e.touches.length === 1) {
        startY = e.touches[0].clientY;
        // Only allow swipe-to-close if touch starts within top 40px of content
        const rect = content.getBoundingClientRect();
        const touchY = e.touches[0].clientY - rect.top;
        allowSwipeClose = touchY < 40;
        isDragging = true;
        content.style.transition = '';
      }
    });

    content.addEventListener('touchmove', function(e) {
      if (!isDragging || !allowSwipeClose) return;
      currentY = e.touches[0].clientY;
      const diff = currentY - startY;
      if (diff > 0) {
        content.style.transform = `translateY(${diff}px)`;
        content.style.opacity = `${1 - Math.min(diff / 300, 0.5)}`;
      }
    });

    content.addEventListener('touchend', function(e) {
      if (!isDragging) return;
      isDragging = false;
      if (!allowSwipeClose) {
        content.style.transition = 'transform 0.2s, opacity 0.2s';
        content.style.transform = '';
        content.style.opacity = '';
        return;
      }
      const diff = currentY - startY;
      if (diff > 80) {
        // If swiped down enough, close modal
        closeMobileMenu();
        content.style.transform = '';
        content.style.opacity = '';
      } else {
        // Snap back
        content.style.transition = 'transform 0.2s, opacity 0.2s';
        content.style.transform = '';
        content.style.opacity = '';
      }
    });

    // Also close when tapping outside the modal content
    menuModal.onclick = (e) => {
      if (e.target === menuModal) closeMobileMenu();
    };

    // Reports button logic
    const openCustomReportMobile = document.getElementById('openCustomReportMobile');
    if (openCustomReportMobile) {
      openCustomReportMobile.onclick = async function(e) {
        e.preventDefault();
        closeMobileMenu();
        await openCustomReportModalLogic();
      };
    }

    const assignmentsLink = menuModal.querySelector('[data-action="assignments"]');
    if (assignmentsLink) {
      assignmentsLink.addEventListener('click', (e) => {
        e.preventDefault();
        closeMobileMenu();
        showAssignmentsSection();
      });
    }

    const dailyUpdatesLink = menuModal.querySelector('[data-action="daily-updates"]');
    if (dailyUpdatesLink) {
      dailyUpdatesLink.addEventListener('click', (e) => {
        e.preventDefault();
        closeMobileMenu();
        navigateToDailyUpdates();
      });
    }

    menuModal.querySelectorAll('.mobile-menu-links a').forEach(link => {
      link.addEventListener('click', () => {
        if (!link.hasAttribute('data-financials-section')) window.closeHomeFinancials?.();
        closeMobileMenu();
      });
    });
  }

  menuModal.style.display = 'flex';
  document.body.classList.add('mobile-toolbar-modal-open');
  setMobileToolbarState('toolbar-more');
}



// --- Maintenance Notification Logic for Dashboard ---
// Fetch maintenance requests (for dashboard, you may want to show ALL pending requests)
async function fetchAllMaintenanceNotifications() {
    try {
        const res = await fetch(`/api/properties/maintenance`);
        if (!res.ok) return [];
        const requests = await res.json();
       
        // Only show pending or new requests
        return requests.filter(r => r.status === 'pending' || r.status === 'new');
    } catch (err) {
        console.error('Error fetching maintenance notifications:', err);
        return [];
    }
}

// Update notification bar to use ALL requests
async function updateMaintenanceNotificationBar() {
    const requests = await fetchAllMaintenanceNotifications();
    renderMaintenanceNotifDropdown(requests);
}


function openPhotoFullView(srcOrArray, startIdx = 0) {
  let photos = [];
  let currentIdx = 0;
  if (Array.isArray(srcOrArray)) {
    photos = srcOrArray;
    currentIdx = startIdx;
  } else {
    photos = [srcOrArray];
    currentIdx = 0;
  }

  let photoModal = document.getElementById('photoFullViewModal');
  if (!photoModal) {
    photoModal = document.createElement('div');
    photoModal.id = 'photoFullViewModal';
    photoModal.style.cssText = `
      position: fixed; z-index: 99999; left: 0; top: 0; width: 100vw; height: 100vh;
      background: rgba(30,41,59,0.85); display: flex; align-items: center; justify-content: center;
    `;
    photoModal.innerHTML = `
      <img id="photoFullViewImg" src="" style="max-width:90vw; max-height:90vh; border-radius:12px; box-shadow:0 8px 32px rgba(0,0,0,0.25);" />
      <span id="photoFullViewClose" style="position:absolute;top:24px;right:40px;font-size:2.5rem;color:#fff;cursor:pointer;font-weight:bold;z-index:2;">&times;</span>
      <button id="photoFullViewPrev" style="
        position:absolute;left:32px;top:50%;transform:translateY(-50%);
        background:rgba(37,99,235,0.92);color:#fff;border:none;
        border-radius:50%;width:54px;height:54px;cursor:pointer;z-index:2;
        box-shadow:0 2px 12px rgba(37,99,235,0.18);
        display:none;transition:background 0.18s;
        font-size:2.2rem;display:flex;align-items:center;justify-content:center;
      " onmouseover="this.style.background='#1e293b'" onmouseout="this.style.background='rgba(37,99,235,0.92)'">
        <i class="fas fa-chevron-left"></i>
      </button>
      <button id="photoFullViewNext" style="
        position:absolute;right:32px;top:50%;transform:translateY(-50%);
        background:rgba(37,99,235,0.92);color:#fff;border:none;
        border-radius:50%;width:54px;height:54px;cursor:pointer;z-index:2;
        box-shadow:0 2px 12px rgba(37,99,235,0.18);
        display:none;transition:background 0.18s;
        font-size:2.2rem;display:flex;align-items:center;justify-content:center;
      " onmouseover="this.style.background='#1e293b'" onmouseout="this.style.background='rgba(37,99,235,0.92)'">
        <i class="fas fa-chevron-right"></i>
      </button>
    `;
    document.body.appendChild(photoModal);

    document.getElementById('photoFullViewClose').onclick = () => photoModal.style.display = 'none';
    photoModal.onclick = (e) => {
      if (e.target === photoModal) photoModal.style.display = 'none';
    };
  }

  const imgEl = document.getElementById('photoFullViewImg');
  const prevBtn = document.getElementById('photoFullViewPrev');
  const nextBtn = document.getElementById('photoFullViewNext');

  function updatePhoto() {
    imgEl.src = photos[currentIdx];
    prevBtn.style.display = photos.length > 1 && currentIdx > 0 ? 'flex' : 'none';
    nextBtn.style.display = photos.length > 1 && currentIdx < photos.length - 1 ? 'flex' : 'none';
  }

  prevBtn.onclick = (e) => {
    e.stopPropagation();
    if (currentIdx > 0) {
      currentIdx--;
      updatePhoto();
    }
  };
  nextBtn.onclick = (e) => {
    e.stopPropagation();
    if (currentIdx < photos.length - 1) {
      currentIdx++;
      updatePhoto();
    }
  };

  // Keyboard navigation
  photoModal.onkeydown = function(e) {
    if (e.key === 'ArrowLeft' && currentIdx > 0) {
      currentIdx--;
      updatePhoto();
    }
    if (e.key === 'ArrowRight' && currentIdx < photos.length - 1) {
      currentIdx++;
      updatePhoto();
    }
    if (e.key === 'Escape') {
      photoModal.style.display = 'none';
    }
  };

  updatePhoto();
  photoModal.style.display = 'flex';
  imgEl.focus();
  photoModal.tabIndex = 0;
  photoModal.focus();
}

async function renderMaintenanceNotifDropdown(requests) {
  const notifCount = document.getElementById('maintenanceNotifCount');
  const notifDropdown = document.getElementById('maintenanceNotifDropdown');
  const notifList = document.getElementById('maintenanceNotifList');
  if (!notifCount || !notifDropdown || !notifList) return;

  notifCount.textContent = requests.length;
  notifCount.style.display = requests.length ? '' : 'none';

  if (!requests.length) {
    notifList.innerHTML = `<div style="padding:24px; color:#888; text-align:center;">
      <i class="fas fa-check-circle" style="color:#27ae60; font-size:1.7em;"></i>
      <div style="margin-top:8px;">No pending maintenance requests.</div>
    </div>`;
    return;
  }

  // Fetch all projects (active, completed, on-market)
  let allProjects = [];
  try {
    const [activeRes, completedRes, onMarketRes] = await Promise.all([
      fetch('/api/projects'),
      fetch('/api/completed-projects'),
      fetch('/api/on-market-projects')
    ]);
    const activeData = await activeRes.json();
    const completedData = await completedRes.json();
    const onMarketData = await onMarketRes.json();
    allProjects = [
      ...(activeData.projects || []),
      ...(completedData.projects || []),
      ...(onMarketData.projects || [])
    ];
  } catch (err) {
    console.warn('Could not fetch all projects for maintenance notifications.', err);
  }
  const propertyMap = {};
  allProjects.forEach(p => {
    if (!p) return;
    const id = p._id || p.id || p.projectId;
    if (!id) return;
    const name = p.name || p.projectName || '';
    if (!name) return;
    propertyMap[String(id)] = name;
  });

  notifList.innerHTML = requests.map(r => {
    let photosHtml = '';
    if (Array.isArray(r.photos) && r.photos.length) {
  photosHtml = `
    <div class="notif-photos" style="margin:8px 0; display:flex; gap:8px; flex-wrap:wrap;">
      ${r.photos.slice(0, 4).map((url, idx) => `
        <img src="${url}" alt="Maintenance Photo"
          style="width:48px;height:48px;object-fit:cover;border-radius:6px;box-shadow:0 1px 4px #0001;cursor:pointer;"
          onclick='event.stopPropagation(); window.openPhotoFullView(${JSON.stringify(r.photos)}, ${idx})'
          title="Click to view full photo"
        />
      `).join('')}
      ${r.photos.length > 4 ? `<span style="align-self:center;color:#2563eb;font-weight:600;">+${r.photos.length - 4} more</span>` : ''}
    </div>
  `;
}

    // Normalize projectId from request (can be string or populated object)
    const rawProject = r.projectId || r.propertyId || r.project;
    const projectId = rawProject && typeof rawProject === 'object'
      ? (rawProject._id || rawProject.id || '')
      : (rawProject || '');
    const projectKey = projectId ? String(projectId) : '';

    const propertyName =
      (projectKey && propertyMap[projectKey]) ||
      r.projectName ||
      (rawProject && typeof rawProject === 'object' && (rawProject.name || rawProject.projectName)) ||
      r.propertyAddress ||
      'Unknown';

    return `
      <div class="notif-list-item modern-notif-item" 
           style="cursor:pointer;" 
           onclick="handleMaintenanceRequestClick('${r._id}', '${projectKey}', '${r.unitId?.number || ''}')">
        <div class="notif-list-row">
          <div class="notif-title">
            <i class="fas fa-tools"></i> ${r.title}
          </div>
          <span class="notif-priority">
            Priority: ${r.priority}
          </span>
          <span class="notif-status">
            Status: ${r.status}
          </span>
        </div>
        ${photosHtml}
        <div class="notif-desc">
          ${r.description}
        </div>
        <div class="notif-meta">
          <span class="notif-unit"><i class="fas fa-door-open"></i> Unit: ${r.unitId?.number || 'N/A'}</span>
          <span><i class="far fa-calendar-alt"></i> Requested: ${new Date(r.createdAt).toLocaleDateString()}</span>
          <span class="notif-property"><i class="fas fa-building"></i> Property: ${propertyName}</span>
        </div>
      </div>
    `;
  }).join('');
}

async function updateMaintenanceNotificationBar() {
  const requests = await fetchAllMaintenanceNotifications();
  renderMaintenanceNotifDropdown(requests);
}

// Toggle dropdown on icon click
document.addEventListener('DOMContentLoaded', () => {
    updateMaintenanceNotificationBar();

    const notifBtn = document.getElementById('maintenanceNotifBtn');
    const notifDropdown = document.getElementById('maintenanceNotifDropdown');
    if (notifBtn && notifDropdown) {
      notifBtn.onclick = (e) => {
        e.stopPropagation();
        // Close Applications dropdown if open to keep only one visible
        const appDropdown = document.getElementById('applicationNotifDropdown');
        if (appDropdown) appDropdown.style.display = 'none';
        notifDropdown.style.display = notifDropdown.style.display === 'none' || !notifDropdown.style.display ? 'block' : 'none';
      };
      // Hide dropdown when clicking outside
      document.body.addEventListener('click', () => {
        notifDropdown.style.display = 'none';
      });
      notifDropdown.addEventListener('click', (e) => e.stopPropagation());
    }
    // Ensure header action icons are grouped on the right
    groupHeaderNotifications();
});


// --- Applications Notification (mirrors Maintenance Notification) ---
// Group both Maintenance and Applications icons on the right of header
function groupHeaderNotifications() {
  try {
    const h1 = document.querySelector('.header-logo h1');
    const maint = document.querySelector('.maintenance-notification-wrapper');
    if (!h1 || !maint) return;

    let actions = document.getElementById('headerActionsRight');
    if (!actions) {
      actions = document.createElement('div');
      actions.id = 'headerActionsRight';
      actions.className = 'header-actions-right';
      actions.style.display = 'flex';
      actions.style.alignItems = 'center';
      actions.style.gap = '8px';
      actions.style.marginLeft = 'auto';
      h1.appendChild(actions);
    }
    if (maint.parentNode !== actions) actions.appendChild(maint);
    const appWrap = document.querySelector('.applications-notification-wrapper');
    if (appWrap && appWrap.parentNode !== actions) actions.appendChild(appWrap);
  } catch (e) {
    console.warn('Could not group header notifications:', e);
  }
}
// Insert Applications notification UI next to Maintenance icon if not present
function ensureApplicationNotificationUI() {
  try {
    const maintenanceBtn = document.getElementById('maintenanceNotifBtn');
    if (!maintenanceBtn) return; // Header not present

    if (document.getElementById('applicationNotifBtn')) return; // Already injected

    const wrapper = document.createElement('div');
    wrapper.className = 'applications-notification-wrapper';
    wrapper.style.position = 'relative';
    wrapper.style.display = 'inline-block';
    wrapper.style.marginLeft = '8px';
    wrapper.innerHTML = `
      <button id="applicationNotifBtn" class="notif-icon-btn" style="position: relative;" title="Rental Applications" aria-label="Rental Applications">
        <i class="fas fa-file-lines"></i>
        <span id="applicationNotifCount" class="notif-count-badge" style="display:none;">0</span>
      </button>
      <div id="applicationNotifDropdown" class="notif-dropdown applications-notif" style="display:none;">
        <div class="notif-dropdown-header">
          <strong>Applications</strong>
        </div>
        <div id="applicationNotifList" class="notif-list"></div>
      </div>
    `;

    const maintenanceWrapper = maintenanceBtn.closest('div');
    if (maintenanceWrapper && maintenanceWrapper.parentNode) {
      maintenanceWrapper.parentNode.insertBefore(wrapper, maintenanceWrapper.nextSibling);
    }
  } catch (e) {
    console.error('Failed to ensure Applications notification UI:', e);
  }
}

// Fetch all applications needing attention
async function fetchAllApplicationNotifications() {
  try {
    const res = await fetch(`/api/rental-applications`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const apps = Array.isArray(data) ? data : (data.applications || data.items || []);
    const HIDE_STATUSES = new Set(['approved', 'rejected', 'archived', 'withdrawn']);
    const pending = apps.filter(a => {
      const s = (a.status || 'submitted').toString().toLowerCase();
      return !HIDE_STATUSES.has(s);
    });
    pending.sort((a, b) => new Date(b.createdAt || b.submitted || 0) - new Date(a.createdAt || a.submitted || 0));
    return pending;
  } catch (err) {
    console.error('Error fetching applications notifications:', err);
    return [];
  }
}

function formatDateShort(d) {
  if (!d) return '';
  try {
    return new Date(d).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  } catch { return ''; }
}

async function renderApplicationNotifDropdown(apps) {
  const countEl = document.getElementById('applicationNotifCount');
  const dropdown = document.getElementById('applicationNotifDropdown');
  const listEl = document.getElementById('applicationNotifList');
  if (!countEl || !dropdown || !listEl) return;

  countEl.textContent = apps.length;
  countEl.style.display = apps.length ? '' : 'none';

  if (!apps.length) {
    listEl.innerHTML = `<div style="padding:24px; color:#888; text-align:center;">
      <i class="fas fa-check-circle" style="color:#27ae60; font-size:1.7em;"></i>
      <div style="margin-top:8px;">No applications pending.</div>
    </div>`;
    return;
  }

  listEl.innerHTML = apps.map(app => {
    const id = app._id || app.id || '';
    const name = app.name || app.applicantName || (app.notes && (app.notes.firstName || app.notes.applicantFirstName)) || app.email || 'Applicant';
    const email = app.email || '';
    const unit = (app.unit && (app.unit.number || app.unit.unitNumber)) || app.unitNumber || app.unitName || '';
    const status = (app.status || 'submitted');
    const submittedAt = app.submitted || app.createdAt || '';
    const subtitle = [email, unit ? `Unit ${unit}` : null, submittedAt ? `Submitted ${formatDateShort(submittedAt)}` : null]
      .filter(Boolean).join(' • ');

    return `
      <a class="notif-list-item modern-notif-item" style="cursor:pointer;text-decoration:none;color:inherit;" href="/applications/review/${id}" target="_blank" rel="noopener">
        <div class="notif-list-row">
          <div class="notif-title"><i class="fas fa-file-signature"></i> ${name}</div>
          <span class="notif-status">Status: ${status}</span>
        </div>
        <div class="notif-desc" style="color:#64748b;">${subtitle}</div>
      </a>
    `;
  }).join('');
}

async function updateApplicationNotificationBar() {
  const apps = await fetchAllApplicationNotifications();
  await renderApplicationNotifDropdown(apps);
}

// Wire toggle and refresh
document.addEventListener('DOMContentLoaded', () => {
  ensureApplicationNotificationUI();
  // Move icons into the right-side actions container
  groupHeaderNotifications();

  const appBtn = document.getElementById('applicationNotifBtn');
  const appDropdown = document.getElementById('applicationNotifDropdown');
  const maintDropdown = document.getElementById('maintenanceNotifDropdown');

  if (appBtn && appDropdown) {
    appBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (maintDropdown) maintDropdown.style.display = 'none';
      const next = appDropdown.style.display === 'none' || !appDropdown.style.display ? 'block' : 'none';
      if (next === 'block') {
        await updateApplicationNotificationBar();
      }
      appDropdown.style.display = next;
    });
  }

  document.addEventListener('click', (e) => {
    if (appDropdown && appDropdown.style.display === 'block') {
      const target = e.target;
      const inside = target.closest && target.closest('#applicationNotifDropdown');
      const btn = target.closest && target.closest('#applicationNotifBtn');
      if (!inside && !btn) appDropdown.style.display = 'none';
    }
  });

  updateApplicationNotificationBar();
  setInterval(updateApplicationNotificationBar, 2 * 60 * 1000);
});



async function handleMaintenanceRequestClick(requestId, projectId, unitNumber) {
  // 1. Check if an estimate exists for this maintenance request
  try {
    const res = await fetch(`/api/estimates?projectId=${projectId}`);
    if (!res.ok) throw new Error("Failed to fetch estimates");
    const data = await res.json();
    const estimates = data.estimates || [];

    // Look for a line item with maintenanceRequestId === requestId
    let foundEstimate = null;
    let foundEstimateId = null;
    for (const est of estimates) {
      for (const cat of est.lineItems || []) {
        for (const item of cat.items || []) {
          if (item.maintenanceRequestId && item.maintenanceRequestId.toString() === requestId) {
            foundEstimate = est;
            foundEstimateId = est._id;
            break;
          }
        }
        if (foundEstimate) break;
      }
      if (foundEstimate) break;
    }

    if (foundEstimate && foundEstimateId) {
      // Redirect to the estimate edit page
      window.location.href = `/estimate-edit.html?projectId=${projectId}&estimateId=${foundEstimateId}`;
    } else {
      // Redirect to the project details page and highlight/open the maintenance section
      window.location.href = `/details/projects/${projectId}?maintenanceRequestId=${requestId}`;
    }
  } catch (err) {
    alert("Error loading maintenance request details.");
    console.error(err);
  }
}




// --- Load all tasks for all projects and render in Tasks tab ---
async function loadAllTasks() {
  const tasksFeed = document.getElementById('all-tasks-feed');
  if (!tasksFeed) return;
   tasksFeed.innerHTML = `<div id="all-tasks-loader" style="display:flex;justify-content:center;align-items:center;height:120px;"><div style="border:5px solid #e5e7eb;border-top:5px solid #3b82f6;border-radius:50%;width:38px;height:38px;animation:spin 0.8s linear infinite;"></div></div>`;

  // Combined filter dropdown and active filters badge area
  const combinedFilter = document.getElementById('combined-task-filter');
  let activeFiltersDiv = document.getElementById('active-task-filters');
  if (!activeFiltersDiv) {
    activeFiltersDiv = document.createElement('div');
    activeFiltersDiv.id = 'active-task-filters';
    activeFiltersDiv.style = 'display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;';
    combinedFilter.parentNode.insertBefore(activeFiltersDiv, combinedFilter.nextSibling);
  }

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (m) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
  const fmtDate = (d) => d ? new Date(d).toLocaleDateString() : '';

  let activeFilters = [];

  function populateCombinedFilter(tasks) {
    combinedFilter.innerHTML = `
      <option value="">All Tasks</option>
      <optgroup label="Status">
        <option value="status:open">Status: Open</option>
        <option value="status:completed">Status: Completed</option>
      </optgroup>
      <optgroup label="Assigned"></optgroup>
      <optgroup label="Project"></optgroup>
    `;
    const assignedSet = new Set();
    tasks.forEach(t => {
      if (t.assignedTo && t.assignedTo.name) assignedSet.add(t.assignedTo.name);
    });
    const assignedOptions = Array.from(assignedSet)
      .map(name => `<option value="assigned:${esc(name)}">Assigned: ${esc(name)}</option>`)
      .join('');
    combinedFilter.querySelector('optgroup[label="Assigned"]').innerHTML = assignedOptions;

    const projectSet = new Set();
    tasks.forEach(t => {
      if (t.projectName) projectSet.add(t.projectName);
    });
    const projectOptions = Array.from(projectSet)
      .map(name => `<option value="project:${esc(name)}">Project: ${esc(name)}</option>`)
      .join('');
    combinedFilter.querySelector('optgroup[label="Project"]').innerHTML = projectOptions;
  }

  function applyCombinedFilters() {
    document.querySelectorAll('.task-card').forEach(card => {
      let show = true;
      if (!activeFilters.length) {
        show = true;
      } else {
        show = activeFilters.every(f => {
          if (f.type === 'status') {
            const cardStatus = card.classList.contains('completed') ? 'completed' : 'open';
            return cardStatus === f.value;
          }
          if (f.type === 'assigned') {
            const cardAssigned = card.getAttribute('data-assigned-name') || '';
            return cardAssigned === f.value;
          }
          if (f.type === 'project') {
            const cardProject = card.getAttribute('data-project-name') || '';
            return cardProject === f.value;
          }
          return true;
        });
      }
      card.style.display = show ? '' : 'none';
    });
    renderActiveFilters();
  }

  function renderActiveFilters() {
    activeFiltersDiv.innerHTML = '';
    activeFilters.forEach((f, idx) => {
      const badge = document.createElement('span');
      badge.className = 'filter-badge';
      badge.innerHTML = `${esc(f.type.charAt(0).toUpperCase() + f.type.slice(1))}: ${esc(f.value)}
        <button class="filter-remove" title="Remove filter" style="margin-left:4px;border:none;background:none;color:#b91c1c;font-size:1em;cursor:pointer;">&times;</button>`;
      badge.querySelector('.filter-remove').onclick = () => {
        activeFilters.splice(idx, 1);
        applyCombinedFilters();
      };
      activeFiltersDiv.appendChild(badge);
    });
    activeFiltersDiv.style.display = activeFilters.length ? 'flex' : 'none';
  }

  combinedFilter.onchange = function () {
    const val = combinedFilter.value;
    if (!val || activeFilters.some(f => `${f.type}:${f.value}` === val)) return;
    if (val.startsWith('status:')) {
      activeFilters.push({ type: 'status', value: val.split(':')[1] });
    } else if (val.startsWith('assigned:')) {
      activeFilters.push({ type: 'assigned', value: val.split(':')[1] });
    } else if (val.startsWith('project:')) {
      activeFilters.push({ type: 'project', value: val.split(':')[1] });
    }
    combinedFilter.value = '';
    applyCombinedFilters();
  };

  // Render comments HTML (now shows author)
  const renderCommentsHtml = (comments, taskId) => {
    let html = '';
    if (!Array.isArray(comments) || !comments.length) {
      html += `<div style="padding:8px 10px;color:#64748b;">No comments.</div>`;
    } else {
      html += `
        <div class="task-comments" style="display:flex;flex-direction:column;gap:10px;padding:8px 6px;">
          ${comments
            .map((c) => {
              const authorName = esc(
                c?.managerName ||
                c?.author?.name ||
                [c?.author?.firstName, c?.author?.lastName].filter(Boolean).join(' ') ||
                c?.authorName ||
                c?.user?.name ||
                c?.userName ||
                c?.createdBy?.name ||
                [c?.createdBy?.firstName, c?.createdBy?.lastName].filter(Boolean).join(' ') ||
                c?.by?.name ||
                c?.manager?.name ||
                c?.vendor?.name ||
                c?.email ||
                ''
              ) || 'Unknown';
              const role = esc(c?.author?.role || c?.role || c?.createdByModel || c?.authorType || (c?.managerName ? 'Manager' : ''));
              const initials = esc(
                (authorName || '')
                  .trim()
                  .split(/\s+/)
                  .map(w => w[0])
                  .filter(Boolean)
                  .slice(0, 2)
                  .join('')
                  .toUpperCase()
              );
              const text = esc(c?.text || c?.message || c?.body || c?.comment || '');
              const tsRaw = c?.timestamp || c?.createdAt || c?.date || '';
              const when = tsRaw ? new Date(tsRaw).toLocaleString() : '';

              return `
                <div class="comment-item" style="border:1px solid #e5e7eb;border-radius:8px;padding:10px 12px;background:#f9fafb;">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">
                    <div style="display:flex;align-items:center;gap:10px;">
                      <div style="width:28px;height:28px;border-radius:50%;background:#e2e8f0;color:#334155;display:flex;align-items:center;justify-content:center;font-size:.8rem;font-weight:600;">
                        ${initials || 'C'}
                      </div>
                      <div style="display:flex;flex-direction:column;line-height:1.1;">
                        <strong style="color:#0f172a;">${authorName}</strong>
                        ${role ? `<span style="font-size:.8rem;color:#64748b;">${role}</span>` : ''}
                      </div>
                    </div>
                    <span style="font-size:.82rem;color:#64748b;">${when}</span>
                  </div>
                  <div style="color:#334155;white-space:pre-wrap;">${text || '(empty)'}</div>
                </div>
              `;
            })
            .join('')}
        </div>
      `;
    }
    html += `
      <form class="task-comment-form" style="margin-top:10px;display:flex;gap:8px;align-items:center;">
        <input type="text" class="task-comment-input" placeholder="Add a comment..." style="flex:1;padding:8px;border-radius:8px;border:1px solid #cbd5e1;" />
        <button type="submit" class="task-comment-submit" style="background:#2563eb;color:#fff;border:none;border-radius:8px;padding:8px 16px;font-weight:600;cursor:pointer;">Send</button>
      </form>
    `;
    return html;
  };

  try {
    const res = await fetch(`/api/tasks?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error('Failed to fetch tasks');
    const payload = await res.json();
    const tasks = Array.isArray(payload?.tasks) ? payload.tasks : [];

    // Sort: open tasks first (by most recent), then completed (by most recent)
const getDate = t => new Date(t.updatedAt || t.createdAt || 0).getTime();
const sortedTasks = tasks
  .slice()
  .sort((a, b) => {
    // Open tasks first
    if (!a.completed && b.completed) return -1;
    if (a.completed && !b.completed) return 1;
    // Within each group, most recent first
    return getDate(b) - getDate(a);
  });

    populateCombinedFilter(sortedTasks);

    tasksFeed.innerHTML = '';
     sortedTasks.forEach((task) => {
      const title = esc(task.title || 'Untitled Task');
      const description = esc(task.description || '');
      const projectName = esc(task.projectName || task.projectId || 'Unknown Project');
      const due = fmtDate(task.dueDate);
      const assignedName = esc(task.assignedTo?.name || '');

      const now = new Date();
      const dueDateObj = task.dueDate ? new Date(task.dueDate) : null;
      const isOpenStatus = !task.completed;
      const isOverdue = isOpenStatus && dueDateObj && dueDateObj < now;

      const statusClass = task.completed ? 'completed' : 'open';
      const overdueClass = isOverdue ? 'overdue' : '';

      const div = document.createElement('div');
      div.className = 'task-item';
      div.innerHTML = `
        <div class="task-card ${statusClass} ${overdueClass}" data-task-id="${esc(task._id)}"
             data-assigned-name="${assignedName}" data-project-name="${projectName}" aria-expanded="false">
          <div class="task-summary">
            <div class="task-summary-main">
              <div class="task-header">
                <strong class="task-title">
                  <button type="button" class="task-toggle" aria-label="Toggle details" aria-expanded="false">
                    <svg class="task-toggle-icon" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                      <path fill-rule="evenodd" d="M7.2 5.2a.75.75 0 0 1 1.06 0l4.5 4.5a.75.75 0 0 1 0 1.06l-4.5 4.5a.75.75 0 1 1-1.06-1.06L10.94 10 7.2 6.26a.75.75 0 0 1 0-1.06z" clip-rule="evenodd"></path>
                    </svg>
                  </button>
                  ${title} 
                </strong>
                <span class="comments-pill" data-task-id="${esc(task._id)}" style="display:none;">💬 <span class="comments-num">0</span></span>
                <button class="task-menu-btn" title="Task Options">
                  <i class="fas fa-ellipsis-v"></i>
                </button>
                <div class="task-menu-dropdown" style="display:none;">
                  <button class="task-edit-btn"><i class="fas fa-edit"></i> Edit</button>
                  <button class="task-delete-btn"><i class="fas fa-trash"></i> Delete</button>
                </div>
              </div>
              <div class="task-meta">
                <span>
                  Project:
                  ${ 
                    task.projectId
                      ? `<a class="project-link"
                             href="/details/projects/${encodeURIComponent(String(task.projectId))}?taskId=${encodeURIComponent(String(task._id))}#task-details"
                             title="Open project and show this task">
                           ${projectName}
                         </a>`
                      : esc(projectName)
                  }
                </span>
                ${due ? `<span> | Due: ${due}</span>` : ''}
                ${assignedName ? `<span> | Assigned: ${assignedName}</span>` : ''}
              </div>
            </div>
          </div>
          ${isOverdue ? `<div class="task-overdue-warning"><i class="fas fa-exclamation-triangle"></i> Overdue Task! Please provide an update.</div>` : ''}
          ${description ? `<div class="task-desc">${description}</div>` : ''}
          <select class="task-status-dropdown" style="margin-left:10px;">
            <option value="open" ${!task.completed ? 'selected' : ''}>Open</option>
            <option value="completed" ${task.completed ? 'selected' : ''}>Completed</option>
          </select>
          <div class="task-details"><!-- comments load here --></div>
        </div>
      `;

      // Status change logic
      const statusDropdown = div.querySelector('.task-status-dropdown');
      if (statusDropdown) {
        statusDropdown.onchange = async function() {
          const newStatus = statusDropdown.value;
          try {
            const res = await fetch(`/api/task/${task._id}`, {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                completed: newStatus === 'completed'
              })
            });
            if (res.ok) {
              showToast('Task status updated!');
              loadAllTasks();
            } else {
              showToast('Error updating status.');
            }
          } catch {
            showToast('Error updating status.');
          }
        };
      }

      // Edit and delete dropdown logic
      const menuBtn = div.querySelector('.task-menu-btn');
      const menuDropdown = div.querySelector('.task-menu-dropdown');
      const editBtn = div.querySelector('.task-edit-btn');
      const deleteBtn = div.querySelector('.task-delete-btn');

      menuBtn.onclick = (e) => {
        e.stopPropagation();
        document.querySelectorAll('.task-menu-dropdown').forEach(d => d.style.display = 'none');
        menuDropdown.style.display = menuDropdown.style.display === 'block' ? 'none' : 'block';
      };
      document.addEventListener('click', () => {
        menuDropdown.style.display = 'none';
      });

      editBtn.onclick = (e) => {
        e.stopPropagation();
        menuDropdown.style.display = 'none';
        window.openEditTaskModal(task);
      };

      deleteBtn.onclick = async (e) => {
        e.stopPropagation();
        menuDropdown.style.display = 'none';
        if (confirm('Are you sure you want to delete this task?')) {
          try {
            const res = await fetch(`/api/task/${task._id}`, { method: 'DELETE' });
            if (res.ok) {
              showToast('Task deleted.');
              loadAllTasks();
            } else {
              showToast('Error deleting task.');
            }
          } catch {
            showToast('Error deleting task.');
          }
        }
      };

      tasksFeed.appendChild(div);

      const card = div.querySelector('.task-card');
      const toggle = div.querySelector('.task-toggle');
      const summary = div.querySelector('.task-summary');
      const details = div.querySelector('.task-details');

      const projLink = div.querySelector('.project-link');
      if (projLink) {
        projLink.addEventListener('click', (e) => {
          e.stopPropagation();
        });
      }

      const setExpanded = (open) => {
        card.setAttribute('aria-expanded', open ? 'true' : 'false');
        toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        details.style.display = open ? 'block' : 'none';
      };

      const toggleOpen = async (e) => {
        e.preventDefault();
        e.stopPropagation();
        const isOpen = card.getAttribute('aria-expanded') === 'true';
        if (isOpen) {
          setExpanded(false);
        } else {
          setExpanded(true);
          if (!details.dataset.loaded) {
            details.innerHTML = `<div style="padding:8px 10px;color:#64748b;">Loading comments...</div>`;
            try {
              const r = await fetch(`/api/comments?taskId=${encodeURIComponent(task._id)}&t=${Date.now()}`, { cache: 'no-store' });
              let comments = [];
              if (r.ok) {
                const data = await r.json();
                comments = Array.isArray(data?.comments) ? data.comments : [];
              }
              if (!comments.length && Array.isArray(task.comments)) comments = task.comments;
              details.innerHTML = renderCommentsHtml(comments, task._id);
              details.dataset.loaded = '1';
              const pill = card.querySelector('.comments-pill');
              if (pill) {
                const numEl = pill.querySelector('.comments-num');
                const count = comments.length;
                if (numEl) numEl.textContent = String(count);
                pill.style.display = count ? 'inline-flex' : 'none';
              }

              // Add comment form logic
              const commentForm = details.querySelector('.task-comment-form');
              if (commentForm) {
                commentForm.onsubmit = async function(e) {
                  e.preventDefault();
                  const input = commentForm.querySelector('.task-comment-input');
                  const commentText = input.value.trim();
                  if (!commentText) return;
                  input.disabled = true;
                  commentForm.querySelector('.task-comment-submit').disabled = true;
                  try {
                    const managerName = localStorage.getItem('managerName') || 'Manager';
                    const timestamp = new Date().toISOString();
                    const res = await fetch('/api/comments', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        taskId: task._id,
                        comment: commentText,
                        managerName,
                        timestamp
                      })
                    });
                    if (res.ok) {
                      showToast('Comment added!');
                      const r = await fetch(`/api/comments?taskId=${encodeURIComponent(task._id)}&t=${Date.now()}`, { cache: 'no-store' });
                      let comments = [];
                      if (r.ok) {
                        const data = await r.json();
                        comments = Array.isArray(data?.comments) ? data.comments : [];
                      }
                      details.innerHTML = renderCommentsHtml(comments, task._id);
                      details.dataset.loaded = '1';
                      const newForm = details.querySelector('.task-comment-form');
                      if (newForm) {
                        newForm.onsubmit = commentForm.onsubmit;
                      }
                    } else {
                      showToast('Error adding comment.');
                    }
                  } catch {
                    showToast('Error adding comment.');
                  } finally {
                    input.disabled = false;
                    commentForm.querySelector('.task-comment-submit').disabled = false;
                    input.value = '';
                  }
                };
              }
            } catch (err) {
              console.error('Error loading task comments:', err);
              details.innerHTML = `<div style="padding:8px 10px;color:#b91c1c;">Error loading comments.</div>`;
            }
          }
        }
      };

      toggle.addEventListener('click', toggleOpen);
      summary.addEventListener('click', toggleOpen);

      (async () => {
        try {
          const r = await fetch(`/api/comments?taskId=${encodeURIComponent(task._id)}&t=${Date.now()}`, { cache: 'no-store' });
          if (!r.ok) return;
          const data = await r.json();
          const count = Array.isArray(data?.comments) ? data.comments.length : 0;
          const pill = card.querySelector('.comments-pill');
          if (pill) {
            const numEl = pill.querySelector('.comments-num');
            if (numEl) numEl.textContent = String(count);
            pill.style.display = count ? 'inline-flex' : 'none';
          }
        } catch {}
      })();
    });

    applyCombinedFilters();

  } catch (err) {
    console.error('Error loading tasks:', err);
    tasksFeed.innerHTML = '<p>Error loading tasks.</p>';
  }
}

// Helper: convert YYYY-MM-DD from input to ISO at local noon to avoid tz shifts
function dateInputToISOAtNoon(dateStr) {
  if (!dateStr) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr) === false) return '';
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d, 12, 0, 0, 0);
  return dt.toISOString();
}

// Helper: get safe YYYY-MM-DD string for a date input without off-by-one
function valueForDateInput(dateLike) {
  if (!dateLike) return '';
  if (typeof dateLike === 'string') {
    // If already in YYYY-MM-DD, use as-is
    const m = dateLike.match(/^\d{4}-\d{2}-\d{2}/);
    if (m) return m[0];
  }
  const d = new Date(dateLike);
  if (isNaN(d)) return '';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

// Add/Edit Task Modal logic
document.addEventListener('DOMContentLoaded', () => {
  const addBtn = document.getElementById('add-task-btn');
  const addModal = document.getElementById('addTaskModal');
  const closeModal = document.getElementById('closeAddTaskModal');
  const addForm = document.getElementById('addTaskForm');
  const projectSelect = document.getElementById('newTaskProject');
  const assignSelect = document.getElementById('newTaskAssignedTo');
  const submitBtn = addForm ? addForm.querySelector('button[type="submit"]') : null;

  // Helper to populate project dropdown and select correct project
  async function populateProjectDropdown(selectedProjectId = '') {
    const [activeRes, completedRes, onMarketRes] = await Promise.all([
      fetch('/api/projects'),
      fetch('/api/completed-projects'),
      fetch('/api/on-market-projects')
    ]);
    const activeData = await activeRes.json();
    const completedData = await completedRes.json();
    const onMarketData = await onMarketRes.json();

    let options = '';
    if (activeData.projects && activeData.projects.length) {
      options += `<optgroup label="Active Projects">`;
      options += activeData.projects.map(
        p => `<option value="${p._id}"${selectedProjectId == p._id ? ' selected' : ''}>${p.name}</option>`
      ).join('');
      options += `</optgroup>`;
    }
    if (completedData.projects && completedData.projects.length) {
      options += `<optgroup label="Completed Projects">`;
      options += completedData.projects.map(
        p => `<option value="${p._id}"${selectedProjectId == p._id ? ' selected' : ''}>${p.name} (Completed)</option>`
      ).join('');
      options += `</optgroup>`;
    }
    if (onMarketData.projects && onMarketData.projects.length) {
      options += `<optgroup label="On Market Projects">`;
      options += onMarketData.projects.map(
        p => `<option value="${p._id}"${selectedProjectId == p._id ? ' selected' : ''}>${p.name} (On Market)</option>`
      ).join('');
      options += `</optgroup>`;
    }
    projectSelect.innerHTML = options;
  }

  // Helper to populate assign dropdown with Managers and Vendors in separate sections
  async function populateAssignDropdown(selectedAssignedId = '') {
    const [vendorsRes, managersRes] = await Promise.all([
      fetch('/api/vendors'),
      fetch('/api/managers')
    ]);
    const vendors = await vendorsRes.json();
    const managers = await managersRes.json();

    let options = `<option value="">-- Select --</option>`;
    if (managers.length) {
      options += `<optgroup label="Managers">`;
      options += managers.map(m => `<option value="${m._id}"${selectedAssignedId == m._id ? ' selected' : ''}>${m.name} (Manager)</option>`).join('');
      options += `</optgroup>`;
    }
    if (vendors.length) {
      options += `<optgroup label="Vendors">`;
      options += vendors.map(v => `<option value="${v._id}"${selectedAssignedId == v._id ? ' selected' : ''}>${v.name} (Vendor)</option>`).join('');
      options += `</optgroup>`;
    }
    assignSelect.innerHTML = options;
  }

  // Open modal for add
  if (addBtn) addBtn.onclick = async () => {
    addModal.style.display = 'flex';
    addForm.reset();
    addForm.dataset.editingTaskId = '';
    if (submitBtn) submitBtn.textContent = 'Add Task';
    await populateProjectDropdown();
    await populateAssignDropdown();
  };

  // Close modal
  if (closeModal) closeModal.onclick = () => {
    addModal.style.display = 'none';
    addForm.reset();
    addForm.dataset.editingTaskId = '';
    if (submitBtn) submitBtn.textContent = 'Add Task';
  };
  window.onclick = (e) => {
    if (e.target === addModal) {
      addModal.style.display = 'none';
      addForm.reset();
      addForm.dataset.editingTaskId = '';
      if (submitBtn) submitBtn.textContent = 'Add Task';
    }
  };

  // Edit Task logic (called from task card dropdown)
  window.openEditTaskModal = async function(task) {
    addModal.style.display = 'flex';
    addForm.dataset.editingTaskId = task._id;
    document.getElementById('newTaskTitle').value = task.title || '';
    document.getElementById('newTaskDesc').value = task.description || '';
    document.getElementById('newTaskDueDate').value = task.dueDate ? valueForDateInput(task.dueDate) : '';
    if (submitBtn) submitBtn.textContent = 'Update Task';
    let projectId = '';
    if (task.projectId && typeof task.projectId === 'object') {
      projectId = task.projectId._id || task.projectId;
    } else if (task.projectId) {
      projectId = task.projectId;
    }
    await populateProjectDropdown(projectId);
    let assignedId = '';
    if (task.assignedTo && typeof task.assignedTo === 'object') {
      assignedId = task.assignedTo._id || task.assignedTo;
    } else if (task.assignedTo) {
      assignedId = task.assignedTo;
    }
    await populateAssignDropdown(assignedId);
  };

   // Handle form submit (add or edit)
  if (addForm) addForm.onsubmit = async function(e) {
    e.preventDefault();
    const editingId = addForm.dataset.editingTaskId;
    const payload = {
      title: document.getElementById('newTaskTitle').value,
      description: document.getElementById('newTaskDesc').value,
      // Normalize to ISO at local noon to avoid date shifting on server
      dueDate: dateInputToISOAtNoon(document.getElementById('newTaskDueDate').value),
      projectId: document.getElementById('newTaskProject').value,
      assignedTo: document.getElementById('newTaskAssignedTo').value
    };
    try {
      let res;
      let isAssignment = false;
      if (editingId) {
        // Check if assignment changed
        const prevTaskRes = await fetch(`/api/task/${editingId}`);
        const prevTaskData = await prevTaskRes.json();
        isAssignment = prevTaskData.task && prevTaskData.task.assignedTo !== payload.assignedTo;
        res = await fetch(`/api/task/${editingId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
      } else {
        res = await fetch('/api/tasks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        isAssignment = true; // New task, always assignment
      }
      if (res.ok) {
        const data = await res.json();
        showToast(editingId ? 'Task updated!' : 'Task added!');
        addForm.reset();
        addModal.style.display = 'none';
        addForm.dataset.editingTaskId = '';
        if (submitBtn) submitBtn.textContent = 'Add Task';
        loadAllTasks();
        // Trigger email notification if assigned
        if (isAssignment && data.task && data.task._id) {
          sendTaskAssignmentEmail(data.task._id);
        }
      } else {
        showToast('Error saving task.');
      }
    } catch {
      showToast('Error saving task.');
    }
  };
});


// Load tasks when Tasks tab is shown
document.addEventListener('DOMContentLoaded', () => {
  // Show Tasks tab by default on page load
  const tasksTabContent = document.getElementById('tasks-tab-content');
  const updatesTabContent = document.getElementById('updates-tab-content');
  if (tasksTabContent) tasksTabContent.style.display = 'block';
  if (updatesTabContent) updatesTabContent.style.display = 'none';

  // Set Tasks tab button as active (if you have tab buttons)
  const tabBtns = document.querySelectorAll('.tab-btn');
  tabBtns.forEach(btn => {
    if (btn.getAttribute('data-tab') === 'tasks') {
      btn.classList.add('active');
    } else {
      btn.classList.remove('active');
    }
  });

  // Load tasks immediately
  loadAllTasks();

  // Tab switching logic
  tabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      tabBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const tab = btn.getAttribute('data-tab');
      if (tab === 'tasks') {
        // Clear updates content
        const updatesFeed = document.getElementById('daily-updates-feed');
        if (updatesFeed) updatesFeed.innerHTML = '';
        // Show tasks tab, hide updates tab
        if (tasksTabContent) tasksTabContent.style.display = 'block';
        if (updatesTabContent) updatesTabContent.style.display = 'none';
        // Clear and load tasks
        const tasksFeed = document.getElementById('all-tasks-feed');
        if (tasksFeed) tasksFeed.innerHTML = '';
        loadAllTasks();
      } else if (tab === 'updates') {
        // Clear tasks content
        const tasksFeed = document.getElementById('all-tasks-feed');
        if (tasksFeed) tasksFeed.innerHTML = '';
        // Show updates tab, hide tasks tab
        if (updatesTabContent) updatesTabContent.style.display = 'block';
        if (tasksTabContent) tasksTabContent.style.display = 'none';
        // Clear and load updates
        const updatesFeed = document.getElementById('daily-updates-feed');
        if (updatesFeed) updatesFeed.innerHTML = '';
        // Always load updates for today when switching tab
        const todayStr = new Date().toISOString().split('T')[0];
        loadTeamDailyUpdates(todayStr);
      }
    });
  });
});



// ✅ Function to Send Email Notification
async function sendTaskAssignmentEmail(taskId) {
  showLoader();
  try {
    if (!taskId) {
      console.error("❌ Task ID is missing. Cannot fetch task details.");
      return;
    }

    // Fetch task details
    const taskResponse = await fetch(`/api/task/${taskId}`);
    if (!taskResponse.ok) throw new Error("Failed to fetch task details.");
    const { task } = await taskResponse.json();

    if (!task || !task.assignedTo || !task.assignedTo.email || !task.projectId || !task.assignedToModel) {
      console.error("❌ Missing email parameters:", {
        assigneeEmail: task?.assignedTo?.email,
        taskTitle: task?.title,
        projectId: task?.projectId,
        assignedToModel: task?.assignedToModel
      });
      return;
    }

    // Fetch project details
    const projectResponse = await fetch(`/api/details/projects/${task.projectId}`);
    if (!projectResponse.ok) throw new Error("Failed to fetch project details.");
    const { project } = await projectResponse.json();

    if (!project || !project.address) {
      console.error("❌ Missing project details:", project);
      return;
    }

    const projectAddress = `${project.address.addressLine1 || ''}, ${project.address.city}, ${project.address.state} ${project.address.zip || ''}`.trim();
    const isVendor = task.assignedToModel.toLowerCase() === "vendor";
    const signInLink = isVendor
      ? `https://node-mongodb-api-1h93.onrender.com/sign-inpage.html`
      : `https://node-mongodb-api-1h93.onrender.com/project-manager-auth.html`;

    // Modern HTML email structure (inline styles, table layout)
    const emailHtml = `
      <table width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;">
        <tr>
          <td align="center">
            <table width="540" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:16px;box-shadow:0 4px 24px #2563eb22;margin:32px 0;">
              <tr>
                <td style="padding:32px;">
                  <h2 style="color:#2563eb;font-size:2em;margin-bottom:18px;">New Task Assigned</h2>
                  <p style="font-size:1.08em;color:#334155;margin:0 0 18px 0;">
                    <b>Hello ${task.assignedTo.name || ''},</b>
                  </p>
                  <p style="margin:0 0 18px 0;font-size:1.05em;">
                    You have been assigned a new task in the project:<br>
                    <b style="color:#2563eb;">${project.name}</b>
                  </p>
                  <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:18px;">
                    <tr>
                      <td style="color:#64748b;padding:8px 0;width:120px;">Task:</td>
                      <td style="padding:8px 0;"><b>${task.title}</b></td>
                    </tr>
                    <tr>
                      <td style="color:#64748b;padding:8px 0;">Project Address:</td>
                      <td style="padding:8px 0;">${projectAddress}</td>
                    </tr>
                    <tr>
                      <td style="color:#64748b;padding:8px 0;">Due Date:</td>
                      <td style="padding:8px 0;">${task.dueDate ? new Date(task.dueDate).toLocaleDateString() : 'N/A'}</td>
                    </tr>
                    <tr>
                      <td style="color:#64748b;padding:8px 0;">Description:</td>
                      <td style="padding:8px 0;">${task.description || 'No description provided.'}</td>
                    </tr>
                  </table>
                  <p style="margin:24px 0;">
                    <a href="${signInLink}" style="display:inline-block;background:#2563eb;color:#fff;text-decoration:none;padding:14px 32px;border-radius:10px;font-weight:600;font-size:1.08em;">
                      Sign In to View Task
                    </a>
                  </p>
                  <hr style="border-top:1px solid #e5e7eb;margin:32px 0 18px 0;">
                  <p style="color:#64748b;font-size:0.98em;margin:0;">
                    If you have any questions, please contact your manager.<br>
                    <span style="color:#2563eb;">Thank you!</span>
                  </p>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    `;

    const emailSubject = `New Task Assigned: ${task.title}`;
    const emailText = `
Hello ${task.assignedTo.name || ''},

You have been assigned a new task in the project: ${project.name}

Task: ${task.title}
Project Address: ${projectAddress}
Due Date: ${task.dueDate ? new Date(task.dueDate).toLocaleDateString() : 'N/A'}
Description: ${task.description || 'No description provided.'}

Sign in to view your task: ${signInLink}

If you have any questions, please contact your manager.

Thank you!
    `.trim();

    // Send email via backend
    const emailResponse = await fetch('/api/send-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        to: task.assignedTo.email,
        subject: emailSubject,
        text: emailText,
        html: emailHtml
      })
    });

    if (!emailResponse.ok) throw new Error("Failed to send email notification.");
    showToast("✅ Email notification sent successfully.");

  } catch (error) {
    showToast("❌ Error sending email notification.");
    console.error(error);
  } finally {
    hideLoader();
  }
}

