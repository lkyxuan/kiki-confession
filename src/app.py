"""「陪 Kiki 打到告白那天」后端。规则只在 engine 里算；AI 只提议，这里校验并兜底。

（作品亮点索引见仓库根目录 HIGHLIGHTS.md · AI 提议 → 超时 → 引擎校验 → 规则 AI 兜底的整条链路在 propose()；聊天打分换算/去重/封顶在 apply_grades()。）
"""
from __future__ import annotations

import asyncio
import copy
import difflib
import os
import random
import re
import uuid

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from engine import engine as E
from engine import rule_ai

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.abspath(os.path.join(HERE, "..", "assets"))
PLAY_TIMEOUT = float(os.getenv("PLAY_TIMEOUT", 4))

# ---- 可选 AI 模块：不存在或出错时走兜底 ----
try:
    from ai import play as ai_play
except Exception:  # noqa
    ai_play = None
try:
    from ai import chat as ai_chat
except Exception:  # noqa
    ai_chat = None
try:
    from ai import opponent as ai_opp
except Exception:  # noqa
    ai_opp = None

try:
    import event_api
except Exception as _e:  # noqa
    print("event_api import error", repr(_e)[:200])
    event_api = None

app = FastAPI()
MATCHES: dict[str, dict] = {}   # match_id -> {"m": Match, "opp": Opponent, "save": save}

DEFAULT_SAVE = {
    "version": 1, "player_name": "你",
    "kiki": {"affection": 0, "trust": 0, "mood": 60, "prof": {"zhi": 20, "ao": 20, "sa": 20},
             "memories": [], "promises": [], "details_known": [], "details_hinted": []},
    "wins": 0, "losses": 0, "rank": 1, "backdoor_used": False, "endings_seen": [],
    "chat_turns": 0, "recent_lines": [],
}
GRADE = {2: 5, 1: 2, 0: 0, -1: -2, -2: -5}
BACKDOOR = re.compile(r"我\s*是\s*miracle", re.I)


def norm_save(s: dict | None) -> dict:
    out = copy.deepcopy(DEFAULT_SAVE)
    if s:
        for k, v in s.items():
            if k == "kiki" and isinstance(v, dict):
                out["kiki"].update(v)
            else:
                out[k] = v
    return out


def clamp(v, lo=0, hi=100):
    return max(lo, min(hi, int(v)))


def has_mod(mod, name):
    return mod is not None and hasattr(mod, name)


# ---------------- 聊天 ----------------

def apply_grades(save: dict, text: str, grades: dict, mood_cap: int | None = None) -> dict:
    """AI 的 -2..+2 → 数值；去重；夹到 0–100。返回实际变化。"""
    k = save["kiki"]
    recent = save.get("recent_lines", [])[-5:]
    dup = any(difflib.SequenceMatcher(None, text, r).ratio() > 0.75 for r in recent)
    save["recent_lines"] = (recent + [text])[-5:]
    d = {"affection": 0, "trust": 0, "mood": 0, "prof": {"zhi": 0, "ao": 0, "sa": 0}}
    if dup:
        return d

    def conv(x):
        try:
            return GRADE.get(max(-2, min(2, int(x))), 0)
        except Exception:
            return 0
    for key in ("affection", "trust", "mood"):
        d[key] = conv(grades.get(key, 0))
    if mood_cap is not None:
        d["mood"] = max(-mood_cap, min(mood_cap, d["mood"]))
    for s, x in (grades.get("prof") or {}).items():
        if s in d["prof"]:
            d["prof"][s] = conv(x)
    k["affection"] = clamp(k["affection"] + d["affection"])
    k["trust"] = clamp(k["trust"] + d["trust"])
    k["mood"] = clamp(k["mood"] + d["mood"])
    for s in d["prof"]:
        k["prof"][s] = clamp(k["prof"][s] + d["prof"][s])
    return d


FALLBACK_REPLIES = ["嗯哼，我在听。", "……你继续说。", "哼，又不是为了你才回的。", "这句我记下了。", "Bug，绝对是 bug。"]


