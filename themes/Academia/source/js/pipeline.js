/*
 * Software page figure: crisp's pipeline, RTL -> automaton -> SMT solver.
 *
 * Stage 1 draws a small sequential circuit with an assertion. Stage 2
 * lowers it to a transition system, outlines the cone of influence and
 * marks a cutpoint. Stage 3 unrolls frames for the SMT solver, which ends
 * either with UNSAT (proved) or with SAT (a counterexample that is mapped
 * back to the automaton and the RTL). Runs alternate between the two.
 *
 * The run buttons (and a click on the canvas) choose a run; the result of
 * a chosen run is announced once. The figure pauses off screen, has a
 * pause button, and draws one static frame under reduced motion. The scene
 * is fixed, so a resize redraws the same moment. No dependencies; jQuery is
 * used only, if present, to re-initialise after a pjax navigation.
 */
(function () {
  'use strict';

  var COLOR = {
    panel: '#fafbfb', border: '#eceef0', wire: '#a3aab0', faint: '#d5d9dc',
    ink: '#5c6266', fill: '#ffffff', blue: '#096494', red: '#c62641'
  };
  var FONT = 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';
  var TIME = { intro: 400, fade: 600, hold: 2600 };

  // Scene, in content units (0..100 on both axes of each panel).
  var RTL = {
    regs: [[16, 28], [16, 72], [84, 50]],
    gate: [52, 50],
    wires: [
      [[23, 28], [36, 28], [36, 44], [45, 44]],
      [[23, 72], [36, 72], [36, 56], [45, 56]],
      [[59, 50], [77, 50]],
      [[2, 72], [9, 72]]
    ],
    loop: [[91, 50], [97, 50], [97, 94], [4, 94], [4, 28], [9, 28]]   // r2 -> r0
  };
  var AUTO = {
    states: [[10, 30], [36, 30], [62, 30], [90, 30], [36, 72], [62, 72], [90, 72]],
    edges: [[0, 1], [1, 2], [2, 3], [1, 4], [4, 5], [5, 2]],
    bug: [5, 6],                      // only present in the counterexample run
    init: 0, bad: 6, outside: 3,      // s3 lies outside the cone of influence
    coi: [[3, 18], [74, 18], [74, 58], [98, 58], [98, 86], [3, 86], [3, 18]],
    cut: 5,                           // index of the cut edge (5 -> 2)
    trace: [[0, 1], [1, 4], [4, 5], [5, 6]],
    holds: [0, 1, 2, 4, 5]
  };
  var CLAUSES = [[10, 6, 13, 8, 11], [7, 12, 9, 13, 6], [12, 8, 6, 10, 13], [8, 13, 11, 7, 9], [11, 7, 12, 9, 8]];

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function unit(v) { return clamp(v, 0, 1); }
  function ease(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }

  // A counterexample run is a base-case search that hits SAT at depth 4.
  // A proved run is k-induction with k = 3: the base case (depths 0..2 from
  // the initial state) and the inductive step (P assumed for 3 frames from
  // an arbitrary state, checked at the next) are both UNSAT.
  function plan(mode) {
    var cex = mode === 'cex', step = cex ? 240 : 300;
    var base = cex ? 5 : 3, ind = cex ? 0 : 4;
    var t = { rtl: 0, h1: 1800, auto: 2300, h2: 4100, smt: 4600 };
    t.baseDone = t.smt + base * step + 200;
    t.result = cex ? t.baseDone + 100 : t.baseDone + ind * step + 300;
    t.traced = t.result + (cex ? 900 : 500);
    t.end = t.traced + TIME.hold;
    return { mode: mode, cex: cex, base: base, ind: ind, step: step, t: t };
  }

  function layout(w, h) {
    var top = 20, gap = Math.max(16, Math.round(w * 0.045));
    var pw = (w - 2 * gap) / 3, ph = h - top - 2, panels = [];
    for (var i = 0; i < 3; i++) {
      var x = Math.round(i * (pw + gap)), cw = Math.min(pw - 8, ph * 1.5), ch = ph - 10;
      panels.push({ x: x, y: top, w: Math.min(Math.floor(pw), w - x), h: ph,
                    cx: x + (pw - cw) / 2, cy: top + 5, cw: cw, ch: ch });
    }
    return { w: w, h: h, panels: panels, k: Math.min(panels[0].cw, panels[0].ch) / 100 };
  }

  function at(p, u) { return [Math.round(p.cx + u[0] * p.cw / 100), Math.round(p.cy + u[1] * p.ch / 100)]; }
  function pts(p, list) { return list.map(function (u) { return at(p, u); }); }
  function length(list) {
    var n = 0;
    for (var i = 1; i < list.length; i++) n += Math.abs(list[i][0] - list[i - 1][0]) + Math.abs(list[i][1] - list[i - 1][1]);
    return n;
  }

  // Stroke the first fraction p of an orthogonal polyline; return its head.
  function path(ctx, list, p) {
    var left = length(list) * p, x = list[0][0], y = list[0][1];
    ctx.beginPath();
    ctx.moveTo(x + 0.5, y + 0.5);
    for (var i = 1; i < list.length && left > 0; i++) {
      var dx = list[i][0] - list[i - 1][0], dy = list[i][1] - list[i - 1][1];
      var seg = Math.abs(dx) + Math.abs(dy), f = seg ? Math.min(1, left / seg) : 1;
      x = list[i - 1][0] + dx * f;
      y = list[i - 1][1] + dy * f;
      ctx.lineTo(x + 0.5, y + 0.5);
      left -= seg;
    }
    ctx.stroke();
    return [x, y];
  }

  // ---------------------------------------------------------------- figure

  function Pipeline(root) {
    var self = this;
    this.root = root;
    this.canvas = root.querySelector('canvas');
    this.ctx = this.canvas.getContext('2d');
    this.status = root.querySelector('.hero-status');
    this.toggle = root.querySelector('.hero-toggle');
    this.live = root.querySelector('.hero-live');
    this.modes = [].slice.call(root.querySelectorAll('[data-mode]'));
    this.mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    this.reduced = !!(this.mq && this.mq.matches);
    this.paused = false;
    this.visible = true;
    this.clock = 0;
    this.last = 0;
    this.raf = 0;
    this.statusText = '';
    this.run = plan('proved');
    this.runStart = 0;

    this.onFrame = function (now) { self.frame(now); };
    this.onMotion = function () { self.reduced = self.mq.matches; self.syncControls(); self.kick(); };
    this.onToggle = function () { self.paused = !self.paused; self.syncControls(); self.kick(); };
    this.onMode = function (ev) { self.choose(ev.currentTarget.getAttribute('data-mode')); };
    this.onCanvas = function () { self.choose(self.run.cex ? 'proved' : 'cex'); };

    this.canvas.addEventListener('click', this.onCanvas);
    if (this.toggle) this.toggle.addEventListener('click', this.onToggle);
    this.modes.forEach(function (b) { b.addEventListener('click', self.onMode); });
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
    this.syncControls();
    this.resize();
    this.kick();
  }

  Pipeline.prototype.destroy = function () {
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

  // Start the chosen run now (no fade-in); announce its result once.
  Pipeline.prototype.choose = function (mode) {
    this.run = plan(mode === 'cex' ? 'cex' : 'proved');
    this.run.announce = true;
    this.runStart = this.clock - TIME.intro;
    this.paused = false;
    this.syncControls();
    this.kick();
  };

  Pipeline.prototype.syncControls = function () {
    var cex = this.run.cex;
    this.modes.forEach(function (b) {
      b.setAttribute('aria-pressed', (b.getAttribute('data-mode') === 'cex') === cex ? 'true' : 'false');
    });
    if (!this.toggle) return;
    this.toggle.hidden = this.reduced;
    this.toggle.setAttribute('aria-pressed', this.paused ? 'true' : 'false');
    var icon = this.toggle.querySelector('i');
    if (icon) icon.className = this.paused ? 'fas fa-play' : 'fas fa-pause';
  };

  Pipeline.prototype.resize = function () {
    var w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h || (this.L && w === this.L.w && h === this.L.h)) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.L = layout(w, h);
    if (!this.raf) this.draw();          // same moment, new size
  };

  Pipeline.prototype.kick = function () {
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

  Pipeline.prototype.frame = function (now) {
    this.raf = 0;
    if (!this.canvas.isConnected) { this.destroy(); return; }
    this.clock += this.last ? Math.min(now - this.last, 64) : 16;
    this.last = now;
    if (this.clock - this.runStart - TIME.intro >= this.run.t.end + TIME.fade) {
      this.run = plan(this.run.cex ? 'proved' : 'cex');      // alternate
      this.runStart = this.clock;
      this.syncControls();
    }
    this.draw();
    if (!this.paused && this.visible && !this.reduced) this.raf = requestAnimationFrame(this.onFrame);
  };

  Pipeline.prototype.say = function (text) {
    if (this.live) this.live.textContent = this.live.textContent === text ? text + '\u00a0' : text;
  };

  Pipeline.prototype.setStatus = function (text) {
    if (text === this.statusText || !this.status) return;
    this.statusText = text;
    this.status.textContent = text;
  };

  Pipeline.prototype.draw = function () {
    var L = this.L, ctx = this.ctx, run = this.run, t = run.t;
    if (!L) return;
    var r = this.reduced ? t.traced : this.clock - this.runStart - TIME.intro;
    var alpha = 1;
    if (!this.reduced) {
      if (r < 0) alpha = ease(unit((r + TIME.intro) / TIME.intro));
      else if (r > t.end) alpha = 1 - ease(unit((r - t.end) / TIME.fade));
    }
    r = Math.max(0, r);
    var stage = r < t.auto ? 0 : (r < t.smt ? 1 : 2);
    var P = L.panels, k = L.k;

    ctx.clearRect(0, 0, L.w, L.h);
    ctx.globalAlpha = alpha;
    ctx.lineWidth = 1;
    ctx.font = '600 11px ' + FONT;
    ctx.textBaseline = 'alphabetic';

    // Panels, labels, and the hand-off wires between them.
    [['RTL'], ['automaton', 'autom.'], ['SMT solver', 'SMT']].forEach(function (names, i) {
      var p = P[i], label = names[0];
      var room = Math.min(p.w, L.w - p.x) - 3;                  // keep clear of the edge
      for (var n = 0; n < names.length && ctx.measureText(names[n]).width > room; n++) label = names[Math.min(n + 1, names.length - 1)];
      ctx.fillStyle = COLOR.panel;
      ctx.fillRect(p.x, p.y, p.w, p.h);
      ctx.strokeStyle = i === stage ? COLOR.blue : COLOR.border;
      ctx.strokeRect(p.x + 0.5, p.y + 0.5, p.w - 1, p.h - 1);
      ctx.fillStyle = i === stage ? COLOR.blue : COLOR.ink;
      ctx.fillText(label, p.x, 13);
    });
    [[t.h1, t.auto], [t.h2, t.smt]].forEach(function (span, i) {
      var a = P[i], b = P[i + 1], y = Math.round(a.y + a.h / 2);
      var line = [[a.x + a.w, y], [b.x - 4, y]];
      ctx.strokeStyle = COLOR.wire;
      path(ctx, line, 1);
      ctx.fillStyle = COLOR.wire;
      ctx.beginPath();
      ctx.moveTo(b.x - 1, y + 0.5);
      ctx.lineTo(b.x - 5, y - 3);
      ctx.lineTo(b.x - 5, y + 4);
      ctx.fill();
      var f = (r - span[0]) / (span[1] - span[0]);
      if (f > 0 && f < 1) {
        var x = line[0][0] + (line[1][0] - line[0][0]) * ease(f);
        ctx.fillStyle = COLOR.blue;
        ctx.fillRect(Math.round(x) - 2, y - 2, 5, 5);
      }
    });

    this.drawRTL(P[0], k, r, t);
    this.drawAutomaton(P[1], r, t);
    this.drawSMT(P[2], r);
    ctx.globalAlpha = 1;

    // Status line (at most about 40 characters; see user.styl).
    var text;
    if (r < t.auto) text = '1/3 RTL \u00b7 design + assertion';
    else if (r < t.smt) text = '2/3 automaton \u00b7 COI + cutpoint';
    else if (r < t.result && (run.cex || r < t.baseDone)) {
      text = '3/3 SMT \u00b7 base case, k = ' + Math.min(run.base - 1, Math.floor((r - t.smt) / run.step));
    } else if (r < t.result) text = '3/3 SMT \u00b7 inductive step, k = ' + (run.ind - 1);
    else if (run.cex) text = 'SAT \u00b7 counterexample at k = ' + (run.base - 1) + ' \u2192 RTL';
    else text = 'base + step UNSAT \u00b7 proved (unbounded)';
    this.setStatus(text);

    if (run.announce && (this.reduced || r >= t.traced)) {
      run.announce = false;
      this.say(run.cex
        ? 'Counterexample run: the base-case search returns SAT at depth ' + (run.base - 1) +
          ', and the trace is mapped back to the automaton and the RTL.'
        : 'Proved run by ' + (run.ind - 1) + '-induction: the base case (depths 0 to ' + (run.base - 1) +
          ') and the inductive step are both UNSAT, so the assertion holds at every depth.');
    }
  };

  Pipeline.prototype.drawRTL = function (p, k, r, t) {
    var ctx = this.ctx, show = ease(unit(r / 300)), grow = ease(unit(r / 900));
    var rw = Math.round(clamp(14 * k, 8, 18)), rh = Math.round(clamp(18 * k, 10, 24));
    var wires = RTL.wires.map(function (w) { return pts(p, w); });
    var loop = pts(p, RTL.loop);

    ctx.strokeStyle = COLOR.wire;
    wires.forEach(function (w) { path(ctx, w, grow); });
    path(ctx, loop, grow);

    ctx.save();
    ctx.globalAlpha *= show;
    RTL.regs.forEach(function (u) {                     // registers with a clock notch
      var c = at(p, u), x = c[0] - (rw >> 1), y = c[1] - (rh >> 1);
      ctx.fillStyle = COLOR.fill;
      ctx.fillRect(x, y, rw, rh);
      ctx.strokeStyle = COLOR.ink;
      ctx.strokeRect(x + 0.5, y + 0.5, rw - 1, rh - 1);
      ctx.beginPath();
      ctx.moveTo(x + 0.5, y + rh - 6.5);
      ctx.lineTo(x + 4.5, y + rh - 3.5);
      ctx.lineTo(x + 0.5, y + rh - 0.5);
      ctx.stroke();
    });
    var g = at(p, RTL.gate), gw = rw, gh = rh;           // AND gate
    ctx.fillStyle = COLOR.fill;
    ctx.beginPath();
    ctx.moveTo(g[0] - gw / 2 + 0.5, g[1] - gh / 2 + 0.5);
    ctx.lineTo(g[0] + 0.5, g[1] - gh / 2 + 0.5);
    ctx.arc(g[0] + 0.5, g[1] + 0.5, gh / 2, -Math.PI / 2, Math.PI / 2);
    ctx.lineTo(g[0] - gw / 2 + 0.5, g[1] + gh / 2 + 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // The assertion, attached to the output register.
    var tag = unit((r - 900) / 300);
    if (tag > 0) {
      var o = at(p, RTL.regs[2]), label = p.cw > 120 ? 'assert P' : 'P';
      ctx.save();
      ctx.globalAlpha *= tag;
      ctx.font = '600 11px ' + FONT;
      var tw = Math.ceil(ctx.measureText(label).width) + 8, ty = o[1] - (rh >> 1) - 18;
      var tx = Math.round(clamp(o[0] - tw / 2, p.x + 2, p.x + p.w - tw - 2));
      ctx.fillStyle = COLOR.fill;
      ctx.fillRect(tx, ty, tw, 14);
      ctx.strokeStyle = COLOR.ink;
      ctx.strokeRect(tx + 0.5, ty + 0.5, tw - 1, 13);
      ctx.fillStyle = COLOR.ink;
      ctx.fillText(label, tx + 4, ty + 11);
      ctx.restore();
    }

    // Signals while the design is being read.
    if (r > 1000 && r < t.auto) {
      var phase = ((r - 1000) / 700) % 1;
      ctx.fillStyle = COLOR.blue;
      wires.concat([loop]).forEach(function (w) {
        var c = this.pointOn(w, phase);
        ctx.fillRect(Math.round(c[0]) - 1, Math.round(c[1]) - 1, 3, 3);
      }, this);
    }

    // A counterexample is mapped back onto the feedback loop.
    if (this.run.cex) {
      var back = unit((r - t.result - 600) / 300);
      if (back > 0) {
        ctx.strokeStyle = COLOR.red;
        ctx.lineWidth = 2;
        path(ctx, loop, ease(back));
        ctx.lineWidth = 1;
      }
    }
  };

  Pipeline.prototype.pointOn = function (list, f) {
    var left = length(list) * f;
    for (var i = 1; i < list.length; i++) {
      var dx = list[i][0] - list[i - 1][0], dy = list[i][1] - list[i - 1][1], seg = Math.abs(dx) + Math.abs(dy);
      if (left <= seg && seg) return [list[i - 1][0] + dx * left / seg, list[i - 1][1] + dy * left / seg];
      left -= seg;
    }
    return list[list.length - 1];
  };

  Pipeline.prototype.drawAutomaton = function (p, r, t) {
    var ctx = this.ctx, run = this.run, a = r - t.auto;
    if (a <= 0) return;
    var S = AUTO.states.map(function (u) { return at(p, u); });
    var edges = AUTO.edges.concat(run.cex ? [AUTO.bug] : []);
    var grow = ease(unit((a - 600) / 500)), coi = ease(unit((a - 1100) / 400));
    var dim = 1 - 0.6 * coi;                                     // fade outside the cone

    edges.forEach(function (e, i) {
      ctx.save();
      ctx.strokeStyle = (run.cex && e === AUTO.bug) ? COLOR.ink : COLOR.wire;
      if (e[1] === AUTO.outside) ctx.globalAlpha *= dim;
      path(ctx, [S[e[0]], S[e[1]]], grow);
      ctx.restore();
      if (i === AUTO.cut && a > 1500) {                          // cutpoint: two ticks
        var m = [(S[e[0]][0] + S[e[1]][0]) >> 1, (S[e[0]][1] + S[e[1]][1]) >> 1];
        ctx.save();
        ctx.strokeStyle = COLOR.blue;
        ctx.globalAlpha *= unit((a - 1500) / 300);
        ctx.beginPath();
        ctx.moveTo(m[0] - 4, m[1] - 2.5); ctx.lineTo(m[0] + 5, m[1] - 2.5);
        ctx.moveTo(m[0] - 4, m[1] + 2.5); ctx.lineTo(m[0] + 5, m[1] + 2.5);
        ctx.stroke();
        ctx.restore();
      }
    });

    if (coi > 0) {                                               // cone of influence
      ctx.save();
      ctx.strokeStyle = COLOR.blue;
      ctx.setLineDash([3, 3]);
      ctx.globalAlpha *= 0.7;
      path(ctx, pts(p, AUTO.coi), coi);
      ctx.restore();
    }

    // Result fed back: invariant states (proved) or the trace (counterexample).
    var fed = unit((r - t.result) / (run.cex ? 600 : 500));
    var mark = {};
    if (fed > 0 && run.cex) {
      ctx.strokeStyle = COLOR.red;
      ctx.lineWidth = 2;
      var n = AUTO.trace.length, done = fed * n;
      AUTO.trace.forEach(function (e, i) {
        if (done <= i) return;
        path(ctx, [S[e[0]], S[e[1]]], ease(Math.min(1, done - i)));
        mark[e[0]] = COLOR.red;
        if (done - i >= 1) mark[e[1]] = COLOR.red;
      });
      ctx.lineWidth = 1;
    } else if (fed > 0) {
      AUTO.holds.forEach(function (s, i) { if (fed * AUTO.holds.length > i) mark[s] = COLOR.blue; });
    }

    S.forEach(function (c, i) {
      var show = ease(unit((a - i * 60) / 200));
      if (!show) return;
      ctx.save();
      ctx.globalAlpha *= show * (i === AUTO.outside ? dim : 1);
      ctx.fillStyle = mark[i] || COLOR.fill;
      ctx.fillRect(c[0] - 3, c[1] - 3, 7, 7);
      ctx.strokeStyle = mark[i] || COLOR.ink;
      ctx.strokeRect(c[0] - 2.5, c[1] - 2.5, 6, 6);
      if (i === AUTO.init) { ctx.strokeStyle = COLOR.ink; ctx.strokeRect(c[0] - 5.5, c[1] - 5.5, 12, 12); }
      if (i === AUTO.bad) { ctx.strokeStyle = COLOR.red; ctx.strokeRect(c[0] - 5.5, c[1] - 5.5, 12, 12); }
      ctx.restore();
    });
  };

  Pipeline.prototype.drawSMT = function (p, r) {
    var ctx = this.ctx, run = this.run, t = run.t;
    if (r <= t.smt) return;
    var rows = [{ label: 'base', top: 8, from: t.smt, frames: run.base, done: t.baseDone, init: true }];
    if (!run.cex) rows.push({ label: 'step', top: 46, from: t.baseDone, frames: run.ind, done: t.result, init: false });
    rows.forEach(function (row) { this.drawRow(p, r, row); }, this);

    if (r < t.result) return;
    var res = unit((r - t.result) / 300), label = run.cex ? 'SAT' : 'UNSAT';
    var color = run.cex ? COLOR.red : COLOR.blue, y = at(p, [0, 96])[1];
    ctx.save();
    ctx.globalAlpha *= res;
    ctx.font = '700 11px ' + FONT;
    ctx.fillStyle = color;
    var tw = ctx.measureText(label).width, mid = at(p, [55, 0])[0];
    ctx.fillText(label, Math.round(clamp(mid - tw / 2, p.x + 2, p.x + p.w - tw - 2)), y);
    ctx.restore();
  };

  // One unrolling: a start marker (the initial state, or a dashed arbitrary
  // state for the inductive step), a rail with one tick per frame, and clause
  // bars. A finished UNSAT row is bracketed in blue; a SAT row ends in red.
  Pipeline.prototype.drawRow = function (p, r, row) {
    var ctx = this.ctx, run = this.run, s = r - row.from;
    if (s <= 0) return;
    var rail = at(p, [0, row.top + 6])[1], start = at(p, [6, row.top + 6]);
    var cols = [], shown = Math.min(row.frames, Math.floor(s / run.step) + 1), done = r >= row.done;
    for (var f = 0; f < row.frames; f++) cols.push(at(p, [20 + f * 17, 0])[0]);
    var barW = function (len, g) { return Math.max(2, Math.round(len * p.cw / 100 * g * 0.8)); };
    var lastX = cols[row.frames - 1] + barW(13, 1);

    ctx.save();
    ctx.globalAlpha *= unit(s / 200);
    if (row.init) {
      ctx.fillStyle = COLOR.ink;
      ctx.fillRect(start[0] - 2, start[1] - 2, 5, 5);
      ctx.strokeStyle = COLOR.ink;
      ctx.strokeRect(start[0] - 4.5, start[1] - 4.5, 10, 10);
    } else {
      ctx.strokeStyle = COLOR.ink;
      ctx.setLineDash([2, 2]);
      ctx.strokeRect(start[0] - 3.5, start[1] - 3.5, 8, 8);
      ctx.setLineDash([]);
    }
    if (p.cw > 150) {
      ctx.font = '600 11px ' + FONT;
      ctx.fillStyle = COLOR.ink;
      ctx.fillText(row.label, start[0] - 4, at(p, [0, row.top])[1] + 2);
    }
    ctx.restore();

    ctx.strokeStyle = COLOR.wire;
    path(ctx, [[start[0] + 6, rail], [cols[shown - 1] + 6, rail]], 1);
    for (f = 0; f < shown; f++) {
      var g = ease(unit((s - f * run.step) / (run.step * 0.8)));
      var checkFrame = !row.init && f === row.frames - 1;     // the step checks P here
      var newest = f === shown - 1 && !done;
      var failed = run.cex && done && f === row.frames - 1;
      ctx.fillStyle = failed ? COLOR.red : (newest ? COLOR.blue : (checkFrame ? COLOR.ink : COLOR.wire));
      ctx.fillRect(cols[f], rail - 3, 1, 7);
      if (!row.init && !checkFrame) {                         // P assumed on this frame
        ctx.fillStyle = COLOR.blue;
        ctx.fillRect(cols[f] - 1, rail - 6, 3, 3);
        ctx.fillStyle = newest ? COLOR.blue : COLOR.wire;
      }
      for (var i = 0; i < 3; i++) {
        ctx.fillStyle = failed ? COLOR.red : (newest ? COLOR.blue : (checkFrame ? COLOR.ink : COLOR.wire));
        ctx.fillRect(cols[f], at(p, [0, row.top + 12 + i * 6])[1], barW(CLAUSES[f][i], g), 2);
      }
    }

    if (!done) return;
    var b = ease(unit((r - row.done) / 300)), y = at(p, [0, row.top + 31])[1];
    ctx.save();
    ctx.strokeStyle = run.cex ? COLOR.red : COLOR.blue;
    ctx.globalAlpha *= b;
    if (run.cex) path(ctx, [[lastX + 2, rail - 4], [lastX + 2, y]], b);
    else path(ctx, [[cols[0], y - 4], [cols[0], y], [lastX, y], [lastX, y - 4]], b);
    ctx.restore();
  };

  // ---------------------------------------------------------------- boot

  var active = null;

  function init() {
    var root = document.querySelector('[data-pipeline]');
    if (active && active.root === root) return;
    if (active) { active.destroy(); active = null; }
    var canvas = root && root.querySelector('canvas');
    if (!canvas || !canvas.getContext || !canvas.getContext('2d')) return;
    active = new Pipeline(root);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
  if (window.jQuery) window.jQuery(document).on('pjax:end', init);
})();
