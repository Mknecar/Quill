# 构建与交付

## 单页和安装包

- Node.js 22.15 或更新版本负责内联网页、生成脚本哈希和执行测试。主程序不依赖 npm 包。
- 桌面构建使用 Windows 10/11 x64、.NET Framework 4.8 和 PowerShell 7。首次构建会下载固定版本的微软 SDK 并比对 SHA-256。可用 `-SdkPackage` 传入已缓存的同一官方 NuGet 包。
- 仅构建时运行 `pwsh -NoProfile -File ./scripts/build.ps1`。完整验证使用下面的命令。每次构建都创建独立的编译目录，方便在失败时复查。

```powershell
pwsh -NoProfile -File ./scripts/verify.ps1
```

若环境提供 Playwright 及本机 Edge，可加 `-Browser`。也可在单独的开发环境安装测试依赖后执行下面的命令。`EDGE_PATH` 可以指定浏览器可执行文件，缺少 Edge 时需要可用的 Playwright Chromium。

```sh
npm install --no-save --package-lock=false playwright
node scripts/bundle.cjs
node tests/ui.cjs
node tests/school-ui.cjs
node tests/radar-ui.cjs
node tests/watch-ui.cjs
node tests/watch-browser.cjs
```

页面测试在离线环境使用虚构数据。教务网址由浏览器测试路由返回本地合成表格。该测试不验证真实教务站点、认证方式、登录跳转或特定学生的选课资格。

Windows 验证先以本机模拟表格测试隔离浏览环境、默认拒绝、逐站授权、页面切换和撤销，随后调用成品的 `--self-test`。程序在新的临时目录创建安装目标、测试快捷方式和 WebView2 测试用户环境，检查启动、升级、文件占用保护、卸载和无关文件保留。自检跳过实际用户卸载注册表和真实桌面。临时验证结果位于 `build/qa-*`，不应放进发行物。正常安装时会写入当前用户的卸载信息，卸载时只处理应用清单内文件和对应的快捷方式。

### 余量雷达验收

- 运行 `node --test tests/radar.test.cjs tests/watch-link.test.cjs` 核对冲突、人数、重复项和来源行号。浏览器用例覆盖四种宽度、关注顺序、再次读表、同源框架、授权撤销、错误页面、验证码、按钮范围和查询超时。
- Windows 端在临时 WebView2 中拦截所有页面请求，用虚构表格分别检查前台定位、整行重绘、输入暂停、收起停止和跨页失效。定时测试关闭域名解析，测试中注入前后台状态，使用本地模拟页面和真实计时器，验证双行表头、前后台切换、验证码期间暂停、名单 429 与 Retry-After、500 退避、恢复后的重绘、503 延长冷却和手动停止。来源不明的错误应停止，不能直接重放请求。校方数据不参与测试。
- `scripts/check-access.ps1` 强制用 `QUILL_SILENT_TEST` 编译隔离宿主，并在启动前检查静音标志和系统提示入口。只累计模拟提示次数。测试应覆盖同一余量重绘不重播、无关班次切换不补响、满员后重新放位。不要用正式程序做响铃压力测试。
- 验收真实兼容性时，请在获授权且学校允许的范围内进行。测试没有覆盖真实高峰负载、全部教务系统或任何实际选退课。表格、登录态、原始截图与调试日志不得加入发行物。

### 交互设计参考

- [Coursicle](https://www.coursicle.com/blog/how-to-get-into-a-class-thats-full-during-class-registration-in-college/) 的班次放位提醒和 [SJTU Monitor](https://github.com/tombirdQAQ/sjtu-monitor) 的人数变化监测，启发了从满员到有位的独立提示和同班不重复响铃。
- [Boise State Schedule Builder](https://www.boisestate.edu/registrar/schedule-builder/) 的偏好与固定班次、[UC San Diego Class Planner](https://classplanner.apps.ucsd.edu/) 的筛选及更新时间，启发了首选顺序、只看关注、两次读表的时间和冲突提示。

这些产品用于比较交互，Quill 独立实现相关功能。没有引入其源代码、商标图形或在线服务。依赖与许可见[第三方说明](../THIRD_PARTY_NOTICES.md)。

## 版本更新

1. 对齐 `package.json`、`native/common.cs` 中的程序集版本与界面版本、`web/app.js`、安装使用说明、构建脚本、验证脚本和 README。
2. 在独立目录执行计算测试、交互测试和安装包自检。若支持实际教务读取，另由有权限的本人检查学校当前页面。
3. 清点源码清单、第三方依赖及许可证哈希、许可、用户数据目录和压缩包内容。确认示例为虚构数据，截图不含真实资料。不要分发整个开发目录。`scripts/source.ps1` 根据白名单生成源码归档，不包含 Git 历史、SDK、临时文件、个人导出或成品。
4. 校验安装包内嵌的便携压缩包与单页内容。生成 SHA-256 清单。若需要代码签名，请先使用自己的合法证书完成签名再计算最终校验值。
5. 交付文件位于 `dist`。脚本只构建和验证本机文件，无远端写入或定时发布步骤。

## 升级与卸载

退出程序后再次运行安装包即可更新。安装器会检查应用标记、占用和文件清单，遇到其他来源的非空目录会停止。安装阶段的文件变更会先暂存旧文件，发生写入错误时尝试还原。若用户关闭程序后立即更新，安装器会对共享冲突进行短时重试。

通过 Windows 的「已安装的应用」或安装目录下的 `QuillSetup.exe` 卸载。卸载会使用临时副本，保留本机课程资料和用户手动导出的文件。便携程序不注册卸载项，退出后可单独移走解压目录。
