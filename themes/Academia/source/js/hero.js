/*
 * Homepage hero: "Reachability".
 *
 * A state graph is laid out on a lattice and routed like a netlist
 * (orthogonal wires, L-shaped jogs only through empty cells). A
 * breadth-first reachability wave spreads from an initial state, level by
 * level. A run ends either at a bad state (a counterexample trace is drawn
 * back to the initial state) or at a fixpoint (the property holds).
 *
 * Click or tap a state to re-run reachability from it. The animation
 * pauses off screen, offers a pause button, and draws one static frame
 * when the reader prefers reduced motion. No dependencies; jQuery is used
 * only, if present, to re-initialise after a pjax navigation.
 */
(function () {
  'use strict';

  var COLOR = {
    dot: '#e3e6e8',
    wire: '#dcdfe2',
    wireOn: '#a3aab0',
    node: '#c1c6ca',
    nodeFill: '#ffffff',
    seen: '#5c6266',
    front: '#096494',
    bad: '#c62641'
  };
  var TIME = { intro: 600, settle: 320, trace: 1100, hold: 2800, fade: 700 };

  function rnd(n) { return Math.floor(Math.random() * n); }
  function pick(list) { return list[rnd(list.length)]; }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function easeInOut(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }
  function shuffle(a) {
    for (var i = a.length - 1; i > 0; i--) {
      var j = rnd(i + 1), t = a[i];
      a[i] = a[j];
      a[j] = t;
    }
    return a;
  }

  // ---------------------------------------------------------------- graph

  function buildGraph(w, h) {
    var pitch = w < 520 ? 22 : 26;
    var cols = Math.max(1, Math.floor((w - pitch) / pitch) + 1);
    var rows = Math.max(1, Math.floor((h - pitch) / pitch) + 1);
    var ox = Math.round((w - (cols - 1) * pitch) / 2);
    var oy = Math.round((h - (rows - 1) * pitch) / 2);
    var cell = [], nodes = [], r, c, i;

    for (r = 0; r < rows; r++) {
      for (c = 0; c < cols; c++) {
        if (Math.random() < 0.64) {
          cell[r * cols + c] = nodes.length;
          nodes.push({ x: ox + c * pitch, y: oy + r * pitch, c: c, r: r, adj: [] });
        } else {
          cell[r * cols + c] = -1;
        }
      }
    }
    function at(cc, rr) {
      return (cc < 0 || rr < 0 || cc >= cols || rr >= rows) ? -1 : cell[rr * cols + cc];
    }

    // Candidate wires: straight links to lattice neighbours, plus L-shaped
    // jogs to diagonal neighbours routed through an empty corner cell.
    var cand = [];
    nodes.forEach(function (n, a) {
      var b;
      if ((b = at(n.c + 1, n.r)) >= 0) cand.push({ a: a, b: b, corner: null });
      if ((b = at(n.c, n.r + 1)) >= 0) cand.push({ a: a, b: b, corner: null });
      [1, -1].forEach(function (dc) {
        var d = at(n.c + dc, n.r + 1);
        if (d < 0) return;
        var corners = [];
        if (at(n.c + dc, n.r) < 0) corners.push([n.c + dc, n.r]);
        if (at(n.c, n.r + 1) < 0) corners.push([n.c, n.r + 1]);
        if (corners.length) cand.push({ a: a, b: d, corner: pick(corners) });
      });
    });
    shuffle(cand);

    // Random spanning forest (Kruskal) for connectivity, then extra wires
    // for cycles. Each empty corner cell carries at most one jog.
    var parent = nodes.map(function (_, k) { return k; });
    function find(k) {
      while (parent[k] !== k) { parent[k] = parent[parent[k]]; k = parent[k]; }
      return k;
    }
    var usedCorner = {}, chosen = [], extra = [];
    cand.forEach(function (e) {
      var ra = find(e.a), rb = find(e.b);
      if (ra !== rb) { parent[ra] = rb; chosen.push(e); } else { extra.push(e); }
    });
    extra.forEach(function (e) {
      if (Math.random() < (e.corner ? 0.1 : 0.2)) chosen.push(e);
    });

    var edges = [];
    chosen.forEach(function (e) {
      var pts;
      if (e.corner) {
        var key = e.corner[0] + ',' + e.corner[1];
        if (usedCorner[key]) return;
        usedCorner[key] = true;
        pts = [[nodes[e.a].x, nodes[e.a].y],
               [ox + e.corner[0] * pitch, oy + e.corner[1] * pitch],
               [nodes[e.b].x, nodes[e.b].y]];
      } else {
        pts = [[nodes[e.a].x, nodes[e.a].y], [nodes[e.b].x, nodes[e.b].y]];
      }
      var len = 0;
      for (i = 1; i < pts.length; i++) {
        len += Math.abs(pts[i][0] - pts[i - 1][0]) + Math.abs(pts[i][1] - pts[i - 1][1]);
      }
      var k = edges.length;
      edges.push({ a: e.a, b: e.b, pts: pts, len: len });
      nodes[e.a].adj.push({ to: e.b, e: k });
      nodes[e.b].adj.push({ to: e.a, e: k });
    });

    // Connected components (jogs dropped above can split a tree).
    var comp = nodes.map(function () { return -1; }), comps = [];
    nodes.forEach(function (_, s) {
      if (comp[s] >= 0) return;
      var id = comps.length, members = [s], q = [s];
      comp[s] = id;
      while (q.length) {
        nodes[q.shift()].adj.forEach(function (l) {
          if (comp[l.to] < 0) { comp[l.to] = id; members.push(l.to); q.push(l.to); }
        });
      }
      comps.push(members);
    });

    var g = { w: w, h: h, pitch: pitch, cols: cols, rows: rows, ox: ox, oy: oy,
              cell: cell, nodes: nodes, edges: edges, comp: comp, comps: comps, bad: [] };
    chooseScenario(g);
    return g;
  }

  // Pick an initial state on the left of the largest component, then place
  // bad states so that runs alternate between counterexamples and proofs.
  function chooseScenario(g) {
    var main = g.comps.reduce(function (best, m) { return m.length > best.length ? m : best; }, []);
    if (!main.length) { g.init = -1; g.bad = []; return; }
    var left = main.filter(function (k) { return g.nodes[k].c <= g.cols * 0.3; });
    g.init = pick(left.length ? left : main);

    var dist = bfs(g, g.init).level;
    var maxDist = main.reduce(function (m, k) { return Math.max(m, dist[k]); }, 0);
    var far = main.filter(function (k) { return dist[k] >= Math.max(2, Math.floor(maxDist * 0.55)); });
    var outside = g.nodes.map(function (_, k) { return k; })
      .filter(function (k) { return g.comp[k] !== g.comp[g.init]; });

    if (outside.length && (Math.random() < 0.35 || !far.length)) {
      g.bad = [pick(outside)];                      // unreachable: proof run
    } else if (far.length) {
      g.bad = [pick(far)];                          // reachable: counterexample
      if (outside.length && Math.random() < 0.5) g.bad.push(pick(outside));
    } else {
      g.bad = [];
    }
  }

  function bfs(g, init) {
    var n = g.nodes.length, level = [], via = [], q = [init], k;
    for (k = 0; k < n; k++) { level[k] = -1; via[k] = -1; }
    level[init] = 0;
    while (q.length) {
      var u = q.shift();
      g.nodes[u].adj.forEach(function (l) {
        if (level[l.to] < 0) { level[l.to] = level[u] + 1; via[l.to] = l.e; q.push(l.to); }
      });
    }
    return { level: level, via: via };
  }

  function planRun(g, init) {
    var res = bfs(g, init), level = res.level, via = res.via;
    var maxLevel = 0, hit = -1;
    level.forEach(function (lv) { if (lv > maxLevel) maxLevel = lv; });
    g.bad.forEach(function (b) {
      if (level[b] >= 0 && (hit < 0 || level[b] < level[hit])) hit = b;
    });
    var stop = hit >= 0 ? level[hit] : maxLevel;

    // Cumulative count of states reached by each depth.
    var cum = [], k;
    for (k = 0; k <= stop; k++) cum[k] = 0;
    level.forEach(function (lv) { if (lv >= 0 && lv <= stop) cum[lv]++; });
    for (k = 1; k <= stop; k++) cum[k] += cum[k - 1];

    // Counterexample trace, ordered from the initial state.
    var trace = null;
    if (hit >= 0) {
      trace = [];
      for (var v = hit; v !== init;) {
        var e = g.edges[via[v]], from = e.a === v ? e.b : e.a;
        trace.unshift({ e: via[v], from: from });
        v = from;
      }
    }
    var step = clamp(5200 / Math.max(stop, 1), 170, 440);
    var explore = stop * step + TIME.settle;
    var traced = explore + (hit >= 0 ? TIME.trace : 0);
    return { init: init, level: level, via: via, hit: hit, stop: stop, cum: cum,
             trace: trace, step: step, explore: explore, traced: traced,
             end: traced + TIME.hold };
  }

  // Draw the first `p` (0..1) of a polyline, from either end.
  function partialPath(ctx, pts, reverse, p) {
    var list = reverse ? pts.slice().reverse() : pts, total = 0, i;
    for (i = 1; i < list.length; i++) {
      total += Math.abs(list[i][0] - list[i - 1][0]) + Math.abs(list[i][1] - list[i - 1][1]);
    }
    var left = total * p, x = list[0][0], y = list[0][1];
    ctx.moveTo(x + 0.5, y + 0.5);
    for (i = 1; i < list.length && left > 0; i++) {
      var dx = list[i][0] - list[i - 1][0], dy = list[i][1] - list[i - 1][1];
      var seg = Math.abs(dx) + Math.abs(dy), f = Math.min(1, left / seg);
      x = list[i - 1][0] + dx * f;
      y = list[i - 1][1] + dy * f;
      ctx.lineTo(x + 0.5, y + 0.5);
      left -= seg;
    }
    return [x, y];
  }

  // ---------------------------------------------------------------- hero


  function Hero(root) {
    var self = this;
    this.root = root;
    this.canvas = root.querySelector('canvas');
    this.ctx = this.canvas.getContext('2d');
    this.status = root.querySelector('.hero-status');
    this.toggle = root.querySelector('.hero-toggle');
    this.live = root.querySelector('.hero-live');
    this.layer = document.createElement('canvas');
    this.mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    this.reduced = !!(this.mq && this.mq.matches);
    this.paused = false;
    this.visible = true;
    this.hover = -1;
    this.clock = 0;
    this.last = 0;
    this.raf = 0;
    this.w = 0;
    this.h = 0;
    this.statusText = '';
    this.kbd = false;      // focused from the keyboard: show the cursor, hold results
    this.cursor = -1;
    this.lastPointer = 0;

    this.onFrame = function (now) { self.frame(now); };
    this.onMotion = function () {
      self.reduced = self.mq.matches;
      self.syncToggle();
      self.kick();
    };
    this.onMove = function (ev) {
      if (ev.pointerType && ev.pointerType !== 'mouse') return;
      self.setHover(self.nodeAt(ev, 0.6));
    };
    this.onLeave = function () { self.setHover(-1); };
    this.onClick = function (ev) {
      var k = self.nodeAt(ev, 0.95);
      if (k >= 0) { self.cursor = k; self.rerun(k); }
    };
    // Focus that follows a pointer press is not keyboard focus.
    this.onDown = function () {
      self.lastPointer = Date.now();
      if (self.kbd) { self.kbd = false; self.redraw(); }
    };
    this.onFocus = function () {
      if (Date.now() - self.lastPointer > 400) self.keyboardMode();
    };
    this.onBlur = function () {
      self.kbd = false;
      self.redraw();
    };
    this.onKey = function (ev) {
      self.keyboardMode();
      var k = self.step(self.cursor, ev.key);
      if (k !== null) {
        ev.preventDefault();
        if (k >= 0 && k !== self.cursor) {
          self.cursor = k;
          self.redraw();
          self.say(self.describe(k));
        }
      } else if ((ev.key === 'Enter' || ev.key === ' ') && self.cursor >= 0) {
        ev.preventDefault();
        self.rerun(self.cursor);
      }
    };
    this.onToggle = function () {
      self.paused = !self.paused;
      self.syncToggle();
      self.kick();
    };

    this.canvas.addEventListener('pointermove', this.onMove);
    this.canvas.addEventListener('pointerleave', this.onLeave);
    this.canvas.addEventListener('click', this.onClick);
    this.canvas.addEventListener('pointerdown', this.onDown);
    this.canvas.addEventListener('focus', this.onFocus);
    this.canvas.addEventListener('blur', this.onBlur);
    this.canvas.addEventListener('keydown', this.onKey);
    if (this.toggle) this.toggle.addEventListener('click', this.onToggle);
    if (this.mq) {
      if (this.mq.addEventListener) this.mq.addEventListener('change', this.onMotion);
      else if (this.mq.addListener) this.mq.addListener(this.onMotion);
    }
    if (window.ResizeObserver) {
      this.ro = new ResizeObserver(function () { self.resize(); });
      this.ro.observe(this.canvas);
    } else {
      this.onResize = function () { self.resize(); };
      window.addEventListener('resize', this.onResize);
    }
    if (window.IntersectionObserver) {
      this.io = new IntersectionObserver(function (entries) {
        self.visible = entries[entries.length - 1].isIntersecting;
        self.kick();
      });
      this.io.observe(this.canvas);
    }
    this.syncToggle();
    this.resize();
  }

  Hero.prototype.destroy = function () {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    if (this.ro) this.ro.disconnect();
    if (this.io) this.io.disconnect();
    if (this.onResize) window.removeEventListener('resize', this.onResize);
    if (this.mq) {
      if (this.mq.removeEventListener) this.mq.removeEventListener('change', this.onMotion);
      else if (this.mq.removeListener) this.mq.removeListener(this.onMotion);
    }
  };

  Hero.prototype.syncToggle = function () {
    if (!this.toggle) return;
    this.toggle.hidden = this.reduced;
    this.toggle.setAttribute('aria-pressed', this.paused ? 'true' : 'false');
    var icon = this.toggle.querySelector('i');
    if (icon) icon.className = this.paused ? 'fas fa-play' : 'fas fa-pause';
  };

  Hero.prototype.nodeAt = function (ev, reach) {
    if (!this.g) return -1;
    var box = this.canvas.getBoundingClientRect();
    var x = ev.clientX - box.left, y = ev.clientY - box.top;
    var g = this.g, c = Math.round((x - g.ox) / g.pitch), r = Math.round((y - g.oy) / g.pitch);
    var best = -1, bestD = g.pitch * reach;
    for (var dr = -1; dr <= 1; dr++) {
      for (var dc = -1; dc <= 1; dc++) {
        var cc = c + dc, rr = r + dr;
        if (cc < 0 || rr < 0 || cc >= g.cols || rr >= g.rows) continue;
        var k = g.cell[rr * g.cols + cc];
        if (k < 0) continue;
        var d = Math.max(Math.abs(g.nodes[k].x - x), Math.abs(g.nodes[k].y - y));
        if (d < bestD) { bestD = d; best = k; }
      }
    }
    return best;
  };

  // Re-run reachability from state k (pointer or keyboard). The result is
  // announced once it is drawn; automatic runs are never announced.
  Hero.prototype.rerun = function (k) {
    if (!this.g || k < 0) return;
    this.run = planRun(this.g, k);
    this.run.user = true;
    this.run.announce = true;
    this.runStart = this.clock - TIME.intro;     // keep the graph, skip the fade-in
    this.paused = false;
    this.syncToggle();
    this.kick();
  };

  // Keyboard navigation. Nodes are stored in reading order (row by row), so
  // Left/Right with wrap-around visit every state. Up/Down jump to the
  // nearest column in the closest populated row; Home/End to the ends.
  // Returns null for keys this widget does not handle.
  Hero.prototype.step = function (from, key) {
    var g = this.g;
    if (key !== 'ArrowLeft' && key !== 'ArrowRight' && key !== 'ArrowUp' &&
        key !== 'ArrowDown' && key !== 'Home' && key !== 'End') return null;
    if (!g || from < 0 || !g.nodes.length) return from;
    var n = g.nodes.length;
    if (key === 'ArrowRight') return (from + 1) % n;
    if (key === 'ArrowLeft') return (from + n - 1) % n;
    if (key === 'Home') return 0;
    if (key === 'End') return n - 1;
    var a = g.nodes[from], dr = key === 'ArrowUp' ? -1 : 1;
    for (var r = a.r + dr; r >= 0 && r < g.rows; r += dr) {
      var best = -1;
      for (var c = 0; c < g.cols; c++) {
        var k = g.cell[r * g.cols + c];
        if (k >= 0 && (best < 0 || Math.abs(c - a.c) < Math.abs(g.nodes[best].c - a.c))) best = k;
      }
      if (best >= 0) return best;
    }
    return from;
  };

  Hero.prototype.keyboardMode = function () {
    this.kbd = true;
    if (this.g && this.run && (this.cursor < 0 || this.cursor >= this.g.nodes.length)) {
      this.cursor = this.run.init;
    }
    this.redraw();
  };

  Hero.prototype.redraw = function () {
    if (!this.raf) this.draw();
  };

  Hero.prototype.describe = function (k) {
    var n = this.g.nodes[k];
    var text = 'State at row ' + (n.r + 1) + ', column ' + (n.c + 1);
    if (this.g.bad.indexOf(k) >= 0) text += ', a bad state';
    if (this.run && k === this.run.init) text += ', the current initial state';
    return text + '.';
  };

  Hero.prototype.say = function (text) {
    if (!this.live) return;
    // Nudge identical text so assistive technology announces it again.
    this.live.textContent = this.live.textContent === text ? text + '\u00a0' : text;
  };

  Hero.prototype.setHover = function (k) {
    if (k === this.hover) return;
    this.hover = k;
    this.canvas.classList.toggle('is-pointing', k >= 0);
    if (!this.raf) this.draw();
  };

  Hero.prototype.resize = function () {
    var w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h || (w === this.w && h === this.h)) return;
    this.w = w;
    this.h = h;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    [this.canvas, this.layer].forEach(function (cv) {
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      cv.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0);
    });
    this.newGraph();
    if (this.paused && this.run) this.runStart = this.clock - TIME.intro - this.run.traced;
    this.kick();
  };

  Hero.prototype.newGraph = function () {
    var g = null;
    for (var tries = 0; tries < 8; tries++) {
      g = buildGraph(this.w, this.h);
      if (g.comps.some(function (m) { return m.length >= 6; })) break;
    }
    this.g = g;
    this.run = g.init >= 0 ? planRun(g, g.init) : null;
    this.runStart = this.clock;
    this.cursor = this.kbd && this.run ? this.run.init : -1;
    this.hover = -1;
    this.paintLayer();
  };

  // Static layer: lattice dots, every wire, every state.
  Hero.prototype.paintLayer = function () {
    var g = this.g, ctx = this.layer.getContext('2d');
    ctx.clearRect(0, 0, g.w, g.h);
    ctx.fillStyle = COLOR.dot;
    for (var r = 0; r < g.rows; r++) {
      for (var c = 0; c < g.cols; c++) {
        if (g.cell[r * g.cols + c] < 0) ctx.fillRect(g.ox + c * g.pitch, g.oy + r * g.pitch, 1, 1);
      }
    }
    ctx.strokeStyle = COLOR.wire;
    ctx.lineWidth = 1;
    ctx.beginPath();
    g.edges.forEach(function (e) {
      ctx.moveTo(e.pts[0][0] + 0.5, e.pts[0][1] + 0.5);
      for (var i = 1; i < e.pts.length; i++) ctx.lineTo(e.pts[i][0] + 0.5, e.pts[i][1] + 0.5);
    });
    ctx.stroke();
    ctx.strokeStyle = COLOR.node;
    ctx.fillStyle = COLOR.nodeFill;
    g.nodes.forEach(function (n) {
      ctx.fillRect(n.x - 2, n.y - 2, 5, 5);
      ctx.strokeRect(n.x - 2.5, n.y - 2.5, 6, 6);
    });
  };

  Hero.prototype.kick = function () {
    var running = !this.paused && this.visible && !this.reduced;
    if (running && !this.raf) {
      this.last = 0;
      this.raf = requestAnimationFrame(this.onFrame);
    } else if (!running) {
      if (this.raf) cancelAnimationFrame(this.raf);
      this.raf = 0;
      this.draw();
    }
  };

  Hero.prototype.frame = function (now) {
    this.raf = 0;
    if (!this.canvas.isConnected) { this.destroy(); return; }
    // Advance a private clock, capped per frame, so a background tab or a
    // pause never makes the run jump ahead.
    this.clock += this.last ? Math.min(now - this.last, 64) : 16;
    this.last = now;
    var run = this.run;
    if (!run) { this.draw(); return; }
    var hold = TIME.intro + run.end * (run.user ? 1.6 : 1);
    var t = this.clock - this.runStart;
    if (this.kbd && t > hold) this.runStart = this.clock - hold;   // keep it while a keyboard user explores
    else if (t >= hold + TIME.fade) this.newGraph();
    this.draw();
    if (!this.paused && this.visible && !this.reduced) this.raf = requestAnimationFrame(this.onFrame);
  };

  Hero.prototype.setStatus = function (text) {
    if (text === this.statusText || !this.status) return;
    this.statusText = text;
    this.status.textContent = text;
  };

  Hero.prototype.draw = function () {
    var g = this.g, run = this.run, ctx = this.ctx;
    if (!g || !run) {
      if (g) ctx.clearRect(0, 0, g.w, g.h);
      this.setStatus('');
      return;
    }
    var hold = run.end * (run.user ? 1.6 : 1);
    var t = this.reduced ? TIME.intro + run.traced : this.clock - this.runStart;
    var alpha = 1;
    if (!this.reduced) {
      if (t < TIME.intro) alpha = easeInOut(clamp(t / TIME.intro, 0, 1));
      else if (t > TIME.intro + hold) alpha = 1 - easeInOut(clamp((t - TIME.intro - hold) / TIME.fade, 0, 1));
    }
    var e = Math.max(0, t - TIME.intro);              // time into the run
    var depth = Math.min(run.stop, Math.floor(e / run.step));
    var frac = depth < run.stop ? (e - depth * run.step) / run.step : 1;
    var level = run.level, i;
    function seen(k) { return level[k] >= 0 && level[k] <= depth; }

    ctx.clearRect(0, 0, g.w, g.h);
    ctx.globalAlpha = alpha;
    ctx.drawImage(this.layer, 0, 0, g.w, g.h);

    // Wires inside the explored region.
    ctx.strokeStyle = COLOR.wireOn;
    ctx.lineWidth = 1;
    ctx.beginPath();
    g.edges.forEach(function (ed) {
      if (!seen(ed.a) || !seen(ed.b)) return;
      ctx.moveTo(ed.pts[0][0] + 0.5, ed.pts[0][1] + 0.5);
      for (var j = 1; j < ed.pts.length; j++) ctx.lineTo(ed.pts[j][0] + 0.5, ed.pts[j][1] + 0.5);
    });
    ctx.stroke();

    // Signals in flight towards the next frontier.
    var heads = [];
    if (depth < run.stop) {
      var p = easeInOut(frac);
      ctx.strokeStyle = COLOR.front;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      g.nodes.forEach(function (_, k) {
        if (level[k] !== depth + 1) return;
        var ed = g.edges[run.via[k]];
        heads.push(partialPath(ctx, ed.pts, ed.a === k, p));
      });
      ctx.stroke();
    }

    // Frontier ripple.
    if (depth >= 0 && frac < 1) {
      ctx.strokeStyle = COLOR.front;
      ctx.lineWidth = 1;
      ctx.globalAlpha = alpha * 0.45 * (1 - frac);
      var rad = 4 + 7 * frac;
      g.nodes.forEach(function (n, k) {
        if (level[k] === depth) ctx.strokeRect(n.x - rad + 0.5, n.y - rad + 0.5, rad * 2, rad * 2);
      });
      ctx.globalAlpha = alpha;
    }

    // States.
    g.nodes.forEach(function (n, k) {
      if (!seen(k)) return;
      ctx.fillStyle = (level[k] === depth && depth < run.stop) ? COLOR.front : COLOR.seen;
      ctx.fillRect(n.x - 3, n.y - 3, 7, 7);
    });
    ctx.fillStyle = COLOR.front;
    heads.forEach(function (h) { ctx.fillRect(h[0] - 1, h[1] - 1, 3, 3); });

    // Initial state marker.
    var s0 = g.nodes[run.init];
    ctx.strokeStyle = COLOR.seen;
    ctx.lineWidth = 1;
    ctx.strokeRect(s0.x - 5.5, s0.y - 5.5, 12, 12);

    // Counterexample trace.
    var tTrace = clamp((e - run.explore) / TIME.trace, 0, 1);
    if (run.trace && tTrace > 0) {
      var total = run.trace.reduce(function (s, st) { return s + g.edges[st.e].len; }, 0);
      var left = total * easeInOut(tTrace);
      ctx.strokeStyle = COLOR.bad;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (i = 0; i < run.trace.length && left > 0; i++) {
        var st = run.trace[i], ed2 = g.edges[st.e];
        partialPath(ctx, ed2.pts, ed2.a !== st.from, Math.min(1, left / ed2.len));
        left -= ed2.len;
      }
      ctx.stroke();
    }

    // Bad states: outlined until reached, filled once the trace lands.
    g.bad.forEach(function (b) {
      var n = g.nodes[b];
      ctx.strokeStyle = COLOR.bad;
      ctx.lineWidth = 1;
      ctx.strokeRect(n.x - 4.5, n.y - 4.5, 10, 10);
      if (b === run.hit && tTrace >= 1) {
        ctx.fillStyle = COLOR.bad;
        ctx.fillRect(n.x - 3, n.y - 3, 7, 7);
      }
    });

    // Keyboard cursor (solid, with its wires) and pointer hover (light).
    var cur = this.kbd ? this.cursor : -1;
    if (cur >= 0) {
      var cn = g.nodes[cur];
      ctx.strokeStyle = COLOR.front;
      ctx.lineWidth = 1;
      ctx.globalAlpha = alpha * 0.55;
      ctx.beginPath();
      cn.adj.forEach(function (l) {
        var ed3 = g.edges[l.e];
        ctx.moveTo(ed3.pts[0][0] + 0.5, ed3.pts[0][1] + 0.5);
        for (var j = 1; j < ed3.pts.length; j++) ctx.lineTo(ed3.pts[j][0] + 0.5, ed3.pts[j][1] + 0.5);
      });
      ctx.stroke();
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(cn.x - 6.5, cn.y - 6.5, 14, 14);
    }
    if (this.hover >= 0 && this.hover !== cur) {
      var hn = g.nodes[this.hover];
      ctx.strokeStyle = COLOR.front;
      ctx.lineWidth = 1;
      ctx.globalAlpha = alpha * (cur >= 0 ? 0.45 : 0.9);
      ctx.strokeRect(hn.x - 6.5, hn.y - 6.5, 14, 14);
      ctx.globalAlpha = alpha;
    }
    ctx.globalAlpha = 1;

    // Status line (kept to about 40 characters; see user.styl).
    var reached = run.cum[depth];
    if (e < run.explore) {
      this.setStatus('reachability \u00b7 k = ' + depth + ' \u00b7 ' + reached +
                     (reached === 1 ? ' state' : ' states'));
    } else if (run.hit >= 0) {
      this.setStatus('k = ' + run.stop + ' \u00b7 counterexample found');
    } else {
      this.setStatus('k = ' + run.stop + ' \u00b7 fixpoint \u00b7 P holds (' + reached +
                     (reached === 1 ? ' state)' : ' states)'));
    }

    if (run.announce && (this.reduced || e >= run.traced)) {
      run.announce = false;
      var from = g.nodes[run.init];
      this.say('Re-ran from the state at row ' + (from.r + 1) + ', column ' + (from.c + 1) + ': ' +
               (run.hit >= 0
                 ? 'counterexample found at depth ' + run.stop + '; a bad state is reachable.'
                 : 'fixpoint at depth ' + run.stop + '; the property holds on all ' + reached +
                   (reached === 1 ? ' reachable state.' : ' reachable states.')));
    }
  };

  // ---------------------------------------------------------------- boot

  var active = null;

  function init() {
    var root = document.querySelector('[data-hero]');
    if (active && active.root === root) return;
    if (active) { active.destroy(); active = null; }
    var canvas = root && root.querySelector('canvas');
    if (!canvas || !canvas.getContext || !canvas.getContext('2d')) return;
    active = new Hero(root);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
  // The theme swaps `.page` with jquery-pjax; pjax events are jQuery events.
  if (window.jQuery) window.jQuery(document).on('pjax:end', init);
})();
