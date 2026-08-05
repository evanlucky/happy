# 打包 Happy Android APK

本文记录 happy-app（packages/happy-app）打 debug / release APK 的实战流程、命令、常见坑，以及已知的 release-only bug 修复点。文档基于本机（macOS Apple Silicon）实测经验。

## 两种 APK 的区别

| 变体 | Bundle ID | 是否含 expo-dev-client | 扫码连接电脑 | 用途 |
|---|---|---|---|---|
| `assembleDebug` | `com.slopus.happy.dev` | 是 | 不能 | 日常开发、热重载 |
| `assembleRelease` | `com.slopus.happy.dev` | 否 | 能 | 真机扫码连接测试 |

> Debug 包扫码后弹窗 "Expected URL scheme 'http' or 'https' but was 'happy'"，原因是 expo-dev-client 的 native Linking 拦截器只放行 http/https。release 包没有这个拦截器，happy:// 才能正常跳转到应用内处理。

> 当前 `release` block 复用了 `signingConfigs.debug`（debug.keystore），所以 debug 和 release APK 签名一致，可以 `adb install -r` 直接覆盖安装，不需要先卸载。要换成正式签名只需要在 `app/build.gradle` 的 `signingConfigs` 里加 release 配置。

## 前置条件

- JDK 17（homebrew openjdk@17 即可，arm64 native）
- Android SDK：`~/Library/Android/sdk`（platform-tools + build-tools）
- pnpm 10.x
- 已 `pnpm install` 过仓库根目录

环境变量（每次新 shell 都要设）：

```bash
export JAVA_HOME="/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home"
export ANDROID_HOME="$HOME/Library/Android/sdk"
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$JAVA_HOME/bin:$PATH"
```

## 必须先构建的 monorepo 包：`happy-wire`

`packages/happy-app/node_modules/@slopus/happy-wire` 是符号链接，指向仓库里的 `packages/happy-wire/`。它的 `package.json` 声明的 `main` 指向 `dist/index.cjs`，但仓库 clone 下来时 dist 不存在，必须先构建：

```bash
cd /Users/hong/dev/happy/packages/happy-wire
pnpm build
```

构建脚本（来自 `packages/happy-wire/package.json`）：

```bash
shx rm -rf dist && tsc --noEmit && pkgroll
```

构建成功后会在 `packages/happy-wire/dist/` 生成 `index.cjs`、`index.mjs`、`index.d.cts`、`index.d.mts`。

> **不构建 happy-wire 会怎样**：debug APK 看起来正常（debug 不打 JS bundle，dev server 现场加载），但 release 会在 `:app:createBundleReleaseJsAndAssets` 阶段报 Metro 无法解析 `@slopus/happy-wire`。这条坑踩过一次（耗时 24 分钟才走到失败点）。

## 打包命令

只构建 arm64-v8a（手机端主流架构，产物小、构建快）：

```bash
cd /Users/hong/dev/happy/packages/happy-app/android
./gradlew --no-daemon \
  -Dorg.gradle.jvmargs="-Xmx8192m -XX:MaxMetaspaceSize=1024m" \
  -PreactNativeArchitectures=arm64-v8a \
  assembleRelease    # 或 assembleDebug
```

参数说明：

- `--no-daemon`：前台进程，避开 sandbox 锁文件冲突（见下文）
- `-Xmx8192m`：happy-app 编译/链接阶段吃内存较多，给大点
- `-PreactNativeArchitectures=arm64-v8a`：只构建 arm64，比全架构构建快一半、APK 小一截

## 产物位置

- Debug：`packages/happy-app/android/app/build/outputs/apk/debug/app-debug.apk`
- Release：`packages/happy-app/android/app/build/outputs/apk/release/app-release.apk`

## 安装

```bash
adb install -r /Users/hong/dev/happy/packages/happy-app/android/app/build/outputs/apk/release/app-release.apk
```

`-r` 保留应用数据直接升级。debug → release 因为签名一致可以直接覆盖；如果换成正式签名，需要先 `adb uninstall com.slopus.happy.dev`。

## 构建耗时参考（本机实测）

| 阶段 | 首次构建 | 增量构建（仅 JS bundle 变） |
|---|---|---|
| Debug | ~2 分钟 | ~30 秒 |
| Release | ~25 分钟（含各 native module cmake 全量编译） | ~1 分 18 秒 |

