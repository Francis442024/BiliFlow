'use strict';
// 用当前 Electron 加载真实的 Lite 应用入口（不改项目文件），从系统视角截主窗口。
const { app, BrowserWindow, screen, desktopCapturer } = require('electron');
const path = require('path');
const fs = require('fs');
const LITE = 'D:/FrancisQiao/项目/手机算法B站/Lite';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const V = 'v' + process.versions.electron;
const errors = [];
process.on('uncaughtException', (e) => errors.push('uncaught: ' + e.message));
app.on('child-process-gone', (e, d) => errors.push('child gone: ' + d.type + ' ' + d.reason));

require(path.join(LITE, 'electron', 'main.js'));

async function shot(name) {
  const win = BrowserWindow.getAllWindows()[0];
  win.setAlwaysOnTop(true, 'screen-saver');
  win.moveTop();
  await sleep(900);
  const size = screen.getPrimaryDisplay().size;
  const src = (await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: size.width * 2, height: size.height * 2 } }))[0].thumbnail;
  const scale = src.getSize().width / size.width;
  const b = win.getBounds();
  const pad = 50;
  const crop = {
    x: Math.max(0, (b.x - pad) * scale), y: Math.max(0, (b.y - pad) * scale),
    width: Math.min(src.getSize().width - Math.max(0, (b.x - pad) * scale), (b.width + pad * 2) * scale),
    height: Math.min(src.getSize().height - Math.max(0, (b.y - pad) * scale), (b.height + pad * 2) * scale),
  };
  fs.writeFileSync(path.join(__dirname, `real-${V}-${name}.png`), src.crop(crop).resize({ width: 1300 }).toPNG());
  const st = await win.webContents.executeJavaScript('JSON.stringify({mica:document.body.classList.contains("mica"),html:getComputedStyle(document.documentElement).backgroundColor,body:getComputedStyle(document.body).backgroundColor,cards:document.querySelectorAll(".card").length})').catch((e) => 'err ' + e.message);
  console.log(`[real] ${V} ${name} bounds=${JSON.stringify(win.getBounds())} max=${win.isMaximized()} fs=${win.isFullScreen()} dom=${st}`);
}

app.whenReady().then(async () => {
  await sleep(9000);
  await shot('1-windowed');
  const win = BrowserWindow.getAllWindows()[0];
  win.maximize();
  await sleep(1800);
  await shot('2-maximized');
  win.unmaximize();
  await sleep(1800);
  await shot('3-restored');
  win.setFullScreen(true);
  await sleep(1800);
  await shot('4-fullscreen');
  win.setFullScreen(false);
  await sleep(2200);
  await shot('5-after-fullscreen');
  await shot('6-after-fullscreen-2s');
  console.log(`[real] ${V} errors=${JSON.stringify(errors.slice(0, 6))}`);
  win.setAlwaysOnTop(false);
  app.quit();
});
