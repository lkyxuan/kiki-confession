# 音频授权说明

全部音频都是在用户自己的 DGX Spark 上用开源模型生成的，没有用任何第三方录音素材，也没有克隆任何真人的声音。

| 内容 | 生成模型 | 模型来源 | 模型许可 | 输出使用 |
|---|---|---|---|---|
| Kiki 语音 `assets/audio/voice/` | Qwen3-TTS-12Hz-1.7B-VoiceDesign（文字设计声线）+ Qwen3-TTS-12Hz-1.7B-Base（用设计出的参考音合成全部台词） | 魔搭 Qwen/Qwen3-TTS-* | Apache-2.0 | 可商用。声线由文字描述设计，见 `tools/gen_voice.py` 里的 PERSONA |
| BGM `assets/audio/bgm/` | ACE-Step 1.5（acestep-v15-turbo + 5Hz LM 1.7B） | 魔搭 ACE-Step/Ace-Step1.5 | Apache-2.0 | 可商用 |
| 音效 `assets/audio/sfx/` | Stable Audio Open 1.0 | 魔搭 AI-ModelScope/stable-audio-open-1.0 | Stability AI Community License | 年收入低于 100 万美元的个人和组织可免费商用，输出归使用者。本项目是比赛作品，符合条件 |

Stable Audio Open 用的是确定性的 EDM DPM-Solver 采样器（时间步按模型的余弦定义换算），因为 diffusers 自带的随机采样器在 Spark 上会出 NaN。

质检：每句语音都用 SenseVoiceSmall（魔搭 iic/SenseVoiceSmall）做了语音识别核对，剩下的差异都是同音字识别误差（如「抱抱」被识别成「宝宝」）。

生成脚本放在 `tools/`，都可以在 Spark 的 `~/tts/` 下重跑：

- `gen_voice.py`：设计声线、生成语音
- `regen.py`：核对不过的句子重录
- `gen_sfx.py`：生成音效
- `gen_bgm.py`：生成 BGM
- `process.py`：裁剪、响度归一、做无缝循环、转 mp3
