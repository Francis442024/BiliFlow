# BiliFlow 求助：主界面 Mica / 圆角 / 阴影全部失效

> 这是给外部模型/开发者看的独立问题说明书。**只关注主界面窗口的 chrome**，播放页的效果请忽略（那边已经调好了，与本问题无关）。

---

## 0. 一句话问题

一个 **Electron 33.4.11 / Windows 11（build 26300）** 的深色桌面应用，主界面窗口：

1. **看不到 Mica**（背景不透壁纸，Word 同机能透）
2. **窗口没有 Win11 圆角**
3. **窗口没有阴影**
4. 进一次**视频全屏**再退出后，原本（哪怕有一点）Mica 也**彻底丢失**，之后无论怎么窗口化都不回来

窗口是自定义无边框（`titleBarStyle: 'hidden'` + `titleBarOverlay`）、深色 UI、零构建（原生 HTML/CSS/JS）。

---

## 1. 环境

| 项 | 值 |
|---|---|
| Electron | **33.4.11**（`@electron/packager` 打包 win32 x64） |
| Node | 22.23.4 |
| 系统 | **Windows 11 build 26300**（DisplayVersion `26H2`，`ProductName` 仍显示 `Windows 10 Home China`，微软历史遗留，不影响） |
| 打包方式 | 只替换 `resources/app.asar`（不重打 exe） |
| 项目 | 深色主题 B 站桌面客户端，无框架、无构建 |

**同机对照**：Microsoft Word 在这个系统上**最大化时能看到壁纸纹理**（用户提供的截图可证），所以系统 Mica 本身是好的。

---

## 2. 当前窗口配置（`electron/main.js`）

```js
function materialKind() {
  const m = store.settings.micaMode;
  if (m === 'mica') return 'mica';
  if (m === 'acrylic') return 'acrylic';
  return 'tabbed'; // 默认：Mica Alt（DWMSBT_TABBEDWINDOW，着色更强）
}

function windowChrome() {
  const mica = Boolean(store.settings.mica) && supportsMica(); // Windows build >= 22000
  return {
    mica,
    backgroundColor: mica ? '#00000000' : '#151619',
    backgroundMaterial: mica ? materialKind() : 'none',
    titleBarOverlay: { color: 'rgba(0,0,0,0)', symbolColor: '#c9cdd3', height: 38 },
  };
}

win = new BrowserWindow({
  width: 1480,
  height: 940,
  minWidth: 1040,
  minHeight: 660,
  backgroundColor: chrome.backgroundColor,       // '#00000000'
  backgroundMaterial: chrome.backgroundMaterial, // 'tabbed'
  title: 'BiliFlow',
  icon: ...,
  titleBarStyle: 'hidden',
  thickFrame: true,          // 显式加的，无效果
  titleBarOverlay: chrome.titleBarOverlay,
  webPreferences: { preload, contextIsolation: true, nodeIntegration: false, sandbox: false, webSecurity: true, backgroundThrottling: false },
});

// 创建后又显式挂了一次（怕构造参数不生效）
if (chrome.mica) {
  win.setBackgroundMaterial('tabbed');
  win.setBackgroundColor('#00000000');
}
```

设置里 `micaMode: 'strong'`、`micaStrength: 80`，`mica` 开关默认开，`body.mica` class 确认已加上。

---

## 3. 当前关键 CSS（`src/styles.css`）

```css
/* 根层：html 透明，body 承担底色 */
html { background: transparent; }
body { margin:0; height:100%; background: #151619; color:#e3e5e7; overflow:hidden; }

/* Mica 开启时 */
body.mica { background: rgba(10, 11, 14, 0.012); }   /* 不是纯 transparent，想保住窗口背板 */
body.mica .titlebar { background: transparent; }
body.mica .shell    { background: transparent; }
body.mica .main     { background: transparent; }
/* 遮罩浓度由 --mica-veil 驱动，默认 80 → veil≈0.192 */
body.mica .sidebar { background: rgba(26,27,32, calc(var(--mica-veil,.55) * 1.0)); }
body.mica .topbar  { background: rgba(20,21,26, calc(var(--mica-veil,.55) * .76)); backdrop-filter: none; }
body.mica .content { background: rgba(12,13,16, calc(var(--mica-veil,.55) * .76)); }
```

顶栏与窗口按钮合并成一行：`.titlebar` 设 `display:none`，`.topbar` 高 54px、`-webkit-app-region: drag`，只有交互元素 `no-drag`。

---

## 4. 已经验证过的事实（可复现）

