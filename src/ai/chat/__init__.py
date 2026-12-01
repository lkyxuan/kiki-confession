"""和 Kiki 聊天：一次大模型调用同时完成「回复 + 打分 + 彩蛋判断 + 记账」。

app.py 调用 `await chat(save, text, context)`，本模块：
- 拼提示词（人设、关系阶段、她记得的事、打分标准、分阶段例子），要求输出 JSON；
- 只返回 -2..+2 的等级（grades），换算、去重、单句上限由 app.py 统一做；
- 直接在 save["kiki"] 里记账：承诺（promises）、记忆（memories）、细节透露/说中（details_hinted/known）、最近对话（chat_log）；
- 彩蛋：说中她透露过的细节 → "detail:N"；兑现承诺 → "promise_kept"；输球后先安慰 → "detail:22"。命中时把等级抬到 +2；
- 大模型不可用时走关键词兜底，游戏照样能聊。
制作者后门「我是 Miracle」由 app.py 判定；后门用过后再说一次，这里给一句吐槽且不加分。

（作品亮点索引见仓库根目录 HIGHLIGHTS.md · AI 只给 -2..+2 的等级，数值由程序换算；细节彩蛋与承诺账本在 settle()。）
"""
from __future__ import annotations

import json
import random
import re

from ai import llm
from . import persona as P

try:
    from engine import engine as E
except Exception:  # noqa
    E = None

HOME_TIMEOUT = 15
SIDELINE_TIMEOUT = 6
PROMISE_DUE = 20          # 承诺多少句之后还没兑现，就算食言并翻旧账
MAX_MEMORIES = 30
CHAT_LOG = 6
BACKDOOR = re.compile(r"我\s*是\s*miracle", re.I)
SERIES_NAME = {"zhi": "直球", "ao": "傲娇", "sa": "撒娇"}


# ---------------- 状态小工具 ----------------

def stage_of(save: dict) -> str:
    k = save["kiki"]
    if save.get("endings_seen"):
        return "恋人"
    if E is not None:
        return E.relation_stage(k.get("affection", 0))
    a = k.get("affection", 0)
    return "心照不宣" if a >= 70 else "暧昧" if a >= 30 else "搭档"


def _stage_rules(stage: str) -> dict:
    if stage == "恋人":
        return {"show": "已经告白在一起了，依然嘴硬，但会坦率地撒娇和关心。",
                "like": "陪伴、真诚、记得细节、一起打比赛。", "hate": "冷淡、食言、敷衍。"}
    return P.STAGES[stage]


def _open_promises(k: dict) -> list[tuple[int, dict]]:
    return [(i, p) for i, p in enumerate(k.get("promises") or []) if p.get("kept") is None]


def _pick_hint(save: dict, stage: str, rng: random.Random) -> int | None:
    """挑一条可以「不经意提到」的细节。大约每 3 句给一次机会，按阶段解锁。"""
    k = save["kiki"]
    if rng.random() > 0.35:
        return None
    lvl = P.STAGE_ORDER.get(stage, 0)
    hinted = set(k.get("details_hinted") or [])
    pool = [i for i in P.HINTABLE if i not in hinted and P.STAGE_ORDER[P.DETAILS[i][2]] <= lvl]
    return rng.choice(pool) if pool else None


def _after_loss(save: dict, where: str) -> bool:
    """输球后的第一句日常聊天。用 kiki._seen_losses 记录看过的败场数。"""
    k = save["kiki"]
    losses = save.get("losses", 0)
    seen = k.get("_seen_losses")
    if seen is None:
        k["_seen_losses"] = losses
        return False
    if where == "home" and losses > seen:
        k["_seen_losses"] = losses
        return True
    return False


def _match_brief(m: dict | None) -> str:
    if not m:
        return ""
    ki, op = m.get("kiki", {}), m.get("opp", {})
    s = f"比赛进行中：第 {m.get('round', '?')} 回合，你的心防 {ki.get('hp')}，对手心防 {op.get('hp')}，你的心态 {ki.get('mood')}，你的风格 {SERIES_NAME.get(ki.get('style'), '?')}。"
    h = m.get("history") or []
    if h:
        r = h[-1]
        s += f"上回合你出{SERIES_NAME.get(r.get('kiki'), '?')}打出 {r.get('kiki_damage')}，对手出{SERIES_NAME.get(r.get('opp'), '?')}打出 {r.get('opp_damage')}。"
    return s


