/* ==========================================================================
   newton-liu.com — the City Ranking (city-ranking.html), a Projects entry
   (Newton, 2026-12-30), with the eBird Site Ranking's own logic: "give
   categorical scores first then rank pair-wised".

   Rating a city:
   1. Score it: food 0–3, atmosphere 0–3, activities 0–2, "Would you live
      there?" 0–2. The total, 0 to 10, is its tier.
   2. "Which did you like more?" places it among the cities of the same tier
      by halving the tier (Beli-style), so a tier of 8 takes at most 4
      questions. A tier with no other city needs none.
   Its score comes from the tier and its place in it, as decimalScore() did
   on Site Ranking: the tier's best city gets the tier itself (8.0), the last
   0.9 less (7.1), the rest evenly between. So comparisons never move a city
   past one with a higher total.

   The parks page (parks.js) is the sibling this was made from; it asks
   "did you like it?" first instead. The styles are parks.css's pk-* classes
   plus cities.css.

   Newton and his friends (his ask, 2026-12-30: "add it so that my friends
   could join to. i ranked a few already please do keep those"), as on the
   parks page: one ranking per person in the "city-ranking" Worker
   (~/Code/city-ranking), everyone reads everyone's.
   - "What's your name?" starts a ranking; a name already there asks "Is that
     you?" and this browser edits that one too (its token in "city_friend_v1").
     "Newton" asks for the Personal password ("personal_token_v1").
   - A browser's cities from before it joined come along: claim(). They are
     never dropped: "city_ranking_v1" stays the browser's own copy, in the
     same form as ever, and "Not now" keeps using it without joining.
   - Beside it "city_ranking_sync" says whose copy that is ({ who, base:
     the server version it holds, pending: changes not sent yet, had: the ids
     that version had, sig: a check on the copy }); without it the copy is
     nobody's yet. When another device saved first, take() keeps the server's
     and adds the cities that are new here.

   A ranking: { kind: "city-ranking", v: 3,
                rated: { id: { f, m (0–3), a (0–2), l (0–2, or null: not
                               answered yet), visits ["YYYY-MM(-DD)"],
                               season, notes, city: { name, region, country, cc,
                               cont, lat, lng } } },
                order: { "10": [id, …best first], … "0": [] },
                been: { id: { visits, season, notes, city } } }
   been: "Been to, can't judge" (Newton, 2026-12-30): on the map and at the
   end of the list, with no score, tier or comparisons, until it is rated.
   An id is in rated or in been, never both; recOf() finds it in either.
   ids: "g<GeoNames id>", or "x-…" for a place added by hand.
   v 1 had f, t (things to see) and e (experience, 1–4), v 2 f (1–4), a and
   m (1–3): upgrade() carries those cities over, and what was there before is
   kept once in "city_ranking_before_v3".
   ========================================================================== */