async def do_chat(save: dict, text: str, where: str, match_state=None, mood_cap=None, scene=None) -> dict:
    save["chat_turns"] = save.get("chat_turns", 0) + 1
    if BACKDOOR.search(text) and not save.get("backdoor_used"):
        save["backdoor_used"] = True
        k = save["kiki"]
        k["affection"] = k["trust"] = 100
        save["rank"] = 4
        return {"reply": "……Miracle？是你把我做出来的吧。好吧，这次不嘴硬了。", "expression": "shy",
                "deltas": {"affection": 100, "trust": 100, "mood": 0, "prof": {}}, "reason": "制作者后门",
                "egg": "backdoor", "save": save}
    res = None
    if has_mod(ai_chat, "chat"):
        try:
            res = await ai_chat.chat(save, text, {"where": where, "match": match_state, "scene": scene})
        except Exception as e:  # noqa
            print("chat module error", repr(e)[:200])
    if not res:
        res = {"reply": random.choice(FALLBACK_REPLIES), "expression": "normal", "grades": {}, "reason": "兜底", "egg": None}
    d = apply_grades(save, text, res.get("grades") or {}, mood_cap)
    return {"reply": res.get("reply", "……"), "expression": res.get("expression", "normal"), "deltas": d,
            "reason": res.get("reason", ""), "egg": res.get("egg"), "save": save}


class ChatReq(BaseModel):
    save: dict | None = None
    text: str
    scene: str | None = None   # 恋爱小事件 id：事件结束后在那个场景里继续聊


@app.post("/api/chat")
async def api_chat(req: ChatReq):
    save = norm_save(req.save)
    scene = event_api.scene_context(req.scene) if event_api and req.scene else None
    return await do_chat(save, req.text[:300], "home", scene=scene)


# ---------------- 恋爱小事件 ----------------
if event_api:
    event_api.attach(app, norm_save)


# ---------------- 对手与赛前 ----------------

NAMES = ["毒舌天才·零", "冰山学长", "热血少年阿烈", "笑面狐", "学霸小眼镜", "夜猫子阿七", "温柔陷阱", "沉默的牌手"]


def fallback_opponent(rank: int, seed: int) -> dict:
    rng = random.Random(seed)
    lo, hi = E.DATA["opp_prof_range"][str(rank)]
    portraits = sorted(os.listdir(os.path.join(ASSETS, "opponents"))) if os.path.isdir(os.path.join(ASSETS, "opponents")) else []
    portraits = [p for p in portraits if p.endswith((".png", ".webp", ".jpg"))]
    return {"id": f"o_{seed}", "name": rng.choice(NAMES), "persona": "一个普通的牌手。", "habits": [],
            "portrait": f"assets/opponents/{rng.choice(portraits)}" if portraits else "",
            "style": rng.choice(E.SERIES), "mood": rng.randint(50, 90),
            "prof": {s: rng.randint(lo, hi) for s in E.SERIES},
            "temper": rng.choice(rule_ai.TEMPERS), "rank": rank}


class SaveReq(BaseModel):
    save: dict | None = None


@app.post("/api/opponent/new")
async def api_opp(req: SaveReq):
    save = norm_save(req.save)
    rank, seed = save["rank"], random.randrange(1 << 30)
    o = None
    if has_mod(ai_opp, "new_opponent"):
        try:
            o = await ai_opp.new_opponent(rank, seed)
        except Exception as e:  # noqa
            print("opponent module error", repr(e)[:200])
    return {"opponent": o or fallback_opponent(rank, seed)}


class OppReq(BaseModel):
    opponent: dict


@app.post("/api/prematch/replay")
async def api_replay(req: OppReq):
    if has_mod(ai_opp, "replay"):
        try:
            r = await ai_opp.replay(req.opponent)
            if r:
                return r
        except Exception as e:  # noqa
            print("replay error", repr(e)[:200])
    # 兜底：让对手和一个随机陪练打 5 回合
    o = req.opponent
    a = E.Player(name=o["name"], style=o["style"], mood=o["mood"], prof=o["prof"])
    b = E.Player(name="陪练", style=random.choice(E.SERIES))
    m = E.new_match(a, b, o.get("rank", 1))
    rounds = []
    while m.winner is None and len(rounds) < 5:
        E.start_round_draws(m)
        plays = {"kiki": rule_ai.choose(m, "kiki", o.get("temper", "稳健")), "opp": rule_ai.choose(m, "opp")}
        rec = E.resolve_round(m, plays)
        rounds.append({"opp_series": rec["kiki"]["series"], "opp_cards": rec["kiki"]["cards"],
                       "line": f"第 {rec['round']} 回合，出了 {E.SERIES_NAME[rec['kiki']['series']]}。"})
    return {"rounds": rounds}


class GuessReq(BaseModel):
    save: dict | None = None
    opponent: dict
    text: str


@app.post("/api/prematch/guess")
async def api_guess(req: GuessReq):
    if not has_mod(ai_opp, "guess_habit"):
        raise HTTPException(404, "no guess module")
    return await ai_opp.guess_habit(norm_save(req.save), req.opponent, req.text[:300])


