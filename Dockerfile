# 「陪 Kiki 打到告白那天」魔搭创空间 Docker 镜像
# 构建上下文 = game/ 目录（创空间仓库根目录结构相同：Dockerfile、ms_deploy.json、src/、assets/）
FROM python:3.11-slim

ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 PORT=7860 \
    LLM_MODEL=Qwen/Qwen3.5-122B-A10B \
    LLM_MODEL_FAST=Qwen/Qwen3.5-35B-A3B \
    PLAY_TIMEOUT=4
# 令牌不写进镜像：在创空间「设置 → 环境变量/密钥」里加 MODELSCOPE_API_KEY
# 不要在这里设 LLM_BASE_URL：ai/llm.py 看到它会认为已配置模型，没令牌时也去调接口

WORKDIR /home/user/app
COPY src/requirements.txt src/requirements.txt
ARG PIP_INDEX=https://mirrors.aliyun.com/pypi/simple/
RUN pip install --no-cache-dir -i $PIP_INDEX -r src/requirements.txt
COPY src/ src/
COPY assets/ assets/

WORKDIR /home/user/app/src
EXPOSE 7860
CMD ["python", "-m", "deploy.serve"]
