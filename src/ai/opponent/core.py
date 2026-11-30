"""对手与赛前的实现。

Opponent 在 API.md 的字段之外多了这些（前端不显示 habit_codes，habits 只显示 unlocked 里的）：
  speech       说话风格（一句）          look        立绘外貌描述
  greeting     见面第一句台词            habit_codes [{"code","x","keys","text"}]，与 habits 一一对应
  unlocked     已解锁的习惯下标          style_known 风格是否已被套出来
  talked       赛前是否已聊过            intel       已拿到的情报文字（给 Kiki 出牌 AI 用）
"""
from __future__ import annotations

import re

import json
import os
import random
from collections import Counter

from engine import engine as E
from engine import rule_ai
from ai.llm import chat_json

from . import habits as H

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.abspath(os.path.join(HERE, "..", "..", "..", "assets"))
OPP_DIR = os.path.join(ASSETS, "opponents")
SN = E.SERIES_NAME
RANK_NAME = {1: "新人", 2: "新星", 3: "王牌", 4: "传奇"}
SERIES_WORDS = ["直球", "傲娇", "撒娇"]

FALLBACK_NAMES = ["毒舌天才·零", "冰山学长", "热血少年阿烈", "笑面狐", "学霸小眼镜", "夜猫子阿七",
                  "温柔陷阱", "沉默的牌手", "便利店店长", "猫耳耳机", "早八战士", "不睡觉的阿雾"]
TEMPER_PERSONA = {
    "激进": ("说话冲、爱放狠话的进攻型牌手，觉得防守是浪费时间。", "语速快，句尾爱带感叹号"),
    "谨慎": ("算无遗策的谨慎派，出牌前要想很久，最讨厌冒险。", "慢条斯理，爱说「理论上」"),
    "爱诈": ("笑眯眯的心理战高手，最喜欢看对手猜错。", "说话半真半假，爱反问"),
    "稳健": ("按部就班的老实人，相信基本功胜过一切。", "简短客气，像在打招呼"),
}
TEMPER_MOOD = {"激进": (60, 90), "谨慎": (40, 70), "爱诈": (50, 80), "稳健": (55, 75)}


def clamp(v, lo=0, hi=100):
    return max(lo, min(hi, int(v)))


# ---------------- 立绘池 ----------------

def portrait_pool() -> list:
    """assets/opponents/pool.json：[{"file": "01.webp", "look": "银发、戴耳机的少年"}]。
    没有 pool.json 时直接列目录里的图片（外貌描述为空）。"""
    items = []
    pj = os.path.join(OPP_DIR, "pool.json")
    if os.path.exists(pj):
        try:
            with open(pj, encoding="utf-8") as f:
                items = [x for x in json.load(f) if os.path.exists(os.path.join(OPP_DIR, x.get("file", "")))]
        except Exception as e:  # noqa
            print("[opponent] pool.json 读取失败", repr(e)[:120])
    if not items and os.path.isdir(OPP_DIR):
        items = [{"file": f, "look": ""} for f in sorted(os.listdir(OPP_DIR))
                 if f.lower().endswith((".png", ".webp", ".jpg", ".jpeg"))]
    return items


# ---------------- 生成对手 ----------------

def roll_stats(rank: int, seed: int) -> dict:
    """程序决定全部数值：风格系熟练度最高；打法性格决定心态区间和习惯。"""
    rng = random.Random(seed)
    rank = clamp(rank, 1, 4)
    lo, hi = E.DATA["opp_prof_range"][str(rank)]
    style = rng.choice(E.SERIES)
    temper = rng.choice(rule_ai.TEMPERS)
    prof = {s: rng.randint(lo, hi - 8) for s in E.SERIES}
    prof[style] = min(hi, max(rng.randint(hi - 8, hi), max(prof.values()) + 1))
    mlo, mhi = TEMPER_MOOD[temper]
    n = 3 if rank <= 2 else 4
    hs = H.pick_habits(temper, style, prof, n, rng)
    pool = portrait_pool()
    pic = rng.choice(pool) if pool else {"file": "", "look": ""}
    return {"id": f"o_{seed:x}", "rank": rank, "style": style, "temper": temper,
            "mood": rng.randint(mlo, mhi), "prof": prof, "habit_codes": hs,
            "portrait": f"assets/opponents/{pic['file']}" if pic["file"] else "",
            "look": pic.get("look", ""), "_rng": rng}


