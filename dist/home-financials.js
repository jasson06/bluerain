import { mountFinancials } from './financials/host.js';

const main = document.querySelector('.main-content');
const sidebar = document.querySelector('.sidebar nav');
const sidebarContainer = document.querySelector('.sidebar');
const menuItem = document.querySelector('.job-financials-item');
const menuToggle = document.querySelector('.job-financials-toggle');
const menu = document.getElementById('job-financials-menu');
const createItem = document.querySelector('.create-new-item');
const createToggle = document.querySelector('.create-new-toggle');
const createMenu = document.getElementById('create-new-menu');
const workspace = document.getElementById('home-financials-workspace');
let financials;

const closeFlyouts = [];

function setupFlyout(item, toggle, flyout) {
  if (!item?.getBoundingClientRect || typeof toggle?.addEventListener !== 'function'
      || typeof flyout?.addEventListener !== 'function' || !sidebarContainer?.getBoundingClientRect) {
    return () => {};
  }
  function setOpen(open) {
    if (open) closeFlyouts.forEach(close => close());
    flyout.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    if (open) {
      const rect = item.getBoundingClientRect();
      flyout.style.left = `${sidebarContainer.getBoundingClientRect().right}px`;
      flyout.style.top = `${Math.max(0, Math.min(rect.top, window.innerHeight - flyout.offsetHeight))}px`;
    }
  }
  closeFlyouts.push(() => setOpen(false));
  toggle.addEventListener('click', event => {
    const open = flyout.hidden || event.detail === 0;
    setOpen(open);
    if (open && event.detail === 0) flyout.querySelector('a').focus();
  });
  toggle.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setOpen(true);
      flyout.querySelector('a').focus();
    }
  });
  item.addEventListener('pointerenter', event => {
    if (event.pointerType === 'mouse') setOpen(true);
  });
  item.addEventListener('pointerleave', event => {
    if (event.pointerType === 'mouse' && !flyout.contains(event.relatedTarget) && !flyout.contains(document.activeElement)) {
      setOpen(false);
    }
  });
  flyout.addEventListener('pointerleave', event => {
    if (event.pointerType === 'mouse' && !item.contains(event.relatedTarget) && !flyout.contains(document.activeElement)) {
      setOpen(false);
    }
  });
  document.addEventListener?.('click', event => {
    if (!flyout.contains(event.target) && !item.contains(event.target)) setOpen(false);
  });
  document.addEventListener('focusin', event => {
    if (!flyout.contains(event.target) && !item.contains(event.target)) setOpen(false);
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !flyout.hidden) {
      setOpen(false);
      toggle.focus();
    }
  });
  sidebarContainer.addEventListener('scroll', () => setOpen(false));
  window.addEventListener('resize', () => setOpen(false));
  return setOpen;
}

const setMenuOpen = setupFlyout(menuItem, menuToggle, menu);
const setCreateMenuOpen = setupFlyout(createItem, createToggle, createMenu);

function markSection(section) {
  (menu?.querySelectorAll?.('a[data-financials-section]') || linksForFinancialsTest()).forEach(link => {
    const active = link.dataset.financialsSection === section;
    link.classList.toggle('active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  menuToggle?.classList?.add('has-active-section');
  document.getElementById('nav-home')?.classList.remove('active');
}

function closeHomeFinancials() {
  const wasOpen = Boolean(financials);
  financials?.unmount();
  financials = undefined;
  main.classList.remove('home-financials-active');
  workspace.hidden = true;
  (menu?.querySelectorAll?.('a[data-financials-section]') || linksForFinancialsTest()).forEach(link => {
    link.classList.remove('active');
    link.removeAttribute('aria-current');
  });
  menuToggle?.classList?.remove('has-active-section');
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
const linksForFinancialsTest = () => typeof sidebar?.querySelectorAll === 'function' ? sidebar.querySelectorAll('[data-financials-section]') : [];

menu?.addEventListener?.('click', event => {
  const link = event.target.closest('a');
  if (!link) return;
  const section = link.dataset.financialsSection;
  if (section) {
    event.preventDefault();
    openHomeFinancials(section);
    setMenuOpen(false);
    menuToggle.focus();
  }
});
document.addEventListener?.('click', event => {
  const link = event.target.closest('#mobileMenuModal a[data-financials-section]');
  if (!link) return;
  event.preventDefault();
  openHomeFinancials(link.dataset.financialsSection);
});
createMenu?.addEventListener?.('click', event => {
  if (event.target.closest('a')) {
    window.showDashboardFromAnySection();
    setCreateMenuOpen(false);
  }
}, true);
sidebar.addEventListener('click', event => {
  const financialsLink = event.target.closest('[data-financials-section]');
  if (financialsLink?.dataset?.financialsSection) {
    event.preventDefault();
    openHomeFinancials(financialsLink.dataset.financialsSection);
    return;
  }
  if (event.target.closest('a')) closeHomeFinancials();
}, true);
window.addEventListener?.('pagehide', closeHomeFinancials);
