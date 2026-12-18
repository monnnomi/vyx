(() => {
  "use strict";
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(x, b));
  const pi = Math.PI,
    sin = Math.sin,
    cos = Math.cos;

  // The eight arms share a bevelled outline. Project the front and back faces
  // separately, then paint the sides in depth order as the pointer moves.
  function emblem(mark) {
    const face = mark.querySelector("canvas"),
      g = face.getContext("2d");
    if (!g) return;
    const trace = (path, paint, rim) => {
      g.beginPath();
      path.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.closePath();
      g.fillStyle = paint;
      g.fill();
      if (rim) {
        g.strokeStyle = rim;
        g.lineWidth = 0.85;
        g.stroke();
      }
    };
    function gradient(x, y, u, v, stops) {
      const l = g.createLinearGradient(x, y, u, v);
      stops.forEach(([t, c]) => l.addColorStop(t, c));
      return l;
    }
    function jewel(t = 0, px = 0, py = 0) {
      const wave = sin(pi * t),
        angle = 0.075 + (pi * t) / 4 + px * 0.16,
        a = -0.37 + py * 0.43 + wave * 0.32,
        b = -0.47 + px * 0.48 + wave * 1.05;
      const sa = sin(a),
        ca = cos(a),
        sb = sin(b),
        cb = cos(b);
      const project = (x, y, z) => {
        const X = x * cos(angle) - y * sin(angle),
          Y = x * sin(angle) + y * cos(angle);
        const X1 = X * cb + z * sb,
          Z = z * cb - X * sb;
        const Y1 = Y * ca - Z * sa,
          Z1 = Y * sa + Z * ca;
        const k = 131 / (1 - Z1 * 0.167);
        return [168 + k * X1, 170 + k * Y1, Z1];
      };
      const outline = (k, z) => {
        const points = [],
          w = 0.128 - k,
          r = 0.982 - k,
          s = 0.033;
        for (let i = 0; i < 8; i++) {
          const j = (i * pi) / 4;
          for (const [x, y] of [
            [w / Math.tan(pi / 8), -w],
            [r - s, -w],
            [r, -w + s],
            [r, w - s],
            [r - s, w],
          ])
            points.push(project(x * cos(j) - y * sin(j), x * sin(j) + y * cos(j), z));
        }
        return points;
      };
      g.clearRect(0, 0, 336, 336);
      const front = outline(0.018, 0.155),
        edge = outline(0, 0.131),
        base = outline(0, -0.116),
        rear = outline(0.018, -0.146);
      g.save();
      g.shadowOffsetY = 12;
      g.shadowBlur = 23;
      g.shadowColor = "rgba(62,23,151,.29)";
      trace(rear, "#452299");
      g.restore();
      const faces = [];
      function side(one, two, bevel) {
        for (let i = 0; i < one.length; i++) {
          const j = (i + 1) % one.length,
            A = one[i],
            B = one[j],
            C = two[j],
            D = two[i];
          const phi = Math.atan2(B[1] - A[1], B[0] - A[0]);
          const shine = clamp(0.45 + 0.47 * cos(phi * 2 + 1.4 + b) + 0.08 * sin(phi * 7 + angle));
          const light = (bevel ? 52 : 21) + shine * (bevel ? 46 : 49);
          const col = "hsl(" + (244 + 25 * shine) + " 80% " + light + "%)";
          const spec = gradient(A[0], A[1], B[0], B[1], [
            [0, bevel ? "#fffaff" : "#392089"],
            [0.2, col],
            [0.81, col],
            [1, bevel ? "#b8afff" : "#9e7ce9"],
          ]);
          faces.push({ path: [A, B, C, D], z: A[2] + B[2] + C[2] + D[2], spec });
        }
      }
      side(rear, base, false);
      side(base, edge, false);
      faces.sort((l, r) => l.z - r.z).forEach((f) => trace(f.path, f.spec, "#6643a44a"));
      const shine = px * 36 + wave * 35;
      const iridescent = gradient(52 + shine, 32, 231 + shine, 310, [
        [0, "#7051cb"],
        [0.14, "#efe7ff"],
        [0.23, "#9b77f0"],
        [0.37, "#5936bb"],
        [0.44, "#be9eff"],
        [0.5, "#fff9ff"],
        [0.56, "#b794fe"],
        [0.7, "#7851d6"],
        [0.81, "#d7c9ff"],
        [0.89, "#a3b8ff"],
        [1, "#54349b"],
      ]);
      trace(edge, iridescent);
      faces.length = 0;
      side(edge, front, true);
      faces.forEach((f) => trace(f.path, f.spec));
      trace(front, iridescent, "#e7d8ff");
      g.save();
      g.clip();
      g.globalCompositeOperation = "screen";
      const glow = g.createRadialGradient(113 + shine, 110, 1, 113 + shine, 110, 114);
      glow.addColorStop(0, "#ddccff88");
      glow.addColorStop(1, "#ddccff00");
      g.fillStyle = glow;
      g.fillRect(0, 0, 336, 336);
      g.restore();
    }

    let raf,
      start,
      x = 0,
      y = 0,
      targetX = 0,
      targetY = 0;
    function draw(now) {
      raf = null;
      const t = start == null ? 0 : clamp((now - start) / 930);
      x += (targetX - x) * 0.24;
      y += (targetY - y) * 0.24;
      jewel(t * t * (3 - 2 * t), x, y);
      if (t === 1) start = null;
      if (start != null || Math.abs(targetX - x) + Math.abs(targetY - y) > 0.004) schedule();
    }
    function schedule() {
      if (raf == null && !reduce.matches) raf = requestAnimationFrame(draw);
    }
    function reset() {
      cancelAnimationFrame(raf);
      start = raf = null;
      targetX = targetY = x = y = 0;
      mark.disabled = reduce.matches;
      jewel();
    }
    reset();
    face.hidden = false;
    mark.querySelector("span").hidden = true;
    mark.addEventListener("pointermove", (ev) => {
      if (reduce.matches || ev.pointerType === "touch") return;
      const rect = mark.getBoundingClientRect();
      targetX = (ev.clientX - rect.left) / rect.width - 0.5;
      targetY = (ev.clientY - rect.top) / rect.height - 0.5;
      schedule();
    });
    mark.addEventListener("pointerleave", () => {
      targetX = targetY = 0;
      schedule();
    });
    mark.addEventListener("click", () => {
      if (start == null) {
        start = performance.now();
        schedule();
      }
    });
    reduce.addEventListener("change", reset);
    window.addEventListener("pagehide", reset);
  }

  // Procedural silk. Both the repeating gold motif and its lighting are
  // evaluated on the folds, without sampling or modifying the editorial file.
  function fabric(link) {
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return null;
    const W = (canvas.width = Math.min(640, Math.max(320, Math.round(link.clientWidth * 1.25))));
    const H = (canvas.height = Math.round((W * 9) / 16));
    const frame = ctx.createImageData(W, H);
    const lut = new Float32Array(4096);
    for (let i = 0; i < lut.length; i++) lut[i] = sin((i * 2 * pi) / 4096);
    function S(a) {
      return lut[(a * 651.899) & 4095];
    }
    function C(a) {
      return lut[(a * 651.899 + 1024) & 4095];
    }
    const palette = new Uint8ClampedArray(256 * 3);
    const colours = [
      [17, 9, 47],
      [23, 14, 66],
      [47, 32, 117],
      [78, 57, 171],
      [130, 108, 224],
      [181, 157, 246],
      [222, 210, 255],
      [249, 239, 255],
    ];
    for (let k = 0; k < 256; k++) {
      const f = (k * 6.999) / 255,
        l = Math.floor(f),
        p = f - l;
      for (let c = 0; c < 3; c++) palette[k * 3 + c] = colours[l][c] * (1 - p) + colours[l + 1][c] * p;
    }
    function silk(t = 0) {
      const arr = frame.data,
        shuttle = sin(pi * t),
        phase = shuttle * 1.28,
        travel = sin(t * pi * 2) * shuttle;
      const scale = 1 / Math.max(W, H * 1.52);
      let seed = 21709;
      for (let row = 0; row < H; row++) {
        const y = (row - H * 0.5) * scale;
        for (let x = 0; x < W; x++) {
          const X = (x - W * 0.5) * scale;
          const u = X * 0.723 + y * 0.69,
            v = y * 0.723 - X * 0.69;
          const f =
            17 * u + 1.52 * S(6.7 * v + 1.6 * u + 0.67 * phase) + 0.42 * C(11 * v - 8 * u) - 0.8 * phase;
          const g = 8 * u - 4 * v + 0.95 * C(8 * v + phase) + 0.5 * travel;
          const h = 32 * u - 5 * v + 1.05 * S(10 * v + phase) + 0.54 * travel;
          const height = 0.058 * S(f) + 0.043 * C(g) + 0.012 * S(h);
          const slope = 0.92 * C(f) - 0.36 * S(g) + 0.34 * C(h);
          const normal = (0.79 - 0.68 * slope) / Math.sqrt(1 + slope * slope);
          const crest = clamp(1 - Math.abs(slope + 0.21 + 0.16 * S(v * 13 + phase)) * 0.87);
          const shine = crest * crest * crest;
          const A = 6 * (u + 0.3 * v + height * 0.56 + 0.016 * S(2 * f) + 0.008 * travel);
          const B = 6 * (v - 0.3 * u - height * 0.35 + 0.011 * S(f));
          const a = Math.abs(A - Math.round(A)),
            b = Math.abs(B - Math.round(B));
          const radial = Math.sqrt((a - 0.5) * (a - 0.5) + b * b);
          const cross = Math.sqrt((b - 0.5) * (b - 0.5) + a * a);
          const spiral = Math.min(Math.abs(radial - 0.46), Math.abs(cross - 0.46));
          const thread = clamp(1.38 - Math.abs(spiral - 0.028) * 65);
          const core = clamp(1.5 - (a + b) * 19);
          const inlay = clamp(thread + core);
          const weave = S(A * 147) * C(B * 135);
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          const grain = (seed / 4294967296 - 0.5) * 8 + weave * 4;
          const lum = clamp(
            0.02 +
              0.55 * normal +
              0.35 * shine +
              height * 1.8 +
              0.035 * C(35 * u - 9 * v) -
              0.41 * (X * X + y * y) +
              0.09 * shuttle,
          );
          const p = 3 * Math.floor(lum * 255),
            at = 4 * (row * W + x);
          const metal = 0.47 + 0.61 * lum + 0.1 * thread;
          arr[at] = palette[p] * (1 - inlay) + 248 * metal * inlay + grain;
          arr[at + 1] = palette[p + 1] * (1 - inlay) + 211 * metal * inlay + grain;
          arr[at + 2] = palette[p + 2] * (1 - inlay) + 148 * metal * inlay + grain;
          arr[at + 3] = 255;
        }
      }
      ctx.putImageData(frame, 0, 0);
    }

    silk();
    link.append(canvas);
    return silk;
  }

  function lead(visual) {
    const replay = visual.querySelector(".lead-replay");
    const link = visual.querySelector(".news-image");
    let render, raf, timer;
    function stop() {
      clearTimeout(timer);
      cancelAnimationFrame(raf);
      raf = null;
      visual.classList.remove("is-playing");
    }
    function play() {
      if (reduce.matches || document.hidden) return;
      stop();
      if (visual.dataset.scene === "silk" && !render) {
        render = fabric(link);
        if (!render) visual.dataset.scene = "light";
      }
      if (!render) {
        // A deliberate replay restarts the single CSS pass.
        void link.offsetWidth;
        visual.classList.add("is-playing");
        timer = setTimeout(stop, 2050);
        return;
      }
      const start = performance.now();
      let last = start;
      function step(now) {
        const t = clamp((now - start) / 2400);
        if (t === 1 || now - last >= 1000 / 26) {
          render(t);
          last = now;
        }
        raf = t < 1 ? requestAnimationFrame(step) : null;
      }
      raf = requestAnimationFrame(step);
    }
    replay.addEventListener("click", play);
    let started = false,
      visible = false;
    function update() {
      replay.hidden = reduce.matches;
      if (document.hidden || !visible || reduce.matches) {
        stop();
        return;
      }
      if (!started && !navigator.connection?.saveData) {
        started = true;
        play();
      }
    }
    reduce.addEventListener("change", update);
    document.addEventListener("visibilitychange", update);
    window.addEventListener("pagehide", stop);
    if ("IntersectionObserver" in window) {
      const observer = new IntersectionObserver(
        ([entry]) => {
          visible = entry.intersectionRatio >= 0.2;
          update();
        },
        { threshold: 0.2 },
      );
      observer.observe(visual);
    } else {
      visible = true;
      update();
    }
  }

  const mark = document.querySelector(".news-emblem");
  if (mark) emblem(mark);
  const feature = document.querySelector(".lead-visual");
  if (feature) lead(feature);

  // Keep real links, scroll restoration and history. Animate only between
  // the list and an article, never between filters, pages or unrelated routes.
  window.addEventListener("pageswap", (ev) => {
    const url = ev.activation?.entry?.url;
    if (!ev.viewTransition || !url) return;
    const dest = new URL(url).pathname;
    const prefix = document.documentElement.lang === "en" ? "/en" : "";
    const isFeed = (path) => path === prefix + "/" || path === prefix + "/news";
    const isStory = (path) => path.startsWith(prefix) && /^\/news\/[a-z0-9-]+$/.test(path.slice(prefix.length));
    const from = location.pathname;
    const opening =
      isFeed(from) && isStory(dest) && document.querySelector('.news-image[href="' + dest + '"]');
    const returning = isStory(from) && isFeed(dest) && document.querySelector(".article-cover");
    if (reduce.matches || (!opening && !returning)) ev.viewTransition.skipTransition();
  });
})();
