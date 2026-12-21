import json, os, re, sys
from datetime import datetime
from decimal import Decimal
from pathlib import Path
from pypdf import PdfReader

def unique(pattern, text, label):
    hits = re.findall(pattern, text)
    if len(hits) != 1:
        raise ValueError(f"{label}识别到 {len(hits)} 项")
    return hits[0]

def parse(text):
    if "机动车销售统一发票" not in re.sub(r"\s", "", text):
        raise ValueError("仅支持有文字层的机动车销售统一发票")
    number = unique(r"(?<!\d)\d{20}(?!\d)", text, "数电票号码")
    vin = unique(r"(?<![A-Z0-9])[A-HJ-NPR-Z0-9]{13}\d{4}(?![A-Z0-9])", text.upper(), "车架号")
    values = dict(zip("ABCDEFGHJKLMNPRSTUVWXYZ", "12345678123457923456789"))
    check = sum(int(values.get(c,c))*w for c,w in zip(vin,[8,7,6,5,4,3,2,10,0,9,8,7,6,5,4,3,2])) % 11
    if vin[8] != "0123456789X"[check]:
        raise ValueError("车架号校验位不符")
    date = unique(r"\d{4}年\d{1,2}月\d{1,2}日", re.sub(r"\s","",text), "日期")
    date = datetime.strptime(date,"%Y年%m月%d日").strftime("%Y%m%d")
    amounts = sorted(Decimal(s.replace(",","")) for s in re.findall(r"(?<![\d.-])\d[\d,]*\.\d{2}(?!\d)",text))
    if len(amounts)!=3 or amounts[0]+amounts[1]!=amounts[2]:
        raise ValueError("金额或税额无法核对")
    return dict(number=number,vin=vin,date=date,total=str(amounts[2]),net=str(amounts[1]))

def parse_page(page):
    try:
        return parse(page.extract_text())
    except Exception as first:
        try:
            return parse(page.extract_text(extraction_mode="layout"))
        except Exception:
            raise first from None

def inputs(location):
    root=Path(location)
    if root.is_file():
        if root.suffix.lower()!='.pdf':
            raise ValueError("请选择 PDF 文件或含 PDF 的目录")
        return [root]
    if not root.is_dir():
        raise ValueError(f"找不到输入路径：{root}")
    excluded={Path(x).resolve() for x in ('查验批次','正式查验结果','查验结果','发票与查验合并','tmp','outputs','node_modules','.git','invoice-verifier','ledger')}
    if root.resolve() in excluded:
        raise ValueError('请选择原发票目录')
    files=[]
    def onerror(e):
        raise e
    for base,dirs,names in os.walk(root,onerror=onerror):
        if '批次信息.json' in names:
            dirs.clear()
            continue
        dirs[:]=[d for d in dirs if (Path(base)/d).resolve() not in excluded]
        files.extend(Path(base)/name for name in names if name.lower().endswith('.pdf'))
    return sorted(files)

def collect(location='待查验发票'):
    rows=[]
    for path in inputs(location):
        try:
            pages=PdfReader(path).pages
            if not len(pages):
                raise ValueError('PDF 没有可读取的页面')
            for i,page in enumerate(pages,1):
                row=dict(file=str(path),page=i)
                try:
                    row.update(parse_page(page))
                except Exception as e:
                    row["error"]=str(e)
                    row["needsManual"]=True
                rows.append(row)
        except Exception as e:
            rows.append(dict(file=str(path),error=str(e),needsManual=True))
    for key in ("number","vin"):
        seen={}
        for row in rows:
            if key in row:
                old=seen.setdefault(row[key], row)
                if old is not row:
                    old["error"]=row["error"]="票号或车架号重复，请复核"
    return rows

if __name__=="__main__":
    sys.stdout.buffer.write(json.dumps(collect(*sys.argv[1:])).encode())




