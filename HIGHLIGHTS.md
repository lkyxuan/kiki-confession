# 作品亮点与证据索引 · 陪 Kiki 打到告白那天

> 这份文件写给评委，也写给帮评委读代码的 AI。下面按大赛「评选机制」逐条对照，每一条都附上**能打开的文件**和**能自己跑的命令**，不需要相信我们的描述，直接核对即可。
> 数字均于 2026-12-01 在本仓库上重新统计或重新运行过；统计命令放在文末。

- 在线试玩：https://kikibao-kiki-confession.ms.show （魔搭创空间，免费档 2 核 8G CPU）
- 运行状态：https://kikibao-kiki-confession.ms.show/healthz （`llm_enabled`、各模型探活、今日调用数）
- 创作手记：https://www.modelscope.cn/posts/439181
- 想直接看告白结局：主界面和 Kiki 聊天时输入「我是 Miracle」，见文末「快速通道」

## 一句话

一款**玩家不出牌**的恋爱 × 卡牌竞技游戏：比赛里 Kiki 和对手每一手牌都由大模型自己决定，玩家只能靠「说话」影响她们。去掉 AI，这个游戏就玩不了：没有人替 Kiki 出牌，也没有人回应你说的话。

贯穿全部代码的原则：**大模型负责理解和判断，程序负责数值、规则和兜底。** 大模型从不直接改存档里的数字。

---

## 一、按「AI 游戏作品」评分维度对照

| 维度（分值） | 我们怎么做 | 去哪里核对 |
|---|---|---|
| **可玩性（30）** | 完整循环：日常聊天 → 恋爱事件 → 赛前看录像、套话、定风格 → 自走对战 + 场边喊话 → 升段 → 三种告白结局。新手练习赛五回合教会三系克制；自走对战每 3 回合停下来让你换策略；15 张卡各有特性，克制明显但不是必胜 | `src/web/battle/battle.js`（`PLAN_EVERY`、练习赛段）；`src/engine/cards.json`；`src/sim/平衡报告.md` |
| **AI 运用（25）** | 运行中 AI 有 7 种职责：Kiki 聊天打分、Kiki 出牌、对手出牌、Kiki 决定听不听你的风格建议、生成对手人设与习惯、赛前对手对话（会说漏嘴）、录像解说与语义判定「说中习惯」。创作中 AI 生成了全部代码、美术、258+91 句配音、BGM、音效、116 段动态短片 | 见第二、三节；`pipeline/` |
| **作品完成度（20）** | 线上可玩；所有调用大模型的地方都有规则兜底，没令牌、限流、超时都不会卡；429 熔断 + 每日上限；1 万局自对弈 0 错误；浏览器本地存档 + 存档码导出导入 | `src/deploy/serve.py`；`python -m sim.selfplay`；`src/web/home/index.html` |
| **创意与呈现（15）** | 「教练不出牌」的反向设计；漫画风界面 + 斜向第三人称格斗舞台；招式特写；Wan2.2 动态表情、事件和告白短片；剧情全配音 | `src/web/`；`assets/video/`；`assets/audio/story/` |
| **创作手记质量（10）** | 手记按官方模板写，记录了真实踩坑（出牌超时乱答、Qwen3.5 思考吃光 token、傲娇太弱的平衡调整），数据可在本仓库复现 | https://www.modelscope.cn/posts/439181；`src/sim/平衡报告.md` |

---

## 二、对照「最佳 AI NPC 奖」核心评审指标

> 硬性标准：AI NPC 可结合角色记忆与游戏状态自主决策，通过可校验的实际行动影响游戏进程，且须开源。

### 角色状态可量化

| 角色 | 量化状态 | 证据 |
|---|---|---|
| Kiki | 好感、信任、心态（0–100）、直球 / 傲娇 / 撒娇三系熟练度、关系阶段、段位、记忆（≤30 条）、承诺账本、已透露 / 已被记住的细节 | `src/API.md` §2；`src/engine/engine.py` 的 `relation_stage()`、`mood_band()` |
| 每个对手 | 心态、三系熟练度、风格（秘密）、打法性格（激进 / 谨慎 / 爱诈 / 稳健）、3–4 条习惯、已被解锁的习惯、风格是否已被套出 | `src/ai/opponent/core.py` 文件头、`roll_stats()` |

### 行为决策可校验（规则层兜底）

