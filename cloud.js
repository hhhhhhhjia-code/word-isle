"use strict";
const cloudIcon =
  '<svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M7 19a5 5 0 1 1-.9-9.9 7 7 0 0 1 13.5 1.7A4.2 4.2 0 0 1 18 19Z"/></svg>';
function backupCounts() {
  const rows = Object.values(recs);
  return {
    learned: rows.filter((r) => r.cards).length,
    favorites: rows.filter((r) => r.fav).length,
    records: rows.length,
    decks: extras.length,
  };
}
function snapshot() {
  const { rounds, ...preferences } = s;
  return JSON.stringify({
    app: "wordisle1",
    extras,
    recs,
    preferences,
    resume: resumeInfo(),
    removed: s.removed || {},
    exported: Date.now(),
  });
}
function cloudPreview(raw, time) {
  const plan = backupPlan(raw);
  pendingBackup = raw;
  modal(
    "恢复备份",
    "<p>" +
      h(new Date(time).toLocaleString("zh-CN")) +
      "</p><h3>将合并 " +
      plan.updates.length +
      " 条记录</h3><p>新增 " +
      plan.added.length +
      " 本词库，保留 " +
      (plan.entries.length - plan.updates.length) +
      ' 条相同或本机较新的记录。仅在本机没有进度时恢复学习偏好。</p><div class="row">' +
      btn("cloud-merge", "确认合并", "solid") +
      btn("cloud", "取消", "outline") +
      '</div><p role="status" id="cloudResult"></p>',
  );
}
let pendingBackup = null;
async function mergeCloud() {
  const el = $("#cloudResult");
  if (!el || !pendingBackup) return;
  el.textContent = "正在合并…";
  const raw = pendingBackup;
  pendingBackup = null;
  try {
    await restoreData(raw);
    cloudMerged();
  } catch {
    pendingBackup = raw;
    el.textContent = "合并失败，请检查浏览器存储空间。";
  }
}
const backupOrigin = "https://word-isle-backup.prettyblimp17.chatgpt.site";
let manager = null;
const macBridge =
  location.protocol === "file:" && window.webkit?.messageHandlers?.isle;
let syncSession = 0,
  activeSync = false;
const pendingRequests = new Map();
function syncEnabled() {
  if (activeSync && !macBridge && (!manager || manager.closed))
    stopSync("云端窗口已关闭");
  return activeSync;
}
function stopSync(message = "已暂停同步，进度保存在本机") {
  if (activeSync && !macBridge && manager && !manager.closed)
    manager.postMessage({ kind: "sync-stop" }, backupOrigin);
  syncSession++;
  activeSync = false;
  live.version = "";
  live.dirty = true;
  live.deferred = null;
  for (const job of pendingRequests.values()) {
    clearTimeout(job.timeout);
    job.reject(Error("LOGIN"));
  }
  pendingRequests.clear();
  setSyncStatus(message, "连接云端");
  if ($("#syncStop")) $("#syncStop").hidden = true;
}
function enableSync() {
  syncSession++;
  activeSync = true;
  if ($("#syncStop")) $("#syncStop").hidden = false;
  syncNow(true);
}
async function accountBackup(path = "", raw = "", interactive = false) {
  if (macBridge) {
    const text = await macBridge.postMessage({
      path,
      raw,
      quiet: interactive ? "0" : "1",
    });
    return new Response(text, {
      headers: { "Content-Type": "application/json" },
    });
  }
  if (!syncEnabled()) throw Error("LOGIN");
  return new Promise((resolve, reject) => {
    const id = crypto.randomUUID();
    const timeout = setTimeout(() => {
      pendingRequests.delete(id);
      reject(Error("timeout"));
    }, 20000);
    pendingRequests.set(id, { resolve, reject, timeout });
    manager.postMessage(
      { kind: "sync", value: { path, raw, id } },
      backupOrigin,
    );
  });
}
function cloudMerged() {
  manager?.postMessage({ kind: "merged" }, backupOrigin);
}
function cloudAction(action, id) {
  if (macBridge) return macCloud(action, id);
  if (action === "cloud-merge") return mergeCloud();
  if (action === "cloud-connect") {
    if (activeSync) stopSync();
    manager = window.open(backupOrigin + "/", "_blank");
    $("#cloudResult").textContent = manager
      ? "请在新窗口核对账号，选择「开启同步」或「立即备份」。"
      : "请允许打开新窗口，或用下方的文件方式备份。";
    return;
  }
  pendingBackup = null;
  const data = backupCounts();
  modal(
    "云端备份",
    "<h3>本机已学 " +
      data.learned +
      " 词</h3><p>收藏 " +
      data.favorites +
      " 词 · 自选词库 " +
      data.decks +
      " 本</p><p>用 ChatGPT 登录后，可单独备份，或开启双向同步。同步会合并当前账号与本机的学习记录、收藏、自选词库和学习位置。请保持两个窗口打开。</p>" +
      '<div id="syncStop" ' +
      (activeSync ? "" : "hidden") +
      ">" +
      btn("sync-stop", "暂停同步", "outline") +
      "</div>" +
      btn("cloud-connect", cloudIcon + "连接云端", "solid") +
      '<p role="status" id="cloudResult"></p><details><summary>无法打开新窗口？</summary><p>先导出本机备份，再到<a href="' +
      backupOrigin +
      '/" target="_blank" rel="noopener">云端管理页</a>上传。也可以下载历史备份，在学习设置里导入。</p>' +
      btn("backup", "导出本机备份", "outline") +
      "</details><p>" +
      btn("settings", "返回设置", "link") +
      "</p>",
  );
}
window.addEventListener("message", (e) => {
  if (!manager || e.source !== manager || e.origin !== backupOrigin) return;
  const { kind, value } = e.data || {};
  if (kind === "sync-start") enableSync();
  if (kind === "sync-stop" && activeSync) stopSync();
  if (kind === "sync-result" && activeSync) {
    const job = pendingRequests.get(value?.id);
    if (!job) return;
    clearTimeout(job.timeout);
    pendingRequests.delete(value.id);
    if (value.error) job.reject(Error(value.error));
    else
      job.resolve(
        new Response(value.body, {
          headers: { "Content-Type": "application/json" },
        }),
      );
  }
  if (kind === "ready")
    manager.postMessage(
      { kind: "connect", value: backupCounts() },
      backupOrigin,
    );
  if (kind === "request")
    manager.postMessage({ kind: "snapshot", value: snapshot() }, backupOrigin);
  if (kind === "saved") {
    const msg =
      "已备份并核对 · " + new Date(value.time).toLocaleString("zh-CN");
    if ($("#cloudResult")) $("#cloudResult").textContent = msg;
    else toast(msg);
  }
  if (kind === "preview") {
    try {
      cloudPreview(value.raw, value.time);
    } catch {
      modal("无法恢复", "<p>备份格式无法识别，本机数据未更改。</p>");
    }
  }
});

