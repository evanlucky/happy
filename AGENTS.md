# Agent Workflow

本文件是仓库根级别的 agent 指南：Codex 读 `AGENTS.md`，Claude Code 读 `CLAUDE.md`（软链接到本文件）。

## Sync To Main

当用户说 `sync to main` 或 `synt to main`（拼写错误也算），按以下流程：

1. Fetch `origin/main`。
2. Rebase 当前分支到 `origin/main`。
3. 用普通 push 把当前 HEAD 推到 `main`，例如：
   `git push origin HEAD:main`

不要 force push。

## 仓库结构

这是一个 pnpm monorepo，根目录的 `package.json` 是 `monorepo`，`pnpm-workspace.yaml` 列出 7 个子包：

| 包 | 路径 | 用途 |
|---|---|---|
| `happy-app` | `packages/happy-app` | React Native + Expo 移动/Web 客户端，含自身的 `CLAUDE.md`（必读） |
| `happy-cli` | `packages/happy-cli` | Node.js CLI，`happy` 命令 |
| `happy-agent` | `packages/happy-agent` | 远程 agent 控制 |
| `happy-server` | `packages/happy-server` | 后端（encrypted sync） |
| `@slopus/happy-wire` | `packages/happy-wire` | 共享 wire schemas/types 包（publishable） |
| `happy-app-logs` | `packages/happy-app-logs` | 应用日志工具 |
| `codium` | `packages/codium` | 内部 codium 子项目 |

子包之间通过 pnpm workspace 符号链接互通。修改任意子包后，依赖它的包通过符号链接直接生效，不需要重新安装。

## 关键命令

### 安装与基础

```bash
pnpm install                   # 必须在仓库根目录
pnpm typecheck                 # 仓库级 typecheck（按子包串行跑）
pnpm --filter <pkg> typecheck  # 单包 typecheck
```

### happy-app（移动端）

```bash
pnpm --filter happy-app start           # Expo dev server
pnpm --filter happy-app ios:dev         # iOS 模拟器
pnpm --filter happy-app android:dev     # Android 模拟器
pnpm web                                # 浏览器（web shortcut）
```

打 APK 实战步骤见 [`docs/building-apk.md`](docs/building-apk.md)，含 debug/release 区别、happy-wire 必须先 build、sandbox 锁文件、Expo OTA 覆盖本地 JS 等踩坑。

### happy-cli

```bash
pnpm --filter happy build
pnpm --filter happy cli:install         # build + link 到全局 `happy` + 重启 daemon
```

CLI 新版本在本机打包并确认正常后，默认继续部署到 `ssh mbp2013`，让远端 `happy` / `happycodex` 也使用同一份当前仓库构建。部署步骤和验证清单见 [`docs/cli-deployment.md`](docs/cli-deployment.md)。不要在 CLI 构建、typecheck 或基础验证失败时部署远端。

### happy-server

```bash
pnpm --filter happy-server standalone:dev   # 本地服务器（无 Docker），端口 3005
pnpm --filter happy-server build:standalone # 独立可执行
```

### 隔离开发环境（env:*）

仓库根目录提供完整的隔离 dev environment 系统，由 `environments/environments.ts` 驱动：

```bash
pnpm env:new <name>    # 创建新 env（自动注入 HAPPY_HOME_DIR / HAPPY_SERVER_URL 等）
pnpm env:use <name>    # 切换当前 env
pnpm env:list          # 列出所有 env
pnpm env:current       # 当前激活的 env
pnpm env:server        # 在当前 env 跑 server
pnpm env:web           # 跑 web app
pnpm env:cli           # 跑 cli
pnpm env:up            # 启动 env（基于模板，默认 minimal）
pnpm env:down          # 关停 env
pnpm env:tailscale     # 通过 tailscale 暴露
```

详细见 [`docs/dev-environments.md`](docs/dev-environments.md)。

## 包级 CLAUDE.md 优先级

