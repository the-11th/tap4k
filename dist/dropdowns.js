import { ratingText } from './difficulty.js';

// Keep the select as the form value. Its visible control and popover share the game's skin.
const controls = new WeakMap();
let dismiss = null;

function caption(element, select, option) {
  const label = option?.label ?? '';
  const rating = select.id === 'songDifficulty' && /^(.*) · (★ [\d.]+)$/.exec(label);
  const name = document.createElement('span');
  name.className = 'choice-name';
  name.textContent = rating ? rating[1] : label;
  element.replaceChildren(name);
  if (rating) {
    const stars = document.createElement('span');
    stars.className = 'choice-stars';
    stars.append(ratingText(Number(rating[2].slice(2)), rating[2]));
    element.append(stars);
  }
}

export function setDropdownValue(select, value) {
  select.value = value;
  controls.get(select)?.();
}

function attach(select) {
  if (controls.has(select)) return;
  const button = document.createElement('button');
  const label = select.labels[0];
  // Read the field label without including the option text nested inside it.
  const labelText =
    label &&
    Array.from(label.childNodes)
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent)
      .join('')
      .trim();
  const fieldName = select.getAttribute('aria-label') || labelText || 'Choice';
  button.type = 'button';
  button.id = select.id + '-picker';
  button.className = 'choice-trigger';
  button.setAttribute('role', 'combobox');
  button.setAttribute('aria-haspopup', 'listbox');
  button.setAttribute('aria-expanded', 'false');
  if (label) label.htmlFor = button.id;
  select.after(button);
  select.hidden = true;

  let lastOption, menu, active, choices;
  function sync() {
    const option = select.selectedOptions[0];
    if (lastOption !== option || button.dataset.label !== (option?.label ?? '')) {
      lastOption = option;
      button.dataset.label = option?.label ?? '';
      caption(button, select, option);
      button.setAttribute('aria-label', fieldName + (option ? ', ' + option.label : ''));
    }
    const disabled = select.disabled || !select.options.length;
    if (button.disabled !== disabled) button.disabled = disabled;
  }
  controls.set(select, sync);
  select.addEventListener('change', sync);
  new MutationObserver(() => {
    if (menu) close();
    sync();
  }).observe(select, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['disabled', 'selected', 'label'],
  });
  sync();

  function focusOption(index) {
    if (!choices[index]) return;
    menu.querySelector('.is-active')?.classList.remove('is-active');
    active = index;
    const row = choices[index];
    row.classList.add('is-active');
    button.setAttribute('aria-activedescendant', row.id);
    row.scrollIntoView({ block: 'nearest' });
  }
  function close() {
    if (!menu) return;
    menu.remove();
    menu = null;
    choices = null;
    dismiss = null;
    button.setAttribute('aria-expanded', 'false');
    button.removeAttribute('aria-controls');
    button.removeAttribute('aria-activedescendant');
  }
  function choose(row) {
    const index = Number(row.dataset.index);
    close();
    if (select.selectedIndex === index) return;
    select.selectedIndex = index;
    sync();
    select.dispatchEvent(new Event('input', { bubbles: true }));
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function open() {
    dismiss?.();
    menu = document.createElement('div');
    menu.className = 'choice-menu';
    menu.id = select.id + '-options';
    menu.setAttribute('popover', 'manual');
    menu.setAttribute('role', 'listbox');
    menu.setAttribute('aria-label', fieldName);
    for (const option of select.options) {
      const row = document.createElement('div');
      row.id = menu.id + '-' + option.index;
      row.setAttribute('role', 'option');
      row.dataset.index = option.index;
      row.setAttribute('aria-selected', String(option.selected));
      if (option.disabled) row.setAttribute('aria-disabled', 'true');
      caption(row, select, option);
      menu.append(row);
    }
    (button.closest('dialog') || document.body).append(menu);
    menu.showPopover();
    const rect = button.getBoundingClientRect();
    const below = innerHeight - rect.bottom - 10,
      above = rect.top - 10;
    menu.style.minWidth = Math.min(rect.width, innerWidth - 16) + 'px';
    const up = menu.offsetHeight > below && above > below;
    menu.style.maxHeight = Math.min(310, Math.max(40, up ? above : below)) + 'px';
    menu.style.left = Math.max(8, Math.min(rect.left, innerWidth - menu.offsetWidth - 8)) + 'px';
    menu.style.top = (up ? rect.top - menu.offsetHeight - 4 : rect.bottom + 4) + 'px';
    button.setAttribute('aria-expanded', 'true');
    button.setAttribute('aria-controls', menu.id);
    button.focus({ preventScroll: true });
    choices = Array.from(menu.children).filter((row) => !row.hasAttribute('aria-disabled'));
    focusOption(
      Math.max(
        0,
        choices.findIndex((row) => row.getAttribute('aria-selected') === 'true')
      )
    );
    menu.onpointerdown = (event) => event.preventDefault();
    menu.onclick = (event) => {
      const row = event.target.closest('[role="option"]');
      if (row && !row.hasAttribute('aria-disabled')) choose(row);
    };
    dismiss = close;
  }

  button.onclick = () => (menu ? close() : open());
  button.onblur = close;
  let prefix = '',
    lastTyped = 0;
  button.onkeydown = (event) => {
    if (!menu && (event.key === 'Escape' || event.metaKey || event.ctrlKey || event.altKey)) return;
    event.stopPropagation();
    if (event.metaKey || event.ctrlKey) return;
    const key = event.key;
    if (key === 'Tab') {
      close();
      return;
    }
    if (key === 'Escape' && menu) {
      event.preventDefault();
      close();
      return;
    }
    if (['Enter', ' '].includes(key)) {
      event.preventDefault();
      if (!event.repeat) {
        if (!menu) open();
        else if (choices[active]) choose(choices[active]);
      }
    } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key)) {
      event.preventDefault();
      if (!menu) {
        open();
        return;
      }
      const index =
        key === 'Home' ? 0 : key === 'End' ? choices.length - 1 : active + (key === 'ArrowDown' ? 1 : -1);
      focusOption(Math.max(0, Math.min(choices.length - 1, index)));
    } else if (key.length === 1 && !event.altKey) {
      event.preventDefault();
      if (!menu) open();
      prefix = (performance.now() - lastTyped < 650 ? prefix : '') + key.toLowerCase();
      lastTyped = performance.now();
      focusOption(choices.findIndex((row) => row.textContent.toLowerCase().startsWith(prefix)));
    }
  };
}

function watchDismissal() {
  document.addEventListener(
    'pointerdown',
    (event) => {
      if (!event.target.closest('.choice-trigger,.choice-menu')) dismiss?.();
    },
    true
  );
  document.addEventListener(
    'scroll',
    (event) => {
      if (!event.target.closest?.('.choice-menu')) dismiss?.();
    },
    true
  );
  window.addEventListener('resize', () => dismiss?.());
  window.addEventListener('blur', () => dismiss?.());
  document.addEventListener('close', () => dismiss?.(), true);
}

let listening = false;
export function installDropdowns(root) {
  if (!listening) {
    watchDismissal();
    listening = true;
  }
  dismiss?.();
  root.querySelectorAll('select').forEach(attach);
}
