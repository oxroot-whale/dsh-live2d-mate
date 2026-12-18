# dsh-live2d-mate

<img src="icon.svg" width="72" height="72" alt="Live2D Mate 图标" align="right" />

一个支持自定义 Live2D 模型的 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）Web GUI 桌宠插件。

[English](README.md) | 中文

![插画：悬浮在 DSH 聊天界面上的 Live2D 桌宠](docs/preview.svg)

## 功能

- **开箱即用**：内置 Live2D 官方示例模型 Mark-kun，安装后直接出现在 DSH Web 界面右下角，无需任何配置。
- **自定义 Live2D 模型**：在桌宠设置面板中导入 Cubism 3/4 模型文件夹或 `.zip`（`.model3.json`），可随时切换、删除。模型文件保存在浏览器 IndexedDB 中，不会上传。
- **真正的桌宠互动**：可拖动位置、点击/轻触播放动作与表情、视线跟随光标，并可调整大小、不透明度与对话气泡。
- **感知 DSH 会话状态**：当前会话运行、等待确认、未读的完成/失败以及轮次结束时，桌宠会用短气泡回应；该行为可关闭。
- **主题与语言适配**：样式全部使用 DSH 主题 token，适配浅色/深色主题；界面跟随 DSH 语言（内置中英文文案，其他语言回退英文）。
- **自包含、重隐私**：不注册 Host 路由、工具或服务，不做遥测，也不发起外部网络请求；渲染完全在浏览器内完成。

## 环境要求

- DSH `^0.3.0-rc.4`（已在 `0.3.0-rc.4` 上验证）的 **Web GUI**。
- 支持 WebGL、Pointer Events、IndexedDB 与 `color-mix()` 的现代浏览器（当前 Chrome/Edge、Firefox、Safari；Electron 版 DSH 同样具备）。
- 自定义模型必须是 **Cubism 3/4** 模型，包含 `.model3.json` 配置文件；不支持旧版 Cubism 2 的 `.model.json`。

## 安装

### 从插件页面安装

1. 打开 **插件** → **添加插件**（英文界面为 **Plugins** → **Add plugin**）。
2. 填入仓库地址 `https://github.com/oxroot-whale/dsh-live2d-mate`，或本地 checkout 的绝对路径。
3. 安装后确认 `dsh-live2d-mate` 组合包及其 `live2d-mate` 行已启用。
4. 桌宠会出现在右下角。如果页面原本已打开而没有出现，刷新页面即可。

### 从命令行安装

```sh
dsh plugin --profile web add github:oxroot-whale/dsh-live2d-mate
```

如果你的 profile 不叫 `web`，请替换 `web`。安装本地 checkout 时，把 GitHub 地址换成目录路径：

```sh
dsh plugin --profile web add /path/to/dsh-live2d-mate
```

仓库已提交构建好的浏览器产物 `lib/client.js`，因此安装时不会执行构建脚本，也不需要批准安装脚本。卸载：

```sh
dsh plugin --profile web remove dsh-live2d-mate
```

也可以在 **插件** 页面停用或移除。

## 使用说明

- **互动**：点击或轻触桌宠（聚焦时按 <kbd>Enter</kbd>/<kbd>空格</kbd>）会播放动作/表情并显示一句台词；按住拖动可移动位置；聚焦时也可用方向键微调位置。
- **打开设置**：点击桌宠右上角的设置按钮（**打开桌宠设置** / **Open pet settings**）。宽屏下设置面板会停在桌宠旁边，调大小/不透明度时桌宠保持可见；窄屏下设置面板停靠在顶部，桌宠预览移到下方。
  - **模型**：选择内置模型或已导入模型；使用 **导入文件夹** / **导入 ZIP**；也可以把 `.zip` 直接拖到设置面板任意位置。自定义模型可删除（第二次点击确认）。
  - **外观与行为**：大小、不透明度、对话气泡、视线跟随、回应 DSH 会话状态。
  - **位置**：**恢复默认位置** 或 **隐藏桌宠**。隐藏后角落里会留下一个小的 **Live2D 桌宠** 胶囊按钮，点击即可恢复。
  - **关于**：隐私说明与模型版权信息。
