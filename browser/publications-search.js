// The search box on the Publications page. Progressive enhancement: without JavaScript the full list still shows.
const search = document.querySelector('.search');
const input = document.querySelector('#pub-search');
const status = document.querySelector('#pub-status');
const items = [...document.querySelectorAll('[data-search]')];
const groups = [...document.querySelectorAll('.year-group')];

let announcing;
search.hidden = false;
input.addEventListener('input', () => {
  const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
  let shown = 0;
  for (const item of items) {
    item.hidden = !words.every((word) => item.dataset.search.includes(word));
    if (!item.hidden) shown++;
  }
  for (const group of groups) {
    group.hidden = !group.querySelector('[data-search]:not([hidden])');
  }
  // said when typing pauses, not at every key: a screen reader would read out each count in turn
  clearTimeout(announcing);
  announcing = setTimeout(() => {
    status.textContent = words.length ? `${shown} matching publication${shown === 1 ? '' : 's'}` : '';
  }, 300);
});
