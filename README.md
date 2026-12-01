---
license: apache-2.0
tags:
- game
- card-game
- AI-NPC
---
# 陪 Kiki 打到告白那天

恋爱 × 卡牌竞技。你是天才少女牌手 Kiki 的恋人兼场边教练，陪她从街头赛一路打到世界赛。
**比赛里你一张牌都不出**：Kiki 和对手的每一手牌都由大模型自己决定、再经规则引擎校验；你能做的，是在日常里陪她、在赛前看录像找对手的破绽、在场边对她说话。

- 🎮 在线试玩：https://kikibao-kiki-confession.ms.show （状态页 `/healthz`）
- 📝 创作手记：https://www.modelscope.cn/posts/439181
- 🔎 **作品亮点与证据索引：[HIGHLIGHTS.md](HIGHLIGHTS.md)**（按大赛评选机制和最佳 AI NPC 奖指标逐条对照，含多角色互动和 25 个小巧思，每条都指向具体文件和可复现的命令）

## 亮点速览

| | 亮点 | 去哪里看 |
|---|---|---|
| 1 | **AI NPC 就是选手本人**：Kiki 和对手每回合读局面、情报、心态，从程序列出的合法出法里自己选，并说出内心独白 | `src/ai/play/core.py` |
| 2 | **说话会改变打法**：聊天由 AI 打 −2..+2 分，程序换算、去重、封顶；心态改变抽牌倾向和出牌性格 | `src/app.py` `apply_grades()`、`src/engine/engine.py` |
| 3 | **不只有 Kiki**：玩家、Kiki、AI 生成的对手三方两两互动。赛前可以激将或吹捧对手，他会动摇、会说漏嘴；Kiki 会自己看穿对手的习惯；对局中两人每回合你来我往 | `src/ai/opponent/core.py` |
| 4 | **对手习惯可被识破**：习惯由程序真实执行，AI 只改写说法并校验关键词；录像是后台真打出来的 | `src/ai/opponent/habits.py` |
| 5 | **信任阈值决定她听不听你**：信任 ≥ 60 时规则层强制采纳你的风格建议，不够她可以拒绝 | `decide_style()` |
| 6 | **记得你说过的话**：29 条细节彩蛋 + 承诺账本 | `src/ai/chat/` |
| 7 | **自走对战**：玩家定策略，Kiki 自动连打 3 回合再停下来听你说 | `src/web/battle/battle.js` |
| 8 | **全 AI 生成内容**：258 句剧情全配音 + 91 句战斗/聊天语音、10 个恋爱事件、52 个日常场景、116 段 Wan2.2 动态短片 | `assets/`、`pipeline/` |
| 9 | **永远可玩**：没令牌、限流、超时都有规则 AI 兜底，429 熔断 + 每日上限 | `src/deploy/serve.py` |
| 10 | **可验证**：1 万局自对弈 0 错误，受控平衡模拟 | `python -m sim.selfplay` |

设计原则只有一条：**大模型负责理解和判断，程序负责数值、规则和兜底。**

## 用到的 AI

| 用途 | 模型 / 工具 | 在哪跑 |
|---|---|---|
| 聊天打分、对手生成、赛前对话 | Qwen/Qwen3.5-122B-A10B | 魔搭 API-Inference |
| 出牌 | Qwen/Qwen3.5-35B-A3B（关闭思考） | 魔搭 API-Inference；DGX Spark 本地同模型调试测速 |
| Kiki 配音（原创声线）、旁白 | Qwen3-TTS VoiceDesign + Base，SenseVoice 逐句核对 | DGX Spark 本地 |
| BGM / 音效 | ACE-Step 1.5 / Stable Audio Open 1.0 | DGX Spark 本地 |
| 动态短片 | Wan2.2 I2V-A14B（fp8 + lightx2v 4 步） | 本地 RTX 5090 + ComfyUI |
| 美术 | ChatGPT 图像生成 | — |
| 写代码 | Claude Code | — |

## 目录

| 路径 | 内容 |
| --- | --- |
| `src/engine/` | 卡牌规则引擎与卡表（所有数值只在这里算） |
| `src/ai/play/` | 出牌 AI（Kiki 和对手共用） |
| `src/ai/chat/` | 和 Kiki 聊天：回复 + 打分 + 记忆 + 承诺账本 |
| `src/ai/opponent/` | AI 生成对手、可执行习惯库、录像、赛前对话 |
| `src/web/` | 前端页面（主页、恋爱事件、赛前、对战、聊天、音频） |
| `src/sim/` | 自对弈与平衡测试 |
| `src/deploy/` | 服务入口、限流熔断、`/healthz` |
| `assets/` | 立绘、背景、卡面、CG、音频、视频 |
| `pipeline/` | 素材生成脚本：Wan2.2 视频、Spark 本地语音 / BGM / 音效（不进镜像） |

## 本地运行

```bash
pip install -r src/requirements.txt
export MODELSCOPE_API_KEY=你的魔搭令牌   # 可选，不设就用规则 AI
cd src && python -m deploy.serve        # 打开 http://localhost:7860
cd src && python -m sim.selfplay        # 1 万局自测，不需要令牌
```

也可以直接用根目录的 `Dockerfile` 构建（端口 7860）。存档在浏览器本地，不上传。