# ---------------- 提示词 ----------------

def build_messages(save: dict, text: str, where: str, match: dict | None, stage: str,
                   hint: int | None, overdue: list[tuple[int, dict]], after_loss: bool,
                   scene: dict | None = None) -> list:
    k = save["kiki"]
    name = save.get("player_name") or "你"
    rules = _stage_rules(stage)
    ex = "\n".join(f"- [{st}] 玩家：「{t}」→ {json.dumps(g, ensure_ascii=False)}；回复：「{r}」" for st, t, g, r in P.EXAMPLES)

    def d(i):  # 细节库是第三人称写的，转成对 Kiki 说的第二人称
        return P.DETAILS[i][0].replace("你", "对方").replace("她", "你")

    known = k.get("details_known") or []
    hinted = [i for i in (k.get("details_hinted") or []) if i not in known]
    hinted_txt = "\n".join(f"  {i}. {d(i)}" for i in hinted if i in P.DETAILS) or "  （暂无）"
    about_you = "\n".join(f"  {i}. {d(i)}" for i in (20, 23) if i not in known) or "  （暂无）"
    promises = _open_promises(k)
    prom_txt = "\n".join(f"  #{i}：{p['text']}" for i, p in promises) or "  （暂无）"
    mem_txt = "\n".join(f"  - {m}" for m in (k.get("memories") or [])[-12:]) or "  （暂无）"
    log_txt = "\n".join(f"  {name}：{a}\n  Kiki：{b}" for a, b in (k.get("chat_log") or [])[-CHAT_LOG:]) or "  （刚开始聊）"

    persona = P.PERSONA.format(name=name)
    if name == "你":
        persona = persona.replace("（你叫对方「你」）", "")
    sys = [persona,
           f"\n当前关系阶段：{stage}（好感 {k.get('affection', 0)}，信任 {k.get('trust', 0)}，心态 {k.get('mood', 60)}）。",
           f"这个阶段你的表现：{rules['show']}\n你此刻想听：{rules['like']}\n你讨厌：{rules['hate']}",
           f"战绩：{save.get('wins', 0)} 胜 {save.get('losses', 0)} 负，段位 {save.get('rank', 1)}。",
           f"\n你记得的关于对方的事：\n{mem_txt}",
           f"\n对方许下、还没兑现的承诺：\n{prom_txt}",
           f"\n你曾经提到过的自己的小事（对方之后主动提起、或照着做了，就是「记得我」）：\n{hinted_txt}",
           f"\n你暗暗喜欢对方的地方（对方做到了也算「记得我」）：\n{about_you}",
           "\n" + P.GRADING,
           f"\n打分例子（同一句话不同阶段分数不同）：\n{ex}"]
    if where == "sideline":
        sys.append("\n现在是比赛中，对方在场边对你喊话。回复必须很短（20 字以内），像比赛中抽空回一句。"
                   "主要影响 mood 和 trust；对方给的战术提醒如果靠谱，trust +1。" + _match_brief(match))
    if scene:
        sys.append(f"\n【现在的场景】你们不在房间里，而是在：{scene.get('place')}。刚刚发生的事：{scene.get('summary')}"
                   "\n接下来的聊天要接着这个场合说：可以提到眼前的东西、刚才发生的事，语气比平时放松一点。不要重复刚才说过的台词。")
    if after_loss:
        sys.append("\n你刚输了一场比赛，心情不太好。如果对方这句话是先安慰你、说辛苦了（而不是先分析输在哪或指责），"
                   "把 comfort 设为 true。")
    if overdue:
        sys.append("\n对方有承诺已经拖了很久没兑现：" + "；".join(p["text"] for _, p in overdue) +
                   "。这句回复里顺便翻一下旧账（嘴硬地抱怨一下）。")
    if hint:
        sys.append(f"\n如果自然的话，在回复里不经意提一下你自己的这件小事：「{d(hint)}」。"
                   f"提了就把 hinted 设为 {hint}，没提就设为 null。")
    sys.append("""
只输出一个 JSON 对象，不要别的文字：
{"reply": "Kiki 的回复",
 "expression": "happy|shy|angry|sad|proud|nervous|normal 选一个",
 "grades": {"affection": 0, "trust": 0, "mood": 0, "prof": {}},
 "reason": "一句话打分理由",
 "detail_hit": 对方说中/做到了上面哪条小事的编号，没有就 null,
 "promise_kept": 对方这句话兑现了哪条承诺的编号（#后面的数字），没有就 null,
 "new_promise": 对方这句话里新许下的具体承诺（如「赢了请你吃夜宵」），没有就 null,
 "memory": 值得长期记住的关于对方的一件新事（10 字左右，如「对方也喜欢猫」），没有就 null,
 "hinted": null,
 "comfort": false}""")
    return [{"role": "system", "content": "\n".join(sys)},
            {"role": "user", "content": f"最近的对话：\n{log_txt}\n\n{name}现在说：「{text}」"}]