def leaks_style(s: str) -> bool:
    return any(w in (s or "") for w in SERIES_WORDS)


def validate_persona(out, o: dict) -> dict:
    """规则层校验 AI 写的东西；只返回合格的字段，不合格的保留程序文字。"""
    good = {}
    if not isinstance(out, dict):
        return good
    name = str(out.get("name") or "").strip()
    if 2 <= len(name) <= 10 and "kiki" not in name.lower() and not leaks_style(name):
        good["name"] = name
    for key, lo, hi in (("persona", 10, 90), ("speech", 4, 40), ("greeting", 2, 40)):
        v = str(out.get(key) or "").strip()
        if lo <= len(v) <= hi and not leaks_style(v) and "kiki" not in v.lower():
            good[key] = v
    hs = out.get("habits")
    if isinstance(hs, list) and len(hs) == len(o["habit_codes"]):
        texts = []
        for t, h in zip(hs, o["habit_codes"]):
            t = str(t or "").strip()
            ok = 4 <= len(t) <= 40 and all(tok in t for tok in H.must_tokens(h))
            # 不许写进别的系（否则和程序真正执行的习惯不一致）
            allowed = {SN[h["x"]]} if h.get("x") else set()
            ok = ok and not any(w in t for w in SERIES_WORDS if w not in allowed)
            texts.append(t if ok else h["text"])
        good["habits"] = texts
    return good


PERSONA_SYS = """你是卡牌对战游戏「陪 Kiki 打到告白那天」的对手设计师。比赛叫「破防对决」，招式分直球、傲娇、撒娇三系（情绪招式，与性别无关）。
程序已经决定了这名对手的全部数值和打法习惯，你只负责把他/她写成一个有个性的人。要求：
1. name：2-8 个字的绰号或名字，可以带「·」，要符合立绘外貌。不要叫 Kiki。
2. persona：40-80 字的人设，写出身份、性格、为什么打牌、一个可爱的小缺点。要体现「打法性格」。
3. speech：说话风格，一句话，20 字以内。
4. greeting：见面时对 Kiki 说的第一句台词，30 字以内，符合说话风格。
5. habits：把给你的每条习惯按顺序改写成这个人的口吻（第三人称描述，40 字以内），意思不能变，数字和系名必须原样保留，不能加入别的系名。
6. name/persona/speech/greeting 里绝对不能出现「直球」「傲娇」「撒娇」这三个词（风格是秘密）。
7. 不要对 Kiki 或玩家有恋爱暗示，对手只是对手。
只输出 JSON：{"name":"","persona":"","speech":"","greeting":"","habits":["",""]}"""


# 大模型不可用时，按立绘给一个对得上外貌的名字和开场白（assets/opponents/pool.json 的 8 张）
PORTRAIT_FALLBACK = {
    "01.webp": ("静音·零", "……开始吧。打完叫我。"),
    "02.webp": ("火花·小焰", "来来来！今天也要打个痛快！"),
    "03.webp": ("学霸·小眼镜", "你的出牌概率，我已经算过了。"),
    "04.webp": ("夜蔷薇", "呵呵……今晚很适合看人破防。"),
    "05.webp": ("金链·阿烈", "小妹妹，让你三回合怎么样？"),
    "06.webp": ("星屑·Leo", "想要签名的话，赢了我再说哦。"),
    "07.webp": ("剑道部长·凛", "请多指教。我不会手下留情。"),
    "08.webp": ("猫眠·困困", "哈啊……能快点打完吗，我想睡觉。"),
}


async def new_opponent(rank: int, seed: int) -> dict:
    o = roll_stats(rank, seed)
    rng = o.pop("_rng")
    base_p, base_s = TEMPER_PERSONA[o["temper"]]
    fb_name, fb_greet = PORTRAIT_FALLBACK.get(os.path.basename(o.get("portrait") or ""), (rng.choice(FALLBACK_NAMES), "请多指教。"))
    o.update({"name": fb_name, "persona": base_p, "speech": base_s,
              "greeting": fb_greet, "habits": [h["text"] for h in o["habit_codes"]],
              "unlocked": [], "style_known": False, "talked": False, "intel": []})
    user = {
        "段位": f"{o['rank']} {RANK_NAME[o['rank']]}",
        "打法性格": o["temper"],
        "开场心态(0-100)": o["mood"],
        "立绘外貌": o["look"] or "（没有立绘，自由发挥）",
        "习惯": [h["text"] for h in o["habit_codes"]],
    }
    out = await chat_json([{"role": "system", "content": PERSONA_SYS},
                           {"role": "user", "content": json.dumps(user, ensure_ascii=False)}],
                          timeout=20, temperature=0.9, max_tokens=600)
    good = validate_persona(out, o)
    o.update(good)
    o["ai_written"] = sorted(good.keys())
    return o


