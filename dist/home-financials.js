import { mountFinancials } from './financials/host.js';

const main = document.querySelector('.main-content');
const sidebar = document.querySelector('.sidebar nav');
const workspace = document.getElementById('home-financials-workspace');
let financials;

function markSection(section) {
  sidebar.querySelectorAll('a[data-financials-section]').forEach(link => {
    const active = link.dataset.financialsSection === section;
    link.classList.toggle('active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  document.getElementById('nav-home')?.classList.remove('active');
}

function closeHomeFinancials() {
  const wasOpen = Boolean(financials);
  financials?.unmount();
  financials = undefined;
  main.classList.remove('home-financials-active');
  workspace.hidden = true;
  sidebar.querySelectorAll('a[data-financials-section]').forEach(link => {
    link.classList.remove('active');
    link.removeAttribute('aria-current');
  });
  if (wasOpen) document.getElementById('nav-home')?.classList.add('active');
}

function openHomeFinancials(section) {
  if (!financials) {
    window.showDashboardFromAnySection();
    main.classList.add('home-financials-active');
    workspace.hidden = false;
    financials = mountFinancials(workspace, { section });
  } else {
    financials.select(section);
  }
  markSection(section);
}

window.closeHomeFinancials = closeHomeFinancials;
workspace.addEventListener('financials-section-change', event => markSection(event.detail.section));
sidebar.addEventListener('click', event => {
  const link = event.target.closest('a');
  if (!link) return;
  const section = link.dataset.financialsSection;
  if (section) {
    event.preventDefault();
    openHomeFinancials(section);
  } else {
    closeHomeFinancials();
  }
}, true);
window.addEventListener('pagehide', closeHomeFinancials);
