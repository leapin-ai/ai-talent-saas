FROM node:24

ENV NODE_OPTIONS="--max-old-space-size=4096"

# ── 缩略图运行时依赖（文件系统缩略图：图片 / PDF / 视频）─────────────────────
# sharp 与 @napi-rs/canvas 都是预编译原生模块，运行期依赖 glibc + libstdc++；
# 缺库时插件只会静默降级，不报错，所以基础库显式装。
#
# 视频不要用 ffmpeg-static 自带的静态二进制：johnvansickle 的 -static 构建在容器里
# 无法完成 DNS 解析（静态 glibc 不能 dlopen libnss_dns），读 OSS 签名 URL 会直接报
# "Failed to resolve hostname: System error"，表现为「视频缩略图永远不生成，图片/PDF 正常」。
# 改用发行版 ffmpeg（动态链接），并用 FFMPEG_BIN 让 ffmpeg-static 直接导出该路径、
# 跳过 48MB 下载（install.js 见该路径已存在会 exit 0）。
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates libstdc++6 ffmpeg \
    && rm -rf /var/lib/apt/lists/*

ENV FFMPEG_BIN=/usr/bin/ffmpeg

COPY ./package.json /app_build/

COPY ./server/package.json /node-app/

# node:20 自带的 npm 10.8.2 解析 @testing-library/jest-dom@7 的可选 peer（vitest → jsdom → canvas）时会崩溃（edgesOut）
RUN npm install -g npm@11

RUN cd /app_build && npm install

# 生产依赖常规安装（optional peer 如 sharp 等不会自动落下）
RUN cd /node-app && npm install --omit=dev

# @kne/fastify-file-manager 的缩略图 optional peer：单独装到当前 linux 平台。
# FFMPEG_BIN 已指向 apt 的 ffmpeg，ffmpeg-static 的 install.js 检查到文件存在会直接 exit 0。
RUN cd /node-app && npm install --no-save --no-audit --no-fund \
    sharp @napi-rs/canvas ffmpeg-static

WORKDIR /app_build

COPY . .

RUN npm run build

WORKDIR /node-app

COPY ./server/libs ./libs
COPY ./server/sql ./sql
COPY ./server/messageTemplate ./messageTemplate

COPY ./server/* ./

RUN cp -r /app_build/build ./build

EXPOSE 8040

# 启动应用
CMD ["npm", "run", "start"]
