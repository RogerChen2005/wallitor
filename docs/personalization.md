# 壁纸个性化与 HTML 项目 / Wallpaper personalization

## HTML 壁纸数据权限

1.4.0 的[只读 API](html-api-cn.md) 由 Rust 提供数据。新导入 HTML 壁纸时，入口文件声明的可选数据默认开启，页面实际读取或订阅时才采样。例如，从 **创意工坊** 下载的「潮汐时钟」只声明了其中 6 项，包括系统主题、显示语言、系统负载、电源状态、音频频谱和单个图标位置。选中封面，在 **个性化 → 数据权限** 中关闭不想共享的项。动态预览使用模拟数据，桌面播放时才会收到获准的真实数据。

开关立即生效，无需点 **保存效果**。音频频谱和音频节拍可能反映通话和通知声，单个图标位置可能反映排列习惯。重新开启这三项时需要确认。点 **全部撤销** 会清空旧快照并停止共享可选数据，无法收回页面已经复制的值。

**个性化 → 壁纸属性** 收纳壁纸声明的参数，以及桌面图标、跨屏联动和指针位置。新导入的 HTML 壁纸默认选择「由壁纸避让」并开启后两项。包中已有的「压暗图标背景」会保留。修改属性后点击 **保存效果** 或应用壁纸。自绘拖尾仍需手动开启。

授权保存在 `%LOCALAPPDATA%\Wallitor\permissions-v1.json`，绑定本地壁纸库、壁纸 ID、入口和实际加载的文件内容。已有壁纸保留原选择，包括全部关闭。授权记录缺失或损坏时，所有可选数据均关闭。CLI `update` 或检测到文件内容变化后，旧授权失效，需核对新内容并手动开启所需权限。**由壁纸避让** 只共享合并区域，与单个图标位置 `desktop.icons` 分开控制。

## 单独开启指针交互

在 HTML 壁纸的 **个性化 → 壁纸属性** 中调整 **指针位置**，再保存效果或应用壁纸。试用新版「海风渔村」时，可在不显示拖尾的情况下使用鼠标视差，也可以同时开启星尘等内置效果。仅选择内置拖尾不会向壁纸提供指针位置。

自绘拖尾不透明度大于零时需要指针位置，界面会显示该开关已开启并锁定。切换拖尾模式或把不透明度调到零，即可恢复独立开关的原值。若希望停止位置共享，还需确认独立开关已关闭。

## 试用自绘拖尾

打开 **添加壁纸 → HTML 文件夹**，选中随程序提供的 [comet](../skills/wallitor/templates/comet) 目录。点击卡片，打开 **动态预览**，将 **鼠标拖尾** 切换到 **由壁纸绘制**。在预览内移动鼠标，或用测试按钮播放一段模拟轨迹。切换到内置效果时，页面会收到结束通知。视频只支持内置效果。

这个模板由三个文件组成。[index.html](../skills/wallitor/templates/comet/index.html) 声明天色和星数，[style.css](../skills/wallitor/templates/comet/style.css) 负责天空渐变，[comet.js](../skills/wallitor/templates/comet/comet.js) 接收位置、绘制星芒并清理过期的轨迹点。停止移动且最后一个点消失后，模板停止请求动画帧。

## 桌面图标与跨屏联动

从 1.3.4 开始，可在每张壁纸的 **个性化** 中单独设置以下效果，默认都关闭。

- **桌面图标 → 压暗图标背景** 适用于视频和 HTML。播放器为图标下方的画面加一层柔和的阴影。此效果本身不向网页提供图标位置。
- **桌面图标 → 由壁纸避让** 允许可信的 HTML 页面接收图标占用的大致区域，不含名称、路径或文件内容。试试「流光」，观察亮带如何绕开图标。
- **跨屏联动** 允许兼容的 HTML 页面接收当前屏幕的相对位置和共享时间起点。选 **多屏同图**，将「流光」应用到所有屏幕，即可让各屏分别绘制同一场景的一部分。这个开关可独立使用，无需分享图标位置。

动态预览使用模拟图标和单屏视口。实际播放时，暂停会保留最后一帧并停止读取图标，恢复后重新检查。关闭图标效果会清除阴影或占用区域。详见[图标位置的读取与限制](icon-layout.md)。

## 配置文件

程序以可执行文件所在目录为根。壁纸库、用户偏好和原始创作目录各自独立。迁移时请备份整个 `resource` 和 `settings.json`。

