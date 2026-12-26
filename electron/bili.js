'use strict';
/**
 * B 站接口层（全部在主进程执行，渲染层拿不到 Cookie）
 *
 * 推荐流刻意走手机 App 的接口 app.bilibili.com/x/v2/feed/index，
 * 也就是手机端「推荐」用的同一套召回/排序，而不是网页版 web-interface rcmd。
 */
const crypto = require('crypto');
const zlib = require('zlib');
const QRCode = require('qrcode');
const store = require('./store');

const UA_WEB =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
const UA_APP = 'Mozilla/5.0 BiliDroid/7.64.0 (bbcallen@gmail.com) os/android';

class BiliError extends Error {
  constructor(code, message, extra) {
    super(message || '请求失败');
    this.code = code;
    this.extra = extra;
  }
}

function cookieHeader() {
  const c = store.cookies;
  return Object.entries(c).map(([k, v]) => `${k}=${v}`).join('; ');
}

const KEEP_COOKIE = /^(SESSDATA|bili_jct|DedeUserID|DedeUserID__ckMd5|sid|buvid3|buvid4|b_nut|buvid_fp|_uuid)$/;

function absorbSetCookie(line) {
  const pair = String(line).split(';')[0];
  const i = pair.indexOf('=');
  if (i <= 0) return;
  const name = pair.slice(0, i).trim();
  const value = pair.slice(i + 1).trim();
  if (KEEP_COOKIE.test(name) && value) store.setCookie(name, value);
}

let loginState = null; // { mid, uname, face, vip }

async function request(url, opts = {}) {
  const { method = 'GET', query, form, jsonBody, app = false, headers = {} } = opts;
  const u = new URL(url);
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && v !== '') u.searchParams.set(k, String(v));
    }
  }
  const h = {
    'User-Agent': app ? UA_APP : UA_WEB,
    Accept: 'application/json, text/plain, */*',
    'Accept-Language': 'zh-CN,zh;q=0.9',
    ...headers,
  };
  if (!app) h.Referer = 'https://www.bilibili.com/';
  const ck = cookieHeader();
  if (ck) h.Cookie = ck;

  let body;
  if (method === 'POST') {
    h.Origin = 'https://www.bilibili.com';
    if (jsonBody !== undefined) {
      h['Content-Type'] = 'application/json';
      body = JSON.stringify(jsonBody);
    } else {
      h['Content-Type'] = 'application/x-www-form-urlencoded';
      const params = new URLSearchParams();
      for (const [k, v] of Object.entries(form || {})) {
        if (v !== undefined && v !== null) params.set(k, String(v));
      }
      body = params.toString();
    }
  }

  let res;
  try {
    res = await fetch(u, { method, headers: h, body, redirect: 'manual', signal: AbortSignal.timeout(15000) });
  } catch (e) {
    throw new BiliError(-1, '网络请求失败：' + e.message);
  }

  if (typeof res.headers.getSetCookie === 'function') {
    for (const line of res.headers.getSetCookie()) absorbSetCookie(line);
  }

  if (res.status === 412) throw new BiliError(412, '被 B 站风控拦截，请稍后再试');
  if (res.status >= 400) throw new BiliError(res.status, `HTTP ${res.status}`);

  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new BiliError(-2, '返回内容不是 JSON');
  }
  if (json.code !== 0) {
    throw new BiliError(json.code, json.message || '接口返回错误', json.data);
  }
  return json.data;
}

/* ------------------------------ 会话 ------------------------------ */

async function ensureBuvid() {
  if (store.cookies.buvid3 && store.cookies.buvid4) return;
  try {
    const d = await request('https://api.bilibili.com/x/frontend/finger/spi');
    if (d.b_3) store.setCookie('buvid3', d.b_3);
    if (d.b_4) store.setCookie('buvid4', d.b_4);
    if (!store.cookies.b_nut) store.setCookie('b_nut', String(Math.floor(Date.now() / 1000)));
  } catch { /* 忽略 */ }
}

function isLogin() {
  return Boolean(store.cookies.SESSDATA);
}

/** 本地存着 SESSDATA 但服务端判未登录 = 凭据已失效（换设备登录 / 改密码 / 过期）。
 *  不清掉的话 isLogin() 会一直返回 true，所有写接口带着废 Cookie 去撞 -101，
 *  用户只看到「先扫码登录」却不知道是掉登录了。清身份 Cookie，保留 buvid 设备指纹。 */
function dropExpired() {
  loginState = null;
  if (!store.cookies.SESSDATA) return { isLogin: false, expired: false };
  store.clearIdentity();
  return { isLogin: false, expired: true };
}

async function nav() {
  let d;
  try {
    d = await request('https://api.bilibili.com/x/web-interface/nav');
  } catch (e) {
    // 注意：nav 未登录时 B 站返回的是 code=-101，request() 会直接抛错，
    // 走不到下面的 !d.isLogin 分支——失效检测必须放在 catch 里。
    if (e.code === -101) return dropExpired();
    throw e;
  }
  if (!d.isLogin) return dropExpired();
  loginState = {
    mid: d.mid,
    uname: d.uname,
    face: https(d.face),
    vip: d.vipStatus === 1,
    level: d.level_info && d.level_info.current_level,
    money: d.money,
  };
  store.setProfile(loginState);
  return { isLogin: true, ...loginState };
}

/* --------------------------- WBI 签名 --------------------------- */

const MIXIN_KEY_ENC_TAB = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49,
  33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13, 37, 48, 7, 16, 24, 55, 40,
  61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11,
  36, 20, 34, 44, 52,
];

let wbiKeys = null;
let wbiAt = 0;

async function getWbiKeys() {
  if (wbiKeys && Date.now() - wbiAt < 3600_000) return wbiKeys;
  let d;
  try {
    d = await request('https://api.bilibili.com/x/web-interface/nav');
  } catch (e) {
    // 未登录时 nav 返回 -101，request() 会抛错，但 extra 里仍带着 wbi_img。
    // 不接住的话游客就永远拿不到签名密钥，空间页整个打不开。
    d = e && e.extra && e.extra.wbi_img ? e.extra : null;
  }
  if (!d || !d.wbi_img || !d.wbi_img.img_url) throw new BiliError(-1, '拿不到签名密钥，请稍后再试');
  const img = d.wbi_img.img_url.split('/').pop().split('.')[0];
  const sub = d.wbi_img.sub_url.split('/').pop().split('.')[0];
  wbiKeys = { img, sub };
  wbiAt = Date.now();
  return wbiKeys;
}

/** 空间相关接口的风控参数。游客访问空间时，只有 WBI 签名会被稳定拦成 -352，
 *  必须再带上浏览器指纹（dm_img_*）和 web_location。 */
const WEB_ANTI = {
  platform: 'web',
  web_location: '1550101',
  dm_img_list: '[]',
  dm_img_str: 'V2ViR0wgMS4wIChPcGVuR0wgRVMgMi4wIENocm9taXVtKQ',
  dm_cover_img_str: 'QU5HTEUgKEludGVsLCBJbnRlbChSKSBVSEQgR3JhcGhpY3MgNjMwIERpcmVjdDNEMTEgdnNfNV8wIHBzaV81XzApLCBvciBzaW1pbGFy',
  dm_img_inter: '{"ds":[],"wh":[0,0,0],"of":[0,0,0]}',
};