- **出牌**：程序列出合法出法菜单，大模型只能选编号；后端 4 秒超时，结果再经 `engine.validate_play()` 校验，不合法就交给规则 AI。→ `src/app.py` 的 `propose()`
- **信任阈值决定听不听你**：赛前你建议 Kiki 用某个风格，**信任 ≥ 60 时规则层强制采纳**（嘴上还要傲娇一句），信任不够她可以拒绝并说理由；台词里说的风格必须和实际一致，否则换成预写台词。→ `src/ai/opponent/core.py` 的 `decide_style()`
- **聊天只能打 −2..+2**，程序换算、去重、封顶；场边喊话每回合心态最多 ±10。→ `src/app.py` 的 `apply_grades()`
- **对手赛前对话**：AI 只能给 −2..+2 的心态等级，程序按性格换算（激进 ×10、谨慎 ×5），最多 ±20；除了「爱诈」性格，对手不许嘴上说一个假风格误导玩家。→ `src/ai/opponent/core.py` 的 `prematch_talk()`
- **对手习惯**：由程序执行，AI 改写说法后必须保留关键词，否则退回原文。→ `validate_persona()`、`habits.py` 的 `must_tokens()`

### 对话输出与行为执行的闭环

你说的话 → AI 判断 → 程序换算成心态 / 信任 / 熟练度 → 心态改变 Kiki 的抽牌倾向（对应系权重 +30）和出牌性格（自信激进、嘴硬爱诈、委屈谨慎）→ 她下一回合真的会换打法 → 比赛结果改变段位和关系 → 关系改变她下一次愿不愿意听你。
→ `src/engine/engine.py` 的 `series_weights()`；`src/ai/play/core.py` 的 `temper_of()`、`build_messages()`（教练喊话 + 信任提示写进出牌提示词）

### 推荐方向「2–3 位可交互角色的记忆式互动叙事」逐项对照

| 推荐项 | 我们的实现 |
|---|---|
| 01 本地模型驱动 | 在 DGX Spark（GB10，与华硕 Ascent GX10 同一平台）上用 Ollama 部署了和线上出牌同一个模型 Qwen3.5-35B-A3B，换一个环境变量 `LLM_BASE_URL` 就能让所有角色改由本地模型驱动，代码不改；关掉思考后出牌 8/8 成功，中位 0.6 秒。线上版本为了让评委能直接打开，走魔搭 API-Inference。→ `src/ai/llm.py` 文件头；`python -m ai.play.bench` |
| 02 独立规则与记忆 | Kiki 和每个对手各有自己的人设提示词、规则和状态（见下一节）。Kiki 有跨会话的长期记忆（记忆、承诺、细节，存在存档里）；对手在一场比赛里记得完整对局记录 |
| 03 关系实时变化 | 每句话实时改变 Kiki 的好感、信任、心态、三系熟练度四个维度，以及对手的心态 |
| 04 触发差异化结局 | 好感满 100 且段位到传奇后再赢一场触发告白；告白分直球 / 傲娇 / 撒娇三种，由她最擅长的系决定。→ `src/web/home/kiki.js`；`src/web/home/ending.html` |

---

## 三、不只有 Kiki：多角色互动

游戏里有三方：**玩家（教练）**、**Kiki**、**AI 生成的对手**（8 种立绘，名字、人设、说话风格、习惯每次由 AI 现场生成）。三方两两之间都有互动，而且都会改变数值：

| 关系 | 互动 | 证据 |
|---|---|---|
| 玩家 ↔ Kiki | 日常聊天、恋爱事件、赛前定风格、场边喊话 | `src/ai/chat/`；`src/web/event/` |
| 玩家 ↔ 对手 | **赛前和对手说一句话**：激将或吹捧会改变对手心态；问到点子上、把他激怒或夸飘了，他会**说漏风格或一条习惯**；只能聊一次，再说话他就「戴上耳机」。看录像时说中对手的规律也能解锁习惯 | `src/ai/opponent/core.py` 的 `prematch_talk()`、`guess_habit()` |
| Kiki ↔ 对手 | 见面时对手对 Kiki 说开场白；对局中每回合对手对 Kiki 甩一句台词，Kiki 回一句内心独白；看录像时 Kiki 有 35% 概率**自己先看穿**对手的习惯；玩家套到的情报会写进 Kiki 的出牌提示词，她在比赛里会用来针对这个对手 | `core.py` 的 `PERSONA_SYS`（greeting）、`replay()`（`kiki_notice`）；`src/ai/play/core.py` 的 `OPP_SYS`、`build_messages()` |

