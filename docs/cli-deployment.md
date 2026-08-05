# 部署 Happy CLI 到 mbp2013

本文记录当前仓库 Happy CLI 在本机打包并确认正常后，部署到 `ssh mbp2013` 的固定流程。

## 触发规则

当完成 CLI 新版本构建、打包或本机安装，并且已经确认基础验证正常后，默认继续把当前仓库版本部署到 `mbp2013`。

不要在以下情况自动部署远端：

- `pnpm --filter happy typecheck` 失败
- `pnpm --filter happy build` 失败
- 本机 `happy --version` 或 daemon 基础验证失败
- 用户明确要求只本机验证，不部署远端

## 本机验证

在仓库根目录执行：

```bash
pnpm --filter happy typecheck
pnpm --filter happy build
```

如果本机也要切到当前工作区版本：

```bash
pnpm --filter happy cli:install
happy daemon status
```

## 远端部署

远端固定部署目录：

```text
/home/hong/dev/happy-current-deploy
```

先确认远端 pnpm 使用仓库声明版本，避免 Node 20 上误拉 pnpm 11 导致 `node:sqlite` 报错：

```bash
ssh mbp2013 'corepack prepare pnpm@10.11.0 --activate && pnpm -v'
```

同步当前仓库到远端部署目录：

```bash
ssh mbp2013 'mkdir -p ~/dev/happy-current-deploy'
rsync -az --delete \
  --exclude '.git/' \
  --exclude 'node_modules/' \
  --exclude 'packages/*/node_modules/' \
  --exclude 'packages/happy-app/android/.gradle/' \
  --exclude 'packages/happy-app/android/app/build/' \
  --exclude 'packages/happy-app/ios/build/' \
  --exclude 'packages/happy-app/.expo/' \
  --exclude 'packages/happy-app/dist/' \
  ./ mbp2013:/home/hong/dev/happy-current-deploy/
```

在远端安装依赖并安装 CLI：

```bash
ssh mbp2013 'cd ~/dev/happy-current-deploy && pnpm install --frozen-lockfile'
ssh mbp2013 'cd ~/dev/happy-current-deploy && pnpm --filter happy cli:install'
```

同时把用户常用的 `.local/bin` 入口指向当前构建。`happycodex` 的 wrapper 会通过 `happy daemon start` / `happy daemon stop` 操作 daemon，所以这个入口也必须是当前版本：

```bash
ssh mbp2013 'ln -sfn /home/hong/dev/happy-current-deploy/packages/happy-cli/bin/happy.mjs /home/hong/.local/bin/happy && ln -sfn /home/hong/dev/happy-current-deploy/packages/happy-cli/bin/happy-mcp.mjs /home/hong/.local/bin/happy-mcp'
```

## 远端验证

部署后必须确认：

```bash
ssh mbp2013 'readlink -f /home/hong/.local/bin/happy && /home/hong/.local/bin/happy --version'
ssh mbp2013 'command -v happy && readlink -f $(command -v happy) && happy --version'
ssh mbp2013 'happy daemon status'
ssh mbp2013 'ps -p $(jq -r .pid ~/.happy/daemon.state.json) -o pid,ppid,args'
```

期望结果：

- `/home/hong/.local/bin/happy` 指向 `/home/hong/dev/happy-current-deploy/packages/happy-cli/bin/happy.mjs`
- `command -v happy` 可执行，并且版本是刚构建的 CLI 版本
- daemon 正常运行
- daemon 进程命令行包含 `/home/hong/dev/happy-current-deploy/packages/happy-cli/dist/index.mjs daemon start-sync`

如果需要验证 `happycodex` 重启 daemon 是否使用当前构建：

```bash
ssh mbp2013 'zsh -lic "happycodex --restart-daemon"'
ssh mbp2013 'ps -p $(jq -r .pid ~/.happy/daemon.state.json) -o pid,ppid,args'
```