// A local Mac window cannot be trusted as a web origin. Its own login view
// requests backups directly, without accepting postMessage from file URLs.
async function macCloud(action, id) {
  if (action === "cloud-merge") return mergeCloud();
  if (action === "cloud-enable") {
    enableSync();
    return macCloud("cloud");
  }
  if (action === "cloud-stop") {
    stopSync();
    return macCloud("cloud");
  }
  if (action === "cloud") {
    const count = backupCounts();
    modal(
      "云端备份",
      (activeSync ? syncRow() : "") +
        "<p>本机已学 " +
        count.learned +
        " 词。开启后，本机与当前账号会双向合并学习记录、收藏、自选词库和学习位置。请在自己的 Mac 上使用。</p>" +
        '<div class="row">' +
        btn(
          activeSync ? "cloud-stop" : "cloud-enable",
          activeSync ? "暂停同步" : "开启同步",
          "solid",
        ) +
        btn("cloud-save", "立即备份", "outline") +
        btn("cloud-history", "历史备份", "link") +
        "</div>" +
        '<p id="cloudResult" role="status"></p><div id="history"></div>' +
        btn("settings", "返回设置", "link"),
    );
    return;
  }
  try {
    if (action === "cloud-save") {
      if (!backupCounts().records && !extras.length)
        return toast("还没有学习记录或自选词库");
      const result = await (await accountBackup("", snapshot(), true)).json();
      if (result.verified) toast("备份已通过校验");
    } else if (action === "cloud-read") {
      const time = Number(
        $('[data-a="cloud-read|' + id + '"]').parentElement.dataset.time,
      );
      const raw = await (await accountBackup("/" + id, "", true)).text();
      if ($("#history")) cloudPreview(raw, time);
      return;
    }
    const { items } = await (await accountBackup("", "", true)).json();
    if ($("#history"))
      $("#history").innerHTML =
        items
          .map(
            (o) =>
              '<div class="setting" data-time="' +
              Number(o.time) +
              '"><span>' +
              h(new Date(o.time).toLocaleString("zh-CN")) +
              " · " +
              Number(o.learned) +
              " 词</span>" +
              btn("cloud-read|" + o.id, "恢复", "mini") +
              "</div>",
          )
          .join("") || "<p>还没有手动备份。</p>";
  } catch {
    toast("请检查网络或重新登录");
  }
}
