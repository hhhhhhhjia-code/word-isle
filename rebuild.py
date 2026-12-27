"""Rebuild both public decks from local archives. See SOURCES.md for inputs."""
import csv
import json
import random
import re
import sys
from pathlib import Path
from zipfile import ZipFile

SOURCE = Path(sys.argv[1]) if len(sys.argv) > 1 else Path("sources")
OUTPUT = Path(__file__).resolve().parent
EXAMS = [
    ("cet4-outline", "大学英语四级", "CET-4", "四级"),
    ("cet6-outline", "大学英语六级", "CET-6", "六级"),
    ("tem4-outline", "英语专业四级", "TEM-4", "专四"),
    ("tem8-words", "英语专业八级", "TEM-8", "专八"),
    ("IELTS_3_T", "雅思", "IELTS", "雅思"),
]


def write(filename, books):
    # One entry per line keeps individual corrections visible in a diff.
    def encode(row):
        return json.dumps(row, ensure_ascii=False, separators=(",", ":"))

    with (OUTPUT / filename).open("w", encoding="utf-8", newline="\n") as file:
        for book in books:
            words = book["words"]
            meta = {k: v for k, v in book.items() if k != "words"}
            file.write("window.BOOKS.push(" + encode(meta)[:-1] + ',"words":[\n')
            file.write(",\n".join(map(encode, words)))
            file.write("\n]});\n")
            print(book["title"], len(words))


def ipa(value):
    first = re.split("[/;，]", (value or "").strip(" /[]"))[0]
    return first.translate(str.maketrans("':,ɡ", "ˈːˌg")).strip()


def parse(text):
    text = re.sub(r"\s+", " ", text).strip("；; ，。")
    match = re.match(r"^([a-z]{1,8})\. *", text)
    if not match:
        return "", text
    pos = match.group(1)
    aliases = {"a": "adj", "vt": "v", "vi": "v", "ad": "adv"}
    return aliases.get(pos, pos), text[match.end():]


def english():
    books = []
    with ZipFile(SOURCE / "qwerty-learner.zip") as archive:
        for code, title, sub, _ in EXAMS:
            path = next(p for p in archive.namelist() if p.endswith(f"/public/dicts/{code}.json"))
            words, seen = [], set()
            for row in json.loads(archive.read(path)):
                word = row["name"].strip()
                if not word or word.lower() in seen:
                    continue
                seen.add(word.lower())
                pos, meaning = parse("；".join(row["trans"]).replace(r"\n", "；"))
                if meaning:
                    words.append([word, pos, meaning, ipa(row.get("ukphone"))])
            random.Random(317).shuffle(words)
            books.append(dict(id=code, title=title, sub=sub, kind="英语考试", lang="en", words=words))

    lexicon = {}
    tags = {"cet4": [], "cet6": [], "ielts": []}
    with (SOURCE / "ec.csv").open(encoding="utf-8") as file:
        for row in csv.DictReader(file):
            word = row["word"]
            if not re.match("^[A-Za-z -]+$", word) or not row["translation"]:
                continue
            text = row["translation"].split(r"\n[")[0].replace(r"\n", "；").replace(", ", "，")
            pos, meaning = parse(text)
            if not meaning or text.startswith("["):
                continue
            lexicon[word] = [word, pos, meaning, ipa(row["phonetic"])]
            for tag in tags:
                if tag in row["tag"]:
                    tags[tag].append(word)

    with ZipFile(SOURCE / "english-chinese-words.zip") as archive:
        for book, (_, _, sub, group) in zip(books, EXAMS):
            words = book["words"]
            seen = {w[0].lower() for w in words}
            for entry in words:
                if not entry[3] and entry[0] in lexicon:
                    entry[3] = lexicon[entry[0]][3]

            def append(word):
                if word.lower() not in seen and word in lexicon:
                    words.append(lexicon[word])
                    seen.add(word.lower())

            if group == "雅思":
                for word in tags["ielts"]:
                    append(word)
            for path in archive.namelist():
                if f"/books/{group}/" in path and path.endswith(".json"):
                    for line in archive.read(path).decode("utf-8-sig").splitlines():
                        if line.strip():
                            append(json.loads(line)["headWord"].strip())
            if group in ("四级", "六级"):
                for word in tags[sub.lower().replace("-", "")]:
                    append(word)
    return books


def spanish():
    books = []
    with ZipFile(SOURCE / "Oliva-Spanish.zip") as archive:
        for level, name in zip(("A1", "A2", "B1", "B2"), ("零基础入门", "日常生活", "独立表达", "深入交流")):
            seen = {}
            for path in sorted(archive.namelist()):
                if not re.search("/" + level.lower() + r"/u\d+.ts$", path):
                    continue
                block = archive.read(path).decode().split("\n  words: [")[1].split("\n  ],")[0]
                for line in block.splitlines():
                    if " es: " not in line:
                        continue
                    fields = dict(re.findall(r"(\w+): '([^']*)'", line))
                    word, meaning = fields["es"], fields["zh"]
                    if word in seen:
                        if meaning not in seen[word][2]:
                            seen[word][2] += "；" + meaning
                        continue
                    pos = fields["pos"]
                    if fields.get("g") in ("m", "f"):
                        pos += "." + fields["g"]
                    example = re.search(r"ex: \['([^']+)', '([^']+)'\]", line)
                    sentence, translation = example.groups() if example else ("", "")
                    seen[word] = [word, pos, meaning, "", sentence, translation, fields.get("note", "")]
            books.append(dict(id=level, title=level+" "+name, sub="", kind="西班牙语",
                              lang="es", words=list(seen.values())))
    return books


if __name__ == "__main__":
    write("exams.js", english())
    write("spanish.js", spanish())
