# 方言 Swadesh 200 词田野采集系统（本地局域网 MVP）

面向方言田野调查的轻量本地全栈 Web 应用：电脑作为本地服务端与存储节点，手机/平板通过局域网访问采集与采访提示端，**无需公网部署**，所有数据与音频均落盘于本地 `data/` 目录。

## 技术栈
- **前端**：Vue 3 + Vue Router + Vite（原生 CSS 设计变量，无重型 UI 库依赖）
- **后端**：Node.js（内置 `node:sqlite`，零原生编译依赖）+ Express + Multer + Archiver（服务端流式 ZIP 打包）
- **离线容错**：IndexedDB 本地暂存 + `client_id` 幂等上传与对账补传

## 目录结构

```text
swadesh-field-collector/
├── package.json
├── vite.config.js
├── server/
│   ├── index.js                 # Express 主服务、可选自签名 HTTPS、局域网 IP 打印、SPA 托管
│   ├── db.js                    # 单文件 SQLite（data/swadesh.db）连接与版本化迁移
│   ├── seed.js                  # 初始化示例批次、发音人、45 词示例词表与 4 组采访话题
│   ├── routes/
│   │   ├── collect.js           # 采集端 API（词表队列、幂等音频上传、跳过记录、对账）
│   │   ├── interview.js         # 提示端 API（只读话题/追问 + 可选纯文字笔记）
│   │   ├── admin.js             # 管理后台 API（口令鉴权、漏词总览、质检软删/恢复、词表/题库）
│   │   └── export.js            # 服务端流式 ZIP 导出（音频目录 + manifest.csv + 可选笔记摘要）
│   └── utils/
│       ├── paths.js             # 本地目录与安全文件名规范化
│       ├── csv.js               # UTF-8 BOM + RFC 4180 CSV 转义
│       └── cert.js              # 自动生成局域网自签名 HTTPS 证书（麦克风权限所需）
├── data/
│   ├── samples/
│   │   ├── swadesh_sample.json  # 示例 Swadesh 词表（45 词，便于触发 30 词里程碑）
│   │   └── interview_topics.json# 示例采访话题配置
│   ├── audio/                   # 音频落盘目录（批次/词目/发音人）
│   ├── certs/                   # 自动生成的本地自签名 HTTPS 证书
│   └── swadesh.db               # 本地单文件数据库
└── src/
    ├── router.js                # 三端路由与设备角色锁定守卫
    ├── lib/                     # api.js / deviceLock.js / offlineQueue.js
    ├── components/              # RoleBadge.vue / MilestoneOverlay.vue / WaveformCanvas.vue
    └── views/                   # RoleSelectView / CollectView / InterviewView / AdminView
```

## 快速启动

```bash
cd swadesh-field-collector
npm install
npm run seed      # 导入示例批次、发音人、Swadesh 词表与采访话题
npm run build     # 构建前端静态资源到 dist/
npm start         # 启动 HTTP 服务（默认端口 3456）
```

如需让**手机/平板通过局域网正常调用麦克风**，推荐直接用 HTTPS 模式启动：

```bash
npm run start:https
```

- 默认端口：`3456`（可用环境变量 `PORT` 覆盖）
- 默认管理口令：`2026`（可在环境变量 `ADMIN_PASSCODE` 或管理后台「导出与设置」中修改）

## 三端访问地址

启动后控制台会自动打印本机局域网 IP，例如：

- **PC 管理后台**：`http://localhost:3456/admin`
- **移动采集端**：`https://<电脑局域网IP>:3456/collect`
- **采访提示端**：`http://<电脑局域网IP>:3456/interview`（不涉及麦克风，HTTP/HTTPS 均可）

> **首次访问提示**：每个设备首次打开 `/` 时必须绑定角色并持久锁定。如需切换角色，点击右上角 `DEV-XXXXX 🔒` 图标并输入管理口令解锁。

## 麦克风权限与局域网 HTTPS 注意事项

现代浏览器（Chrome、Edge、Safari 等）仅在**安全上下文**中允许调用 `navigator.mediaDevices.getUserMedia`：
1. **本机测试**：`http://localhost:3456` 或 `http://127.0.0.1:3456` 属于安全上下文，可直接录音。
2. **手机/平板局域网访问（推荐）**：运行 `npm run start:https`，服务端会自动在 `data/certs/` 下生成包含当前局域网 IP 的自签名证书。手机首次打开时浏览器会提示证书不受信任，点击「高级 → 继续前往」即可正常授予麦克风权限。
3. **备用方案**：仅限调试，可在桌面/安卓 Chrome 地址栏访问 `chrome://flags/#unsafely-treat-insecure-origin-as-secure` 添加 `http://<电脑IP>:3456` 并重启浏览器。
4. **iOS Safari**：必须使用 HTTPS 才能启用麦克风，且录音格式会自动回退为 `audio/mp4`。

## 导出的压缩包结构

后台点击「一键导出 ZIP 资料包」后，服务端流式打包：

```text
swadesh_export_<batch>_<timestamp>.zip
├── manifest.csv                 # UTF-8 BOM（Excel 可直接打开，含发音人、词目、状态、份次、类型、跳过原因、相对路径等）
├── interview_notes.md           # 可选：勾选后包含采访笔记摘要
└── audio/
    └── <batchCode>/
        └── <wordCode>_<word>/
            └── <speakerCode>/
                └── <wordCode>_<word>__<speakerCode>__v01_primary.webm
```

已移入回收站（`soft_deleted = 1`）的坏录音会自动从导出包中排除。