第一次打 release 后，所有 native 模块（react-native-reanimated、skia、gesture-handler、unistyles 等）的 cmake 都被缓存。后续只改 JS 时只需重打 bundle，几乎瞬间出包。

## 常见坑与对应处理

### 坑 1：gradle wrapper 卡在 `.lck` 文件

报错信息：

```
FileNotFoundException: ~/.gradle/wrapper/dists/gradle-9.0.0-bin/.../gradle-9.0.0-bin.zip.lck (Operation not permitted)
```

原因：

- sandbox 默认拒绝创建 `.lck` 锁文件
- 即使绕过 sandbox，`gradle-9.0.0/` 目录里如果 `lib/libnative-platform-*.dylib` 缺失（dist 解压不全），wrapper 仍会失败

解决：

1. 用 Claude Code 时加上 `dangerouslyDisableSandbox: true`（让 wrapper 能写锁文件）
2. 如果 dist 已不完整，手动清掉锁标记让 wrapper 重新解压：

   ```bash
   rm -f /Users/hong/.gradle/wrapper/dists/gradle-9.0.0-bin/*/gradle-9.0.0-bin.zip.lck \
         /Users/hong/.gradle/wrapper/dists/gradle-9.0.0-bin/*/gradle-9.0.0-bin.zip.ok
   ```

3. 不要直接调 `$GRADLE_HOME/bin/gradle`（绕开 wrapper），那条路径下 `libnative-platform` 缺失会报 `Failed to load native library 'libnative-platform.dylib'`。

### 坑 2：release 失败 `Cannot resolve @slopus/happy-wire`

详见上文 "必须先构建的 monorepo 包：`happy-wire`"。处理：到 `packages/happy-wire` 跑一次 `pnpm build`。

### 坑 3：扫码成功但 UI 不刷新

**症状**：扫码后弹窗显示 "连接成功"，但：

- 终端 tab 仍然显示 EmptyMainScreen（"打开相机"按钮）
- 新建会话页 select machine 选不到电脑

**根因**：`packages/happy-app/sources/hooks/useConnectTerminal.ts` 的 `processAuthUrl` 在 `authApprove` 成功后只弹了一个 Modal，**没有触发 sync 重新拉取 machines**，所以 zustand store 里的 `machines` 一直是空的，下游所有依赖它的 UI（终端 tab 的 `sessionListViewData`、新建会话的机器选择器）都拿不到新机器。

**修复**：在 `authApprove` 之后弹"连接成功"之前，调用 `waitForOnlineMachine()` 轮询拉取 machines 直到至少一台在线或超时：

```typescript
// packages/happy-app/sources/hooks/useConnectTerminal.ts
const MACHINE_SYNC_TIMEOUT_MS = 15_000;
const MACHINE_SYNC_POLL_MS = 1_000;

async function waitForOnlineMachine() {
    const deadline = Date.now() + MACHINE_SYNC_TIMEOUT_MS;
    while (Date.now() < deadline) {
        await sync.refreshMachines();
        const machines = Object.values(storage.getState().machines);
        if (machines.some(isMachineOnline)) return true;
        await sleep(MACHINE_SYNC_POLL_MS);
    }
    return false;
}

// 在 processAuthUrl 中：
await authApprove(auth.credentials!.token, publicKey, responseV1, responseV2);

// CLI 收到凭证后还要注册机器并启动 daemon，单次刷新容易抢跑。
const hasOnlineMachine = await waitForOnlineMachine();
if (!hasOnlineMachine) {
    throw new Error('Terminal authenticated, but no online machine was found after syncing.');
}

Modal.alert(t('common.success'), t('modals.terminalConnectedSuccessfully'), [
```

**为什么是轮询而不是单次 refresh**：

- happy-cli 收到凭证后还要做"注册机器 → 启动 daemon"两步，单次 `refreshMachines()` 容易在 CLI 注册完成之前拉完
- 最多等 15 秒（15 次 × 1 秒）足够 happy-cli 启动 daemon；超时则抛错走原有的"连接终端失败"弹窗

注意：

- 用 `sync.refreshMachines()` 而不是 `sync.machinesSync.invalidate()`——后者是 `private`，TypeScript 编译会报 `TS2341: Property 'machinesSync' is private`。
- `waitForOnlineMachine` 需要 `storage`（`@/sync/storage`）和 `isMachineOnline`（`@/utils/machineUtils`）两个新 import。

