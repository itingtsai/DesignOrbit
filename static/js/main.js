/* ------------------------------------------------------------------------
   DesignOrbit project page — renders every media section from
   data/manifest.js (window.SITE_DATA). No frameworks, works from file://
   and from GitHub Pages.

   Features
   - lazy loading: a <video> only gets its src when it scrolls near the
     viewport, and only plays while visible (hundreds of clips stay cheap)
   - loop-closed clips autoplay muted + loop; click any card for a lightbox
   - "synchronised strips" for comparisons / stages / ablations: one
     play-pause, one scrubber, frame stepping, orbit-angle ticks
   - input selector (thumbnail strip) for sections with several inputs
   - respects prefers-reduced-motion (nothing autoplays; click to play)
   ------------------------------------------------------------------------ */
(function () {
  "use strict";
  // If data/manifest.js failed to load or has a syntax error, say so on the page instead of rendering nothing.
  if (!window.SITE_DATA) {
    document.addEventListener("DOMContentLoaded", () => {
      const b = document.createElement("div");
      b.setAttribute("style", "background:#fff1f2;border-bottom:1px solid #fecdd3;color:#9f1239;padding:12px 20px;font:14px/1.5 -apple-system,Segoe UI,Roboto,sans-serif");
      b.innerHTML = "<b>data/manifest.js did not load, so no videos can be shown.</b> Usually a syntax error from hand-editing: a curly quote (TextEdit does this), a stray <code>\"</code> inside a prompt, or a missing comma between entries. Run <code>python tools/build_manifest.py</code> to see the line, or open the browser console (Cmd+Option+J) for the exact error.";
      document.body.prepend(b);
    });
  }
  const D = window.SITE_DATA || {};
  const FPS = D.fps || 15;
  const REDUCED = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let globallyPaused = REDUCED;

  const $ = (sel, root) => (root || document).querySelector(sel);
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const posterOf = (src) => src.replace(/\.(mp4|webm|mov|m4v)(\?.*)?$/i, ".jpg");
  const methodInfo = (id) => (D.methods && D.methods[id]) || { label: id };
  const isOurs = (id) => id && (methodInfo(id).family === "ours" || /^designorbit/i.test(id));

  /* ---------------- lazy loading + visibility-driven playback ---------------- */
  const allVideos = new Set();
  const loadObserver = new IntersectionObserver((entries) => {
    entries.forEach((en) => {
      const v = en.target;
      if (en.isIntersecting && !v.src && v.dataset.src) { v.src = v.dataset.src; v.load(); }
    });
  }, { rootMargin: "500px 0px" });
  const playObserver = new IntersectionObserver((entries) => {
    entries.forEach((en) => {
      const v = en.target;
      v.dataset.visible = en.isIntersecting ? "1" : "";
      if (en.isIntersecting) tryPlay(v); else safePause(v);
    });
  }, { threshold: 0.15 });

  function tryPlay(v) {
    if (globallyPaused || v.dataset.userPaused === "1" || v.dataset.visible !== "1") return;
    if (v.closest(".strip")) return;             // strips are driven by their own controller
    if (!v.src && v.dataset.src) { v.src = v.dataset.src; }
    const p = v.play(); if (p && p.catch) p.catch(() => {});
    v.parentElement.classList.remove("paused");
  }
  function safePause(v) { if (!v.paused) v.pause(); }

  // text prompts are long: collapsed under a "Text prompt" toggle, click to read
  function promptToggle(text) {
    const d = el("details", "prompt"); d.appendChild(el("summary", null, "Text prompt"));
    const p = el("p"); p.textContent = "“" + text + "”"; d.appendChild(p);
    return d;
  }

  function makeVideo(item, opts) {
    opts = opts || {};
    const src = item.src;
    const poster = item.poster || posterOf(src);
    const fig = el("figure", "vcard" + (opts.ours ? " ours" : ""));
    const wrap = el("div", "vwrap");
    const v = document.createElement("video");
    v.muted = true; v.playsInline = true; v.setAttribute("playsinline", ""); v.setAttribute("muted", "");
    v.preload = "none"; v.poster = poster; v.dataset.src = src;
    if (opts.loop !== false) v.loop = true;
    v.title = item.label || "";
    wrap.appendChild(v);
    // card aspect ratio: manifest "aspect" ("auto" = read from the poster, or e.g. "16/9")
    const aspect = D.aspect || "480/320";
    if (aspect !== "auto") wrap.style.aspectRatio = aspect;
    else { const probe = new Image(); probe.onload = () => { if (probe.naturalWidth && probe.naturalHeight) { const r = (probe.naturalWidth / probe.naturalHeight).toFixed(4); wrap.style.aspectRatio = r; const ti = wrap.querySelector(".input-thumb img"); if (ti) ti.style.aspectRatio = r; } }; probe.src = poster; }
    // small "input" thumbnail: the first frame of an orbit clip is the input image, so the poster is the default
    const inputSrc = item.input || opts.input || (opts.inStrip ? null : poster);
    if (opts.inputThumb !== false && inputSrc) {
      const t = el("div", "input-thumb"); const im = new Image(); im.loading = "lazy"; im.src = inputSrc; im.alt = "input image"; t.appendChild(im); wrap.appendChild(t);
    }
    if (opts.badge) wrap.appendChild(el("span", "badge" + (opts.ours ? " ours" : ""), opts.badge));
    if (item.annotation) wrap.appendChild(el("span", "annot", item.annotation));
    const hint = el("div", "playhint", "<span>&#9654;</span>"); wrap.appendChild(hint);
    fig.appendChild(wrap);
    const cap = el("figcaption");
    if (item.label) cap.appendChild(el("span", "label", item.label));
    if (item.prompt) cap.appendChild(promptToggle(item.prompt));
    if (item.note) cap.appendChild(el("span", "note", item.note));
    if (Array.isArray(item.fails)) cap.appendChild(reqMarks(item.fails));
    if (Array.isArray(item.fails)) fig.dataset.fails = item.fails.join(" ");
    if (cap.childNodes.length) fig.appendChild(cap);
    allVideos.add(v); loadObserver.observe(v); if (!opts.inStrip) playObserver.observe(v);
    if (opts.lightbox !== false && !opts.inStrip) {
      wrap.addEventListener("click", () => openLightbox(item, src));
    }
    if (REDUCED) wrap.classList.add("paused");
    return fig;
  }

  /* ---------------- global play / pause ---------------- */
  const fab = $("#fab");
  function renderFab() { if (fab) fab.textContent = globallyPaused ? "▶ Play all videos" : "⏸ Pause all videos"; }
  if (fab) {
    renderFab();
    fab.addEventListener("click", () => {
      globallyPaused = !globallyPaused; renderFab();
      allVideos.forEach((v) => {
        if (v.closest(".strip")) return;
        if (globallyPaused) { safePause(v); v.parentElement.classList.add("paused"); }
        else { v.dataset.userPaused = ""; v.parentElement.classList.remove("paused"); tryPlay(v); }
      });
      document.querySelectorAll(".strip").forEach((s) => s._ctl && (globallyPaused ? s._ctl.pause() : s._ctl.play()));
    });
  }

  /* ---------------- lightbox ---------------- */
  const lb = $("#lightbox");
  function openLightbox(item, src) {
    if (!lb) return;
    const v = $("video", lb);
    v.src = src; v.poster = item.poster || posterOf(src); v.loop = true; v.muted = true; v.currentTime = 0;
    $(".cap b", lb).textContent = item.label || "";
    const txt = $(".cap .txt", lb); txt.textContent = item.prompt ? "" : (item.note || "");
    if (item.prompt) txt.appendChild(promptToggle(item.prompt));
    lb.classList.add("open"); const p = v.play(); if (p && p.catch) p.catch(() => {});
  }
  function closeLightbox() { if (!lb) return; const v = $("video", lb); v.pause(); v.removeAttribute("src"); v.load(); lb.classList.remove("open"); }
  if (lb) {
    lb.addEventListener("click", (e) => { if (e.target === lb || e.target.classList.contains("close")) closeLightbox(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeLightbox(); });
  }

  /* ---------------- synchronised strip ---------------- */
  function makeStrip(items, opts) {
    opts = opts || {};
    const strip = el("div", "strip");
    const grid = el("div", "grid");
    const vids = [];
    let lastGroup = null;
    items.forEach((it) => {
      if (it.group && it.group !== lastGroup) { grid.appendChild(el("h4", "strip-group", it.group)); lastGroup = it.group; }
      const ours = it.ours != null ? it.ours : isOurs(it.method);
      if (it.placeholder) {                // clip still to be added: dashed box with the method name
        const fig = el("figure", "vcard strip-ph");
        const wrap = el("div", "vwrap ph"); wrap.style.aspectRatio = D.aspect && D.aspect !== "auto" ? D.aspect : "480/320";
        wrap.appendChild(el("span", "ph-tag", "Placeholder · video"));
        fig.appendChild(wrap);
        const cap = el("figcaption"); cap.appendChild(el("span", "label", it.label || methodInfo(it.method).label));
        if (it.note) cap.appendChild(el("span", "note", it.note));
        fig.appendChild(cap); grid.appendChild(fig); return;
      }
      const fig = makeVideo(Object.assign({}, it, { label: it.label || methodInfo(it.method).label }),
        { ours, inStrip: true, loop: false, badge: ours ? "ours" : null, inputThumb: !!it.input, lightbox: false });
      const v = $("video", fig); v.loop = false; vids.push(v); grid.appendChild(fig);
    });
    if (opts.leadInput) {                  // one shared input image on the left -> arrow -> the videos
      const lead = el("div", "strip-lead");
      const inFig = el("figure", "vcard seed-input");
      const inWrap = el("div", "vwrap"); inWrap.style.aspectRatio = D.aspect && D.aspect !== "auto" ? D.aspect : "480/320";
      const im = new Image(); im.loading = "lazy"; im.src = opts.leadInput; im.alt = "input image"; inWrap.appendChild(im);
      inFig.appendChild(inWrap); const ic = el("figcaption"); ic.appendChild(el("span", "label", "Input image"));
      if (opts.leadPrompt) ic.appendChild(promptToggle(opts.leadPrompt));   // text prompt shown under the input image
      inFig.appendChild(ic);
      lead.appendChild(inFig); lead.appendChild(el("div", "wf-arrow seed-arrow"));
      grid.classList.add("has-lead"); grid.insertBefore(lead, grid.firstChild); strip.appendChild(grid);   // input takes the first cell; videos flow after it
    } else strip.appendChild(grid);

    // controls
    const ctl = el("div", "strip-controls");
    const btnPlay = el("button", "primary", "⏸ Pause");
    const btnRestart = el("button", null, "⏮ Restart");
    const stepBack = el("button", null, "◀ frame"); const stepFwd = el("button", null, "frame ▶");
    const scrub = el("div", "scrub");
    const range = document.createElement("input"); range.type = "range"; range.min = 0; range.max = 1000; range.value = 0; range.setAttribute("aria-label", "orbit position");
    const ticks = el("div", "ticks");
    const nTicks = opts.ticks == null ? 4 : opts.ticks;   // 0°, 90°, 180°, 270°, (360°)
    if (nTicks) {
      for (let k = 0; k <= nTicks; k++) {
        const t = el("span", null, (k * 360 / nTicks) + "°"); t.style.left = (100 * k / nTicks) + "%"; ticks.appendChild(t);
      }
    }
    scrub.appendChild(range); scrub.appendChild(ticks);
    const readout = el("span", "readout", "frame 0 · ≈ 0°");
    const g1 = el("span", "ctl"); g1.appendChild(btnPlay); g1.appendChild(btnRestart);
    const g2 = el("span", "ctl"); g2.appendChild(stepBack); g2.appendChild(stepFwd);
    ctl.appendChild(g1); ctl.appendChild(scrub); ctl.appendChild(g2); ctl.appendChild(readout);
    ctl.appendChild(el("span", "hint", opts.hint || "Playback is synchronized by orbit position. Ticks mark the intended orbit angle at that point of the clip — how far a baseline actually rotates may differ."));
    strip.appendChild(ctl);

    // controller
    //  - the first ready clip is the "leader"; the others follow it by orbit fraction
    //  - small drift is corrected by nudging playbackRate (no seeks -> no stutter);
    //    a seek happens only for large drift (> 0.5 s) and never in the last 0.35 s of a clip
    //  - at the end of the leader every clip is paused, rewound to 0 and restarted together;
    //    a clip that ends earlier simply holds its last frame until that restart
    let playing = !globallyPaused, scrubbing = false, raf = 0, visible = false, loaded = false, restarting = false;
    const END_ZONE = 0.35;
    const ready = (v) => v.readyState >= 2 && isFinite(v.duration) && v.duration > 0;
    const leader = () => vids.find(ready);
    const frac = () => { const L = leader(); return L ? Math.min(1, L.currentTime / L.duration) : 0; };
    const safePlay = (v) => { const p = v.play(); if (p && p.catch) p.catch(() => {}); };
    function seekAll(f, hard) {            // scrubber / frame step / manual restart (clips are paused here)
      f = Math.max(0, Math.min(0.9999, f));
      vids.forEach((v) => { if (ready(v)) { v.playbackRate = 1; const t = f * v.duration; if (hard || Math.abs(v.currentTime - t) > 0.08) v.currentTime = t; } });
      updateUI(f);
    }
    function updateUI(f) {
      if (!scrubbing) range.value = Math.round(f * 1000);
      const L = leader(); const nF = D.frames || (L ? Math.round(L.duration * FPS) : 81);
      readout.textContent = "frame " + Math.round(f * nF) + " \u00B7 \u2248 " + Math.round(f * 360) + "\u00B0";
    }
    function playAll() { vids.forEach((v) => { if (ready(v) && !v.ended) safePlay(v); }); }
    function pauseAll() { vids.forEach((v) => { safePause(v); v.playbackRate = 1; }); }
    function restartAll() {                // rewind everything together, then play
      if (restarting) return;
      restarting = true;
      const rv = vids.filter(ready);
      rv.forEach((v) => { v.pause(); v.playbackRate = 1; });
      let pending = rv.length, done = false;
      const go = () => { if (done) return; done = true; restarting = false; updateUI(0); if (playing && visible) rv.forEach(safePlay); };
      rv.forEach((v) => {
        const onSeeked = () => { v.removeEventListener("seeked", onSeeked); if (--pending <= 0) go(); };
        v.addEventListener("seeked", onSeeked);
        v.currentTime = 0;
      });
      setTimeout(go, 400);                 // safety net if a 'seeked' event never arrives
    }
    function loop() {
      raf = 0;
      if (!playing || !visible) return;
      if (!restarting) {
        const L = leader();
        if (L) {
          if (L.ended || L.currentTime >= L.duration - 0.5 / FPS) restartAll();
          else {
            if (L.paused) safePlay(L);
            if (L.playbackRate !== 1) L.playbackRate = 1;
            const f = L.currentTime / L.duration;
            vids.forEach((v) => {
              if (v === L || !ready(v) || v.ended) return;
              if (v.paused) safePlay(v);
              if (v.duration - v.currentTime < END_ZONE) { if (v.playbackRate !== 1) v.playbackRate = 1; return; }
              const drift = v.currentTime - f * v.duration;      // > 0: this clip is ahead of the leader
              if (Math.abs(drift) > 0.5) { v.currentTime = f * v.duration; v.playbackRate = 1; }
              else if (Math.abs(drift) > 1 / FPS) v.playbackRate = drift > 0 ? 0.9 : 1.1;
              else if (v.playbackRate !== 1) v.playbackRate = 1;
            });
            updateUI(f);
          }
        }
      }
      raf = requestAnimationFrame(loop);
    }
    function resume() { if (!playing || !visible) return; const L = leader(); if (L && L.ended) restartAll(); else playAll(); if (!raf) raf = requestAnimationFrame(loop); }
    const api = {
      play() { playing = true; btnPlay.textContent = "\u23F8 Pause"; resume(); },
      pause() { playing = false; btnPlay.textContent = "\u25B6 Play"; pauseAll(); },
      resume,
      restart() { if (playing) restartAll(); else seekAll(0, true); },
      step(n) { api.pause(); const L = leader(); if (!L) return; seekAll((L.currentTime + n / FPS) / L.duration, true); },
      load() { if (loaded) return; loaded = true; vids.forEach((v) => { if (!v.src) { v.src = v.dataset.src; v.load(); } }); }
    };
    strip._ctl = api;
    btnPlay.addEventListener("click", () => (playing ? api.pause() : api.play()));
    btnRestart.addEventListener("click", api.restart);
    stepBack.addEventListener("click", () => api.step(-1)); stepFwd.addEventListener("click", () => api.step(1));
    range.addEventListener("input", () => { scrubbing = true; api.pause(); seekAll(range.value / 1000, true); });
    range.addEventListener("change", () => { scrubbing = false; });
    strip.addEventListener("keydown", (e) => { if (e.key === "ArrowLeft") { api.step(-1); e.preventDefault(); } if (e.key === "ArrowRight") { api.step(1); e.preventDefault(); } if (e.key === " ") { playing ? api.pause() : api.play(); e.preventDefault(); } });
    strip.tabIndex = 0;
    vids.forEach((v) => v.addEventListener("loadeddata", () => { if (playing && visible && !restarting) { v.currentTime = frac() * v.duration; safePlay(v); } }));
    new IntersectionObserver((en) => {
      visible = en[0].isIntersecting;
      if (visible) { api.load(); resume(); } else pauseAll();
    }, { threshold: 0.1, rootMargin: "200px 0px" }).observe(strip);
    if (REDUCED) api.pause();
    return strip;
  }

  /* ---------------- input selector ---------------- */
  function makeInputSelector(inputs, onSelect, opts) {
    const wrap = el("div");
    if (!inputs || !inputs.length) return wrap;
    const meta = el("div", "input-meta");
    const sel = el("div", "input-select");
    let active = 0;
    const mount = el("div");
    function select(i) {
      active = i; const inp = inputs[i];
      Array.from(sel.children).forEach((b, k) => b.classList.toggle("active", k === i));
      meta.innerHTML = "";
      meta.appendChild(el("span", "title", inp.title || inp.id));
      if (inp.prompt && !(opts && opts.promptInStrip)) meta.appendChild(el("span", "prompt", "“" + inp.prompt + "”"));
      mount.innerHTML = ""; mount.appendChild(onSelect(inp));
    }
    inputs.forEach((inp, i) => {
      const b = el("button"); const im = new Image(); im.loading = "lazy"; im.src = inputImage(inp); im.alt = ""; b.appendChild(im);
      b.appendChild(el("span", null, inp.title || inp.id)); b.addEventListener("click", () => select(i)); sel.appendChild(b);
    });
    if (inputs.length > 1) wrap.appendChild(sel);
    wrap.appendChild(meta); wrap.appendChild(mount);
    if (inputs.length) select(0);
    return wrap;
  }
  function inputImage(inp) {
    if (inp.input) return inp.input;
    const list = inp.videos || inp.items || (inp.rows && inp.rows[0] && inp.rows[0].videos) || [];
    const ours = list.find((x) => isOurs(x.method)) || list[0];
    return ours ? (ours.poster || posterOf(ours.src)) : "";
  }

  /* ---------------- sections ---------------- */
  function renderTeaser() {
    const m = $("#teaser-grid"); if (!m || !D.teaser) return;
    D.teaser.forEach((it) => m.appendChild(makeVideo(it, { badge: it.badge || null })));
  }

  function renderGallery() {
    const m = $("#gallery"); if (!m || !D.gallery || !D.gallery.categories.length) return;
    const tabs = el("div", "tabs"); const grid = el("div", "grid cols-3"); const more = el("div", "showmore");
    const PAGE = D.gallery.perPage || 8;
    let cat = 0, shown = 0;
    function draw(reset) {
      if (reset) { grid.innerHTML = ""; shown = 0; }
      const items = D.gallery.categories[cat].items;
      items.slice(shown, shown + PAGE).forEach((it) => grid.appendChild(makeVideo(it)));
      shown = Math.min(items.length, shown + PAGE);
      more.innerHTML = "";
      if (shown < items.length) { const b = el("button", "btn secondary", "Show " + Math.min(PAGE, items.length - shown) + " more (" + (items.length - shown) + " remaining)"); b.addEventListener("click", () => draw(false)); more.appendChild(b); }
    }
    D.gallery.categories.forEach((c, i) => {
      const t = el("button", "tab" + (i === 0 ? " active" : ""), c.label + '<span class="count">' + c.items.length + "</span>");
      t.addEventListener("click", () => { cat = i; Array.from(tabs.children).forEach((x, k) => x.classList.toggle("active", k === i)); draw(true); });
      tabs.appendChild(t);
    });
    m.appendChild(tabs); m.appendChild(grid); m.appendChild(more); draw(true);
  }

  /* requirement marks ①–④: filled = met, struck coral = failed */
  const REQ_NAMES = ["Design in context", "Architectural plausibility", "Geometric consistency", "Orbit completeness"];
  function reqMarks(fails) {
    const box = el("span", "req-marks");
    [1, 2, 3, 4].forEach((n) => {
      const bad = fails.indexOf(n) >= 0;
      const s = el("span", "rqm" + (bad ? " fail" : ""), String(n));
      s.title = REQ_NAMES[n - 1] + (bad ? ": not met" : ": met");
      box.appendChild(s);
    });
    return box;
  }
  function reqLegend(mount) {
    const names = (D.comparisons && D.comparisons.requirements) || REQ_NAMES;
    const bar = el("div", "req-legend");
    const key = el("div", "req-key");
    key.appendChild(el("span", "req-key-title", '<a href="#requirements">Requirements</a>:'));
    names.forEach((nm, k) => { const it = el("span", "req-key-item"); it.appendChild(el("span", "rqm", String(k + 1))); it.appendChild(el("span", null, nm)); key.appendChild(it); });
    const sw = el("span", "req-key-item"); sw.appendChild(el("span", "rqm", "")); sw.appendChild(el("span", null, "met"));
    const sx = el("span", "req-key-item"); sx.appendChild(el("span", "rqm fail", "")); sx.appendChild(el("span", null, "not met"));
    const k2 = el("div", "req-key req-key-sub"); k2.appendChild(sw); k2.appendChild(sx);
    const filt = el("div", "req-filter");
    filt.appendChild(el("span", "req-key-title", "Highlight failures of:"));
    const btns = [];
    [1, 2, 3, 4].forEach((n) => {
      const b = el("button", "req-btn", '<span class="rqm fail">' + n + "</span>"); b.title = names[n - 1];
      b.addEventListener("click", () => {
        const on = mount.dataset.reqFilter === String(n);
        if (on) delete mount.dataset.reqFilter; else mount.dataset.reqFilter = String(n);
        btns.forEach((x, k) => x.classList.toggle("active", !on && k === n - 1));
      });
      btns.push(b); filt.appendChild(b);
    });
    bar.appendChild(key); bar.appendChild(k2); bar.appendChild(filt);
    return bar;
  }

  function renderComparisons() {
    const m = $("#comparisons-mount"); if (!m || !D.comparisons || !D.comparisons.inputs.length) return;
    m.appendChild(reqLegend(m));
    const order = D.comparisons.methodOrder || Object.keys(D.methods || {});
    m.appendChild(makeInputSelector(D.comparisons.inputs, (inp) => {
      const items = inp.videos.slice().sort((a, b) => order.indexOf(a.method) - order.indexOf(b.method));
      const inputImg = inputImage(inp);
      return makeStrip(items.map((x) => Object.assign({ note: methodInfo(x.method).family !== "ours" ? methodInfo(x.method).family : "" }, x)), { leadInput: inputImg, leadPrompt: inp.prompt || "" });
    }, { promptInStrip: true }));
  }

  function renderSeeds() {
    const m = $("#seeds-mount"); if (!m || !D.seeds || !D.seeds.inputs.length) return;
    m.appendChild(makeInputSelector(D.seeds.inputs, (inp) => {
      const rows = el("div", "rows");
      inp.rows.forEach((r) => {
        const row = el("div", "row"); const ours = isOurs(r.method);
        row.appendChild(el("h4", ours ? "ours" : "", (methodInfo(r.method).label) + " — " + r.videos.length + " samples, same input, different seeds"));
        // one shared input on the left -> arrow -> the seeds (no per-clip input thumbnail, since it is the same image)
        const flow = el("div", "seed-flow");
        const src = inputImage(inp) || (r.videos[0] && (r.videos[0].poster || posterOf(r.videos[0].src)));
        const inFig = el("figure", "vcard seed-input");
        const inWrap = el("div", "vwrap"); inWrap.style.aspectRatio = D.aspect && D.aspect !== "auto" ? D.aspect : "480/320";
        const im = new Image(); im.loading = "lazy"; im.src = src; im.alt = "input image"; inWrap.appendChild(im);
        inFig.appendChild(inWrap); const ic = el("figcaption"); ic.appendChild(el("span", "label", "Input image")); inFig.appendChild(ic);
        flow.appendChild(inFig);
        flow.appendChild(el("div", "wf-arrow seed-arrow"));
        const grid = el("div", "grid seed-grid");
        r.videos.forEach((v, k) => grid.appendChild(makeVideo(Object.assign({ label: "seed " + (k + 1) }, v), { ours, badge: ours ? "ours" : null, inputThumb: false })));
        flow.appendChild(grid); row.appendChild(flow); rows.appendChild(row);
      });
      return rows;
    }));
  }

  function renderStripSection(id, key, stripOpts) {
    const m = $("#" + id); if (!m || !D[key] || !D[key].inputs.length) return;
    const inputs = D[key].inputs;
    m.appendChild(makeInputSelector(inputs, (inp) => makeStrip(inp.items.map((x) => Object.assign({}, x)), stripOpts || {})));
  }

  function renderSimpleGrid(id, key, opts) {
    const m = $("#" + id); if (!m || !D[key] || !D[key].items.length) return;
    const grid = el("div", "grid cols-3"); D[key].items.forEach((it) => grid.appendChild(makeVideo(it, opts || {}))); m.appendChild(grid);
  }

  /* ---------------- hide sections that have no clips yet ---------------- */
  function hideEmptySections() {
    ["teaser-grid", "gallery", "comparisons-mount", "seeds-mount", "stages-mount", "ablations-mount", "failures"].forEach((id) => {
      const m = $("#" + id); if (!m || m.children.length) return;
      const sec = m.closest("section"); if (!sec) return;
      if (sec.hasAttribute("data-keep")) { m.hidden = true; return; }   // section has other content (text, placeholders)
      sec.hidden = true;
      const a = $('nav.topnav a[href="#' + sec.id + '"]'); if (a) a.hidden = true;
    });
    const td = $("#training-data");   // lives inside the method section: hide only its own intro
    if (td && !td.children.length) { let n = td.previousElementSibling; for (let k = 0; k < 2 && n; k++) { const prev = n.previousElementSibling; n.hidden = true; n = prev; } }
  }

  /* ---------------- misc ---------------- */
  function bibtex() {
    const b = $("#copy-bib"); if (!b) return;
    b.addEventListener("click", () => { navigator.clipboard.writeText($("#bibtex-text").textContent.trim()).then(() => { b.textContent = "Copied"; setTimeout(() => (b.textContent = "Copy"), 1500); }); });
  }
  function navHighlight() {
    const links = Array.from(document.querySelectorAll("nav.topnav a[href^='#']")); if (!links.length) return;
    const secs = links.map((a) => $(a.getAttribute("href"))).filter(Boolean);
    const obs = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (en.isIntersecting) links.forEach((a) => a.classList.toggle("active", a.getAttribute("href") === "#" + en.target.id));
      });
    }, { rootMargin: "-40% 0px -55% 0px" });
    secs.forEach((s) => obs.observe(s));
  }

  document.addEventListener("DOMContentLoaded", () => {
    renderTeaser();
    renderGallery();
    renderComparisons();
    renderSeeds();
    renderStripSection("stages-mount", "stages", { hint: "All clips start from the same input; playback is synchronized by orbit position." });
    renderStripSection("gs-mount", "gs_renders", { hint: "Playback is synchronized by orbit position." });
    renderStripSection("stages-hy-mount", "stages_hy", { hint: "Same three rounds on HunyuanVideo-I2V-13B; all clips start from the same input." });
    renderStripSection("ablations-mount", "ablations", {});
    renderStripSection("training-data", "training_data", { hint: "Synthetic training clips: the loop must close (last frame ≈ first frame) for the model to learn complete orbits." });
    renderSimpleGrid("failures", "failures", {});
    hideEmptySections();
    bibtex(); navHighlight();
    // pause everything when the tab is hidden
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) allVideos.forEach(safePause);
      else { allVideos.forEach(tryPlay); document.querySelectorAll(".strip").forEach((s) => s._ctl && s._ctl.resume()); }
    });
  });
})();