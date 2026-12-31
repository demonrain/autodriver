# 磁力元数据查询平台

轻量单体应用：Hono 提供 API 与静态文件托管，React/Vite 提供前端页面，SQLite 保存用户、会话、查询缓存、历史、收藏和后台配置。

## 本地开发

```bash
npm install
npm run dev
```

另开终端启动前端开发服务器：

```bash
npm run dev:web
```

API 默认运行在 `http://localhost:3000`，Vite 默认运行在 `http://localhost:5173` 并代理 `/api`。

## 生产构建

```bash
npm run build
npm start
```

## Docker 部署

```bash
docker compose up --build
```

首次启动时如设置了 `ADMIN_EMAIL` 和 `ADMIN_PASSWORD`，系统会自动创建管理员账号。默认数据卷为 `/data/app.db`。

## 关键环境变量

- `DATABASE_URL`：SQLite 路径，例如 `file:/data/app.db`
- `SESSION_SECRET`：会话 token HMAC 密钥
- `ADMIN_EMAIL` / `ADMIN_PASSWORD`：首个管理员账号
- `WHATSLINK_BASE_URL`：默认 `https://whatslink.info`
- `APP_ORIGIN`：允许的前端访问源，多个域名以逗号分隔，例如 `https://magnet.demonrain.top,https://woyaoyanpai.demonrain.top`
- `PORT`：后端端口，默认 `3000`

## 验证

```bash
npm test
npm run typecheck
npm run build
```

## 验牌与后台操作

- 验牌使用同一个输入框，自动识别单条和批量，支持完整磁力链接、40 位十六进制 Hash 和 32 位 Base32 Hash。单条查询直接展示完整结果。
- 批量验牌每行一条，每批最多 20 条。输入按 Hash 去重后逐条查询，沿用原有查询额度；可停止队列、继续未完成项或重试失败项，已成功的项目不会重复查询。
- 排行榜在游客状态下也显示“复制链接”按钮，点击后打开登录 / 注册弹窗；登录后才从接口获取并复制完整链接。
- 网站提供 SVG / ICO favicon、Apple 触屏图标、192 / 512 像素应用图标和 Web App Manifest。
- 管理后台的最近查询使用服务端分页，可选择每页 10、20、50 条，显示查询账号和包含秒的完整查询时间。当前账号使用邮箱作为用户名，未登录查询显示“游客”。
- 查询历史和后台最近查询按“查询主体 + Hash”去重：登录用户按账号，游客按访客标识区分；重复查询原子累加 `query_count`，更新时间、来源和结果。启动时自动在事务中合并旧记录，保留累计次数；分页按去重后的记录计算，后台总查询量按累计次数统计。两个列表均展示查询次数和最近查询时间。
- 最近查询中的“一键验牌”打开独立弹窗，调用需要管理员权限的 `POST /api/admin/magnets/resolve`；无论缓存、上游成功还是失败，均不写入 `query_events`，也不出现在个人查询历史中。
- 用户建议显示提交者账号；历史游客建议无法追溯到未登录的用户名，显示“游客”。
- 预览展示上游返回的全部图片，支持帧数、时间点、大图及左右切换。

### WhatsLink 预览数量

2026-12-29 核查 WhatsLink 公开网页及其前端 API 参数说明：`GET /api/v1/link` 只公布 `url` 参数，未公布指定截图数量、截图时间点或分页获取更多截图的参数。因此本项目不拼接未经支持的截图数量参数，也不重复已有图片充数；实际帧数取决于该资源的上游返回内容。公开说明中的 `time` 为截图在内容中的位置，部分图片可能返回 0。

### 部署

本次部署的源仓库位于跳板机 `/home/docker/autodriver`，目标机 `138.2.8.61` 的源码副本位于 `/home/docker/demonrain-ccwu/autodriver/autodriver-source`。只更新本服务时，在目标机部署目录 `/home/docker/demonrain-ccwu/autodriver` 执行：

```bash
sudo docker compose build autodriver
sudo docker compose up -d --no-deps autodriver
```

上线前保存当前镜像标签和源码备份，保留外层 `.env`、`data/`、`Dockerfile` 与 `docker-compose.yml`。

### 访问域名

`magnet.demonrain.top` 与 `woyaoyanpai.demonrain.top` 同时提供服务，由现有 `*.demonrain.top` 泛解析指向跳板机 `45.205.27.168`，复用通配符 HTTPS 证书。跳板机 Traefik 路由配置见 `deploy/traefik/magnet-proxy.yml`，部署到 `/home/docker/traefik/config/dynamic/magnet-proxy.yml` 后自动加载。两个域名共享应用数据，登录会话随各自域名保存。

目标机 `.env` 的 `APP_ORIGIN` 同时包含海外直连域名和上述两个域名，以逗号分隔。
