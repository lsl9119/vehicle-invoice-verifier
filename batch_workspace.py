"""Select a self-contained batch, keeping original PDFs immutable on resume."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import sys
from datetime import datetime
from uuid import uuid4

from extract import inputs, collect

HOME = Path(__file__).resolve().parent
STORE = HOME/'查验批次'
MARKER = '批次信息.json'
ORIGINALS = '原始发票'


def sha(path):
    with path.open('rb') as stream:
        h=hashlib.sha256()
        for block in iter(lambda: stream.read(1024*1024), b''):
            h.update(block)
        return h.hexdigest()


def inventory(source):
    paths=inputs(source)
    if not paths:
        raise ValueError('没有找到 PDF 文件。')
    base=source.parent if source.is_file() else source
    return {str(p.relative_to(base)):sha(p) for p in paths}


def fingerprint(files):
    # Keep multiplicity. A different input order or renaming doesn't reset progress.
    return hashlib.sha256('\n'.join(sorted(files.values())).encode()).hexdigest()


def load_info(folder):
    data=json.loads((folder/MARKER).read_text(encoding='utf-8'))
    if data['key']!=fingerprint(data['files']):
        raise ValueError(f'{folder.name} 批次信息校验失败，请检查备份。')
    return data


def verify_snapshot(folder):
    info=load_info(folder)
    if inventory(folder/ORIGINALS)!=info['files']:
        raise ValueError(f'{folder.name} 原票副本发生变化，已停止以保护进度。请还原原票副本。')
    return folder


def create(source,files,key):
    now=datetime.now()
    label=source.stem if source.is_file() else source.name
    if len(files)==1:
        label=Path(next(iter(files))).stem
    label=re.sub(r'[^\w.-]+','_',label)[:36] or '发票'
    name=f'{now:%Y%m%d_%H%M%S}_{label}_{uuid4().hex[:6]}'
    tmp=STORE/('.creating-'+uuid4().hex)
    tmp.mkdir()
    for rel in files:
        dest=tmp/ORIGINALS/rel
        dest.parent.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(source if source.is_file() else source/rel,dest)
    if inventory(tmp/ORIGINALS)!=files:
        raise ValueError('复制过程中原票发生变化，未启动查验。')
    for sub in ('正式查验结果','发票与查验合并'):
        (tmp/sub).mkdir()
    (tmp/'正式查验结果'/'进度.jsonl').touch()
    for title,mode in [('继续查验',''),('离线复核','--audit'),('重试异常','--retry')]:
        cmd='@echo off\nchcp 65001 >nul\nnode "%~dp0..\\..\\verify.js" '+mode+' "%~dp0."\npause\n'
        (tmp/(title+'.cmd')).write_text(cmd,encoding='ascii')
    info=dict(created=now.isoformat(timespec='microseconds'),source=str(source),key=key,files=files)
    (tmp/MARKER).write_text(json.dumps(info,ensure_ascii=False,indent=2),encoding='utf8')
    target=STORE/name
    tmp.rename(target)
    return target


def select(source,force=False):
    source=source.resolve(strict=True)
    STORE.mkdir(exist_ok=True)
    if source==STORE or source in (HOME/'正式查验结果',HOME/'查验结果',HOME/'发票与查验合并'):
        raise ValueError('请选择单个批次目录或原票。')
    if STORE in source.parents:
        folder=STORE/source.relative_to(STORE).parts[0]
        if source not in (folder,folder/ORIGINALS) or force or not (folder/MARKER).is_file():
            raise ValueError('请直接选择批次目录继续，或从批次外选择原票新建。')
        return verify_snapshot(folder),False
    if any((parent/MARKER).is_file() for parent in [source,*source.parents]):
        raise ValueError('请把原批次文件夹放回查验批次目录后继续。')
    files=inventory(source)
    key=fingerprint(files)
    if not force:
        matches=[]
        for folder in STORE.iterdir():
            if not folder.is_dir() or folder.name.startswith('.creating-'):
                continue
            if not (folder/MARKER).is_file():
                if (folder/ORIGINALS).exists():
                    raise ValueError(f'{folder.name} 缺少批次信息，请先恢复。')
                continue
            info=load_info(folder)
            if info['key']==key:
                matches.append((info['created'],folder))
        if matches:
            return verify_snapshot(max(matches)[1]),False
    return create(source,files,key),True


def main():
    os.chdir(HOME)
    folder,new=select(Path(sys.argv[1]),sys.argv[2]=='new')
    os.chdir(folder)
    rows=collect(ORIGINALS)
    sys.stdout.buffer.write(json.dumps(dict(folder=str(folder),new=new,rows=rows)).encode())


if __name__=='__main__':
    try:
        main()
    except Exception as exc:
        sys.stderr.buffer.write((str(exc)+'\n').encode('utf8'))
        sys.exit(1)

