/* 角色动态层：把绿幕（或蓝幕）角色短片实时抠像，叠在静态立绘的位置上。
   片子在 /assets/video/<名字>.webm（蓝幕版是 <名字>_b.webm）；缺片就什么都不做，留给静态立绘 + CSS 动画。

   用法：
     var a = Kiki.actor(img);                 // img 是现有的立绘 <img>，同一个 img 只建一次
     a.play('kiki_idle');                     // 循环
     a.play('kiki_hit', { once: true, then: 'kiki_idle' });   // 一次性，放完回到 idle
     a.play('kiki_win', { once: true });      // 一次性，停在最后一帧
     a.stop();                                // 回到静态立绘
   play 返回 Promise<boolean>：有没有这个片子。 */
(function () {
  "use strict";
  var K = window.Kiki; if (!K) return;
  var BASE = "/assets/video/";
  var REDUCED = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  var okWebm = !!document.createElement("video").canPlayType('video/webm; codecs="vp9"');
  var known = {};   // name -> Promise<{url, blue}|null>

  // 线上网关对 HEAD 一律 403，所以用只取 1 字节的 Range 请求来探测
  function head(url) { return fetch(url, { headers: { Range: "bytes=0-0" } }).then(function (r) { return r.ok && /video|octet/.test(r.headers.get("content-type") || ""); }, function () { return false; }); }
  function find(name) {
    if (known[name]) return known[name];
    if (!okWebm || REDUCED) return (known[name] = Promise.resolve(null));
    return (known[name] = head(BASE + name + ".webm").then(function (ok) {
      if (ok) return { url: BASE + name + ".webm", blue: false };
      return head(BASE + name + "_b.webm").then(function (ok2) { return ok2 ? { url: BASE + name + "_b.webm", blue: true } : null; });
    }));
  }

  var VS = "attribute vec2 p;varying vec2 v;void main(){v=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}";
  var FS = "precision mediump float;varying vec2 v;uniform sampler2D t;uniform float blue;" +
    "void main(){vec4 c=texture2D(t,v);" +
    "float key=mix(c.g,c.b,blue);float other=mix(max(c.r,c.b),max(c.r,c.g),blue);" +
    "float d=key-other;float a=1.-smoothstep(.06,.22,d);" +
    "float lim=other+.02;if(blue>.5)c.b=min(c.b,lim);else c.g=min(c.g,lim);" +   // 去溢色
    "gl_FragColor=vec4(c.rgb*a,a);}";

  function Actor(img) {
    this.img = img; this.cur = null; this.want = null; this.videos = {}; this.raf = 0; this.gl = null; this.dead = false;
  }
  Actor.prototype._setup = function () {
    if (this.cv || this.dead) return !this.dead;
    var cv = document.createElement("canvas"), gl = null;
    try { gl = cv.getContext("webgl", { premultipliedAlpha: true, alpha: true, antialias: false }); } catch (e) {}
    if (!gl) { this.dead = true; return false; }
    var sh = function (type, src) { var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    var pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { this.dead = true; return false; }
    gl.useProgram(pr);
    var buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    var loc = gl.getAttribLocation(pr, "p"); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    var tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    this.uBlue = gl.getUniformLocation(pr, "blue");
    cv.className = "actor-cv"; cv.setAttribute("aria-hidden", "true");
    cv.style.cssText = "position:absolute;pointer-events:none;object-fit:contain;object-position:50% 100%;display:none";
    var par = this.img.parentNode;
    if (getComputedStyle(par).position === "static") par.style.position = "relative";
    par.insertBefore(cv, this.img.nextSibling);
    this.cv = cv; this.gl = gl;
    var self = this; cv.addEventListener("webglcontextlost", function (e) { e.preventDefault(); self.stop(); self.dead = true; });
    return true;
  };
  Actor.prototype._place = function () {
    var i = this.img, s = this.cv.style;
    // kiki_* 片子上方补了 14% 的留白（人物在画面里小了一圈），放大 1.14 倍、底边对齐，才和静态立绘一样大
    var k = this.cur && /^kiki_/.test(this.cur.name) ? 1.14 : 1, w = i.offsetWidth, h = i.offsetHeight;
    s.left = (i.offsetLeft - w * (k - 1) / 2) + "px"; s.top = (i.offsetTop - h * (k - 1)) + "px"; s.width = w * k + "px"; s.height = h * k + "px";
    if (!this._f) { var f = getComputedStyle(i).filter; if (f && f !== "none") s.filter = f; this._f = 1; }   // 和静态立绘同样的轮廓光、投影
  };
  Actor.prototype._video = function (clip) {
    var v = this.videos[clip.url];
    if (!v) { v = document.createElement("video"); v.muted = true; v.playsInline = true; v.preload = "auto"; v.crossOrigin = "anonymous"; v.src = clip.url; this.videos[clip.url] = v; }
    return v;
  };
  Actor.prototype._loop = function () {
    var self = this, gl = this.gl, n = 0;
    cancelAnimationFrame(this.raf);
    (function tick() {
      if (!self.cur) return;
      self.raf = requestAnimationFrame(tick);
      var v = self.cur.v; if (v.readyState < 2) return;
      if (self.cv.width !== v.videoWidth || self.cv.height !== v.videoHeight) { self.cv.width = v.videoWidth; self.cv.height = v.videoHeight; gl.viewport(0, 0, v.videoWidth, v.videoHeight); }
      if (n++ % 30 === 0) self._place();
      try { gl.uniform1f(self.uBlue, self.cur.blue ? 1 : 0); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, v); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); } catch (e) { self.stop(); self.dead = true; return; }
      // 片子里头顶顶到画面上沿（会被切成一条平线）：这条片作废，退回静态立绘
      if (n % 12 === 1 && !self.cur.okTop) {
        try {
          var w = v.videoWidth, row = new Uint8Array(w * 4), hit = 0;
          gl.readPixels(0, v.videoHeight - 1, w, 1, gl.RGBA, gl.UNSIGNED_BYTE, row);
          for (var x = 3; x < row.length; x += 4) if (row[x] > 128) hit++;
          if (hit > w * 0.03) { var bad = self.cur.name; known[bad] = Promise.resolve(null); self.stop(true); try { console.warn("[actor] clip cropped at top, using still:", bad); } catch (e) {} return; }
          if (++self.cur.checks > 40) self.cur.okTop = true;   // 一整个循环都没顶到就不再查
        } catch (e) { self.cur.okTop = true; }
      }
      if (!self.shown) { self.shown = true; self._place(); self.cv.style.display = "block"; self.img.style.visibility = "hidden"; }
    })();
  };
  /** 播放一个状态片。opt: {once, then, rate} */
  Actor.prototype.play = function (name, opt) {
    var self = this; opt = opt || {};
    this.want = name;
    return find(name).then(function (clip) {
      if (self.want !== name) return !!clip;
      if (!clip) { if (!opt.keep) self.stop(true); return false; }   // 没这个片：退回静态立绘
      if (!self._setup()) return false;
      if (self.cur && self.cur.name === name && !opt.once) return true;
      var v = self._video(clip);
      v.loop = !opt.once; v.playbackRate = opt.rate || 1;
      v.onended = opt.once && opt.then ? function () { if (self.cur && self.cur.v === v) self.play(opt.then); } : null;
      var go = function () {
        if (self.want !== name) return;
        if (self.cur && self.cur.v !== v) self.cur.v.pause();
        try { v.currentTime = 0; } catch (e) {}
        self.cur = { name: name, v: v, blue: clip.blue, checks: 0, okTop: /^(skill|confess|arena)/.test(name) };
        v.play().catch(function () {});
        if (self.shown) self._place();
        self._loop();
      };
      if (v.readyState >= 2) go(); else { v.addEventListener("canplay", go, { once: true }); v.addEventListener("error", function () { known[name] = Promise.resolve(null); if (self.want === name) self.stop(true); }, { once: true }); v.load(); }
      return true;
    });
  };
  /** 回到静态立绘 */
  Actor.prototype.stop = function (keepWant) {
    if (!keepWant) this.want = null;
    cancelAnimationFrame(this.raf);
    if (this.cur) { this.cur.v.pause(); this.cur = null; }
    this.shown = false;
    if (this.cv) this.cv.style.display = "none";
    this.img.style.visibility = "";
  };

  K.actor = function (img) { return img._actor || (img._actor = new Actor(img)); };
  K.actor.has = function (name) { return find(name).then(function (c) { return !!c; }); };

  /* 日常 / 赛前 / 结算里的 Kiki 立绘：setPortrait 换表情时自动跟着播对应的表情循环片 */
  var EXPR_CLIP = { normal: "normal", happy: "happy", shy: "shy", angry: "angry", sad: "sad", proud: "smug", nervous: "nervous" };
  (function () { var st = document.createElement("style"); st.textContent = "@keyframes kikiTalk{0%{transform:translateY(0) scale(1)}100%{transform:translateY(-.9%) scale(1.008,1.014)}}.kiki-talking>img,.kiki-talking>canvas.actor-cv{animation:kikiTalk .36s ease-in-out infinite alternate!important;transform-origin:50% 100%}@media (prefers-reduced-motion:reduce){.kiki-talking>img,.kiki-talking>canvas.actor-cv{animation:none!important}}"; document.head.appendChild(st); })();
  var _set = K.setPortrait;
  /* 说话和不说话要看得出区别：表情片（嘴在动）只在她说这句话的时候放，说完回到静态立绘（闭嘴，只有 CSS 呼吸）。
     talkMs：这句话大概说多久；0 = 不说话，只换表情；不传 = 2.6 秒。 */
  K.talkMs = function (text) { var n = Array.from(String(text || "")).length; return n ? Math.max(1400, Math.min(9000, 400 + n * 170)) : 0; };
  K.setPortrait = function (img, expr, talkMs) {
    _set(img, expr);
    if (img.hasAttribute("data-static") || (img.offsetWidth && img.offsetWidth < 140)) return;   // 血条旁的小头像不放片
    var a = K.actor(img);
    clearTimeout(img._talkT);
    var clip = EXPR_CLIP[img.dataset.expr] || "normal";
    var box = img.parentNode;
    var idle = function () { box.classList.remove("kiki-talking"); a.play("kiki_idle_" + clip); };   // 闭嘴待机片（眨眼、呼吸、头发）；没有这条片就自动退回静态立绘
    if (talkMs === 0) { idle(); return; }
    box.classList.add("kiki-talking");   // 说话时整个人轻轻点动：有的表情片（得意）嘴不动，靠这个也能看出她在说话
    a.play("kiki_" + clip).then(function (ok) { if (!ok) a.play("kiki_idle_" + clip); });   // 这个表情没有说话片：直接待机，不拿别的表情顶替
    img._talkT = setTimeout(idle, talkMs || 2600);
  };
  window.addEventListener("resize", function () { document.querySelectorAll("img").forEach(function (i) { if (i._actor && i._actor.cv && i._actor.cur) i._actor._place(); }); });
})();
