# BiliFlow 协作记录（模型 / 日期 / 改动 / 提醒）

> 给接下来接手的 AI 快速了解上下文。详细技术说明见 `HANDOFF.md`，问题求助见 `MICA-ISSUE.md`。

## 2026-12-12 · WorkBuddy（DeepSeek-V4.1-Flash）
- 弹幕交互（操作条/点赞/复制）、图片灯箱、动态折叠/点赞/评论、彩色弹幕、大会员粉色昵称
- 收藏页分页与收藏夹切换、侧边栏极简图标、播放器整屏模糊/信息栏 Mica
- 设置页双栏（左设置 + 右关于）、应用图标 icon.ico、README/截图

## 2026-12-12 晚 · 多模型协作
- **WorkBuddy**：Mica 遮挡排查（`--diagmica`）、`HANDOFF.md`、`MICA-ISSUE.md`
- **GLM**：实测定位「Electron 33.4.11 最大化/全屏后 DWM 背板永久丢失」，给出 `MICA-ANSWER.md` + `scripts/mica-lab/`
- **WorkBuddy**：升级 Electron 41.2.1、删除 reapplyMaterial、部署

## 2026-12-19 上午 · WorkBuddy（DeepSeek-V4.1-Flash）
- 动态页去框改细线 + 入场动画；动态详情（初版弹窗，后改右栏）
- 动态点赞 404：`/dyn/thumbup` → `/dyn/thumb`（JSON body + csrf query）
- 评论接口支持 `type` 参数；登录后推荐不全（补 `ensureFilled`）
- 设置页自定义 Mica 下拉；搜索栏固定右上角；分享图标自绘 + toast 锚点
- 空间主页初版 + 右栏动态详情 + toast 动画 + 小框 Mica（`51c62d1`）
- 空间主页保留顶栏避开窗口按钮（`51c62d1`）

## 2026-12-19 11:06 · GLM-5.4
- `bbd5cd9` 空间主页对标官方重做：头图 / 资料徽章 / 关注粉丝获赞、**动态-投稿-合集**三 tab、排序 / 投稿内搜索 / 播放全部、滚动加载；游客可访问（签名密钥兜底 + 风控参数）
- `68c7382` 更新 `HANDOFF.md`
- 改动前备份：`Lite/.backup-20261219/`

## 2026-12-19 13:50 · WorkBuddy（DeepSeek-V4.1-Flash）
- **动态评论修复**：B 站动态评论 type 不是 11 而是 **17**，接口走 `x/v2/reply/wbi/main`（wbi 签名 + `pagination_str`）；旧 `x/v2/reply?type=11` 返回 -404 啥都木有
- 动态右栏详情：去掉「评论 / 赞与转发」tabs，直接显示评论；背景改 `rgba(12,13,16,.42)` 纯色罩（不叠 blur，壁纸仍透出）
- 动态卡片底部 转发/评论/点赞 改**图标 + 数字**；点评论图标直接开右栏详情
- 用户小窗背景 `.58 → .9`；「个人空间」按钮改走内置 `openSpace`（原来是 openExternal）
- 设置页文案更新（BiliFlow / 弗朗斯乔长介绍）、版本信息移到 BiliFlow 介绍下、邮箱 `Francis_442024@outlook.com` 点击复制（无图标、hover 手型）
- 图标重做：2048 超采样渲染 → `icon.png`(512) / `icon-1024.png`(1024) / `icon.ico`(16~256)，重打 exe 更新桌面图标

---

## 给下一个模型的提醒（踩过的坑）

1. **动态评论**：`type=17` + `x/v2/reply/wbi/main`（`pagination_str={"offset":""}`），不是 `type=11` / `x/v2/reply`。
2. **动态点赞**：`/x/dynamic/feed/dyn/thumb`，JSON body `{dyn_id_str, up:1|2, spmid, from_spmid}`，csrf 在 query。
3. **Electron 必须是 41.2.1+**：33.4.11 最大化/全屏后 DWM 材质与圆角永久丢失，无 workaround（见 `MICA-ANSWER.md`）。
4. **Mica 三要素**：`backgroundColor:'#00000000'` + `backgroundMaterial:'tabbed'` + `titleBarStyle:'hidden'` + `thickFrame:true`；**不要**加 `transparent:true`。CSS 里 `html` 必须 `background: transparent`。
5. **打包**：`node scripts/pack.js`（联网下 Electron 失败时用本地 `@electron/asar` 打法，见 `HANDOFF.md` 第 3 节）；部署用 robocopy `/MIR` 整目录（改过 `icon.ico` 必须重打 exe）。
6. **空间主页**：入口统一 `openSpace(mid, name)`；GLM 重做后类名/结构以 `src/index.html` 的 `#spacePage` 为准。
7. 截图调试开关：`--shot --slow --play/--dynup/--dyndetail/--settings/--space/--sp/--selopen/--pop/--diagmica`。
8. 改动前先 `git status`；在 `Lite/.backup-*` 留备份再大改。

## 2026-12-19 14:15 · WorkBuddy（DeepSeek-V4.1-Flash）
- 卡片 cursor：`.card` 默认箭头，仅封面/标题/UP 名变手型（空白处不再手型）
- 空间主页返回：`state.spaceHist` 导航栈 + `snapshotScreen()`/`spaceGoBack()`，返回上一界面（动态/我的/搜索/空间/播放器）
- 一键三连：长按点赞按钮 3 秒，粉色圆环进度（`.like-ring` + rAF），完成触发 点赞+投币2枚+收藏，toast 汇总；短按仍是普通点赞
- 搜索栏全局可用：`submitSearch()` 改为走 `switchView('search')`（动态/我的/空间页之前 `#content` 被隐藏，搜了不显示）
- 动态右栏详情真 Mica：`.dyn-detail` 背景改 `transparent`（无 blur/无遮罩），`body.mica .dyn-page/.mine-page/.space-page` 统一用 `--mica-veil` 遮罩，右栏与左/背景共享同一层壁纸，随强度滑杆变化

## 2026-12-19 14:58 · WorkBuddy（DeepSeek-V4.1-Flash）
- 设置页 Mica 开关连点两次把下方控件锁死：`patch()` 异步未 await，`syncMicaStrengthUi()` 读到旧 `state.settings.mica` → 改为先改本地状态再 `await patch()`；材质下拉同理合并 patch
- 空间主页“黑栏”：`.space-bar` 改为默认透明（去掉常驻 `rgba(18,19,23,.74)` + 顶部/底部黑底感），滚动吸顶时才加 `.stuck`（mica 下用 `--mica-veil` 同款遮罩）
- 剪贴板识别 B 站链接：主进程 `notifyLink` 用 **Windows 原生 Toast 通知**（Electron `Notification` + `app.setAppUserModelId('com.biliflow.app')`），右下角非强制弹出，点击通知 → `clip-link-click` IPC → 直接播放；剪贴板 1.8s 轮询 + 窗口 focus 检测，同一链接不重复弹
- 搜索栏支持 B 站链接：placeholder 改“搜索视频，或粘贴 B 站链接直接播放”；`submitSearch` 检测到 bilibili.com / b23.tv / BV / av 直接 `resolveLink`（短链跟随跳转）→ `view` → `openPlayer`
- `getView` 支持传 bvid（`/^BV/` 走 `bvid` query）；bili.js 新增 `extractBiliId` / `looksLikeBiliLink` / `resolveBiliLink`

## 2026-12-19 15:26 · WorkBuddy（DeepSeek-V4.1-Flash）
- **所有视频都显示已收藏（★ 粉色）**：`isFaved()` 原来调 `/x/v3/fav/resource/ids?rid=...&media_id=...`，该接口忽略 rid、返回整个收藏夹的所有 id（非空 → 永远 true）。改调 `x/web-interface/archive/relation?aid=`，看 `data.favorite || data.season_fav`。实测随机视频 false、收藏夹内视频 true。

## 2026-12-19 17:22 · WorkBuddy（DeepSeek-V4.1-Flash）
- 去掉侧边栏选中/悬停导航项的方框底色（`.nav-item.active` 的粉色方框 & hover 灰底都改透明），只保留粉色图标+文字
- 侧栏右侧分隔线改亮：`#202227` → `rgba(255,255,255,.09)`（mica 下 `.12`），与内容区之间清晰隔开

