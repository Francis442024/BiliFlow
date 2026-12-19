'use strict';
// Mica 实验台：同一个 Electron，按变体名创建不同配置的窗口，等 3.5s 后截整屏并裁出窗口周边区域。
// 用法：electron.exe <本目录> <variant>
const { app, BrowserWindow, screen, desktopCapturer } = require('electron');
const fs = require('fs');
const path = require('path');
const os = require('os');

const variant = process.argv[2] || 'A';
const OUT = __dirname;
const OVERLAY = { color: '#00000000', symbolColor: '#c9cdd3', height: 38 };

const VARIANTS = {
  // 现状：hidden 标题栏 + 全透明背板 + tabbed
  A_cur: { titleBarStyle: 'hidden', thickFrame: true, backgroundColor: '#00000000', backgroundMaterial: 'tabbed', titleBarOverlay: OVERLAY },
  // hidden 标题栏 + 不透明背板 + tabbed（对照：圆角/阴影在不在）
  B_hidden_opaque: { titleBarStyle: 'hidden', thickFrame: true, backgroundColor: '#151619', backgroundMaterial: 'tabbed', titleBarOverlay: OVERLAY },
  // 系统标题栏 + 全透明背板 + tabbed
  C_frame: { backgroundColor: '#00000000', backgroundMaterial: 'tabbed' },
  // frame:false + transparent + tabbed
  D_frameless: { frame: false, transparent: true, backgroundColor: '#00000000', backgroundMaterial: 'tabbed' },
  // 现状但材质用标准 mica
  E_hidden_mica: { titleBarStyle: 'hidden', thickFrame: true, backgroundColor: '#00000000', backgroundMaterial: 'mica', titleBarOverlay: OVERLAY },
  // hidden 标题栏 + 全透明背板，不挂材质（对照）
  F_hidden_none: { titleBarStyle: 'hidden', thickFrame: true, backgroundColor: '#00000000', titleBarOverlay: OVERLAY },
  // 现状 + transparent:true
  G_cur_transparent: { titleBarStyle: 'hidden', thickFrame: true, transparent: true, backgroundColor: '#00000000', backgroundMaterial: 'tabbed', titleBarOverlay: OVERLAY },
  // 系统标题栏 + 不挂材质（纯对照：原生窗口该有的圆角/阴影）
  H_frame_plain: {},
  // 现状配置 + 最大化（对照 Word 最大化）
  I_tabbed_max: { titleBarStyle: 'hidden', thickFrame: true, backgroundColor: '#00000000', backgroundMaterial: 'tabbed', titleBarOverlay: OVERLAY },
  // 现状配置 + 真实 index.html（看主界面盖在材质上到底什么样）
  J_real: { titleBarStyle: 'hidden', thickFrame: true, backgroundColor: '#00000000', backgroundMaterial: 'tabbed', titleBarOverlay: OVERLAY },
  // 同 J，但把 body.mica 下所有半透明底色全部强制透明（只剩文字/图片）
  K_real_noveil: { titleBarStyle: 'hidden', thickFrame: true, backgroundColor: '#00000000', backgroundMaterial: 'tabbed', titleBarOverlay: OVERLAY },
  // 同 J，但最大化
  L_real_max: { titleBarStyle: 'hidden', thickFrame: true, backgroundColor: '#00000000', backgroundMaterial: 'tabbed', titleBarOverlay: OVERLAY },
};

const LITE = 'D:/FrancisQiao/项目/手机算法B站/Lite';
const REAL = /^J_|K_|L_/.test(variant);

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;height:100%;background:transparent;color:#fff;font:16px/1.5 "Segoe UI",sans-serif}
.box{position:absolute;left:24px;top:56px;padding:12px 16px;background:rgba(255,0,0,.35);border-radius:6px}
</style></head><body><div class="box">MICALAB-${variant}<br>electron ${process.versions.electron} / win ${os.release()}</div></body></html>`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  const opts = VARIANTS[variant];
  if (!opts) { console.error('unknown variant ' + variant); app.quit(); return; }
  const bounds = REAL ? { x: 100, y: 50, width: 1240, height: 860 } : { x: 120, y: 120, width: 900, height: 560 };
  const win = new BrowserWindow({
    ...bounds,
    minWidth: 400, minHeight: 300,
    title: 'MICALAB-' + variant,
    ...opts,
    webPreferences: REAL
      ? { preload: path.join(LITE, 'electron', 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false }
      : { contextIsolation: true, nodeIntegration: false, offscreen: false },
  });
  if (REAL) {
    await win.loadFile(path.join(LITE, 'src', 'index.html'));
    await sleep(2500);
    await win.webContents.executeJavaScript(`(() => {
      document.body.classList.add('mica');
      document.documentElement.style.setProperty('--mica-veil', '0.192');
      ${variant.startsWith('K_') ? `const s = document.createElement('style');
        s.textContent = 'html,body,body.mica,body.mica *,body.mica *::before,body.mica *::after{background-color:transparent !important;background-image:none !important;box-shadow:none !important;text-shadow:none !important}';
        document.head.appendChild(s);` : ''}
      return true;
    })()`);
    await sleep(1500);
  } else {
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  }
  if (/_max$/.test(variant)) win.maximize();
  win.setAlwaysOnTop(true, 'screen-saver');
  win.show();
  win.moveTop();
  win.focus();
  await sleep(3500);
  win.setAlwaysOnTop(false);

  const info = {
    variant,
    electron: process.versions.electron,
    chromium: process.versions.chrome,
    release: os.release(),
    bounds: win.getBounds(),
    bgColor: win.getBackgroundColor(),
    isTransparent: win.isTransparent ? undefined : 'n/a',
    gpu: app.getGPUFeatureStatus(),
    display: screen.getPrimaryDisplay().size,
    scaleFactor: screen.getPrimaryDisplay().scaleFactor,
  };
  console.log('[lab] ' + JSON.stringify(info));

  const size = screen.getPrimaryDisplay().size;
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: size.width * 2, height: size.height * 2 } });
  const img = sources[0].thumbnail;
  const scale = img.getSize().width / size.width;
  // 裁出窗口四周各留 90 逻辑像素的区域，方便看圆角和阴影
  const pad = 90;
  const b = win.getBounds();
  const crop = { x: Math.max(0, (b.x - pad) * scale), y: Math.max(0, (b.y - pad) * scale), width: Math.min(img.getSize().width, (b.width + pad * 2) * scale), height: Math.min(img.getSize().height, (b.height + pad * 2) * scale) };
  const out = path.join(OUT, `shot-${variant}.png`);
  fs.writeFileSync(out, img.crop(crop).toPNG());
  if (REAL) fs.writeFileSync(path.join(OUT, `full-${variant}.png`), img.resize({ width: 1440 }).toPNG());
  console.log('[lab] saved ' + out + ' scale=' + scale);
  await sleep(300);
  app.quit();
});
