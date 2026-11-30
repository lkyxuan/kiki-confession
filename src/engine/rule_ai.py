"""规则 AI：大模型超时/不合法时的兜底出牌，也用于自测和平衡模拟。"""
from __future__ import annotations
import random
from collections import Counter
from .engine import CARDS, SERIES, BEATS, Match, compute_value, main_card

TEMPERS = ["激进", "谨慎", "爱诈", "稳健"]


def candidates(m: Match, who: str) -> list:
    p = m.side(who)
    out = []
    for s in SERIES:
        cs = sorted([c for c in p.hand if CARDS[c]["series"] == s], key=lambda c: -CARDS[c]["star"])
        if not cs:
            continue
        lim = p.max_play or len(cs)
        top = cs[0]
        same = [c for c in cs if c == top]
        opts = [cs[:lim], same[:lim], cs[-1:]]          # 全出 / 只出主牌组 / 出最小一张（留牌）
        for o in opts:
            key = tuple(sorted(o))
            if key not in [tuple(sorted(x)) for x in out]:
                out.append(list(o))
    return out


def predict(m: Match, who: str) -> dict:
    """根据对手可见历史预测对手出哪系的概率。"""
    opp = "opp" if who == "kiki" else "kiki"
    recent = [r[opp]["shown_series"] for r in m.history[-4:]]
    c = Counter(recent)
    return {s: (1 + c[s]) / (3 + len(recent)) for s in SERIES}


def score(m: Match, who: str, cards: list, pred: dict) -> float:
    ev = 0.0
    for s, pr in pred.items():
        r = compute_value(m, who, cards, s)
        v = r["value"]
        eff = v if r["series"] == "zhi" else v  # 撒娇=伤害+回血，傲娇=伤害+心态，粗略都按值算
        ev += pr * eff
    return ev


def choose(m: Match, who: str, temper: str = "稳健", rng: random.Random | None = None) -> list:
    rng = rng or random.Random()
    opts = candidates(m, who)
    if not opts:
        return []
    pred = predict(m, who)
    scored = sorted(opts, key=lambda o: -score(m, who, o, pred))
    if temper == "激进":
        return max(opts, key=lambda o: (len(o), score(m, who, o, pred)))
    if temper == "谨慎":
        # 心防高时留牌，低时全力
        if m.side(who).hp > 300 and len(scored) > 1:
            return min(scored[:2], key=len)
        return scored[0]
    if temper == "爱诈" and rng.random() < 0.3:
        return rng.choice(opts)
    return scored[0]