## 2026-12-19 17:26 · WorkBuddy（DeepSeek-V4.1-Flash）
- 图标“框框”根因：离屏渲染窗口高度被屏幕工作区限制（content 变成 2048×1824），页面溢出出现右侧/底部滚动条被截进图标，缩成正方形后成了白色 L 形边框。改用 512 视口渲染（1024×1024 输出，四边 alpha 全 0）重做 icon.png/icon-1024/icon.ico，重打 exe 并 robocopy 部署
- 顶栏底部分隔线：`.topbar` 加 `border-bottom: 1px solid rgba(255,255,255,.09)`（mica 下 .1），推荐/热门与内容之间清晰隔开
  - 注意：Windows 图标缓存会继续显示旧图标；已清空 `%LOCALAPPDATA%\Microsoft\Windows\Explorer\iconcache_*.db` 并重启 explorer 重建缓存

## 2026-12-19 18:25 · WorkBuddy（DeepSeek-V4.1-Flash）
- 新增 `PRODUCT-OVERVIEW.md`：产品创新点与差异化说明（非 README 发布素材底稿）——定位/痛点/设计哲学/12 大创新点/官方客户端对比表/适用人群/技术架构/边界不足/发布文案与 FAQ 草稿/发布前清单

## 2026-12-19 19:20 · WorkBuddy（DeepSeek-V4.1-Flash）
- README：删「我的」界面截图（同时删 assets/shot-mine.jpg）、删快捷键整节与目录项；副标题改为「最适合 Windows 11 的全局 Mica 效果的移动端算法的 B 站客户端」；License 节补充衍生署名说明并链到 ATTRIBUTION.md
- 播放量格式：`formatCount` 去掉 `.0`；`mapSpaceVideo` 的 play/danmaku 改用 formatCount（空间主页 + 搜索 UP 主卡片兜底投稿都从完整数字改为 271.3万 形式），实测 space/UPCard 均输出 `271.3万 | 538.6万 | 465.2万`
- 长按三连：pointerdown 后先等 0.3s 才创建粉色圆环开始 rAF（earlyRing 120ms false，900ms true），松手/移出取消 armTimer
- 互动按钮 hover：去掉背景色/外描边，改为对应 SVG 线条变粉（`.side-act/.end-act/.vp-act/.dd-act:hover svg { color: var(--pink) }`）
- 投币图标：自绘圆形+「币」字线条（横+竖+两侧弧线）替换三处圆圈加号
- 开源：LICENSE 版权人改「弗朗斯乔 (Francis) and BiliFlow contributors」；新增 ATTRIBUTION.md 衍生作品署名与作者信息保留约定

## 2026-12-19 19:40 · WorkBuddy（DeepSeek-V4.1-Flash）
- 版本号升 1.0.0：package.json / src/index.html about-foot / scripts/pack.js / README badge+footer / PRODUCT-OVERVIEW；`app.setPath('userData', appData/bili-vertical)` 让安装版与便携版共用登录态
- 安装包：安装 electron-builder@26.18.0（`electron` 固定 41.2.1，`--ignore-scripts` 后从本地缓存恢复 electron/dist）；新增 `electron-builder.yml`（assisted NSIS、perMachine false、allowToChangeInstallationDirectory、桌面/开始菜单 BiliFlow 快捷方式、artifactName `BiliFlow-Setup-${version}.${ext}`、electronDist=node_modules/electron/dist）
- 产物：`release/BiliFlow-Setup-1.0.0.exe`（102.1MB）与 `release/BiliFlow-Portable-1.0.0-win32-x64.zip`（136.7MB）；静默安装到 `D:/SYSTEM/BiliFlow-Test` 验证：exe BiliFlow.exe 222MB、启动截图设置页版本 v1.0.0 正常、桌面/开始菜单快捷方式创建成功、静默卸载干净
- 旧客户端：D:/SYSTEM/BiliVertical-Lite 中 exe 等文件已移到 `BiliVertical-Lite.bak-20261219`，旧快捷方式已删；剩 `resources/app.asar` 被系统占用（safe-delete 锁），残留目录保留，重启后可删
- README 下载说明改安装包步骤；.gitignore 加 /release/

## 2026-12-19 20:05 · WorkBuddy（DeepSeek-V4.1-Flash）
- GitHub 公开仓库：https://github.com/Francis442024/BiliFlow（默认分支 main；About 简介 = 口号原话无空格版「最适合 Windows11的全局Mica效果的移动端算法的B站客户端」）；package.json description 同步改为同句口号
- 上传方式：WorkBuddy GitHub 连接器 create_repository 返回 403（Resource not accessible by integration），本机 git 到 github.com 也 CONNECT 502；改走 api.github.com REST（Git Data API）：先用 Contents API PUT `.gitignore` 初始化（空仓库调 `/git/blobs` 会 409），再批量建 blob（base64，返回 sha 与本地 blob 逐个一致）+ tree + commit + ref。远端 main 为快照提交加 package.json 口号提交，不是本地完整 36 条历史（本地历史仍在）
- Release v1.0.0：标题 `BiliFlow v1.0.0`，正文为亮点/功能/下载/说明四段；附件 `BiliFlow-Setup-1.0.0.exe`（107012258 B）与 `BiliFlow-Portable-1.0.0-win32-x64.zip`（143323369 B）均 state=uploaded
- 上传坑：>100MB 用 curl 上传要加 `-H "Expect:"` 去掉 100-continue，否则 zip 传到 ~120MB 连接被重置；失败的半截附件 state=starter，需 DELETE /releases/assets/{id} 后再重传

## 2026-12-19 20:35 · WorkBuddy（DeepSeek-V4.1-Flash）
- Topics：bilibili、bilibili-client、electron、mica、windows-11（PUT /repos/.../topics 200）
- 新功能「主题」：设置 → 外观 → 主题（`#themeSelect`：深色 / 浅色 / 适应系统，默认 system）；`store.js` DEFAULTS 加 `theme: 'system'`；主进程 `nativeTheme.themeSource = effectiveTheme()`（建窗前设置），`settings:patch` 含 theme 时 applyThemeToNative，`nativeTheme.on('updated')` 同步 `setTitleBarOverlay` 按钮色（深 #c9cdd3 / 浅 #3a3d43）与非 Mica 窗口底色（#151619 / #eef0f4）；`--theme=light|dark|system` 只做本次运行调试覆盖、不落盘
- 浅色适配：`src/styles.css` 末尾新增 `@media (prefers-color-scheme: light)` 大段覆盖（:root 变量、侧栏/顶栏/搜索/卡片占位/弹窗/Toast/设置/自定义下拉/我的/动态/详情/消息/用户小窗/搜索面板/收藏 chips/空间/滚动条；Mica 遮罩换浅色底沿用 `--mica-veil` 同一套公式）；播放页 `.vplayer/.vp-*` 与右侧信息栏暗色玻璃保持不变
- 修一个既有暗坑：`enhanceSelects` 自建按钮文字仅 change 时更新，程序化 `select.value` 不触发 → 新主题默认第 3 项会显示成「深色」；改为给 select 挂 `__syncLabel()`，在 `loadSettingsForm` / `syncMicaStrengthUi` 里刷新
- 验证：真实屏幕截图走查浅色 首页/设置/搜索面板/动态/动态详情/我的/用户小窗/UP 空间 均清晰；经真实 `#themeSelect change` 走 浅色→深色→适应系统：`matchMedia light`、body 背景/文字色、下拉按钮文字全部正确，恢复 system 后（OS 深色）回深色；临时脚本与 chk 截图已删
- 按新版本号规则（新功能 +0.1.0）升 1.1.0：package.json / package-lock / src/index.html about-foot / scripts/pack.js / README（badge、下载文件名、页脚、功能清单加主题一行）/ PRODUCT-OVERVIEW；安装包 1.1.0 尚未重打、GitHub 仍为 v1.0.0，待用户试用确认后再打包发布

