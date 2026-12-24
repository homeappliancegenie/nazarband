// Nazar Guard content script: finds images and videos, detects people, and blurs the
// ones of the opposite gender. Until a picture has been checked it stays blurred
// (see early.css), so nothing is seen even for a moment.
(() => {
  if (window.__nazarGuard) return;
  window.__nazarGuard = true;

  const root = document.documentElement;
  const S = { enabled: true, gender: null, blurUnsure: true, strength: 2, disabledSites: [], debug: false };
  const host = location.hostname;
  let engine = null;
  let enginePromise = null;
  let started = false;

  const active = () => S.enabled && !!S.gender && !S.disabledSites.includes(host);
  const applyMode = () => root.classList.toggle("ng-off", !active());

  // ---------- settings ----------
  chrome.storage.sync.get(S, (v) => {
    Object.assign(S, v);
    applyMode();
    if (active()) start();
  });
  chrome.storage.onChanged.addListener((ch) => {
    const before = JSON.stringify(S);
    for (const [k, { newValue }] of Object.entries(ch)) if (k in S) S[k] = newValue;
    if (JSON.stringify(S) === before) return;
    applyMode();
    if (!active()) return;
    // settings changed: check everything again
    for (const img of document.images) resetImg(img);
    for (const v of videos.keys()) videos.get(v).boxes = null;
    start();
    scanAll();
  });

  // ---------- engine ----------
  function loadEngine() {
    enginePromise ??= (async () => {
      const mod = await import(chrome.runtime.getURL("engine.js"));
      await mod.init(chrome.runtime.getURL("models/"));
      engine = mod;
      return mod;
    })().catch((e) => {
      console.warn("[Nazar Guard] engine failed", e);
      enginePromise = null;
      throw e;
    });
    return enginePromise;
  }

  // One detection at a time; video frames go before pictures so playback stays smooth.
  const jobs = [];
  let runningJob = false;
  function detectQ(input, video, people = true) {
    return new Promise((resolve, reject) => {
      jobs.push({ input, video, people, resolve, reject });
      jobs.sort((a, b) => Number(b.video) - Number(a.video));
      runJobs();
    });
  }
  async function runJobs() {
    if (runningJob) return;
    runningJob = true;
    while (jobs.length) {
      const j = jobs.shift();
      const t = performance.now();
      try {
        j.resolve(await engine.detect(j.input, j.video, j.people));
      } catch (e) {
        j.reject(e);
      }
      if (S.debug) console.info(`[Nazar Guard] ${j.video ? "video" : "image"} check ${Math.round(performance.now() - t)} ms`);
    }
    runningJob = false;
  }

  // ---------- decisions ----------
  const opposite = () => (S.gender === "male" ? "female" : "male");
  const sure = 0.6;
  const isOpp = (f) => f.gender === opposite() && f.score >= sure;
  const isSame = (f) => f.gender === S.gender && f.score >= sure;
  const centerIn = (f, b) => {
    const cx = f.box[0] + f.box[2] / 2, cy = f.box[1] + f.box[3] / 2;
    return cx >= b[0] && cx <= b[0] + b[2] && cy >= b[1] && cy <= b[1] + b[3];
  };
  const grow = (b, k, W, H) => {
    const x = Math.max(0, b[0] - b[2] * k), y = Math.max(0, b[1] - b[3] * k);
    return [x, y, Math.min(W, b[0] + b[2] * (1 + k)) - x, Math.min(H, b[1] + b[3] * (1 + k)) - y];
  };
  /** A face with no person box around it: blur where the body would be. */
  const bodyFromFace = (b, W, H) => {
    const x = Math.max(0, b[0] - b[2] * 1.4), y = Math.max(0, b[1] - b[3] * 0.5);
    return [x, y, Math.min(W, b[0] + b[2] * 2.4) - x, Math.min(H, b[1] + b[3] * 7) - y];
  };

  /** Which areas to blur, as boxes in the analysed image's pixels. */
  function regionsFor(res, W, H) {
    const out = [];
    const used = new Set();
    for (const p of res.persons) {
      const inside = res.faces.filter((f) => centerIn(f, p.box));
      inside.forEach((f) => used.add(f));
      let blur;
      if (inside.length) blur = inside.some((f) => isOpp(f) || (!isSame(f) && S.blurUnsure));
      else blur = S.blurUnsure; // back view, far away, or face hidden
      if (blur) {
        out.push(grow(p.box, 0.1, W, H));
        // the face box can stick out of the person box: cover it too
        for (const f of inside) out.push(grow(f.box, 0.35, W, H));
      }
    }
    for (const f of res.faces) {
      if (used.has(f)) continue;
      if (isOpp(f) || (!isSame(f) && S.blurUnsure)) {
        out.push(bodyFromFace(f.box, W, H));
        out.push(grow(f.box, 0.35, W, H));
      }
    }
    return out;
  }

  const LEVEL = [
    { blur: 0.07, tint: 0.22 },
    { blur: 0.13, tint: 0.4 },
    { blur: 0.2, tint: 0.62 },
  ];
  const level = () => LEVEL[Math.min(2, Math.max(0, (S.strength || 2) - 1))];
  const blurPx = (w, h) => Math.max(12, Math.min(w, h) * level().blur);
  const tint = () => `rgba(20, 32, 70, ${level().tint})`;

  /** All boxes as one shape, so overlapping parts get the same strong blur. */
  function unionPath(ctx, boxes) {
    ctx.beginPath();
    for (const [X, Y, W, H] of boxes) {
      if (ctx.roundRect) ctx.roundRect(X, Y, W, H, Math.min(W, H) * 0.12);
      else ctx.rect(X, Y, W, H);
    }
  }

  /** Blur `boxes` (already in canvas coordinates) using the matching part of `source`. */
  function blurAreas(ctx, source, boxes, sx, sy, sw, sh, dx, dy, dw, dh) {
    if (!boxes.length) return;
    const radius = Math.max(...boxes.map(([, , w, h]) => blurPx(w, h)));
    ctx.save();
    unionPath(ctx, boxes);
    ctx.clip("nonzero");
    ctx.filter = `blur(${radius}px)`;
    ctx.drawImage(source, sx, sy, sw, sh, dx, dy, dw, dh);
    ctx.filter = "none";
    ctx.fillStyle = tint(); // frosted tint so shapes don't show through
    unionPath(ctx, boxes);
    ctx.fill("nonzero");
    ctx.restore();
  }

  // ---------- images ----------
  const MIN = 48;
  const queue = [];
  let working = 0;

  function resetImg(img) {
    delete img.dataset.ngDone;
    if (img.dataset.ngOrig) {
      const out = img.currentSrc || img.src;
      img.src = img.dataset.ngOrig;
      if (img.dataset.ngOrigSet) img.srcset = img.dataset.ngOrigSet;
      delete img.dataset.ngOrig;
      delete img.dataset.ngOrigSet;
      if (out.startsWith("blob:")) URL.revokeObjectURL(out);
    }
    img.removeAttribute("data-ng");
  }

  function wantImg(img) {
    if (!active()) return;
    const src = img.currentSrc || img.src;
    if (!src || img.dataset.ngDone === src || img.dataset.ngOut === src) return;
    if (img.complete && img.naturalWidth && (img.naturalWidth < MIN || img.naturalHeight < MIN)) {
      img.dataset.ng = "clean";
      img.dataset.ngDone = src;
      return;
    }
    if (!queue.includes(img)) queue.push(img);
    pump();
  }

  const inView = (el) => {
    const r = el.getBoundingClientRect();
    return r.bottom > -200 && r.top < innerHeight + 600;
  };

  async function pump() {
    while (working < 2 && queue.length) {
      // images on screen first
      let i = queue.findIndex(inView);
      if (i < 0) i = 0;
      const img = queue.splice(i, 1)[0];
      working++;
      processImg(img).finally(() => {
        working--;
        pump();
      });
    }
  }

  function fetchViaExtension(url) {
    return new Promise((resolve, reject) =>
      chrome.runtime.sendMessage({ type: "fetch", url }, (r) => (r?.dataUrl ? resolve(r.dataUrl) : reject(new Error(r?.error || "fetch failed")))),
    );
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const im = new Image();
      im.decoding = "async";
      im.onload = () => resolve(im);
      im.onerror = reject;
      im.src = src;
    });
  }

  async function readable(src) {
    const u = new URL(src, location.href);
    if (u.protocol === "data:" || u.protocol === "blob:" || u.origin === location.origin) return loadImage(src);
    return loadImage(await fetchViaExtension(u.href));
  }

  async function processImg(img) {
    const src = img.currentSrc || img.src;
    if (!src || img.dataset.ngDone === src) return;
    try {
      if (!img.complete) await new Promise((r) => img.addEventListener("load", r, { once: true }));
      if (img.naturalWidth < MIN || img.naturalHeight < MIN) {
        img.dataset.ng = "clean";
        img.dataset.ngDone = src;
        return;
      }
      const [eng, pic] = await Promise.all([loadEngine(), readable(src)]);
      if ((img.currentSrc || img.src) !== src) return; // changed meanwhile; a new check is queued
      const W = pic.naturalWidth, H = pic.naturalHeight;
      const k = Math.min(1, 1280 / Math.max(W, H));
      const c = document.createElement("canvas");
      c.width = Math.round(W * k);
      c.height = Math.round(H * k);
      c.getContext("2d").drawImage(pic, 0, 0, c.width, c.height);
      void eng;
      const res = await detectQ(c, false);
      const regions = regionsFor(res, c.width, c.height).map((b) => b.map((v) => v / k));
      if (!regions.length) {
        img.dataset.ng = "clean";
        img.dataset.ngDone = src;
        return;
      }
      const out = document.createElement("canvas");
      out.width = W;
      out.height = H;
      const ctx = out.getContext("2d");
      ctx.drawImage(pic, 0, 0);
      blurAreas(ctx, pic, regions, 0, 0, W, H, 0, 0, W, H);
      const blob = await new Promise((r) => out.toBlob(r, "image/webp", 0.9));
      const url = URL.createObjectURL(blob);
      img.dataset.ngOrig ??= img.getAttribute("src") || src;
      if (img.srcset) img.dataset.ngOrigSet ??= img.srcset;
      img.dataset.ngOut = url;
      img.dataset.ngDone = url;
      img.removeAttribute("srcset");
      img.closest("picture")?.querySelectorAll("source").forEach((s) => s.removeAttribute("srcset"));
      if (!img.getAttribute("width") && !img.style.width) img.style.aspectRatio = `${W} / ${H}`;
      img.src = url;
      img.dataset.ng = "masked";
      count(regions.length);
    } catch (e) {
      // could not check it: keep it blurred to be safe
      img.dataset.ng = "failed";
      img.dataset.ngDone = src;
    }
  }

  // ---------- videos ----------
  const videos = new Map(); // video -> state

  function wantVideo(v) {
    if (!active() || videos.has(v)) return;
    const c = document.createElement("canvas");
    c.className = "ng-overlay";
    videos.set(v, { canvas: c, ctx: c.getContext("2d"), det: document.createElement("canvas"), boxes: null, busy: false, last: 0, tainted: false, frame: -1, misses: 0, n: 0, persons: [] });
    loadEngine().then(loop, () => {});
  }

  /** Where the picture actually sits inside the <video> box (object-fit). */
  function contentRect(v, r) {
    const vw = v.videoWidth, vh = v.videoHeight;
    const fit = getComputedStyle(v).objectFit;
    let k;
    if (fit === "cover") k = Math.max(r.width / vw, r.height / vh);
    else if (fit === "fill") return { x: 0, y: 0, kx: r.width / vw, ky: r.height / vh };
    else k = Math.min(r.width / vw, r.height / vh);
    return { x: (r.width - vw * k) / 2, y: (r.height - vh * k) / 2, kx: k, ky: k };
  }

  let looping = false;
  function loop() {
    if (looping) return;
    looping = true;
    const tick = () => {
      if (!active()) {
        for (const st of videos.values()) st.canvas.remove();
        looping = false;
        return;
      }
      const now = performance.now();
      for (const [v, st] of videos) {
        if (!v.isConnected) {
          st.canvas.remove();
          videos.delete(v);
          continue;
        }
        frame(v, st, now);
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  const DET_SIDE = 960;

  function frame(v, st, now) {
    const r = v.getBoundingClientRect();
    const visible = r.width > MIN && r.height > MIN && r.bottom > 0 && r.top < innerHeight && v.readyState >= 2 && v.videoWidth;
    if (!visible || st.tainted) {
      st.canvas.style.display = "none";
      return;
    }
    // detect again ~12 times a second while playing, or when the frame changed
    const changed = v.currentTime !== st.frame;
    if (!st.busy && changed && now - st.last > 80) {
      st.busy = true;
      st.last = now;
      const t = v.currentTime;
      const k = Math.min(1, DET_SIDE / Math.max(v.videoWidth, v.videoHeight));
      const detCanvas = st.det;
      detCanvas.width = Math.round(v.videoWidth * k);
      detCanvas.height = Math.round(v.videoHeight * k);
      const dctx = detCanvas.getContext("2d", { willReadFrequently: true });
      try {
        dctx.drawImage(v, 0, 0, detCanvas.width, detCanvas.height);
        dctx.getImageData(0, 0, 1, 1); // throws if the video is from another site without permission
      } catch {
        st.tainted = true; // can't look inside: keep the whole video blurred
        v.dataset.ng = "failed";
        st.busy = false;
        return;
      }
      const people = st.n++ % 3 === 0;
      detectQ(detCanvas, true, people)
        .then((res) => {
          if (S.debug) console.info("[Nazar Guard] video faces", JSON.stringify(res.faces.map((f) => [f.gender, +f.score.toFixed(2), f.box.map(Math.round)])), "persons", res.persons.length);
          if (people) st.persons = res.persons;
          else res.persons = st.persons.map((p) => ({ ...p, box: grow(p.box, 0.1, detCanvas.width, detCanvas.height) }));
          const boxes = regionsFor(res, detCanvas.width, detCanvas.height).map((b) => grow(b, 0.08, detCanvas.width, detCanvas.height).map((x) => x / k));
          // hold a blur briefly after a person leaves, so a missed frame doesn't flash
          if (!boxes.length && st.boxes?.length && st.misses++ < 3) return;
          st.misses = 0;
          st.boxes = boxes;
          st.frame = t;
          if (v.dataset.ng !== "live") {
            v.dataset.ng = "live";
            if (boxes.length) count(boxes.length);
          }
        })
        .catch(() => {})
        .finally(() => (st.busy = false));
    }
    if (!st.boxes) return; // still blurred by CSS until the first check

    // keep the overlay exactly on top of the video (inside fullscreen too)
    const holder = document.fullscreenElement && document.fullscreenElement.contains(v) ? document.fullscreenElement : root;
    if (st.canvas.parentNode !== holder) holder.appendChild(st.canvas);
    const c = st.canvas;
    c.style.display = st.boxes.length ? "block" : "none";
    if (!st.boxes.length) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const W = Math.round(r.width * dpr), H = Math.round(r.height * dpr);
    if (c.width !== W || c.height !== H) {
      c.width = W;
      c.height = H;
    }
    Object.assign(c.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    const ctx = st.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, r.width, r.height);
    const cr = contentRect(v, r);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, r.width, r.height);
    ctx.clip();
    const boxes = st.boxes.map((b) => [cr.x + b[0] * cr.kx, cr.y + b[1] * cr.ky, b[2] * cr.kx, b[3] * cr.ky]);
    blurAreas(ctx, v, boxes, 0, 0, v.videoWidth, v.videoHeight, cr.x, cr.y, v.videoWidth * cr.kx, v.videoHeight * cr.ky);
    ctx.restore();
  }

  // ---------- stats ----------
  let pending = 0;
  let timer = null;
  function count(n) {
    pending += n;
    timer ??= setTimeout(() => {
      chrome.runtime.sendMessage({ type: "count", n: pending }).catch?.(() => {});
      pending = 0;
      timer = null;
    }, 1500);
  }

  // ---------- watching the page ----------
  function scan(node) {
    if (node.nodeType !== 1) return;
    if (node.tagName === "IMG") wantImg(node);
    else if (node.tagName === "VIDEO") wantVideo(node);
    node.querySelectorAll?.("img, video").forEach((n) => (n.tagName === "IMG" ? wantImg(n) : wantVideo(n)));
  }
  const scanAll = () => scan(root);

  function start() {
    if (started) return;
    started = true;
    new MutationObserver((list) => {
      if (!active()) return;
      for (const m of list) {
        if (m.type === "attributes") {
          const t = m.target;
          if (t.tagName === "IMG") wantImg(t);
          else if (t.tagName === "SOURCE" && t.parentElement?.tagName === "PICTURE") {
            const img = t.parentElement.querySelector("img");
            if (img) wantImg(img);
          }
        } else m.addedNodes.forEach(scan);
      }
    }).observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["src", "srcset"] });
    // images that finish loading later (lazy loading, srcset swaps)
    document.addEventListener("load", (e) => e.target?.tagName === "IMG" && wantImg(e.target), true);
    scanAll();
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", scanAll, { once: true });
    addEventListener("scroll", () => queue.length && pump(), { passive: true });
  }
})();
