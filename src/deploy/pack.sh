#!/usr/bin/env bash
# 把 game/ 整理成一个干净的创空间仓库目录（只含部署需要的文件）。
# 用法：bash src/deploy/pack.sh [输出目录]     在 game/ 目录下运行；默认输出 /tmp/kiki-studio
set -euo pipefail
GAME="$(cd "$(dirname "$0")/../.." && pwd)"
OUT="${1:-/tmp/kiki-studio}"
mkdir -p "$OUT"
# 保留 .git（如果之前 clone 过创空间仓库），其余全部重建
find "$OUT" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
cp "$GAME/Dockerfile" "$OUT/"
cp "$GAME/src/deploy/ms_deploy.json" "$OUT/"
cp "$GAME/src/deploy/studio_README.md" "$OUT/README.md"
cp -r "$GAME/src" "$OUT/src"
cp -r "$GAME/assets" "$OUT/assets"
rm -rf "$OUT/src/web/battle/proto_ref" "$OUT/src/deploy/studio_README.md" "$OUT/src/deploy/dist"
find "$OUT" -name __pycache__ -prune -exec rm -rf {} +
find "$OUT" -name '*.pyc' -delete
find "$OUT/assets" -name '*.md' -delete
# 绿幕原图只是抠图素材，游戏不用
rm -rf "$OUT/assets/kiki_full_green.png" "$OUT/assets/kiki/raw_greenscreen" "$OUT/assets/opponents/raw_greenscreen"
# 魔搭 ms.show 网关对 HEAD 返回 403：前端的 HEAD 探测改成只取 1 字节的 GET（Range）
grep -rlE 'method: *"HEAD"' "$OUT/src/web" 2>/dev/null | xargs -r sed -i.bak -E 's/\{ *method: *"HEAD" *\}/{ headers: { Range: "bytes=0-0" } }/g; s/method: *"HEAD"/method:"GET"/g' || true
find "$OUT/src/web" -name '*.bak' -delete
echo "打包完成：$OUT"
du -sh "$OUT" | cut -f1 | xargs echo "大小："
find "$OUT" -type f -size +5M -exec echo "注意：超过 5MB 的文件 {}" \;
