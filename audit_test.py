"""Offline integration checks using copies of two locally archived vehicles."""
from pathlib import Path
from tempfile import TemporaryDirectory
import hashlib, io, json, subprocess, csv
from pypdf import PdfWriter,PdfReader
import extract, audit_merge as am

def write(path,pages):
    w=PdfWriter()
    for p in pages: w.add_page(p)
    w.write(str(path))

def main():
    Path('tmp').mkdir(exist_ok=True)
    for folder in sorted(Path('查验批次').glob('*/原始发票')):
        saved=folder.parent/'正式查验结果'
        rows=[r for r in extract.collect(folder) if not r.get('error')
              and (saved/(r['vin']+'.pdf')).is_file()]
        if len(rows)>=2:
            break
    else:
        raise RuntimeError('需一个至少有两张已归档发票的本地批次')
    r=rows[0]
    with TemporaryDirectory(dir='tmp') as folder:
        base=Path(folder).resolve()
        root=base/'测试 输入'
        (root/'子目录').mkdir(parents=True)
        one=root/'子目录'/'一张.PDF'
        write(one,[PdfReader(r['file']).pages[r['page']-1]])
        assert len(extract.collect(one))==len(extract.collect(root))==1
        am.RESULT=base/'正式查验结果'
        am.OUTPUT=base/'合并'
        am.RESULT.mkdir()
        result=am.RESULT/(r['vin']+'.pdf')
        def check(data):
            result.write_bytes(data)
            row=extract.collect(one)[0]
            row.update(hash=hashlib.sha256(data).hexdigest(),status='已归档')
            return am.audit([row])[0]
        correct=(saved/result.name).read_bytes()
        other=(saved/(rows[1]['vin']+'.pdf')).read_bytes()
        failures=[check(other),check(one.read_bytes())]
        page=PdfReader(io.BytesIO(correct)).pages[0]
        write(base/'two.pdf',[page,page])
        failures.append(check((base/'two.pdf').read_bytes()))
        page.cropbox.upper_right=(500,490)
        write(base/'crop.pdf',[page])
        failures.append(check((base/'crop.pdf').read_bytes()))
        assert all(x.get('auditError') and not x.get('merged') for x in failures)
        assert not list(am.OUTPUT.glob('*.pdf'))
        ok=check(correct)
        assert ok.get('merged'),ok
        out=Path(ok['merged'])
        ts=out.stat().st_mtime_ns
        assert check(correct)['audit']=='通过' and out.stat().st_mtime_ns==ts
        out.write_bytes(other)
        conflict=check(correct)
        assert '冲突' in conflict['auditError'] and out.read_bytes()==other
        (root/'重复.pdf').write_bytes(one.read_bytes())
        duplicate=extract.collect(root)
        assert len(duplicate)==2 and all('重复' in x['error'] for x in duplicate)
        tests=failures+[conflict]+duplicate+[ok]
        module=Path('src/windows/batch.cjs').resolve().as_posix()
        subprocess.run(['node','-e',f"require('{module}').manifest(JSON.parse(require('fs').readFileSync(0,'utf8')))"],cwd=base,input=json.dumps(tests).encode(),check=True)
        with (base/'异常清单.csv').open(encoding='utf-8-sig') as f:
            errors=list(csv.DictReader(f))
        assert len(errors)==7 and all(x['复核结论或异常原因'] for x in errors)
        print('单页、子目录、重复运行和异常隔离通过', [x['复核结论或异常原因'] for x in errors])
if __name__=='__main__':
    main()
