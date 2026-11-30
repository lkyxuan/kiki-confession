# 和 Kiki 聊天（ai/chat/ + web/chat/）

入口：`ai/chat/__init__.py` 的 `async chat(save, text, context)`，app.py 的 `do_chat` 自动调用，接口见 API.md §4。

## 一次调用做完的事
1. 拼提示词：人设 → 当前关系阶段（想听/讨厌）→ 她记得的事（memories）→ 未兑现承诺 → 她透露过的细节 → 打分标准 → 12 条分阶段例子 → 最近 6 轮对话。全部在 `persona.py`，改人设/例子只改这个文件。
2. 大模型只回 JSON：reply / expression / grades(-2..+2) / reason / detail_hit / promise_kept / new_promise / memory / hinted / comfort。
3. 程序校验并记账（直接写 save["kiki"]）：
   - **细节彩蛋**：约 35% 的日常聊天会让 Kiki 不经意提一件小事（按关系阶段解锁，记入 details_hinted）。玩家之后提起/做到 → details_known，egg=`detail:N`，好感等级抬到 +2、信任至少 +1。只认她提过的，以及「关于你」的 20、23。
   - **输后先安慰**：输球后的第一句日常聊天如果是先安慰 → egg=`detail:22`，好感、心态 +2。
   - **承诺账本**：玩家许下具体承诺 → promises 新增；兑现 → kept=true，egg=`promise_kept`，信任 +2；20 句后还没兑现 → Kiki 翻旧账，kept=false，信任至少 -1。
   - **场边**：只动心态和信任（好感、熟练度清零，除非命中彩蛋），回复 20 字内，6 秒超时，用快模型。
4. 换算（+2→+5 等）、与最近 5 句相似度 >75% 记 0、场边心态 ±10、制作者后门：都在 app.py。后门用过之后再说「我是 Miracle」，这里回一句吐槽、不加分。
5. 大模型没配置/超时/格式错 → 关键词兜底（`fallback`），照样能打分、记承诺、识别细节，游戏不会卡。

## 存档里新增的字段（都在 kiki 下，前端原样存回即可）
- `chat_log`: 最近 6 轮 [玩家, Kiki]，给大模型当上下文。
- `_seen_losses`: 已经“看过”的败场数，用来判断「输后第一句」。

## 前端
- `web/chat/notebook.js`：Kiki 的小本本（承诺、她记得的你、29 条小事收集进度）。`KikiNotebook.button(el)` 放按钮，`KikiNotebook.open()` 弹出，`KikiNotebook.eggText(egg)` 给彩蛋 toast 文案。
- `web/chat/index.html`：调试台，显示每句的打分和理由，可以模拟输球、加好感。地址 `/web/chat/index.html`。

## 自测
`LLM_OFF=1` 下全部走兜底；有魔搭令牌时设 `LLM_API_KEY` 即走大模型。