# ---------------- 看录像 ----------------

CASTER = ["{n} 甩出 {c}", "{n} 这手是 {c}", "{n} 打出 {c}", "轮到 {n}：{c}"]


def cards_label(cards: list) -> str:
    cnt = Counter(cards)
    return "、".join(f"{E.CARDS[c]['name']}×{k}" if k > 1 else E.CARDS[c]["name"]
                    for c, k in sorted(cnt.items(), key=lambda x: -E.CARDS[x[0]]["star"]))


def sim_games(o: dict, games=2, rounds_each=5, seed=None) -> list:
    """对手（opp 位，按习惯出牌）和随机陪练（kiki 位，规则 AI）真打。"""
    rng = random.Random(seed)
    out = []
    for g in range(games):
        foe = E.Player(name="陪练", style=rng.choice(E.SERIES),
                       prof={s: rng.randint(20, 60) for s in E.SERIES}, mood=rng.randint(40, 80))
        me = E.Player(name=o["name"], style=o["style"], mood=o["mood"], prof=dict(o["prof"]))
        m = E.new_match(foe, me, o.get("rank", 1), seed=rng.randrange(1 << 30))
        temper_foe = rng.choice(rule_ai.TEMPERS)
        while m.winner is None and m.round <= rounds_each:
            E.start_round_draws(m)
            oc, hi = H.choose(m, "opp", o, rng)
            fc = rule_ai.choose(m, "kiki", temper_foe, rng)
            rec = E.resolve_round(m, {"kiki": fc, "opp": oc})
            out.append({"game": g + 1, "round": rec["round"], "habit": hi, "rec": rec})
    return out


def template_line(o, rec) -> str:
    me, foe = rec["opp"], rec["kiki"]
    s = random.choice(CASTER).format(n=o["name"], c=cards_label(me["cards"])) + f"（{SN[me['series']]}）"
    if me["countered"]:
        s += f"，被陪练的{SN[foe['series']]}克了"
    elif foe["countered"]:
        s += f"，正好克住陪练的{SN[foe['series']]}"
    s += f"，打掉 {me['damage']}。"
    if rec["winner"]:
        s += " 这局" + ("他赢了。" if rec["winner"] == "opp" else "陪练赢了。")
    return s


CASTER_SYS = """你是「破防对决」的电竞解说，语气热血俏皮。给你一段比赛录像的逐回合记录（要研究的对手会给出名字，解说里直接叫他的名字，另一方叫「陪练」，不要出现「选手A」「A」这类代号），
请为每回合写一句 35 字以内的解说。要如实描述出了什么系、几张、谁克制了谁、伤害多少，不要编造数字，不要直接点破选手的规律。
只输出 JSON：{"lines": ["第1句", "第2句", ...]}，句数必须与回合数完全相同。"""


_A_RE = re.compile(r"选手\s*A|(?<![A-Za-z])A(?![A-Za-z])")


def unlock(o: dict, i: int) -> dict:
    o = dict(o)
    u = list(o.get("unlocked") or [])
    if 0 <= i < len(o.get("habits", [])) and i not in u:
        u.append(i)
    o["unlocked"] = sorted(u)
    o["intel"] = intel_list(o)
    return o


def intel_list(o: dict) -> list:
    out = [f"对手习惯：{o['habits'][i]}" for i in o.get("unlocked") or []]
    if o.get("style_known"):
        out.insert(0, f"对手风格：{SN[o['style']]}")
    return out


