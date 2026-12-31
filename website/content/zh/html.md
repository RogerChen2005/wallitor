# 制作 HTML 壁纸

用一个 HTML 文件就能画出缓慢浮动的月亮。先在本地确认画面，再导入 Wallitor。要复用图片、字体或脚本时，可以把作品拆成一个文件夹。

## 画一轮月亮

把下面的内容以 UTF-8 编码保存为 `moon.html`。在浏览器里打开，应该能看到右上方的月亮上下浮动。拖动窗口边缘，月亮会按屏幕较短的一边调整大小。

```html
<!doctype html>
<meta charset="utf-8">
<style>
  body {
    margin: 0;
    height: 100vh;
    overflow: hidden;
    background: linear-gradient(#0a1233, #475987 75%, #132e54);
  }
  .moon {
    position: absolute;
    top: 22vh;
    right: 24vw;
    width: 14vmin;
    aspect-ratio: 1;
    border-radius: 50%;
    background: #ffedbb;
    box-shadow: 0 0 8vmin #ffd59788;
    animation: drift 8s ease-in-out infinite alternate;
  }
  @keyframes drift { to { transform: translateY(3vh) } }
</style>
<div class="moon"></div>
```

在 Wallitor 中打开 **添加壁纸 → 选择 HTML**，选中该文件，填写名称，点击 **添加到壁纸库**。打开 **动态预览**，检查月亮在横屏和竖屏布局下是否完整可见。

## 拆分本地资源

单文件模式只复制选中的 `.html` 或 `.htm` 文件，大小上限为 20 MiB。样式和脚本需要内联，图片可以用数据 URL 嵌入。

如果要为月亮添加星空照片，把作品整理成这样的目录。

```text
Moon/
  index.html
  style.css
  scene.js
  images/sky.webp
```

将样式移入 `style.css`，在入口文件中用相对路径加载资源。例如，把下面两行放在 `index.html` 的头部。

```html
<link rel="stylesheet" href="./style.css">
<script defer src="./scene.js"></script>
```

用 **添加壁纸 → HTML 文件夹** 选中整个 `Moon` 目录。单独选中 `index.html` 会漏掉其他资源。文本文件使用 UTF-8，入口必须放在根目录。

| 项目限制 | 上限 |
| --- | --- |
| 包含入口的文件总数 | 256 个 |
| 单个文件 / 全部文件 | 20 MiB / 50 MiB |
| 根目录下的嵌套深度 | 8 层 |

## 排查资源缺失

- 样式表里的 `url()` 相对于样式表自身。脚本要在运行时挑选图片，可用 `window.wallitorAsset('./images/sky.webp')` 获取项目内资源的地址。
- 沙盒会阻止 `fetch`、XHR 和 WebSocket，读取本地 JSON 也会失败。把静态数据写进 JS 模块，把依赖打包到项目内。隐藏项和 `node_modules` 会跳过。
- 壁纸库保留导入时的副本。修改源文件后，使用 [CLI 更新原条目](agent.md)，再重新应用。

下一步可以[给月亮添加颜色和尺寸控件](personalization.md)。
