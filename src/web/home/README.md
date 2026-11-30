# web/home：主界面、段位、结局、存档

负责线程：「做主界面、段位、结局和存档」。

| 文件 | 内容 |
|---|---|
| `index.html` | 主界面：Kiki 立绘和气泡、和 Kiki 聊天（调 `/api/chat`）、开一局、好感/信任/心态/三系熟练度、关系阶段、段位进度、胜负记录、结局图鉴、存档码导出导入、改称呼、重新开始 |
| `ending.html?type=zhi\|ao\|sa` | 三种告白剧情（点击推进）+ 结局 CG + 「继续一起打下去」。`&replay=1` 为回看 |
| `kiki.js` | 公共模块 `window.Kiki`：存档、接口、段位、阶段、页面跳转。其他页面也请引入它 |

## 给其他页面的约定

引入：`<script src="/web/home/kiki.js"></script>`

**存档**（localStorage `kiki_save`，结构见 API.md §2）
- `Kiki.load()` 读存档（自动补默认值，段位只升不降）
- `Kiki.store(save)` 存档（服务端返回的 save 直接传进来）
- `Kiki.apiWithSave(path, extra)` 自动带上 save 发请求，响应里有 `save` 或 `result.save` 会自动存下

**页面跳转**
- 主界面「开一局」→ `/web/prematch/index.html`（赛前页用 `Kiki.load()` 拿存档）
- 赛前页开局后：`Kiki.toBattle(startResp, opponent)` → 跳 `/web/battle/index.html?match=<id>`，对战页用 `Kiki.matchHandoff()` 取 `{start, opponent}`
- 对战页拿到 `result` 后：`const next = Kiki.finishMatch(res.result);` 播完胜负演出再 `location.href = next`
  - 有新告白结局 → `ending.html?type=...`；否则 → 主界面（会自动弹升段、关系变化提示和 Kiki 的赛后台词）
  - 就算对战页直接回了主界面，主界面也会发现没播过的结局并跳过去
- 回主界面：`Kiki.go("home")`

**其他小工具**：`Kiki.rankName(r)`、`Kiki.stage(save)`（搭档/暧昧/心照不宣/恋人）、`Kiki.moodLabel(m)`、`Kiki.SERIES`（名字和颜色）、`Kiki.setPortrait(img, expression)`

## 美术文件名（有就用，没有就退回主立绘/星空背景）
- 表情差分：`assets/kiki/<normal|happy|shy|angry|sad|proud|nervous>.webp`（或 .png）
- 结局 CG：`assets/ending/<zhi|ao|sa>.webp`，三种共用一张就放 `assets/ending_cg.webp`（或 .png/.jpg）

## 规则对应
- 段位：累计胜场 0–2/3–5/6–9/10+ → 新人/新星/王牌/传奇，只升不降（后端 `app.py` 结算，前端再兜一次）
- 告白：好感 100 且段位 4 时赢一局触发；类型按三系熟练度最高，并列算直球（后端 `engine.confession_type`）
- 制作者后门「我是 Miracle」：好感、信任拉满，段位到传奇；主界面弹提示，再赢一局才告白
- 根路径 `/` 需要跳到 `/web/home/index.html`（`web/index.html` 不在本目录，已请地基线程处理）
