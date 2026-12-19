#!/usr/bin/env node
/**
 * README 截图走查：真实屏幕截图（能拍到 DWM 的 Mica 材质，capturePage 拍不到）。
 *
 *   electron . --shot --slow --walkshots [--only=home,player]
 *
 * 截图前会往页面四角打两个洋红色小方块，用它们确认窗口确实露在屏幕最上层
 * （被别的窗口挡住时直接报错，不会把别人的窗口当成品）。确认后撤掉标记再截。
 * 产物：assets/shot-<name>.jpg（宽 1440）。窗口会短暂置顶，跑完自动退出。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const WIDTH = 1440;
const WIN_W = 1480;
const WIN_H = 930;

module.exports = async function run({ win, app, electron }) {
  const { desktopCapturer, nativeImage, screen } = electron;
  const outDir = path.join(__dirname, '..', 'assets');
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const js = (code) => win.webContents.executeJavaScript(code);
  const only = (process.argv.find((a) => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);

  // 截图用最大化窗口（用户要求）
  if (!win.isMaximized()) win.maximize();
  win.setPosition(win.getBounds().x, win.getBounds().y);
  win.setAlwaysOnTop(true, 'screen-saver');
  win.show();
  win.moveTop();
  win.focus();
  await wait(800);

  const mark = async (on) => js(`(() => {
    let m = document.getElementById('__shotMark');
    if (${on ? 'true' : 'false'}) {
      if (!m) {
        m = document.createElement('div');
        m.id = '__shotMark';
        m.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647';
        for (const pos of ['0 0 auto auto', 'auto auto 0 0']) {
          const d = document.createElement('div');
          d.style.cssText = 'position:absolute;width:14px;height:14px;background:#ff00ff;' + pos.split(' ').map((v, i) => ['top', 'right', 'bottom', 'left'][i] + ':' + v).join(';');
          m.appendChild(d);
        }
        document.documentElement.appendChild(m);
      }
      m.style.display = 'block';
    } else if (m) m.style.display = 'none';
    return true;
  })()`);

  const grabScreen = async () => {
    const disp = screen.getDisplayMatching(win.getBounds());
    const s = disp.scaleFactor;
    // 用内容区边界（页面实际所在的矩形）；最大化时会超出屏幕几个像素，所以取与屏幕的交集
    const b0 = win.getContentBounds();
    const x0 = Math.max(b0.x, disp.bounds.x);
    const y0 = Math.max(b0.y, disp.bounds.y);
    const b = {
      x: x0, y: y0,
      width: Math.min(b0.x + b0.width, disp.bounds.x + disp.bounds.width) - x0,
      height: Math.min(b0.y + b0.height, disp.bounds.y + disp.bounds.height) - y0,
    };
    if (process.env.WB_SHOT_DEBUG) console.log('[walkshots] disp', JSON.stringify(disp.bounds), disp.size, s, 'content', JSON.stringify(b0), 'crop', JSON.stringify(b));
    const want = { width: Math.round(disp.size.width * s), height: Math.round(disp.size.height * s) };
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: want });
    let src = sources.find((x) => String(x.display_id) === String(disp.id));
    if (!src) src = sources.sort((a, b2) => b2.thumbnail.getSize().width - a.thumbnail.getSize().width)[0];
    if (!src) throw new Error('没有拿到屏幕画面');
    const full = src.thumbnail;
    const k = full.getSize().width / (disp.size.width * s);
    const x = Math.round((b.x - disp.bounds.x) * s * k);
    const y = Math.round((b.y - disp.bounds.y) * s * k);
    const w = Math.round(b.width * s * k);
    const h = Math.round(b.height * s * k);
    return { img: full.crop({ x, y, width: w, height: h }), k };
  };

  const countMagenta = (img) => {
    const sz = img.getSize();
    const d = img.toBitmap();
    let n = 0;
    for (let y = 0; y < sz.height; y += 2) {
      for (let x = 0; x < sz.width; x += 2) {
        const i = (y * sz.width + x) * 4;
        if (d[i] > 220 && d[i + 1] < 60 && d[i + 2] > 220) n++;
      }
    }
    return n;
  };

  const shot = async (name) => {
    await mark(true);
    await wait(250);
    const probe = await grabScreen();
    const k = probe.k;
    if (process.env.WB_SHOT_DEBUG) fs.writeFileSync(path.join(app.getPath('temp'), 'walkshots-full.png'), (await grabScreen()).img.resize({ width: 1600 }).toPNG());
    const sz = probe.img.getSize();
    const marks = countMagenta(probe.img);
    if (marks < 4) throw new Error(`窗口没有露在最上层（标记未命中，只找到 ${marks} 个标记像素），已跳过 ${name}`);
    await mark(false);
    await wait(500);
    const { img } = await grabScreen();
    if (process.env.WB_SHOT_DEBUG) fs.writeFileSync(path.join(app.getPath('temp'), 'walkshots-full.png'), (await grabScreen()).img.resize({ width: 1600 }).toPNG());
    const file = path.join(outDir, `shot-${name}.jpg`);
    fs.writeFileSync(file, img.resize({ width: WIDTH }).toJPEG(88));
    console.log(`[walkshots] ${name} -> ${file} (${(fs.statSync(file).size / 1024).toFixed(0)} KB, 源 ${sz.width}x${sz.height}, k=${k})`);
  };

  console.log('[walkshots] settings', await js(`JSON.stringify((() => { const s = window.__debug.state.settings; return { mica: s.mica, mode: s.micaMode, strength: s.micaStrength, layout: s.layout, bg: s.bg }; })())`));
  await js(`(() => { const s = window.__debug.state.settings; s.micaStrength = 80; window.__debug.applyMicaStrength(); })()`);

  const waitImages = (sel, ms = 8000) => js(`(async () => {
    const end = Date.now() + ${ms};
    while (Date.now() < end) {
      const imgs = [...document.querySelectorAll(${JSON.stringify(sel + ' img')})].filter((i) => i.getBoundingClientRect().top < innerHeight + 200);
      if (imgs.length && imgs.every((i) => i.complete)) return imgs.length;
      await new Promise((r) => setTimeout(r, 200));
    }
    return -1;
  })()`).then((n) => console.log(`[walkshots] images ${sel}: ${n}`));

  const showControls = () => js(`(() => {
    const p = document.querySelector('#player');
    if (p && !p.hidden) p.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 400, clientY: 400 }));
    return true;
  })()`);

  const scenes = [
    {
      name: 'home',
      run: async () => {
        await js(`window.__debug.switchView('recommend')`);
        await wait(2500);
        await waitImages('#grid');
      },
    },
    {
      name: 'search-panel',
      run: async () => {
        // 先清掉调试时留下的测试关键词，别让它出现在截图里
        await js(`(() => { try { const k = 'bfSearchHistory'; const h = JSON.parse(localStorage.getItem(k) || '[]').filter((x) => !/zzqqxxyy/.test(x)); localStorage.setItem(k, JSON.stringify(h)); } catch (e) { /* ignore */ } })()`);
        await js(`(() => { const i = document.querySelector('#searchInput'); i.value = ''; i.focus(); document.querySelector('#searchPanel').hidden = false; })()`);
        await wait(3500);
      },
      after: () => js(`(() => { const p = document.querySelector('#searchPanel'); p.hidden = true; document.querySelector('#searchInput').blur(); })()`),
    },
    {
      name: 'search-upcard',
      run: async () => {
        await js(`window.__debug.submitSearch('影视飓风')`);
        await wait(7000);
        await waitImages('#upCard');
        await waitImages('#grid');
      },
      after: () => js(`window.__debug.switchView('recommend')`),
    },
    {
      name: 'space',
      run: async () => {
        await js(`(() => { const n = document.querySelector('.upc-name'); if (n) n.click(); return Boolean(n); })()`);
        await wait(6500);
        await waitImages('#spacePage');
      },
      after: () => js(`(() => { const b = document.querySelector('#spaceBack'); if (b) b.click(); })()`),
    },
    // 动态页只截带右栏详情的三栏状态（见 dynamic-detail），单独的动态流不截
    {
      name: 'dynamic-detail',
      run: async () => {
        const ok = await js(`(() => {
          const c = [...document.querySelectorAll('.dyn-card')].find((x) => x.getBoundingClientRect().top > 120 && x.getBoundingClientRect().top < innerHeight - 260) || document.querySelector('.dyn-card');
          if (!c) return false;
          c.click();
          return true;
        })()`);
        if (!ok) throw new Error('没有动态卡片');
        await wait(5000);
      },
      after: () => js(`window.__debug.switchView('recommend')`),
    },
    {
      name: 'mine',
      run: async () => {
        // 停在「历史记录」tab（默认 tab 可能停在还没做的「离线缓存」上）
        await js(`(() => { document.querySelector('#searchInput').value = ''; })()`);
        await js(`window.__debug.switchView('mine')`);
        await js(`(() => { const b = document.querySelector('#mineTabs [data-tab="history"]'); if (b) b.click(); })()`);
        await wait(4500);
        await waitImages('#minePage');
      },
    },
    {
      name: 'settings',
      run: async () => {
        await js(`(() => { document.querySelector('#settingsBtn').click(); })()`);
        await wait(2500);
      },
      after: () => js(`window.__debug.switchView('recommend')`),
    },
    {
      name: 'player',
      run: async () => {
        await js(`window.__debug.switchView('recommend')`);
        await wait(1200);
        const r = await js(`(async () => {
          const l = window.__debug.state.lists.recommend || [];
          if (!l.length) return 'empty list';
          window.__debug.openPlayer(l, 0);
          for (let i = 0; i < 12; i++) {
            await new Promise((r) => setTimeout(r, 1300));
            const v = document.querySelector('.vp-stage video');
            if (v && v.videoWidth && v.videoHeight) {
              if (v.videoWidth >= v.videoHeight) return 'landscape@' + i;
              if (i + 1 < l.length) window.__debug.openPlayer(l, i + 1);
            }
          }
          return 'none-landscape';
        })()`);
        console.log('[walkshots] player ->', r);
        await wait(9000);
        await showControls();
        await wait(400);
      },
      memory: true,
    },
    {
      name: 'danmaku',
      run: async () => {
        const r = await js(`(async () => {
          const v = document.querySelector('.vp-stage video');
          if (v && v.duration > 20) { v.currentTime = Math.min(120, v.duration * 0.25); try { await v.play(); } catch (e) {} }
          for (let i = 0; i < 30; i++) {
            const items = [...document.querySelectorAll('.dm-item')];
            if (items.length > 3) {
              items[1].click();
              await new Promise((r) => setTimeout(r, 250));
              const pop = document.querySelector('#dmPop');
              return 'clicked ' + items.length + ' hidden=' + (pop && pop.hidden);
            }
            await new Promise((r) => setTimeout(r, 500));
          }
          return 'no dm';
        })()`);
        console.log('[walkshots] danmaku ->', r);
        await wait(500);
      },
    },
    {
      name: 'vertical',
      run: async () => {
        await js(`(() => { const v = document.querySelector('.vp-stage video'); const p = document.querySelector('#dmPop'); if (p) p.hidden = true; window.__debug.state.settings.layout = 'vertical'; window.__debug.applyLayout(); })()`);
        await wait(5000);
        await showControls();
        await wait(400);
      },
    },
  ];

  for (const s of scenes) {
    if (only.length && !only.includes(s.name)) continue;
    try {
      await s.run();
      await shot(s.name);
      if (s.memory) {
        const mb = app.getAppMetrics().reduce((a, m) => a + (m.memory ? m.memory.workingSetSize : 0), 0) / 1024;
        console.log(`[walkshots] memory(${s.name}) ${mb.toFixed(0)} MB / ${app.getAppMetrics().length} processes`);
      }
    } catch (e) {
      console.log(`[walkshots] ${s.name} FAILED: ${e.message}`);
    }
    if (s.after) await s.after().catch(() => {});
    await wait(900);
  }

  win.setAlwaysOnTop(false);
};
