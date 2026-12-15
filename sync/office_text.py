"""Read bounded Office XML text only, without unpacking or opening links."""
import re
import sys
from xml.etree import ElementTree
from zipfile import ZipFile

with ZipFile(sys.argv[1]) as package:
    entries = []
    for entry in package.infolist():
        match = re.fullmatch(r"ppt/slides/slide(\d{1,4})\.xml", entry.filename)
        if match or entry.filename == "word/document.xml":
            entries.append((int(match[1]) if match else 0, entry))
    total = 0
    for number, entry in sorted(entries, key=lambda pair: pair[0])[:500]:
        total += entry.file_size
        if total > 32_000_000 or entry.file_size > 8_000_000:
            break
        data = package.read(entry)
        if b"<!DOCTYPE" in data or b"<!ENTITY" in data or b"\x00" in data:
            continue
        tree = ElementTree.fromstring(data)
        text = "\n".join("".join(run.text or "" for run in p.iter() if run.tag.endswith("}t"))
                         for p in tree.iter() if p.tag.endswith("}p")).strip()
        if text:
            if number:
                print("Slide", number)
            print(text)
