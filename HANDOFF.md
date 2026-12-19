# BiliFlow · AI 开发交接文档

> 给接手的 AI（Qwen）和人类维护者。读完这份就能独立继续开发，不需要额外上下文。

---

## 1. 这是什么

**BiliFlow** —— 用**手机 App 推荐算法**刷 B 站的 Windows 桌面客户端。Electron + 原生 JS（无框架、无构建）。

核心差异点：推荐流走 `app.bilibili.com/x/v2/feed/index`（手机端接口），而不是网页版 `web-interface/rcmd`。所以刷到的内容调性和手机 App 一致。

---

## 2. 代码在哪

| 项 | 路径 |
|---|---|
| **项目根目录** | `D:\FrancisQiao\项目\手机算法B站\Lite` |
| 主进程 | `Lite\electron\main.js` |
| 接口层 | `Lite\electron\bili.js` |
| 预加载桥 | `Lite\electron\preload.js` |
| 本地状态 | `Lite\electron\store.js` |
| 页面结构 | `Lite\src\index.html` |
| 渲染逻辑 | `Lite\src\app.js`（约 3200 行，单文件） |
| 样式 | `Lite\src\styles.css`（约 3200 行，单文件） |
| 资源（图标/头像） | `Lite\assets\` |
| **部署目录（运行中的程序）** | `D:\SYSTEM\BiliVertical-Lite\` |
| 用户数据（登录态/设置） | `C:\Users\Francis\AppData\Roaming\bili-vertical\state.json`（DPAPI 加密） |

> `Lite` 同级还有个 `Full\` 目录，是早期完整版，**当前不再维护**，不用看。

---

## 3. 怎么跑 / 怎么发版

### 开发运行

```bash
cd "D:\FrancisQiao\项目\手机算法B站\Lite"
npm install          # 首次
npm start            # = node scripts/start.js（会清掉 ELECTRON_RUN_AS_NODE）
```

### 部署到 D:\SYSTEM

正常情况：

```bash
node scripts/pack.js
# 产物：dist-<时间戳>\BiliVerticalLite-win32-x64\
# 把 resources\app.asar 和 BiliVerticalLite.exe 拷到 D:\SYSTEM\BiliVertical-Lite\
```

### ⚠️ 打包会失败的情况（已多次遇到）

`@electron/packager` 每次会通过 `@electron/get` 去 **github.com** 下 Electron 的 zip。本地缓存只有别的版本时会 `UND_ERR_CONNECT_TIMEOUT`，打包直接失败。

**绕过办法已脚本化**：`scripts/pack-asar.js`（2026-12-12 入库，不用再手写临时脚本）：

```bash
node scripts/pack-asar.js
# 产物 app.asar.new，脚本自己 walk + 过滤 + 只保留 qrcode 运行时依赖树
cp app.asar.new "D:/SYSTEM/BiliVertical-Lite/resources/app.asar"
rm -f app.asar.new
```

**注意**：
- `createPackageWithOptions` 的 `ignore` 参数在这个版本**无效**（曾打出 7.4GB 的包），必须用 `createPackageFromFiles` 手动过滤。
- 正常成品：**315 个文件 / 约 2.37MB**。脚本内置体积告警（>6MB 报错退出）。
- 改过 `assets/icon.ico` 才需要重打 exe；只改代码只换 asar。

**过滤正则的两个坑（都踩过，改脚本时别退回去）**：
1. `shot.*` **匹配不到** `screenshot-home.png`（不以 shot 开头），且 `assets/shot-*.png`
   也要排 —— 漏掉会让 asar 从 2.3MB 涨到 **24MB**。截图排除要覆盖任意层级。
2. 根目录的 `main.js` 是早期遗留副本，**真入口是 `electron/main.js`**。
   排除规则若在所有层级生效，会把真入口一起排掉 → **安装版启动即挂、无报错**。
   所以 `SKIP_FILE` 只能按根层级（`!rel`）判断。

### 调试截图参数（main.js 里已有）

程序支持一批命令行开关，用于无头截图验证：

| 参数 | 作用 |
|---|---|
| `--shot` | 截图后退出，存到 `%TEMP%\bili-vertical-shot.png` |
| `--slow` | 启动等待加长（14s），给网络数据加载留时间 |
| `--play` | 打开播放器（自动跳过竖幅视频找横版） |
| `--dmpop` | seek 到弹幕密集处并点击一条弹幕（验证操作条） |
| `--view <name>` | 切视图：`mine` / `dynamic` / `popular` … |
| `--minetab fav` | 我的页切到"收藏"tab |
| `--settings` | 打开设置页 |
| `--sp` | 聚焦搜索框，展开搜索面板 |
| `--navtest` | 依次点击 我的→首页→动态，打印各自 class 与计算颜色 |
| `--pop` | 打开扫码登录弹窗 |
| `--diagchrome` | 打印 html/body 背景、Mica 标记、顶栏 drag 链与可拖拽像素占比 |
| `--diagmica` | 逐层扫描遮挡 Mica 的不透明背景 + 画面质量 + 退出恢复 + 竖屏/纯黑分支（见 5.6） |
| `--diaglogin` | nav 登录态；带三组 Cookie 对照，区分「凭据失效」与「请求构造错误」 |
| `--diagmock` | 打桩 dmSend/commentSend 两个 IPC，验证发送后本地上屏（不依赖登录态） |
| `--diagpost` | 真实发送弹幕/评论冒烟（需已登录） |
| `--space` | 等首页出卡片后点第一个 UP 名，进入空间页（要和 `--shot` 一起用） |
| `--spacediag` | 打印空间页状态（昵称/徽章/数据/tab/卡片数/横向溢出） |
| `--spacewalk` | 空间页逐项走查：动态 → 合集 → 合集详情 → 排序 → 搜索 → 滚动加载 → 最小窗口，每步截图到 `%TEMP%\bili-space-*.jpg` |
| `--spaceseason` | 空间页打开第一个合集详情并打印状态 |
| `--upcard` | 搜索 UP 主名字（默认「影视飓风」，`--kw=` 指定），检查搜索结果顶部的 UP 主卡片；`--upcardnarrow` 缩到最小窗口，`--upcardwalk` 走查 进空间/返回/切换视图 |
| `--walkshots` | **README 截图走查**（`scripts/walk-shots.js`）：把窗口最大化并置顶，逐个场景用 `desktopCapturer` 截**真实屏幕**（能拍到 Mica，`capturePage` 拍不到），输出 `assets/shot-<name>.jpg`。截前在页面四角打洋红标记确认窗口没被挡住，没露出来会直接报错。`--only=home,player` 只跑指定场景。**换新图时先 `rm assets/shot-*.jpg` 再跑**，避免留下不再引用的旧图 |

README 配图约定：`assets/shot-*.jpg`（宽 1440、JPEG 质量 88，每张 100–400 KB）；`scripts/pack-asar.js` 已按 `shot-*` 规则排除，不会进安装包。

运行示例：

```bash
cd /d/SYSTEM/BiliVertical-Lite
env -u ELECTRON_RUN_AS_NODE -u NODE_OPTIONS ./BiliVerticalLite.exe --shot --play --slow
```

> **两个环境变量都必须清掉**：
> - `ELECTRON_RUN_AS_NODE` 不清 → Electron 退化成纯 Node 进程，报 `bad option: --shot`
> - `NODE_OPTIONS` 不清 → 打包版不支持注入的 shim，**静默卡在启动、没有任何输出**
>   （报 `Most NODE_OPTIONs are not supported in packaged apps`）
>
> 另外 exe 的输出接管道会缓冲到进程退出才可见，**重定向到文件**再读更可靠。

---

## 4. 已实现的功能

### 内容
- 推荐（手机算法源）/ 热搜面板（搜索历史 + 热搜）/ 搜索（关键词、分页）
- **搜索结果的 UP 主卡片（2026-12-19）**：关键词像 UP 主名字时，结果最上方显示匹配到的第一位 UP 主——头像、昵称、LIVE 标记、关注按钮（已登录显示关注状态，看自己时隐藏）、粉丝数 · 视频数、荣誉或认证、最近 5 个投稿、「查看TA的所有稿件」进空间。**不套圆角底板**，只用一条细线和下面的视频结果分隔（用户明确要求）。加载失败或没搜到用户就不显示，不影响视频结果。实现：`bili.searchUpCard(kw)`（`search_type=bili_user`，投稿来自返回的 `res`，不足 5 个用投稿列表补齐）+ `app.js` 的「搜索结果 · UP 主卡片」段（`loadUpCard` / `syncUpCard`）；关注按钮逻辑抽成 `wireFollowButton`，和空间页共用。调试：`--shot --upcard [--kw=关键词] [--upcardnarrow] [--upcardwalk]`。
- 动态流：关注的 UP、图文动态（长文折叠、图片查看）、视频投稿、点赞
- 我的：历史 / 收藏（多收藏夹切换 + 分页）/ 稍后再看
- 卡片悬停右上角"稍后再看"按钮

### 播放
- 剧场模式（左画面 + 右信息栏）/ 竖屏模式（手机同款）
- DASH 拉流、多清晰度切换、倍速、音量、全屏、画中画、截图
- 上滑/下滑（滚轮 + 键盘 + **触屏手势**）切视频
- 播完结束页（UP 主、重播、点赞投币收藏、相关推荐）
- 控件自动隐藏（2.6s），但**返回按钮和上下翻按钮常显**

### 弹幕
- 真实弹幕（彩色/顶部/底部），轨道防重叠
- 弹幕层铺满整个画面区（含左右模糊延伸），**顶部 38px 让出返回按钮行**
- 点弹幕 → 高亮暂停 + 操作条（点赞 / 复制 / 举报）
- 设置：不透明度、字号、区域、速度、彩色开关、智能防挡

### 视觉
- 颜色层次：内容区/顶栏 `#151619`（深），侧栏 `#1c1d22`（浅）
- 剧场模式：画面外模糊封面填充 + 右侧信息栏 Mica 毛玻璃，铺满整屏
- 所有弹窗（登录/收藏夹/用户小窗/搜索面板/菜单）半透明毛玻璃
- 设置页双栏：左设置，右"关于"（软件介绍 + 作者介绍 + 链接，纯图标）
- 搜索面板：搜索历史（localStorage）+ 热搜（接口），两列编号