- **DSH 状态气泡**：当前会话思考中会显示“正在认真思考中…”；等待确认时提醒；未读的完成或失败轮次会显示完成/出错气泡。DSH 对当前正在查看的会话会隐藏未读与失败标记，因此正在查看的轮次停止运行时，桌宠显示中性的“这一轮结束啦～”，不会误报成功。如果希望安静一些，可关闭 **回应 DSH 会话状态**。
- **数据存放位置**：设置（位置、大小、不透明度、选中模型、开关）保存在 `localStorage`；自定义模型及文件保存在 **IndexedDB** 的 `dsh-live2d-mate` 数据库。数据不会上传，也不会跨浏览器或设备同步。如果浏览器拒绝保存设置，设置面板会给出提示，而不是静默丢失修改。

## 自定义模型

模型文件夹或 ZIP 中需要包含一个 `.model3.json` 配置文件以及它引用的所有文件。典型结构：

```text
MyModel/
├── MyModel.model3.json      # 必需，Cubism 3/4 配置
├── MyModel.moc3             # 必需
├── MyModel.2048/
│   └── texture_00.png       # 必需（一张或多张）
├── MyModel.physics3.json    # 可选
├── MyModel.pose3.json       # 可选
├── expressions/             # 可选
│   └── happy.exp3.json
└── motions/                 # 可选
    └── idle.motion3.json
```

导入时会：

- 查找 `.model3.json`（存在多个候选时自动选择可用的那个），校验 moc 与纹理是否存在；遇到旧版 `.model.json` 会给出明确提示；
- 只保留模型配置实际引用的文件，剔除无关文件；
- 把所有路径规范化为安全的 ASCII 相对路径并重写配置引用，因此带空格或中文的文件夹名也能使用；
- 缺少可选文件（physics、pose、表情、动作等）时跳过该引用，在导入结果中提示跳过的数量，同时改写配置；
- ZIP 解压后超过 80 MB 会被拒绝并给出可读错误；文件夹导入仅受浏览器存储配额限制。

自定义模型保存在当前站点来源与当前浏览器配置的 IndexedDB 中，不会复制进 DSH 安装目录或 profile，也不会同步到其他浏览器/设备。删除模型会从 IndexedDB 移除其文件；清除站点数据或使用隐私窗口也会导致模型丢失。浏览器存储配额与 WebGL 内存限制同样适用，超大或纹理过多的模型可能保存或渲染失败。

请只导入你有权使用的模型。默认的 Mark-kun 模型依据 Live2D 示例数据条款内置（见下文）；自定义模型的授权由你自行负责。

## 与 DSH 的集成方式

- Host 端是空的 `apply()`；插件不注册任何 DSH 工具、命令、路由或服务，也不发起网络请求。
- 浏览器端只在声明式 `shell.overlay` 插槽注册一个条目，使用 DSH 的 locale 服务提供文案、使用主题 token 提供配色。
- 会话状态感知是可选的：当 `sessions.list` 与 `uiSession.sessionStatus` 服务存在时观察它们；缺少这些服务的组合仍可运行桌宠，只是保持待机状态。
- 停用或移除组合包会移除浮层并停止渲染引擎与订阅；已保存的设置和自定义模型仍留在浏览器存储中，直到手动清除。

## 已知限制

- **不支持 Cubism 2**：只能渲染 Cubism 3/4 的 `.model3.json` 模型。
- **它是页面内的桌宠**：桌宠浮在 DSH Web 界面内部，不是原生系统桌面窗口，不会显示在其他应用之上。
- **模型能力因模型而异**：动作、表情、点击区域都取决于模型本身。没有动作组的模型仍可加载和拖动，但点击只会显示台词气泡。
- **没有音频与口型同步**：未实现动作音效与麦克风口型同步。
- **数据存在浏览器本地**：不跨设备同步；清除站点数据会丢失自定义模型；部分浏览器的隐私窗口会禁用 IndexedDB。
- **与 DSH 版本耦合**：组合包面向 `^0.3.0-rc.4`；未来的 DSH 版本可能需要更新客户端 bundle 或插槽用法。
- **示例素材条款**：Mark-kun 必须按 Live2D 的示例数据条款使用，详见下文与 `THIRD_PARTY_NOTICES.md`。

## 开发

