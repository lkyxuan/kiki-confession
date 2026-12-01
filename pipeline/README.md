# pipeline：素材生成脚本

游戏里的视频、配音、BGM、音效都是用下面这些脚本在本地生成的。放在这里是为了让生成过程可查；它们不进 Docker 镜像，运行游戏也不需要。
脚本里的本机路径已统一改写成 `~/`，直接运行前需要按自己的环境改。

## video_wan22/：动态短片（本地 RTX 5090）

- `gen.py`：通过 ComfyUI API 批量调用 Wan2.2 I2V-A14B（high/low noise 两段 fp8 权重 + lightx2v 4 步 LoRA）。支持首尾帧相同的无缝循环、绿幕/蓝幕抠像、编码成 webm + mp4。
- `jobs/*.json`：实际跑过的 160 条生成任务（每条含首帧图、提示词、尺寸、帧数、种子）。
- `mkjobs*.py`、`mkev.py`：生成任务清单的脚本；`compose.py`：技能片首帧合成。
- 成品在 `assets/video/`（116 段 webm，另有同名 mp4）。

## audio_spark/：配音、BGM、音效（DGX Spark 本地）

- `gen_voice.py`：先用 Qwen3-TTS VoiceDesign 按文字描述设计 Kiki 的原创声线（`PERSONA`，不对应任何真人），再用 Base 模型合成 91 句战斗/聊天语音。
- `gen_story.py`：给全部 258 句剧情台词配音（Kiki + 旁白两种声线），每句录两遍，用 SenseVoiceSmall 识别核对，留念得最准的一遍。
- `regen.py`、`asr.py`：识别核对不过的句子重录。
- `gen_bgm.py`：ACE-Step 1.5 生成 BGM；`gen_sfx.py`：Stable Audio Open 1.0 生成音效候选。
- `process.py`：裁剪、响度归一、做无缝循环、转 mp3。
- `lines.json`、`story_lines.json`：全部台词原文。
- `LICENSES.md`：各模型许可与输出使用说明。
