"use strict";
// Snapshots live apart from manual backups. Conditional writes protect concurrent clients.
const live = {
  ready: false,
  busy: false,
  dirty: true,
  revision: 0,
  version: "",
  status: "进度保存在本机",
  button: "连接云端",
};
function canonical(value) {
  return JSON.stringify(value, (_, x) =>
    x && typeof x === "object" && !Array.isArray(x)
      ? Object.fromEntries(
          Object.keys(x)
            .sort()
            .map((k) => [k, x[k]]),
        )
      : x,
  );
}
const same = (a, b) =>
  a === b ||
  JSON.stringify(a) === JSON.stringify(b) ||
  canonical(a) === canonical(b);
// Count new attempts by session. Never reuse an identifier after cloning a backup.
const device =
  typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : Array.from(crypto.getRandomValues(new Uint8Array(18)), (n) =>
        n.toString(16).padStart(2, "0"),
      ).join("");
function noteAnswer(r, sk) {
  // Keep old repetitions once. Each session adds its own monotonic counter.
  const counts = ((r.attempts ??= {})[sk] ??= {
    base: r.cards?.[sk]?.reps || 0,
  });
  counts[device] = (counts[device] || 0) + 1;
}
function answerTotal(r, sk, c) {
  return Math.max(
    c.reps,
    Object.values(r.attempts?.[sk] || {}).reduce((a, b) => a + b, 0),
  );
}
function combineRecord(a, b) {
  if (!a || same(a, b)) return b;
  const r = structuredClone(a.updated > b.updated ? a : b);
  const favStamp = (x) =>
    x.favAt ?? (typeof x.fav === "boolean" ? x.updated : 0);
  if (favStamp(a) || favStamp(b)) {
    r.favAt = Math.max(favStamp(a), favStamp(b));
    r.fav = !!(favStamp(a) > favStamp(b) ? a : b).fav;
  }
  for (const key of new Set([
    ...Object.keys(a.cards || {}),
    ...Object.keys(b.cards || {}),
  ])) {
    const av = a.cards?.[key],
      bv = b.cards?.[key];
    const source =
      !bv || (av && +new Date(av.lastReviewAt) > +new Date(bv.lastReviewAt))
        ? a
        : b;
    (r.cards ??= {})[key] = source.cards[key];
    r.errors ??= {};
    if (source.errors?.[key]) r.errors[key] = true;
    else delete r.errors[key];
    if (a.attempts?.[key] || b.attempts?.[key]) {
      const counts = {};
      for (const item of [a, b]) {
        const part = item.attempts?.[key] || {
          base: item.cards?.[key]?.reps || 0,
        };
        for (const [id, n] of Object.entries(part))
          if (
            (id === "base" || /^[0-9a-f-]{36}$/.test(id)) &&
            Number.isSafeInteger(n)
          )
            counts[id] = Math.max(counts[id] || 0, n);
      }
      (r.attempts ??= {})[key] = counts;
    }
  }
  if (r.cards) r.wrong = !!Object.keys(r.errors || {}).length;
  if (a.day || b.day) r.day = [a.day || "", b.day || ""].sort().pop();
  return r;
}
function resumeInfo() {
  return s.resumeAt
    ? {
        at: s.resumeAt,
        lang: s.lang,
        book: group(),
        mode: s.mode,
        reverse: s.reverse,
        deep: s.deep,
        size: s.size,
        round: round(),
      }
    : null;
}
function syncRow() {
  return (
    '<div class="sync-line"><span role="status">' +
    h(live.status) +
    "</span>" +
    btn("sync", live.button) +
    "</div>"
  );
}
function setSyncStatus(message, button = "立即同步") {
  if ($("#cloudResult") && (activeSync || button === "连接云端"))
    $("#cloudResult").textContent = message;
  live.status = message;
  live.button = button;
  document.querySelectorAll(".sync-line").forEach((el) => {
    el.outerHTML = syncRow();
  });
}
function changed() {
  if (!live.ready) return;
  live.dirty = true;
  live.revision++;
  clearTimeout(live.timer);
  live.timer = setTimeout(() => syncNow(), 700);
}
function resumeValid(x) {
  if (
    !x ||
    !Number.isFinite(x.at) ||
    !["en", "es"].includes(x.lang) ||
    ![0, 1, 2, 3].includes(x.mode)
  )
    return false;
  const r = x.round;
  if (
    !r ||
    !Array.isArray(r.q) ||
    !r.q.length ||
    r.q.length > 40 ||
    !r.marks ||
    !Number.isInteger(r.i) ||
    r.i < 0 ||
    r.i > r.q.length
  )
    return false;
  if (
    r.intro &&
    !(0 <= r.begin && r.begin <= r.i && r.i <= r.end && r.end < r.q.length)
  )
    return false;
  const list = [...BOOKS, ...extras].filter((b) => b.lang === x.lang);
  return (
    (Object.hasOwn(subsets, x.book) || list.some((b) => b.id === x.book)) &&
    r.q.every(
      (k) =>
        typeof k === "string" &&
        /^[\w-]+:\d+$/.test(k) &&
        list.some((b) => b.id === k.split(":")[0] && b.words[k.split(":")[1]]),
    )
  );
}
function adopt(x) {
  s.lang = x.lang;
  s[s.lang] = x.book;
  s.mode = x.mode;
  s.reverse = !!x.reverse;
  s.deep = !!x.deep;
  if ([5, 10, 20, 40].includes(x.size)) s.size = x.size;
  s.resumeAt = x.at;
  s.rounds[s.lang] = structuredClone(x.round);
  ensure();
}
function payload() {
  return {
    app: "wordisle1",
    extras: [...extras].sort((a, b) => b.id.localeCompare(a.id)),
    recs,
    removed: s.removed || {},
    resume: resumeInfo(),
  };
}
function applySync(data) {
  const { added, updates } = backupPlan(JSON.stringify(data));
  const wasEmpty = !Object.keys(recs).length && !s.resumeAt;
  const deleted = [];
  const prev = s.removed || {};
  const removed = { ...prev };
  for (const [id, at] of Object.entries(data.removed || {}))
    if (/^u\d+$/.test(id) && Number.isFinite(at))
      removed[id] = Math.max(removed[id] || 0, at);
  const keepDeck = (b) => !removed[b.id];
  const decks = [...extras, ...added].filter(keepDeck);
  const deckChanged = !same(extras, decks);
  const actual = updates.filter(([k]) => !removed[k.split(":")[0]]);
  for (const k of Object.keys(recs))
    if (removed[k.split(":")[0]]) deleted.push(k);
  const position = data.resume;
  const newer = position?.at > (s.resumeAt || 0);
  if (
    !deckChanged &&
    !actual.length &&
    !deleted.length &&
    !newer &&
    same(prev, removed)
  )
    return Promise.resolve();
  s.removed = removed;
  extras = decks;
  for (const [k, v] of actual) recs[k] = v;
  for (const k of deleted) delete recs[k];
  const active =
    page === "study" && (answer || flipped || result !== null || hinted);
  if (newer && resumeValid(position)) {
    if (!active) adopt(position);
    else live.deferred = position;
  } else if (wasEmpty && actual.length && !s.resumeAt) {
    // Legacy backups have no current queue. Start at the most recently reviewed deck.
    const id = actual
      .filter(([, r]) => r.cards)
      .sort((a, b) => b[1].updated - a[1].updated)[0]?.[0]
      .split(":")[0];
    const book = [...BOOKS, ...extras].find((b) => b.id === id);
    if (book && !active) {
      s.lang = book.lang;
      setup(id);
    }
  }
  if (!active) ensure();
  const saved = new Promise((resolve, reject) => {
    const tx = db.transaction("data", "readwrite"),
      table = tx.objectStore("data");
    tx.oncomplete = resolve;
    tx.onabort = () => reject(Error("storage"));
    if (deckChanged) table.put(extras, "extra");
    for (const [k, r] of actual) table.put(r, "r:" + k);
    for (const k of deleted) table.delete("r:" + k);
    table.put(s, "settings");
  });
  if (!active && !$("#search:focus")) {
    if (page === "list" && !find(listId)) page = "library";
    if (page === "study") reset();
    draw("");
  }
  if (dlg.open && $("#restore")) settings();
  if (dlg.open && $("#syncCounts"))
    $("#syncCounts").textContent = "本机已学 " + backupCounts().learned + " 词";
  return saved;
}
async function syncNow(manual = false) {
  if (!live.ready || !db || !syncEnabled()) return;
  const session = syncSession;
  const stillConnected = () => session === syncSession && syncEnabled();
  if (live.busy) {
    if (manual) live.again = true;
    return;
  }

  live.busy = true;
  if (manual) setSyncStatus("正在同步…");
  try {
    for (let pass = 0; pass < 4; pass++) {
      let url = "/sync" + (live.version ? "?v=" + live.version : "");
      const remote = await (await accountBackup(url, undefined, manual)).json();
      if (!stillConnected()) return;
      if (typeof remote.version !== "string") throw Error("version");
      if (remote.data) await applySync(remote.data);
      if (!stillConnected()) return;
      const local = payload();
      if (live.deferred && live.deferred.at > (local.resume?.at || 0))
        local.resume = live.deferred;
      const hasData =
        local.resume ||
        extras.length ||
        Object.keys(recs).length ||
        Object.keys(local.removed).length;
      const revision = live.revision;
      if (
        hasData &&
        (remote.unchanged ? live.dirty : !same(local, remote.data))
      ) {
        const raw = JSON.stringify({ base: remote.version, data: local });
        if (new Blob([raw]).size > 16 * 1024 * 1024) throw Error("size");
        const saved = await (await accountBackup("/sync", raw, manual)).json();
        if (!stillConnected()) return;
        if (saved.conflict) {
          live.version = "";
          continue;
        }
        if (!saved.version) throw Error("version");
        live.version = saved.version;
      } else live.version = remote.version;

      if (revision !== live.revision) continue;
      live.dirty = false;
      const time = new Date().toLocaleTimeString("zh-CN", {
        hour: "2-digit",
        minute: "2-digit",
      });
      const message = hasData
        ? "已同步 · " + backupCounts().learned + " 词 · " + time
        : "账号已连接，等待原设备上传进度";
      setSyncStatus(message);
      if (manual) toast(message);
      return;
    }
    throw Error("retry");
  } catch (e) {
    if (!stillConnected()) return;
    if (String(e).includes("LOGIN")) return stopSync("登录已失效，请重新连接");

    const msg =
      e.message === "size"
        ? "超过 16 MB，请导出备份"
        : e.message === "storage"
          ? "本机存储失败，请导出备份"
          : "同步未完成，联网后自动重试";
    setSyncStatus(msg, "重试同步");
    if (manual) toast(msg);
  } finally {
    live.busy = false;
    if (live.again) {
      live.again = false;
      syncNow(true);
    }
  }
}
function startSync() {
  if (!db) {
    setSyncStatus("本机无法保存，请先导出备份");
    return;
  }
  if (
    !s.resumeAt &&
    (round()?.i ||
      Object.keys(round()?.marks || {}).length ||
      Object.keys(round()?.seen || {}).length)
  ) {
    s.resumeAt = Math.max(1, ...Object.values(recs).map((r) => r.updated || 0));
    save(false);
  }
  live.ready = true;
  window.addEventListener("online", () => syncNow());
  window.addEventListener("focus", () => syncNow());
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden || live.dirty) syncNow();
  });
  setInterval(() => {
    if (!document.hidden) syncNow();
  }, 30000);
}
