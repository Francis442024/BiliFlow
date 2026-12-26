'use strict';
const { app, BrowserWindow, ipcMain, shell, dialog, session, clipboard, Notification, nativeTheme, screen } = require('electron');
const path = require('path');
const os = require('os');

// 安装版 / 便携版共用同一个数据目录（登录 Cookie、设置、聊天数据）
app.setPath('userData', path.join(app.getPath('appData'), 'bili-vertical'));

if (process.platform === 'win32') app.setAppUserModelId('com.biliflow.app');

// Win11 (build 22000+) 才有 Mica
function supportsMica() {
  if (process.platform !== 'win32') return false;
  const parts = os.release().split('.');
  return Number(parts[2] || 0) >= 22000;
}

/** 材质档位 → Electron 的 backgroundMaterial 取值。
 *  'strong' = Mica Alt（系统里的 DWMSBT_TABBEDWINDOW），对壁纸着色更强，
 *  Word / 资源管理器那种一眼能看出壁纸的就是它；标准 'mica' 着色很淡，
 *  深色主题下几乎糊成纯灰，这正是「不仔细看根本看不出来」的根因。 */
function materialKind() {
  const m = store.settings.micaMode;
  if (m === 'mica') return 'mica';
  if (m === 'acrylic') return 'acrylic';
  return 'tabbed'; // 默认 strong
}

const THEMES = new Set(['system', 'light', 'dark']);
// --theme=light|dark|system：仅本次运行调试用，不写入设置
let themeOverride = null;

function effectiveTheme() {
  if (themeOverride) return themeOverride;
  const t = store.settings.theme;
  return THEMES.has(t) ? t : 'system';
}

function isDarkUi() {
  return nativeTheme.shouldUseDarkColors;
}

// 播放器页面永远是暗色玻璃：打开时即使系统是浅色主题，窗口按钮也得用浅色才看得清
let playerVisible = false;

function titleBarColors(forceDark = false) {
  const dark = forceDark || isDarkUi() || playerVisible;
  return {
    color: 'rgba(0,0,0,0)',
    symbolColor: dark ? '#d9dce1' : '#30333a',
    height: 38,
  };
}

function windowChrome() {
  const mica = Boolean(store.settings.mica) && supportsMica();
  return {
    mica,
    // 关闭 Mica 时窗口底色也跟随深浅色，避免浅色界面配一块深色底板
    backgroundColor: mica ? '#00000000' : (isDarkUi() ? '#151619' : '#eef0f4'),
    backgroundMaterial: mica ? materialKind() : 'none',
    titleBarOverlay: titleBarColors(),
  };
}

/** 把主题切到 Electron 原生层：prefers-color-scheme、窗口边框与标题栏按钮跟着变 */
function applyThemeToNative() {
  nativeTheme.themeSource = effectiveTheme();
  syncWindowTheme();
}

function syncWindowTheme() {
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w || w.isDestroyed()) continue;
    try { w.setTitleBarOverlay(w.__forceDarkOverlay ? titleBarColors(true) : titleBarColors()); } catch { /* 旧系统忽略 */ }
  }
  if (win && !win.isDestroyed() && !store.settings.mica) {
    try { win.setBackgroundColor(isDarkUi() ? '#151619' : '#eef0f4'); } catch { /* ignore */ }
  }
}
const store = require('./store');
const bili = require('./bili');
const updater = require('./updater');
const progress = require('./progress');

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('disable-features', 'HardwareMediaKeyHandling');

let win = null;
let fullscreenRestore = null; // 进入全屏前的窗口 bounds / 最大化状态（全屏期间临时去掉 resize 边框，退出时还原）

/** 默认窗口：主屏工作区面积的 3/5 左右（保持原 16:10 比例），高 DPI/小屏也不会超出屏幕 */
function defaultWindowSize() {
  const wa = screen.getPrimaryDisplay().workAreaSize;
  const sw = wa.width, sh = wa.height;
  const ratio = 1480 / 940;
  const area = sw * sh * 0.6;
  let w = Math.round(Math.sqrt(area * ratio));
  let h = Math.round(w / ratio);
  const minW = Math.min(1040, sw);
  const minH = Math.min(660, sh);
  w = Math.max(minW, Math.min(w, Math.round(sw * 0.94)));
  h = Math.max(minH, Math.min(h, Math.round(sh * 0.94)));
  return { width: w, height: h };
}

function createWindow() {
  const chrome = windowChrome();
  const initial = defaultWindowSize();
  win = new BrowserWindow({
    width: initial.width,
    height: initial.height,
    center: true,
    minWidth: 1040,
    minHeight: 660,
    backgroundColor: chrome.backgroundColor,
    backgroundMaterial: chrome.backgroundMaterial,
    title: 'BiliFlow',
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    titleBarStyle: 'hidden',
    thickFrame: true,
    titleBarOverlay: chrome.titleBarOverlay,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webSecurity: true,
      backgroundThrottling: false,
    },
  });

  if (chrome.mica) {
    // 这里以前硬写 'mica'，把构造函数里选好的 tabbed(Mica Alt) 又覆盖回标准 Mica，
    // 导致「材质选了强着色但启动后还是淡的」。必须用 chrome.backgroundMaterial。
    let kind = chrome.backgroundMaterial;
    try {
      win.setBackgroundMaterial(kind);
    } catch (e) {
      kind = 'mica';
      try { win.setBackgroundMaterial(kind); } catch (e2) { console.error('[mica] apply failed', e2.message); }
    }
    try { win.setBackgroundColor('#00000000'); } catch { /* ignore */ }
    win.__appliedMaterial = kind;
  }

  win.loadFile(path.join(__dirname, '..', 'src', 'index.html'));

  // Electron >= 36 把参数收进事件对象，旧版仍是位置参数
  win.webContents.on('console-message', (e, level, message, line, sourceId) => {
    const obj = e && typeof e === 'object' && 'message' in e ? e : null;
    const msg = obj ? obj.message : message;
    const ln = obj ? obj.lineNumber : line;
    const src = obj ? obj.sourceId : sourceId;
    console.log(`[renderer] ${msg}${src ? ` (${src}:${ln})` : ''}`);
  });
  win.webContents.on('render-process-gone', (e, d) => console.error('[renderer] gone', d));
  win.webContents.on('did-fail-load', (e, code, desc, url) => console.error('[renderer] load fail', code, desc, url));

  win.on('enter-full-screen', () => {
    // thickFrame 窗口全屏时客户区比屏幕小一圈（1440×960 屏幕里只有 1427×954，四周露出一圈窗口边框）。
    // 等系统全屏切换完成后再 setResizable(false) 去掉 WS_THICKFRAME：全屏立刻铺满；事件里同步调会把全屏打回去。
    setTimeout(() => {
      if (win && !win.isDestroyed() && win.isFullScreen()) {
        try { win.setResizable(false); } catch { /* ignore */ }
      }
    }, 280);
    win.webContents.send('fullscreen-change', true);
  });
  win.on('leave-full-screen', () => {
    try { if (win && !win.isDestroyed()) win.setResizable(true); } catch { /* ignore */ }
    const saved = fullscreenRestore;
    fullscreenRestore = null;
    if (saved) {
      setTimeout(() => {
        if (!win || win.isDestroyed() || win.isFullScreen()) return;
        try {
          if (saved.maximized) win.maximize();
          else win.setBounds(saved.bounds);
        } catch { /* ignore */ }
      }, 120);
    }
    win.webContents.send('fullscreen-change', false);
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http')) shell.openExternal(url);
    return { action: 'deny' };
  });

  updater.setWindow(win);
  if (process.argv.includes('--dev')) win.webContents.openDevTools({ mode: 'detach' });
  if (process.argv.includes('--shot')) captureAndQuit();
  win.on('closed', () => { win = null; });
}

