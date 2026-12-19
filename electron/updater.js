'use strict';
/**
 * 自动更新（不依赖 electron-updater / 代码签名）
 *
 * 流程：启动后查询 GitHub 最新 Release → 比当前版本新就弹 Windows 原生通知（右下角）
 *      → 点击通知：后台下载 BiliFlow-Setup-*.exe 到临时目录（大小 + sha256 校验）
 *      → 下载完成：再弹一条通知 → 点击：静默安装（/S --updated --force-run）并退出，安装器自动重启新版。
 *
 * 说明：GitHub 的 Release 附件走 API 的资产地址（api.github.com → 302 → release-assets），
 * 比浏览器下载页的 github.com 链接在国内可用；下载进度显示在任务栏（setProgressBar）。
 */
const { app, Notification } = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const DEFAULT_API_BASE = 'https://api.github.com/repos/Francis442024/BiliFlow';
const UA = 'BiliFlow-Updater';
const ICON = path.join(__dirname, '..', 'assets', 'icon.png');

let win = null;
let started = false;
let checking = false;
let downloading = false;
let readyInfo = null; // { version, file }
let lastAvailableVersion = '';
const keepAlive = new Set(); // 防止 Notification 被 GC 后点击失效（Electron 已知坑）

// 测试用：临时指向本地假 Release 服务；正式环境不设置该环境变量
function apiBase() {
  return process.env.BILIFLOW_UPDATE_API_BASE || DEFAULT_API_BASE;
}

function log(...args) {
  console.log('[update]', ...args);
}

/* ---------------------------- 版本号 ---------------------------- */

/** 'v1.2.3' / '1.2.3' → [1,2,3]；解析不了返回 null */
function parseVer(v) {
  const m = String(v || '').trim().replace(/^v/i, '').match(/^(\d+)\.(\d+)\.(\d+)/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** 远端版本是否比当前新（新功能 +0.1.0、修 bug +0.0.1，统一按 major.minor.patch 比较） */
function isNewer(remote, current) {
  const a = parseVer(remote);
  const b = parseVer(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return false;
}

/* ---------------------------- 工具 ---------------------------- */

function normalizeDigest(asset) {
  const raw = String((asset && asset.digest) || '').trim().toLowerCase();
  if (raw.startsWith('sha256:')) return raw.slice(7);
  if (/^[0-9a-f]{64}$/.test(raw)) return raw;
  return '';
}

function updateDir() {
  return path.join(app.getPath('temp'), 'BiliFlow-Update');
}

function installerPath(asset) {
  return path.join(updateDir(), asset.name);
}

/** 已经下好的安装包是否完整：大小 + sha256（有 digest 时） */
function isInstallerReady(file, asset) {
  try {
    const st = fs.statSync(file);
    if (Number(asset.size) && st.size !== Number(asset.size)) return false;
    const want = normalizeDigest(asset);
    if (!want) return true;
    const h = crypto.createHash('sha256');
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(1024 * 1024);
    try {
      let n;
      while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) h.update(buf.subarray(0, n));
    } finally {
      fs.closeSync(fd);
    }
    return h.digest('hex') === want;
  } catch {
    return false;
  }
}

function setProgress(ratio) {
  if (!win || win.isDestroyed()) return;
  try {
    if (ratio == null || ratio < 0) win.setProgressBar(-1);
    else win.setProgressBar(Math.max(0, Math.min(1, ratio)));
  } catch { /* 旧系统忽略 */ }
}

function show(title, body, onClick, opts) {
  try {
    if (!Notification.isSupported()) {
      log('系统不支持通知，跳过：', title);
      return null;
    }
    const n = new Notification({
      title,
      body,
      icon: ICON,
      ...(opts || {}),
    });
    keepAlive.add(n);
    const forget = () => keepAlive.delete(n);
    n.on('close', forget);
    n.on('failed', (e, err) => { log('notification failed:', String(err || e || '')); forget(); });
    if (onClick) n.on('click', () => { forget(); onClick(); });
    n.show();
    return n;
  } catch (e) {
    log('notify error:', e.message);
    return null;
  }
}

/* ---------------------------- 提示与动作 ---------------------------- */

function notifyAvailable(version, asset) {
  lastAvailableVersion = version;
  log('发现新版本', version, '当前', app.getVersion());
  show(
    `发现新版本 BiliFlow v${version}`,
    `当前 v${app.getVersion()}，点击在后台下载更新（下载完成后会再提醒你安装）`,
    () => downloadUpdate(version, asset)
  );
}

function notifyReady(version) {
  log('安装包已就绪', version);
  show(
    `BiliFlow v${version} 下载完成`,
    '点击立即安装并重启到新版本',
    () => installUpdate(version)
  );
}

function notifyFailed(version, asset, reason) {
  log('下载失败，提供重试:', reason);
  show(
    `BiliFlow v${version} 下载失败`,
    `点击重试下载（${String(reason || '网络错误').slice(0, 80)}）`,
    () => downloadUpdate(version, asset)
  );
}

/** 点击「下载完成」通知后：静默安装并自动重启（安装器参数与 electron-updater 一致） */
function installUpdate(version) {
  const info = readyInfo;
  if (!info || (version && info.version !== version)) {
    log('没有可安装的更新');
    return;
  }
  if (!fs.existsSync(info.file)) {
    log('安装包不存在', info.file);
    return;
  }
  log('启动安装器', info.file);
  try {
    const child = spawn(info.file, ['/S', '--updated', '--force-run'], {
      detached: true,
      stdio: 'ignore',
    });
    child.on('error', (e) => log('安装器启动失败', e.message));
    child.unref();
  } catch (e) {
    log('安装器启动异常', e.message);
    return;
  }
  // 留一点时间让安装器完成启动；它检测到应用仍在运行会等 1s 后结束进程
  setTimeout(() => app.quit(), 500);
}

async function downloadUpdate(version, asset) {
  if (downloading) return;
  if (readyInfo && readyInfo.version === version && fs.existsSync(readyInfo.file)) {
    notifyReady(version);
    return;
  }
  downloading = true;
  const dir = updateDir();
  const finalFile = installerPath(asset);
  const partFile = finalFile + '.part';
  const t0 = Date.now();
  let ws = null;
  try {
    fs.mkdirSync(dir, { recursive: true });
    try { if (fs.existsSync(partFile)) fs.unlinkSync(partFile); } catch { /* ignore */ }
    log('开始下载', asset.name, 'id=' + asset.id, 'size=' + asset.size);

    const res = await fetch(`${apiBase()}/releases/assets/${asset.id}`, {
      headers: { Accept: 'application/octet-stream', 'User-Agent': UA },
      redirect: 'follow',
    });
    if (!res.ok || !res.body) throw new Error('HTTP ' + res.status);
    const total = Number(asset.size) || Number(res.headers.get('content-length')) || 0;

    ws = fs.createWriteStream(partFile);
    const hash = crypto.createHash('sha256');
    const reader = res.body.getReader();
    let got = 0;
    let lastLog = 0;
    let lastPb = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || !value.length) continue;
      const chunk = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
      hash.update(chunk);
      got += chunk.length;
      if (!ws.write(chunk)) await new Promise((resolve, reject) => { ws.once('drain', resolve); ws.once('error', reject); });
      if (total) {
        const now = Date.now();
        if (now - lastPb > 200) {
          lastPb = now;
          setProgress(got / total);
        }
        if (now - lastLog > 5000) {
          lastLog = now;
          const mb = (got / 1048576).toFixed(1);
          const tmb = (total / 1048576).toFixed(1);
          const sp = (got / 1048576 / Math.max(0.1, (now - t0) / 1000)).toFixed(2);
          log(`下载中 ${mb}/${tmb} MB（${sp} MB/s）`);
        }
      }
    }
    await new Promise((resolve, reject) => { ws.end(() => resolve()); ws.once('error', reject); });
    ws = null;

    if (total && got !== total) throw new Error(`大小不一致 ${got}/${total}`);
    const gotDigest = hash.digest('hex');
    const want = normalizeDigest(asset);
    if (want && gotDigest !== want) throw new Error('sha256 校验失败');
    fs.renameSync(partFile, finalFile);
    setProgress(-1);

    readyInfo = { version, file: finalFile };
    log('下载完成', finalFile, got + 'B', 'sha256=' + gotDigest.slice(0, 12), `${((Date.now() - t0) / 1000).toFixed(1)}s`);
    notifyReady(version);
  } catch (e) {
    log('下载出错', e.message);
    try { if (ws) ws.destroy(); } catch { /* ignore */ }
    try { if (fs.existsSync(partFile)) fs.unlinkSync(partFile); } catch { /* ignore */ }
    setProgress(-1);
    notifyFailed(version, asset, e.message);
  } finally {
    downloading = false;
  }
}

