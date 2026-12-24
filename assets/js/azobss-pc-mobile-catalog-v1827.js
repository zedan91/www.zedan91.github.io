'use strict';

const filterTrigger = document.querySelector('[data-pc-mobile-filters]');
if (filterTrigger) {
 document.documentElement.classList.add('az-mobile-filters-ready');
 const mobile = matchMedia('(max-width: 650px)');
 const locationForFilters = document.createComment('catalogue filters');
 const filterDialog = document.createElement('dialog');
 filterDialog.className = 'az-mobile-filter-dialog';
 filterDialog.setAttribute('aria-labelledby', 'azMobileFilterTitle');
 filterDialog.innerHTML = '<header><h2 id="azMobileFilterTitle">Filters</h2><button type="button" autofocus aria-label="Close filters">×</button></header><div class="az-mobile-filter-body"></div>';
 const body = filterDialog.querySelector('.az-mobile-filter-body');
 const close = filterDialog.querySelector('button');
 let filters;

 filterTrigger.addEventListener('click', () => {
  const target = document.getElementById(filterTrigger.dataset.pcMobileFilters);
  if (!mobile.matches || !target || filterDialog.open) return;
  filters = target;
  target.before(locationForFilters);
  document.body.append(filterDialog);
  body.append(target);
  filterTrigger.setAttribute('aria-expanded', 'true');
  filterDialog.showModal();
 });
 close.addEventListener('click', () => filterDialog.close());
 filterDialog.addEventListener('click', event => {
  if (event.target === filterDialog) filterDialog.close();
 });
 filterDialog.addEventListener('close', () => {
  locationForFilters.replaceWith(filters);
  filterDialog.remove();
  filterTrigger.setAttribute('aria-expanded', 'false');
  if (mobile.matches && !filterTrigger.hidden) filterTrigger.focus({preventScroll:true});
 });
 mobile.addEventListener('change', event => {
  if (!event.matches && filterDialog.open) filterDialog.close();
 });
}
