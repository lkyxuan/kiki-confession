"""创空间启动入口：python -m deploy.serve（在 src/ 下运行）。

不改 app.py / ai/llm.py，只在启动前给共享 LLM 客户端加三层保护：
1. 限流熔断：某个模型返回 429（免费额度用完或限速）→ 该模型冷却 60 秒起，连续 429 翻倍，最长 30 分钟。
   冷却期内请求直接失败，llm.chat_json 返回 None，各模块走规则 AI / 兜底台词，不会卡 4 秒。
2. 每日上限：LLM_DAILY_CAP（默认 1800 次，按北京时间零点重置），到上限后全部走规则 AI。
3. 启动自检：后台各打一次 LLM_MODEL 和 LLM_MODEL_FAST；模型不存在就从候选里换一个能用的。
另加 GET /healthz 查看状态（不暴露令牌）。

（作品亮点索引见仓库根目录 HIGHLIGHTS.md · 没令牌、限流、超额时游戏照样完整可玩。）
"""
from __future__ import annotations

import asyncio
import datetime as dt
import json
import os
import time

import httpx

from ai import llm  # 必须在 import app 之前打补丁

CN = dt.timezone(dt.timedelta(hours=8))
DAILY_CAP = int(os.getenv("LLM_DAILY_CAP", 1800))
CANDIDATES = [m.strip() for m in os.getenv(
    "LLM_CANDIDATES",
    "Qwen/Qwen3.5-122B-A10B,Qwen/Qwen3.5-35B-A3B,Qwen/Qwen3.8-Flash-Next,Qwen/Qwen3.5-27B,Qwen/Qwen3.8-27B,Qwen/Qwen3.5-397B-A17B",
).split(",") if m.strip()]

STATE = {"day": None, "calls": 0, "cool": {}, "strikes": {}, "last_status": {}, "probe": {}}


class Blocked(Exception):
    pass


def _model_of(request: httpx.Request) -> str:
    try:
        return json.loads(request.content or b"{}").get("model", "?")
    except Exception:
        return "?"


async def _on_request(request: httpx.Request):
    if "/chat/completions" not in request.url.path:
        return
    today = dt.datetime.now(CN).date().isoformat()
    if STATE["day"] != today:
        STATE.update(day=today, calls=0)
    model = _model_of(request)
    if STATE["cool"].get(model, 0) > time.time():
        raise Blocked(f"{model} 冷却中")
    if STATE["calls"] >= DAILY_CAP:
        raise Blocked("今日调用已到上限")
    STATE["calls"] += 1
    request.extensions["kiki_model"] = model


async def _on_response(response: httpx.Response):
    model = response.request.extensions.get("kiki_model")
    if not model:
        return
    STATE["last_status"][model] = response.status_code
    if response.status_code == 429:
        n = STATE["strikes"].get(model, 0) + 1
        STATE["strikes"][model] = n
        wait = min(60 * 2 ** (n - 1), 1800)
        STATE["cool"][model] = time.time() + wait
        print(f"[deploy] {model} 429，冷却 {wait}s，期间走规则 AI")
    elif response.status_code < 400:
        STATE["strikes"][model] = 0


llm._client = httpx.AsyncClient(event_hooks={"request": [_on_request], "response": [_on_response]},
                                limits=httpx.Limits(max_connections=50))


async def _probe(model: str) -> tuple[int, float, str]:
    base = os.getenv("LLM_BASE_URL", "https://api-inference.modelscope.cn/v1").rstrip("/")
    t = time.time()
    try:
        r = await llm._client.post(f"{base}/chat/completions", timeout=20, headers={"Authorization": f"Bearer {llm._key()}"},
                                   json={"model": model, "max_tokens": 20, "stream": False, "enable_thinking": False,
                                         "messages": [{"role": "user", "content": '只回复 JSON：{"ok":1} /no_think'}]})
        return r.status_code, round(time.time() - t, 2), r.text[:120]
    except Exception as e:
        return -1, round(time.time() - t, 2), repr(e)[:120]


async def startup_probe():
    if not llm.enabled():
        print("[deploy] 没有配置 MODELSCOPE_API_KEY，全部走规则 AI（游戏照样能玩）")
        return
    for env in ("LLM_MODEL", "LLM_MODEL_FAST"):
        cur = os.getenv(env) or os.getenv("LLM_MODEL") or CANDIDATES[0]
        code, sec, body = await _probe(cur)
        STATE["probe"][env] = {"model": cur, "status": code, "sec": sec}
        print(f"[deploy] 自检 {env}={cur} → {code} {sec}s {body!r}")
        if code == 401:
            print("[deploy] 令牌无效（401）：检查创空间密钥 MODELSCOPE_API_KEY，以及阿里云账号是否已绑定")
            return
        if code in (400, 404) or (code >= 500):
            for alt in CANDIDATES:
                if alt == cur:
                    continue
                c2, s2, _ = await _probe(alt)
                print(f"[deploy]   候选 {alt} → {c2} {s2}s")
                if c2 == 200:
                    os.environ[env] = alt
                    STATE["probe"][env] = {"model": alt, "status": c2, "sec": s2, "replaced": cur}
                    break


from app import app  # noqa: E402


# 可选：语音合成路由（音频线程的 ai/voice.py；没有就跳过）
VOICE = "off"
import importlib.util  # noqa: E402
try:
    if importlib.util.find_spec("ai.voice") is None:
        raise LookupError
    from ai import voice as _voice
    _r = getattr(_voice, "voice_router", None) or getattr(_voice, "router", None)
    if _r is not None:
        app.include_router(_r)
        VOICE = "on"
except LookupError:
    pass
