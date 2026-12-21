const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const folder='正式查验结果',log=path.join(folder,'进度.jsonl');
const dest=r=>path.join(folder,r.vin+'.pdf');
const key=r=>[r.number,r.vin,r.date,r.total].join('/');
const digest=data=>crypto.createHash('sha256').update(data).digest('hex');
function record(r,status,hash,source){
  const entry={id:key(r),status,hash,source,time:new Date().toLocaleString('sv-SE')};
  fs.appendFileSync(log,JSON.stringify(entry)+'\n',{flush:true});
  Object.assign(r,entry);
}
function prepare(rows,retry=false){
  fs.mkdirSync(folder,{recursive:true});
  const index=new Map();
  if(fs.existsSync(log))for(const line of fs.readFileSync(log,'utf8').split('\n')){
    if(!line)continue;
    try{const e=JSON.parse(line);index.set(e.id,e)}catch{console.warn('进度记录不完整，请核对归档文件')}
  }
  return rows.filter(r=>{
    if(r.error)return false;
    const old=index.get(key(r));
    if(old)Object.assign(r,old);
    if(fs.existsSync(dest(r))){
      if(!old?.hash||digest(fs.readFileSync(dest(r)))!==old.hash)r.error='同名 PDF 与记录不符，请核对';
      return false;
    }
    if(old?.hash){r.error='已归档文件缺失，请核对';return false}
    if(old?.status==='已提交，结果待核对')return retry;
    return retry?!!old:!old;
  });
}
function archive(r,data,source){
  if(!['官网下载','官网打印版'].includes(source))throw Error('缺少官方来源');
  if(data.subarray(0,5).toString()!=='%PDF-'||!data.subarray(-100).includes('%%EOF'))throw Error('PDF 不完整');
  fs.writeFileSync(dest(r),data,{flag:'wx',flush:true});
  record(r,'已归档',digest(data),source);
}
function issue(r){return r.auditError||r.error||r.status&&r.status!=='已归档'}
function manifest(rows){
  const table=[['原件','页码','发票号码','车架号','开票日期','价税合计','不含税价','归档状态','更新日期','结果文件','复核结论或异常原因','合并文件']];
  for(const r of rows)table.push([r.file,r.page,r.number&&'\t'+r.number,r.vin,r.date,r.total,r.net,r.error||r.source||r.status||'待查验',r.time,r.hash&&!r.error?dest(r):'',r.audit||r.auditError||r.error||r.status||'',r.merged||'']);
  for(const [file,list] of [['查验清单.csv',table],['异常清单.csv',table.filter((_,i)=>!i||issue(rows[i-1]))]]){
    const csv=list.map(line=>line.map(x=>'"'+String(x??'').replace(/^[=+@-]/,"'$&").replaceAll('"','""')+'"').join(',')).join('\r\n');
    try{fs.writeFileSync(file,'\ufeff'+csv)}catch{const alt=file.replace('.csv','-'+process.pid+'.csv');fs.writeFileSync(alt,'\ufeff'+csv);console.warn('文件占用，另存至',alt)}
  }
}
function manualNotice(rows){
  const missing=rows.filter(r=>r.needsManual);
  if(!missing.length)return '';
  return ['有 '+missing.length+' 项原票识别失败，请对照原件到官网手动补录查验。',
    ...missing.map(r=>r.file+(r.page?' 第 '+r.page+' 页':'')+'：'+r.error),
    '详情见本批次的异常清单.csv。重试异常不会处理未识别的原票。'].join('\n');
}
function remindManual(rows){
  const message=manualNotice(rows);
  if(!message)return;
  console.warn('\n【手动补录提醒】\n'+message);
  if(process.platform!=='win32'||!process.stdout.isTTY)return;
  try{
    execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
      "(New-Object -ComObject WScript.Shell).Popup($env:INVOICE_NOTICE,0,'发票查验 - 请手动补录',4144) | Out-Null"],
      {windowsHide:true,env:{...process.env,INVOICE_NOTICE:message.length>850?message.slice(0,800)+'…\n完整名单见异常清单.csv':message}});
  }catch{console.warn('弹窗未能显示，请查看上方补录名单。')}
}
function report(rows){
  if(!rows.length)return;
  try{execFileSync(process.execPath,[path.resolve(__dirname,'../../ledger/build.mjs')],{input:JSON.stringify(rows),stdio:['pipe','inherit','inherit']})}
  catch{console.warn('Excel 更新失败，请关闭台账后双击本批次的离线复核.cmd。进度与 CSV 独立保存。')}
}
function progress(rows,i,n,start,r,notice=''){
  const saved=rows.filter(x=>x.status==='已归档'&&!x.error).length;
  const bad=rows.filter(issue).length;
  const eta=i?'约 '+Math.ceil((Date.now()-start)*(n-i)/i/60000)+' 分钟':'估算中';
  return {title:'第 '+(i+1)+' / '+n+' 张　剩余 '+(n-i)+' 张',detail:'已归档 '+saved+'　待复核 '+bad+'　'+eta+'\n'+r.vin+'　¥'+r.total+(notice?'\n'+notice:'')};
}
module.exports={prepare,record,archive,manifest,report,progress,issue,manualNotice,remindManual};