(function () {
  "use strict";

  var root = document.querySelector(".cities");
  if (!root) return;
  var S = window.NLSite;
  var ZH = !!(S && S.lang && S.lang() === "zh");
  var KEY = "city_ranking_v1", WHERE = "city_ranking_where", SHOW = "city_ranking_show", BEFORE = "city_ranking_before_v3";
  var WHO = "city_ranking_sync", KEPT = "city_ranking_before_join", FRIEND = "city_friend_v1", TOKEN = "personal_token_v1", OWNER = "newton";
  var LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && /[?&]api=local\b/.test(location.search);
  var SYNC = LOCAL ? "http://127.0.0.1:8790" : "https://city-ranking.shoot-planner-worker.workers.dev";
  var PERSONAL = LOCAL ? "http://127.0.0.1:8788" : "https://personal.shoot-planner-worker.workers.dev";
  var TOP = 10, BOTTOM = 0;
  var SEASONS = ["spring", "summer", "fall", "winter"];
  var CONTS = ["AF", "AN", "AS", "EU", "NA", "OC", "SA"];

  // The categories, their points and the words are Newton's (2026-12-30).
  // Their most points must add up to TOP. Changing them (or
  // their points) moves rated cities to other tiers: clean() re-files them.
  var AXES = [
    { k: "f", max: 3, en: "Food", zh: "美食", say: ZH ?
      ["宁可饿着", "还行", "好吃", "就是为吃来的"] :
      ["I’d rather starve", "Fine", "Good", "Food is the trip"] },
    { k: "m", max: 3, en: "Atmosphere", zh: "氛围", note: ZH ? "考虑：干净程度、城市建筑、风景" : "Consider: cleanliness, city architecture, scenery", say: ZH ?
      ["恶心", "没什么特别", "真的挺舒服", "舍不得走"] :
      ["Disgusting", "Nothing to note", "Actually pleasant", "Didn’t want to leave"] },
    { k: "a", max: 2, en: "Activities", zh: "活动", note: ZH ? "考虑：城里和周边能做的事" : "Consider: things to do in and around the city", say: ZH ?
      ["无聊", "有点东西", "很好玩"] :
      ["Boring", "Some stuff", "Very fun"] },
    { k: "l", max: 2, en: "Live there", zh: "想住", ask: ZH ? "想住在那里吗？" : "Would you live there?", say: ZH ?
      ["不想", "可以考虑", "想"] :
      ["No", "Considerable", "Yes"] }
  ];
  var OPEN = "l", OPEN_AS = 1;   // asked since v 3: a city scored before counts as a 1 until it is answered

  var L = ZH ? {
    title: "城市排名", ranked: "我的", add: "添加城市", friendsTab: "朋友",
    joinTitle: "你叫什么名字？", joinNote: "你添加的每个城市都会记在这个名字下，包括到访时间和备注，这里的人都能看到。换一台设备时，输入同一个名字就行。",
    joinKeep: function (n) { return "你在这个浏览器里已经添加的 " + n + " 个城市会一起带过去。"; },
    joinGo: "开始", notNow: "先不加入", name: "名字", password: "密码", enter: "进入",
    isThatYou: function (n, k) { return n + " 已经在这里了（" + k + " 个城市）。是你吗？"; }, yesMe: "是我", notMe: "不是，换个名字",
    ownerAsk: "这是 Newton 的名字。Newton，请输入密码：", wrong: "密码不对。", many: "尝试次数太多，请稍后再试。",
    badName: "这个名字用不了，换一个试试。", full: "人数已满。", offline: "暂时连不上服务器。",
    signedOut: "登录已失效，请重新登录。", newer: "另一台设备刚刚改过，已显示最新版本。", unsynced: "没能同步到服务器，已先保存在本浏览器。",
    carried: function (n) { return "已带上你之前添加的 " + n + " 个城市。"; },
    you: "你", youAre: function (n) { return "你是 " + n; }, notYou: "不是你？", leaveAsk: "有些修改还没同步。仍要退出并丢掉这些修改吗？",
    soloNote: "只保存在本浏览器", soloJoin: "和朋友一起 →",
    rankingOf: function (n) { return n + "的排名"; }, nothingYet: function (n) { return n + "还没有添加城市。"; },
    noFriends: "还没有朋友加入。把这个页面发给他们，输入名字就能开始。", legendVs: "“你”一栏是你的名次和分数。",
    friendsOn: "朋友的评分", othersOn: "其他人的评分", notRated: "还没评", beenShort: "去过",
    rateToo: "我也来评 →", seeMine: "看我的评分 →", removePerson: function (n) { return "把" + n + "移出"; },
    removePersonAsk: function (n) { return "把" + n + "和他们的所有城市移出？"; }, titleOf: function (n) { return n + "的城市排名"; },
    count: function (n, c) { return n + " 个城市 · " + c + " 个国家和地区"; },
    none: "你还没有评过分的城市。", first: "添加第一个城市 →", noneHere: "这里还没有评过的城市。",
    legend: "分数满分 10：四项的总分决定档次，两两比较决定档次内的先后。",
    everywhere: "全部地区", whereLabel: "地区",
    cont: { AF: "非洲", AN: "南极洲", AS: "亚洲", EU: "欧洲", NA: "北美洲", OC: "大洋洲", SA: "南美洲" },
    show: { list: "列表", map: "地图" }, showLabel: "显示方式", mapFailed: "地图加载失败。",
    mapCount: function (n) { return "地图上 " + n + " 个城市"; }, offMap: function (n) { return n + " 个没有坐标"; },
    tier: function (t) { return t + " 分档"; }, nCities: function (n) { return n + " 个城市"; },
    search: "输入城市名（英文）", loading: "正在加载城市列表……", failed: "城市列表加载失败。", again: "重试",
    hint: "输入至少两个字母。可以加上州、省或国家，比如 “portland maine”。",
    nothing: "没有找到。", more: function (n) { return "只显示前 " + n + " 个，再多打几个字缩小范围。"; },
    byHand: "找不到？手动添加", handTitle: "手动添加一个地方", handNote: "列表包括人口一万五千以上的城市。手动添加的地方不会显示在地图上。",
    cityName: "名称", region: "州、省或地区", country: "国家或地区", next: "继续",
    rate: "评分", back: "← 返回", cancel: "取消", save: "保存", saveCompare: "保存并比较", optional: "（选填）",
    scoreIt: "先打分", total: "总分", scoreNote: "四项加起来满分 10，总分决定它在哪一档；然后和同档的城市两两比较。",
    visited: "到访时间", visitNote: "填年月，或具体日期；去过几次就加几行。", addVisit: "+ 再加一次", removeVisit: "删去这一次",
    dayK: "日", monthK: "月", yearK: "年", seasonK: "季节", notes: "备注",
    season: { spring: "春天", summer: "夏天", fall: "秋天", winter: "冬天" },
    which: "你更喜欢哪一个？", close: "差不多，分不出", step: function (i, n) { return "第 " + i + " 题，最多 " + n + " 题"; },
    of: function (r, n) { return "第 " + r + " 名，共 " + n + " 个"; },
    addMore: "再添加一个 →", edit: "修改评分", recompare: "重新比较", remove: "删除评分",
    removeAsk: function (n) { return "删除你对" + n + "的评分？"; },
    openNote: function (n) { return "还有 " + n + " 个城市没有回答“想住在那里吗？”，回答之前按 1 分算。"; }, openGo: "去回答 →", openTxt: "还没回答，先按 1 分算",
    been: "去过，没法评", beenNote: "会显示在地图和列表上，没有分数，也不参加比较。以后随时可以评分。",
    rateIt: "给它评分", editBeen: "修改到访时间和备注", removeBeen: "删除", removeBeenAsk: function (n) { return "删除" + n + "？"; },
    beenCols: ["", "城市", "国家或地区", "季节", "到访"],
    saved: "已保存副本。", restored: "已恢复。", badFile: "这个文件不是城市排名的副本。",
    replaceAsk: function (n) { return "用这个文件（" + n + " 个城市）替换你所有的评分？"; },
    unsaved: "浏览器没能保存这次修改。请先用「保存副本」下载一份。",
    pdf: "导出 PDF", exportK: "保存副本", importK: "恢复副本", pdfMade: function (d) { return "导出于 " + d; },
    pdfCols: ["#", "城市", "国家或地区", "得分 /10", "美食 /3", "氛围 /3", "活动 /2", "想住 /2", "季节", "到访"],
    zoomTouch: "用两根手指移动地图", zoomWin: "按住 Ctrl 滚动来缩放地图", zoomMac: "按住 ⌘ 滚动来缩放地图"
  } : {
    title: "City Ranking", ranked: "Mine", add: "Add a city", friendsTab: "Friends",
    joinTitle: "What’s your name?", joinNote: "Every city you add is kept under this name, dates and notes included, for everyone here to see. On another device, just type the same name.",
    joinKeep: function (n) { return n === 1 ? "The city you’ve already added in this browser comes with you." : "The " + n + " cities you’ve already added in this browser come with you."; },
    joinGo: "Start", notNow: "Not now", name: "Name", password: "Password", enter: "Enter",
    isThatYou: function (n, k) { return n + " is already here (" + (k === 1 ? "1 city" : k + " cities") + "). Is that you?"; }, yesMe: "Yes, that’s me", notMe: "No, a different name",
    ownerAsk: "That’s Newton’s name. Newton, your password:", wrong: "That password isn’t right.", many: "Too many tries. Try again in a while.",
    badName: "That name won’t work here. Try another.", full: "The group is full.", offline: "Can’t reach the server just now.",
    signedOut: "Signed out. Sign in again to edit.", newer: "Changed on another device: showing the latest.", unsynced: "Couldn’t reach the server; kept in this browser for now.",
    carried: function (n) { return n === 1 ? "Your city came along." : "Your " + n + " cities came along."; },
    you: "You", youAre: function (n) { return "You’re " + n; }, notYou: "Not you?", leaveAsk: "Some changes haven’t reached the server yet. Leave anyway and lose them?",
    soloNote: "Only in this browser", soloJoin: "Join your friends →",
    rankingOf: function (n) { return n + "’s ranking"; }, nothingYet: function (n) { return n + " hasn’t added any cities yet."; },
    noFriends: "No friends here yet. Send them this page: they type their name and start.", legendVs: "The You column is your rank and score.",
    friendsOn: "Friends’ ratings", othersOn: "Everyone else’s ratings", notRated: "Hasn’t rated it", beenShort: "been",
    rateToo: "Rate it yourself →", seeMine: "See yours →", removePerson: function (n) { return "Remove " + n; },
    removePersonAsk: function (n) { return "Remove " + n + " and all their cities?"; }, titleOf: function (n) { return n + "’s City Ranking"; },
    count: function (n, c) { return n + (n === 1 ? " city · " : " cities · ") + c + (c === 1 ? " country" : " countries"); },
    none: "No cities ranked yet.", first: "Add your first city →", noneHere: "No cities rated here yet.",
    legend: "Scores are out of 10: the four categories set the tier, your comparisons set the order inside it.",
    everywhere: "Everywhere", whereLabel: "Where",
    cont: { AF: "Africa", AN: "Antarctica", AS: "Asia", EU: "Europe", NA: "North America", OC: "Oceania", SA: "South America" },
    show: { list: "List", map: "Map" }, showLabel: "Show as", mapFailed: "The map didn't load.",
    mapCount: function (n) { return n === 1 ? "1 city on the map" : n + " cities on the map"; },
    offMap: function (n) { return n + " without a location"; },
    tier: function (t) { return "Tier " + t; }, nCities: function (n) { return n === 1 ? "1 city" : n + " cities"; },
    search: "Find a city…", loading: "Loading the list of cities…", failed: "The list of cities didn't load.", again: "Try again",
    hint: "Type at least two letters. Add a state, province or country to narrow it down, as in “portland maine”.",
    nothing: "No city by that name.", more: function (n) { return "Showing the first " + n + ". Type more to narrow it down."; },
    byHand: "Not here? Add it by hand", handTitle: "Add a place by hand", handNote: "The list has every city of 15,000 people or more. A place added by hand won't be on the map.",
    cityName: "Name", region: "State, province or region", country: "Country", next: "Continue",
    rate: "Rate", back: "← Back", cancel: "Cancel", save: "Save", saveCompare: "Save and compare", optional: " (optional)",
    scoreIt: "Score it", total: "Total", scoreNote: "The four add up to 10, and the total sets its tier. Then you compare it with your other cities in that tier.",
    visited: "Visited", visitNote: "Month and year, or the full date. Been more than once? Add each visit.",
    addVisit: "+ Add another visit", removeVisit: "Remove this visit",
    dayK: "Day", monthK: "Month", yearK: "Year", seasonK: "Season", notes: "Notes",
    season: { spring: "Spring", summer: "Summer", fall: "Fall", winter: "Winter" },
    which: "Which did you like more?", close: "Too close to call", step: function (i, n) { return "Question " + i + " of at most " + n; },
    of: function (r, n) { return "#" + r + " of " + n; },
    addMore: "Add another →", edit: "Edit rating", recompare: "Compare again", remove: "Remove rating",
    removeAsk: function (n) { return "Remove your rating for " + n + "?"; },
    openNote: function (n) { return n + (n === 1 ? " city still needs" : " cities still need") + " “Would you live there?”. Until you answer, it counts as a 1."; },
    openGo: "Answer →", openTxt: "Not answered yet, counts as a 1",
    been: "Been to, can’t judge", beenNote: "It goes on your map and at the end of your list, with no score and no comparisons. You can rate it any time.",
    rateIt: "Rate it", editBeen: "Edit visits and notes", removeBeen: "Remove", removeBeenAsk: function (n) { return "Remove " + n + "?"; },
    beenCols: ["", "City", "Country", "Season", "Visited"],
    saved: "Copy saved.", restored: "Restored.", badFile: "That file isn't a copy of a city ranking.",
    replaceAsk: function (n) { return "Replace every one of your ratings with the ones in this file (" + (n === 1 ? "1 city" : n + " cities") + ")?"; },
    unsaved: "This browser couldn't save that change. Use Save a copy to keep it.",
    pdf: "Export PDF", exportK: "Save a copy", importK: "Restore a copy", pdfMade: function (d) { return "Exported " + d; },
    pdfCols: ["#", "City", "Country", "Score /10", "Food /3", "Atmos. /3", "Activ. /2", "Live /2", "Season", "Visited"],
    zoomTouch: "Use two fingers to move the map", zoomWin: "Use Ctrl + scroll to zoom the map", zoomMac: "Use ⌘ + scroll to zoom the map"
  };

  var view = root.querySelector(".pk-view");
  var countEl = root.querySelector(".pk-count");
  var tabsBox = root.querySelector(".pk-tabs"), tabs = tabsBox.querySelectorAll("button");
  var shareBox = root.querySelector(".pk-share");
  var backupBox = root.querySelector(".pk-backup");
  var fileIn = backupBox.querySelector('input[type="file"]');
  var store = blank(), state = { view: "ranked" }, query = "";
  // owner: Newton's Personal sign-in. friend: { id, token, name } of a browser
  // that joined. me: whose ranking this browser edits (null: not said yet).
  // people: everyone, from the Worker. solo: "Not now". claimed: `store` is
  // known to be me's; base, pending, had: see "city_ranking_sync" above.
  var owner = false, friend = {}, me = null, people = [], known = false, solo = false;
  var claimed = false, base = null, pending = false, had = [], sending = false, asked = 0, again = 0;

  // ---- helpers --------------------------------------------------------------

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function button(cls, text, fn) {
    var b = el("button", cls, text);
    b.type = "button";
    b.addEventListener("click", fn);
    return b;
  }
  function axisName(ax) { return ZH ? ax.zh : ax.en; }
  // Lower case, accents and punctuation off: "xian" finds Xi’an, "sao paulo" São Paulo.
  function fold(t) {
    return String(t).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f'’‘ʻʼ`]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  }
  // "Oregon, United States"; a region named like its city or country is left out.
  function placeText(c) {
    var r = c.region && fold(c.region) !== fold(c.name) && fold(c.region) !== fold(c.country) ? c.region + ", " : "";
    return r + c.country;
  }
  function getPref(k, def) { try { return localStorage.getItem(k) || def; } catch (e) { return def; } }
  function setPref(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  // ---- the ranking -------------------------------------------------------------

  function blank() {
    var o = {};
    for (var t = TOP; t >= BOTTOM; t--) o[t] = [];
    return { kind: "city-ranking", v: 3, rated: {}, order: o, been: {} };
  }
  function eachTier(fn) { for (var t = TOP; t >= BOTTOM; t--) fn(t); }
  function scored(r, ax) { return Number.isInteger(r[ax.k]) && r[ax.k] >= 0 && r[ax.k] <= ax.max; }
  function whole(r) { return AXES.every(function (ax) { return scored(r, ax) || (ax.k === OPEN && r[OPEN] === null); }); }
  function isOpen(r) { return r[OPEN] === null; }
  // The tier: the categories added up (null while one is missing; 0 is a tier).
  function totalOf(r) {
    return r && whole(r) ? AXES.reduce(function (n, ax) { return n + (r[ax.k] === null ? OPEN_AS : r[ax.k]); }, 0) : null;
  }
  // Site Ranking's decimalScore(): the tier for its best city, down to 0.9
  // less for its last (never under 0: tier 0's cities all read 0.0).
  function scoreOf(st, id) {
    var t = totalOf(st.rated[id]), list = st.order[t] || [], i = list.indexOf(id);
    if (i < 0) return null;
    return list.length === 1 ? t : Math.max(0, t - Math.round(0.9 * i / (list.length - 1) * 10) / 10);
  }
  function recOf(st, id) {
    var has = Object.prototype.hasOwnProperty;
    return has.call(st.rated, id) ? st.rated[id] : has.call(st.been, id) ? st.been[id] : null;
  }
  function beenList(st) {
    return Object.keys(st.been).sort(function (a, b) { return st.been[a].city.name.localeCompare(st.been[b].city.name); });
  }
  function person(id) { for (var i = 0; i < people.length; i++) if (people[i].id === id) return people[i]; return null; }
  function whoName(id) { var p = person(id); return id === me ? L.you : p ? p.name : "?"; }
  function rankingOf(id) { var p; return !id || id === me ? store : (p = person(id)) ? p.data : blank(); }
  // Newton's row is there from the start; it shows once it has a city.
  function others(but) { return people.filter(function (p) { return p.id !== but && (p.id !== OWNER || p.id === me || allIds(p.data).length); }); }
  function allIds(st) { return Object.keys(st.rated).concat(Object.keys(st.been)); }
  function fmt(x) { return x == null ? "—" : x.toFixed(1); }
  function rankedList(st) {
    var out = [];
    eachTier(function (t) { out = out.concat(st.order[t]); });
    return out;
  }

  function okVisit(v) {
    var m = /^(\d{4})-(\d\d)(?:-(\d\d))?$/.exec(typeof v === "string" ? v : "");
    if (!m || +m[2] < 1 || +m[2] > 12) return false;
    return !m[3] || (+m[3] >= 1 && +m[3] <= new Date(+m[1], +m[2], 0).getDate());
  }
  function cleanVisits(list) {
    var out = [];
    (Array.isArray(list) ? list : []).forEach(function (v) { if (okVisit(v) && out.indexOf(v) < 0) out.push(v); });
    return out.sort().reverse();
  }
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function visitText(v) {
    var m = /^(\d{4})-(\d\d)(?:-(\d\d))?$/.exec(v || "");
    if (!m) return "";
    if (ZH) return m[1] + "年" + (+m[2]) + "月" + (m[3] ? (+m[3]) + "日" : "");
    return MON[+m[2] - 1] + (m[3] ? " " + (+m[3]) + "," : "") + " " + m[1];
  }
  function visitsText(r, sep) { return r.visits.map(visitText).join(sep); }

  function cleanCity(c) {
    if (!c || typeof c !== "object" || typeof c.name !== "string" || !c.name.trim()) return null;
    var s = function (x) { return typeof x === "string" ? x : ""; };
    var at = Number.isFinite(c.lat) && Number.isFinite(c.lng) && Math.abs(c.lat) <= 90 && Math.abs(c.lng) <= 180;
    return { name: c.name, region: s(c.region), country: s(c.country), cc: s(c.cc),
             cont: CONTS.indexOf(c.cont) >= 0 ? c.cont : "", lat: at ? c.lat : null, lng: at ? c.lng : null };
  }
  // A city scored on earlier categories, in the nearest of today's words. v 1
  // to v 2: "Worth going for the food alone" (3) is "Food is the trip" (4) …
  // v 2 to v 3: the same words one point lower, the new question left open.
  // Counted as a 1, that lowers every total by 2 alike, so the order holds.
  function upgrade(r) {
    if (!r || typeof r !== "object" || OPEN in r) return r;
    var c = {}, first = "e" in r && !("m" in r);
    Object.keys(r).forEach(function (k) { if (k !== "t" && k !== "e") c[k] = r[k]; });
    if (first) { c.f = r.f + 1; c.a = r.t; c.m = Math.min(r.e, 3); }
    c.f--; c.a--; c.m--;
    c[OPEN] = null;
    return c;
  }
  function cleanRec(r) {
    var city = r && cleanCity(r.city);
    return city && { city: city, visits: cleanVisits(r.visits), notes: typeof r.notes === "string" ? r.notes : "",
                     season: SEASONS.indexOf(r.season) >= 0 ? r.season : "" };
  }
  // A ranking made whole: every rated city complete and in the tier its scores
  // add up to, once, in the order it was in; nothing listed that isn't rated.
  function clean(raw) {
    var st = blank(), seq = [];
    if (!raw || typeof raw !== "object" || !raw.rated || typeof raw.rated !== "object") return st;
    Object.keys(raw.rated).forEach(function (id) {
      var r = upgrade(raw.rated[id]), c = cleanRec(r);
      if (!c || !whole(r) || !/^[gx]/.test(id)) return;
      AXES.forEach(function (ax) { c[ax.k] = r[ax.k]; });
      st.rated[id] = c;
    });
    if (raw.been && typeof raw.been === "object") Object.keys(raw.been).forEach(function (id) {
      var c = cleanRec(raw.been[id]);
      if (c && /^[gx]/.test(id) && !recOf(st, id)) st.been[id] = c;
    });
    eachTier(function (t) { if (raw.order && Array.isArray(raw.order[t])) seq = seq.concat(raw.order[t]); });
    var placed = {};
    seq.concat(Object.keys(st.rated)).forEach(function (id) {
      if (typeof id !== "string" || !Object.prototype.hasOwnProperty.call(st.rated, id) || placed[id]) return;
      placed[id] = 1;
      st.order[totalOf(st.rated[id])].push(id);
    });
    return st;
  }

  // ---- this browser's copy ---------------------------------------------------------

  function read(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (e) { return null; } }
  function write(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function getToken() { try { return localStorage.getItem(TOKEN); } catch (e) { return null; } }
  function setToken(t) { try { if (t) localStorage.setItem(TOKEN, t); else localStorage.removeItem(TOKEN); } catch (e) {} }
  function unexpired(t) {
    try {
      var p = t.split(".")[0].replace(/-/g, "+").replace(/_/g, "/");
      return JSON.parse(atob(p + "===".slice((p.length + 3) % 4))).exp * 1000 > Date.now();
    } catch (e) { return false; }
  }
  function sig(txt) {
    var h = 5381;
    for (var i = 0; i < txt.length; i++) h = (h * 33 ^ txt.charCodeAt(i)) >>> 0;
    return txt.length + "." + h;
  }

  function load() {
    var w = read(WHO), txt = null, raw = null;
    store = blank(); claimed = false; base = null; pending = false; had = [];
    try { txt = localStorage.getItem(KEY); raw = JSON.parse(txt || "null"); } catch (e) {}
    if (raw && raw.v < 3) try { if (localStorage.getItem(BEFORE) === null) localStorage.setItem(BEFORE, txt); } catch (e) {}
    if (w && w.who && w.who !== me) {
      // Somebody else's copy. Once this browser is another person's, it goes
      // (kept aside if it had changes that never reached the server).
      if (me) {
        if (w.pending) write(KEPT, { who: w.who, data: raw });
        write(KEY, null);
        write(WHO, null);
      }
      return;
    }
    store = clean(raw);
    if (!w || !w.who) return;   // nobody's yet: pull() claims it
    claimed = true;
    base = Number.isInteger(w.base) ? w.base : null;
    had = Array.isArray(w.had) ? w.had : [];
    pending = !!w.pending || w.sig !== sig(txt || "");   // changed by an older copy of this page: send it
  }
  function keep() {
    var txt = JSON.stringify(store);
    try { localStorage.setItem(KEY, txt); } catch (e) { flash(L.unsaved, 9000); return; }
    if (me && claimed) write(WHO, { who: me, base: base, pending: pending, had: had, sig: sig(txt) });
  }
  function save() {
    if (me) pending = true;
    keep();
    push();
  }
  function forgetFriend() { friend = {}; write(FRIEND, null); }

  // ---- the server ----------------------------------------------------------------

  function call(method, path, body) {
    var h = {};
    if (body) h["Content-Type"] = "application/json";
    if (owner) h.Authorization = "Bearer " + getToken();
    else if (friend.id && friend.token) h["X-City-Me"] = friend.id + "." + friend.token;
    return fetch(SYNC + path, {
      method: method, cache: "no-store", credentials: "omit", headers: h, body: body ? JSON.stringify(body) : undefined
    }).then(function (r) {
      return r.json().catch(function () { return null; }).then(function (b) { return { status: r.status, body: b }; });
    });
  }

  // The server's ranking, plus the cities only this browser has: last in their
  // tier, in the order they were in. seen: ids the server has had; one of
  // those that is gone there was removed on another device, and stays gone.
  function mix(server, mine, seen) {
    var st = clean(server), n = 0;
    eachTier(function (t) {
      mine.order[t].forEach(function (id) {
        if (st.rated[id] || (seen.indexOf(id) >= 0 && !st.been[id])) return;
        delete st.been[id];
        st.rated[id] = mine.rated[id];
        st.order[t].push(id);
        n++;
      });
    });
    Object.keys(mine.been).forEach(function (id) {
      if (recOf(st, id) || seen.indexOf(id) >= 0) return;
      st.been[id] = mine.been[id];
      n++;
    });
    return { st: st, n: n };
  }
  // The first time: what this browser had before it joined goes with it.
  function claim(p) {
    var n = allIds(store).length, m = mix(p.data, store, []);
    if (n && allIds(p.data).length) write(KEPT, { who: null, data: store });
    store = m.st; base = p.updated; had = allIds(p.data); pending = m.n > 0; claimed = true;
    keep();
    if (m.n) flash(L.carried(m.n));
  }
  // The server moved on without this browser.
  function take(p) {
    var m = pending ? mix(p.data, store, had) : { st: clean(p.data), n: 0 };
    if (pending) flash(L.newer);
    store = m.st; base = p.updated; had = allIds(p.data); pending = m.n > 0;
    keep();
  }
  function mineIs(updated) {
    var p = person(me);
    if (p) { p.data = store; p.updated = updated; }
  }
  var LOOKING = { ranked: 1, detail: 1, friends: 1 };   // views a fresh copy may redraw under the reader

  // Everyone's rankings.
  function pull() {
    var turn = ++asked, was = JSON.stringify([me, people, store]);
    return call("GET", "/all").then(function (r) {
      if (turn !== asked) return;
      if (r.status !== 200 || !r.body) throw new Error(r.status);
      var first = !known;
      known = true;
      people = (r.body.people || []).map(function (p) { return { id: p.id, name: p.name, data: clean(p.data), updated: p.updated == null ? null : p.updated }; });
      var now = r.body.me || null;
      if (me && now !== me) {
        // The sign-in ran out, or this browser is no longer known.
        if (owner) { owner = false; setToken(null); flash(L.signedOut); }
        else { forgetFriend(); write(WHO, null); }   // the copy stays, and goes along when they join again
        me = null;
        load();
        state = { view: "ranked" };
      }
      var p = me && person(me);
      if (p) {
        if (!claimed) claim(p);
        else if (p.updated !== base && !(base !== null && p.updated !== null && p.updated < base)) take(p);
        p.data = store;
        if (!owner && friend.name !== p.name) { friend.name = p.name; write(FRIEND, friend); }
        if (pending) push();
      }
      if (state.who && !person(state.who)) state = { view: "ranked" };
      if (!me || (LOOKING[state.view] && (first || JSON.stringify([me, people, store]) !== was))) draw();
    });
  }
  function push() {
    if (!me || !claimed || !pending || sending) return;
    var who = me, sent = JSON.stringify(store);
    sending = true;
    clearTimeout(again);
    call("PUT", "/people/" + me, { data: store, base: base }).then(function (r) {
      sending = false;
      if (me !== who) return;
      if (r.status === 200 && r.body) {
        base = r.body.updated;
        had = allIds(JSON.parse(sent));
        pending = JSON.stringify(store) !== sent;   // changed again while it was on its way
        keep();
        mineIs(base);
        push();
      } else if (r.status === 409 && r.body && r.body.error === "newer") {
        take({ data: clean(r.body.data), updated: r.body.updated });
        mineIs(base);
        if (state.view === "compare") go(recOf(store, state.id) ? { view: "detail", id: state.id } : { view: "ranked" });
        else if (LOOKING[state.view]) draw();
        push();
      } else if (r.status === 401) pull().catch(function () {});
      else later();
    }, function () { sending = false; later(); });
  }
  function later() {
    flash(L.unsynced);
    clearTimeout(again);
    again = setTimeout(push, 30000);
  }

  function unplace(id) {
    eachTier(function (t) {
      var i = store.order[t].indexOf(id);
      if (i >= 0) store.order[t].splice(i, 1);
    });
  }
  // A city's rating and place, so Back can put them back (rec null: it had
  // none; been: it was one of the "can't judge").
  function snapshot(id) {
    var r = store.rated[id];
    if (!r) return { rec: null, been: store.been[id] || null };
    var t = totalOf(r);
    return { rec: JSON.parse(JSON.stringify(r)), tier: t, at: store.order[t].indexOf(id) };
  }
  function restore(id, was) {
    unplace(id);
    if (was.rec) {
      store.rated[id] = was.rec;
      store.order[was.tier].splice(was.at, 0, id);
    } else {
      delete store.rated[id];
      if (was.been) store.been[id] = was.been;
    }
    save();
  }

  // ---- the filter and List / Map -------------------------------------------------

  var where = getPref(WHERE, "all"), show = getPref(SHOW, "list") === "map" ? "map" : "list";
  function here(st, id) {
    var r = recOf(st, id), c = r && r.city;
    return !!c && (where === "all" || where === "c:" + c.cont || where === "n:" + c.cc);
  }
  // Continents and countries with a city of theirs. Only hides cities from the
  // list, the map and the PDF: tiers, comparisons and scores stay over them all.
  function whereBar(st) {
    var conts = {}, found = where === "all";
    allIds(st).forEach(function (id) {
      var c = recOf(st, id).city, k = c.cont || "";
      (conts[k] = conts[k] || {})[c.cc] = c.country;
      if (where === "c:" + c.cont || where === "n:" + c.cc) found = true;
    });
    if (!found) where = "all";
    var x = el("select", "ck-where");
    x.setAttribute("aria-label", L.whereLabel);
    x.appendChild(new Option(L.everywhere, "all"));
    CONTS.forEach(function (k) {
      if (!conts[k]) return;
      var g = el("optgroup");
      g.label = L.cont[k];
      g.appendChild(new Option(L.cont[k], "c:" + k));
      Object.keys(conts[k]).sort(function (a, b) { return conts[k][a].localeCompare(conts[k][b]); }).forEach(function (cc) {
        g.appendChild(new Option(conts[k][cc], "n:" + cc));
      });
      x.appendChild(g);
    });
    x.value = where;
    x.addEventListener("change", function () { where = x.value; setPref(WHERE, where); draw(); });
    return x;
  }
  function showBar() {
    var box = el("div", "pk-where pk-show");
    box.setAttribute("role", "group");
    box.setAttribute("aria-label", L.showLabel);
    ["list", "map"].forEach(function (k) {
      var b = button(null, L.show[k], function () { show = k; setPref(SHOW, k); draw(); });
      b.setAttribute("aria-pressed", String(show === k));
      box.appendChild(b);
    });
    return box;
  }

  // ---- views ------------------------------------------------------------------

  function go(next) {
    state = next;
    draw();
    var top = root.getBoundingClientRect().top + window.scrollY - 80;
    if (window.scrollY > top) window.scrollTo(0, Math.max(0, top));
  }
  function tally(st) {
    var ids = allIds(st), lands = {};
    ids.forEach(function (id) { lands[recOf(st, id).city.country] = 1; });
    return ids.length ? L.count(ids.length, Object.keys(lands).length) : "";
  }
  function rail(who) {
    var inside = !!me || solo, n = tally(who ? rankingOf(who) : store);
    tabsBox.hidden = backupBox.hidden = shareBox.hidden = !inside;
    tabs[2].hidden = !me;
    countEl.textContent = inside && n ? (who ? whoName(who) + " · " : "") + n : "";
    backupBox.querySelector('[data-act="pdf"]').hidden = backupBox.querySelector('[data-act="export"]').hidden = !allIds(store).length;
    shareBox.textContent = "";
    if (me) {
      var p = person(me);
      shareBox.appendChild(el("p", "pk-you", L.youAre(p ? p.name : owner ? "Newton" : friend.name || "")));
      shareBox.appendChild(button("pk-quiet", L.notYou, leave));
    } else {
      shareBox.appendChild(el("p", "pk-you", L.soloNote));
      shareBox.appendChild(button("pk-quiet", L.soloJoin, function () { solo = false; go({ view: "ranked" }); }));
    }
  }
  function leave() {
    if (claimed && pending && !window.confirm(L.leaveAsk)) return;
    if (owner) { owner = false; setToken(null); } else forgetFriend();
    if (claimed) { write(KEY, null); write(WHO, null); }   // it is on the server; a copy nobody claimed yet stays
    asked++;
    me = null;
    load();
    go({ view: "ranked" });
  }
  function draw() {
    var who = LOOKING[state.view] && state.who && state.who !== me ? state.who : null;
    rail(who);
    // Add a city is lit while a new one is being found, scored or placed.
    var on = state.view === "add" || state.view === "hand" || (state.view === "rate" && !recOf(store, state.id)) ||
      (state.view === "compare" && !state.was.rec && !state.was.been) ? "add" : state.view === "friends" || who ? "friends" : "ranked";
    tabs.forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-view") === on)); });
    view.textContent = "";
    if (!me && !solo) return drawJoin();
    if (me && !known && !allIds(store).length && LOOKING[state.view]) { view.appendChild(el("p", "pk-empty", L.loading)); return; }
    if (state.view === "friends") return drawFriends();
    if (state.view === "add") return drawAdd();
    if (state.view === "hand") return drawHand();
    if (state.view === "rate") return drawRate();
    if (state.view === "compare") return drawCompare();
    if (state.view === "detail" && recOf(rankingOf(who), state.id)) return drawDetail(who);
    drawRanked(rankingOf(who), who);
  }

  // ---- joining, as on the parks page ------------------------------------------------

  function drawJoin() {
    var form = el("form", "pk-join"), row = el("div", "pk-join-row"), input = el("input"), start = el("button", "pk-primary", L.joinGo);
    var msg = el("p", "pk-msg"), mine = allIds(store).length;
    form.appendChild(el("h2", "pk-title", L.joinTitle));
    form.appendChild(el("p", "pk-note", L.joinNote));
    if (mine) form.appendChild(el("p", "pk-note ck-keep", L.joinKeep(mine)));
    input.type = "text";
    input.maxLength = 30;
    input.autocomplete = "given-name";
    input.setAttribute("aria-label", L.name);
    input.placeholder = L.name;
    start.type = "submit";
    row.appendChild(input);
    row.appendChild(start);
    form.appendChild(row);
    msg.setAttribute("role", "status");
    form.appendChild(msg);
    // "Is that you?" for a name that's already here.
    var ask2 = el("div", "pk-join-ask"), askText = el("p", "pk-note");
    var yes = button("pk-primary", L.yesMe, function () { send(true); });
    ask2.hidden = true;
    ask2.appendChild(askText);
    ask2.appendChild(yes);
    ask2.appendChild(button("pk-quiet", L.notMe, function () { ask2.hidden = true; input.disabled = start.disabled = false; input.select(); }));
    form.appendChild(ask2);
    // Newton's password, when the name is his.
    var pw = el("div", "pk-join-row"), pwIn = el("input"), pwGo = button("pk-primary", L.enter, function () { if (pwIn.value) signIn(pwIn.value, msg, pwGo); });
    pw.hidden = true;
    pwIn.type = "password";
    pwIn.autocomplete = "current-password";
    pwIn.setAttribute("aria-label", L.password);
    pwIn.placeholder = L.password;
    pwIn.addEventListener("keydown", function (ev) { if (ev.key === "Enter") { ev.preventDefault(); pwGo.click(); } });
    pw.appendChild(pwIn);
    pw.appendChild(pwGo);
    form.appendChild(pw);
    // Cities from before there were friends: the list still works on its own.
    if (mine) {
      var acts = el("p", "pk-actions ck-notnow");
      acts.appendChild(button("pk-quiet", L.notNow, function () { solo = true; go({ view: "ranked" }); }));
      form.appendChild(acts);
    }
    function send(sure) {
      var name = input.value.replace(/\s+/g, " ").trim();
      if (!name) { input.focus(); return; }
      start.disabled = yes.disabled = true;
      msg.textContent = "";
      call("POST", "/join", { name: name, again: sure }).then(function (r) {
        var e = r.body && r.body.error;
        start.disabled = yes.disabled = false;
        if (r.status === 200 && r.body && r.body.token) {
          friend = { id: r.body.id, token: r.body.token, name: r.body.name };
          write(FRIEND, friend);
          enter(friend.id, sure);
        } else if (e === "owner") {
          msg.textContent = L.ownerAsk;
          pw.hidden = false;
          pwIn.focus();
        } else if (e === "name-taken") {
          askText.textContent = L.isThatYou(r.body.name, r.body.cities || 0);
          ask2.hidden = false;
          input.disabled = start.disabled = true;
          yes.focus();
        } else msg.textContent = e === "full" ? L.full : e === "bad-name" ? L.badName : r.status === 429 ? L.many : L.offline;
      }, function () { start.disabled = yes.disabled = false; msg.textContent = L.offline; });
    }
    form.addEventListener("submit", function (ev) { ev.preventDefault(); pw.hidden = true; send(false); });
    view.appendChild(form);
    if (!COARSE) input.focus({ preventScroll: true });
  }
  function enter(id, sure) {
    me = id;
    known = false;
    load();
    state = { view: sure || allIds(store).length ? "ranked" : "add" };
    draw();
    pull().catch(unreached);
  }
  function unreached() { known = true; if (LOOKING[state.view]) draw(); flash(L.offline); }
  function signIn(password, msg, btn) {
    btn.disabled = true;
    fetch(PERSONAL + "/login", {
      method: "POST", cache: "no-store", credentials: "omit",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: password })
    }).then(function (r) {
      return r.json().catch(function () { return null; }).then(function (b) {
        btn.disabled = false;
        if (r.status !== 200 || !b || !b.token) { msg.textContent = r.status === 401 ? L.wrong : r.status === 429 ? L.many : L.offline; return; }
        setToken(b.token);
        owner = true;
        forgetFriend();
        enter(OWNER, true);
      });
    }).catch(function () { btn.disabled = false; msg.textContent = L.offline; });
  }

  // ---- the friends ------------------------------------------------------------------

  function drawFriends() {
    var list = others(me);
    if (!list.length) { view.appendChild(el("p", "pk-note", L.noFriends)); return; }
    var ul = el("ul", "pk-list");
    list.forEach(function (p) {
      var li = el("li"), b = button("pk-row", null, function () { go({ view: "ranked", who: p.id }); }), nm = el("span", "pk-name");
      nm.appendChild(el("span", "pk-park", p.name));
      nm.appendChild(el("span", "pk-state", tally(p.data) || L.nCities(0)));
      b.appendChild(nm);
      b.appendChild(el("span", "pk-go", "→"));
      li.appendChild(b);
      ul.appendChild(li);
    });
    view.appendChild(ul);
  }
  // Newton may take a friend out (under their ranking).
  function removeFoot(who) {
    if (!owner || !who || who === OWNER) return;
    var acts = el("p", "pk-actions pk-foot");
    acts.appendChild(button("pk-quiet", L.removePerson(whoName(who)), function () {
      if (!window.confirm(L.removePersonAsk(whoName(who)))) return;
      call("DELETE", "/people/" + who).then(function (r) {
        if (r.status !== 200) { flash(r.status === 401 ? L.signedOut : L.offline); return; }
        people = people.filter(function (p) { return p.id !== who; });
        go({ view: "friends" });
      }, function () { flash(L.offline); });
    }));
    view.appendChild(acts);
  }
  // Every other person's rating of a city, on its page.
  function everyone(id, who) {
    var list = others(who || me);
    if (!me || !list.length) return;
    var rows = list.map(function (p) {
      var st = rankingOf(p.id), r = recOf(st, id), score = st.rated[id] ? scoreOf(st, id) : null;
      return { p: p, st: st, r: r, score: score, at: score !== null ? 2 : r ? 1 : 0 };
    }).sort(function (a, b) { return b.at - a.at || (b.score || 0) - (a.score || 0) || whoName(a.p.id).localeCompare(whoName(b.p.id)); });
    var sec = el("section", "pk-everyone"), ul = el("ul", "pk-list");
    sec.appendChild(el("h3", "pk-label", who ? L.othersOn : L.friendsOn));
    rows.forEach(function (x) {
      var li = el("li"), nm = el("span", "pk-name"), ranks = x.at === 2 ? rankedList(x.st) : [];
      var b = x.r ? button("pk-row", null, function () { go({ view: "detail", id: id, who: x.p.id }); }) : el("div", "pk-row is-off");
      nm.appendChild(el("span", "pk-park", whoName(x.p.id)));
      nm.appendChild(el("span", "pk-state", x.at === 2 ? L.of(ranks.indexOf(id) + 1, ranks.length) : x.r ? L.been : L.notRated));
      b.appendChild(nm);
      if (x.at === 2) { b.appendChild(scoreLine(x.r)); b.appendChild(el("span", "pk-sum", fmt(x.score))); }
      li.appendChild(b);
      ul.appendChild(li);
    });
    sec.appendChild(ul);
    view.appendChild(sec);
  }

  function points(r, ax) { return r[ax.k] === null ? "?" : String(r[ax.k]); }
  function scoreLine(r) {
    var line = el("span", "pk-scores");
    AXES.forEach(function (ax) {
      var s = el("span", "pk-score");
      s.appendChild(el("span", "pk-score-k", axisName(ax)));
      s.appendChild(el("span", "pk-score-v", points(r, ax)));
      line.appendChild(s);
    });
    return line;
  }
  function cityRow(c, right, fn, rank) {
    var li = el("li"), b = button("pk-row", null, fn);
    if (rank != null) b.appendChild(el("span", "pk-rank", String(rank)));
    var nm = el("span", "pk-name");
    nm.appendChild(el("span", "pk-park", c.name));
    nm.appendChild(el("span", "pk-state", placeText(c)));
    b.appendChild(nm);
    right.forEach(function (n) { b.appendChild(n); });
    li.appendChild(b);
    return li;
  }

  // Cities without the newest question's answer, and a way to the next one
  // (id: the city whose page this is, first if it is one of them).
  function openLine(st, id) {
    var open = rankedList(st).filter(function (x) { return isOpen(st.rated[x]); });
    if (!open.length) return;
    var p = el("p", "ck-open", L.openNote(open.length) + " ");
    p.appendChild(button("pk-quiet", L.openGo, function () { go({ view: "rate", id: open.indexOf(id) >= 0 ? id : open[0] }); }));
    view.appendChild(p);
  }
  // who: the friend whose ranking st is (none: one's own).
  function drawRanked(st, who) {
    var ids = rankedList(st), been = beenList(st);
    if (who) {
      var h = el("div", "pk-head");
      h.appendChild(button("pk-back", L.back, function () { go({ view: "friends" }); }));
      h.appendChild(el("h2", "pk-title", L.rankingOf(whoName(who))));
      view.appendChild(h);
      if (!ids.length && !been.length) { view.appendChild(el("p", "pk-note", L.nothingYet(whoName(who)))); removeFoot(who); return; }
    }
    if (!ids.length && !been.length) {
      view.appendChild(el("p", "pk-note pk-lead", L.none));
      view.appendChild(button("pk-primary", L.first, function () { go({ view: "add" }); }));
      return;
    }
    var bars = el("div", "pk-bars");
    bars.appendChild(whereBar(st));
    bars.appendChild(showBar());
    view.appendChild(bars);
    function inView(id) { return here(st, id); }
    var shown = ids.filter(inView);
    been = been.filter(inView);
    if (show === "map") { mapView(st, shown.concat(been), who); removeFoot(who); return; }
    if (!who) openLine(st);
    if (shown.length || !been.length) view.appendChild(el("p", "pk-note pk-lead", shown.length ? L.legend + (who ? " " + L.legendVs : "") : L.noneHere));
    // On a friend's list, a You column beside theirs, as on the parks page:
    // your rank among the cities shown and your score.
    var mine = {};
    if (who) rankedList(store).filter(function (id) { return here(store, id); }).forEach(function (id, i) { mine[id] = i + 1; });
    function beside(id, theirs) {
      if (!who) return theirs == null ? [] : [scoreLine(st.rated[id]), el("span", "pk-sum", theirs)];
      var both = el("span", "pk-both"), you = el("span", "pk-mine"), them = el("span", "pk-two");
      if (mine[id]) {
        you.appendChild(el("span", "pk-mine-rank", "#" + mine[id]));
        you.appendChild(el("span", "pk-mine-n", fmt(scoreOf(store, id))));
      } else you.appendChild(el("span", "pk-mine-rank", store.been[id] ? L.beenShort : "—"));
      if (theirs != null) them.appendChild(el("span", "pk-sum", theirs));
      both.appendChild(you);
      both.appendChild(them);
      return [both];
    }
    var rank = 0;
    function section(name, list, row) {
      if (!list.length) return;
      var sec = el("section", "pk-tier"), hd = el("h2", "pk-tier-head"), ol = el("ol", "pk-list" + (who ? " pk-vs" : ""));
      hd.appendChild(el("span", "pk-tier-n", name));
      if (who) {
        hd.classList.add("pk-vs-head");
        hd.appendChild(el("span", "pk-col pk-col-you", L.you));
        hd.appendChild(el("span", "pk-col pk-col-them", whoName(who)));
      } else hd.appendChild(el("span", null, L.nCities(list.length)));
      sec.appendChild(hd);
      list.forEach(function (id) { ol.appendChild(row(id, function () { go({ view: "detail", id: id, who: who || undefined }); })); });
      sec.appendChild(ol);
      view.appendChild(sec);
    }
    eachTier(function (t) {
      section(L.tier(t), st.order[t].filter(inView), function (id, open) {
        rank++;
        return cityRow(st.rated[id].city, beside(id, fmt(scoreOf(st, id))), open, rank);
      });
    });
    section(L.been, been, function (id, open) { return cityRow(st.been[id].city, beside(id, null), open, ""); });
    removeFoot(who);
  }

  // ---- finding a city ------------------------------------------------------------

  // data/cities.json (GeoNames), loaded the first time a city is added.
  var world = null, worldLoad = null;
  function loadWorld() {
    if (!worldLoad) {
      worldLoad = fetch("data/cities.json", { cache: "no-cache" }).then(function (r) {
        if (!r.ok) throw new Error(r.status);
        return r.json();
      }).then(function (d) {
        world = { countries: d.countries, rows: d.rows.map(function (r) {
          var land = d.countries[r[3]], name = fold(r[1]), also = r[6] ? " " + fold(r[6]) + " " : " ";
          return { id: "g" + r[0], key: name, also: also, text: " " + name + also + fold(d.regions[r[2]] + " " + land[0]) + " ",
                   city: { name: r[1], region: d.regions[r[2]], country: land[0], cc: r[3], cont: land[1], lat: r[4], lng: r[5] } };
        }) };
      });
      worldLoad.catch(function () { worldLoad = null; });
    }
    return worldLoad;
  }
  // Every word typed must start a word of the name, region or country. The
  // name itself first, then names starting so; the biggest city first in each.
  var CAP = 40;
  function find(q) {
    var ws = q.split(" "), sets = [[], [], []];
    world.rows.forEach(function (c) {
      for (var i = 0; i < ws.length; i++) if (c.text.indexOf(" " + ws[i]) < 0) return;
      sets[c.key === q || c.also.indexOf(" " + q + " ") >= 0 ? 0 : c.key.indexOf(q) === 0 ? 1 : 2].push(c);
    });
    return sets[0].concat(sets[1], sets[2]);
  }
  function needWorld(then) {
    if (world) return true;
    var was = state;
    view.appendChild(el("p", "pk-empty", L.loading));
    loadWorld().then(function () { if (state === was) draw(); }, function () {
      if (state !== was) return;
      view.textContent = "";
      view.appendChild(el("p", "pk-note pk-lead", L.failed));
      view.appendChild(button("pk-primary", L.again, draw));
    });
    return false;
  }

  function drawAdd() {
    if (!needWorld()) return;
    var box = el("input", "pk-search");
    box.type = "search";
    box.placeholder = L.search;
    box.setAttribute("aria-label", L.search);
    box.autocomplete = "off";
    box.value = query;
    view.appendChild(box);
    var note = el("p", "pk-note pk-lead"), ul = el("ul", "pk-list ck-found"), foot = el("p", "pk-actions pk-foot");
    note.setAttribute("aria-live", "polite");
    view.appendChild(note);
    view.appendChild(ul);
    foot.appendChild(button("pk-quiet", L.byHand, function () { go({ view: "hand" }); }));
    view.appendChild(foot);
    function fill() {
      var q = fold(query);
      ul.textContent = "";
      ul.hidden = true;
      if (q.length < 2) { note.textContent = L.hint; return; }
      var hits = find(q);
      note.textContent = !hits.length ? L.nothing : hits.length > CAP ? L.more(CAP) : "";
      ul.hidden = !hits.length;
      hits.slice(0, CAP).forEach(function (c) {
        var mine = recOf(store, c.id);
        ul.appendChild(cityRow(c.city, [el("span", "pk-go", (store.rated[c.id] ? fmt(scoreOf(store, c.id)) : mine ? L.been : L.rate) + " →")], function () {
          go(mine ? { view: "detail", id: c.id } : { view: "rate", id: c.id, city: c.city });
        }));
      });
    }
    box.addEventListener("input", function () { query = box.value; fill(); });
    fill();
    if (!COARSE) box.focus();
  }

  // A place too small for the list: its name and country, no location.
  function drawHand() {
    if (!needWorld()) return;
    var form = el("form", "pk-more");
    var h = el("div", "pk-head");
    h.appendChild(button("pk-back", L.back, function () { go({ view: "add" }); }));
    h.appendChild(el("h2", "pk-title", L.handTitle));
    view.appendChild(h);
    view.appendChild(el("p", "pk-note pk-lead", L.handNote));
    function field(label, input) {
      var f = el("label", "pk-field");
      f.appendChild(el("span", null, label));
      f.appendChild(input);
      form.appendChild(f);
      return input;
    }
    var name = field(L.cityName, el("input")), region = field(L.region + L.optional, el("input")), land = field(L.country, el("select"));
    name.type = region.type = "text";
    name.maxLength = region.maxLength = 80;
    name.required = land.required = true;
    name.value = query.trim();
    land.appendChild(new Option("", ""));
    Object.keys(world.countries).sort(function (a, b) { return world.countries[a][0].localeCompare(world.countries[b][0]); })
      .forEach(function (cc) { land.appendChild(new Option(world.countries[cc][0], cc)); });
    var acts = el("p", "pk-actions"), next = el("button", "pk-primary", L.next);
    next.type = "submit";
    acts.appendChild(next);
    form.appendChild(acts);
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var n = name.value.trim(), cc = land.value;
      if (!n || !cc) return;
      var id = "x-" + (cc + " " + region.value + " " + n).toLowerCase().trim().replace(/\s+/g, "-");
      if (recOf(store, id)) { go({ view: "detail", id: id }); return; }
      go({ view: "rate", id: id, city: { name: n, region: region.value.trim(), country: world.countries[cc][0], cc: cc,
                                         cont: world.countries[cc][1], lat: null, lng: null } });
    });
    view.appendChild(form);
  }

  // ---- rating: the categories first -------------------------------------------------

  function head(c, back) {
    var h = el("div", "pk-head");
    h.appendChild(button("pk-back", L.back, back));
    h.appendChild(el("h2", "pk-title", c.name));
    h.appendChild(el("p", "pk-state", placeText(c)));
    return h;
  }

  // state: { id, city, draft?, skip? }. draft: what was filled in, when Back
  // returns here from the first comparison. skip: open with "can't judge" on.
  function drawRate() {
    var id = state.id, old = store.rated[id], had = recOf(store, id), from = state.draft || had || {}, city = had ? had.city : state.city;
    var r = { season: from.season || "" }, skip = !!state.skip;
    AXES.forEach(function (ax) { r[ax.k] = scored(from, ax) ? from[ax.k] : null; });
    function leave() { go(had ? { view: "detail", id: id } : { view: "add" }); }
    view.appendChild(head(city, leave));
    var hd = el("div", "pk-scores-head"), tot = el("p", "pk-total");
    hd.appendChild(el("h2", "pk-title pk-ask", L.scoreIt));
    hd.appendChild(tot);
    view.appendChild(hd);
    var note = el("p", "pk-note pk-lead"), axes = el("div"), skipB = button("pk-season ck-skip", L.been, function () { skip = !skip; sync(); });
    view.appendChild(note);
    view.appendChild(skipB);
    view.appendChild(axes);
    var saveB = button("pk-primary", L.save, submit);
    // Only a new total (or a new city) needs a place among its tier's others.
    function total() { return AXES.every(function (ax) { return scored(r, ax); }) ? totalOf(r) : null; }
    function asks() {
      var t = skip ? null : total();
      return t !== null && !(old && totalOf(old) === t) ? store.order[t].filter(function (x) { return x !== id; }).length : 0;
    }
    function sync() {
      var t = total();
      hd.hidden = skip;
      tot.textContent = L.total + "  " + (t === null ? "—" : t) + " / " + TOP;
      note.textContent = skip ? L.beenNote : L.scoreNote;
      axes.hidden = skip;
      skipB.setAttribute("aria-pressed", String(skip));
      saveB.disabled = !skip && t === null;
      saveB.textContent = asks() ? L.saveCompare : L.save;
    }
    AXES.forEach(function (ax) {
      var f = el("fieldset", "pk-axis"), row = el("div", "pk-pick"), says = el("ol", "ck-says"), btns = [];
      f.appendChild(el("legend", null, ax.ask || axisName(ax)));
      if (ax.note) f.appendChild(el("p", "ck-consider", ax.note));
      function mark() {
        btns.forEach(function (b, i) {
          b.setAttribute("aria-pressed", String(r[ax.k] === i));
          says.children[i].classList.toggle("is-on", r[ax.k] === i);
        });
      }
      ax.say.forEach(function (s, i) {
        var b = button(null, String(i), function () { r[ax.k] = i; mark(); sync(); });
        b.setAttribute("aria-label", (ax.ask || axisName(ax)) + " " + i + ": " + s);
        btns.push(b);
        row.appendChild(b);
        says.appendChild(el("li", null, s));
      });
      mark();
      f.appendChild(row);
      f.appendChild(says);
      axes.appendChild(f);
    });

    var more = el("div", "pk-more");
    var dl = el("div", "pk-field pk-visits"), vrows = el("div", "pk-visit-rows");
    dl.appendChild(el("span", "pk-field-k", L.visited + L.optional));
    dl.appendChild(el("p", "pk-visit-note", L.visitNote));
    dl.appendChild(vrows);
    (from.visits && from.visits.length ? from.visits : [""]).forEach(function (v) { vrows.appendChild(visitRow(v, vrows)); });
    dl.appendChild(button("pk-quiet pk-visit-add", L.addVisit, function () {
      var row = visitRow("", vrows);
      vrows.appendChild(row);
      row.firstChild.focus();
    }));
    more.appendChild(dl);
    var sl = el("div", "pk-field"), srow = el("div", "pk-seasons ck-seasons");
    sl.appendChild(el("span", null, L.seasonK + L.optional));
    srow.setAttribute("role", "group");
    srow.setAttribute("aria-label", L.seasonK);
    SEASONS.forEach(function (k) {
      var b = button("pk-season", L.season[k], function () {
        r.season = r.season === k ? "" : k;   // tapping the lit one clears it
        [].forEach.call(srow.children, function (x, i) { x.setAttribute("aria-pressed", String(SEASONS[i] === r.season)); });
      });
      b.setAttribute("aria-pressed", String(r.season === k));
      srow.appendChild(b);
    });
    sl.appendChild(srow);
    more.appendChild(sl);
    var nl = el("label", "pk-field"), notes = el("textarea");
    nl.appendChild(el("span", null, L.notes + L.optional));
    notes.rows = 3;
    notes.value = from.notes || "";
    nl.appendChild(notes);
    more.appendChild(nl);
    view.appendChild(more);

    // Saved at once, last in its tier; the comparisons then move it to its
    // place, so leaving half-way loses nothing.
    function submit() {
      var was = snapshot(id), compare = asks(), t = total();
      if (!skip && t === null) return;
      var rec = { city: city, season: r.season, notes: notes.value.trim(),
                  visits: cleanVisits([].map.call(vrows.children, function (x) { return x.read(); })) };
      if (skip) {
        unplace(id);
        delete store.rated[id];
        store.been[id] = rec;
        save();
        go({ view: "detail", id: id });
        return;
      }
      AXES.forEach(function (ax) { rec[ax.k] = r[ax.k]; });
      delete store.been[id];
      store.rated[id] = rec;
      if (!was.rec || was.tier !== t) { unplace(id); store.order[t].push(id); }
      save();
      if (compare) startCompare(id, was, rec);
      else go({ view: "detail", id: id });
    }
    var acts = el("p", "pk-actions");
    acts.appendChild(saveB);
    acts.appendChild(button("pk-quiet", L.cancel, leave));
    view.appendChild(acts);
    sync();
  }

  // A row of [month] [day] [year] selects; .read() gives "YYYY-MM(-DD)" or "".
  function visitRow(v, rows) {
    var m = /^(\d{4})-(\d\d)(?:-(\d\d))?$/.exec(v || "") || [];
    var row = el("div", "pk-visit"), days = [], mons = [], yrs = [];
    function two(i) { return (i < 10 ? "0" : "") + i; }
    for (var i = 1; i <= 31; i++) days.push([two(i), String(i)]);
    MON.forEach(function (n, i) { mons.push([two(i + 1), ZH ? (i + 1) + "月" : n]); });
    for (var y = new Date().getFullYear(); y >= 1940; y--) yrs.push([String(y), String(y)]);
    function sel(label, opts, val) {
      var x = el("select");
      x.setAttribute("aria-label", label);
      x.appendChild(new Option(label, ""));
      opts.forEach(function (o) { x.appendChild(new Option(o[1], o[0])); });
      x.value = val || "";
      return x;
    }
    var mo = sel(L.monthK, mons, m[2]), da = sel(L.dayK, days, m[3]), yr = sel(L.yearK, yrs, m[1]);
    (ZH ? [yr, mo, da] : [mo, da, yr]).forEach(function (x) { row.appendChild(x); });
    var x = button("pk-quiet pk-visit-x", "×", function () {
      row.remove();
      if (!rows.children.length) rows.appendChild(visitRow("", rows));
    });
    x.setAttribute("aria-label", L.removeVisit);
    row.appendChild(x);
    row.read = function () {
      if (!mo.value || !yr.value) return "";
      var d = yr.value + "-" + mo.value + (da.value ? "-" + da.value : "");
      return okVisit(d) ? d : yr.value + "-" + mo.value;   // a day past the month's end is dropped
    };
    return row;
  }

  // ---- then "Which did you like more?" within the tier --------------------------------

  // others: the tier's other cities, best first. lo..hi: the stretch it can
  // still go in. was: the rating and place before this round. draft: the form
  // to return to with Back (none for Compare again).
  function startCompare(id, was, draft) {
    var others = store.order[totalOf(store.rated[id])].filter(function (x) { return x !== id; });
    ask({ view: "compare", id: id, others: others, lo: 0, hi: others.length, n: 1, was: was, draft: draft || null, prev: null });
  }
  function ask(s) {
    if (s.lo >= s.hi) { place(s, s.lo); return; }
    s.swap = Math.random() < .5;   // which side the new city is on, as on Site Ranking
    go(s);
  }
  function place(s, at) {
    unplace(s.id);
    store.order[totalOf(store.rated[s.id])].splice(at, 0, s.id);
    save();
    go({ view: "detail", id: s.id });
  }
  function drawCompare() {
    var s = state, mid = (s.lo + s.hi) >> 1, other = s.others[mid];
    var h = el("div", "pk-head");
    h.appendChild(button("pk-back", L.back, function () {
      if (s.prev) { go(s.prev); return; }
      var city = store.rated[s.id].city;
      restore(s.id, s.was);
      go(s.draft ? { view: "rate", id: s.id, city: city, draft: s.draft } : { view: "detail", id: s.id });
    }));
    h.appendChild(el("p", "pk-kicker", L.tier(totalOf(store.rated[s.id])) + " · " + L.step(s.n, Math.ceil(Math.log2(s.others.length + 1)))));
    h.appendChild(el("h2", "pk-title", L.which));
    view.appendChild(h);
    var pair = el("div", "pk-pair");
    (s.swap ? [other, s.id] : [s.id, other]).forEach(function (id) {
      var r = store.rated[id];
      var c = button("pk-card", null, function () {
        ask({ view: "compare", id: s.id, others: s.others, lo: id === s.id ? s.lo : mid + 1, hi: id === s.id ? mid : s.hi,
              n: s.n + 1, was: s.was, draft: s.draft, prev: s });
      });
      c.appendChild(el("span", "pk-park", r.city.name));
      c.appendChild(el("span", "pk-state", placeText(r.city)));
      c.appendChild(scoreLine(r));
      if (r.visits.length) c.appendChild(el("span", "pk-card-score", visitText(r.visits[0])));
      pair.appendChild(c);
    });
    view.appendChild(pair);
    var acts = el("p", "pk-actions");
    acts.appendChild(button("pk-quiet", L.close, function () { place(s, mid); }));
    view.appendChild(acts);
  }

  // ---- a city's page -----------------------------------------------------------------

  function drawDetail(who) {
    var st = rankingOf(who), id = state.id, r = recOf(st, id), been = !st.rated[id], t = totalOf(r), list = rankedList(st);
    view.appendChild(head(r.city, function () { go({ view: "ranked", who: who || undefined }); }));
    if (who) view.appendChild(el("p", "pk-label", L.rankingOf(whoName(who))));
    var box = el("div", "pk-detail"), big = el("p", "pk-big");
    if (been) box.appendChild(el("p", "ck-been-k", L.been));
    else {
      big.appendChild(el("span", "pk-big-n", fmt(scoreOf(st, id))));
      big.appendChild(el("span", "pk-big-of", "/ " + TOP));
      big.appendChild(el("span", "pk-big-rank", L.of(list.indexOf(id) + 1, list.length)));
      box.appendChild(big);
    }
    function line(k, v, txt) {
      var row = el("p", "pk-axis-line" + (v == null ? " ck-wide" : ""));
      row.appendChild(el("span", "pk-score-k", k));
      if (v != null) row.appendChild(el("span", "pk-score-v", v));
      row.appendChild(el("span", "pk-axis-txt", txt));
      box.appendChild(row);
    }
    if (!been) AXES.forEach(function (ax) { line(axisName(ax), points(r, ax) + " / " + ax.max, r[ax.k] === null ? L.openTxt : ax.say[r[ax.k]]); });
    if (!been) line(L.total, t + " / " + TOP, L.tier(t) + " · " + L.of(st.order[t].indexOf(id) + 1, st.order[t].length));
    if (r.season) line(L.seasonK, null, L.season[r.season]);
    if (r.visits.length) line(L.visited, null, visitsText(r, " · "));
    if (r.notes) box.appendChild(el("p", "pk-notes", r.notes));
    view.appendChild(box);
    if (!who) openLine(store, id);
    everyone(id, who);
    var acts = el("p", "pk-actions");
    if (who) {
      var had1 = recOf(store, id);
      acts.appendChild(button("pk-primary", had1 ? L.seeMine : L.rateToo, function () {
        go(had1 ? { view: "detail", id: id } : { view: "rate", id: id, city: r.city });
      }));
      view.appendChild(acts);
      return;
    }
    acts.appendChild(button("pk-primary", L.addMore, function () { query = ""; go({ view: "add" }); }));
    acts.appendChild(button("pk-quiet", been ? L.rateIt : L.edit, function () { go({ view: "rate", id: id }); }));
    if (been) acts.appendChild(button("pk-quiet", L.editBeen, function () { go({ view: "rate", id: id, skip: true }); }));
    else if (store.order[t].length > 1) acts.appendChild(button("pk-quiet", L.recompare, function () { startCompare(id, snapshot(id)); }));
    acts.appendChild(button("pk-quiet", been ? L.removeBeen : L.remove, function () {
      if (!window.confirm((been ? L.removeBeenAsk : L.removeAsk)(r.city.name))) return;
      unplace(id);
      delete store.rated[id];
      delete store.been[id];
      save();
      go({ view: "ranked" });
    }));
    view.appendChild(acts);
  }

  // ---- the map --------------------------------------------------------------
  // The parks page's map (parks.js): MapLibre on OpenFreeMap's tiles in the
  // landing's colours, kept across redraws, loaded on first use. A pin's colour
  // is the city's score, 10 green through amber to 0 red; grey for "can't judge".

  var ML = "https://cdn.jsdelivr.net/npm/maplibre-gl@6.11.2/dist/maplibre-gl";
  var mlLoad = null, map = null, mapReady = false, mapFailed = false, mapBox = null, mapEl = null, pins = [], mapWant = null;
  var COARSE = !!(window.matchMedia && matchMedia("(pointer: coarse)").matches);
  var TILES = "https://tiles.openfreemap.org/planet";
  var GLYPHS = "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf";
  var ATTR = '<a href="https://openfreemap.org">OpenFreeMap</a> <a href="https://www.openmaptiles.org/">© OpenMapTiles</a> ' +
    '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>';
  function W(a) { return "rgba(255,255,255," + a + ")"; }
  function K(a) { return "rgba(0,0,0," + a + ")"; }
  var PALETTE = {
    black: { land: "#161616", sea: "#0a0a0a", ice: W(.04), coast: W(.16), river: W(.06), border: W(.2), state: W(.1),
             country: W(.28), stateName: W(.2), city: W(.3) },
    white: { land: "#dededa", sea: "#ecece9", ice: W(.4), coast: K(.28), river: K(.07), border: K(.22), state: K(.11),
             country: K(.45), stateName: K(.3), city: K(.42) }
  };
  function mapStyle() {
    var P = PALETTE[document.documentElement.getAttribute("data-theme") === "light" ? "white" : "black"];
    var poly = ["match", ["geometry-type"], ["Polygon", "MultiPolygon"], true, false], dry = ["!=", ["get", "brunnel"], "tunnel"];
    function text(size, color, extra) {
      var layout = { "text-field": ["coalesce", ["get", "name:en"], ["get", "name:latin"]], "text-font": ["Noto Sans Regular"],
        "text-size": size, "text-transform": "uppercase", "text-letter-spacing": .2, "text-max-width": 8 };
      for (var k in extra) layout[k] = extra[k];
      return { layout: layout, paint: { "text-color": color } };
    }
    var layers = [{ id: "land", type: "background", paint: { "background-color": P.land } }];
    [
      ["water", "fill", "water", 0, ["all", poly, dry], { "fill-color": P.sea, "fill-antialias": false }],
      ["ice", "fill", "landcover", 2, ["match", ["get", "subclass"], ["glacier", "ice_shelf"], true, false], { "fill-color": P.ice, "fill-antialias": false }],
      ["coast", "line", "water", 0, ["all", poly, ["match", ["get", "class"], ["ocean", "sea", "lake"], true, false], dry],
        { "line-color": P.coast, "line-width": ["interpolate", ["linear"], ["zoom"], 1, .5, 7, .8],
          "line-opacity": ["interpolate", ["linear"], ["zoom"], 5, 1, 7.5, .4] }],
      ["river", "line", "waterway", 6, dry, { "line-color": P.river }],
      ["admin-4", "line", "boundary", 2.5, ["all", ["==", ["get", "admin_level"], 4], ["!=", ["get", "maritime"], 1]],
        { "line-color": P.state, "line-width": .6, "line-dasharray": [2, 2] }],
      ["admin-2", "line", "boundary", 0, ["all", ["==", ["get", "admin_level"], 2], ["!=", ["get", "maritime"], 1], ["!=", ["get", "disputed"], 1]],
        { "line-color": P.border, "line-width": .6 }],
      ["country", "symbol", "place", 1.5, ["==", ["get", "class"], "country"], text(11, P.country)],
      ["state", "symbol", "place", 3.4, ["==", ["get", "class"], "state"], text(10, P.stateName, { "text-max-width": 12, "text-padding": 16 })],
      ["city", "symbol", "place", 6, ["==", ["get", "class"], "city"], text(10, P.city, { "text-padding": 12 })]
    ].forEach(function (d) {
      var ly = { id: d[0], type: d[1], source: "omt", "source-layer": d[2], minzoom: d[3], filter: d[4] };
      if (d[1] === "symbol") { ly.layout = d[5].layout; ly.paint = d[5].paint; } else ly.paint = d[5];
      layers.push(ly);
    });
    return { version: 8, projection: { type: "mercator" }, glyphs: GLYPHS,
      sources: { omt: { type: "vector", url: TILES, maxzoom: 9, attribution: ATTR } },
      transition: { duration: 0, delay: 0 }, layers: layers };
  }
  function repaintMap() {
    if (!map || !mapReady) return;
    try { mapStyle().layers.forEach(function (ly) { for (var k in ly.paint) map.setPaintProperty(ly.id, k, ly.paint[k]); }); } catch (e) {}
  }
  document.addEventListener("nl:theme", repaintMap);

  function loadMapLibre() {
    if (window.maplibregl) return Promise.resolve(window.maplibregl);
    if (!mlLoad) {
      var css = new Promise(function (ok, no) {
        var l = document.createElement("link");
        l.rel = "stylesheet"; l.href = ML + ".css"; l.onload = ok; l.onerror = no;
        document.head.insertBefore(l, document.querySelector('link[href^="assets/"]'));
      });
      mlLoad = Promise.all([import(ML + ".mjs"), css]).then(function (r) { window.maplibregl = r[0]; return r[0]; });
    }
    return mlLoad;
  }

  function mapView(st, ids, who) {
    if (!mapBox) {
      mapBox = el("div", "pk-map");
      mapEl = el("div", "pk-map-canvas");
      mapBox.appendChild(mapEl);
    }
    var on = ids.filter(function (id) { return recOf(st, id).city.lat != null; });
    var grey = on.filter(function (id) { return !st.rated[id]; }).length;
    view.appendChild(mapBox);
    var key = el("p", "pk-map-key"), k = el("span", "pk-key");
    k.appendChild(document.createTextNode(String(TOP)));
    k.appendChild(el("i", "pk-ramp"));
    k.appendChild(document.createTextNode(String(BOTTOM)));
    if (grey < on.length || !grey) key.appendChild(k);
    if (grey) {
      var g = el("span", "pk-key");
      g.appendChild(el("i", "pk-dot ck-dot-been"));
      g.appendChild(document.createTextNode(L.been));
      key.appendChild(g);
    }
    key.appendChild(el("span", "pk-key", L.mapCount(on.length) + (on.length < ids.length ? " · " + L.offMap(ids.length - on.length) : "")));
    view.appendChild(key);
    if (mapFailed) { view.insertBefore(el("p", "pk-note", L.mapFailed), mapBox); mapBox.hidden = true; return; }
    mapWant = { st: st, ids: on, who: who || undefined };
    loadMapLibre().then(startMap, function () { mapFailed = true; if (state.view === "ranked" && show === "map") draw(); });
    if (map) { map.resize(); if (mapReady) placePins(); }
  }
  function startMap(ml) {
    if (map) return;
    try {
      map = new ml.Map({
        container: mapEl, style: mapStyle(), bounds: [[-130, -45], [160, 65]], fitBoundsOptions: { padding: 20 },
        minZoom: 0, maxZoom: 11, renderWorldCopies: false,
        pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
        attributionControl: false, keyboard: false, boxZoom: false,
        dragRotate: false, pitchWithRotate: false, touchPitch: false, cooperativeGestures: true,
        locale: { "CooperativeGesturesHandler.MobileHelpText": L.zoomTouch,
                  "CooperativeGesturesHandler.WindowsHelpText": L.zoomWin,
                  "CooperativeGesturesHandler.MacHelpText": L.zoomMac }
      });
    } catch (e) { mapFailed = true; map = null; draw(); return; }   // no WebGL, most often
    map.touchZoomRotate.disableRotation();
    map.getCanvas().setAttribute("aria-hidden", "true");
    map.addControl(new ml.NavigationControl({ showCompass: false }), "top-right");
    map.addControl(new ml.AttributionControl({ compact: true }), "bottom-right");
    map.on("load", function () { mapReady = true; repaintMap(); placePins(); });
    map.on("click", closeTips);
  }
  function closeTips() { pins.forEach(function (p) { p.el.classList.remove("is-open"); }); }
  function pinColor(score) {
    var t = Math.min(1, Math.max(0, (TOP - score) / (TOP - BOTTOM)));
    return "hsl(" + Math.round(130 * (1 - t)) + ", 58%, " + Math.round(42 + 6 * Math.sin(Math.PI * t)) + "%)";
  }
  function placePins() {
    var w = mapWant;
    if (!map || !w) return;
    pins.forEach(function (p) { p.marker.remove(); });
    pins = [];
    var ids = w.ids.filter(function (id) { return recOf(w.st, id); });   // one may have been removed while the map loaded
    if (!ids.length) return;
    var ml = window.maplibregl, b = new ml.LngLatBounds();
    // The unscored, then the lowest first, so the best cities' pins sit on top where they crowd.
    ids.reverse().forEach(function (id) {
      var c = recOf(w.st, id).city, score = w.st.rated[id] ? scoreOf(w.st, id) : null;
      var e = button("pk-pin", null, function (ev) {
        ev.stopPropagation();
        if (COARSE && !e.classList.contains("is-open")) { closeTips(); e.classList.add("is-open"); return; }
        go({ view: "detail", id: id, who: w.who });
      });
      e.setAttribute("aria-label", c.name + ", " + (score == null ? L.been : fmt(score) + " / " + TOP));
      e.style.setProperty("--pin", score == null ? "var(--ck-been)" : pinColor(score));
      e.appendChild(el("i", "pk-dot"));
      var tip = el("span", "pk-tip");
      tip.appendChild(el("span", "pk-tip-name", c.name));
      if (score != null) tip.appendChild(el("span", "pk-tip-score", fmt(score)));
      e.appendChild(tip);
      pins.push({ el: e, marker: new ml.Marker({ element: e, anchor: "center" }).setLngLat([c.lng, c.lat]).addTo(map) });
      b.extend([c.lng, c.lat]);
    });
    map.resize();
    map.fitBounds(b, { padding: Math.min(60, Math.round(mapEl.clientWidth / 8)), maxZoom: 6, animate: false });
  }

  // ---- the rail's buttons -------------------------------------------------------

  tabs.forEach(function (b) {
    b.addEventListener("click", function () { go({ view: b.getAttribute("data-view") }); });
  });
  function flash(msg, ms) {
    var aside = root.querySelector(".about-rail");
    var n = aside.querySelector(".pk-flash") || el("p", "pk-flash");
    n.setAttribute("role", "status");
    aside.appendChild(n);
    n.textContent = msg;
    clearTimeout(flash.t);
    flash.t = setTimeout(function () { n.textContent = ""; }, ms || 4000);
  }
  backupBox.querySelector('[data-act="export"]').addEventListener("click", function () {
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(store, null, 1)], { type: "application/json" }));
    a.download = "city-ranking-" + new Date().toISOString().slice(0, 10) + ".json";
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 0);
    flash(L.saved);
  });
  backupBox.querySelector('[data-act="import"]').addEventListener("click", function () { fileIn.click(); });
  fileIn.addEventListener("change", function () {
    var f = fileIn.files && fileIn.files[0];
    fileIn.value = "";
    if (!f) return;
    f.text().then(function (txt) {
      var raw = JSON.parse(txt);
      if (!raw || raw.kind !== "city-ranking") throw new Error("not a city ranking");
      var next = clean(raw), n = allIds(next).length;
      if (allIds(store).length && !window.confirm(L.replaceAsk(n))) return;
      store = next;
      save();
      go({ view: "ranked" });
      flash(L.restored);
    }).catch(function () { flash(L.badFile); });
  });

  // Export PDF, as on the parks page: a page built for the print dialog
  // (.pk-print; parks.css hides everything else on paper), a table a tier.
  backupBox.querySelector('[data-act="pdf"]').addEventListener("click", function () {
    var old = document.querySelector(".pk-print"), title = me && me !== OWNER && friend.name ? L.titleOf(friend.name) : L.title;
    if (old) old.remove();
    var page = el("section", "pk-print ck-print"), today = new Date(), mine = function (id) { return here(store, id); }, been = beenList(store).filter(mine),
        shown = rankedList(store).filter(mine).concat(been), rank = 0;
    page.appendChild(el("h1", null, title));
    var d = ZH ? today.getFullYear() + "年" + (today.getMonth() + 1) + "月" + today.getDate() + "日"
               : today.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
    var scope = where === "all" || !shown.length ? "" : where.charAt(0) === "c" ? L.cont[where.slice(2)] : recOf(store, shown[0]).city.country;
    page.appendChild(el("p", "pk-print-sub", L.pdfMade(d) + (scope ? " · " + scope : "") + " · " + L.nCities(shown.length)));
    function table(name, cols, ids, cls, num, cells) {
      if (!ids.length) return;
      page.appendChild(el("h2", null, name));
      var tb = el("table", cls), thead = el("thead"), hr = el("tr"), body = el("tbody");
      cols.forEach(function (c, i) { hr.appendChild(el("th", num(i) ? "n" : null, c)); });
      thead.appendChild(hr);
      tb.appendChild(thead);
      ids.forEach(function (id) {
        var r = recOf(store, id), tr = el("tr");
        cells(r, id).concat([r.season ? L.season[r.season] : "", visitsText(r, ZH ? "、" : "; ")]).forEach(function (v, i) {
          tr.appendChild(el("td", num(i) ? "n" : i === 1 ? "park" : null, v));
        });
        body.appendChild(tr);
        if (r.notes) {
          var nr = el("tr", "pk-print-notes"), td = el("td", null, r.notes);
          nr.appendChild(el("td"));
          td.colSpan = cols.length - 1;
          nr.appendChild(td);
          body.appendChild(nr);
        }
      });
      tb.appendChild(body);
      page.appendChild(tb);
    }
    eachTier(function (t) {
      table(L.tier(t), L.pdfCols, store.order[t].filter(mine), null, function (i) { return i > 2 && i < 8; }, function (r, id) {
        rank++;
        return [String(rank), r.city.name, placeText(r.city), fmt(scoreOf(store, id))].concat(AXES.map(function (ax) { return points(r, ax); }));
      });
    });
    table(L.been, L.beenCols, been, "ck-been", function () { return false; }, function (r) { return ["", r.city.name, placeText(r.city)]; });
    document.body.appendChild(page);
    document.body.classList.add("pk-printing");
    var was = document.title;
    document.title = title;   // the PDF's suggested file name
    window.addEventListener("afterprint", function done() {
      document.title = was;
      document.body.classList.remove("pk-printing");
      page.remove();
      window.removeEventListener("afterprint", done);
    });
    window.print();
  });

  // ---- start ------------------------------------------------------------------

  if (ZH) {
    root.querySelector(".about-title").textContent = L.title;
    root.querySelector(".about-name").textContent = "项目 · Newton Liu";
    tabs[0].textContent = L.ranked;
    tabs[1].textContent = L.add;
    tabs[2].textContent = L.friendsTab;
    backupBox.querySelector('[data-act="pdf"]').textContent = L.pdf;
    backupBox.querySelector('[data-act="export"]').textContent = L.exportK;
    backupBox.querySelector('[data-act="import"]').textContent = L.importK;
  }
  friend = read(FRIEND) || {};
  if (!friend.id || !friend.token) friend = {};
  owner = !!(getToken() && unexpired(getToken()));
  me = owner ? OWNER : friend.id || null;
  load();
  draw();
  if (me) pull().catch(unreached);
  window.addEventListener("focus", function () {
    if (!me) return;
    if (claimed && pending) push();
    else if (!sending && LOOKING[state.view]) pull().catch(function () {});
  });
  window.addEventListener("online", push);
  // Rated in another tab: show it, unless something is being filled in here.
  window.addEventListener("storage", function (ev) {
    if (ev.key !== KEY && ev.key !== null) return;
    var w = read(WHO);
    if (w && w.who && w.who !== me) { location.reload(); return; }   // somebody joined in the other tab
    load();
    if (state.view === "compare" || (state.view === "rate" && state.id && recOf(store, state.id))) go({ view: "ranked" });
    else if (state.view === "ranked" || state.view === "detail") draw();
  });
})();
