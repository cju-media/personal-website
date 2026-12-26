// Muted background clips: load each one only when it is about to be seen,
// play it only while it is on screen, and hold still for visitors who ask
// their device for reduced motion.
//
// Markup (see src/_includes/partials/photos.njk):
//   <video data-src="…" data-src-small="…" poster="…" muted loop playsinline preload="none"></video>
// The homepage swaps its own clips in and out and calls siteVideo.setSource().
(function () {
  if (window.siteVideo) return;

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const smallScreen = window.matchMedia('(max-width: 800px)');
  // Safari only streams a video from servers that answer byte-range requests.
  // Cloudflare's static files don't (they reply 200 with the whole file), so
  // there the clip is fetched first and played from memory.
  const needsWholeFile = 'GestureEvent' in window;

  function pick(src, small) {
    return small && smallScreen.matches ? small : src;
  }

  function loadIntoMemory(video, url) {
    return fetch(url)
      .then((res) => { if (!res.ok) throw new Error(res.status); return res.blob(); })
      .then((blob) => {
        video.dataset.objectUrl = URL.createObjectURL(blob);
        video.src = video.dataset.objectUrl;
      });
  }

  function setSource(video, src, small) {
    const url = pick(src, small);
    const sameOrigin = new URL(url, location.href).origin === location.origin;
    video.preload = 'auto'; // with "none" it would wait for a play() call
    if (sameOrigin && needsWholeFile) {
      loadIntoMemory(video, url).catch(() => { video.src = url; });
    } else {
      video.src = url;
    }
  }

  // Call when a clip is thrown away, so its memory is released too.
  function release(video) {
    video.pause();
    if (video.dataset.objectUrl) URL.revokeObjectURL(video.dataset.objectUrl);
    video.removeAttribute('src');
    video.load();
  }

  window.siteVideo = { setSource, release, reducedMotion };

  function init() {
    const videos = document.querySelectorAll('video[data-src]');
    if (!videos.length) return;

    if (reducedMotion.matches) {
      // The poster stays up and nothing downloads; the visitor can still
      // choose to play a clip. In Safari that first try fails (see above),
      // which is the cue to fetch the file and play it.
      videos.forEach((video) => {
        const url = pick(video.dataset.src, video.dataset.srcSmall);
        video.controls = true;
        video.addEventListener('error', () => {
          loadIntoMemory(video, url).then(() => video.play()).catch(() => {});
        }, { once: true });
        video.src = url;
      });
      return;
    }

    const observer = new IntersectionObserver((entries) => {
      entries.forEach(({ target: video, isIntersecting }) => {
        if (!isIntersecting) {
          video.dataset.near = '';
          video.pause();
          return;
        }
        video.dataset.near = 'true';
        if (!video.dataset.loaded) {
          video.dataset.loaded = 'true';
          video.addEventListener('loadeddata', () => { if (video.dataset.near) video.play().catch(() => {}); });
          setSource(video, video.dataset.src, video.dataset.srcSmall);
        } else {
          video.play().catch(() => {});
        }
      });
    }, { rootMargin: '200px 0px' });
    videos.forEach((video) => observer.observe(video));

    // iOS Low Power Mode refuses to autoplay until the visitor touches the page.
    const retry = () => videos.forEach((video) => {
      if (video.dataset.near && video.paused) video.play().catch(() => {});
    });
    ['touchstart', 'pointerdown', 'keydown'].forEach((evt) => {
      window.addEventListener(evt, retry, { once: true, passive: true });
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
