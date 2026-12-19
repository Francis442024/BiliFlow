// 验证 B 站 DASH 的 m4s 能否被 <video> 直接播放（决定播放器架构）
const { app, BrowserWindow } = require('electron');

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.disableHardwareAcceleration();

async function getPlay(aid, cid) {
  const u = `https://api.bilibili.com/x/player/playurl?avid=${aid}&cid=${cid}&qn=80&fnval=4048&fourk=1`;
  const r = await fetch(u, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
      Referer: 'https://www.bilibili.com/',
    },
  });
  const d = (await r.json()).data;
  return { v: d.dash.video[0], a: d.dash.audio[0], dur: d.dash.duration };
}

app.whenReady().then(async () => {
  try {
    const { v, a, dur } = await getPlay(117641737930092, 43733353812);
    console.log('dash duration =', dur, 'video id =', v.id, 'codecs =', v.codecs);
    const win = new BrowserWindow({ show: false, width: 400, height: 700 });
    await win.loadURL('data:text/html,<body></body>');
    const res = await win.webContents.executeJavaScript(`
      new Promise((resolve) => {
        const vd = document.createElement('video');
        vd.muted = true; vd.autoplay = true; vd.src = ${JSON.stringify(v.baseUrl)};
        document.body.appendChild(vd);
        let done = false;
        const fin = (x) => { if (!done) { done = true; resolve(x); } };
        vd.onloadedmetadata = () => {
          vd.play().then(() => setTimeout(() => fin({ ok: true, duration: vd.duration, w: vd.videoWidth, h: vd.videoHeight, t: vd.currentTime }), 2500))
                    .catch(e => fin({ ok: false, stage: 'play', msg: e.message, duration: vd.duration }));
        };
        vd.onerror = () => fin({ ok: false, stage: 'load', code: vd.error && vd.error.code, msg: vd.error && vd.error.message });
        setTimeout(() => fin({ ok: false, stage: 'timeout', readyState: vd.readyState, duration: vd.duration, w: vd.videoWidth }), 15000);
      })
    `);
    console.log('M4S RESULT:', JSON.stringify(res));
  } catch (e) {
    console.log('ERR', e.message);
  }
  app.quit();
});
