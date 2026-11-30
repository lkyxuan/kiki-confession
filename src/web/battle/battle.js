/* 对战主流程（漫画格斗舞台）。入口与出口见 README.md。
   规则只在后端 engine 里算；这里只按 /api/match/round 返回的 Record 播演出。
   玩家是场边教练：不出牌，只喊话。Kiki 和对手各自把手边的牌甩到场中，牌变成招式砸向对方。 */
(function () {
  const $ = id => document.getElementById(id);
  const { wait, COLORS, NAME, anim } = FX;
  const CARDS = Mock.CARDS;                      // 牌名 / 星级 / 特性文字（与 engine/cards.json 一致）
  const BEATS = { zhi: 'ao', ao: 'sa', sa: 'zhi' };
  const BEAT_VERB = { zhi: '打穿', ao: '嫌弃', sa: '融化' };
  const MOOD_LABEL = { zhi: '自信', ao: '嘴硬', sa: '委屈' };
  const MAX_HP = 520;
  const qs = new URLSearchParams(location.search);
  const K = window.Kiki;
  const RETURN_URL = (r => r && /^\/(?![\/\\])/.test(r) ? r : '/web/home/index.html')(qs.get('return'));  // 只允许站内路径
  const esc = t => String(t == null ? '' : t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const TUT = qs.has('tutorial');   // 新手练习赛：前端脚本对局，不连服务器、不记胜负
  let DEMO = qs.has('demo') || TUT || location.protocol === 'file:';
  let matchId = null, state = null, opponent = null, busy = false, over = false, autoOn = false, autoTimer = 0;
  /* 自走玩法：开局定一次策略，之后 Kiki 自动连打 PLAN_EVERY 回合，再停下来让玩家换策略或说一句。练习赛不走这套。 */
  const PLAN_EVERY = 3, PLAN_CHIPS = ['主打直球', '主打傲娇', '主打撒娇', '大牌留着，先小牌试探', '手里有什么全压上', '盯着他上回合出的系去克'];
  let plan = '', planLeft = 0, planStat = { ok: 0, n: 0, dmg: 0 }, planAll = { ok: 0, n: 0, dmg: 0, said: 0 };
  // 这回合她有没有照策略打：只对能客观判断的策略给结论，判断不了返回 null
  function planCheck(text, rec, prevOpp) {
    if (!text) return null;
    const me = rec.kiki, n = (me.cards || []).length, ser = me.series, t = text;
    const hit = { zhi: /直球|直接|正面/, ao: /傲娇/, sa: /撒娇/ };
    const named = Object.keys(hit).filter(k => hit[k].test(t));
    if (named.length) return named.includes(ser);
    if (/全压|全出|梭哈|速战|一波|全部/.test(t)) return n >= 2;
    if (/留|试探|省|攒|稳/.test(t)) return n <= 1;
    if (/克/.test(t) && prevOpp) return ({ zhi: 'sa', ao: 'zhi', sa: 'ao' })[prevOpp] === ser;
    return null;
  }
  function renderPlan() {
    if (TUT) return;
    $('planText').textContent = plan ? '「' + plan + '」' : '你自己看着办';
    $('planStat').textContent = planStat.n ? `照做 ${planStat.ok}/${planStat.n} 回合 · 这几回合打出 ${planStat.dmg} 伤害` : '';
    $('planNext').textContent = planLeft > 0 ? `还有 ${planLeft} 回合后可以换策略` : '';
  }
  function planWindow(first) {
    // 停下来等玩家：定策略 / 换策略 / 照旧
    document.body.classList.remove('autoplay'); document.body.classList.add('planning');
    $('say').disabled = false; $('go').disabled = false; $('say').value = '';
    $('say').placeholder = first ? '开局定策略：看着她的手牌，说这局怎么打（之后她自己连打 3 回合）' : '可以换一条策略，或者跟她说句话；不说就照旧';
    $('go').textContent = first ? '就这么打！' : '照旧，继续';
    $('planChips').innerHTML = PLAN_CHIPS.map(c => `<button type="button" class="pchip">${c}</button>`).join('');
    $('planChips').querySelectorAll('.pchip').forEach(b => b.onclick = () => { $('say').value = b.textContent; updateGo(); $('f').requestSubmit ? $('f').requestSubmit() : $('go').click(); });
    if (!first) adv('kiki', ['三回合打完了。要换打法就说，不说我就照旧。', '停一下。教练，接下来怎么打？', '……看够了没？有话快说，没有我继续了。'][Math.floor(Math.random() * 3)], 'normal');
    if (matchMedia('(pointer:fine)').matches) $('say').focus();
  }
  function planStart(text) {
    if (text) { plan = text; planStat = { ok: 0, n: 0, dmg: 0 }; planAll.said++; }
    planLeft = PLAN_EVERY;
    document.body.classList.remove('planning'); document.body.classList.add('autoplay');
    $('planBar').hidden = false; $('planChips').innerHTML = ''; renderPlan();
  }
  let hand = [], oppCount = 0, shownHp = { kiki: MAX_HP, opp: MAX_HP }, moods = { kiki: 60, opp: 60 }, kikiStyle = 'zhi';
  let save = K.load();

  /* ---------- 角色立绘与姿势 ---------- */
  // 斜向视角用四分之三背身立绘（kiki/battle3q_*.webp），没有就用侧身版
  let KDIR = 'battle';
  const KPOSE_FULL = n => `/assets/kiki/${KDIR}_${n}.webp`;
  const KPOSE_HALF = { idle: 'normal', attack: 'proud', hit: 'nervous', win: 'happy', lose: 'sad' };
  let kFull = false, oppImg = null, oppPortraitUrl = '';
  function kikiPose(n) {
    const img = $('kImg');
    if (kFull) {
      const u = KPOSE_FULL(n); if (img.getAttribute('src') !== u) img.src = u;
      // 有动态片就叠上去：idle 循环；出招 / 受击放完回 idle；胜负停在最后一帧
      if (K.actor) K.actor(img).play('kiki_' + n, n === 'idle' ? {} : { once: true, then: n === 'attack' || n === 'hit' ? 'kiki_idle' : null, rate: Math.min(2, FX.speed) });
    }
    else K.setPortrait(img, n === 'idle' ? (moods.kiki >= 70 ? 'proud' : moods.kiki < 30 ? 'sad' : 'normal') : KPOSE_HALF[n]);
  }
  function kikiFace(expr) { K.setPortrait($('kFace'), expr || (moods.kiki >= 70 ? 'proud' : moods.kiki < 30 ? 'sad' : 'normal')); }
  const SIL = `<svg viewBox="0 0 200 300" aria-label="对手剪影"><path fill="#5a4590" stroke="#1b1420" stroke-width="5" d="M100 40c24 0 40 18 40 44 0 20-9 34-20 41l2 12c34 8 58 30 66 70l8 93H4l8-93c8-40 32-62 66-70l2-12c-11-7-20-21-20-41 0-26 16-44 40-44z"/><text x="100" y="110" text-anchor="middle" font-size="60" fill="#fff" font-family="sans-serif">?</text></svg>`;
  function setupOpponentSprite(o) {
    const box = $('opp');
    const url = o.portrait ? (o.portrait.startsWith('/') || o.portrait.startsWith('http') ? '' : '/') + o.portrait : '';
    oppPortraitUrl = url;
    if (!url) { box.innerHTML = SIL; $('oFace').remove(); return; }
    oppImg = new Image(); oppImg.alt = o.name;
    oppImg.onerror = () => { box.innerHTML = SIL; };
    oppImg.src = url; box.innerHTML = ''; box.appendChild(oppImg);
    $('oFace').src = url;
    // 有全身立绘（assets/opponents/full_NN.webp）就换上
    const m = /(\d+)\.(webp|png)$/.exec(url);
    if (m) K.art.probe(`/assets/opponents/full_${m[1]}.webp`, u => { if (u) { oppImg.src = u; box.classList.add('full'); oppNo = +m[1]; oppImg.onload = () => oppPose('idle'); } });
  }
  /** 对手动态片：opp{N}_idle / hit / win / skill_{系}，缺片就是静态立绘 + CSS 动作 */
  let oppNo = 0;
  function oppPose(n) {
    if (!oppImg || !oppNo || !K.actor) return;
    const a = K.actor(oppImg);
    if (n === 'ko') return a.stop();
    a.play(`opp${oppNo}_${n}`, n === 'idle' ? {} : { once: true, then: n === 'win' ? null : `opp${oppNo}_idle`, rate: Math.min(2, FX.speed), keep: n !== 'idle' });
  }
  const fighter = who => who === 'kiki' ? $('kiki') : $('opp');
  function hitPoint(who) { const b = fighter(who).getBoundingClientRect(), full = fighter(who).classList.contains('full'); return { x: b.left + b.width / 2, y: b.top + b.height * (full ? .32 : .42) }; }
  function replay(node, cls, ms) { node.classList.remove(cls); void node.offsetWidth; node.classList.add(cls); if (ms) setTimeout(() => node.classList.remove(cls), ms / FX.speed); }

  /* ---------- 接口 ---------- */
  async function api(path, body) {
    if (DEMO) return demoApi(path, body);
    const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok) { const e = new Error(path + ' ' + r.status); e.status = r.status; throw e; }
    return r.json();
  }
  function demoApi(path, body) {
    if (path === '/api/opponent/new') return { opponent: { id: 'o_demo', name: '毒舌天才·零', persona: '嘴比牌快的天才少年。', habits: [], portrait: 'assets/opponents/01.webp', style: 'ao', mood: 70, prof: { zhi: 30, ao: 55, sa: 40 }, temper: '爱诈', rank: 1 } };
    if (path === '/api/match/start') return Mock.start(body.opponent, body.suggest_style);
    if (path === '/api/match/round') return Mock.round(body.say);
  }

  /* ---------- 卡牌 ---------- */
  const SUIT_CH = { zhi: '直', ao: '傲', sa: '撒' };
  function cardHTML(id, who) {
    const [s, star, name, text] = CARDS[id];
    return `<div class="card s${star} ${s}" data-id="${id}" style="--c:${COLORS[s]}"><div class="art" style="background-image:url('${K.art.card(id, who)}')"></div><i class="foil"></i>` +
      `<span class="gem">${star * 10}</span><span class="suit">${SUIT_CH[s]}</span><span class="st">${'★'.repeat(star)}</span>` +
      `<div class="nm">${name}</div><div class="tx">${text}</div></div>`;
  }
  function cardEl(id, extra = '', who) { const t = document.createElement('div'); t.innerHTML = cardHTML(id, who); const d = t.firstChild; if (extra) d.className += ' ' + extra; return d; }
  let tipEl = null;
  function showTip(node, id) {
    const [s, star, name, text] = CARDS[id];
    hideTip(); tipEl = document.createElement('div'); tipEl.className = 'tip';
    tipEl.innerHTML = cardHTML(id) + `<div class="tipx"><b style="color:${COLORS[s]}">${name}</b> ${'★'.repeat(star)}<br>${NAME[s]}系 · 每张值 ${star * 10}${s === kikiStyle ? '（风格 ×2）' : ''}<br>${text}</div>`;
    document.body.appendChild(tipEl);
    const b = node.getBoundingClientRect();
    tipEl.style.left = Math.min(innerWidth - 252, Math.max(8, b.right + 12)) + 'px';
    tipEl.style.top = Math.max(8, Math.min(innerHeight - tipEl.offsetHeight - 8, b.top - 300)) + 'px';
  }
  function hideTip() { if (tipEl) { tipEl.remove(); tipEl = null; } }

  function layoutFan(box, n) { [...box.children].forEach((c, i) => { c.style.setProperty('--i', i); c.style.setProperty('--m', (n - 1) / 2); }); box.style.setProperty('--ov', -(0.3 + Math.max(0, n - 3) * .05)); }
  function renderHand(newIds = []) {
    const h = $('hand'); h.innerHTML = '';
    const startNew = hand.length - newIds.length;
    hand.forEach((id, i) => {
      const c = cardEl(id, newIds.length && i >= startNew ? 'new' : '');
      if (i >= startNew) c.style.animationDelay = (i - startNew) * 110 + 'ms';
      c.addEventListener('mouseenter', () => showTip(c, id)); c.addEventListener('mouseleave', hideTip);
      h.appendChild(c);
    });
    layoutFan(h, hand.length);
    $('handlbl').textContent = `Kiki 的手牌 ${hand.length}/8`;
  }
  function renderBacks(n, added = 0) {
    oppCount = n; const b = $('oppBacks');
    b.innerHTML = Array.from({ length: n }, (_, i) => `<div class="cardback o${i >= n - added ? ' new' : ''}"></div>`).join('');
    layoutFan(b, n); $('backlbl').textContent = `对手手牌 ${n}`;
  }

  /* ---------- HUD ---------- */
  function setHp(who, hp, instant) {
    shownHp[who] = hp;
    const k = who === 'kiki' ? 'k' : 'o';
    const pct = Math.max(0, Math.min(100, hp / MAX_HP * 100));
    $(k + 'Hp').style.width = pct + '%';
    if (instant) { $(k + 'Lag').style.transition = 'none'; $(k + 'Lag').style.width = pct + '%'; void $(k + 'Lag').offsetWidth; $(k + 'Lag').style.transition = ''; } else $(k + 'Lag').style.width = pct + '%';
    $(k + 'HpT').textContent = `心防 ${Math.max(0, Math.round(hp))}`;
    $(k + 'Bar').classList.toggle('over', hp > MAX_HP);
    $(k + 'Bar').classList.toggle('low', hp > 0 && hp <= MAX_HP * .25);
  }
  const moodBand = m => m >= 70 ? 'zhi' : m >= 30 ? 'ao' : 'sa';
  const moodHTML = (m, flip) => { const b = moodBand(m); return `<div class="mood ${b}" title="心态影响更容易抽到哪一系：自信→直球，嘴硬→傲娇，委屈→撒娇"><i style="width:${m}%"></i><span>心态 ${m} · ${MOOD_LABEL[b]}</span></div>`; };
  function renderChips() {
    const k = save && save.kiki || {};
    $('kStyle').innerHTML = `风格 <span style="color:${COLORS[kikiStyle]}">${NAME[kikiStyle]}</span> ×2`;
    $('kChips').innerHTML = moodHTML(moods.kiki) + (k.affection != null ? `<span class="pill">好感 <b>${k.affection}</b></span><span class="pill">信任 <b>${k.trust}</b></span>` : '');
    $('oChips').innerHTML = moodHTML(moods.opp);
    if (!busy) kikiFace();
  }
  function renderHist(history) {
    $('hist').innerHTML = (history || []).slice(-14).map(r => `<span class="pair" title="第 ${r.round} 回合：Kiki ${NAME[r.kiki]} / 对手 ${NAME[r.opp]}"><i class="${r.kiki}"></i><i class="${r.opp}"></i></span>`).join('');
  }
  function setRound(n, bump) { $('roundNo').textContent = `第 ${n} 回合`; if (bump) { anim($('roundNo'), [{ transform: 'rotate(-2deg) scale(1.6)' }, { transform: 'rotate(-2deg) scale(1)' }], { duration: 320, easing: 'cubic-bezier(.2,1.6,.4,1)' }); FX.Sound.bell(); } }
  function renderOpponent(o, intel) {
    $('oName').textContent = o.name;
    $('oTag').innerHTML = intel && intel.style ? `风格 <span style="color:${COLORS[intel.style]}">${NAME[intel.style]}</span>` : '风格 ???';
    setupOpponentSprite(o);
    const lines = [];
    lines.push(`<h3 style="font-size:19px">${esc(o.name)}</h3>` + (o.temper ? `<span class="pill">${esc(o.temper)}</span> ` : '') + (intel && intel.style ? `<span class="pill" style="background:${COLORS[intel.style]};color:#fff">风格：${NAME[intel.style]}</span>` : '<span class="pill">风格：未知</span>'));
    if (o.persona) lines.push(`<p>${esc(o.persona)}</p>`);
    const hs = (intel && intel.habits) || [];
    lines.push(hs.length ? `<b>已知习惯</b><ul>${hs.map(h => `<li>${esc(h)}</li>`).join('')}</ul>` : '<p class="note">还没有解锁对手的习惯。赛前看录像、和对手聊天能拿到情报，Kiki 出牌时会用上。</p>');
    if (intel && intel.notes && intel.notes.length) lines.push(`<b>赛前套到的话</b><ul>${intel.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>`);
    lines.push('<p class="note">克制：直球打穿傲娇，傲娇嫌弃撒娇，撒娇融化直球。克制 ×2，出自己风格的牌 ×2，五张同名再 ×2。</p>');
    $('intel').innerHTML = lines.join('');
  }
  const log = (t, cls = '', extra = '') => { const d = document.createElement('div'); d.className = 'msg ' + cls; d.textContent = t; if (extra) d.insertAdjacentHTML('beforeend', `<span class="d">${esc(extra)}</span>`); $('log').appendChild(d); $('log').scrollTop = 1e9; };

  /* ---------- 气泡 ---------- */
  const timers = {};
  function bub(id, text, ms) { const e = $(id); clearTimeout(timers[id]); if (!text) { e.classList.remove('on'); return; } e.textContent = text; e.classList.add('on'); if (ms) timers[id] = setTimeout(() => e.classList.remove('on'), ms / FX.speed); }
  /* ---------- 场边 ADV 对话框：名牌 + 打字机 + 表情头像，点一下跳过打字 ---------- */
  let advTok = 0, advSkip = false;
  const ADV_NAME = { kiki: 'Kiki', think: 'Kiki · 心声', sys: '场边' };
  async function adv(who, text, expr) {
    const tok = ++advTok, box = $('adv'), line = $('advLine');
    box.dataset.who = who; box.classList.remove('done'); advSkip = false;
    $('advName').textContent = who === 'me' ? ((save && save.player_name) || '你') : ADV_NAME[who] || who;
    if (who !== 'me') K.setPortrait($('advFace'), expr || (moods.kiki >= 70 ? 'proud' : moods.kiki < 30 ? 'sad' : who === 'think' ? 'nervous' : 'normal'));
    box.classList.toggle('shaky', who === 'think' && moods.kiki < 30);
    line.textContent = '';
    const step = (who === 'think' && moods.kiki < 30 ? 14 : 24);
    for (const ch of String(text)) { if (tok !== advTok) return; if (advSkip) { line.textContent = text; break; } line.textContent += ch; await wait(step); }
    if (tok === advTok) box.classList.add('done');
  }
  const think = t => adv('think', t);
  const unthink = () => {};

  /* ---------- 甩牌 ---------- */
  function slotPos(slot, i, n, cw) { const s = FX.center(slot), off = (i - (n - 1) / 2) * Math.min(cw * .42, cw * 1.6 / Math.max(1, n)); return { x: s.x - cw / 2 + off, y: s.y - cw * .75 + Math.abs(off) * .12, rot: off / cw * 22 }; }
  function throwCard(c, from, to, dir, delay) {
    // 预备（后拉）→ 旋转飞出 → 落点压扁回弹
    const dx = to.x - from.left, dy = to.y - from.top;
    c.style.left = from.left + 'px'; c.style.top = from.top + 'px';
    const kf = [
      { transform: 'translate(0,0) rotate(0deg) scale(.82)', offset: 0, easing: 'cubic-bezier(.3,0,.6,1)' },
      { transform: `translate(${-dir * 26}px,${-18}px) rotate(${-dir * 24}deg) scale(.82)`, offset: .2, easing: 'cubic-bezier(.5,0,.2,1)' },
      { transform: `translate(${dx * .55}px,${dy * .55 - 70}px) rotate(${dir * 400}deg) scale(1.12)`, offset: .62, easing: 'cubic-bezier(.2,.6,.4,1)' },
      { transform: `translate(${dx}px,${dy}px) rotate(${dir * 720 + to.rot}deg) scale(1.2,.84)`, offset: .86 },
      { transform: `translate(${dx}px,${dy}px) rotate(${dir * 720 + to.rot}deg) scale(.95,1.06)`, offset: .93 },
      { transform: `translate(${dx}px,${dy}px) rotate(${dir * 720 + to.rot}deg) scale(1)`, offset: 1 }];
    const an = anim(c, kf, { duration: 560, delay, fill: 'both' });
    return an.finished.then(() => {
      c.style.left = to.x + 'px'; c.style.top = to.y + 'px'; c.style.transform = `rotate(${to.rot}deg)`; an.cancel();
      FX.Sound.card(); FX.burst(to.x + c.offsetWidth / 2, to.y + c.offsetHeight, { color: ['#fff', '#1b1420'], n: 8, speed: 4, size: 3, life: 14, dir: -Math.PI / 2, spread: 2.6 });
    }).catch(() => {});
  }
  function cover(c, o) { const v = document.createElement('div'); v.className = 'cover cardback' + (o ? ' o' : ''); v.style.width = '100%'; v.style.border = '0'; v.style.boxShadow = 'none'; c.appendChild(v); }
  async function kikiThrows(ids) {
    const els = [...$('hand').children], used = new Set(), picked = [];
    for (const id of ids) { const i = els.findIndex((e, j) => !used.has(j) && e.dataset.id === id); if (i >= 0) { used.add(i); picked.push(els[i]); } }
    for (const e of picked) { e.classList.add('pick'); FX.Sound.card(); await wait(90); }
    await wait(260);
    kikiPose('attack'); replay($('kiki'), 'atk', 520); FX.Sound.whoosh();
    const jobs = [], flies = picked.map((src, i) => {
      const b = src.getBoundingClientRect(), c = cardEl(src.dataset.id, 'fly'); cover(c); document.body.appendChild(c);
      const p = slotPos($('kSlot'), i, picked.length, c.offsetWidth); src.classList.add('ghost');
      jobs.push(throwCard(c, b, p, 1, i * 70)); return c;
    });
    await Promise.all(jobs); kikiPose('idle');
    return flies;
  }
  async function oppThrows(ids) {
    const backs = [...$('oppBacks').children].slice(-ids.length), fb = $('oppBacks').getBoundingClientRect();
    replay($('opp'), 'atk', 520);
    const jobs = [], flies = ids.map((id, i) => {
      const b = backs[i] ? backs[i].getBoundingClientRect() : { left: fb.left + fb.width / 2, top: fb.top };
      const c = cardEl(id, 'fly', 'opp'); cover(c, true); document.body.appendChild(c);
      const p = slotPos($('oSlot'), i, ids.length, c.offsetWidth); if (backs[i]) backs[i].classList.add('ghost');
      jobs.push(throwCard(c, b, p, -1, i * 70)); return c;
    });
    await Promise.all(jobs);
    return flies;
  }
  async function reveal(list) {
    for (const c of list) {
      const cov = c.querySelector('.cover'), base = c.style.transform || '';
      anim(c, [{ transform: base + ' rotateY(0) scale(1)' }, { transform: base + ' rotateY(90deg) scale(1.18)' }, { transform: base + ' rotateY(0) scale(1.08)', offset: .8 }, { transform: base + ' rotateY(0) scale(1)' }], { duration: 380, easing: 'ease-in-out' });
      FX.Sound.flip(); await wait(170); if (cov) cov.remove(); await wait(50);
    }
    await wait(200);
  }
  function verdict(rec) {
    const k = rec.kiki.series, o = rec.opp.series, v = $('verdict');
    let t, sub, c;
    if (BEATS[k] === o) { t = '克制！'; sub = `Kiki 的${NAME[k]}${BEAT_VERB[k]}了${NAME[o]}`; c = COLORS[k]; }
    else if (BEATS[o] === k) { t = '被克制……'; sub = `对手的${NAME[o]}${BEAT_VERB[o]}了${NAME[k]}`; c = COLORS[o]; }
    else { t = '硬碰硬！'; sub = `${NAME[k]} 对 ${NAME[o]}`; c = '#ffd84d'; }
    v.innerHTML = `${t}<small>${sub}</small>`; v.style.color = c; v.classList.add('on');
    FX.Sound.tone(BEATS[k] === o ? 660 : 330, BEATS[k] === o ? 990 : 220, .18, 'square', .1);
  }
  function effects(rec) {
    const mk = (side, c) => (side.effects || []).map((e, i) => `<span style="animation-delay:${i * 140}ms;--c:${c}">${esc(e)}</span>`).join('');
    $('kFx').innerHTML = mk(rec.kiki, COLORS[rec.kiki.series]); $('oFx').innerHTML = mk(rec.opp, COLORS[rec.opp.series]);
  }
  function burnDiscards(ids) {
    const els = [...$('hand').children].filter(e => !e.classList.contains('ghost'));
    ids.forEach(id => { const e = els.find(x => x.dataset.id === id && !x.classList.contains('burn')); if (e) e.classList.add('burn'); });
  }

  /* ---------- 一方出招 ---------- */
  const power = side => Math.min(1, Math.sqrt(side.value / 420) * (side.five ? 1.25 : 1));
  async function playSide(who, rec, flies) {
    const side = rec[who], other = who === 'kiki' ? 'opp' : 'kiki';
    const [, , mainName] = CARDS[side.main];
    const same = side.cards.filter(c => c === side.main).length, p = power(side), dir = who === 'kiki' ? 1 : -1;
    const whoName = who === 'kiki' ? 'Kiki' : opponent.name;
    if (side.legend) await FX.legend({ series: side.series, name: mainName, cardHTML: cardHTML(side.main, who), owner: who === 'kiki' ? 'Kiki ' : '对手' });
    if (who === 'kiki') { if (side.legend) K.audio('bark', 'legend'); else if (side.five) K.audio('bark', 'five'); else K.audio('skill', side.main); }
    const clip = who === 'kiki' ? await new Promise(r => K.art.hasVideo(K.art.video(side.main), r)) : null;
    await FX.cutin({ video: clip, side: who === 'kiki' ? 'k' : 'o', series: side.series, name: mainName, count: same, who: whoName, steps: side.steps, five: side.five,
      pic: who === 'kiki' ? K.art.card(side.main) : (oppPortraitUrl || K.art.card(side.main)) });
    // 场上的牌化成招式
    const slot = FX.center(who === 'kiki' ? $('kSlot') : $('oSlot'));
    (flies[who] || []).forEach(c => { anim(c, [{ transform: c.style.transform + ' scale(1)', opacity: 1 }, { transform: c.style.transform + ' scale(1.5) rotate(40deg)', opacity: 0 }], { duration: 220, fill: 'forwards' }).onfinish = () => c.remove(); });
    FX.burst(slot.x, slot.y, { color: [COLORS[side.series], '#fff'], n: 24, speed: 8, size: 5, life: 24, kind: side.series === 'sa' ? 'heart' : side.series === 'ao' ? 'shard' : 'star' });
    if (who === 'kiki') kikiPose('attack'); else oppPose('skill_' + ({ zhi: 'zhiqiu', ao: 'aojiao', sa: 'sajiao' })[side.series]);
    replay(fighter(who), 'atk', 520);
    await wait(120);
    const b = hitPoint(other), me = hitPoint(who);
    await FX.skill(side.main, { a: { x: slot.x, y: slot.y }, b, me, dir, p, toEl: fighter(other), selfEl: fighter(who) });
    // 命中：先定格（hit-stop），再受击
    const victim = fighter(other);
    if (side.damage) {
      if (other === 'kiki') { kikiPose('hit'); kikiFace('nervous'); K.audio('barkSometimes', 'hurt'); } else K.audio('barkSometimes', 'hit');
      if (other !== 'kiki') oppPose('hit');
      victim.style.transition = 'none'; victim.style.filter = 'brightness(2.6) contrast(1.2)'; victim.style.transform = `translateX(${dir * 10}px) scale(.96,1.04)`;
      await wait(60 + p * 110);
      victim.style.filter = ''; victim.style.transform = ''; victim.style.transition = '';
      replay(victim, 'hit', 600);
      FX.popNum(b.x, b.y - 30, '-' + side.damage, COLORS[side.series], { big: p > .6, dx: dir * 60 });
      setHp(other, shownHp[other] - side.damage);
    } else FX.popNum(b.x, b.y - 30, '没打中？', '#fff', { cls: 'small' });
    if (side.mood_hit) setTimeout(() => FX.popNum(b.x, b.y + 60, '心态 -' + side.mood_hit, '#c9ecff', { cls: 'small', dx: dir * 30 }), 240 / FX.speed);
    if (side.heal) { FX.heal(b, me, side.heal); setTimeout(() => { FX.popNum(me.x, me.y - 20, '+' + side.heal, '#7dffb0', { dx: -dir * 30 }); setHp(who, shownHp[who] + side.heal); }, 380 / FX.speed); }
    await wait(620);
    if (who === 'kiki') kikiPose('idle'); else if (side.damage) { kikiPose('idle'); kikiFace(); }
  }

  /* ---------- 一回合 ---------- */
  async function playRound(say) {
    if (busy || over || !matchId) return;
    clearTimeout(autoTimer);
    busy = true; $('go').disabled = true; $('say').disabled = true; hideTip();
    $('kFx').innerHTML = ''; $('oFx').innerHTML = '';
    const roundNo = state ? state.round : 1;
    if (say) { log('你：' + say, 'me'); adv('me', say); }
    log(`—— 第 ${roundNo} 回合 ——`, 'sys');
    $('go').textContent = '出牌中…';
    if (!say) adv('think', '……');
    let res;
    try { res = await api('/api/match/round', { match_id: matchId, say: say || '' }); }
    catch (e) {
      console.error(e); unthink(); busy = false; $('go').disabled = $('say').disabled = false; if (!TUT) { planLeft = 0; document.body.classList.remove('autoplay'); document.body.classList.add('planning'); } updateGo();
      if (e.status === 404 || e.status === 400) return fatal('这一局断线了', '服务器重启过，这局的进度没保住。回到日常再开一局吧，存档还在。');
      log('连接出错了，再点一次「开打」试试。', 'sys'); adv('kiki', '信号不好……再喊我一次。', 'nervous'); return;
    }
    const rec = res.record, flies = {};
    try {
      // 场边喊话
      if (res.sideline) {
        const d = res.sideline.mood_delta; log('Kiki：' + res.sideline.reply, '', d ? `心态 ${d > 0 ? '+' : ''}${d}` : '');
        if (say) await wait(500); K.audio('say', res.sideline.reply, res.sideline.expression || 'normal'); await adv('kiki', res.sideline.reply, res.sideline.expression); kikiFace(res.sideline.expression);
        if (!TUT) { $('planReply').innerHTML = 'Kiki：' + esc(res.sideline.reply) + (d ? ` <i class="${d > 0 ? 'up' : 'down'}">心态 ${d > 0 ? '+' : ''}${d}</i>` : ''); $('planReply').hidden = false; await wait(900); }
        if (d) { const hp = hitPoint('kiki'); FX.popNum(hp.x, hp.y - 60, `心态 ${d > 0 ? '+' : ''}${d}`, d > 0 ? '#7dffb0' : '#ff9a8a', { cls: 'small' }); moods.kiki = Math.max(0, Math.min(100, moods.kiki + d)); renderChips(); }
        if (res.sideline.egg === 'backdoor' || (res.sideline.egg || '').startsWith('detail') || res.sideline.egg === 'promise_kept') { const hp = hitPoint('kiki'); FX.burst(hp.x, hp.y, { color: ['#ff8a1f', '#ffd1ea'], n: 60, speed: 6, kind: 'heart', life: 70, grav: -.06, size: 7 }); }
        if (res.sideline.save) save = res.sideline.save;
        await wait(700);
      }
      // 摸牌
      const drawn = (res.draws && res.draws.kiki) || [];
      if (drawn.length) { hand = hand.concat(drawn); renderHand(drawn); FX.Sound.card(); }
      if (res.draws && res.draws.opp_count) renderBacks(oppCount + res.draws.opp_count, res.draws.opp_count);
      await wait(drawn.length ? 520 : 80);
      // 心声 + 对手台词
      if (res.kiki_thought) { log('（Kiki 心声）' + res.kiki_thought, 'sys'); await think(res.kiki_thought); } else unthink();
      if (res.opp_line) { bub('oSay', res.opp_line, 3200); log(opponent.name + '：' + res.opp_line, 'them'); }
      await wait(res.kiki_thought ? 520 : 150);
      if (rec.kiki.five || rec.kiki.legend) $('kiki').classList.add('hype');
      if (rec.opp.five || rec.opp.legend) $('opp').classList.add('hype');
      // 双方同时把牌甩到场中（暗出）
      const both = await Promise.all([kikiThrows(rec.kiki.cards), wait(120).then(() => oppThrows(rec.opp.cards))]);
      flies.kiki = both[0]; flies.opp = both[1];
      renderBacks(Math.max(0, oppCount - rec.opp.cards.length));
      await wait(260); unthink();
      // 翻牌
      await reveal([...flies.kiki, ...flies.opp]);
      verdict(rec);
      if (rec.kiki.discard && rec.kiki.discard.length) burnDiscards(rec.kiki.discard);
      if (rec.opp.discard && rec.opp.discard.length) renderBacks(Math.max(0, oppCount - rec.opp.discard.length));
      await wait(700); $('verdict').classList.remove('on');
      // 出招：小的先，大的压轴
      const order = ['kiki', 'opp'].sort((a, b) => (rec[a].legend - rec[b].legend) || (rec[a].five - rec[b].five) || (rec[a].value - rec[b].value));
      for (const w of order) await playSide(w, rec, flies);
      effects(rec);
      if (!TUT) {
        const prevOpp = (state && state.history && state.history.length) ? state.history[state.history.length - 1].opp : null;
        const ok = planCheck(plan, rec, prevOpp), dmg = rec.kiki.damage || 0;
        if (ok !== null) {
          planStat.n++; planAll.n++; if (ok) { planStat.ok++; planAll.ok++; planStat.dmg += dmg; planAll.dmg += dmg; }
          $('kFx').insertAdjacentHTML('afterbegin', `<span class="fxtag plan ${ok ? 'ok' : 'no'}">${ok ? '✓ 照你的策略打' + (dmg ? '，打出 ' + dmg : '') : '✗ 这回合她没照做'}</span>`);
          log(ok ? `Kiki 照你的策略「${plan}」打了这一手` : `Kiki 这回合没按「${plan}」打`, 'sys');
        }
        planLeft = Math.max(0, planLeft - 1); renderPlan();
      }
      const sum = w => { const x = rec[w]; return `${CARDS[x.main][2]}×${x.cards.length}，值 ${x.value}` + (x.damage ? `，伤害 ${x.damage}` : '') + (x.heal ? `，回复 ${x.heal}` : '') + (x.mood_hit ? `，打击心态 ${x.mood_hit}` : ''); };
      log(`Kiki：${sum('kiki')}`, 'sys'); log(`对手：${sum('opp')}`, 'sys');
      [...(rec.kiki.effects || []), ...(rec.opp.effects || [])].forEach(e => log('· ' + e, 'sys'));
      // 以服务端为准
      setHp('kiki', rec.kiki.hp); setHp('opp', rec.opp.hp);
      moods.kiki = rec.kiki.mood; moods.opp = rec.opp.mood; renderChips();
      if (rec.kiki.mood_delta) log(`Kiki 心态 ${rec.kiki.mood_delta > 0 ? '+' : ''}${rec.kiki.mood_delta}（现在 ${rec.kiki.mood}，${MOOD_LABEL[moodBand(rec.kiki.mood)]}）`, 'sys');
      await wait(res.result ? 300 : 900);
    } catch (e) { console.error(e); }
    // 收尾
    [...(flies.kiki || []), ...(flies.opp || [])].forEach(c => c.remove());
    $('verdict').classList.remove('on'); $('kiki').classList.remove('hype'); $('opp').classList.remove('hype'); unthink();
    state = res.state; hand = [...state.kiki.hand];
    // 下一回合的牌在这一回合结算完就抽好并亮出来：玩家是看着真实手牌给建议的
    const nd = (!res.result && res.next_draws && res.next_draws.kiki) || [];
    renderHand(nd.filter(id => hand.includes(id)).length === nd.length ? nd : []); if (nd.length) { FX.Sound.card(); log(`Kiki 抽到 ${nd.length} 张新牌，这回合的手牌就是这些`, 'sys'); }
    renderBacks(state.opp.hand_count, (res.next_draws && res.next_draws.opp_count) || 0); renderHist(state.history);
    setHp('kiki', state.kiki.hp, true); setHp('opp', state.opp.hp, true);
    moods.kiki = state.kiki.mood; moods.opp = state.opp.mood;
    $('kStatus').classList.toggle('on', !res.result && !!state.kiki.max_play);
    if (!res.result && state.kiki.max_play) { $('kStatus').textContent = `冷战中：下回合只能出 ${state.kiki.max_play} 张`; log(`冷战生效：Kiki 下回合只能出 ${state.kiki.max_play} 张`, 'sys'); }
    if (res.result && TUT) { renderChips(); return tutEnd(); }
    if (res.result) { busy = true; renderChips(); return finish(res.result); }
    if (TUT) { busy = false; renderChips(); kikiPose('idle'); setRound(state.round, true); $('go').disabled = $('say').disabled = false; return tutAfter(); }
    busy = false; renderChips(); kikiPose('idle');
    setRound(state.round, true);
    if (planLeft > 0) { $('go').textContent = '自动对战中…'; autoTimer = setTimeout(() => { if (!busy && !over) playRound(''); }, 1300 / FX.speed); }
    else planWindow(false);
  }
  function updateGo() {
    const v = $('say').value.trim();
    if (TUT) { $('go').textContent = v ? '喊完开打！' : '开打！'; return; }
    $('go').textContent = v ? '就这么打！' : ($('planBar').hidden ? '直接开打！' : '照旧，继续');
  }

  /* ---------- 结束 ---------- */
  const WIN_LINES = ['……看什么看，又不是为了你才赢的。', '看到没？这就叫实力。炸鸡配冰可乐，你请。', '赢了。你在场边喊的那几句……还算有点用。'];
  const LOSE_LINES = ['……Bug，绝对是 bug。你先别说话，陪我待一会儿。', '下次。下次一定赢回来。', '……今天手感不对。才不是我菜。'];
  async function finish(r) {
    over = true; clearTimeout(autoTimer); document.body.classList.remove('autoplay', 'planning');
    let next;
    if (!DEMO) next = K.finishMatch(r);
    else next = RETURN_URL;
    const win = r.winner === 'kiki', draw = r.winner === 'draw';
    await wait(250);
    FX.Sound.ko(); FX.flash('#fff', 320, 1); FX.shake(1);
    if (!draw) { const loser = win ? 'opp' : 'kiki'; fighter(loser).classList.add('ko'); }
    if (win) oppPose('ko'); else if (!draw) oppPose('win');
    kikiPose(win ? 'win' : draw ? 'idle' : 'lose'); kikiFace(win ? 'happy' : draw ? 'normal' : 'sad');
    if (win) $('kiki').classList.add('win');
    K.audio('bgm', null); if (!draw) K.audio('bark', win ? 'win' : 'lose');
    await FX.announce(draw ? '平局' : '破防！！', draw ? '双双破防' : (win ? 'Kiki' : opponent.name) + ' 获胜', 'ko');
    $('rTitle').textContent = win ? '破防成功！' : draw ? '平局' : '被破防了……';
    $('result').style.setProperty('--rcolor', win ? 'var(--kiki)' : draw ? 'var(--gold)' : '#8f7bff');
    $('result').style.setProperty('--rc', win ? 'rgba(255,138,31,.28)' : 'rgba(143,123,255,.22)');
    K.setPortrait($('rImg'), win ? 'happy' : draw ? 'normal' : 'sad', 0);
    const pick = a => a[Math.floor(Math.random() * a.length)];
    $('rLine').textContent = win ? pick(WIN_LINES) : draw ? 'Bug，绝对是 bug。再来一局。' : pick(LOSE_LINES);
    setTimeout(() => K.audio('line', $('rLine').textContent), 1800);   // 结算台词配音（语音线程的补丁）
    const s = r.save || save, rounds = state ? state.round : 0;
    $('rStat').innerHTML = `<span class="pill">打了 ${rounds} 回合</span>` + (planAll.n ? `<span class="pill">你定了 ${planAll.said} 次策略，她照做 ${planAll.ok}/${planAll.n} 回合，打出 ${planAll.dmg} 伤害</span>` : '') + (s ? `<span class="pill">累计 ${s.wins} 胜 ${s.losses} 负</span><span class="pill">段位「${K.rankName(s.rank)}」</span>` : '');
    $('rBtns').innerHTML = `<button class="btn big" id="rGo">${r.ending ? '她好像有话想对你说……' : win ? '一起回去' : '陪她回去'}</button>`;
    $('rGo').onclick = () => {
      try { window.parent !== window && window.parent.postMessage({ type: 'kiki:battle_end', result: r }, '*'); } catch (e) {}
      document.dispatchEvent(new CustomEvent('kiki:battle_end', { detail: r }));
      if (!qs.has('stay')) location.href = next;
    };
    if (win) { FX.Sound.win(); for (let i = 0; i < 5; i++) setTimeout(() => FX.burst(innerWidth * (.2 + Math.random() * .6), innerHeight * (.3 + Math.random() * .3), { color: ['#ff8a1f', '#ffd84d', '#ff5fa8', '#2f9bff'], n: 70, speed: 10, size: 6, life: 70, grav: .2, kind: i % 2 ? 'star' : 'dot' }), i * 260); }
    else FX.Sound.lose();
    $('result').classList.add('on'); $('rGo').focus();
  }
  function fatal(t, m) { $('fatalT').textContent = t; $('fatalM').textContent = m; $('fatal').classList.add('on'); try { sessionStorage.removeItem('kiki_match'); } catch (e) {} }

  /* ---------- 新手练习赛：五个回合把规则讲完，可随时跳过 ---------- */
  // 每步：before = 出牌前 Kiki 讲的话；force = [Kiki 的牌, 对手的牌, 张数, 张数]；after = 打完后的点评；hl = 高亮哪块界面
  const TUT_STEPS = [
    { hl: ['hand', 'oppBacks'], before: '规则就一条：直球克傲娇，傲娇克撒娇，撒娇克直球。两边同时把牌扣着甩出来，一回合只能出一个系。看好了，我出直球。点「开打」。',
      force: ['zhi1', 'ao1', 2, 1], thought: '他那表情，八成是傲娇。直球伺候。', opp: '陪练而已，随便打打。',
      after: '看到没？直球克傲娇，克制的一方值 ×2。猜中对手出哪个系，就赢了一半。' },
    { hl: ['hand', 'kBar'], before: '再看牌面：左上角是每张的值，一星 10、三星 30。同名的牌可以一起出，值相加。我这局的风格是直球，出直球再 ×2。',
      force: ['zhi3', 'zhi2', 2, 1], thought: '两张三星，再吃风格加成，够他喝一壶。', opp: '这次我也出直球。',
      after: '两边同系就是硬碰硬，谁也不克谁，各打各的。橙色那条是我的心防，谁先被打到 0 谁就破防。' },
    { hl: ['oBar'], before: '也有吃亏的时候。我要是还出直球，被他用撒娇克到，他的值就翻倍。先让你看一次。',
      force: ['zhi1', 'sa2', 1, 2], thought: '……应该不会那么巧吧。', opp: '拜托～让我一下嘛。',
      after: '……Bug，绝对是 bug。总之别让对手猜到你下一手。撒娇牌还会给他自己回心防，很烦。' },
    { hl: ['say', 'mic'], needSay: true, before: '轮到你了，教练。你不出牌，只能在场边跟我说话。在下面的输入框打一句，比如「出傲娇」，也可以点话筒用说的。说完点「开打」。',
      force: ['ao2', 'sa1', 2, 1], thought: '行吧，这次就信你一回。', opp: '诶？你们在商量什么？', reply: '哼，又不是为了你才听的。',
      after: '傲娇克撒娇，而且傲娇牌会打击对手的心态。心态掉了他就容易乱出牌。你说的话会影响我的心态，说得对我才听。正式比赛里你不用每回合都说：开局定一次策略，我自己连打三回合，再停下来听你的。' },
    { hl: ['hand'], before: '最后一招。五张同名的牌一起甩出去叫「五连」，在其他加成之上再 ×2。攒到了就是这个效果。',
      force: ['five', 'sa1', 0, 1], thought: '五张一起上。看好了！', opp: '等、等一下！',
      after: '这就是全部了：猜系、攒牌、看心态。正式比赛前可以先看对手录像、给我建议一个风格。走吧，教练。' },
  ];
  let tutI = 0, tutSkipEl = null;
  function tutHL(ids) { document.querySelectorAll('.tut-hl').forEach(e => e.classList.remove('tut-hl')); (ids || []).forEach(id => { const e = $(id); if (e) e.classList.add('tut-hl'); }); }
  function tutStep() {
    if (!tutSkipEl) {
      tutSkipEl = document.createElement('button'); tutSkipEl.className = 'qb tut-skip'; tutSkipEl.textContent = '跳过练习 ▶▶'; tutSkipEl.onclick = () => tutEnd(true);
      $('app').appendChild(tutSkipEl); $('auto').style.display = 'none';
    }
    const st = TUT_STEPS[tutI];
    Mock.force(st.force[0], st.force[1], st.force[2], st.force[3]); Mock.script({ thought: st.thought, opp: st.opp, reply: st.reply });
    tutHL(st.hl.concat(['go'])); adv('kiki', st.before, 'proud');
    $('say').placeholder = st.needSay ? '在这里打一句，比如：出傲娇' : '（这一回合直接点「开打」）';
    $('stage').textContent = `练习赛 · 第 ${tutI + 1} / ${TUT_STEPS.length} 课`;
    updateGo();
  }
  async function tutAfter() {
    const st = TUT_STEPS[tutI]; tutHL([]);
    $('go').disabled = true;
    await adv('kiki', st.after, tutI === 2 ? 'angry' : 'happy');
    tutI++;
    if (tutI >= TUT_STEPS.length) { await wait(900); return tutEnd(); }
    // 等玩家点一下「继续」再讲下一条
    $('go').disabled = false; $('go').textContent = '继续 ▶'; $('go').dataset.tut = 'next'; tutHL(['go']);
  }
  function tutEnd(skipped) {
    over = true; busy = true; tutHL([]); if (tutSkipEl) tutSkipEl.remove();
    try { K.setUi({ tutorial_done: true }); } catch (e) {}
    $('rTitle').textContent = skipped ? '练习跳过' : '练习完成！';
    $('result').style.setProperty('--rcolor', 'var(--kiki)');
    K.setPortrait($('rImg'), skipped ? 'normal' : 'happy', 0);
    $('rLine').textContent = skipped ? '行，那就直接上。不懂的随时点牌看说明。' : '还行，没我想的那么笨。……我是说，合格了。去打正式比赛吧。';
    $('rStat').innerHTML = '<span class="pill">直球 克 傲娇</span><span class="pill">傲娇 克 撒娇</span><span class="pill">撒娇 克 直球</span><span class="pill">克制 ×2</span><span class="pill">风格 ×2</span><span class="pill">五连 ×2</span>';
    $('rBtns').innerHTML = '<button class="btn big" id="rGo">回去准备正式比赛</button>';
    $('rGo').onclick = () => { location.href = RETURN_URL; };
    $('result').classList.add('on'); $('rGo').focus();
  }

  /* ---------- 进场短片（assets/video/arena_intro.webm，有就播，点一下或按键跳过） ---------- */
  function arenaIntro() {
    return new Promise(res => K.art.hasVideo('/assets/video/arena_intro.webm', url => {
      if (!url) return res();
      const d = document.createElement('div'); d.className = 'arena-intro';
      d.innerHTML = '<video muted playsinline preload="auto"></video><span>点一下跳过 ▶▶</span>';
      const v = d.firstChild; let done = false;
      const end = () => { if (done) return; done = true; removeEventListener('keydown', end); d.classList.add('out'); setTimeout(() => { d.remove(); res(); }, 260); };
      v.onended = end; v.onerror = end; d.onclick = end; addEventListener('keydown', end);
      setTimeout(end, 6500); setTimeout(() => { if (v.readyState < 2) end(); }, 1500);
      v.src = url; document.body.appendChild(d); v.play().catch(end);
    }));
  }

  /* ---------- 开场 VS ---------- */
  function intro(o) {
    return new Promise(res => {
      const d = document.createElement('div'); d.className = 'intro';
      const kImg = kFull ? KPOSE_FULL('idle') : K.art.expr('proud');
      d.innerHTML = `<div class="half k"><img src="${kImg}" alt=""><div class="nm"><small>风格 ${NAME[kikiStyle]} · 你的选手</small>Kiki</div></div>
        <div class="half o">${oppPortraitUrl ? `<img src="${oppPortraitUrl}" alt="">` : ''}<div class="nm" style="text-align:right"><small>${esc(o.temper || '对手')} · ${K.rankName(o.rank || save.rank)}赛</small><span></span></div></div><div class="vs">VS</div>`;
      d.querySelector('.half.o .nm span').textContent = o.name;
      document.body.appendChild(d); FX.Sound.cut(true); setTimeout(() => FX.Sound.boom(), 450);
      let done = false; const end = () => { if (done) return; done = true; d.classList.add('out'); setTimeout(() => { d.remove(); res(); }, 300); };
      d.onclick = end; setTimeout(end, 2300);
    });
  }

  /* ---------- 开局 ---------- */
  function goDemo(msg) { DEMO = true; document.body.classList.add('demo-on'); if (msg) log(msg, 'sys'); }
  async function boot() {
    FX.init();
    // 预取语音和音效，第一次出牌时不卡（语音线程的补丁）
    K.audio('preload', Object.keys(CARDS).map(id => 'voice/skill_' + id + '.mp3').concat(['start_1','start_2','start_3','hit_1','hit_2','hit_3','hurt_1','hurt_2','win_1','win_2','lose_1','lose_2','five','legend'].map(b => 'voice/bark_' + b + '.mp3')).concat(['card_throw','card_flip','ui_tick','whoosh','hit_ao','hit_sa','hit_zhi','hit_heavy','ko','legend','win','lose'].map(f => 'sfx/' + f + '.mp3')));
    if (DEMO && !TUT) document.body.classList.add('demo-on');
    if (TUT) document.body.classList.add('tut-on');
    K.art.bg($('bg'), ['manga_arena_diag', 'manga_arena']);
    $('coachName').textContent = (save && save.player_name && save.player_name !== '你') ? save.player_name : '你';
    K.art.preload(Object.keys(CARDS).map(K.art.card));
    if (innerWidth > 820) await new Promise(r => K.art.probe('/assets/kiki/battle3q_idle.webp', u => { if (u) { KDIR = 'battle3q'; document.body.classList.add('k3q'); } r(); }));
    await new Promise(r => K.art.probe(KPOSE_FULL('idle'), u => { kFull = !!u; r(); }));
    if (kFull) { $('kiki').classList.add('full'); K.art.preload(['attack', 'hit', 'win', 'lose'].map(KPOSE_FULL)); }
    kikiPose('idle'); kikiFace('normal');

    $('adv').addEventListener('click', e => { if (!e.target.closest('button')) advSkip = true; });
    const setMute = () => { $('mute').textContent = FX.Sound.on ? '音效' : '静音'; $('mute').classList.toggle('on', FX.Sound.on); };
    setMute(); $('mute').onclick = () => { FX.Sound.on = !FX.Sound.on; localStorage.setItem('kiki_mute', FX.Sound.on ? '0' : '1'); setMute(); K.audio('setMute', { sfx: !FX.Sound.on, voice: !FX.Sound.on, bgm: !FX.Sound.on }); };
    $('auto').onclick = () => { autoOn = !autoOn; $('auto').classList.toggle('on', autoOn); if (autoOn && !busy && !over) playRound($('say').value.trim()); else clearTimeout(autoTimer); };
    $('fast').onclick = () => { const s = FX.speed === 1 ? 2 : 1; FX.setSpeed(s); $('fast').textContent = '×' + s; $('fast').classList.toggle('on', s > 1); };
    const drawer = id => () => { const d = $(id), on = !d.classList.contains('on'); document.querySelectorAll('.drawer').forEach(x => x.classList.remove('on')); d.classList.toggle('on', on); };
    $('btnIntel').onclick = drawer('dIntel'); $('btnLog').onclick = drawer('dLog');
    document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('.drawer').classList.remove('on'));
    $('dFive').onclick = () => { Mock.force('five'); playRound(''); };
    $('dLegend').onclick = () => { Mock.force('legend'); playRound(''); };
    $('f').addEventListener('submit', e => {
      e.preventDefault(); if (busy) return;
      if (TUT) {
        if ($('go').dataset.tut === 'next') { delete $('go').dataset.tut; return tutStep(); }
        if (TUT_STEPS[tutI] && TUT_STEPS[tutI].needSay && !$('say').value.trim()) { adv('kiki', '先在下面的输入框里跟我说一句，随便说什么都行。', 'normal'); $('say').focus(); return; }
      }
      const t = $('say').value.trim(); $('say').value = '';
      if (!TUT) planStart(t);
      playRound(t);
    });
    $('say').addEventListener('input', () => { clearTimeout(autoTimer); updateGo(); });
    K.voice($('mic'), $('say'));
    addEventListener('keydown', e => { if (e.key === 'Escape') document.querySelectorAll('.drawer').forEach(x => x.classList.remove('on')); });

    // 正常流程：赛前页已调过 /api/match/start，用 Kiki.toBattle(startResp, opponent) 交接过来。
    // 直接打开本页（调试）时：自己找对手、自己开局；连不上服务器就进离线演示。
    const hand0 = !DEMO ? K.matchHandoff() : null;
    let st = hand0 && hand0.start, intel = hand0 && (hand0.intel || null);
    $('go').disabled = true;
    try {
      if (st) opponent = hand0.opponent;
      else if (!DEMO) {
        try {
          opponent = (await api('/api/opponent/new', { save })).opponent;
          st = await api('/api/match/start', { save, opponent, suggest_style: qs.get('style') || null });
        } catch (e) { console.warn(e); goDemo('连不上服务器，进入离线演示模式。'); }
      }
      if (DEMO) { opponent = demoApi('/api/opponent/new').opponent; if (TUT) Object.assign(opponent, { name: '陪练·木桩君', persona: '俱乐部的陪练，出牌很老实。', temper: '稳健', style: 'sa' }); st = demoApi('/api/match/start', { opponent, suggest_style: TUT ? 'zhi' : qs.get('style') }); log(TUT ? '练习赛：不计胜负，跟着 Kiki 学一遍规则。' : '离线演示：牌局由前端模拟，只用来看界面和特效。', 'sys'); }
      if (!intel) intel = {
        style: opponent.style_known ? opponent.style : null,
        habits: (opponent.unlocked || []).map(i => (opponent.habits || [])[i]).filter(Boolean),
        notes: opponent.intel || [],
      };
      matchId = st.match_id; state = st.state; kikiStyle = st.kiki_style;
      renderOpponent(opponent, intel);
      $('stage').textContent = TUT ? '练习赛 · 不计胜负' : `${K.rankName((save && save.rank) || 1)}赛 · 破防对决`;
      log(`对手：${opponent.name}`, 'sys'); log('Kiki：' + st.kiki_line);
      hand = [...state.kiki.hand]; moods.kiki = state.kiki.mood; moods.opp = state.opp.mood;
      setHp('kiki', state.kiki.hp, true); setHp('opp', state.opp.hp, true);
      renderChips(); renderHist(state.history); setRound(state.round);
      if (!qs.has('nointro') && state.round === 1 && !TUT) { await arenaIntro(); await intro(opponent); }
      renderHand(hand); renderBacks(state.opp.hand_count, state.opp.hand_count);
      if (state.round === 1) await FX.announce('第 1 回合', '破防对决，开战！');
      K.audio('bgm', 'battle');
      if (TUT) { $('go').disabled = false; return tutStep(); }
      adv('kiki', st.kiki_line); K.audio('bark', 'start');
      if (state.round > 1) { plan = ''; $('planBar').hidden = false; }
      planWindow(state.round === 1); updateGo();
    } catch (e) { console.error(e); fatal('开局失败', '没能连上赛场，回到日常再试一次。'); }
  }
  window.KikiBattle = { playRound, get state() { return state; }, get busy() { return busy; }, get over() { return over; } };
  boot();
})();
