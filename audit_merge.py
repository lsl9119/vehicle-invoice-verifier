"""Offline per-vehicle audit for the two supported motor invoice layouts."""
import hashlib, io, json, os, re, sys, tempfile, unicodedata
from pathlib import Path
from datetime import datetime
import numpy as np
import pypdfium2 as pdf
from pypdf import PdfReader, PdfWriter

RESULT = Path("正式查验结果")
OUTPUT = Path("发票与查验合并")
FIELDS = [
    ("购买方名称","购买方识别号"), ("车辆类型","厂牌型号","产地"),
    ("合格证号","进口证明书号","商检单号"), ("发动机号码","车架号"),
    ("价税合计",), ("销货单位名称","电话"), ("销方纳税人识别号","账号"),
    ("地址","开户银行"), ("税率","税额","主管税务机关及代码"),
    ("不含税价","完税凭证号码","吨位","限乘人数")
]

def require(ok, msg):
    if not ok:
        raise ValueError(msg)

def compact(s):
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC",s))

def lines(mask):
    indices=np.flatnonzero(mask)
    return [round(group.mean()) for group in np.split(indices,np.flatnonzero(np.diff(indices)>2)+1) if group.size]

def inspect_page(page, result=False):
    w,h=page.get_size()
    if result:
        require(abs(w-842)<5 and abs(h-595)<5,"查验版不是横向 A4，请核对")
    image=page.render(scale=1).to_pil().convert('L')
    a=np.asarray(image)
    dark=a<210
    ys=lines(dark.mean(axis=1)>.60)
    require(len(ys)>=11,"表格横线缺失或版式不支持")
    top=ys[-11]
    text=page.get_textpage()
    def read(x1,y1,x2,y2):
        return compact(text.get_text_bounded(x1,h-y2,x2,h-y1))
    header=read(0,0,w,top)
    require("机动车销售统一发票" in header,"缺少发票标题")
    header=header.replace('发票号码:开票日期:', '发票号码:')
    header=re.sub(r'(发票号码:\d{20})(?=\d{4}年)',r'\1开票日期:',header)
    cells={}
    for k,pattern in [('发票号码',r'发票号码:(\d{20})(?!\d)'),('开票日期',r'开票日期:(\d{4}年\d{1,2}月\d{1,2}日)')]:
        found=re.findall(pattern,header)
        require(len(found)==1,k+'缺失或不唯一')
        cells[k]=found[0]
    if result:
        require(not re.search('验证码|点击图片刷新|首次使用本平台|查无此票|查验不一致',read(0,0,w,h)),'混入网页提示或异常结果')
        require(len(ys)==13 and 0<ys[0]<ys[1]<top,'查验栏边框不完整')
        require(re.search(r'当日查验次数:第[1-9]\d*次',header),'缺少查验次数')
        stamp=re.search(r'查验时间:(\d{4}-\d\d-\d\d\d\d:\d\d:\d\d)',header)
        require(stamp,'缺少查验时间')
        datetime.strptime(stamp[1],'%Y-%m-%d%H:%M:%S')
        require(not (dark[:3].any() or dark[-3:].any() or dark[:,:3].any() or dark[:,-3:].any()),'内容紧贴纸边，疑似裁切')
        qr=a[ys[1]+3:top-3,:int(w*.22)]<95
        require(qr.sum()>600 and (qr.sum(axis=0)>5).sum()>35 and (qr.sum(axis=1)>5).sum()>35,'二维码区域缺失或异常')
    edges=None
    for u,v,names in zip(ys[-11:],ys[-10:],FIELDS):
        require(v-u>12,'表格行高异常')
        xs=lines(dark[u+2:v-2].mean(axis=0)>.90)
        require(len(xs)==2*len(names)+1,names[0]+'行边框不完整或版式不支持')
        if edges is None:
            edges=(xs[0],xs[-1])
        require(abs(xs[0]-edges[0])<=2 and abs(xs[-1]-edges[1])<=2,'左右边框不连续')
        for j,name in enumerate(names):
            left,right=xs[2*j+1:2*j+3]
            value=read(left,u,right,v)
            if name in ('价税合计','不含税价','税额'):
                value=value.replace('小写','').replace(',','')
            if result and value:
                require(dark[u+2:v-2,left+2:right-2].sum()>5,name+'疑似遮挡')
            cells[name]=value
    cells['开票人']=read(0,ys[-1],w*.5,h).replace('开票人:', '开票人')
    cells['备注']=read(w*.5,ys[-1],w,h)
    require(cells['开票人'].startswith('开票人') and cells['备注'].startswith('备注'),'页脚缺失或版式不支持')
    text.close()
    return cells,hashlib.sha256(image.tobytes()).digest()

