/* 离线演示用的假后端（?demo=1 或接口连不上时）。按 engine.py 的公式简化移植，只为预览界面和特效，
   不是正式规则；正式对局一律走 /api/match/*。 */
(function () {
  const CARDS = {
    zhi1: ['zhi', 1, '打直球', '下回合多抽 1 张'], zhi2: ['zhi', 2, '当面表白', '对手上回合出傲娇，值 +10'],
    zhi3: ['zhi', 3, '深情告白', '自己上回合也出直球，值 +10'], zhi4: ['zhi', 4, '全垒打告白', '弃掉剩余手牌，每张值 +10'],
    zhi5: ['zhi', 5, '命中注定', '被克制时也拿克制 ×2'],
    ao1: ['ao', 1, '哼！', '对手下回合少抽 1 张'], ao2: ['ao', 2, '才不是呢', '偷看对手 2 张手牌'],
    ao3: ['ao', 3, '口是心非', '在对手的历史记录里显示成撒娇'], ao4: ['ao', 4, '冷战', '对手下回合只能出 1 张'],
    ao5: ['ao', 5, '绝对零度', '对手心态直接归零'],
    sa1: ['sa', 1, '拜托嘛', '自己心态 +10'], sa2: ['sa', 2, '委屈巴巴', '被克制时回血翻倍'],
    sa3: ['sa', 3, '抱抱', '下次抽牌保底 1 张 3★ 以上'], sa4: ['sa', 4, '贴贴', '回血可以超过 520'],
    sa5: ['sa', 5, '撒娇核爆', '回血翻倍'],
  };
  const BEATS = { zhi: 'ao', ao: 'sa', sa: 'zhi' };
  const SER = ['zhi', 'ao', 'sa'];
  const rnd = a => a[Math.floor(Math.random() * a.length)];
  const band = m => m >= 70 ? 'zhi' : m >= 30 ? 'ao' : 'sa';
  function drawOne(style) {
    const s = Math.random() < .5 ? style : rnd(SER);
    const r = Math.random() * 100, st = r < 45 ? 1 : r < 75 ? 2 : r < 93 ? 3 : r < 99 ? 4 : 5;
    return s + st;
  }
  const THOUGHTS = ['他上回合手牌掉得很快，这回合应该憋着大的……先试探一下。', '哼，这种程度的套路，我三岁就见过了。', '你在后面看着就好，这一手我有把握。', '心防还够，可以赌一把。', 'Bug，绝对是 bug……算了，换个思路。'];
  const OPP_LINES = ['就这？', '你的表情已经出卖你了。', '下一回合，你会求我手下留情。', '……有点意思。', '别眨眼。'];

  let M = null;
  function start(opponent, suggest) {
    const style = suggest || 'zhi';
    M = { round: 1, hist: [], k: { hp: 520, mood: 60, hand: [], style }, o: { hp: 520, mood: 60, hand: [], style: opponent.style || rnd(SER) }, force: null };
    for (let i = 0; i < 5; i++) { M.k.hand.push(drawOne(style)); M.o.hand.push(drawOne(M.o.style)); }
    return { match_id: 'm_demo', kiki_style: style, kiki_line: `行，这局走${{ zhi: '直球', ao: '傲娇', sa: '撒娇' }[style]}。`, state: state() };
  }
  function state() {
    return {
      round: M.round,
      kiki: { hp: M.k.hp, mood: M.k.mood, mood_band: band(M.k.mood), hand: [...M.k.hand], style: M.k.style, max_play: 0 },
      opp: { hp: M.o.hp, mood: M.o.mood, mood_band: band(M.o.mood), hand_count: M.o.hand.length },
      history: M.hist.map(r => ({ round: r.round, kiki: r.kiki.series, opp: r.opp.shown_series, kiki_damage: r.kiki.damage, opp_damage: r.opp.damage })),
    };
  }
  function choose(hand) { // 出张数最多的那一系里同名最多的组合
    const by = {}; hand.forEach(c => (by[CARDS[c][0]] = by[CARDS[c][0]] || []).push(c));
    const s = Object.keys(by).sort((a, b) => by[b].length - by[a].length)[0];
    const n = Math.min(by[s].length, 1 + Math.floor(Math.random() * 3));
    return by[s].sort((a, b) => CARDS[b][1] - CARDS[a][1]).slice(0, n);
  }
  function value(who, cards, oppSeries) {
    const p = M[who], main = cards.reduce((a, c) => CARDS[c][1] > CARDS[a][1] ? c : a), [s, star, name] = CARDS[main];
    const same = cards.filter(c => c === main).length, misc = cards.length - same;
    let v = same * star * 10 + misc * 10; const steps = [{ label: `${name}×${same}` + (misc ? ` + 杂牌×${misc}` : ''), value: v }];
    if (main === 'zhi4') { const rest = p.hand.length - cards.length; if (rest > 0) { v += 10 * rest; steps.push({ label: `全垒打 弃${rest}张 +${10 * rest}`, value: v }); } }
    const countered = BEATS[oppSeries] === s, mult = [];
    if (s === p.style) mult.push('风格');
    if (BEATS[s] === oppSeries || (main === 'zhi5' && countered)) mult.push('克制');
    if (same >= 5) mult.push('五连');
    for (const m of mult) { v *= 2; steps.push({ label: `×2 ${m}`, value: v }); }
    return { s, main, same, v, steps, countered, five: same >= 5, legend: same >= 5 && star === 5 };
  }
  function round(say) {
    const draws = { kiki: [], opp_count: 0 };
    if (M.round > 1) for (let i = 0; i < 2; i++) { if (M.k.hand.length < 8) { const c = drawOne(M.k.style); M.k.hand.push(c); draws.kiki.push(c); } if (M.o.hand.length < 8) { M.o.hand.push(drawOne(M.o.style)); draws.opp_count++; } }
    let kc;
    if (M.force) { // 演示：强行出五连 / 传说 / 指定某张牌（如 'zhi3'）
      const id = CARDS[M.force] ? M.force : M.force === 'legend' ? M.k.style + '5' : M.k.style + '1', n = CARDS[M.force] ? (M.nk || 2) : 5;
      for (let i = 0; i < n; i++) { M.k.hand.push(id); draws.kiki.push(id); }
      kc = M.k.hand.filter(c => c === id).slice(0, 5);
    } else kc = choose(M.k.hand);
    M.force = null;
    let oc = choose(M.o.hand);
    if (M.oforce && CARDS[M.oforce]) { oc = Array(M.no || 2).fill(M.oforce); M.o.hand.push(...oc); draws.opp_count += oc.length; } M.oforce = null;
    const ks = CARDS[kc[0]][0], os = CARDS[oc[0]][0];
    const calc = { kiki: value('k', kc, os), opp: value('o', oc, ks) };
    const out = { round: M.round };
    const sides = { kiki: ['k', 'o', kc], opp: ['o', 'k', oc] };
    const dmg = {}, heal = {}, mh = {}, fx = {};
    for (const w of ['kiki', 'opp']) {
      const c = calc[w]; fx[w] = [];
      dmg[w] = c.s === 'sa' ? Math.floor(c.v * 60 / 100 / 5) * 5 : c.v;
      heal[w] = c.s === 'sa' ? Math.floor(c.v / 2 / 5) * 5 * (c.main === 'sa5' ? 2 : 1) : 0;
      mh[w] = c.s === 'ao' ? Math.floor(c.v / 10) : 0;
      fx[w].push(CARDS[c.main][2] + '：' + CARDS[c.main][3]);
    }
    for (const w of ['kiki', 'opp']) { const [me, you, cards] = sides[w]; M[you].hp -= dmg[w]; cards.forEach(c => M[me].hand.splice(M[me].hand.indexOf(c), 1)); if (calc[w].main === 'zhi4') M[me].hand = []; }
    for (const w of ['kiki', 'opp']) { const [me] = sides[w]; if (heal[w]) { const before = M[me].hp; M[me].hp = Math.max(M[me].hp, Math.min(520, M[me].hp + heal[w])); heal[w] = M[me].hp - before; } }
    const mb = { kiki: M.k.mood, opp: M.o.mood };
    for (const w of ['kiki', 'opp']) { const [me, you] = sides[w]; M[you].mood = Math.max(0, M[you].mood - mh[w]); if (calc[w].main === 'ao5') M[you].mood = 0; }
    for (const w of ['kiki', 'opp']) {
      const [me, , cards] = sides[w], c = calc[w];
      out[w] = { cards, series: c.s, shown_series: c.main === 'ao3' ? 'sa' : c.s, main: c.main, steps: c.steps, value: c.v, damage: dmg[w], heal: heal[w], mood_hit: mh[w], countered: c.countered, five: c.five, legend: c.legend, discard: [], effects: fx[w], hp: Math.max(0, M[me].hp), mood: M[me].mood, mood_delta: M[me].mood - mb[w] };
    }
    let winner = null;
    if (M.k.hp <= 0 || M.o.hp <= 0) winner = M.k.hp > M.o.hp ? 'kiki' : M.o.hp > M.k.hp ? 'opp' : 'draw';
    out.winner = winner;
    M.k.hp = Math.max(0, M.k.hp); M.o.hp = Math.max(0, M.o.hp);
    M.hist.push(out);
    if (!winner) M.round++;
    const scr = M.scr || {}; M.scr = null;
    if (scr.thought !== undefined) return { sideline: say ? { reply: scr.reply || '哼，知道了。', mood_delta: 5, expression: 'proud' } : null, kiki_thought: scr.thought, opp_line: scr.opp || '', draws, record: out, state: state(), result: winner ? { winner, save: null, ending: null } : null };
    return {
      sideline: say ? { reply: rnd(['哼，用你说。', '……知道了，我会看着办的。', '你在场边喊得太大声了啦。', '嗯，这句我记下了。']), mood_delta: 5, expression: rnd(['happy', 'shy', 'proud']) } : null,
      kiki_thought: rnd(THOUGHTS), opp_line: rnd(OPP_LINES), draws, record: out, state: state(),
      result: winner ? { winner, save: null, ending: null } : null,
    };
  }
  window.Mock = { CARDS, start, round, force: (k, o, nk, no) => { if (M) { M.force = k; M.oforce = o || null; M.nk = nk || 0; M.no = no || 0; } },
    /** 练习赛用：这一回合的场边回复、心声、对手台词由教程指定 */
    script: o => { if (M) M.scr = o; } };
})();
