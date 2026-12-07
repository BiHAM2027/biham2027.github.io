const root = document.querySelector('[data-live-demo]');
if (root) {
  const button = root.querySelector('[data-demo-launch]');
  const loading = root.querySelector('[data-demo-loading]');
  const cover = root.querySelector('[data-demo-cover]');
  root.querySelectorAll('[data-drive], [data-demo-cloud], [data-demo-speed]').forEach(control => { control.disabled = true; });
  button.addEventListener('click', async () => {
    button.disabled = true;
    button.lastChild.textContent = 'Starting simulation…';
    root.dataset.demoState = 'loading';
    root.setAttribute('aria-busy', 'true');
    document.querySelectorAll('video').forEach(video => video.pause());
    try {
      if (!window.WebAssembly || !window.Worker) throw new Error('This browser needs WebAssembly and Web Workers to run the demo.');
      const { startDemo } = await import('./app.js');
      root.demo = await startDemo(root, text => { loading.textContent = text; });
      root.querySelectorAll('[data-demo-view-tools]').forEach(element => { element.hidden = false; });
      root.querySelectorAll('[data-drive], [data-demo-cloud], [data-demo-speed]').forEach(control => { control.disabled = false; });
      cover.hidden = true;
      root.querySelector('canvas').focus({ preventScroll: true });
    } catch (error) {
      loading.textContent = error.message + ' You can retry or view the recorded videos above.';
      root.dataset.demoState = 'error';
      button.lastChild.textContent = 'Retry demo';
      button.disabled = false;
    } finally { root.removeAttribute('aria-busy'); }
  });
}
