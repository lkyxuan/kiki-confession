"""平衡分析：受控对位的大量模拟。

用法：
  python -m sim.balance [局数] [旋钮=值 ...]
  例：python -m sim.balance 10000 ao_dmg_pct=70
旋钮会临时写进 engine.TUNE（不改文件），方便试数值。

看的指标（目标见 决策记录 / 平衡线程说明）：
  - 三系风格对位胜率（双方同段位、同熟练度、同心态，只差风格）→ 目标都接近 0.5
  - 三档开局心态胜率（对手心态 50）→ 目标接近 0.5
  - 回合数（目标中位 6–10）
  - 五连伤害占 520 的比例（目标 30%–50%）；5 张 5★ 传说是否一击破防
  - 实战混合（Kiki 带好感 vs 对手，沿用 selfplay 的随机分布）
"""
import random, statistics as st, sys
from collections import Counter, defaultdict
from engine import engine as E
from engine.engine import Player, new_match, start_round_draws, resolve_round, SERIES, MAX_HP, mood_band
from engine.rule_ai import choose, TEMPERS


def player(name, style, mood, prof, kiki=False, aff=0):
    p = Player(name=name, is_kiki=kiki, style=style, mood=mood, prof=dict(prof))
    if kiki:
        p.affection, p.trust = aff, 50
    return p


def play(k, o, rank, rng, track=None):
    m = new_match(k, o, rank, seed=rng.randrange(1 << 30))
    tk, to = rng.choice(TEMPERS), rng.choice(TEMPERS)
    while m.winner is None:
        start_round_draws(m)
        plays = {"kiki": choose(m, "kiki", tk, rng), "opp": choose(m, "opp", to, rng)}
        if track is not None:
            for w in ("kiki", "opp"):
                track["band_rounds"][(w, mood_band(m.side(w).mood))] += 1
        rec = resolve_round(m, plays, sideline_mood=0)
        if track is not None:
            for w in ("kiki", "opp"):
                r = rec[w]
                track["dmg"].append(r["damage"])
                track["swing"].append(r["damage"] + r["heal"])
                if r["five"]:
                    track["five"].append(r["damage"] + r["heal"])
                    track["five_series"][r["series"]] += 1
                if r["legend"]:
                    track["legend"].append(r["damage"])
                track["series_play"][r["series"]] += 1
    if track is not None:
        track["rounds"].append(len(m.history))
    return m.winner


