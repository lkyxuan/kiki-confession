/* Kiki 音频播放器：语音 / 音效 / BGM。纯前端，无依赖。
 * <script src="/web/audio/kiki-audio.js"></script>
 * 文件放在 /assets/audio/{voice,sfx,bgm}/*.mp3
 *
 * KikiAudio.sfx('hit_zhi')            音效（WebAudio 解码缓存，可叠放）
 * KikiAudio.skill('ao5')              技能台词（cards.json 的 id）
 * KikiAudio.bark('hit')               战斗台词：start hit hurt win lose five legend（同类随机一条）
 * KikiAudio.voice('end_ao_3')         按 id 播语音（会打断上一句 Kiki 的话）
 * KikiAudio.say(text, expression, raw) Kiki 台词：固定台词播自己的录音（story/）；AI 回复播 chat_<表情>_N
 * KikiAudio.narrate(text)            旁白（story/ 里有录音才播）
 * KikiAudio.preloadLines([text...])  提前下载并解码一批台词
 * KikiAudio.bgm('battle'|'daily'|null) 循环 BGM，切换时淡入淡出
 * KikiAudio.setMute({sfx, voice, bgm}) 开关，存 localStorage
 */
(function () {
  const BASE = (window.KIKI_AUDIO_BASE || '/assets/audio/');
  const BARKS = { start: 3, hit: 3, hurt: 2, win: 2, lose: 2, five: 0, legend: 0 };
  const CHAT_N = 5;
  const EXPR = { happy: 1, shy: 1, angry: 1, sad: 1, proud: 1, nervous: 1, normal: 1, neutral: 'normal', smug: 'proud' };
  const VOL = { sfx: 0.8, voice: 1.0, bgm: 0.35 };

  const ls = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } };
  const mute = {
    sfx: ls('kiki_mute', '0') === '1',
    voice: ls('kiki_mute_voice', '0') === '1',
    bgm: ls('kiki_mute_bgm', '0') === '1',
  };

  let ac = null, sfxGain = null, voiceGain = null;
  function ctx() {
    if (ac) return ac;
    try {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      sfxGain = ac.createGain(); sfxGain.gain.value = VOL.sfx; sfxGain.connect(ac.destination);
      voiceGain = ac.createGain(); voiceGain.gain.value = VOL.voice; voiceGain.connect(ac.destination);
    } catch (e) { ac = null; }
    return ac;
  }
  // 浏览器要求用户手势后才能出声
  const unlock = () => { const a = ctx(); if (a && a.state === 'suspended') a.resume(); if (pendingBgm !== undefined) bgm(pendingBgm); };
  ['pointerdown', 'keydown', 'touchstart'].forEach(e => addEventListener(e, unlock, { passive: true }));

  const cache = new Map();
  function load(path) {
    if (cache.has(path)) return cache.get(path);
    const p = fetch(BASE + path).then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
      .then(b => new Promise((ok, no) => ctx().decodeAudioData(b, ok, no)))
      .catch(() => null);
    cache.set(path, p); return p;
  }
  async function play(path, gain, rate = 1) {
    const a = ctx(); if (!a) return null;
    const buf = await load(path); if (!buf) return null;
    const s = a.createBufferSource(); s.buffer = buf; s.playbackRate.value = rate;
    s.connect(gain); s.start(); return s;
  }

  function sfx(name, opt = {}) {
    if (mute.sfx) return Promise.resolve(null);
    const rate = opt.vary === false ? 1 : 0.94 + Math.random() * 0.12; // 轻微变调，连击不机械
    return play('sfx/' + name + '.mp3', sfxGain, rate);
  }

  let cur = null, seq = 0; // 当前那句语音；seq 防止上一句还在加载时下一句已经开始，两句叠在一起
  function stopVoice() { seq++; if (cur) { try { cur.stop ? cur.stop() : cur.pause(); } catch (e) {} cur = null; } }
  async function playVoice(path) {
    if (mute.voice) return null;
    stopVoice(); const my = seq;
    const a = ctx(); if (!a) return null;
    const buf = await load(path);
    if (!buf || my !== seq) return null; // 加载期间已经切到下一句了，这句就不播
    const s = a.createBufferSource(); s.buffer = buf; s.connect(voiceGain); s.start();
    cur = s; s.onended = () => { if (cur === s) cur = null; }; return s;
  }
  const voice = id => playVoice('voice/' + id + '.mp3');

  /* 剧情固定台词：按原文查语音。id = fnv1a32(原文模板)，和 tools/extract_lines.py 算法一致。
   * 文件 assets/audio/story/<id>.mp3，清单 assets/audio/story/index.json（有哪些 id）。 */
  function fnv(s) {
    let h = 0x811c9dc5; const b = new TextEncoder().encode(String(s).trim());
    for (let i = 0; i < b.length; i++) { h ^= b[i]; h = Math.imul(h, 0x01000193) >>> 0; }
    return ('0000000' + h.toString(16)).slice(-8);
  }
  let story = null;
  const storyReady = fetch(BASE + 'story/index.json').then(r => r.ok ? r.json() : []).then(a => { story = new Set(a); }).catch(() => { story = new Set(); });
  const storyPath = text => (story && story.has(fnv(text))) ? 'story/' + fnv(text) + '.mp3' : null;
  /** 预加载一批台词（进事件时把整场都下好、解码好，播放时零等待） */
  async function preloadLines(texts) { await storyReady; (texts || []).forEach(t => { const p = storyPath(t); if (p) load(p); }); }
  /** 只播有录音的固定台词，没有就安静（不播通用反应） */
  async function line(text, raw) { await storyReady; const p = storyPath(raw || text) || storyPath(text); return p ? playVoice(p) : null; }
  /** 旁白 */
  async function narrate(text) { await storyReady; const p = storyPath(text); return p ? playVoice(p) : (stopVoice(), null); }
  const pick = n => 1 + Math.floor(Math.random() * n);
  const skill = id => voice('skill_' + id);
  const bark = kind => voice('bark_' + kind + (BARKS[kind] ? '_' + pick(BARKS[kind]) : ''));
  let lastBark = 0;
  function barkSometimes(kind, p = 0.35, gapMs = 4000) { // 命中这类高频台词别每次都说
    const now = Date.now(); if (now - lastBark < gapMs || Math.random() > p) return null;
    lastBark = now; return bark(kind);
  }

  function exprKey(e) { const v = EXPR[e]; return v === 1 ? e : (v || 'normal'); }
  /** Kiki 说一句：固定台词播它自己的录音；AI 聊天回复（没有录音）才走实时合成或通用反应。
   *  传原文模板（含 {n}）最准；传替换过名字的文本也会先试一次。 */
  async function say(text, expression, raw) {
    if (mute.voice) return null;
    if (!story) await storyReady;
    const p = storyPath(raw || text) || storyPath(text);
    if (p) return playVoice(p);
    stopVoice();
    if (window.KIKI_LIVE_TTS) try {  // 线上没开实时合成，默认不去白等这一趟
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 9000);
      const r = await fetch('/api/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, expression }), signal: ctl.signal });
      clearTimeout(t);
      if (r.status === 200) {
        const url = URL.createObjectURL(await r.blob());
        const el = new Audio(url); el.volume = VOL.voice; el.onended = () => URL.revokeObjectURL(url);
        cur = el; await el.play(); return el;
      }
    } catch (e) { /* 走兜底 */ }
    return voice('chat_' + exprKey(expression) + '_' + pick(CHAT_N));
  }

  // BGM 用 <audio>，流式播放，不占解码内存
  const tracks = {}; let curBgm = null, pendingBgm;
  function fade(el, to, ms, done) {
    const from = el.volume, t0 = performance.now();
    (function step(t) { const k = Math.max(0, Math.min(1, (t - t0) / ms)); el.volume = from + (to - from) * k;
      if (k < 1) requestAnimationFrame(step); else if (done) done(); })(t0);
  }
  function bgm(name) {
    pendingBgm = name;
    if (curBgm && curBgm.name === name && !curBgm.el.paused) return;
    if (curBgm) { const old = curBgm.el; fade(old, 0, 600, () => old.pause()); curBgm = null; }
    if (!name || mute.bgm) return;
    const el = tracks[name] || (tracks[name] = Object.assign(new Audio(BASE + 'bgm/' + name + '.mp3'), { loop: true, preload: 'auto' }));
    el.volume = 0; curBgm = { name, el }; pendingBgm = undefined;
    const p = el.play();
    if (p && p.catch) p.catch(() => { if (curBgm && curBgm.el === el) { curBgm = null; pendingBgm = name; } }); // 没手势时被拒，unlock 后重试
    fade(el, VOL.bgm, 900);
  }

  function setMute(m) {
    Object.assign(mute, m);
    try {
      localStorage.setItem('kiki_mute', mute.sfx ? '1' : '0');
      localStorage.setItem('kiki_mute_voice', mute.voice ? '1' : '0');
      localStorage.setItem('kiki_mute_bgm', mute.bgm ? '1' : '0');
    } catch (e) {}
    if (mute.voice) stopVoice();
    if (mute.bgm && curBgm) { curBgm.el.pause(); curBgm = null; } else if (!mute.bgm && pendingBgm) bgm(pendingBgm);
  }
  function preload(list) { list.forEach(p => load(p)); }

  window.KikiAudio = { sfx, voice, skill, bark, barkSometimes, say, line, narrate, preloadLines, hasLine: t => !!storyPath(t), bgm, setMute, mute, preload, stopVoice, fnv };
})();