### 账号 / 收藏
- 扫码登录，Cookie 用 safeStorage（DPAPI）加密落盘
- 收藏到指定收藏夹、取消收藏

### 空间主页（2026-12-19 重做，对标 B 站官方空间）
入口：卡片/播放器/动态里的 UP 名、我的页「空间」按钮 → `openSpace(mid, name)`。

- 头图（`top_photo`，底边渐隐进页面底色）、头像 + 挂件、昵称、性别图标、等级、大会员标签（年度=粉 / 普通=金）、认证信息、签名、UID
- 关注 / 粉丝 / 获赞 三项数据；关注按钮（看自己的主页时隐藏，未登录点击会拉起扫码）
- 三个 tab：**动态**（空间动态流，按 offset 翻页）、**投稿**（排序 最新发布/最多播放/最多收藏 + 投稿内搜索 + 播放全部）、**合集和系列**（没有合集时隐藏该 tab；点合集进入详情，可返回）
- 滚动到底自动加载下一页；右下角「回到顶部」
- 逻辑在 `src/app.js` 的「空间主页」段，状态集中在 `space` 对象（`mid` 变了就整体重置）

接口（`electron/bili.js`「空间主页」段）：

| 数据 | 接口 | 备注 |
|---|---|---|
| 资料 + 头图 | `x/space/wbi/acc/info` | 需要 WBI 签名 + 风控参数 |
| 获赞数、投稿总数、关注数 | `x/web-interface/card` | 游客可用 |
| 粉丝数 | `x/relation/stat` | |
| 投稿列表 | `x/space/wbi/arc/search` | **游客可能被风控（-352 / 412）**，页面上会提示登录 |
| 合集/系列 | `x/polymer/web-space/seasons_series_list` | 合集编号在 `meta.season_id` |
| 合集内视频 | `x/polymer/web-space/seasons_archives_list` | |