async function captureAndQuit() {
  await new Promise((r) => setTimeout(r, process.argv.includes('--slow') ? 14000 : 5000));
  if (process.argv.includes('--play')) {
    try {
      const r = await win.webContents.executeJavaScript(`(async () => {
        const s = window.__debug.state;
        const l = s.lists.recommend || s.lists[s.view] || [];
        if (!l.length) return 'empty list';
        window.__debug.openPlayer(l, 0);
        // 跳过竖幅视频，找到横版视频再截（竖幅会触发竖屏布局，不适合剧场模式展示）
        for (let i = 0; i < 10; i++) {
          await new Promise((r) => setTimeout(r, 1300));
          const v = document.querySelector('.vp-stage video');
          if (v && v.videoWidth && v.videoHeight) {
            if (v.videoWidth >= v.videoHeight) return 'landscape@' + i;
            if (i + 1 < l.length) window.__debug.openPlayer(l, i + 1);
          }
        }
        return 'none-landscape';
      })()`);
      console.log('[shot] play ->', r);
      await new Promise((r2) => setTimeout(r2, 10000));
    } catch (e) {
      console.error('[shot] play failed', e.message);
    }
  }
  if (process.argv.includes('--vlayout')) {
    await win.webContents.executeJavaScript(`(() => {
      window.__debug.state.settings.layout = 'vertical';
      window.__debug.applyLayout();
    })()`);
    await new Promise((r) => setTimeout(r, 1200));
  }
  if (process.argv.includes('--narrow')) {
    await win.webContents.executeJavaScript(`(() => {
      const p = document.querySelector('#player');
      p.dataset.layout = 'vertical';
      p.style.setProperty('--stage-w', '520px');
      p.classList.remove('tight');
    })()`);
    await new Promise((r) => setTimeout(r, 1200));
  }
  if (process.argv.includes('--mica')) {
    const r = await win.webContents.executeJavaScript(`(async () => {
      const res = await window.bili.setMaterial(true);
      if (res && res.supported) document.body.classList.add('mica');
      return res;
    })()`);
    console.log('[mica]', JSON.stringify(r));
    await new Promise((r2) => setTimeout(r2, 1200));
  }
  if (process.argv.includes('--newwin')) {
    await win.webContents.executeJavaScript(`(() => {
      window.__debug.state.settings.openInNewWindow = true;
      document.querySelector('.card').click();
    })()`);
    await new Promise((r3) => setTimeout(r3, 7000));
    const all = BrowserWindow.getAllWindows();
    console.log('[newwin] windows =', all.length);
    const second = all.find((w) => w !== win);
    if (second) {
      try {
        const img = await second.webContents.capturePage();
        require('fs').writeFileSync(path.join(__dirname, '..', 'shot-player.png'), img.toPNG());
        console.log('[newwin] player window captured');
      } catch (e) { console.log('[newwin] capture failed', e.message); }
    }
  }
  if (process.argv.includes('--settings')) {
    await win.webContents.executeJavaScript(`document.querySelector('#settingsBtn').click()`);
    await new Promise((r) => setTimeout(r, 1500));
  }
  if (process.argv.includes('--ended')) {
    await win.webContents.executeJavaScript(`(async () => {
      for (let i = 0; i < 25; i++) {
        const v = [...document.querySelectorAll('.vp-stage video')].find((x) => x.duration > 0 && x.readyState >= 2);
        if (v) { v.currentTime = Math.max(0, v.duration - 0.8); return true; }
        await new Promise((r) => setTimeout(r, 300));
      }
      return false;
    })()`);
    await new Promise((r) => setTimeout(r, 5000));
  }
  if (process.argv.includes('--bgblack')) {
    await win.webContents.executeJavaScript(`(() => {
      window.__debug.state.settings.bg = 'black';
      window.__debug.applyLayout();
    })()`);
    await new Promise((r) => setTimeout(r, 600));
  }
  if (process.argv.includes('--swright')) {
    await win.webContents.executeJavaScript(`(() => {
      window.__debug.state.settings.switchPos = 'right';
      window.__debug.applyLayout();
    })()`);
    await new Promise((r) => setTimeout(r, 600));
  }
  if (process.argv.includes('--swsimple')) {
    await win.webContents.executeJavaScript(`(() => {
      window.__debug.state.settings.switchPos = 'simple';
      window.__debug.applyLayout();
    })()`);
    await new Promise((r) => setTimeout(r, 600));
  }
  if (process.argv.includes('--fs')) {
    await win.webContents.executeJavaScript(`window.__debug.toggleFullscreen()`);
    await new Promise((r) => setTimeout(r, 2000));
  }
  if (process.argv.includes('--diagcard')) {
    const info = await win.webContents.executeJavaScript(`(() => {
      const g = document.querySelector('#grid');
      const c = document.querySelector('.card');
      const t = c && c.querySelector('.thumb');
      const im = c && c.querySelector('img');
      return {
        gridClass: g && g.className,
        cardClass: c && c.className,
        thumb: t ? [t.offsetWidth, t.offsetHeight, getComputedStyle(t).aspectRatio, getComputedStyle(t).display] : null,
        img: im ? [im.offsetWidth, im.offsetHeight, im.complete, im.naturalWidth, im.src.slice(0, 60)] : null,
      };
    })()`);
    console.log('[diagcard]', JSON.stringify(info));
  }
  if (process.argv.includes('--msg')) {
    await win.webContents.executeJavaScript(`window.__debug.switchView('messages')`);
    await new Promise((r) => setTimeout(r, 4000));
  }
  if (process.argv.includes('--pop')) {
    await win.webContents.executeJavaScript(`document.querySelector('#accountBtn').click()`);
    await new Promise((r) => setTimeout(r, 2000));
  }
  if (process.argv.includes('--diagmsg')) {
    for (const fn of ['msgReply', 'msgLike']) {
      const r = await win.webContents.executeJavaScript(`window.bili.${fn}()`);
      const data = r && r.data;
      console.log('[diagmsg]', fn, r && r.ok, Array.isArray(data) ? data.length : typeof data, String(JSON.stringify(Array.isArray(data) ? data[0] : data)).slice(0, 240));
    }
  }
  if (process.argv.includes('--diaglive')) {
    const r = await win.webContents.executeJavaScript(`window.bili.live(1)`);
    console.log('[diaglive]', JSON.stringify(r).slice(0, 400));
  }
  if (process.argv.includes('--dmset')) {
    await new Promise((r) => setTimeout(r, 8000));
    const r = await win.webContents.executeJavaScript(`(() => {
      const b = document.querySelector('#dmBtn2');
      if (!b) return 'no btn';
      b.click();
      const p = document.querySelector('#dmSettings');
      const rect = p.getBoundingClientRect();
      return JSON.stringify({ hidden: p.hidden, left: Math.round(rect.left), top: Math.round(rect.top), w: Math.round(rect.width), h: Math.round(rect.height), vw: innerWidth });
    })()`);
    console.log('[dmset]', r);
    await new Promise((r2) => setTimeout(r2, 800));
  }
  if (process.argv.includes('--dmpop')) {
    const r = await win.webContents.executeJavaScript(`(async () => {
      // seek 到弹幕更密集的中段并保持播放，让弹幕渲染出来再点
      const v = document.querySelector('.vp-stage video');
      if (v && v.duration > 20) {
        v.currentTime = Math.min(120, v.duration * 0.25);
        try { await v.play(); } catch (e) {}
      }
      for (let i = 0; i < 25; i++) {
        const items = [...document.querySelectorAll('.dm-item')];
        if (items.length) {
          items[0].click();
          await new Promise((r) => setTimeout(r, 200));
          const pop = document.querySelector('#dmPop');
          const rect = pop.getBoundingClientRect();
          return 'clicked ' + items.length + '@' + i + ' hidden=' + pop.hidden
            + ' rect=' + JSON.stringify({ l: Math.round(rect.left), t: Math.round(rect.top), w: Math.round(rect.width), h: Math.round(rect.height), vw: innerWidth, vh: innerHeight });
        }
        await new Promise((r) => setTimeout(r, 700));
      }
      return 'no dm';
    })()`);
    console.log('[dmpop]', r);
    await new Promise((r2) => setTimeout(r2, 1000));
  }
  if (process.argv.includes('--dynup')) {
    await win.webContents.executeJavaScript(`window.__debug.switchView('dynamic')`);
    await new Promise((r) => setTimeout(r, 3000));
    const r = await win.webContents.executeJavaScript(`(() => {
      const items = document.querySelectorAll('.dyn-side-item');
      if (items.length > 1) items[1].click();
      return 'clicked, items=' + items.length;
    })()`);
    console.log('[dynup]', r);
    await new Promise((r2) => setTimeout(r2, 4000));
    const cards = await win.webContents.executeJavaScript(`document.querySelectorAll('.dyn-card').length`);
    const err = await win.webContents.executeJavaScript(`document.querySelector('.cmt-empty')?.textContent || ''`);
    console.log('[dynup] cards=', cards, 'tip=', err);
  }
  if (process.argv.includes('--view')) {
    const view = process.argv[process.argv.indexOf('--view') + 1] || 'rank';
    await win.webContents.executeJavaScript(`window.__debug.state.view=''; window.__debug.switchView ? window.__debug.switchView('${view}') : document.querySelector('[data-view="${view}"]').click()`);
    await new Promise((r) => setTimeout(r, 5000));
    console.log('[view]', view, await win.webContents.executeJavaScript(`document.querySelectorAll('.card').length`));
  }
  if (process.argv.includes('--dyndetail')) {
    await win.webContents.executeJavaScript(`(async () => {
      document.querySelector('.nav-item[data-view="dynamic"]').click();
      await new Promise((r) => setTimeout(r, 2600));
      const c = document.querySelector('.dyn-card');
      if (c) c.click();
      return Boolean(c);
    })()`);
    await new Promise((r) => setTimeout(r, 2600));
  }
  if (process.argv.includes('--selopen')) {
    await win.webContents.executeJavaScript(`(() => {
      document.querySelector('#settingsBtn').click();
      const b = document.querySelector('.sel-btn');
      if (b) b.click();
      return Boolean(b);
    })()`);
    await new Promise((r) => setTimeout(r, 900));
  }
  if (process.argv.includes('--cliptest')) {
    clipboard.writeText('https://www.bilibili.com/video/BV1GJ411x7h7');
    await new Promise((r) => setTimeout(r, 2400));
    const r = await win.webContents.executeJavaScript(`window.bili.notifyLink('https://www.bilibili.com/video/BV1GJ411x7h7')`);
    console.log('[cliptest] notifyLink returned', r, 'supported=', Notification.isSupported());
    await new Promise((r2) => setTimeout(r2, 1200));
  }
  if (process.argv.includes('--linktest')) {
    const r = await win.webContents.executeJavaScript(`(async () => {
      const inp = document.querySelector('#searchInput');
      inp.value = 'https://www.bilibili.com/video/BV1GJ411x7h7';
      document.querySelector('#searchForm').requestSubmit();
      await new Promise((rr) => setTimeout(rr, 4500));
      const v = document.querySelector('.vp-stage video');
      return JSON.stringify({ playerOpen: !document.querySelector('#player').hidden, title: (document.querySelector('.js-title') || {}).textContent || '', videoSrc: Boolean(v && v.currentSrc) });
    })()`);
    console.log('[linktest]', r);
    await new Promise((r2) => setTimeout(r2, 800));
  }
  if (process.argv.includes('--verify3')) {
    const r = await win.webContents.executeJavaScript(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const out = {};
      document.querySelector('#settingsBtn').click();
      await wait(900);
      const cb = document.querySelector('#micaSelect');
      const fire = async (v) => { cb.checked = v; cb.dispatchEvent(new Event('change', { bubbles: true })); await wait(700); };
      await fire(false); await fire(true);
      out.micaChecked = cb.checked;
      out.micaSetting = window.__debug.state.settings.mica;
      const row = document.querySelector('#micaStrengthRow');
      out.rowDisabled = row.classList.contains('disabled');
      out.rowPE = getComputedStyle(row).pointerEvents;
      await fire(false); await fire(true); await fire(false); await fire(true);
      out.rowDisabledAfter4 = row.classList.contains('disabled');
      out.modeDisabled = document.querySelector('#micaModeRow').classList.contains('disabled');
      window.__debug.openSpace(3546640182937749, '弗朗斯乔');
      await wait(2600);
      const bar = document.querySelector('#spaceBar');
      out.barBgTop = getComputedStyle(bar).backgroundColor;
      out.barStuckTop = bar.classList.contains('stuck');
      const sc = document.querySelector('#spaceScroll');
      sc.scrollTop = 600;
      await wait(700);
      out.barStuckAfter = bar.classList.contains('stuck');
      sc.scrollTop = 0;
      await wait(400);
      out.barBgBack = getComputedStyle(bar).backgroundColor;
      return JSON.stringify(out);
    })()`);
    console.log('[verify3]', r);
    await new Promise((r2) => setTimeout(r2, 600));
  }
  if (process.argv.includes('--verify2')) {
    const r = await win.webContents.executeJavaScript(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const out = {};
      const dynBtn = document.querySelector('.nav-item[data-view="dynamic"]');
      if (dynBtn) dynBtn.click();
      await wait(2500);
      out.dynVisible = !document.querySelector('#dynPage').hidden;
      const inp = document.querySelector('#searchInput');
      inp.value = '音乐';
      document.querySelector('#searchForm').requestSubmit();
      await wait(3500);
      out.search = {
        contentVisible: !document.querySelector('#content').hidden,
        dynHidden: document.querySelector('#dynPage').hidden,
        cards: document.querySelectorAll('#grid .card').length,
        view: window.__debug.state.view,
        kw: window.__debug.state.keyword,
      };
      dynBtn.click();
      await wait(2500);
      const author = document.querySelector('.dyn-author');
      out.authorClickable = Boolean(author);
      if (author) author.click();
      await wait(2200);
      out.spaceShown = !document.querySelector('#spacePage').hidden;
      const back = document.querySelector('#spaceBack');
      if (back) back.click();
      await wait(800);
      out.backToDynamic = !document.querySelector('#dynPage').hidden && document.querySelector('#spacePage').hidden;
      const card = document.querySelector('#grid .card');
      out.cardCursor = card ? getComputedStyle(card).cursor : null;
      out.titleCursor = card && card.querySelector('h3') ? getComputedStyle(card.querySelector('h3')).cursor : null;
      out.upCursor = card && card.querySelector('.up') ? getComputedStyle(card.querySelector('.up')).cursor : null;
      return JSON.stringify(out);
    })()`);
    console.log('[verify2]', r);
    await new Promise((r2) => setTimeout(r2, 1200));
  }
  if (process.argv.includes('--triple')) {
    await new Promise((r) => setTimeout(r, 3500));
    const r = await win.webContents.executeJavaScript(`(async () => {
      const btn = [...document.querySelectorAll('.js-like')].find((b) => b.offsetParent !== null);
      if (!btn) return 'no btn';
      const svg = btn.querySelector('svg');
      const rect = svg.getBoundingClientRect();
      btn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse', clientX: rect.left + 5, clientY: rect.top + 5 }));
      await new Promise((rr) => setTimeout(rr, 120));
      const early = Boolean(btn.querySelector('.like-ring'));
      await new Promise((rr) => setTimeout(rr, 780));
      const ring = btn.querySelector('.like-ring');
      return JSON.stringify({ earlyRing: early, ring: Boolean(ring), w: ring ? ring.offsetWidth : 0, h: ring ? ring.offsetHeight : 0 });
    })()`);
    console.log('[triple]', r);
  }
  if (process.argv.includes('--space')) {
    const r = await win.webContents.executeJavaScript(`(async () => {
      for (let i = 0; i < 40; i++) {
        const el = document.querySelector('.card .up');
        if (el && el.style.cursor === 'pointer') { el.click(); return 'clicked'; }
        await new Promise((r2) => setTimeout(r2, 500));
      }
      return 'no up';
    })()`);
    console.log('[space]', r);
    await new Promise((r3) => setTimeout(r3, 3200));
    if (process.argv.includes('--spacediag')) {
      const s = await win.webContents.executeJavaScript(`(() => {
        const q = (sel) => document.querySelector(sel);
        const txt = (sel) => { const el = q(sel); return el ? el.textContent.replace(/\\s+/g, ' ').trim().slice(0, 80) : null; };
        return {
          shown: !q('#spacePage').hidden,
          name: txt('#spaceName'), sign: txt('#spaceSign'), uid: txt('#spaceUid'),
          stats: txt('#spaceStats'), tabs: [...document.querySelectorAll('#spaceTabs button')].map((b) => b.textContent.trim() + (b.classList.contains('active') ? '*' : '') + (b.hidden ? '(hidden)' : '')).join(' | '),
          banner: q('#spaceBannerImg') ? (q('#spaceBannerImg').naturalWidth + 'x' + q('#spaceBannerImg').naturalHeight) : null,
          avatar: q('#spaceAvatar') ? q('#spaceAvatar').naturalWidth : null,
          badges: ['spaceLevel', 'spaceVip', 'spaceOfficial', 'spaceSex', 'spacePendant'].map((id) => { const el = q('#' + id); return id + '=' + (el && !el.hidden ? (el.textContent.trim() || 'icon') : 'hidden'); }).join(','),
          follow: txt('#spaceFollowBtn'),
          toolbar: q('#spaceToolbar') ? (q('#spaceToolbar').hidden ? 'hidden' : txt('#spaceToolbar')) : null,
          cards: document.querySelectorAll('#spaceVideos .card').length,
          seasons: document.querySelectorAll('#spaceSeasons .sp-season').length,
          empty: [...document.querySelectorAll('#spaceVideos .space-empty, #spaceSeasons .space-empty')].map((el) => el.textContent.trim()).join(' / '),
          more: txt('#spaceMore'),
          overflowX: q('#spaceScroll') ? q('#spaceScroll').scrollWidth + '/' + q('#spaceScroll').clientWidth : null,
        };
      })()`);
      console.log('[spacediag]', JSON.stringify(s));
      if (process.argv.includes('--spaceseason') && s.seasons) {
        await win.webContents.executeJavaScript(`document.querySelector('#spaceSeasons .sp-season').click()`);
        await new Promise((r4) => setTimeout(r4, 4000));
        const s2 = await win.webContents.executeJavaScript(`({ title: document.querySelector('#seasonTitle').textContent, cards: document.querySelectorAll('#spaceSeasonVideos .card').length, sub: !document.querySelector('#spaceSeasonSub').hidden })`);
        console.log('[spacediag-season]', JSON.stringify(s2));
      }
      if (process.argv.includes('--spacewalk')) {
        // 逐个 tab 走一遍：每一步截图到临时目录并打印状态
        const { nativeImage } = require('electron');
        const walkFs = require('fs');
        const walkCap = async (name) => {
          const img = await win.webContents.capturePage();
          const out = path.join(app.getPath('temp'), `bili-space-${name}.jpg`);
          walkFs.writeFileSync(out, img.resize({ width: 1440 }).toJPEG(82));
          return out;
        };
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const peek = (label) => win.webContents.executeJavaScript(`(() => ({
          tab: [...document.querySelectorAll('#spaceTabs button')].filter((b) => b.classList.contains('active')).map((b) => b.textContent.trim()).join(''),
          cards: document.querySelectorAll('#spaceVideos:not([hidden]) .card, #spaceSeasonVideos:not([hidden]) .card').length,
          dyns: document.querySelectorAll('#spaceDyns .dyn-card').length,
          seasons: document.querySelectorAll('#spaceSeasons:not([hidden]) .sp-season').length,
          empty: [...document.querySelectorAll('.space-body .space-empty')].filter((el) => el.offsetParent).map((el) => el.textContent.replace(/\\s+/g, ' ').trim()).join(' / '),
          more: (document.querySelector('#spaceMore:not([hidden])') || {}).textContent || '',
          sub: !document.querySelector('#spaceSeasonSub').hidden,
          title: document.querySelector('#seasonTitle').textContent,
          count: document.querySelector('#spaceCount').textContent + ' | ' + document.querySelector('#seasonCount').textContent,
          scrollTop: document.querySelector('#spaceScroll').scrollTop,
        }))()`).then((r) => console.log('[spacewalk] ' + label + ' ' + JSON.stringify(r)));
        const click = (sel) => win.webContents.executeJavaScript(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; el.click(); return true; })()`);

        await click('#spaceTabs [data-tab="dynamic"]'); await wait(4500);
        await peek('dynamic'); console.log('[spacewalk] shot ' + await walkCap('dynamic'));
        await click('#spaceTabs [data-tab="season"]'); await wait(1500);
        await peek('season'); console.log('[spacewalk] shot ' + await walkCap('season'));
        await click('#spaceSeasons .sp-season'); await wait(4500);
        await peek('season-detail'); console.log('[spacewalk] shot ' + await walkCap('season-detail'));
        await click('#spaceSeasonBack'); await wait(800);
        await click('#spaceTabs [data-tab="video"]'); await wait(1200);
        await click('#spaceSorts [data-order="click"]'); await wait(4500);
        await peek('sort-click'); console.log('[spacewalk] shot ' + await walkCap('sort-click'));
        await win.webContents.executeJavaScript(`(() => { const i = document.querySelector('#spaceSearchInput'); i.value = 'Boss'; document.querySelector('#spaceSearchForm').requestSubmit(); })()`);
        await wait(4500);
        await peek('search'); console.log('[spacewalk] shot ' + await walkCap('search'));
        await win.webContents.executeJavaScript(`document.querySelector('#spaceScroll').scrollTop = 900`).catch(() => {});
        await wait(3000);
        await peek('scrolled'); console.log('[spacewalk] shot ' + await walkCap('scrolled'));
        // 清掉搜索后滚到底，验证自动加载下一页
        await click('#spaceSearchClear'); await wait(4500);
        await win.webContents.executeJavaScript(`(() => { const el = document.querySelector('#spaceScroll'); el.scrollTop = el.scrollHeight; })()`);
        await wait(5000);
        await peek('load-more');
        await win.webContents.executeJavaScript(`(() => { const el = document.querySelector('#spaceScroll'); el.scrollTop = el.scrollHeight; })()`);
        await wait(5000);
        await peek('load-more-2');
        // 窗口拉到最小尺寸，检查资料区换行后排版有没有错位
        win.setSize(1040, 680); await wait(1500);
        await win.webContents.executeJavaScript(`document.querySelector('#spaceScroll').scrollTop = 0`);
        await wait(600);
        console.log('[spacewalk] narrow ' + await walkCap('narrow'));
      }
    }
  }
  if (process.argv.includes('--sp')) {
    const ok = await win.webContents.executeJavaScript(`(() => {
      const i = document.querySelector('#searchInput');
      i.focus();
      i.dispatchEvent(new Event('focus'));
      const p = document.querySelector('#searchPanel');
      return p && !p.hidden;
    })()`);
    const diag = await win.webContents.executeJavaScript(`(() => {
      const p = document.querySelector('#searchPanel');
      const r = p.getBoundingClientRect();
      return JSON.stringify({ hidden: p.hidden, disp: getComputedStyle(p).display, z: getComputedStyle(p).zIndex, rect: { l: Math.round(r.left), t: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }, hot: document.querySelectorAll('.sp-hot-item').length, chips: document.querySelectorAll('.sp-chip').length });
    })()`);
    console.log('[sp] open=' + ok + ' ' + diag);
    await new Promise((r) => setTimeout(r, 2600));
  }
  if (process.argv.includes('--navtest')) {
    const r = await win.webContents.executeJavaScript(`(async () => {
      const out = [];
      for (const v of ['mine', 'recommend', 'dynamic']) {
        const b = document.querySelector('.nav-item[data-view="' + v + '"]');
        b.click();
        await new Promise((rr) => setTimeout(rr, 320));
        const items = [...document.querySelectorAll('.nav-item')].map((x) => {
          const cs = getComputedStyle(x);
          return x.dataset.view + '|cls=' + x.className + '|color=' + cs.color + '|' + x.querySelector('span').textContent;
        });
        out.push('CLICK ' + v + ' -> ' + JSON.stringify(items));
      }
      return out.join(' || ');
    })()`);
    console.log('[navtest] ' + r);
    await new Promise((r2) => setTimeout(r2, 600));
  }
  if (process.argv.includes('--minetab')) {
    const tab = process.argv[process.argv.indexOf('--minetab') + 1] || 'history';
    await win.webContents.executeJavaScript(`(() => {
      const b = document.querySelector('#mineTabs button[data-tab="${tab}"]');
      if (b) b.click();
      return !!b;
    })()`);
    await new Promise((r) => setTimeout(r, 3500));
  }
  if (process.argv.includes('--favscroll')) {
    for (let i = 0; i < 4; i++) {
      const n = await win.webContents.executeJavaScript(`(() => {
        const el = document.querySelector('#minePage');
        if (el) el.scrollTop = el.scrollHeight;
        return document.querySelectorAll('#favGridWrap .card').length;
      })()`);
      console.log('[favscroll] round', i, 'cards=', n);
      await new Promise((r) => setTimeout(r, 2200));
    }
    const n = await win.webContents.executeJavaScript(`document.querySelectorAll('#favGridWrap .card').length`);
    console.log('[favscroll] FINAL cards=', n);
  }
  if (process.argv.includes('--comment')) {
    await win.webContents.executeJavaScript(`window.__debug.showPanel('comment')`);
    await new Promise((r) => setTimeout(r, 4500));
  }
  if (process.argv.includes('--related')) {
    await win.webContents.executeJavaScript(`window.__debug.showPanel('related')`);
    await new Promise((r) => setTimeout(r, 3000));
  }
  if (process.argv.includes('--fade')) {
    await win.webContents.executeJavaScript(`window.__debug && (window.__debug.state.settings.anim = 'fade')`);
  }
  if (process.argv.includes('--slowanim')) {
    await win.webContents.executeJavaScript(`(() => {
      const s = document.createElement('style');
      s.textContent = '.vp-stage{transition-duration:1.6s !important}';
      document.head.appendChild(s);
    })()`);
  }
  if (process.argv.includes('--next')) {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Down' });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Down' });
    if (process.argv.includes('--mid')) {
      await new Promise((r) => setTimeout(r, 170));
      try {
        const img = await win.webContents.capturePage();
        const out = app.isPackaged
          ? path.join(app.getPath('temp'), 'bili-vertical-mid.png')
          : path.join(__dirname, '..', 'shot-mid.png');
        require('fs').writeFileSync(out, img.toPNG());
        console.log('[shot] mid saved', out);
      } catch { /* ignore */ }
    }
    await new Promise((r) => setTimeout(r, 9000));
  }
  if (process.argv.includes('--login')) {
    try {
      await win.webContents.executeJavaScript(`document.querySelector('#accountBtn')?.click()`);
      await new Promise((r) => setTimeout(r, 5000));
    } catch (e) {
      console.error('[shot] login failed', e.message);
    }
  }
  if (process.argv.includes('--search')) {
    try {
      await win.webContents.executeJavaScript(`(() => {
        const i = document.querySelector('#searchInput');
        i.value = '吹口哨';
        document.querySelector('#searchForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      })()`);
      await new Promise((r) => setTimeout(r, 6000));
    } catch (e) {
      console.error('[shot] search failed', e.message);
    }
  }
  if (process.argv.includes('--upcard')) {
    // 搜索 UP 主名字，检查结果顶部的 UP 主卡片
    const kwArg = process.argv.find((a) => a.startsWith('--kw='));
    const kw = kwArg ? decodeURIComponent(kwArg.slice(5)) : '影视飓风';
    await win.webContents.executeJavaScript(`window.__debug.submitSearch(${JSON.stringify(kw)})`);
    await new Promise((r) => setTimeout(r, 6500));
    const s = await win.webContents.executeJavaScript(`(() => {
      const q = (sel) => document.querySelector(sel);
      const box = q('#upCard');
      return {
        hidden: box.hidden, size: [box.offsetWidth, box.offsetHeight],
        name: (q('.upc-name') || {}).textContent, live: Boolean(q('.upc-live')), follow: (q('.upc-follow') || {}).textContent,
        meta: (q('.upc-meta') || {}).textContent, honour: (q('.upc-honour') || {}).textContent,
        videos: document.querySelectorAll('.upc-videos .card').length, grid: document.querySelectorAll('#grid .card').length,
        overflow: q('#content').scrollWidth + '/' + q('#content').clientWidth,
      };
    })()`);
    console.log('[upcard]', JSON.stringify(s));
    if (process.argv.includes('--upcardnarrow')) {
      win.setSize(1040, 680);
      await new Promise((r) => setTimeout(r, 1500));
    }
    if (process.argv.includes('--upcardwalk')) {
      const ev = (code) => win.webContents.executeJavaScript(code);
      const pause = (ms) => new Promise((r) => setTimeout(r, ms));
      await ev(`document.querySelector('.upc-name').click()`);
      await pause(3500);
      console.log('[upcardwalk] space ' + JSON.stringify(await ev(`({ shown: !document.querySelector('#spacePage').hidden, cardHidden: document.querySelector('#upCard').hidden, name: document.querySelector('#spaceName').textContent, tab: (document.querySelector('#spaceTabs .active') || {}).textContent })`)));
      await ev(`document.querySelector('#spaceBack').click()`);
      await pause(1500);
      console.log('[upcardwalk] back ' + JSON.stringify(await ev(`({ view: window.__debug.state.view, cardHidden: document.querySelector('#upCard').hidden, videos: document.querySelectorAll('.upc-videos .card').length })`)));
      await ev(`window.__debug.switchView('recommend')`);
      await pause(1500);
      console.log('[upcardwalk] recommend ' + JSON.stringify(await ev(`({ view: window.__debug.state.view, cardHidden: document.querySelector('#upCard').hidden })`)));
      await ev(`window.__debug.switchView('search')`);
      await pause(1500);
      console.log('[upcardwalk] search-again ' + JSON.stringify(await ev(`({ view: window.__debug.state.view, cardHidden: document.querySelector('#upCard').hidden })`)));
    }
  }
  if (process.argv.includes('--scroll')) {
    try {
      await win.webContents.executeJavaScript(`(() => {
        const c = document.querySelector('#content');
        c.scrollTop = c.scrollHeight;
        return document.querySelectorAll('.card').length;
      })()`);
      await new Promise((r) => setTimeout(r, 5000));
      const n = await win.webContents.executeJavaScript(`document.querySelectorAll('.card').length`);
      console.log('[shot] cards after scroll =', n);
    } catch (e) {
      console.error('[shot] scroll failed', e.message);
    }
  }
  if (process.argv.includes('--diag')) {
    try {
      const info = await win.webContents.executeJavaScript(`(() => {
        const cards = [...document.querySelectorAll('.card')].slice(0, 6);
        return cards.map((c) => {
          const t = c.querySelector('.thumb');
          const img = c.querySelector('img');
          const cs = getComputedStyle(c);
          const r = c.getBoundingClientRect();
          return {
            pos: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)],
            opacity: cs.opacity,
            thumb: t ? [t.offsetWidth, t.offsetHeight, getComputedStyle(t).aspectRatio] : null,
            img: img ? [img.offsetWidth, img.offsetHeight, img.complete, img.naturalWidth] : null,
          };        });
      })()`);
      console.log('[diag]', JSON.stringify(info, null, 1));
    } catch (e) {
      console.error('[diag] failed', e.message);
    }
  }
  if (process.argv.includes('--diagui')) {
    const info = await win.webContents.executeJavaScript(`(() => {
      const sw = document.querySelector('#switchCtl');
      const r = sw.getBoundingClientRect();
      return { pos: sw.dataset.pos, rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)], right: getComputedStyle(sw).right, left: getComputedStyle(sw).left };
    })()`);
    console.log('[diagui]', JSON.stringify(info));
  }
  if (process.argv.includes('--diagvp')) {
    try {
      const info = await win.webContents.executeJavaScript(`(() => {
        const side = document.querySelector('.vp-side');
        const panel = document.querySelector('.vp-panel.active');
        const cs = side ? getComputedStyle(side) : null;
        return {
          layout: document.querySelector('#player').dataset.layout,
          sideBg: cs && cs.backgroundColor,
          sideZ: cs && cs.zIndex,
          panel: panel && panel.dataset.panel,
          panelDisplay: panel && getComputedStyle(panel).display,
          text: panel ? panel.innerText.replace(/\\s+/g, ' ').slice(0, 180) : null,
          title: document.querySelector('.js-title') && document.querySelector('.js-title').textContent,
        };
      })()`);
      console.log('[diagvp]', JSON.stringify(info));
    } catch (e) {
      console.error('[diagvp] failed', e.message);
    }
  }
  if (process.argv.includes('--diagpanel')) {
    const dump = () => win.webContents.executeJavaScript(`(() => {
      const act = window.__debug.stages.findIndex((s) => s.el.dataset.state !== 'off');
      return {
        active: act,
        busy: window.__debug.P.busy,
        index: window.__debug.P.index,
        stages: window.__debug.stages.map((s) => ({
          state: s.el.dataset.state || 'on',
          tf: s.el.style.transform, op: s.el.style.opacity, vis: s.el.style.visibility,
          ready: s.video.readyState, paused: s.video.paused, t: +s.video.currentTime.toFixed(1),
          hasSrc: Boolean(s.video.src),
        })),
        sideScroll: Math.round(document.querySelector('.vp-side-body').scrollTop),
        wheelLog: (window.__wheelLog || []).slice(-4),
        panel: (document.querySelector('.vp-side-tab.active') || {}).dataset?.panel,
        cmtCount: document.querySelectorAll('.cmt-item').length,
      };
    })()`);
    await win.webContents.executeJavaScript(`(() => {
      window.__wheelLog = [];
      document.addEventListener('wheel', (e) => {
        window.__wheelLog.push([e.deltaY, (e.target.className || e.target.tagName).toString().slice(0, 30), e.defaultPrevented]);
      }, true);
      window.__debug.showPanel('comment');
    })()`);
    await new Promise((r) => setTimeout(r, 2500));
    console.log('[diagpanel] comment-open', JSON.stringify(await dump()));
    const wr = await win.webContents.executeJavaScript(`(() => {
      const side = document.querySelector('.vp-side');
      const r = side.getBoundingClientRect();
      return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)];
    })()`);
    console.log('[diagpanel] side-metrics', await win.webContents.executeJavaScript(`(() => {
      const s = document.querySelector('.vp-side-body');
      return JSON.stringify([s.scrollTop, s.clientHeight, s.scrollHeight, getComputedStyle(s).overflowY]);
    })()`));
    win.webContents.sendInputEvent({ type: 'mouseWheel', x: wr[0], y: wr[1], deltaX: 0, deltaY: -600 });
    await new Promise((r) => setTimeout(r, 600));
    console.log('[diagpanel] comment-wheel', JSON.stringify(await dump()));
    // 侧栏直接 programmatic 滚动，验证不触发切视频 + 滚到底自动加载
    console.log('[diagpanel] prog-scroll', await win.webContents.executeJavaScript(`(() => {
      const s = document.querySelector('.vp-side-body');
      s.scrollTop = 500;
      return JSON.stringify([s.scrollTop, s.scrollHeight]);
    })()`));
    await win.webContents.executeJavaScript(`(() => { const s = document.querySelector('.vp-side-body'); s.scrollTop = s.scrollHeight; })()`);
    await new Promise((r) => setTimeout(r, 2500));
    console.log('[diagpanel] comment-bottom', JSON.stringify(await dump()));
    await win.webContents.executeJavaScript(`window.__debug.showPanel('related')`);
    await new Promise((r) => setTimeout(r, 1500));
    console.log('[diagpanel] related-open', JSON.stringify(await dump()));
    const sr = await win.webContents.executeJavaScript(`(() => {
      const r = document.querySelector('#stages').getBoundingClientRect();
      return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)];
    })()`);
    win.webContents.sendInputEvent({ type: 'mouseWheel', x: sr[0], y: sr[1], deltaX: 0, deltaY: -240 });
    await new Promise((r) => setTimeout(r, 500));
    win.webContents.sendInputEvent({ type: 'mouseWheel', x: sr[0], y: sr[1], deltaX: 0, deltaY: -240 });
    await new Promise((r) => setTimeout(r, 3000));
    console.log('[diagpanel] stage-wheel', JSON.stringify(await dump()));
    // 快速连切两次，验证竞态修复：最终 active 舞台必须可见且在播放
    await win.webContents.executeJavaScript(`window.__debug.go(window.__debug.P.index + 1)`);
    await new Promise((r) => setTimeout(r, 450));
    await win.webContents.executeJavaScript(`window.__debug.go(window.__debug.P.index + 1)`);
    await new Promise((r) => setTimeout(r, 3000));
    console.log('[diagpanel] rapid-switch', JSON.stringify(await dump()));
  }
  if (process.argv.includes('--diagchrome')) {
    const info = await win.webContents.executeJavaScript(`(() => {
      const bar = document.querySelector('.topbar');
      const r = bar.getBoundingClientRect();
      const at = (x, y) => {
        const el = document.elementFromPoint(x, y);
        if (!el) return null;
        const chain = [];
        for (let n = el; n && n !== document.body; n = n.parentElement) {
          const rg = getComputedStyle(n).webkitAppRegion;
          if (rg && rg !== 'none') chain.push([n.className.toString().slice(0, 24), rg]);
        }
        return chain[0] || [el.className.toString().slice(0, 24), 'none'];
      };
      return {
        htmlBg: getComputedStyle(document.documentElement).backgroundColor,
        bodyBg: getComputedStyle(document.body).backgroundColor,
        bodyMica: document.body.classList.contains('mica'),
        topbarRegion: getComputedStyle(bar).webkitAppRegion,
        probeEmpty: at(Math.round(r.x + r.width * 0.62), Math.round(r.y + 8)),
        probeLogo: at(Math.round(r.x + 30), Math.round(r.y + r.height / 2)),
        probeTab: at(Math.round(r.x + 150), Math.round(r.y + r.height / 2)),
        // 沿顶栏横向扫一遍，统计真正可拖拽的像素占比（tabs 是 flex:1，容易吃掉整条）
        dragRatio: (() => {
          let drag = 0, total = 0;
          for (let x = Math.round(r.x) + 2; x < r.right - 120; x += 8) {
            const c = at(x, Math.round(r.y + r.height / 2));
            total += 1;
            if (c && c[1] === 'drag') drag += 1;
          }
          return total ? Math.round((drag / total) * 100) + '%' : 'n/a';
        })(),
        barRect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)],
      };
    })()`);
    console.log('[diagchrome]', JSON.stringify(info));
  }
  // 量首页各层的「遮罩浓度」：Mica 之上每盖一层半透明深色，壁纸就淡一分。
  // 累乘各层 alpha 得到壁纸最终可见度，用来对标 Word 那种明显透出的观感。
  if (process.argv.includes('--diagveil')) {
    const veil = await win.webContents.executeJavaScript(`(() => {
      const alpha = (c) => {
        const m = /rgba?\\(([^)]+)\\)/.exec(c || '');
        if (!m) return 0;
        const p = m[1].split(',').map((x) => parseFloat(x));
        return p.length > 3 ? p[3] : 1;
      };
      const probe = (sel) => {
        const el = document.querySelector(sel);
        if (!el) return { sel, missing: true };
        const cs = getComputedStyle(el);
        const a = alpha(cs.backgroundColor);
        return { sel, bg: cs.backgroundColor, veil: a, blur: cs.backdropFilter === 'none' ? '' : cs.backdropFilter };
      };
      const rows = ['.shell', '.sidebar', '.main', '.topbar', '.content', '.card .thumb'].map(probe);
      // 内容区是壁纸可见度的主战场：sidebar/topbar 之外的整片区域
      const contentVeil = alpha(getComputedStyle(document.querySelector('.content')).backgroundColor);
      return {
        bodyMica: document.body.classList.contains('mica'),
        rows,
        // 壁纸透过内容区后还剩多少（1=完全透出，0=完全看不见）
        wallpaperVisible: +(1 - contentVeil).toFixed(3),
      };
    })()`);
    // 材质本身才是「看不看得出壁纸」的第一因素：tabbed=Mica Alt(强着色)，mica=标准(很淡)
    // Electron 33 无 getBackgroundMaterial()，读我们自己记录的实际 set 成功值
    veil.material = win.__appliedMaterial || 'unknown';
    veil.micaMode = store.settings.micaMode;
    veil.strength = store.settings.micaStrength;
    veil.winBg = win.getBackgroundColor();
    console.log('[diagveil]', JSON.stringify(veil, null, 1));
    // 面积加权遮挡扫描：不猜类名，直接按「面积 × 不透明度」排序，
    // 找出真正吃掉壁纸的大块头（卡片底、分区标题、tab 条之类容易漏适配）。
    const cover = await win.webContents.executeJavaScript(`(() => {
      const vw = innerWidth, vh = innerHeight, area = vw * vh;
      const a = (c) => { const m = /rgba?\\(([^)]+)\\)/.exec(c||''); if(!m) return 0; const p=m[1].split(',').map(Number); return p.length>3?p[3]:1; };
      const name = (e) => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\\s+/).slice(0,3).join('.') : '');
      const out = [];
      for (const e of document.querySelectorAll('body *')) {
        const cs = getComputedStyle(e);
        if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity === 0) continue;
        const r = e.getBoundingClientRect();
        if (r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) continue;
        const w = Math.min(r.right, vw) - Math.max(r.left, 0);
        const h = Math.min(r.bottom, vh) - Math.max(r.top, 0);
        const frac = (w * h) / area;
        if (frac < 0.02) continue;
        const alpha = a(cs.backgroundColor);
        if (alpha <= 0.001) continue;
        out.push({ el: name(e), areaPct: +(frac * 100).toFixed(1), alpha: +alpha.toFixed(3), weight: +(frac * alpha).toFixed(3) });
      }
      out.sort((x, y) => y.weight - x.weight);
      return out.slice(0, 14);
    })()`);
    console.log('[diagveil] cover', JSON.stringify(cover));
    // 各档位扫描：确认强度真的驱动遮罩，且极端值不把文字对比度搞崩
    for (const s of [0, 30, 70, 100]) {
      await win.webContents.executeJavaScript(`(() => {
        window.__debug.state.settings.micaStrength = ${s};
        window.__debug.applyMicaStrength();
      })()`);
      await new Promise((r) => setTimeout(r, 350));
      console.log('[diagveil] strength=' + s, JSON.stringify(await win.webContents.executeJavaScript(`(() => {
        const a = (c) => { const m = /rgba?\\(([^)]+)\\)/.exec(c||''); if(!m) return 0; const p=m[1].split(',').map(Number); return p.length>3?p[3]:1; };
        const g = (sel) => { const e=document.querySelector(sel); return e? +a(getComputedStyle(e).backgroundColor).toFixed(3) : null; };
        const cs = getComputedStyle(document.querySelector('.content'));
        return {
          veilVar: getComputedStyle(document.documentElement).getPropertyValue('--mica-veil').trim(),
          sidebar: g('.sidebar'), topbar: g('.topbar'), content: g('.content'),
          topbarBlur: getComputedStyle(document.querySelector('.topbar')).backdropFilter,
          wallpaperVisible: +(1 - a(cs.backgroundColor)).toFixed(3),
          textColor: getComputedStyle(document.querySelector('.card-title') || document.body).color,
        };
      })()`)));
    }
    // 材质档位切换：确认 tabbed(Mica Alt) 真被系统接受，而不是静默退回 mica
    for (const mode of ['mica', 'acrylic', 'strong']) {
      const r = await win.webContents.executeJavaScript(`window.bili.setMaterial({ on: true, mode: '${mode}' })`);
      await new Promise((rr) => setTimeout(rr, 600));
      console.log('[diagveil] mode=' + mode, JSON.stringify({
        ipc: r,
        actual: win.__appliedMaterial || 'unknown',
        winBg: win.getBackgroundColor(),
        stored: store.settings.micaMode,
      }));
    }
    // 滑杆 UI 与置灰联动
    await win.webContents.executeJavaScript(`window.__debug.switchView('settings')`).catch(() => {});
    await new Promise((r) => setTimeout(r, 900));
    console.log('[diagveil] ui', JSON.stringify(await win.webContents.executeJavaScript(`(() => {
      const sl = document.querySelector('#micaStrength');
      const row = document.querySelector('#micaStrengthRow');
      const sel = document.querySelector('#micaMode');
      if (!sl) return { missing: true };
      return {
        value: sl.value, label: document.querySelector('#micaStrengthVal').textContent,
        rowDisabled: row.classList.contains('disabled'),
        micaOn: document.body.classList.contains('mica'),
        sliderWidth: Math.round(sl.getBoundingClientRect().width),
        modeValue: sel && sel.value,
        modeDisabled: document.querySelector('#micaModeRow').classList.contains('disabled'),
      };
    })()`)));
    // 关掉 Mica 时两行都要置灰，开回来要恢复
    console.log('[diagveil] off', JSON.stringify(await win.webContents.executeJavaScript(`(() => {
      window.__debug.state.settings.mica = false; window.__debug.syncMicaStrengthUi();
      const off = { strength: document.querySelector('#micaStrengthRow').classList.contains('disabled'), mode: document.querySelector('#micaModeRow').classList.contains('disabled') };
      window.__debug.state.settings.mica = true; window.__debug.syncMicaStrengthUi();
      const on = { strength: document.querySelector('#micaStrengthRow').classList.contains('disabled'), mode: document.querySelector('#micaModeRow').classList.contains('disabled') };
      return { off, on };
    })()`)));
    await win.webContents.executeJavaScript(`(() => { window.__debug.state.settings.micaStrength = 80; window.__debug.applyMicaStrength(); window.__debug.switchView('recommend'); })()`);
  }
  // 逐层扫描：找出全屏时把系统 Mica 盖住的不透明背景。
  // Mica 是窗口背后的系统层，任何 alpha=1 且铺满视口的 DOM 背景都会把它挡死。
  if (process.argv.includes('--diagmica')) {
    const scan = `(() => {
      const vw = innerWidth, vh = innerHeight;
      const out = [];
      const parse = (c) => {
        const m = /rgba?\\(([^)]+)\\)/.exec(c || '');
        if (!m) return null;
        const p = m[1].split(',').map((x) => parseFloat(x));
        return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
      };
      for (const el of document.querySelectorAll('*')) {
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') continue;
        const r = el.getBoundingClientRect();
        if (r.width < vw * 0.9 || r.height < vh * 0.9) continue; // 只看铺满视口的
        const bg = parse(cs.backgroundColor);
        const img = cs.backgroundImage;
        const opaque = bg && bg.a >= 0.99;
        if (!opaque && img === 'none') continue;
        out.push({
          sel: el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.className ? '.' + String(el.className).trim().split(/\\s+/).join('.') : ''),
          bg: cs.backgroundColor, alpha: bg ? bg.a : null,
          img: img === 'none' ? '' : img.slice(0, 40),
          filter: cs.filter === 'none' ? '' : cs.filter.slice(0, 40),
          z: cs.zIndex, pos: cs.position,
          rect: [Math.round(r.width), Math.round(r.height)],
        });
      }
      return {
        bodyMica: document.body.classList.contains('mica'),
        playerCls: document.querySelector('#player').className,
        layout: document.querySelector('#player').dataset.layout,
        fullscreen: document.querySelector('#player').classList.contains('immersive'),
        htmlBg: getComputedStyle(document.documentElement).backgroundColor,
        bodyBg: getComputedStyle(document.body).backgroundColor,
        blockers: out,
      };
    })()`;
    console.log('[diagmica] windowed', JSON.stringify(await win.webContents.executeJavaScript(scan), null, 1));
    // 等首帧真的出来再进全屏，否则 videoIntrinsic 是 0、opacity 还没到 1，
    // 会把「视频没加载完」误判成背景改动导致画面不可见。
    await win.webContents.executeJavaScript(`(async () => {
      for (let i = 0; i < 40; i++) {
        const v = document.querySelector('.vp-stage video');
        if (v && v.videoWidth && v.readyState >= 2) return 'ready@' + i;
        await new Promise((r) => setTimeout(r, 500));
      }
      return 'timeout';
    })()`).then((r) => console.log('[diagmica] firstframe', r));
    await win.webContents.executeJavaScript(`window.__debug.toggleFullscreen()`);
    await new Promise((r) => setTimeout(r, 1600));
    console.log('[diagmica] fullscreen', JSON.stringify(await win.webContents.executeJavaScript(scan), null, 1));
    console.log('[diagmica] winState', JSON.stringify({
      isFullScreen: win.isFullScreen(), isMaximized: win.isMaximized(),
      material: win.getBackgroundMaterial ? win.getBackgroundMaterial() : 'n/a',
    }));
    // 画面质量与底层干扰：video 实际占多大、letterbox 有多宽、首页是否还在底下渲染
    console.log('[diagmica] quality', JSON.stringify(await win.webContents.executeJavaScript(`(() => {
      const st = document.querySelector('.vp-stage video');
      const r = st.getBoundingClientRect();
      const vw = innerWidth, vh = innerHeight;
      // object-fit:contain 下视频内容的真实绘制区域
      const vr = st.videoWidth / st.videoHeight;
      const boxR = r.width / r.height;
      let cw = r.width, ch = r.height;
      if (vr > boxR) ch = r.width / vr; else cw = r.height * vr;
      const shell = document.querySelector('.shell');
      return {
        viewport: [vw, vh],
        videoBox: [Math.round(r.width), Math.round(r.height)],
        videoIntrinsic: [st.videoWidth, st.videoHeight],
        drawnContent: [Math.round(cw), Math.round(ch)],
        letterboxPx: [Math.round((r.width - cw) / 2), Math.round((r.height - ch) / 2)],
        videoOpacity: getComputedStyle(st).opacity,
        videoFilter: getComputedStyle(st).filter,
        shellHidden: shell.hidden,
        shellDisplay: getComputedStyle(shell).display,
        shellVisible: shell.getBoundingClientRect().height > 0 && getComputedStyle(shell).visibility !== 'hidden',
        cardsUnder: document.querySelectorAll('#grid .card').length,
        immersiveBg: getComputedStyle(document.querySelector('#player')).backgroundColor,
      };
    })()`), null, 1));
    // 退出全屏：首页必须恢复可见、滚动位置不丢，播放器回到模糊封面模式
    await win.webContents.executeJavaScript(`(() => { document.querySelector('#content').scrollTop = 400; })()`).catch(() => {});
    await win.webContents.executeJavaScript(`window.__debug.toggleFullscreen()`);
    await new Promise((r) => setTimeout(r, 1600));
    console.log('[diagmica] exited', JSON.stringify(await win.webContents.executeJavaScript(`(() => {
      const shell = document.querySelector('.shell');
      const p = document.querySelector('#player');
      return {
        shellVisible: getComputedStyle(shell).visibility !== 'hidden',
        contentScroll: document.querySelector('#content').scrollTop,
        immersive: p.classList.contains('immersive'),
        playerBg: getComputedStyle(p).backgroundColor,
        bgLayerShown: getComputedStyle(document.querySelector('#playerBg')).display !== 'none',
        isFullScreen: false,
      };
    })()`)));
    // 分支回归：竖屏布局全屏 + 用户选「纯黑背景」时必须仍然纯黑（尊重设置）
    for (const [label, setup] of [
      ['vertical', `window.__debug.state.settings.layout='vertical'; window.__debug.applyLayout();`],
      ['bg-black', `window.__debug.state.settings.layout='theater'; window.__debug.state.settings.bg='black'; window.__debug.applyLayout();`],
    ]) {
      await win.webContents.executeJavaScript(`(() => { ${setup} })()`);
      await new Promise((r) => setTimeout(r, 700));
      await win.webContents.executeJavaScript(`window.__debug.toggleFullscreen()`);
      await new Promise((r) => setTimeout(r, 1400));
      console.log('[diagmica] ' + label, JSON.stringify(await win.webContents.executeJavaScript(`(() => {
        const p = document.querySelector('#player');
        const st = document.querySelector('.vp-stage');
        const v = st.querySelector('video');
        const cs = (e) => getComputedStyle(e).backgroundColor;
        return { layout: p.dataset.layout, cls: p.className, player: cs(p), main: cs(document.querySelector('.vp-main')), stage: cs(st), video: cs(v) };
      })()`)));
      await win.webContents.executeJavaScript(`window.__debug.toggleFullscreen()`);
      await new Promise((r) => setTimeout(r, 900));
    }
    await win.webContents.executeJavaScript(`(() => { window.__debug.state.settings.bg='blur'; window.__debug.applyLayout(); })()`);
  }
  if (process.argv.includes('--diagpost')) {
    await win.webContents.executeJavaScript(`window.__debug.showPanel('comment')`);
    await new Promise((r) => setTimeout(r, 1500));
    const post = await win.webContents.executeJavaScript(`(async () => {
      const out = {};
      const di = document.querySelector('#dmInput');
      di.value = '小绿猫冒烟弹幕';
      document.querySelector('#dmForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      await new Promise((r) => setTimeout(r, 2000));
      out.dmToast = document.querySelector('#toast').textContent;
      out.dmSelf = document.querySelectorAll('.dm-self').length;
      out.dmCleared = di.value === '';
      const ci = document.querySelector('#cmtInput');
      ci.value = '小绿猫冒烟评论';
      document.querySelector('#cmtForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      await new Promise((r) => setTimeout(r, 2000));
      out.cmtToast = document.querySelector('#toast').textContent;
      out.cmtFirst = (document.querySelector('.cmt-item .cmt-text') || {}).textContent;
      const rb = document.querySelector('.cmt-item .cmt-reply');
      if (rb) rb.click();
      out.replyHint = !document.querySelector('#cmtReplyHint').hidden;
      out.replyName = document.querySelector('#cmtReplyName').textContent;
      document.querySelector('#cmtReplyCancel').click();
      out.replyCleared = document.querySelector('#cmtReplyHint').hidden;
      return out;
    })()`);
    console.log('[diagpost]', JSON.stringify(post));
    await win.webContents.executeJavaScript(`(() => { const m = document.querySelector('#loginModal'); if (m) m.hidden = true; })()`);
  }
  // 不依赖登录态：把写接口打桩成成功，验证「发送后本地乐观上屏」这条链路
  // （时间轴插入位置 / 游标补偿 / 评论置顶 / 回复挂楼 / 输入清空 / 计数 +1）
  if (process.argv.includes('--diagmock')) {
    // contextBridge 传给主世界的是函数副本，改 window.bili 没用；
    // 直接换掉主进程这两个 IPC handler，覆盖 preload→IPC→渲染层整条链路。
    ipcMain.removeHandler('dmSend');
    ipcMain.handle('dmSend', () => ({ ok: true, data: true }));
    ipcMain.removeHandler('commentSend');
    ipcMain.handle('commentSend', (e, aid, msg) => ({
      ok: true,
      data: { rpid: '900' + Math.floor(Math.random() * 1000), message: msg, ctime: Math.floor(Date.now() / 1000) },
    }));
    await win.webContents.executeJavaScript(`(() => {
      window.__debug.state.profile = { mid: 1, uname: '小绿猫', face: '', level: 6, vip: true };
      window.__debug.showPanel('comment');
    })()`);
    await new Promise((r) => setTimeout(r, 1800));
    const mock = await win.webContents.executeJavaScript(`(async () => {
      const out = {};
      const D = window.__debug;
      const st = D.stages.find((x) => x.item) || D.stages[0];
      out.aid = st.item && st.item.aid;
      // 把播放头挪到时间轴中段，验证插入点与游标补偿
      if (st.dm && st.dm.list && st.dm.list.length) {
        const mid = st.dm.list[Math.floor(st.dm.list.length / 2)].t;
        st.video.currentTime = mid;
        st.dm.idx = st.dm.list.findIndex((x) => x.t >= mid);
        out.dmBefore = st.dm.list.length;
        out.idxBefore = st.dm.idx;
        out.midT = mid;
      }
      const di = document.querySelector('#dmInput');
      di.value = 'MOCK弹幕上屏';
      document.querySelector('#dmForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      await new Promise((r) => setTimeout(r, 900));
      out.dmToast = document.querySelector('#toast').textContent;
      out.dmCleared = di.value === '';
      out.dmSelf = document.querySelectorAll('.dm-self').length;
      if (st.dm && st.dm.list) {
        out.dmAfter = st.dm.list.length;
        out.idxAfter = st.dm.idx;
        const at = st.dm.list.findIndex((x) => x.self);
        out.selfAt = at;
        out.sorted = st.dm.list.every((x, i) => i === 0 || st.dm.list[i - 1].t <= x.t);
      }
      // 竖屏那个输入框走同一条函数
      const vi = document.querySelector('#danmakuInput');
      vi.value = 'MOCK竖屏弹幕';
      vi.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 700));
      out.vCleared = vi.value === '';
      out.vSelfTotal = st.dm ? st.dm.list.filter((x) => x.self).length : 0;

      const before = document.querySelectorAll('#cmtList .cmt-item').length;
      const ci = document.querySelector('#cmtInput');
      ci.value = 'MOCK顶层评论';
      document.querySelector('#cmtForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      await new Promise((r) => setTimeout(r, 900));
      out.cmtToast = document.querySelector('#toast').textContent;
      out.cmtCleared = ci.value === '';
      out.cmtCount = document.querySelectorAll('#cmtList .cmt-item').length;
      out.cmtAdded = out.cmtCount - before;
      const first = document.querySelector('#cmtList .cmt-item');
      out.cmtFirstText = (first.querySelector('.cmt-text') || {}).textContent;
      out.cmtFirstName = (first.querySelector('.cmt-user b') || {}).textContent;
      out.cmtTotalLabel = (document.querySelector('.js-comment-count') || {}).textContent;

      // 回复第二条（不是自己刚发那条），验证挂到正确的楼
      const items = [...document.querySelectorAll('#cmtList .cmt-item')];
      const target = items[1];
      out.replyRpid = target && target.dataset.rpid;
      target.querySelector('.cmt-reply').click();
      out.hintShown = !document.querySelector('#cmtReplyHint').hidden;
      out.hintName = document.querySelector('#cmtReplyName').textContent;
      out.placeholder = ci.placeholder;
      const more = target.querySelector('.cmt-body button');
      ci.value = 'MOCK楼中楼回复';
      document.querySelector('#cmtForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      await new Promise((r) => setTimeout(r, 900));
      out.replyToast = document.querySelector('#toast').textContent;
      out.hintCleared = document.querySelector('#cmtReplyHint').hidden;
      out.placeholderBack = ci.placeholder;
      out.topNotDuplicated = document.querySelectorAll('#cmtList .cmt-item').length === out.cmtCount;
      const subs = target.querySelector('.cmt-subs');
      out.subAppended = subs ? [...subs.querySelectorAll('.cmt-sub')].some((x) => x.textContent.includes('MOCK楼中楼回复')) : 'no-sub-box';
      return out;
    })()`);
    console.log('[diagmock]', JSON.stringify(mock, null, 1));
  }
  if (process.argv.includes('--diaglogin')) {
    const r = await win.webContents.executeJavaScript(`window.bili.nav()`);
    const p = r && r.data;
    const ck = store.cookies || {};
    console.log('[diaglogin]', JSON.stringify({
      ok: r && r.ok, error: r && r.error,
      hasSess: Boolean(ck.SESSDATA), hasCsrf: Boolean(ck.bili_jct), uid: ck.DedeUserID || null,
      isLogin: p && p.isLogin, uname: p && p.uname, mid: p && p.mid, vip: p && p.vip, level: p && p.level,
    }));
    // 原始 nav 响应：区分「Cookie 过期」和「请求本身有问题」
    // 三组对照：全量 Cookie / 只留身份 Cookie / 完全不带 Cookie
    const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
    const all = store.cookies;
    const ID = ['SESSDATA', 'bili_jct', 'DedeUserID', 'DedeUserID__ckMd5'];
    const variants = {
      full: Object.entries(all).map(([k, v]) => `${k}=${v}`).join('; '),
      idOnly: ID.filter((k) => all[k]).map((k) => `${k}=${all[k]}`).join('; '),
      none: '',
    };
    for (const [name, ck] of Object.entries(variants)) {
      try {
        const h = { 'User-Agent': UA, Referer: 'https://www.bilibili.com/' };
        if (ck) h.Cookie = ck;
        const res = await fetch('https://api.bilibili.com/x/web-interface/nav', { headers: h });
        const j = await res.json();
        console.log('[diagnav]', name, JSON.stringify({
          http: res.status, code: j.code, message: j.message,
          isLogin: j.data && j.data.isLogin, uname: j.data && j.data.uname,
        }));
      } catch (e) { console.log('[diagnav]', name, 'failed', e.message); }
    }
    console.log('[diagcookie]', JSON.stringify({
      names: Object.keys(all), sessLen: (all.SESSDATA || '').length,
      sessHead: String(all.SESSDATA || '').slice(0, 6), csrfLen: (all.bili_jct || '').length,
    }));
  }
  if (process.argv.includes('--diagsearch')) {
    const info = await win.webContents.executeJavaScript(`(() => {
      const cards = [...document.querySelectorAll('#grid .card')].slice(0, 6);
      return cards.map((c) => {
        const t = c.querySelector('.thumb');
        const im = c.querySelector('.thumb img');
        const cs = getComputedStyle(t);
        const entry = im ? performance.getEntriesByType('resource').find((x) => x.name === im.src) : null;
        return {
          cover: im ? im.src.slice(0, 90) : null,
          complete: im && im.complete, nw: im && im.naturalWidth,
          size: [im && im.offsetWidth, im && im.offsetHeight],
          thumb: [t.offsetWidth, t.offsetHeight, cs.backgroundImage.slice(0, 60)],
          net: entry ? [entry.transferSize, entry.encodedBodySize, Math.round(entry.duration)] : null,
        };
      });
    })()`);
    console.log('[diagsearch]', JSON.stringify(info, null, 1));
  }
  // README 截图走查：真实屏幕截图（带 Mica），要和 --shot 一起用
  if (process.argv.includes('--walkshots')) {
    try {
      await require('../scripts/walk-shots')({ win, app, electron: require('electron') });
    } catch (e) {
      console.log('[walkshots] FAILED', e.message);
    }
  }
  try {
    // 截图前把控件唤出来（新加了鼠标静止自动隐藏）
    await win.webContents.executeJavaScript(`(() => {
      const p = document.querySelector('#player');
      if (p && !p.hidden) {
        p.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
        p.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
      }
    })()`).catch(() => {});
    await new Promise((r) => setTimeout(r, 350));
    const img = await win.webContents.capturePage();
    const out = app.isPackaged
      ? path.join(app.getPath('temp'), 'bili-vertical-shot.png')
      : path.join(__dirname, '..', 'shot.png');
    require('fs').writeFileSync(out, img.toPNG());
    console.log('[shot] saved', out);
  } catch (e) {
    console.error('[shot] failed', e.message);
  }
  app.quit();
}

const ok = (fn) => async (...args) => {
  try {
    return { ok: true, data: await fn(...args) };
  } catch (e) {
    return { ok: false, error: { code: e.code ?? -1, message: e.message || String(e) } };
  }
};

function registerIpc() {
  const wrap = (channel, fn) => ipcMain.handle(channel, (e, ...args) => ok(fn)(...args));

  wrap('feed', (idx) => bili.getFeed(idx));
  wrap('popular', (pn) => bili.getPopular(pn));
  wrap('related', (bvid) => bili.getRelated(bvid));
  wrap('search', (kw, page) => bili.search(kw, page));
  wrap('searchSuggest', (term) => bili.searchSuggest(term));
  wrap('searchUpCard', (kw) => bili.searchUpCard(kw));
  wrap('playurl', (opts) => bili.getPlayUrl(opts));
  wrap('view', (aid) => bili.getView(aid));
  wrap('upInfo', (mid) => bili.getUpInfo(mid));
  wrap('online', (aid, cid) => bili.getOnline(aid, cid));
  wrap('hotword', () => bili.getHotword());
  wrap('clipboardText', () => clipboard.readText());
  wrap('resolveLink', (text) => bili.resolveBiliLink(text));
  let linkNotification = null;
  wrap('notifyLink', (text) => {
    try {
      if (!Notification.isSupported()) return false;
      const raw = String(text || '').trim();
      if (!raw) return false;
      const display = raw.length > 96 ? raw.slice(0, 96) + '…' : raw;
      const n = new Notification({
        title: '识别到 B 站视频链接',
        body: `${display}\n点击直接播放`,
        icon: path.join(__dirname, '..', 'assets', 'icon.png'),
        silent: true,
        timeoutType: 'default',
      });
      n.on('click', () => {
        if (win && !win.isDestroyed()) win.webContents.send('clip-link-click', raw);
      });
      n.on('close', () => { if (linkNotification === n) linkNotification = null; });
      linkNotification = n; // 保持引用，避免被 GC 后通知点击失效
      n.show();
      console.log('[notify] shown:', display.slice(0, 60));
      return true;
    } catch (e) {
      console.error('[notify] failed', e.message);
      return false;
    }
  });
  wrap('danmaku', (cid, aid, duration) => bili.getDanmaku(cid, aid, duration));
  wrap('emotePanel', () => bili.getEmotePanel());
  wrap('comments', (aid, pn, sort, upMid, type) => bili.getComments(aid, pn, sort, upMid, type));
  wrap('dynComments', (oid, pn) => bili.getDynComments(oid, pn));
  wrap('replies', (aid, root, pn) => bili.getReplies(aid, root, pn));
  wrap('commentLike', (aid, rpid, on, type) => bili.commentLike(aid, rpid, on, type));
  wrap('dmThumbup', (cid, dmid, like) => bili.dmThumbup(cid, dmid, like));
  wrap('dmSend', (opts) => bili.sendDanmaku(opts));
  wrap('commentSend', (aid, msg, root, parent, type) => bili.sendComment(aid, msg, root, parent, type));
  wrap('dynLike', (id, like) => bili.dynLike(id, like));
  wrap('spaceInfo', (mid) => bili.getSpaceInfo(mid));
  wrap('relation', (mid) => bili.getRelation(mid));
  wrap('modifyFollow', (mid, on) => bili.modifyFollow(mid, on));
  wrap('spaceStat', (mid) => bili.getSpaceStat(mid));
  wrap('spaceVideos', (mid, pn, opts) => bili.getSpaceVideos(mid, pn, opts || {}));
  wrap('spaceSeasons', (mid, pn) => bili.getSpaceSeasons(mid, pn || 1));
  wrap('seasonArchives', (mid, seasonId, pn) => bili.getSeasonArchives(mid, seasonId, pn || 1));
  wrap('favFolders', () => bili.getFavFolders());
  wrap('favoriteTo', (aid, fid) => bili.favoriteTo(aid, fid));
  wrap('ranking', (rid) => bili.getRanking(rid));
  wrap('dynamics', (page) => bili.getDynamics(page));
  wrap('live', (page) => bili.getLive(page));
  wrap('userCard', (mid) => bili.getUserCard(mid));
  wrap('myStat', (mid) => bili.getMyStat(mid));
  wrap('pgcRank', (st) => bili.getPgcRank(st));
  wrap('followings', () => bili.getFollowings());
  wrap('dynFeed', (type, page) => bili.getDynamicFeed(type, page));
  wrap('msgReply', () => bili.getMsgReply());
  wrap('msgAt', () => bili.getMsgAt());
  wrap('msgLike', () => bili.getMsgLike());
  wrap('msgSessions', () => bili.getMsgSessions());
  wrap('spaceDyn', (mid, offset) => bili.getSpaceDynamic(mid, offset));
  wrap('follow', (mid, on) => bili.follow(mid, on));
  wrap('like', (aid, on) => bili.like(aid, on));
  wrap('unlike', (aid) => bili.like(aid, false));
  wrap('coin', (aid, num, alsoLike) => bili.coin(aid, num, alsoLike));
  wrap('hasLiked', (aid) => bili.hasLiked(aid));
  wrap('favorite', (aid) => bili.favorite(aid));
  wrap('unfavorite', (aid) => bili.unfavorite(aid));
  wrap('isFaved', (aid) => bili.isFaved(aid));
  wrap('addToView', (aid) => bili.addToView(aid));
  wrap('toview', () => bili.getToView());
  wrap('history', () => bili.getHistory());
  wrap('favorites', (pn, mediaId) => bili.getFavorites(pn, mediaId));
  wrap('reportProgress', (p) => bili.reportProgress(p));
  wrap('watchProgressGet', () => progress.getAll());
  wrap('watchProgressSet', (key, t, d) => { progress.set(key, t, d); return true; });
  wrap('watchProgressRemove', (key) => { progress.remove(key); return true; });
  ipcMain.on('watch-progress-sync', (e, p) => {
    if (!p || !p.key) return;
    try { progress.set(p.key, p.t, p.d); } catch { /* ignore */ }
  });
  ipcMain.on('watch-progress-sync-remove', (e, key) => {
    try { progress.remove(key); } catch { /* ignore */ }
  });
  wrap('nav', () => bili.nav());
  wrap('loginQr', () => bili.qrGenerate());
  wrap('loginPoll', (key) => bili.qrPoll(key));
  wrap('logout', () => bili.logout());

  ipcMain.handle('env:info', () => ({ mica: supportsMica(), version: app.getVersion() }));

  // on 既兼容旧的布尔开关，也接受 { on, mode } 以便切材质档位
  ipcMain.handle('window:material', (e, on) => {
    const arg = (on && typeof on === 'object') ? on : { on };
    const ok = supportsMica();
    const use = Boolean(arg.on) && ok;
    if (arg.mode) store.patchSettings({ micaMode: arg.mode });
    // Electron 33 没有 getBackgroundMaterial()，只能自己记住真正 set 成功的值，
    // 否则诊断分不清「系统接受了 tabbed」还是「静默退回 mica」。
    let appliedKind = use ? materialKind() : 'none';
    if (win) {
      // tabbed(Mica Alt) 在 22000+ 可用，但个别 build 会拒绝；退回标准 mica 而不是整窗变白
      try {
        win.setBackgroundMaterial(appliedKind);
      } catch {
        appliedKind = use ? 'mica' : 'none';
        try { win.setBackgroundMaterial(appliedKind); } catch { /* 旧系统忽略 */ }
      }
      win.setBackgroundColor(use ? '#00000000' : (isDarkUi() ? '#151619' : '#eef0f4'));
      try {
        win.setTitleBarOverlay(titleBarColors());
      } catch { /* 旧系统忽略 */ }
    }
    if (win) win.__appliedMaterial = appliedKind;
    return { supported: ok, applied: use, kind: appliedKind };
  });

  const payloads = new Map();
  ipcMain.handle('player:open-window', (e, payload) => {
    const key = 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    payloads.set(key, payload);
    const chrome = windowChrome();
    const w = new BrowserWindow({
      width: 1280,
      height: 820,
      minWidth: 900,
      minHeight: 620,
      backgroundColor: chrome.backgroundColor,
      backgroundMaterial: chrome.backgroundMaterial,
      title: 'Bili Vertical',
      titleBarStyle: 'hidden',
      titleBarOverlay: chrome.titleBarOverlay,
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        backgroundThrottling: false,
      },
    });
    w.__forceDarkOverlay = true;
    try { w.setTitleBarOverlay(titleBarColors(true)); } catch { /* 旧系统忽略 */ }
    w.loadFile(path.join(__dirname, '..', 'src', 'index.html'), { query: { player: key } });
    w.webContents.on('console-message', (e2, level, message) => {
      const obj = e2 && typeof e2 === 'object' && 'message' in e2 ? e2 : null;
      console.log('[player-win]', obj ? obj.message : message);
    });
    w.on('closed', () => payloads.delete(key));
    return key;
  });

  ipcMain.handle('player:payload', (e, key) => payloads.get(key) || null);

  ipcMain.handle('settings:get', () => ({ ...store.settings, profile: store.profile }));
  ipcMain.handle('settings:patch', (e, patch) => {
    store.patchSettings(patch || {});
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'theme')) applyThemeToNative();
    return { ...store.settings };
  });
  ipcMain.handle('openExternal', (e, url) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
  });
  ipcMain.handle('window:minimize', () => win && win.minimize());
  ipcMain.handle('window:maximize', () => {
    if (!win) return false;
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
    return win.isMaximized();
  });
  ipcMain.handle('window:fullscreen', (e, on) => {
    if (!win) return false;
    const next = Boolean(on);
    if (next) {
      if (!win.isFullScreen()) {
        try { fullscreenRestore = { bounds: win.getBounds(), maximized: win.isMaximized() }; } catch { fullscreenRestore = null; }
        win.setFullScreen(true);
      }
    } else if (win.isFullScreen()) {
      win.setFullScreen(false);
    }
    return win.isFullScreen();
  });
  // 播放器（暗色玻璃）打开/关闭时通知主进程切换右上角窗口按钮的明暗
  ipcMain.handle('window:player-visible', (e, on) => {
    playerVisible = Boolean(on);
    syncWindowTheme();
    return playerVisible;
  });
}