async def replay(opponent: dict) -> dict:
    o = dict(opponent)
    rows = sim_games(o)
    rounds = []
    for r in rows:
        rec = r["rec"]
        rounds.append({
            "game": r["game"], "round": r["round"],
            "opp_series": rec["opp"]["series"], "opp_cards": rec["opp"]["cards"],
            "opp_damage": rec["opp"]["damage"], "opp_hp": rec["opp"]["hp"],
            "foe_series": rec["kiki"]["series"], "foe_cards": rec["kiki"]["cards"],
            "foe_damage": rec["kiki"]["damage"], "foe_hp": rec["kiki"]["hp"],
            "opp_countered": rec["opp"]["countered"], "foe_countered": rec["kiki"]["countered"],
            "notable": r["habit"] is not None, "winner": rec["winner"],
            "line": template_line(o, rec),
        })
    nm = o["name"]
    brief = [{"局": x["game"], "回合": x["round"], nm + "出": cards_label(x["opp_cards"]) + f"({SN[x['opp_series']]})",
              "陪练出": cards_label(x["foe_cards"]) + f"({SN[x['foe_series']]})",
              nm + "被克": x["opp_countered"], "陪练被克": x["foe_countered"],
              nm + "伤害": x["opp_damage"], "陪练伤害": x["foe_damage"],
              "本局结束": {"opp": nm + "赢", "kiki": "陪练赢"}.get(x["winner"], x["winner"])} for x in rounds]
    out = await chat_json([{"role": "system", "content": CASTER_SYS},
                           {"role": "user", "content": f"要研究的对手：{nm}\n" + json.dumps(brief, ensure_ascii=False)}],
                          timeout=12, temperature=0.8, max_tokens=900)
    lines = out.get("lines") if isinstance(out, dict) else None
    if isinstance(lines, list) and len(lines) == len(rounds):
        for x, ln in zip(rounds, lines):
            ln = _A_RE.sub(nm, str(ln).strip())   # 模型偶尔还是会写「选手A」「A」
            if 4 <= len(ln) <= 60:
                x["line"] = ln
    # Kiki 自己发现：录像里出现 ≥2 次的未解锁习惯，35% 概率她先看出来
    seen = Counter(r["habit"] for r in rows if r["habit"] is not None)
    cand = [i for i, k in seen.items() if k >= 2 and i not in (o.get("unlocked") or [])]
    notice = None
    if cand and random.random() < 0.35:
        i = random.choice(cand)
        o = unlock(o, i)
        notice = {"habit": i, "text": o["habits"][i],
                  "line": random.choice(["等等，倒回去。你看，{h}。", "哼，被我看穿了吧——{h}。",
                                         "这人有个毛病：{h}。记下了。"]).format(h=o["habits"][i])}
    return {"rounds": rounds, "kiki_notice": notice, "opponent": o}


# ---------------- 猜中习惯 ----------------

GUESS_SYS = """判断玩家这句话是否说中了对手的某条出牌习惯。只有意思基本一致才算说中（系名、条件、动作都要对上），
笼统的猜测（比如「他很强」「他爱出牌」）不算。只输出 JSON：{"hit": 习惯编号 或 null}"""


async def guess_habit(save: dict, opponent: dict, text: str) -> dict:
    o = dict(opponent)
    locked = [i for i in range(len(o.get("habits", []))) if i not in (o.get("unlocked") or [])]
    hit = next((i for i in locked if H.keyword_match(o["habit_codes"][i], text)), None)
    if hit is None and locked and len(text) >= 4:
        lst = "\n".join(f"{i}. {o['habit_codes'][i]['text']}" for i in locked)
        out = await chat_json([{"role": "system", "content": GUESS_SYS},
                               {"role": "user", "content": f"习惯：\n{lst}\n\n玩家说：{text}"}],
                              fast=True, timeout=8, temperature=0, max_tokens=60)
        try:
            v = out.get("hit") if isinstance(out, dict) else None
            if v is not None and int(v) in locked:
                hit = int(v)
        except Exception:
            pass
    if hit is None:
        done = next((i for i in (o.get("unlocked") or []) if H.keyword_match(o["habit_codes"][i], text)), None)
        line = "这条咱们早就记下了，说点新的。" if done is not None else None
        return {"unlock_habit": None, "already": done, "text": None, "line": line, "opponent": o}
    o = unlock(o, hit)
    line = random.choice(["……你说得对，{h}。行，算你有点眼光。", "嗯？还真是，{h}。记进档案了。",
                          "哼，这个我早看出来了——不过算你说中：{h}。"]).format(h=o["habits"][hit])
    return {"unlock_habit": hit, "text": o["habits"][hit], "line": line, "opponent": o}


# ---------------- 赛前和对手聊天 ----------------