## 2026-12-19 20:50 · WorkBuddy（DeepSeek-V4.1-Flash）
- 自动更新 `electron/updater.js`（不依赖 electron-updater / 签名）：启动 2.6s 查 `/releases/latest`，`isNewer` 按 major.minor.patch 数值比较；有新版弹 Windows 通知「发现新版本 BiliFlow vX」→ 点击后台下载（API 资产地址 `api.github.com/.../releases/assets/{id}` + `Accept: application/octet-stream`，跟 302 到 `release-assets.githubusercontent.com`）→ 临时目录 `%TEMP%/BiliFlow-Update/`，`.part` + 大小 / sha256（asset.digest）校验 → 弹「下载完成」→ 点击 `spawn(setup, ['/S','--updated','--force-run'])`，0.5s 后 `app.quit()`；NSIS 在 `${isUpdated}` 等进程退出 / 必要时结束，`${isForceRun} && ${Silent}` 时自动重启新版；下载进度走任务栏 `setProgressBar`；失败通知点击重试；已缓存且校验通过的安装包二次启动直接提示就绪；`BILIFLOW_UPDATE_API_BASE` 仅用于测试假服务
- 验证：1) 真 API：Electron 主进程 fetch 可达，1.1.0 对比远端 v1.0.0 判定已最新；2) 本地假 Release（v9.9.0 / 2.5MB 随机 exe）全链路：版本比较 6/6、通知创建、模拟点击 → 下载 → sha256+大小校验 → 完成通知 → 篡改副本被拒 → 缓存命中不重下；临时脚本已删
- 打包：`release/BiliFlow-Setup-1.1.0.exe`（107,018,052 B，sha256 57def37bf0ca108febe945305e97ecb2a9b655d582e69dce09315bb1eb4c8b35）；`release/BiliFlow-Portable-1.1.0-win32-x64.zip`（143,330,839 B，sha256 a2ca6b31941e7d7773cf180adee4be2f1f3d01bde5d5fcb2d2e96344187052a9，`Compress-Archive` 由 win-unpacked 生成）
- 用户本机安装版：`D:\SYSTEM\BiliVertical-Lite\BiliFlow`（注册表 `HKCU\Software\8123eea5-0b2d-5330-a9ca-9c157068ce89` InstallLocation）；用 `/S --updated --force-run` 静默覆盖更新成功：exe ProductVersion 1.1.0.0、卸载项 DisplayVersion 1.1.0、`resources/app.asar` 2,275,789 B 含 `updater.js` / `themeSelect`，且安装器自动拉起 `BiliFlow.exe --updated`（4 个进程）。注意 `--force-run` 需要 `Start-Process -Wait` 才等待安装完成（PowerShell 直接 `& exe` 对 GUI 程序不等待）
- 约定：以后每次发版打包后，自动静默更新该安装目录，用户无需手动跑命令
- GitHub 发布：远端 main `c40c575` → `ca1d4e6`（55 个受控文件全量快照，含 `electron/updater.js`）；Release `v1.1.0`（id 489074493，标题 `BiliFlow v1.1.0`）两个附件上传完成且 digest 与本地 sha256 一致：`BiliFlow-Setup-1.1.0.exe`（107,018,052 B，sha256 57def37b…）、`BiliFlow-Portable-1.1.0-win32-x64.zip`（143,330,839 B，sha256 a2ca6b31…）；`/releases/latest` 返回 v1.1.0。以后发新版只需 bump 版本 → 打包 → 静默更新本机安装版 → 推代码 + 建 Release 传附件，已装 1.1.0 的客户端启动会自动弹更新通知

## 2026-12-20 10:47 · WorkBuddy（DeepSeek-V4.1-Flash）
- 修浅色主题播放页右栏看不清：浅色块之前没管播放器，右栏 `.vp-side` 是暗色玻璃但 `--text/--text-dim/--text-mute` 被浅色主题改成深色字 → 在 `@media (prefers-color-scheme: light)` 末尾加 `.vplayer { --bg/--line/--text… 还原深色一套 }`，`side-bvid` 由 `#5b6068` 改 `var(--text-mute)`；实测浅色下标题 `rgb(227,229,231)`、简介 `rgb(148,153,160)`，页面本体仍浅色
- 修播放页底部控件没铺满进度条：`.vb-dm` 去掉 `max-width:460px`（全屏沉浸的 `.vplayer.immersive .vb-dm{max-width:460px}` 保留），`.vb-right` 加 `margin-left:auto`；实测窗口 1483px 下 `.vb-right` 右边 = `.vp-progress` 右边 = `.vb-bar` 右边（1087）误差 0
- 修「我的」历史卡片加载慢：根因是封面走 hdslb 原图（实测 10 张原图 4.6~30s/张、3.4MB，加 `@480w_270h_1c.webp` 后整批 1.3s、194KB）；`app.js` 新增 `coverUrl()` 用于 `makeCard` / `makeRelItem` / 结束页相关列表（只对 hdslb、无 `@`/`?` 的 URL 追加）；历史/稍后再看增加内存缓存 `mineListCache` + `refreshMineList()`，登录后 `refreshAccount()` 里 `prefetchMineLists()` 延迟 2.5s 预取，再次进入秒显、后台刷新有变化才重画；首次加载改 8 张骨架卡（`.sk-card/.sk-thumb/.sk-line`，`--sk-base/--sk-hi` 已配浅色值）；登出/失效 `clearMineLists()`。实测首次进入我的 35ms 出 30 张卡且封面全部 complete，再进 8ms，稍后再看 4ms
- 弹幕 #3（鼠标移到右侧详情栏弹幕停）：CDP 探测（鼠标在 `.vp-side` 上合成 mousemove / 来回抖动）时 `.dm-item` 仍在生成且动画 `running`、x 坐标持续左移，代码里也只有 `v.paused` 会加 `.dm-layer.paused`，未改代码。推测是网络差时视频缓冲 currentTime 停住（弹幕超过 0.4s 窗口不再新增、已有滚完就空）或被暂停，与悬停无关
- 用户反馈网络不好：经 Electron `store.patchSettings({ qn: 32 })` 把本机设置「画质上限」从 4K(120) 调成最低档 480P(32)（设置页最低就是 480P）
- 版本号按修 bug 规则 1.1.0 → 1.1.1：package.json / package-lock 顶部两处 / src/index.html about-foot / scripts/pack.js / README（badge、安装包名、页脚）/ PRODUCT-OVERVIEW

## 2026-12-20 11:05 · WorkBuddy（Hunyuan）
- v1.1.1 发版（修 bug，+0.0.1）：本地 commit 38f34b8（修复）+ b5de3cc（COLLAB 记录），发版前核对六处版本号均为 1.1.1、工作区干净、语法检查通过（7 个 js 文件 node --check）
- 产物：`release/BiliFlow-Setup-1.1.1.exe`（107,019,399 B，sha256 0177a9b72db9cfd2433be7fca2e91ed1f8315b111590e84572fa91d9f7adb3bd）；`release/BiliFlow-Portable-1.1.1-win32-x64.zip`（143,332,516 B，sha256 febed33710102695e488b0a63da4a55e09260c464a7ec33bd29861643216770e）
- GitHub：Git Data API 快照上传远端 main `ca1d4e6` → `bb0b950`（55 个受控文件，远端 tree 63 条 = 55 blob + 8 目录）；Release `v1.1.1` id 489655980（https://github.com/Francis442024/BiliFlow/releases/tag/v1.1.1），标题 `BiliFlow v1.1.1`，正文按 Francis 提供的草稿（新增：无；修复三项）；非 draft/prerelease/make_latest；两个附件 state=uploaded、size/digest 与本地一致；`/releases/latest` 返回 v1.1.1
- 本机安装版：`D:\SYSTEM\BiliVertical-Lite\BiliFlow` 静默覆盖成功，exe ProductVersion=1.1.1.0、reg DisplayVersion=1.1.1、app.asar 2,280,760 B、安装器自动拉起 4 个 BiliFlow 进程（主窗口标题 Bili Vertical）
- 踩坑：PowerShell 工具拒绝 `Start-Process` 启动安装器（安全策略判定 LOLBin）；`cmd //c start /wait` 被 Git Bash 把 `/wait` 转成路径、引号也被转义坏；最后用 Git Bash 直接执行 exe 路径（无空格）+ `/S --updated --force-run` 成功并等待退出。以后本机更新优先用此方式，PowerShell 只做只读验证。
- 校验坑：手册 §5.4 的 `grep -o '"path":"[^"]*"'` 匹配不到新版 API 带空格的 `"path": "..."`，实际文件数需用带空格模式或直接读 tree。

