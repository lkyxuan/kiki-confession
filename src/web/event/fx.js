/* 场景氛围粒子：背景还没有动态循环片时，让静态背景也「活」起来。
 * KikiFx.start(canvas, kind)   kind: rain 雨 / stars 星空 / neon 霓虹飞虫般的光点 / lantern 灯笼暖光 /
 *                              leaves 落叶 / dust 午后浮尘 / dusk 黄昏光点 / screen 屏幕冷光 / projector 放映机浮尘
 * 也给日常页用：以后日常聊天按话题、时间、天气换背景时，同一套粒子可以直接叠上去。 */
(function () {
  "use strict";
  var REDUCED = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  var KINDS = {
    rain: { n: 150, type: "rain" },
    stars: { n: 90, type: "twinkle", color: [255, 255, 255] },
    neon: { n: 26, type: "mote", color: [255, 150, 90], size: [1.5, 4], up: .12 },
    lantern: { n: 34, type: "mote", color: [255, 190, 110], size: [2, 7], up: .25 },
    leaves: { n: 22, type: "leaf", color: [255, 170, 90] },
    petals: { n: 30, type: "leaf", color: [255, 190, 215] },
    snow: { n: 110, type: "leaf", color: [255, 255, 255], round: 1 },
    dust: { n: 40, type: "mote", color: [255, 235, 200], size: [1, 3], up: .05 },
    dusk: { n: 30, type: "mote", color: [255, 200, 140], size: [1.5, 5], up: .1 },
    screen: { n: 24, type: "mote", color: [150, 210, 255], size: [1, 3], up: .06 },
    projector: { n: 60, type: "mote", color: [230, 235, 255], size: [.8, 2.4], up: .03 }
  };
  var raf = 0;
  function start(cv, kind) {
    stop();
    var K = KINDS[kind] || KINDS.dust, ctx = cv.getContext("2d"); if (!ctx) return;
    var W = 0, H = 0, dpr = Math.min(2, window.devicePixelRatio || 1), P = [];
    function size() { W = cv.clientWidth; H = cv.clientHeight; cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); }
    function R(a, b) { return a + Math.random() * (b - a); }
    function spawn(p, first) {
      p.x = R(0, W); p.y = first ? R(0, H) : (K.type === "rain" || K.type === "leaf" ? -20 : H + 10);
      if (K.type === "rain") { p.v = R(900, 1500); p.l = R(14, 34); p.a = R(.12, .4); }
      else if (K.type === "twinkle") { p.y = R(0, H * .62); p.r = R(.5, 1.8); p.ph = R(0, 6.28); p.sp = R(.6, 2.2); }
      else if (K.type === "leaf") { p.v = R(30, 70); p.r = K.round ? R(1.5, 4) : R(5, 10); p.ph = R(0, 6.28); p.sp = R(.6, 1.6); p.rot = R(0, 6.28); }
      else { p.r = R(K.size[0], K.size[1]); p.vx = R(-8, 8); p.vy = -R(4, 30) * (K.up * 6 + .3); p.ph = R(0, 6.28); p.sp = R(.4, 1.6); p.a = R(.15, .7); }
      return p;
    }
    size(); for (var i = 0; i < K.n; i++) P.push(spawn({}, true));
    window.addEventListener("resize", size);
    var last = performance.now(), c = K.color || [255, 255, 255];
    function frame(t) {
      var dt = Math.min(.05, (t - last) / 1000); last = t;
      ctx.clearRect(0, 0, W, H);
      for (var i = 0; i < P.length; i++) {
        var p = P[i];
        if (K.type === "rain") {
          p.y += p.v * dt; p.x -= p.v * dt * .18;
          ctx.strokeStyle = "rgba(200,225,255," + p.a + ")"; ctx.lineWidth = 1.1;
          ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + p.l * .18, p.y - p.l); ctx.stroke();
          if (p.y > H + 30 || p.x < -30) { spawn(p); p.x = R(0, W * 1.2); }
        } else if (K.type === "twinkle") {
          var a = .35 + .65 * Math.abs(Math.sin(t / 1000 * p.sp + p.ph));
          ctx.fillStyle = "rgba(255,255,255," + a + ")"; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.28); ctx.fill();
        } else if (K.type === "leaf") {
          p.y += p.v * dt; p.x += Math.sin(t / 1000 * p.sp + p.ph) * 40 * dt + 12 * dt; p.rot += dt * p.sp;
          ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillStyle = "rgba(" + c + ",.75)";
          ctx.beginPath(); ctx.ellipse(0, 0, p.r, p.r * (K.round ? 1 : .45), 0, 0, 6.28); ctx.fill(); ctx.restore();
          if (p.y > H + 20) spawn(p);
        } else {
          p.x += (p.vx + Math.sin(t / 1000 * p.sp + p.ph) * 10) * dt; p.y += p.vy * dt;
          var al = p.a * (.5 + .5 * Math.sin(t / 1000 * p.sp * 2 + p.ph));
          var g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 3);
          g.addColorStop(0, "rgba(" + c + "," + al + ")"); g.addColorStop(1, "rgba(" + c + ",0)");
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 3, 0, 6.28); ctx.fill();
          if (p.y < -20 || p.x < -20 || p.x > W + 20) spawn(p);
        }
      }
      if (!REDUCED) raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);
  }
  function stop() { cancelAnimationFrame(raf); raf = 0; }
  window.KikiFx = { start: start, stop: stop, KINDS: Object.keys(KINDS) };
})();