```text
wallitor-gui.exe
settings.json
resource/
  <id>/
    config.json
    preview.jpg
    res/
      project/
        index.html
        style.css
        comet.js
```

封面可选。`info.entry_point` 相对于 `res/`。CLI 更新目录项目时会先准备新目录，再把入口切换到 `project-<新编号>/index.html`。更新单文件 HTML 或视频时也会使用新文件名，壁纸 ID 保持不变。

下方是一次保存后的 `config.json` 节选。声明来自入口中的 `<script type="application/json" id="wallitor-properties">`，可用类型为 `range`、`color`、`toggle` 和 `select`。声明描述控件，`option.params` 保存该壁纸当前的实际取值。

```json
{
  "properties": {
    "sky": { "type": "color", "label": "Sky · 天色", "default": "#18265b" },
    "stars": { "type": "range", "label": "Stars · 星数", "min": 50, "max": 600, "step": 10, "default": 240 }
  },
  "option": {
    "mute": true,
    "zoom": 1.25,
    "x": 50,
    "y": 50,
    "params": { "sky": "#252357", "stars": 320 },
    "trail": { "kind": "custom", "color": "#70caff", "duration": 420, "opacity": 80, "count": 16 }
  }
}
```

| 字段 | 取值及含义 |
| --- | --- |
| `option.volume`、`option.speed` | 视频音量 0–100，速度 0.25–4 倍。静音独立于音量 |
| `option.fit` | 视频的 `cover`、`contain`、`fill` 或 `none` |
| `option.zoom`、`option.x`、`option.y` | 缩放 1–3 倍，水平和垂直锚点各 0–100% |
| `option.pointer` | HTML 专用，单独授权读取指针位置。新导入时为 `true`，关闭时省略此字段。仅修改配置文件无法授权 |
| `option.trail` | 模式 `off`、`light`、`stars`、`fireflies` 或 HTML 专用的 `custom`。持续时间 100–1500 ms，点数 4–64，不透明度 0–100%，颜色 #RRGGBB |
| `option.icon_mode` | `off`（视频默认）、`dim`（播放器压暗）或 `custom`（新导入的 HTML 默认由壁纸避让） |
| `option.sync_displays` | HTML 专用，`true` 开启跨屏联动，新导入时为 `true` |
| `settings.json → last_playback` | 按目标记住壁纸 ID 和本次静音选择。镜像模式由主屏负责声音 |

### 从预览到播放器

1. 选择壁纸后，Vue 将声明默认值与已保存的取值合并，创建独立的编辑草稿。旧版缺少的字段取默认值。重置会把草稿恢复到默认效果。
2. 调整滑块只改变预览。右侧详情与窄窗口抽屉共享草稿，切换布局不会丢失改动。另选壁纸或离开页面前可确认是否放弃。
3. 点 **保存效果**，或带着改动点 **应用**，Pinia 的 `saveStyle` 调用 Rust 的 `set_wallpaper_options`。后端在写锁内按 ID 重新读取配置，确认入口仍与草稿的 `expectedEntry` 一致，再校验参数并用同目录临时文件替换 `config.json`。如果 Agent 已替换源码，旧草稿无法给新页面授权。
4. 保存成功后，主窗口通过 `wallitor:options` 通知播放同一版本壁纸的播放器。各屏共享视觉参数，保留各自的本次静音选择。页面不用重载即可接收新值。

指针位置、自绘拖尾、由壁纸避让和跨屏联动都由用户在本机授权，不能通过 `wallitor-properties` 开启。导出时包内不保留这些授权，本机设置不变。分享包按新导入规则获取默认值。用 CLI `update` 或工坊更新替换源码后，需确认新代码可信再重新开启。请勿直接覆盖库内文件。Wallitor 在重新读取文档或检查权限时才会核对内容摘要。

## HTML runtime API

For Wallitor 1.4.0 and later, see the [read-only `window.wallitor` API](html-api.md) and [TypeScript declarations](../skills/wallitor/wallitor.d.ts). Rust samples optional data only when a page reads or subscribes to it. New imports enable the optional keys declared in the HTML entry file. Turn off individual items or revoke them all under **Personalize → Data permissions**. Changes take effect immediately. The asset helper and events below retain their existing behavior. In particular, `wallitor:params` includes unsaved preview edits, while `window.wallitor.get('params')` reads the saved values merged with defaults.