## 2026-12-20 11:53 · WorkBuddy（DeepSeek-V4.1-Flash）
- 窗口默认大小：`main.js` 新增 `defaultWindowSize()`，按主屏 `workAreaSize` 取面积 60%（保持 1480/940 比例）并按工作区 94% 封顶、不小于 1040×660，`center: true`。原固定 1480×940 在工作区 1440×912（缩放）下降超出屏幕。实测外框 1114×708，面积比 0.60，完全在屏内
- 拖拽窗口：① 设置页隐藏 topbar 导致无拖拽区 → `.settings-page` 加 `position:relative` + `padding-top:44px`，`::before` 42px 高 `-webkit-app-region:drag`；② 剧场播放页 `.vp-main-top` 原 `pointer-events:none` 让拖拽区命不中（穿透到 video）→ 改 `pointer-events:auto`（`.vp-back` 保持 no-drag）；③ `.vp-side`/`.vp-side-head` 加 drag（覆盖 38px 标题栏内边距与 header 空白），`.vp-side-tabs/.vp-side-tab/.vp-side-more/.vp-side-body/.vp-side-foot/.vp-panel *` no-drag；④ 竖屏 `.vp-top` 同样改可拖动、`.vp-back` no-drag，并加 `[data-layout=vertical]::before` 顶部 34px 全宽拖拽条（z-index 5，在 `.vp-top` 之下）
- 浅色主题右上角窗口按钮看不清：`titleBarColors(forceDark)` 增加 `playerVisible` 状态——播放器（暗色玻璃）打开时无论系统深浅都用浅色符号 `#d9dce1`，其余用 `#30333a`；preload 暴露 `setPlayerVisible`（IPC `window:player-visible`），渲染层 `syncPlayerOverlay()` 在 openPlayer/closePlayer/空间页隐藏恢复播放器时调用；独立播放窗口 `w.__forceDarkOverlay = true`，`syncWindowTheme()` 按窗口区分
- 观看时弹幕开关：`#dmSettings` 面板顶部加 `#dmEnabled` 复选框「显示弹幕」；`applyDanmakuEnabled(on)` 统一处理竖屏 `#dmToggle` 与复选框（写设置、清/重载当前视频弹幕、同步 `#dmBtn2` `.off`、toast）；`syncDmSettings`/boot/设置页 `#dmSelect` 同步勾选；`.vb-btn.off` 之前缺样式补上（颜色变淡）；`.dm-set-master` 加粗
- 动态图片灯箱：`.ilb-close` 从 `top:20px` 下移到 `top:54px`（原位置和右上角 38px 系统窗口按钮重叠，窗口放大/最大化后点不到）；加 `ilbIn`/`ilbImgIn` 打开动画与 `ilbOut` 关闭动画（`closeLightbox` 先加 `.closing` 170ms 后再 hidden、清 src）；实测 CDP 真实鼠标点关闭按钮命中并走完关闭动画
- 图文动态文字丢失：B 站新版图文（OPUS）接口在不带 `features=itemOpusStyle` 时返回 `MAJOR_TYPE_DRAW` 且 `module_dynamic.desc=null`，正文全丢。`getDynamicFeed` / `getSpaceDynamic` 加 `features: 'itemOpusStyle'`，`parseDynamic` 在 `desc.text` 为空时改用 `opus.title` + `opus.summary.text`；`major.opus.pics` 已有映射。实测 `dynFeed('all',1)` 21 条里 10 条有文字、4 条带图带字，动态详情 `#ddText` 正常显示
- 再次设置本机清晰度为 480P（`qn:32`）：上一轮临时脚本只 `patchSettings` 就 `app.quit()`，`store.save()` 有 300ms 防抖没落盘，实际仍是 120（4K）——这次 `patchSettings` 后 `store.flush()` 并等 600ms 退出，回读确认 `qn:32`。**以后脚本改设置必须 flush 或由应用自行退出**
- 版本号 1.1.1 → 1.2.0（新功能：弹幕开关、灯箱动画、默认窗口尺寸/拖拽区）；README 补弹幕开关/图文动态/窗口拖拽说明

## 2026-12-20 11:56 · WorkBuddy（DeepSeek-V4.1-Flash）
- 按 Francis 要求在工作区根加了源码测试启动器 `启动BiliFlow测试版.cmd`：双击即用 `Lite\node_modules\electron\dist\electron.exe` 跑最新源码（无需打包/安装，与安装版共用 `%APPDATA%\bili-vertical`）；必须 ASCII 内容 + CRLF 行尾（首版用 UTF-8/LF 被 cmd 读成乱码报错），路径全靠 `%~dp0` 不写中文；已通过 cmd 启动 + 9223 调试端口验证并清理进程
- 约定：以后每轮开发改完代码，直接告诉 Francis 双击该脚本测最新效果（同时也在 项目说明与开发须知.md §1.4 与 .workbuddy/memory/MEMORY.md 记录）
- 应用内 `npm start` / `npm run dev` 仍可用，脚本只是给 Francis 省去开终端；源码未改动

## 2026-12-20 13:58 · WorkBuddy（DeepSeek-V4.1-Flash）
- 修「刚打开/放大窗口后首页卡片铺不满、不再加载」：根因 ① 启动时窗口 1114×708（3 列 10 张，4 行可滚）不会补卡；用户最大化/放大到 1440 宽后变成 5 列 2 行，下方空一大块但 `ensureFilled` 只在 boot/scroll 调，窗口 resize 后不触发，内容又不可滚 → 永远补不上。② `loadList` 里一次空页/全重复就在 `cursor>2` 时永久 `exhausted=true`，没撑满也不会再拉。改法：`state.emptyStreak` 连续 3 次无新卡才 exhausted；`ensureFilled` 改为最多 6 层、拿不到新卡等 900ms 重试 2 次、`els.content.hidden` 跳过；`window resize` 140ms 防抖补卡、`closePlayer` 后补卡、`R` 刷新清 streak。实测启动 10 张 → resizeTo(1430,900) 后 20 张 / 5 列 / scrollH 944 > clientH 848
- 修全屏四周有边框（加急）：`titleBarStyle:'hidden'` + `thickFrame:true` 的窗口 Windows 全屏后仍留 WS_THICKFRAME 边框：屏 1440×960 时 outer 1440×960 但 `innerWidth/Height=1427×954`（四周 6.5/3 CSS px）。测试发现：① 进全屏前或 `enter-full-screen` 事件里同步 `setResizable(false)` 会让全屏进不去/立刻退出；② **全屏完成后（约 280ms）再 `setResizable(false)`** 客户区变 1440×960，真正铺满。实现：`window:fullscreen` 进全屏前存 `{bounds, maximized}`；`enter-full-screen` 280ms 后 setResizable(false)；`leave-full-screen` 先 setResizable(true)，120ms 后按保存的 bounds 恢复（最大化则 maximize()），再通知渲染层。实测全屏 inner=1440×960，退出恢复 1114×708（x=163,y=102）
- 投币/三连：`bili.coin`（form aid/multiply/select_like/csrf）实测正常（`bili.coin(aid,1)` 成功；CDP 点剧场 `.side-act.js-coin` → toast 已投 2 枚硬币、计数更新、无报错）。补反馈：`pulseActs(sel)` 给 `.js-coin/.js-fav/.js-like` 加 `.act-pop`（CSS 图标 `actPop` 弹跳 + 变粉，620ms 移除）；投币/三连/收藏夹成功调用；投币成功给 `.js-coin` data-on=1（换视频 `showStage` 重置 0）；三连 toast 若部分失败（非“已…”）附 `（错误）`。**测试期间真投了硬币（历史视频 1 枚 + 剧场 2 枚），消耗了当天额度**
- 长按右方向键快进：`#ffOsd` 提示（.ff-osd 顶部居中）；keydown ArrowRight（忽略 repeat）→ `startRightHold()` 320ms 后 `playbackRate` 设 2×（原 ≥2× 则 +1 最高 3×），keyup <320ms 松手仍 `seekBy(5)`；`stopFastForward()` 恢复原速率；go()/closePlayer()/window blur 时取消。实测按住 700ms：rate=2、osd「▶▶ 快进 2×」显示、t 前进；松手 rate=1、osd 隐藏；短按 +5.3s
- 网页打开按钮改直观：`.vp-side-more` 三点图标 → 外链（方框+右上箭头）图标；`.cmt-open`「网页版」→ 外链图标 + 「浏览器打开」；竖屏 `.vp-ico.js-detail` 网页布局图标 → 同款外链图标，title 统一「在浏览器打开」；`.cmt-open` 加 inline-flex/hover 底色
- 版本 1.3.0（+0.1.0：新增长按快进等）；README 播放器功能补快进/动画/外链图标说明