/* ---------------------------- 检查入口 ---------------------------- */

async function checkForUpdate() {
  if (checking || downloading) return;
  checking = true;
  try {
    const res = await fetch(`${apiBase()}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': UA },
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw new Error('HTTP ' + res.status + (res.status === 403 || res.status === 404 ? '（可能触发 GitHub 限流）' : ''));
    const rel = await res.json();
    const latest = String(rel.tag_name || '').replace(/^v/i, '');
    const current = app.getVersion();
    if (!isNewer(latest, current)) {
      log(`已是最新版本 v${current}（远端 v${latest || '?'}）`);
      return null;
    }
    const asset = (rel.assets || []).find(
      (a) => a && a.state === 'uploaded' && /^BiliFlow-Setup-.*\.exe$/i.test(a.name || '')
    );
    if (!asset) {
      log('有新版但没有找到 BiliFlow-Setup-*.exe 附件:', latest);
      return null;
    }
    // 上次已经下好且校验通过 → 直接提醒安装，不用重新下载
    const cached = installerPath(asset);
    if (isInstallerReady(cached, asset)) {
      readyInfo = { version: latest, file: cached };
      notifyReady(latest);
      return latest;
    }
    if (lastAvailableVersion !== latest) notifyAvailable(latest, asset);
    return latest;
  } catch (e) {
    log('检查更新失败:', e.message);
    return null;
  } finally {
    checking = false;
  }
}

/** 设置主窗口（进度条挂在它上面） */
function setWindow(w) {
  win = w;
}

/** 应用就绪并创建主窗后调用：稍等首屏加载完再检查，失败静默不影响使用 */
function init(w) {
  if (w) win = w;
  if (started) return;
  started = true;
  setTimeout(() => {
    checkForUpdate().catch((e) => log('检查异常:', e.message));
  }, 2600);
}

module.exports = {
  init,
  setWindow,
  checkForUpdate,
  // 以下供测试 / 诊断
  _internals: {
    isNewer,
    parseVer,
    installerPath,
    isInstallerReady,
    notifications: keepAlive,
    ready: () => readyInfo,
  },
};