| 事实 | 怎么验证的 |
|---|---|
| 系统支持 Mica | 同机 Word 最大化可透壁纸 |
| **DOM 层没有遮挡** | 自带 `--diagmica` 脚本扫描所有「铺满视口且 backgroundColor alpha ≥ 0.99」的元素：**窗口化时只有 `#playerBg`（alpha=0，是播放器自己的模糊层，不是遮挡），验收项为空**；`html`/`body` 计算值分别为 `rgba(0,0,0,0)` / `rgba(10,11,14,0.012)` |
| `body.mica` 确实已加上 | `document.body.classList.contains('mica') === true` |
| 调用不报错 | `setBackgroundMaterial('tabbed')` / `'mica'` / `'acrylic'` 均无异常抛出 |
| Electron 33.4.11 的 API 支持这些值 | `electron.d.ts`：`backgroundMaterial?: ('auto'\|'none'\|'mica'\|'acrylic'\|'tabbed')` |
| 读不回材质状态 | 该版本**没有** `win.getBackgroundMaterial()`（返回 `undefined`） |
| 全屏丢失后重挂无效 | 退出全屏后 `setBackgroundMaterial('none')→'mica'`，在 80/420/1200ms 各调一次，并附加 1px `setBounds` 抖动 → 仍然没有材质 |

---

## 5. 已经尝试过、都无效的方案

1. `backgroundColor: '#00000000'` + `backgroundMaterial: 'mica'`（经典写法）→ 无 Mica
2. 换成 `'tabbed'`（Mica Alt，官方说对壁纸着色更强）→ 无肉眼变化
3. 把 `html` 从 `background: var(--bg)` 改成 `transparent`（原以为 html 遮挡）→ 仍无
4. `body.mica` 用 `rgba(10,11,14,0.012)` 而不是纯 transparent（试图让 DWM 认为窗口有内容）→ 圆角阴影仍无
5. 显式 `thickFrame: true` → 无变化
6. 显式在创建后二次调用 `setBackgroundMaterial` → 无变化
7. 退出全屏后强制重挂材质（含 none→mica 与窗口抖动）→ 全屏后仍丢失
8. 把 `titleBarOverlay.color` 从透明改成不透明 → 会盖住 Mica（更糟），已回退为透明

---

## 6. 我目前的怀疑（请重点核查）

1. **`titleBarStyle: 'hidden'` 在 Windows 上到底走的是哪条路径？**
   - 它是否等价于 `frame: false`？如果是，`thickFrame: true` 是否真的建出了 `WS_THICKFRAME`？
   - 如果窗口实际是 `WS_POPUP`，DWM 就不会给圆角/阴影——这可能同时解释"没圆角、没阴影"。
2. **`backgroundColor: '#00000000'`（全透明）是否让 DWM 判定窗口"没有内容"**，因此不画阴影/圆角，且全屏重建背板时失败？
3. **`backgroundMaterial` 与 `titleBarStyle: 'hidden'` 是否兼容**？有没有已知 issue："hidden titlebar 下 backgroundMaterial 不生效"？
4. **Electron 33.4.11 是否有 Windows 上 backgroundMaterial 的已知 bug**？升级到 34/35/36 能否解决？如果升，最小可用版本是哪个？
5. 是否必须 **`frame: true`（用系统标题栏）** 才能拿到 Win11 圆角+阴影+Mica？如果必须，有没有"保留自定义深色界面 + 系统边框"的组合方式？

---

## 7. 希望对方给出的东西

请针对 Electron 33 / Win11，给出：

1. **一份可以直接照抄的 `BrowserWindow` 配置**：要求同时满足——自定义无边框深色界面（保留右上角窗口按钮）、Win11 圆角、窗口阴影、背景 Mica 透壁纸。
2. 如果 `titleBarStyle: 'hidden'` 无法两全，**明确说明取舍**，并给出替代方案（例如 `frame:true` + 系统标题栏 + 深色主题怎么调）。
3. **全屏（`win.setFullScreen(true)`）后 Mica 丢失**的已知 workaround（除了重挂材质）。
4. 如果需要升级 Electron，说明推荐版本与理由。
5. 任何需要我补测的信息，用**具体命令/代码**说明怎么测（比如怎么读回 `DWMWA_SYSTEMBACKDROP_TYPE`、怎么确认窗口 style 位）。

---

## 8. 代码位置

| 内容 | 文件 |
|---|---|
| 窗口创建 / 材质 / 全屏 IPC / `--diagmica` 诊断 | `D:\FrancisQiao\项目\手机算法B站\Lite\electron\main.js` |
| 全部样式（Mica 相关在文件末尾与 `Mica 穿透修复` 段） | `...\Lite\src\styles.css` |
| 渲染逻辑（设置项 `micaMode` / `micaStrength`、`body.mica` class） | `...\Lite\src\app.js` |
| 设置默认值与落盘 | `...\Lite\electron\store.js` |
| 项目总交接文档 | `...\Lite\HANDOFF.md` |

---

## 9. 补充：诊断开关（可直接跑）

```bash
cd /d/SYSTEM/BiliVertical-Lite
env -u ELECTRON_RUN_AS_NODE ./BiliVerticalLite.exe --shot --play --diagmica --slow
```

`--diagmica` 会依次输出：窗口化遮挡层扫描、全屏遮挡层扫描、窗口状态（`isFullScreen`/`isMaximized`/`material`）、画面质量、退出全屏后的恢复情况。

> 注意：`capturePage` 只能截到网页层，**截不到系统 Mica 层**，所以 Mica 是否可见必须人眼看窗口，不能靠截图判断。

---

_整理时间：2026-12-12 21:50 · 请求方：Francis_