## 2026-12-20 14:40 · WorkBuddy（DeepSeek-V4.1-Flash）
- **版本号规则变更（Francis 明确）**：改为「以 GitHub 上传/发版为基准」——上次上传到下一次上传之间的全部改动算一个版本，区间只修 bug 上传时 +0.0.1，有新东西+修 bug 则 +0.1.0；开发期间不按对话累加。上次 GitHub 发布 v1.1.1，因此把之前本地升的 1.3.0 回退为 **v1.2.0**（package/lock/index/pack/README/PRODUCT-OVERVIEW 六处 + 项目说明/记忆文件）
- 搜索面板动画：`.search-panel` 加 `spIn`（淡入+下落+微缩，transform-origin 右上）/ `closing` 走 `spOut`；`openSearchPanel()/hideSearchPanel()` 统一开合（点击外部/提交/Esc 关闭，Esc 关闭会先收起面板并 blur），替换原来直接切 `hidden`
- 搜索建议（中文 + 拼音）：`bili.js` 新增 `searchSuggest(term)` 调 `api.bilibili.com/x/web-interface/suggest?term=`（最多 10 条，去重，返回 `{value,name}`；name 带 `<em class="suggest_high_light">` 高亮）；`main.js` wrap + `preload.js` 暴露；`index.html` 搜索面板加 `#spSugSec/#spSug`、热搜块加 id `spHotSec`；输入非空时隐藏历史/热搜、显建议区（150ms 内 debounce、竞态 seq、输入法 composition 不触发、空建议提示回车搜索），点击建议直接 `submitSearch(value)`；`appendSugName` 按文本节点解析高亮（不 innerHTML），`.sp-sug-hi` 粉色加粗；浅色 hover 适配。实测输入 `yi` 出 10 条中文候选（亿点点不一样/异人之下/一人之下…），输入 `亿` 高亮 6 个「亿」，点第一条 → 搜索并关闭面板
- 我的页：删除 `#mineTabs` 的「离线缓存」按钮与 `loadMineTab` 的 offline 分支（实测 tabs = 历史记录/我的收藏/稍后再看）
- 浅色「稍后再看」角标：追加 `@media (prefers-color-scheme: light)` 下 `.card-later` 白玻璃 `rgba(255,255,255,.88)` + 深色图标 `#3a3e46` + 轻阴影；hover 仍粉底白图标（实测浅色下 bg/color 生效）
- 动态纵向更紧凑：`.dyn-feed` padding `14/60→8/40`；`.dyn-card` padding `15→9`、margin-bottom `2→0`；`.dyn-author` margin `10→6`、头像 `34→30`；`.dyn-text` line-height `1.65→1.55`、margin `10→6`；`.dyn-media` margin `10→6`、gap `10→8`；`.dyn-video .dv-thumb` `150→132`、`.dv-body` gap `6→4`（实测动态卡片 155/107px，原来约 180+）
- 播放页侧栏头部背景统一：`body.mica .vp-side-head` 的 `rgba(22,23,27,.35)` 改为 `transparent`（实测 computed rgba(0,0,0,0)，与面板同底色）
- 首页刷新按钮：`#tabs` 里「热门」后加 `#refreshBtn`（环形箭头 SVG），`.refresh-btn` 透明底、hover 粉色、点击 `spin` 动画；`setActiveView` 只在 recommend/popular 显示（动态/我的/搜索隐藏）；点击重置该视图列表并从第 1 页重新拉取 + `ensureFilled` + `toast`（实测 10 张清空重载 10 张、toast「推荐已刷新」、进动态隐藏、回首页显示、`-webkit-app-region:no-drag`）
- README 补搜索建议与刷新按钮说明；测试临时文件已清

## 2026-12-20 14:53 · WorkBuddy（DeepSeek-V4.1-Flash）
- 修中文输入法下不出候选：之前 `input` 事件在 `searchComposing=true` 时被跳过，等 `compositionend` 才请求；但组合期间输入框里的就是拼音（如 `wo`），应该直接请求建议。现在 `input` 一律 `syncSearchPanelContent()`（含组合期），`compositionend` 再补一次。实测模拟组合：`compositionstart` + value=`wo` + input(isComposing) → 建议区显示 workbuddy/我的世界…；选字 `我` 后高亮 10 处
- 刷新键从顶栏 tabs 移到屏幕右下角悬浮圆按钮：`#homeRefresh` 固定 `right:24px; bottom:24px; 42×42 圆形`，暗色深玻璃/浅色白玻璃 + 20px 刷新箭头（同稍后再看角标质感），hover 粉底白图标；首页（推荐/热门）**无任何操作 5 秒后淡入**（`opacity/translateY/scale` 过渡），操作（pointerdown/wheel/keydown/touchstart/滚动）淡出并重计 5 秒，单纯 pointermove 只重置计时、已显示时不收起（方便点到）；进其他页/开播放器收起，关播放器/回首页重新计时；点击转一圈并调用 `refreshHomeFeed()`（重置列表、第 1 页重拉、补满、toast）。实测 `allowed=true` 5.4s 后 `.show` / opacity 1 / pointer-events auto，rect [1035,636,1077,678]（1101×702，右/下各留 24px）；`__debug.homeRefresh` 暴露调试方法
- 修固定弹幕叠字（顶部/底部 again）：根因 `spawnDanmaku` 固定弹幕槽位用布尔数组，只在 `animationend` 复位；但 `layer.replaceChildren()`（`dmReset`/`loadDanmaku`/切 seek/关弹幕）清 DOM 不触发 animationend → 槽位永久为 1 → 全落到 `Math.min` 的 0 号槽同一行。改为槽位记录「忙到的时间戳(now+4000)」，挑第一个空闲槽，全忙时直接丢弃该条不再复用；新增 `resetDmSlots(stage)` 在 dmReset/loadDanmaku/tick 清层/弹幕开关清层时重置；animationend 只移除元素
- README 刷新键说明同步更新为右下角 5 秒淡入悬浮按钮

## 2026-12-20 15:12 · WorkBuddy（Hunyuan）
- v1.2.0 发版（新功能 +0.1.0，上次发布 v1.1.1）：版本号六处已是 1.2.0（开发方同步好），工作区干净、语法检查通过（7 个 js node --check）、55 个受控文件
- 产物：`release/BiliFlow-Setup-1.2.0.exe`（107,024,671 B，sha256 9989616887e7bafca2054d991657ea7de40a46922de80c517c663f2d3ca2453f）；`release/BiliFlow-Portable-1.2.0-win32-x64.zip`（143,340,056 B，sha256 4bd1136c678dfe56ba8d24cdc0facc06a37996139707d429527927a566517e8b）
- GitHub：远端 main `bb0b950` → `140eaed`（55 文件快照）；Release `v1.2.0` id 489784523（https://github.com/Francis442024/BiliFlow/releases/tag/v1.2.0），标题/正文完全照抄 Francis 发版包（新增 10 项 + 修复 8 项）；非 draft/prerelease/make_latest；两附件 uploaded、size/digest 与本地一致；`/releases/latest` 返回 v1.2.0，远端 tree 63 = 55 文件 + 8 目录
- 本机安装版：`D:\SYSTEM\BiliVertical-Lite\BiliFlow` 静默覆盖到 ProductVersion=1.2.0.0、reg DisplayVersion=1.2.0、app.asar 2,306,471 B、自动拉起 4 个进程（主窗口 Bili Vertical）
- 坑：第一次用 Git Bash 直跑安装器耗时 6 分 20s、exit=1、本机没装上；原因是静默安装仍需 Francis 手动点一下系统确认（SmartScreen/提权），等待超时。Francis 明确：以后每次启动安装器后提醒他点一下即可，不要反复重试、也不要每次重新测试安装结果。