def style_matrix(n, rng, track):
    """双方都按非 Kiki 选手、同段位同熟练度同心态，只差风格。"""
    res = {}
    per = max(1, n // 9)
    for a in SERIES:
        for b in SERIES:
            w = Counter()
            for _ in range(per):
                rank = rng.randint(1, 4)
                lo, hi = E.DATA["opp_prof_range"][str(rank)]
                pv = rng.randint(lo, hi)
                prof = {s: pv for s in SERIES}
                mood = rng.randint(30, 90)
                # 换边消除先后手偏差
                if rng.random() < 0.5:
                    win = play(player("A", a, mood, prof), player("B", b, mood, prof), rank, rng, track)
                    w["a" if win == "kiki" else "b" if win == "opp" else "d"] += 1
                else:
                    win = play(player("B", b, mood, prof), player("A", a, mood, prof), rank, rng, track)
                    w["a" if win == "opp" else "b" if win == "kiki" else "d"] += 1
            res[(a, b)] = (w["a"] + w["d"] / 2) / per
    return res


def mood_test(n, rng):
    """开局心态分三档，对手心态 50，其余相同（风格随机但双方一致）。"""
    out = {}
    per = max(1, n // 3)
    for band, (lo, hi) in {"zhi": (70, 100), "ao": (30, 69), "sa": (0, 29)}.items():
        w = 0.0
        for _ in range(per):
            rank = rng.randint(1, 4)
            lo2, hi2 = E.DATA["opp_prof_range"][str(rank)]
            prof = {s: rng.randint(lo2, hi2) for s in SERIES}
            style = rng.choice(SERIES)
            a, b = player("A", style, rng.randint(lo, hi), prof), player("B", style, 50, prof)
            if rng.random() < 0.5:
                win = play(a, b, rank, rng); w += 1 if win == "kiki" else 0.5 if win == "draw" else 0
            else:
                win = play(b, a, rank, rng); w += 1 if win == "opp" else 0.5 if win == "draw" else 0
        out[band] = w / per
    return out


def realistic(n, rng, track):
    """沿用 selfplay 的分布：Kiki 带好感/熟练度随机，对手按段位。"""
    wins = Counter(); sw = Counter(); sn = Counter()
    rk = defaultdict(list)
    for _ in range(n):
        rank = rng.randint(1, 4)
        lo, hi = E.DATA["opp_prof_range"][str(rank)]
        k = player("Kiki", rng.choice(SERIES), rng.randint(30, 90), {s: rng.randint(lo, hi) for s in SERIES}, True, rng.randint(0, 100))
        o = player("Opp", rng.choice(SERIES), rng.randint(30, 90), {s: rng.randint(lo, hi) for s in SERIES})
        before = len(track["rounds"])
        win = play(k, o, rank, rng, track)
        rk[rank].append(track["rounds"][before])
        wins[win] += 1
        for who, p in (("kiki", k), ("opp", o)):
            sn[p.style] += 1
            sw[p.style] += win == who
    return wins, {s: sw[s] / sn[s] for s in SERIES}, {r: st.median(v) for r, v in sorted(rk.items())}


def q(xs, p):
    xs = sorted(xs)
    return xs[min(len(xs) - 1, int(len(xs) * p))] if xs else None


def report(n=10000, seed=7):
    rng = random.Random(seed)
    print("TUNE", E.TUNE)
    t1 = defaultdict(list); t1.update(band_rounds=Counter(), five_series=Counter(), series_play=Counter())
    mat = style_matrix(n, rng, t1)
    print("\n风格对位胜率（行=我方风格，列=对方风格）")
    print("      " + "  ".join(f"{b:>5}" for b in SERIES) + "   平均")
    avg = {}
    for a in SERIES:
        avg[a] = sum(mat[(a, b)] for b in SERIES) / 3
        print(f"{a:>5} " + "  ".join(f"{mat[(a, b)]:5.2f}" for b in SERIES) + f"   {avg[a]:.3f}")
    md = mood_test(n, rng)
    print("\n开局心态三档胜率（对手心态 50）", {k: round(v, 3) for k, v in md.items()})
    t2 = defaultdict(list); t2.update(band_rounds=Counter(), five_series=Counter(), series_play=Counter())
    wins, sty, rk = realistic(n, rng, t2)
    R = t2["rounds"]
    print("\n实战混合", n, "局：胜负", dict(wins), "风格胜率", {s: round(v, 3) for s, v in sty.items()})
    print("回合：中位", st.median(R), "P10", q(R, .1), "P90", q(R, .9), "最长", max(R), "各段位中位", rk)
    print("6–10 回合占比", round(sum(6 <= r <= 10 for r in R) / len(R), 3))
    D = t2["dmg"]
    print("单回合伤害：中位", st.median(D), "P90", q(D, .9), "最大", max(D))
    F = t2["five"]
    if F:
        print("五连（伤害+回复）：次数", len(F), f"每局 {len(F)/n:.2f}", "中位", st.median(F),
              f"= {st.median(F)/MAX_HP:.0%} 心防", "P10", q(F, .1), "P90", q(F, .9),
              "30–50% 占比", round(sum(156 <= x <= 260 for x in F) / len(F), 3), "分系", dict(t2["five_series"]))
    L = t1["legend"] + t2["legend"]
    print("传说 5×5★：次数", len(L), "伤害", sorted(L)[:10], "一击破防", sum(x >= MAX_HP for x in L))
    print("出牌系别分布", dict(t2["series_play"]))
    return {"mat": mat, "avg": avg, "mood": md, "rounds": R, "five": F, "sty": sty}


if __name__ == "__main__":
    n = 10000
    for a in sys.argv[1:]:
        if "=" in a:
            k, v = a.split("=")
            E.TUNE[k] = int(v)
        else:
            n = int(a)
    report(n)
