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