# ---------------- 结果校验与记账 ----------------

def _g(x) -> int:
    try:
        return max(-2, min(2, int(x)))
    except Exception:
        return 0


def _clean_grades(raw) -> dict:
    raw = raw if isinstance(raw, dict) else {}
    out = {k: _g(raw.get(k, 0)) for k in ("affection", "trust", "mood")}
    prof = raw.get("prof") if isinstance(raw.get("prof"), dict) else {}
    prof = {s: _g(v) for s, v in prof.items() if s in SERIES_NAME and _g(v)}
    if len(prof) > 1:  # 最多一个系
        s = max(prof, key=lambda s: abs(prof[s]))
        prof = {s: prof[s]}
    out["prof"] = prof
    return out


def _as_int(x):
    try:
        return int(x) if x is not None and str(x).strip().lower() not in ("", "null", "none") else None
    except Exception:
        return None


def _truthy(x) -> bool:
    return x is True or str(x).strip().lower() == "true"


def settle(save: dict, text: str, res: dict, hint: int | None, overdue: list, after_loss: bool,
           where: str = "home") -> dict:
    """把 AI 结果落到存档里，判定彩蛋，返回给 app.py 的字典。"""
    k = save["kiki"]
    for key in ("memories", "promises", "details_known", "details_hinted", "chat_log"):
        k.setdefault(key, [])
    grades = _clean_grades(res.get("grades"))
    reply = str(res.get("reply") or "……").strip()[:200]
    expr = res.get("expression") if res.get("expression") in P.EXPRESSIONS else "normal"
    reasons = [str(res.get("reason") or "")[:120]]
    egg = None

    # 透露细节：只认这回合程序提供的那条
    if hint and _as_int(res.get("hinted")) == hint and hint not in k["details_hinted"]:
        k["details_hinted"].append(hint)

    # 兑现承诺
    pk = _as_int(res.get("promise_kept"))
    opens = dict(_open_promises(k))
    if pk is not None and pk in opens:
        opens[pk]["kept"] = True
        egg = "promise_kept"
        grades["trust"] = 2
        grades["affection"] = max(grades["affection"], 1)
        reasons.append("兑现承诺")

    # 说中细节：必须是她透露过的，或「关于你」的 20/23；输后先安慰 = 22
    dh = _as_int(res.get("detail_hit"))
    if after_loss and _truthy(res.get("comfort")):
        dh = 22
    elif dh == 22:
        dh = None
    allowed = set(k["details_hinted"]) | {20, 23} | ({22} if after_loss else set())
    if dh is not None and dh in P.DETAILS and dh in allowed and dh not in k["details_known"]:
        k["details_known"].append(dh)
        egg = egg or f"detail:{dh}"
        grades["affection"] = 2
        grades["trust"] = max(grades["trust"], 1)
        if dh == 22:
            grades["mood"] = 2
        reasons.append(f"记得细节 {dh}")

    # 食言：翻过旧账的承诺记为 False，信任至少 -1
    for _, p in overdue:
        if p.get("kept") is None:
            p["kept"] = False
            grades["trust"] = min(grades["trust"], -1)
            reasons.append("食言")

    # 新承诺
    np = res.get("new_promise")
    if isinstance(np, str) and 2 <= len(np.strip()) <= 40 and np.strip().lower() not in ("null", "none"):
        if not any(p["text"] == np.strip() for p in k["promises"]):
            k["promises"].append({"text": np.strip(), "made_at": save.get("chat_turns", 0), "kept": None})
            k["promises"] = k["promises"][-20:]

    # 记忆
    mem = res.get("memory")
    if isinstance(mem, str) and 2 <= len(mem.strip()) <= 30 and mem.strip().lower() not in ("null", "none") \
            and mem.strip() not in k["memories"]:
        k["memories"] = (k["memories"] + [mem.strip()])[-MAX_MEMORIES:]

    if where == "sideline" and not egg:  # 场边只动心态和信任
        grades["affection"], grades["prof"] = 0, {}

    k["chat_log"] = (k["chat_log"] + [[text[:80], reply[:80]]])[-CHAT_LOG:]
    return {"reply": reply, "expression": expr, "grades": grades,
            "reason": "；".join(r for r in reasons if r), "egg": egg}


