// 接口可行性验证脚本（临时）
const UA_APP = 'Mozilla/5.0 BiliDroid/7.64.0 (bbcallen@gmail.com) os/android';
const UA_WEB = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';

async function j(url, headers = {}) {
  const res = await fetch(url, { headers });
  const txt = await res.text();
  try { return { status: res.status, body: JSON.parse(txt) }; }
  catch { return { status: res.status, body: txt.slice(0, 300) }; }
}

function feedUrl(extra = '') {
  const q = new URLSearchParams({
    build: '7640200', mobi_app: 'android', platform: 'android',
    fnval: '272', fnver: '1', fourk: '1', login_event: '1',
    network: 'wifi', video_mode: '1', s_locale: 'zh_CN',
    ...Object.fromEntries(new URLSearchParams(extra).entries()),
  });
  return 'https://app.bilibili.com/x/v2/feed/index?' + q.toString();
}

(async () => {
  const a = await j(feedUrl(), { 'User-Agent': UA_APP });
  const aid = a.body?.data?.items?.map(i => i.player_args?.aid).slice(0, 4);
  console.log('feed#1', a.status, a.body.code, 'items', a.body?.data?.items?.length, aid);

  const b = await j(feedUrl('idx=2&pull=1'), { 'User-Agent': UA_APP });
  console.log('feed#2(idx=2)', b.status, b.body.code, 'items', b.body?.data?.items?.length,
    b.body?.data?.items?.map(i => i.player_args?.aid).slice(0, 4));

  const c = await j(feedUrl('idx=6&pull=1'), { 'User-Agent': UA_APP });
  console.log('feed#3(idx=6)', c.status, c.body.code, 'items', c.body?.data?.items?.length,
    c.body?.data?.items?.map(i => i.player_args?.aid).slice(0, 4));

  const pop = await j('https://api.bilibili.com/x/web-interface/popular?pn=1&ps=20', { 'User-Agent': UA_WEB, Referer: 'https://www.bilibili.com/' });
  console.log('popular', pop.status, pop.body.code, pop.body?.data?.list?.length);

  const srch = await j('https://api.bilibili.com/x/web-interface/search/type?search_type=video&keyword=' + encodeURIComponent('手机算法') + '&page=1', { 'User-Agent': UA_WEB, Referer: 'https://www.bilibili.com/' });
  console.log('search(old api)', srch.status, srch.body.code, srch.body?.data?.result?.length ?? srch.body?.message);

  // 未登录状态下的收藏/稍后再看
  const tv = await j('https://api.bilibili.com/x/v2/history/toview', { 'User-Agent': UA_WEB, Referer: 'https://www.bilibili.com/' });
  console.log('toview(guest)', tv.status, tv.body.code, tv.body.message);
})();
