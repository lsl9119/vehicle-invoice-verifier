const {runOne}=require('./verify');
const batch=require('./src/windows/batch.cjs');
const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const rl=require('node:readline/promises').createInterface({input:new (require('node:stream').PassThrough)(),output:process.stdout});
(async()=>{
 fs.mkdirSync('tmp',{recursive:true});
 const folder=fs.mkdtempSync('tmp/check-');
 process.chdir(folder);
 const rows=Array.from({length:500},(_,i)=>({file:'sample.pdf',page:i+1,vin:'TEST012345678'+String(i).padStart(4,'0'),number:'2652200000012345'+String(i).padStart(4,'0'),date:'20260325',total:'12345.00'}));
 const fresh=()=>JSON.parse(JSON.stringify(rows));
 const records=fresh();
 assert.equal(batch.prepare(records).length,500);
 const b=await chromium.launch({channel:'msedge'});
 try{
 const printer=await chromium.launch({channel:'msedge'});try{const p=await b.newPage();
 p.setDefaultTimeout(4000);await p.context().addInitScript(require('./src/windows/official.cjs').installPrintBridge);
 let state,r;
 await p.exposeFunction('vehicleSubmit',()=>{state.sent=Date.now();batch.record(r,'已提交，结果待核对')});
 await p.route('**/*',route=>route.fulfill({contentType:'text/html; charset=utf-8',body:`
  <div class="t-form__item">发票号码<input></div>
  <div class="t-form__item">开票日期<input></div>
  <div class="t-form__item">价税合计<input></div>
  <div class="t-form__item t-form-item__yzm">验证码<input id="code"></div>
  <button onclick="send()">查 验</button>
  <script>function printResult(){
    const frame=document.createElement('iframe');
    frame.srcdoc='<html><body></body></html>';
    frame.onload=()=>{frame.contentDocument.body.innerHTML='<section style="width:1000px;height:660px;border:1px solid #999"><h1>模拟查验结果</h1><p>查验时间 2026-12-16</p><p>发票号码 ${r.number}</p><p>车架号 ${r.vin}</p></section>';setTimeout(()=>{frame.contentWindow.print();frame.remove()},50)};
    document.body.append(frame)
  }
  function send(){
  const box=document.createElement('div');box.className='t-dialog';box.style='width:720px;height:360px';
  box.innerHTML=code.value==='bad'?'验证码错误<button onclick="this.parentNode.remove()">确定</button>':code.value==='none'?'查无此票':'查验时间 2026-12-16 模拟结果 ${r.number} ${r.vin}<button onclick="printResult()">打印</button>';
  document.body.append(box);
  }</script>`}));
 for(const [i,codes] of [['bad','good'],['good'],['none'],['F4'],['good'],['F8']].entries()){
   state={page:p,printer};r=records[i];
   const task=runOne(p,r,rl,batch.progress(records,i,500,Date.now()-1000,r),state);
   for(const code of codes){
     await p.waitForFunction(()=>document.activeElement?.id==='vehicle-assist'&&document.activeElement.contentDocument.activeElement.id==='captcha-input');
     if(code.startsWith('F'))await p.keyboard.press(code);
     else {await p.keyboard.type(code);await p.keyboard.press('Enter')}
   }
   assert.equal(await task,['ok','ok','error','error','ok','stop'][i]);
 }
 assert.equal(batch.prepare(fresh()).length,495);
 assert.equal(batch.prepare(fresh(),true).length,2);
 batch.manifest(records);
 fs.writeFileSync('rows.json',JSON.stringify(records));
 console.log('PASS',folder);
 }finally{await printer.close()}}finally{rl.close();await b.close()}
})();
