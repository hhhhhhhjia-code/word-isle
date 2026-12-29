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
function cloudMerged() {
  manager?.postMessage({ kind: "merged" }, backupOrigin);
}
function cloudAction(action) {
  if (action === "cloud-merge") return mergeCloud();
  if (action === "cloud-connect") {
    manager = window.open(backupOrigin + "/", "_blank");
    $("#cloudResult").textContent = manager
      ? "请在新窗口登录并选择「立即备份」。登录后若页面未连接，回到这里重新连接。"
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
      " 本</p><p>通过 ChatGPT 登录，手动备份两种语言的学习记录、自选词库和偏好。按账号保留最近 5 份。换设备时登录同一账号，选择一份恢复。</p>" +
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
