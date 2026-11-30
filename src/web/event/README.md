# web/event：恋爱小事件

比赛之间按好感、信任、段位、胜负场触发的小剧情（不是分支路线）。每个事件 = 一个地点 + 动态背景 + 一个 CG 时刻 + 一段 ADV 剧本（两次三选一）+ 结束后在场景里继续和 Kiki 自由聊天。

| 文件 | 内容 |
|---|---|
| `events.json` | 全部事件的剧本、条件、数值。前后端共用。由 `_gen_events.py` 生成（改剧本改这个脚本，再 `python _gen_events.py events.json`） |
| `index.html?id=<事件id>` | 事件播放页 |
| `fx.js` | 场景氛围粒子（雨、雪、花瓣、星空、落叶、灯笼光点……），背景没有动态片时兜底 |
| `hook.js` | 主界面入口：顶栏「小事件」按钮（列表、重温）和赛后邀请卡。主界面只引入这一个文件 |
| `../../event_api.py` | `/api/event/finish`：第一次看完时把选项数值落到存档；聊天 AI 的场景上下文 |

## 规则
- 每打完一场比赛最多邀请一次；条件见 `events.json` 的 `need`（aff/trust/rank/wins/losses/games）。
- 选项每项数值在 ±5 以内，落存档时夹在 0–100；每个事件只在第一次看完时加数值，重温不加。
- 看完后：`events_seen` 记下事件 id；`kiki.memories` 加一句回忆；事件里她提到的细节编号（`hints`）写进 `details_hinted`，之后聊天说中算「他记得」。
- 事件结束后的聊天调 `/api/chat`，多带 `scene: <事件id>`，Kiki 会知道现在在哪、刚发生了什么。

## 素材文件名（有就用，没有自动退回）
| 素材 | 路径 | 缺了怎么办 |
|---|---|---|
| 场景背景 | `assets/bg/ev_<id>.webp`（1536×864，无人物） | 用 `bg` 数组里的下一张现有背景 |
| 动态背景循环 | `assets/video/bg_ev_<id>.webm`（1280×720，无缝循环） | 静态背景慢推 + 粒子氛围 |
| CG | `assets/cg/ev_<id>.webp`（1536×864） | 立绘推近特写 + 柔光 + 上下黑边 |
| CG 短片 | `assets/video/cg_ev_<id>.webm`（循环，盖在 CG 图上） | 只显示 CG 图 |

事件 id：store ramen cat cafe cardshop rain rooftop movie festival ferris

## 日常场景库（scenes.json）
日常聊天时按话题换背景：玩家的话里有「去 / 到 / 一起…」加上地点关键词（`kw`）就切到那个场景；说「回房间」切回；深夜（`hours`）进来默认是关灯的房间。切换后 `/api/chat` 自动带 `scene: "s:<id>"`，Kiki 知道自己在哪。逻辑在 `hook.js`，主界面不用改。
加一个场景 = 放一张 `assets/bg/<名字>.webp` + 在 `scenes.json` 加一条（id、place、bg、fx、kw、summary、loop）。动态循环片放 `assets/video/<loop>.webm`，缺了用粒子氛围兜底。
