// Keep the frozen playfield visible behind the keyboard-accessible pause menu.
export function createPauseScreen({ resume, retry, leave, desktop, resolve }) {
  const screen = document.createElement('dialog');
  screen.id = 'pauseScreen';
  screen.setAttribute('aria-labelledby', 'pauseHeading');
  screen.innerHTML = `
    <section class="pause-panel">
      <h2 id="pauseHeading">Paused</h2>
      <strong id="pauseSong"></strong>
      <div id="pauseStats"></div>
      <div class="pause-progress" aria-hidden="true"><b></b></div>
      <nav aria-label="Pause actions">
        <button id="pauseResume" autofocus><i data-i="play"></i>Resume</button>
        <button id="pauseRetry"><i data-i="retry"></i>Retry</button>
        <button id="pauseLeave"><i data-i="songStack"></i>${desktop ? 'Song select' : 'Exit play'}</button>
      </nav>
    </section>`;
  document.body.append(screen);
  const action = (callback) => () => {
    screen.close();
    callback();
  };
  screen.querySelector('#pauseResume').onclick = action(resume);
  screen.querySelector('#pauseRetry').onclick = action(retry);
  screen.querySelector('#pauseLeave').onclick = action(leave);
  screen.addEventListener('cancel', (event) => event.preventDefault());
  screen.addEventListener('keydown', (event) => {
    const command = resolve(event);
    if (command === 'pause') {
      event.preventDefault();
      if (!event.repeat) screen.querySelector('#pauseResume').click();
    }
    if (command === 'pauseDown' || command === 'pauseUp') {
      event.preventDefault();
      const buttons = [...screen.querySelectorAll('button')];
      const index = buttons.indexOf(document.activeElement);
      const step = command === 'pauseDown' ? 1 : -1;
      buttons[(index + step + buttons.length) % buttons.length].focus();
      return;
    }
    if (command === 'retry' && !event.repeat) {
      event.preventDefault();
      screen.querySelector('#pauseRetry').click();
    }
  });
  return {
    get open() {
      return screen.open;
    },
    show(title, summary, progress) {
      if (screen.open) return;
      screen.querySelector('#pauseSong').textContent = title;
      screen.querySelector('#pauseStats').textContent = summary;
      screen.querySelector('.pause-progress b').style.transform = 'scaleX(' + progress + ')';
      screen.showModal();
      screen.querySelector('#pauseResume').focus();
    },
  };
}
