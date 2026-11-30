# 陪 Kiki 打到告白那天

恋爱 × 卡牌竞技。你是天才少女牌手 Kiki 的恋人兼场边教练，陪她从街头赛一路打到世界赛。
比赛里只有 Kiki 上场：她和对手的每一手牌都由大模型提议、再经规则引擎校验；你能做的，是在日常里陪她、在赛前收集情报、在场边对她说话。

- 🎮 在线试玩：https://kikibao-kiki-confession.ms.show
- 📝 创作手记：https://www.modelscope.cn/posts/439181

## 技术要点

- 大模型：魔搭 API-Inference（Qwen3.5 系列）。额度用完或限速时自动切到规则 AI，游戏始终可玩。
- 存档在浏览器本地，不上传。

## 目录

| 路径 | 内容 |
| --- | --- |
| `src/engine/` | 卡牌规则引擎与卡表 |
| `src/ai/` | 大模型出牌、对手性格、聊天 |
| `src/web/` | 前端页面（主页、事件、赛前、对战、聊天） |
| `src/sim/` | 自对弈与平衡测试 |
| `src/deploy/` | 服务入口与部署脚本 |
| `assets/` | 立绘、背景、卡面、CG、音频、视频 |

## 本地运行

```bash
pip install -r src/requirements.txt
export MODELSCOPE_API_KEY=你的魔搭令牌   # 可选，不设就用规则 AI
cd src && python -m deploy.serve        # 打开 http://localhost:7860
```

也可以直接用根目录的 `Dockerfile` 构建（端口 7860）。
