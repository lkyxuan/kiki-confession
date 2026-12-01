"""对手习惯库：每条习惯都能被程序执行（录像和对局里真的会这么打）、能在录像里看出来、能被玩家说中。

AI 只给习惯换个说法（写进人设），习惯本身由程序按「打法性格 + 风格」挑，所以一定和数值一致。

（作品亮点索引见仓库根目录 HIGHLIGHTS.md · 习惯由程序执行，AI 只改写说法，所以录像里看到的规律在实战中一定成立。）
"""
from __future__ import annotations

import random

from engine import engine as E
from engine import rule_ai

SN = E.SERIES_NAME                      # {"zhi": "直球", ...}
ALIAS = {"zhi": ["直球", "直的", "红"], "ao": ["傲娇", "蓝"], "sa": ["撒娇", "粉"]}
BEATEN_BY = {v: k for k, v in E.BEATS.items()}   # BEATEN_BY[s] = 克制 s 的系

ROUND1 = ["第一回合", "第1回合", "开局", "开场", "第一手", "起手", "一上来", "一开始"]

# code -> 定义。text 用 {X} 表示参数系名；keys 是猜中用的关键词组（每组至少命中一个）；
# must 是 AI 改写后必须保留的词（{X} 会替换成系名）。
CATALOG = {
    "open_series": {
        "text": "开局前两回合都出{X}", "must": ["{X}"],
        "keys": [ROUND1 + ["前两", "前2", "头两", "前几"], "{X}"],
    },
    "style_loyal": {
        "text": "只要手里有{X}，就一定出{X}", "must": ["{X}"],
        "keys": [["一直", "总是", "老是", "只出", "最爱", "主打", "都是", "每回合", "一定", "专出", "就出"], "{X}"],
    },
    "probe_first": {
        "text": "第一回合只出 1 张试探", "must": ["1"],
        "keys": [ROUND1, ["一张", "1张", "1 张", "试探", "只出一", "单张", "一个"]],
    },
    "counter_switch": {
        "text": "被克制后，下回合马上换成能克你的系", "must": ["克"],
        "keys": [["被克", "克制", "吃亏", "输了一回合", "被压"], ["换", "改", "转", "反克", "克回来", "针对"]],
    },
    "stubborn": {
        "text": "被克了也不换系，接着出同一系", "must": ["不换"],
        "keys": [["被克", "克制", "吃亏", "被压"], ["不换", "死磕", "坚持", "还出", "继续", "头铁", "不改", "照出"]],
    },
    "allin_low": {
        "text": "心防低于 200 就把同系牌一口气全出", "must": ["200"],
        "keys": [["心防低", "血少", "残血", "快输", "血量低", "200", "危险", "低血", "没血", "血不多"],
                 ["全出", "全押", "梭哈", "全部", "all in", "一口气", "赌", "都出", "全打"]],
    },
    "hoard": {
        "text": "手牌不到 6 张时只出 1 张，攒够了才一口气出", "must": ["攒"],
        "keys": [["攒", "憋", "留牌", "存牌", "囤", "不舍得", "藏牌"]],
    },
    "heal_after_hit": {
        "text": "一回合被打掉 100 以上，下回合必出撒娇回血", "must": ["撒娇"],
        "keys": [["被打", "挨打", "打疼", "掉血", "伤害大", "重伤", "被打掉", "挨了", "受伤"], ["撒娇", "回血", "奶", "粉"]],
    },
    "mirror": {
        "text": "爱跟着对手上回合出的系出", "must": ["跟"],
        "keys": [["跟", "学", "模仿", "一样", "照着", "抄", "镜像", "同一个系"]],
    },
    "burst_every3": {
        "text": "每到第 3、6、9 回合就憋一波大的（3 张以上）", "must": ["3"],
        "keys": [["每三", "每3", "每 3", "三回合", "第三回合", "第3回合", "隔两", "周期", "3、6", "3,6", "三六九"]],
    },
}

EXCLUSIVE = [{"counter_switch", "stubborn", "mirror"}, {"style_loyal", "open_series"}, {"hoard", "burst_every3"}]

POOL = {
    "激进": ["allin_low", "burst_every3", "stubborn", "style_loyal", "mirror", "open_series"],
    "谨慎": ["probe_first", "hoard", "heal_after_hit", "counter_switch", "open_series"],
    "爱诈": ["mirror", "counter_switch", "open_series", "burst_every3", "probe_first"],
    "稳健": ["style_loyal", "open_series", "heal_after_hit", "stubborn", "probe_first", "hoard"],
}
# 开局就能在录像里看出来的习惯，保证每个对手至少有一条
VISIBLE = {"open_series", "style_loyal", "probe_first", "mirror"}


def habit_text(h: dict) -> str:
    return CATALOG[h["code"]]["text"].replace("{X}", SN.get(h.get("x") or "", ""))


def must_tokens(h: dict) -> list:
    return [t.replace("{X}", SN.get(h.get("x") or "", "")) for t in CATALOG[h["code"]]["must"]]


