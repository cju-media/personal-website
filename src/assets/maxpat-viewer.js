/* Interactive viewer around MaxpatSvg (maxpat-svg.js, load it first).
 *
 *   const viewer = MaxpatViewer.create(stageElement, { onChange(state) {} });
 *   viewer.open(patcher, name, { images, patchers, theme });
 *   viewer.setView('presentation' | 'patching'); viewer.back(); viewer.goTo(level);
 *   viewer.zoom(factor); viewer.fit();
 *
 * Drag or the wheel pans; pinch or ctrl/cmd + wheel zooms; clicking a gold-outlined box
 * opens its subpatcher, abstraction or bpatcher.
 *
 *   const repo = await MaxpatViewer.repo('owner', 'name', 'branch');
 *   repo.patches            // every .maxpat / .maxhelp / .rnbopat path
 *   repo.mainPatch()        // best guess at the one to show first
 *   await repo.load(path)   // { patcher, images, patchers } ready for open()
 */
(function (root) {
  'use strict';

  const PATCH_RE = /\.(maxpat|maxhelp|rnbopat)$/i;
  const IMAGE_RE = /\.(png|jpe?g|gif|svg)$/i;
  const MAX_PREFETCH = 40; // abstraction files fetched for one patch

  function rawUrl(owner, repo, ref, path) {
    return 'https://raw.githubusercontent.com/' +
      [owner, repo, ref].concat(path.split('/')).map(encodeURIComponent).join('/');
  }

  // ----- files in a repo -----

  // GitHub's tree API lists the repo in one request but allows 60 an hour
  // per visitor; jsDelivr's listing has no such limit, so it is the fallback.
  async function listFiles(owner, repo, ref) {
    let limited = false;
    try {
      const res = await fetch('https://api.github.com/repos/' + encodeURIComponent(owner) + '/' +
        encodeURIComponent(repo) + '/git/trees/' + encodeURIComponent(ref) + '?recursive=1');
      if (res.ok) {
        const data = await res.json();
        return data.tree.filter((f) => f.type === 'blob').map((f) => ({ path: f.path, size: f.size || 0 }));
      }
      limited = res.status === 403 || res.status === 429;
    } catch (e) { /* try jsDelivr */ }
    const res = await fetch('https://data.jsdelivr.com/v1/packages/gh/' + encodeURIComponent(owner) + '/' +
      encodeURIComponent(repo) + '@' + encodeURIComponent(ref) + '?structure=flat').catch(() => null);
    if (!res || !res.ok) {
      throw new Error(limited ? 'GitHub\'s hourly limit was reached, try again later' : 'could not list the files in ' + repo);
    }
    const data = await res.json();
    return data.files.map((f) => ({ path: f.name.replace(/^\//, ''), size: f.size || 0 }));
  }

  function squash(s) { return String(s).toLowerCase().replace(/\.[^.]+$/, '').replace(/[^a-z0-9]/g, ''); }

  async function repo(owner, name, ref) {
    const files = (await listFiles(owner, name, ref))
      .filter((f) => !/(^|\/)(node_modules|\.git)\//.test(f.path));
    const byName = new Map(); // filename -> path, first one wins
    files.forEach((f) => {
      const base = f.path.split('/').pop();
      if (!byName.has(base)) byName.set(base, f.path);
    });
    const patches = files.filter((f) => PATCH_RE.test(f.path));
    const raw = (path) => rawUrl(owner, name, ref, path);

    const images = new Map();
    files.forEach((f) => {
      const base = f.path.split('/').pop();
      if (!IMAGE_RE.test(base) || images.has(base)) return;
      // raw.githubusercontent.com serves SVG as text/plain, which browsers
      // won't draw as an image; jsDelivr sends the right type.
      images.set(base, /\.svg$/i.test(base)
        ? 'https://cdn.jsdelivr.net/gh/' + encodeURIComponent(owner) + '/' + encodeURIComponent(name) + '@' +
          encodeURIComponent(ref) + '/' + f.path.split('/').map(encodeURIComponent).join('/')
        : raw(f.path));
    });

    // A Max project marks its main patcher "toplevel".
    async function projectMain() {
      const proj = files.find((f) => /\.maxproj$/i.test(f.path));
      if (!proj) return null;
      try {
        const data = await (await fetch(raw(proj.path))).json();
        const list = (data.contents && data.contents.patchers) || {};
        const top = Object.keys(list).find((k) => list[k] && list[k].toplevel);
        return top && byName.get(top) || null;
      } catch (e) { return null; }
    }

    // Without a project, prefer a top-level .maxpat named like the repo,
    // then anything with main/master in its name, then the biggest file. A
    // .rnbopat runs inside a Max patch, so it's first only with no patch.
    function guess() {
      const want = squash(name);
      const hosts = patches.filter((f) => !/\.rnbopat$/i.test(f.path));
      let best = null, bestScore = -Infinity;
      (hosts.length ? hosts : patches).forEach((f) => {
        const base = f.path.split('/').pop();
        const depth = f.path.split('/').length - 1;
        let score = Math.log(1 + f.size) - depth * 2;
        if (/\.maxpat$/i.test(base)) score += 4;
        if (squash(base) === want) score += 8;
        else if (squash(base).includes(want) || want.includes(squash(base))) score += 4;
        if (/main|master/i.test(base)) score += 3;
        if (/^_/.test(base)) score += 2;
        if (/untitled|test/i.test(base)) score -= 4;
        if (score > bestScore) { best = f.path; bestScore = score; }
      });
      return best;
    }

    const cache = new Map(); // path -> Promise of parsed JSON or null
    function fetchPatch(path) {
      if (!cache.has(path)) {
        cache.set(path, fetch(raw(path))
          .then((r) => (r.ok ? r.text() : null))
          .then((text) => {
            if (!text) return null;
            // .amxd and some exports put a binary header before the JSON.
            const start = text.indexOf('{');
            const data = JSON.parse(start > 0 ? text.slice(start) : text);
            return data && data.patcher ? data.patcher : null;
          })
          .catch(() => null));
      }
      return cache.get(path);
    }

    // Fetch the abstraction and bpatcher files a patch uses, and the ones
    // those use, so the drawing can show and open them.
    async function load(path) {
      const top = await fetchPatch(path);
      if (!top) throw new Error('that file is not a Max patch');
      const patchers = new Map();
      const seen = new Set();
      let budget = MAX_PREFETCH;
      async function walk(p) {
        const wanted = [];
        (function collect(q) {
          (q.boxes || []).forEach((e) => {
            const b = e && e.box;
            if (!b) return;
            if (b.patcher && Array.isArray(b.patcher.boxes)) collect(b.patcher);
            const n = MaxpatSvg.patchFilesOf(b).find((f) => byName.has(f));
            if (n && !seen.has(n)) { seen.add(n); wanted.push(n); }
          });
        })(p);
        const take = wanted.slice(0, Math.max(0, budget));
        budget -= take.length;
        const loaded = await Promise.all(take.map((n) => fetchPatch(byName.get(n))));
        const next = [];
        take.forEach((n, i) => {
          if (loaded[i]) { patchers.set(n, loaded[i]); next.push(loaded[i]); }
        });
        for (const q of next) await walk(q);
      }
      await walk(top);
      return { patcher: top, images, patchers, file: (n) => byName.has(n) };
    }

    return {
      files, patches: patches.map((f) => f.path), images,
      githubUrl: (path) => 'https://github.com/' + owner + '/' + name + '/blob/' + ref + '/' +
        path.split('/').map(encodeURIComponent).join('/'),
      // The folder a file is in: the repo's own page for one at the top.
      folderUrl: (path) => {
        const dir = path.split('/').slice(0, -1);
        return 'https://github.com/' + owner + '/' + name +
          (dir.length ? '/tree/' + [...ref.split('/'), ...dir].map(encodeURIComponent).join('/') : '');
      },
      mainPatch: async () => (await projectMain()) || guess(),
      load,
      // A Max project (.maxproj) keeps its patches, code and media together.
      isProject: files.some((f) => /\.maxproj$/i.test(f.path)),
      // The whole repo as a zip, from GitHub.
      zipUrl: 'https://github.com/' + encodeURIComponent(owner) + '/' + encodeURIComponent(name) +
        '/archive/' + ref.split('/').map(encodeURIComponent).join('/') + '.zip',
      // Other files in the repo a loaded patch needs: the abstractions it
      // opens, and any file it names (samples, images, scripts, text files).
      dependenciesOf: (path, loaded) => {
        const used = new Set();
        loaded.patchers.forEach((p, n) => used.add(byName.get(n)));
        const text = [loaded.patcher, ...loaded.patchers.values()].map((p) => JSON.stringify(p)).join('\n');
        files.slice(0, 3000).forEach((f) => {
          const base = f.path.split('/').pop();
          if (f.path === path || base.length < 5 || !/\.\w+$/.test(base)) return;
          if (/^(readme|license|licence|changelog)\b|^\./i.test(base)) return;
          if (text.includes(base)) used.add(f.path);
        });
        used.delete(undefined);
        return [...used];
      },
      // A file named by a patch (a script, a coll), found anywhere in the repo.
      pathOf: (base) => byName.get(base) || null,
      fetchText: async (path) => {
        const r = await fetch(raw(path));
        if (!r.ok) throw new Error('GitHub answered ' + r.status);
        return r.text();
      },
      // The file exactly as it is in the repo, for downloading.
      fetchFile: async (path) => {
        const r = await fetch(raw(path));
        if (!r.ok) throw new Error('GitHub answered ' + r.status);
        return r.blob();
      }
    };
  }

  // ----- viewer -----

  function create(stage, options) {
    const onChange = (options && options.onChange) || function () {};
    // Called with { name } or { code, title } when a box that opens a text
    // file or holds code is clicked.
    const onOpenFile = (options && options.onOpenFile) || function () {};
    // Called each time the view pans or zooms.
    const onMove = (options && options.onMove) || function () {};
    let trail = []; // [{ name, patcher, view }], outermost first
    let ctx = { images: new Map(), patchers: new Map(), theme: 'dark' };
    let full = null; // the whole drawing
    let box = null;  // the part on screen: { x, y, w, h }

    const svg = () => stage.querySelector('svg');
    const PAD = 40; // patch units of canvas allowed past the drawing's edge
    function apply() {
      clamp();
      svg().setAttribute('viewBox', [box.x, box.y, box.w, box.h].join(' '));
    }

    // Keeps the drawing on screen: panning stops PAD past its edges, and an
    // axis the drawing doesn't fill stays centered. The SVG shows a
    // stage-shaped area around the middle of box, so that area is what's
    // clamped.
    function clamp() {
      if (!box || !full || !stage.clientWidth || !stage.clientHeight) return;
      const k = scale();
      const fit = (start, size, seen, lo, len) => {
        const mid = start + size / 2;
        if (seen >= len + PAD * 2) return lo + len / 2 - size / 2;
        const min = lo - PAD + seen / 2, max = lo + len + PAD - seen / 2;
        return Math.min(max, Math.max(min, mid)) - size / 2;
      };
      box.x = fit(box.x, box.w, stage.clientWidth / k, full.x, full.w);
      box.y = fit(box.y, box.h, stage.clientHeight / k, full.y, full.h);
    }
    // Screen pixels per patch unit, as preserveAspectRatio="meet" sizes it.
    const scale = () => Math.min(stage.clientWidth / box.w, stage.clientHeight / box.h);

    function toPatch(clientX, clientY) {
      const r = stage.getBoundingClientRect(), k = scale();
      return {
        x: box.x + box.w / 2 + (clientX - r.left - r.width / 2) / k,
        y: box.y + box.h / 2 + (clientY - r.top - r.height / 2) / k
      };
    }

    function zoom(factor, at) {
      if (!box) return;
      if (morphing) morphing();
      onMove();
      const w = Math.min(full.w * 4, Math.max(60, box.w * factor));
      const f = w / box.w;
      const c = at || { x: box.x + box.w / 2, y: box.y + box.h / 2 };
      box = { x: c.x - (c.x - box.x) * f, y: c.y - (c.y - box.y) * f, w: w, h: box.h * f };
      apply();
    }

    // Big patches open at a readable size, top-left first, the way Max
    // opens a window onto them, rather than shrunk to fit.
    function home() {
      box = { ...full };
      const fitScale = scale();
      if (fitScale < 0.6) {
        const k = 0.75;
        box = { x: full.x, y: full.y, w: stage.clientWidth / k, h: stage.clientHeight / k };
      }
      apply();
    }

    function state() {
      const here = trail[trail.length - 1];
      return {
        names: trail.map((t) => t.name),
        view: here ? here.view : null,
        canPresent: here ? MaxpatSvg.hasPresentation(here.patcher) : false,
        canGoBack: trail.length > 1,
        count: here ? here.count : 0,
        hasSubs: !!(svg() && svg().querySelector('[data-sub], [data-file]'))
      };
    }

    function show() {
      if (morphing) morphing();
      const here = trail[trail.length - 1];
      const out = MaxpatSvg.render(here.patcher, {
        view: here.view,
        theme: ctx.theme,
        image: (n) => ctx.images.get(n) || null,
        patcher: (n) => ctx.patchers.get(n) || null,
        file: ctx.file
      });
      here.count = out.count;
      stage.innerHTML = out.svg;
      stage.style.background = out.canvas;
      const v = svg().viewBox.baseVal;
      full = { x: v.x, y: v.y, w: v.width, h: v.height };
      home();
      onChange(state());
    }

    // ----- switching between patching and presentation -----
    // As in Max, objects in both views glide from one layout to the other,
    // the ones in only one view fade, and the camera eases to its new framing.
    const MORPH_MS = 450;
    let morphing = null; // cancels the morph in progress

    function rectIn(b, view) {
      if (!b) return null;
      if (view === 'presentation' && (!b.presentation || Number(b.hidden))) return null;
      const r = (view === 'presentation' && b.presentation_rect) || b.patching_rect;
      return Array.isArray(r) && r.length > 3 ? r.slice(0, 4).map(Number) : null;
    }

    function morph(before, here) {
      if (morphing) morphing();
      const next = svg();
      if (!before.svg || !before.box || !next || !box ||
          (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
      const boxes = here.patcher.boxes || [];
      const from = before.box, to = { ...box };

      // The old drawing lies over the new one, showing only what leaves.
      const old = before.svg;
      old.setAttribute('aria-hidden', 'true');
      old.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none';
      stage.style.position = 'relative';
      stage.appendChild(old);
      const shared = new Set();
      const moves = [];
      next.querySelectorAll(':scope > [data-box]').forEach((g) => {
        const i = Number(g.dataset.box), b = boxes[i] && boxes[i].box;
        const a = rectIn(b, before.view), z = rectIn(b, here.view);
        if (a && z) {
          shared.add(i);
          moves.push({ g, a, z });
        } else {
          g.style.opacity = 0;
          moves.push({ g, fade: true });
        }
      });
      old.querySelectorAll(':scope > [data-box]').forEach((g) => {
        if (shared.has(Number(g.dataset.box))) g.style.visibility = 'hidden';
      });
      // Cords and the canvas color cross-fade with the old drawing.
      const cords = next.querySelector(':scope > .mp-cords');
      if (cords) cords.style.opacity = 0;

      const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
      const mix = (p, q, t) => p + (q - p) * t;
      const start = performance.now();
      let frame = 0, done = false;

      function finish() {
        if (done) return;
        done = true;
        cancelAnimationFrame(frame);
        morphing = null;
        old.remove();
        moves.forEach((m) => { m.g.removeAttribute('transform'); m.g.style.opacity = ''; });
        if (cords) cords.style.opacity = '';
        box = to;
        apply();
      }
      morphing = finish;

      function step(now) {
        const t = Math.min(1, (now - start) / MORPH_MS), e = ease(t);
        const v = [mix(from.x, to.x, e), mix(from.y, to.y, e), mix(from.w, to.w, e), mix(from.h, to.h, e)].join(' ');
        next.setAttribute('viewBox', v);
        old.setAttribute('viewBox', v);
        moves.forEach((m) => {
          if (m.fade) { m.g.style.opacity = Math.max(0, (e - 0.35) / 0.65); return; }
          // Place the box where it was, scaled to its old size, and glide it home.
          const { a, z } = m;
          const sx = mix(a[2], z[2], e) / (z[2] || 1), sy = mix(a[3], z[3], e) / (z[3] || 1);
          const x = mix(a[0], z[0], e), y = mix(a[1], z[1], e);
          m.g.setAttribute('transform', 'translate(' + (x - z[0] * sx) + ' ' + (y - z[1] * sy) + ') scale(' + sx + ' ' + sy + ')');
        });
        old.style.opacity = 1 - Math.min(1, e / 0.6);
        if (cords) cords.style.opacity = Math.max(0, (e - 0.4) / 0.6);
        if (t < 1) frame = requestAnimationFrame(step);
        else finish();
      }
      frame = requestAnimationFrame(step);
    }

    function enter(name, patcher) {
      const present = patcher.openinpresentation && MaxpatSvg.hasPresentation(patcher);
      trail.push({ name: name, patcher: patcher, view: present ? 'presentation' : 'patching' });
      show();
    }

    const CLICKABLE = '[data-sub], [data-file], [data-link]';
    function openSub(g) {
      const here = trail[trail.length - 1];
      if (g.dataset.link) {
        const url = MaxpatSvg.linkAt(here.patcher, Number(g.dataset.link));
        if (url) window.open(url, '_blank', 'noopener,noreferrer');
        return;
      }
      if (g.dataset.file) {
        const fe = here.patcher.boxes[Number(g.dataset.file)];
        const f = fe && MaxpatSvg.fileOf(fe.box, { file: ctx.file });
        if (f) onOpenFile(f);
        return;
      }
      const entry = here.patcher.boxes[Number(g.dataset.sub)];
      const b = entry && entry.box;
      const sub = MaxpatSvg.subpatcherOf(b, { patcher: (n) => ctx.patchers.get(n) || null });
      if (sub) enter(b.maxclass === 'bpatcher' ? (b.name || 'bpatcher') : (b.text || b.maxclass), sub);
    }

    // ----- codeboxes scroll their code in place -----
    // g is the box's .mp-scroll group; dx, dy in patch units. Returns
    // whether it moved.
    function scrollCode(g, dx, dy) {
      const frame = g.ownerSVGElement; // the box's clipping <svg>
      const text = g.querySelector('text');
      if (!frame || !text) return false;
      const vw = frame.width.baseVal.value, vh = frame.height.baseVal.value;
      const bb = text.getBBox();
      const x0 = Number(g.dataset.x || 0), y0 = Number(g.dataset.y || 0);
      const minX = Math.min(0, vw - (bb.x + bb.width) - 6), minY = Math.min(0, vh - (bb.y + bb.height) - 6);
      const x = Math.max(minX, Math.min(0, x0 - dx)), y = Math.max(minY, Math.min(0, y0 - dy));
      if (x === x0 && y === y0) return false;
      g.dataset.x = x;
      g.dataset.y = y;
      g.setAttribute('transform', 'translate(' + x + ' ' + y + ')');
      return true;
    }
    const codeOf = (target) => {
      const cb = target.closest && !target.closest('.mp-expand') && target.closest('[data-codebox]');
      return cb ? cb.querySelector('.mp-scroll') : null;
    };

    // The wheel pans the patch, or scrolls the code in a codebox under the
    // pointer (shift goes sideways); pinch or ctrl/cmd+wheel zooms. One scroll
    // gesture moves one thing: at the patch's edge it stops, and the next
    // gesture scrolls the page; a gesture begun on the page stays there.
    const GESTURE_GAP = 300; // ms without a wheel event that ends a gesture
    let wheelOwner = null, wheelAt = -Infinity; // 'page', 'patch' or a code group
    window.addEventListener('wheel', (e) => {
      const gone = wheelOwner && wheelOwner.isConnected === false; // its patch was closed
      if (gone || e.timeStamp - wheelAt > GESTURE_GAP) wheelOwner = null;
      wheelAt = e.timeStamp;
      if (!wheelOwner && !stage.contains(e.target)) wheelOwner = 'page';
    }, { passive: true, capture: true });

    function panBy(dx, dy) {
      if (morphing) morphing();
      const x = box.x, y = box.y;
      box.x += dx;
      box.y += dy;
      apply();
      const moved = Math.abs(box.x - x) > 0.01 || Math.abs(box.y - y) > 0.01;
      if (moved) onMove();
      return moved;
    }

    stage.addEventListener('wheel', (e) => {
      if (!box) return;
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        zoom(Math.exp(Math.max(-50, Math.min(50, e.deltaY)) * 0.01), toPatch(e.clientX, e.clientY));
        return;
      }
      if (wheelOwner === 'page') return;
      const unit = (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? stage.clientHeight : 1) / scale();
      const sideways = e.shiftKey && !e.deltaX;
      const dx = (sideways ? e.deltaY : e.deltaX) * unit, dy = (sideways ? 0 : e.deltaY) * unit;
      if (!dx && !dy) return;
      if (!wheelOwner) {
        const code = codeOf(e.target);
        wheelOwner = code && scrollCode(code, dx, dy) ? code : panBy(dx, dy) ? 'patch' : 'page';
        if (wheelOwner === 'page') return;
      } else if (wheelOwner === 'patch') panBy(dx, dy);
      else scrollCode(wheelOwner, dx, dy);
      if (e.cancelable) e.preventDefault();
    }, { passive: false });

    const pointers = new Map();
    let drag = null, pinch = null;
    stage.addEventListener('pointerdown', (e) => {
      if (!box || (e.pointerType === 'mouse' && e.button !== 0)) return;
      if (morphing) morphing(); // a touch ends a view switch in progress
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      stage.setPointerCapture(e.pointerId);
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), w: box.w };
        drag = null;
      } else if (pointers.size === 1) {
        drag = { x: e.clientX, y: e.clientY, from: { ...box }, moved: false, sub: e.target.closest(CLICKABLE),
          code: codeOf(e.target), last: { x: e.clientX, y: e.clientY } };
      }
    });
    stage.addEventListener('pointermove', (e) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        zoom((pinch.w * pinch.d / d) / box.w, toPatch((a.x + b.x) / 2, (a.y + b.y) / 2));
        return;
      }
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 5) return;
      drag.moved = true;
      const k = scale();
      // Dragging inside a codebox scrolls its code instead of the patch.
      // Once the code can't scroll further, the drag pans the patch, so a
      // codebox filling a phone screen doesn't trap it.
      if (drag.code) {
        const ddx = (drag.last.x - e.clientX) / k, ddy = (drag.last.y - e.clientY) / k;
        drag.last = { x: e.clientX, y: e.clientY };
        if (scrollCode(drag.code, ddx, ddy)) return;
        box.x += ddx;
        box.y += ddy;
        onMove();
        apply();
        return;
      }
      onMove();
      box.x = drag.from.x - dx / k;
      box.y = drag.from.y - dy / k;
      apply();
    });
    function release(e) {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
      if (!drag) return;
      const d = drag;
      drag = null;
      if (e.type === 'pointerup' && !d.moved && d.sub) openSub(d.sub);
    }
    stage.addEventListener('pointerup', release);
    stage.addEventListener('pointercancel', release);
    stage.addEventListener('keydown', (e) => {
      const g = e.target.closest(CLICKABLE);
      if (g && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openSub(g); }
    });

    return {
      open(patcher, name, extra) {
        ctx = {
          images: (extra && extra.images) || new Map(),
          patchers: (extra && extra.patchers) || new Map(),
          theme: (extra && extra.theme) || MaxpatSvg.themeOf(patcher),
          file: (extra && extra.file) || null
        };
        trail = [];
        enter(name, patcher);
      },
      setView(view) {
        if (!trail.length) return;
        const here = trail[trail.length - 1];
        if (here.view === view) return;
        const before = { svg: svg(), box: box && { ...box }, view: here.view };
        here.view = view;
        show();
        morph(before, here);
      },
      back() {
        if (trail.length < 2) return;
        trail.pop();
        show();
      },
      // Returns to the level'th patcher in the trail (1 is the top one).
      goTo(level) {
        const keep = Math.max(1, Math.min(trail.length, Math.floor(level)));
        if (keep === trail.length) return;
        trail.length = keep;
        show();
      },
      zoom: (f) => zoom(f),
      fit() { if (full) { box = { ...full }; apply(); } },
      clear() { trail = []; stage.innerHTML = ''; full = box = null; },
      state
    };
  }

  root.MaxpatViewer = { create, repo, rawUrl };
})(typeof self !== 'undefined' ? self : this);
