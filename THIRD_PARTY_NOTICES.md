# Third-party notices

`dsh-live2d-mate` is distributed under the MIT License (see [`LICENSE`](LICENSE)) for its own source code. The bundled third-party software and sample assets listed below remain under their own licenses and terms; nothing in the MIT License grants rights to them beyond those terms.

| Component | Where used | License | Copyright / notice |
| --- | --- | --- | --- |
| Live2D Cubism Core | `vendor/live2dcubismcore.min.js`, embedded in the built client bundle | Live2D Proprietary Software License Agreement (Redistributable Code) | © 2019 Live2D Inc. |
| Cubism Web Framework (embedded via pixi-live2d-display `cubism4`) | Built client bundle | Live2D Open Software License Agreement | © Live2D Inc. |
| Mark-kun sample data | `assets/models/mark/`, default built-in model, embedded in the built client bundle | Free Material License Agreement + Terms of Use for Live2D Cubism Sample Data | © Live2D Inc. |
| pixi.js 6.5.10 | Built client bundle | MIT | © 2013-2017 Mathew Groves, Chad Engler |
| pixi-live2d-display 0.4.0 | Built client bundle (Cubism 4 build) | MIT | © 2020 Guan |
| fflate 0.8.4 | Built client bundle | MIT | © 2026 Arjun Barrett |

## Live2D Cubism Core

- File: `vendor/live2dcubismcore.min.js` (copied unmodified and embedded into the client build at build time).
- Header notice: `Live2D Cubism Core (C) 2019 Live2D Inc. All rights reserved.` — `This file is licensed pursuant to the license agreement below. This file corresponds to the "Redistributable Code" in the agreement.`
- License: [Live2D Proprietary Software License Agreement](https://www.live2d.com/eula/live2d-proprietary-software-license-agreement_en.html). Cubism Core is proprietary Live2D software, redistributed here unmodified as **Redistributable Code** under that agreement; its use and redistribution are governed by its terms.
- Business users: Live2D requires businesses whose annual gross revenue exceeds 10 million JPY to obtain a [Cubism SDK Release License](https://www.live2d.com/en/download/cubism-sdk/release-license/). Consult Live2D's terms for details.
- The Core runs locally in the browser. This plugin does not upload model files or pet data to a server.

## Mark-kun sample model

- Files: `assets/models/mark/` — 12 files, 691,046 bytes: `Mark.model3.json`, `Mark.moc3`, `Mark.2048/texture_00.png`, `Mark.physics3.json`, `Mark.userdata3.json`, `Mark.cdi3.json`, and `motions/mark_m01.motion3.json` through `motions/mark_m06.motion3.json`. They are taken unmodified from the official [Live2D/CubismWebSamples](https://github.com/Live2D/CubismWebSamples/tree/develop/Samples/Resources/Mark) `develop` branch. See [`assets/models/mark/README.md`](assets/models/mark/README.md) for the source, checksums, and full notices.
- Copyright: Mark-kun sample data are owned and copyrighted by **Live2D Inc.** They are **not** covered by this project's MIT license.
- Terms: [Free Material License Agreement](https://www.live2d.com/eula/live2d-free-material-license-agreement_en.html) and [Terms of Use for Live2D Cubism Sample Data](https://www.live2d.com/en/learn/sample/model-terms/) (also reachable at [live2d.com/eula/live2d-sample-model-terms_en.html](https://www.live2d.com/eula/live2d-sample-model-terms_en.html); see the [Mark-kun sample page](https://www.live2d.com/en/learn/sample/mark/) for the character's download page).
- Required copyright notice:

  > This content uses sample data owned and copyrighted by Live2D Inc. The sample data are utilized in accordance with terms and conditions set by Live2D Inc. This content itself is created at the author’s sole discretion.

- Mark-kun character condition (from Live2D's Terms of Use for Live2D Original Characters):

  > When using this character, make use of his cartoon character nature. This character may not be redrawn as a handsome man or converted to a dramatized illustration style.

- Do not modify the bundled model files; keep this notice and the model README with any redistribution. The plugin icon and detail preview illustration depict an original mascot created for this project; they are not Mark-kun and do not reproduce Mark-kun's textures or likeness.

## Live2D Cubism Web Framework (via pixi-live2d-display)

The `cubism4` build of `pixi-live2d-display` embeds a build of [guansss/CubismWebFramework](https://github.com/guansss/CubismWebFramework), a fork of the Cubism Web Framework from the Live2D Cubism SDK for Web. That framework code is licensed under the [Live2D Open Software License Agreement](https://www.live2d.com/eula/live2d-open-software-license-agreement_en.html). Live2D Cubism Core, listed separately above, is the proprietary runtime. The wrapper code of `pixi-live2d-display` itself is MIT.

## pixi.js 6.5.10

MIT License, Copyright (c) 2013-2017 Mathew Groves, Chad Engler. Source: <https://github.com/pixijs/pixi.js/tree/v6.5.10>.

## pixi-live2d-display 0.4.0

MIT License, Copyright (c) 2020 Guan. Source: <https://github.com/guansss/pixi-live2d-display>.

## fflate 0.8.4

MIT License, Copyright (c) 2026 Arjun Barrett. Source: <https://github.com/101arrowz/fflate>.

## MIT License text

The following MIT-licensed packages are bundled in the client build: pixi.js 6.5.10, pixi-live2d-display 0.4.0, and fflate 0.8.4.

```
MIT License

Copyright (c) 2013-2017 Mathew Groves, Chad Engler (pixi.js)
Copyright (c) 2020 Guan (pixi-live2d-display)
Copyright (c) 2026 Arjun Barrett (fflate)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## 中文摘要

- 本仓库自有代码采用 MIT 许可（见 `LICENSE`）。
- **Live2D Cubism Core**：版权归 Live2D Inc.，属 Live2D Proprietary Software License 下的 Redistributable Code，此处按原样内嵌，其使用与再分发受该协议约束；达到 Live2D 营收门槛的商业用户需另行取得 Cubism SDK Release License。
- **Mark-kun 示例数据**：版权归 Live2D Inc.，按 Free Material License Agreement 与 Terms of Use for Live2D Cubism Sample Data 使用；须保留上述完整版权声明；须保持卡通角色特质，不得改画成帅气角色或戏剧化插画风格；模型数据不适用本仓库 MIT 许可，不得修改或单独再分发。
- **pixi.js、pixi-live2d-display、fflate**：均为 MIT 许可；`pixi-live2d-display` 的 `cubism4` 构建内含的 Cubism Web Framework 适用 Live2D Open Software License。
- 插件图标与详情预览图描绘的是本项目原创的桌宠形象，并非 Mark-kun 贴图。
