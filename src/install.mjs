// Don't infer installation from a click, a dismissed prompt or a previous
// visit. In particular an iOS home-screen app may have its own save storage.
export function bindInstall(){
  const button=document.getElementById('installApp'),note=document.getElementById('installNote');
  const web=!!document.querySelector('link[rel="manifest"]');
  const embedded=window.self!==window.top;
  const canInstall=web && !embedded && window.isSecureContext && /^https?:$/.test(location.protocol);
  const apple=/iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1);
  const display=matchMedia('(display-mode: standalone)');
  const standalone=()=>display.matches || navigator.standalone===true;
  const manual=apple
    ? '在 Safari 点「分享」→「添加到主屏幕」。如有「作为网页 App 打开」，请开启后再添加。'
    : '在浏览器菜单中选择「安装应用」或「添加到主屏幕」。没有此选项时可继续在网页中游玩。';
  const reminder='启动需联网。换入口前请先导出存档备份。';
  let promptEvent=null,busy=false,installed=false;

  function tell(message){
    document.getElementById('installHelp').hidden=true;
    note.textContent=message;
    note.hidden=false;
    if(note.getClientRects().length)note.scrollIntoView({block:'nearest'});
  }
  function sync(){
    const running=standalone();
    button.disabled=running || installed || busy;
    button.textContent=running?'已从主屏幕启动':installed?'已安装':busy?'等待确认…':
      !canInstall||apple?'查看添加方法':'安装到主屏幕';
    if(running || installed)promptEvent=null;
  }
  if(canInstall){
    display.addEventListener?.('change',sync);
    window.addEventListener('beforeinstallprompt',event=>{
      if(standalone() || installed || typeof event.prompt!=='function')return;
      event.preventDefault();
      promptEvent=event;
    });
    window.addEventListener('appinstalled',()=>{
      installed=true;
      sync();
      tell('已安装 ASTRA。'+reminder);
    });
  }
  if(!canInstall)document.getElementById('installHelp').textContent=embedded?
    '请从浏览器单独打开在线版，查看主屏幕安装选项。':
    !web?'离线单页可直接游玩。要添加到主屏幕，请使用在线版。':
    '添加到主屏幕需要安全连接。请通过 HTTPS 打开在线版。';
  sync();
  button.addEventListener('click',async()=>{
    if(standalone() || installed || busy)return;
    if(embedded)return tell('请在浏览器中单独打开 ASTRA 在线版，再添加到主屏幕。');
    if(!web || location.protocol==='file:')return tell('此版本无法安装。请在浏览器打开 ASTRA 在线版。');
    if(!canInstall)return tell('安装需要安全连接，请使用 HTTPS 打开在线版。');
    const event=promptEvent;
    if(!event && (apple || typeof navigator.install!=='function'))return tell(manual+reminder);
    // Prompt events are single-use. Consume one only inside a player gesture.
    promptEvent=null;
    busy=true;
    sync();
    try{
      if(event){
        const response=await event.prompt();
        const choice=await (event.userChoice??response);
        if(!installed)tell(choice?.outcome==='accepted'
          ? '已确认安装，请在主屏幕查看。'+reminder
          : '已取消安装。'+manual+reminder);
      }else{
        await navigator.install({manifestId:new URL('./',document.baseURI).href});
        if(!installed)tell('请在主屏幕查看 ASTRA。'+reminder);
      }
    }catch{
      if(!installed)tell('未能打开安装提示。'+manual+reminder);
    }finally{
      busy=false;
      sync();
    }
  });
}
