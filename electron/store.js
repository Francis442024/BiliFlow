'use strict';
/**
 * 本地状态：Cookie、设置、账号信息
 * 用 Electron safeStorage（Windows DPAPI）加密落盘，不可用时退回明文。
 */
const fs = require('fs');
const path = require('path');
const { app, safeStorage } = require('electron');

const DEFAULTS = {
  volume: 0.8,
  muted: false,
  fit: 'contain', // contain | cover
  anim: 'slide', // slide | fade
  layout: 'theater', // theater | vertical
  bg: 'blur', // blur | black
  switchPos: 'left', // left | right | simple
  autoplay: false,
  loop: false,
  openInNewWindow: false,
  theme: 'system', // system=跟随 Windows 外观 | light | dark
  mica: true,
  micaV2: true,
  micaMode: 'strong', // strong=Mica Alt(着色强，对标 Word) | mica=标准(很淡) | acrylic=实时磨砂
  micaAltApplied: true, // 标记已迁移到 Mica Alt + 强度 80
  micaStrength: 80, // 壁纸透出强度 0-100，越大越明显（对标 Word 的观感）
  rate: 1,
  qn: 80,
  reportProgress: true,
  showDanmaku: true,
  dmOpacity: 85,
  dmFont: 100,
  dmArea: 100,
  dmSpeed: 2,
  dmSmartBlock: true,
  dmColor: true,
};

let file = null;
let state = { cookies: {}, settings: { ...DEFAULTS }, profile: null };
let timer = null;

function init() {
  file = path.join(app.getPath('userData'), 'state.json');
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    let parsed = null;
    if (raw.enc && safeStorage.isEncryptionAvailable()) {
      parsed = JSON.parse(safeStorage.decryptString(Buffer.from(raw.enc, 'base64')));
    } else if (raw.plain) {
      parsed = raw.plain;
    }
    if (parsed) {
      state.cookies = parsed.cookies || {};
      state.profile = parsed.profile || null;
      state.settings = { ...DEFAULTS, ...(parsed.settings || {}) };
      // v2 迁移：Mica 改为默认开启（老配置里没有 micaV2 标记）
      if (!state.settings.micaV2) {
        state.settings.mica = true;
        state.settings.micaV2 = true;
        save();
      }
      // v3 迁移：标准 Mica 在深色主题下着色太淡，换成 Mica Alt 并把强度提上来。
      // 只在用户没自己选过档位时执行一次，之后尊重用户选择。
      // 判据必须读 parsed.settings，不能读合并后的 state.settings ——
      // DEFAULTS 里 micaAltApplied 已是 true，合并后恒真，迁移一次都不会跑。
      if (!(parsed.settings || {}).micaAltApplied) {
        state.settings.micaMode = 'strong';
        state.settings.micaStrength = 80;
        state.settings.micaAltApplied = true;
        save();
      }
    }
  } catch { /* 首次运行 */ }
  return state;
}

function save() {
  if (!file) return;
  clearTimeout(timer);
  timer = setTimeout(flush, 300);
}

function flush() {
  try {
    const json = JSON.stringify(state);
    let payload;
    if (safeStorage.isEncryptionAvailable()) {
      payload = { enc: safeStorage.encryptString(json).toString('base64') };
    } else {
      payload = { plain: state };
    }
    fs.writeFileSync(file, JSON.stringify(payload), 'utf8');
  } catch (e) {
    console.error('[store] save failed', e.message);
  }
}

module.exports = {
  init,
  save,
  flush,
  get cookies() { return state.cookies; },
  get settings() { return state.settings; },
  get profile() { return state.profile; },
  setProfile(p) { state.profile = p; save(); },
  setCookie(name, value) { state.cookies[name] = value; save(); },
  clearCookies() { state.cookies = {}; state.profile = null; save(); },
  // 只清身份凭据，保留 buvid/b_nut（设备指纹，掉了会影响推荐质量）
  clearIdentity() {
    for (const k of ['SESSDATA', 'bili_jct', 'DedeUserID', 'DedeUserID__ckMd5', 'sid']) delete state.cookies[k];
    state.profile = null;
    save();
  },
  patchSettings(patch) { Object.assign(state.settings, patch); save(); },
  defaults: DEFAULTS,
};