TALK_SYS = """你在扮演卡牌游戏「破防对决」里的对手选手，比赛马上开始，Kiki 的教练（玩家）过来和你说了一句话。
你的资料：
- 名字：{name}；段位：{rank}
- 人设：{persona}
- 说话风格：{speech}
- 打法性格：{temper}；当前心态：{mood}/100
- 你的风格（秘密，三系之一）：{style}
- 你的习惯（秘密）：{habits}
规则：
1. reply：用你的口吻回一句，40 字以内。
2. mood：这句话对你心态的影响，-2 到 +2 的整数。被激将、被戳到痛处、被看穿是负数；被吹捧、被逗开心是正数；普通寒暄是 0。
   激进的人容易被激怒；谨慎的人不容易动摇；爱诈的人很难被套话。
3. leak：你有没有说漏嘴。"none"=没有；"style"=透露了风格；"habit"=透露了一条习惯（habit_index 填编号）。
   只有玩家问到点子上、或者把你激得失去冷静、或者把你夸得飘了才会说漏，大多数时候是 "none"。
   说漏时 reply 要自然地带出来（比如得意地炫耀）；没说漏时 reply 里不要出现你的风格和习惯。
只输出 JSON：{{"reply":"","mood":0,"leak":"none","habit_index":null}}"""

PROVOKE = ["菜", "弱", "输", "垃圾", "手下败将", "怕", "不行", "辣鸡", "就这", "笑死", "没用", "废"]
PRAISE = ["厉害", "强", "佩服", "大佬", "帅", "好看", "崇拜", "偶像", "请教"]
TALK_SCALE = {"激进": 10, "谨慎": 5, "爱诈": 7, "稳健": 7}   # 每级心态变化；最多 ±20


def _fallback_talk(o: dict, text: str):
    rng = random.Random()
    t = o.get("temper", "稳健")
    if any(w in text for w in PROVOKE):
        if t == "激进" and rng.random() < 0.4:
            return f"我的{SN[o['style']]}会让你们知道什么叫差距！", -2, "style"
        return ({"激进": "你再说一遍？！牌桌上见分晓！", "谨慎": "……激将法对我没用。大概。",
                 "爱诈": "哎呀，好凶。那我更要好好招待你了。", "稳健": "嗯，比赛见。"}[t],
                -2 if t == "激进" else -1, "none")
    if any(w in text for w in PRAISE):
        return "嘿嘿，算你识货。", 1, "habit" if rng.random() < 0.3 else "none"
    return random.choice(["……少废话，牌桌上见。", "嗯。", "你是她的教练？有意思。"]), 0, "none"


async def prematch_talk(save: dict, opponent: dict, text: str) -> dict:
    o = dict(opponent)
    if o.get("talked"):
        return {"reply": "（对方戴上耳机，不想再理你了。）", "opp_mood_delta": 0, "reveal": None,
                "unlock_habit": None, "opponent": o}
    o["talked"] = True
    sys = TALK_SYS.format(name=o.get("name"), rank=RANK_NAME.get(o.get("rank", 1)), persona=o.get("persona"),
                          speech=o.get("speech", ""), temper=o.get("temper"), mood=o.get("mood"),
                          style=SN[o["style"]],
                          habits="；".join(f"{i}. {h}" for i, h in enumerate(o.get("habits", []))))
    out = await chat_json([{"role": "system", "content": sys}, {"role": "user", "content": text}],
                          timeout=12, temperature=0.8, max_tokens=200)
    reply = None
    if isinstance(out, dict):
        reply = str(out.get("reply") or "").strip()[:60] or None
        try:
            grade = max(-2, min(2, int(out.get("mood", 0))))
        except Exception:
            grade = 0
        leak = out.get("leak") if out.get("leak") in ("none", "style", "habit") else "none"
        hidx = out.get("habit_index")
        # 回复里直接说出了真实风格，就当作说漏了
        if leak == "none" and SN[o["style"]] in reply:
            leak = "style"
        # 除了爱诈的人，不许嘴上说一个假风格误导玩家
        if o.get("temper") != "爱诈" and any(w in reply for w in SERIES_WORDS if w != SN[o["style"]]):
            reply = _fallback_talk(o, text)[0]
    if reply is None:
        reply, grade, leak = _fallback_talk(o, text)
        hidx = None
    delta = max(-20, min(20, grade * TALK_SCALE.get(o.get("temper"), 7)))
    o["mood"] = clamp(o.get("mood", 60) + delta)
    reveal, unlock_i = None, None
    if leak == "style" and not o.get("style_known"):
        o["style_known"] = True
        o["intel"] = intel_list(o)
        reveal = f"他说漏嘴了：这局他主打{SN[o['style']]}。"
    elif leak == "habit":
        locked = [i for i in range(len(o.get("habits", []))) if i not in (o.get("unlocked") or [])]
        try:
            hidx = int(hidx)
        except Exception:
            hidx = None
        if locked:
            unlock_i = hidx if hidx in locked else locked[0]
            o = unlock(o, unlock_i)
            reveal = f"套到一条情报：{o['habits'][unlock_i]}"
    return {"reply": reply, "opp_mood_delta": delta, "reveal": reveal, "unlock_habit": unlock_i, "opponent": o}


