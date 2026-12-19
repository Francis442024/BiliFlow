'use strict';
// 顺序跑完所有变体：每个变体起一个 Electron 进程，等它自己截图退出。
const { spawn } = require('child_process');
const path = require('path');

const EXE = 'D:/FrancisQiao/项目/手机算法B站/Lite/node_modules/electron/dist/electron.exe';
const LAB = __dirname;
const variants = process.argv.slice(2);
const list = variants.length ? variants : ['H_frame_plain', 'A_cur', 'B_hidden_opaque', 'C_frame', 'D_frameless', 'E_hidden_mica', 'F_hidden_none', 'G_cur_transparent'];

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

(async () => {
  for (const v of list) {
    await new Promise((resolve) => {
      const p = spawn(EXE, [LAB, v], { env, stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '';
      p.stdout.on('data', (d) => { out += d; });
      p.stderr.on('data', (d) => { out += d; });
      const t = setTimeout(() => { console.log(`[${v}] TIMEOUT, kill`); p.kill(); resolve(); }, 40000);
      p.on('close', (code) => { clearTimeout(t); console.log(out.trim()); console.log(`[${v}] exit=${code}`); setTimeout(resolve, 1200); });
    });
  }
})();
