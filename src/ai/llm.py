"""共享大模型客户端：任意 OpenAI 兼容接口（魔搭 API-Inference / Spark 上的 Ollama、vLLM）。

环境变量：
  LLM_BASE_URL   默认 https://api-inference.modelscope.cn/v1 ；Spark 测试用 http://spark-4462.local:11434/v1
  LLM_API_KEY    魔搭访问令牌（也认 MODELSCOPE_API_KEY / MODELSCOPE_SDK_TOKEN）；Ollama 随便填
  LLM_MODEL      大模型，聊天/生成对手用。默认 Qwen/Qwen3.5-122B-A10B（魔搭 API-Inference 现有）
  LLM_MODEL_FAST 快模型，出牌用。默认 Qwen/Qwen3.5-35B-A3B
  LLM_OFF=1      强制关闭大模型（全部走规则兜底，用于自测）
所有调用都要求返回 JSON；失败/超时返回 None，由调用方兜底。
"""
from __future__ import annotations
import json, os, re, time
import httpx

_client: httpx.AsyncClient | None = None


def enabled() -> bool:
    if os.getenv("LLM_OFF") == "1":
        return False
    base = os.getenv("LLM_BASE_URL", "")
    if _key() != "none":
        return True
    # 无令牌时只允许本地/局域网接口（Spark 上的 Ollama 不需要令牌）
    return bool(base) and "modelscope.cn" not in base


def _key():
    return os.getenv("LLM_API_KEY") or os.getenv("MODELSCOPE_API_KEY") or os.getenv("MODELSCOPE_SDK_TOKEN") or "none"


def extract_json(s: str):
    s = re.sub(r"<think>.*?</think>", "", s, flags=re.S)
    m = re.search(r"\{.*\}", s, flags=re.S)
    if not m:
        raise ValueError("no json")
    return json.loads(m.group(0))


async def chat_json(messages: list, *, fast: bool = False, timeout: float = 20,
                    temperature: float = 0.7, max_tokens: int = 500) -> dict | None:
    global _client
    if not enabled():
        return None
    base = os.getenv("LLM_BASE_URL", "https://api-inference.modelscope.cn/v1").rstrip("/")
    model = os.getenv("LLM_MODEL", "Qwen/Qwen3.5-122B-A10B")
    if fast:
        model = os.getenv("LLM_MODEL_FAST", "Qwen/Qwen3.5-35B-A3B")
    msgs = [dict(m) for m in messages]
    msgs[0]["content"] += "\n/no_think"
    body = {"model": model, "messages": msgs, "temperature": temperature, "max_tokens": max_tokens,
            "stream": False, "enable_thinking": False,
            "chat_template_kwargs": {"enable_thinking": False}}
    if "modelscope.cn" not in base:
        # Spark 上 Ollama 跑 Qwen3.5 必须加，否则全部 token 花在思考上、content 为空
        body["reasoning_effort"] = "none"
    _client = _client or httpx.AsyncClient()
    t = time.time()
    try:
        r = await _client.post(f"{base}/chat/completions", json=body,
                               headers={"Authorization": f"Bearer {_key()}"}, timeout=timeout)
        r.raise_for_status()
        out = extract_json(r.json()["choices"][0]["message"]["content"])
        print(f"[llm] {model} {time.time()-t:.1f}s ok")
        return out
    except Exception as e:
        print(f"[llm] {model} {time.time()-t:.1f}s fail: {repr(e)[:200]}")
        return None
