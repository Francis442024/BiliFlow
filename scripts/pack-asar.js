#!/usr/bin/env node
/**
 * 只重打 app.asar（不换 Electron 版本时用）。
 *
 * 为什么不直接 pack.js：@electron/packager 每次要去 github 下 Electron zip，
 * 本地缓存没有对应版本就 UND_ERR_CONNECT_TIMEOUT，整个打包失败。
 *
 * 为什么不用 createPackageWithOptions 的 ignore：这个版本该参数无效，
 * 曾打出 7.4GB 的包。必须自己 walk + createPackageFromFiles 手动过滤。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');
const DEST = process.argv[2] || path.join(ROOT, 'app.asar.new');

// 运行时真正需要的依赖树（qrcode 及其传递依赖），其余 devDeps 一律不进包
const RUNTIME_DEPS = new Set();
(function collect(name) {
  if (RUNTIME_DEPS.has(name)) return;
  const pkgPath = path.join(ROOT, 'node_modules', name, 'package.json');
  if (!fs.existsSync(pkgPath)) return;
  RUNTIME_DEPS.add(name);
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  for (const dep of Object.keys(pkg.dependencies || {})) collect(dep);
})('qrcode');

// 顶层排除：打包产物、调试截图、日志、备份、脚本、文档
const SKIP_TOP = /^(dist|dist\d+|dist-.*|chk.*|shot.*|screenshot.*|scripts|\.git|\.workbuddy|\.backup-.*|\.vscode|\.idea|node_modules)$/;
// 注意 screenshot-* 不以 shot 开头，早期版本漏排导致 asar 从 2.3MB 涨到 24MB
const SKIP_FILE = /^(main\.js|app\.asar.*|.*\.log|state-backup\.json|state\.json|问题描述-给其他模型\.md|HANDOFF\.md|probe.*\.(js|mjs)|shot.*\.png|screenshot.*\.png|chk.*\.png|package-lock\.json)$/;

function walk(dir, rel, out) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const r = rel ? rel + '/' + ent.name : ent.name;
    if (ent.isDirectory()) {
      if (!rel && SKIP_TOP.test(ent.name)) continue;
      if (ent.name === '.git' || ent.name === '__tests__' || ent.name === 'test') continue;
      walk(path.join(dir, ent.name), r, out);
    } else {
      // 根目录的 main.js 是早期遗留副本，真正的入口在 electron/main.js，
      // 所以这条只能按根层级判断，否则会连真入口一起排掉（曾导致启动即崩）。
      if (!rel && SKIP_FILE.test(ent.name)) continue;
      // 调试截图在根目录和 assets/ 下都有，任意层级都要排掉
      if (/^(shot|screenshot|chk)[-.].*\.(png|jpg|jpeg)$/i.test(ent.name)) continue;
      if (!rel && /^(shot|screenshot|chk).*\.png$/i.test(ent.name)) continue;
      if (!rel && /^.*\.log$/.test(ent.name)) continue;
      out.push(r);
    }
  }
}

(async () => {
  const asarPath = require.resolve('@electron/asar');
  const asar = await import(pathToFileURL(asarPath).href);
  const { createPackageFromFiles } = asar.default || asar;

  const files = [];
  walk(ROOT, '', files);

  // node_modules 只放运行时依赖
  const nmDir = path.join(ROOT, 'node_modules');
  for (const dep of RUNTIME_DEPS) {
    const base = path.join(nmDir, dep);
    if (!fs.existsSync(base)) { console.error('缺少运行时依赖：' + dep); process.exit(1); }
    const sub = [];
    walk(base, 'node_modules/' + dep, sub);
    files.push(...sub);
  }

  // createPackageFromFiles 要求相对路径、不带前导斜杠
  const filenames = files.map((f) => f.replace(/\\/g, '/').replace(/^\/+/, ''));
  await createPackageFromFiles(ROOT, DEST, filenames);

  const size = fs.statSync(DEST).size;
  console.log(`[pack-asar] ${filenames.length} 个文件 / ${(size / 1024 / 1024).toFixed(2)} MB`);
  console.log('[pack-asar] 输出 ' + DEST);
  if (size > 6 * 1024 * 1024) {
    console.error('[pack-asar] 警告：体积异常偏大，检查是否混进了截图或 devDeps');
    process.exit(2);
  }
})().catch((e) => { console.error('[pack-asar] 失败', e); process.exit(1); });