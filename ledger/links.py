import sys,json,zipfile,os
from urllib.parse import quote
from lxml import etree as ET
from pathlib import Path
rows=json.load(sys.stdin.buffer)
file=sys.argv[1]
with zipfile.ZipFile(file) as z:
    parts={n:z.read(n) for n in z.namelist()}
name="xl/worksheets/sheet1.xml"
rel="xl/worksheets/_rels/sheet1.xml.rels"
root=ET.fromstring(parts[name])
tag=lambda n:ET.QName(root).namespace.join(['{','}'])+n
rns='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
pns='http://schemas.openxmlformats.org/package/2006/relationships'
rels=ET.fromstring(parts[rel]) if rel in parts else ET.Element('{%s}Relationships'%pns,nsmap={None:pns})
links=ET.Element(tag('hyperlinks'))
for i,r in enumerate(rows,6):
    targets={}
    if r.get('hash') and not r.get('error'):
        targets['E']=Path('正式查验结果',r['vin']+'.pdf')
    if r.get('merged'):
        targets['M']=Path(r['merged'])
    for column,file_path in targets.items():
        rid='pdf'+column+str(i)
        dest=file_path.resolve(strict=True)
        ET.SubElement(links,tag('hyperlink'),{'ref':column+str(i),'{%s}id'%rns:rid})
        ET.SubElement(rels,'{%s}Relationship'%pns,Id=rid,Type=rns+'/hyperlink',Target=quote(dest.relative_to(Path.cwd().resolve()).as_posix()),TargetMode='External')
if len(links):
    pos=next((i for i,x in enumerate(root) if ET.QName(x).localname in ('printOptions','pageMargins','pageSetup','headerFooter','drawing','tableParts','extLst')),len(root))
    root.insert(pos,links)
    parts[rel]=ET.tostring(rels,encoding='utf-8')
view=root.find('.//'+tag('sheetView'))
if view is None:
    views=ET.Element(tag('sheetViews'))
    root.insert(root.index(root.find(tag('sheetData'))),views)
    view=ET.SubElement(views,tag('sheetView'),workbookViewId='0')
for child in list(view):
    if ET.QName(child).localname in ['pane','selection']:view.remove(child)
ET.SubElement(view,tag('pane'),xSplit='2',ySplit='5',topLeftCell='C6',activePane='bottomRight',state='frozen')
ET.SubElement(view,tag('selection'),pane='bottomRight',activeCell='C6',sqref='C6')
parts[name]=ET.tostring(root,encoding='utf-8')
with zipfile.ZipFile(file,'w',zipfile.ZIP_DEFLATED) as z:
    for n,b in parts.items():z.writestr(n,b)






