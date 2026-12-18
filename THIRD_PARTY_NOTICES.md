# 第三方组件与来源

Quill 原创部分采用 MIT 许可。下列组件按各自许可分发，第三方代码没有被重新许可。构建可离线使用本地文件，应用不从外部 CDN 加载脚本。

## Papa Parse 5.7.2

- 用于处理 CSV 与粘贴的制表符数据。
- [GitHub 源码](https://github.com/mholt/PapaParse/tree/7fe53c8c46cf00f7b59db403af4f2a91eaa54dc4) · [该提交的许可](https://github.com/mholt/PapaParse/blob/7fe53c8c46cf00f7b59db403af4f2a91eaa54dc4/LICENSE) · [随附 MIT 全文](vendor/papaparse-LICENSE.txt)
- Copyright (c) 2015 Matthew Holt
- `vendor/papaparse.min.js` 取自 [npm 原始发布包](https://registry.npmjs.org/papaparse/-/papaparse-5.7.2.tgz)，保留上游文件内容与许可。打包时在文件外增加模块作用域。

## Fuse.js 7.5.0

- 仅在本机对照课程表头和字段别名，使用基本版模糊搜索。
- [GitHub 源码](https://github.com/krisk/Fuse/tree/457fe762c6418357896d78311f7def8c937a64f8) · [该提交的许可](https://github.com/krisk/Fuse/blob/457fe762c6418357896d78311f7def8c937a64f8/LICENSE) · [随附 Apache 2.0 全文](vendor/fuse.js-LICENSE.txt)
- Copyright (c) 2026 Kiro Risk. All Rights Reserved.
- `vendor/fuse.basic.min.cjs` 取自 [npm 原始发布包](https://registry.npmjs.org/fuse.js/-/fuse.js-7.5.0.tgz)，保留上游文件、版权头及许可。打包时在文件外增加模块作用域。该发布包未另附 NOTICE 文件。

两份 npm 压缩包按发布元数据中的 SHA-512 校验。随包许可与对应 GitHub 提交的许可文件逐字节一致。构建工具进一步校验本地组件及许可的 SHA-256。原始许可随源码归档，离线单页的「使用指南 → 开源许可」和桌面目录的 ThirdParty-LICENSES.txt 均含许可全文。

## Microsoft.Web.WebView2 1.0.4402.50

Windows 构建使用 [微软官方 NuGet 包](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.4402.50)。校验下载包后，仅提取下列组件并保留微软的原始许可文本。

- Microsoft.Web.WebView2.Core.dll
- Microsoft.Web.WebView2.WinForms.dll
- WebView2Loader.dll
- LICENSE.txt，在桌面发行物中命名为 WebView2-LICENSE.txt

系统的 .NET Framework 与 Edge WebView2 Runtime 未重新打包。如需要，可从[微软官网下载运行时](https://developer.microsoft.com/microsoft-edge/webview2/)。

## 构建与测试环境

Node.js 与 PowerShell 用于本地构建。Playwright 用于可选的界面测试。上述开发工具不分发到最终客户端。图标与示例为项目原创内容，未打包其他学校的标志、原始教务网页、学生课表或凭据。
