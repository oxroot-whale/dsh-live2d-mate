# Mark-kun sample model

This directory holds the **Mark-kun** Live2D sample model that ships as the default desktop pet of `dsh-live2d-mate`. The files are redistributed **unmodified**: no model data, texture, settings, user data, display info, or motion file was edited, renamed, or stripped of notices.

## Source

- Repository: [Live2D/CubismWebSamples](https://github.com/Live2D/CubismWebSamples), branch `develop`
- Directory: [`Samples/Resources/Mark`](https://github.com/Live2D/CubismWebSamples/tree/develop/Samples/Resources/Mark)
- Raw base URL: `https://raw.githubusercontent.com/Live2D/CubismWebSamples/develop/Samples/Resources/Mark/` (append each relative path, e.g. [`Mark.model3.json`](https://raw.githubusercontent.com/Live2D/CubismWebSamples/develop/Samples/Resources/Mark/Mark.model3.json); Raw GitHub does not serve directory listings)
- Retrieved: 2026-12-18, from `develop` at commit `b1de66b0b1f1cb881d95fb6158622aeb6a2827bd`; the Mark directory was last changed in commit `b032ce27e111a228138b9363be408ff24bc7eaa6` ("Update to Cubism SDK for Web R4").
- Verified: each of the 12 files below (the model settings file plus the 11 files it references) matches the upstream Git blob SHA-1 and is byte-identical to the download.
- Only runtime files are vendored; the source `.cmo3`, `.can3`, and PSD files are not included.

## Copyright and required notice

Mark-kun sample data are owned and copyrighted by **Live2D Inc.** They are **not** covered by this repository's MIT license; that license applies only to the project's own code.

When using Live2D original characters, Live2D requires the following copyright notice. It is reproduced here in full and must be kept with any work that uses this model:

> This content uses sample data owned and copyrighted by Live2D Inc. The sample data are utilized in accordance with terms and conditions set by Live2D Inc. This content itself is created at the author’s sole discretion.

Live2D's sample-data terms also define a short form for places where the full notice cannot fit: “This content uses sample data owned and copyrighted by Live2D Inc.” This repository uses the full notice above.

## License and terms of use

Mark-kun is provided by Live2D Inc. under both of the following, and using these files means agreeing to both:

- [Free Material License Agreement](https://www.live2d.com/eula/live2d-free-material-license-agreement_en.html) (version 1.6, revised 2025-02-03)
- [Terms of Use for Live2D Cubism Sample Data](https://www.live2d.com/en/learn/sample/model-terms/) (also reachable at [live2d.com/eula/live2d-sample-model-terms_en.html](https://www.live2d.com/eula/live2d-sample-model-terms_en.html)), together with the [Mark-kun sample data page](https://www.live2d.com/en/learn/sample/mark/)

Read the official terms before using, modifying, or redistributing the model. The notes below are a summary, not a substitute for them.

### Mark-kun-specific condition

Live2D's Terms of Use for Live2D Original Characters include a condition specific to Mark-kun:

> When using this character, make use of his cartoon character nature. This character may not be redrawn as a handsome man or converted to a dramatized illustration style.

In plain terms: keep Mark-kun recognizably cartoonish; do not redraw or restyle this character as a handsome or dramatized illustration.

### Other key points

- **Required notice**: display the copyright notice above in works that use the character.
- **No standalone redistribution, no modification**: the Free Material License Agreement restricts redistributing the Material and modifying it except as expressly permitted, and prohibits removing or altering copyright, trademark, or proprietary notices. Do not redistribute the model data by itself.
- **Purpose of use**: general users and small-scale enterprises may use Live2D original characters for commercial and non-commercial purposes under the terms; other entities are limited to internal/supervision purposes unless separately permitted. Businesses above Live2D's revenue threshold must obtain a [Cubism SDK Release License](https://www.live2d.com/en/download/cubism-sdk/release-license/).
- **How this project uses Mark-kun**: `dsh-live2d-mate` bundles the files unchanged as the default built-in model and renders them with Live2D Cubism Core under Live2D's Proprietary Software License (see [`THIRD_PARTY_NOTICES.md`](../../../THIRD_PARTY_NOTICES.md)). The project does not redraw or modify the character. The plugin icon and detail preview illustration depict an original mascot created for this project; they are not Mark-kun and do not reproduce Mark-kun's textures or likeness.
- **Not MIT**: the files in this directory are excluded from the repository's MIT license. If you fork or redistribute this repository or package, keep this README and the copyright notice, and comply with Live2D's terms.

## Files

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| `Mark.model3.json` | 1,119 | `143b23ff339c01fd963d82c5bcc102aa0b4b11bd6baf4adeba4e84fde04ff6b6` |
| `Mark.moc3` | 124,736 | `f6351429bd3dd655ac95d1027e463ae415e99e2b1b43431a9662fcd316373e9e` |
| `Mark.2048/texture_00.png` | 465,924 | `2d1190a596f202423b005075e15816013544b456f78e029e18b5fde45329785c` |
| `Mark.physics3.json` | 2,198 | `6324414044835687b8bcc358a1add196e622b007115087b8ce512de28e7050df` |
| `Mark.userdata3.json` | 448 | `0999d1b734818f9990a7d435c0dcf1ec76353db4864fb0071b8fdaae478fb4b9` |
| `Mark.cdi3.json` | 2,590 | `f66a52b92b7e9aceca0a81e2ba21babce95a56adb7d86642bb256f56b71e0899` |
| `motions/mark_m01.motion3.json` | 28,711 | `0a8e5ecea2d7de5ccedd968ad8ebc7011a9ef39de8b3cac68a6f3e0131458748` |
| `motions/mark_m02.motion3.json` | 18,717 | `c292927418fb3f1af2ed7bfc8a5cf93d21e73ca425550c44ae3818bc1c095c19` |
| `motions/mark_m03.motion3.json` | 9,201 | `df2d18c1d0c0ec35068c2ec662665048ec0d9ba879ac42207e8b991af3c88c2b` |
| `motions/mark_m04.motion3.json` | 15,897 | `e191085176c05074f8762ce4a46c35a21d5a7fe8176af2a4dcf2e028fb37c018` |
| `motions/mark_m05.motion3.json` | 13,054 | `a681213b1c6f72eb97cd019d9571caec0d8520f32f7a8e45902c2ff6438e5d1e` |
| `motions/mark_m06.motion3.json` | 8,451 | `11189f96fd1505199a8442675f4538c401d73ac0c63679dfed6e744e6278c17d` |

Total: **691,046 bytes** across 12 files. `Mark.model3.json` references all 11 other files: `Mark.moc3`, `Mark.2048/texture_00.png`, `Mark.physics3.json`, `Mark.userdata3.json`, `Mark.cdi3.json`, and six motions (`motions/mark_m01.motion3.json` through `motions/mark_m06.motion3.json`).

## 中文说明

- **来源**：以上文件原样取自 Live2D 官方 [CubismWebSamples](https://github.com/Live2D/CubismWebSamples/tree/develop/Samples/Resources/Mark) 仓库的 `develop` 分支，未做任何修改。
- **版权**：Mark-kun 示例数据归 **Live2D Inc.** 所有并受版权保护，**不属于**本仓库 MIT 许可的范围。必须保留上方的指定版权声明（`This content uses sample data owned and copyrighted by Live2D Inc. ...`）。
- **许可**：使用须同时遵守 [Free Material License Agreement](https://www.live2d.com/eula/live2d-free-material-license-agreement_en.html) 与 [Terms of Use for Live2D Cubism Sample Data](https://www.live2d.com/en/learn/sample/model-terms/)（也可通过 [live2d.com/eula/live2d-sample-model-terms_en.html](https://www.live2d.com/eula/live2d-sample-model-terms_en.html) 访问）。
- **Mark-kun 使用限制**：须保持其卡通角色特质，**不得改画成帅气角色，也不得转换为戏剧化插画风格**；不得单独再分发或修改模型数据，不得移除版权、商标等声明。
- **本项目的用法**：仅将未修改的 Mark-kun 作为内置默认桌宠；插件图标与详情预览图描绘的是本项目原创的桌宠形象，并非 Mark-kun 贴图。
