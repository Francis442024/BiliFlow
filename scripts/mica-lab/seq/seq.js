'use strict';
// 一次性连续实验：窗口化 → 最大化 → 还原 → 逐个恢复手段（每个手段前都重新走一遍最大化往返）
// → 伪最大化 → 伪全屏。每一步都校验测试窗口确实在最前面，否则重试，仍不行就标记 NOT VISIBLE。
const { app, BrowserWindow, nativeTheme, screen, desktopCapturer } = require('electron');
const fs = require('fs');
const path = require('path');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TAG = 'SEQ-' + process.versions.electron;
const html = `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;height:100%;background:transparent;color:#fff;font:14px "Segoe UI",sans-serif}
.box{position:absolute;left:24px;top:12px;width:260px;height:30px;background:rgb(255,0,0);border-radius:6px}
</style></head><body><div class="box"></div></body></html>`;
const RESTORED = { x: 120, y: 120, width: 900, height: 560 };

let win;
let invisible = 0;

async function capture() {
  const size = screen.getPrimaryDisplay().size;
  const src = (await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: size.width * 2, height: size.height * 2 } }))[0].thumbnail;
  const scale = src.getSize().width / size.width;
  const b = win.getBounds();
  // 标签块是纯红，在它的位置上找不到红色像素就说明窗口被别的窗口盖住了
  const lx = Math.round((b.x + 30) * scale), ly = Math.round((b.y + 16) * scale);
  const patch = src.crop({ x: lx, y: ly, width: Math.round(200 * scale), height: Math.round(20 * scale) });
  const bm = patch.toBitmap();
  let red = 0;
  for (let i = 0; i + 3 < bm.length; i += 4 * 37) { if (bm[i] > 190 && bm[i + 1] < 60 && bm[i + 2] < 60) red++; }
  return { src, scale, visible: red > 20 };
}

async function shot(name) {
  let ok = false, c;
  for (let i = 0; i < 3 && !ok; i++) {
    win.setAlwaysOnTop(true, 'screen-saver');
    win.moveTop();
    win.focus();
    await sleep(600);
    c = await capture();
    ok = c.visible;
  }
  if (!ok) invisible++;
  const b = win.getBounds();
  const pad = 60;
  const crop = {
    x: Math.max(0, (b.x - pad) * c.scale), y: Math.max(0, (b.y - pad) * c.scale),
    width: Math.min(c.src.getSize().width - Math.max(0, (b.x - pad) * c.scale), (b.width + pad * 2) * c.scale),
    height: Math.min(c.src.getSize().height - Math.max(0, (b.y - pad) * c.scale), (b.height + pad * 2) * c.scale),
  };
  fs.writeFileSync(path.join(__dirname, `seq-${process.versions.electron}-${name}.png`), c.src.crop(crop).resize({ width: 1000 }).toPNG());
  console.log(`[seq] ${process.versions.electron} ${name} visible=${ok} maximized=${win.isMaximized()} fs=${win.isFullScreen()}`);
}

async function cycle(name, recover) {
  win.maximize();
  await sleep(1300);
  win.unmaximize();
  await sleep(1300);
  if (recover) await recover();
  await sleep(1500);
  await shot(name);
}

app.whenReady().then(async () => {
  win = new BrowserWindow({
    ...RESTORED,
    title: TAG,
    backgroundColor: '#00000000',
    backgroundMaterial: 'tabbed',
    titleBarStyle: 'hidden',
    thickFrame: true,
    titleBarOverlay: { color: '#00000000', symbolColor: '#c9cdd3', height: 38 },
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  win.setAlwaysOnTop(true, 'screen-saver');
  win.show();
  await sleep(2500);
  await shot('0-windowed');
  win.maximize();
  await sleep(1500);
  await shot('1-maximized');
  win.unmaximize();
  await sleep(1500);
  await shot('2-restored');

  await cycle('3-rec-overlay', async () => {
    win.setTitleBarOverlay({ color: '#00000000', symbolColor: '#c9cdd3', height: 37 });
    await sleep(500);
    win.setTitleBarOverlay({ color: '#00000000', symbolColor: '#c9cdd3', height: 38 });
  });
  await cycle('4-rec-style', async () => {
    win.setMaximizable(false); await sleep(300); win.setMaximizable(true);
    win.setMinimizable(false); await sleep(300); win.setMinimizable(true);
  });
  await cycle('5-rec-acrylic', async () => {
    win.setBackgroundMaterial('acrylic');
    await sleep(900);
    win.setBackgroundMaterial('tabbed');
  });
  await cycle('6-rec-theme', async () => {
    nativeTheme.themeSource = 'dark';
    await sleep(500);
    nativeTheme.themeSource = 'system';
  });
  await cycle('7-rec-none-set', async () => {
    win.setBackgroundColor('#151619');
    await sleep(500);
    win.setBackgroundColor('#00000000');
    win.setBackgroundMaterial('none');
    await sleep(500);
    win.setBackgroundMaterial('tabbed');
  });

  // 伪最大化 / 伪全屏：不触发真实的 maximize / fullscreen 状态
  win.setBounds(RESTORED);
  await sleep(800);
  win.setBounds(screen.getPrimaryDisplay().workArea);
  await sleep(1500);
  await shot('8-pseudo-max');
  win.setBounds(RESTORED);
  await sleep(1500);
  await shot('9-pseudo-max-restored');
  win.setBounds(screen.getPrimaryDisplay().bounds);
  await sleep(1500);
  await shot('10-pseudo-fs');
  win.setBounds(RESTORED);
  await sleep(1500);
  await shot('11-pseudo-fs-restored');

  // 真全屏往返（文档里的现象 4）
  win.setFullScreen(true);
  await sleep(1800);
  await shot('12-fullscreen');
  win.setFullScreen(false);
  await sleep(1800);
  await shot('13-after-fullscreen');

  console.log(`[seq] done invisible=${invisible}`);
  win.setAlwaysOnTop(false);
  app.quit();
});
