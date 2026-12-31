(() => {

  const dialog = document.querySelector('.lightbox');
  const dialogImg = dialog.querySelector('img');
  const dialogCaption = dialog.querySelector('.lightbox-caption');
  document.addEventListener('click', (event) => {
    const zoom = event.target.closest('.figure-zoom');
    if (!zoom || typeof dialog.showModal !== 'function') return;
    const img = zoom.querySelector('img');
    dialogImg.src = img.src;
    dialogImg.alt = img.alt;
    dialogCaption.textContent = zoom.closest('figure').querySelector('figcaption')?.textContent || '';
    dialog.showModal();
  });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog || event.target.closest('.lightbox-close')) dialog.close();
  });

  document.addEventListener('click', (event) => {
    const button = event.target.closest('.video-chapters button[data-seek]');
    if (!button) return;
    const figure = button.closest('.guide-video');
    const video = figure.querySelector('video');
    const seek = () => {
      video.currentTime = Number(button.dataset.seek) || 0;
      video.play().catch(() => {});
    };
    for (const other of figure.querySelectorAll('.video-chapters button')) other.toggleAttribute('aria-current', other === button);
    if (video.readyState >= 1) seek();
    else {
      video.addEventListener('loadedmetadata', seek, { once: true });
      video.load();
    }
  });
  if (document.querySelector('.guide-video') && 'serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker.register('/huong-dan-sw.js', { scope: '/huong-dan' }).catch(() => {});
    document.addEventListener('error', (event) => {
      const video = event.target;
      if (!(video instanceof HTMLVideoElement) || video.dataset.direct || !navigator.serviceWorker.controller) return;
      video.dataset.direct = '1';
      video.src = video.getAttribute('src').replace(/\.mp4(?=#|$)/, '.mp4?direct=1');
      video.load();
    }, true);
  }
  document.addEventListener('play', (event) => {
    if (!(event.target instanceof HTMLVideoElement)) return;
    for (const other of document.querySelectorAll('.guide-video video')) if (other !== event.target) other.pause();
  }, true);

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || window.parent === window || dialog.open) return;
    window.parent.postMessage({ type: 'lvt-guide:escape' }, location.origin);
  });
})();
