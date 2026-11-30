"""1 万局随机自测 + 平衡统计。用法：python -m sim.selfplay [局数]"""
import json, random, sys, statistics as st, time
from collections import Counter, defaultdict
from engine.engine import Player, new_match, start_round_draws, resolve_round, validate_play, Match, HAND_MAX, MAX_HP, SERIES
from engine.rule_ai import choose, TEMPERS


def rand_player(rng, kiki, rank):
    lo, hi = {1: (10, 40), 2: (30, 60), 3: (50, 80), 4: (70, 100)}[rank]
    p = Player(name="Kiki" if kiki else "Opp", is_kiki=kiki, style=rng.choice(SERIES),
               mood=rng.randint(30, 90), prof={s: rng.randint(lo, hi) for s in SERIES})
    if kiki:
        p.affection, p.trust = rng.randint(0, 100), rng.randint(0, 100)
    return p


def run(n=10000, seed=1):
    rng = random.Random(seed)
    stats = defaultdict(list); wins = Counter(); style_w = Counter(); style_n = Counter()
    errors = []
    t = time.time()
    for g in range(n):
        rank = rng.randint(1, 4)
        k, o = rand_player(rng, True, rank), rand_player(rng, False, rank)
        m = new_match(k, o, rank, seed=rng.randrange(1 << 30))
        tk, to = rng.choice(TEMPERS), rng.choice(TEMPERS)
        while m.winner is None:
            start_round_draws(m)
            for p in (m.kiki, m.opp):
                if len(p.hand) > HAND_MAX: errors.append((g, "hand>max", len(p.hand)))
                if not p.hand: errors.append((g, "empty hand"))
            # 随机注入非法提议，检查校验
            if rng.random() < 0.05:
                bad = list(m.kiki.hand) + ["zhi5"]
                if validate_play(m.kiki, bad) is None and len({c[:2] for c in bad}) > 1:
                    errors.append((g, "validate passed illegal"))
            plays = {"kiki": choose(m, "kiki", tk, rng), "opp": choose(m, "opp", to, rng)}
            rec = resolve_round(m, plays, sideline_mood=rng.randint(-10, 10))
            for w in ("kiki", "opp"):
                p = m.side(w)
                if p.hp < 0: errors.append((g, "hp<0"))
                if not (0 <= p.mood <= 100): errors.append((g, "mood", p.mood))
                if p.hp > MAX_HP and "贴贴：回血可超过 520" not in sum([r[w]["effects"] for r in m.history], []):
                    errors.append((g, "hp>520 without overheal", p.hp))
                stats["dmg"].append(rec[w]["damage"])
            if m.round > 250: errors.append((g, "loop")); break
        # 存档往返
        m2 = Match.from_dict(json.loads(json.dumps(m.to_dict())))
        if m2.to_dict() != m.to_dict(): errors.append((g, "serialize"))
        stats["rounds"].append(len(m.history)); wins[m.winner] += 1
        for who, p in (("kiki", k), ("opp", o)):
            style_n[p.style] += 1
            if m.winner == who: style_w[p.style] += 1
        if m.history[-1]["round"] >= 200: stats["safety"].append(g)
    R = sorted(stats["rounds"]); D = sorted(stats["dmg"])
    print(f"{n} 局，用时 {time.time()-t:.1f}s，错误 {len(errors)}")
    for e in errors[:10]: print("  ", e)
    print("回合：中位", st.median(R), "P10", R[n//10], "P90", R[n*9//10], "最长", R[-1], "触发安全上限", len(stats["safety"]))
    print("单回合伤害：中位", st.median(D), "P90", D[len(D)*9//10], "最大", D[-1])
    print("胜负", dict(wins))
    print("各风格胜率", {s: round(style_w[s]/style_n[s], 3) for s in SERIES})
    return errors


if __name__ == "__main__":
    errs = run(int(sys.argv[1]) if len(sys.argv) > 1 else 10000)
    sys.exit(1 if errs else 0)
