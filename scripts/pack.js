#!/usr/bin/env node
/** 打包 Windows 便携版到 dist/（产物目录带时间戳，避免覆盖旧目录时回收站操作失败） */
'use strict';
const path = require('path');
const { packager } = require('@electron/packager');

const root = path.join(__dirname, '..');
const out = 'dist-' + new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);

// 注意：CLI 的 --ignore 传的是字符串（子串匹配），^/xxx 这类正则不会生效，
// 这里直接走 API 传真正的正则数组。
const ignore = [
  /^\/scripts($|\/)/,
  /^\/dist/,
  /^\/shot/,
  /^\/screenshot/,
  /^\/run-/,
  /^\/pack.*\.log$/,
  /^\/assets\/shot/,
  /^\/state-backup/,
  /^\/\.backup/,
  /^\/\.workbuddy($|\/)/,
  /^\/问题描述/,
  /^\/node_modules\/electron($|\/)/,
  /^\/node_modules\/@electron($|\/)/,
];

console.log('打包中… 输出目录', out);
packager({
  dir: root,
  name: 'BiliVerticalLite',
  platform: 'win32',
  arch: 'x64',
  out,
  appVersion: '1.0.0',
  icon: path.join(root, 'assets', 'icon.ico'),
  overwrite: true,
  ignore,
})
  .then((paths) => { console.log('打包完成:', paths.join(', ')); })
  .catch((e) => { console.error('打包失败:', e); process.exit(1); });
