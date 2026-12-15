export function paintRange(input) {
  const min = input.min === '' ? 0 : Number(input.min);
  const max = input.max === '' ? 100 : Number(input.max);
  const fill = max > min ? ((input.valueAsNumber - min) / (max - min)) * 100 : 0;
  const value = fill + '%';
  if (input.style.getPropertyValue('--range-fill') !== value) input.style.setProperty('--range-fill', value);
}

function addStepper(input) {
  let field = input.parentElement;
  if (field.classList.contains('numeric-field')) return;
  const name = input.getAttribute('aria-label') || input.labels[0]?.textContent.trim() || 'value';
  if (!field.classList.contains('numberbox')) {
    field = document.createElement('span');
    input.before(field);
    field.append(input);
  }
  field.classList.add('numeric-field');
  const steps = document.createElement('span');
  steps.className = 'number-steps';
  for (const direction of ['Increase', 'Decrease']) {
    const button = document.createElement('button');
    button.type = 'button';
    button.tabIndex = -1; // The input itself supports the arrow keys.
    button.setAttribute('aria-label', direction + ' ' + name);
    button.onmousedown = (event) => event.preventDefault();
    button.onclick = () => {
      if (input.matches(':disabled') || input.readOnly) return;
      input.focus({ preventScroll: true });
      const previous = input.value;
      if (direction === 'Increase') input.stepUp();
      else input.stepDown();
      if (input.value === previous) return;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    };
    steps.append(button);
  }
  field.append(steps);
}

export function installFormControls(root) {
  root.querySelectorAll('input[type="number"]').forEach(addStepper);
  // The transport seek bar draws its own progress over the difficulty graph.
  for (const range of root.querySelectorAll('input[type="range"]:not(#songSeek)')) {
    paintRange(range);
    range.addEventListener('input', repaint);
  }
}
function repaint(event) {
  paintRange(event.currentTarget);
}
