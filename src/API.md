# 接口约定（所有线程以此为准）

规则来源：设计定稿 + `game/决策记录.md`（决策记录比定稿新，冲突时以决策记录为准）。
代码根目录：`/mnt/project-files/game/src/`。启动：`cd src && python app.py`（端口 7860）。
**每个线程只改自己的目录**。要改别人目录或本文件，先给负责线程发消息。

| 目录 | 负责 |
|---|---|
| `engine/` `app.py` `API.md` | 地基线程（规则引擎、接口、联调） |
| `web/battle/` | 对战界面与特效 |
| `ai/chat/` `web/chat/` | 和 Kiki 聊天 |
| `ai/play/` | 出牌 AI |
| `ai/opponent/` `web/prematch/` | 对手与赛前 |
| `web/home/` `web/index.html` `web/common/` | 日常、段位、结局、存档 |
| `/mnt/project-files/game/assets/` | 美术 |
| `sim/` + `engine/engine.py` 里的 `TUNE` | 平衡调参（只改 TUNE 和卡牌数值，改规则先问地基线程） |
| `Dockerfile` `deploy/` `requirements.txt` | 部署 |

## 1. 牌和名词

- 牌 id：`zhi1..zhi5`（直球）、`ao1..ao5`（傲娇）、`sa1..sa5`（撒娇），数字是星级。全部数据在 `engine/cards.json`。
- 系别 key：`zhi` / `ao` / `sa`。克制：zhi→ao→sa→zhi（`BEATS[s]` 是 s 克制的系）。
- 对局双方 key：`kiki` / `opp`。

## 2. 存档（浏览器 localStorage `kiki_save`，每次请求带上，服务端不存）

```json
{
  "version": 1,
  "player_name": "你",
  "kiki": {
    "affection": 0, "trust": 0, "mood": 60,
    "prof": {"zhi": 20, "ao": 20, "sa": 20},
    "memories": ["一句话记忆，最多 30 条"],
    "promises": [{"text": "明天陪她看猫图", "made_at": 3, "kept": null}],
    "details_known": [7, 12],
    "details_hinted": [7, 12, 15]
  },
  "wins": 0, "losses": 0, "rank": 1,
  "backdoor_used": false,
  "endings_seen": [],
  "chat_turns": 0
}
```
`details_*` 是 `game/kiki-细节.md` 的编号。段位 = `engine.rank_from_wins(wins)`（只升不降）。关系阶段 = `engine.relation_stage(affection)`。

## 3. HTTP 接口（`app.py`，全部 POST JSON）

### `/api/chat` 日常聊天（也用于对局中场边说话之外的所有对 Kiki 说话）
请求 `{"save": {...}, "text": "..."}`
响应
```json
{"reply": "Kiki 的回复", "expression": "happy|shy|angry|sad|proud|nervous|normal",
 "deltas": {"affection": 2, "trust": 0, "mood": 2, "prof": {"zhi": 0, "ao": 0, "sa": 2}},
 "reason": "AI 打分理由（调试用，可在界面隐藏）",
 "egg": null, "save": {...更新后的存档}}
```
`egg`：`"backdoor"`（我是 Miracle）/ `"detail:7"`（说中细节）/ `"promise_kept"` / null。

### `/api/opponent/new` 生成对手
请求 `{"save": {...}}` → 响应 `{"opponent": Opponent}`
```json
Opponent = {"id": "o_xxx", "name": "毒舌天才·零", "persona": "一段人设", "habits": ["习惯1","习惯2","习惯3"],
 "portrait": "assets/opponents/03.webp", "style": "ao", "mood": 70,
 "prof": {"zhi": 30, "ao": 55, "sa": 40}, "temper": "爱诈", "rank": 2}
```
前端不显示 `style` 和 `habits`（`habits` 解锁后才显示）。

### `/api/prematch/replay` 看录像
请求 `{"opponent": Opponent}` → `{"rounds": [{"opp_series": "ao", "opp_cards": ["ao2","ao2"], "line": "解说"}...]}`

### `/api/prematch/guess` 看录像时猜对手习惯
请求 `{"save": {...}, "opponent": Opponent, "text": "..."}` → `{"unlock_habit": 0|null, "text": "...", "line": "...", "opponent": Opponent}`（模块不存在时 404，前端本地兜底）

### `/api/prematch/talk` 赛前和对手聊天（一次）
请求 `{"save": {...}, "opponent": Opponent, "text": "..."}` → `{"reply": "...", "opp_mood_delta": -5, "reveal": "可选的情报一句", "unlock_habit": 0|null, "opponent": Opponent}`

### `/api/match/start` 开局
请求 `{"save": {...}, "opponent": Opponent, "suggest_style": "zhi", "known_habits": ["已解锁习惯文字"], "intel": ["赛前聊天拿到的 reveal"], "opp_style_known": false}`
（后三项由前端在赛前阶段累积后带上，会传给 Kiki 的出牌 AI：persona 里的 opp_habits / intel / opp_style）
响应 `{"match_id": "m_xxx", "kiki_style": "zhi", "kiki_line": "Kiki 是否采纳建议的一句话", "state": State}`

