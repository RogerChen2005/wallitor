# 添加个性化控件

让用户在 Wallitor 的 **个性化** 面板里调整颜色和大小。作者在 HTML 中声明控件和默认值，壁纸根据事件更新画面，Wallitor 负责保存用户的选择。

## 给月亮换颜色

在[月亮示例](html.md)的 `<div class="moon"></div>` 后追加以下代码。如果使用文件夹项目，把声明放在 `index.html` 中。保留 `id` 和 `type` 属性的引号。

```html
<script type="application/json" id="wallitor-properties">
{
  "tint": { "type": "color", "label": "月光颜色", "default": "#ffedbb" },
  "size": {
    "type": "range", "label": "月亮直径",
    "min": 6, "max": 32, "step": 1, "default": 14
  }
}
</script>
<script>
  const moon = document.querySelector('.moon')
  const controls = JSON.parse(
    document.getElementById('wallitor-properties').textContent
  )
  const defaults = Object.fromEntries(
    Object.entries(controls).map(([key, item]) => [key, item.default])
  )
  function paint(values) {
    const { tint, size } = { ...defaults, ...values }
    moon.style.background = tint
    moon.style.boxShadow = '0 0 8vmin ' + tint + '88'
    moon.style.width = size + 'vmin'
  }
  paint(defaults)
  window.addEventListener('wallitor:params', event => paint(event.detail))
</script>
```

导入修改后的作品，打开 **动态预览**，在 **个性化** 中把直径从 14 调到 24。月亮和光晕应随设置变化。每次事件都从默认值重新合并，重置参数时才不会残留上一次的颜色。

## 选择控件类型

每个控件都需要 `type`、非空的 `label` 和类型匹配的 `default`。标签最多 100 个字符。

| 类型 | 声明规则 |
| --- | --- |
| `range` | 数字滑块。默认范围为 0 到 100，步长为 1。默认值需在范围内 |
| `color` | 六位十六进制颜色，例如 `#ffedbb` |
| `toggle` | 布尔值 `true` 或 `false` |
| `select` | `options` 最多 64 个互不重复的非空字符串，默认值须在其中 |

每个页面最多一份声明，JSON 正文上限 64 KiB、最多 64 个键。键名用英文字母开头，后续可用英文字母、数字、下划线和连字符，总长最多 64 个字符。避开 `constructor` 和 `prototype`。

## 区分预览和保存

- `wallitor:params` 事件包含预览草稿。点击 **保存效果** 或 **应用** 后，Wallitor 把取值写到 `resource/<id>/config.json` 的 `option.params`。更新源码时保留键名，便于沿用兼容的取值。
- 从 1.4.0 起，[只读 API](api.md) 用 `get('params')` 读取已保存值和默认值。可选数据要在 `wallitor-api` 的 `uses` 中单独声明，新导入时默认开启，页面读取或订阅时才采样。壁纸参数控件无法更改这些权限。

## 指针交互与绘制尺寸

从 1.4.1 起，开启 **个性化 → 允许壁纸读取指针位置** 即可使用鼠标视差，拖尾可以关闭，也可以选用内置样式。选择 **由壁纸绘制** 且不透明度大于零时，指针开关会显示为开启并锁定。切换样式或把不透明度调到零后，开关恢复原值。若想停止位置共享，请确认独立开关也已关闭。

- 订阅 `cursor` 获取局部坐标，指针离开壁纸时可能收到 `null`。旧事件 `wallitor:cursor` 仍仅用于自绘拖尾。
- 订阅 `playback.viewport` 获取输出像素尺寸和缩放后局部场景的可见区域。不要将 `width`、`height` 再乘系统缩放或壁纸放大倍数。详见[画布和指针示例](api.md)。

## 运行时事件和资源

在文件夹项目中，`window.wallitorAsset('./images/sky.webp')` 返回项目内图片的对象 URL，可直接赋给 `image.src`。如果必须在运行时切换图片，先把所有候选图片放进项目。

在 `window` 上监听事件，从 `event.detail` 读取数据。

| 事件 | 壁纸如何响应 |
| --- | --- |
| `wallitor:trail` | 用户开启 **由壁纸绘制** 后，使用收到的颜色、持续时间等样式绘制拖尾。收到 `null` 时停止效果 |
| `wallitor:cursor` | 自绘拖尾时，将已经过缩放校正的 `{ x, y }` 分别乘以页面宽高。坐标取值为 0 到 1，原点在左上角。收到 `null` 时清除轨迹 |
| `wallitor:pause` / `wallitor:resume` | Wallitor 会暂停动画帧和运行中的 CSS 动画。自行停止和恢复独立定时器，恢复时重设上一帧时间 |

## 布局事件

从 1.3.4 起，用户开启 **跨屏联动** 或 **由壁纸避让** 后，页面可通过 `wallitor:layout` 接收布局。缓存最近一次数据。首次收到事件前使用完整场景，即使暂停中收到 `null` 也要恢复默认布局。

```js
const single = {
  viewport: { x: 0, y: 0, width: 1, height: 1 },
  timeOrigin: 0,
  occupiedAreas: []
}
let layout = single
window.addEventListener('wallitor:layout', ({ detail }) => {
  layout = detail ?? single
})

function scenePoint(x, y) {
  const v = layout.viewport
  return {
    x: (x - v.x) * innerWidth / v.width,
    y: (y - v.y) * innerHeight / v.height
  }
}

function sceneSeconds(localSeconds) {
  const start = layout.timeOrigin
  return start > 0 ? Math.max(0, Date.now() - start) / 1000 : localSeconds
}
```

- **跨屏联动** 的 `viewport` 表示当前屏幕在完整场景中的归一化视口。例如，`scenePoint(0.5, 0.5)` 把场景中心映射到本页的 CSS 像素坐标。`timeOrigin` 是各屏共享的 Unix 毫秒时间戳，为 0 时改用本地动画秒数。
- **由壁纸避让** 的 `occupiedAreas` 已经是本页的归一化矩形。将 `x`、`width` 乘以 `innerWidth`，将 `y`、`height` 乘以 `innerHeight`，跳过 `scenePoint`。相邻区域可能合并，空数组表示当前没有可用区域。
