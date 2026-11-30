"""对手与赛前（API.md 第 4 节）。实现都在 core.py，这里只导出给 app.py 用的名字。

new_opponent(rank, seed)                 程序随机数值 + 习惯，AI 写名字/人设/说话风格/习惯说法，规则层校验
replay(opponent)                         对手按习惯和陪练真打几局，生成回放；Kiki 有时自己发现一条习惯
prematch_talk(save, opponent, text)      赛前和对手聊一次：对手心态 ±20 以内，可能说漏风格或一条习惯
guess_habit(save, opponent, text)        看录像时玩家说中某条习惯 → 解锁（关键词 + AI 判断）
decide_style(save, opponent, suggest)    赛前 Kiki 定风格：信任 ≥ 60 一定采纳，否则她自己判断
habit_play(match, who, opponent)         对局里对手的规则兜底出牌（按习惯打）
"""
from .core import new_opponent, replay, prematch_talk, guess_habit, decide_style, habit_play, intel_list  # noqa: F401
