"""恋爱小事件（web/event/）：比赛之间按好感、段位触发的小剧情。
剧本和条件都在 web/event/events.json（前后端共用一份）。这里只做三件事：
判断能不能触发、第一次看完时把选项的数值落到存档（夹在 0–100）、给聊天 AI 提供「现在在哪、刚发生了什么」。
重看不再加数值。"""
from __future__ import annotations

import json
import os

from fastapi import APIRouter
from pydantic import BaseModel

HERE = os.path.dirname(os.path.abspath(__file__))
PATH = os.path.join(HERE, "web", "event", "events.json")
router = APIRouter()
_cache: dict = {"mtime": 0, "events": {}}


def events() -> dict:
    try:
        mt = os.path.getmtime(PATH)
        if mt != _cache["mtime"]:
            with open(PATH, encoding="utf-8") as f:
                _cache["events"] = {e["id"]: e for e in json.load(f)["events"]}
            _cache["mtime"] = mt
    except Exception as e:  # noqa
        print("events.json error", repr(e)[:200])
    return _cache["events"]


def eligible(save: dict, ev: dict) -> bool:
    k, n = save["kiki"], ev.get("need") or {}
    return (k.get("affection", 0) >= n.get("aff", 0) and k.get("trust", 0) >= n.get("trust", 0)
            and save.get("rank", 1) >= n.get("rank", 1) and save.get("wins", 0) >= n.get("wins", 0)
            and save.get("losses", 0) >= n.get("losses", 0)
            and save.get("wins", 0) + save.get("losses", 0) >= n.get("games", 0))


SCENES_PATH = os.path.join(HERE, "web", "event", "scenes.json")
_scenes: dict = {}


def scenes() -> dict:
    if not _scenes:
        try:
            with open(SCENES_PATH, encoding="utf-8") as f:
                _scenes.update({s["id"]: s for s in json.load(f)["scenes"]})
        except Exception as e:  # noqa
            print("scenes.json error", repr(e)[:200])
    return _scenes


def scene_context(event_id: str | None) -> dict | None:
    """事件 id → 事件场景；"s:<id>" → 日常场景库（web/event/scenes.json）。"""
    if (event_id or "").startswith("s:"):
        sc = scenes().get(event_id[2:])
        return {"place": sc["place"], "summary": "你们现在" + sc["summary"] + "只是日常待在这里聊天。", "title": sc["place"]} if sc else None
    ev = events().get(event_id or "")
    return {"place": ev["place"], "summary": ev["summary"], "title": ev["title"]} if ev else None


def _clamp(v):
    return max(0, min(100, int(v)))


def finish(save: dict, event_id: str, picks: list) -> dict:
    ev = events().get(event_id)
    zero = {"affection": 0, "trust": 0, "mood": 0, "prof": {"zhi": 0, "ao": 0, "sa": 0}}
    if not ev:
        return {"ok": False, "first": False, "deltas": zero, "save": save}
    seen = save.setdefault("events_seen", [])
    if event_id in seen or not eligible(save, ev):
        return {"ok": True, "first": False, "deltas": zero, "save": save}
    k = save["kiki"]
    choices = [st["choice"] for st in ev["script"] if isinstance(st, dict) and "choice" in st]
    for opts, p in zip(choices, picks or []):
        if not isinstance(p, int) or not 0 <= p < len(opts):
            continue
        for key, v in (opts[p].get("d") or {}).items():
            if key == "prof":
                for s, x in v.items():
                    if s in zero["prof"]:
                        x = max(-5, min(5, int(x)))
                        new = _clamp(k["prof"].get(s, 20) + x)
                        zero["prof"][s] += new - k["prof"].get(s, 20)
                        k["prof"][s] = new
            elif key in ("affection", "trust", "mood"):
                v = max(-5, min(5, int(v)))
                new = _clamp(k.get(key, 0) + v)
                zero[key] += new - k.get(key, 0)
                k[key] = new
    seen.append(event_id)
    save["event_last_at"] = save.get("wins", 0) + save.get("losses", 0)
    if ev.get("memory"):
        mem = k.setdefault("memories", [])
        if ev["memory"] not in mem:
            mem.append(ev["memory"])
            del mem[:-30]
    hinted = k.setdefault("details_hinted", [])
    for h in ev.get("hints") or []:
        if h not in hinted:
            hinted.append(h)   # 她在事件里提过的小事，之后聊天里说中算「他记得」
    return {"ok": True, "first": True, "deltas": zero, "save": save}


class FinishReq(BaseModel):
    save: dict | None = None
    event_id: str
    picks: list = []


def attach(app, norm_save):
    @router.post("/api/event/finish")
    async def api_finish(req: FinishReq):
        return finish(norm_save(req.save), req.event_id, req.picks)
    app.include_router(router)