**游客访问的坑（2026-12-19 实测）**：
- 未登录时 `nav` 返回 -101，`getWbiKeys()` 必须从异常的 `extra.wbi_img` 里取密钥，否则游客拿不到签名、空间页整个打不开。
- 空间接口要带 `WEB_ANTI`（`dm_img_list` / `dm_img_str` / `dm_cover_img_str` / `dm_img_inter` / `web_location` / `platform`），缺了稳定 -352。
- 老的 `x/space/relation`、`x/space/tag`、`x/space/wbi/nuq`、`x/space/wbi/topphoto` 都已 404，不要再用。

---

## 5. 关键技术点（改之前务必理解）

### 5.1 窗口 Chrome / Mica

`electron/main.js` 的 `windowChrome()`：

```js
backgroundColor: mica ? '#00000000' : '#151619'
backgroundMaterial: mica ? 'mica' : 'none'
titleBarOverlay: { color: 'rgba(0,0,0,0)', symbolColor: '#c9cdd3', height: 38 }
```

- 创建窗口后**显式**再调一次 `win.setBackgroundMaterial('mica')` + `win.setBackgroundColor('#00000000')`（只在构造参数里传有时不生效）。
- **CSS 里 `html` 必须 `background: transparent`**，否则会把 Mica 层整个遮住（这是"mica 不生效"的老根因）。`body` 非 mica 时是 `var(--bg)`，`body.mica` 时透明。
- 顶栏和窗口按钮合并成一行（`.shell` 无 padding-top，`.titlebar` 隐藏，`.topbar` 高 54px 且 `-webkit-app-region: drag`）。
  - **拖拽**：`.topbar` 容器是 drag，只对 `.logo/.tab/.searchbox/.search-panel` 设 `no-drag`。别把 `.topbar > *` 全设 no-drag，否则（`.tabs` 是 `flex:1`）整个顶栏没有可拖区域，窗口拖不动。