```sh
npm install          # 安装 esbuild、pixi.js、pixi-live2d-display、fflate
npm test             # 先构建，再运行 Node 测试（引擎、存储、状态、语言、模型导入、包校验）
npm run build        # 生成 vendor 包装与内嵌模型，打包 lib/client.js
npm run check        # 等同于 npm test
npm pack --dry-run   # 查看发布文件清单
```

源码结构：

| 路径 | 作用 |
|---|---|
| `src/client/index.js` | 浏览器入口：注册词典、会话状态源与浮层插槽 |
| `src/client/PetOverlay.jsx` | 桌宠浮层、互动、气泡与设置面板 |
| `src/client/engine.js` | PixiJS + `pixi-live2d-display`（Cubism 4）渲染引擎 |
| `src/client/model-import.js` | 文件夹/ZIP 导入、模型校验与安全路径规范化 |
| `src/client/storage.js` | 设置（`localStorage`）与模型库（`IndexedDB`） |
| `src/client/mood.js` | 会话状态 → 桌宠情绪推导 |
| `src/client/panel-layout.js` | 设置面板位置与气泡视口避让计算 |
| `src/client/styles.js` | 基于主题 token 的组件样式 |
| `assets/models/mark/` | 内置 Mark-kun 模型与版权说明 |
| `vendor/live2dcubismcore.min.js` | 未改动的 Live2D Cubism Core，构建时包装 |
| `scripts/build.mjs` | 生成 `src/generated/` 并构建 `lib/client.js` |
| `lib/client.js` | 提交到仓库的浏览器产物，供 DSH 与 Git 安装直接使用 |

`lib/client.js` 会提交到仓库，因此从 Git 安装时无需执行构建脚本。修改客户端源码后请运行 `npm run build` 并一起提交更新后的 `lib/client.js`。`assets/` 与 `vendor/` 是构建输入；只要 `lib/client.js` 存在，运行时不需要它们。

## 常见问题

- **桌宠没有出现**：在 **插件** 页面确认 `live2d-mate` 行已启用，然后刷新页面；查看浏览器控制台是否有 `live2d-mate` 相关错误；确认页面可以使用 WebGL。
- **模型加载失败**：错误面板会显示底层信息。确认它是 Cubism 3/4 的 `.model3.json` 模型，且 moc 与纹理文件齐全；也可以重新压成 `.zip` 再导入。点击 **打开设置** 可切回内置模型。
- **导入提示浏览器存储不可用或已满**：允许站点存储、退出隐私窗口或清理空间；不同浏览器的配额不同。
- **没有状态气泡**：确认已开启 **回应 DSH 会话状态** 与 **显示对话气泡**，且 profile 包含 DSH 的会话状态服务（标准 Web profile 默认包含）。即使没有这些服务，桌宠仍可正常使用。
- **桌宠被隐藏了**：点击角落的 **Live2D 桌宠** 胶囊按钮恢复，或重新启用插件。

## 许可证与致谢

本插件源码与文档采用 [MIT License](LICENSE)。

第三方组件保留各自的许可证，详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)：

- **Live2D Cubism Core** © Live2D Inc. — 作为 Redistributable Code 依据 [Live2D Proprietary Software License Agreement](https://www.live2d.com/eula/live2d-proprietary-software-license-agreement_en.html) 内置。
- **Mark-kun 示例模型** © Live2D Inc. — 依据 [Live2D Free Material License Agreement](https://www.live2d.com/eula/live2d-free-material-license-agreement_en.html) 与 [Terms of Use for Live2D Cubism Sample Data](https://www.live2d.com/eula/live2d-sample-model-terms_en.html) 使用。使用 Mark-kun 时必须保留其卡通角色特质，不得改画成帅气或戏剧化的插画风格。
- **Cubism Web Framework**（内嵌于 `pixi-live2d-display` 的 Cubism 4 构建）— Live2D Open Software License。
- **pixi.js**、**pixi-live2d-display**、**fflate** — MIT 许可证。

> This content uses sample data owned and copyrighted by Live2D Inc. The sample data are utilized in accordance with terms and conditions set by Live2D Inc. This content itself is created at the author’s sole discretion.

本插件为社区作品，与 Live2D Inc. 或 DeepSeek 无关联，也未获得其背书。