# ---------------- 兜底（无大模型） ----------------

_PROMISE_RE = re.compile(r"(下次|明天|以后|改天|等你|赢了|我会|我保证|答应你|一定)[^，。！？!?]{0,24}(请你|陪你|带你|给你|一起)[^，。！？!?]{0,16}")
_GOOD = ["辛苦", "厉害", "聪明", "加油", "相信你", "别怕", "没关系", "好棒", "最强", "天才", "陪你", "谢谢"]
_BAD = ["菜", "笨", "垃圾", "废物", "闭嘴", "滚", "丑"]
_GREASY = ["宝贝", "老婆", "亲爱的", "么么哒", "小可爱"]
_FLAT = {"嗯", "嗯嗯", "哦", "哈哈", "好", "行", "随便", "6", "。", "..."}
_PROF = {"zhi": ["直球"], "ao": ["傲娇"], "sa": ["撒娇"]}
_REPLIES = {
    "good": ["哼，算你会说话。", "……还行吧，这句我收下了。", "哼，又不是为了你才高兴的。"],
    "bad": ["你再说一遍试试？", "Bug，绝对是 bug，不是我的问题。", "行，你行你上。"],
    "greasy": ["……油得我平板都滑了。", "谁是你宝贝，拉黑警告。"],
    "flat": ["……你是在敷衍我吧。", "嗯什么嗯。"],
    "prof": ["这个打法……可以研究一下。", "嗯，有点道理，我记下了。"],
    "normal": ["嗯哼，我在听。", "……你继续说。", "然后呢？"],
}
# 兜底时 Kiki 主动透露细节用的台词
_HINT_LINES = {
    1: "便利店关东煮，萝卜必须有，没有萝卜的关东煮是 bug。", 2: "凌晨泡面加个溏心蛋，世界上最治愈的东西。",
    3: "奶茶我只喝三分糖加椰果，记住了没。", 4: "赢了就奖励自己炸鸡配冰可乐，这是规矩。",
    5: "草莓味的东西我都喜欢……不许笑。", 6: "打牌前一口冰美式，开机仪式。",
    7: "我想事情的时候会按这个暂停键发夹，别学。", 8: "凌晨三点脑子最清醒，最适合写代码。",
    9: "我紧张的时候会转笔……你没看到。", 10: "刚才哼歌？你听错了。",
    11: "赢了比个小小的耶，很正常吧。", 12: "下雨天的雨声最适合写代码。",
    13: "我手机里存了几百张猫图，要看吗……算了。", 14: "我有一张最宝贝的闪卡，谁都不给看。",
    15: "天台看夜景，挺适合发呆的。", 16: "老港片的台词我能背好几段。",
    17: "摩天轮最高点许愿会灵，这是有统计依据的……大概。", 18: "今天晴，晚上能看到猎户座。",
    24: "……我才没有截图存你说的话。", 25: "你在我这的备注？不告诉你，改过好几次了。",
    26: "我生日 3 月 14，圆周率日，帅吧。", 27: "我第一副牌是爷爷送的，一直带着。",
    28: "这个发夹是我第一次赢比赛那天买的。", 29: "……其实我一直想看一次流星雨。",
}


