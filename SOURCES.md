# 词库、代码与素材来源

词屿的应用代码以 [GNU GPL v3.0](LICENSE) 发布。项目将课程内容、字典、字体与代码分开保存。请按对应条目的许可使用和再分发，并保留原作者署名及许可文本。

## 英语

[exams.js](exams.js) 以 Qwerty Learner 的考试词表为底本，按 GPL-3.0 发布整理版本。词屿对各表分别去重，统一词性与音标记法，补入词目、释义及缺失的音标，并调整了排列顺序。原始资料的许可和署名保留如下。

| 来源 | 使用内容 | 上游许可 |
| --- | --- | --- |
| [RealKai42 / Qwerty Learner](https://github.com/RealKai42/qwerty-learner/tree/08412fe668c38f010ff6e4dc9ec3301bda8c68e1/public/dicts) | CET-4、CET-6、TEM-4、TEM-8、IELTS 的词目、中文释义与音标 | [GPL-3.0](Qwerty.txt) |
| [skywind3000 / ECDICT](https://github.com/skywind3000/ECDICT) · Linwei | 英汉释义、音标与考试标签 | [MIT](ECDICT.txt) |
| [mikigo / english-chinese-words](https://github.com/mikigo/english-chinese-words/tree/1dc3ea383c11f8d2862233a745ba48018c65f573) | 只取相应考试目录中的补充词目，与 ECDICT 匹配后纳入 | [Apache-2.0](Mikigo.txt) |

各表独立维护。同一拼写可能有不同词性或释义。粗背显示首项释义，细背展示已有的多个义项。音标存在缺项，使用美式朗读时界面仍显示原词库音标。

## 西班牙语

[spanish.js](spanish.js) 摘编自 [Mirai-Yan / Oliva Spanish](https://github.com/Mirai-Yan/Oliva-Spanish/tree/a76b03483600024b3eaefde62737b34ebc2a7e09)。词屿选取了 A1 至 B2 的词目、词性、中文释义、例句和部分注释，在同一级内按词形合并重复释义，保留首次出现的例句，并转换为独立数据文件。

该文件沿用 Oliva 的[课程内容许可](Oliva.txt) **[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/deed.zh-hans)**。分享或改编时请署名 Oliva、链接原项目及许可、标明改动，限非商业用途，改编内容须以相同许可共享。应用代码的 GPL 许可不覆盖此文件。

## 运行时资源

| 文件 | 作者与项目 | 许可 |
| --- | --- | --- |
| `fsrs.js` | Open Spaced Repetition · [ts-fsrs 6.0.1](https://www.npmjs.com/package/ts-fsrs/v/6.0.1)，使用 dist/index.umd.js | [MIT](FSRS.txt) |
| `icons.js` | [Lucide](https://github.com/lucide-icons/lucide)，挑选部分 SVG 图标并打包 | [ISC / MIT](Lucide.txt) |
| `noto.woff2` | The Noto Project Authors · [Noto Sans](https://fonts.google.com/noto/specimen/Noto+Sans) | [SIL OFL 1.1](Noto.txt) |

发音调用浏览器语音合成接口。项目不附带录音或系统语音包。

## 重建词库

日常使用直接加载两个词库文件即可。需要复核数据时，将下列四份输入放在仓库外的同一目录，ZIP 保持原样。前三项使用本次整理时的上游提交。

- [qwerty-learner.zip](https://github.com/RealKai42/qwerty-learner/archive/08412fe668c38f010ff6e4dc9ec3301bda8c68e1.zip)
- [english-chinese-words.zip](https://github.com/mikigo/english-chinese-words/archive/1dc3ea383c11f8d2862233a745ba48018c65f573.zip)
- [Oliva-Spanish.zip](https://github.com/Mirai-Yan/Oliva-Spanish/archive/a76b03483600024b3eaefde62737b34ebc2a7e09.zip)
- [ECDICT 的 ecdict.csv](https://github.com/skywind3000/ECDICT/blob/master/ecdict.csv)，保存为 `ec.csv`。上游文件可能变化，本次输入的 SHA-256 为 `d1ecbdf9ee2b920afb6f430ca6b6bb9f559588cf0dff86e04bd255f9390843cc`。

在干净的工作副本中执行 `python3 rebuild.py ../sources`。脚本仅依赖 Python 标准库，会覆盖两个生成文件。用 `git diff --stat` 和 `node smoke.cjs` 检查变化。收录的数量相同也可能发生词目移位，请逐项确认已发布词目的顺序。
