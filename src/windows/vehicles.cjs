const fs = require('node:fs'), path = require('node:path');
const {execFileSync} = require('node:child_process');
const {chromium} = require('playwright-core');
const {createInterface} = require('node:readline/promises');
const launchDir=process.cwd();
const project=path.resolve(__dirname,'../..');
process.chdir(project);
const {TaskQueue}=require('../lib/task-queue');
const {assist}=require('./assist.cjs');
const site = 'https://inv-veri.chinatax.gov.cn/fpcygzfw/national-invoice-check';
const python = path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe');
const batch=require('./batch.cjs');
async function fill(p,r) {
  await p.goto(site,{waitUntil:'domcontentloaded',timeout:45000});
  const fields=p.locator('.t-form__item:visible');
  const field=label=>fields.filter({hasText:label}).locator('input:visible');
  const number=field('发票号码'),date=field('开票日期'),total=field('价税合计');
  await number.waitFor({timeout:20000});
  if(new URL(p.url()).origin!==new URL(site).origin) throw Error('官网域名不符');
  await number.fill(r.number);
  await date.fill(r.date);
  await date.press('Tab');
  await total.fill(r.total,{timeout:8000});
  await field('验证码').focus();
  if(await number.inputValue()!==r.number || (await date.inputValue()).replace(/\D/g,'')!==r.date ||
     Number((await total.inputValue()).replaceAll(',',''))!==Number(r.total)) throw Error('填入后回读不符');
}
const {capture,exportResult}=require('./official.cjs');
async function waitForResult(ctx,r,rl,state={}){
  const controller=new AbortController();
  let cmd;
  const answer=rl.question('优先下载官网 PDF，若仅有打印则导出官网打印版。回车检查当前页，S 跳过，Q 退出 > ',{signal:controller.signal})
    .then(line=>{cmd=line.trim().toLowerCase()}).catch(()=>{cmd='q'});
  try{
    for(;;){
      await Promise.race([answer,new Promise(resolve=>setTimeout(resolve,350))]);
      if(state.fatal)throw state.fatal;
      const p=state.page;
      if(p?.isClosed())return 'q';
      if(p){
        const control=await p.evaluate(()=>document.querySelector('#vehicle-assist')?.dataset.command||
          (document.documentElement.dataset.vehicleBlocked?'blocked':'')).catch(()=>'');
        if(control)return control;
      }
      if(cmd==='q'||!ctx.pages().length)return 'q';
      if(cmd==='s')return 's';
      for(const tab of ctx.pages().reverse()){
        const shot=await capture(tab,r).catch(()=>null);
        if(cmd==='q'||cmd==='s')return cmd;
        if(shot)return shot;
      }
      if(state.sent&&p){
        const alert=p.locator('.t-dialog:visible,[role=alert]:visible,.t-message:visible,.t-form__controls-content .t-input__help:visible');
        const message=(await alert.allInnerTexts().catch(()=>[])).join('').replace(/\s/g,'');
        if(/验证码.{0,6}(错误|不正确|有误|不一致|失效|过期|无效)/.test(message))return 'wrong';
        const failure=message.match(/超过.{0,8}次数|查无此票|查无此发票|查验不一致|发票信息不一致|操作频繁|请求过于频繁|系统繁忙|查验次数已达上限/);
        if(failure)return {error:failure[0]};
        if(Date.now()-state.sent>45000)return {error:'结果超时或票面无法匹配'};
      }
      if(cmd!==undefined)return null;
    }
  }finally{controller.abort();await answer}
}
async function runOne(p,r,rl,info,state){
  await p.bringToFront();
  await fill(p,r);
  await p.evaluate(()=>{
    document.addEventListener('click',event=>{
      const btn=event.target.closest?.('button');
      if(btn?.innerText.replace(/\s/g,'')==='查验')window.vehicleSubmit();
    },true);
  });
  await assist(p,info);
  let mistakes=0;
  for(;;){
    const shot=await waitForResult(p.context(),r,rl,state);
    if(!shot)continue;
    if(shot.error?.startsWith('结果超时')){
      batch.record(r,shot.error);
      const cmd=await rl.question('未定位到打印或下载按钮。请保留结果页，回车重新检测，S 跳过，Q 退出 > ');
      if(cmd.trim().toLowerCase()==='q')return 'stop';
      if(cmd.trim().toLowerCase()==='s')return 'error';
      state.sent=Date.now();continue;
    }
    if(shot==='wrong'&&mistakes++<2){
      state.sent=0;
      batch.record(r,'验证码错误');
      const ok=p.locator('.t-dialog:visible').getByText(/^确\s*定$/).first();
      if(await ok.count())await ok.click({timeout:2500});
      await p.locator('.t-form-item__yzm input').fill('');
      await p.evaluate(()=>[...document.images].find(i=>i.width===120&&i.height===50)?.click());
      await p.waitForTimeout(500);
      await assist(p,{...info,detail:info.detail+'\n验证码未通过，请重新输入'});
      continue;
    }
    if(shot==='q')return 'stop';
    if(shot.button){
      try{
        const {data,source}=await exportResult(shot,r,state.printer||p.context().browser());
        batch.archive(r,data,source);
        console.log(source,r.vin);
        return 'ok';
      }catch(e){
        batch.record(r,'结果导出失败，请复核');
        console.warn('未归档，保留当前页面。',e.message);
        const cmd=await rl.question('可在官网手动打印。回车重试导出（不会重新查验），S 跳过，Q 退出 > ');
        if(cmd.trim().toLowerCase()==='q')return 'stop';
        if(cmd.trim().toLowerCase()==='s')return 'error';
        state.sent=Date.now();
        continue;
      }
    }
    const error=shot.error||({s:'手动跳过',wrong:'验证码连续错误',blocked:'官网按钮未就绪'})[shot];
    batch.record(r,error);
    return /频繁|系统繁忙/.test(error)?'stop':'error';
  }
}
async function main(){
  const args=process.argv.slice(2);
  const locations=args.filter(x=>!['--scan','--retry','--first','--audit','--new'].includes(x));
  if(locations.length>1)throw Error('请选择一个 PDF 或一个文件夹');
  const py=fs.existsSync(python)?python:'python';
  const input=locations.length?path.resolve(launchDir,locations[0]):path.join(project,'待查验发票');
  const {folder,new:created,rows}=JSON.parse(execFileSync(py,[path.join(project,'batch_workspace.py'),input,args.includes('--new')?'new':'resume'],{maxBuffer:64*1024*1024,stdio:['ignore','pipe','inherit']}));
  process.chdir(folder);
  console.log(created?'新建批次':'继续批次',folder);
  if(!rows.length)throw Error('输入目录没有 PDF，已保留上次的清单。');
  function finish(){
    console.log('正在核对原票、检查完整性并逐车合并，请勿关闭窗口。');
    if(args.includes('--audit')){
      for(const r of rows)if(!r.error&&!r.status)r.error='未找到已归档的查验结果';
    }
    try{
      const audited=JSON.parse(execFileSync(py,[path.join(project,'audit_merge.py')],{input:JSON.stringify(rows),maxBuffer:64*1024*1024}));
      for(const [i,r] of audited.entries())Object.assign(rows[i],r);
    }catch(e){
      for(const r of rows)if(r.hash&&!r.error)r.auditError=r.audit='复核未完成，请运行本批次的离线复核.cmd';
      console.error(e.message);process.exitCode=1;
    }
    batch.manifest(rows);
    console.log('复核通过并合并',rows.filter(r=>r.merged).length,'项，异常',rows.filter(batch.issue).length,'项，待查验',rows.filter(r=>!r.error&&!r.status).length,'项');
    batch.report(rows);
    batch.remindManual(rows);
  }
  const pending=batch.prepare(rows,process.argv.includes('--retry'));
  const todo=process.argv.includes('--first')?pending.slice(0,1):pending;
  batch.manifest(rows);
  console.log('扫描',rows.length,'项，本轮',todo.length,'项。识别失败的原票将在结束时单独提醒手动补录。');
  if(!todo.length||args.includes('--scan')||args.includes('--audit'))return finish();
  const browser=await chromium.launch({channel:'msedge',headless:false});
  let printer;
  const rl=createInterface({input:process.stdin,output:process.stdout});
  try{
    printer=await chromium.launch({channel:'msedge',headless:true});
    const ctx=await browser.newContext({viewport:null});
    ctx.setDefaultTimeout(8000);
    await ctx.addInitScript(require('./official.cjs').installPrintBridge);
    const p=await ctx.newPage();
    const queue=new TaskQueue(1);
    const start=Date.now();
    let current,failures=0;
    await p.exposeFunction('vehicleSubmit',()=>{
      if(!current||current.sent)return;
      current.sent=Date.now();
      try{batch.record(current.row,'已提交，结果待核对')}catch(e){current.fatal=e}
    });
    for(const [i,r] of todo.entries()){
      if(p.isClosed())break;
      const info=batch.progress(rows,i,todo.length,start,r);
      console.log(info.title,info.detail);
      current={row:r,page:p,printer};
      let result;
      try{
        result=await queue.add(String(i+1),()=>runOne(p,r,rl,info,current));
      }catch(e){
        console.warn(e.message.split('\n')[0]);
        if(p.isClosed())break;
        batch.record(r,current.sent?'提交后中断，请核对':'填表或加载失败');
        result='error';
      }finally{
        current=null;
        batch.manifest(rows);
        for(const tab of ctx.pages())if(tab!==p)await tab.close().catch(()=>{});
      }
      failures=result==='error'?failures+1:0;
      if(result==='stop'||failures>=3)break;
    }
  }finally{
    rl.close();await printer?.close().catch(()=>{});await browser.close().catch(()=>{});
    finish();
    console.log('已归档',rows.filter(r=>r.hash&&!r.error).length,'待复核',rows.filter(batch.issue).length,'未处理',rows.filter(r=>!r.status&&!r.error).length);
  }
}
module.exports={main,assist,fill,capture,exportResult,waitForResult,runOne};
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1});










