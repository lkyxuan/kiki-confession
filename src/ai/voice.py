"""Kiki 实时聊天语音：POST /api/tts {"text": "...", "expression": "shy"}

- 配了 DASHSCOPE_API_KEY（阿里云百炼密钥，不是魔搭令牌）→ 调百炼 Qwen-TTS，返回 audio/wav。
- 没配、超时、限额、出错 → 返回 204，前端自动改播预生成的 voice/chat_<表情>_N.mp3。
环境变量（都在创空间设置里配，不写进代码）：
  DASHSCOPE_API_KEY   必填才启用
  KIKI_TTS_MODEL      默认 qwen3-tts-flash
  KIKI_TTS_VOICE      默认 Cherry（系统甜美女声）；若在百炼用 Kiki 的原创参考音频建了复刻音色，填那个 voice id，
                      并把 KIKI_TTS_MODEL 改成建音色时的 target_model
  KIKI_TTS_DAILY_CAP  每日上限次数，默认 300（北京时间零点重置）
  DASHSCOPE_BASE      默认 https://dashscope.aliyuncs.com
接入：在 deploy/serve.py 里 `from ai.voice import router as voice_router; app.include_router(voice_router)`
"""
from __future__ import annotations

import datetime as dt
import os
import re

import httpx
from fastapi import APIRouter, Body
from fastapi.responses import Response

router = APIRouter()
CN = dt.timezone(dt.timedelta(hours=8))
KEY = os.getenv("DASHSCOPE_API_KEY", "").strip()
MODEL = os.getenv("KIKI_TTS_MODEL", "qwen3-tts-flash")
VOICE = os.getenv("KIKI_TTS_VOICE", "Cherry")
CAP = int(os.getenv("KIKI_TTS_DAILY_CAP", 300))
BASE = os.getenv("DASHSCOPE_BASE", "https://dashscope.aliyuncs.com").rstrip("/")
_state = {"day": None, "n": 0, "fail": 0}
_client = httpx.AsyncClient(timeout=httpx.Timeout(8.0, connect=3.0))


def enabled() -> bool:
    return bool(KEY)


def status() -> dict:
    return {"tts_enabled": enabled(), "tts_model": MODEL if KEY else None, "tts_today": _state["n"], "tts_cap": CAP}


def _clean(t: str) -> str:
    t = re.sub(r"[\(（\[【][^\)）\]】]{0,20}[\)）\]】]", "", t or "")  # 去掉（动作描写）
    return t.strip()[:200]


@router.post("/api/tts")
async def tts(payload: dict = Body(...)):
    text = _clean(str(payload.get("text", "")))
    if not KEY or not text:
        return Response(status_code=204)
    day = dt.datetime.now(CN).date()
    if _state["day"] != day:
        _state.update(day=day, n=0, fail=0)
    if _state["n"] >= CAP or _state["fail"] >= 5:
        return Response(status_code=204)
    _state["n"] += 1
    try:
        r = await _client.post(
            f"{BASE}/api/v1/services/aigc/multimodal-generation/generation",
            headers={"Authorization": f"Bearer {KEY}", "Content-Type": "application/json"},
            json={"model": MODEL, "input": {"text": text, "voice": VOICE, "language_type": "Chinese"}},
        )
        url = r.json()["output"]["audio"]["url"] if r.status_code == 200 else None
        if not url:
            _state["fail"] += 1
            print(f"[tts] {r.status_code} {r.text[:200]}", flush=True)
            return Response(status_code=204)
        a = await _client.get(url)
        _state["fail"] = 0
        return Response(a.content, media_type="audio/wav", headers={"Cache-Control": "no-store"})
    except Exception as e:  # 网络、解析出错都走兜底
        _state["fail"] += 1
        print(f"[tts] error {type(e).__name__}: {e}", flush=True)
        return Response(status_code=204)