Choose **HTML folder** to copy a project rooted at `index.html`. A single-file import copies only the selected HTML. Keep CSS, scripts, images and fonts inside the project. Use relative references such as `<link rel="stylesheet" href="./style.css">` and `<script src="./comet.js" defer></script>`. See [CLI usage and file limits](agent.md) and [package format](wallpaper-package.md).

Rust checks the entry, file paths, sizes and encodings and sends the project in one binary IPC response. The preview and player create object URLs inside a sandboxed iframe with scripts enabled and an opaque origin. CSS links, CSS `url()` references, images, script tags and relative ES module imports with literal paths are resolved locally. For a resource chosen at runtime, use `window.wallitorAsset('./images/sky.webp')` to obtain its object URL. Avoid computed module paths and `import.meta.url` as the scripts run from blobs.

The frame's content security policy sets `connect-src 'none'`, so XHR, fetch, WebSocket and EventSource cannot load data, including local files. Bundle data in the script or embed it as JSON. Wallitor's own update check runs outside this frame. Only import trusted code. JavaScript can still consume CPU and memory.

Listen on `window` for these events. The [example script](../skills/wallitor/templates/comet/comet.js) shows how to render and clean up a custom trail.

| Event | Payload and lifetime |
| --- | --- |
| `wallitor:params` | `event.detail` holds the merged HTML parameter values on load and on change. |
| `wallitor:trail` | In **Drawn by wallpaper** mode the host sends the style object shown above. A null value ends the effect. |
| `wallitor:cursor` | For visible custom trails only. `{ x, y }` in the range 0–1 relative to the wallpaper, corrected for zoom. A null value clears the trail on leave, pause or disable. |
| `wallitor:layout` (1.3.4+) | A snapshot of `{ viewport, timeOrigin, occupiedAreas }` for **Adapt scene** or **Sync displays**. A null value clears the previous snapshot. |
| `wallitor:pause` and `wallitor:resume` | Suspend your own timers and reset elapsed-time calculations. Wallitor also pauses animation frame callbacks and running CSS animations. |

### Layout events

Use the full scene before the first event and whenever `detail` is null. Cache the latest snapshot. The host sends changes only and stops sampling while paused, leaving the last frame in place. Handle null even while paused so a change of permissions clears stale regions and timing.

```js
const local = {
  viewport: { x: 0, y: 0, width: 1, height: 1 },
  timeOrigin: 0,
  occupiedAreas: []
}
let layout = local
window.addEventListener('wallitor:layout', ({ detail }) => {
  layout = detail ?? local
})

// Map a normalized scene point to this page's CSS pixels.
function project(x, y) {
  const v = layout.viewport
  return [(x - v.x) / v.width * innerWidth, (y - v.y) / v.height * innerHeight]
}

function sceneSeconds(localSeconds) {
  return layout.timeOrigin > 0 ? Math.max(0, Date.now() - layout.timeOrigin) / 1000 : localSeconds
}
```

- **Sync displays** provides a normalized `viewport` within the virtual desktop, including gaps between screens. The origin is at the top left. Wallitor already accounts for zoom and its anchor. Use the positive Unix timestamp `timeOrigin` in milliseconds to share animation phase across screens. Each screen schedules its own frames and can catch up after a pause. Without sync, use the full viewport and a local clock.
- **Adapt scene** provides `occupiedAreas`, an array of approximate `{ x, y, width, height }` rectangles in **local** normalized coordinates. Multiply by the page dimensions directly, without calling `project`. Adjacent cells may merge. An empty array means no regions are available or shared. **Dim behind icons** runs entirely in the player and shares no regions with the page.

### Cursor sampling

Check **Personalize → Wallpaper properties → Pointer position** to use `window.wallitor.subscribe('cursor', callback)` with trails off or with a built-in trail. New HTML imports enable pointer position, display sync and icon avoidance by default. Existing wallpapers keep their settings. A visible **Drawn by wallpaper** trail also needs positions, so the switch shows as on and is locked until you change the style or set opacity to zero. Then the switch returns to its previous value.

The Windows sampler checks whether the pointer is over the desktop and routes local coordinates to the matching player at up to 30 samples per second. Presets render in the host. The preview uses its own pointer events. Neither clicks nor keystrokes reach the wallpaper. See the [cursor example](html-api.md#pointer-interaction-without-a-trail) and [canvas sizing guide](html-api.md#render-the-visible-area).

The built-in renderer uses a 640 × 384 canvas. One raw RGBA buffer takes 960 KiB. This excludes browser and GPU overhead. A custom script controls its own drawing cost. Limit particle count and resolution, and stop requesting frames once the last particle expires.