except Exception as e:  # noqa
    VOICE = f"error: {repr(e)[:120]}"
    print("[deploy] voice 路由加载失败，跳过：", VOICE)


@app.get("/healthz")
def healthz():
    now = time.time()
    return {"ok": True, "llm_enabled": llm.enabled(), "model": os.getenv("LLM_MODEL"),
            "model_fast": os.getenv("LLM_MODEL_FAST") or os.getenv("LLM_MODEL"),
            "calls_today": STATE["calls"], "daily_cap": DAILY_CAP,
            "cooling": {m: int(t - now) for m, t in STATE["cool"].items() if t > now},
            "last_status": STATE["last_status"], "probe": STATE["probe"], "voice": VOICE}


# ---------------- 存档兜底（见 savesync.js） ----------------
import re as _re  # noqa: E402
import secrets as _secrets  # noqa: E402
from fastapi import Request  # noqa: E402
from fastapi.responses import FileResponse as _FR, JSONResponse as _JR  # noqa: E402

SAVE_DIR = os.getenv("SAVE_DIR", os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "data", "saves"))
os.makedirs(SAVE_DIR, exist_ok=True)
SID_COOKIE = "kiki_sid"
_SID_RE = _re.compile(r"^[A-Za-z0-9_-]{16,64}$")
with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "savesync.js"), "rb") as _f:
    _INJECT = b"<style>html{background:#0e1530}</style><script>" + _f.read().replace(b"</script", b"<\\/script") + b"</script>"


def _sid_cookie_header(sid: str) -> str:
    # Partitioned（CHIPS）：浏览器阻止第三方 Cookie 时，iframe 里仍可用
    return f"{SID_COOKIE}={sid}; Path=/; Max-Age=31536000; Secure; HttpOnly; SameSite=None; Partitioned"


def _get_sid(request: Request):
    sid = request.cookies.get(SID_COOKIE, "")
    return (sid, True) if _SID_RE.match(sid) else (_secrets.token_urlsafe(18), False)


@app.get("/deploy/savesync.js")
def _savesync_js():
    return _FR(os.path.join(os.path.dirname(os.path.abspath(__file__)), "savesync.js"),
               media_type="application/javascript", headers={"Cache-Control": "no-cache"})


@app.get("/deploy/save")
def _save_get(request: Request):
    sid, had = _get_sid(request)
    body = {"local": {}, "session": {}}
    path = os.path.join(SAVE_DIR, sid + ".json")
    if had and os.path.exists(path):
        try:
            with open(path, encoding="utf-8") as f:
                body = json.load(f)
        except Exception:
            pass
    body["had_cookie"] = had
    r = _JR(body, headers={"Cache-Control": "no-store"})
    r.headers.append("set-cookie", _sid_cookie_header(sid))
    return r


@app.post("/deploy/save")
async def _save_post(request: Request):
    sid, had = _get_sid(request)
    raw = await request.body()
    if len(raw) > 512 * 1024:
        return _JR({"ok": False, "err": "too large"}, status_code=413)
    try:
        d = json.loads(raw or b"{}")
        d = {"local": {str(k): str(v) for k, v in (d.get("local") or {}).items()},
             "session": {str(k): str(v) for k, v in (d.get("session") or {}).items()}}
    except Exception:
        return _JR({"ok": False, "err": "bad json"}, status_code=400)
    tmp = os.path.join(SAVE_DIR, sid + ".tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(d, f, ensure_ascii=False)
    os.replace(tmp, os.path.join(SAVE_DIR, sid + ".json"))
    r = _JR({"ok": True, "had_cookie": had})
    r.headers.append("set-cookie", _sid_cookie_header(sid))
    return r


class _InjectSaveSync:
    """在所有 HTML 页面 <head> 最前面插入 savesync.js，并下发分区 Cookie。不改各线程的页面文件。"""

    def __init__(self, app_):
        self.app = app_

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope.get("method") != "GET":
            return await self.app(scope, receive, send)
        start, chunks, is_html = {}, [], False

        async def _send(msg):
            nonlocal is_html
            if msg["type"] == "http.response.start":
                hdrs = dict((k.lower(), v) for k, v in msg.get("headers", []))
                is_html = hdrs.get(b"content-type", b"").startswith(b"text/html") and msg.get("status") == 200
                if not is_html:
                    return await send(msg)
                start.update(msg)
                return
            if not is_html:
                return await send(msg)
            chunks.append(msg.get("body", b""))
            if msg.get("more_body"):
                return
            body = b"".join(chunks)
            i = body.lower().find(b"<head>")
            body = body[:i + 6] + _INJECT + body[i + 6:] if i >= 0 else _INJECT + body
            hdrs = [(k, v) for k, v in start.get("headers", []) if k.lower() not in (b"content-length", b"etag", b"last-modified")]
            hdrs.append((b"content-length", str(len(body)).encode()))
            hdrs.append((b"cache-control", b"no-cache"))
            cookie = ""
            for k, v in scope.get("headers", []):
                if k == b"cookie":
                    cookie = v.decode("latin-1")
            m = _re.search(SID_COOKIE + r"=([A-Za-z0-9_-]{16,64})", cookie)
            hdrs.append((b"set-cookie", _sid_cookie_header(m.group(1) if m else _secrets.token_urlsafe(18)).encode()))
            await send({**start, "headers": hdrs})
            await send({"type": "http.response.body", "body": body})

        return await self.app(scope, receive, _send)


app.add_middleware(_InjectSaveSync)


@app.on_event("startup")
async def _start():
    asyncio.create_task(startup_probe())


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=int(os.getenv("PORT", 7860)))