def key_groups(h: dict) -> list:
    out = []
    for g in CATALOG[h["code"]]["keys"]:
        out.append(ALIAS[h["x"]] if g == "{X}" else g)
    return out


def pick_habits(temper: str, style: str, prof: dict, n: int, rng: random.Random) -> list:
    """按打法性格挑 n 条习惯，参数和风格/熟练度一致。返回 [{"code","x","keys","text"}]"""
    pool = list(POOL.get(temper, POOL["稳健"]))
    rng.shuffle(pool)
    vis = [c for c in pool if c in VISIBLE]
    chosen = [vis[0]] if vis else []
    for c in pool:
        if len(chosen) >= n:
            break
        if c in chosen or any(c in g and chosen_any(chosen, g) for g in EXCLUSIVE):
            continue
        chosen.append(c)
    second = sorted([s for s in E.SERIES if s != style], key=lambda s: -prof[s])[0]
    out = []
    for c in chosen:
        x = None
        if c == "style_loyal":
            x = style
        elif c == "open_series":
            # 爱诈的人开局故意不出风格系，迷惑对手；其他人开局就亮风格
            x = second if temper == "爱诈" else style
        elif c == "heal_after_hit":
            x = "sa"
        h = {"code": c, "x": x}
        h["text"] = habit_text(h)
        h["keys"] = key_groups(h) if x else [list(g) for g in CATALOG[c]["keys"]]
        out.append(h)
    return out


def chosen_any(chosen, group):
    return any(c in group for c in chosen)


# ---------------- 执行：按习惯出牌 ----------------

def _of_series(p: E.Player, s: str) -> list:
    return sorted([c for c in p.hand if E.CARDS[c]["series"] == s], key=lambda c: -E.CARDS[c]["star"])


def _build(p: E.Player, s: str | None, count: str | None, base: list) -> list | None:
    """把「出哪系 + 出几张」变成具体的牌。s=None 表示沿用 base 的系。"""
    if s is None:
        s = E.CARDS[base[0]]["series"] if base else None
    if s is None:
        return None
    cs = _of_series(p, s)
    if not cs:
        return None
    lim = p.max_play or len(cs)
    if count == "one":
        return [cs[-1]]
    if count == "max":
        return cs[:lim]
    if count == "big":
        return cs[:lim] if len(cs[:lim]) >= 3 else None
    # 默认：同系里规则 AI 会选的那种（主牌组 + 杂牌全出）
    if base and E.CARDS[base[0]]["series"] == s:
        return base
    return cs[:lim]


def _want(h: dict, m: E.Match, who: str):
    """返回 (系, 张数策略) 或 None（这条习惯本回合不触发）。"""
    me, oth = m.side(who), ("opp" if who == "kiki" else "kiki")
    last = m.history[-1] if m.history else None
    code = h["code"]
    if code == "open_series" and m.round <= 2:
        return h["x"], None
    if code == "style_loyal":
        return h["x"], None
    if code == "probe_first" and m.round == 1:
        return None, "one"
    if code == "counter_switch" and last and last[who]["countered"]:
        return BEATEN_BY[last[oth]["shown_series"]], None
    if code == "stubborn" and last and last[who]["countered"]:
        return last[who]["series"], None
    if code == "allin_low" and me.hp < 200:
        best = max(E.SERIES, key=lambda s: len(_of_series(me, s)))
        return best, "max"
    if code == "hoard":
        return (None, "one") if len(me.hand) < 6 else (None, "max")
    if code == "heal_after_hit" and last and last[oth]["damage"] >= 100:
        return "sa", None
    if code == "mirror" and last:
        return last[oth]["shown_series"], None
    if code == "burst_every3" and m.round % 3 == 0:
        return None, "big"
    return None


def choose(m: E.Match, who: str, opponent: dict, rng: random.Random | None = None,
           follow: float = 0.85) -> tuple[list, int | None]:
    """按习惯出牌。返回 (牌, 触发的习惯下标或 None)。习惯按顺序优先；follow 是遵守概率。"""
    rng = rng or random.Random()
    p = m.side(who)
    base = rule_ai.choose(m, who, opponent.get("temper", "稳健"), rng)
    for i, h in enumerate(opponent.get("habit_codes") or []):
        if h.get("code") not in CATALOG:
            continue
        w = _want(h, m, who)
        if not w or rng.random() > follow:
            continue
        play = _build(p, w[0], w[1], base)
        if play and E.validate_play(p, play) is None:
            return play, i
    return base, None


def play_for(view_or_match, who: str, opponent: dict) -> list:
    """给对局兜底用：只要牌。"""
    return choose(view_or_match, who, opponent)[0]


# ---------------- 猜中 ----------------

def keyword_match(h: dict, text: str) -> bool:
    t = text.lower().replace(" ", "")
    groups = h.get("keys") or []
    return bool(groups) and all(any(k.lower().replace(" ", "") in t for k in g) for g in groups)
