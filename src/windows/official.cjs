const fs=require('node:fs'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const python=path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe');
const site='https://inv-veri.chinatax.gov.cn/';
function validate(data,r,mode){
  if(data.subarray(0,5).toString()!=='%PDF-')throw Error('官网未返回 PDF');
  try{execFileSync(fs.existsSync(python)?python:'python',[path.join(__dirname,'check_pdf.py'),r.number,r.vin,mode],{input:data,stdio:['pipe','ignore','pipe']})}
  catch(e){throw Error('PDF 未通过查验信息、页数或票号及车架号文字校验。'+(e.stderr?.toString().trim().split('\n').at(-1)||''))}
}
async function capture(p,r){
  for(const frame of p.frames()){
    if(!frame.url().startsWith(site)&&frame.url()!=='about:blank')continue;
    const text=await frame.evaluate(()=>document.body?.innerText.replace(/\s/g,'')||'');
    if(!text.includes(r.number)||!text.includes(r.vin)||/正在查验|加载中/.test(text))continue;
    const actions=frame.locator('button:visible,a:visible,[role=button]:visible');
    for(const re of [/^\s*(?:下载查验结果(?:PDF)?|下载PDF|PDF下载|下载结果|下载)\s*$/i,/^\s*打\s*印(?:查验结果)?\s*$/]){
      const button=actions.filter({hasText:re});
      if(await button.count()===1)return {button:button.first(),frame};
    }
    const label=frame.getByText(/^\s*打\s*印\s*$/);
    if(await label.count()===1&&await label.isVisible())return {button:label,frame};
  }
}
// Capture the site's dedicated print document at the point it calls print().
// PrintJS creates a temporary same-origin iframe and may remove it immediately.
function installPrintBridge(){
  if(window.__invoiceWatching)return;
  window.__invoiceWatching=true;
  function hook(w){
    try{
      if(w.__invoiceHooked)return;
      w.__invoiceHooked=true;
      const native=w.print;
      w.print=function(){
        if(!w.top.__invoicePrinting)return native.call(w);
        const d=w.document;
        const root=d.documentElement.cloneNode(true);
        root.querySelectorAll('script,iframe,object,embed,base').forEach(x=>x.remove());
        root.querySelectorAll('*').forEach(el=>{
          for(const a of [...el.attributes])if(a.name.startsWith('on'))el.removeAttribute(a.name);
        });
        const base=d.createElement('base');base.href=d.baseURI;
        root.querySelector('head').prepend(base);
        const canvases=d.querySelectorAll('canvas');
        root.querySelectorAll('canvas').forEach((el,i)=>{
          const img=d.createElement('img');img.src=canvases[i].toDataURL();
          img.style.cssText=el.style.cssText;img.width=canvases[i].width;img.height=canvases[i].height;
          el.replaceWith(img);
        });
        w.top.__invoiceMarkup='<!doctype html>'+root.outerHTML;
      };
    }catch{}
  }
  hook(window);
  const observe=()=>document.querySelectorAll('iframe').forEach(el=>{
    hook(el.contentWindow);
    if(!el.__invoiceObserved){
      el.__invoiceObserved=true;
      el.addEventListener('load',()=>hook(el.contentWindow),true);
    }
  });
  new MutationObserver(observe).observe(document,{childList:true,subtree:true});
  observe();
}
async function printDocument(browser,html,r){
  const page=await browser.newPage({viewport:{width:1100,height:820},javaScriptEnabled:false});
  try{
    await page.route('**/*',route=>route.request().url().startsWith(site)?route.continue():route.abort());
    await page.emulateMedia({media:'print'});
    await page.setContent(html,{waitUntil:'load',timeout:12000});
    const size=await page.evaluate(async()=>{
      await document.fonts.ready;
      for(const img of document.images)if(img.getClientRects().length&&img.src)await img.decode();
      const rects=[...document.body.querySelectorAll('*')].map(e=>e.getBoundingClientRect()).filter(b=>b.width&&b.height);
      return {width:Math.max(document.body.scrollWidth,...rects.map(b=>b.right)),height:Math.max(document.body.scrollHeight,...rects.map(b=>b.bottom))};
    });
    const scale=Math.min(1,1060/size.width,730/size.height);
    if(scale<0.4)throw Error('官网打印版尺寸异常');
    const data=await page.pdf({format:'A4',landscape:true,scale,printBackground:true,margin:{top:'6mm',bottom:'6mm',left:'6mm',right:'6mm'}});
    validate(data,r,'print');
    return {data,source:'官网打印版'};
  }finally{await page.close()}
}
async function exportResult(action,r,printer){
  const p=action.frame.page(),ctx=p.context();
  let result,failed;
  const onDownload=async d=>{
    try{const file=await d.path();if(file)result=fs.readFileSync(file)}
    catch(e){failed=e}
  };
  const onResponse=async res=>{
    if(res.url().startsWith(site)&&res.status()===200&&res.headers()['content-type']?.includes('application/pdf')){
      try{result=await res.body()}catch{}
    }
  };
  const listen=tab=>tab.on('download',onDownload);
  ctx.pages().forEach(listen);ctx.on('page',listen);ctx.on('response',onResponse);
  try{
    for(const frame of p.frames())if(frame.url().startsWith(site)||frame.url()==='about:blank')await frame.evaluate(installPrintBridge);
    await p.evaluate(()=>{window.__invoicePrinting=true;window.__invoiceMarkup=null});
    await action.button.click({timeout:5000});
    for(let i=0;i<80;i++){
      await new Promise(resolve=>setTimeout(resolve,200));
      if(result){
        validate(result,r,'download');
        return {data:result,source:'官网下载'};
      }
      if(failed)throw failed;
      const html=await p.evaluate(()=>window.__invoiceMarkup);
      if(html)return await printDocument(printer,html,r);
    }
    throw Error('未收到官网下载文件或独立打印文档');
  }finally{
    await p.evaluate(()=>{window.__invoicePrinting=false;window.__invoiceMarkup=null}).catch(()=>{});
    ctx.off('page',listen);ctx.off('response',onResponse);
    ctx.pages().forEach(tab=>tab.off('download',onDownload));
  }
}
module.exports={installPrintBridge,capture,exportResult,validate,printDocument};