class TalkReq(BaseModel):
    save: dict | None = None
    opponent: dict
    text: str


@app.post("/api/prematch/talk")
async def api_talk(req: TalkReq):
    if has_mod(ai_opp, "prematch_talk"):
        try:
            r = await ai_opp.prematch_talk(norm_save(req.save), req.opponent, req.text[:300])
            if r:
                return r
        except Exception as e:  # noqa
            print("talk error", repr(e)[:200])
    return {"reply": "……少废话，牌桌上见。", "opp_mood_delta": 0, "reveal": None, "unlock_habit": None, "opponent": req.opponent}


# ---------------- 对局 ----------------

def kiki_player(save: dict, style: str) -> E.Player:
    k = save["kiki"]
    return E.Player(name="Kiki", is_kiki=True, style=style, mood=k["mood"], prof=dict(k["prof"]),
                    personality="嘴硬心软、毒舌、爱玩梗的天才少女黑客牌手", affection=k["affection"], trust=k["trust"])


def state_for_player(m: E.Match) -> dict:
    return {
        "round": m.round,
        "kiki": {"hp": m.kiki.hp, "mood": m.kiki.mood, "mood_band": E.mood_band(m.kiki.mood),
                 "hand": list(m.kiki.hand), "style": m.kiki.style, "max_play": m.kiki.max_play},
        "opp": {"hp": m.opp.hp, "mood": m.opp.mood, "mood_band": E.mood_band(m.opp.mood),
                "hand_count": len(m.opp.hand), "shown_style": None},
        "history": [{"round": r["round"], "kiki": r["kiki"]["series"], "opp": r["opp"]["shown_series"],
                     "kiki_damage": r["kiki"]["damage"], "opp_damage": r["opp"]["damage"]} for r in m.history],
    }


class StartReq(BaseModel):
    save: dict | None = None
    opponent: dict
    suggest_style: str | None = None
    known_habits: list[str] = []     # 玩家已解锁的对手习惯（文字）
    intel: list[str] = []            # 赛前聊天拿到的 reveal
    opp_style_known: bool = False    # 玩家是否已知对手风格（录像/情报）


@app.post("/api/match/start")
async def api_start(req: StartReq):
    save = norm_save(req.save)
    k = save["kiki"]
    sug = req.suggest_style if req.suggest_style in E.SERIES else None
    best = max(E.SERIES, key=lambda s: k["prof"][s])
    decided = None
    if has_mod(ai_opp, "decide_style"):
        try:
            r = await ai_opp.decide_style(save, req.opponent, sug)
            if r and r.get("style") in E.SERIES:
                decided = (r["style"], r.get("line", ""))
        except Exception as e:  # noqa
            print("decide_style error", repr(e)[:200])
    if decided:
        style, line = decided
    elif sug and (k["trust"] >= 60 or random.random() < 0.4 + k["trust"] / 200):
        style, line = sug, f"行，听你的，这局走{E.SERIES_NAME[sug]}。"
    elif sug and sug == best:
        style, line = sug, f"{E.SERIES_NAME[sug]}？本来就是我最拿手的，还用你说。"
    elif sug:
        style, line = best, f"{E.SERIES_NAME[sug]}？我觉得{E.SERIES_NAME[best]}更稳。这次听我的。"
    else:
        style, line = best, f"那我就打最拿手的{E.SERIES_NAME[best]}。"
    o = req.opponent
    opp = E.Player(name=o["name"], style=o["style"], mood=o["mood"], prof=dict(o["prof"]), personality=o.get("persona", ""))
    m = E.new_match(kiki_player(save, style), opp, save["rank"])
    mid = "m_" + uuid.uuid4().hex[:10]
    MATCHES[mid] = {"m": m, "opp": o, "save": save, "say": None,
                    "intel": {"opp_habits": [h for h in req.known_habits if isinstance(h, str)][:6],
                              "intel": [x for x in req.intel if isinstance(x, str)][:6],
                              "opp_style": o["style"] if req.opp_style_known else None}}
    if len(MATCHES) > 500:
        MATCHES.pop(next(iter(MATCHES)))
    return {"match_id": mid, "kiki_style": style, "kiki_line": line, "state": state_for_player(m)}