- Mica 是系统层，**截图（capturePage）截不到**，只能用肉眼看窗口。窗口**最大化时系统会去掉圆角和阴影**，非最大化才有。

### 5.2 播放器 DOM 结构

```
.vplayer (grid: 1fr 380px)
├── .vp-bg          整屏模糊背景（当前视频封面，blur 80px）
├── .vp-main        画面区
│   ├── .vp-stages
│   │   └── .vp-stage ×2（双缓冲，切换动画用）
│   │       ├── video / audio / .dm-layer
│   ├── .vp-main-top     返回按钮（常显）
│   └── .vp-main-bottom  控制栏（自动隐藏）
└── .vp-side        右侧信息栏（半透明毛玻璃）
```

- 剧场模式下 `.vp-stage` 被撑成**整个画面区宽**（`left:0; width:100%`），视频 `object-fit: contain` 居中，两侧透出 `.vp-bg`；弹幕层因此能铺到模糊区。
- `fitDmLayer()` 把 `.dm-layer` 铺满 stage、`top = 38px`（避开返回行）。

### 5.3 视图切换（曾出 bug）

`switchView()` **第一行就必须 `setActiveView(view)`**。
曾经把它放在"缓存命中 return"之后，导致从"我的"切回"首页"时内容变了但高亮不变。

### 5.4 接口层（bili.js）

- 全部在主进程，渲染层通过 `preload.js` 的 `window.bili.*` 调用。
- 需要 WBI 签名的接口（搜索等）用 nav 的 img_key/sub_key 现算 `w_rid`。
- 视频 CDN `*.bilivideo.com` 校验 Referer，统一在 `session` 的 `onBeforeSendHeaders` 补。
- 收藏夹接口 `folder/created/list-all` **不返回 `default` 字段**，默认收藏夹用 `attr === 0` 判断。