### 坑 4：本地 APK 被 Expo OTA 覆盖成线上 JS

**症状**：

- 刚 `adb install -r app-release.apk` 后，新改的 UI 能看到。
- 过一会儿或点击 app 里的"有更新/更新"提示后，同一页面又变回旧行为。
- 例如本地包刚能看到 `Add agent ID`，测试语音或重新进入设置页后，按钮和底部 agent id 列表又消失。

**根因**：本地打的 development 包也是 `com.slopus.happy.dev`，如果 native 配置里 `expo.modules.updates.ENABLED=true`，app 会按 manifest 里的 `EXPO_UPDATE_URL` 和 `expo-channel-name` 拉 Expo Updates。历史上 `app.config.js` 把 updates channel 硬编码成 `production`，所以本地 APK 会下载线上 production JS bundle。用户点击"更新"后，运行的就不再是 APK 内嵌的本地 JS。

**处理**：

1. 本地用于真机验证的 development APK 必须禁用 OTA：

   ```xml
   <meta-data android:name="expo.modules.updates.ENABLED" android:value="false"/>
   ```

2. `app.config.js` 里不要对所有变体硬编码 production channel。development 变体应禁用 updates；preview/production 再分别使用自己的 channel：

   ```javascript
   updates: variant === 'development'
       ? { enabled: false }
       : {
           url: "https://u.expo.dev/4558dd3d-cd5a-47cd-bad9-e591a241cc06",
           requestHeaders: {
               "expo-channel-name": variant
           }
       },
   ```

3. 如果手机上已经点过更新，重新安装修复后的 APK；保留数据安装可以用：

   ```bash
   adb install -r packages/happy-app/android/app/build/outputs/apk/release/app-release.apk
   ```

4. 如果仍怀疑被旧 OTA 缓存影响，先确认 merged manifest：

   ```bash
   rg -n "expo.modules.updates.ENABLED|UPDATES_CONFIGURATION_REQUEST_HEADERS" \
     packages/happy-app/android/app/build/intermediates/merged_manifests/release/processReleaseManifest/AndroidManifest.xml
   ```

   development 本地包应看到 `ENABLED=false`。不要在本地测试包里点击"更新"提示；正常情况下禁用 OTA 后不应再出现该提示。

## 验证清单

打完后建议按顺序验证：

1. **APK 元信息**：

   ```bash
   ls -lh packages/happy-app/android/app/build/outputs/apk/release/app-release.apk
   shasum -a 256 packages/happy-app/android/app/build/outputs/apk/release/app-release.apk
   $ANDROID_HOME/build-tools/36.1.0/apksigner verify --print-certs \
     packages/happy-app/android/app/build/outputs/apk/release/app-release.apk
   ```

2. **手机上安装、打开 app、扫码**：终端 tab 是否出现电脑、新建会话能否选到电脑。如果任一不出现，回到 "坑 3" 检查 `useConnectTerminal.ts` 是否已经包含 `waitForOnlineMachine()` 等待逻辑。

3. **JS bundle 是否更新**：重新构建后 `app-release.apk` 的 SHA256 必须跟上次不同（说明 JS 真的被重新打进 APK）。

4. **本地 development 包没有 OTA 覆盖风险**：确认 merged manifest 中 `expo.modules.updates.ENABLED=false`。如果 app 提示有更新并且用户点了更新，优先怀疑运行中的 JS 已被 Expo OTA 替换，回到 "坑 4"。

## 调试模式与 OTA

- 调试：`pnpm --filter happy-app android:dev` 启动 Expo dev server + 安卓模拟器
- OTA：`pnpm ota` 部署 over-the-air 更新到 production 分支（来自 `CLAUDE.md`）。不要让本地 development APK 自动拉 production OTA，否则会掩盖本地改动。

## 后续可优化方向

- 当前 release 仍用 debug.keystore，生产前需要替换为正式 keystore，并在 `app/build.gradle` 给 `release` block 单独配 `signingConfig`。
- `reactNativeArchitectures` 可以根据目标用户分布考虑加入 `armv7` 或全架构。当前默认 arm64 对国内机型覆盖率约 95%+。
- happy-wire 应该接入 monorepo root 的 `pnpm build` 流程，否则新人 clone 后第一次打 release 必踩坑 2。