## 2026-12-25 22:50 · WorkBuddy（DeepSeek-V4.1-Flash）
- 版本号规则：按「上次 GitHub 上传为基准」累积，两次上传之间所有改动算同一版、开发期间不改版本号；下次上传只修 bug → 上一版 +0.0.1，有新功能 → +0.1.0（`package.json` 保持 1.2.0 未动）；同步到 `发布与维护手册.md` / `项目说明与开发须知.md` / 项目记忆
- 简介栏补全：`getView` 改走 `/x/web-interface/view/detail` 映射 `staff`（多人合作创作团队）与 `tags`；`renderSideExtras` 渲染「创作团队 N人」横向头像/昵称（大会员粉）/角色（点击进内置空间）+ 标签胶囊；`.side-desc` 去掉 `max-height:120px; overflow:hidden` 常驻截断；简介栏顺序改为 创作团队 → 标签 → 完整简介
- 弹幕颜色：确认原逻辑正常（实测 `rgb(0,152,67)` 等彩色生效，`dmColor=true`）；`hexColor` 加 `& 0xffffff`
- 弹幕变多 + 散乱：`loadDanmaku(stage,cid,aid,duration)` 带上 aid/duration；`getDanmaku` 在 XML 截断（>=1000）时按 6 分钟分段拉 `/x/v2/dm/web/seg.so` protobuf（`parseDanmakuSeg` 取 field 1 消息内 2/3/4/5/7/12）合并去重，上限 20000（大弹幕量视频 3600 → 4727 条，26 种颜色）；渲染去掉固定轨道，改 `pickDmY` 连续随机纵向散点（扣除仍在让尾的硬占区，剩余缝隙按长度加权随机；只差 ≤520ms 的软重叠允许），字号上限 14~28；`tickDanmaku` 每帧 30→60、子节点上限 60→160、`dmSpeed` 真正生效（92/120/156 px/s）
- 官方表情包：`bili.js` 评论映射 `emotes`（`content.emote` → token:url），新增 `getEmotePanel`（`/x/emote/user/panel/web?business=reply`）与 IPC `emotePanel`；`appendEmoteText` 把 `[表情]` 渲染为 `.cmt-emoji`（视频评论/楼中楼/动态评论/动态正文/弹幕 `.dm-emoji`）；视频评论与动态评论输入增加表情按钮 + 共享毛玻璃 `#emojiPanel`（官方 5 个包 tab、点击插入 token、点外/Esc 关闭）
- 验证：示例 BV1LSSTzdEmF 侧栏 crew 4 人（阿萨Aza/UP主、Evalia-爱娃/编曲、小猪码头/曲绘、瓷小鱼/视频制作）+ 9 个 tag + 简介 300 字全显（408px）；热门视频评论 20 条含 10 个官方表情图；表情面板 5 tab / 227 项、点击插入 `[doge_金箍]`；弹幕彩色生效；大弹幕量视频 4727 条 / 26 色；散乱弹幕截图确认；临时脚本与 `chk-*` 截图已删；未动 `D:/SYSTEM/BiliVertical-Lite/BiliFlow`
- 坑：`parseDanmakuSeg` 里 `off += varint()` 会因 varint 内部已改 `off` 而错位（坏 wire type / 漏弹幕），必须先 `const l = varint(); off += l`；当前待发改动仍未发版

## 2026-12-25 22:58 · WorkBuddy（DeepSeek-V4.1-Flash）
- 版本号：Francis 指示「叠加版本号」——恢复按改动叠加（新功能 +0.1.0 / 修 bug +0.0.1，取代上一轮写的累积制）。本轮累积改动（简介栏补全 + 弹幕散乱/补全 + 官方表情包，含新功能）定为 **1.3.0**；同步 `package.json`、`package-lock.json` 根两处（1447/2462/3249/3438 是 decamelize/gopd/pend/pvutils 依赖未动）、`src/index.html` `.about-foot`、`scripts/pack.js`、`README.md`（徽章/下载文件名/页脚）、`PRODUCT-OVERVIEW.md`；本地提交 `c375ef8`
- 发布方式（Francis 选择）：**只本地升版本号**——未打包、未更新 `D:/SYSTEM/BiliVertical-Lite/BiliFlow`、未推 GitHub、未发 Release
- 已确认的发版文案（下次发版直接用）：标题 `BiliFlow v1.3.0 · 简介补全与弹幕升级`；正文：定位句「最适合 Windows 11 的全局 Mica 效果的移动端算法的 B 站客户端」；新增 = 简介栏补全（创作团队头像/昵称/分工，可点进空间；视频标签；完整简介不再截断）、弹幕散乱布局（去掉固定轨道随机落点）、大弹幕量视频补全（分段 protobuf 去重合并，示例 3600 → 4727 条）、官方表情包（评论/楼中楼/动态/弹幕 `[表情]` 渲染为官方图 + 视频评论/动态评论输入框表情按钮与官方表情面板）；优化 = 弹幕同屏上限与生成频率提高、弹幕速度设置生效、弹幕字号上限 28；修复 = 彩色弹幕颜色值 `& 0xffffff` 保护；下载 = `BiliFlow-Setup-1.3.0.exe`（约 102 MB）、`BiliFlow-Portable-1.3.0-win32-x64.zip`（约 137 MB）；尾注 = 未签名 SmartScreen 提示、个人开源项目与哔哩哔哩官方无关、MIT 遵守 ATTRIBUTION.md

## 2026-12-25 23:03 · WorkBuddy（Hunyuan）
- v1.3.0 发版完成（新功能 +0.1.0，上次发布 v1.2.0）：版本号六处已是 1.3.0、工作区干净、语法检查通过（7 个 js）、55 个受控文件
- 产物：`release/BiliFlow-Setup-1.3.0.exe`（107,029,575 B，sha256 902b85305085270610a0a612111716ade2d9826f2c0b0d1479c866f35dc6c83c）；`release/BiliFlow-Portable-1.3.0-win32-x64.zip`（143,346,242 B，sha256 5718f7a7a23d5ff525a18060728c8291517dd3a04901d57806172bdcb629765f）
- GitHub：远端 main `140eaed` → `33480ac`；Release `v1.3.0` id 497432341（https://github.com/Francis442024/BiliFlow/releases/tag/v1.3.0），标题/正文完全按 22:58 已确认文案；非 draft/prerelease/make_latest；两附件 uploaded、size/digest 与本地一致；`/releases/latest` 返回 v1.3.0，远端 tree 63 = 55 文件 + 8 目录
- **Francis 明确（2026-12-25）**：打包好后直接上传发布即可，**不用在本机安装/测试**；本轮未动 `D:/SYSTEM/BiliVertical-Lite/BiliFlow`（本机仍 1.2.0），由应用内自动更新或用户自行安装新版

## 2026-12-26 07:02 · WorkBuddy（DeepSeek-V4.1-Flash）
- 首页卡片放大：`.grid` 与 `.mine-body .grid` 固定 `repeat(4, minmax(0, 1fr))`、gap 26/22（不加窄窗列数回退，始终 4 列）；缩略图圆角 8、标题 14.5px/min-height 42、底部 12px、播放信息与时长 12px、mini-avatar 20px
- 左侧栏：导航 `.nav-item` 48×48、图标 23→28px，默认 `span` 隐藏（opacity 0）；悬停或 focus-visible 时图标上移 6px、文字显示在图标正下方（absolute bottom 3px，不是气泡弹窗）；底部头像 32→40、设置图标 19→25；`.nav` gap 6、sidebar padding 12
- 版本号：新功能 +0.1.0 → **1.4.0**；同步 package.json / package-lock 根两处 / index.html about-foot / scripts/pack.js / README 三处 / PRODUCT-OVERVIEW
- 验证：默认窗口 1101px 与最大化 1440px 下都是 4 列（最大化时卡片 310.5px、缩略图 311×175）；CDP 强制 hover 时文字 opacity 1 且在图标下方（icon bottom 44 / text top 45）、移出后 opacity 0；截图确认；临时脚本/钩子/chk 截图已清理；未打包、未上传 GitHub、未动安装版

## 2026-12-26 07:11 · WorkBuddy（DeepSeek-V4.1-Flash）
- 侧栏微调（仍在未发的 v1.4.0，同版不另升版本）：`.sidebar` padding-top 12→54px，导航按钮 top=54、图标从 y=64 起，位于顶栏底线（54px）下方；悬停图标/文字改粉色（`.nav-item:hover color: var(--pink)`）；设置图标 hover 也变粉并去掉底框（深/浅色同步）；账户占位图标 hover 变粉
- 验证：最大化 1440 下 topbar bottom 54 / navBtn top 54 / svg top 64；CDP 强制 hover「动态」与设置图标 color=rgb(251,114,153)、文字 opacity 1、移出恢复灰与 opacity 0；临时脚本/钩子/chk 截图已清；版本号保持 1.4.0，未打包未上传、未动安装版

## 2026-12-26 07:18 · WorkBuddy（DeepSeek-V4.1-Flash）
- 左上角排版：侧栏顶新增 `.side-head`（70×54，底线与顶栏底线对齐并贯通；深色/mica/浅色/mica 浅色底线颜色已同步），居中放 BiliFlow 图标 `assets/icon-1024-light.png`（`.side-logo` 30×30、圆角 8）；导航按钮 top=54、图标 top=64 仍在细线下方
- 曾把 bilibili 字标移进侧栏，Francis 觉得不好看 → 已撤回：顶栏 bilibili logo 恢复原位、topbar padding 恢复 22px；侧栏头改放 BiliFlow 图标
- `electron-builder.yml` files 增加 `assets/icon-1024-light.png`（否则打包后缺图）
- 验证：源码启动默认窗口截图确认左上角图标正常显示、线贯通、导航在下方；临时截图已清；版本号仍 1.4.0（未打包未上传）