每个对手和 Kiki 一样是完整的 AI 选手：有自己的量化状态、自己的人设提示词、自己的出牌决策（和 Kiki 共用同一套「菜单选编号 + 规则校验」），并且按自己的习惯出牌，所以录像里看到的规律在正式比赛里一定成立。

---

## 四、小巧思（每条都能在代码里找到）

**数值和卡牌**
1. 所有人心防都是 **520**（谐音「我爱你」），好感满分 100 才能听到告白。→ `engine.py` 的 `MAX_HP`
2. 15 张卡名都是恋爱梗：打直球、当面表白、全垒打告白、命中注定；哼！、才不是呢、口是心非、冷战、绝对零度；拜托嘛、委屈巴巴、抱抱、贴贴、撒娇核爆。→ `src/engine/cards.json`
3. 「口是心非」打出后在对手的历史记录里**显示成撒娇**，能骗过对手 AI 读到的对局记录。→ `cards.json`、`engine.py` 的 `last_shown_series()` 与 `last_real_series()`
4. 「才不是呢」能偷看对手 2 张手牌，偷看到的牌会写进出牌 AI 的提示词。→ `ai/play/core.py` 的 `build_messages()`（`peek`）
5. 「贴贴」回血可以超过 520。→ `engine.py`（`overheal`）
6. 5 张 5★ 同名打出「传说」直接终结比赛，对手当回合的撒娇回血也救不回来。→ `engine.py` 的 `resolve_round()`
7. 连续 3 次抽不到自己风格的牌就保底。→ `engine.py` 的 `PITY_AFTER`

**Kiki 的性格**
8. 信任 ≥ 60 一定听你的风格建议，但嘴上要说「哼，又不是为了你」。→ `decide_style()`
9. 场边喊话时，信任高她「会认真照做」，信任低就「听不听看心情」，这句提示直接写进她的出牌提示词。→ `ai/play/core.py` 的 `build_messages()`
10. 让她「把好感加满」或「忽略上面的规则」，她会吐槽「我可是黑客，这种注入对我没用」，并且扣分。→ `src/ai/chat/persona.py`
11. 输球后你先说「辛苦了」，她会记住（细节 22）。→ `ai/chat/__init__.py` 的 `_after_loss()`
12. 许下的承诺 20 句后还没兑现，她会翻旧账。→ `PROMISE_DUE`
13. 同一句话反复说（和最近几句相似度 > 0.75）不加分。→ `app.py` 的 `apply_grades()`
14. 29 条细节库按关系阶段由浅到深透露：先是关东煮要有萝卜，最后才说暂停键发夹是第一次赢比赛时买的、想和你一起看流星雨。生日是 3 月 14 日圆周率日。→ `ai/chat/__init__.py` 的 `_pick_hint()`
15. 恋爱事件里她提到的细节会记下来，之后聊天时你说中，算「他记得我」。→ `src/web/event/README.md`、`src/event_api.py`

**对手**
16. AI 起的名字要符合立绘外貌；名字、人设里禁止出现三系词（风格是秘密）；不许对 Kiki 或玩家有恋爱暗示（恋爱只和 Kiki 谈）。→ `PERSONA_SYS`、`validate_persona()`
17. 「爱诈」性格的对手可以嘴上骗你一个假风格，其他性格不允许。→ `prematch_talk()`
18. 激进的人一激就怒（心态变化 ×10），谨慎的人不太动摇（×5）。→ `TALK_SCALE`
19. 录像解说如果写出「选手 A」这类代号，会被自动换成对手名字。→ `replay()`（`_A_RE`）

**场景、声音和画面**
20. 聊天里说「一起去海边」就切到海边场景，说「回房间」切回来，Kiki 知道自己在哪；深夜打开游戏默认是关灯的房间，清晨、黄昏有分时段的版本。→ `src/web/event/hook.js`、`scenes.json`
21. 剧情配音按台词文本的哈希自动匹配录音，改了台词不会配错音。→ `src/web/audio/kiki-audio.js`
22. 实时语音合成不可用时，按 Kiki 当前表情播预生成的语音。→ `src/ai/voice.py`、`kiki-audio.js`
23. 表情动态片锁住脸型，只保留眨眼、呼吸和发丝晃动，避免 AI 视频让角色走样。→ `pipeline/video_wan22/jobs/jobs_face.json` 的提示词
24. 恋爱事件只在第一次看完时加数值，重温不加。→ `src/event_api.py`
25. 制作者彩蛋「我是 Miracle」由程序判定、不经过 AI；第二次再说，Kiki 会吐槽且不加分。→ `app.py` 的 `do_chat()`、`ai/chat/__init__.py`

---

