#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""打包 OJqACM 的 Node 运行版 zip（Windows / Linux 双端）。
只包含运行时必需文件，不包含 data/、desktop/、README 等文档。
用法：python tools/package-node-zip.py
"""
import hashlib
import json
import os
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
VERSION = json.loads((ROOT / 'desktop' / 'wails.json').read_text(encoding='utf-8'))['info']['productVersion']
TOP = f'OJqACM-{VERSION}-node'
OUT_DIR = ROOT / 'desktop' / 'build' / 'dist'
OUT = OUT_DIR / f'{TOP}.zip'

FILES = [
    'LICENSE',
    'server.js',
    'start-local.bat',
    'start-local.sh',
    'stop.bat',
    'stop.ps1',
    'stop.sh',
    'tools/isolate-setup.sh',
]
DIRS = ['lib', 'public']
SKIP_NAMES = {'.DS_Store', 'Thumbs.db', 'desktop.ini'}


def collect():
    items = []
    for rel in FILES:
        p = ROOT / rel
        if not p.is_file():
            raise SystemExit(f'缺少运行文件: {rel}')
        items.append(rel)
    for d in DIRS:
        base = ROOT / d
        if not base.is_dir():
            raise SystemExit(f'缺少目录: {d}')
        for p in sorted(base.rglob('*')):
            if not p.is_file():
                continue
            rel = p.relative_to(ROOT).as_posix()
            if p.name in SKIP_NAMES or '__pycache__' in p.parts:
                continue
            items.append(rel)
    return items


def main():
    items = collect()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    if OUT.exists():
        OUT.unlink()
    with zipfile.ZipFile(OUT, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for rel in items:
            data = (ROOT / rel).read_bytes()
            zi = zipfile.ZipInfo(f'{TOP}/{rel}')
            zi.date_time = (2026, 1, 1, 0, 0, 0)
            mode = 0o755 if rel.endswith('.sh') else 0o644
            zi.external_attr = (0o100000 | mode) << 16
            zi.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(zi, data)
    digest = hashlib.sha256(OUT.read_bytes()).hexdigest()
    sums = OUT_DIR / 'SHA256SUMS-node.txt'
    sums.write_text(f'{digest}  {OUT.name}\n', encoding='ascii', newline='\n')
    print(f'打包完成: {OUT}')
    print(f'文件数: {len(items)}, 大小: {OUT.stat().st_size} 字节, SHA256: {digest}')


if __name__ == '__main__':
    main()
