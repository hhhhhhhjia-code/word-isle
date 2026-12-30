# 贡献与部署指南

## 从一条词义开始

欢迎直接提交 [Issue](https://github.com/hhhhhhhjia-code/word-isle/issues)。请写清词库、词目、当前显示、建议改法和参考来源。一个有用的例子如下。

> 英语自选词库，set sail。我希望在「启航」后补上「开船」，并提供一句能看出航海语境的原创例句。

报告界面问题时，请附上设备、浏览器、练习模式和复现步骤。请用 [sample.csv](sample.csv) 或自己编的几行数据复现。公开讨论区里请勿上传个人备份、付费教材或含私人信息的截图。

## 运行和部署

学习页面可静态托管。账号备份使用独立的服务。进入仓库根目录，运行 `python3 -m http.server 8000 --bind 127.0.0.1`，然后访问 [本地页面](http://127.0.0.1:8000)。

要在自己的 GitHub 账号下部署，先 Fork 仓库，在 **Settings → Pages → Build and deployment** 选择 **Deploy from a branch**，选 `main` 和 `/ (root)`，保存。部署完成后使用 Pages 显示的网址。可参考 [GitHub 官方说明](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)。维护分支时记得更新 README 的在线入口和应用中的项目链接。

部署目录里的文件均可被访问。请把数据源压缩包、个人词库和备份放在目录外。应用使用相对路径，可以部署在子目录中。不同站点的进度通过导出与导入转移。

## 云端备份

官方部署通过 [cloud.js](cloud.js) 与独立的账号管理页通信。两个窗口都检查来源和对方窗口引用。备份文件写入账号专属存储，写入后读回核对。GitHub Pages 本身不接收备份文件。

Fork 或本地部署可以使用离线学习、本地 JSON 导入导出，也可以手动使用云端管理页。直连只接受官方网页来源。自行部署可参考 [backup-worker.mjs](backup-worker.mjs)，修改两端的固定来源并配置独立的 BUCKET 存储。服务依赖托管平台验证登录身份、清除外部传入的身份头并注入可信用户 ID，以及平台提供的登录和退出路由。普通 HTTP 服务器不能直接信任客户端提供的身份头。

[sync.js](sync.js) 负责合并进度。[backup-worker.mjs](backup-worker.mjs) 用独立的存储键保存每个账号的同步进度，写入前检查版本。遇到并发更新，客户端会重新读取并合并。后端需要支持 ETag 条件写入的对象存储。手动备份走单独的历史记录接口。

[WordIsle.swift](WordIsle.swift) 提供 macOS 窗口、原生菜单和账号连接。调整静态资源时，请同时检查 [build-mac.sh](build-mac.sh) 的资源清单和 [sw.js](sw.js) 的离线缓存。自行部署时也要更新 Mac 版的站点地址和账号页地址。

## 改动前先找到对应文件

| 文件 | 用途 |
| --- | --- |
| [index.html](index.html) | 页面结构与资源加载顺序 |
| [app.js](app.js) | 学习流程、界面渲染、复习调度、IndexedDB、文件导入 |
| [style.css](style.css) | 字体、卡片、响应式布局与减少动态效果 |
| [exams.js](exams.js)、[spanish.js](spanish.js) | 独立的数据文件，每行一个词条 |
| [rebuild.py](rebuild.py) | 从公开数据重建词库，输入要求见[数据说明](SOURCES.md) |
| [smoke.cjs](smoke.cjs) | 在三个尺寸下运行 WebKit 回归测试 |

**词条位置关系到已有进度。** 学习记录按「词库 ID + 行序号」定位。修正释义时保留原位置。新词追加到末尾。要排序、删词或更换 ID，请先设计迁移方案，并用旧备份验证。涉及生成数据的改动应同步更新生成逻辑，避免下次重建丢失修正。

## 导入格式与内部格式

CSV 列的顺序是 `word,meaning,pos,ipa,example,translation`。包含英文逗号的字段用双引号包住，每条记录占一行。JSON 可以使用对象数组。

```json
[
  {
    "word": "shore",
    "meaning": "岸；海滨",
    "pos": "n",
    "ipa": "ʃɔː",
    "example": "We swam back to shore.",
    "exampleZh": "我们游回了岸边。"
  }
]
```

内置词库的数组顺序为 `[单词, 词性, 中文义, 音标, 例句?, 译文?, 备注?]`。词库脚本会作为 JavaScript 执行，普通用户添加词条请使用界面中的文件导入功能。

## 验证改动

日常学习无需 Node.js。开发测试使用 Node.js 和 Playwright WebKit，在仓库根目录执行以下命令。

```sh
npm install --no-save --no-package-lock playwright
npx playwright install webkit
node smoke.cjs
node sync-test.mjs
```

测试用独立浏览器环境读取本地文件，覆盖词库数量、首次认识、回忆评分、拼写、收藏、切换语言、导入、复习与备份合并。运行 `SCREENSHOTS=1 node smoke.cjs` 可重新生成首页截图。

同步测试在本机模拟账号和存储，覆盖手机与桌面续学、同时作答、写入冲突、重复同步、账号隔离和暂停。无需登录真实账号。

提交前也请用手机检查一次长词和重音键，并在装有相应语音的设备上试听发音。模拟视口无法验证真实设备上的音量、语音包和输入法行为。

## 提交改动

每个 Pull Request 尽量解决一个问题，写清修改原因、验证方式和使用者能看到的变化。界面改动请附窄屏和桌面截图。新增资料请列明来源、许可与改编方式，保留相应署名。代码和课程内容各有许可，详见 [SOURCES.md](SOURCES.md)。
