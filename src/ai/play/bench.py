"""测出牌 AI 在真实模型上的速度和效果。用法（在 src/ 下）：
  LLM_API_KEY=魔搭令牌 python -m ai.play.bench Qwen/Qwen3.5-35B-A3B Qwen/Qwen3.8-Flash-Next Qwen/Qwen3.5-122B-A10B
  LLM_BASE_URL=http://spark-4462.local:11434/v1 python -m ai.play.bench qwen3:30b-a3b
每个模型跑 8 次出牌提议，打印耗时、成功率（选了合法编号）和独白样例。4 秒内成功率高的就填进 LLM_MODEL_FAST。
"""
import asyncio, os, random, sys, time
from engine import engine as E
from ai import llm
from ai.play import core


def sample_view(seed):
    rng = random.Random(seed)
    m = E.new_match(E.Player(name="Kiki", is_kiki=True, style=rng.choice(E.SERIES), mood=rng.randint(10, 95)),
                    E.Player(name="零", style=rng.choice(E.SERIES)), rng.randint(1, 4), seed=seed)
    for _ in range(rng.randint(0, 4)):
        E.start_round_draws(m)
        if m.winner: break
        E.resolve_round(m, {w: [m.side(w).hand[0]] for w in ("kiki", "opp")})
    E.start_round_draws(m)
    return E.public_view(m, "kiki")


async def run(model, n=8):
    os.environ["LLM_MODEL_FAST"] = model
    persona = {"stage": "暧昧", "affection": 50, "trust": 50, "sideline": "稳一点", "opp_habits": ["开局爱出傲娇"]}
    ok, ts = 0, []
    for i in range(n):
        v = sample_view(i)
        opts = core.options(v)
        msgs = core.build_messages(v, "kiki", persona, opts, core.heuristic(v, "kiki", persona, opts, random.Random()))
        t = time.time()
        r = await llm.chat_json(msgs, fast=True, timeout=10, temperature=0.8, max_tokens=120)
        ts.append(time.time() - t)
        good = isinstance(r, dict) and str(r.get("pick", "")).isdigit() and 1 <= int(r["pick"]) <= len(opts)
        ok += good
        print(f"  {ts[-1]:.1f}s {'OK ' if good else 'BAD'} {r}")
    ts.sort()
    print(f"{model}: 成功 {ok}/{n}，中位 {ts[n//2]:.1f}s，最慢 {ts[-1]:.1f}s，4 秒内 {sum(t < core.LLM_BUDGET for t in ts)}/{n}")


if __name__ == "__main__":
    for mdl in sys.argv[1:] or [os.getenv("LLM_MODEL_FAST") or os.getenv("LLM_MODEL") or "Qwen/Qwen3.5-35B-A3B"]:
        asyncio.run(run(mdl))
