# 出牌 AI（ai/play/）

入口：`propose_play(view, who, persona)`（API.md 第 4 节）。实现在 `core.py`。

## 怎么决策
1. 从手牌列出合法出法（每回合同一系，受「冷战」限制），最多 9 个编号。
2. 按引擎同一套公式预估每种出法在「对手出直球/傲娇/撒娇」时的伤害、回血、心态打击。
3. 本地启发式先选一个（能斩杀就斩杀；按对手最近 4 回合 + 情报 + 偷看预测对手系别；按性格取舍）。
   Kiki 的性格由心态三档决定：自信→激进、嘴硬→爱诈、委屈→谨慎；对手用 `temper`。
4. 大模型拿到人设、心态、局面、情报、场边喊话、编号菜单和「数值参考」，回 `{"pick": 编号, "thought": 一句话}`。
   Kiki 的 thought 是内心独白，对手的是对 Kiki 说的台词。
5. 大模型限时 `PLAY_LLM_TIMEOUT`（默认 3.3 秒）。超时、乱答、编号越界 → 用第 3 步的出法 + 预写台词。
   所以本模块总是在 4 秒内返回合法出牌，thought 不会为空；返回里多一个 `source: "llm"|"rule"` 方便调试。

心态不决定能看到多少信息（以决策记录 03:08 为准），信息只来自 view 和情报。

## persona 里会读的字段
- Kiki：`stage` `affection` `trust` `sideline`，可选 `player_name`、`opp_style`（已知对手风格）、
  `opp_habits`（已解锁的对手习惯，字符串列表）、`intel`（赛前聊天拿到的情报，字符串列表）。
- 对手：Opponent 原样（`name` `persona` `temper` `speech` `habits` `habit_codes`）。
  `habit_codes` 由本模块按 ai/opponent/habits.py 的同一套规则执行（85% 遵守）：习惯触发时出牌固定，大模型只写台词（source 为 `habit` / `habit+llm`）。
  和 habits.choose 对照 2384 个触发回合，出的系一致 93%（差异来自「口是心非」伪装和基础出法不同）。台词按 `speech`。

## 测试结果（2026-11-28，云端）
- 关掉大模型（`LLM_OFF=1`）和规则 AI 对打 2000 局：非法出牌 0，胜 1037 / 负 956 / 平 7（略强于规则 AI，不至于碾压）。
- 假模型：正常 0.4 秒返回 LLM 选择；返回乱码或编号越界 → 兜底；模型卡 6 秒 → 3.4 秒兜底返回。
- 通过 app.py 打完整一局：26 次提议全部合法。

## 测真实模型
```
cd src
LLM_API_KEY=魔搭令牌 python -m ai.play.bench Qwen/Qwen3.5-35B-A3B Qwen/Qwen3.8-Flash-Next Qwen/Qwen3.5-122B-A10B
LLM_BASE_URL=http://spark-4462.local:11434/v1 python -m ai.play.bench qwen3:30b-a3b
```
4 秒内成功率高的模型填进环境变量 `LLM_MODEL_FAST`（出牌用快模型，聊天仍用 `LLM_MODEL`）。