# ---------------- 赛前 Kiki 定风格 ----------------

STYLE_SYS = """你是 Kiki：天才少女牌手，嘴硬心软、毒舌、爱玩梗，口头禅「哼，又不是为了你。」「Bug，绝对是 bug。」
比赛前，你的恋人兼教练建议你这局用某个风格（直球克傲娇，傲娇克撒娇，撒娇克直球；打出风格系的牌值 ×2，熟练度越高越容易抽到该系）。
你要自己决定用哪个风格，参考你对教练的信任、你的熟练度、已知的对手情报。
{forced}
只输出 JSON：{{"style":"zhi|ao|sa","line":"你对教练说的一句话，30 字以内，嘴硬但可爱，要说清这局用什么"}}"""


def kiki_pick(k: dict, opponent: dict) -> str:
    """Kiki 自己的判断：知道对手风格就选克制它的系（熟练度差得不多时），否则选最拿手的系。"""
    prof = k.get("prof") or {}
    best = max(E.SERIES, key=lambda s: prof.get(s, 0))
    if opponent.get("style_known") and opponent.get("style") in E.SERIES:
        counter = H.BEATEN_BY[opponent["style"]]
        if prof.get(counter, 0) >= prof.get(best, 0) - 20:
            return counter
    return best


async def decide_style(save: dict, opponent: dict, suggest: str | None) -> dict:
    """返回 {"style", "adopted", "line"}。规则层：信任 ≥ 60 一定采纳。"""
    k = save["kiki"]
    trust = k.get("trust", 0)
    sug = suggest if suggest in E.SERIES else None
    mine = kiki_pick(k, opponent)
    forced = sug is not None and trust >= 60
    hint = (f"你很信任教练：这次必须用教练建议的{SN[sug]}（style 填 {sug}），嘴上可以傲娇。" if forced else
            "你对教练的信任还不够，可以不听，但要给个理由。")
    user = {"教练建议": SN[sug] if sug else "没给建议", "信任": trust, "好感": k.get("affection", 0),
            "心态": k.get("mood", 60), "熟练度": {SN[s]: v for s, v in (k.get("prof") or {}).items()},
            "已知对手情报": intel_list(opponent) or ["没有"], "你自己的直觉": SN[mine]}
    out = await chat_json([{"role": "system", "content": STYLE_SYS.format(forced=hint)},
                           {"role": "user", "content": json.dumps(user, ensure_ascii=False)}],
                          fast=True, timeout=6, temperature=0.8, max_tokens=150)
    style = out.get("style") if isinstance(out, dict) and out.get("style") in E.SERIES else None
    line = (str(out.get("line") or "").strip()[:50] or None) if style else None
    if forced and style != sug:
        style, line = sug, None
    if style is None:
        style = sug if sug and (sug == mine or random.random() < 0.25 + trust / 200) else mine
    if line and SN[style] not in line:   # 台词必须和实际风格一致
        line = None
    adopted = sug is not None and style == sug
    if not line:
        if adopted:
            line = random.choice([f"行，听你的，这局走{SN[style]}。哼，又不是为了你。",
                                  f"{SN[style]}？……好吧，输了算你的。"])
        elif sug:
            line = f"{SN[sug]}？我觉得{SN[style]}更稳。这次听我的。"
        else:
            line = f"那我就打{SN[style]}。"
    return {"style": style, "adopted": adopted, "line": line}


# ---------------- 对局里对手的兜底出牌 ----------------

def habit_play(m: E.Match, who: str, opponent: dict) -> list:
    """对手在正式对局里按习惯出牌（规则 AI 兜底时用），保证录像里看到的习惯实战也成立。"""
    return H.choose(m, who, opponent)[0]
