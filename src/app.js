(() => {
  'use strict';

  const $ = (s, root = document) => root.querySelector(s);
  const $$ = (s, root = document) => Array.from(root.querySelectorAll(s));

  const VIEWS = {
    recommend: '推荐', popular: '热门', bangumi: '追番', movie: '影视', live: '直播',
    dynamic: '动态', mine: '我的', search: '搜索', toview: '稍后再看', history: '历史', fav: '收藏',
  };

  const QUALITY_NAME = {
    127: '8K', 126: '杜比视界', 125: 'HDR', 120: '4K', 116: '1080P60', 112: '1080P+',
    80: '1080P', 74: '720P60', 64: '720P', 32: '480P', 16: '360P',
  };

  const state = {
    view: 'recommend',
    lists: { recommend: [], popular: [], bangumi: [], movie: [], live: [], search: [], toview: [], history: [], fav: [] },
    cursor: { recommend: 1, popular: 1, search: 1 },
    keyword: '',
    loading: false,
    exhausted: {},
    emptyStreak: {},
    settings: {},
    profile: null,
    hotwords: [],
    loginPolling: null,
    fullscreen: false,
  };

  const P = {
    open: false,
    list: [],
    index: 0,
    busy: false,
    cache: new Map(),
    views: new Map(),
    lastReport: 0,
    lastSwitch: 0,
    wheelAcc: 0,
    relFor: 0,
    endFor: 0,
  };

  /* ---------------------------- 元素 ---------------------------- */

  const els = {
    nav: $('#nav'),
    tabs: $('#tabs'),
    grid: $('#grid'),
    empty: $('#empty'),
    loader: $('#loader'),
    content: $('#content'),
    searchInput: $('#searchInput'),
    accountBtn: $('#accountBtn'),
    accountAvatar: $('#accountAvatar'),
    accountPlaceholder: $('#accountPlaceholder'),
    player: $('#player'),
    playerBg: $('#playerBg'),
    watching: $('#vpWatching'),
    watchingText: $('#vpWatchingText'),
    relList: $('#relList'),
    cmtList: $('#cmtList'),
    cmtLoading: $('#cmtLoading'),
    cmtMore: $('#cmtMore'),
    favList: $('#favList'),
    favModal: $('#favModal'),
    endRel: $('#endRel'),
    end: $('#vpEnd'),
    switchCtl: $('#switchCtl'),
    toast: $('#toast'),
    stages: $('#stages'),
    side: $('.vp-side'),
    sideBody: $('.vp-side-body'),
  };

  const stages = $$('.vp-stage').map((el) => ({
    el,
    poster: $('.vp-poster', el),
    video: $('video', el),
    audio: $('audio', el),
    spinner: $('.vp-spinner', el),
    err: $('.vp-err', el),
    layer: $('.dm-layer', el),
    dm: null,
    item: null,
    gen: 0,
    mode: 'dash',
  }));
  let active = 0;
  let switchCleanup = null;

  /* ---------------------------- watch progress (local, 30 days) ---------------------------- */
  const PROGRESS_TTL = 30 * 24 * 60 * 60 * 1000;
  const watchProgress = Object.create(null);
  let lastLocalSaveAt = 0;

  function progressKey(item) {
    if (!item) return '';
    if (item.bvid) return String(item.bvid);
    return item.aid ? 'aid' + item.aid : '';
  }

  function getResumeTime(item) {
    const key = progressKey(item);
    if (!key) return 0;
    const e = watchProgress[key];
    if (!e) return 0;
    if (!e.at || Date.now() - e.at > PROGRESS_TTL) {
      delete watchProgress[key];
      return 0;
    }
    const t = Number(e.t) || 0;
    const d = Number(item.duration) || Number(e.d) || 0;
    if (t < 3) return 0;
    if (d > 0 && (d - t <= 4 || t / d >= 0.98)) return 0;
    return t;
  }

  function rememberWatchProgress(stage) {
    const s = stage || currentStage();
    const item = s && s.item;
    if (!item || !s.video) return;
    const key = progressKey(item);
    if (!key) return;
    const t = Number(s.video.currentTime) || 0;
    if (!Number.isFinite(t) || t < 3) return;
    const d = Number(s.video.duration) || Number(item.duration) || 0;
    const nearEnd = d > 0 && (d - t <= 3 || t / d >= 0.98);
    if (nearEnd) {
      delete watchProgress[key];
      if (window.bili.removeWatchProgress) window.bili.removeWatchProgress(key).catch(() => {});
      return;
    }
    watchProgress[key] = { t: Math.round(t * 10) / 10, d: d ? Math.round(d * 10) / 10 : 0, at: Date.now() };
    if (window.bili.setWatchProgress) window.bili.setWatchProgress(key, t, d).catch(() => {});
  }

  function forgetWatchProgress(item) {
    const key = progressKey(item);
    if (!key) return;
    delete watchProgress[key];
    if (window.bili.removeWatchProgress) window.bili.removeWatchProgress(key).catch(() => {});
  }

  /* ---------------------------- 工具 ---------------------------- */

  function call(fn, ...args) {
    return fn(...args).then((r) => {
      if (!r || r.ok !== true) throw (r && r.error) || { code: -1, message: '未知错误' };
      return r.data;
    });
  }

  let toastTimer = null;
  /** 弹窗关闭：先播淡出，再真正隐藏 */
  function hideModal(el) {
    if (!el || el.hidden) return;
    el.classList.add('closing');
    setTimeout(() => {
      el.hidden = true;
      el.classList.remove('closing');
    }, 190);
  }

  function toast(msg, ms = 2000, anchor) {
    const el = els.toast;
    el.textContent = msg;
    el.hidden = false;
    if (anchor && anchor.getBoundingClientRect) {
      const r = anchor.getBoundingClientRect();
      el.style.left = Math.round(r.left + r.width / 2) + 'px';
      el.style.top = Math.max(8, Math.round(r.top - 46)) + 'px';
      el.style.bottom = 'auto';
      el.style.transform = 'translateX(-50%)';
    } else {
      el.style.left = '';
      el.style.top = '';
      el.style.bottom = '';
      el.style.transform = '';
    }
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, ms);
  }

  /** 把设置页原生 select 换成带 Mica 毛玻璃的自定义下拉 */
  function enhanceSelects() {
    const arrowSvg = '<svg viewBox="0 0 24 24" width="14" height="14"><path d="m6.5 9.5 5.5 5.5 5.5-5.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    const closeAll = () => {
      $$('.sel-menu').forEach((m) => { m.hidden = true; });
      $$('.sel-btn').forEach((b) => { b.classList.remove('open'); });
    };
    $$('.set-row select').forEach((sel) => {
      if (sel.dataset.enhanced) return;
      sel.dataset.enhanced = '1';
      const wrap = document.createElement('div');
      wrap.className = 'sel-wrap';
      sel.parentNode.insertBefore(wrap, sel);
      wrap.appendChild(sel);
      sel.style.display = 'none';

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sel-btn';
      const label = document.createElement('span');
      label.className = 'sel-label';
      label.textContent = (sel.options[sel.selectedIndex] || {}).textContent || '';
      // 程序化改 select.value 不会触发 change，靠它手动刷新按钮文字
      sel.__syncLabel = () => { label.textContent = (sel.options[sel.selectedIndex] || {}).textContent || ''; };
      const arrow = document.createElement('span');
      arrow.className = 'sel-arrow';
      arrow.innerHTML = arrowSvg;
      btn.append(label, arrow);
      wrap.appendChild(btn);

      const menu = document.createElement('div');
      menu.className = 'sel-menu';
      menu.hidden = true;
      document.body.appendChild(menu);

      const render = () => {
        menu.replaceChildren();
        [...sel.options].forEach((o) => {
          const it = document.createElement('button');
          it.type = 'button';
          it.className = 'sel-opt' + (o.value === sel.value ? ' active' : '');
          it.textContent = o.textContent;
          it.onclick = (e) => {
            e.stopPropagation();
            sel.value = o.value;
            label.textContent = o.textContent;
            sel.dispatchEvent(new Event('change', { bubbles: true }));
            closeAll();
          };
          menu.appendChild(it);
        });
      };

      btn.onclick = (e) => {
        e.stopPropagation();
        const wasOpen = !menu.hidden;
        closeAll();
        if (wasOpen) return;
        render();
        const r = btn.getBoundingClientRect();
        menu.style.left = r.left + 'px';
        menu.style.top = (r.bottom + 6) + 'px';
        menu.style.width = r.width + 'px';
        menu.hidden = false;
        btn.classList.add('open');
      };

      sel.addEventListener('change', () => {
        label.textContent = (sel.options[sel.selectedIndex] || {}).textContent || '';
      });
    });
    document.addEventListener('click', closeAll);
    window.addEventListener('resize', closeAll);
  }

  function setText(sel, text) {
    $$(sel).forEach((el) => { el.textContent = text; });
  }

  function fmtDur(sec) {
    sec = Math.max(0, Math.floor(Number(sec) || 0));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  function fmtNum(n) {
    n = Number(n) || 0;
    if (n >= 100000000) return (n / 100000000).toFixed(1).replace(/\.0$/, '') + '亿';
    if (n >= 10000) return (n / 10000).toFixed(1).replace(/\.0$/, '') + '万';
    return String(n);
  }

  function fmtDate(ts) {
    if (!ts) return '';
    const d = new Date(ts * 1000);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  /** 列表封面统一走 B 站图片服务缩略图（480 宽 webp）：
   *  hdslb 原图单张可达 1MB、慢的时候一张要 5~20 秒，是历史/收藏卡片加载慢的主因；
   *  缩略图只有 10~40KB，实测整批从 20s+ 降到 1s 左右。已带 @ 后缀或非 hdslb 的原样返回。 */
  function coverUrl(url) {
    const s = String(url || '');
    if (!s) return '';
    if (!/hdslb\.com\//.test(s)) return s;
    if (s.includes('@') || s.includes('?')) return s;
    return s + '@480w_270h_1c.webp';
  }

  function isLoginError(e) {
    return e && (e.code === -101 || e.code === -111 || /未登录/.test(e.message || ''));
  }

  function needLogin(e) {
    if (isLoginError(e)) {
      toast('先扫码登录才能用这个');
      openLogin();
      return true;
    }
    return false;
  }

  function avatarColor(name) {
    let h = 0;
    const s = String(name || '?');
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
    return `hsl(${h}, 52%, 48%)`;
  }

  /* ---------------------------- B 站官方表情包 ---------------------------- */

  let emojiPackages = null; // [{ id, name, emotes: [{ text, url }] }]
  let emojiPackagesPromise = null;
  let emojiMap = null; // token -> url（全局，供评论与弹幕里的 [表情] 使用）
  let emojiActivePkg = 0;
  let emojiTargetInput = null;

  async function loadEmojiPackages() {
    if (emojiPackages && emojiPackages.length) return emojiPackages;
    if (emojiPackagesPromise) return emojiPackagesPromise;
    emojiPackagesPromise = call(window.bili.emotePanel)
      .then((list) => {
        emojiPackages = Array.isArray(list) ? list : [];
        emojiMap = {};
        for (const p of emojiPackages) {
          for (const e of (p.emotes || [])) {
            if (e.text && e.url && !emojiMap[e.text]) emojiMap[e.text] = e.url;
          }
        }
        return emojiPackages;
      })
      .catch(() => {
        emojiPackages = emojiPackages || [];
        return emojiPackages;
      })
      .finally(() => { emojiPackagesPromise = null; });
    return emojiPackagesPromise;
  }

  function getEmojiMap() {
    return emojiMap && Object.keys(emojiMap).length ? emojiMap : null;
  }

  /** 把文本里的 [表情名] 换成官方表情图；没有匹配时保持纯文本 */
  function appendEmoteText(el, text, emotes, cls = 'cmt-emoji') {
    const s = String(text || '');
    const map = Object.assign({}, getEmojiMap() || {}, emotes || {});
    if (!s || s.indexOf('[') < 0 || !Object.keys(map).length) {
      el.textContent = s;
      return;
    }
    const re = /\[[^\[\]\n]{1,24}\]/g;
    let m;
    let last = 0;
    let frag = null;
    while ((m = re.exec(s))) {
      const url = map[m[0]];
      if (!url) continue;
      if (!frag) frag = document.createDocumentFragment();
      if (m.index > last) frag.appendChild(document.createTextNode(s.slice(last, m.index)));
      const img = document.createElement('img');
      img.className = cls;
      img.src = url;
      img.alt = m[0];
      img.title = m[0];
      img.loading = 'lazy';
      img.referrerPolicy = 'no-referrer';
      frag.appendChild(img);
      last = m.index + m[0].length;
    }
    if (!frag) {
      el.textContent = s;
      return;
    }
    if (last < s.length) frag.appendChild(document.createTextNode(s.slice(last)));
    el.replaceChildren(frag);
  }

  function closeEmojiPanel() {
    const panel = $('#emojiPanel');
    if (panel) panel.hidden = true;
    emojiTargetInput = null;
  }

  function positionEmojiPanel(btn) {
    const panel = $('#emojiPanel');
    if (!panel || !btn) return;
    const r = btn.getBoundingClientRect();
    const w = panel.offsetWidth || 348;
    const h = panel.offsetHeight || 296;
    let left = r.left;
    if (left + w > innerWidth - 10) left = innerWidth - w - 10;
    if (left < 10) left = 10;
    let top = r.top - h - 8;
    if (top < 10) top = Math.min(innerHeight - h - 10, r.bottom + 8);
    panel.style.left = Math.round(left) + 'px';
    panel.style.top = Math.round(top) + 'px';
  }

  function renderEmojiTabs() {
    const tabs = $('#emojiTabs');
    if (!tabs) return;
    tabs.replaceChildren();
    if (!emojiPackages || !emojiPackages.length) return;
    if (emojiActivePkg >= emojiPackages.length) emojiActivePkg = 0;
    emojiPackages.forEach((p, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'emoji-tab' + (i === emojiActivePkg ? ' active' : '');
      b.textContent = p.name || `表情 ${i + 1}`;
      b.onclick = (ev) => {
        ev.stopPropagation();
        emojiActivePkg = i;
        renderEmojiTabs();
        renderEmojiGrid();
      };
      tabs.appendChild(b);
    });
  }

  function renderEmojiGrid() {
    const grid = $('#emojiGrid');
    if (!grid) return;
    grid.replaceChildren();
    const pkg = emojiPackages && emojiPackages[emojiActivePkg];
    if (!pkg || !pkg.emotes || !pkg.emotes.length) {
      const tip = document.createElement('div');
      tip.className = 'emoji-tip';
      tip.textContent = emojiPackages && emojiPackages.length ? '这个表情包是空的' : '登录后可加载 B 站官方表情';
      grid.appendChild(tip);
      return;
    }
    for (const e of pkg.emotes) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'emoji-item';
      b.title = e.text;
      const img = document.createElement('img');
      img.src = e.url;
      img.alt = e.text;
      img.loading = 'lazy';
      img.referrerPolicy = 'no-referrer';
      b.appendChild(img);
      b.onclick = (ev) => {
        ev.stopPropagation();
        insertEmoji(e.text);
      };
      grid.appendChild(b);
    }
  }

  function insertEmoji(token) {
    const input = emojiTargetInput;
    if (!input) return;
    const start = input.selectionStart == null ? input.value.length : input.selectionStart;
    const end = input.selectionEnd == null ? start : input.selectionEnd;
    input.value = input.value.slice(0, start) + token + input.value.slice(end);
    const pos = start + token.length;
    input.setSelectionRange(pos, pos);
    input.focus();
  }

  async function openEmojiPanel(btn, input) {
    const panel = $('#emojiPanel');
    if (!panel) return;
    emojiTargetInput = input;
    panel.hidden = false;
    panel.style.left = '0px';
    panel.style.top = '0px';
    if (!emojiPackages || !emojiPackages.length) {
      $('#emojiTabs').replaceChildren();
      const grid = $('#emojiGrid');
      const tip = document.createElement('div');
      tip.className = 'emoji-tip';
      tip.textContent = '加载表情中…';
      grid.replaceChildren(tip);
      await loadEmojiPackages();
      if (panel.hidden) return;
    }
    renderEmojiTabs();
    renderEmojiGrid();
    positionEmojiPanel(btn);
  }

  /* ---------------------------- Mica 强度 ---------------------------- */

  /** 把「壁纸透出强度」(0-100) 换算成遮罩浓度写进 --mica-veil。
   *  强度 0 → 遮罩 .72（几乎看不见壁纸）；100 → .06（壁纸铺满）。
   *  注意：遮罩只是第二层，材质本身选 Mica Alt（强着色）才是「看得出来」的关键。 */
  function applyMicaStrength() {
    const raw = Number(state.settings.micaStrength);
    const s = Math.max(0, Math.min(100, Number.isFinite(raw) ? raw : 80));
    const veil = 0.72 - (s / 100) * 0.66;
    document.documentElement.style.setProperty('--mica-veil', veil.toFixed(3));
    // 亚克力是实时模糊，壁纸细节更丰富，文字需要更强的局部衬底
    document.body.classList.toggle('mica-acrylic', state.settings.micaMode === 'acrylic');
  }

  /* ---------------------------- 账号 ---------------------------- */

  async function refreshAccount() {
    let expired = false;
    try {
      const me = await call(window.bili.nav);
      state.profile = me.isLogin ? me : null;
      expired = Boolean(me.expired);
    } catch {
      state.profile = null;
    }
    if (expired) setTimeout(() => toast('登录已过期，重新扫码登录后才能点赞/发弹幕/发评论', 4200), 1200);
    const me = state.profile;
    if (me) {
      els.accountAvatar.src = me.face || '';
      els.accountAvatar.hidden = !me.face;
      els.accountPlaceholder.hidden = Boolean(me.face);
      els.accountBtn.title = me.uname || '';
    } else {
      els.accountAvatar.hidden = true;
      els.accountPlaceholder.hidden = false;
      els.accountBtn.title = '登录';
    }
    // 登录态确定后：有账号就后台预取历史/稍后再看；退登/失效就清掉缓存
    if (state.profile) prefetchMineLists();
    else clearMineLists();
  }


  /* ---------------------------- 头像懒加载 ---------------------------- */

  const avatarCache = new Map();
  const avatarQueue = [];
  let avatarBusy = 0;

  function setAvatar(el, url) {
    if (!url || !el.isConnected) return;
    el.replaceChildren();
    const img = document.createElement('img');
    img.src = url;
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    el.appendChild(img);
  }

  function pumpAvatar() {
    while (avatarBusy < 4 && avatarQueue.length) {
      const job = avatarQueue.shift();
      if (!job.el.isConnected) continue;
      avatarBusy += 1;
      call(window.bili.userCard, job.mid)
        .then((c) => {
          if (c && c.face) {
            avatarCache.set(job.mid, c.face);
            setAvatar(job.el, c.face);
          }
        })
        .catch(() => {})
        .finally(() => { avatarBusy -= 1; pumpAvatar(); });
    }
  }

  const avatarObs = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      avatarObs.unobserve(e.target);
      const mid = Number(e.target.dataset.mid) || 0;
      if (!mid) return;
      if (avatarCache.has(mid)) setAvatar(e.target, avatarCache.get(mid));
      else { avatarQueue.push({ el: e.target, mid }); pumpAvatar(); }
    });
  }, { rootMargin: '240px' });

  /* ---------------------------- 列表 ---------------------------- */

  async function loadList(view, reset = false) {
    if (state.loading) return;
    state.loading = true;
    els.loader.hidden = false;

    try {
      let data = [];
      if (view === 'recommend') {
        if (reset) { state.cursor.recommend = 1; state.lists.recommend = []; state.exhausted.recommend = false; }
        data = await call(window.bili.feed, state.cursor.recommend);
        state.cursor.recommend += 1;
      } else if (view === 'popular') {
        if (reset) { state.cursor.popular = 1; state.lists.popular = []; state.exhausted.popular = false; }
        data = await call(window.bili.popular, state.cursor.popular);
        state.cursor.popular += 1;
      } else if (view === 'search') {
        if (!state.keyword) data = [];
        else {
          if (reset) {
            state.cursor.search = 1; state.lists.search = []; state.exhausted.search = false;
            // UP 主卡片和视频结果并行加载，卡片慢不影响结果出来
            loadUpCard(state.keyword);
          }
          data = await call(window.bili.search, state.keyword, state.cursor.search);
          state.cursor.search += 1;
          if (!data.length) state.exhausted.search = true;
        }
      } else if (view === 'bangumi') {
        data = await call(window.bili.pgcRank, 1);
        state.exhausted.bangumi = true;
      } else if (view === 'movie') {
        data = await call(window.bili.pgcRank, 2);
        state.exhausted.movie = true;
      } else if (view === 'toview') {
        data = await call(window.bili.toview);
        state.exhausted.toview = true;
      } else if (view === 'history') {
        data = await call(window.bili.history);
        state.exhausted.history = true;
      } else if (view === 'fav') {
        const r = await call(window.bili.favorites);
        data = (r && r.list) || [];
        state.exhausted.fav = true;
      }

      if (reset) state.emptyStreak[view] = 0;
      const keyOf = (x) => x.aid || x.roomid || 0;
      const seen = new Set(state.lists[view].map(keyOf));
      const fresh = data.filter((x) => x && keyOf(x) && !seen.has(keyOf(x)));
      state.lists[view] = state.lists[view].concat(fresh);
      // 单次空页/全是重复页不再直接判「到底了」（偶发空包会让首页停在第一页，又因为内容没撑满无法滚动触发加载）。
      // 推荐/热门要连续 3 次拿不到新卡才标记 exhausted；搜索沿用接口直接判定的逻辑。
      if (view === 'recommend' || view === 'popular') {
        if (fresh.length) state.emptyStreak[view] = 0;
        else {
          state.emptyStreak[view] = (state.emptyStreak[view] || 0) + 1;
          if (state.emptyStreak[view] >= 3) { state.exhausted[view] = true; state.emptyStreak[view] = 0; }
        }
      } else if (!data.length && (state.cursor[view] || 0) > 2) {
        state.exhausted[view] = true;
      }

      if (view === state.view) {
        if (reset || !fresh.length || state.lists[view].length === fresh.length) {
          renderGrid(view, !state.lists[view].length);
        } else {
          appendCards(fresh, state.lists[view].length - fresh.length);
        }
      }
    } catch (e) {
      console.log('[list] error', view, e && e.code, e && e.message);
      if (needLogin(e)) renderEmpty(view, true);
      else {
        toast(e.message || '加载失败');
        if (view === state.view) renderGrid(view, !state.lists[view].length);
      }
    } finally {
      state.loading = false;
      els.loader.hidden = true;
    }
  }

  function renderEmpty(view, needAuth) {
    els.grid.replaceChildren();
    els.empty.hidden = false;
    els.empty.replaceChildren();
    const p = document.createElement('div');
    if (needAuth) {
      p.innerHTML = '这个列表要登录才能看<br><strong id="emptyLogin">点这里扫码登录</strong>';
      els.empty.appendChild(p);
      const btn = $('#emptyLogin');
      if (btn) btn.onclick = openLogin;
    } else if (view === 'search') {
      p.textContent = '在上面输入关键词，回车搜索';
      els.empty.appendChild(p);
    } else {
      p.textContent = '这里还空着';
      els.empty.appendChild(p);
    }
  }

  function renderGrid(view, showEmpty) {
    const list = state.lists[view];
    els.grid.classList.remove('search-mode');
    els.grid.replaceChildren();
    if (!list.length) {
      if (showEmpty !== false) renderEmpty(view, false);
      else els.empty.hidden = true;
      return;
    }
    els.empty.hidden = true;
    // 同步插入：延迟到 rAF 曾导致调试钩子点空、封面图层偶发不合成
    const frag = document.createDocumentFragment();
    list.forEach((item, i) => frag.appendChild(makeCard(item, i, list)));
    els.grid.replaceChildren(frag);
  }

  function appendCards(items, startIndex) {
    const frag = document.createDocumentFragment();
    const list = state.lists[state.view];
    items.forEach((item, i) => frag.appendChild(makeCard(item, startIndex + i, list)));
    els.grid.appendChild(frag);
  }

  let fillTimer = 0;
  /** 首屏 / 窗口放大后内容没撑满时继续翻页，直到铺满或真的没有更多。
   *  没拿到新卡（空包/网络抖动）会等 900ms 重试（最多 2 次），不再一次就停死。 */
  async function ensureFilled(view, depth = 0) {
    if (view !== state.view || depth > 6) return;
    if (els.content.hidden || state.exhausted[view] || state.loading) return;
    if (view === 'toview' || view === 'history' || view === 'fav' || view === 'rank' || view === 'dynamic') return;
    const c = els.content;
    if (!c || c.scrollHeight > c.clientHeight + 80) return;
    const before = state.lists[view].length;
    await loadList(view);
    if (view !== state.view) return;
    if (c.scrollHeight > c.clientHeight + 80 || state.exhausted[view]) return;
    if (state.lists[view].length > before) { await ensureFilled(view, depth + 1); return; }
    if (depth < 2) {
      clearTimeout(fillTimer);
      fillTimer = setTimeout(() => ensureFilled(view, depth + 1), 900);
    }
  }

  function makePgcCard(item, index) {
    const card = document.createElement('button');
    card.className = 'card';
    card.style.animationDelay = Math.min(index, 14) * 10 + 'ms';

    const thumb = document.createElement('div');
    thumb.className = 'thumb';
    const img = document.createElement('img');
    img.loading = state.view === 'search' ? 'eager' : 'lazy';
    img.decoding = 'sync';
    img.referrerPolicy = 'no-referrer';
    img.src = item.cover || '';
    img.alt = '';
    img.onerror = () => { img.style.opacity = '0.12'; };
    thumb.appendChild(img);

    if (item.score) {
      const score = document.createElement('span');
      score.className = 'dur';
      score.style.left = '6px';
      score.style.right = 'auto';
      score.textContent = item.score + ' 分';
      thumb.appendChild(score);
    }

    const title = document.createElement('h3');
    title.textContent = item.title || '';

    const foot = document.createElement('div');
    foot.className = 'foot';
    const stat = document.createElement('span');
    stat.className = 'stat';
    stat.style.textAlign = 'left';
    stat.textContent = [item.up, item.play && item.play + '播放'].filter(Boolean).join(' · ');
    foot.appendChild(stat);

    card.append(thumb, title, foot);
    card.onclick = () => {
      if (item.link) window.bili.openExternal(item.link);
      else toast('番剧详情还没接');
    };
    return card;
  }

  function makeCard(item, index, listRef, opts = {}) {
    if (item.source === 'pgc') return makePgcCard(item, index);
    const list = listRef || state.lists[state.view];
    const card = document.createElement('button');
    card.className = 'card';
    card.style.animationDelay = Math.min(index, 14) * 10 + 'ms';

    const thumb = document.createElement('div');
    thumb.className = 'thumb';
    if (item.cover) {
      const img = document.createElement('img');
      img.loading = 'lazy';
      img.decoding = 'async';
      img.referrerPolicy = 'no-referrer';
      img.src = coverUrl(item.cover);
      img.alt = '';
      thumb.appendChild(img);
    }

    const meta = document.createElement('div');
    meta.className = 'thumb-meta';
    meta.innerHTML =
      `<span class="m"><svg viewBox="0 0 24 24"><path d="M4 6h16v12H4z" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M10 9.6v4.8l4-2.4z" fill="currentColor"/></svg>${item.play || '0'}</span>` +
      `<span class="m"><svg viewBox="0 0 24 24"><rect x="3.4" y="5.6" width="17.2" height="12.8" rx="2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M7 10.2h6M7 13.6h4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>${item.danmaku || '0'}</span>`;
    thumb.appendChild(meta);

    // 稍后再看（悬停封面时出现在右上角）
    const later = document.createElement('span');
    later.className = 'card-later';
    later.title = '稍后再看';
    later.innerHTML = '<svg viewBox="0 0 24 24" width="17" height="17"><circle cx="12" cy="12" r="8.4" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 7.4V12l3.2 2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
    later.onclick = async (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!state.profile) { needLogin({ code: -101 }); return; }
      if (!item.aid) return;
      if (later.classList.contains('busy')) return;
      later.classList.add('busy');
      try {
        await call(window.bili.addToView, item.aid);
        later.classList.add('on');
        toast('已加入稍后再看');
      } catch (err) {
        needLogin(err) || toast(err.message || '操作失败');
      } finally {
        later.classList.remove('busy');
      }
    };
    thumb.appendChild(later);

    const dur = document.createElement('span');
    dur.className = 'dur';
    dur.textContent = fmtDur(item.duration);
    thumb.appendChild(dur);

    const title = document.createElement('h3');
    title.textContent = item.title || '';

    const foot = document.createElement('div');
    foot.className = 'foot';
    const av = document.createElement('span');
    if (opts.dateText) {
      // 不画 UP 徽标，脚注只留「名字 · 日期」
    } else if (opts.avatar) {
      av.className = 'mini-avatar';
      av.style.background = avatarColor(item.up);
      av.textContent = (item.up || '?').slice(0, 1);
      if (item.upMid) {
        av.dataset.mid = item.upMid;
        avatarObs.observe(av);
      }
    } else {
      av.className = 'up-badge';
      av.textContent = 'UP';
    }
    const up = document.createElement('span');
    up.className = 'up';
    up.textContent = item.up || '';
    if (item.up && item.upMid) {
      up.style.cursor = 'pointer';
      up.title = '进入 UP 主页';
      up.onclick = (e) => { e.stopPropagation(); openSpace(item.upMid, item.up); };
    }
    const dot = document.createElement('span');
    dot.className = 'dot';
    dot.textContent = '·';
    const stat = document.createElement('span');
    stat.className = 'stat';
    // 空间页的卡片脚注显示发布日期，而不是 UP 名（整个页面都是同一个人的投稿）
    stat.textContent = opts.dateText || item.tname || (item.play ? `${item.play}播放` : '');
    if (opts.dateOnly) foot.append(stat);
    else if (opts.dateText) foot.append(up, dot, stat);
    else foot.append(av, up, dot, stat);

    card.append(thumb, title, foot);
    card.onclick = () => startFromList(list, index);
    return card;
  }

  function startFromList(list, index) {
    if (state.settings.openInNewWindow) {
      window.bili.openPlayerWindow({ list, index }).catch(() => toast('打开窗口失败'));
    } else {
      openPlayer(list, index);
    }
  }

  /* ---------------------------- 视图切换 ---------------------------- */

  function setActiveView(view) {
    $$('.nav-item[data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
    $$('.tab').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
    // 首页的右下角悬浮刷新按钮：进其他页立刻收起并停表，回首页重新计 5 秒静止
    syncHomeRefreshForView(view);
  }

  function switchView(view) {
    setActiveView(view);
    if (view === 'settings') {
      setActiveView('settings');
      els.content.hidden = true;
      $('.topbar').hidden = true;
      $('#settingsPage').hidden = false;
      $('#minePage').hidden = true;
      $('#dynPage').hidden = true;
      $('#spacePage').hidden = true;
      loadSettingsForm();
      return;
    }

    if (view === 'mine' || view === 'dynamic') {
      setActiveView(view);
      els.content.hidden = true;
      $('#settingsPage').hidden = true;
      $('.topbar').hidden = false;
      els.tabs.hidden = true;
      $('#minePage').hidden = view !== 'mine';
      $('#dynPage').hidden = view !== 'dynamic';
      $('#spacePage').hidden = true;
      $('.searchbox').hidden = false;
      if (view === 'mine') loadMinePage();
      else loadDynPage();
      return;
    }

    if (view === 'space') {
      syncHomeRefreshForView('space');
      els.content.hidden = true;
      $('#settingsPage').hidden = true;
      // 保留顶栏（logo + 搜索）：既和动态页一致，也给右上角三个窗口按钮让出位置
      $('.topbar').hidden = false;
      els.tabs.hidden = true;
      $('.searchbox').hidden = false;
      $('#minePage').hidden = true;
      $('#dynPage').hidden = true;
      $('#spacePage').hidden = false;
      if (state.spaceMid) loadSpacePage(state.spaceMid);
      return;
    }

    els.content.hidden = false;
    $('.topbar').hidden = false;
    els.tabs.hidden = false;
    $('#settingsPage').hidden = true;
    $('#minePage').hidden = true;
    $('#dynPage').hidden = true;
    $('#spacePage').hidden = true;
    syncUpCard(view);
    if (view === state.view && state.lists[view].length) return;
    state.view = view;
    setActiveView(view);
    els.content.scrollTop = 0;
    els.grid.replaceChildren();
    els.empty.hidden = true;

    if (state.lists[view].length) {
      renderGrid(view);
      ensureFilled(view);
    } else {
      loadList(view, true).then(() => ensureFilled(view));
    }
  }


  /* ---------------------------- 我的 ---------------------------- */

  async function loadMinePage() {
    const me = state.profile;
    const body = $('#mineBody');
    if (!me) {
      $('#mineName').textContent = '未登录';
      $('#mineAvatar').removeAttribute('src');
      $('#mineLevel').hidden = true;
      $('#mineVip').hidden = true;
      $('#mineCoin').textContent = '-';
      $('#mineDynamic').textContent = '0';
      $('#mineFollowing').textContent = '0';
      $('#mineFollower').textContent = '0';
      body.replaceChildren();
      const p = document.createElement('div');
      p.className = 'empty';
      p.innerHTML = '登录后才有历史记录和收藏<br><strong id="mineLogin">点这里扫码登录</strong>';
      body.appendChild(p);
      const btn = $('#mineLogin');
      if (btn) btn.onclick = openLogin;
      return;
    }

    $('#mineAvatar').src = me.face || '';
    $('#mineName').textContent = me.uname || '';
    $('#mineLevel').textContent = me.level ? 'LV' + me.level : '';
    $('#mineLevel').hidden = !me.level;
    $('#mineVip').hidden = true;
    $('#mineCoin').textContent = me.money != null ? me.money : '-';

    call(window.bili.myStat, me.mid).then((st) => {
      $('#mineDynamic').textContent = fmtNum(st.dynamic);
      $('#mineFollowing').textContent = fmtNum(st.following);
      $('#mineFollower').textContent = fmtNum(st.follower);
    }).catch(() => {});

    loadMineTab(state.mineTab || 'history');
  }

  let mineFavState = { folderId: 0, pn: 0, hasMore: true, loading: false, list: [] };
  // 历史 / 稍后再看的内存缓存：再次进入「我的」先秒显旧列表，再后台刷新（接口回来若数据变了才重画）
  const mineListCache = { history: null, later: null };
  const mineListInflight = { history: null, later: null };

  function clearMineLists() {
    mineListCache.history = null;
    mineListCache.later = null;
  }

  function fetchMineList(tab) {
    return tab === 'history' ? call(window.bili.history) : call(window.bili.toview);
  }

  function mineListSig(list) {
    const a = list[0] || {};
    return `${list.length}|${a.aid || ''}|${a.progress || ''}|${(list[list.length - 1] || {}).aid || ''}`;
  }

  function renderMineList(tab, list) {
    if (state.mineTab !== tab || $('#minePage').hidden) return;
    const body = $('#mineBody');
    body.replaceChildren();
    if (!list || !list.length) {
      const tip = document.createElement('div');
      tip.className = 'empty';
      tip.textContent = tab === 'history' ? '还没有观看记录' : '这里是空的';
      body.appendChild(tip);
      return;
    }
    const grid = document.createElement('div');
    grid.className = 'grid';
    body.appendChild(grid);
    list.forEach((item, i) => grid.appendChild(makeCard(item, i, list)));
  }

  function renderMineSkeleton() {
    const body = $('#mineBody');
    body.replaceChildren();
    const grid = document.createElement('div');
    grid.className = 'grid';
    for (let i = 0; i < 8; i++) {
      const card = document.createElement('div');
      card.className = 'card sk-card';
      const thumb = document.createElement('div');
      thumb.className = 'sk-thumb';
      const l1 = document.createElement('div');
      l1.className = 'sk-line';
      const l2 = document.createElement('div');
      l2.className = 'sk-line short';
      card.append(thumb, l1, l2);
      grid.appendChild(card);
    }
    body.appendChild(grid);
  }

  /** 拉取历史 / 稍后再看并写缓存；已有缓存且数据没变时不重画，避免打断当前浏览 */
  function refreshMineList(tab) {
    if (mineListInflight[tab]) return mineListInflight[tab];
    const p = fetchMineList(tab).then((list) => {
      const prev = mineListCache[tab];
      mineListCache[tab] = list;
      if (prev && !$('#minePage').hidden && state.mineTab === tab && mineListSig(prev) !== mineListSig(list)) {
        renderMineList(tab, list);
      }
      return list;
    }).finally(() => {
      if (mineListInflight[tab] === p) mineListInflight[tab] = null;
    });
    mineListInflight[tab] = p;
    return p;
  }

  /** 登录后空闲时预取历史 / 稍后再看，首次进「我的」就不用干等接口 */
  function prefetchMineLists() {
    if (!state.profile) return;
    ['history', 'later'].forEach((tab, i) => {
      setTimeout(() => { refreshMineList(tab).catch(() => {}); }, 2500 + i * 700);
    });
  }

  async function loadMineTab(tab) {
    state.mineTab = tab;
    $$('#mineTabs > button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    const body = $('#mineBody');
    body.replaceChildren();
    $('#minePage').scrollTop = 0;

    // 收藏单独处理：收藏夹切换 + 分页加载
    if (tab === 'fav') { await loadMineFav(); return; }

    // 命中缓存：立刻渲染，不显示加载态；后台静默刷新，有新数据再替换
    if (mineListCache[tab]) {
      renderMineList(tab, mineListCache[tab]);
      refreshMineList(tab).catch(() => {});
      return;
    }

    renderMineSkeleton();
    try {
      const list = await refreshMineList(tab);
      if (state.mineTab === tab) renderMineList(tab, list);
    } catch (e) {
      if (state.mineTab !== tab) return;
      body.replaceChildren();
      const tip = document.createElement('div');
      tip.className = 'empty';
      if (!needLogin(e)) tip.textContent = e.message || '加载失败';
      else tip.textContent = '登录后查看';
      body.appendChild(tip);
    }
  }

  async function loadMineFav(folderId) {
    const body = $('#mineBody');
    body.replaceChildren();

    const chips = document.createElement('div');
    chips.className = 'fav-chips';
    chips.id = 'favChips';
    chips.textContent = '加载收藏夹…';
    body.appendChild(chips);

    const wrap = document.createElement('div');
    wrap.className = 'fav-grid-wrap';
    wrap.id = 'favGridWrap';
    body.appendChild(wrap);

    let folders = [];
    try {
      folders = await call(window.bili.favFolders);
    } catch (e) {
      chips.textContent = needLogin(e) ? '登录后查看收藏夹' : (e.message || '收藏夹加载失败');
      return;
    }

    const selected = folderId
      || mineFavState.folderId
      || ((folders.find((f) => f.isDefault) || folders[0] || {}).id)
      || 0;
    mineFavState = { folderId: selected, pn: 0, hasMore: true, loading: false, list: [] };

    chips.replaceChildren();
    if (!folders.length) { chips.textContent = '还没有收藏夹'; return; }
    folders.forEach((f) => {
      const b = document.createElement('button');
      b.className = 'fav-chip' + (f.id === selected ? ' active' : '');
      const name = document.createElement('span');
      name.textContent = f.name || '收藏夹';
      b.appendChild(name);
      if (f.count) {
        const n = document.createElement('small');
        n.textContent = String(f.count);
        b.appendChild(n);
      }
      b.onclick = () => {
        if (b.classList.contains('active')) return;
        mineFavState.folderId = f.id;
        mineFavState.pn = 0;
        mineFavState.hasMore = true;
        $$('#favChips .fav-chip').forEach((x) => x.classList.toggle('active', x === b));
        loadMineFavPage(true);
      };
      chips.appendChild(b);
    });

    await loadMineFavPage(true);
  }

  async function loadMineFavPage(reset) {
    const wrap = $('#favGridWrap');
    if (!wrap) return;
    if (!reset && (mineFavState.loading || !mineFavState.hasMore)) return;
    mineFavState.loading = true;
    const pn = reset ? 1 : mineFavState.pn + 1;

    let more = wrap.querySelector('.fav-more-tip');
    if (!reset && more) more.textContent = '加载中…';

    try {
      const r = await call(window.bili.favorites, pn, mineFavState.folderId);
      const list = (r && r.list) || [];
      mineFavState.pn = pn;
      mineFavState.hasMore = Boolean(r && r.hasMore);
      if (reset) {
        mineFavState.list = [];
        wrap.replaceChildren();
      }
      mineFavState.list = mineFavState.list.concat(list);

      let grid = wrap.querySelector('.grid');
      if (!grid && list.length) {
        grid = document.createElement('div');
        grid.className = 'grid';
        wrap.appendChild(grid);
      }
      if (grid) {
        const base = mineFavState.list.length - list.length;
        list.forEach((item, i) => grid.appendChild(makeCard(item, base + i, mineFavState.list)));
      }

      if (!mineFavState.list.length) {
        const empty = document.createElement('div');
        empty.className = 'empty';
        empty.textContent = '这个收藏夹是空的';
        wrap.replaceChildren(empty);
        return;
      }

      if (!more || !more.isConnected) {
        more = document.createElement('div');
        more.className = 'fav-more-tip';
        wrap.appendChild(more);
      }
      more.textContent = mineFavState.hasMore
        ? `已加载 ${mineFavState.list.length} 个，继续下滑加载更多`
        : `已全部加载 · 共 ${mineFavState.list.length} 个`;
    } catch (e) {
      const msg = needLogin(e) ? '登录后查看' : (e.message || '加载失败');
      if (more && more.isConnected) more.textContent = msg;
      else toast(msg);
    } finally {
      mineFavState.loading = false;
    }
  }

  /* ---------------------------- 动态 ---------------------------- */

  function makeDynSideItem(u) {
    const btn = document.createElement('button');
    btn.className = 'dyn-side-item' + (u.active ? ' active' : '');
    if (u.face) {
      const img = document.createElement('img');
      img.loading = 'lazy';
      img.referrerPolicy = 'no-referrer';
      img.src = u.face;
      img.alt = '';
      btn.appendChild(img);
    } else if (!u.active) {
      const ph = document.createElement('span');
      ph.className = 'mini-avatar';
      ph.style.background = avatarColor(u.name);
      ph.textContent = (u.name || '?').slice(0, 1);
      btn.appendChild(ph);
    } else {
      const ph = document.createElement('span');
      ph.className = 'dyn-all-dot';
      ph.textContent = '全';
      btn.appendChild(ph);
    }
    const nm = document.createElement('span');
    nm.className = 'nm';
    nm.textContent = u.name || '';
    btn.appendChild(nm);
    if (u.online) {
      const dot = document.createElement('span');
      dot.className = 'dot';
      btn.appendChild(dot);
    }
    if (u.mid) {
      btn.onclick = () => showUserDynamics(u.mid, u.name, btn);
    }
    return btn;
  }

  async function loadDynPage() {
    const side = $('#dynSide');
    side.replaceChildren();
    const allItem = makeDynSideItem({ name: '全部动态', active: !state.dynMid });
    allItem.onclick = backToAllDynamics;
    side.appendChild(allItem);

    call(window.bili.followings)
      .then((fl) => {
        fl.slice(0, 40).forEach((u) => {
          u.active = Boolean(state.dynMid && Number(u.mid) === Number(state.dynMid));
          side.appendChild(makeDynSideItem(u));
        });
      })
      .catch(() => {
        const tip = document.createElement('div');
        tip.className = 'cmt-empty';
        tip.textContent = '登录后显示关注的人';
        side.appendChild(tip);
      });

    $$('#dynTabs button').forEach((b) => b.classList.toggle('active', b.dataset.type === (state.dynType || 'all')));
    loadDynFeed();
  }

  /* ---------------------------- 空间主页 ---------------------------- */

  /** 空间页的运行时状态。mid 变了就整体重置，异步回来都要核对 mid。 */
  const space = {
    mid: 0,
    tab: 'video',
    order: 'pubdate',
    keyword: '',
    videos: [],
    page: 1,
    hasMore: false,
    loading: false,
    total: 0,
    dyns: [],
    dynOffset: '',
    dynHasMore: false,
    dynLoading: false,
    seasons: [],
    seasonPage: 1,
    seasonHasMore: false,
    seasonLoading: false,
    seasonsLoaded: false,
    // 打开某个合集后的详情状态：{ season, list, page, hasMore, loading }
    sub: null,
  };

  // 记录进入空间主页之前所在的界面，返回键按栈回退
  function snapshotScreen() {
    const playerOpen = Boolean(P.open) && !els.player.hidden;
    let view = state.view || 'recommend';
    let spaceMid = 0;
    let spaceName = '';
    if (!$('#spacePage').hidden) {
      view = 'space';
      spaceMid = state.spaceMid;
      spaceName = state.spaceName;
    } else if (!$('#dynPage').hidden) {
      view = 'dynamic';
    } else if (!$('#minePage').hidden) {
      view = 'mine';
    } else if (!$('#settingsPage').hidden) {
      view = 'settings';
    }
    return { view, spaceMid, spaceName, player: playerOpen };
  }

  function openSpace(mid, name) {
    if (!mid) { toast('找不到这个 UP 的主页'); return; }
    const from = snapshotScreen();
    state.spaceHist = state.spaceHist || [];
    const last = state.spaceHist[state.spaceHist.length - 1];
    const same = last
      && last.view === from.view
      && last.player === from.player
      && (from.view !== 'space' || Number(last.spaceMid) === Number(from.spaceMid));
    if (!same) state.spaceHist.push(from);
    if (state.spaceHist.length > 50) state.spaceHist.shift();

    // 从播放页点 UP 名：先藏起播放器（保持播放进度），返回时恢复
    if (P.open && !els.player.hidden) {
      try {
        const st = currentStage();
        if (st && st.video) st.video.pause();
      } catch { /* ignore */ }
      els.player.hidden = true;
      syncPlayerOverlay();
    }

    state.spaceMid = Number(mid);
    state.spaceName = name || '';
    switchView('space');
  }

  function spaceGoBack() {
    state.spaceHist = state.spaceHist || [];
    const prev = state.spaceHist.pop() || { view: 'recommend' };
    if (prev.view === 'space') {
      state.spaceMid = prev.spaceMid;
      state.spaceName = prev.spaceName || '';
      switchView('space');
      return;
    }
    switchView(prev.view || 'recommend');
    // 从播放页进来的：回到播放器继续播放
    if (prev.player && P.open) {
      els.player.hidden = false;
      syncPlayerOverlay();
      const st = currentStage();
      if (st && st.video && st.video.paused) {
        try { st.video.play(); } catch { /* ignore */ }
      }
    }
  }

  function spaceDateText(ts) {
    if (!ts) return '';
    const d = new Date(ts * 1000);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (n) => String(n).padStart(2, '0');
    const md = `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    return d.getFullYear() === new Date().getFullYear() ? md : `${d.getFullYear()}-${md}`;
  }

  function spaceEmpty(box, text, sub, action) {
    box.replaceChildren();
    const tip = document.createElement('div');
    tip.className = 'space-empty';
    const t = document.createElement('div');
    t.className = 'se-title';
    t.textContent = text;
    tip.appendChild(t);
    if (sub) {
      const s = document.createElement('div');
      s.className = 'se-sub';
      s.textContent = sub;
      tip.appendChild(s);
    }
    if (action) {
      const b = document.createElement('button');
      b.className = 'se-btn';
      b.textContent = action.label;
      b.onclick = action.run;
      tip.appendChild(b);
    }
    box.appendChild(tip);
    return tip;
  }

  function spaceMore(text) {
    const el = $('#spaceMore');
    el.hidden = !text;
    el.textContent = text || '';
  }

  /** 游客访问投稿列表会被 B 站风控（-352 / 412），这种情况下给出明确的去向而不是一句报错 */
  function spaceVideosFailed(box, mid, err) {
    if (space.mid !== mid) return;
    const guest = !state.profile;
    spaceEmpty(
      box,
      guest ? '游客查看投稿被 B 站风控拦截' : '投稿加载失败',
      guest ? '登录后就能看全部投稿，也可以先看「动态」里的视频' : (err && err.message) || '稍后再试',
      guest ? { label: '扫码登录', run: openLogin } : { label: '重试', run: () => loadSpaceVideos(true) },
    );
    spaceMore('');
  }

  async function loadSpaceProfile(mid) {
    const $id = (id) => $('#' + id);
    $id('spaceName').textContent = state.spaceName || 'UP 主';
    $id('spaceSign').textContent = '加载中…';
    ['spaceStatFollowing', 'spaceStatFollower', 'spaceStatLikes'].forEach((id) => { $id(id).textContent = '-'; });
    $id('spaceUid').textContent = 'UID ' + mid;
    $id('spaceLevel').hidden = true;
    $id('spaceVip').hidden = true;
    $id('spaceSex').hidden = true;
    $id('spaceOfficial').hidden = true;
    $id('spacePendant').hidden = true;
    $id('spaceAvatar').removeAttribute('src');
    $id('spaceBannerImg').removeAttribute('src');
    $id('spaceBanner').classList.add('plain');
    $id('spaceFollowBtn').hidden = true;

    try {
      const info = await call(window.bili.spaceInfo, mid);
      if (space.mid !== mid) return;
      $id('spaceName').textContent = info.name || state.spaceName || '';
      $id('spaceSign').textContent = info.sign || '这个人很懒，什么都没写~';
      $id('spaceAvatar').src = info.face || '';
      if (info.banner) {
        $id('spaceBannerImg').src = info.banner;
        $id('spaceBanner').classList.remove('plain');
      }
      $id('spaceLevel').textContent = 'LV' + (info.level || 0);
      $id('spaceLevel').hidden = !info.level;
      if (info.vip) {
        $id('spaceVip').textContent = info.vipLabel || '大会员';
        $id('spaceVip').classList.toggle('gold', info.vipTheme !== 'annual_vip');
        $id('spaceVip').hidden = false;
      }
      if (info.sex === '男' || info.sex === '女') {
        $id('spaceSex').innerHTML = info.sex === '男'
          ? '<svg viewBox="0 0 24 24" width="15" height="15" aria-label="男"><circle cx="10.2" cy="14" r="5.6" fill="none" stroke="currentColor" stroke-width="2"/><path d="M14.4 9.8 19 5.2M19 5.2h-4.3M19 5.2v4.3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
          : '<svg viewBox="0 0 24 24" width="15" height="15" aria-label="女"><circle cx="12" cy="8.6" r="5.6" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 14.2V21M8.8 17.8h6.4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
        $id('spaceSex').dataset.sex = info.sex;
        $id('spaceSex').hidden = false;
      }
      if (info.official && info.official.title) {
        $id('spaceOfficialText').textContent = info.official.title;
        $id('spaceOfficial').dataset.role = String(info.official.role);
        $id('spaceOfficial').title = '查看认证信息';
        $id('spaceOfficial').hidden = false;
      }
      if (info.pendant) { $id('spacePendant').src = info.pendant; $id('spacePendant').hidden = false; }
      $id('spaceStatFollowing').textContent = fmtNum(info.following);
      $id('spaceStatFollower').textContent = fmtNum(info.follower);
      $id('spaceStatLikes').textContent = fmtNum(info.likes);

      const btn = $id('spaceFollowBtn');
      // 看自己的主页不显示关注按钮
      if (state.profile && Number(state.profile.mid) === Number(mid)) return;
      btn.hidden = false;
      btn.classList.remove('on');
      btn.textContent = '关注';
      if (!state.profile) return;
      call(window.bili.relation, mid).then((r) => {
        if (space.mid !== mid) return;
        const on = Boolean(r && r.following);
        btn.classList.toggle('on', on);
        btn.textContent = on ? '已关注' : '关注';
      }).catch(() => {});
    } catch (e) {
      if (space.mid !== mid) return;
      $id('spaceSign').textContent = e.message || '资料加载失败';
    }
  }

  function spaceCard(v, i, list) {
    return makeCard(v, i, list, { dateText: spaceDateText(v.pubdate) });
  }

  async function loadSpaceVideos(reset) {
    const mid = space.mid;
    if (!mid) return;
    if (!reset && (space.loading || !space.hasMore)) return;
    space.loading = true;
    if (reset) {
      space.page = 1;
      space.hasMore = false;
      space.videos = [];
      $('#spaceVideos').replaceChildren();
      $('#spaceCount').textContent = '';
      spaceMore('加载中…');
    }
    try {
      const res = await call(window.bili.spaceVideos, mid, space.page, { order: space.order, keyword: space.keyword });
      if (space.mid !== mid) return;
      const list = (res && res.list) || [];
      const box = $('#spaceVideos');
      if (reset) box.replaceChildren();
      const base = space.videos.length;
      list.forEach((v, i) => box.appendChild(spaceCard(v, base + i, space.videos)));
      space.videos.push(...list);
      space.hasMore = Boolean(res && res.hasMore);
      space.page += 1;
      space.total = (res && res.count) || space.videos.length;
      if (!space.videos.length) {
        const kw = space.keyword;
        spaceEmpty(box, kw ? `没有找到和「${kw}」相关的投稿` : '还没有投稿', kw ? '换个关键词试试' : '');
      }
      updateSpaceToolbar();
      spaceMore(space.hasMore ? '上拉或滚动加载更多' : (space.videos.length ? '已经到底了' : ''));
    } catch (e) {
      if (space.mid !== mid) return;
      if (reset) spaceVideosFailed($('#spaceVideos'), mid, e);
      else spaceMore('加载更多失败');
    } finally {
      space.loading = false;
    }
  }

  async function loadSpaceDyns(reset) {
    const mid = space.mid;
    if (!mid) return;
    if (!reset && (space.dynLoading || !space.dynHasMore)) return;
    space.dynLoading = true;
    if (reset) {
      space.dyns = [];
      space.dynOffset = '';
      space.dynHasMore = false;
      spaceMore('加载中…');
    }
    try {
      const res = await call(window.bili.spaceDyn, mid, space.dynOffset);
      if (space.mid !== mid) return;
      const list = (res && res.list) || [];
      const box = $('#spaceDyns');
      if (reset) box.replaceChildren();
      const base = space.dyns.length;
      list.forEach((d, i) => {
        const c = makeDynCard(d);
        c.style.animationDelay = Math.min(i, 12) * 30 + 'ms';
        box.appendChild(c);
      });
      space.dyns.push(...list);
      space.dynOffset = (res && res.offset) || '';
      space.dynHasMore = Boolean(res && res.hasMore && list.length);
      if (!space.dyns.length) spaceEmpty(box, '还没有动态');
      spaceMore(space.dynHasMore ? '' : (space.dyns.length ? '已经到底了' : ''));
    } catch (e) {
      if (space.mid !== mid) return;
      if (reset) {
        if (needLogin(e)) spaceEmpty($('#spaceDyns'), '登录后查看动态', '', { label: '扫码登录', run: openLogin });
        else spaceEmpty($('#spaceDyns'), '动态加载失败', e.message || '');
      } else spaceMore('加载更多失败');
    } finally {
      space.dynLoading = false;
    }
  }

  function makeSeasonCard(s) {
    const card = document.createElement('button');
    card.className = 'sp-season';
    const th = document.createElement('div');
    th.className = 'sp-season-cover';
    const img = document.createElement('img');
    img.loading = 'lazy';
    img.referrerPolicy = 'no-referrer';
    img.src = s.cover || '';
    img.alt = '';
    th.appendChild(img);
    const n = document.createElement('span');
    n.className = 'sp-season-count';
    n.textContent = s.total + '个视频';
    th.appendChild(n);
    const body = document.createElement('div');
    body.className = 'sp-season-body';
    const t = document.createElement('b');
    t.textContent = s.name || s.title || (s.kind === 'series' ? '视频系列' : '视频合集');
    body.appendChild(t);
    if (s.desc) {
      const p = document.createElement('p');
      p.textContent = s.desc;
      body.appendChild(p);
    }
    card.append(th, body);
    card.onclick = () => openSpaceSeason(s);
    return card;
  }

  async function loadSpaceSeasons(reset) {
    const mid = space.mid;
    if (!mid) return;
    if (!reset && (space.seasonLoading || !space.seasonHasMore)) return;
    space.seasonLoading = true;
    if (reset) {
      space.seasonPage = 1;
      space.seasonHasMore = false;
      space.seasons = [];
      $('#spaceSeasons').replaceChildren();
    }
    try {
      const res = await call(window.bili.spaceSeasons, mid, space.seasonPage);
      if (space.mid !== mid) return;
      const list = (res && res.list) || [];
      const box = $('#spaceSeasons');
      if (reset) box.replaceChildren();
      space.seasons.push(...list);
      list.forEach((s) => box.appendChild(makeSeasonCard(s)));
      space.seasonHasMore = Boolean(res && res.hasMore && list.length);
      space.seasonPage += 1;
      space.seasonsLoaded = true;
      $('#spaceSeasonTab').hidden = !space.seasons.length;
      if (state.spaceMid === mid && space.mid === mid && space.tab === 'season' && !space.seasons.length) {
        spaceEmpty(box, '还没有合集和系列');
      }
    } catch (e) {
      if (space.mid !== mid) return;
      if (reset && space.tab === 'season') spaceEmpty($('#spaceSeasons'), '合集加载失败', e.message || '');
    } finally {
      space.seasonLoading = false;
    }
  }

  function openSpaceSeason(s) {
    if (!s || !s.seasonId) return;
    space.sub = { season: s, list: [], page: 1, hasMore: false, loading: false };
    $('#spaceSeasons').hidden = true;
    $('#spaceSeasonSub').hidden = false;
    $('#seasonTitle').textContent = s.name || s.title || '';
    $('#seasonMeta').textContent = s.desc || '';
    $('#seasonCount').textContent = '';
    $('#spaceSeasonVideos').replaceChildren();
    $('#spaceScroll').scrollTo({ top: 0 });
    loadSpaceSeasonVideos();
  }

  function closeSpaceSeason() {
    space.sub = null;
    $('#spaceSeasonSub').hidden = true;
    $('#spaceSeasons').hidden = space.tab !== 'season';
    setSpaceTab(space.tab);
  }

  async function loadSpaceSeasonVideos() {
    const mid = space.mid;
    const sub = space.sub;
    if (!mid || !sub || sub.loading) return;
    sub.loading = true;
    spaceMore('加载中…');
    try {
      const res = await call(window.bili.seasonArchives, mid, sub.season.seasonId, sub.page);
      if (space.mid !== mid || space.sub !== sub) return;
      const list = (res && res.list) || [];
      const box = $('#spaceSeasonVideos');
      const base = sub.list.length;
      list.forEach((v, i) => box.appendChild(spaceCard(v, base + i, sub.list)));
      sub.list.push(...list);
      sub.hasMore = Boolean(res && res.hasMore);
      sub.page += 1;
      $('#seasonCount').textContent = '共 ' + (sub.list.length + (sub.hasMore ? '+' : '')) + ' 个视频';
      if (!sub.list.length) spaceEmpty(box, '这个合集里还没有视频');
      spaceMore(sub.hasMore ? '上拉或滚动加载更多' : (sub.list.length ? '已经到底了' : ''));
    } catch (e) {
      if (space.mid !== mid || space.sub !== sub) return;
      if (!sub.list.length) spaceVideosFailed($('#spaceSeasonVideos'), mid, e);
      else spaceMore('加载更多失败');
    } finally {
      sub.loading = false;
    }
  }

  function updateSpaceToolbar() {
    $('#spaceCount').textContent = space.videos.length
      ? (space.keyword ? `找到 ${space.videos.length} 个投稿` : `共 ${fmtNum(space.total || space.videos.length)} 个投稿`)
      : '';
    $('#spacePlayAll').disabled = !space.videos.length;
  }

  /** 切换 tab：只改显示，数据在 loadSpacePage 里按需加载 */
  function setSpaceTab(tab) {
    space.tab = tab;
    const inSub = tab === 'season' && Boolean(space.sub);
    $$('#spaceTabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    $('#spaceVideos').hidden = tab !== 'video';
    $('#spaceDyns').hidden = tab !== 'dynamic';
    $('#spaceSeasons').hidden = tab !== 'season' || inSub;
    $('#spaceSeasonSub').hidden = !inSub;
    $('#spaceToolbar').hidden = tab !== 'video';
    $('#spaceSearchForm').hidden = tab !== 'video';
    if (tab === 'video') {
      spaceMore(space.hasMore ? '上拉或滚动加载更多' : (space.videos.length ? '已经到底了' : ''));
      updateSpaceToolbar();
    } else if (tab === 'season') {
      spaceMore(inSub ? (space.sub.hasMore ? '上拉或滚动加载更多' : '') : (space.seasonHasMore ? '上拉或滚动加载更多' : ''));
      // 合集列表可能比 tab 切换更早或更晚回来，两种顺序都要能显示空状态
      if (!inSub && space.seasonsLoaded && !space.seasons.length) spaceEmpty($('#spaceSeasons'), '还没有合集和系列');
    } else {
      spaceMore(space.dynHasMore ? '' : (space.dyns.length ? '已经到底了' : ''));
    }
  }

  async function loadSpacePage(mid) {
    const prevMid = space.mid;
    const prevTab = space.tab;
    space.mid = Number(mid);
    space.sub = null;
    space.videos = [];
    space.dyns = [];
    space.seasons = [];
    space.order = 'pubdate';
    space.keyword = '';
    space.total = 0;
    space.seasonsLoaded = false;
    $('#spaceSeasonSub').hidden = true;
    $('#spaceSearchInput').value = '';
    $('#spaceSearchClear').hidden = true;
    $$('#spaceSorts button').forEach((b) => b.classList.toggle('active', b.dataset.order === 'pubdate'));
    $('#spaceSeasonTab').hidden = true;
    $('#spaceScroll').scrollTo({ top: 0 });
    $('#spaceTop').hidden = true;

    // 同一个空间内往返（比如看完视频回来）保留所在 tab，换了人就回到「投稿」
    const tab = prevMid === space.mid && (prevTab === 'dynamic' || prevTab === 'season') ? prevTab : 'video';
    setSpaceTab(tab);
    loadSpaceProfile(space.mid);
    if (tab === 'video') loadSpaceVideos(true);
    else if (tab === 'dynamic') loadSpaceDyns(true);
    // 「合集和系列」tab 要等列表回来才知道有没有，所以进页面就先取第一页
    loadSpaceSeasons(true);
  }

  function spaceLoadMore() {
    if (space.tab === 'video') loadSpaceVideos(false);
    else if (space.tab === 'dynamic') loadSpaceDyns(false);
    else if (space.sub) loadSpaceSeasonVideos();
    else if (space.tab === 'season') loadSpaceSeasons(false);
  }

  function refreshSpaceVideos() {
    loadSpaceVideos(true);
    $('#spaceScroll').scrollTo({ top: 0, behavior: 'smooth' });
  }

  /** 从视频/播放器点 UP 名 → 进该 UP 的动态主页（动态页选中它） */
  function openUpDynamics(mid, name) {
    if (!mid) { toast('找不到这个 UP 主的主页'); return; }
    state.dynMid = Number(mid);
    state.dynName = name || '';
    if (state.view !== 'dynamic') switchView('dynamic');
    else loadDynFeed();
  }

  function showUserDynamics(mid, name, btn) {
    state.dynMid = mid;
    state.dynName = name || '';
    $$('.dyn-side-item').forEach((x) => x.classList.remove('active'));
    if (btn) btn.classList.add('active');
    loadDynFeed();
  }

  function backToAllDynamics() {
    state.dynMid = 0;
    $$('.dyn-side-item').forEach((x, i) => x.classList.toggle('active', i === 0));
    loadDynFeed();
  }

  async function loadDynFeed() {
    const feed = $('#dynFeed');
    feed.replaceChildren();
    const tip = document.createElement('div');
    tip.className = 'cmt-empty';
    tip.textContent = '加载中…';
    feed.appendChild(tip);

    const type = state.dynType || 'all';
    const mid = state.dynMid || 0;
    try {
      const list = mid
        ? ((await call(window.bili.spaceDyn, mid, '')).list || [])
        : await call(window.bili.dynFeed, type, 1);
      feed.replaceChildren();
      if (!list.length) {
        tip.textContent = '这里还没有动态';
        feed.appendChild(tip);
        return;
      }
      list.forEach((d, i) => {
        const c = makeDynCard(d);
        c.style.animationDelay = Math.min(i, 12) * 30 + 'ms';
        feed.appendChild(c);
      });
    } catch (e) {
      if (needLogin(e)) tip.textContent = '登录后查看动态';
      else tip.textContent = e.message || '加载失败';
    }
  }

  function renderDynMedia(container, d) {
    if (d.archive) {
      const v = document.createElement('button');
      v.className = 'dyn-video';
      const th = document.createElement('div');
      th.className = 'dv-thumb';
      const img = document.createElement('img');
      img.loading = 'lazy';
      img.referrerPolicy = 'no-referrer';
      img.src = d.archive.cover || '';
      img.alt = '';
      th.appendChild(img);
      const bodyEl = document.createElement('div');
      bodyEl.className = 'dv-body';
      const t = document.createElement('div');
      t.className = 'dv-title';
      t.textContent = d.archive.title || '';
      const meta = document.createElement('div');
      meta.className = 'dv-meta';
      meta.textContent = [d.archive.duration, d.archive.play && d.archive.play + '播放'].filter(Boolean).join(' · ');
      bodyEl.append(t, meta);
      v.append(th, bodyEl);
      v.onclick = (e) => {
        e.stopPropagation();
        const item = {
          aid: d.archive.aid,
          cid: 0,
          bvid: d.archive.bvid,
          title: d.archive.title,
          cover: d.archive.cover,
          up: d.author.name,
          upMid: d.author.mid,
          duration: 0,
          play: d.archive.play,
          source: 'dynamic',
        };
        startFromList([item], 0);
      };
      container.appendChild(v);
    }
    if (d.pics && d.pics.length) {
      const media = document.createElement('div');
      media.className = 'dyn-pics';
      d.pics.forEach((src) => {
        const im = document.createElement('img');
        im.loading = 'lazy';
        im.referrerPolicy = 'no-referrer';
        im.src = src;
        im.alt = '';
        im.onclick = (e) => { e.stopPropagation(); openLightbox(src); };
        media.appendChild(im);
      });
      container.appendChild(media);
    }
  }

  function makeDynCard(d) {
    const card = document.createElement('div');
    card.className = 'dyn-card';

    const author = document.createElement('div');
    author.className = 'dyn-author';
    if (d.author && d.author.mid) {
      author.style.cursor = 'pointer';
      author.title = '进入 UP 主页';
      author.onclick = (e) => { e.stopPropagation(); openSpace(d.author.mid, d.author.name); };
    }
    const face = document.createElement('img');
    face.loading = 'lazy';
    face.referrerPolicy = 'no-referrer';
    face.src = d.author.face || '';
    face.alt = '';
    const who = document.createElement('div');
    who.className = 'who';
    const nm = document.createElement('b');
    nm.textContent = d.author.name || '';
    if (d.author.vip) nm.className = 'vip-name';
    const tm = document.createElement('span');
    tm.textContent = d.author.pubText || '';
    who.append(nm, tm);
    author.append(face, who);

    card.appendChild(author);

    if (d.text) {
      const text = document.createElement('div');
      text.className = 'dyn-text';
      appendEmoteText(text, d.text);
      card.appendChild(text);
      if (d.text.length > 140) {
        text.classList.add('clamped');
        const more = document.createElement('button');
        more.className = 'dyn-more';
        more.textContent = '展开';
        more.onclick = () => {
          const clamped = text.classList.toggle('clamped');
          more.textContent = clamped ? '展开' : '收起';
        };
        card.appendChild(more);
      }
    }

    renderDynMedia(card, d);

    const foot = document.createElement('div');
    foot.className = 'dyn-foot';
    const icShare = '<svg viewBox="0 0 24 24" width="16" height="16"><path d="M13.4 5.6 19.6 11.4l-6.2 5.8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M19 11.4H10.4c-3.5 0-6 2.4-6 5.8v1.4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
    const icCmt = '<svg viewBox="0 0 24 24" width="16" height="16"><path d="M4.6 5.8h14.8a1.4 1.4 0 0 1 1.4 1.4v7.8a1.4 1.4 0 0 1-1.4 1.4h-7.6l-4 3.2v-3.2H4.6a1.4 1.4 0 0 1-1.4-1.4V7.2a1.4 1.4 0 0 1 1.4-1.4Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>';
    const icLike = '<svg viewBox="0 0 24 24" width="16" height="16"><path d="M7 20.2V9.8l4.4-6c.9-1.2 2.7-.5 2.6 1l-.3 4h4.6c1.4 0 2.4 1.3 2.1 2.7l-1.3 6.2a2.6 2.6 0 0 1-2.5 2.1H7Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M7 9.8H3.9v10.4H7" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>';
    const share = document.createElement('button');
    share.innerHTML = `${icShare}<span>${d.stat.forward || 0}</span>`;
    share.onclick = (e) => { e.stopPropagation(); window.bili.openExternal(`https://t.bilibili.com/${d.id}`); };
    const cmt = document.createElement('button');
    cmt.innerHTML = `${icCmt}<span>${d.stat.comment || 0}</span>`;
    cmt.onclick = (e) => { e.stopPropagation(); openDynDetail(d); };
    const like = document.createElement('button');
    like.className = 'dyn-like';
    like.dataset.on = d.liked ? '1' : '0';
    like.classList.toggle('on', Boolean(d.liked));
    like.innerHTML = `${icLike}<span class="like-n">${d.stat.like || 0}</span>`;
    like.onclick = (e) => { e.stopPropagation(); toggleDynLike(like, d); };
    foot.append(share, cmt, like);
    card.appendChild(foot);
    card.onclick = (e) => {
      if (e.target.closest('button, img')) return;
      openDynDetail(d);
    };
    return card;
  }

  async function toggleDynLike(btn, d) {
    if (!state.profile) { needLogin({ code: -101 }); return; }
    const on = btn.dataset.on !== '1';
    btn.disabled = true;
    try {
      await call(window.bili.dynLike, d.id, on);
      d.liked = on;
      d.stat.like = Math.max(0, (d.stat.like || 0) + (on ? 1 : -1));
      btn.dataset.on = on ? '1' : '0';
      btn.classList.toggle('on', on);
      const ln = btn.querySelector('.like-n');
      if (ln) ln.textContent = d.stat.like;
      else btn.textContent = `点赞 ${d.stat.like}`;
    } catch (e) {
      needLogin(e) || toast(e.message || '点赞失败');
    } finally {
      btn.disabled = false;
    }
  }

  /* ---------------------------- 动态详情 ---------------------------- */

  let ddData = null;

  function ddOid() {
    const d = ddData;
    if (!d) return { oid: 0, type: 17 };
    if (d.archive && d.archive.aid) return { oid: d.archive.aid, type: 1 }; // 视频投稿动态 → 视频评论
    return { oid: d.id, type: 17 }; // 动态评论（B 站现在是 type=17，wbi/main 接口）
  }

  function makeDdComment(c, oid, type) {
    const row = document.createElement('div');
    row.className = 'dd-item';
    const av = document.createElement('img');
    av.loading = 'lazy';
    av.referrerPolicy = 'no-referrer';
    av.src = c.avatar || '';
    av.alt = '';
    const body = document.createElement('div');
    body.className = 'dd-item-body';
    const nm = document.createElement('div');
    nm.className = 'dd-item-name' + (c.up ? ' up' : '');
    nm.textContent = (c.uname || '') + (c.up ? ' · UP' : '');
    const msg = document.createElement('div');
    msg.className = 'dd-item-msg';
    appendEmoteText(msg, c.message || '', c.emotes);
    const foot = document.createElement('div');
    foot.className = 'dd-item-foot';
    const time = document.createElement('span');
    time.textContent = fmtDate(c.ctime);
    const likeBtn = document.createElement('button');
    likeBtn.textContent = `点赞 ${c.like || 0}`;
    likeBtn.dataset.on = c.liked ? '1' : '0';
    likeBtn.classList.toggle('on', Boolean(c.liked));
    likeBtn.onclick = async (e) => {
      e.stopPropagation();
      if (!state.profile) { needLogin({ code: -101 }); return; }
      const on = likeBtn.dataset.on !== '1';
      try {
        await call(window.bili.commentLike, oid, c.rpid, on, type);
        c.like = Math.max(0, (c.like || 0) + (on ? 1 : -1));
        c.liked = on;
        likeBtn.dataset.on = on ? '1' : '0';
        likeBtn.classList.toggle('on', on);
        likeBtn.textContent = `点赞 ${c.like}`;
      } catch (err) {
        needLogin(err) || toast(err.message || '操作失败');
      }
    };
    foot.append(time, likeBtn);
    body.append(nm, msg, foot);
    row.append(av, body);
    return row;
  }

  async function loadDdComments() {
    const list = $('#ddList');
    list.replaceChildren();
    const tip = document.createElement('div');
    tip.className = 'dd-loading';
    tip.textContent = '加载评论…';
    list.appendChild(tip);
    const { oid, type } = ddOid();
    if (!oid) { tip.textContent = '没有可加载的评论'; return; }
    try {
      const r = type === 17
        ? await call(window.bili.dynComments, oid, 1)
        : await call(window.bili.comments, oid, 1, 2, 0, type);
      list.replaceChildren();
      const items = (r && r.list) || [];
      if (!items.length) {
        tip.textContent = '还没有评论，来抢沙发';
        list.appendChild(tip);
        return;
      }
      items.forEach((c) => list.appendChild(makeDdComment(c, oid, type)));
    } catch (e) {
      tip.textContent = e.message || '评论加载失败';
    }
  }

  function closeDynDetail() {
    const p = $('#dynDetailPanel');
    if (p) p.hidden = true;
    ddData = null;
  }

  function openDynDetail(d) {
    if (!d) return;
    ddData = d;
    $('#dynDetailPanel').hidden = false;
    const av = $('#ddAvatar');
    av.src = (d.author && d.author.face) || '';
    const nm = $('#ddName');
    nm.textContent = (d.author && d.author.name) || '';
    nm.className = d.author && d.author.vip ? 'vip-name' : '';
    $('#ddTime').textContent = (d.author && d.author.pubText) || '';
    appendEmoteText($('#ddText'), d.text || '');
    $('#ddText').hidden = !d.text;
    const media = $('#ddMedia');
    media.replaceChildren();
    renderDynMedia(media, d);
    media.hidden = !media.children.length;

    const like = $('#ddLike');
    like.dataset.on = d.liked ? '1' : '0';
    like.classList.toggle('on', Boolean(d.liked));
    $('#ddLikeCount').textContent = d.stat.like || 0;
    $('#ddShareCount').textContent = d.stat.forward || 0;
    $('#ddCmtCount').textContent = d.stat.comment || 0;
    loadDdComments();
  }


  /* ---------------------------- 消息 ---------------------------- */

  /* ---------------------------- 用户小窗 ---------------------------- */

  function toggleUserPop() {
    const pop = $('#userPop');
    if (!pop.hidden) { pop.hidden = true; return; }
    const me = state.profile;
    if (!me) { openLogin(); return; }
    $('#popAvatar').src = me.face || '';
    $('#popName').textContent = me.uname || '';
    $('#popMeta').textContent = [me.level ? `LV${me.level}` : '', me.vip ? '大会员' : ''].filter(Boolean).join(' · ');
    $('#popFollowing').textContent = '-';
    $('#popFollower').textContent = '-';
    $('#popDynamic').textContent = '-';
    pop.hidden = false;
    call(window.bili.myStat, me.mid).then((st) => {
      $('#popFollowing').textContent = fmtNum(st.following);
      $('#popFollower').textContent = fmtNum(st.follower);
      $('#popDynamic').textContent = fmtNum(st.dynamic);
    }).catch(() => {});
  }

  /* ---------------------------- 播放器布局 ---------------------------- */

  function applyLayout() {
    const layout = state.settings.layout === 'vertical' ? 'vertical' : 'theater';
    els.player.dataset.layout = layout;
    els.player.classList.toggle('bg-black', state.settings.bg === 'black');

    const pos = ['left', 'right', 'simple'].includes(state.settings.switchPos)
      ? state.settings.switchPos
      : 'left';
    els.switchCtl.dataset.pos = pos;

    // 简洁模式：控件回到信息区文档流里，跟着内容走
    const sw = els.switchCtl;
    if (pos === 'simple' && !state.fullscreen) {
      const host = layout === 'theater'
        ? $('.vp-panel[data-panel="intro"]')
        : $('.vp-left');
      if (host && sw.parentElement !== host) host.appendChild(sw);
      sw.classList.add('in-flow');
    } else {
      if (sw.parentElement !== els.player) els.player.appendChild(sw);
      sw.classList.remove('in-flow');
    }
    updateStageWidth();
  }

  // 竖屏布局：竖屏视频固定 9:16；横屏视频按比例放大到窗口能容纳的最大尺寸（画面完整）
  function updateStageWidth() {
    if (els.player.dataset.layout !== 'vertical') {
      els.player.style.removeProperty('--stage-w');
      els.player.classList.remove('tight');
      return;
    }
    const v = stages[active].video;
    const ar = v.videoWidth && v.videoHeight ? v.videoWidth / v.videoHeight : 0;
    const W = window.innerWidth;
    const H = window.innerHeight;
    let w;
    if (ar >= 1) w = Math.min(W, H * ar);
    else w = Math.min((H * 9) / 16, W);
    const stageW = Math.round(w);
    els.player.style.setProperty('--stage-w', stageW + 'px');
    // 横屏视频铺满窗口后没有左侧空白，信息卡改成浮动样式
    els.player.classList.toggle('tight', stageW > W - 300);
  }

  window.addEventListener('resize', updateStageWidth);
  // 窗口放大 / 最大化后每行卡片变多、行数变少，内容可能突然撑不满：重新补卡
  let fillResizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(fillResizeTimer);
    fillResizeTimer = setTimeout(() => {
      if (!P.open) ensureFilled(state.view);
    }, 140);
  });

  /* ---------------------------- 播放器 ---------------------------- */

  function currentStage() {
    return stages[active];
  }

  function resetStage(stage) {
    stage.gen += 1;
    stage.video.pause();
    stage.audio.pause();
    stage.video.removeAttribute('src');
    stage.audio.removeAttribute('src');
    stage.video.load();
    stage.audio.load();
    stage.video.classList.remove('ready');
    stage.spinner.hidden = true;
    stage.err.hidden = true;
    stage.item = null;
    stage.resumeAt = 0;
  }

  // 播放器是暗色玻璃：打开时告诉主进程把右上角三个窗口按钮换成浅色（浅色主题下也不会看不见）
  function syncPlayerOverlay() {
    if (window.bili.setPlayerVisible) window.bili.setPlayerVisible(!els.player.hidden);
  }

  function openPlayer(list, index) {
    if (!list || !list.length) return;
    if (P.open) rememberWatchProgress(stages[active]);
    P.list = list;
    P.index = Math.max(0, Math.min(index, list.length - 1));
    P.open = true;
    clearTimeout(homeIdleTimer);
    homeIdleTimer = 0;
    showHomeRefresh(false);
    P.cache.clear();
    P.views.clear();
    P.relFor = 0;
    P.endFor = 0;
    P.feedPage = state.cursor.recommend || 1;
    P.searchPage = state.cursor.search || 1;
    P.exhausted = false;
    P.growing = false;
    els.relList.replaceChildren();
    els.endRel.replaceChildren();
    hideEnd();

    applyLayout();

    resetStage(stages[0]);
    resetStage(stages[1]);
    stages[0].el.dataset.state = '';
    stages[0].el.style.visibility = 'visible';
    stages[0].el.style.transition = 'none';
    stages[0].el.style.transform = 'translateY(0)';
    stages[0].el.style.opacity = '1';
    stages[1].el.dataset.state = 'off';

    els.player.hidden = false;
    syncPlayerOverlay();
    els.player.classList.remove('closing');
    els.player.classList.add('opening');
    requestAnimationFrame(() => {
      requestAnimationFrame(() => els.player.classList.remove('opening'));
    });
    showPanel('intro');

    if (!state.hotwords.length) loadHotwords();

    if (switchCleanup) { clearTimeout(switchCleanup); switchCleanup = null; }
    P.busy = false;
    active = 0;
    showItem(stages[0], P.list[P.index]);
    ensureQueue();
    showPlayerUi();
  }

  function closePlayer() {
    stopFastForward();
    if (P.open) rememberWatchProgress(currentStage());
    P.open = false;
    els.player.classList.add('closing');
    const done = () => {
      els.player.hidden = true;
      syncPlayerOverlay();
      els.player.classList.remove('closing');
      if (switchCleanup) { clearTimeout(switchCleanup); switchCleanup = null; }
      P.busy = false;
      resetStage(stages[0]);
      resetStage(stages[1]);
      saveProgress();
      setTimeout(() => { if (!P.open) ensureFilled(state.view); }, 80);
      scheduleHomeRefresh();
    };
    // 给退场动画留时间；无动画环境直接关
    const t = getComputedStyle(els.player).transitionDuration;
    const ms = t && t !== '0s' ? 200 : 0;
    setTimeout(done, ms);
  }

  // 播放队列独立增长：滑动时按算法拉新推荐，不复用主页那批平铺内容
  async function growQueue() {
    if (P.growing || P.exhausted) return;
    P.growing = true;
    try {
      const source = state.view === 'search' ? 'search' : 'feed';
      let fresh = [];
      if (source === 'search') {
        fresh = await call(window.bili.search, state.keyword, P.searchPage + 1).catch(() => []);
        if (fresh.length) P.searchPage += 1;
      } else if (state.view === 'popular') {
        fresh = await call(window.bili.popular, P.feedPage + 1).catch(() => []);
        if (fresh.length) P.feedPage += 1;
      } else {
        fresh = await call(window.bili.feed, P.feedPage + 1).catch(() => []);
        if (fresh.length) P.feedPage += 1;
      }
      const seen = new Set(P.list.map((x) => x.aid));
      const add = (fresh || []).filter((x) => x && x.aid && !seen.has(x.aid));
      if (!add.length) { P.exhausted = true; return; }
      P.list = P.list.concat(add);
    } finally {
      P.growing = false;
    }
  }

  // 快滑到底前预取，保证一直有下一条
  function ensureQueue() {
    if (P.list.length - P.index <= 3) growQueue();
  }

  function seekNext(dir) {
    if (P.busy) return;
    const target = P.index + dir;
    if (target < 0) { toast('已经是第一条了'); return; }
    if (target >= P.list.length) {
      if (!['recommend', 'popular', 'search'].includes(state.view)) { toast('没有下一条了'); return; }
      P.busy = true;
      growQueue()
        .then(() => {
          P.busy = false;
          if (target < P.list.length) go(target);
          else toast('暂时没有更多了');
        })
        .catch(() => { P.busy = false; });
      return;
    }
    go(target);
    ensureQueue();
  }

  function go(target) {
    if (P.busy || !P.open) return;
    stopFastForward();
    const item = P.list[target];
    if (!item) return;
    const dir = target > P.index ? 1 : -1;
    rememberWatchProgress(stages[active]);
    P.index = target;
    switchStage(item, dir);
  }

  function switchStage(item, dir) {
    const cur = stages[active];
    const next = stages[1 - active];
    const mode = state.settings.anim === 'fade' ? 'fade' : 'slide';

    P.busy = true;
    hideEnd();
    // 新一轮切换作废旧舞台的清理定时器，防止它把正在滑入的舞台隐藏/错位
    if (switchCleanup) { clearTimeout(switchCleanup); switchCleanup = null; }

    resetStage(next);
    next.el.dataset.state = '';
    next.el.style.visibility = 'visible';
    next.el.style.transition = 'none';
    next.el.style.transform = mode === 'slide'
      ? `translateY(${dir > 0 ? 100 : -100}%)`
      : 'translateY(0)';
    next.el.style.opacity = mode === 'slide' ? '1' : '0';
    next.poster.src = item.cover || '';
    next.spinner.hidden = false;
    next.err.hidden = true;

    cur.el.style.transition = '';
    cur.el.style.visibility = 'visible';

    void next.el.offsetHeight;

    next.el.style.transition = '';
    void next.el.offsetHeight;
    if (mode === 'slide') {
      cur.el.style.opacity = '1';
      next.el.style.opacity = '1';
      cur.el.style.transform = `translateY(${dir > 0 ? -100 : 100}%)`;
      next.el.style.transform = 'translateY(0)';
    } else {
      cur.el.style.opacity = '0';
      next.el.style.opacity = '1';
    }

    const oldActive = active;
    active = 1 - active;

    // 清理定时器带代际保护：只清理「这次切换的旧舞台」，
    // 且 busy 持续到清理完成，避免动画未结束就接受下一次切换
    switchCleanup = setTimeout(() => {
      switchCleanup = null;
      if (active === oldActive) return; // 已被更新的切换接管
      const prev = stages[oldActive];
      prev.video.pause();
      prev.audio.pause();
      prev.el.dataset.state = 'off';
      prev.el.style.transition = 'none';
      prev.el.style.transform = 'translateY(0)';
      prev.el.style.opacity = '1';
      prev.el.style.visibility = 'hidden';
      // 当前舞台确保完全不透明，避免过渡中断留下中间值
      const now = stages[active];
      now.el.style.opacity = '1';
      now.el.style.visibility = 'visible';
      now.el.style.transform = 'translateY(0)';
      P.busy = false;
    }, 420);
    showItem(next, item);
  }

  async function showItem(stage, item) {
    const gen = ++stage.gen;
    stage.item = item;
    stage.resumeAt = getResumeTime(item);

    setText('.js-title', item.title || '');
    setText('.js-up-name', item.up || '');
    setText('.js-up-fans', '');
    setText('.js-play', item.play ? `${item.play}播放` : '');
    setText('.js-dm', '');
    setText('.js-date', '');
    setText('.js-bvid', '');
    setText('.js-desc', '');
    const sideCrew = $('#sideCrew');
    if (sideCrew) sideCrew.hidden = true;
    const sideCrewList = $('#sideCrewList');
    if (sideCrewList) sideCrewList.replaceChildren();
    const sideTags = $('#sideTags');
    if (sideTags) { sideTags.hidden = true; sideTags.replaceChildren(); }
    setText('.js-like-count', '点赞');
    setText('.js-coin-count', '投币');
    setText('.js-fav-count', '收藏');
    setText('.js-share-count', '分享');
    setText('.js-comment-count', '0');
    setText('.js-time-now', '0:00');
    setText('.js-time-total', fmtDur(item.duration));
    setText('.js-quality', '');
    $$('.js-like').forEach((b) => { b.dataset.on = '0'; });
    $$('.js-coin').forEach((b) => { b.dataset.on = '0'; });
    $$('.js-fav').forEach((b) => { b.dataset.on = '0'; });
    $$('.js-follow').forEach((b) => {
      b.textContent = '关注';
      b.classList.remove('on');
      b.dataset.mid = item.upMid || '';
      b.dataset.on = '0';
    });
    $$('.js-avatar').forEach((img) => {
      img.removeAttribute('src');
      img.style.background = avatarColor(item.up);
    });
    $$('.js-progress-fill').forEach((el) => { el.style.width = '0%'; });
    els.watching.hidden = true;
    els.playerBg.style.backgroundImage = item.cover ? `url("${item.cover}")` : 'none';
    stage.poster.src = item.cover || '';
    stage.spinner.hidden = false;
    stage.err.hidden = true;
    stage.video.classList.remove('ready');
    dmReset(stage);

    fetchMeta(stage, item, gen);
    if (els.player.dataset.layout === 'theater' && $('.vp-side-tab.active').dataset.panel === 'related') {
      loadRelated(item);
    } else {
      P.relFor = 0;
    }

    try {
      const stream = await fetchStream(item);
      if (stage.gen !== gen) return;
      const tracks = pickTracks(stream);
      stage.mode = tracks.mode;
      setText('.js-quality', QUALITY_NAME[tracks.quality] || '');

      stage.video.muted = tracks.mode === 'dash';
      stage.video.volume = tracks.mode === 'durl' ? (state.settings.muted ? 0 : state.settings.volume) : 0;
      stage.audio.volume = state.settings.volume;
      stage.audio.muted = Boolean(state.settings.muted);

      await trySource(stage.video, tracks.urls, 6500);
      if (stage.gen !== gen) return;
      if (tracks.audioUrls && tracks.audioUrls.length) {
        await trySource(stage.audio, tracks.audioUrls, 5000).catch(() => '');
      }
      if (stage.gen !== gen) return;

      stage.video.classList.add('ready');
      stage.spinner.hidden = true;
      fitDmLayer(stage);
      els.player.classList.toggle('fit-cover', state.settings.fit === 'cover');
      if (stages[active] === stage) updateStageWidth();

      if (stages[active] === stage) startPlay(stage);
      const nextItem = P.list[P.index + 1];
      if (nextItem) prewarm(nextItem);
    } catch (e) {
      if (stage.gen !== gen) return;
      stage.spinner.hidden = true;
      stage.err.hidden = false;
      console.warn('[load]', e && e.message);
    }
  }

  /** 简介栏补充：多人合作视频的创作团队 + 视频标签 */
  function renderSideExtras(view) {
    const crew = $('#sideCrew');
    const crewList = $('#sideCrewList');
    const crewCount = $('#sideCrewCount');
    if (crew && crewList && crewCount) {
      const staff = ((view && view.staff) || []).filter((s) => s && s.mid && s.name);
      crewList.replaceChildren();
      if (staff.length > 1) {
        crew.hidden = false;
        crewCount.textContent = `${staff.length}人`;
        for (const s of staff) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'side-crew-item';
          b.title = `进入 ${s.name} 的空间`;
          const av = document.createElement('span');
          av.className = 'side-crew-avatar';
          const ph = document.createElement('span');
          ph.className = 'side-crew-ph';
          ph.textContent = (s.name || '?').slice(0, 1);
          const img = document.createElement('img');
          img.src = s.face || '';
          img.alt = s.name;
          img.loading = 'lazy';
          img.referrerPolicy = 'no-referrer';
          img.onerror = () => { img.style.display = 'none'; };
          av.append(ph, img);
          const nm = document.createElement('span');
          nm.className = 'side-crew-name' + (s.vip ? ' vip' : '');
          nm.textContent = s.name;
          const role = document.createElement('span');
          role.className = 'side-crew-role';
          role.textContent = s.role || '';
          b.append(av, nm, role);
          b.onclick = (e) => {
            e.stopPropagation();
            closeEmojiPanel();
            openSpace(s.mid, s.name);
          };
          crewList.appendChild(b);
        }
      } else {
        crew.hidden = true;
      }
    }
    const tagsBox = $('#sideTags');
    if (tagsBox) {
      const tags = ((view && view.tags) || []).filter(Boolean);
      tagsBox.replaceChildren();
      if (tags.length) {
        tagsBox.hidden = false;
        for (const t of tags) {
          const span = document.createElement('span');
          span.className = 'side-tag';
          span.textContent = t;
          tagsBox.appendChild(span);
        }
      } else {
        tagsBox.hidden = true;
      }
    }
  }

  async function fetchMeta(stage, item, gen) {
    const view = await call(window.bili.view, item.aid).catch(() => null);
    if (stage.gen !== gen) return;
    if (view) {
      item.bvid = item.bvid || view.bvid;
      item.cid = item.cid || view.cid;
      item.duration = item.duration || view.duration;
      P.views.set(item.aid, view);
    }
    const mid = (view && view.upMid) || item.upMid;

    const [rel, online] = await Promise.all([
      mid ? call(window.bili.upInfo, mid).catch(() => null) : null,
      item.cid ? call(window.bili.online, item.aid, item.cid).catch(() => '') : '',
    ]);
    if (stage.gen !== gen) return;

    if (rel && rel.vip) $$('.js-up-name').forEach((el) => el.classList.add('vip-name'));
    else $$('.js-up-name').forEach((el) => el.classList.remove('vip-name'));
    if (view) {
      const st = view.stat || {};
      setText('.js-title', view.title || item.title || '');
      setText('.js-up-name', view.up || item.up || '');
      setText('.js-play', `${fmtNum(st.view)}播放`);
      setText('.js-dm', `${fmtNum(st.danmaku)}弹幕`);
      setText('.js-date', fmtDate(view.pubdate));
      setText('.js-bvid', view.bvid || '');
      setText('.js-desc', view.desc || '');
      setText('.js-like-count', fmtNum(st.like) || '点赞');
      setText('.js-coin-count', fmtNum(st.coin) || '投币');
      setText('.js-fav-count', fmtNum(st.favorite) || '收藏');
      setText('.js-share-count', fmtNum(st.share) || '分享');
      setText('.js-comment-count', fmtNum(st.reply));
      if (view.upFace) {
        $$('.js-avatar').forEach((img) => {
          img.src = view.upFace;
          img.onerror = () => { img.removeAttribute('src'); };
        });
      }
      if (view.upMid) {
        $$('.js-follow').forEach((b) => { b.dataset.mid = view.upMid; });
      }
    }
    renderSideExtras(view);

    if (rel) {
      setText('.js-up-fans', rel.follower ? `${fmtNum(rel.follower)}粉丝` : '');
      $$('.js-follow').forEach((b) => {
        b.dataset.on = rel.following ? '1' : '0';
        b.textContent = rel.following ? '已关注' : '关注';
        b.classList.toggle('on', Boolean(rel.following));
      });
    }
    if (online) {
      els.watching.hidden = false;
      els.watchingText.textContent = `${online}人正在看`;
    }

    if (item.cid && state.settings.showDanmaku) loadDanmaku(stage, item.cid, item.aid, item.duration);

    if (state.profile) {
      call(window.bili.hasLiked, item.aid).then((liked) => {
        if (stage.gen === gen) $$('.js-like').forEach((b) => { b.dataset.on = liked ? '1' : '0'; });
      }).catch(() => {});
      call(window.bili.isFaved, item.aid).then((faved) => {
        if (stage.gen === gen) $$('.js-fav').forEach((b) => { b.dataset.on = faved ? '1' : '0'; });
      }).catch(() => {});
    }
  }

  async function resolveCid(item) {
    if (item.cid) return item.cid;
    const v = await call(window.bili.view, item.aid);
    item.cid = v.cid;
    item.bvid = item.bvid || v.bvid;
    if (!item.duration) item.duration = v.duration;
    return item.cid;
  }

  async function fetchStream(item) {
    if (P.cache.has(item.aid)) return P.cache.get(item.aid);
    const cid = await resolveCid(item);
    const data = await call(window.bili.playurl, { aid: item.aid, cid });
    P.cache.set(item.aid, data);
    if (P.cache.size > 10) P.cache.delete(P.cache.keys().next().value);
    return data;
  }

  function orderUrls(track) {
    if (!track) return [];
    const all = [track.baseUrl, ...(track.backupUrl || [])].filter(Boolean);
    const upos = all.filter((u) => /upos|mirror/.test(u) && !/mcdn/.test(u));
    return [...upos, ...all.filter((u) => !upos.includes(u))];
  }

  function pickTracks(stream) {
    if (stream.mode === 'durl') {
      return { mode: 'durl', urls: stream.durl.filter(Boolean), audioUrls: [], quality: stream.quality };
    }
    const vids = (stream.video || []).slice().sort((a, b) => b.id - a.id);
    const avc = vids.find((v) => v.codecid === 7) || vids[0];
    const aud = (stream.audio || []).slice().sort((a, b) => b.id - a.id)[0];
    return {
      mode: 'dash',
      urls: orderUrls(avc),
      audioUrls: orderUrls(aud),
      quality: avc ? avc.id : stream.quality,
    };
  }

  const preloader = $('#preloader');
  let prewarmAid = 0;
  function prewarm(item) {
    if (!item || item.aid === prewarmAid) return;
    prewarmAid = item.aid;
    fetchStream(item)
      .then((stream) => {
        const t = pickTracks(stream);
        if (t.urls && t.urls[0]) preloader.src = t.urls[0];
      })
      .catch(() => {});
  }

  async function trySource(el, urls, timeout) {
    if (!urls || !urls.length) throw new Error('没有可用地址');
    let lastErr;
    for (const u of urls.slice(0, 4)) {
      el.src = u;
      try {
        await waitReady(el, timeout);
        return u;
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr || new Error('地址全部失败');
  }

  function waitReady(el, timeout = 8000) {
    return new Promise((resolve, reject) => {
      let done = false;
      const finish = (ok, err) => {
        if (done) return;
        done = true;
        cleanup();
        if (ok) resolve();
        else reject(err || new Error('加载失败'));
      };
      const check = () => { if (el.readyState >= 2) finish(true); };
      const onError = () => finish(false, new Error('媒体错误 ' + (el.error && el.error.code)));
      const timer = setTimeout(() => finish(el.readyState >= 1, new Error('加载超时')), timeout);
      function cleanup() {
        clearTimeout(timer);
        el.removeEventListener('loadeddata', check);
        el.removeEventListener('canplay', check);
        el.removeEventListener('loadedmetadata', check);
        el.removeEventListener('error', onError);
      }
      el.addEventListener('loadeddata', check);
      el.addEventListener('canplay', check);
      el.addEventListener('loadedmetadata', check);
      el.addEventListener('error', onError);
      check();
    });
  }

  async function startPlay(stage) {
    try {
      const resume = Number(stage.resumeAt) || 0;
      const v = stage.video;
      const d = Number(v.duration) || Number(stage.item && stage.item.duration) || 0;
      let startAt = 0;
      if (resume >= 3 && (!d || resume < d - 1)) startAt = resume;
      v.currentTime = startAt;
      if (stage.mode === 'dash' && stage.audio.src) {
        try { stage.audio.currentTime = startAt; } catch { /* ignore */ }
      }
      await v.play();
      if (stage.mode === 'dash' && stage.audio.src) await stage.audio.play().catch(() => {});
      stage.resumeAt = 0;
      if (startAt > 0) toast('已续播至 ' + fmtDur(startAt));
    } catch {
      toast('点一下画面继续播放');
      stage.video.addEventListener('click', () => startPlay(stage), { once: true });
    }
  }

  setInterval(() => {
    const s = currentStage();
    if (!P.open || !s.video.src) return;
    if (s.mode !== 'dash' || !s.audio.src) return;
    if (s.video.paused) {
      if (!s.audio.paused) s.audio.pause();
      return;
    }
    if (s.audio.paused) s.audio.play().catch(() => {});
    if (Math.abs(s.audio.currentTime - s.video.currentTime) > 0.35) {
      s.audio.currentTime = s.video.currentTime;
    }
    s.audio.playbackRate = s.video.playbackRate;
  }, 400);

  function togglePlay() {
    const s = currentStage();
    if (s.video.paused) {
      s.video.play().catch(() => {});
      if (s.mode === 'dash' && s.audio.src) s.audio.play().catch(() => {});
      } else {
      s.video.pause();
      s.audio.pause();
    }
  }

  /* 长按 → 快进：按住右方向键 0.32s 后 2× 播放（当前已 ≥2× 则再快一档，最高 3×），松手恢复原速；
     短按（不足 0.32s 松手）仍是原来的 +5 秒。 */
  let ffHold = null;
  function stopFastForward() {
    const ff = ffHold;
    if (!ff) return;
    ffHold = null;
    if (ff.timer) clearTimeout(ff.timer);
    const osd = $('#ffOsd');
    if (osd) osd.hidden = true;
    if (!ff.active) return;
    const st = stages[ff.stageIdx];
    if (st && st.video) {
      st.video.playbackRate = ff.prevRate;
      if (st.mode === 'dash' && st.audio.src) st.audio.playbackRate = ff.prevRate;
    }
  }
  function startRightHold() {
    if (ffHold) return;
    const ff = { active: false, timer: 0, prevRate: 1, speed: 2, stageIdx: active };
    ffHold = ff;
    ff.timer = setTimeout(() => {
      ff.timer = 0;
      if (ffHold !== ff || !P.open) return;
      const st = currentStage();
      if (!st || !st.video.duration) return;
      ff.active = true;
      ff.stageIdx = active;
      ff.prevRate = st.video.playbackRate || 1;
      ff.speed = ff.prevRate >= 2 ? Math.min(3, ff.prevRate + 1) : 2;
      st.video.playbackRate = ff.speed;
      if (st.mode === 'dash' && st.audio.src) st.audio.playbackRate = ff.speed;
      const osd = $('#ffOsd');
      if (osd) {
        osd.textContent = '▶▶ 快进 ' + ff.speed + '×';
        osd.hidden = false;
      }
    }, 320);
  }
  function releaseRightHold() {
    const ff = ffHold;
    if (!ff) return;
    if (ff.timer) clearTimeout(ff.timer);
    if (ff.active) { stopFastForward(); return; }
    ffHold = null;
    if (P.open) seekBy(5);
  }

  function seekBy(sec) {
    const s = currentStage();
    const d = s.video.duration || 0;
    if (!d) return;
    const t = Math.max(0, Math.min(d, s.video.currentTime + sec));
    s.video.currentTime = t;
    if (s.mode === 'dash' && s.audio.src) s.audio.currentTime = t;
  }

  async function saveProgress() {
    const s = currentStage();
    const item = s.item;
    if (!item || !state.profile || !state.settings.reportProgress) return;
    const t = s.video.currentTime;
    if (!t || t < 3) return;
    try { await window.bili.reportProgress({ aid: item.aid, cid: item.cid, progress: t }); } catch { /* ignore */ }
  }

  /* ---------------------------- 结束页 ---------------------------- */

  async function showEnd() {
    const item = currentStage().item;
    if (!item) return;
    els.end.hidden = false;
    await loadEndRelated(item);
  }

  function hideEnd() {
    els.end.hidden = true;
  }

  async function loadEndRelated(item) {
    if (P.endFor === item.aid) return;
    P.endFor = item.aid;
    els.endRel.replaceChildren();

    let list = [];
    if (item.bvid) list = await call(window.bili.related, item.bvid).catch(() => []);
    if (!list || !list.length) list = fallbackQueue(item);
    if (P.endFor !== item.aid) return;
    renderEnd(list, item);
  }

  function renderEnd(list, item) {
    els.endRel.replaceChildren();
    const items = (list || []).filter((x) => x && x.aid && x.aid !== item.aid).slice(0, 5);
    if (!items.length) return;
    const frag = document.createDocumentFragment();
    items.forEach((r) => {
      const btn = document.createElement('button');
      btn.className = 'end-rel-item';

      const thumb = document.createElement('div');
      thumb.className = 'end-rel-thumb';
      const img = document.createElement('img');
      img.loading = 'lazy';
      img.referrerPolicy = 'no-referrer';
      img.src = coverUrl(r.cover);
      img.alt = '';
      thumb.appendChild(img);
      if (r.duration) {
        const d = document.createElement('span');
        d.className = 'dur';
        d.textContent = fmtDur(r.duration);
        thumb.appendChild(d);
      }

      const t = document.createElement('div');
      t.className = 'end-rel-title';
      t.textContent = r.title || '';

      const m = document.createElement('div');
      m.className = 'end-rel-meta';
      const up = document.createElement('span');
      up.className = 'up';
      up.textContent = r.up || '';
      const sep = document.createElement('span');
      sep.textContent = '·';
      const play = document.createElement('span');
      play.textContent = r.play || '';
      m.append(up, sep, play);

      btn.append(thumb, t, m);
      btn.onclick = () => { hideEnd(); playRelated(r); };
      frag.appendChild(btn);
    });
    els.endRel.appendChild(frag);
  }

  function replay() {
    hideEnd();
    const s = currentStage();
    forgetWatchProgress(s.item);
    s.resumeAt = 0;
    s.video.currentTime = 0;
    if (s.mode === 'dash' && s.audio.src) s.audio.currentTime = 0;
    s.video.play().catch(() => {});
    if (s.mode === 'dash' && s.audio.src) s.audio.play().catch(() => {});
  }

  const RATES = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];

  function changeVolume(delta) {
    const v = Math.max(0, Math.min(1, Number(state.settings.volume ?? 0.8) + delta));
    patch({ volume: v });
    stages.forEach((st) => {
      st.audio.volume = v;
      st.video.volume = st.mode === 'durl' ? v : 0;
      st.audio.muted = Boolean(state.settings.muted);
    });
    toast(`音量 ${Math.round(v * 100)}%`);
  }

  function changeRate(dir) {
    const cur = Number(state.settings.rate ?? 1);
    let i = RATES.indexOf(cur);
    if (i < 0) i = RATES.indexOf(1);
    i = Math.max(0, Math.min(RATES.length - 1, i + dir));
    const r = RATES[i];
    const st = currentStage();
    st.video.playbackRate = r;
    if (st.audio.src) st.audio.playbackRate = r;
    patch({ rate: r });
    toast(`倍速 ${r}x`);
  }

  function seekPercent(p) {
    const st = currentStage();
    const d = st.video.duration || 0;
    if (!d) return;
    st.video.currentTime = d * p;
    if (st.mode === 'dash' && st.audio.src) st.audio.currentTime = d * p;
    hideEnd();
  }

  function toggleWebFullscreen() {
    els.player.classList.toggle('web-full');
    toast(els.player.classList.contains('web-full') ? '网页全屏（W 退出）' : '已退出网页全屏');
  }

  async function togglePip() {
    const v = currentStage().video;
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else await v.requestPictureInPicture();
    } catch {
      toast('这个视频不支持画中画');
    }
  }

  function screenshot() {
    const v = currentStage().video;
    if (!v.videoWidth) { toast('画面还没准备好'); return; }
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext('2d').drawImage(v, 0, 0);
    c.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `bilibili-${Date.now()}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 8000);
      toast('已截图，存到图片文件夹');
    }, 'image/png');
  }

  function toggleAutoplay() {
    const on = !state.settings.autoplay;
    patch({ autoplay: on });
    toast(on ? '自动连播：开' : '自动连播：关');
  }

  function toggleTheater() {
    const next = state.settings.layout === 'theater' ? 'vertical' : 'theater';
    patch({ layout: next });
    applyLayout();
    toast(next === 'theater' ? '剧场布局' : '竖屏布局');
  }

  function toggleFullscreen() {
    const next = !state.fullscreen;
    state.fullscreen = next;
    els.player.classList.toggle('immersive', next);
    window.bili.windowFullscreen(next);
    applyLayout();
    // 全屏后舞台尺寸变了，弹幕层要跟着重新贴合，否则只在原来那块区域显示
    requestAnimationFrame(() => {
      stages.forEach((st) => fitDmLayer(st));
      setTimeout(() => stages.forEach((st) => fitDmLayer(st)), 260);
    });
  }



  /* ---------------------------- 控件自动隐藏 ---------------------------- */

  let uiHideTimer = 0;
  let uiPointerInside = false;

  function showPlayerUi() {
    els.player.classList.remove('ui-hidden');
    clearTimeout(uiHideTimer);
    uiHideTimer = setTimeout(() => {
      // 暂停中、或鼠标停在控制栏/侧栏上时不隐藏
      const st = currentStage();
      if (st && st.video && st.video.paused) return;
      if (uiPointerInside) return;
      if (!P.open) return;
      closeAllMenus();
      hideDmPop();
      els.player.classList.add('ui-hidden');
    }, 2600);
  }

  function bindPlayerUi() {
    els.player.addEventListener('mousemove', showPlayerUi);
    els.player.addEventListener('mouseenter', showPlayerUi);
    els.player.addEventListener('mouseleave', () => { uiPointerInside = false; });
    // 鼠标压在控制栏/顶部栏/侧栏时不自动隐藏
    els.player.addEventListener('mouseover', (e) => {
      uiPointerInside = Boolean(e.target.closest('.vp-main-bottom, .vp-main-top, .vp-side, .vb-menu, .dm-settings, .dm-pop'));
    });
  }

  /* ---------------------------- 底部控制栏 ---------------------------- */

  function paintPlayIcon() {
    const btn = $('#playPauseBtn');
    if (!btn) return;
    const paused = currentStage().video.paused;
    btn.innerHTML = paused
      ? '<svg viewBox="0 0 24 24" width="19" height="19"><path d="M7 4.6 19 12 7 19.4z" fill="currentColor"/></svg>'
      : '<svg viewBox="0 0 24 24" width="19" height="19"><rect x="6.5" y="5" width="3.6" height="14" rx="1" fill="currentColor"/><rect x="13.9" y="5" width="3.6" height="14" rx="1" fill="currentColor"/></svg>';
  }

  function toggleDmSettings() {
    const panel = $('#dmSettings');
    const wasOpen = !panel.hidden;
    closeAllMenus();
    if (wasOpen) return;
    syncDmSettings();
    panel.hidden = false;
    alignMenuTo(panel, $('#dmBtn2'));
  }

  function syncDmSettings() {
    const st = state.settings;
    $('#dmOpacity').value = st.dmOpacity ?? 85;
    $('#dmOpacityVal').textContent = (st.dmOpacity ?? 85) + '%';
    $('#dmFont').value = st.dmFont ?? 100;
    $('#dmFontVal').textContent = (st.dmFont ?? 100) + '%';
    $('#dmArea').value = st.dmArea ?? 100;
    $('#dmAreaVal').textContent = (st.dmArea ?? 100) + '%';
    $('#dmSpeed').value = st.dmSpeed ?? 2;
    $('#dmSpeedVal').textContent = ['慢', '适中', '快'][(st.dmSpeed ?? 2) - 1] || '适中';
    $('#dmSmartBlock').checked = st.dmSmartBlock !== false;
    $('#dmColor').checked = st.dmColor !== false;
    const en = $('#dmEnabled');
    if (en) en.checked = st.showDanmaku !== false;
  }

  function onDmSettingChange(id, val) {
    const num = Number(val);
    const keyMap = { dmOpacity: 'dmOpacity', dmFont: 'dmFont', dmArea: 'dmArea', dmSpeed: 'dmSpeed' };
    const key = keyMap[id];
    patch({ [key]: num });
    if (id === 'dmOpacity') $('#dmOpacityVal').textContent = num + '%';
    else if (id === 'dmFont') $('#dmFontVal').textContent = num + '%';
    else if (id === 'dmArea') $('#dmAreaVal').textContent = num + '%';
    else if (id === 'dmSpeed') $('#dmSpeedVal').textContent = ['慢', '适中', '快'][num - 1] || '适中';
    applyDmVisual();
  }

  function applyDmVisual() {
    const st = state.settings;
    const opacity = (st.dmOpacity ?? 85) / 100;
    const scale = (st.dmFont ?? 100) / 100;
    const area = (st.dmArea ?? 100) / 100;
    const speed = ['慢', '适中', '快'][(st.dmSpeed ?? 2) - 1];
    // 应用在弹幕层上：opacity 用于整体，字号缩放在 spawnDanmaku 里算，area 限制轨道数
    stages.forEach((stage) => {
      if (stage.layer) stage.layer.style.opacity = String(opacity);
      stage._dmScale = scale;
      stage._dmArea = area;
      stage._dmSpeed = speed;
    });
  }

  // 浮窗定位：出现在控件正上方，水平与控件居中；左右越界自动夹回屏幕内
  function alignMenuTo(menu, btn) {
    if (!btn) return;
    // 先临时显示以拿到真实尺寸（hidden 时尺寸为 0）
    const wasHidden = menu.hidden;
    menu.hidden = false;
    menu.style.visibility = 'hidden';
    const mw = menu.offsetWidth || 180;
    const mh = menu.offsetHeight || 200;
    menu.style.visibility = '';
    if (wasHidden) menu.hidden = true;

    const br = btn.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let left = br.left + br.width / 2 - mw / 2;
    left = Math.max(12, Math.min(left, vw - mw - 12));

    let top = br.top - mh - 10;
    if (top < 12) top = br.bottom + 10; // 上方放不下就翻到下面
    top = Math.min(top, vh - mh - 12);

    menu.style.position = 'fixed';
    menu.style.left = left + 'px';
    menu.style.top = top + 'px';
    menu.style.right = 'auto';
    menu.style.bottom = 'auto';
    menu.style.transform = '';
  }

  function closeAllMenus() {
    $('#qualityMenu').hidden = true;
    $('#rateMenu').hidden = true;
    $('#dmSettings').hidden = true;
  }

  function toggleMenu(menu, btn) {
    const wasOpen = !menu.hidden;
    closeAllMenus();
    if (wasOpen) return;
    menu.hidden = false;
    alignMenuTo(menu, btn);
  }

  function openQualityMenu() {
    const st = currentStage();
    const stream = st.item ? P.cache.get(st.item.aid) : null;
    const formats = (stream && stream.supportFormats) || [];
    const menu = $('#qualityMenu');
    if (!formats.length) { toast('清晰度列表还没拿到'); return; }
    menu.replaceChildren();
    formats.forEach((f) => {
      const b = document.createElement('button');
      if (stream && f.quality === stream.quality) b.classList.add('active');
      const name = document.createElement('b');
      name.style.fontWeight = '400';
      name.textContent = QUALITY_NAME[f.quality] || f.new_description || String(f.quality);
      const tag = document.createElement('span');
      tag.textContent = f.new_description || '';
      b.append(name, tag);
      b.onclick = () => setQuality(f);
      menu.appendChild(b);
    });
    toggleMenu(menu, $('#qualityBtn'));
  }

  async function setQuality(f) {
    const st = currentStage();
    const item = st.item;
    if (!item || !item.cid) return;
    $('#qualityMenu').hidden = true;
    toast(`切换到 ${QUALITY_NAME[f.quality] || f.new_description || ''}`);
    try {
      const data = await call(window.bili.playurl, { aid: item.aid, cid: item.cid, qn: f.quality });
      P.cache.set(item.aid, data);
      const tracks = pickTracks(data);
      const t = st.video.currentTime;
      st.video.muted = tracks.mode === 'dash';
      await trySource(st.video, tracks.urls, 8000);
      if (tracks.audioUrls && tracks.audioUrls.length) {
        await trySource(st.audio, tracks.audioUrls, 6000).catch(() => {});
      }
      st.mode = tracks.mode;
      st.video.currentTime = t;
      if (st.mode === 'dash' && st.audio.src) st.audio.currentTime = t;
      await st.video.play().catch(() => {});
      if (st.mode === 'dash' && st.audio.src) await st.audio.play().catch(() => {});
      setText('.js-quality', QUALITY_NAME[tracks.quality] || '');
    } catch (e) {
      toast(e.message || '切换清晰度失败');
    }
  }

  function openRateMenu() {
    const menu = $('#rateMenu');
    menu.replaceChildren();
    RATES.forEach((r) => {
      const b = document.createElement('button');
      if (Number(state.settings.rate ?? 1) === r) b.classList.add('active');
      b.textContent = r === 1 ? '正常' : r + 'x';
      b.onclick = () => {
        const st = currentStage();
        st.video.playbackRate = r;
        if (st.audio.src) st.audio.playbackRate = r;
        patch({ rate: r });
        menu.hidden = true;
        toast(`倍速 ${r}x`);
      };
      menu.appendChild(b);
    });
    $('#qualityMenu').hidden = true;
    menu.hidden = !menu.hidden;
  }

  /* ---------------------------- 侧栏 ---------------------------- */

  function showPanel(name) {
    $$('.vp-side-tab').forEach((b) => b.classList.toggle('active', b.dataset.panel === name));
    $$('.vp-panel').forEach((p) => p.classList.toggle('active', p.dataset.panel === name));
    // 面板切换会触发重排，可能打断视频合成层；强制当前舞台视频恢复不透明
    const now = currentStage();
    if (now) {
      now.el.style.opacity = '1';
      now.el.style.visibility = 'visible';
      if (now.video.readyState >= 2) now.video.classList.add('ready');
    }
    if (!P.open) return;
    const cur = now && now.item;
    if (name === 'related') loadRelated(cur);
    if (name === 'comment' && cur) loadComments(cur.aid, cur.aid !== CM.aid);
  }

  async function loadRelated(item) {
    if (!item) return;
    if (P.relFor === item.aid) return;
    P.relFor = item.aid;
    els.relList.replaceChildren();
    const loading = document.createElement('div');
    loading.className = 'side-empty';
    loading.textContent = '加载中…';
    els.relList.appendChild(loading);

    let list = [];
    if (item.bvid) list = await call(window.bili.related, item.bvid).catch(() => []);
    if (!list || !list.length) list = fallbackQueue(item);
    if (P.relFor !== item.aid) return;
    renderRelated(list, item);
  }

  function fallbackQueue(item) {
    const rest = P.list.slice(P.index + 1, P.index + 12);
    return rest.length ? rest : P.list.filter((x) => x.aid !== item.aid).slice(0, 10);
  }

  function renderRelated(list, item) {
    els.relList.replaceChildren();
    const items = (list || []).filter((x) => x && x.aid && x.aid !== item.aid).slice(0, 15);
    if (!items.length) {
      const empty = document.createElement('div');
      empty.className = 'side-empty';
      empty.textContent = '没有相关推荐';
      els.relList.appendChild(empty);
      return;
    }
    const frag = document.createDocumentFragment();
    items.forEach((r) => frag.appendChild(makeRelItem(r)));
    els.relList.appendChild(frag);
  }

  function makeRelItem(r) {
    const btn = document.createElement('button');
    btn.className = 'rel-item';

    const thumb = document.createElement('div');
    thumb.className = 'rel-thumb';
    const img = document.createElement('img');
    img.loading = 'lazy';
    img.referrerPolicy = 'no-referrer';
    img.src = coverUrl(r.cover);
    img.alt = '';
    thumb.appendChild(img);
    if (r.duration) {
      const d = document.createElement('span');
      d.className = 'dur';
      d.textContent = fmtDur(r.duration);
      thumb.appendChild(d);
    }

    const body = document.createElement('div');
    body.className = 'rel-body';
    const t = document.createElement('div');
    t.className = 'rel-title';
    t.textContent = r.title || '';
    const m = document.createElement('div');
    m.className = 'rel-meta';
    const up = document.createElement('span');
    up.className = 'up';
    up.textContent = r.up || '';
    const sep = document.createElement('span');
    sep.textContent = '·';
    const play = document.createElement('span');
    play.textContent = r.play || '';
    m.append(up, sep, play);
    body.append(t, m);

    btn.append(thumb, body);
    btn.onclick = () => playRelated(r);
    return btn;
  }

  function playRelated(r) {
    const exist = P.list.findIndex((x) => x.aid === r.aid);
    if (exist >= 0 && exist !== P.index) {
      go(exist);
      return;
    }
    P.list.splice(P.index + 1, 0, r);
    go(P.index + 1);
  }


  /* ---------------------------- 弹幕 ---------------------------- */

  /** 清弹幕层同时把固定弹幕槽位归零：只清 DOM 不重置槽位会让旧槽位永久占满，
   *  之后所有顶部/底部弹幕只能挤到同一个槽位 → 叠字 */
  function resetDmSlots(stage) {
    stage.dmTopSlots = [0, 0, 0, 0];
    stage.dmBottomSlots = [0, 0, 0];
  }

  function dmReset(stage) {
    stage.dm = null;
    resetDmSlots(stage);
    if (stage.layer) stage.layer.replaceChildren();
    if (stage.layer) stage.layer.style.opacity = String((state.settings.dmOpacity ?? 85) / 100);
  }

  async function loadDanmaku(stage, cid, aid, duration) {
    if (!cid || !state.settings.showDanmaku) { dmReset(stage); return; }
    const gen = stage.gen;
    try {
      const list = await call(window.bili.danmaku, cid, aid || 0, duration || 0);
      if (stage.gen !== gen) return;
      stage.dm = { list, idx: 0, lastT: 0 };
      resetDmSlots(stage);
      if (stage.layer) stage.layer.replaceChildren();
    } catch {
      dmReset(stage);
    }
  }

  function fitDmLayer(stage) {
    const layer = stage.layer;
    const v = stage.video;
    if (!layer || !v.videoWidth) return;
    const box = stage.el;
    const cw = box.clientWidth;
    const ch = box.clientHeight;
    // 弹幕铺满整个画面区（含左右模糊延伸），顶部让出返回按钮那一行
    const top = 38;
    layer.style.left = '0px';
    layer.style.top = top + 'px';
    layer.style.width = cw + 'px';
    layer.style.height = Math.max(0, ch - top) + 'px';
  }

  /** 弹幕速度（px/s）：慢 / 适中 / 快 */
  function dmSpeedPx() {
    const lv = Number(state.settings.dmSpeed) || 2;
    return lv <= 1 ? 92 : lv >= 3 ? 156 : 120;
  }

  /** 为滚动弹幕挑一个纵向位置（像原版客户端那样参差散开，不按固定轨道对齐）：
   *  把还在「尾巴未让开」的弹幕所占的纵向区间扣掉，然后在剩下的缝隙里随机落点；
   *  离让开只差 ≤0.5s 的视为可以让一点点（轻微重叠），避免大弹幕量视频疯狂丢弹幕。 */
  function pickDmY(stage, width, height, speed) {
    const layer = stage.layer;
    const area = Math.min(1, Math.max(0.1, stage._dmArea || ((state.settings.dmArea ?? 100) / 100)));
    const usable = Math.max(height + 4, (layer.clientHeight - 6) * area);
    const maxY = Math.max(0, usable - height);
    const now = performance.now();
    const allowMs = 520; // ≈ 120px/s 时约 60px 的尾部重叠
    const gap = 6;
    const hard = [];
    for (const ch of layer.children) {
      const m = ch.__dm;
      if (!m) continue;
      const age = now - m.t0;
      const clearMs = ((m.w + 26) / m.speed) * 1000;
      if (clearMs - age > allowMs) {
        hard.push([m.y - height - gap, m.y + m.h + gap]);
      }
    }
    hard.sort((a, b) => a[0] - b[0]);
    let cursor = 0;
    const free = [];
    for (const [rawA, rawB] of hard) {
      const a = Math.max(0, rawA);
      const b = Math.min(maxY, rawB);
      if (b <= 0 || a >= maxY) continue;
      if (a > cursor) free.push([cursor, a]);
      if (b > cursor) cursor = b;
      if (cursor >= maxY) break;
    }
    if (cursor < maxY) free.push([cursor, maxY]);
    if (!free.length) return -1;
    let total = 0;
    for (const [a, b] of free) total += Math.max(0, b - a);
    if (total <= 0) return -1;
    let r = Math.random() * total;
    for (const [a, b] of free) {
      const len = Math.max(0, b - a);
      if (r <= len) return a + Math.random() * len;
      r -= len;
    }
    const last = free[free.length - 1];
    return last[0] + Math.random() * (last[1] - last[0]);
  }

  function spawnDanmaku(stage, item) {
    const layer = stage.layer;
    if (!layer || layer.childElementCount > 160) return;
    const el = document.createElement('span');
    el.className = 'dm-item' + (item.self ? ' dm-self' : '');
    appendEmoteText(el, item.text, null, 'dm-emoji');
    const useColor = state.settings.dmColor !== false;
    el.style.color = useColor ? (item.color || '#ffffff') : '#ffffff';
    el.style.pointerEvents = 'auto';
    el.style.cursor = 'pointer';
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      showDmPop(el, item, stage);
    });
    const scale = stage._dmScale || ((state.settings.dmFont ?? 100) / 100);
    const size = Math.max(14, Math.min(28, item.size || 22)) * scale;
    el.style.fontSize = size + 'px';

    if (item.mode === 4 || item.mode === 5) {
      el.classList.add('dm-fixed');
      // 顶部/底部弹幕按槽位错开，否则同一时间来的几条会全叠在一行。
      // 槽位记「忙到什么时候」而不是布尔值（只清 DOM 的旧 bug 会让槽位永久占满，全部挤回第一行），
      // 槽位全忙时宁可丢掉这一条也不复用仍在显示的槽位。
      const isTop = item.mode === 5;
      const slots = isTop
        ? (stage.dmTopSlots || (stage.dmTopSlots = [0, 0, 0, 0]))
        : (stage.dmBottomSlots || (stage.dmBottomSlots = [0, 0, 0]));
      const now = performance.now();
      let idx = -1;
      for (let i = 0; i < slots.length; i++) {
        if (now >= (slots[i] || 0)) { idx = i; break; }
      }
      if (idx < 0) { el.remove(); return; }
      slots[idx] = now + 4000;
      if (isTop) {
        el.style.top = 5 + idx * 8 + '%';
        el.style.bottom = 'auto';
      } else {
        el.style.bottom = 8 + idx * 8 + '%';
        el.style.top = 'auto';
      }
      el.addEventListener('animationend', () => el.remove(), { once: true });
      layer.appendChild(el);
      return;
    }

    // 先测宽高，再在随机缝隙里落一个纵向位置（不按固定轨道对齐）
    el.style.visibility = 'hidden';
    layer.appendChild(el);
    const width = el.offsetWidth;
    const height = el.offsetHeight || Math.ceil(size * 1.3);
    const speed = dmSpeedPx();
    const y = pickDmY(stage, width, height, speed);
    if (y < 0) { el.remove(); return; }
    el.style.visibility = '';
    el.style.top = y.toFixed(1) + 'px';
    el.classList.add('dm-scroll');
    const dist = layer.clientWidth + width + 60;
    el.style.setProperty('--dm-dist', `-${dist}px`);
    const dur = dist / speed;
    el.style.animationDuration = dur.toFixed(2) + 's';
    el.__dm = { t0: performance.now(), y, w: width, h: height, speed };
    el.addEventListener('animationend', () => el.remove(), { once: true });
  }

  function tickDanmaku(stage) {
    const layer = stage.layer;
    const d = stage.dm;
    if (!layer) return;
    if (!state.settings.showDanmaku || !d || !d.list.length) {
      if (layer.childElementCount) layer.replaceChildren();
      resetDmSlots(stage);
      return;
    }
    const v = stage.video;
    if (v.paused) { layer.classList.add('paused'); return; }
    layer.classList.remove('paused');

    const t = v.currentTime;
    if (t < d.lastT - 0.6 || t > d.lastT + 2.5) {
      layer.replaceChildren();
      resetDmSlots(stage);
      d.idx = lowerBound(d.list, t - 0.3);
      d.lastT = t;
      return;
    }
    const horizon = t + 0.4;
    let guard = 0;
    while (d.idx < d.list.length && d.list[d.idx].t <= horizon && guard < 60) {
      spawnDanmaku(stage, d.list[d.idx]);
      d.idx += 1;
      guard += 1;
    }
    d.lastT = t;
  }

  function lowerBound(list, t) {
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid].t < t) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  /* ---------------------------- 弹幕操作条 ---------------------------- */

  let dmPopCtx = null;

  function showDmPop(el, item, stage) {
    const pop = $('#dmPop');
    const r = el.getBoundingClientRect();
    $('#dmPopText').textContent = item.text;
    const likeBtn = $('#dmPopLike');
    const cid = (stage.item && stage.item.cid) || 0;
    dmPopCtx = { item, el, cid, stage };
    likeBtn.dataset.on = '0';
    likeBtn.classList.remove('on');
    $('#dmPopLikeCount').textContent = '';
    // 暂停这条弹幕的滚动，方便操作
    el.style.animationPlayState = 'paused';
    el.classList.add('dm-active');
    pop.hidden = false;
    // 只显示操作条，弹幕文字靠原弹幕高亮，避免重复
    $('#dmPopText').hidden = true;
    const top = r.bottom + 10;
    const left = r.left + r.width / 2;
    pop.style.top = top + 'px';
    pop.style.left = Math.min(Math.max(left, 130), window.innerWidth - 130) + 'px';
  }

  function hideDmPop() {
    const pop = $('#dmPop');
    if (pop.hidden) return;
    pop.hidden = true;
    if (dmPopCtx && dmPopCtx.el) {
      dmPopCtx.el.style.animationPlayState = '';
      dmPopCtx.el.classList.remove('dm-active');
    }
    dmPopCtx = null;
  }

  async function likeDmPop() {
    if (!dmPopCtx) return;
    if (!state.profile) { needLogin({ code: -101 }); return; }
    const btn = $('#dmPopLike');
    const on = btn.dataset.on !== '1';
    const { item, cid } = dmPopCtx;
    if (!item.id) { toast('这条弹幕拿不到 ID'); return; }
    btn.disabled = true;
    try {
      await call(window.bili.dmThumbup, cid, item.id, on);
      btn.dataset.on = on ? '1' : '0';
      btn.classList.toggle('on', on);
      $('#dmPopLikeCount').textContent = on ? '1' : '';
      toast(on ? '点赞成功' : '已取消');
    } catch (e) {
      needLogin(e) || toast(e.message || '点赞失败');
    } finally {
      btn.disabled = false;
    }
  }

  async function copyDmPop() {
    if (!dmPopCtx) return;
    try {
      await navigator.clipboard.writeText(dmPopCtx.item.text);
      toast('已复制弹幕');
    } catch {
      toast('复制失败');
    }
  }

  /* ---------------------------- 图片查看 ---------------------------- */

  let lightboxTimer = 0;
  function openLightbox(src) {
    if (!src) return;
    clearTimeout(lightboxTimer);
    const box = $('#imgLightbox');
    box.classList.remove('closing');
    $('#imgLightboxImg').src = src;
    box.hidden = false;
  }

  function closeLightbox() {
    const box = $('#imgLightbox');
    if (box.hidden || box.classList.contains('closing')) return;
    box.classList.add('closing');
    clearTimeout(lightboxTimer);
    lightboxTimer = setTimeout(() => {
      box.hidden = true;
      box.classList.remove('closing');
      $('#imgLightboxImg').removeAttribute('src');
    }, 170);
  }

  /* ---------------------------- 评论 ---------------------------- */

  const CM = { aid: 0, pn: 1, sort: 2, total: 0, loading: false, done: false };

  function timeAgo(ts) {
    if (!ts) return '';
    const diff = Date.now() / 1000 - ts;
    if (diff < 60) return '刚刚';
    if (diff < 3600) return Math.floor(diff / 60) + '分钟前';
    if (diff < 86400) return Math.floor(diff / 3600) + '小时前';
    if (diff < 86400 * 30) return Math.floor(diff / 86400) + '天前';
    const d = new Date(ts * 1000);
    return `${d.getMonth() + 1}-${d.getDate()}`;
  }

  async function loadComments(aid, reset = true) {
    if (!aid || CM.loading) return;
    if (reset) {
      CM.aid = aid;
      CM.pn = 1;
      CM.total = 0;
      CM.done = false;
      setReplyTarget(0, 0, '');
      els.cmtList.replaceChildren();
    }
    if (CM.done) return;

    CM.loading = true;
    els.cmtLoading.hidden = false;
    try {
      const upMid = (currentStage().item && currentStage().item.upMid) || 0;
      const d = await call(window.bili.comments, aid, CM.pn, CM.sort, upMid);
      if (CM.aid !== aid) return;
      CM.total = (d.page && d.page.count) || 0;
      const list = d.list || [];
      list.forEach((r) => els.cmtList.appendChild(makeComment(r)));
      CM.pn += 1;
      if (!list.length || els.cmtList.childElementCount >= CM.total) CM.done = true;
      els.cmtMore.hidden = CM.done;
      if (!els.cmtList.childElementCount) {
        const empty = document.createElement('div');
        empty.className = 'cmt-empty';
        empty.textContent = '还没有评论';
        els.cmtList.appendChild(empty);
      }
    } catch (e) {
      toast(e.message || '评论加载失败');
    } finally {
      CM.loading = false;
      els.cmtLoading.hidden = true;
    }
  }

  function likeIconSvg(on) {
    return `<svg viewBox="0 0 24 24" width="13" height="13"><path d="M7 20V9.8l4.5-6c.9-1.2 2.7-.5 2.6 1l-.3 4h4.6c1.4 0 2.4 1.3 2.1 2.7l-1.3 6.3A2.6 2.6 0 0 1 16.7 20H7Z" fill="${on ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>`;
  }

  async function toggleCommentLike(btn, r, aid) {
    if (!state.profile) { needLogin({ code: -101 }); return; }
    const cur = btn.dataset.on === '1';
    const next = !cur;
    btn.disabled = true;
    try {
      await call(window.bili.commentLike, aid, r.rpid, next);
      r.liked = next;
      r.like = Math.max(0, (r.like || 0) + (next ? 1 : -1));
      btn.dataset.on = next ? '1' : '0';
      btn.classList.toggle('on', next);
      btn.innerHTML = likeIconSvg(next) + (r.like || '');
    } catch (e) {
      needLogin(e) || toast(e.message || '点赞失败');
    } finally {
      btn.disabled = false;
    }
  }

  /* ---------------------------- 发弹幕 / 发评论 ---------------------------- */

  async function sendDanmakuFrom(text, inputEl) {
    const st = currentStage();
    const item = st.item;
    if (!item) return;
    if (!state.profile) { needLogin({ code: -101 }); return; }
    if (!item.cid) { toast('视频信息还没加载完，稍等再发'); return; }
    const msg = String(text || '').trim();
    if (!msg) return;
    const progress = Math.floor((st.video.currentTime || 0) * 1000);
    try {
      await call(window.bili.dmSend, { aid: item.aid, cid: item.cid, msg, progress });
      if (inputEl) inputEl.value = '';
      toast('弹幕已发送');
      // 本地立即上屏：插进时间轴并马上生成一条（带 self 标记便于识别）
      if (st.dm && st.dm.list) {
        const mine = { t: progress / 1000, mode: 1, size: 25, color: '#fff', text: msg, self: true };
        const at = lowerBound(st.dm.list, mine.t);
        st.dm.list.splice(at, 0, mine);
        // 游标必须后移，否则 tick 会把这条再当新弹幕消费一次
        if (at < st.dm.idx) st.dm.idx += 1;
        // at === idx 时交给 tick 生成（它就在 horizon 内），这里再生成会出现两条重复
        if (at > st.dm.idx && state.settings.showDanmaku !== false) spawnDanmaku(st, mine);
      }
    } catch (e) {
      needLogin(e) || toast(e.message || '弹幕发送失败');
    }
  }

  const CMT_REPLY = { root: 0, parent: 0, name: '' };

  function setReplyTarget(root, parent, name) {
    CMT_REPLY.root = root || 0;
    CMT_REPLY.parent = parent || 0;
    CMT_REPLY.name = name || '';
    paintReplyHint();
  }

  function paintReplyHint() {
    const hint = $('#cmtReplyHint');
    const input = $('#cmtInput');
    if (!hint || !input) return;
    if (CMT_REPLY.root) {
      hint.hidden = false;
      $('#cmtReplyName').textContent = CMT_REPLY.name;
      input.placeholder = `回复 @${CMT_REPLY.name}：`;
    } else {
      hint.hidden = true;
      input.placeholder = '发一条友善的评论';
    }
  }

  function makeSelfComment(res) {
    const me = state.profile || {};
    return {
      rpid: res.rpid,
      mid: String(me.mid || ''),
      uname: me.uname || '我',
      avatar: me.face || '',
      level: me.level || 0,
      up: false,
      message: res.message,
      emotes: res.emotes || {},
      like: 0,
      liked: false,
      vip: Boolean(me.vip),
      pics: [],
      ctime: res.ctime,
      rcount: 0,
      replies: [],
    };
  }

  async function submitComment() {
    const item = currentStage().item;
    if (!item) return;
    if (!state.profile) { needLogin({ code: -101 }); return; }
    const input = $('#cmtInput');
    const msg = input.value.trim();
    if (!msg) return;
    const btn = $('#cmtSend');
    btn.disabled = true;
    try {
      const res = await call(window.bili.commentSend, item.aid, msg, CMT_REPLY.root, CMT_REPLY.parent);
      input.value = '';
      const target = CMT_REPLY.root;
      setReplyTarget(0, 0, '');
      toast(target ? '回复已发送' : '评论已发送');
      closeEmojiPanel();
      if (target) {
        // 回复已进服务器：挂进那层楼并展开，让用户马上看到自己发的内容
        const subLine = makeSubReplyLine({
          rpid: res.rpid, uname: (state.profile || {}).uname || '我',
          message: res.message, like: 0, liked: false, ctime: res.ctime,
        }, item.aid);
        const host = els.cmtList.querySelector(`[data-rpid="${target}"]`);
        const box = host && host.__subs;
        if (box) {
          box.appendChild(subLine);
          box.hidden = false;
          if (host.__more) host.__more.textContent = '收起回复';
        }
      } else {
        CM.total += 1;
        setText('.js-comment-count', fmtNum(CM.total));
        const emptyEl = els.cmtList.querySelector('.cmt-empty');
        if (emptyEl) emptyEl.remove();
        els.cmtList.prepend(makeComment(makeSelfComment(res)));
      }
    } catch (e) {
      needLogin(e) || toast(e.message || '评论发送失败');
    } finally {
      btn.disabled = false;
    }
  }

  function makeSubReplyLine(sr, aid) {
    const line = document.createElement('div');
    line.className = 'cmt-sub';
    const inner = document.createElement('div');
    inner.className = 'cmt-sub-main';
    const b = document.createElement('b');
    b.textContent = sr.uname + '：';
    inner.appendChild(b);
    const msgSpan = document.createElement('span');
    appendEmoteText(msgSpan, sr.message, sr.emotes);
    inner.appendChild(msgSpan);
    const like = document.createElement('button');
    like.className = 'cmt-sub-like';
    like.dataset.on = sr.liked ? '1' : '0';
    like.classList.toggle('on', Boolean(sr.liked));
    like.innerHTML = likeIconSvg(sr.liked) + (sr.like || '');
    like.onclick = () => toggleCommentLike(like, sr, aid);
    line.append(inner, like);
    return line;
  }

  function makeComment(r) {
    const wrap = document.createElement('div');
    wrap.className = 'cmt-item';
    wrap.dataset.rpid = r.rpid;

    const avatar = document.createElement('img');
    avatar.className = 'cmt-avatar';
    avatar.loading = 'lazy';
    avatar.referrerPolicy = 'no-referrer';
    avatar.src = r.avatar || '';
    avatar.alt = '';

    const body = document.createElement('div');
    body.className = 'cmt-body';

    const user = document.createElement('div');
    user.className = 'cmt-user';
    const name = document.createElement('b');
    name.textContent = r.uname || '';
    if (r.vip) name.className = 'vip-name';
    user.appendChild(name);
    if (r.level) {
      const lv = document.createElement('span');
      lv.className = 'lv' + (r.level >= 4 ? ' high' : '');
      lv.textContent = 'Lv' + r.level;
      user.appendChild(lv);
    }
    if (r.up) {
      const tag = document.createElement('span');
      tag.className = 'up-tag';
      tag.textContent = 'UP';
      user.appendChild(tag);
    }

    const text = document.createElement('div');
    text.className = 'cmt-text';
    appendEmoteText(text, r.message || '', r.emotes);

    let picsEl = null;
    if (r.pics && r.pics.length) {
      picsEl = document.createElement('div');
      picsEl.className = 'cmt-pics';
      r.pics.forEach((src) => {
        const im = document.createElement('img');
        im.loading = 'lazy';
        im.referrerPolicy = 'no-referrer';
        im.src = src;
        im.alt = '';
        im.onclick = () => openLightbox(src);
        picsEl.appendChild(im);
      });
    }

    const foot = document.createElement('div');
    foot.className = 'cmt-foot';
    const time = document.createElement('span');
    time.textContent = timeAgo(r.ctime);
    const like = document.createElement('button');
    like.className = 'cmt-like';
    like.dataset.on = r.liked ? '1' : '0';
    like.classList.toggle('on', Boolean(r.liked));
    like.innerHTML = likeIconSvg(r.liked) + (r.like || '');
    like.onclick = () => toggleCommentLike(like, r, CM.aid);
    const replyBtn = document.createElement('button');
    replyBtn.className = 'cmt-reply';
    replyBtn.textContent = '回复';
    replyBtn.onclick = () => {
      setReplyTarget(Number(r.rpid), Number(r.rpid), r.uname);
      $('#cmtInput').focus();
    };
    foot.append(time, like, replyBtn);

    // 楼中楼容器提前建好（空的先藏起来）：发回复时哪怕楼没展开过也有地方挂，
    // 否则回复发出去了却在界面上凭空消失。
    const subBox = document.createElement('div');
    subBox.className = 'cmt-subs';
    subBox.hidden = true;
    let subLoaded = false;
    let more = null;
    if (r.rcount > 0) {
      more = document.createElement('button');
      more.textContent = `查看 ${r.rcount} 条回复`;
      more.onclick = async () => {
        if (subLoaded) { subBox.hidden = !subBox.hidden; more.textContent = subBox.hidden ? `查看 ${r.rcount} 条回复` : '收起回复'; return; }
        more.textContent = '加载中…';
        try {
          const subs = await call(window.bili.replies, CM.aid, r.rpid);
          subBox.replaceChildren();
          subs.forEach((sr) => subBox.appendChild(makeSubReplyLine(sr, CM.aid)));
          subLoaded = true;
          subBox.hidden = false;
          more.textContent = '收起回复';
        } catch {
          more.textContent = '加载失败，点击重试';
        }
      };
      foot.appendChild(more);
    }
    wrap.__subs = subBox;
    wrap.__more = more;

    body.append(user, text);
    if (picsEl) body.appendChild(picsEl);
    body.appendChild(foot);
    body.appendChild(subBox);
    wrap.append(avatar, body);
    return wrap;
  }

  /* ---------------------------- 收藏夹 ---------------------------- */

  async function openFavModal() {
    const item = currentStage().item;
    if (!item) return;
    if (!state.profile) { needLogin({ code: -101 }); return; }
    els.favModal.hidden = false;
    els.favList.replaceChildren();
    const tip = document.createElement('div');
    tip.className = 'cmt-loading';
    tip.textContent = '加载收藏夹…';
    els.favList.appendChild(tip);
    try {
      const folders = await call(window.bili.favFolders);
      els.favList.replaceChildren();
      if (!folders.length) {
        const empty = document.createElement('div');
        empty.className = 'cmt-empty';
        empty.textContent = '还没有收藏夹';
        els.favList.appendChild(empty);
        return;
      }
      folders.forEach((f) => {
        const btn = document.createElement('button');
        btn.className = 'fav-item';
        const name = document.createElement('span');
        name.textContent = (f.isDefault ? '默认收藏夹 · ' : '') + f.name;
        const cnt = document.createElement('small');
        cnt.textContent = `${f.count || 0} 个视频`;
        btn.append(name, cnt);
        btn.onclick = async () => {
          btn.disabled = true;
          try {
            await call(window.bili.favoriteTo, item.aid, f.id);
            $$('.js-fav').forEach((b) => { b.dataset.on = '1'; });
            pulseActs('.js-fav');
            hideModal(els.favModal);
            toast(`已收藏到「${f.name}」`);
          } catch (e) {
            btn.disabled = false;
            needLogin(e) || toast(e.message || '收藏失败');
          }
        };
        els.favList.appendChild(btn);
      });
    } catch (e) {
      els.favList.replaceChildren();
      const err = document.createElement('div');
      err.className = 'cmt-empty';
      err.textContent = e.message || '收藏夹加载失败';
      els.favList.appendChild(err);
    }
  }

  /* ---------------------------- 互动 ---------------------------- */

  async function toggleLike() {
    const item = currentStage().item;
    if (!item) return;
    const on = $('.js-like').dataset.on !== '1';
    try {
      if (on) await call(window.bili.like, item.aid, true);
      else await call(window.bili.unlike, item.aid);
      $$('.js-like').forEach((b) => { b.dataset.on = on ? '1' : '0'; });
      toast(on ? '已点赞' : '取消点赞');
    } catch (e) { needLogin(e) || toast(e.message || '操作失败'); }
  }

  async function toggleFav() {
    const item = currentStage().item;
    if (!item) return;
    const on = $('.js-fav').dataset.on !== '1';
    if (on) { openFavModal(); return; }
    try {
      await call(window.bili.unfavorite, item.aid);
      $$('.js-fav').forEach((b) => { b.dataset.on = '0'; });
      toast('已取消收藏');
    } catch (e) { needLogin(e) || toast(e.message || '操作失败'); }
  }

  /** 一键三连 / 投币 / 收藏成功时让对应图标弹一下（三个位置的同名按钮一起） */
  function pulseActs(sel) {
    $$(sel).forEach((b) => {
      b.classList.remove('act-pop');
      void b.offsetWidth;
      b.classList.add('act-pop');
      clearTimeout(b._popTimer);
      b._popTimer = setTimeout(() => b.classList.remove('act-pop'), 620);
    });
  }

  async function doCoin() {
    const item = currentStage().item;
    if (!item) return;
    try {
      await call(window.bili.coin, item.aid, 2, false);
      $$('.js-coin').forEach((b) => { b.dataset.on = '1'; });
      pulseActs('.js-coin');
      toast('已投 2 枚硬币');
      const v = await call(window.bili.view, item.aid).catch(() => null);
      if (v && v.stat) setText('.js-coin-count', fmtNum(v.stat.coin));
    } catch (e) { needLogin(e) || toast(e.message || '投币失败'); }
  }

  const LIKE_HOLD_MS = 3000;
  const LIKE_RING_CIRC = 2 * Math.PI * 20;

  async function doTriple() {
    const item = currentStage().item;
    if (!item) return;
    if (!state.profile) { needLogin({ code: -101 }); return; }
    const done = [];
    let firstErr = '';
    // 点赞
    if ($('.js-like').dataset.on !== '1') {
      try {
        await call(window.bili.like, item.aid, true);
        $$('.js-like').forEach((b) => { b.dataset.on = '1'; });
        done.push('点赞');
      } catch (e) {
        firstErr = firstErr || e.message || '点赞失败';
      }
    }
    // 投币 2 枚
    try {
      await call(window.bili.coin, item.aid, 2, false);
      $$('.js-coin').forEach((b) => { b.dataset.on = '1'; });
      pulseActs('.js-coin');
      done.push('投币');
    } catch (e) {
      firstErr = firstErr || e.message || '投币失败';
    }
    // 收藏到默认收藏夹
    if ($('.js-fav').dataset.on !== '1') {
      try {
        await call(window.bili.favorite, item.aid);
        $$('.js-fav').forEach((b) => { b.dataset.on = '1'; });
        pulseActs('.js-fav');
        done.push('收藏');
      } catch (e) {
        firstErr = firstErr || e.message || '收藏失败';
      }
    }
    const v = await call(window.bili.view, item.aid).catch(() => null);
    if (v && v.stat) {
      setText('.js-like-count', fmtNum(v.stat.like) || '点赞');
      setText('.js-coin-count', fmtNum(v.stat.coin) || '投币');
      setText('.js-fav-count', fmtNum(v.stat.favorite) || '收藏');
    }
    if (done.length) {
      const extra = firstErr && !/已/.test(firstErr) ? `（${firstErr}）` : '';
      toast('一键三连：' + done.join(' + ') + extra);
    } else if (firstErr && !/已/.test(firstErr)) toast(firstErr);
    else toast('已经三连过啦');
  }

  function attachLikeLongPress(btn) {
    let raf = 0;
    let ring = null;
    let prog = null;
    let fired = false;
    let startTs = 0;
    let armTimer = 0;

    function disarm() {
      if (armTimer) {
        clearTimeout(armTimer);
        armTimer = 0;
      }
    }

    function removeRing(delay) {
      cancelAnimationFrame(raf);
      raf = 0;
      const el = ring;
      ring = null;
      prog = null;
      if (!el) return;
      if (delay) setTimeout(() => el.remove(), delay);
      else el.remove();
    }

    function cancel() {
      disarm();
      if (fired) return;
      removeRing(0);
    }

    // 按住 0.3 秒后才开始画圆环，避免轻点/短按就闪出圈圈
    function beginRing() {
      const svg = btn.querySelector('svg');
      if (!svg || !P.open) return;
      const br = btn.getBoundingClientRect();
      const ir = svg.getBoundingClientRect();
      if (!br.width || !ir.width) return;
      const size = Math.max(ir.width, ir.height) + 18;
      ring = document.createElement('span');
      ring.className = 'like-ring';
      ring.style.width = size + 'px';
      ring.style.height = size + 'px';
      ring.style.left = (ir.left + ir.width / 2 - br.left) + 'px';
      ring.style.top = (ir.top + ir.height / 2 - br.top) + 'px';
      ring.innerHTML = '<svg viewBox="0 0 48 48"><circle class="lr-track" cx="24" cy="24" r="20"/><circle class="lr-prog" cx="24" cy="24" r="20"/></svg>';
      btn.appendChild(ring);
      prog = ring.querySelector('.lr-prog');
      prog.style.strokeDasharray = LIKE_RING_CIRC.toFixed(2);
      prog.style.strokeDashoffset = LIKE_RING_CIRC.toFixed(2);
      startTs = performance.now();
      const tick = (now) => {
        if (!prog) return;
        const p = Math.min(1, (now - startTs) / LIKE_HOLD_MS);
        prog.style.strokeDashoffset = (LIKE_RING_CIRC * (1 - p)).toFixed(2);
        if (p >= 1) {
          fired = true;
          btn._longFired = true;
          if (ring) ring.classList.add('done');
          removeRing(240);
          doTriple();
          return;
        }
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }

    btn.addEventListener('pointerdown', (e) => {
      if (!P.open) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (!btn.querySelector('svg')) return;
      fired = false;
      btn._longFired = false;
      disarm();
      removeRing(0);
      armTimer = setTimeout(() => {
        armTimer = 0;
        beginRing();
      }, 300);
    });
    btn.addEventListener('pointerup', cancel);
    btn.addEventListener('pointerleave', cancel);
    btn.addEventListener('pointercancel', cancel);
    btn.addEventListener('contextmenu', (e) => { if (ring || armTimer) e.preventDefault(); });
  }

  async function addLater() {
    const item = currentStage().item;
    if (!item) return;
    try {
      await call(window.bili.addToView, item.aid);
      toast('已加入稍后再看');
    } catch (e) { needLogin(e) || toast(e.message || '操作失败'); }
  }

  async function toggleFollow() {
    const btn = $('.js-follow');
    const mid = Number(btn.dataset.mid) || 0;
    if (!mid) { toast('还没拿到 UP 信息'); return; }
    const on = btn.dataset.on !== '1';
    try {
      await call(window.bili.follow, mid, on);
      $$('.js-follow').forEach((b) => {
        b.dataset.on = on ? '1' : '0';
        b.textContent = on ? '已关注' : '关注';
        b.classList.toggle('on', on);
      });
      toast(on ? '已关注' : '已取消关注');
    } catch (e) { needLogin(e) || toast(e.message || '操作失败'); }
  }

  function openDetail() {
    const item = currentStage().item;
    if (!item) return;
    window.bili.openExternal(
      item.bvid ? `https://www.bilibili.com/video/${item.bvid}` : `https://www.bilibili.com/video/av${item.aid}`
    );
  }

  async function shareVideo(btn) {
    const item = currentStage().item;
    if (!item) return;
    const url = item.bvid
      ? `https://www.bilibili.com/video/${item.bvid}`
      : `https://www.bilibili.com/video/av${item.aid}`;
    try {
      await navigator.clipboard.writeText(url);
      toast('链接已复制', 2000, btn || null);
    } catch {
      toast(url, 3200, btn || null);
    }
  }

  function charge() {
    const mid = Number($('.js-follow').dataset.mid) || 0;
    if (mid) window.bili.openExternal(`https://space.bilibili.com/${mid}`);
  }

  function toggleMute() {
    const muted = !state.settings.muted;
    patch({ muted });
    stages.forEach((s) => {
      s.audio.muted = muted;
      if (s.mode === 'durl') s.video.muted = muted;
    });
    $$('.js-mute').forEach((b) => b.classList.toggle('on', muted));
    const wave = $('#muteWave');
    if (wave) wave.style.opacity = muted ? '0.2' : '1';
  }

  function toggleFit() {
    const next = state.settings.fit === 'cover' ? 'contain' : 'cover';
    patch({ fit: next });
    els.player.classList.toggle('fit-cover', next === 'cover');
    stages.forEach((st) => fitDmLayer(st));
    toast(next === 'cover' ? '铺满：裁掉黑边' : '适应：完整画面');
  }

  /* ---------------------------- 热搜 ---------------------------- */

  const HOTWORD_BLOCK = /领导人|主席|总书记|中央|国务院|政府|外交|建交|建党|共产党|国民党|总统|首相|元首|会晤|访华|中美|中俄|俄乌|大选|选举|议会|法案|立法|台独|港独|疆独|藏独|台湾|香港|澳门|西藏|新疆|南海|钓鱼岛|制裁|关税|抗议|游行|示威|解放军|军方|军队|军演|导弹|核武|特朗普|拜登|普京|泽连斯基|习近平|以色列|巴勒斯坦|加沙|伊朗|朝鲜|六四|文革/;

  async function loadHotwords() {
    try {
      const list = await call(window.bili.hotword);
      const safe = (list || []).filter((w) => w && !HOTWORD_BLOCK.test(w));
      state.hotwords = safe;
      setText('.js-search-text', safe.length ? `搜索 · ${safe[0]}` : '搜索');
    } catch {
      setText('.js-search-text', '搜索');
    }
  }

  /* ---------------------------- 登录 ---------------------------- */

  function openLogin() {
    if (state.profile) { switchView('recommend'); return; }
    $('#loginModal').hidden = false;
    startQr();
  }

  function closeLogin() {
    hideModal($('#loginModal'));
    clearInterval(state.loginPolling);
  }

  async function startQr() {
    const img = $('#qrImg');
    const mask = $('#qrMask');
    const status = $('#qrStatus');
    mask.hidden = true;
    status.textContent = '正在获取二维码…';
    clearInterval(state.loginPolling);
    try {
      const qr = await call(window.bili.loginQr);
      img.src = qr.dataUrl;
      status.textContent = '用手机 B 站扫码 → 确认登录';
      state.loginPolling = setInterval(async () => {
        try {
          const r = await call(window.bili.loginPoll, qr.key);
          if (r.code === 0) {
            clearInterval(state.loginPolling);
            status.textContent = '登录成功';
            await refreshAccount();
            toast('登录成功，推荐流开始跟着你走');
            setTimeout(() => {
              closeLogin();
              state.lists.recommend = [];
              state.cursor.recommend = 1;
              // 登录后换推荐流：一页只有 10 条，必须补满屏幕，否则只显示 10 条
              if (state.view === 'recommend') loadList('recommend', true).then(() => ensureFilled('recommend'));
            }, 600);
          } else if (r.code === 86038) {
            clearInterval(state.loginPolling);
            // 二维码只有 180 秒，过期就自动换一张，别让用户回来发现扫不了
            status.textContent = '二维码已刷新，请重新扫描';
            setTimeout(() => { if (!$('#loginModal').hidden) startQr(); }, 700);
          } else {
            status.textContent = r.message;
          }
        } catch (e) {
          status.textContent = e.message || '轮询失败';
        }
      }, 2000);
    } catch (e) {
      status.textContent = e.message || '获取二维码失败';
      mask.hidden = false;
    }
  }

  /* ---------------------------- 设置 ---------------------------- */

  async function loadSettingsForm() {
    const s = await window.bili.getSettings();
    state.settings = s;
    $('#layoutSelect').value = s.layout === 'vertical' ? 'vertical' : 'theater';
    $('#bgSelect').value = s.bg === 'black' ? 'black' : 'blur';
    $('#switchSelect').value = ['left', 'right', 'simple'].includes(s.switchPos) ? s.switchPos : 'left';
    $('#animSelect').value = s.anim === 'fade' ? 'fade' : 'slide';
    $('#qnSelect').value = String(s.qn || 80);
    $('#fitSelect').value = s.fit || 'contain';
    $('#reportSelect').checked = s.reportProgress !== false;
    $('#dmSelect').checked = s.showDanmaku !== false;
    $('#autoplaySelect').checked = Boolean(s.autoplay);
    $('#loopSelect').checked = Boolean(s.loop);
    $('#newWindowSelect').checked = Boolean(s.openInNewWindow);
    $('#themeSelect').value = ['dark', 'light', 'system'].includes(s.theme) ? s.theme : 'system';
    $('#micaSelect').checked = Boolean(s.mica);

    try {
      const env = await window.bili.envInfo();
      state.micaSupported = Boolean(env && env.mica);
    } catch {
      state.micaSupported = false;
    }
    $('#micaSelect').disabled = !state.micaSupported;
    $('#micaNote').hidden = state.micaSupported;
    $$('.set-row select').forEach((sel) => { if (sel.__syncLabel) sel.__syncLabel(); });
    syncMicaStrengthUi();
  }

  /** 强度滑杆 / 材质下拉的显示与可用状态（Mica 关掉时置灰） */
  function syncMicaStrengthUi() {
    const raw = Number(state.settings.micaStrength);
    const v = Math.max(0, Math.min(100, Number.isFinite(raw) ? raw : 80));
    const slider = $('#micaStrength');
    if (slider) slider.value = String(v);
    const label = $('#micaStrengthVal');
    if (label) label.textContent = String(v);
    const off = !state.micaSupported || !state.settings.mica;
    const row = $('#micaStrengthRow');
    if (row) row.classList.toggle('disabled', off);
    const modeSel = $('#micaMode');
    if (modeSel) {
      modeSel.value = state.settings.micaMode || 'strong';
      if (modeSel.__syncLabel) modeSel.__syncLabel();
    }
    const modeRow = $('#micaModeRow');
    if (modeRow) modeRow.classList.toggle('disabled', off);
  }

  async function patch(p) {
    const s = await window.bili.patchSettings(p);
    state.settings = { ...state.settings, ...s };
  }

  /* ---------------------------- 事件 ---------------------------- */

  els.nav.addEventListener('click', (e) => {
    const btn = e.target.closest('.nav-item');
    if (btn && btn.dataset.view) switchView(btn.dataset.view);
  });
  els.tabs.addEventListener('click', (e) => {
    const btn = e.target.closest('.tab');
    if (btn && btn.dataset.view) switchView(btn.dataset.view);
  });

  $('#logoBtn').onclick = (e) => { e.preventDefault(); switchView('recommend'); };
  $('#settingsBtn').onclick = () => switchView('settings');
  $('#aboutMail').onclick = async () => {
    try {
      await navigator.clipboard.writeText('Francis_442024@outlook.com');
      toast('邮箱已复制', 1600);
    } catch { toast('复制失败'); }
  };
  $('#ddClose').onclick = closeDynDetail;
  $('#ddCmt').onclick = () => $('#ddInput').focus();
  $('#ddShare').onclick = () => {
    if (ddData) window.bili.openExternal(`https://t.bilibili.com/${ddData.id}`);
  };
  $('#ddLike').onclick = async () => {
    if (!ddData) return;
    if (!state.profile) { needLogin({ code: -101 }); return; }
    const btn = $('#ddLike');
    const on = btn.dataset.on !== '1';
    try {
      await call(window.bili.dynLike, ddData.id, on);
      ddData.liked = on;
      ddData.stat.like = Math.max(0, (ddData.stat.like || 0) + (on ? 1 : -1));
      btn.dataset.on = on ? '1' : '0';
      btn.classList.toggle('on', on);
      $('#ddLikeCount').textContent = ddData.stat.like;
    } catch (e) {
      needLogin(e) || toast(e.message || '点赞失败');
    }
  };
  const sendDd = async () => {
    if (!state.profile) { needLogin({ code: -101 }); return; }
    if (!ddData) return;
    const input = $('#ddInput');
    const text = input.value.trim();
    if (!text) return;
    const { oid, type } = ddOid();
    try {
      await call(window.bili.commentSend, oid, text, 0, 0, type);
      input.value = '';
      toast('评论已发送');
      ddData.stat.comment = (ddData.stat.comment || 0) + 1;
      $('#ddCmtCount').textContent = ddData.stat.comment;
      loadDdComments();
    } catch (e) {
      needLogin(e) || toast(e.message || '发送失败');
    }
  };
  $('#ddSend').onclick = sendDd;
  $('#ddInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') sendDd(); });
  const toggleEmojiPicker = (btn, input) => {
    const panel = $('#emojiPanel');
    if (!panel) return;
    if (!panel.hidden && emojiTargetInput === input) { closeEmojiPanel(); return; }
    openEmojiPanel(btn, input);
  };
  $('#cmtEmojiBtn').onclick = (e) => { e.stopPropagation(); toggleEmojiPicker(e.currentTarget, $('#cmtInput')); };
  $('#ddEmojiBtn').onclick = (e) => { e.stopPropagation(); toggleEmojiPicker(e.currentTarget, $('#ddInput')); };
  document.addEventListener('click', (e) => {
    const panel = $('#emojiPanel');
    if (!panel || panel.hidden) return;
    if (e.target.closest('#emojiPanel') || e.target.closest('#cmtEmojiBtn') || e.target.closest('#ddEmojiBtn')) return;
    closeEmojiPanel();
  });
  $$('.about-link').forEach((b) => {
    b.onclick = () => {
      const u = b.dataset.url;
      if (!u || u === '__soon__') { toast('官网还在路上，敬请期待'); return; }
      window.bili.openExternal(u);
    };
  });
  bindPlayerUi();
  $('#dmPopLike').onclick = likeDmPop;
  $('#dmPopCopy').onclick = copyDmPop;
  $('#dmPopReport').onclick = () => { toast('举报已提交（示意）'); hideDmPop(); };
  $('#imgLightboxClose').onclick = closeLightbox;
  $('#imgLightbox').onclick = (e) => { if (e.target.id === 'imgLightbox') closeLightbox(); };
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closeLightbox(); hideDmPop(); closeEmojiPanel(); }
  });
  document.addEventListener('click', (e) => {
    if (e.target.closest('#dmPop') || e.target.closest('.dm-item')) return;
    hideDmPop();
  });
  $('#accountBtn').onclick = () => toggleUserPop();

  els.content.addEventListener('scroll', () => {
    const el = els.content;
    if (el.scrollTop + el.clientHeight < el.scrollHeight - 320) return;
    const v = state.view;
    if (state.loading || state.exhausted[v]) return;
    if (v === 'toview' || v === 'history' || v === 'fav' || v === 'rank' || v === 'dynamic') return;
    loadList(v);
  });

  $('#minePage').addEventListener('scroll', () => {
    if (state.mineTab !== 'fav' || !mineFavState.hasMore || mineFavState.loading) return;
    const el = $('#minePage');
    if (el.scrollTop + el.clientHeight < el.scrollHeight - 300) return;
    loadMineFavPage(false);
  });

  $('#searchForm').addEventListener('submit', (e) => {
    e.preventDefault();
    submitSearch(els.searchInput.value.trim());
  });
  els.searchInput.addEventListener('focus', () => openSearchPanel());
  // 中文输入法组合中（还没选字，输入框里是拼音）也要及时出候选：不再等 compositionend
  els.searchInput.addEventListener('input', () => syncSearchPanelContent());
  els.searchInput.addEventListener('compositionend', () => syncSearchPanelContent());
  $('#spClear').onclick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    try { localStorage.removeItem(SEARCH_HISTORY_KEY); } catch { /* ignore */ }
    renderSearchPanel();
  };
  document.addEventListener('click', (e) => {
    if (e.target.closest('#searchForm') || e.target.closest('#searchPanel')) return;
    hideSearchPanel();
  });

  /* ---------------------------- 搜索面板（历史 + 热搜） ---------------------------- */

  const SEARCH_HISTORY_KEY = 'bfSearchHistory';

  function getSearchHistory() {
    try {
      const raw = JSON.parse(localStorage.getItem(SEARCH_HISTORY_KEY) || '[]');
      return Array.isArray(raw) ? raw.filter((x) => typeof x === 'string').slice(0, 10) : [];
    } catch { return []; }
  }

  function pushSearchHistory(kw) {
    if (!kw) return;
    const h = getSearchHistory().filter((x) => x !== kw);
    h.unshift(kw);
    try { localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(h.slice(0, 10))); } catch { /* ignore */ }
  }

  function renderSearchPanel() {
    const panel = $('#searchPanel');
    if (!panel) return;
    const sugSec = $('#spSugSec');
    if (sugSec) sugSec.hidden = true;
    const hotSec = $('#spHotSec');
    if (hotSec) hotSec.hidden = false;
    const hist = getSearchHistory();
    const histWrap = $('#spHistory');
    const histSec = $('#spHistorySec');
    histWrap.replaceChildren();
    if (!hist.length) {
      histSec.hidden = true;
    } else {
      histSec.hidden = false;
      hist.forEach((kw) => {
        const b = document.createElement('button');
        b.className = 'sp-chip';
        b.textContent = kw;
        b.title = kw;
        b.onclick = () => submitSearch(kw);
        histWrap.appendChild(b);
      });
    }
    const hotWrap = $('#spHot');
    hotWrap.replaceChildren();
    const hot = state.hotwords || [];
    if (!hot.length) {
      const p = document.createElement('div');
      p.className = 'sp-empty';
      p.textContent = '热搜加载中…';
      hotWrap.appendChild(p);
      // 防递归：只触发一次加载
      if (!renderSearchPanel.loading) {
        renderSearchPanel.loading = true;
        loadHotwords().then(() => {
          renderSearchPanel.loading = false;
          const pn = $('#searchPanel');
          if (pn && !pn.hidden && !els.searchInput.value.trim()) renderSearchPanel();
        });
      }
    } else {
      hot.forEach((kw, i) => {
        const b = document.createElement('button');
        b.className = 'sp-hot-item';
        const n = document.createElement('i');
        n.textContent = String(i + 1);
        const sp = document.createElement('span');
        sp.textContent = kw;
        sp.title = kw;
        b.append(n, sp);
        b.onclick = () => submitSearch(kw);
        hotWrap.appendChild(b);
      });
    }
  }


  /* ---------------- 搜索面板：开合动画 + 输入建议（中文/拼音） ---------------- */

  let searchPanelCloseTimer = 0;
  let searchSugTimer = 0;
  let searchSugSeq = 0;

  function openSearchPanel() {
    const panel = $('#searchPanel');
    if (!panel) return;
    clearTimeout(searchPanelCloseTimer);
    panel.classList.remove('closing');
    panel.hidden = false;
    syncSearchPanelContent();
  }

  function hideSearchPanel(instant) {
    const panel = $('#searchPanel');
    if (!panel || panel.hidden || panel.classList.contains('closing')) return;
    clearTimeout(searchSugTimer);
    clearTimeout(searchPanelCloseTimer);
    if (instant) {
      panel.hidden = true;
      panel.classList.remove('closing');
      return;
    }
    panel.classList.add('closing');
    searchPanelCloseTimer = setTimeout(() => {
      panel.hidden = true;
      panel.classList.remove('closing');
    }, 150);
  }

  function syncSearchPanelContent() {
    const q = els.searchInput.value.trim();
    const sugSec = $('#spSugSec');
    if (!q) {
      clearTimeout(searchSugTimer);
      searchSugSeq += 1;
      renderSearchPanel();
      if (sugSec) sugSec.hidden = true;
      return;
    }
    const histSec = $('#spHistorySec');
    const hotSec = $('#spHotSec');
    if (histSec) histSec.hidden = true;
    if (hotSec) hotSec.hidden = true;
    if (sugSec) sugSec.hidden = false;
    const box = $('#spSug');
    if (box && !box.childElementCount) {
      const p = document.createElement('div');
      p.className = 'sp-empty';
      p.textContent = '搜索建议加载中…';
      box.replaceChildren(p);
    }
    clearTimeout(searchSugTimer);
    const seq = ++searchSugSeq;
    searchSugTimer = setTimeout(async () => {
      let list = [];
      try { list = await call(window.bili.searchSuggest, q); } catch { list = []; }
      if (seq !== searchSugSeq) return;
      if (els.searchInput.value.trim() !== q) return;
      renderSearchSuggestions(list, q);
    }, 120);
  }

  function decodeSugEntities(str) {
    return String(str || '')
      .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'");
  }

  /** B 站返回的 name 带 <em class="suggest_high_light"> 高亮：按文本节点拆开渲染，不直接 innerHTML */
  function appendSugName(el, raw) {
    const s = String(raw || '');
    const re = /<em class="suggest_high_light">([\s\S]*?)<\/em>/g;
    let last = 0;
    let m;
    while ((m = re.exec(s))) {
      if (m.index > last) el.appendChild(document.createTextNode(decodeSugEntities(s.slice(last, m.index))));
      const em = document.createElement('em');
      em.className = 'sp-sug-hi';
      em.textContent = decodeSugEntities(m[1]);
      el.appendChild(em);
      last = re.lastIndex;
    }
    if (last < s.length) el.appendChild(document.createTextNode(decodeSugEntities(s.slice(last))));
  }

  function renderSearchSuggestions(list, q) {
    const box = $('#spSug');
    if (!box) return;
    box.replaceChildren();
    if (!list || !list.length) {
      const p = document.createElement('div');
      p.className = 'sp-empty';
      p.textContent = `没有搜索建议，回车直接搜索「${q}」`;
      box.appendChild(p);
      return;
    }
    list.forEach((it) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'sp-sug-item';
      appendSugName(b, it.name || it.value);
      b.onclick = () => submitSearch(it.value);
      box.appendChild(b);
    });
  }

  /* ---------------------------- 关注按钮 ---------------------------- */

  /** 关注 / 已关注按钮的通用逻辑：空间主页和搜索的 UP 主卡片共用。 */
  function wireFollowButton(btn, getMid) {
    btn.onclick = async () => {
      const mid = getMid();
      if (!mid) return;
      if (!state.profile) { needLogin({ code: -101 }); return; }
      if (btn.classList.contains('busy')) return;
      btn.classList.add('busy');
      const on = !btn.classList.contains('on');
      try {
        await call(window.bili.modifyFollow, mid, on);
        btn.classList.toggle('on', on);
        btn.textContent = on ? '已关注' : '关注';
        toast(on ? '已关注' : '已取消关注');
      } catch (e) {
        needLogin(e) || toast(e.message || '操作失败');
      } finally {
        btn.classList.remove('busy');
      }
    };
  }

  /* ---------------------------- 搜索结果 · UP 主卡片 ---------------------------- */

  const upCard = { keyword: '', mid: 0 };

  /** 卡片放在 #content 里，只有搜索视图才看得到它 */
  function syncUpCard(view) {
    const box = $('#upCard');
    box.hidden = !(view === 'search' && box.dataset.ready === '1');
  }

  function upCardDateText(ts) {
    if (!ts) return '';
    const diff = Math.floor(Date.now() / 1000) - ts;
    if (diff < 3600) return Math.max(1, Math.floor(diff / 60)) + '分钟前';
    if (diff < 86400) return Math.floor(diff / 3600) + '小时前';
    return spaceDateText(ts);
  }

  /** 搜到像 UP 主名字的关键词时，在结果最上面给一张 UP 主卡片 */
  async function loadUpCard(kw) {
    const box = $('#upCard');
    if (!box || !kw || looksLikeBiliLink(kw)) return;
    if (upCard.keyword === kw && box.dataset.ready === '1') { syncUpCard(state.view); return; }
    upCard.keyword = kw;
    upCard.mid = 0;
    delete box.dataset.ready;
    box.replaceChildren();
    let data = null;
    try {
      data = await call(window.bili.searchUpCard, kw);
    } catch (e) {
      // 卡片只是锦上添花：拿不到就不显示，不打扰视频结果
      console.log('[upcard] error', e && e.code, e && e.message);
    }
    if (upCard.keyword !== kw) return; // 等待期间又换了关键词
    if (!data || !data.mid) return;
    upCard.mid = data.mid;
    renderUpCard(box, data);
    box.dataset.ready = '1';
    syncUpCard(state.view);
  }

  function renderUpCard(box, u) {
    const go = () => openSpace(u.mid, u.name);
    const head = document.createElement('div');
    head.className = 'upc-head';

    const avatar = document.createElement('img');
    avatar.className = 'upc-avatar';
    avatar.src = u.face || '';
    avatar.alt = '';
    avatar.referrerPolicy = 'no-referrer';
    avatar.title = '进入 UP 主页';
    avatar.onclick = go;

    const main = document.createElement('div');
    main.className = 'upc-main';

    const line1 = document.createElement('div');
    line1.className = 'upc-line1';
    const name = document.createElement('button');
    name.className = 'upc-name';
    name.textContent = u.name || 'UP主';
    name.title = '进入 UP 主页';
    name.onclick = go;
    line1.appendChild(name);
    if (u.live) {
      const live = document.createElement('span');
      live.className = 'upc-live';
      live.textContent = 'LIVE';
      live.title = 'TA 正在直播';
      line1.appendChild(live);
    }
    // 看自己不显示关注按钮
    const follow = document.createElement('button');
    follow.className = 'space-follow-btn upc-follow';
    follow.textContent = '关注';
    wireFollowButton(follow, () => upCard.mid);
    line1.appendChild(follow);
    if (state.profile && Number(state.profile.mid) !== Number(u.mid)) {
      call(window.bili.relation, u.mid).then((r) => {
        if (upCard.mid !== u.mid) return;
        const on = Boolean(r && r.following);
        follow.classList.toggle('on', on);
        follow.textContent = on ? '已关注' : '关注';
      }).catch(() => {});
    } else {
      follow.hidden = true;
    }

    const meta = document.createElement('div');
    meta.className = 'upc-meta';
    meta.textContent = `粉丝：${fmtNum(u.fans)} · 视频：${fmtNum(u.archiveCount)}`;

    main.append(line1, meta);
    const honour = u.honour || u.official || '';
    if (honour) {
      const h = document.createElement('div');
      h.className = 'upc-honour';
      h.textContent = honour;
      h.title = honour;
      main.appendChild(h);
    }
    head.append(avatar, main);
    box.appendChild(head);

    const list = u.videos || [];
    if (list.length) {
      const grid = document.createElement('div');
      grid.className = 'upc-videos';
      list.forEach((v, i) => grid.appendChild(makeCard(v, i, list, { dateText: upCardDateText(v.pubdate), dateOnly: true })));
      box.appendChild(grid);
    }

    const more = document.createElement('button');
    more.className = 'upc-more';
    more.textContent = '查看TA的所有稿件 ›';
    more.onclick = go;
    box.appendChild(more);
  }

  /* ---------------------------- B 站链接 / 剪贴板识别 ---------------------------- */

  function looksLikeBiliLink(text) {
    const t = String(text || '');
    if (/BV[0-9A-Za-z]{10}/.test(t)) return true;
    if (/(?:^|[^0-9A-Za-z])av\d{1,12}/i.test(t)) return true;
    return /https?:\/\/(?:[\w-]+\.)?(?:bilibili\.com|b23\.tv|bili2233\.cn)\//i.test(t);
  }

  async function openVideoFromLink(text, opts = {}) {
    const raw = String(text || '').trim();
    if (!raw) return false;
    let info = null;
    try {
      info = await call(window.bili.resolveLink, raw);
    } catch { info = null; }
    if (!info || (!info.bvid && !info.aid)) {
      if (!opts.silent) toast('没有识别到可播放的 B 站视频链接');
      return false;
    }
    try {
      const v = await call(window.bili.view, info.bvid || info.aid);
      if (!v || !v.aid) throw new Error('视频信息获取失败');
      const item = {
        aid: v.aid,
        bvid: v.bvid,
        cid: v.cid,
        title: v.title,
        cover: v.cover,
        up: v.up,
        upMid: v.upMid,
        duration: v.duration,
        play: v.stat && v.stat.view ? fmtNum(v.stat.view) : '',
        danmaku: v.stat && v.stat.danmaku ? fmtNum(v.stat.danmaku) : '',
        source: 'link',
      };
      openPlayer([item], 0);
      return true;
    } catch (e) {
      if (!opts.silent) toast(e.message || '视频信息获取失败');
      return false;
    }
  }

  let lastClipRaw = '';
  let lastClipPrompted = '';

  async function checkClipboard() {
    let raw = '';
    try {
      raw = await call(window.bili.clipboardText);
    } catch { return; }
    const s = String(raw || '').trim();
    if (!s) return;
    if (s === lastClipRaw) return;
    lastClipRaw = s;
    if (!looksLikeBiliLink(s)) {
      lastClipPrompted = '';
      return;
    }
    if (s === lastClipPrompted) return;
    lastClipPrompted = s;
    // 用 Windows 11 原生通知（右下角 Toast），点击通知直接播放
    try { await call(window.bili.notifyLink, s); } catch { /* ignore */ }
  }

  function submitSearch(kw) {
    if (!kw) return;
    // 输入的是 B 站链接：解析后直接播放
    if (looksLikeBiliLink(kw)) {
      hideSearchPanel(true);
      els.searchInput.blur();
      openVideoFromLink(kw);
      return;
    }
    pushSearchHistory(kw);
    hideSearchPanel(true);
    // 换了关键词，上一张 UP 主卡片先收起来，等新卡片加载出来
    const upBox = $('#upCard');
    upBox.hidden = true;
    delete upBox.dataset.ready;
    state.keyword = kw;
    state.lists.search = [];
    state.cursor.search = 1;
    state.exhausted.search = false;
    els.searchInput.value = kw;
    // 走 switchView：动态/空间/我的/设置页会把 #content 藏起来，这里要恢复并展示搜索结果
    switchView('search');
  }

  /* 首页右下角悬浮刷新按钮：首页无任何操作 5 秒后淡入；操作后淡出并重新计时（移动到它身上不收起，方便点） */
  const HOME_REFRESH_IDLE_MS = 5000;
  let homeIdleTimer = 0;
  let homeRefreshShown = false;

  function homeRefreshAllowed() {
    return (state.view === 'recommend' || state.view === 'popular')
      && !P.open && !els.content.hidden
      && $('#minePage').hidden && $('#dynPage').hidden && $('#spacePage').hidden && $('#settingsPage').hidden;
  }

  function showHomeRefresh(on) {
    const btn = $('#homeRefresh');
    if (!btn) return;
    homeRefreshShown = Boolean(on);
    btn.classList.toggle('show', homeRefreshShown);
    if (!on) btn.classList.remove('spin');
  }

  function cancelHomeRefresh() {
    clearTimeout(homeIdleTimer);
    homeIdleTimer = 0;
    showHomeRefresh(false);
  }

  function scheduleHomeRefresh() {
    clearTimeout(homeIdleTimer);
    homeIdleTimer = 0;
    if (homeRefreshShown || !homeRefreshAllowed()) return;
    homeIdleTimer = setTimeout(() => {
      homeIdleTimer = 0;
      if (homeRefreshAllowed()) showHomeRefresh(true);
    }, HOME_REFRESH_IDLE_MS);
  }

  function syncHomeRefreshForView(view) {
    clearTimeout(homeIdleTimer);
    homeIdleTimer = 0;
    showHomeRefresh(false);
    if (view === 'recommend' || view === 'popular') scheduleHomeRefresh();
  }

  function noteHomeActivity(e, hideShown) {
    if (e && e.target && e.target.closest && e.target.closest('#homeRefresh')) return;
    if (homeRefreshShown) {
      if (!hideShown) return; // 已显示时单纯移动鼠标不收起，方便点到按钮
      showHomeRefresh(false);
    }
    if (homeRefreshAllowed()) scheduleHomeRefresh();
  }

  async function refreshHomeFeed() {
    const view = state.view;
    if (view !== 'recommend' && view !== 'popular' || P.open) return;
    state.exhausted[view] = false;
    state.emptyStreak[view] = 0;
    els.content.scrollTop = 0;
    await loadList(view, true);
    await ensureFilled(view);
    toast(view === 'recommend' ? '推荐已刷新' : '热门已刷新');
  }

  $('#homeRefresh').onclick = async () => {
    const btn = $('#homeRefresh');
    if (btn.classList.contains('spin')) return;
    btn.classList.add('spin');
    await refreshHomeFeed();
    await new Promise((r) => setTimeout(r, 320));
    btn.classList.remove('spin');
    showHomeRefresh(false);
    scheduleHomeRefresh();
  };

  // 任意操作都会重新计 5 秒（点击/滚轮/按键/触摸还会收起已显示的按钮）
  window.addEventListener('pointermove', (e) => noteHomeActivity(e, false), { passive: true });
  ['pointerdown', 'wheel', 'keydown', 'touchstart'].forEach((evt) => {
    window.addEventListener(evt, (e) => noteHomeActivity(e, true), { passive: true, capture: true });
  });
  els.content.addEventListener('scroll', () => noteHomeActivity(null, true), { passive: true });
  $('#mineTabs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tab]');
    if (b) loadMineTab(b.dataset.tab);
  });
  $('#dynTabs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-type]');
    if (!b) return;
    state.dynType = b.dataset.type;
    $$('#dynTabs button').forEach((x) => x.classList.toggle('active', x === b));
    loadDynFeed();
  });
  $('#mineSpace').onclick = () => {
    if (state.profile) openSpace(state.profile.mid, state.profile.uname);
  };
  wireFollowButton($('#spaceFollowBtn'), () => space.mid);
  $('#spaceBack').onclick = spaceGoBack;
  $('#spaceTabs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tab]');
    if (!b || !space.mid || b.hidden) return;
    setSpaceTab(b.dataset.tab);
    if (b.dataset.tab === 'dynamic' && !space.dyns.length && !space.dynLoading) loadSpaceDyns(true);
  });
  $('#spaceSorts').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-order]');
    if (!b || !space.mid || b.dataset.order === space.order) return;
    space.order = b.dataset.order;
    $$('#spaceSorts button').forEach((x) => x.classList.toggle('active', x === b));
    refreshSpaceVideos();
  });
  $('#spaceSearchForm').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!space.mid) return;
    space.keyword = $('#spaceSearchInput').value.trim();
    $('#spaceSearchClear').hidden = !space.keyword;
    refreshSpaceVideos();
  });
  $('#spaceSearchClear').onclick = () => {
    const input = $('#spaceSearchInput');
    input.value = '';
    $('#spaceSearchClear').hidden = true;
    if (!space.keyword) return;
    space.keyword = '';
    refreshSpaceVideos();
    input.focus();
  };
  $('#spacePlayAll').onclick = () => { if (space.videos.length) startFromList(space.videos, 0); };
  $('#seasonPlayAll').onclick = () => { if (space.sub && space.sub.list.length) startFromList(space.sub.list, 0); };
  $('#spaceSeasonBack').onclick = closeSpaceSeason;
  $('#spaceOfficial').onclick = () => toast($('#spaceOfficialText').textContent || '', 2200);
  $('#spaceTop').onclick = () => $('#spaceScroll').scrollTo({ top: 0, behavior: 'smooth' });
  let spaceScrollTick = 0;
  $('#spaceScroll').addEventListener('scroll', () => {
    if (spaceScrollTick) return;
    spaceScrollTick = requestAnimationFrame(() => {
      spaceScrollTick = 0;
      const el = $('#spaceScroll');
      $('#spaceTop').hidden = el.scrollTop < 420;
      const bar = $('#spaceBar');
      if (bar) bar.classList.toggle('stuck', el.scrollTop >= bar.offsetTop - 1);
      if (el.scrollTop + el.clientHeight >= el.scrollHeight - 360) spaceLoadMore();
    });
  }, { passive: true });
  $('#playPauseBtn').onclick = togglePlay;
  $('#qualityBtn').onclick = openQualityMenu;
  $('#rateBtn').onclick = openRateMenu;
  $('#fsBtn').onclick = () => toggleFullscreen();
  $('#dmBtn2').onclick = () => toggleDmSettings();
  $('#dmSettings').addEventListener('click', (e) => e.stopPropagation());
  ['dmOpacity', 'dmFont', 'dmArea', 'dmSpeed'].forEach((id) => {
    $('#' + id).addEventListener('input', (e) => onDmSettingChange(id, e.target.value));
  });
  $('#dmSmartBlock').addEventListener('change', (e) => patch({ dmSmartBlock: e.target.checked }));
  $('#dmColor').addEventListener('change', (e) => {
    patch({ dmColor: e.target.checked });
    applyDmVisual();
  });
  $('#dmForm').addEventListener('submit', (e) => {
    e.preventDefault();
    sendDanmakuFrom($('#dmInput').value, $('#dmInput'));
  });
  $('#cmtForm').addEventListener('submit', (e) => {
    e.preventDefault();
    submitComment();
  });
  $('#cmtReplyCancel').onclick = () => setReplyTarget(0, 0, '');
  document.addEventListener('click', (e) => {
    if (e.target.closest('#qualityMenu') || e.target.closest('#rateMenu') || e.target.closest('#dmSettings')) return;
    if (e.target.closest('#qualityBtn') || e.target.closest('#rateBtn') || e.target.closest('#dmBtn2')) return;
    $('#qualityMenu').hidden = true;
    $('#rateMenu').hidden = true;
    $('#dmSettings').hidden = true;
  });
  $('#userPop').addEventListener('click', (e) => e.stopPropagation());
  $('#popSpace').onclick = () => {
    if (!state.profile) return;
    $('#userPop').hidden = true;
    openSpace(state.profile.mid, state.profile.uname);
  };
  $('#popLogout').onclick = async () => {
    await window.bili.logout();
    state.profile = null;
    refreshAccount();
    $('#userPop').hidden = true;
    toast('已退出登录');
    if (state.view === 'mine') switchView('recommend');
  };
  document.addEventListener('click', (e) => {
    const pop = $('#userPop');
    if (pop.hidden) return;
    if (e.target.closest('#userPop') || e.target.closest('#accountBtn')) return;
    pop.hidden = true;
  });
  $('#mineSearch').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const kw = e.target.value.trim();
    if (!kw) return;
    switchView('recommend');
    submitSearch(kw);
  });

  $('#sideTabs').addEventListener('click', (e) => {
    const btn = e.target.closest('.vp-side-tab');
    if (btn) showPanel(btn.dataset.panel);
  });

  // 两套 UI 共用 class 绑定
  $$('.js-back').forEach((b) => { b.onclick = closePlayer; });
  $$('.js-like').forEach((b) => {
    b.title = '点赞（长按 3 秒一键三连）';
    attachLikeLongPress(b);
    b.onclick = () => {
      if (b._longFired) { b._longFired = false; return; }
      toggleLike();
    };
  });
  $$('.js-fav').forEach((b) => { b.onclick = toggleFav; });
  $$('.js-coin').forEach((b) => { b.onclick = doCoin; });
  $$('.js-share').forEach((b) => { b.onclick = (e) => shareVideo(e.currentTarget); });
  $$('.js-up-name').forEach((el) => {
    el.style.cursor = 'pointer';
    el.onclick = (e) => {
      e.stopPropagation();
      const item = currentStage().item;
      if (item) openSpace(item.upMid, item.up);
    };
  });
  $$('.js-later').forEach((b) => { b.onclick = addLater; });
  $$('.js-follow').forEach((b) => { b.onclick = toggleFollow; });
  $$('.js-charge').forEach((b) => { b.onclick = charge; });
  $$('.js-mute').forEach((b) => { b.onclick = toggleMute; });
  $$('.js-fit').forEach((b) => { b.onclick = toggleFit; });
  $$('.js-detail').forEach((b) => { b.onclick = openDetail; });
  $$('.js-next').forEach((b) => { b.onclick = () => seekNext(1); });
  $$('.js-prev').forEach((b) => { b.onclick = () => seekNext(-1); });
  $$('.js-replay').forEach((b) => { b.onclick = replay; });
  $$('.js-comment').forEach((b) => {
    b.onclick = () => {
      if (els.player.dataset.layout === 'theater') showPanel('comment');
      else openDetail();
    };
  });
  $$('.js-search-hot').forEach((b) => {
    b.onclick = () => {
      const kw = state.hotwords[0];
      if (!kw) { toast('热搜还没加载出来'); return; }
      closePlayer();
      submitSearch(kw);
    };
  });
  /** 弹幕总开关：竖屏图标 / 剧场弹幕设置面板里的复选框 / 设置页下拉 都走这里 */
  function applyDanmakuEnabled(on) {
    patch({ showDanmaku: on });
    $('#dmToggle').classList.toggle('off', !on);
    const b2 = $('#dmBtn2');
    if (b2) b2.classList.toggle('off', !on);
    const en = $('#dmEnabled');
    if (en && en.checked !== on) en.checked = on;
    stages.forEach((st) => { if (st.layer) st.layer.replaceChildren(); resetDmSlots(st); });
    if (on) {
      const st = currentStage();
      if (st.item && st.item.cid) loadDanmaku(st, st.item.cid, st.item.aid, st.item.duration);
    }
    toast(on ? '弹幕已开' : '弹幕已关');
  }
  $('#dmToggle').onclick = () => applyDanmakuEnabled(!state.settings.showDanmaku);
  $('#dmEnabled').addEventListener('change', (e) => applyDanmakuEnabled(e.target.checked));
  $('#favClose').onclick = () => hideModal(els.favModal);
  els.favModal.onclick = (e) => { if (e.target.id === 'favModal') hideModal(els.favModal); };
  $('#cmtMore').onclick = () => {
    const it = currentStage().item;
    if (it) loadComments(it.aid, false);
  };
  $('#cmtSort').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-sort]');
    if (!b) return;
    $$('#cmtSort button').forEach((x) => x.classList.toggle('on', x === b));
    CM.sort = Number(b.dataset.sort);
    CM.done = false;
    const it = currentStage().item;
    if (it) loadComments(it.aid, true);
  });
  $('#danmakuInput').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    sendDanmakuFrom(e.target.value, e.target);
  });

  $$('.js-progress').forEach((bar) => {
    bar.addEventListener('click', (e) => {
      const rect = bar.getBoundingClientRect();
      const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
      const s = currentStage();
      const d = s.video.duration || 0;
      if (!d) return;
      s.video.currentTime = d * ratio;
      if (s.mode === 'dash' && s.audio.src) s.audio.currentTime = d * ratio;
    });
  });

  setInterval(() => {
    if (!P.open) return;
    const s = currentStage();
    const d = s.video.duration;
    if (!d || !Number.isFinite(d)) return;
    const pct = (s.video.currentTime / d) * 100;
    $$('.js-progress-fill').forEach((el) => { el.style.width = pct + '%'; });
    setText('.js-time-now', fmtDur(s.video.currentTime));
    setText('.js-time-total', fmtDur(d));
    tickDanmaku(s);
    paintPlayIcon();
    const now = Date.now();
    if (!s.video.paused && now - lastLocalSaveAt > 5000) {
      lastLocalSaveAt = now;
      rememberWatchProgress(s);
    }
    if (now - P.lastReport > 20000) {
      P.lastReport = now;
      saveProgress();
    }
  }, 400);

  stages.forEach((stage) => {
    stage.video.addEventListener('ended', () => {
      if (stages[active] !== stage) return;
      forgetWatchProgress(stage.item);
      saveProgress();
      if (state.settings.loop) { replay(); return; }
      if (state.settings.autoplay) { seekNext(1); return; }
      showEnd();
    });
    stage.video.addEventListener('error', () => {
      if (stages[active] !== stage || P.busy) return;
      if (!stage.video.currentSrc) return; // 切换源清空 src 时的误触发
      const code = stage.video.error && stage.video.error.code;
      if (!code) return;
      setTimeout(() => {
        if (stages[active] !== stage) return;
        // 已经能播放（ready/有画面）就不报错
        const v = stage.video;
        if (v.classList.contains('ready') || v.readyState >= 2 || v.videoWidth > 0) return;
        stage.err.hidden = false;
      }, 700);
      return;
    });
    stage.video.addEventListener('playing', () => {
      stage.video.classList.add('ready');
      if (stages[active] === stage) {
        stage.el.style.opacity = '1';
        stage.el.style.visibility = 'visible';
      }
    });
    stage.video.addEventListener('click', togglePlay);
    stage.video.addEventListener('pause', () => {
      if (stages[active] === stage) { showPlayerUi(); rememberWatchProgress(stage); }
    });
    stage.video.addEventListener('play', () => { if (stages[active] === stage) showPlayerUi(); });
    stage.el.addEventListener('dblclick', (e) => { e.preventDefault(); toggleFullscreen(); });
    stage.video.addEventListener('loadedmetadata', () => {
      fitDmLayer(stage);
      if (stages[active] === stage) updateStageWidth();
    });
  });

  els.player.addEventListener('wheel', (e) => {
    // 侧栏（简介/评论/相关）与结束页走原生滚动：滚评论就是滚评论
    if (e.target.closest('.vp-side') || e.target.closest('.vp-end')) return;
    // 只有画面区滚轮才切换视频
    if (!e.target.closest('.vp-stages')) return;
    e.preventDefault();
    const now = Date.now();
    P.wheelAcc += e.deltaY;
    if (Math.abs(P.wheelAcc) < 60) return;
    const dir = P.wheelAcc > 0 ? 1 : -1;
    P.wheelAcc = 0;
    if (now - P.lastSwitch < 420) return;
    P.lastSwitch = now;
    // 边界处直接提示并清零，避免累积量卡住下一次反向滚动
    if (dir < 0 && P.index <= 0) { toast('已经是第一条了'); return; }
    seekNext(dir);
  }, { passive: false });

  // 触屏上下滑动切视频（触屏设备/触摸板）
  let touchCtx = null;
  els.player.addEventListener('touchstart', (e) => {
    if (!P.open || e.touches.length !== 1) return;
    // 侧栏、结束页、控制栏、浮层走原生手势
    if (e.target.closest('.vp-side, .vp-end, .vp-main-bottom, .vp-main-top, .vb-menu, .dm-settings, .dm-pop')) {
      touchCtx = null;
      return;
    }
    touchCtx = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() };
  }, { passive: true });

  els.player.addEventListener('touchmove', (e) => {
    if (!touchCtx || e.touches.length !== 1) return;
    const dy = e.touches[0].clientY - touchCtx.y;
    const dx = e.touches[0].clientX - touchCtx.x;
    // 垂直为主时阻止页面滚动，交给我们的切换
    if (Math.abs(dy) > 6 && Math.abs(dy) > Math.abs(dx)) e.preventDefault();
  }, { passive: false });

  els.player.addEventListener('touchend', (e) => {
    if (!touchCtx) return;
    const ctx = touchCtx;
    touchCtx = null;
    const t = e.changedTouches[0];
    if (!t) return;
    const dy = t.clientY - ctx.y;
    const dx = t.clientX - ctx.x;
    if (Date.now() - ctx.t > 1200) return;
    if (Math.abs(dy) < 64 || Math.abs(dy) < Math.abs(dx) * 1.3) return;
    if (dy < 0) {
      if (P.index >= P.list.length - 1) toast('暂时没有更多了');
      else seekNext(1);
    } else {
      if (P.index <= 0) toast('已经是第一条了');
      else seekNext(-1);
    }
  });

  // 评论滚到底自动加载下一页（滚动容器是 .vp-side-body）
  els.sideBody.addEventListener('scroll', () => {
    const panel = $('.vp-panel.active');
    if (!panel || panel.dataset.panel !== 'comment') return;
    if (els.sideBody.scrollTop + els.sideBody.clientHeight < els.sideBody.scrollHeight - 240) return;
    const it = currentStage().item;
    if (it && !CM.loading && !CM.done) loadComments(it.aid, false);
  });

  document.addEventListener('keydown', (e) => {
    const tag = (e.target.tagName || '').toLowerCase();
    const typing = tag === 'input' || tag === 'textarea' || tag === 'select';

    if (e.key === 'Escape') {
      if (!$('#loginModal').hidden) { closeLogin(); return; }
      const sp = $('#searchPanel');
      if (sp && !sp.hidden) { hideSearchPanel(true); els.searchInput.blur(); return; }
      if (P.open) {
        if (state.fullscreen) { toggleFullscreen(); return; }
        closePlayer();
        return;
      }
    }
    if (typing) return;

    if (P.open) {
      const k = e.key;
      const kl = k.toLowerCase();
      if (e.shiftKey && (k === 'ArrowUp' || k === 'ArrowDown')) {
        e.preventDefault();
        changeVolume(k === 'ArrowUp' ? 0.05 : -0.05);
      }
      else if (k === 'ArrowDown' || k === 'PageDown') { e.preventDefault(); seekNext(1); }
      else if (k === 'ArrowUp' || k === 'PageUp') { e.preventDefault(); seekNext(-1); }
      else if (k === ' ') { e.preventDefault(); togglePlay(); }
      else if (k === 'ArrowRight') { e.preventDefault(); if (!e.repeat) startRightHold(); }
      else if (k === 'ArrowLeft') { e.preventDefault(); seekBy(-5); }
      else if (k >= '0' && k <= '9') { e.preventDefault(); seekPercent(Number(k) / 10); }
      else if (k === '[') changeRate(-1);
      else if (k === ']') changeRate(1);
      else if (kl === 'm') toggleMute();
      else if (kl === 'l') toggleLike();
      else if (kl === 'c') doCoin();
      else if (kl === 'd') toggleFav();
      else if (kl === 'f') toggleFullscreen();
      else if (kl === 'w') toggleWebFullscreen();
      else if (kl === 't') toggleTheater();
      else if (kl === 'p') togglePip();
      else if (kl === 's') screenshot();
      else if (kl === 'a') toggleAutoplay();
      else if (kl === 'v') toggleFit();
    } else {
      if (e.key === 'r' || e.key === 'R') {
        state.exhausted[state.view] = false;
        state.emptyStreak[state.view] = 0;
        loadList(state.view, true).then(() => ensureFilled(state.view));
        toast('已刷新');
      }
      if (e.key === '/') { e.preventDefault(); els.searchInput.focus(); }
    }
  });

  document.addEventListener('keyup', (e) => {
    if (e.key === 'ArrowRight' && ffHold) {
      e.preventDefault();
      releaseRightHold();
    }
  });
  window.addEventListener('blur', () => stopFastForward());

  $('#layoutSelect').onchange = (e) => {
    patch({ layout: e.target.value });
    applyLayout();
  };
  $('#autoplaySelect').onchange = (e) => patch({ autoplay: e.target.checked });
  $('#loopSelect').onchange = (e) => patch({ loop: e.target.checked });
  $('#newWindowSelect').onchange = (e) => patch({ openInNewWindow: e.target.checked });
  $('#themeSelect').onchange = async (e) => {
    const theme = ['dark', 'light', 'system'].includes(e.target.value) ? e.target.value : 'system';
    state.settings.theme = theme;
    try {
      await patch({ theme });
      toast(theme === 'dark' ? '已切到深色主题' : theme === 'light' ? '已切到浅色主题' : '主题跟随系统外观');
    } catch {
      toast('切换主题失败');
    }
  };
  $('#micaSelect').onchange = async (e) => {
    const on = e.target.checked;
    try {
      const r = await window.bili.setMaterial({ on, mode: state.settings.micaMode || 'strong' });
      if (!r || !r.supported) {
        e.target.checked = !on;
        toast('这个系统不支持 Mica，需要 Windows 11');
        syncMicaStrengthUi();
        return;
      }
      document.body.classList.toggle('mica', on);
      // 先改本地状态再同步 UI：patch 是异步的，立刻 sync 会读到旧值把下方控件锁死
      state.settings.mica = on;
      await patch({ mica: on });
      syncMicaStrengthUi();
      toast(on ? '已开启磨砂透明' : '已关闭磨砂透明');
    } catch {
      e.target.checked = !on;
      syncMicaStrengthUi();
    }
  };
  // 材质档位：strong=Mica Alt(着色强) / mica=标准 / acrylic=实时磨砂
  $('#micaMode').onchange = async (e) => {
    const mode = e.target.value;
    const prev = state.settings.micaMode || 'strong';
    try {
      const r = await window.bili.setMaterial({ on: Boolean(state.settings.mica), mode });
      if (!r || !r.supported) {
        e.target.value = prev;
        toast('这个系统不支持切换材质，需要 Windows 11');
        return;
      }
      // 亚克力本身就够明显，遮罩再压厚就白瞎了；标准 Mica 很淡，压薄一点补偿
      const suggested = mode === 'acrylic' ? 55 : mode === 'mica' ? 90 : 80;
      state.settings.micaMode = mode;
      state.settings.micaStrength = suggested;
      await patch({ micaMode: mode, micaStrength: suggested });
      applyMicaStrength();
      syncMicaStrengthUi();
      toast(mode === 'strong' ? '已切到强着色 Mica Alt' : mode === 'acrylic' ? '已切到亚克力磨砂' : '已切到标准 Mica');
    } catch {
      e.target.value = prev;
      syncMicaStrengthUi();
    }
  };
  // 拖动时实时预览（只改 CSS 变量，不落盘），松手才写设置
  $('#micaStrength').addEventListener('input', (e) => {
    state.settings.micaStrength = Number(e.target.value);
    $('#micaStrengthVal').textContent = e.target.value;
    applyMicaStrength();
  });
  $('#micaStrength').addEventListener('change', (e) => {
    patch({ micaStrength: Number(e.target.value) });
  });
  $('#bgSelect').onchange = (e) => {
    patch({ bg: e.target.value });
    applyLayout();
  };
  $('#switchSelect').onchange = (e) => {
    patch({ switchPos: e.target.value });
    applyLayout();
  };
  $('#animSelect').onchange = (e) => patch({ anim: e.target.value });
  $('#qnSelect').onchange = (e) => patch({ qn: Number(e.target.value) });
  $('#fitSelect').onchange = (e) => {
    patch({ fit: e.target.value });
    els.player.classList.toggle('fit-cover', e.target.value === 'cover');
  };
  $('#reportSelect').onchange = (e) => patch({ reportProgress: e.target.checked });
  $('#dmSelect').onchange = (e) => {
    const on = e.target.checked;
    patch({ showDanmaku: on });
    $('#dmToggle').classList.toggle('off', !on);
    const b2 = $('#dmBtn2');
    if (b2) b2.classList.toggle('off', !on);
    const en = $('#dmEnabled');
    if (en) en.checked = on;
  };

  $('#loginClose').onclick = closeLogin;
  $('#loginModal').onclick = (e) => { if (e.target.id === 'loginModal') closeLogin(); };
  $('#qrRetry').onclick = startQr;
  $('#logoutBtn').onclick = async () => {
    await window.bili.logout();
    state.profile = null;
    refreshAccount();
    toast('已退出登录');
    state.lists.recommend = [];
    state.cursor.recommend = 1;
    if (state.view === 'recommend') loadList('recommend', true);
  };

  /* ---------------------------- 启动 ---------------------------- */

  async function boot() {
    const playerKey = new URLSearchParams(location.search).get('player');

    try {
      const r = await window.bili.getWatchProgress();
      const savedProgress = r && r.ok ? r.data : null;
      if (savedProgress && typeof savedProgress === 'object') Object.assign(watchProgress, savedProgress);
    } catch { /* ignore */ }

    try {
      state.settings = await window.bili.getSettings();
    } catch {
      state.settings = { qn: 80, fit: 'contain', anim: 'slide', layout: 'theater', reportProgress: true, muted: false, volume: 0.8 };
    }
    $$('.js-mute').forEach((b) => b.classList.toggle('on', Boolean(state.settings.muted)));
    $('#dmToggle').classList.toggle('off', state.settings.showDanmaku === false);
    const dm2 = $('#dmBtn2');
    if (dm2) dm2.classList.toggle('off', state.settings.showDanmaku === false);
    const dmEn = $('#dmEnabled');
    if (dmEn) dmEn.checked = state.settings.showDanmaku !== false;
    const wave = $('#muteWave');
    if (wave) wave.style.opacity = state.settings.muted ? '0.2' : '1';
    els.player.classList.toggle('fit-cover', state.settings.fit === 'cover');
    if (state.settings.mica) document.body.classList.add('mica');
    applyMicaStrength();
    applyLayout();

    // 独立播放窗口：只显示播放器
    if (playerKey) {
      document.body.classList.add('player-window');
      const shell = $('.shell');
      if (shell) shell.hidden = true;
      try {
        const payload = await window.bili.getPlayerPayload(playerKey);
        if (payload && payload.list && payload.list.length) {
          openPlayer(payload.list, payload.index || 0);
        } else {
          toast('没有拿到播放数据');
        }
      } catch { toast('播放数据加载失败'); }
      return;
    }

    enhanceSelects();
    // 剪贴板轮询：识别到 B 站链接时用 Windows 原生通知提示，点击通知直接播放
    if (window.bili.onClipLinkClick) {
      window.bili.onClipLinkClick((text) => openVideoFromLink(text));
    }
    checkClipboard();
    setInterval(checkClipboard, 1800);
    window.addEventListener('focus', checkClipboard);
    await refreshAccount();
    await loadList('recommend', true);
    await ensureFilled('recommend');
    scheduleHomeRefresh();
    loadHotwords();
    loadEmojiPackages().catch(() => {});
    if (!state.profile) {
      setTimeout(() => toast('未登录：先刷通用推荐，扫码登录后才是你手机上的算法', 3800), 900);
    }
    console.log('[boot] 就绪，卡片', els.grid.children.length);
  }

  if (window.bili.onFullscreenChange) {
    window.bili.onFullscreenChange((full) => {
      state.fullscreen = full;
      els.player.classList.toggle('immersive', full);
      applyLayout();
    });
  }

  window.__debug = { state, P, stages, go, openPlayer, switchStage, submitSearch, showPanel, showEnd, toggleFullscreen, applyLayout, switchView, applyMicaStrength, syncMicaStrengthUi, loadSettingsForm, space, openSpace, setSpaceTab, openSpaceSeason, loadUpCard, homeRefresh: { show: showHomeRefresh, schedule: scheduleHomeRefresh, allowed: homeRefreshAllowed } };
  window.addEventListener('beforeunload', () => {
    if (!P.open) return;
    const s = currentStage();
    const item = s && s.item;
    if (!item || !s.video) return;
    const key = progressKey(item);
    if (!key) return;
    const t = Number(s.video.currentTime) || 0;
    const d = Number(s.video.duration) || Number(item.duration) || 0;
    if (!Number.isFinite(t) || t < 3) return;
    if (d > 0 && (d - t <= 3 || t / d >= 0.98)) {
      if (window.bili.sendWatchProgressRemove) window.bili.sendWatchProgressRemove(key);
      return;
    }
    if (window.bili.sendWatchProgress) window.bili.sendWatchProgress({ key, t, d });
  });

  boot();
})();
