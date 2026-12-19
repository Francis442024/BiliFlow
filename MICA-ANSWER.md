# MICA-ISSUE 答复：根因是 Electron 33 最大化/全屏后丢失 DWM 背板，升级到 41 即可

> 对 `MICA-ISSUE.md` 第 7 节五项请求的答复。结论都来自本机实测（Win11 26300.9974 / 26H2），
> 实验脚本与截图在 `scripts/mica-lab/`。**应用源码本次没有改动。**

## 结论

| 现象 | 根因 | 是否修复 |
|---|---|---|
| 窗口化看不到 Mica / 圆角 | 配置本身有效。材质是「壁纸主色调的暗色渐变」，不是壁纸图案；主界面刚启动时其实有 | 不是 bug |
| 最大化后纯黑、直角 | Electron 33.4.11 在窗口最大化时不显示系统背板 | 升级后消失 |
| **最大化→还原、全屏→退出后，材质和圆角永久丢失** | Electron 33.4.11 的缺陷：窗口状态一变，DWM 背板和圆角状态被清掉，之后任何 Electron API 都恢复不了 | 升级后消失 |
| 无阴影 | 与上面同源（DWM 窗口框架状态丢失）；阴影本身未做严格的像素验证 | 随之恢复 |

主界面「一直没有 Mica」的真实过程：启动时材质是在的 → 窗口最大化（或拖到屏幕顶边贴靠、进全屏）后变黑 → 还原后仍是黑的 → 之后一直黑。

## 实测数据

**同一个 `BrowserWindow` 配置（现状配置），两个 Electron 版本的对比：**

| 步骤 | 33.4.11 | 41.2.1 |
|---|---|---|
| 刚启动（窗口化） | 材质 + 圆角 ✔ | 材质 + 圆角 ✔ |
| 最大化 | 纯黑 ✘ | 材质保留 ✔（即 Word 最大化的那种观感） |
| 最大化 → 还原 | 纯黑、直角 ✘ | 材质 + 圆角 ✔ |
| 全屏 → 退出 | 纯黑、直角 ✘ | 材质 + 圆角 ✔ |

**Electron 33 丢失后尝试过的恢复手段（全部无效）：**
`setBackgroundMaterial('none'→'mica'/'tabbed'/'acrylic')`、`setBackgroundColor` 不透明↔透明、1px 抖动、隐藏再显示、`setResizable`/`setMaximizable`/`setMinimizable`/`setMovable` 开关、`setTitleBarOverlay` 重设、`nativeTheme.themeSource` 切换。把窗口用 `setBounds` 铺满工作区（伪最大化）同样是黑的。

**各配置在新窗口里的表现（Electron 33）：**

| 配置 | 材质 | 圆角 |
|---|---|---|
| `titleBarStyle:'hidden'` + `#00000000` + `tabbed`（现状） | ✔ | ✔ |
| 同上，材质用 `mica` | ✔（更浅） | ✔ |
| `frame:false` + `transparent:true` + `tabbed` | ✔ | ✔ |
| 现状 + `transparent:true` | ✘ | ✘ |
| `#00000000`，不挂材质 | ✘（黑） | ✘ |
| 不透明背板 `#151619` | ✘ | ✘ |
| 系统默认标题栏、不挂材质 | ✘（白） | ✔ |

## 对第 7 节五项请求的答复

### 1. 可直接照抄的 BrowserWindow 配置

**现状配置就是对的，不用改。** `scripts/mica-lab/shots/real-app-e41-windowed.png` 是真实应用在 Electron 41 下的系统级截图（材质 + 圆角 + 右上角窗口按钮都在）。

```js
new BrowserWindow({
  backgroundColor: '#00000000',
  backgroundMaterial: 'tabbed',          // mica | acrylic | tabbed
  titleBarStyle: 'hidden',
  thickFrame: true,
  titleBarOverlay: { color: 'rgba(0,0,0,0)', symbolColor: '#c9cdd3', height: 38 },
  webPreferences: { /* 现有配置 */ },
});
```

注意：
- **不要加 `transparent: true`**，加了材质和圆角都没了。
- 背板保持全透明 `#00000000`，网页层用半透明底色控制浓度（现有做法正确）。
- 想要「看得见壁纸」的效果，材质选 `acrylic`（实时磨砂，真正透出后面的内容）；`mica` / `tabbed` 只取壁纸色调。

### 2. 是否必须 `frame: true`

不需要。`titleBarStyle:'hidden'` 在 Windows 上保留了 `WS_THICKFRAME`，圆角、材质和自定义顶栏可以兼得。

### 3. 全屏后丢失的 workaround

在 Electron 33 上**没有找到可行的 workaround**，所以直接升级。升级后 `setFullScreen` 进出正常，不再需要恢复逻辑。

### 4. 是否升级、升到哪个版本

**建议升级到 Electron 41.2.1。**
- 本机实测：真实应用源码在 41.2.1 下启动、最大化、全屏往返都正常，无报错。
- 34–40 没有测，不保证中间某个版本就已经修好。
- 本机 `~/AppData/Local/electron/Cache/` 里已有 `electron-v41.2.1-win32-x64.zip`，重新打包不需要再下载。

升级时要同步改的代码（`electron/main.js`）：
- `reapplyMaterial()` 和 `window:material` 里恢复时写死了 `'mica'`，会把用户选的 `tabbed` 覆盖掉。升级后应删除 `reapplyMaterial` 及其在 `leave-full-screen` / `restore` / `window:fullscreen` 里的调用。
- `webContents.on('console-message', (e, level, message, line, sourceId) => ...)` 用的是旧参数形式，新版本会提示弃用，建议改成读取事件对象的属性。
- 只替换 `app.asar` 不够，这次要重新生成 exe 并一起部署到 `D:/SYSTEM/BiliVertical-Lite`。

### 5. 补测方法

读回窗口状态（样式位 + DWM 属性），在普通 PowerShell 窗口运行：

```powershell
powershell -ExecutionPolicy Bypass -File Lite\scripts\dwm-probe.ps1 -Watch
```

然后对主窗口做最大化 → 还原、全屏 → 退出，看输出变化：
- `backdrop(38)`：`2`=mica，`3`=acrylic，`4`=tabbed（Mica Alt），`1`=none
- `corner(39)`：`0`=默认，`1`=不圆角，`2`=圆角
- `WS_THICKFRAME` 应为 `True`

重跑对照实验（会在屏幕上弹测试窗口，运行期间不要操作鼠标键盘）：

```bash
cd /d/FrancisQiao/项目/手机算法B站/Lite/scripts/mica-lab
node driver2.js SEQ            # 现版本：最大化/全屏往返
EXE=<另一个 electron.exe 的路径> node driver2.js SEQ   # 对比新版本
LAB=<本目录的 real 路径> node driver2.js X             # 用当前 Electron 加载真实应用
node driver.js A_cur E_hidden_mica D_frameless G_cur_transparent   # 各配置对照
```

## 实验说明

- 截图用的是 `desktopCapturer` 的屏幕截图（系统合成后的画面），不是 `capturePage`，所以能看到材质和圆角。
- 测试窗口必须排在最前面才截得到；被别的窗口挡住的那几次截图已作废，不列入结论。
- 阴影没有做像素级验证，只确认了圆角和材质随升级恢复。
