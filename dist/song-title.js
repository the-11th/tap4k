// Measure both the viewport and the text so resizing the window or loading a font
// can start or stop the marquee without a per-frame layout read.
const sizes = new ResizeObserver((entries) => {
  const titles = new Set(entries.map(({ target }) => target.closest('.song-title')));
  for (const title of titles) if (title) measure(title);
});

function measure(title) {
  const width = title.firstElementChild.offsetWidth;
  const overflow = title.clientWidth > 0 && width > title.clientWidth;
  title.classList.toggle('scrolling-title', overflow);
  if (overflow) title.style.setProperty('--cycle-time', 1.2 + (width + 36) / 44 + 's');
}

export function setSongTitle(title, text) {
  if (title.tagName === 'H1') {
    if (title.textContent !== text) title.textContent = text;
    title.classList.add('song-heading');
    title.title = text;
    return;
  }
  let run = title.firstElementChild;
  if (run && run.textContent === text) return;
  if (!run) {
    title.classList.add('song-title');
    run = document.createElement('span');
    run.className = 'title-run';
    run.setAttribute('aria-hidden', 'true');
    title.replaceChildren(run);
    sizes.observe(title);
    sizes.observe(run);
  }
  title.classList.remove('scrolling-title');
  run.textContent = text;
  run.dataset.repeat = text;
  title.title = text;
  title.setAttribute('aria-label', text);
  // Equal-width replacements might not trigger ResizeObserver.
  measure(title);
}
export function releaseSongTitle(title) {
  sizes.unobserve(title);
  sizes.unobserve(title.firstElementChild);
}