def compare(a,b,r):
    diffs=[name for name in a if a[name]!=b[name]]
    require(not diffs,'原票与查验结果不一致：'+'、'.join(diffs))
    require(a['车架号']==r['vin'] and a['发票号码']==r['number'],'票号或车架号与清单不符')
    require(datetime.strptime(a['开票日期'],'%Y年%m月%d日').strftime('%Y%m%d')==r['date'],'开票日期不符')
    require(a['价税合计'].endswith(r['total']) and a['不含税价']==r['net'],'原票金额与清单不符')

def verify_pair(file,expected):
    with pdf.PdfDocument(file) as doc:
        require(len(doc)==2,'合并件页数不等于 2')
        for i,ref in enumerate(expected):
            require(inspect_page(doc[i],i==1)==ref,f'合并件第{i+1}页内容或画面有变化')

def merge(r,original,data,expected):
    target=OUTPUT/(r['vin']+'.pdf')
    if target.exists():
        try:
            verify_pair(target,expected)
        except Exception as e:
            raise ValueError('同名合并件冲突，已保留原文件：'+str(e)) from e
        return target
    writer=PdfWriter()
    writer.add_page(original)
    writer.add_page(PdfReader(io.BytesIO(data)).pages[0])
    with tempfile.NamedTemporaryFile(dir=OUTPUT,suffix='.part',delete=False) as tmp:
        temp=Path(tmp.name)
    try:
        writer.write(str(temp))
        verify_pair(temp,expected)
        # Publish only a validated file, never replace an existing user's PDF.
        if os.name=='nt':
            temp.rename(target)
        else:
            os.link(temp,target)
    finally:
        temp.unlink(missing_ok=True)
    return target

def audit(rows):
    OUTPUT.mkdir(exist_ok=True)
    current=source=reader=None
    try:
        for r in rows:
            if r.get('error') or not r.get('hash'):
                r['audit']=r.get('error') or r.get('status') or '待查验'
                continue
            try:
                if current!=r['file']:
                    if source: source.close()
                    current=source=None
                    raw=Path(r['file']).read_bytes()
                    reader=PdfReader(io.BytesIO(raw))
                    source=pdf.PdfDocument(raw)
                    current=r['file']
                index=r['page']-1
                original=inspect_page(source[index])
                data=(RESULT/(r['vin']+'.pdf')).read_bytes()
                require(hashlib.sha256(data).hexdigest()==r['hash'],'查验文件摘要不符')
                with pdf.PdfDocument(data) as result:
                    require(len(result)==1,'查验结果页数不等于 1')
                    checked=inspect_page(result[0],True)
                compare(original[0],checked[0],r)
                r['merged']=str(merge(r,reader.pages[index],data,(original,checked)))
                r['audit']='通过'
            except Exception as e:
                r['auditError']=r['audit']=str(e) or type(e).__name__
    finally:
        if source: source.close()
    return rows

if __name__=='__main__':
    sys.stdout.buffer.write(json.dumps(audit(json.load(sys.stdin.buffer))).encode())


