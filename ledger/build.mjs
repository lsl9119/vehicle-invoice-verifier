import fs from 'node:fs';
import {Workbook,SpreadsheetFile} from '@oai/artifact-tool';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
const rows=JSON.parse(fs.readFileSync(0,'utf8'));
const wb=Workbook.create(), sh=wb.worksheets.add('查验明细'), last=rows.length+5;
const R=a=>sh.getRange(a);
sh.showGridLines=false;
R('A1').format.columnWidth=2.83203125;
const font={name:'Helvetica Neue',size:10,color:'#20384A'};
R('B2:M'+last).format.font=font;
R('B2').values=[['机动车发票查验台账']];
R('B2:M2').format={font:{...font,size:14,bold:true},rowHeight:23,borders:{bottom:{style:'thin',color:'#93B7C1'}}};
R('B3').values=[['查验明细']];
R('C3').values=[['复核通过后可打开合并件。第 1 页为发票，第 2 页为官网查验结果。']];
R('B5:M5').values=[['车架号','发票号码','归档状态','结果文件','开票日期','价税合计（元）','不含税价（元）','原件','页码','处理时间','复核结论或异常原因','合并件']];
const data=rows.map(r=>[r.vin??null,r.number??null,r.error||r.source||r.status||'待查验',r.hash&&!r.error?'打开 PDF':null,
 r.date?Date.UTC(+r.date.slice(0,4),+r.date.slice(4,6)-1,+r.date.slice(-2))/86400000+25569:null,
 r.total?+r.total:null,r.net?+r.net:null,r.file,r.page??null,r.time??null,r.audit||r.error||r.status||"待查验",r.merged?"打开合并件":null]);
R('B6:M'+last).values=data;
R('C6:C'+last).setNumberFormat('@');
R('F6:F'+last).setNumberFormat('yyyy-mm-dd');
R('G6:H'+last).setNumberFormat('#,##0.00');
R('E6:E'+last).format.font={...font,color:'#006F8C',underline:'single'};
R('D6:D'+last).conditionalFormats.addCustom('=AND(D6<>"官网下载",D6<>"官网打印版",D6<>"待查验")',{fill:'#FFE6D8',font:{color:'#932D19',bold:true}});
R('M6:M'+last).format.font={...font,color:'#006F8C',underline:'single'};
R('L6:L'+last).conditionalFormats.addCustom('=AND(L6<>"通过",L6<>"待查验")',{fill:'#FFE6D8',font:{color:'#932D19',bold:true}});
const table=sh.tables.add('B5:M'+last,true,'VehicleRecords');
table.style='TableStyleLight1';
R('B5:M5').format={fill:'#F2F2F2',font:{...font,bold:true},horizontalAlignment:'center'};
[26,27,36,16,16,19,19,38,10,24,38,18].forEach((w,i)=>sh.getCell(4,i+1).format.columnWidth=w);
R('B5:M'+last).format.rowHeight=14;
for(let i=0;i<data.length;i++)if(data[i][2].length>17||data[i][7].length>19||data[i][10].length>18){
 const line=R('B'+(i+6)+':M'+(i+6));line.format.wrapText=true;line.format.autofitRows();
}
sh.freezePanes.freezeRows(5);
wb.recalculate();
if(process.env.REVIEW_LEDGER){
 console.log((await wb.inspect({kind:'region',sheetId:sh.name,range:'B5:M7',maxChars:500})).ndjson);
 console.log((await wb.inspect({kind:'match',searchTerm:'#REF!|#VALUE!|#DIV/0!',options:{useRegex:true}})).ndjson);
 fs.writeFileSync(path.resolve(import.meta.dirname,'../tmp/ledger.png'),new Uint8Array(await (await wb.render({sheetName:sh.name,range:'A1:M10',scale:1})).arrayBuffer()));
}
const dir=process.cwd();
fs.mkdirSync(dir,{recursive:true});
const scratch=path.resolve(import.meta.dirname,'../tmp');
fs.mkdirSync(scratch,{recursive:true});const temp=path.join(scratch,'台账-'+process.pid+'.xlsx');
await (await SpreadsheetFile.exportXlsx(wb)).save(temp);
const py=path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe');
execFileSync(py,[path.join(import.meta.dirname,'links.py'),temp],{input:JSON.stringify(rows)});
const fmt=process.env.USERPROFILE+'/.codex/plugins/cache/openai-primary-runtime/spreadsheets/26.1215.10338/skills/spreadsheets/container_tools/set_default_font.py';
if(fs.existsSync(fmt))execFileSync(py,[path.join(import.meta.dirname,'format.py'),fmt,temp,'--middle','--print-output','查验明细']);
const file=path.join(dir,'查验台账.xlsx');
try{fs.renameSync(temp,file);console.log(file)}catch{const alt=path.join(dir,'查验台账-'+Date.now()+'.xlsx');fs.renameSync(temp,alt);console.warn('台账被占用，另存至',alt)}