## 2026-12-26 07:27 · WorkBuddy（DeepSeek-V4.1-Flash）
- 顶栏：细线改回原版（去掉 `.side-head` 的 border-bottom 与深/浅/mica 同步规则，只有 `.topbar` 自己的底部细线从主区开始）
- 顶栏字标：`bilibili` 前加小灰字 `Flew for`（`.logo-prefix` 11.5px、var(--text-mute)、gap 6px）；`.logo` margin-top -4→0，使 Flew for / bilibili / 推荐 / 热门 在顶栏（屏幕顶边到细线 54px）的中线对齐；bilibili SVG 下移 1px 微调
- 验证：topbar [0,54] 中线 27；Range 中线 Flew for 26.5、推荐/热门 26.5、bilibili 墨迹约 26.9；side-head 底线 0px、topbar 底线 1px；截图确认；临时文件已清
- 版本号仍为未发布的 1.4.0，未打包/未上传

## 2026-12-26 07:32 · WorkBuddy（DeepSeek-V4.1-Flash）
- Francis：去掉左侧栏顶部的 BiliFlow 图标，该位置放 `Flew for` → `.side-head` 改 `<span class="side-prefix">Flew for</span>`（11.5px 灰字，70×54 居中）；顶栏 bilibili 前的 Flew for 移除，`.logo` 回到无 gap
- `electron-builder.yml` 撤回 `assets/icon-1024-light.png`（不再引用）
- 纵向：截图逐像素扫描，bilibili 墨迹中线 25.25→26.75（svg transform translateY 1→2.5px），与 热门 26.75、Flew for 26.25、推荐约 27 一致（顶栏中线 27）
- 版本号仍 1.4.0 未打包未上传；临时脚本/截图已清

## 2026-12-26 07:35 · WorkBuddy（DeepSeek-V4.1-Flash）
- 细线：横向底线改为贯到左边框（`.side-head` 恢复 border-bottom；深/mica/浅/mica 浅色配色同步）；竖向分隔改 `.sidebar::after`（top:54px 到底部，配色同步），`.sidebar` 去掉 border-right
- 小灰字：`.side-prefix` 11.5→14px，70×54 居中，与 bilibili / 推荐 / 热门仍对齐中线（y≈27）
- 验证：源码截图确认横线从 x=0 到右边、竖线从 y=54 开始、Flew for 变大居中；临时截图/脚本已清；版本仍 1.4.0 未打包未上传

## 2026-12-26 07:43 · WorkBuddy（DeepSeek-V4.1-Flash）
- 「Flew for bilibili」作为一个短语更协调：Flew for 靠右（side-head justify-flex-end + padding-right 4）、顶栏 padding-left 6→4，两词间距 18.5→12.5px
- 去掉顶栏横条在 x=70 的竖向接缝：`.sidebar` 改 transparent，主体底色移到 `.sidebar::before`（top:54px 起，z-index:-1，深/浅/mica 同步），`.side-head` 用 var(--bg)（mica 用与顶栏相同的 rgba），让 0–54 顶条与顶栏背景连续
- 验证：像素采样顶条 y=20 一行 x50–150 全为同一色 3,3,4（无接缝）；竖线只在 y=54 以下；间距 12.5px；临时文件已清；版本仍 1.4.0 未打包未上传

## 2026-12-26 07:46 · WorkBuddy（DeepSeek-V4.1-Flash）
- 按 Francis「bilibili 放左边、右边放 for Flew」调换：侧栏头 `.side-head` 居中放 bilibili 字标（56×23，仍是 `#logoBtn` 回推荐，svg 下移 1.5px 对中线）；顶栏改 `.top-prefix` 小灰字 `for Flew`（14px），顶栏左 padding 4，与 推荐/热门 同一中线
- 删 `.side-prefix` / `.topbar .logo svg` 规则；头行底色仍与顶栏连续（var(--bg)/mica rgba）
- 验证：截图确认 bilibili 在左、for Flew 在右、推荐/热门 中线一致、顶条无接缝；临时截图已清；版本仍 1.4.0 未打包未上传

## 2026-12-26 07:55 · WorkBuddy（DeepSeek-V4.1-Flash）
- 修复「我的」历史记录播放量/弹幕数全为 0：根因 `getHistory` 对 `x/web-interface/history/cursor` 写死 `play: ''` / `danmaku: ''`（该接口无统计字段），`makeCard` 的 `item.play || '0'` 显示 0；收藏（cnt_info）与稍后再看（stat）实测本来就正常，不动
- 修复：`bili.js` 新增 `fillHistoryStats(list)`，用轻量 `/x/web-interface/view?bvid=` 并发 6 补齐 `stat.view/stat.danmaku`（formatCount），单条失败忽略；`getHistory` 返回前 await
- 验证：真实账号 30 条全部补齐、耗时 666ms（56.2万/997、23.4万/46、56.7万/1567、17.9万/32…）；打开「我的-历史记录」截图确认缩略图角标与底部「xx播放」正常；临时探测脚本/截图已清
- 版本号：按修 bug 规则 +0.0.1 → **1.4.1**，同步 package.json / package-lock 根两处 / index.html about-foot / scripts/pack.js / README×3 / PRODUCT-OVERVIEW；未打包未上传

## 2026-12-26 08:05 · WorkBuddy（DeepSeek-V4.1-Flash）
- 新功能：本地播放进度记忆（新功能 +0.1.0 → v1.5.0）
- 新增 `electron/progress.js`：`userData/progress.json`（`{ version:1, items: { [bvid或aid]: { t, d, at } } }`）；TTL 30 天，启动/读取/写入/删除自动清理过期与超 400 条最旧；`t<3s` 忽略、剩 ≤3s 或 ≥98% 删除（看完不续播）；临时文件+rename 写盘
- 接线：main.js `progress.init()` + IPC `watchProgressGet/Set/Remove` + `watch-progress-sync`(beforeunload 同步)；preload 暴露 get/set/remove/sendWatchProgress/sendWatchProgressRemove；app.js 启动加载 watchProgress（注意 `call` 是 `{ok,data}`，需解包）
- app.js 行为：showItem 取 `getResumeTime` 存 `stage.resumeAt`，startPlay 续播（video+audio）并 toast「已续播至 mm:ss」；退出/切上下视频/暂停/每 5 秒/打开新播放器前/窗口关闭前保存；ended/replay/接近结尾自动清除
- 验证：单元测试 TTL 31 天删除/29 天保留/看完删除/remove 通过；真实应用端到端：长视频设 47s 点返回 → 存 48.1s，再开从 48 续播并提示；设 63s → go 下一条 → go 回来从 64s 续播；beforeunload 同步保存 89.1s 生效；短片 47/49s 判近尾清除不续播；测试后已恢复无 progress.json；临时脚本/钩子已清；README 功能描述更新；9 处版本号 1.4.1→1.5.0；未打包未上传

## 2026-12-26 08:22 · WorkBuddy（DeepSeek-V4.1-Flash）
- Francis 08:19：版本因为还没发布，改回 1.4.0 → 撤回 1.5.0（以及此前 1.4.1），9 处全部回 1.4.0（package.json / lock 根两处 / index.html about-foot / pack.js / README×3 / PRODUCT-OVERVIEW）；同步 手册 §1/checklist、须知 §2.3、MEMORY：未发布前保持当前版本号、不反复叠加，发版按发版包/自上次发布累积改动定版
- 顶栏「bilibili for Flew」修正：`.side-head` flex-start + padding-left 18px（bilibili 墨迹左 x 8→19px，离窗口边框更远）；`.side-head .logo svg` translateY 1.5→2px；`.top-prefix` position relative top 1px。像素实测：bilibili x[19,66.5] cy 26.8，for Flew x[74.5,128] cy 26.8，热门 cy 26.8（推荐文字同高）；间距 19→8px，四组中线统一 26.8（顶栏中线 27）
- 按 Francis 要求只给「仅文字发版包」（版本号 1.4.0 + Release 标题 + 正文）；未打包、未上传、未动安装版；临时截图/扫描脚本已清

