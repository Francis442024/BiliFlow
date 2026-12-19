'use strict';
// 用法：EXE=<electron.exe 路径> LAB=<实验目录> node driver2.js <变体...>
const { spawn } = require('child_process');
const path = require('path');

const EXE = process.env.EXE || 'D:/FrancisQiao/项目/手机算法B站/Lite/node_modules/electron/dist/electron.exe';
const LAB = process.env.LAB || path.join(__dirname, 'rec');
const list = process.argv.slice(2);
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
delete env.EXE;
delete env.LAB;

(async () => {
  for (const v of list) {
    await new Promise((resolve) => {
      const p = spawn(EXE, [LAB, v], { env, stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '';
      p.stdout.on('data', (d) => { out += d; });
      p.stderr.on('data', (d) => { out += d; });
      const t = setTimeout(() => { console.log(`[${v}] TIMEOUT, kill`); p.kill(); resolve(); }, Number(process.env.TIMEOUT || 45000));
      p.on('close', (code) => { clearTimeout(t); console.log(out.split('\n').filter((l) => /\[rec\]|Error|error/.test(l)).join('\n')); console.log(`[${v}] exit=${code}`); setTimeout(resolve, 1000); });
    });
  }
})();