async def propose(m: E.Match, who: str, persona: dict, temper: str, opp_info: dict | None = None):
    """AI 提议 → 校验 → 不行就规则 AI。返回 (cards, thought, source)。"""
    if has_mod(ai_play, "propose_play"):
        try:
            r = await asyncio.wait_for(ai_play.propose_play(E.public_view(m, who), who, persona), PLAY_TIMEOUT)
            if r and E.validate_play(m.side(who), r.get("cards") or []) is None:
                return r["cards"], r.get("thought", ""), r.get("source", "llm")
        except Exception as e:  # noqa
            print("play module", who, repr(e)[:150])
    if who == "opp" and has_mod(ai_opp, "habit_play") and opp_info is not None:
        try:
            cards = ai_opp.habit_play(m, "opp", opp_info)
            if cards and E.validate_play(m.side(who), cards) is None:
                return cards, "", "rule"
        except Exception as e:  # noqa
            print("habit_play error", repr(e)[:150])
    return rule_ai.choose(m, who, temper), "", "rule"


class RoundReq(BaseModel):
    match_id: str
    say: str | None = None


@app.post("/api/match/round")
async def api_round(req: RoundReq):
    g = MATCHES.get(req.match_id)
    if not g:
        raise HTTPException(404, "对局不存在或已过期")
    m: E.Match = g["m"]
    if m.winner:
        raise HTTPException(400, "对局已结束")
    save = g["save"]
    sideline, smood = None, 0
    if req.say and req.say.strip():
        r = await do_chat(save, req.say.strip()[:200], "sideline", state_for_player(m), mood_cap=10)
        smood = r["deltas"]["mood"]
        sideline = {"reply": r["reply"], "mood_delta": smood, "expression": r["expression"], "egg": r["egg"]}
        m.kiki.affection, m.kiki.trust = save["kiki"]["affection"], save["kiki"]["trust"]
        g["plan"] = req.say.strip()[:80]   # 自走玩法：这句策略在之后的自动回合里持续生效，直到玩家换一条
    # 抽牌提前：上一回合结算完就把这一回合的牌抽好了（见本函数末尾），玩家是看着真实手牌给建议的
    draws = {"kiki": [], "opp": []} if g.pop("predrawn", False) else E.start_round_draws(m)
    k = save["kiki"]
    kp = {"name": "Kiki", "affection": k["affection"], "trust": k["trust"],
          "stage": E.relation_stage(k["affection"]), "sideline": (req.say or "").strip() or g.get("plan", ""), "style": m.kiki.style,
          "player_name": save.get("player_name", "你"),
          "opp_habits": g["intel"]["opp_habits"], "intel": g["intel"]["intel"]}
    if g["intel"]["opp_style"]:
        kp["opp_style"] = g["intel"]["opp_style"]
    (kc, kt, ks), (oc, ot, os_) = await asyncio.gather(
        propose(m, "kiki", kp, "稳健"), propose(m, "opp", g["opp"], g["opp"].get("temper", "稳健"), g["opp"]))
    rec = E.resolve_round(m, {"kiki": kc, "opp": oc}, smood)
    result = None
    if m.winner:
        save["kiki"]["mood"] = m.kiki.mood
        ending = None
        if m.winner == "kiki":
            save["wins"] += 1
            save["rank"] = max(save["rank"], E.rank_from_wins(save["wins"]))
            if save["kiki"]["affection"] >= 100 and save["rank"] >= 4:
                ending = E.confession_type(save["kiki"]["prof"])
                if ending not in save["endings_seen"]:
                    save["endings_seen"].append(ending)
        elif m.winner == "opp":
            save["losses"] += 1
        result = {"winner": m.winner, "save": save, "ending": ending}
    next_draws = {"kiki": [], "opp": []}
    if not m.winner:   # 下一回合的抽牌现在就做（随机种子按回合数派生，抽到的牌和原来完全一样，只是提前给玩家看）
        next_draws = E.start_round_draws(m)
        g["predrawn"] = True
    return {"sideline": sideline, "kiki_thought": kt, "opp_line": ot,
            "sources": {"kiki": ks, "opp": os_},
            "draws": {"kiki": draws["kiki"], "opp_count": len(draws["opp"])},
            "next_draws": {"kiki": next_draws["kiki"], "opp_count": len(next_draws["opp"])},
            "record": rec, "state": state_for_player(m), "result": result}


# ---------------- 静态文件 ----------------
WEB = os.path.join(HERE, "web")
if os.path.isdir(ASSETS):
    app.mount("/assets", StaticFiles(directory=ASSETS), name="assets")
app.mount("/web", StaticFiles(directory=WEB, html=True), name="web")


@app.get("/")
def index():
    p = os.path.join(WEB, "index.html")
    if os.path.exists(p):
        return FileResponse(p)
    return {"ok": True, "msg": "前端还没放进 web/index.html"}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=int(os.getenv("PORT", 7860)))
