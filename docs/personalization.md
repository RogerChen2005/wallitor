# 壁纸个性化与 HTML 项目 / Wallpaper personalization

## 试用自绘拖尾

打开 **添加壁纸 → HTML 文件夹**，选中随程序提供的 [comet](../skills/wallitor/templates/comet) 目录。点击卡片，打开 **动态预览**，将 **鼠标拖尾** 切换到 **由壁纸绘制**。在预览内移动鼠标，或用测试按钮播放一段模拟轨迹。切换到内置效果时，页面会收到结束通知。视频只支持内置效果。

这个模板由三个文件组成。[index.html](../skills/wallitor/templates/comet/index.html) 声明天色和星数，[style.css](../skills/wallitor/templates/comet/style.css) 负责天空渐变，[comet.js](../skills/wallitor/templates/comet/comet.js) 接收位置、绘制星芒并清理过期的轨迹点。停止移动且最后一个点消失后，模板停止请求动画帧。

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

封面可选。目录项目的入口由 `info.entry_point` 指定，相对于 `res/`。更新项目时会先准备新目录，再把入口切换到 `project-<新编号>/index.html`。旧版单文件 HTML 与视频继续使用原有的 `res/<文件名>` 结构。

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
| `option.trail` | 模式 `off`、`light`、`stars`、`fireflies` 或 HTML 专用的 `custom`。持续时间 100–1500 ms，点数 4–64，不透明度 0–100%，颜色 #RRGGBB |
| `settings.json → last_playback` | 按目标记住壁纸 ID 和本次静音选择。镜像模式由主屏负责声音 |

### 从预览到播放器

1. 选择壁纸后，Vue 将声明默认值与已保存的取值合并，创建独立的编辑草稿。旧版缺少的字段取默认值。重置会把草稿恢复到默认效果。
2. 调整滑块只改变预览。右侧详情与窄窗口抽屉共享草稿，切换布局不会丢失改动。另选壁纸或离开页面前可确认是否放弃。
3. 点 **保存效果**，或带着改动点 **应用**，Pinia 的 `saveStyle` 调用 Rust 的 `set_wallpaper_options`。后端在写锁内按 ID 重新读取配置，校验字段范围和参数声明，写同目录临时文件，再替换 `config.json`。因而保存后即使应用到新屏幕失败，效果也已保存。
4. 保存成功后，主窗口通过 `wallitor:options` 通知使用该 ID 的播放器。各屏共享同一套视觉参数，保留不同的本次静音选择。页面不用重载即可接收新值。导入分享包后，自绘拖尾需要用户再次开启。

## HTML runtime API

Choose **HTML folder** to copy a project rooted at `index.html`. A single-file import copies only the selected HTML. Keep CSS, scripts, images and fonts inside the project. Use relative references such as `<link rel="stylesheet" href="./style.css">` and `<script src="./comet.js" defer></script>`. See [CLI usage and file limits](agent.md) and [package format](wallpaper-package.md).

Rust checks the entry, file paths, sizes and encodings and sends the project in one binary IPC response. The preview and player create object URLs inside a sandboxed iframe with scripts enabled and an opaque origin. CSS links, CSS `url()` references, images, script tags and relative ES module imports with literal paths are resolved locally. For a resource chosen at runtime, use `window.wallitorAsset('./images/sky.webp')` to obtain its object URL. Avoid computed module paths and `import.meta.url` as the scripts run from blobs.

The frame's content security policy sets `connect-src 'none'`, so XHR, fetch, WebSocket and EventSource cannot load data, including local files. Bundle data in the script or embed it as JSON. Wallitor's own update check runs outside this frame. Only import trusted code. JavaScript can still consume CPU and memory.

Listen on `window` for these events. The [example script](../skills/wallitor/templates/comet/comet.js) shows how to render and clean up a custom trail.

| Event | Payload and lifetime |
| --- | --- |
| `wallitor:params` | `event.detail` holds the merged HTML parameter values on load and on change. |
| `wallitor:trail` | In **Drawn by wallpaper** mode the host sends the style object shown above. A null value ends the effect. |
| `wallitor:cursor` | `{ x, y }` in the range 0–1 relative to the wallpaper, corrected for zoom. A null value clears the trail on leave, pause or disable. |
| `wallitor:pause` and `wallitor:resume` | Suspend your own timers and reset elapsed-time calculations. Wallitor also pauses animation frame callbacks and running CSS animations. |

Desktop sampling is opt-in per wallpaper. One Windows sampler checks whether the pointer is over the desktop, then routes coordinates to the matching player at up to 30 samples per second. The iframe receives positions through a per-document message channel only for custom trails. Presets render in the host. Preview input is confined to the preview rectangle. No click or keyboard events are forwarded to the wallpaper.

The built-in renderer uses a 640 × 384 canvas. One raw RGBA buffer takes 960 KiB. This excludes browser and GPU overhead. A custom script controls its own drawing cost. Limit particle count and resolution, and stop requesting frames once the last particle expires.