// 锁屏/强杀后可能残留损坏的锁文件与缓存，导致渲染进程起不来；
// 启动时清理 *.tmp 锁，缓存目录交给 Chromium 自行重建。
function sanitizeUserData() {
  try {
    const dir = app.getPath('userData');
    const fs = require('fs');
    for (const name of fs.readdirSync(dir)) {
      if (name.endsWith('.tmp')) {
        try { fs.unlinkSync(path.join(dir, name)); } catch { /* ignore */ }
      }
    }
  } catch { /* ignore */ }
}

app.whenReady().then(async () => {
  store.init();
  progress.init();
  sanitizeUserData();

  const themeArg = (process.argv.find((a) => a.startsWith('--theme=')) || '').slice('--theme='.length);
  if (THEMES.has(themeArg)) themeOverride = themeArg;
  // 必须在建窗之前设置：窗口材质、标题栏按钮、prefers-color-scheme 都读它
  nativeTheme.themeSource = effectiveTheme();
  nativeTheme.on('updated', () => syncWindowTheme());

  // B 站视频 CDN 会校验来源，媒体请求统一补上 Referer
  const mediaFilter = {
    urls: [
      '*://*.bilivideo.com/*',
      '*://*.bilivideo.cn/*',
      '*://*.hdslb.com/*',
      '*://*.solseed.cn/*',
      '*://*.bilivideo.net/*',
    ],
  };
  session.defaultSession.webRequest.onBeforeSendHeaders(mediaFilter, (details, cb) => {
    const headers = details.requestHeaders;
    headers.Referer = 'https://www.bilibili.com/';
    headers.Origin = 'https://www.bilibili.com';
    delete headers['Sec-Fetch-Site'];
    delete headers['Sec-Fetch-Mode'];
    delete headers['Sec-Fetch-Dest'];
    cb({ requestHeaders: headers });
  });

  // 截图等下载直接落到图片文件夹，不弹保存框
  session.defaultSession.on('will-download', (event, item) => {
    try {
      item.setSavePath(path.join(app.getPath('pictures'), item.getFilename()));
    } catch { /* ignore */ }
  });

  registerIpc();
  // init 不阻塞窗口创建（锁屏/断网时 buvid 请求可能很慢）
  bili.init().catch(() => {});
  createWindow();
  updater.init(win);
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  store.flush();
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => store.flush());

process.on('uncaughtException', (e) => {
  console.error('[main] uncaught', e);
  try { dialog.showErrorBox('程序异常', e.stack || String(e)); } catch { /* ignore */ }
});
