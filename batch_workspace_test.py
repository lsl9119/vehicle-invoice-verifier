"""Check isolation and resume without touching production progress or the website."""
from pathlib import Path
from tempfile import TemporaryDirectory
import subprocess
from pypdf import PdfWriter
import batch_workspace as ws

def main():
    Path('tmp').mkdir(exist_ok=True)
    production=ws.STORE
    with TemporaryDirectory(dir='tmp') as t:
        base=Path(t).resolve()
        ws.STORE=base/'查验批次'
        one=base/'输入 1'
        one.mkdir()
        invoice=one/'发票.pdf'
        def save(index):
            w=PdfWriter()
            w.add_blank_page(width=595+index, height=842)
            w.write(str(invoice))
        save(0)
        a,created=ws.select(one)
        assert created and ws.select(invoice)==(a,False)
        module=Path('src/windows/batch.cjs').resolve().as_posix()
        def simulate(folder,code):
            subprocess.run(['node','-e',f"const batch=require('{module}');const row={{number:'1',vin:'TEST',date:'20260101',total:'12'}};"+code],cwd=folder,check=True)
        simulate(a,"batch.record(row,'已提交，结果待核对');batch.manifest([row])")
        save(1)
        b,created=ws.select(one)
        assert created and b!=a
        simulate(b,"if(batch.prepare([row]).length!==1) throw Error('cross batch');batch.manifest([row])")
        assert ws.select(a)==(a,False)
        simulate(a,"if(batch.prepare([row]).length || batch.prepare([row],true).length!==1)throw Error('resume failed')")
        c,created=ws.select(invoice,True)
        assert created and c!=b and ws.select(one)==(c,False) and ws.select(b)==(b,False)
        invoice.unlink()
        assert ws.select(a)==(a,False)
        (a/ws.ORIGINALS/'发票.pdf').write_bytes(b'edited')
        try: ws.select(a)
        except ValueError as exc: assert '发生变化' in str(exc)
        else: raise AssertionError('damaged snapshot not detected')
        assert not ws.inputs(base)
        print('PASS: isolated batches, interrupted retry, forced new, saved snapshot, tamper detection')
    ws.STORE=production

if __name__=='__main__': main()
