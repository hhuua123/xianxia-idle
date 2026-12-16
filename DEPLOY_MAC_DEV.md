# 开发内测：单机部署与 Mac 打包

本 Ticket 仅覆盖单机 Docker Compose 与 Mac Tauri v2。保留原有 Phase 4 清单：双机异地备份、正式 HTTPS、签名公证与移动端验收不在此次范围内。游戏逻辑和既有 `docs/` 不变。

## 1. 本地联调

需要 Node.js 22+、pnpm 10.11、Docker Engine/Desktop 与 Compose v2+。以下命令均在仓库根目录运行。

```sh
corepack enable
pnpm install --frozen-lockfile
# 仅供本地开发，数据库和 Redis 只绑定 127.0.0.1。
docker compose -f apps/server/compose.yml up -d --wait
cp apps/server/.env.example apps/server/.env
# 将输出填到 apps/server/.env 的 JWT_SECRET，不要提交 .env。
openssl rand -hex 32
# 将上面的 JWT_SECRET 填好后，迁移本地库：
DATABASE_URL=postgresql://xianxia:local_password@127.0.0.1:5432/xianxia pnpm --filter server db:migrate
pnpm dev:server
# 另开终端
pnpm dev:web
curl --fail http://127.0.0.1:3000/health
```

浏览器访问 `http://localhost:5190`，默认由 Vite 代理 `/api` 到本地 3000。已有 `.env` 时请保留自己的配置。`VITE_API_BASE_URL` 可写入 `apps/web/.env.local`；留空表示同源 API。HTTPS 页面连接 HTTP 远端会受到浏览器混合内容限制，应使用 HTTPS 后端或同源代理。

## 2. 单台 4 核 4G 服务器

在已安装 Docker Engine 和 Compose 插件的服务器上检出仓库，然后：

```sh
cp .env.example .env
# 分别生成数据库密码和 JWT 密钥，填到 .env 对应项（不要复用）。
openssl rand -hex 32
openssl rand -hex 32
# 编辑 .env 后：
docker compose --env-file .env -f docker/docker-compose.yml config --quiet
docker compose --env-file .env -f docker/docker-compose.yml up -d --build --wait
curl --fail http://127.0.0.1/health
docker compose --env-file .env -f docker/docker-compose.yml ps
```

`.env` 中 `DATABASE_URL` 使用 `postgres` 主机，`REDIS_URL` 使用 `redis` 主机。示例的 `${POSTGRES_PASSWORD}` 由 Compose 展开；数据库池限制 10 条连接。`JWT_SECRET` 至少 32 字符。浏览器构建的 `VITE_API_BASE_URL` 留空即可，不应填写 Docker 内部主机名。API 内部端口固定 3000，对外使用 `WEB_PORT`（默认 80）。修改 `VITE_API_BASE_URL` 后需重建 Web 镜像，其他运行期变量需重建容器。

运行态内存上限：API 1G（Node 堆 640M）、PG 1.5G、Redis 512M（键空间 256M）、Nginx 128M，共约 3.125G，为 OS 预留余量。CPU 配额合计 3.75 核；构建期间不受运行态内存限制，4G 机器第一次编译建议关闭其他重任务，必要时配置临时 swap。所有容器日志轮转为 3×10MB。PG/Redis 使用具名卷，均不开放宿主机端口。

API 镜像多阶段构建，shared 引擎打入 server 产物，运行镜像基于 `node:22-alpine`，非 root 执行。入口先 `prisma migrate deploy`，失败则不启动 API；需要独立管理迁移时可覆盖 `RUN_MIGRATIONS=false`。健康检查通过后 Nginx 才启动；`/health` 代理 API 健康端点。前端 SPA 回退到 index.html，`/assets/` 缓存 30 天，缺失资源返回 404。

当前是 HTTP 内测入口。公网使用账号密码前，应在 `docker/nginx.conf` 启用预留的 HTTPS 配置、只读挂载自己的证书，并在 Compose 发布 443；本 Ticket 不自动申请证书或执行生产部署。API 仅信任内网 Nginx 的一跳代理地址；Nginx 会覆盖外来转发头，避免所有玩家共用同一限流 IP。

### 国内服务器与共存部署

- 国内服务器常连不上 Docker Hub。可先从 AWS 公共镜像拉取同名官方镜像并打本地标签，再构建：

```sh
for img in node:22-alpine nginx:stable-alpine postgres:16-alpine redis:7-alpine; do
  docker pull public.ecr.aws/docker/library/$img && docker tag public.ecr.aws/docker/library/$img $img
done
```

- 同机已有其他服务占用 80/443 时，把 `.env` 的 `WEB_PORT` 改为空闲端口（如 8080），并在云厂商防火墙放行该端口。
- 4G 无 swap 的机器首次构建前可临时加 2G swap（`fallocate` + `swapon`），构建完成后 `swapoff` 并删除，避免构建抢内存影响同机其他服务。

### 本机备份与恢复

```sh
./scripts/backup-local-db.sh
# 自定义目录（默认仓库 backups/，已忽略）：
BACKUP_DIR=/srv/xianxia-backups ./scripts/backup-local-db.sh
# 每天 03:20 执行，替换成实际绝对路径：
# 20 3 * * * cd /srv/xianxia-idle && ./scripts/backup-local-db.sh >> /srv/xianxia-backup.log 2>&1
```