### 5.5 播放错误提示（曾误报）

`video` 的 `error` 事件会在切换源（清空 src）时误触发。现在的处理：检查 `currentSrc`、`error.code`，延迟 700ms 后若已 `ready` 或有画面则不报错。

### 5.6 Mica 被 DOM 背景盖死（2026-12-12 定位并修复）

**判别方法**：用户观察到「开窗一瞬间整窗都有 Mica，网页加载完就没了」——
这个现象直接说明是**网页层遮挡**，不是系统 Mica 退化。加载前 DOM 还没铺背景，
所以能看到系统层；加载后不透明背景铺满视口就挡死了。

用 `--diagmica` 扫描所有「铺满视口且 alpha=1」的元素，全屏时实测到 4 层：

| 层 | 值 | 原因 |
|---|---|---|
| `.vplayer` | `rgb(12,13,15)` | `body.mica` 只适配了 `.vp-side/.vp-panel/.vp-end`，**漏了播放器本体** |
| `.vp-main` | `rgb(0,0,0)` | `.immersive` 规则用 `#000` 覆盖了 theater 的 `transparent` |
| `.vp-stage` | `rgb(0,0,0)` | 同上 |
| `video` | `rgb(0,0,0)` | 同上 |

非全屏时 `.vplayer` 那层不透明被 `.vp-bg` 模糊封面盖住，所以看起来"正常"；
全屏时 `.vp-bg` 被 `display:none`，本该透 Mica，结果露出 `#0c0d0f` 死黑。

**修复要点**（`styles.css` 末尾「Mica 穿透修复」段）：
- 放文件最后，靠**后置顺序**压过 `.immersive` / `.bg-black` 的同级特异性选择器
- `.immersive` 用 `rgba(10,11,14,.55)` 而非全透明，压住壁纸保证弹幕/控件可读
- **只放开画面之外的区域**，video 内容像素不受影响（`opacity:1`、`filter:none`）
- 尊重用户「纯黑背景」设置：`.bg-black` 四层仍保持 `#000`
- **`body.mica:has(.vplayer.immersive) .shell { visibility: hidden }`** ——
  首页一直在播放器底下渲染（`cardsUnder:20`），背景放开后透上来的是**首页卡片而不是壁纸**。
  用 `visibility` 不用 `display:none`，保留退出全屏后的滚动位置。

**调试坑**：`video` 的 `opacity` 由 `.ready` 类控制（`.vp-stage video.ready{opacity:1}`）。
诊断必须等 `videoWidth && readyState>=2` 再截图，否则会把「视频没加载完」
误判成「背景改动导致画面不可见」（曾抓到 `videoIntrinsic:[0,0]` / `opacity:0`）。

### 5.7 全屏后 Mica 丢失 / 全屏黑边死黑（2026-12-12 追加）

两个**不同**的问题，别混在一起：

**① 退出全屏后 Mica 再也不回来（已在 Electron 41.2.1 修复）**

> **2026-12-12 更新**：这是 **Electron 33.4.11 的缺陷**——窗口最大化/全屏/贴边后，
> DWM 背板与圆角状态被清掉，之后任何 Electron API 都无法恢复（实测：none→mica、
> 换 acrylic、改背景色、1px 抖动、hide/show、开关 resizable、重设 titleBarOverlay、
> 切 nativeTheme 全部无效）。**升级到 41.2.1 后行为正常**，相关 `reapplyMaterial()`
> 已删除。以下为历史记录，**不要再加回来**（它会把用户选的 tabbed 覆盖成 mica）。

历史做法（已废弃）：
`win.setFullScreen(true)` 会让 DWM 丢掉 `backgroundMaterial`，退出时不会自动恢复，
之后窗口化一直是死黑。`reapplyMaterial()` 曾尝试强制重挂：

```js
win.setBackgroundMaterial('none');           // 先摘
win.setBackgroundColor('#00000000');
win.setBackgroundMaterial('mica');           // 再挂，逼 DWM 重新合成
```

