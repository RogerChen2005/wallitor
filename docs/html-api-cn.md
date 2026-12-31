# Wallitor HTML 壁纸 API v1

[English](html-api.md) · [TypeScript 类型声明](../skills/wallitor/wallitor.d.ts) · [接口清单](../skills/wallitor/schema.json) · [HTML 项目与兼容事件](personalization.md#html-runtime-api)

从 Wallitor 1.4.0 开始，本地 HTML 壁纸可以通过 `window.wallitor` 读取 Rust 提供的播放状态和系统数据。1.4.1 新增可见绘制区域和独立的指针位置开关。接口只提供不可修改的快照，无需安装依赖或联网。

## 先做一个时钟

将下面的代码保存为 `clock.html`，通过 **添加壁纸** 导入。显示时间无需任何可选数据。示例声明了 `system.theme`，新导入后会在桌面上跟随 Windows 应用的深浅色模式。关闭 **个性化 → 数据权限 → 系统主题** 后，背景恢复为浅色。

```html
<!doctype html>
<meta charset="utf-8">
<style>
  body {
    margin: 0;
    min-height: 100vh;
    display: grid;
    place-items: center;
    background: #edf7ff;
    color: #08182b;
    font: bold 18vmin system-ui;
  }
  body.dark { background: #08182b; color: #edf7ff }
</style>
<script type="application/json" id="wallitor-api">
  {"apiVersion":1,"uses":["system.theme"]}
</script>
<time>--:--:--</time>
<script>
  const api = window.wallitor
  if (api?.apiVersion === 1) {
    const clock = document.querySelector('time')
    const two = n => String(n).padStart(2, '0')
    const stopClock = api.subscribe('clock', ({ status, value }) => {
      if (status !== 'ready') return
      const d = new Date(value.unixMs)
      clock.textContent = [d.getHours(), d.getMinutes(), d.getSeconds()].map(two).join(':')
    })
    const stopTheme = api.subscribe('system.theme', ({ status, value }) => {
      if (status === 'paused') return
      document.body.classList.toggle('dark', status === 'ready' && value === 'dark')
    })
    window.addEventListener('pagehide', () => {
      stopClock()
      stopTheme()
    }, { once: true })
  }
</script>
```

在 **创意工坊** 中搜索「潮汐时钟」，核对权限后点击 **下载到壁纸库**，即可试用[完整示例](https://github.com/r3turNO/wallitor/blob/main/examples/tide-clock.html)。它声明了 12 项可选数据中的 6 项，新导入时会开启这 6 项。彩色磨砂玻璃随系统主题切换明暗。时钟按 Windows 显示语言排版日期，显示 CPU、内存和电量，避开桌面图标，秒刻度随声音起伏。点击 **全部撤销** 后仍能显示时间。

## 声明所需数据

在单文件 HTML 或目录项目根目录的 `index.html` 中，按上例写入一个内联 `<script type="application/json" id="wallitor-api">`。如果只显示时间，可以省略整个声明。JSON 正文最多 4,096 个 UTF-8 字节，仅包含两个字段。

- `apiVersion` 为数字 `1`。
- `uses` 为数组，从下方可选数据表中选取实际需要的键。键名区分大小写且不得重复。请勿写入基础键或由已有特效控制的键。

Rust 读取入口文件的原始内容。运行时修改 DOM 无法扩大读取范围。使用外部 `src`、重复声明、重复键、额外字段、未知键和不支持的版本都会导致声明无效。可编辑的壁纸参数继续放在独立的 `wallitor-properties` 脚本中。可用 `wallitor-gui.exe validate <文件或目录>` 离线检查源码。

## 读取快照

| 成员 | 行为 |
| --- | --- |
| `apiVersion` | 整数 `1`，独立于应用版本。先检查 `window.wallitor?.apiVersion === 1`。 |
| `get(key)` | 立即返回本地最新快照。首次读取可能返回 `pending`，播放器会按需请求一次采样。 |
| `subscribe(key, callback)` | 立即用当前快照调用一次回调，随后在更新时通知。返回的函数用于退订，可以重复调用。 |

快照形如 `{ status: 'ready', value: ... }`。快照及嵌套对象均不可修改。除 `ready` 外，所有状态的 `value` 都是 `null`。应先判断状态，因为 `cursor` 在 `ready` 时也可能返回空值。

| 状态 | 建议处理 |
| --- | --- |
| `pending` | 正在等待首次采样或刷新。清除旧数据，显示默认画面。 |
| `ready` | 使用当前值。静音和空图标列表都是有效输入。 |
| `denied` | 未声明、未授权、已撤权或对应特效已关闭。清理此项的本地状态。 |
| `unavailable` | 设备或系统暂时无法提供数据。保留监听，显示默认画面。 |
| `paused` | 停止计时器并保留最后一帧，恢复后等待新采样。 |
| `unsupported` | 当前运行环境无法识别这个键，跳过该效果。 |

桌面播放时按需采样。声明和授权只决定可读范围。只有 `get`、`subscribe` 或对应的旧版事件监听才会请求数据。首次订阅后，播放器按该键的周期或事件更新。效果结束时请调用返回的函数退订。最后一个订阅者退出后，播放器停止为这张壁纸定期采集该项数据。暂停会停止轮询，恢复时重新取值。

用 `get` 读取一次快照。若要在数据到达时立即更新画面，请使用 `subscribe`。连续调用 `get` 受原生采样间隔限制，逐帧轮询也不会提高更新频率。两种读取方式都无法更改权限。每批快照先全部写入缓存，再触发回调，内容未变时可能跳过通知。

## 数据键

### 基础数据

| 键 | `ready` 时的值 | 更新时机 |
| --- | --- | --- |
| `clock` | `{ unixMs }`，Unix 毫秒时间戳。用 `new Date(value.unixMs)` 格式化。 | 每秒 |
| `playback` | `{ paused }`，布尔值。暂停时仍为 `ready`。 | 播放状态变化时 |
| `playback.reason` | `playing` 播放中、`manual` 手动暂停、`fullscreen` 全屏、`maximized` 最大化、`battery` 电池供电、`unknown` 原因未知。不含窗口标题或应用名。 | 原因变化时 |
| `playback.fps` | `{ target, actual }`。帧率上限 `target` 为 `0`（不限）、`15`、`24`、`30` 或 `60` FPS。`actual` 为实测帧率或 `null`。 | 每秒 |
| `playback.viewport` | （1.4.1 起） `{ width, height, scaleFactor, zoom, visibleRect }`，物理输出尺寸和当前场景的可见区域 | 加载、尺寸、DPI、缩放或锚点变化时 |
| `params` | 参数名与取值组成的对象，已合并默认值和已保存的设置。未保存的预览改动通过 `wallitor:params` 获取。 | 加载和保存修改时 |

订阅 `playback.fps` 后，播放器才开始测量 `actual`，即沙盒每秒调度 `requestAnimationFrame` 回调的帧数。测量时间不足一秒、没有帧回调或暂停时为 `null`。这个值无法反映 GPU 的实际呈现帧率。

### 只绘制可见区域

从 1.4.1 起，可用 `window.wallitor.get('playback.viewport')` 请求一次快照，需要跟随变化时用 `subscribe` 订阅，无需轮询。桌面播放时，Rust 读取当前播放器客户区的物理尺寸。应用内预览使用预览框的尺寸。接口不提供显示器名称或全局位置。这个基础键无需写进 `uses`。

- `width` 和 `height` 是最终输出的像素宽高。全分辨率绘制时直接用作画布宽高，再乘 `devicePixelRatio` 或 `zoom` 会多分配像素。
- `scaleFactor` 表示系统显示缩放，例如 150% 对应 `1.5`。`zoom` 是 Wallitor 单独设置的壁纸放大倍数。
- `visibleRect` 表示原始局部场景中可见的部分，坐标从左上角开始归一化。例如，4K 播放器居中放大 2 倍后，输出仍为 3840 × 2160，可见区域为 `{ x: 0.25, y: 0.25, width: 0.5, height: 0.5 }`。跨屏联动时，另用 `layout.viewport` 表示当前屏幕在完整场景中的位置。

播放器仍对 iframe 应用 CSS 缩放。若只想绘制可见部分，可把画布放在可见矩形内，再把场景坐标映射到像素缓冲区。将以下代码放到 `<canvas></canvas>` 元素之后，会在原始场景中央绘制一条蓝色竖条。

```js
const canvas = document.querySelector('canvas')
const ctx = canvas.getContext('2d')
if (window.wallitor?.apiVersion === 1) {
  const stop = window.wallitor.subscribe('playback.viewport', ({ status, value }) => {
    if (status !== 'ready') return
    const { width, height, visibleRect: v } = value
    Object.assign(canvas.style, {
      position: 'fixed',
      left: v.x * 100 + '%', top: v.y * 100 + '%',
      width: v.width * 100 + '%', height: v.height * 100 + '%'
    })
    if (canvas.width !== width) canvas.width = width
    if (canvas.height !== height) canvas.height = height
    const sx = width / v.width
    const sy = height / v.height
    ctx.setTransform(sx, 0, 0, sy, -v.x * sx, -v.y * sy)
    ctx.fillStyle = '#0b1838'
    ctx.fillRect(v.x, v.y, v.width, v.height)
    ctx.fillStyle = '#42d6ff'
    ctx.fillRect(0.49, 0.2, 0.02, 0.6)
  })
  window.addEventListener('pagehide', stop, { once: true })
}
```

WebGL 场景可将 GPU 视口设为输出像素尺寸，再按可见矩形调整相机。浏览器中缺少 API，或旧版返回 `unsupported` 时，可按浏览器视口和设备像素比绘制完整场景。暂停时保留最后一帧。

### 可选数据

把需要的键写进 `uses`，新导入时这些项默认开启。桌面播放时，未声明或已关闭的键返回 `denied`。

| 键 | `ready` 时的值 | 采样间隔 |
| --- | --- | --- |
| `system.theme` | Windows 应用使用的 `'dark'` 或 `'light'` 模式 | 2 秒 |
| `system.accentColor` | Windows 强调色，格式为 `#RRGGBB` 字符串 | 2 秒 |
| `system.language` | Windows 显示语言标签，如 `zh-CN` 或 `en-US`，独立于 Wallitor 界面语言 | 5 秒 |
| `system.timeFormat` | Windows 时制偏好，`'12h'` 或 `'24h'` | 5 秒 |
| `system.accessibility` | `{ highContrast, reducedMotion }`，两个布尔值，分别表示是否启用高对比度、是否偏好减少动画 | 2 秒 |
| `system.load` | `{ cpu, memory }`，整机 CPU、内存使用率，各为 0 到 1，不含进程信息 | 2 秒 |
| `system.power` | `{ source, battery }`。供电方式为 `'ac'`、`'battery'` 或 `'unknown'`。剩余电量为 0 到 1，无电池或电量未知时为 `null`。 | 5 秒 |
| `system.uptime` | `{ seconds }`，Windows 启动后经过的整秒数 | 1 秒 |
| `display.workArea` | `{ x, y, width, height }`，当前屏幕的可用工作区，按壁纸画布裁剪并归一化 | 2 秒 |
| `audio.spectrum` | `{ bands, level }`。`bands` 是从低频到高频的 32 个频段强度，`level` 是整体强度，取值均为 0 到 1。 | 50 毫秒（20 Hz） |
| `audio.beat` | `{ strength, bass }`，低频强度的上升量和当前低频强度，取值均为 0 到 1 | 50 毫秒（20 Hz） |
| `desktop.icons` | 当前播放器范围内可见的桌面项矩形数组，每项一个，边缘按播放器范围裁剪 | 2 秒 |

**音频。** Rust 通过 WASAPI 回环分析默认播放设备的混音。做脉冲动画可声明 `audio.beat`，绘制频段柱状图可声明 `audio.spectrum`。两项权限独立，都可能反映通话和通知声。壁纸收不到麦克风输入、原始音频、相位和应用名称。`level` 表示信号强度，不能据此推断音量滑块的位置。

`bass` 是最低三个频段量化后的平均强度。`strength` 只取相邻两次采样中 `bass` 的正向增量，首次采样和中断后重置为 `0`。可用它触发脉冲动画，无法直接读出每分钟节拍数（BPM）。

多屏共用一条音频采集流。所有壁纸都不读取音频时，Wallitor 不为这些接口采集声音。从 1.4.1 起，只有节拍请求时仅分析低频。有壁纸请求完整频谱时，节拍复用同一次频谱计算。只需要节拍的作品可以只订阅 `audio.beat`。

想试一个强度计，可以把 `"audio.spectrum"` 加入已有的 `uses` 数组。将以下代码放在正文内的另一个脚本中。

```js
if (window.wallitor?.apiVersion === 1) {
  const meter = document.body.appendChild(document.createElement('meter'))
  const stop = window.wallitor.subscribe('audio.spectrum', ({ status, value }) => {
    if (status === 'paused') return
    meter.hidden = status !== 'ready'
    meter.value = status === 'ready' ? value.level : 0
  })
  window.addEventListener('pagehide', stop, { once: true })
}
```

**坐标。** 可用 `display.workArea` 让时钟避开任务栏。播放器会根据缩放和锚点，把工作区和 `desktop.icons` 裁剪到当前视图。它们与 `cursor` 都用原始局部场景中的归一化坐标，以左上角为原点。使用上面的画布变换后，可以直接按这些坐标绘制。若缓冲区覆盖完整场景，则将横向坐标乘以画布宽度，纵向坐标乘以画布高度。

**图标。** 矩形描述图标占用的格子，可能反映用户的排列习惯。数据不含名称、路径、图像或稳定 ID，也不要依赖数组顺序。成功读取但没有可见图标时返回 `[]`。无法访问桌面或桌面项超过 512 个时可能返回 `unavailable`。

### 已有特效控制的数据

以下键由原有个性化选项控制，无需写进 `uses`。这些开关与 **数据权限** 相互独立。Wallitor 保留 1.3.x 已有的特效选择。新导入的 HTML 壁纸默认开启 **由壁纸避让**、**跨屏联动** 和 **指针位置**，可在 **个性化 → 壁纸属性** 中关闭。自绘拖尾需手动开启。**由壁纸避让** 共享的合并区域和 `desktop.icons` 提供的单个图标位置分别控制。

升级后首次读取旧壁纸时，Rust 将已开启的自绘拖尾、图标避让和多屏联动绑定到当时的文件内容。若在首次读取前手动改过文件，请先核对来源。此后替换文件会使这些授权失效。若设置仍显示已开启，请确认新内容可信，再关闭并重新开启相应的特效。

| 键 | `ready` 时的值 | 可用条件 |
| --- | --- | --- |
| `trail` | `{ kind: 'custom', color, duration, opacity, count }`。颜色为 `#RRGGBB`，持续时间以毫秒计，不透明度按百分比计。 | **由壁纸绘制** 且不透明度大于零，随样式变化更新 |
| `cursor` | 归一化的局部坐标 `{ x, y }`，离开当前壁纸或移到其他窗口时为 `null` | 开启 **壁纸属性 → 指针位置**（1.4.1 起），或选择 **由壁纸绘制** 且不透明度大于零，最高约 30 Hz |
| `layout` | `{ viewport, timeOrigin, occupiedAreas }` | 开启 **由壁纸避让** 或 **跨屏联动**，约每 2 秒检查 |

**由壁纸避让** 提供合并后的局部区域 `occupiedAreas`，关闭时该数组为空。仅使用 **压暗图标背景** 不会启用这个键。**跨屏联动** 通过 `viewport` 提供归一化的场景视口，通过 `timeOrigin` 提供共享的 Unix 毫秒时间起点。关闭联动时，视口覆盖完整场景，时间起点为 `0`。详见[布局示例](personalization.md#layout-events)。

### 不显示拖尾也能跟随指针

做视差效果时，订阅 `cursor`，并确认 **个性化 → 壁纸属性 → 指针位置** 已开启。软件升级保留旧壁纸的原选择。开启后可以关闭拖尾、选用内置拖尾，或将不透明度设为零。下面的 `pointer` 为空时，场景可以切回自动运镜。

```js
let pointer = null
if (window.wallitor?.apiVersion === 1) {
  const stop = window.wallitor.subscribe('cursor', ({ status, value }) => {
    pointer = status === 'ready' ? value : null
  })
  window.addEventListener('pagehide', stop, { once: true })
}
```

旧事件 `wallitor:cursor` 仍仅用于自绘拖尾。要停止共享指针，先切换到其他拖尾模式或把不透明度调为零，再关闭独立开关。仅启用内置拖尾不会授权壁纸读取指针。多个读取者共用桌面采样，不提供点击或按键数据。

## 权限与隐私

1. 通过本地导入、创意工坊下载、CLI `import` 或 `.wallitor` 壁纸包新建壁纸条目时，只有 HTML 入口文件声明的可选数据默认开启。壁纸包保留源码中的声明，不携带作者的本机授权记录。
2. 选中壁纸，打开 **个性化 → 数据权限**，可逐项关闭或点击 **全部撤销**。Wallitor 会立即清空对应快照并停止发送这些数据，无法收回脚本已复制的内容。若要停止共享指针和布局，请关闭「壁纸属性」内的对应设置和自绘拖尾。重新开启 `audio.spectrum`、`audio.beat` 或 `desktop.icons` 时需要确认。
3. Rust 将授权保存在 `%LOCALAPPDATA%\Wallitor\permissions-v1.json`，按壁纸库和壁纸 ID 隔离。授权绑定入口路径及实际加载内容的 SHA-256 摘要，目录项目的 CSS、JavaScript 和其他资源也参与计算。已有条目保留原选择，包括全部关闭。授权记录缺失或损坏时，所有可选数据均不可用。旧壁纸没有记录也不会自动开启。`config.json` 不能授予这些权限。
4. CLI `update` 会清除旧授权。手动改动文件后，Wallitor 会在下次读取文档或检查权限时核对内容，一旦发现变化，旧授权即失效。两种情况都不会恢复导入时的默认值。请先审阅新代码，再到应用中手动开启需要的项。

## 预览与兼容性

| 环境 | 页面收到的内容 |
| --- | --- |
| 桌面播放 | Rust 提供的快照，受用户授权、暂停状态和设备可用性限制 |
| 应用内动态预览 | 模拟时钟和已声明的可选数据，频谱样本随时间变化。视口返回预览框尺寸，指针仅在预览框内响应。 |
| [Agent 预览](agent.md) | Rust 生成的一组固定样本，可能包含未声明的键，适合检查构图。 |
| 独立浏览器或低版本 Wallitor | 可能没有 `window.wallitor`，请保留静态背景或占位内容。 |

两个预览环境都无法验证真实设备访问或桌面授权。建议先关闭全部可选权限试用，再逐项开启，并检查暂停、恢复和撤销时的表现。

Rust 快照约定适用于 v1。[已有的 `wallitor:*` 事件和 `window.wallitorAsset`](personalization.md#html-runtime-api) 保持原有行为。请将资源放在本地项目中。沙盒会拦截 `fetch`、XHR 等网络连接。只运行可信的壁纸代码。