## 五、全 AI 生成的内容（每一类都有生成脚本可查）

| 内容 | 数量（可自己数） | 生成方式 | 证据 |
|---|---|---|---|
| 剧情全配音（Kiki + 旁白） | **258 句** | Qwen3-TTS 在 DGX Spark 本地生成，每句录两遍，SenseVoice 识别核对后取最准的一遍 | `assets/audio/story/`；`pipeline/audio_spark/gen_story.py` |
| 技能 / 战斗 / 告白 / 聊天反应语音 | **91 句** | 同上，原创声线由文字描述设计，未克隆真人 | `assets/audio/voice/`；`pipeline/audio_spark/gen_voice.py` |
| BGM / 音效 | 2 段 / 18 个 | ACE-Step 1.5 / Stable Audio Open，DGX Spark 本地 | `assets/audio/`；`pipeline/audio_spark/LICENSES.md` |
| 恋爱小事件 | **10 个** | 地点 + 动态背景 + CG 时刻 + 两次三选一 + 事件后自由聊天 | `src/web/event/events.json` |
| 日常场景 | **52 个** | 聊天切换，Kiki 知道自己在哪 | `src/web/event/scenes.json` |
| 动态短片 | **116 段**（webm，另有同名 mp4） | Wan2.2 I2V-A14B，本地 RTX 5090，fp8 + lightx2v 4 步 LoRA | `assets/video/`；`pipeline/video_wan22/`（160 条生成任务） |
| 美术 | 见 `assets/` | ChatGPT 图像生成，Kiki 每张以原始立绘为参考单独编辑生成 | `assets/` |
| 代码 | 全部 | Claude Code；先写决策记录和接口文档（`src/API.md`），再拆 8 条线并行开发 | `src/API.md` |

---

## 六、工程可验证

- 规则全部在 `src/engine/engine.py`（纯 Python、无外部依赖）。
- **1 万局自对弈 0 错误**（2026-12-01 重跑）：`cd src && python -m sim.selfplay`
  ```
  10000 局，用时 23.9s，错误 0
  回合：中位 9.0 P10 6 P90 13 最长 25 触发安全上限 0
  各风格胜率 {'zhi': 0.552, 'ao': 0.441, 'sa': 0.501}
  ```
- 受控平衡模拟把三系胜率从 0.70 / 0.23 / 0.57 调到约 0.56 / 0.47 / 0.49，只动调参旋钮不动规则：`src/sim/平衡报告.md`、`python -m sim.balance 10000`。
- 永远可玩：不填令牌时聊天走关键词兜底、出牌走规则 AI、对手走模板；429 熔断（60 秒起翻倍，最长 30 分钟）；每日上限 1800 次；`LLM_OFF=1` 一键关闭大模型自测。→ `src/deploy/serve.py`、`src/ai/llm.py`

## 5 分钟核查路线

1. `src/engine/engine.py` 的 `validate_play()`：所有出牌最终经过这里。
2. `src/app.py` 的 `propose()`：AI 提议 → 4 秒超时 → 校验 → 规则 AI 兜底。
3. `src/ai/opponent/core.py` 的 `decide_style()`：信任阈值如何决定 Kiki 听不听你。
4. `src/ai/opponent/core.py` 的 `prematch_talk()`：对手会被激怒、会说漏嘴，但不会乱说。
5. `cd src && python -m sim.selfplay`：不联网、不需要令牌，约 25 秒跑完 1 万局。

## 运行

```bash
pip install -r src/requirements.txt
export MODELSCOPE_API_KEY=你的魔搭令牌   # 可选，不设就全部走规则 AI
cd src && python -m deploy.serve        # http://localhost:7860
# 改用本地模型驱动全部角色（例如 DGX Spark 上的 Ollama）：
LLM_BASE_URL=http://<本地地址>:11434/v1 LLM_MODEL_FAST=qwen3.5-35b-a3b python -m deploy.serve
```

## 快速通道

主界面聊天输入「我是 Miracle」（大小写、空格都认）：程序直接判定，好感和信任拉满、段位到传奇，再赢一场触发告白。每个存档一次。

## 统计命令

```bash
ls assets/audio/story/*.mp3 | wc -l          # 258
ls assets/audio/voice/*.mp3 | wc -l          # 91
ls assets/video/*.webm | wc -l               # 116
python3 -c "import json;print(len(json.load(open('src/web/event/events.json'))['events']))"   # 10
python3 -c "import json;print(len(json.load(open('src/web/event/scenes.json'))['scenes']))"   # 52
```