触发点：`leave-full-screen` 事件、`restore` 事件、IPC `window:fullscreen(false)`，
每处延迟 80 / 420 / 1200ms 各调一次（DWM 退出全屏有动画，太早调会被吞）。

> 注意：Electron 33 **没有** `win.getBackgroundMaterial()`（返回 `undefined`，`--diagmica` 里显示 `n/a`），
> 不要靠它判断材质状态。

**② 全屏时 Mica 本身就看不见（系统限制，只能兜底）**

全屏窗口把壁纸完全盖住，Windows 根本不会给全屏窗口画 Mica —— Word 全屏也一样。
这不是 bug。兜底方案：

```css
body.mica .vplayer.immersive .vp-bg { display: block !important; }
```

全屏时把播放器自己的 `.vp-bg`（当前视频封面的模糊放大）放回来，黑边是**画面延伸色**
而不是死黑。`--diagmica` 全屏 blockers 实测已经是 `[]`（DOM 层无遮挡）。

---

## 6. 已知问题 / 待办

### 待验证
- **Mica 实际效果**：CSS 遮挡已全部修完（见 5.6），需人眼看窗口确认壁纸透出
- ~~**全屏后恢复**~~：已升级 Electron 41.2.1 解决（见 5.7）
- ~~**全屏时的 Mica**：系统行为，最大化会退化，暂无解~~ → **已修，原判断是错的**，
  真因是 DOM 背景遮挡，不是系统退化。`isFullScreen:true / isMaximized:false` 下 Mica 正常。
- ~~**窗口拖拽**：drag 区域已修，需实测~~ → **已验证**：`--diagchrome` 顶栏 60% 宽度可拖

### 待做（用户提过）
- 官网链接（设置页"官网"按钮目前是占位 `__soon__`，点击弹提示）—— **缺 URL，需用户提供**
- ~~发弹幕 / 发评论（目前只读）~~ → **已实现**（commit 20f3280）：剧场弹幕框 / 竖屏弹幕框 /
  评论区表单三个入口，支持楼中楼回复。真实端到端需重新扫码登录（见下方「登录态」）
- 直播、番剧播放
- 顶栏 tab 只有"推荐/热门"，官方还有"直播/追番/影视"

### 登录态（2026-12-12）
本地 `state.json` 里 SESSDATA/bili_jct/DedeUserID 齐全，但 nav 返 `-101`。
三组对照（全量 Cookie / 只身份 Cookie / 不带 Cookie）全是 -101 → **服务端侧凭据已失效**。

**关键坑**：nav 未登录时 B 站返回 `code=-101`，`request()` 会直接 throw，
**走不到 `if (!d.isLogin)` 分支** —— 失效检测必须放在 catch 里（`dropExpired()`）。
原逻辑下 `isLogin()` 恒真，所有写接口带废 Cookie 撞 -101，用户只看到「先扫码登录」
却不知是掉登录。现清身份 Cookie（保留 buvid 设备指纹）并明确提示「登录已过期」。

### 已知限制
- 仅 Windows（Mica 需 Win11 22H2+，本机 build 26300 支持）
- 接口均为非官方逆向，B 站改动就得跟着修
- 本地缓存缺 Electron 版本时无法 `pack.js`，只能打 asar

---

## 7. 约定

- 改任何文件前先看 `git status`，保持提交粒度清晰（一个需求一个 commit）。
- 渲染层**不要**引入框架/构建工具，保持零构建。
- 所有新弹层/浮窗统一用：`background: rgba(26,27,32,.58)` + `backdrop-filter: blur(30px) saturate(1.5)` + `border: 1px solid rgba(255,255,255,.09)`。
- 修改后先跑 `node --check electron/*.js` 和 `node -e "new Function(require('fs').readFileSync('src/app.js','utf8'))"` 做语法检查。
- 部署完通知用户重启程序（`app.asar` 不会热更新）。

---

_最后更新：2026-12-19 11:05 · 版本 0.8.0 · Electron 41.2.1 · 最新 commit bbd5cd9（空间主页重做）_
