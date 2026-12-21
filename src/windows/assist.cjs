const fs=require('node:fs');
const path=require('node:path');
const template=fs.readFileSync(path.join(__dirname,'../public/captcha-window.html'),'utf8');

async function assist(page,info={}){
  const frame=await page.evaluateHandle(html=>{
    const host=document.createElement('iframe');
    host.id='vehicle-assist';
    host.title='本地查验助手';
    host.style.cssText='position:fixed;right:12px;bottom:12px;width:360px;height:min(462px,95vh);border:1px solid #ced6df;border-radius:16px;background:white;z-index:999';
    host.srcdoc=html;
    document.body.append(host);
    return host;
  },template);
  try{
    const panel=await frame.asElement().contentFrame();
    await panel.locator('#captcha-input').waitFor({timeout:4000});
    await page.evaluate(({host,info})=>{
      const doc=host.contentDocument;
      const field=document.querySelector('.t-form-item__yzm input');
      const input=doc.querySelector('#captcha-input');
      const submit=doc.querySelector('#submit-btn');
      const prompt=doc.querySelector('p');
      const picture=doc.createElement('img');
      picture.style.cssText='display:block;width:240px;height:100px;margin:6px auto;object-fit:contain;cursor:pointer';
      picture.alt='请查看官网验证码';
      prompt.after(picture);
      doc.querySelector('style').textContent+='body{background:white}.panel{margin:0;padding:16px;box-shadow:none}input{box-sizing:border-box}p{margin:0;font-size:15px}h1{font-size:17px}';
      const title=doc.querySelector('h1');
      title.textContent=info.title||'按官网提示输入';
      const detail=doc.createElement('div');
      detail.textContent=info.detail||'';
      detail.style.cssText='color:#235d6c;font:14px/1.6 Microsoft YaHei;white-space:pre-line;margin-bottom:8px';
      title.after(detail);
      const keys=doc.createElement('div');
      keys.style.cssText='margin-top:12px;color:#53606f;font-size:13px;text-align:center';
      keys.innerText='F2 换图　F4 跳过　F8 暂停并退出';
      doc.querySelector('.panel').append(keys);
      doc.addEventListener('keydown',e=>{
        if(e.isComposing&&e.key==='Enter'){e.stopImmediatePropagation();return}
        if(!['F2','F4','F8'].includes(e.key))return;
        e.preventDefault();
        if(e.repeat||submit.disabled)return;
        if(e.key==='F2'){picture.click();input.focus();return}
        submit.disabled=true;
        host.dataset.command=e.key==='F4'?'s':'q';
      },true);
      input.style.textTransform='none';
      doc.querySelector('#cancel-btn').textContent='用官网填写';
      submit.textContent='回填并查验 ↵';
      const image=()=>[...document.images].find(i=>i.width===120&&i.height===50);
      let previous;
      function update(){
        const img=image();
        const tip=document.querySelector('.yzm-tips')?.innerText.trim()||'请查看官网提示';
        const key=(img?.src||'')+tip;
        if(key===previous)return;
        previous=key;
        input.value='';
        prompt.textContent=tip;
        if(img?.src)picture.src=img.src;
        else picture.removeAttribute('src');
      }
      update();
      const timer=setInterval(update,300);
      picture.onclick=()=>{image()?.click();input.focus()};
      function close(){clearInterval(timer);host.remove();field.focus()}
      if(!field)throw Error('缺少验证码框');
      host.contentWindow.electronAPI={
        cancelCaptcha:close,
        submitCaptcha(code){
          update();
          if(submit.disabled||!input.value.trim())return;
          const button=[...document.querySelectorAll('button')].find(b=>b.innerText.replace(/\s/g,'')==='查验');
          submit.disabled=true;
          const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
          setter.call(field,code);
          field.dispatchEvent(new Event('input',{bubbles:true}));
          field.dispatchEvent(new Event('change',{bubbles:true}));
          close();
          field.blur();
          setTimeout(()=>{
            if(button?.isConnected&&!button.disabled&&field.value===code)button.click();
            else document.documentElement.dataset.vehicleBlocked='1';
          },150);
        }
      };
      input.focus();
      if(doc.activeElement!==input)throw Error('输入框未聚焦');
    },{host:frame,info});
  }catch(e){
    await frame.evaluate(host=>host.remove()).catch(()=>{});
    console.warn('助手加载失败，请直接在官网输入。',e.message);
  }
}
module.exports={assist};