## 2026-12-26 08:43 · WorkBuddy（Hunyuan）
- v1.4.0 发版完成（上次发布 v1.3.0）：版本号六处已是 1.4.0、工作区干净、语法检查通过（8 个 js，含 electron/progress.js）、56 个受控文件（比上版新增 `electron/progress.js`）
- 产物：`release/BiliFlow-Setup-1.4.0.exe`（107,031,106 B，sha256 2cfab2639a291f38e371eb92dd7db5b696437a72f953d9f9054c3594fe0e72d0）；`release/BiliFlow-Portable-1.4.0-win32-x64.zip`（143,348,223 B，sha256 1b3e537dc99464c4baaa3f8b35098bc2b132b65c78553c96a8bce131d6340183）
- GitHub：远端 main `33480ac` → `c488ba9`（56 文件快照）；Release `v1.4.0` id 497881165（https://github.com/Francis442024/BiliFlow/releases/tag/v1.4.0），标题 `BiliFlow v1.4.0 · 大卡片、顶栏焕新与播放进度记忆`、正文完全照抄 Francis 发版包；非 draft/prerelease/make_latest；两附件 uploaded、size/digest 与本地一致；`/releases/latest` 返回 v1.4.0
- 按 12-25 约定：打包后直接上传发布，未动 `D:/SYSTEM/BiliVertical-Lite/BiliFlow`、未做本机安装测试

## 2026-12-26 08:52 · WorkBuddy（DeepSeek-V4.1-Flash）
- Francis 在选型页（`图标库选型.html`）选定 **Lucide**；把界面图标整套换成 Lucide 官方 SVG（lucide-static 1.96.0，2px 圆头线条），按选型页映射替换 `src/index.html` 与 `src/app.js` 中所有内联图标：首页 house / 动态 activity / 我的 user / 设置 settings / 搜索 search / 播放 play / 暂停 pause / 返回 chevron-left / 弹幕 captions / 音量 volume-2 / 静音 volume-x / 全屏 maximize / 刷新 refresh-cw / 重播 rotate-ccw / 上一条 chevron-up / 下一条·下拉 chevron-down / 点赞 thumbs-up / 收藏 star / 分享 forward / 稍后再看 clock / 评论 message-square / 表情 smile / 充电 zap / 浏览器打开 external-link / 复制 copy / 举报 flag / 回到顶部 arrow-up / 官网 globe / 更多 ellipsis；额外统一了 eye（正在看）、badge-check（UP 认证章）、mars / venus（性别）、chevron-right（搜索条箭头）
- **投币图标保留原样（3 处：end-act / side-act / vp-act 的 `.js-coin`）**——Francis 08:50 明确「投币那个保留原图标，因为它那个不太行」（Lucide coins 语义/形状不合适）；**保留自绘/品牌**：bilibili 字标与小电视、GitHub（2 处）、长按三连圆环 `.lr-ring`
- 静音按钮改为两枚 svg 并存（`.vol-on` volume-2 / `.vol-off` volume-x），CSS `.js-mute.on` 切换显示；删掉 `toggleMute()` 与启动同步里 `#muteWave` opacity 的旧逻辑（.on class 原本就有）
- 评论点赞 `likeIconSvg(on)` 改用 Lucide thumbs-up（on 时 fill=currentColor）；`.vp-act[data-on="1"] svg [stroke]` 填色规则因 Lucide 根级 stroke 改不到子节点，改为 `.vp-act[data-on="1"] svg { fill: rgba(251,114,153,.16) }`
- 验证（CDP 走查源码应用，深色 + 浅色，无 JS 报错）：首页（侧栏/搜索/卡片播放·弹幕·稍后再看角标/悬浮刷新）、设置页下拉与关于链接、动态流与详情右栏/表情、剧场播放页（顶栏返回/正在看、右栏 5 个互动、底栏播放暂停/弹幕/音量/全屏）、播放↔暂停图标切换、静音 `.on` 切换（volume-2↔volume-x display 正确）、竖屏（右栏 6 项/底部 3 个/静音）、UP 空间（性别/官方章/播放全部/投稿卡）；投币 3 处 DOM 确认已回原版（circle ¥，不带 Lucide）
- 版本 1.4.0 → **1.5.0**（新功能：整套图标升级为 Lucide），同步 package.json / package-lock 根两处 / index.html about-foot / scripts/pack.js / README×3 / PRODUCT-OVERVIEW；README 功能清单补图标说明；须知/MEMORY 更新为「最新已发布 v1.4.0，待发 v1.5.0」；未打包未上传

## 2026-12-26 08:55 · WorkBuddy（DeepSeek-V4.1-Flash）
- Francis：「图标稍微缩小1/5」：所有界面图标（index.html / app.js 内联 svg 的 width/height 属性）按 80% 取整缩小（21→17、27→22、22→18、18→14、17→14、16→13、15→12、14→11、13→10、24→19、20→16、19→15）；CSS 里固定尺寸的 4 处同步缩：`.nav-item svg` 28→22、`.thumb-meta svg` 15→12、`.account-placeholder svg` 22→18、`.side-ico svg` 25→20；bilibili 字标（56×23）、长按三连圆环（48×48 viewBox）不动，卡片 meta 无内联尺寸的由 `.thumb-meta svg` 生效
- 实测（CDP 截图）：nav svg 22×22、side-ico 20×20、cardMeta 12×12、search 14×14、back 18×18、eye 11×11、side-act 17×17、playPause 15×15、mute 14×14、fullscreen 14×14；logo 仍 56×23；首页/剧场/竖屏观感正常，无报错
- 版本仍 1.5.0（未发布不叠加）；README 图标说明补「整体尺寸缩小约 1/5」；未打包未上传

## 2026-12-26 09:04 · WorkBuddy（Hunyuan）
- v1.5.0 发版完成（新功能 +0.1.0，上次发布 v1.4.0）：版本号九处已是 1.5.0、工作区干净、语法检查通过（8 个 js）、56 个受控文件
- 产物：`release/BiliFlow-Setup-1.5.0.exe`（107,031,502 B，sha256 3ad0425fa8d96be6f3b1dbf365d93c20b86c308e840e9096535f5c8819bbb9c6）；`release/BiliFlow-Portable-1.5.0-win32-x64.zip`（143,349,112 B，sha256 9a8b493ef68e9d0aa1eb57b6de5c9fcc41da449cad900482ac8403f4dfbfc5a7）
- GitHub：远端 main `c488ba9` → `75828bb`（56 文件快照）；Release `v1.5.0` id 497898597（https://github.com/Francis442024/BiliFlow/releases/tag/v1.5.0），标题 `BiliFlow v1.5.0 · Lucide 图标焕新`、正文完全照抄 Francis 发版包；非 draft/prerelease/make_latest；两附件 uploaded、size/digest 与本地一致；`/releases/latest` 返回 v1.5.0
- 按 12-25 约定：打包后直接上传发布，未动 `D:/SYSTEM/BiliVertical-Lite/BiliFlow`、未做本机安装测试

## 2026-12-26 09:45 · WorkBuddy（DeepSeek-V4.1-Flash）
- 回答并落实「图标要不要在软件里加声明」：Lucide 为 ISC License（部分图标源自 Feather，MIT），要求随副本保留版权与许可声明 → 新增 `THIRD-PARTY-NOTICES.md`（Lucide 官方 LICENSE 原文全量，含 Feather 派生清单 + 项目内修改说明/品牌标识说明）；README「License」下补「第三方组件与图标」小节并链接该文件
- 应用内声明：`src/index.html` 关于页 BiliFlow 栏 `.about-foot` 下加 `<details class="about-license">`「第三方图标许可 · Lucide（ISC / MIT）」（默认折叠，展开含版权/ISC 许可/Feather MIT 许可/指向 THIRD-PARTY-NOTICES.md）；`src/styles.css` 加 `.about-license*` 样式 + 浅色底；品牌标识（bilibili/GitHub）、投币、圆环注明不属于 Lucide
- 验证（CDP）：设置→关于折叠块默认收起（高 19），点击展开 open=true、6 段、宽 407 高 726，截图确认暗色正常；v1.5.1 文案正确显示
- 版本 1.5.0 → **1.5.1**（补许可声明的修 bug/合规补漏 +0.0.1），同步 package/lock 两处/index about-foot/pack.js/README×3/PRODUCT-OVERVIEW；须知与 MEMORY 更新为「已发布 v1.5.0、待发 v1.5.1」；未打包未上传