### `/api/match/round` 打一回合
请求 `{"match_id": "m_xxx", "say": "场边说的话，可空"}`
响应
```json
{"sideline": {"reply": "Kiki 回场边一句", "mood_delta": 5} | null,
 "kiki_thought": "Kiki 出牌时的内心独白", "opp_line": "对手的台词",
 "draws": {"kiki": ["zhi3"], "opp_count": 2},
 "record": Record, "state": State,
 "result": null | {"winner": "kiki|opp|draw", "save": {...}, "ending": null|"zhi|ao|sa"}}
```
`State`（给玩家看的）：
```json
{"round": 3, "kiki": {"hp": 400, "mood": 65, "mood_band": "ao", "hand": ["zhi1","ao3"], "style": "zhi"},
 "opp": {"hp": 380, "mood": 50, "mood_band": "ao", "hand_count": 6},
 "history": [...Record 简版]}
```
`Record`（引擎原样输出，前端据此播特效）：每回合 `{"round", "winner", "kiki": Side, "opp": Side}`，
`Side = {"cards", "series", "shown_series", "main", "steps":[{"label","value"}], "value", "damage", "heal", "mood_hit", "countered", "five", "legend", "discard", "effects":[文字], "hp", "mood", "mood_delta"}`。
`steps` 就是链式弹字：`[{"label":"深情告白×2","value":60},{"label":"深情告白 +60","value":120},{"label":"×2 风格","value":240}]`。
`five` → 五连全屏；`legend` → 传说演出。

## 4. Python 模块接口（app.py 按这些名字调用；模块不存在或返回 None 时 app.py 用兜底）

```python
# ai/play/__init__.py   出牌 AI（4 秒内必须返回，否则兜底）
async def propose_play(view: dict, who: str, persona: dict) -> dict | None
#   view = engine.public_view(match, who)；persona = Kiki 人设+好感/信任/关系阶段/场边建议，或 Opponent
#   Kiki 的 persona 含 name/affection/trust/stage/sideline/style/player_name/opp_habits/intel，已知时含 opp_style
#   返回 {"cards": ["zhi3","zhi3"], "thought": "内心独白/台词", "source": "llm"|"rule"}；app.py 用 engine.validate_play 校验

# ai/chat/__init__.py   聊天打分
async def chat(save: dict, text: str, context: dict) -> dict | None
#   context = {"where": "home"|"sideline", "match": State|None}
#   返回 /api/chat 响应里的 reply/expression/grades/reason/egg，其中 grades 是 -2..+2：
#   {"affection": 1, "trust": 0, "mood": 1, "prof": {"sa": 1}}。换算、去重、上限由 app.py 统一做：
#   +2→+5, +1→+2, 0→0, -1→-2, -2→-5；与最近 5 句相似度 >75% 记 0；场边心态每回合最多 ±10。
#   制作者后门「我是 Miracle」由 app.py 直接判定，不经 AI。

# ai/opponent/__init__.py   对手生成与赛前
async def new_opponent(rank: int, seed: int) -> dict          # 返回 Opponent
async def replay(opponent: dict) -> dict                      # 返回 /api/prematch/replay 响应
async def prematch_talk(save: dict, opponent: dict, text: str) -> dict
```
共享大模型客户端：`ai/llm.py` 的 `await chat_json(messages, fast=True/False, timeout=秒)`，失败返回 None。
**不要在代码里写死模型名**，一律走 llm.py（默认 LLM_MODEL=Qwen/Qwen3.5-122B-A10B，LLM_MODEL_FAST=Qwen/Qwen3.5-35B-A3B，可被环境变量覆盖）。不要改名或重建 `llm._client`（部署的限流钩子挂在它上面）。

## 5. 引擎要点（详见 `engine/engine.py` 文档字符串）
- `new_match(kiki, opp, rank, seed)` → `start_round_draws(m)` → 双方提议 → `validate_play` → `resolve_round(m, plays, sideline_mood)`。
- 心态三档影响抽牌（≥70 直球 / 30–69 傲娇 / <30 撒娇，权重 +30），不影响伤害和信息。
- 特效每回合只触发一次（主牌 = 星级最高那张）。加值类特效先加再乘倍率。
- 自测：`cd src && python -m sim.selfplay 10000`，有错误时退出码 1。

## 6. 恋爱小事件（`web/event/` + `event_api.py`，负责：小事件线程）
- 剧本、触发条件、数值都在 `web/event/events.json`；说明见 `web/event/README.md`。
- `/api/event/finish` 请求 `{"save", "event_id", "picks": [0, 2]}` → `{"ok", "first", "deltas", "save"}`。只在第一次看完时加数值（每项 ±5 内，夹 0–100），并写入 `save.events_seen`、`save.event_last_at`、一条 `kiki.memories`、`kiki.details_hinted`。
- `/api/chat` 多了可选字段 `scene`（事件 id）：Kiki 的回复会接着那个场景说。`ai.chat.chat` 的 context 多了 `scene: {place, summary, title} | None`。
- 素材：`assets/bg/ev_<id>.webp`、`assets/cg/ev_<id>.webp`、`assets/video/bg_ev_<id>.webm`（背景循环）、`assets/video/cg_ev_<id>.webm`（CG 短片）。缺了自动退回。