def fallback(save: dict, text: str, where: str, hint: int | None, overdue: list, after_loss: bool) -> dict:
    k = save["kiki"]
    t = text.strip()
    g = {"affection": 0, "trust": 0, "mood": 0, "prof": {}}
    kind, expr = "normal", "normal"
    if t in _FLAT:
        g["affection"], kind, expr = -1, "flat", "angry"
    elif any(w in t for w in _BAD):
        g["affection"], g["mood"], kind, expr = -1, -2, "bad", "angry"
    elif any(w in t for w in _GREASY) and stage_of(save) == "搭档":
        g["affection"], kind, expr = -2, "greasy", "angry"
    elif any(w in t for w in _GOOD):
        g["affection"], g["mood"], kind, expr = 1, 1, "good", "shy"
    for s, ws in _PROF.items():
        if any(w in t for w in ws) and any(w in t for w in ("打", "出", "用", "牌", "克")):
            g["prof"] = {s: 1}
            g["trust"] = max(g["trust"], 1)
            kind = "prof" if kind == "normal" else kind
            break
    res = {"reply": random.choice(_REPLIES[kind]), "expression": expr, "grades": g, "reason": f"兜底规则：{kind}"}
    for i in k.get("details_hinted") or []:
        if i not in (k.get("details_known") or []) and any(w in t for w in P.DETAILS[i][1]):
            res["detail_hit"] = i
            res["reply"], res["expression"] = "……你居然记得。哼，又不是为了你才说的。", "shy"
            break
    if after_loss and any(w in t for w in ("辛苦", "没关系", "抱抱", "别难过")):
        res["comfort"] = True
        res["reply"], res["expression"] = "……嗯。谢谢。就这一次，不许笑我。", "sad"
    for i, p in _open_promises(k):
        core = re.sub(r"^(下次|明天|以后|改天|等你|赢了|我会|我保证|答应你|一定|我)+", "", p["text"])
        grams = {core[j:j + 2] for j in range(len(core) - 1)} - {"请你", "陪你", "带你", "给你", "一起", "你吃", "我请"}
        if any(w in t for w in ("带", "给你", "请你", "来了", "兑现", "说到做到", "陪你")) and sum(g in t for g in grams) >= max(1, len(grams) // 2):
            res["promise_kept"] = i
            res["reply"], res["expression"] = "……你还真记得啊。哼，算你说到做到。", "happy"
            break
    m = _PROMISE_RE.search(t)
    if m and "promise_kept" not in res:
        res["new_promise"] = m.group(0)[:40]
        res["reply"], res["expression"] = "这可是你说的，我记下了。食言的话……你懂的。", "proud"
    if hint and where == "home" and kind in ("normal", "good") and hint in _HINT_LINES:
        res["reply"] += " ……说起来，" + _HINT_LINES[hint]
        res["hinted"] = hint
    if overdue:
        res["reply"] += f" 还有，你说过「{overdue[0][1]['text']}」，人呢？"
    if where == "sideline":
        res["reply"] = res["reply"].split("。")[0][:24] + "。"
    return res


# ---------------- 入口 ----------------

async def chat(save: dict, text: str, context: dict) -> dict | None:
    where = (context or {}).get("where", "home")
    match = (context or {}).get("match")
    text = (text or "").strip()
    k = save.setdefault("kiki", {})

    if BACKDOOR.search(text) and save.get("backdoor_used"):
        k.setdefault("chat_log", []).append([text[:80], P.BACKDOOR_REPEAT])
        return {"reply": P.BACKDOOR_REPEAT, "expression": "proud", "grades": {}, "reason": "后门已用过", "egg": None}

    stage = stage_of(save)
    hint = _pick_hint(save, stage, random.Random()) if where == "home" else None
    turns = save.get("chat_turns", 0)
    overdue = [(i, p) for i, p in _open_promises(k) if turns - int(p.get("made_at", turns)) >= PROMISE_DUE][:1]
    after_loss = _after_loss(save, where)

    res = None
    if llm.enabled():
        msgs = build_messages(save, text, where, match, stage, hint, overdue, after_loss,
                              (context or {}).get("scene"))
        res = await llm.chat_json(msgs, fast=(where == "sideline"),
                                  timeout=SIDELINE_TIMEOUT if where == "sideline" else HOME_TIMEOUT,
                                  temperature=0.8, max_tokens=400)
        if not isinstance(res, dict) or not res.get("reply"):
            res = None
    if res is None:
        res = fallback(save, text, where, hint, overdue, after_loss)
    return settle(save, text, res, hint, overdue, after_loss, where)
