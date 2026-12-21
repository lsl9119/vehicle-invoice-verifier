const {chromium}=require('playwright-core');
const {fill,capture,exportResult}=require('./verify');
const assert=require('node:assert/strict');
const fs=require('node:fs');
(async()=>{
 const b=await chromium.launch({channel:'msedge'});
 try{
 const p=await b.newPage({deviceScaleFactor:1.6,viewport:{width:1440,height:1050}});
 const r={number:'26522000000123456789',date:'20260325',total:'12345.00',vin:'TEST1234567890123'};
 if(process.argv.includes('--form')){
   await fill(p,r);
   await require('./verify').assist(p);
   await p.waitForTimeout(1200);
   assert(await p.evaluate(()=>document.activeElement.id==='vehicle-assist'&&document.activeElement.contentDocument.activeElement.id==='captcha-input'));console.log(await p.frameLocator('#vehicle-assist').locator('img').evaluate(i=>[i.naturalWidth,i.naturalHeight,i.ownerDocument.body.scrollHeight]));
   await p.waitForTimeout(1200);
   console.log(await p.locator('input').evaluateAll(es=>es.map(e=>e.value)),await p.locator('.t-dialog:visible').allInnerTexts());
   return;
 }
 await p.setContent('<div class="t-form-item__yzm"><input></div><button onclick="window.count++">查 验</button>');
 await p.evaluate(()=>window.count=0);
 await require('./verify').assist(p);
 const field=p.frameLocator('#vehicle-assist').locator('input');
 await field.fill('TEST');
 await field.press('Enter');
 await p.waitForTimeout(400);
 assert.equal(await p.locator('input').inputValue(),'TEST');
 assert.equal(await p.evaluate(()=>window.count),1);
 await p.setContent('<input value="'+r.number+'"><input value="'+r.vin+'">');
 assert(!await capture(p,r));
 const {printDocument,validate}=require('./src/windows/official.cjs');
 const html='<div style="font-size:22px">查验结果 模拟文档 '+r.number+' '+r.vin+'</div>';
 const {data}=await printDocument(b,html,r);
 assert.throws(()=>validate(data,{...r,vin:'OTHER'},'print'));
 assert.throws(()=>validate(data,{...r,number:'00000000000000000000'},'download'));
 await p.setContent(html+'<a download="test.pdf" href="data:application/pdf;base64,'+data.toString('base64')+'">下载查验结果</a><button>打印</button>');
 const downloaded=await exportResult(await capture(p,r),r,b);
 assert.equal(downloaded.source,'官网下载');
 assert.deepEqual(downloaded.data,data);
 console.log('PASS 下载字节一致，拒绝错票和纯图片');
 }finally{await b.close()}
})();