脚本 `pg_dump | gzip`，成功后原子改名、保留最近 7 份；失败不清理旧备份，互斥目录避免 cron 重叠。密码不出现在命令参数。`ENV_FILE` 可指定其他 Compose 环境文件；备份仅在本机，不能替代异地备份。进程被强杀可能残留 `.backup.lock`，确认没有备份进程后才可删除。

恢复演练使用新建的空测试库，不覆盖运行中的源库：

```sh
# 若该名字已经存在，createdb 会失败；此时请换一个新的测试库名。
docker compose --env-file .env -f docker/docker-compose.yml exec -T postgres \
  createdb -U xianxia xianxia_restore_test
# 用实际备份文件替换路径。确认上一条创建成功再执行。
gunzip -c backups/xianxia-YYYYMMDDTHHMMSSZ-PID.sql.gz | \
  docker compose --env-file .env -f docker/docker-compose.yml exec -T postgres \
  psql -v ON_ERROR_STOP=1 -U xianxia -d xianxia_restore_test
# 比较恢复后的用户数量，继续检查存档、版本及审计数据。
docker compose --env-file .env -f docker/docker-compose.yml exec -T postgres \
  psql -U xianxia -d xianxia_restore_test -c 'SELECT count(*) FROM users;'
```

常用排错：`docker compose --env-file .env -f docker/docker-compose.yml logs --tail=100 server nginx`。`down` 保留数据卷；`down -v` 删除数据库和 Redis 数据，不用于普通更新。

## 3. Mac 本地 .app / .dmg

```sh
# 首次安装：Command Line Tools、Rust（使用官方 rustup）
xcode-select --install
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
. "$HOME/.cargo/env"
rustup update stable
pnpm install --frozen-lockfile
# 开发：自动启动 Vite，并打开 1280×800 桌面窗口
pnpm dev:mac
# 构建：自动构建 Web，然后编译 Rust 和打包
pnpm build:mac
# 或给包设置远端默认地址（运行时仍可切换）：
VITE_API_BASE_URL=https://game.example.com pnpm build:mac
open apps/desktop/src-tauri/target/release/bundle
```

产物：`apps/desktop/src-tauri/target/release/bundle/macos/凡人修行路.app` 和 `bundle/dmg/*.dmg`。默认构建当前 Mac 架构（Apple Silicon 为 arm64，Intel 为 x86_64）；本 Ticket 不生成通用二进制。窗口最小 960×640。应用图标由既有本命法宝图标生成。

Mac 默认连接 `http://127.0.0.1:3000`（本地后端需按第 1 节另行启动）；打包不内嵌数据库或 API。登录弹窗的“后端服务器地址”可随时填写 `http(s)://主机[:端口]`，点击“保存服务器地址”或直接登录生效，重启后保留。留空在 Web 中使用同源 API，Mac 内请填写完整地址。切换会退出旧会话，待同步队列未保存则拒绝切换；Token、缓存存档绑定原服务器，禁止跨服续传。切换本地/远端后需重新登录该服务器上的账号。

后端 `CORS_ORIGINS` 默认精确允许 `tauri://localhost` 和本地 Vite 5190 两个来源；额外浏览器前端必须自行加入完整来源，不使用 `*`。应用 CSP 仅为用户选择的后端放行 HTTP(S) 连接，不给远程页面文件系统或 shell 权限。内测包允许 HTTP WebView 连接，正式分发应使用 HTTPS。未配置 Apple Developer 签名/公证；这是本机开发产物，不声明已具备正式商店或外部分发资格。

### 提交前检查

```sh
pnpm typecheck
pnpm test
pnpm --filter web build
pnpm --filter server build
docker compose --env-file .env -f docker/docker-compose.yml config --quiet
pnpm build:mac
```

## 4. 支持热更新的桌面底包

开发底包从 0.2.0 起。分发用的底包按 [桌面热更新 V1](docs/hot-update/README.md) 固定更新源、公钥与通道后使用 `pnpm build:mac:updatable`。仅运行未配置公钥的普通 `pnpm build:mac` 不会启用热更新。

### 开发 Mac 与后端配套发布

后端更新后需要本机可检查更新时，在已授权发布且后端备份、候选测试和存档预检通过后，于仓库根目录执行 `pnpm release:server-mac <发布目录>`，由这条命令负责切换后端。发布目录包含同一候选源码 `release/`、该候选的 `index.cjs` 和后端部署脚本 `server.sh`。脚本的 `switch` 负责带回滚的切换，`verify` 负责核对公网健康并输出线上文件 SHA-256 和规则版本，失败必须返回非零退出码。

命令从本机已签名清单递增游戏补丁版本，预先构建并验证所有文件，匹配线上后端后才原子替换本机清单。若已切换但最终核验失败，先核实线上实际版本，勿重复切换。用同一候选目录补发缺少的签名包。只更新本机热更新目录，保留玩家手动重载。验收时分别检查清单版本、缓存 staged 和 current。
