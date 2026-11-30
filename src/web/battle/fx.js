/* 对战演出（漫画格斗风）。
   - 15 张牌各有专属招式演出：FX.skill(id, o)
   - 招式特写（漫画斜格 + 链式加成盖章）：FX.cutin(o)
   - 开场/回合/KO 播报：FX.announce；五连加强特写；传说全屏演出：FX.legend
   - 画布粒子、拟声字、伤害数字、震屏、闪白、集中线、WebAudio 合成音效
   所有时长都除以 FX.speed（加速观战）。 */
(function () {
  const COLORS = { zhi: '#ff3d3d', ao: '#2f9bff', sa: '#ff5fa8' };
  const ALT = { zhi: '#ffc23d', ao: '#c9ecff', sa: '#ffd1ea' };
  const NAME = { zhi: '直球', ao: '傲娇', sa: '撒娇' };
  const INK = '#1b1420';
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const FX = { speed: 1 };
  const wait = ms => new Promise(r => setTimeout(r, ms / FX.speed));
  const anim = (node, kf, o) => node.animate(kf, Object.assign({}, o, { duration: (o.duration || 300) / FX.speed, delay: (o.delay || 0) / FX.speed }));
  const rnd = (a, b) => a + Math.random() * (b - a);

  /* ---------- 画布粒子（实色 + 墨线，亮背景上也清楚） ---------- */
  let cv, cx, W, H, P = [], R = [], S = [];
  function size() {
    const dpr = Math.min(2, devicePixelRatio || 1);
    W = innerWidth; H = innerHeight;
    cv.width = W * dpr; cv.height = H * dpr; cx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function pHeart(x, y, s) {
    cx.beginPath(); cx.moveTo(x, y + s * .3);
    cx.bezierCurveTo(x, y, x - s, y, x - s, y + s * .35); cx.bezierCurveTo(x - s, y + s * .8, x, y + s * 1.05, x, y + s * 1.3);
    cx.bezierCurveTo(x, y + s * 1.05, x + s, y + s * .8, x + s, y + s * .35); cx.bezierCurveTo(x + s, y, x, y, x, y + s * .3);
  }
  function pShard(x, y, s, rot) {
    cx.save(); cx.translate(x, y); cx.rotate(rot); cx.beginPath();
    cx.moveTo(0, -s * 1.8); cx.lineTo(s * .6, 0); cx.lineTo(0, s * 1.8); cx.lineTo(-s * .6, 0); cx.closePath(); cx.restore();
  }
  function pStar(x, y, s, rot) {
    cx.save(); cx.translate(x, y); cx.rotate(rot); cx.beginPath();
    for (let i = 0; i < 8; i++) { const r = i % 2 ? s * .45 : s * 1.4, a = i * Math.PI / 4; cx.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    cx.closePath(); cx.restore();
  }
  function loop() {
    cx.clearRect(0, 0, W, H);
    P = P.filter(p => p.l > 0);
    cx.lineJoin = 'round';
    for (const p of P) {
      if (p.tx != null) { p.vx += (p.tx - p.x) * p.home; p.vy += (p.ty - p.y) * p.home; }
      p.x += p.vx * FX.speed; p.y += p.vy * FX.speed; p.vx *= p.f; p.vy = p.vy * p.f + p.g; p.l -= FX.speed; p.r += p.vr;
      cx.globalAlpha = Math.max(0, Math.min(1, p.l / p.m * 1.6));
      cx.fillStyle = p.c; cx.strokeStyle = INK; cx.lineWidth = p.s > 3.2 ? 2 : 1;
      if (p.k === 'heart') pHeart(p.x, p.y - p.s, p.s * 1.5);
      else if (p.k === 'shard') pShard(p.x, p.y, p.s, p.r);
      else if (p.k === 'star') pStar(p.x, p.y, p.s, p.r);
      else if (p.k === 'line') { cx.beginPath(); cx.moveTo(p.x, p.y); cx.lineTo(p.x - p.vx * 3, p.y - p.vy * 3); cx.strokeStyle = p.c; cx.lineWidth = p.s; cx.lineCap = 'round'; cx.stroke(); continue; }
      else { cx.beginPath(); cx.arc(p.x, p.y, p.s, 0, 7); }
      cx.fill(); if (p.s > 2.2) cx.stroke();
    }
    R = R.filter(r => r.r < r.max);
    for (const r of R) {
      r.r += ((r.max - r.r) * .14 + 2) * FX.speed; const k = 1 - r.r / r.max; cx.globalAlpha = Math.min(1, k * 2);
      cx.beginPath(); cx.arc(r.x, r.y, r.r, 0, 7);
      cx.strokeStyle = INK; cx.lineWidth = r.w * k + 5; cx.stroke();
      cx.strokeStyle = r.c; cx.lineWidth = r.w * k + 1; cx.stroke();
    }
    S = S.filter(s => s.l > 0);
    for (const s of S) {
      s.l -= FX.speed; const k = Math.max(0, s.l / s.m); cx.globalAlpha = k; cx.lineCap = 'round';
      cx.beginPath(); cx.moveTo(s.x1, s.y1); cx.lineTo(s.x2, s.y2);
      cx.strokeStyle = INK; cx.lineWidth = s.w * k + 6; cx.stroke();
      cx.strokeStyle = s.c; cx.lineWidth = s.w * k; cx.stroke();
    }
    cx.globalAlpha = 1;
    requestAnimationFrame(loop);
  }
  const N = n => Math.round(reduce ? n * .3 : n);
  function burst(x, y, o) {
    const { color, n = 60, speed = 6, size = 4, life = 60, kind = 'dot', dir = null, spread = Math.PI * 2, grav = 0, fric = .95 } = o;
    for (let i = 0; i < N(n); i++) {
      const a = dir == null ? Math.random() * Math.PI * 2 : dir + (Math.random() - .5) * spread, v = speed * (.3 + Math.random());
      P.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, l: life * (.6 + Math.random() * .6), m: life, s: size * (.5 + Math.random()), c: Array.isArray(color) ? color[i % color.length] : color, k: kind, g: grav, f: fric, r: Math.random() * 6, vr: (Math.random() - .5) * .3 });
    }
  }
  const ring = (x, y, c, max = 260, w = 10) => R.push({ x, y, r: 10, max, c, w });
  function homing(a, b, o) {
    const { color, n = 40, size = 5, kind = 'heart', life = 70, home = .012, spread = 60 } = o;
    for (let i = 0; i < N(n); i++) {
      const ang = Math.random() * Math.PI * 2, v = 3 + Math.random() * 6;
      P.push({ x: a.x, y: a.y, vx: Math.cos(ang) * v, vy: Math.sin(ang) * v, tx: b.x + (Math.random() - .5) * spread, ty: b.y + (Math.random() - .5) * spread, home: home * (.7 + Math.random() * .6), l: life * (.8 + Math.random() * .4), m: life, s: size * (.6 + Math.random() * .8), c: Array.isArray(color) ? color[i % color.length] : color, k: kind, g: 0, f: .9, r: Math.random() * 6, vr: (Math.random() - .5) * .2 });
    }
  }
  function streak(a, b, c, w = 14, life = 18) { S.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, c, w, l: life, m: life }); }
  function wind(dir, color, n = 80) { // 横扫全屏的风雪/速度粒子
    for (let i = 0; i < N(n); i++) P.push({ x: dir > 0 ? rnd(-200, W * .3) : rnd(W * .7, W + 200), y: rnd(0, H), vx: dir * rnd(18, 34), vy: rnd(-2, 3), l: 50, m: 50, s: rnd(2, 5), c: Array.isArray(color) ? color[i % color.length] : color, k: i % 3 ? 'line' : 'shard', g: 0, f: 1, r: rnd(0, 6), vr: .3 });
  }

  /* ---------- DOM 小工具 ---------- */
  const el = (cls, html = '', parent = document.body) => { const d = document.createElement('div'); d.className = cls; d.innerHTML = html; parent.appendChild(d); return d; };
  const center = node => { const b = node.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2, b }; };
  const SH = {
    heart: 'M50 90 C8 58 0 36 14 20 C27 6 45 11 50 28 C55 11 73 6 86 20 C100 36 92 58 50 90Z',
    star: 'M50 2 L61 38 L98 50 L61 62 L50 98 L39 62 L2 50 L39 38Z',
    shard: 'M50 0 L74 50 L50 100 L26 50Z',
    tear: 'M50 4 C50 4 18 48 18 68 A32 32 0 0 0 82 68 C82 48 50 4 50 4Z',
    bolt: 'M60 0 L16 56 L44 56 L32 100 L84 38 L54 38Z',
    cross: 'M18 4 L50 36 L82 4 L96 18 L64 50 L96 82 L82 96 L50 64 L18 96 L4 82 L36 50 L4 18Z',
    arrow: 'M2 36 L58 36 L58 12 L98 50 L58 88 L58 64 L2 64Z',
    pow: 'M50 0 L60 26 L84 10 L76 36 L100 40 L80 56 L96 78 L70 74 L66 100 L50 80 L34 100 L30 74 L4 78 L20 56 L0 40 L24 36 L16 10 L40 26Z',
    cres: 'M10 90 C10 30 50 4 96 6 C60 20 40 50 44 96Z',
    pillar: 'M20 100 L30 30 L50 0 L72 34 L82 100Z',
  };
  function svg(name, sz, fill, o = {}) {
    const sw = o.sw == null ? 6 : o.sw;
    let inner = `<path d="${SH[name]}" fill="${fill}" stroke="${INK}" stroke-width="${sw}" stroke-linejoin="round"/>`;
    if (name === 'ball') inner = `<circle cx="50" cy="50" r="44" fill="${fill}" stroke="${INK}" stroke-width="6"/><path d="M22 18 C40 36 40 64 22 82 M78 18 C60 36 60 64 78 82" fill="none" stroke="#ff3d3d" stroke-width="5" stroke-linecap="round"/>`;
    if (name === 'snow') inner = [0, 60, 120].map(a => `<g transform="rotate(${a} 50 50)"><path d="M50 4 V96 M50 20 L38 8 M50 20 L62 8 M50 80 L38 92 M50 80 L62 92" fill="none" stroke="${INK}" stroke-width="13" stroke-linecap="round"/><path d="M50 4 V96 M50 20 L38 8 M50 20 L62 8 M50 80 L38 92 M50 80 L62 92" fill="none" stroke="${fill}" stroke-width="6" stroke-linecap="round"/></g>`).join('');
    if (name === 'heartline') inner = `<path d="${SH.heart}" fill="none" stroke="${INK}" stroke-width="13" stroke-linejoin="round"/><path d="${SH.heart}" fill="none" stroke="${fill}" stroke-width="7" stroke-linejoin="round"/>`;
    return `<svg width="${sz}" height="${sz}" viewBox="-6 -6 112 112" style="display:block;overflow:visible">${inner}</svg>`;
  }
  const tf = (x, y, r = 0, s = 1) => `translate(${x}px,${y}px) translate(-50%,-50%) rotate(${r}deg) scale(${s})`;
  function obj(html, x, y, r = 0, s = 1) { const d = el('fx-obj', html); d.style.transform = tf(x, y, r, s); return d; }
  /** 沿一串点飞行。pts: [{x,y}]；opts: dur, r0, r1, s0, s1, ease, keep */
  function fly(node, pts, o = {}) {
    const { dur = 400, r0 = 0, r1 = 0, s0 = 1, s1 = 1, ease = 'linear', keep = false } = o, n = pts.length - 1;
    const kf = pts.map((p, i) => ({ transform: tf(p.x, p.y, r0 + (r1 - r0) * i / n, s0 + (s1 - s0) * i / n) }));
    const an = anim(node, kf, { duration: dur, easing: ease, fill: 'forwards' });
    return an.finished.then(() => { if (!keep) node.remove(); }).catch(() => {});
  }
  function arc(a, b, h, n = 12) { const out = []; for (let i = 0; i <= n; i++) { const t = i / n; out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t - Math.sin(t * Math.PI) * h }); } return out; }
  const line = (a, b) => [a, b];
  function pop(node, x, y, o = {}) { // 原地弹出再消失
    const { dur = 500, s = 1, r = 0, hold = .6 } = o;
    return anim(node, [{ transform: tf(x, y, r - 20, s * .1), opacity: 0 }, { transform: tf(x, y, r + 6, s * 1.25), opacity: 1, offset: .2 }, { transform: tf(x, y, r, s), opacity: 1, offset: .35 }, { transform: tf(x, y, r, s), opacity: 1, offset: hold }, { transform: tf(x, y, r, s * 1.3), opacity: 0 }], { duration: dur, fill: 'forwards' }).finished.then(() => node.remove()).catch(() => {});
  }
  function shake(power = .3) {
    if (reduce) return;
    const app = document.getElementById('app');
    const amp = 4 + power * 18, dur = 300 + power * 500;
    const kf = []; for (let i = 0; i < 9; i++) kf.push({ transform: `translate(${(Math.random() - .5) * amp * 2}px,${(Math.random() - .5) * amp * 2}px) rotate(${(Math.random() - .5) * power * 1.5}deg)` });
    kf.push({ transform: 'none' });
    anim(app, kf, { duration: dur, easing: 'linear' });
  }
  function flash(color = '#fff', ms = 220, op = .8) {
    const f = el('fx-flash'); f.style.background = color;
    anim(f, [{ opacity: op }, { opacity: 0 }], { duration: ms, easing: 'ease-out' }).onfinish = () => f.remove();
  }
  /** 漫画拟声字 */
  function sfx(text, x, y, color, o = {}) {
    const { size = 1, rot = rnd(-14, 10), dur = 900 } = o;
    const d = el('fx-sfx', text); d.style.setProperty('--c', color); d.style.left = '0'; d.style.top = '0';
    x = Math.max(W * .12, Math.min(W * .88, x)); y = Math.max(H * .16, Math.min(H * .72, y));
    pop(d, x, y, { dur, s: size, r: rot, hold: .7 });
  }
  function popNum(x, y, text, color, { big = false, cls = '', dx = 0 } = {}) {
    const d = el('fx-num ' + cls + (big ? ' big' : ''), text); d.style.left = x + 'px'; d.style.top = y + 'px';
    d.style.setProperty('--c', color); d.style.setProperty('--fx', dx + 'px');
    setTimeout(() => d.remove(), 1700 / FX.speed);
  }
  function speedlines(ms = 500, angle = 0) { const d = el('fx-speed'); d.style.setProperty('--a', (90 + angle) + 'deg'); setTimeout(() => d.remove(), ms / FX.speed); return d; }
  function focus(p, ms = 500) { const d = el('fx-focus'); d.style.setProperty('--x', (p.x / W * 100 * .625 + 18.75) + '%'); d.style.setProperty('--y', (p.y / H * 100 * .625 + 18.75) + '%'); setTimeout(() => d.remove(), ms / FX.speed); return d; }
  /** 通用命中：漫画爆炸星 + 粒子 + 冲击环 + 震屏 + 音效 */
  function impact(b, series, p, o = {}) {
    const c = COLORS[series], c2 = ALT[series];
    const star = obj(svg('pow', 120 + p * 220, '#fff'), b.x, b.y); pop(star, b.x, b.y, { dur: 320, r: rnd(-30, 30), hold: .5 });
    const star2 = obj(svg('pow', 70 + p * 130, o.core || c2), b.x, b.y); pop(star2, b.x, b.y, { dur: 380, r: rnd(-30, 30), hold: .55 });
    burst(b.x, b.y, { color: [c, c2, '#fff'], n: 26 + p * 110, speed: 6 + p * 12, size: 4 + p * 4, life: 34 + p * 26, kind: o.kind || 'dot', grav: .25 });
    burst(b.x, b.y, { color: INK, n: 12 + p * 24, speed: 12 + p * 16, size: 3, life: 16, kind: 'line' });
    ring(b.x, b.y, c, 110 + p * 300, 8 + p * 12);
    shake(p * (o.shake == null ? 1 : o.shake)); Sound.hit(p);
    if (p > .55) flash('#fff', 160, .55);
  }
  function tint(node, cls, ms) { if (!node) return; node.classList.add(cls); setTimeout(() => node.classList.remove(cls), ms / FX.speed); }

  /* ---------- 15 张牌的专属招式 ----------
     o = {a: 出手点, b: 命中点, me: 自己身上, dir: 1 (Kiki→右) / -1, p: 力度 0–1, toEl, selfEl}
     每个函数在「命中那一刻」resolve；命中后的受击反应、伤害数字由 battle.js 接着做。 */
  const SK = {
    // —— 直球（红）——
    async zhi1(o) { // 打直球：一记高速直线球
      Sound.whoosh(); speedlines(320);
      const ball = obj(svg('ball', 54 + o.p * 30, '#fff'), o.a.x, o.a.y);
      streak(o.a, o.b, '#fff', 10, 14); burst(o.a.x, o.a.y, { color: [COLORS.zhi, '#fff'], n: 16, speed: 6, dir: o.dir > 0 ? 0 : Math.PI, spread: 1 });
      await fly(ball, line(o.a, o.b), { dur: 230, r1: 720 * o.dir, ease: 'cubic-bezier(.5,0,1,1)' });
      impact(o.b, 'zhi', o.p); sfx('砰！', o.b.x - o.dir * 60, o.b.y - 110, COLORS.zhi, { size: .8 + o.p * .5 });
    },
    async zhi2(o) { // 当面表白：一句「喜欢你！」正面砸过去
      Sound.tone(520, 880, .18, 'square', .08);
      const t = obj(`<div style="font:400 ${44 + o.p * 40}px var(--title);color:#fff;-webkit-text-stroke:9px ${INK};paint-order:stroke fill;background:${COLORS.zhi};border:5px solid ${INK};border-radius:18px;padding:6px 20px 10px;white-space:nowrap;box-shadow:6px 6px 0 ${INK}">喜欢你！</div>`, o.a.x, o.a.y, 0, .2);
      await anim(t, [{ transform: tf(o.a.x, o.a.y, -12 * o.dir, .2) }, { transform: tf(o.a.x + o.dir * 40, o.a.y - 50, -6 * o.dir, 1.1) }], { duration: 260, fill: 'forwards', easing: 'cubic-bezier(.2,1.6,.4,1)' }).finished;
      await wait(140); Sound.whoosh();
      await fly(t, line({ x: o.a.x + o.dir * 40, y: o.a.y - 50 }, o.b), { dur: 240, r0: -6 * o.dir, r1: 8 * o.dir, s0: 1.1, s1: 1.3, ease: 'cubic-bezier(.6,0,1,1)' });
      impact(o.b, 'zhi', o.p, { kind: 'heart' }); sfx('咚！！', o.b.x - o.dir * 40, o.b.y - 130, COLORS.zhi, { size: .9 + o.p * .5 });
    },
    async zhi3(o) { // 深情告白：蓄力后一道爱心光炮
      Sound.tone(200, 900, .45, 'sawtooth', .07);
      homing({ x: o.a.x - o.dir * 120, y: o.a.y }, o.a, { color: [COLORS.zhi, ALT.zhi, '#fff'], n: 40, size: 5, kind: 'heart', life: 28, home: .05, spread: 10 });
      const orb = obj(svg('heart', 70, COLORS.zhi), o.a.x, o.a.y, 0, .2);
      await anim(orb, [{ transform: tf(o.a.x, o.a.y, 0, .2) }, { transform: tf(o.a.x, o.a.y, 0, 1.3 + o.p) }], { duration: 420, fill: 'forwards' }).finished;
      orb.remove(); Sound.boom(); flash(ALT.zhi, 140, .5);
      const d = Math.hypot(o.b.x - o.a.x, o.b.y - o.a.y), ang = Math.atan2(o.b.y - o.a.y, o.b.x - o.a.x) * 180 / Math.PI, th = 46 + o.p * 70;
      const beam = el('fx-obj', ''); Object.assign(beam.style, { width: d + 'px', height: th + 'px', left: o.a.x + 'px', top: (o.a.y - th / 2) + 'px', transformOrigin: '0 50%', borderRadius: th + 'px', border: `5px solid ${INK}`, background: `linear-gradient(180deg,${COLORS.zhi},#fff 35%,#fff 65%,${ALT.zhi})` });
      anim(beam, [{ transform: `rotate(${ang}deg) scale(0,1)` }, { transform: `rotate(${ang}deg) scale(1,1)`, offset: .25 }, { transform: `rotate(${ang}deg) scale(1,1.15)`, offset: .7 }, { transform: `rotate(${ang}deg) scale(1,0)` }], { duration: 620, fill: 'forwards' }).onfinish = () => beam.remove();
      await wait(150);
      for (let i = 0; i < 3; i++) { impact(o.b, 'zhi', o.p * (.5 + i * .25), { kind: 'heart', shake: .6 }); await wait(110); }
      sfx('轰——！', (o.a.x + o.b.x) / 2, o.b.y - 150, ALT.zhi, { size: 1 + o.p * .5 });
    },
    async zhi4(o) { // 全垒打告白：挥棒，球飞出场外再变流星砸下
      const sw = obj(svg('cres', 220 + o.p * 80, ALT.zhi), o.a.x, o.a.y);
      Sound.whoosh();
      anim(sw, [{ transform: tf(o.a.x, o.a.y, -120 * o.dir, .6) + ` scaleX(${o.dir})`, opacity: 0 }, { transform: tf(o.a.x, o.a.y, 0, 1.1) + ` scaleX(${o.dir})`, opacity: 1, offset: .4 }, { transform: tf(o.a.x, o.a.y, 120 * o.dir, 1) + ` scaleX(${o.dir})`, opacity: 0 }], { duration: 300, fill: 'forwards' }).onfinish = () => sw.remove();
      await wait(140); Sound.tone(1800, 2600, .12, 'square', .12); sfx('锵！', o.a.x + o.dir * 60, o.a.y - 90, ALT.zhi, { size: .7, dur: 600 });
      const ball = obj(svg('ball', 48, '#fff'), o.a.x, o.a.y);
      const top = { x: (o.a.x + o.b.x) / 2, y: -80 };
      await fly(ball, arc(o.a, top, 60, 6), { dur: 300, r1: 900, s1: .5, ease: 'ease-out' });
      const star = obj(svg('star', 26, '#fff'), top.x, 40); pop(star, top.x, 40, { dur: 300 });
      await wait(260); Sound.whoosh();
      const met = obj(svg('ball', 90 + o.p * 60, ALT.zhi), top.x, -80); focus(o.b, 420);
      const iv = setInterval(() => { const c = center(met); burst(c.x, c.y, { color: [COLORS.zhi, ALT.zhi, '#fff'], n: 8, speed: 4, size: 6, life: 22 }); }, 24);
      await fly(met, line({ x: top.x - o.dir * 120, y: -100 }, o.b), { dur: 300, r1: 720, s0: .6, s1: 1.2, ease: 'cubic-bezier(.6,0,1,1)' });
      clearInterval(iv);
      impact(o.b, 'zhi', Math.min(1, o.p + .25)); ring(o.b.x, o.b.y, ALT.zhi, 500, 22);
      sfx('全垒打！！', o.b.x - o.dir * 90, o.b.y - 150, COLORS.zhi, { size: .9 + o.p * .4 });
    },
    async zhi5(o) { // 命中注定：红线牵住，躲不掉的一箭
      Sound.tone(880, 1320, .5, 'sine', .08);
      const d = Math.hypot(o.b.x - o.a.x, o.b.y - o.a.y), ang = Math.atan2(o.b.y - o.a.y, o.b.x - o.a.x) * 180 / Math.PI;
      const th = el('fx-obj', ''); Object.assign(th.style, { width: d + 'px', height: '8px', left: o.a.x + 'px', top: (o.a.y - 4) + 'px', transformOrigin: '0 50%', background: COLORS.zhi, border: `2px solid ${INK}`, borderRadius: '8px' });
      await anim(th, [{ transform: `rotate(${ang}deg) scaleX(0)` }, { transform: `rotate(${ang}deg) scaleX(1)` }], { duration: 380, fill: 'forwards', easing: 'ease-out' }).finished;
      const lock = obj(svg('heartline', 150, COLORS.zhi), o.b.x, o.b.y); anim(lock, [{ transform: tf(o.b.x, o.b.y, 40, 3), opacity: 0 }, { transform: tf(o.b.x, o.b.y, 0, 1), opacity: 1 }], { duration: 300, fill: 'forwards' });
      Sound.tone(1200, 1200, .08, 'square', .1); const f = focus(o.b, 700); await wait(340);
      const arrow = obj(svg('arrow', 130 + o.p * 60, ALT.zhi), o.a.x, o.a.y, ang); Sound.whoosh();
      await fly(arrow, line(o.a, o.b), { dur: 150, r0: ang, r1: ang, ease: 'linear' });
      th.remove(); lock.remove(); f.remove();
      const bolt = obj(svg('bolt', 420, ALT.zhi), o.b.x, o.b.y - 160); pop(bolt, o.b.x, o.b.y - 160, { dur: 420, hold: .5 });
      flash('#fff', 220, .9); impact(o.b, 'zhi', 1, { kind: 'heart' }); Sound.boom();
      sfx('命中！！', o.b.x - o.dir * 80, o.b.y - 170, COLORS.zhi, { size: 1.3 });
    },
    // —— 傲娇（蓝）——
    async ao1(o) { // 哼！：一个字甩过去
      Sound.tone(700, 300, .16, 'square', .09);
      const t = obj(`<div style="font:400 ${70 + o.p * 50}px var(--title);color:${ALT.ao};-webkit-text-stroke:10px ${INK};paint-order:stroke fill;text-shadow:5px 5px 0 ${INK}">哼！</div>`, o.a.x, o.a.y);
      burst(o.a.x, o.a.y, { color: ['#fff', ALT.ao], n: 14, speed: 3, size: 8, life: 24 });
      await fly(t, arc(o.a, o.b, 50), { dur: 380, r0: -20 * o.dir, r1: 380 * o.dir, s0: .5, s1: 1.1, ease: 'ease-in' });
      impact(o.b, 'ao', o.p * .8, { kind: 'shard' }); sfx('啪！', o.b.x - o.dir * 50, o.b.y - 110, COLORS.ao, { size: .8 + o.p * .4 });
    },
    async ao2(o) { // 才不是呢：双臂打叉，一个旋转的大叉飞过去
      Sound.ice();
      const x = obj(svg('cross', 110 + o.p * 60, COLORS.ao), o.a.x, o.a.y, 0, .2);
      await anim(x, [{ transform: tf(o.a.x, o.a.y, 0, .2) }, { transform: tf(o.a.x, o.a.y, 90, 1.1) }], { duration: 200, fill: 'forwards', easing: 'cubic-bezier(.2,1.6,.4,1)' }).finished;
      sfx('才不是！', o.a.x + o.dir * 80, o.a.y - 110, ALT.ao, { size: .6, dur: 700 });
      await wait(100); Sound.whoosh();
      await fly(x, arc(o.a, o.b, -70), { dur: 380, r0: 90, r1: 900 * o.dir, s0: 1.1, s1: 1.2, ease: 'ease-in' });
      impact(o.b, 'ao', o.p, { kind: 'shard' }); sfx('叉！', o.b.x - o.dir * 50, o.b.y - 120, COLORS.ao, { size: .8 + o.p * .4 });
    },
    async ao3(o) { // 口是心非：看着是颗粉色爱心，半路裂开变冰锥
      Sound.heart();
      const h = obj(svg('heart', 90 + o.p * 40, COLORS.sa), o.a.x, o.a.y);
      const mid = { x: o.a.x + (o.b.x - o.a.x) * .62, y: o.a.y + (o.b.y - o.a.y) * .62 - 50 };
      await fly(h, arc(o.a, mid, 40, 8), { dur: 520, r0: -10, r1: 10, ease: 'ease-out' });
      Sound.ice(); flash(ALT.ao, 120, .4);
      burst(mid.x, mid.y, { color: [COLORS.sa, ALT.sa], n: 26, speed: 7, size: 5, kind: 'heart', life: 26 });
      sfx('骗你的！', mid.x, mid.y - 100, ALT.ao, { size: .65, dur: 700 });
      const ang = Math.atan2(o.b.y - mid.y, o.b.x - mid.x) * 180 / Math.PI + 90;
      await Promise.all([-1, 0, 1].map((k, i) => { const s = obj(svg('shard', 90 + o.p * 40, COLORS.ao), mid.x, mid.y, ang); return wait(i * 50).then(() => fly(s, line({ x: mid.x, y: mid.y + k * 46 }, { x: o.b.x, y: o.b.y + k * 26 }), { dur: 170, r0: ang, r1: ang, ease: 'ease-in' })); }));
      impact(o.b, 'ao', o.p, { kind: 'shard' }); sfx('扎！', o.b.x - o.dir * 50, o.b.y - 120, COLORS.ao, { size: .8 + o.p * .4 });
    },
    async ao4(o) { // 冷战：冰墙从对手脚下升起，把人冻住
      Sound.ice(); Sound.tone(300, 120, .6, 'sine', .1);
      wind(o.dir, ['#fff', ALT.ao], 40);
      const base = o.b.y + 150;
      const ps = [-110, 0, 110].map((dx, i) => {
        const s = el('fx-ice', svg('pillar', 170 + o.p * 60 + (i === 1 ? 70 : 0), i === 1 ? ALT.ao : COLORS.ao));
        const sz = 170 + o.p * 60 + (i === 1 ? 70 : 0);
        Object.assign(s.style, { left: (o.b.x + dx - sz / 2) + 'px', top: (base - sz) + 'px', transformOrigin: '50% 100%' });
        anim(s, [{ transform: 'scaleY(0)' }, { transform: 'scaleY(1.15)', offset: .7 }, { transform: 'scaleY(1)' }], { duration: 300, delay: i * 90, fill: 'both', easing: 'ease-out' });
        return s;
      });
      await wait(420);
      tint(o.toEl, 'frozen', 1300);
      impact(o.b, 'ao', o.p * .9, { kind: 'shard', shake: .7 }); sfx('冻……', o.b.x - o.dir * 60, o.b.y - 150, ALT.ao, { size: .9 + o.p * .3, rot: 4 });
      setTimeout(() => ps.forEach(s => { burst(center(s).x, center(s).y, { color: [COLORS.ao, ALT.ao, '#fff'], n: 18, speed: 8, size: 6, kind: 'shard', life: 30, grav: .3 }); s.remove(); }), 800 / FX.speed);
    },
    async ao5(o) { // 绝对零度：全屏暴风雪，巨大冰晶把对手封住再碎裂
      Sound.tone(1600, 200, 1.2, 'sine', .1); Sound.noise(1.2, .2, 1500);
      const veil = el('fx-flash'); veil.style.background = `linear-gradient(${o.dir > 0 ? 90 : 270}deg,transparent,${ALT.ao})`;
      anim(veil, [{ opacity: 0 }, { opacity: .85, offset: .3 }, { opacity: .85, offset: .8 }, { opacity: 0 }], { duration: 1500 }).onfinish = () => veil.remove();
      for (let i = 0; i < 4; i++) { wind(o.dir, ['#fff', ALT.ao, COLORS.ao], 70); await wait(110); }
      const snow = obj(svg('snow', 360 + o.p * 120, '#fff'), o.b.x, o.b.y, 0, .1);
      await anim(snow, [{ transform: tf(o.b.x, o.b.y, -180, .1), opacity: 0 }, { transform: tf(o.b.x, o.b.y, 0, 1), opacity: 1 }], { duration: 480, fill: 'forwards', easing: 'cubic-bezier(.2,1.2,.3,1)' }).finished;
      tint(o.toEl, 'frozen', 1900);
      sfx('绝对零度', W / 2, H * .3, ALT.ao, { size: 1.15, rot: -4, dur: 1300 });
      await wait(420); Sound.ice(); Sound.boom(); flash('#fff', 260, .95); snow.remove();
      impact(o.b, 'ao', 1, { kind: 'shard' });
      burst(o.b.x, o.b.y, { color: ['#fff', ALT.ao, COLORS.ao], n: 160, speed: 18, size: 8, kind: 'shard', life: 60, grav: .35 });
    },
    // —— 撒娇（粉）——
    async sa1(o) { // 拜托嘛：星星眼攻势，一串闪闪的星星和小心心飘过去
      Sound.heart();
      const n = 4 + Math.round(o.p * 4), jobs = [];
      for (let i = 0; i < n; i++) {
        const s = obj(svg(i % 2 ? 'heart' : 'star', 34 + rnd(0, 26), i % 2 ? COLORS.sa : '#ffe36b'), o.a.x, o.a.y);
        jobs.push(wait(i * 70).then(() => fly(s, arc(o.a, { x: o.b.x + rnd(-40, 40), y: o.b.y + rnd(-50, 50) }, rnd(-90, 120), 10), { dur: 520, r1: rnd(-200, 200), s0: .4, s1: 1.1, ease: 'ease-in-out' })));
      }
      sfx('拜托～', o.a.x + o.dir * 110, o.a.y - 120, COLORS.sa, { size: .6, dur: 800, rot: -8 });
      await jobs[0]; impact(o.b, 'sa', o.p * .7, { kind: 'star', shake: .5 }); await Promise.all(jobs);
      sfx('闪！', o.b.x - o.dir * 50, o.b.y - 110, '#ffe36b', { size: .8 + o.p * .3 });
    },
    async sa2(o) { // 委屈巴巴：眼泪像雨一样抛过去
      Sound.tone(600, 380, .35, 'sine', .09);
      sfx('呜……', o.a.x + o.dir * 90, o.a.y - 120, ALT.ao, { size: .6, dur: 800, rot: 6 });
      const n = 6 + Math.round(o.p * 6), jobs = [];
      for (let i = 0; i < n; i++) {
        const s = obj(svg('tear', 30 + rnd(0, 20), '#9fd8ff'), o.a.x, o.a.y);
        const to = { x: o.b.x + rnd(-80, 80), y: o.b.y + rnd(-60, 70) };
        jobs.push(wait(i * 55).then(() => fly(s, arc(o.a, to, 200 + rnd(0, 120), 12), { dur: 560, r0: o.dir * -40, r1: o.dir * 150, ease: 'ease-in' }).then(() => burst(to.x, to.y, { color: ['#9fd8ff', '#fff'], n: 6, speed: 5, size: 4, life: 18, dir: -Math.PI / 2, spread: 2 }))));
      }
      await jobs[Math.floor(n / 2)]; impact(o.b, 'sa', o.p * .8, { core: '#9fd8ff', shake: .6 }); await Promise.all(jobs);
      sfx('哗啦！', o.b.x - o.dir * 50, o.b.y - 120, COLORS.sa, { size: .8 + o.p * .3 });
    },
    async sa3(o) { // 抱抱：一个大爱心圈从天而降把对手圈住，收紧
      Sound.heart();
      const run = obj(svg('heart', 60, COLORS.sa), o.a.x, o.a.y);
      await fly(run, arc(o.a, o.b, 120, 8), { dur: 340, r1: 360 * o.dir, ease: 'ease-in' });
      const ringH = obj(svg('heartline', 300, COLORS.sa), o.b.x, o.b.y, 0, 3);
      await anim(ringH, [{ transform: tf(o.b.x, o.b.y, -30, 3.2), opacity: 0 }, { transform: tf(o.b.x, o.b.y, 0, 1.25), opacity: 1, offset: .6 }, { transform: tf(o.b.x, o.b.y, 0, .8), opacity: 1 }], { duration: 420, fill: 'forwards', easing: 'ease-in' }).finished;
      tint(o.toEl, 'charmed', 900);
      impact(o.b, 'sa', o.p, { kind: 'heart' }); sfx('抱！', o.b.x - o.dir * 60, o.b.y - 150, COLORS.sa, { size: 1 + o.p * .4 });
      anim(ringH, [{ transform: tf(o.b.x, o.b.y, 0, .8), opacity: 1 }, { transform: tf(o.b.x, o.b.y, 0, 1.6), opacity: 0 }], { duration: 300, fill: 'forwards' }).onfinish = () => ringH.remove();
    },
    async sa4(o) { // 贴贴：爱心贴纸一张张盖在对手身上
      const n = 4 + Math.round(o.p * 3);
      const run = obj(svg('heart', 50, COLORS.sa), o.a.x, o.a.y); Sound.whoosh();
      await fly(run, line(o.a, o.b), { dur: 240, ease: 'ease-in' });
      tint(o.toEl, 'charmed', 1200);
      for (let i = 0; i < n; i++) {
        const p = { x: o.b.x + rnd(-110, 110), y: o.b.y + rnd(-130, 130) }, sz = 70 + rnd(0, 60);
        const s = obj(svg('heart', sz, i % 2 ? COLORS.sa : ALT.sa), p.x, p.y, rnd(-25, 25), 3);
        anim(s, [{ transform: tf(p.x, p.y, rnd(-40, 40), 3), opacity: 0 }, { transform: tf(p.x, p.y, rnd(-20, 20), 1), opacity: 1, offset: .25 }, { transform: tf(p.x, p.y, 0, 1), opacity: 1, offset: .85 }, { transform: tf(p.x, p.y + 30, 0, .9), opacity: 0 }], { duration: 900, fill: 'forwards' }).onfinish = () => s.remove();
        Sound.tone(700 + i * 90, 900 + i * 90, .07, 'triangle', .1); shake(.15);
        burst(p.x, p.y, { color: [COLORS.sa, '#fff'], n: 8, speed: 5, size: 4, kind: 'heart', life: 20 });
        await wait(85);
      }
      impact(o.b, 'sa', o.p, { kind: 'heart' }); sfx('贴贴！', o.b.x - o.dir * 60, o.b.y - 160, COLORS.sa, { size: .95 + o.p * .4 });
    },
    async sa5(o) { // 撒娇核爆：巨大爱心升空落下，粉色蘑菇云
      Sound.tone(120, 60, .9, 'sawtooth', .12);
      const big = obj(svg('heart', 120, COLORS.sa), o.a.x, o.a.y, 0, .3);
      await fly(big, arc(o.a, { x: o.b.x, y: o.b.y - 60 }, H * .5, 14), { dur: 760, r1: 360 * o.dir, s0: .3, s1: 2.4 + o.p, ease: 'cubic-bezier(.3,0,.7,1)', keep: true });
      big.remove(); const f = focus(o.b, 500);
      flash('#fff', 320, 1); Sound.boom(); shake(1);
      impact(o.b, 'sa', 1, { kind: 'heart' });
      ring(o.b.x, o.b.y, COLORS.sa, Math.max(W, H) * .7, 30); ring(o.b.x, o.b.y, '#fff', Math.max(W, H) * .5, 20);
      burst(o.b.x, o.b.y, { color: [COLORS.sa, ALT.sa, '#fff'], n: 220, speed: 20, size: 8, kind: 'heart', life: 70, grav: -.05 });
      burst(o.b.x, o.b.y, { color: [COLORS.sa, '#fff'], n: 90, speed: 14, size: 10, kind: 'heart', life: 80, dir: -Math.PI / 2, spread: .7, grav: -.1 });
      sfx('轰！！', o.b.x - o.dir * 60, o.b.y - 200, COLORS.sa, { size: 1.4 });
      tint(o.toEl, 'charmed', 1400); await wait(120); f.remove();
    },
  };
  /** 放一张牌的招式。在命中瞬间 resolve。 */
  async function skill(id, o) {
    const fn = SK[id] || SK[(id || 'zhi1').replace(/\d/, '1')] || SK.zhi1;
    o.p = Math.max(.2, Math.min(1, o.p || .3));
    try { await fn(o); } catch (e) { console.error('skill fx', id, e); }
  }
  /** 撒娇回血：爱心飞回自己身上 */
  function heal(from, me, n) {
    homing(from, me, { color: ['#7dffb0', ALT.sa, '#fff'], n: 26, size: 6, kind: 'heart', life: 46, home: .03 });
    setTimeout(() => { burst(me.x, me.y, { color: ['#7dffb0', '#fff'], n: 30, speed: 4, size: 6, kind: 'heart', life: 50, grav: -.12 }); Sound.heart(); }, 320 / FX.speed);
  }

  /* ---------- 招式特写：漫画斜格 + 链式盖章 ---------- */
  // o = {side:'k'|'o', series, name, count, who, pic(url), steps:[{label,value}], five}
  async function cutin(o) {
    const c = COLORS[o.series];
    const root = el('cutin ' + o.side + (o.five ? ' five' : ''));
    root.style.setProperty('--c', c);
    // 有技能短片：整条斜格放大成影片格，片子放完再落伤害
    let vid = null, vidDone = null;
    if (o.video) {
      vid = document.createElement('video'); vid.muted = true; vid.playsInline = true; vid.preload = 'auto'; vid.src = o.video; vid.playbackRate = Math.min(2, FX.speed);
      const ready = await new Promise(r => { if (vid.readyState >= 3) return r(true); vid.oncanplay = () => r(true); vid.onerror = () => r(false); setTimeout(() => r(vid.readyState >= 2), 700); });
      if (!ready) vid = null;
    }
    if (vid) root.classList.add('vid');
    root.innerHTML = `<div class="pic" style="${vid ? '' : `background-image:url('${o.pic}')`}"></div>
      <div class="txt"><span class="who"></span><div class="name"></div><div class="steps"></div><div class="val">0</div></div>`;
    root.querySelector('.who').textContent = o.who + ' · ' + NAME[o.series] + (o.five ? ' · 五连！！' : '');
    root.querySelector('.name').innerHTML = `<span></span>${o.count > 1 ? `<small>×${o.count}</small>` : ''}`;
    root.querySelector('.name span').textContent = o.name;
    const stepsEl = root.querySelector('.steps'), val = root.querySelector('.val');
    if (vid) {
      root.querySelector('.pic').appendChild(vid);
      vidDone = new Promise(r => { vid.onended = r; vid.onerror = r; setTimeout(r, 4200 / Math.min(2, FX.speed)); });
      vid.play().catch(() => {});
    }
    Sound.cut(o.five);
    if (o.five) { flash(c, 260, .6); shake(.8); }
    await wait(o.five ? 520 : 340);
    let cur = 0;
    for (let i = 0; i < o.steps.length; i++) {
      const s = o.steps[i], mul = /^×/.test(s.label);
      const sp = document.createElement('span'); sp.textContent = s.label; if (mul) sp.className = 'mul'; stepsEl.appendChild(sp);
      const from = cur, to = s.value, t0 = performance.now(), dur = 200 / FX.speed;
      await new Promise(res => { (function tick(t) { const k = Math.min(1, (t - t0) / dur); val.textContent = Math.round(from + (to - from) * k); k < 1 ? requestAnimationFrame(tick) : res(); })(t0); });
      cur = to;
      if (mul) { Sound.tick(i); anim(val, [{ transform: 'scale(1.6) rotate(-6deg)' }, { transform: 'none' }], { duration: 220, easing: 'cubic-bezier(.2,1.6,.4,1)' }); shake(.12); }
      await wait(mul ? 230 : 150);
    }
    if (vid) { await vidDone; flash('#fff', 200, .9); Sound.whoosh && Sound.whoosh(); }
    else await wait(o.five ? 520 : 300);
    root.classList.add('out'); setTimeout(() => root.remove(), 220);
  }

  /* ---------- 播报：ROUND / KO ---------- */
  function announce(text, sub = '', cls = '') {
    const d = el('announce ' + cls, ''); d.textContent = text; if (sub) { const s = document.createElement('small'); s.textContent = sub; d.appendChild(s); }
    const ms = (cls === 'ko' ? 1900 : 1100) / FX.speed; setTimeout(() => d.remove(), ms + 60); return wait(cls === 'ko' ? 1700 : 850);
  }

  /* ---------- 传说（5 张 5★ 同名）：全屏演出 ---------- */
  async function legend(o) { // {series, name, cardHTML, owner}
    const c = COLORS[o.series], c2 = ALT[o.series];
    const root = el('fx-legend'); root.style.setProperty('--c', c); root.style.setProperty('--c2', c2);
    root.innerHTML = `<div class="rays"></div><div class="tone"></div><div class="lg-kick">LEGEND · 五张五星 · ${o.owner}的传说</div><div class="lg-card">${o.cardHTML || ''}</div><div class="lg-title"></div>`;
    root.querySelector('.lg-title').textContent = o.name;
    Sound.legend();
    const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.src = `/assets/fx/legend_${o.series}.mp4`;
    v.onloadeddata = () => { root.appendChild(v); v.play().catch(() => {}); };
    await wait(1100);
    shake(1); flash('#fff', 260, .9); Sound.boom();
    burst(W / 2, H / 2, { color: ['#ffe36b', c, '#fff'], n: 260, speed: 20, size: 8, life: 80, kind: 'star' });
    await wait(1500);
    root.classList.add('out'); try { v.pause(); } catch (e) {}
    await wait(400); root.remove();
  }

  /* ---------- 小音效（WebAudio 合成，无外部文件） ---------- */
  const Sound = {
    on: localStorage.getItem('kiki_mute') !== '1', ac: null,
    ctx() { if (!this.ac) { try { this.ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { this.on = false; } } if (this.ac && this.ac.state === 'suspended') this.ac.resume().catch(() => {}); return this.ac; },
    tone(f1, f2, dur, type = 'sine', vol = .15, delay = 0) {
      if (!this.on) return; const ac = this.ctx(); if (!ac) return;
      const t = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain();
      o.type = type; o.frequency.setValueAtTime(f1, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + dur);
      g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + dur);
      o.connect(g).connect(ac.destination); o.start(t); o.stop(t + dur + .02);
    },
    noise(dur, vol = .2, hp = 400) {
      if (!this.on) return; const ac = this.ctx(); if (!ac) return;
      const b = ac.createBuffer(1, ac.sampleRate * dur, ac.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
      const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
      f.type = 'highpass'; f.frequency.value = hp; g.gain.value = vol; s.buffer = b; s.connect(f).connect(g).connect(ac.destination); s.start();
    },
    card() { this.tone(900, 500, .06, 'triangle', .08); },
    flip() { this.noise(.08, .12, 2000); },
    tick(i) { this.tone(500 + i * 160, 900 + i * 200, .12, 'square', .06); },
    cut(big) { this.noise(.22, .16, 1200); this.tone(big ? 180 : 260, big ? 60 : 120, .3, 'sawtooth', .1); },
    whoosh() { this.noise(.3, .16, 900); },
    ice() { [1400, 1900, 2400].forEach((f, i) => this.tone(f, f * .7, .25, 'sine', .07, i * .05)); },
    heart() { [660, 880].forEach((f, i) => this.tone(f, f * 1.2, .2, 'sine', .08, i * .09)); },
    hit(p) { this.tone(170, 40, .22 + p * .2, 'sine', .25 + p * .2); this.noise(.12, .1 + p * .15, 300); },
    boom() { this.tone(120, 30, .9, 'sawtooth', .2); this.noise(.6, .25, 120); },
    bell() { [880, 1320].forEach((f, i) => this.tone(f, f, .5, 'triangle', .12, i * .02)); },
    ko() { this.tone(300, 40, 1.2, 'sawtooth', .22); this.noise(.9, .3, 100); },
    legend() { [262, 330, 392, 523, 659].forEach((f, i) => this.tone(f, f, .6, 'triangle', .1, i * .12)); this.tone(80, 30, 2, 'sine', .3, .6); },
    win() { [523, 659, 784, 1046].forEach((f, i) => this.tone(f, f, .3, 'triangle', .12, i * .13)); },
    lose() { [392, 330, 262, 196].forEach((f, i) => this.tone(f, f * .97, .4, 'sine', .12, i * .18)); },
  };

  // 成品音效（音频线程的 KikiAudio）到位后替换合成音；没到就继续用上面的合成音
  const SFX_FILE = { card: 'card_throw', flip: 'card_flip', tick: 'ui_tick', whoosh: 'whoosh', cut: 'whoosh', ice: 'hit_ao', heart: 'hit_sa', hit: p => (p > .6 ? 'hit_heavy' : 'hit_zhi'), boom: 'ko', ko: 'ko', legend: 'legend', win: 'win', lose: 'lose' };
  Object.keys(SFX_FILE).forEach(k => {
    const synth = Sound[k];
    Sound[k] = function (...a) {
      const A = window.KikiAudio;
      if (Sound.on && A && typeof A.sfx === 'function') { try { const f = SFX_FILE[k]; A.sfx(typeof f === 'function' ? f(...a) : f); return; } catch (e) {} }
      return synth.apply(Sound, a);
    };
  });

  function init() {
    cv = document.createElement('canvas'); cv.id = 'fx'; document.body.appendChild(cv);
    cx = cv.getContext('2d'); size(); addEventListener('resize', size); requestAnimationFrame(loop);
  }
  function setSpeed(s) { FX.speed = s; document.documentElement.style.setProperty('--t', 1 / s); }

  Object.assign(FX, { init, skill, heal, cutin, announce, legend, popNum, sfx, shake, flash, burst, ring, focus, speedlines, center, anim, setSpeed, Sound, COLORS, ALT, NAME, wait, SKILLS: Object.keys(SK) });
  window.FX = FX;
})();