仓库里有多个层级的 agent 指南，**作用范围从窄到宽**：

1. `packages/happy-app/CLAUDE.md`（最大、最详细，约 16 KB）—— happy-app 内的 i18n、unistyles、状态管理、样式等约定，**所有改动 happy-app 的任务都必须先读完这个**
2. 本文件（`AGENTS.md`，根级）—— 仓库布局、命令、跨包约定
3. `~/.claude/CLAUDE.md`（用户全局）—— 跨项目的语言偏好、工作风格

三层冲突时：**窄的覆盖宽的**。例如 happy-app 要求"不要用 React Native 的 Alert，改用 `@/modal`"，这条覆盖根级和全局的通用 React Native 写法。

## 通用约定

- 使用 `pnpm`，不要 `npm` / `yarn`
- 4 空格缩进
- TypeScript strict 模式
- 修改任何包后跑一次 `pnpm --filter <pkg> typecheck`
- 修改 happy-app 后还要走 `docs/building-apk.md` 里的构建验证流程（如果涉及 native 层）
- 仓库有 `.claude/settings.json` 允许列表：`pnpm typecheck`、`yarn typecheck`、`pnpm lint`、`git fetch*`、`npm view *`
- 仓库有 `.claude/settings.local.json` 允许 `cat .npmrc`、`pnpm config *`

## 关键文档索引

`docs/` 下覆盖协议、架构、部署、CLI、加密、语音、SDK 协议等。入口见 [`docs/README.md`](docs/README.md)。

特别推荐首次进入仓库时读：

- [`docs/CONTRIBUTING.md`](docs/CONTRIBUTING.md) —— 贡献优先级、PR 规则、开发环境
- [`docs/protocol.md`](docs/protocol.md) —— WebSocket 协议基础
- [`docs/encryption.md`](docs/encryption.md) —— 端到端加密边界
- [`docs/building-apk.md`](docs/building-apk.md) —— Android APK 打包实战
- [`docs/cli-deployment.md`](docs/cli-deployment.md) —— Happy CLI 本机验证后部署到 `mbp2013` 的流程

## 已知常见坑

修改 happy-app 时最容易踩的坑（完整列表见 `docs/building-apk.md`）：

1. **happy-wire 没 build**——首次打 release APK 必失败，Metro 找不到 `@slopus/happy-wire`。先 `cd packages/happy-wire && pnpm build`。
2. **Gradle wrapper `.lck` 锁**——用 Claude Code 时若触发 gradle，需要 `dangerouslyDisableSandbox: true` 或手动清理锁标记让 wrapper 重新解压。
3. **Release 必须轮询等待 `sync.refreshMachines()`**——扫码成功后只调 `authApprove` 不刷 store，终端 tab 和新建会话页都看不到电脑。完整修复在 `useConnectTerminal.ts` 的 `waitForOnlineMachine()`（最多 15 秒轮询），详见 [`docs/building-apk.md`](docs/building-apk.md) 坑 3。
4. **本地 APK 不要被 Expo OTA 覆盖**——development 真机验证包必须禁用 `expo-updates`；如果用户看到"有更新"并点击，app 可能从 Expo production channel 拉线上 JS，导致刚安装的本地改动消失。打包后检查 merged manifest 里 `expo.modules.updates.ENABLED=false`，详见 [`docs/building-apk.md`](docs/building-apk.md) 坑 4。

## monorepo 后置脚本

`pnpm install` 会自动跑 `node ./scripts/postinstall.cjs`。如果看到奇怪的依赖问题，先看这个脚本做了什么。

## 不要做的事

- 不要在 happy-app 用 React Native `Alert`，统一用 `@/modal` 的 `Modal.alert`
- 不要 force push（除非用户明确说）
- 不要做向后兼容改动，除非用户明确要求（happy-app 团队明确说"No backward compatibility ever"）
- 不要改 `packages/happy-app/CLAUDE.md` 里的规则，除非知道自己在改包级约定