async function wbiQuery(params) {
  const { img, sub } = await getWbiKeys();
  const mixin = MIXIN_KEY_ENC_TAB.map((n) => (img + sub)[n]).join('').slice(0, 32);
  const wts = Math.round(Date.now() / 1000);
  const all = { ...params, wts };
  const sorted = Object.keys(all).sort();
  const query = sorted
    .map((k) => {
      const v = String(all[k]).replace(/[!'()*]/g, '');
      return `${encodeURIComponent(k)}=${encodeURIComponent(v)}`;
    })
    .join('&');
  const w_rid = crypto.createHash('md5').update(query + mixin).digest('hex');
  return `${query}&w_rid=${w_rid}`;
}

/* --------------------------- 推荐流 --------------------------- */

function https(url) {
  const s = String(url || '');
  // 搜索等接口返回协议相对 URL（//i0.hdslb.com/…），
  // 在 file:// 页面里会被解析成 file://i0.hdslb.com/… 导致封面加载失败
  if (s.startsWith('//')) return 'https:' + s;
  return s.replace(/^http:\/\//, 'https://');
}

async function getFeed(idx = 1) {
  await ensureBuvid();
  const q = {
    build: '7640200',
    mobi_app: 'android',
    platform: 'android',
    c_locale: 'zh_CN',
    s_locale: 'zh_CN',
    fnval: '272',
    fnver: '1',
    fourk: '1',
    network: 'wifi',
    video_mode: '1',
    recsys_mode: '0',
    qn: '80',
    login_event: isLogin() ? '0' : '1',
    device_name: 'PHK110',
    device_type: '0',
    idx: String(idx),
    pull: idx > 1 ? '1' : '0',
  };
  const d = await request('https://app.bilibili.com/x/v2/feed/index', { query: q, app: true });
  const items = (d.items || []).filter((i) => i.goto === 'av' && i.player_args);
  return items.map((i) => {
    const args = i.args && typeof i.args === 'object' ? i.args : {};
    return {
      aid: i.player_args.aid,
      cid: i.player_args.cid,
      duration: i.player_args.duration,
      title: i.title,
      cover: https(i.cover),
      play: i.cover_left_text_1 || '',
      danmaku: i.cover_left_text_2 || '',
      up: args.up_name || (i.desc_button && i.desc_button.text) || '',
      upMid: args.up_id || parseUpMid(i.desc_button && i.desc_button.uri),
      tname: args.tname || '',
      source: 'app-feed',
    };
  });
}

function parseUpMid(uri) {
  const m = /space\.bilibili\.com\/(\d+)/.exec(uri || '');
  return m ? Number(m[1]) : 0;
}

async function getPopular(pn = 1) {
  const d = await request('https://api.bilibili.com/x/web-interface/popular', {
    query: { pn, ps: 20 },
  });
  return (d.list || []).map((v) => ({
    aid: v.aid,
    cid: 0,
    duration: v.duration,
    title: v.title,
    cover: https(v.pic),
    play: formatCount(v.stat && v.stat.view),
    danmaku: formatCount(v.stat && v.stat.danmaku),
    up: v.owner && v.owner.name,
    upMid: v.owner && v.owner.mid,
    bvid: v.bvid,
    source: 'popular',
  }));
}

async function getRelated(bvid) {
  const d = await request('https://api.bilibili.com/x/web-interface/archive/related', {
    query: { bvid },
  });
  return (d || []).map((v) => ({
    aid: v.aid,
    cid: 0,
    duration: v.duration,
    title: v.title,
    cover: https(v.pic),
    play: formatCount(v.stat && v.stat.view),
    danmaku: formatCount(v.stat && v.stat.danmaku),
    up: v.owner && v.owner.name,
    upMid: v.owner && v.owner.mid,
    bvid: v.bvid,
    source: 'related',
  }));
}

/** 搜索建议（B 站搜索框同款接口）：输入中文或拼音都返回候选项；
 *  name 里带 <em class="suggest_high_light"> 高亮标记，渲染层按文本节点安全解析 */
async function searchSuggest(term) {
  const q = String(term || '').trim();
  if (!q) return [];
  let d = null;
  try {
    d = await request('https://api.bilibili.com/x/web-interface/suggest', { query: { term: q } });
  } catch {
    return [];
  }
  const tag = (d && d.result && d.result.tag) || [];
  const out = [];
  const seen = new Set();
  for (const t of tag) {
    const value = String(t.value || t.term || '').trim();
    if (!value || seen.has(value)) continue;
    seen.add(value);
    out.push({ value, name: String(t.name || value) });
    if (out.length >= 10) break;
  }
  return out;
}

async function search(keyword, page = 1) {
  const q = await wbiQuery({
    search_type: 'video',
    keyword,
    page,
    page_size: 20,
    order: 'totalrank',
  });
  const d = await request(
    'https://api.bilibili.com/x/web-interface/wbi/search/type?' + q
  );
  return (d.result || [])
    .filter((v) => v.type === 'video')
    .map((v) => ({
      aid: Number(v.aid),
      cid: 0,
      bvid: v.bvid,
      duration: parseDurationText(v.duration),
      title: String(v.title).replace(/<[^>]+>/g, ''),
      cover: https(v.pic).split('@')[0],
      play: formatCount(v.play),
      danmaku: formatCount(v.danmaku),
      up: v.author,
      upMid: v.mid,
      source: 'search',
    }));
}

/** 搜索结果顶部的 UP 主卡片：取用户搜索的第一名，带最近 5 个投稿。
 *  *  接口一次就把这些投稿（res）给了，不用再打投稿列表——游客访问投稿列表容易被风控（-352 / 412）。
 *  *  荣誉（百大 UP 主等）只有资料接口才给，拿不到就不显示，不影响卡片。 */
async function searchUpCard(keyword) {
  const kw = String(keyword || '').trim();
  if (!kw) return null;
  const q = await wbiQuery({ search_type: 'bili_user', keyword: kw, page: '1', order: 'totalrank' });
  const d = await request('https://api.bilibili.com/x/web-interface/wbi/search/type?' + q);
  const u = ((d && d.result) || []).find((x) => x && x.type === 'bili_user' && x.mid);
  if (!u) return null;
  const mid = Number(u.mid);
  // 资料接口偶尔被风控，失败时按没有荣誉处理
  const info = await request(`https://api.bilibili.com/x/space/wbi/acc/info?${await wbiQuery({ mid: String(mid), ...WEB_ANTI })}`).catch(() => null);
  const official = (info && info.official) || {};
  const live = (info && info.live_room) || {};
  let videos = (u.res || [])
    .filter((v) => v && v.aid)
    .map((v) => ({
      aid: Number(v.aid),
      bvid: v.bvid || '',
      title: String(v.title || '').replace(/<[^>]+>/g, ''),
      cover: https(v.pic || ''),
      play: formatCount(v.play),
      danmaku: v.dm != null ? formatCount(v.dm) : '',
      duration: parseDurationText(v.duration),
      pubdate: Number(v.pubdate) || 0,
      up: u.uname || '',
      upMid: mid,
      source: 'search',
    }));
  // 搜索接口给的投稿经常不足 5 个，用投稿列表补齐；补不到（游客被风控）就按现有的显示
  if (videos.length < 5) {
    try {
      const d = await getSpaceVideos(mid, 1, { order: 'pubdate' });
      if (d.list.length > videos.length) videos = d.list.slice(0, 5);
    } catch { /* 忽略 */ }
  }
  return {
    mid,
    name: u.uname || (info && info.name) || '',
    face: https(u.upic || (info && info.face) || ''),
    level: Number(u.level) || (info && info.level) || 0,
    fans: Number(u.fans) || 0,
    archiveCount: Number(u.videos) || 0,
    live: live.liveStatus != null ? Number(live.liveStatus) === 1 : Number(u.is_live) === 1,
    // role 7 = 荣誉（如「2025百大UP主」），1 / 2 = 认证身份
    honour: official.role === 7 ? String(official.title || '') : '',
    official: official.role === 1 || official.role === 2 ? String(official.title || official.desc || '') : '',
    videos,
  };
}

function parseDurationText(t) {
  const parts = String(t || '0:00').split(':').map((n) => Number(n) || 0);
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

function formatCount(n) {
  n = Number(n) || 0;
  if (n >= 100000000) return (n / 100000000).toFixed(1).replace(/\.0$/, '') + '亿';
  if (n >= 10000) return (n / 10000).toFixed(1).replace(/\.0$/, '') + '万';
  return String(n);
}

/* --------------------------- 播放地址 --------------------------- */

async function getPlayUrl({ aid, cid, bvid, qn: reqQn }) {
  const qn = reqQn || store.settings.qn || 80;
  const query = { qn, fnval: '4048', fnver: '0', fourk: '1' };
  if (aid) query.avid = aid;
  else query.bvid = bvid;
  if (cid) query.cid = cid;

  const d = await request('https://api.bilibili.com/x/player/playurl', { query });
  const dash = d.dash;
  if (!dash || !dash.video || !dash.video.length) {
    // 老视频只有 durl
    const durl = (d.durl || []).map((x) => https(x.url));
    if (!durl.length) throw new BiliError(-3, '没有可用的播放地址');
    return { mode: 'durl', durl, duration: d.timelength / 1000, quality: d.quality, supportFormats: d.support_formats || [] };
  }
  const videos = dash.video
    .map((v) => ({
      id: v.id,
      baseUrl: https(v.baseUrl),
      backupUrl: (v.backupUrl || []).map(https),
      codecid: v.codecid,
      codecs: v.codecs,
      width: v.width,
      height: v.height,
      bandwidth: v.bandwidth,
      frameRate: v.frameRate,
      mimeType: v.mimeType,
      sar: v.sar,
    }))
    .sort((a, b) => b.id - a.id);
  const audios = (dash.audio || [])
    .map((a) => ({
      id: a.id,
      baseUrl: https(a.baseUrl),
      backupUrl: (a.backupUrl || []).map(https),
      bandwidth: a.bandwidth,
      mimeType: a.mimeType,
      codecs: a.codecs,
    }))
    .sort((a, b) => b.id - a.id);
  return {
    mode: 'dash',
    video: videos,
    audio: audios,
    duration: (dash.duration && Number(dash.duration)) || d.timelength / 1000,
    quality: d.quality,
    acceptQuality: d.accept_quality || [],
    supportFormats: d.support_formats || [],
  };
}

async function getView(aid) {
  const query = /^BV/i.test(String(aid)) ? { bvid: String(aid) } : { aid };
  // view/detail 一次返回 View（含多人合作 staff）+ Tags（视频标签），少一次请求
  let detail;
  try {
    detail = await request('https://api.bilibili.com/x/web-interface/view/detail', { query });
  } catch {
    detail = { View: await request('https://api.bilibili.com/x/web-interface/view', { query }) };
  }
  const d = (detail && detail.View) || detail || {};
  const tags = ((detail && detail.Tags) || [])
    .map((t) => t && t.tag_name)
    .filter(Boolean);
  const staff = (d.staff || [])
    .filter((s) => s && s.mid)
    .map((s) => ({
      mid: Number(s.mid),
      name: s.name || '',
      face: https(s.face || ''),
      role: s.title || '',
      vip: Boolean(s.vip && s.vip.status === 1),
    }));
  return {
    aid: d.aid,
    bvid: d.bvid,
    cid: d.cid,
    title: d.title,
    desc: d.desc,
    duration: d.duration,
    cover: https(d.pic),
    up: d.owner && d.owner.name,
    upMid: d.owner && d.owner.mid,
    upFace: https(d.owner && d.owner.face),
    stat: d.stat,
    pages: (d.pages || []).length,
    pubdate: d.pubdate,
    staff,
    tags,
  };
}

/** 播放页右侧栏需要的 UP 关系数据 */
async function getUpInfo(mid) {
  if (!mid) return { follower: 0, following: false, vip: false };
  const [stat, rel, card] = await Promise.all([
    request('https://api.bilibili.com/x/relation/stat', { query: { vmid: mid } }).catch(() => null),
    isLogin()
      ? request('https://api.bilibili.com/x/relation', { query: { fid: mid } }).catch(() => null)
      : Promise.resolve(null),
    request('https://api.bilibili.com/x/web-interface/card', { query: { mid, photo: false } }).catch(() => null),
  ]);
  const vipObj = card && card.card && card.card.vip;
  return {
    follower: stat ? stat.follower : 0,
    following: rel ? rel.attribute === 2 || rel.attribute === 6 : false,
    vip: Boolean(vipObj && vipObj.vipStatus === 1),
  };
}

async function getOnline(aid, cid) {
  try {
    const d = await request('https://api.bilibili.com/x/player/online/total', {
      query: { aid, cid },
    });
    return d.total || '';
  } catch {
    return '';
  }
}

/* --------------------------- B 站链接解析 --------------------------- */

/** 从任意文本中提取 BV / av 号（支持完整链接、分享文案、裸号） */
function extractBiliId(text) {
  const s = String(text || '').trim();
  if (!s) return null;
  const bv = s.match(/BV[0-9A-Za-z]{10}/);
  if (bv) return { bvid: bv[0], url: `https://www.bilibili.com/video/${bv[0]}` };
  const av = s.match(/(?:^|[^0-9A-Za-z])av(\d{1,12})/i);
  if (av) return { aid: Number(av[1]), url: `https://www.bilibili.com/video/av${av[1]}` };
  return null;
}

function looksLikeBiliLink(text) {
  const s = String(text || '');
  if (extractBiliId(s)) return true;
  return /https?:\/\/(?:[\w-]+\.)?(?:bilibili\.com|b23\.tv|bili2233\.cn)\//i.test(s);
}

/** 把 B 站链接解析成 { aid?, bvid, url }；短链 b23.tv 会跟随跳转 */
async function resolveBiliLink(text) {
  const s = String(text || '').trim();
  const direct = extractBiliId(s);
  if (direct) return direct;
  const m = s.match(/https?:\/\/(?:[\w-]+\.)?(?:bilibili\.com|b23\.tv|bili2233\.cn)\/[^\s"'<>]+/i);
  if (!m) return null;
  let url = m[0].replace(/[),.;。，；）]+$/, '');
  // 短链先跟跳转
  if (/\/\/(?:b23\.tv|bili2233\.cn)\//i.test(url)) {
    try {
      const res = await fetch(url, { method: 'GET', redirect: 'manual', headers: { 'User-Agent': UA_WEB } });
      const loc = res.headers.get('location') || '';
      const d = extractBiliId(loc) || extractBiliId(res.url || '');
      if (d) return d;
    } catch { /* ignore */ }
    try {
      const res = await fetch(url, { method: 'GET', redirect: 'follow', headers: { 'User-Agent': UA_WEB } });
      const d = extractBiliId(res.url || '');
      if (d) return d;
    } catch { /* ignore */ }
    return null;
  }
  // 普通视频页链接里找 BV / av
  const d = extractBiliId(url);
  if (d) return d;
  // 可能是 ?bvid=BV... 已在 extract 里覆盖；返回通用 url
  return { url };
}

async function getHotword() {
  try {
    // 这个接口没有 data 包装，list 直接在根上
    const res = await fetch('https://s.search.bilibili.com/main/hotword', {
      headers: { 'User-Agent': UA_WEB, Referer: 'https://www.bilibili.com/' },
    });
    const json = await res.json();
    const list = json.list || (json.trending && json.trending.list) || [];
    return list.map((x) => x.keyword).filter(Boolean).slice(0, 8);
  } catch {
    return [];
  }
}

/* --------------------------- 互动 --------------------------- */

function requireLogin() {
  if (!isLogin()) throw new BiliError(-101, '账号未登录');
  return store.cookies.bili_jct;
}

async function like(aid, on = true) {
  const csrf = requireLogin();
  await request('https://api.bilibili.com/x/web-interface/archive/like', {
    method: 'POST',
    form: { aid, like: on ? 1 : 2, csrf },
  });
  return on;
}

async function coin(aid, num = 1, alsoLike = false) {
  const csrf = requireLogin();
  await request('https://api.bilibili.com/x/web-interface/coin/add', {
    method: 'POST',
    form: { aid, multiply: num, select_like: alsoLike ? 1 : 0, csrf },
  });
}

async function hasLiked(aid) {
  if (!isLogin()) return false;
  try {
    const d = await request('https://api.bilibili.com/x/web-interface/archive/has/like', {
      query: { aid },
    });
    return Number(d) === 1;
  } catch { return false; }
}

async function defaultFolderId() {
  const csrf = requireLogin();
  const mid = store.cookies.DedeUserID;
  const d = await request('https://api.bilibili.com/x/v3/fav/folder/created/list-all', {
    query: { up_mid: mid },
  });
  const list = (d && d.list) || [];
  const def = list.find((f) => Number(f.attr) === 0) || list[0];
  return { id: def && def.id, csrf, list };
}

async function favorite(aid, folderId) {
  const { id, csrf } = await defaultFolderId();
  const mediaId = folderId || id;
  if (!mediaId) throw new BiliError(-4, '找不到收藏夹');
  await request('https://api.bilibili.com/x/v3/fav/resource/deal', {
    method: 'POST',
    form: { rid: aid, type: 2, add_media_ids: mediaId, del_media_ids: '', csrf },
  });
  return mediaId;
}

async function unfavorite(aid, folderId) {
  const { id, csrf } = await defaultFolderId();
  const mediaId = folderId || id;
  if (!mediaId) throw new BiliError(-4, '找不到收藏夹');
  await request('https://api.bilibili.com/x/v3/fav/resource/deal', {
    method: 'POST',
    form: { rid: aid, type: 2, add_media_ids: '', del_media_ids: mediaId, csrf },
  });
}

async function isFaved(aid) {
  if (!isLogin()) return false;
  try {
    // /fav/resource/ids 会返回整个收藏夹的所有 id（忽略 rid），这里必须用 archive/relation
    const d = await request('https://api.bilibili.com/x/web-interface/archive/relation', {
      query: { aid },
    });
    return Boolean(d && (d.favorite || d.season_fav));
  } catch { return false; }
}

async function follow(mid, on = true) {
  const csrf = requireLogin();
  await request('https://api.bilibili.com/x/relation/modify', {
    method: 'POST',
    form: { fid: mid, act: on ? 1 : 2, re_src: 11, csrf },
  });
  return on;
}

async function addToView(aid) {
  const csrf = requireLogin();
  await request('https://api.bilibili.com/x/v2/history/toview/add', {
    method: 'POST',
    form: { aid, csrf },
  });
}

async function getToView() {
  requireLogin();
  const d = await request('https://api.bilibili.com/x/v2/history/toview?jsonp=jsonp');
  return (d.list || []).map((v) => ({
    aid: v.aid,
    cid: v.cid,
    bvid: v.bvid,
    duration: v.duration,
    title: v.title,
    cover: https(v.pic),
    play: formatCount(v.stat && v.stat.view),
    danmaku: formatCount(v.stat && v.stat.danmaku),
    up: v.owner && v.owner.name,
    upMid: v.owner && v.owner.mid,
    progress: v.progress,
    source: 'toview',
  }));
}

/** 历史记录接口不返回统计；用轻量 view 接口补齐播放量/弹幕数（限并发，单条失败忽略） */
async function fillHistoryStats(list) {
  let idx = 0;
  const workers = Array.from({ length: Math.min(6, list.length) }, async () => {
    while (idx < list.length) {
      const item = list[idx++];
      if (!item || (!item.aid && !item.bvid) || item.play) continue;
      try {
        const query = item.bvid ? { bvid: item.bvid } : { aid: item.aid };
        const v = await request('https://api.bilibili.com/x/web-interface/view', { query });
        if (v && v.stat) {
          item.play = formatCount(v.stat.view);
          item.danmaku = formatCount(v.stat.danmaku);
        }
      } catch { /* 单个视频取不到就保持空，不影响列表 */ }
    }
  });
  await Promise.all(workers);
}

async function getHistory() {
  requireLogin();
  const d = await request('https://api.bilibili.com/x/web-interface/history/cursor', {
    query: { type: 'archive', ps: 30 },
  });
  const list = (d.list || []).map((v) => ({
    aid: v.history.oid,
    cid: v.history.cid,
    bvid: v.history.bvid,
    duration: v.duration,
    title: v.title,
    cover: https(v.cover),
    play: '',
    danmaku: '',
    up: v.author_name,
    upMid: v.author_mid,
    progress: v.progress,
    viewedAt: v.view_at,
    source: 'history',
  }));
  await fillHistoryStats(list);
  return list;
}

async function getFavorites(pn = 1, mediaId = 0) {
  requireLogin();
  let mid = Number(mediaId) || 0;
  if (!mid) {
    const { list } = await defaultFolderId();
    const folder = (list || []).find((f) => Number(f.attr) === 0) || (list || [])[0];
    if (!folder) return { list: [], hasMore: false, total: 0 };
    mid = folder.id;
  }
  const d = await request('https://api.bilibili.com/x/v3/fav/resource/list', {
    query: { media_id: mid, pn, ps: 40, platform: 'web' },
  });
  // 失效视频 id 会是 0 / -1 / 空，过滤掉
  const medias = (d.medias || []).filter((v) => v && Number(v.id) > 0);
  return {
    list: medias.map((v) => ({
      aid: v.id,
      cid: 0,
      bvid: v.bvid,
      duration: v.duration,
      title: v.title,
      cover: https(v.cover),
      play: formatCount(v.cnt_info && v.cnt_info.play),
      danmaku: formatCount(v.cnt_info && v.cnt_info.danmaku),
      up: v.upper && v.upper.name,
      upMid: v.upper && v.upper.mid,
      source: 'fav',
    })),
    hasMore: Boolean(d.has_more),
    total: (d.info && Number(d.info.media_count)) || 0,
  };
}

async function reportProgress({ aid, cid, progress }) {
  if (!isLogin() || !store.settings.reportProgress) return false;
  const csrf = store.cookies.bili_jct;
  try {
    await request('https://api.bilibili.com/x/v2/history/report', {
      method: 'POST',
      form: { aid, cid, progress: Math.floor(progress), csrf },
    });
    return true;
  } catch { return false; }
}

/* --------------------------- 登录 --------------------------- */

async function qrGenerate() {
  await ensureBuvid();
  const d = await request('https://passport.bilibili.com/x/passport-login/web/qrcode/generate', {
    query: { source: 'main-fe-header' },
  });
  const dataUrl = await QRCode.toDataURL(d.url, {
    margin: 1,
    width: 260,
    color: { dark: '#111111', light: '#ffffff' },
  });
  return { url: d.url, key: d.qrcode_key, dataUrl };
}

async function qrPoll(key) {
  const res = await fetch(
    `https://passport.bilibili.com/x/passport-login/web/qrcode/poll?qrcode_key=${encodeURIComponent(key)}&source=main-fe-header`,
    {
      headers: {
        'User-Agent': UA_WEB,
        Referer: 'https://www.bilibili.com/',
        Cookie: cookieHeader(),
      },
    }
  );
  if (typeof res.headers.getSetCookie === 'function') {
    for (const line of res.headers.getSetCookie()) absorbSetCookie(line);
  }
  const json = await res.json();
  const data = json.data || {};
  const code = data.code;
  if (code === 0) {
    // 兜底：从返回的 crossDomain url 里再捞一次
    if (!store.cookies.SESSDATA && data.url) {
      try {
        const u = new URL(data.url);
        for (const k of ['SESSDATA', 'bili_jct', 'DedeUserID', 'DedeUserID__ckMd5', 'sid']) {
          const v = u.searchParams.get(k);
          if (v) store.setCookie(k, decodeURIComponent(v));
        }
      } catch { /* ignore */ }
    }
    const me = await nav();
    return { code: 0, message: '登录成功', profile: me };
  }
  const map = {
    86101: '等待扫码',
    86090: '已扫码，请在手机上确认',
    86038: '二维码已过期',
  };
  return { code, message: map[code] || data.message || '等待中' };
}

function logout() {
  store.clearCookies();
  loginState = null;
  return { ok: true };
}


/* --------------------------- 弹幕 --------------------------- */

function hexColor(dec) {
  const n = Number(dec) || 16777215;
  return '#' + (n & 0xffffff).toString(16).padStart(6, '0');
}

/** 解析分段弹幕 protobuf（/x/v2/dm/web/seg.so）：
 *  顶层 field 1 = 弹幕元素；元素里 2 progress(ms) / 3 mode / 4 字号 / 5 颜色 / 7 文本 / 12 idStr */
function parseDanmakuSeg(buf) {
  const out = [];
  let off = 0;
  const varint = () => {
    let r = 0, s = 0, b;
    do {
      if (off >= buf.length) throw new Error('eof');
      b = buf[off++];
      r |= (b & 0x7f) << s;
      s += 7;
    } while (b & 0x80);
    return r >>> 0;
  };
  const skip = (wt) => {
    if (wt === 0) varint();
    else if (wt === 1) off += 8;
    else if (wt === 2) { const l = varint(); off += l; }
    else if (wt === 5) off += 4;
    else throw new Error('bad wire type ' + wt);
  };
  while (off < buf.length) {
    const tag = varint();
    const field = tag >>> 3;
    const wt = tag & 7;
    if (field === 1 && wt === 2) {
      const len = varint();
      const end = Math.min(buf.length, off + len);
      let p = off;
      const e = { t: 0, mode: 1, size: 25, color: '#ffffff', id: '', text: '' };
      let progress = 0, color = 16777215;
      while (p < end) {
        let t2 = 0, s2 = 0, c;
        do { c = buf[p++]; t2 |= (c & 0x7f) << s2; s2 += 7; } while (c & 0x80);
        const f2 = t2 >>> 3, w2 = t2 & 7;
        if (w2 === 0) {
          let v = 0, ss = 0, cc;
          do { cc = buf[p++]; v |= (cc & 0x7f) << ss; ss += 7; } while (cc & 0x80);
          if (f2 === 2) progress = v;
          else if (f2 === 3) e.mode = v;
          else if (f2 === 4) e.size = v;
          else if (f2 === 5) color = v;
        } else if (w2 === 2) {
          let l = 0, ss = 0, cc;
          do { cc = buf[p++]; l |= (cc & 0x7f) << ss; ss += 7; } while (cc & 0x80);
          const val = buf.slice(p, Math.min(end, p + l)).toString('utf8');
          p += l;
          if (f2 === 7) e.text = val;
          else if (f2 === 12) e.id = val;
        } else if (w2 === 1) p += 8;
        else if (w2 === 5) p += 4;
        else break;
      }
      off = end;
      e.text = e.text.trim();
      if (e.text) {
        e.t = progress / 1000;
        e.color = hexColor(color);
        out.push(e);
      }
    } else {
      skip(wt);
    }
  }
  return out;
}

async function getDanmaku(cid, aid, duration) {
  const list = [];
  let capped = false;
  try {
    const res = await fetch(`https://api.bilibili.com/x/v1/dm/list.so?oid=${cid}`, {
      headers: { 'User-Agent': UA_WEB, Referer: 'https://www.bilibili.com/' },
    });
    if (!res.ok) throw new BiliError(res.status, '弹幕拉取失败');
    const buf = Buffer.from(await res.arrayBuffer());
    let xml = '';
    for (const fn of [() => zlib.inflateRawSync(buf), () => zlib.gunzipSync(buf), () => zlib.inflateSync(buf)]) {
      try { xml = fn().toString('utf8'); break; } catch { /* 继续试 */ }
    }
    if (!xml) xml = buf.toString('utf8');

    const maxlimit = Number((xml.match(/<maxlimit>(\d+)<\/maxlimit>/) || [])[1]) || 0;
    const re = /<d p="([^"]*)"[^>]*>([\s\S]*?)<\/d>/g;
    let m;
    while ((m = re.exec(xml))) {
      const p = m[1].split(',');
      const text = m[2]
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .trim();
      if (!text) continue;
      list.push({
        t: Number(p[0]) || 0,
        mode: Number(p[1]) || 1,
        size: Number(p[2]) || 25,
        color: hexColor(p[3]),
        id: p[7] ? String(p[7]) : '',
        uid: p[6] || '',
        text,
      });
    }
    capped = list.length >= Math.max(1000, maxlimit || 0);
  } catch { /* XML 接口失败时下面用分段接口兜底 */ }

  // 弹幕多的视频 XML 最多只给 3000~3600 条（maxlimit），用 6 分钟一段的 protobuf 接口补全
  const dur = Number(duration) || 0;
  const segments = aid && dur > 0 ? Math.min(30, Math.max(1, Math.ceil(dur / 360))) : 0;
  if (aid && segments && (capped || list.length >= 1000 || !list.length)) {
    const seenId = new Set(list.map((x) => x.id).filter(Boolean));
    const seenKey = new Set(list.map((x) => `${Math.round(x.t * 1000)}|${x.mode}|${x.text}`));
    for (let start = 1; start <= segments; start += 4) {
      const batch = [];
      for (let i = start; i < start + 4 && i <= segments; i++) {
        batch.push(
          fetch(`https://api.bilibili.com/x/v2/dm/web/seg.so?type=1&oid=${cid}&pid=${aid}&segment_index=${i}`, {
            headers: { 'User-Agent': UA_WEB, Referer: 'https://www.bilibili.com/' },
            signal: AbortSignal.timeout(12000),
          })
            .then((r) => (r.ok ? r.arrayBuffer() : null))
            .then((ab) => (ab ? parseDanmakuSeg(Buffer.from(ab)) : []))
            .catch(() => [])
        );
      }
      const chunks = await Promise.all(batch);
      for (const seg of chunks) {
        for (const item of seg) {
          if (item.id && seenId.has(item.id)) continue;
          const key = `${Math.round(item.t * 1000)}|${item.mode}|${item.text}`;
          if (seenKey.has(key)) continue;
          if (item.id) seenId.add(item.id);
          seenKey.add(key);
          list.push(item);
        }
      }
    }
  }
  if (!list.length) throw new BiliError(-2, '弹幕加载失败');
  list.sort((a, b) => a.t - b.t);
  return list.slice(0, 20000);
}

/* --------------------------- 弹幕点赞 --------------------------- */

async function dmThumbup(cid, dmid, like) {
  const csrf = requireLogin();
  await request('https://api.bilibili.com/x/v2/dm/thumbup/add', {
    method: 'POST',
    form: { dmid: String(dmid), oid: String(cid), op: like ? 1 : 2, platform: 'web_player', csrf },
    headers: { Referer: `https://www.bilibili.com/video/av${cid}` },
  });
  return like;
}

async function sendDanmaku({ aid, cid, msg, progress, mode = 1, fontsize = 25, color = 16777215 }) {
  const csrf = requireLogin();
  const text = String(msg || '').trim();
  if (!text) throw new BiliError(-400, '弹幕内容不能为空');
  if (text.length > 100) throw new BiliError(-400, '弹幕最长 100 字');
  await request('https://api.bilibili.com/x/v2/dm/post', {
    method: 'POST',
    form: {
      type: 1,
      oid: cid,
      msg: text,
      aid,
      progress: Math.max(0, Math.floor(Number(progress) || 0)),
      color,
      fontsize,
      pool: 0,
      mode,
      rnd: Date.now(),
      platform: 'web',
      csrf,
    },
    headers: { Referer: `https://www.bilibili.com/video/av${aid}` },
  });
  return true;
}

/* --------------------------- 评论 --------------------------- */

async function sendComment(aid, message, root = 0, parent = 0, type = 1) {
  const csrf = requireLogin();
  const text = String(message || '').trim();
  if (!text) throw new BiliError(-400, '评论内容不能为空');
  if (text.length > 1000) throw new BiliError(-400, '评论最长 1000 字');
  const form = { type, oid: aid, message: text, plat: 1, csrf };
  if (root) { form.root = root; form.parent = parent || root; }
  const d = await request('https://api.bilibili.com/x/v2/reply/add', { method: 'POST', form });
  const rp = d && d.reply;
  return {
    rpid: rp ? (rp.rpid_str || String(rp.rpid)) : '',
    message: (rp && rp.content && rp.content.message) || text,
    emotes: mapEmotes(rp && rp.content),
    ctime: (rp && rp.ctime) || Math.floor(Date.now() / 1000),
  };
}

/** 评论里用到的 B 站官方表情：content.emote 是 { "[doge]": { text, url, ... } } */
function mapEmotes(content) {
  const em = content && content.emote;
  const out = {};
  if (em && typeof em === 'object') {
    for (const [k, v] of Object.entries(em)) {
      const url = v && /^https?:\/\//i.test(String(v.url || '')) ? https(v.url) : '';
      if (k && url) out[k] = url;
    }
  }
  return out;
}

function mapReply(r, upMid) {
  const member = r.member || {};
  return {
    rpid: r.rpid_str || String(r.rpid),
    mid: r.mid_str || String(r.mid),
    uname: member.uname || '',
    avatar: https(member.avatar || ''),
    level: (member.level_info && member.level_info.current_level) || 0,
    up: Boolean(upMid) && (member.mid_str || String(member.mid)) === String(upMid),
    message: (r.content && r.content.message) || '',
    emotes: mapEmotes(r.content),
    like: r.like || 0,
    liked: r.action === 1,
    vip: Boolean(member.vip && member.vip.vipStatus === 1),
    pics: (r.content && r.content.pictures || []).map((x) => https(x.img_src || x.imgSrc || '')).filter(Boolean),
    ctime: r.ctime || 0,
    rcount: r.rcount || 0,
    replies: (r.replies || []).map(mapSubReply),
  };
}

function mapSubReply(r) {
  const member = r.member || {};
  return {
    rpid: r.rpid_str || String(r.rpid),
    uname: member.uname || '',
    avatar: https(member.avatar || ''),
    message: (r.content && r.content.message) || '',
    emotes: mapEmotes(r.content),
    like: r.like || 0,
    liked: r.action === 1,
    vip: Boolean(member.vip && member.vip.vipStatus === 1),
    ctime: r.ctime || 0,
  };
}

async function getComments(aid, pn = 1, sort = 2, upMid = 0, type = 1) {
  const d = await request('https://api.bilibili.com/x/v2/reply', {
    query: { type, oid: aid, pn, ps: 20, sort },
  });
  return {
    page: d.page || {},
    list: (d.replies || []).map((r) => mapReply(r, upMid)),
  };
}

// 动态评论 B 站已迁到 wbi/main（旧 x/v2/reply?type=11 返回 -404 啥都木有）
async function getDynComments(oid, pn = 1) {
  const q = await wbiQuery({
    oid: String(oid), type: '17', mode: '3',
    pagination_str: JSON.stringify({ offset: pn > 1 ? String((pn - 1) * 20) : '' }),
    plat: '1', seek_rpid: '', web_location: '1315875',
  });
  const d = await request(`https://api.bilibili.com/x/v2/reply/wbi/main?${q}`);
  const list = (d.replies || []).filter((r) => r && r.rpid);
  return {
    page: { count: (d.cursor && d.cursor.all_count) || (d.cursor && d.cursor.all_count === 0 ? 0 : list.length) },
    list: list.map((r) => mapReply(r, 0)),
  };
}

async function commentLike(aid, rpid, on, type = 1) {
  const csrf = requireLogin();
  await request('https://api.bilibili.com/x/v2/reply/action', {
    method: 'POST',
    form: { type, oid: aid, rpid, action: on ? 1 : 0, csrf },
  });
  return on;
}

async function getReplies(aid, root, pn = 1) {
  const d = await request('https://api.bilibili.com/x/v2/reply/reply', {
    query: { type: 1, oid: aid, root, pn, ps: 20 },
  });
  return (d.replies || []).map(mapSubReply);
}

/** B 站官方评论表情面板（需要登录才能拿到 packages；未登录时返回空数组） */
async function getEmotePanel(business = 'reply') {
  const d = await request('https://api.bilibili.com/x/emote/user/panel/web', {
    query: { business },
  }).catch(() => null);
  const pkgs = d && Array.isArray(d.packages) ? d.packages : [];
  return pkgs
    .map((p) => ({
      id: p.id,
      name: p.text || '',
      type: p.type || 0,
      emotes: (p.emote || [])
        .filter((e) => e && e.text && /^https?:\/\//i.test(String(e.url || '')))
        .map((e) => ({
          text: String(e.text),
          url: https(e.url),
          width: Number(e.width) || 0,
          height: Number(e.height) || 0,
        })),
    }))
    .filter((p) => p.emotes.length);
}

/* --------------------------- 收藏夹 --------------------------- */

async function getFavFolders() {
  requireLogin();
  const { list } = await defaultFolderId();
  return (list || []).map((f) => ({
    id: f.id,
    name: f.title,
    count: f.media_count,
    isDefault: Number(f.attr) === 0,
  }));
}

async function favoriteTo(aid, folderId) {
  const csrf = requireLogin();
  if (!folderId) throw new BiliError(-4, '没选收藏夹');
  await request('https://api.bilibili.com/x/v3/fav/resource/deal', {
    method: 'POST',
    form: { rid: aid, type: 2, add_media_ids: folderId, del_media_ids: '', csrf },
  });
  return folderId;
}

/* --------------------------- 排行榜 --------------------------- */

async function getRanking(rid = 0) {
  const d = await request('https://api.bilibili.com/x/web-interface/ranking/v2', {
    query: { rid, type: 'all' },
  });
  return (d.list || []).map((v) => ({
    aid: v.aid,
    cid: 0,
    bvid: v.bvid,
    duration: v.duration,
    title: v.title,
    cover: https(v.pic),
    play: formatCount(v.stat && v.stat.view),
    danmaku: formatCount(v.stat && v.stat.danmaku),
    up: v.owner && v.owner.name,
    upMid: v.owner && v.owner.mid,
    tname: v.tname || '',
    source: 'rank',
  }));
}

/* --------------------------- 动态 --------------------------- */

async function getDynamics(page = 1) {
  requireLogin();
  const d = await request('https://api.bilibili.com/x/polymer/web-dynamic/v1/feed/all', {
    query: { type: 'video', page, timezone_offset: -480 },
  });
  const out = [];
  for (const it of d.items || []) {
    const major = it.modules && it.modules.module_dynamic && it.modules.module_dynamic.major;
    const arc = major && major.archive;
    if (!arc) continue;
    const author = it.modules && it.modules.module_author;
    out.push({
      aid: arc.aid,
      cid: 0,
      bvid: arc.bvid,
      duration: 0,
      title: arc.title,
      cover: https(arc.cover),
      play: formatCount(arc.stat && arc.stat.play),
      danmaku: formatCount(arc.stat && arc.stat.danmaku),
      up: (author && author.name) || '',
      upMid: (author && author.mid) || 0,
      tname: '',
      pubText: (author && author.pub_time) || '',
      source: 'dynamic',
    });
  }
  return out;
}

/* --------------------------- 直播 --------------------------- */

async function getLive(page = 1) {
  const res = await fetch(
    `https://api.live.bilibili.com/room/v1/room/get_user_recommend?page=${page}&page_size=30`,
    {
      headers: {
        'User-Agent': UA_WEB,
        Referer: 'https://live.bilibili.com/',
        Cookie: cookieHeader(),
      },
    }
  );
  const json = await res.json();
  if (json.code !== 0) throw new BiliError(json.code, json.message || '直播列表不可用');
  return (json.data || []).filter((r) => r.roomid).map((r) => ({
    roomid: r.roomid,
    title: r.title || '',
    cover: https(('system_cover' in r ? r.system_cover : '') || r.user_cover || ''),
    up: r.uname || '',
    online: r.online || 0,
    area: r.areaName || '',
    source: 'live',
  }));
}


/* --------------------------- 用户卡片（拿头像） --------------------------- */

async function getUserCard(mid) {
  const d = await request('https://api.bilibili.com/x/web-interface/card', {
    query: { mid, photo: false },
  });
  const card = d.card || {};
  return { mid, name: card.name || '', face: https(card.face) };
}

async function getMyStat(mid) {
  const d = await request('https://api.bilibili.com/x/relation/stat', { query: { vmid: mid } });
  return { following: d.following || 0, follower: d.follower || 0, dynamic: d.dynamic || 0 };
}

/* --------------------------- 追番 / 影视 --------------------------- */

async function getPgcRank(seasonType) {
  const d = await request('https://api.bilibili.com/pgc/web/rank/list', {
    query: { day: 3, season_type: seasonType },
  });
  return ((d.result && d.result.list) || []).map((v) => ({
    pgc: true,
    seasonId: v.season_id || 0,
    title: v.title || '',
    cover: https(v.cover),
    play: v.stat && v.stat.view ? formatCount(v.stat.view) : '',
    danmaku: v.stat && v.stat.danmaku ? formatCount(v.stat.danmaku) : '',
    up: v.new_ep && v.new_ep.index_show ? v.new_ep.index_show : '',
    score: v.rating && v.rating.score ? v.rating.score : '',
    link: v.link ? https(v.link) : '',
    source: 'pgc',
  }));
}

/* --------------------------- 关注列表 --------------------------- */

async function getFollowings() {
  requireLogin();
  const mid = store.cookies.DedeUserID;
  const d = await request('https://api.bilibili.com/x/relation/followings', {
    query: { vmid: mid, pn: 1, ps: 30, order: 'desc', order_type: 'attention' },
  });
  return (d.list || []).map((u) => ({
    mid: u.mid,
    name: u.uname,
    face: https(u.face),
    sign: u.sign || '',
    source: 'user',
  }));
}

/* --------------------------- 动态（综合） --------------------------- */

function parseDynamic(it) {
  const mod = it.modules || {};
  const author = mod.module_author || {};
  const dyn = mod.module_dynamic || {};
  const stat = mod.module_stat || {};
  const major = dyn.major || {};
  const archive = major.archive || null;
  const opus = major.opus || null;

  const pics = [];
  if (major.draw && Array.isArray(major.draw.items)) {
    for (const p of major.draw.items) if (p.src) pics.push(https(p.src));
  }
  if (opus && Array.isArray(opus.pics)) {
    for (const p of opus.pics) if (p.url) pics.push(https(p.url));
  }
  // 图文动态（新版 OPUS）：接口不带 features=itemOpusStyle 时会退回 MAJOR_TYPE_DRAW 且 desc 为 null，
  // 文字整段丢失。带参数后正文在 opus.title / opus.summary.text，desc 仍是空的。
  let text = (dyn.desc && dyn.desc.text) || '';
  if (!text && opus) {
    text = [opus.title, opus.summary && opus.summary.text].filter(Boolean).join('\n');
  }

  return {
    id: it.id_str || String(it.id || ''),
    type: it.type || '',
    author: {
      mid: author.mid || 0,
      name: author.name || '',
      face: https(author.face || ''),
      pubText: author.pub_time || '',
      vip: Boolean(author.vip && author.vip.vipStatus === 1),
    },
    liked: Boolean(it.modules && it.modules.module_stat && it.modules.module_stat.like && it.modules.module_stat.like.status),
    text,
    archive: archive
      ? {
          aid: archive.aid,
          bvid: archive.bvid,
          title: archive.title,
          cover: https(archive.cover),
          duration: archive.duration_text || '',
          play: archive.stat && archive.stat.play ? formatCount(archive.stat.play) : '',
          danmaku: archive.stat && archive.stat.danmaku ? formatCount(archive.stat.danmaku) : '',
        }
      : null,
    pics: pics.slice(0, 3),
    stat: {
      comment: (stat.comment && stat.comment.count) || 0,
      forward: (stat.forward && stat.forward.count) || 0,
      like: (stat.like && stat.like.count) || 0,
    },
  };
}

async function dynLike(dynamicId, like) {
  const csrf = requireLogin();
  // 现网接口是 /dyn/thumb（旧的 /dyn/thumbup 已 404），csrf 走 query，正文 JSON
  await request('https://api.bilibili.com/x/dynamic/feed/dyn/thumb', {
    method: 'POST',
    query: { csrf },
    jsonBody: { dyn_id_str: String(dynamicId), up: like ? 1 : 2, spmid: '333.1369.0.0', from_spmid: '333.999.0.0' },
  });
  return like;
}

/* --------------------------- 空间主页 --------------------------- */

function parseDurStr(t) {
  const parts = String(t || '').split(':').map(Number);
  if (!parts.length || parts.some((n) => !Number.isFinite(n))) return 0;
  return parts.reduce((a, b) => a * 60 + b, 0);
}

async function getSpaceInfo(mid) {
  // 资料接口 + 用户卡片接口并行：获赞数、投稿总数只有卡片接口才给，两个游客都能访问。
  const q = await wbiQuery({ mid: String(mid), ...WEB_ANTI });
  const [d, card] = await Promise.all([
    request(`https://api.bilibili.com/x/space/wbi/acc/info?${q}`),
    request('https://api.bilibili.com/x/web-interface/card', { query: { mid, photo: false } }).catch(() => null),
  ]);
  const c = (card && card.card) || {};
  const label = (d.vip && d.vip.label) || {};
  const official = d.official || c.Official || c.official_verify || {};
  return {
    mid: Number(mid),
    name: d.name || c.name || '',
    face: https(d.face || c.face || ''),
    sign: d.sign || c.sign || '',
    level: d.level || (c.level_info && c.level_info.current_level) || 0,
    sex: d.sex || c.sex || '',
    // 头图字段是相对路径（bfs/space/…），要补上图床域名
    banner: d.top_photo ? https('https://i0.hdslb.com/' + String(d.top_photo).replace(/^\/+/, '')) : '',
    vip: Boolean(d.vip && d.vip.status === 1),
    vipLabel: label.text || '',
    // annual_vip = 年度大会员（粉），其余为普通大会员（金）
    vipTheme: label.label_theme || '',
    vipColor: label.bg_color || '',
    official: official && (official.role === 1 || official.role === 2 || official.title)
      ? { title: official.title || official.desc || '', role: official.role || 0 }
      : null,
    pendant: (d.pendant && d.pendant.image && https(d.pendant.image)) || '',
    likes: Number(card && card.like_num) || 0,
    archiveCount: Number(card && card.archive_count) || 0,
    following: Number(card && card.attention) || 0,
    follower: Number(card && card.follower) || 0,
  };
}

async function getSpaceStat(mid) {
  const d = await request('https://api.bilibili.com/x/relation/stat', { query: { vmid: mid } });
  return { following: d.following || 0, follower: d.follower || 0 };
}

async function getRelation(mid) {
  const d = await request('https://api.bilibili.com/x/relation', { query: { fid: mid } });
  return { following: d.attribute === 2 || d.attribute === 6 };
}

async function modifyFollow(mid, on) {
  const csrf = requireLogin();
  await request('https://api.bilibili.com/x/relation/modify', {
    method: 'POST',
    form: { fid: mid, act: on ? 1 : 2, re_src: 11, csrf },
  });
  return on;
}

function mapSpaceVideo(v, mid) {
  return {
    aid: v.aid,
    bvid: v.bvid || '',
    title: v.title || '',
    cover: https(v.pic || ''),
    play: v.play != null ? formatCount(v.play) : (v.stat && v.stat.view != null ? formatCount(v.stat.view) : ''),
    danmaku: v.video_review != null ? formatCount(v.video_review) : (v.stat && v.stat.danmaku != null ? formatCount(v.stat.danmaku) : ''),
    duration: v.duration != null ? Number(v.duration) : parseDurStr(v.length),
    pubdate: Number(v.created || v.pubdate || 0),
    up: v.author || '',
    upMid: Number(mid),
    tname: v.type || '',
    source: 'space',
  };
}

/** 投稿列表。opts: { order: 'pubdate'|'click'|'stow', keyword, tid }
 *  游客访问这个接口可能被 B 站风控（-352 / 412），调用方要准备好兜底。 */
async function getSpaceVideos(mid, pn = 1, opts = {}) {
  const order = opts.order === 'click' || opts.order === 'stow' ? opts.order : 'pubdate';
  const q = await wbiQuery({
    mid: String(mid), pn: String(pn), ps: '30', order, tid: String(opts.tid || 0),
    ...(opts.keyword ? { keyword: String(opts.keyword) } : {}),
    ...WEB_ANTI,
  });
  const d = await request(`https://api.bilibili.com/x/space/wbi/arc/search?${q}`);
  const list = (((d.list || {}).vlist) || []).map((v) => mapSpaceVideo(v, mid));
  const count = (d.page && d.page.count) || 0;
  return { list, count, hasMore: pn * 30 < count };
}

/** 合集与系列列表。 */
async function getSpaceSeasons(mid, pn = 1) {
  const d = await request('https://api.bilibili.com/x/polymer/web-space/seasons_series_list', {
    query: { mid, page_num: pn, page_size: 20 },
  });
  const il = d.items_lists || {};
  const mapOne = (s, kind) => ({
    kind,
    // 合集的编号在 meta 里，系列的编号在外层
    seasonId: Number((s.meta && s.meta.season_id) || s.season_id || s.series_id || 0),
    title: (s.meta && s.meta.name) || s.meta_name || '',
    name: (s.meta && s.meta.title) || s.name || '',
    cover: https(((s.meta && s.meta.cover) || s.cover) || ''),
    desc: (s.meta && s.meta.description) || s.description || '',
    total: Number((s.meta && s.meta.total) || s.total || 0),
    ptime: Number((s.meta && s.meta.ptime) || s.ptime || 0),
    recent: (s.archives || []).map((v) => mapSpaceVideo(v, mid)),
  });
  const seasons = (il.seasons_list || []).map((s) => mapOne(s, 'season'));
  const series = (il.series_list || []).map((s) => mapOne(s, 'series'));
  // 接口把合集和系列分两页交替返回，这里按原始顺序合并后统一分页
  const page = il.page || {};
  return {
    list: [...seasons, ...series],
    total: Number(page.total) || 0,
    hasMore: pn * 20 < Number(page.total) || 0,
  };
}

/** 某个合集/系列里的视频列表。 */
async function getSeasonArchives(mid, seasonId, pn = 1, ps = 30) {
  const d = await request('https://api.bilibili.com/x/polymer/web-space/seasons_archives_list', {
    query: { mid, season_id: seasonId, sort_reverse: false, page_num: pn, page_size: ps },
  });
  const list = (d.archives || []).map((v) => mapSpaceVideo(v, mid));
  const page = d.page || {};
  return { list, total: Number(page.total) || list.length, hasMore: pn * ps < Number(page.total || 0) };
}

async function getSpaceDynamic(mid, offset = '') {
  if (!mid) return { list: [], offset: '' };
  const d = await request('https://api.bilibili.com/x/polymer/web-dynamic/v1/feed/space', {
    query: { host_mid: mid, offset, timezone_offset: -480, features: 'itemOpusStyle' },
  });
  return {
    list: (d.items || []).map(parseDynamic),
    offset: d.offset || '',
    hasMore: Boolean(d.has_more),
  };
}

async function getDynamicFeed(type = 'all', page = 1) {
  requireLogin();
  const d = await request('https://api.bilibili.com/x/polymer/web-dynamic/v1/feed/all', {
    query: { type, page, timezone_offset: -480, features: 'itemOpusStyle' },
  });
  return (d.items || []).map(parseDynamic);
}


/* --------------------------- 消息 --------------------------- */

function mapMsgUser(u) {
  if (!u) return { mid: 0, name: '', face: '' };
  return {
    mid: u.mid || 0,
    name: u.nickname || u.uname || '',
    face: https(u.avatar || u.face || ''),
  };
}

async function getMsgReply() {
  requireLogin();
  const d = await request('https://api.bilibili.com/x/msgfeed/reply', {
    query: { platform: 'web', build: 0, mobi_app: 'web' },
  });
  return (d.items || []).map((it) => ({
    id: it.id,
    user: mapMsgUser(it.user),
    title: it.title || '',
    content: (it.item && it.item.source_content) || it.reply_content || '',
    time: it.reply_time || it.ctime || '',
    cover: https(it.item && it.item.cover),
    uri: (it.item && it.item.uri) || '',
    count: it.count || 0,
    liked: Boolean(it.user && it.user.liked),
  }));
}

async function getMsgAt() {
  requireLogin();
  const d = await request('https://api.bilibili.com/x/msgfeed/at', {
    query: { platform: 'web', build: 0, mobi_app: 'web' },
  });
  return (d.items || []).map((it) => ({
    id: it.id,
    user: mapMsgUser(it.user),
    title: it.title || '',
    content: (it.item && it.item.source_content) || '',
    time: it.at_time || it.ctime || '',
    cover: https(it.item && it.item.cover),
    uri: (it.item && it.item.uri) || '',
  }));
}

async function getMsgLike() {
  requireLogin();
  const d = await request('https://api.bilibili.com/x/msgfeed/like', {
    query: { platform: 'web', build: 0, mobi_app: 'web' },
  });
  return (d.items || []).map((it) => {
    const users = (it.users || []).map(mapMsgUser);
    return {
      id: it.id,
      users,
      title: it.title || '',
      content: (it.item && it.item.source_content) || '',
      time: it.like_time || it.ctime || '',
      cover: https(it.item && it.item.cover),
      uri: (it.item && it.item.uri) || '',
      total: it.counts || it.total || 0,
    };
  });
}

async function getMsgSessions() {
  requireLogin();
  const res = await fetch(
    'https://api.vc.bilibili.com/session_svr/v1/session_svr/get_sessions?session_type=1&group_id=0&build=0&mobi_app=web&platform=web',
    { headers: { 'User-Agent': UA_WEB, Referer: 'https://message.bilibili.com/', Cookie: cookieHeader() } }
  );
  const json = await res.json();
  if (json.code !== 0) throw new BiliError(json.code, json.message || '会话列表不可用');
  return (json.data.session_list || []).map((s2) => ({
    id: s2.talker_id,
    mid: s2.talker_id,
    name: '',
    face: '',
    text: (s2.last_msg && s2.last_msg.content) || '',
    time: s2.session_ts || 0,
    unread: s2.unread_count || 0,
  }));
}

module.exports = {
  BiliError,
  init: async () => { await ensureBuvid(); },
  // 调试用：暴露内部请求与 WBI 签名，供脚本探测接口字段
  _raw: request,
  _wbi: wbiQuery,
  nav,
  isLogin,
  getFeed,
  getPopular,
  getRelated,
  search,
  searchSuggest,
  searchUpCard,
  getPlayUrl,
  getView,
  extractBiliId,
  looksLikeBiliLink,
  resolveBiliLink,
  getUpInfo,
  getOnline,
  getHotword,
  getDanmaku,
  sendDanmaku,
  dmThumbup,
  getComments,
  getDynComments,
  getReplies,
  getEmotePanel,
  sendComment,
  commentLike,
  getFavFolders,
  favoriteTo,
  getRanking,
  getDynamics,
  getDynamicFeed,
  getSpaceDynamic,
  getSpaceInfo,
  getRelation,
  modifyFollow,
  getSpaceStat,
  getSpaceVideos,
  getSpaceSeasons,
  getSeasonArchives,
  dynLike,
  getUserCard,
  getMyStat,
  getPgcRank,
  getFollowings,
  getLive,
  getMsgReply,
  getMsgAt,
  getMsgLike,
  getMsgSessions,
  follow,
  like,
  coin,
  hasLiked,
  favorite,
  unfavorite,
  isFaved,
  addToView,
  getToView,
  getHistory,
  getFavorites,
  reportProgress,
  qrGenerate,
  qrPoll,
  logout,
};
