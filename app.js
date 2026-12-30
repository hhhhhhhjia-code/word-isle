"use strict";
const $ = (s) => document.querySelector(s),
  main = $("main"),
  dlg = $("dialog"),
  head = $("header");
const h = (x) =>
  String(x ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const icon = (n, w = 20) =>
  `<svg aria-hidden="true" width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${ICONS[n] || ICONS.BookOpen}</svg>`;
const btn = (a, t, cls = "", name = "") =>
  `<button type="button" data-a="${h(a)}" class="${cls}" ${name ? 'aria-label="' + h(name) + '" title="' + h(name) + '"' : ""}>${t}</button>`;
const circle = (a, n, t, c = "") => btn(a, icon(n, 22), "circle " + c, t),
  down = icon("ChevronDown", 16),
  fmt = (n) => n.toLocaleString("en-US");
const posNames = {
  n: "名词",
  "n.m": "阳性名词",
  "n.f": "阴性名词",
  v: "动词",
  vt: "及物动词",
  vi: "不及物动词",
  adv: "副词",
  adj: "形容词",
  prep: "介词",
  pron: "代词",
  det: "限定词",
  conj: "连词",
  art: "冠词",
  interj: "感叹词",
  num: "数词",
  phr: "短语",
};
const modes = ["闪卡", "拼写", "听写", "选择"],
  langs = { en: "英语", es: "西班牙语" },
  levels = ["忘记", "困难", "记得", "轻松"];
let page = "study",
  flipped = false,
  result = null,
  chosen = [],
  answer = "",
  hinted = false,
  search = "",
  limit = 50,
  filter = "全部",
  listId = "",
  personal = "fav",
  timer,
  db,
  scheduler,
  recs = {},
  extras = [],
  s;
const defaults = {
  lang: "en",
  en: "cet4-outline",
  es: "A1",
  mode: 0,
  reverse: false,
  deep: false,
  size: 20,
  colors: true,
  accent: "en-GB",
  rate: 0.9,
  shuffle: false,
  rounds: {},
};
const toast = (t) => {
  clearTimeout(timer);
  $("#toast").textContent = t;
  $("#toast").classList.add("show");
  timer = setTimeout(() => $("#toast").classList.remove("show"), 2300);
};
const today = () => new Date().toLocaleDateString("sv-SE");
function store(k, v) {
  if (!db) return;
  let tx = db.transaction("data", "readwrite");
  tx.objectStore("data").put(v, k);
  tx.onabort = () => toast("保存失败，请先导出备份");
}
function save(track = true) {
  if (track && live.ready) {
    s.resumeAt = Date.now();
    changed();
  }
  store("settings", s);
}
function keep(k) {
  store("r:" + k, recs[k]);
  changed();
}
async function init() {
  scheduler = await FSRS.DefaultScheduler({
    desiredRetention: 0.9,
    learningSteps: ["1m", "10m"],
    relearningSteps: ["10m"],
  });
  s = structuredClone(defaults);
  try {
    db = await new Promise((ok, no) => {
      let req = indexedDB.open("wordisle-open-v1", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("data");
      req.onsuccess = () => ok(req.result);
      req.onerror = no;
    });
    await new Promise((ok, no) => {
      let req = db.transaction("data").objectStore("data").openCursor();
      req.onerror = no;
      req.onsuccess = () => {
        let c = req.result;
        if (!c) return ok();
        if (c.key === "settings") Object.assign(s, c.value);
        if (c.key === "extra") extras = c.value;
        if (c.key.startsWith("r:")) recs[c.key.slice(2)] = c.value;
        c.continue();
      };
    });
  } catch (e) {
    toast("无法访问浏览器存储，本次练习仅临时保留");
  }
  ensure();
  draw();
}
const books = () => [...extras, ...BOOKS].filter((b) => b.lang === s.lang);
const find = (id) => books().find((b) => b.id === id);
const skill = () =>
  [
    "flash" + +s.reverse + (s.deep ? "d" : ""),
    "spell",
    "listen",
    "pick" + +s.reverse,
  ][s.mode];
const key = (b, i) => b.id + ":" + i;
function ref(k) {
  let [id, i] = k.split(":");
  return find(id)?.words[i];
}
const group = () => s[s.lang],
  round = () => s.rounds[s.lang],
  current = () => round().q[round().i],
  word = () => ref(current());
const own = () => Object.keys(recs).filter((k) => ref(k));
function due(k) {
  return Object.entries(recs[k]?.cards || {})
    .filter(([_, c]) => +new Date(c.dueAt) <= Date.now())
    .map(([a]) => a);
}
const subsets = { fav: "我的收藏", wrong: "错词本", due: "到期复习" };
function pool(id) {
  let b = find(id);
  if (b) return b.words.map((_, i) => key(b, i));
  return own().filter((k) => (id === "due" ? due(k).length : recs[k][id]));
}
function shuffle(arr) {
  for (let j = arr.length - 1; j > 0; j--) {
    let i = Math.floor(Math.random() * (j + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
// Queue references use a stable deck ID and row number. Keep published row order.
function setup(id, first = "", custom = null) {
  let data = custom || pool(id);
  if (!data.length) {
    toast("当前没有可练习的词");
    return false;
  }
  if (s.shuffle && !first) shuffle(data);
  let old = round(),
    sk = skill(),
    time = Date.now();
  const priority = (k) => {
    let a = recs[k]?.cards?.[sk];
    return a ? (new Date(a.dueAt).getTime() <= time ? 0 : 2) : 1;
  };
  if (!custom && !first && id !== "due")
    data.sort(
      (a, b) =>
        priority(a) - priority(b) ||
        (priority(a) === 1
          ? 0
          : new Date(recs[a].cards[sk].dueAt) -
            new Date(recs[b].cards[sk].dueAt)),
    );
  if (first) {
    let at = data.indexOf(first);
    if (at >= 0) data = data.slice(at).concat(data.slice(0, at));
  }
  s[s.lang] = id;
  s.rounds[s.lang] = {
    q: data.slice(0, s.size),
    i: 0,
    marks: {},
    day: today(),
    auto: id === "due",
  };
  if (id === "due") applyDue();
  else if (!custom) beginStudy();
  save(false);
  return true;
}
function applyDue() {
  let sk = due(current())[0];
  if (!sk) return;
  s.mode = sk.startsWith("flash")
    ? 0
    : sk === "spell"
      ? 1
      : sk === "listen"
        ? 2
        : 3;
  if (s.mode === 0 || s.mode === 3) s.reverse = sk.includes("1");
  if (!s.mode) s.deep = sk.endsWith("d");
}
function ensure() {
  let r = round();
  if (r && r.intro === undefined && !r.i && !Object.keys(r.marks).length)
    beginStudy();
  if (!r || r.day !== today() || !r.q.every(ref)) {
    if (!setup(group())) setup(books()[0].id);
  }
}
function reset() {
  result = null;
  flipped = false;
  chosen = [];
  hinted = false;
  answer = "";
}
function nav(p) {
  reset();
  search = "";
  filter = "全部";
  limit = 50;
  page = p;
  window.scrollTo(0, 0);
  draw();
}
function start(id, k = "", custom = null) {
  if (setup(id, k, custom)) {
    save();
    dlg.close();
    nav("study");
    if (s.mode === 2 && !round().intro) speak();
  }
}
let voice;
function speak(w = word()?.[0]) {
  if (!w) return;
  if (!window.speechSynthesis)
    return toast("此浏览器不支持朗读，请在 Safari 中打开");
  const lang = s.lang === "en" ? s.accent : "es-ES",
    synth = speechSynthesis;
  synth.cancel();
  voice = new SpeechSynthesisUtterance(
    w.replace(/\bsb\./gi, "somebody").replace(/\bsth\./gi, "something"),
  );
  voice.lang = lang;
  voice.rate = s.rate;
  let voices = synth
    .getVoices()
    .filter((v) => v.lang.startsWith(lang.slice(0, 2)));
  let native =
    voices.find((v) => v.lang === lang && v.localService) ||
    voices.find((v) => v.lang === lang) ||
    voices[0];
  if (native) voice.voice = native;
  voice.onerror = (e) => {
    if (!["canceled", "interrupted"].includes(e.error))
      toast("无法朗读，请检查系统语音和音量");
  };
  synth.speak(voice);
}
function single(w) {
  return (
    w[2]
      .split(/[；;，,](?![^（(]*[）)])/)
      .find((x) => x.trim())
      ?.trim() || w[2]
  );
}
const zh = (w) => (s.deep ? w[2] : single(w));
const shade = (p) =>
  s.colors
    ? {
        n: "#ffe477",
        v: "#ffb797",
        adj: "#baddf8",
        adv: "#cfc5ff",
        phr: "#c1e6c8",
      }[p.split(".")[0]] || "#d7e5cf"
    : "#eeeeda";
const play = (k = "", big = false) =>
  btn(
    "speak" + (k ? "|" + k : ""),
    icon("Volume2", big ? 26 : 20),
    "circle sound " + (big ? "big" : ""),
    "播放发音",
  );
function star(k) {
  return circle(
    "star|" + k,
    "Star",
    recs[k]?.fav ? "取消收藏" : "收藏单词",
    recs[k]?.fav ? "on" : "",
  );
}
function draw(anim = "page") {
  head.innerHTML = `<div class="headerbar">${btn("nav|study", '<img src="./mark.svg" alt="">词屿', "brand")}
 <nav>${[
   ["study", "学习", "Layers"],
   ["library", "词库", "Library"],
   ["saved", "生词本", "Star"],
   ["stats", "统计", "ChartNoAxesColumn"],
 ]
   .map(([id, label, n]) =>
     btn(
       "nav|" + id,
       icon(n) + label,
       (page === "list" ? "library" : page) === id ? "active" : "",
     ),
   )
   .join("")}</nav>
 <div class="right">${btn("lang", icon("Globe", 19) + langs[s.lang] + down, "language")}<i></i>${circle("settings", "Settings", "学习设置")}</div></div>`;
  main.innerHTML =
    page === "study"
      ? study()
      : page === "library"
        ? library()
        : page === "stats"
          ? stats()
          : list();
  main.className = page;
  if (anim && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    let el = anim === "page" ? main : $(".card") || main;
    let tr =
      anim === "flip"
        ? "perspective(1000px) rotateX(-7deg) scale(.99)"
        : anim === "next"
          ? "translateX(12px)"
          : "translateY(7px)";
    el.animate(
      [
        { opacity: anim === "page" ? 0 : 0.48, transform: tr },
        { opacity: 1, transform: "none" },
      ],
      { duration: 245, easing: "cubic-bezier(.18,.72,.25,1)" },
    );
  }
  fit();
  if (anim === "flip" || anim === "next")
    $("#spelling")?.focus({ preventScroll: true });
}
function fit() {
  let el = $(".term");
  if (!el) return;
  let size = parseFloat(getComputedStyle(el).getPropertyValue("--max")) || 128;
  size = Math.min(size, window.innerWidth < 630 ? 109 : 172);
  el.style.fontSize = size + "px";
  let widest = Math.max(...el.innerText.split(/\s+/).map((x) => x.length));
  let ctx = document.createElement("canvas").getContext("2d");
  ctx.font = "900 " + size + "px Noto, sans-serif";
  let width = ctx.measureText(el.innerText).width;
  let max = el.clientWidth;
  if (width > max)
    el.style.fontSize =
      Math.max(
        24,
        Math.floor(
          ((size * max) / width) *
            (widest < el.innerText.length && width > max * 2.1 ? 1.75 : 1),
        ),
      ) + "px";
}
window.addEventListener("resize", fit);
// Preview up to five unseen entries without scheduling a review.
function beginStudy(force = false) {
  const r = round();
  if (
    !current() ||
    (!force &&
      (r.auto || r.bypass || recs[current()]?.cards || r.seen?.[current()]))
  )
    return;
  r.begin = r.i;
  r.end = r.i;
  while (
    r.end + 1 < Math.min(r.q.length, r.begin + 5) &&
    (force || !recs[r.q[r.end + 1]]?.cards)
  )
    r.end++;
  r.intro = true;
}
function learnNext(test = false) {
  const r = round();
  (r.seen ??= {})[current()] = true;
  if (r.i === r.end || test) {
    r.intro = false;
    r.i = r.begin;
    s.mode = 0;
    s.reverse = false;
    toast("现在试着回忆中文意思");
  } else r.i++;
  reset();
  save();
  draw("next");
}
const pad = (n) => String(n).padStart(2, "0");
function study() {
  const r = round(),
    k = current(),
    n = r.q.length,
    b = find(group()),
    count = Object.keys(r.marks).length;
  let title = b ? b.title : subsets[group()];
  let index = r.intro ? r.i - r.begin + 1 : Math.min(r.i + 1, n),
    total = r.intro ? r.end - r.begin + 1 : n;
  let top = `<div class="toolbar">${btn("nav|library", icon("BookOpen", 22) + "<span>" + h(title) + "</span>" + down, "book")}
 <div class="seg">${btn("intro", "认识", r.intro ? "selected" : "")}${modes.map((v, i) => btn("mode|" + i, v, !r.intro && s.mode === i ? "selected" : "")).join("")}</div></div>
 <div class="progress"><div class="track"><i style="width:${(100 * index) / total}%"></i></div><div><b>${pad(index)}</b> / ${pad(total)}</div></div>`;
  if (r.i >= n) {
    let again = r.q.filter((k) => r.marks[k] === 1);
    return (
      top +
      `<section class="card finish"><h1>这一组完成了</h1><p>已练习 ${count} 个词，${again.length} 个需要再练。</p><div class="row">${btn("again", "再来一组", "solid")}${again.length ? btn("retry", "重练错词", "outline") : ""}${btn("nav|library", "换词库")}</div></section>`
    );
  }
  let w = word(),
    [a, p, t, ipa] = w,
    back = flipped || result !== null,
    mode = s.mode,
    typing = mode === 1 || mode === 2,
    reverse = typing || s.reverse,
    lang = s.lang === "en" ? "英" : "西";
  let dir = reverse ? ["中", lang] : [lang, "中"];
  let opts = `<div class="opts">${typing ? "<b>" + (mode === 2 ? "听音拼写" : "看中文拼" + lang + "文") + "</b>" : btn("reverse", dir[0] + icon("ArrowLeftRight", 17) + dir[1], "", "切换背诵方向")}<i></i>${btn("depth", (s.deep ? "细背" : "粗背") + down)}</div>`;
  let tag = posNames[p]
    ? p + ". " + posNames[p]
    : p
      ? p + "."
      : a.includes(" ")
        ? "短语"
        : "单词";
  let face, controls;
  let pron = `<div class="pron">${ipa ? "<span>/" + h(ipa) + "/</span>" : ""}${play("", true)}</div>`;
  if (r.intro) {
    let last = r.i === r.end;
    return (
      top +
      `<article class="card introduction" style="--paper:${shade(p)}">
   <div class="cardtop"><span class="tag">${h(tag)}</span>${star(k)}</div>
   <div class="center"><div class="term" style="--max:168">${h(a)}</div>${pron}</div>
   <div class="cardbottom"><div class="definition">${h(zh(w))}</div>${btn("depth", (s.deep ? "细背" : "粗背") + down)}</div>
   </article><div class="actions">${btn("learnprev", icon("ChevronLeft", 19) + "上一词", "quiet" + (r.i === r.begin ? " invisible" : ""))}${btn("learnnext", (last ? "开始回忆" : "下一个词") + "<kbd>空格</kbd>", "solid primary")}${btn("learntest", "直接练习", "quiet" + (last ? " invisible" : ""))}</div>`
    );
  }
  if (back) {
    let details = s.deep ? w[2].split(/[；;]/).filter(Boolean) : [single(w)];
    face = `<div class="answer">${result !== null ? `<strong class="feedback">${result ? (hinted ? "已用提示，稍后再练" : "回答正确") : answer ? "你的答案　" + h(answer) : "再练一次"}</strong>` : ""}
 <div class="line"><div class="term" style="--max:62">${h(a)}</div>${play()}</div>
 <div class="meaning">${details.map((d, i) => `<div>${details.length > 1 ? `<small>${pad(i + 1)}</small>` : ""}${h(d)}</div>`).join("")}</div>
 ${w[4] ? `<div class="example">${h(w[4])} <span>${h(w[5])}</span></div>` : ""}${s.deep && w[6] ? "<p>" + h(w[6]) + "</p>" : ""}</div>`;
    controls =
      r.marks[k] && recs[k]?.cards?.[skill()]
        ? "<div class=actions>" + btn("skip", "继续练习", "solid") + "</div>"
        : ratings(k);
  } else {
    face =
      mode === 2
        ? btn("speak", icon("Volume2", 36) + "听发音", "listen")
        : `<div class="term" style="--max:${reverse ? 65 : mode === 3 ? 96 : 168}">${h(reverse ? zh(w) : a)}</div>${reverse ? "" : pron}`;
    if (typing) face += spellingField();
    if (mode === 3) face += choices(k);
    controls = `<div class="actions">${btn("prev", icon("ChevronLeft", 19) + "上一词", "quiet")}${btn(typing ? "check" : "reveal", (typing ? "检查拼写" : mode === 3 ? "查看答案" : "显示释义") + "<kbd>" + (typing ? "Enter" : "空格") + "</kbd>", "solid primary")}${btn("skip", "跳过" + icon("ChevronRight", 19), "quiet")}</div>`;
  }
  return (
    top +
    `<article style="--paper:${shade(p)}" class="card ${back ? "back" : typing ? "typing" : mode === 3 ? "quiz" : "front"}">
 <div class="cardtop"><span class="tag">${h(tag)}</span>${star(k)}</div>
 <div class="center">${face}</div>
 <div class="cardbottom">${opts}${typing && !back ? btn("hint", icon("Lightbulb", 18) + "提示") : ""}</div></article>${typing && !back ? keyboard() : ""}${controls}`
  );
}
function cardState(k) {
  let c = recs[k]?.cards?.[skill()];
  if (!c) return scheduler.newCard({ now: new Date() });
  return {
    ...c,
    lastReviewAt: new Date(c.lastReviewAt),
    dueAt: new Date(c.dueAt),
  };
}
function gap(ms) {
  let m = ms / 60000;
  return m < 60
    ? Math.max(1, Math.round(m)) + " 分钟"
    : m < 1440
      ? Math.round(m / 60) + " 小时"
      : Math.round(m / 1440) + " 天";
}
function ratings(k) {
  const now = new Date(),
    ar = [...scheduler.preview({ card: cardState(k), now })];
  return `<div class="ratings">${ar.map(({ grade, card }) => `<button data-a="rate|${grade}" ${(result === false || hinted) && grade > 1 ? "disabled" : ""}><b>${levels[grade - 1]}</b><small>${gap(card.dueAt - now)}</small></button>`).join("")}</div>`;
}
function rate(grade) {
  if ((result === false || hinted) && grade > 1)
    return toast("看过提示或答错的词需要再练");
  const r = round(),
    k = current(),
    now = new Date(),
    sk = skill(),
    c = cardState(k);
  if (r.marks[k] && recs[k]?.cards?.[sk]) {
    let at = r.q.findIndex((v) => !r.marks[v]);
    move(at < 0 ? r.q.length : at);
    return;
  }
  const { card } = scheduler.review({ card: c, grade, now });
  const rec = (recs[k] ??= {});
  noteAnswer(rec, sk);
  (rec.cards ??= {})[sk] = card;
  rec.errors ??= {};
  if (grade === 1) rec.errors[sk] = true;
  else if (grade > 2) delete rec.errors[sk];
  rec.wrong = Object.keys(rec.errors).length > 0;
  rec.day = today();
  rec.updated = Date.now();
  keep(k);
  r.marks[k] = grade;
  let next = r.q.findIndex((v, i) => i > r.i && !r.marks[v]);
  if (next < 0) next = r.q.findIndex((v) => !r.marks[v]);
  move(next < 0 ? r.q.length : next);
}
function move(i) {
  if (scrollY > 30) window.scrollTo({ top: 0, behavior: "smooth" });
  let r = round();
  r.i = i;
  reset();
  if (r.auto && current()) applyDue();
  else beginStudy();
  save();
  draw("next");
  if (s.mode === 2 && current() && !r.intro) speak();
}
function choices(k) {
  const label = (w) => (s.reverse ? w[0] : zh(w));
  if (!chosen.length) {
    let pool = find(k.split(":")[0]).words,
      vals = new Set([label(word())]);
    for (let i = 0; i < 80 && vals.size < 4; i++) {
      let a = i > 38 ? books().at(-1).words : pool;
      let w = a[Math.floor(Math.random() * a.length)];
      if (w[0] !== word()[0] && single(w) !== single(word()))
        vals.add(label(w));
    }
    chosen = shuffle([...vals]);
  }
  return `<div class="choices">${chosen.map((v, i) => btn("pick|" + i, "<b>" + "ABCD"[i] + "</b>" + h(v))).join("")}</div>`;
}
// Touch devices use the user's own keyboard, including its language switcher.
const nativeTyping =
  navigator.maxTouchPoints > 0 || matchMedia("(pointer: coarse)").matches;
function spellingField() {
  if (!nativeTyping)
    return `<div class="typed" aria-live="polite">${answer ? h(answer) : "<span>输入拼写</span>"}</div>`;
  return `<input class="typed" id="spelling" type="text" lang="${s.lang}"
    aria-label="输入拼写" placeholder="输入拼写" value="${h(answer)}" maxlength="180"
    inputmode="text" enterkeyhint="done" autocapitalize="none"
    autocomplete="off" autocorrect="off" spellcheck="false" />`;
}
function keepTypingVisible() {
  const field = $("#spelling");
  if (!field || field !== document.activeElement || dlg.open) return;
  const viewport = window.visualViewport;
  if (!viewport || viewport.scale > 1.01) return;
  const top = viewport.offsetTop;
  const card = $(".typing").getBoundingClientRect();
  const bottom = $(".study .actions").getBoundingClientRect().bottom;
  const start =
    bottom - card.top + 22 < viewport.height
      ? card.top
      : field.getBoundingClientRect().top;
  const delta = Math.min(bottom + 10 - top - viewport.height, start - 10 - top);
  if (delta > 1 || start < top)
    window.scrollBy(0, start < top ? start - top - 10 : delta);
}
if (nativeTyping) {
  window.visualViewport?.addEventListener("resize", () =>
    requestAnimationFrame(keepTypingVisible),
  );
  document.addEventListener("focusin", (e) => {
    if (e.target.id === "spelling") requestAnimationFrame(keepTypingVisible);
  });
}
function keyboard() {
  if (nativeTyping)
    return `<div class="spell-tools">${btn("give", "看答案")}${btn("clear", "清空")}</div>`;
  return `<div class="keys">${[...(s.lang === "es" ? ["áéíóúüñ"] : []), "qwertyuiop", "asdfghjkl", "zxcvbnm⌫"].map((row) => "<div>" + [...row].map((v) => btn("key|" + v, v === "⌫" ? icon("Delete") : v)).join("") + "</div>").join("")}<div>${btn("give", "看答案")}${btn("key| ", "空格", "space")}${btn("clear", "清空")}</div></div>`;
}
function input(v) {
  const field = $("#spelling");
  if (field) {
    field.value = answer;
    field.focus({ preventScroll: true });
    field.setSelectionRange(answer.length, answer.length);
    return;
  }
  if (v === "⌫") answer = answer.slice(0, -1);
  else if (answer.length < 180) answer += v.toLowerCase();
  $(".typed").innerHTML = answer ? h(answer) : "<span>输入拼写</span>";
}
const clean = (x) =>
  x
    .toLowerCase()
    .replace(/à/g, "a")
    .normalize("NFC")
    .replace(/[.,!?¿¡’'…“”"()\-–—:;/]/g, "")
    .replace(/\s+/g, " ")
    .trim();
function check(give = false) {
  if (!answer.trim() && !give) return toast("请先输入拼写");
  result = !give && clean(answer) === clean(word()[0]);
  draw("flip");
}

const tabs = (items, pick, a) =>
  `<div class="tabs">${items.map((x) => btn(a + "|" + x, h(x), x === pick ? "selected" : "")).join("")}</div>`;
const searchbox = () =>
  `<label class="search">${icon("Search")}<input id="search" type="search" placeholder="搜索单词或中文释义" value="${h(search)}"></label>`;
function basics() {
  let rows = [
    ["a", "casa", "家"],
    ["e", "mesa", "桌子"],
    ["i", "libro", "书"],
    ["o", "oso", "熊"],
    ["u", "luna", "月亮"],
    ["ñ", "niño", "男孩"],
    ["h 不发音", "hola", "你好"],
    ["j", "jardín", "花园"],
    ["rr", "perro", "狗"],
    ["ll", "llave", "钥匙"],
  ];
  modal(
    "从发音开始",
    "<p>先听五个元音，再跟读字母组合。西语的重音符号标出重读的元音，例如 café 的 é。ñ 是一个独立字母。</p>" +
      rows
        .map(([a, w, t]) =>
          btn(
            "sample|" + w,
            "<b>" +
              a +
              "</b><span>" +
              w +
              " · " +
              t +
              "</span>" +
              icon("Volume2"),
            "setting",
          ),
        )
        .join("") +
      "<p>从 A1 的问候语开始，先听、跟读，再试着拼写。点击重音键可以输入 á、é、í、ó、ú、ü 和 ñ。</p>" +
      btn("start|A1", "学习 A1", "solid"),
  );
}
function library() {
  let types = [...new Set(books().map((b) => b.kind))];
  return `<div class="line"><h1>词库</h1>${btn("upload", icon("Plus") + "导入词库", "solid")}</div>${searchbox()}${tabs(["全部", ...types], filter, "filter")}<div id="content">${catalog()}</div>`;
}
function catalog() {
  let all = books().filter((b) => filter === "全部" || b.kind === filter);
  if (search.trim())
    return rows(all.flatMap((b) => b.words.map((_, i) => key(b, i))));
  return (
    (s.lang === "es"
      ? btn("basics", icon("Volume2") + "零基础 · 听字母和例词", "outline")
      : "") +
    [...new Set(all.map((b) => b.kind))]
      .map(
        (kind) =>
          `<h2>${h(kind)}</h2><div class="grid">${all
            .filter((b) => b.kind === kind)
            .map((b) => {
              let done = b.words.reduce(
                (n, w, i) => n + !!recs[key(b, i)]?.cards,
                0,
              );
              return `<div class="bookbox"><button class="tile" data-a="list|${b.id}"><span class="cover" style="background:${["#ffe477", "#afd4fc", "#f5b5a0", "#c4dbbf", "#cfc5ff"][books().indexOf(b) % 5]}">${h(b.sub || b.title.split(" ")[0] || "Aa")}</span><span><b>${h(b.title)}</b><small>已学 ${fmt(done)} / ${fmt(b.words.length)}</small></span></button>${btn("start|" + b.id, group() === b.id ? "继续" : "学习", "mini")}</div>`;
            })
            .join("")}</div>`,
      )
      .join("") +
    `<p>分级和考试词表供学习参考。${btn("source", "词库来源", "link")}</p>`
  );
}
function rows(keys) {
  let q = search.trim().toLowerCase();
  let ar = q
    ? keys
        .filter((k) => {
          let w = ref(k);
          return w[0].toLowerCase().includes(q) || w[2].includes(q);
        })
        .sort(
          (a, b) =>
            +(ref(b)[0].toLowerCase() === q) - +(ref(a)[0].toLowerCase() === q),
        )
    : keys;
  return ar.length
    ? `<div class="wordlist">${ar
        .slice(0, limit)
        .map((k) => {
          let w = ref(k),
            b = find(k.split(":")[0]);
          return `<div class="entry"><button class="entryname" data-a="detail|${k}"><span><b>${h(w[0])}</b><small>${h(page === "list" ? (w[3] ? "/" + w[3] + "/" : "") : b.title)}</small></span><span>${h(w[1] && w[1] + ". ")}${h(single(w))}</span></button>${play(k)}${star(k)}</div>`;
        })
        .join(
          "",
        )}${ar.length > limit ? btn("more", "加载更多", "outline") : ""}</div>`
    : `<div class="empty">${q ? "没有找到匹配的词" : personal === "fav" ? "点卡片上的星标，把单词收藏在这里。" : personal === "wrong" ? "答错的词会出现在这里。" : "还没有到期的复习。"}</div>`;
}
function list() {
  let b = find(listId),
    id = page === "list" ? listId : personal,
    ks = pool(id);
  return `${page === "list" ? btn("nav|library", icon("ChevronLeft") + "词库", "quiet") : ""}
 <div class="line"><h1>${page === "list" ? h(b.title) : "生词本"}</h1>${ks.length ? btn("start|" + id, "开始练习", "solid") : ""}</div>
 ${page === "list" ? `<div class="line"><p>${h(b.sub)}　${fmt(ks.length)} 词</p>${extras.includes(b) ? circle("remove|" + id, "Trash2", "删除词库") : ""}</div>` : tabs(Object.values(subsets), subsets[id], "subset")}${searchbox()}<div id="content">${rows(ks)}</div>`;
}
function stats() {
  const ks = own(),
    rs = ks.filter((k) => recs[k].cards),
    ds = pool("due"),
    sum = rs.reduce(
      (a, k) =>
        a +
        Object.entries(recs[k].cards).reduce(
          (n, [sk, c]) => n + answerTotal(recs[k], sk, c),
          0,
        ),
      0,
    );
  let times = rs
    .flatMap((k) => Object.values(recs[k].cards).map((c) => +new Date(c.dueAt)))
    .filter((t) => t > Date.now())
    .sort((a, b) => a - b);
  return `<h1>学习统计</h1><p>${langs[s.lang]} · 已评分的词条</p>${syncRow()}<div class="metrics">${[
    ["今日练习", rs.filter((k) => recs[k].day === today()).length],
    ["到期复习", ds.length],
    ["已学词条", rs.length],
    ["累计作答", sum],
  ]
    .map(([t, n]) => `<div>${t}<strong>${fmt(n)}</strong></div>`)
    .join("")}</div>
 <div class="line"><h2>复习计划</h2>${ds.length ? btn("start|due", "开始复习", "solid") : ""}</div>
 <p>${ds.length ? "有 " + ds.length + " 个词已到复习时间。" : times.length ? "下一次复习在 " + new Date(times[0]).toLocaleString("zh-CN") : "学完第一个词后，这里会显示复习时间。"}</p>
 <h2>练习记录</h2>${modes.map((t, i) => `<div class="setting">${t}<b>${fmt(rs.filter((k) => Object.keys(recs[k].cards).some((v) => v.startsWith(["flash", "spell", "listen", "pick"][i]))).length)} 词</b></div>`).join("")}<p>${btn("science", "复习规则", "link")}</p>`;
}
function modal(title, html) {
  dlg.innerHTML = `<div class="line"><h2>${h(title)}</h2>${circle("close", "X", "关闭")}</div>${html}`;
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
}
function settings() {
  const select = (k, ar) =>
    `<div class="seg">${ar.map(([v, t]) => btn("opt|" + k + "|" + v, t, s[k] === v ? "selected" : "")).join("")}</div>`;
  modal(
    "学习设置",
    `<div class="setting">每组词数${select(
      "size",
      [5, 10, 20, 40].map((n) => [n, n]),
    )}</div>
 <div class="setting">练习顺序${select("shuffle", [
   [false, "顺序"],
   [true, "随机"],
 ])}</div>
 <div class="setting">词性配色${select("colors", [
   [true, "开"],
   [false, "关"],
 ])}</div>
 <div class="setting">英语发音${select("accent", [
   ["en-GB", "英式"],
   ["en-US", "美式"],
 ])}</div>
 <div class="setting">朗读语速${select("rate", [
   [0.7, "慢速"],
   [0.9, "标准"],
   [1.1, "快速"],
 ])}</div>
 <p>每组词数和顺序从下一组生效。朗读使用设备语音，口音取决于系统已安装的语音包。</p>
 <h3>数据与备份</h3>${syncRow()}<p>本机已学 ${backupCounts().learned} 词 · 收藏 ${backupCounts().favorites} 词 · 自选词库 ${extras.length} 本</p><div class="row">${btn("cloud", cloudIcon + "云端备份", "solid")}</div>
 <div class="row">${btn("backup", icon("Download", 17) + "导出备份", "outline")}${btn("restore", icon("Upload", 17) + "导入备份", "outline")}<input hidden type="file" id="restore" accept=".json"></div>
 <div class="row">${btn("science", "复习规则", "link")}${btn("source", "词库来源", "link")}${btn("keys", "快捷键", "link")}</div>`,
  );
}
function details(k) {
  let w = ref(k),
    b = find(k.split(":")[0]);
  modal(
    w[0],
    `<div class="row">${play(k)}${h(w[3])}${star(k)}</div><h3>${h(w[1] ? w[1] + ". " : "")}${h(w[2])}</h3><p>${h(w[4])}<br>${h(w[5])}</p><p>${h(w[6])}</p><p>${h(b.title)} · ${h(b.sub)}</p>${btn("from|" + k, "从此词练习", "solid")}`,
  );
}
function upload() {
  modal(
    "导入词库",
    `<p>导入到${langs[s.lang]}板块。每行一个词，用制表符或逗号隔开单词、中文释义、词性、音标。多义用分号隔开。只填单词时会匹配内置词库。</p>
 <input class="field" id="title" placeholder="词库名称" maxlength="45">
 <textarea class="field" id="paste" placeholder="apple,苹果,n&#10;take off,起飞；脱下,phr"></textarea>
 <input id="file" type="file" hidden accept=".csv,.txt,.tsv,.json"><div class="row">${btn("file", icon("FileUp") + "选择文件", "outline")}${btn("template", "下载模板", "link")}</div>
 <p id="preview">支持 UTF-8 编码的 CSV、TSV、TXT 和 JSON 数组。</p>${btn("import", "确认导入", "solid")}`,
  );
}
function download(name, data) {
  if (macBridge) {
    macBridge
      .postMessage({ file: name, data })
      .then((ok) => {
        if (ok) toast("已保存");
      })
      .catch(() => toast("保存失败，请重试"));
    return;
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([data], {
      type: name.endsWith("json")
        ? "application/json"
        : "text/csv;charset=utf-8",
    }),
  );
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 8000);
}
function fields(l) {
  if (l.includes("\t")) return l.split("\t");
  let ar = [""],
    quote = false;
  for (let i = 0; i < l.length; i++) {
    let c = l[i];
    if (c === '"') {
      if (quote && l[i + 1] === '"') {
        ar[ar.length - 1] += c;
        i++;
      } else quote = !quote;
    } else if (!quote && c === ",") ar.push("");
    else ar[ar.length - 1] += c;
  }
  if (ar.length === 1) {
    let m = l.match(/^(.+?)\s+([\u3400-\u9fff].*)$/);
    if (m) return m.slice(1);
  }
  return ar;
}
function parse() {
  let raw = $("#paste").value.trim(),
    lines = raw.startsWith("[")
      ? JSON.parse(raw)
      : raw
          .split(/\r?\n/)
          .filter((l) => l.trim())
          .map(fields),
    map = new Map(),
    lost = [],
    dup = 0;
  const dict = new Map();
  for (let b of books())
    for (let w of b.words)
      if (!dict.has(w[0].toLowerCase())) dict.set(w[0].toLowerCase(), w);
  for (let l of lines) {
    if (!l) continue;
    let [a, t, p, ph, ex, tr] = (
      Array.isArray(l)
        ? l
        : [
            l.word || l.name || l.es,
            l.meaning || l.zh || l.trans || l.translation,
            l.pos,
            l.ipa || l.ukphone,
            l.example,
            l.exampleZh,
          ]
    ).map((x) => String(Array.isArray(x) ? x.join("；") : (x ?? "")).trim());
    if (
      !a ||
      (/^(word|单词|英文|西语|name)$/i.test(a) &&
        /meaning|释义|中文|trans/i.test(t))
    )
      continue;
    let id = a.toLowerCase(),
      x = dict.get(id);
    if (
      (!t && !x) ||
      a.length > 160 ||
      !clean(a) ||
      !/^[a-záéíóúñü ]+$/i.test(clean(a))
    ) {
      lost.push(a);
      continue;
    }
    if (map.has(id)) {
      dup++;
      if (t && !map.get(id)[2].includes(t)) map.get(id)[2] += "；" + t;
      continue;
    }
    map.set(id, [
      a,
      (p || x?.[1] || "").replace(/\.$/, ""),
      t || x[2],
      (ph || x?.[3] || "").replace(/\//g, ""),
      ex || "",
      tr || "",
    ]);
  }
  $("#preview").textContent =
    `可导入 ${map.size} 条，合并重复 ${dup} 条。` +
    (lost.length
      ? `跳过 ${lost.length} 条无效或缺释义的词（${lost.slice(0, 3).join("、")}）。`
      : "");
  return [...map.values()];
}
function preview() {
  try {
    return parse();
  } catch {
    $("#preview").textContent =
      "格式无法读取，请检查 JSON 数组或使用 CSV 模板。";
    return [];
  }
}
// Validate imported decks and review cards before changing any local records.
function backupPlan(raw) {
  const obj = JSON.parse(raw);
  if (
    obj.app !== "wordisle1" ||
    !Array.isArray(obj.extras) ||
    !obj.recs ||
    typeof obj.recs !== "object" ||
    Array.isArray(obj.recs)
  )
    throw Error();
  const added = obj.extras
    .filter((b) => !extras.some((x) => x.id === b.id))
    .map(({ id, lang, title, words }) => ({
      id,
      lang,
      title,
      words,
      kind: "我的导入",
      sub: "",
    }));
  if (new Set(added.map((b) => b.id)).size !== added.length) throw Error();
  if (
    !added.every(
      (b) =>
        /^u\d+$/.test(b.id) &&
        ["en", "es"].includes(b.lang) &&
        typeof b.title === "string" &&
        Array.isArray(b.words) &&
        b.words.length &&
        b.words.every(
          (w) =>
            Array.isArray(w) &&
            w.length >= 4 &&
            w[0] &&
            w[2] &&
            w.every((v) => typeof v === "string"),
        ),
    )
  )
    throw Error();
  const entries = Object.entries(obj.recs);
  for (let [k, r] of entries) {
    if (!/^[\w-]+:\d+$/.test(k) || !r || !Number.isFinite(r.updated))
      throw Error();
    if (
      Object.keys(r.cards || {}).some(
        (name) => !/^(flash[01]d?|pick[01]|spell|listen)$/.test(name),
      )
    )
      throw Error();
    if (
      Object.values(r.cards || {}).some(
        (c) =>
          !Number.isFinite(c.reps) ||
          !Number.isFinite(+new Date(c.dueAt)) ||
          !Number.isFinite(+new Date(c.lastReviewAt)),
      )
    )
      throw Error();
    for (let c of Object.values(r.cards || {}))
      scheduler.preview({
        card: {
          ...c,
          dueAt: new Date(c.dueAt),
          lastReviewAt: new Date(c.lastReviewAt),
        },
        now: new Date(),
      });
  }

  const updates = entries
    .map(([k, r]) => [k, combineRecord(recs[k], r)])
    .filter(([k, r]) => !same(recs[k], r));
  return { added, updates, entries, preferences: obj.preferences };
}
async function restoreData(raw) {
  const { added, updates, preferences } = backupPlan(raw);
  const position = JSON.parse(raw).resume;
  if (!db) throw Error("浏览器未允许保存数据");
  const merged = [...extras, ...added];
  const next = structuredClone(s);
  // Preserve the active device's preferences when merging into existing progress.
  if (!extras.length && !Object.keys(recs).length && preferences) {
    for (const [name, allowed] of Object.entries({
      lang: ["en", "es"],
      size: [5, 10, 20, 40],
      colors: [true, false],
      accent: ["en-GB", "en-US"],
      rate: [0.7, 0.9, 1.1],
      shuffle: [true, false],
      deep: [true, false],
      reverse: [true, false],
      mode: [0, 1, 2, 3],
    })) {
      if (allowed.includes(preferences[name])) next[name] = preferences[name];
    }
    for (const lang of ["en", "es"])
      if (
        [...BOOKS, ...merged].some(
          (b) => b.lang === lang && b.id === preferences[lang],
        )
      )
        next[lang] = preferences[lang];
    next.rounds = {};
  }
  await new Promise((ok, no) => {
    const tx = db.transaction("data", "readwrite"),
      table = tx.objectStore("data");
    tx.oncomplete = ok;
    tx.onabort = () => no(Error("保存失败，请检查存储空间"));
    table.put(merged, "extra");
    table.put(next, "settings");
    for (const [k, r] of updates) table.put(r, "r:" + k);
  });
  s = next;
  extras = merged;
  for (const [k, r] of updates) recs[k] = r;
  if (position?.at > (s.resumeAt || 0) && resumeValid(position)) {
    adopt(position);
    save(false);
  }
  ensure();
  dlg.close();
  nav("library");
  changed();
  toast("已合并 " + updates.length + " 条记录、" + added.length + " 本词库");
}
function act(cmd) {
  const [a, v, x] = cmd.split("|");
  if (a === "nav") {
    dlg.close();
    nav(v);
    return;
  }
  if (a === "close") return dlg.close();
  if (a === "settings") return settings();
  if (a === "sync") return syncEnabled() ? syncNow(true) : cloudAction("cloud");
  if (a === "sync-stop") return stopSync();
  if (a.startsWith("cloud")) return cloudAction(a, v);
  if (a === "speak") return speak(v ? ref(v)[0] : undefined);
  if (a === "lang")
    return modal(
      "学习语言",
      Object.keys(langs)
        .map((l) =>
          btn(
            "switch|" + l,
            langs[l] + (l === s.lang ? icon("Check") : ""),
            "setting",
          ),
        )
        .join(""),
    );
  if (a === "switch") {
    const { mode, reverse, deep } = s;
    round().practice = { mode, reverse, deep };
    s.lang = v;
    Object.assign(
      s,
      round()?.practice || { mode: 0, reverse: false, deep: false },
    );
    ensure();
    save();
    dlg.close();
    nav("study");
    return;
  }
  if (a === "opt") {
    s[v] = v === "accent" ? x : JSON.parse(x);
    save();
    draw("");
    settings();
    return;
  }
  if (a === "science")
    return modal(
      "复习规则",
      `<h3>先认识，再回忆</h3><p>新词每次先看最多 5 个，再用闪卡回忆。初识不计评分。练习时尽量先说出答案，再翻卡。答错或用过提示，选「忘记」。答对但吃力选「困难」，正常想起选「记得」，毫不费力选「轻松」。</p><h3>到期优先</h3><p>每组优先安排当前题型到期的词，再学新词。新词用完后可提前复习。生词本的「到期复习」汇总各词库，会按原题型出题。认词、反向回忆和拼写分别记录。</p><p>本机使用 FSRS，目标记忆率 90%。按钮显示预计间隔，不保证实际记忆率。词性配色可关，检查自己能否不靠颜色想起词义。</p><p><a href="https://pubmed.ncbi.nlm.nih.gov/18276894/" target="_blank">主动回忆研究</a>　<a href="https://doi.org/10.1111/lang.12479" target="_blank">间隔练习研究</a>　<a href="https://pubmed.ncbi.nlm.nih.gov/15641900/" target="_blank">纠错反馈研究</a></p>`,
    );
  if (a === "keys")
    return modal(
      "快捷键",
      "<p>空格 / 回车　查看答案或确认<br>数字 1–4　选择或评分<br>左右方向键　上一词 / 跳过<br>R　重播发音（闪卡模式）<br>Esc　关闭窗口</p><p>拼写用实体键盘或屏幕键盘。忽略大小写及标点，保留重音符号和单词间空格。词组里的 sb. 和 sth. 输入 sb 和 sth。</p>",
    );
  if (a === "source")
    return modal(
      "词库来源",
      `<p>英语词目按考试类别整理，同一词可能出现在多本词库中。西语沿用 Oliva 的课程分级。词表供学习参考，考试范围以主办方公布的信息为准。</p>
 ${[
   ["skywind3000/ECDICT", "ECDICT", "英汉释义与音标 · MIT"],
   ["RealKai42/qwerty-learner", "Qwerty", "考试词条、释义及音标 · GPL-3.0"],
   ["mikigo/english-chinese-words", "Mikigo", "补充考试词目 · Apache 2.0"],
   [
     "Mirai-Yan/Oliva-Spanish",
     "Oliva",
     "西语词条与例句，摘选重排 · CC BY-NC-SA 4.0，非商业、相同方式共享",
   ],
   ["open-spaced-repetition/ts-fsrs", "FSRS", "复习算法 · MIT"],
   ["lucide-icons/lucide", "Lucide", "图标 · ISC / MIT"],
   ["google/fonts", "Noto", "Noto Sans · OFL"],
 ]
   .map(
     ([url, id, t]) =>
       `<p><a href="https://github.com/${url}" target="_blank" rel="noopener">${url}</a><br>${t}　<a href="./${id}.txt" target="_blank">许可</a></p>`,
   )
   .join(
     "",
   )}<p>系统语音由浏览器提供，音标以英式为主。<a href="https://docs.ankiweb.net/studying.html" target="_blank">Anki 翻卡交互参考</a></p><p><a href="https://github.com/hhhhhhhjia-code/word-isle" target="_blank" rel="noopener">词屿 · 项目主页与反馈</a></p>`,
    );
  if (a === "star") {
    let r = (recs[v] ??= {});
    r.fav = !r.fav;
    r.favAt = Date.now();
    r.updated = Date.now();
    keep(v);
    document
      .querySelectorAll('[data-a="star|' + v + '"]')
      .forEach((e) => (e.outerHTML = star(v)));
    if (page === "saved" && personal === "fav")
      $("#content").innerHTML = rows(pool(personal));
    return;
  }
  if (a === "list") {
    listId = v;
    nav("list");
    return;
  }
  if (a === "detail") return details(v);
  if (a === "from") return start(v.split(":")[0], v);
  if (a === "start") {
    if (v === group() && current() && !subsets[v]) {
      dlg.close();
      nav("study");
    } else start(v);
    return;
  }
  if (a === "filter") {
    filter = v;
    limit = 50;
    draw();
    return;
  }
  if (a === "subset") {
    personal = Object.keys(subsets).find((l) => subsets[l] === v);
    nav("saved");
    return;
  }
  if (a === "more") {
    limit += 50;
    refresh();
    return;
  }
  if (a === "upload") return upload();
  if (a === "file" || a === "restore") return $("#" + a).click();
  if (a === "template")
    return download(
      "template.csv",
      "\ufeffword,meaning,pos,ipa,example,translation\n" +
        (s.lang === "es"
          ? "banco,银行；长椅,n.m,,Voy al banco.,我要去银行。"
          : "bank,银行；河岸,n,bæŋk,I work at a bank.,我在银行工作。"),
    );
  if (a === "backup")
    return download("wordisle-" + today() + ".json", snapshot());
  if (a === "import") {
    let ar = preview();
    if (!ar.length) return;
    let id = "u" + Date.now();
    extras.unshift({
      id,
      title: $("#title").value.trim() || "自选词库 " + today(),
      kind: "我的导入",
      lang: s.lang,
      sub: "",
      words: ar,
    });
    store("extra", extras);
    changed();
    dlg.close();
    listId = id;
    nav("list");
    toast("已导入 " + ar.length + " 条");
    return;
  }
  if (a === "remove")
    return modal(
      "删除词库",
      "<p>将同时删除这本词库的收藏和记录，无法撤销。</p>" +
        btn("delete|" + v, "确认删除", "solid"),
    );
  if (a === "delete") {
    if (!extras.some((b) => b.id === v)) return;
    extras = extras.filter((b) => b.id !== v);
    (s.removed ??= {})[v] = Date.now();
    save();
    store("extra", extras);
    for (let k of Object.keys(recs))
      if (k.startsWith(v + ":")) {
        delete recs[k];
        db?.transaction("data", "readwrite")
          .objectStore("data")
          .delete("r:" + k);
      }
    ensure();
    dlg.close();
    nav("library");
    return;
  }
  if (a === "again") {
    if (!pool(group()).length) return nav("saved");
    return start(group());
  }
  if (a === "retry")
    return start(
      group(),
      "",
      round().q.filter((k) => round().marks[k] === 1),
    );
  if (a === "basics") return basics();
  if (a === "sample") return speak(v);
  if (!current()) {
    if (a === "mode" || a === "intro") {
      if (!pool(group()).length) return nav("saved");
      start(group());
      if (current()) act(cmd);
    }
    return;
  }
  if (a === "intro") {
    if (!round().intro) {
      round().bypass = false;
      beginStudy(true);
      reset();
      save();
      draw("flip");
    }
    return;
  }
  if (a === "learnprev") {
    if (round().i > round().begin) {
      round().i--;
      save();
      draw("next");
    }
    return;
  }
  if (a === "learnnext" || a === "learntest")
    return learnNext(a === "learntest");
  if (a === "depth")
    return modal(
      "记忆深度",
      btn(
        "deep|0",
        "粗背 · 常用义" + (!s.deep ? icon("Check") : ""),
        "setting",
      ) +
        btn(
          "deep|1",
          "细背 · 一词多义" + (s.deep ? icon("Check") : ""),
          "setting",
        ) +
        "<p>细背时回忆多个词义，翻面逐项核对。单义词只显示一项。</p>",
    );
  if (["mode", "reverse", "deep"].includes(a)) {
    if (a === "mode" && s.mode === +v && !round().intro && round().bypass)
      return;
    if (a === "mode") {
      round().intro = false;
      round().bypass = true;
    }
    if (a === "mode") s.mode = +v;
    else if (a === "reverse") s.reverse = !s.reverse;
    else s.deep = !!+v;
    round().auto = false;
    save();
    dlg.close();
    if (a !== "deep") reset();
    else chosen = [];
    draw("flip");
    if (!round().intro && s.mode === 2 && !flipped && result === null) speak();
    return;
  }
  if (a === "rate" && (flipped || result !== null)) return rate(+v);
  if (a === "reveal") {
    if (s.mode === 3) result = false;
    else flipped = !flipped;
    draw("flip");
    return;
  }
  if (a === "prev") {
    if (!round().i) return toast("这是本组第一个词");
    move(round().i - 1);
    return;
  }
  if (a === "skip") {
    let r = round();
    let i = r.q.findIndex((k, i) => i > r.i && !r.marks[k]);
    if (i < 0) i = r.q.findIndex((k) => !r.marks[k]);
    if (i === r.i) return toast("这是本组最后一个待练词");
    move(i);
    return;
  }
  if (a === "pick") {
    if (!chosen[+v]) return;
    answer = chosen[+v];
    result = answer === (s.reverse ? word()[0] : zh(word()));
    draw("flip");
    return;
  }
  if (a === "key") input(v);
  if (a === "clear") {
    answer = "";
    input("");
  }
  if (a === "check" || a === "give") {
    if ($("#spelling")) answer = $("#spelling").value;
    check(a === "give");
  }
  if (a === "hint") {
    hinted = true;
    let target = clean(word()[0]),
      i = 0;
    while (i < target.length && target[i] === answer[i]) i++;
    answer = target.slice(0, i + 1);
    input("");
  }
}
function refresh() {
  $("#content").innerHTML =
    page === "library"
      ? catalog()
      : rows(pool(page === "list" ? listId : personal));
}
document.addEventListener("click", (e) => {
  let b = e.target.closest("[data-a]");
  if (b) {
    act(b.dataset.a);
    return;
  }
  if (e.target === dlg) {
    let box = dlg.getBoundingClientRect();
    if (
      e.clientX < box.left ||
      e.clientX > box.right ||
      e.clientY < box.top ||
      e.clientY > box.bottom
    )
      dlg.close();
    return;
  }
  if (e.target.closest(".front,.back") && !s.mode && !getSelection().toString())
    act("reveal");
});
document.addEventListener("input", (e) => {
  if (e.target.id === "spelling") answer = e.target.value;
  if (e.target.id === "search") {
    search = e.target.value;
    limit = 50;
    refresh();
  }
  if (e.target.id === "paste") preview();
});
document.addEventListener("change", async (e) => {
  let f = e.target.files?.[0];
  if (!f) return;
  try {
    let raw = await f.text();
    if (e.target.id === "restore") await restoreData(raw);
    else {
      $("#paste").value = raw;
      $("#title").value = f.name.replace(/\.[^.]+$/, "").slice(0, 45);
      preview();
    }
  } catch {
    toast("文件读取失败，请检查格式");
  }
});
document.addEventListener("keydown", (e) => {
  if (
    dlg.open ||
    page !== "study" ||
    e.ctrlKey ||
    e.metaKey ||
    e.altKey ||
    e.isComposing ||
    !s ||
    !current() ||
    e.repeat
  )
    return;
  const k = e.key,
    back = flipped || result !== null;
  if (e.target.id === "spelling") {
    if (k === "Enter" && e.keyCode !== 229) {
      e.preventDefault();
      answer = e.target.value;
      act("check");
    }
    return;
  }
  if (e.target.matches("button:focus-visible") && (k === "Enter" || k === " "))
    return;
  if (round().intro) {
    if (["Enter", " ", "ArrowRight"].includes(k)) {
      e.preventDefault();
      learnNext();
    }
    if (k === "ArrowLeft") act("learnprev");
    if (k.toLowerCase() === "r") speak();
    return;
  }
  if (back && /^[1234]$/.test(k)) return act("rate|" + k);
  if (k === "ArrowLeft" || k === "ArrowRight")
    return act(k === "ArrowLeft" ? "prev" : "skip");
  if (back && ["Enter", " "].includes(k)) {
    e.preventDefault();
    return act("rate|" + (result === false || hinted ? 1 : 3));
  }
  if (back) return;
  if (s.mode === 1 || s.mode === 2) {
    if (nativeTyping && k !== "Enter") return;
    if (k === "Enter") return act("check");
    if (k === "Backspace" || /^[a-záéíóúñü ]$/i.test(k)) {
      e.preventDefault();
      input(k === "Backspace" ? "⌫" : k);
    }
    return;
  }
  if (k === " " || k === "Enter") {
    e.preventDefault();
    act("reveal");
  }
  if (k.toLowerCase() === "r") speak();
  if (s.mode === 3 && /^[1234]$/.test(k)) act("pick|" + (+k - 1));
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && s && round() && round().day !== today()) {
    ensure();
    nav("study");
  }
});
init()
  .then(() => {
    startSync();
  })
  .then(() => document.fonts.ready.then(fit))
  .catch((e) => {
    console.error(e);
    main.textContent = "加载失败，请刷新重试。";
  });
