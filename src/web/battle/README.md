# web/battle：对战界面与特效

负责线程：「做对战界面和特效」。只按 `/api/match/round` 返回的 Record 播演出，不算任何规则。

| 文件 | 内容 |
|---|---|
| `index.html` | 对战页。横版：左 Kiki 立绘 + 心声气泡 + 场边对话；中 对招区 + 手牌；右 对手立绘 + 手牌背面 + 情报 |
| `battle.js` | 主流程：开局交接、每回合（场边说话 → 摸牌 → 心声 → 暗出 → 翻牌 → 链式弹字 → 命中 → 以服务端 state 为准）、结束 |
| `fx.js` | 特效模板（`window.FX`）：直球（红色光束 + 冲击波）、傲娇（蓝色冰晶追踪 + 假裂纹 + 心态打击字）、撒娇（粉色爱心一半飞对手一半回自己 + 回血字）、五连全屏、传说演出、链式弹字、WebAudio 合成音效 |
| `mock.js` | 离线演示用的假后端（只用来看界面和特效，不是正式规则），同时提供牌名/特性表 |
| `proto_ref/` | 已确认的特效小样（参考，不再使用） |

## 怎么进来
- 正式流程：赛前页调 `/api/match/start` 后 `Kiki.toBattle(startResp, opponent)` → `/web/battle/index.html?match=<id>`，本页用 `Kiki.matchHandoff()` 取 `{start, opponent}`。
- 右侧情报直接读 Opponent 上赛前线程给的字段：`intel`（情报文字列表）、`unlocked`（已解锁的 `habits` 下标）、`style_known`（为 true 才显示风格）。`habit_codes` 不显示。
- 直接打开本页（调试）：自己找对手、自己开局；`?style=sa` 可指定建议风格。
- `?demo=1` 或连不上服务器：离线演示，底部多出「演示：五连」「演示：传说」两个按钮。
- 链接必须写全路径 `/web/battle/index.html`（StaticFiles 没开 html=True，`/web/battle/` 会 404）。

## 怎么出去
打完调用 `Kiki.finishMatch(result)` 存档并拿下一页（新告白结局 → `ending.html?type=…`，否则回主界面），播完胜负演出、玩家点按钮后跳转。
同时发 `kiki:battle_end` 事件（document 上的 CustomEvent，被 iframe 嵌入时也 postMessage 给父页面）。`?stay=1` 不跳转（调试用）。

## 演出参数（模板 + 参数）
- 力度 `power = sqrt(值 / 480)`，五连再 ×1.25，封顶 1。只调粒子数量、大小、冲击波半径和震屏强度。
- 双方链式弹字同时播：`steps` 逐段跳数，每个「×2」节点放大并配粒子。命中顺序是小的先、大的压轴（传说 > 五连 > 值）。
- `five` → 五连全屏：屏幕变暗 + 速度线 + 招式名砸下 + 震屏，三系共用只换颜色。
- `legend` → 传说演出：上下黑边、旋转光芒、主牌大图翻转飞入、招式名。如果有 `assets/fx/legend_<zhi|ao|sa>.mp4`（图生视频）会自动叠上播放，没有就跳过。
- Kiki 心态 < 30 时心声打字更快并抖动；场边回复带 `expression` 时换表情差分（`Kiki.setPortrait`）。

## 用到的美术（缺图自动回落）
- 主立绘 `assets/kiki_full.png`，表情差分 `assets/kiki/<表情>.webp|png`（同主界面约定）
- 卡图 `assets/cards/<牌id>.webp` 或 `.png`（如 `zhi3.webp`），竖版 2:3；没有时用 Kiki 头像底图 + 系别颜色
- 对手立绘：`opponent.portrait`（如 `assets/opponents/03.webp`），没有时用剪影
- 传说视频（可省）：`assets/fx/legend_<系>.mp4`

## 自测
后端起来后（`cd src && python app.py`）打开 `http://localhost:7860/web/battle/index.html`。已用无头 Chrome 跑过真实后端的整局 3 局（经主界面 → 交接 → 对战 → 回主界面，存档胜场 +1）、离线五连和传说演出，控制台无报错（只有卡图未出的 404）。

## 2026-11-29 改版说明（手游风 + 视频入口）

- 主题在 `web/common/manga.css`（文件名沿用，内容已是手游风：玻璃面板、斜切、渐变高光），字体在 `web/common/font.css`（界面字 KikiUI = 得意黑，拟声字 KikiTitle = 站酷快乐体，都是 OFL，自带文件）。
- 对战页：场边是 ADV 对话框（`#adv`，`adv(who, text, expr)`），手牌是悬浮的全息卡，卡面结构见 `cardHTML()`（画窗、数值宝石、系别、星级、名字、效果文字）。Kiki 的牌用 `assets/cards/*.webp`，对手的牌用 `assets/cards/motif/*.webp`，卡背 `assets/cards/back.webp`。
- 视频都放 `assets/video/`，缺了自动兜底，不用改代码：
  - `skill_{zhiqiu|aojiao|sajiao}_{1..5}.webm`：Kiki 出招短片（16:9，带背景），在招式特写里播，播完落伤害。
  - `arena_intro.webm`：进场短片，VS 之前播，可跳过。
  - `confess_{zhiqiu|aojiao|sajiao}.webm`：告白动态 CG（结局页）。
  - 角色动态片（绿幕 #00FF00，蓝幕版文件名加 `_b`）：`kiki_{idle|attack|hit|win|lose}`（全身，对战）、`kiki_{normal|happy|shy|angry|sad|smug|nervous}`（半身，日常/赛前/结算）、`opp{N}_{idle|hit|win}`、`opp{N}_skill_{zhiqiu|aojiao|sajiao}`。由 `web/common/actor.js` 用 WebGL 实时抠像叠在静态立绘上。
- 演示：`/web/battle/index.html?demo`，控制台 `Mock.force('zhi3','ao2')` 可以指定双方下一回合出的牌。
