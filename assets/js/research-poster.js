/* Camera and panel geometry adapted from the original interactive poster. */
(() => {
  'use strict';

  const W = 3840, H = 2400;
  const canvas = document.getElementById('canvas');
  const backButton = document.getElementById('poster-back');
  const $$ = selector => Array.from(document.querySelectorAll(selector));
  const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const panels = $$('.panel');
  const frame = window.frameElement;
  let zoomed = null;
  let animTimer = null;
  let globalPause = REDUCE;
  let isVisible = !frame;

  // ---------- cut-out outlines: the four panels around the hub ----------
  // Each panel with data-notch gets a concave arc (radius = hub radius + NOTCH_GAP, centered on
  // the hub) at the corner that faces the hub. The path is built for a bottom-right cut-out and
  // mirrored for the other corners; small curves soften the two points where arc meets edge.
  const NS = 'http://www.w3.org/2000/svg', NOTCH_GAP = 36, CORNER = 24, FILLET = 14;
  function notchPath(p, inset) {
    const hub = document.getElementById('hub');
    const W = p.offsetWidth, H = p.offsetHeight;
    const hx = hub.offsetLeft + hub.offsetWidth / 2 - p.offsetLeft;
    const hy = hub.offsetTop + hub.offsetHeight / 2 - p.offsetTop;
    const fx = hx < W / 2, fy = hy < H / 2;            // mirror so the hub lies past the bottom-right
    const cx = fx ? W - hx : hx, cy = fy ? H - hy : hy;
    const X = x => (fx ? W - x : x).toFixed(1), Y = y => (fy ? H - y : y).toFixed(1);
    const P = (x, y) => `${X(x)},${Y(y)}`;
    const a = inset, r = CORNER - inset, f = FILLET, R = hub.offsetWidth / 2 + NOTCH_GAP + inset;
    const cw = fx === fy ? 1 : 0;                      // sweep flag of the convex corners
    const y1 = cy - Math.sqrt(R * R - (cx - (W - a)) ** 2);   // arc meets the right edge
    const x1 = cx - Math.sqrt(R * R - (cy - (H - a)) ** 2);   // arc meets the bottom edge
    const t1 = Math.atan2(y1 - cy, W - a - cx), t2 = Math.atan2(H - a - cy, x1 - cx);
    const d = Math.sign(t2 - t1) * f / R;
    const B = [cx + R * Math.cos(t1 + d), cy + R * Math.sin(t1 + d)];
    const C = [cx + R * Math.cos(t2 - d), cy + R * Math.sin(t2 - d)];
    return [`M${P(r, a)}`, `L${P(W - r, a)}`, `A${r},${r} 0 0 ${cw} ${P(W - a, r)}`,
      `L${P(W - a, y1 - f)}`, `Q${P(W - a, y1)} ${P(...B)}`,
      `A${R.toFixed(1)},${R.toFixed(1)} 0 0 ${1 - cw} ${P(...C)}`,
      `Q${P(x1, H - a)} ${P(x1 - f, H - a)}`,
      `L${P(r, H - a)}`, `A${r},${r} 0 0 ${cw} ${P(a, H - r)}`,
      `L${P(a, r)}`, `A${r},${r} 0 0 ${cw} ${P(r, a)}`, 'Z'].join(' ');
  }
  function drawOutlines() {
    if (canvas.offsetWidth !== W || canvas.offsetHeight !== H || !innerWidth || !innerHeight) return;
    $$('.panel[data-notch]').forEach(panel => {
      if (!panel.offsetWidth || panel.querySelector('.outline')) return;

      const svg = document.createElementNS(NS, 'svg');
      const path = document.createElementNS(NS, 'path');
      svg.setAttribute('class', 'outline');
      svg.setAttribute('aria-hidden', 'true');
      svg.setAttribute('viewBox', `0 0 ${panel.offsetWidth} ${panel.offsetHeight}`);
      path.setAttribute('d', notchPath(panel, 1));
      svg.appendChild(path);
      panel.prepend(svg);
      panel.style.clipPath = `path('${notchPath(panel, 0)}')`;
    });
  }

  // ---------- camera ----------
  function overviewCam() {
    const vw = innerWidth, vh = innerHeight, s = Math.min(vw / W, vh / H);
    return { s, tx: (vw - W * s) / 2, ty: (vh - H * s) / 2 };
  }
  function panelCam(p, pad = 0.05) {
    // offsetLeft/Top/Width/Height are canvas px, unaffected by the current transform
    const vw = innerWidth, vh = innerHeight;
    const r = { x: p.offsetLeft, y: p.offsetTop, w: p.offsetWidth, h: p.offsetHeight };
    const s = Math.min(vw * (1 - pad) / r.w, vh * (1 - pad) / r.h);
    return { s, tx: vw / 2 - (r.x + r.w / 2) * s, ty: vh / 2 - (r.y + r.h / 2) * s };
  }
  function currentCam() { return zoomed ? panelCam(document.getElementById(zoomed)) : overviewCam(); }
  function applyCam(c, animate) {
    const t = `translate(${c.tx}px, ${c.ty}px) scale(${c.s})`;
    clearTimeout(animTimer);
    if (animate && !REDUCE) {
      canvas.classList.add('animating');
      requestAnimationFrame(() => { canvas.style.transform = t; });
      // fallback if transitionend never fires (e.g. a move interrupted by another click)
      animTimer = setTimeout(() => canvas.classList.remove('animating'), 1100);
    } else {
      canvas.classList.remove('animating');
      canvas.style.transform = t;
    }
  }
  // Drop will-change after a move so the browser re-rasterizes text sharply at the new scale.
  canvas.addEventListener('transitionend', e => {
    if (e.target === canvas) canvas.classList.remove('animating');
  });

  const videos = $$('video');

  function syncVideos() {
    videos.forEach(video => {
      const shouldPlay = isVisible && !globalPause && (!zoomed || video.closest('.panel')?.id === zoomed);
      if (shouldPlay && video.paused) video.play().catch(() => {});
      if (!shouldPlay && !video.paused) video.pause();
    });
  }

  function zoomTo(id) {
    const previous = zoomed;
    zoomed = id;
    document.body.classList.toggle('zoomed', Boolean(id));
    frame?.classList.toggle('is-expanded', Boolean(id));
    backButton.hidden = !id;

    panels.forEach(panel => {
      const dimmed = Boolean(id) && panel.id !== id;
      panel.classList.toggle('dim', dimmed);
      panel.inert = dimmed;
    });
    $$('.dimmable').forEach(element => element.classList.toggle('dim', Boolean(id)));

    requestAnimationFrame(() => applyCam(currentCam(), true));
    syncVideos();
    if (id) backButton.focus({ preventScroll: true });
    else if (previous) document.getElementById(previous)?.focus({ preventScroll: true });
  }

  backButton.addEventListener('click', () => zoomTo(null));

  canvas.addEventListener('click', event => {
    if (event.button !== 0 || event.target.closest('a')) return;
    const panel = event.target.closest('.panel');
    if (zoomed || panel) zoomTo(zoomed ? null : panel.id);
  });

  document.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const panel = event.target.closest?.('.panel');
    if (event.key === 'Escape' && zoomed) {
      zoomTo(null);
    } else if ((event.key === 'Enter' || event.key === ' ') && event.target === panel) {
      zoomTo(zoomed ? null : panel.id);
    } else if (event.key.toLowerCase() === 'p') {
      globalPause = !globalPause;
      syncVideos();
    } else {
      return;
    }
    event.preventDefault();
  });

  function fitPoster() {
    drawOutlines();
    applyCam(currentCam(), false);
  }

  addEventListener('resize', fitPoster);
  if (REDUCE) $$('svg').forEach(svg => svg.pauseAnimations?.());

  if (frame && 'IntersectionObserver' in window.parent) {
    new window.parent.IntersectionObserver(([entry]) => {
      isVisible = entry.isIntersecting;
      if (isVisible) drawOutlines();
      if (!isVisible && zoomed) zoomTo(null);
      else syncVideos();
    }).observe(frame);
  } else {
    isVisible = true;
  }

  fitPoster();
  syncVideos();
})();
