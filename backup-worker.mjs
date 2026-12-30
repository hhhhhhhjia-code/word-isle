// Both installations have independent buckets. The platform supplies the
// signed-in identity, never an account identifier from the page.
const limit = 16*1024*1024;
const noStore = {'cache-control':'private, no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'};
const json=(obj,status=200)=>Response.json(obj,{status,headers:noStore});
function summary(obj){
  if(obj?.app!=="wordisle1"||!Array.isArray(obj.extras)||!obj.recs||typeof obj.recs!=="object"||Array.isArray(obj.recs))throw Error();
  const entries=Object.entries(obj.recs);
  if(entries.some(([k,v])=>!/^[-\w]+:\d+$/.test(k)||!Number.isFinite(v?.updated))||
     obj.extras.some(b=>!/^u\d+$/.test(b?.id)||!Array.isArray(b.words)||!b.words.length))throw Error();
  return {learned:entries.filter(([,v])=>v.cards).length,records:entries.length,
          favorites:entries.filter(([,v])=>v.fav).length,decks:obj.extras.length};
}
async function route(request,env){
  const url=new URL(request.url);
  const user=request.headers.get('oai-authenticated-user-id');
  if(!user)return json({error:'请先登录 ChatGPT'},401);
  if(request.headers.get('x-word-isle')!=='1')return json({error:'请从词屿打开云备份'},403);
  if(request.method!=='GET'&&request.headers.get('origin')!==url.origin)return json({error:'请求来源不匹配'},403);
  if(url.pathname==='/api/backups/sync' && request.headers.get('x-isle-account')!==await accountTag(user))
    return json({error:'LOGIN'},403);
  const prefix='v1/'+encodeURIComponent(user)+'/';
  const bucket=env.BUCKET;
  if (url.pathname==='/api/backups/sync')return liveSync(request,bucket,user,url);
  const list=async()=> {
    const result=await bucket.list({prefix,include:['customMetadata'],limit:100});
    return result.objects.sort((a,b)=>b.uploaded-a.uploaded||b.key.localeCompare(a.key));
  };
  const describe=o=>({id:o.key.slice(prefix.length),time:+o.uploaded,bytes:o.size,...JSON.parse(o.customMetadata.summary)});
  if(url.pathname==='/api/backups'){
    if(request.method==='GET')return json({items:(await list()).map(describe)});
    if(request.method!=='POST')return json({},405);
    if(!request.headers.get('content-type')?.startsWith('application/json'))return json({},415);
    if(+request.headers.get('content-length')>limit)return json({error:'单份备份上限为 16 MB'},413);
    let raw='',stats;
    try{
      const reader=request.body.getReader(),decoder=new TextDecoder();let bytes=0;
      while(true){
        const {done,value}=await reader.read();if(done)break;
        bytes+=value.length;
        if(bytes>limit){await reader.cancel();return json({error:'单份备份上限为 16 MB'},413)}
        raw+=decoder.decode(value,{stream:true});
      }
      raw+=decoder.decode();stats=summary(JSON.parse(raw));
    }catch{return json({error:'这份文件不是有效的词屿备份'},400)}
    if(!stats.records&&!stats.decks)return json({error:'还没有学习数据，已有备份保持不变'},422);
    const key=prefix+crypto.randomUUID();
    const obj=await bucket.put(key,raw,{customMetadata:{summary:JSON.stringify(stats)}});
    // Check the stored object before rotating any previous versions.
    const copy=await bucket.get(key);
    if(!copy||await copy.text()!==raw)return json({error:'云端校验未通过，请稍后重试'},503);
    const expired=(await list()).slice(5).map(o=>o.key).filter(k=>k!==key);
    if(expired.length)await bucket.delete(expired);
    return json({item:describe(obj),verified:true},201);
  }
  const id=url.pathname.match(/^\/api\/backups\/([a-f0-9-]{36})$/)?.[1];
  if(!id)return json({},404);
  if(request.method==='DELETE'){await bucket.delete(prefix+id);return json({ok:true})}
  if(request.method!=='GET')return json({},405);
  const obj=await bucket.get(prefix+id);
  if(!obj)return json({error:'备份已不存在，请刷新列表'},404);
  return new Response(obj.body,{headers:{...noStore,'content-type':'application/json; charset=utf-8','content-disposition':'attachment; filename="wordisle.json"'}});
}
async function api(request,env){
  try{return await route(request,env)}catch{return json({error:'暂时无法连接备份存储，请稍后重试'},503)}
}
// The live record has its own namespace. Automatic writes never rotate manual backups.
async function liveSync(request, bucket, user, url) {
  const key='sync/v1/'+encodeURIComponent(user);
  if(request.method==='GET'){
    const version=url.searchParams.get('v');
    const obj=await bucket.get(key,version ? {onlyIf:{etagDoesNotMatch:version}} : {});
    if(!obj)return json({version:'',data:null});
    if(!obj.body || obj.etag===version)return json({version:obj.etag,unchanged:true});
    return json({version:obj.etag,data:JSON.parse(await obj.text())});
  }
  if(request.method!=='POST')return json({},405);
  if(!request.headers.get('content-type')?.startsWith('application/json'))return json({},415);
  if (+request.headers.get('content-length')>limit)return json({error:'超过 16 MB'},413);
  const payload=await request.text();
  if(new TextEncoder().encode(payload).length>limit)return json({error:'超过 16 MB'},413);
  let data,base;
  try{
    ({data,base}=JSON.parse(payload));
    const counts=summary(data);
    if(typeof base!=='string'||(base&&!/^[0-9a-f-]{1,100}$/i.test(base)))throw Error();
    if(!counts.records&&!counts.decks&&!data.resume?.at&&!Object.keys(data.removed||{}).length)throw Error();
  }catch{return json({error:'无有效进度'},422)}
  const obj=await bucket.put(key,JSON.stringify(data),{
    onlyIf:base?{etagMatches:base}:new Headers({'If-None-Match':'*'})
  });
  return json(obj?{version:obj.etag}:{conflict:true});
}

// Bind a live window to the account that approved it. Authentication still
// comes exclusively from the host, even when an account tag is supplied.
async function accountTag(user) {
  const bytes=new TextEncoder().encode('word-isle-public-v1/'+user);
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
}

const loginPage="<!doctype html><html lang=\"zh-CN\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\n<title>词屿 · 云端备份</title>\n<style>\n*{box-sizing:border-box}body{background:#f7f7f5;color:#181816;font:500 16px/1.6 system-ui,sans-serif;margin:0}\nmain{max-width:570px;margin:5vh auto;padding:22px}header{display:flex;align-items:center;gap:10px}header strong{background:#ffdc42;font:900 26px/38px system-ui;text-align:center;width:38px;border-radius:10px}\na{color:inherit}h1{font-size:clamp(34px,6vw,48px);letter-spacing:-.045em;line-height:1.2;margin:36px 0 18px}h2{font-size:20px;margin:30px 0 8px}\np{color:#525450;margin:10px 0 18px}section{padding:22px;background:#dae7d3;border-radius:18px}\nbutton,.pill{cursor:pointer;font:700 15px system-ui;display:inline-flex;text-decoration:none;padding:0 18px;align-items:center;border-radius:36px;background:#181816;color:white;min-height:46px;border:0;margin:5px 8px 5px 0}\nbutton.alt{background:transparent;border:1px solid #bbb;color:#222}button:disabled{opacity:.45}\narticle{padding:14px 0;border-top:1px solid #d2d3cf}small{display:block;color:#545550;font-size:14px;overflow-wrap:anywhere}\n#status{font-weight:650;margin:0 0 12px}header a{margin-left:auto;font-size:14px}details{margin:22px 0}summary{cursor:pointer}input{max-width:100%}\n</style>\n<main><header><strong>W</strong><b>词屿 · 公开版</b></header><h1>云端备份</h1>\n<section><b>换台设备，接着学。</b><p>登录后可以备份自选词库、收藏和复习记录。换设备时，请使用同一账号。</p><a class=\"pill\" target=\"_top\" href=\"/signin-with-chatgpt?return_to=%2F\">使用 ChatGPT 登录</a></section></main></html>\n",managerPage="<!doctype html><html lang=\"zh-CN\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\n<title>词屿 · 云端备份</title>\n<style>\n*{box-sizing:border-box}body{background:#f7f7f5;color:#181816;font:500 16px/1.6 system-ui,sans-serif;margin:0}\nmain{max-width:570px;margin:5vh auto;padding:22px}header{display:flex;align-items:center;gap:10px}header strong{background:#ffdc42;font:900 26px/38px system-ui;text-align:center;width:38px;border-radius:10px}\na{color:inherit}h1{font-size:clamp(34px,6vw,48px);letter-spacing:-.045em;line-height:1.2;margin:36px 0 18px}h2{font-size:20px;margin:30px 0 8px}\np{color:#525450;margin:10px 0 18px}section{padding:22px;background:#dae7d3;border-radius:18px}\nbutton,.pill{cursor:pointer;font:700 15px system-ui;display:inline-flex;text-decoration:none;padding:0 18px;align-items:center;border-radius:36px;background:#181816;color:white;min-height:46px;border:0;margin:5px 8px 5px 0}\nbutton.alt{background:transparent;border:1px solid #bbb;color:#222}button:disabled{opacity:.45}\narticle{padding:14px 0;border-top:1px solid #d2d3cf}small{display:block;color:#545550;font-size:14px;overflow-wrap:anywhere}\n#status{font-weight:650;margin:0 0 12px}header a{margin-left:auto;font-size:14px}details{margin:22px 0}summary{cursor:pointer}input{max-width:100%}\n</style>\n<main><header><strong>W</strong><b>词屿 · 公开版</b><a target=\"_top\" href=\"/signout-with-chatgpt?return_to=%2F\">退出登录</a></header><h1>云端备份</h1>\n<small id=\"who\" data-account=\"ACCOUNTTAG\">USERLABEL</small><section><div role=\"status\" id=\"status\">从词屿的学习设置打开此页，即可连接本机。</div><div id=\"local\"></div><button id=\"save\" hidden style=\"display:none\">立即备份</button><button id=\"sync\" hidden style=\"display:none\">开启同步</button><p id=\"syncHelp\" hidden>开启后将双向合并本机和上方账号的进度、收藏与自选词库。同步期间请保留此窗口。共享电脑请仅使用手动备份。</p></section><p>手动备份单独保留最近 5 份，每份最多 16 MB。可恢复自选词库、学习记录和收藏。备份不会出现在 GitHub 仓库。</p><h2>历史备份</h2><div id=\"history\"></div><details><summary>没有连接上词屿？</summary><p>登录后请回到原页面，再点一次「连接云端」。若浏览器限制了新窗口，可从词屿导出 JSON 后在此上传，或下载历史备份并在词屿中导入。</p><input id=\"file\" type=\"file\" accept=\".json\"><p><a href=\"https://hhhhhhhjia-code.github.io/word-isle/\">打开词屿公开版</a></p></details><script>const originApp=\"https://hhhhhhhjia-code.github.io\";\nconst $=s=>document.querySelector(s);\nconst statusText=t=>$(\"#status\").textContent=t;\nconst date=n=>new Date(n).toLocaleString('zh-CN',{hour12:false});\nconst stats=o=>o.learned+' 个已学词 · '+o.favorites+' 个收藏 · '+o.decks+' 本自选词库';\nlet connected=false,busy=false,sharing=false;\nconst send=(kind,value)=>window.opener?.postMessage({kind,value},originApp);\nasync function request(path='',method='GET',body){\n  const r=await fetch('/api/backups'+path,{method,headers:{'X-Word-Isle':'1','Content-Type':'application/json'},body,cache:'no-store'});\n  if(!r.ok)throw Error((await r.json()).error||'操作失败，请稍后再试');\n  return r;\n}\nasync function task(fn){\n  if(busy)return;\n  busy=true;document.querySelectorAll('button').forEach(b=>b.disabled=true);\n  try{await fn()}catch(e){statusText(e.message||'请检查网络后重试')}\n  finally{busy=false;document.querySelectorAll('button').forEach(b=>b.disabled=false)}\n}\nasync function refresh(){\n  const {items}=await (await request()).json();\n  $('#history').replaceChildren();\n  if(!items.length)$('#history').textContent='还没有云端备份。';\n  for(const item of items){\n    const row=document.createElement('article'),title=document.createElement('b'),small=document.createElement('small');\n    title.textContent=date(item.time);small.textContent=stats(item);\n    row.append(title,small);\n    function action(label,fn){\n      const b=document.createElement('button');b.className='alt';b.textContent=label;b.onclick=()=>task(fn);row.append(b);\n    }\n    if(connected)action('恢复到词屿',async()=>{\n      if(!window.opener||window.opener.closed)throw Error('原页面已关闭，请回到词屿重新连接。');\n      const raw=await (await request('/'+item.id)).text();\n      send('preview',{raw,time:item.time});statusText('请回到词屿，核对后确认合并。');\n    });\n    action('下载',async()=>{\n      const file=await (await request('/'+item.id)).blob(),a=document.createElement('a');\n      a.href=URL.createObjectURL(file);a.download='wordisle-'+item.time+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);\n    });\n    action('删除',async()=>{\n      if(!confirm('删除 '+date(item.time)+' 的云端备份？本机进度不变。'))return;\n      await request('/'+item.id,'DELETE');statusText('已删除这份备份');await refresh();\n    });\n    $('#history').append(row);\n  }\n}\nasync function upload(raw){\n  statusText('正在备份并核对数据…');\n  const {item,verified}=await (await request('','POST',raw)).json();\n  if(!verified)throw Error('尚未核实备份结果');\n  statusText('备份已通过校验 · '+date(item.time));if(connected)send('saved',item);\n  await refresh();\n}\nlet awaiting=false;\n$('#save').onclick=()=>{\n  if(!window.opener||window.opener.closed)return statusText('请回到词屿重新连接');\n  awaiting=true;send('request');\n};\n$('#file').onchange=e=>task(async()=>{\n  let f=e.target.files[0];if(!f)return;e.target.value='';\n  if(f.size>16*1024*1024)throw Error('单份备份上限为 16 MB');\n  if(confirm('将这份文件保存到当前账号？'))await upload(await f.text());\n});\naddEventListener('message',e=>{\n  if(!window.opener||e.source!==window.opener||e.origin!==originApp)return;\n  const {kind,value}=e.data||{};\n  if(kind==='connect'&&!connected){\n    connected=true;\n    $('#local').textContent='本机 · '+stats(value);\n    $('#save').hidden=false;$('#save').style.display='inline-flex';\n    $('#sync').hidden=false;$('#sync').style.display='inline-flex';$('#syncHelp').hidden=false;\n    statusText('已连接词屿');task(refresh);\n  }\n  if(kind==='sync' && sharing && connected)relay(value);\n  if(kind==='sync-stop' && sharing)setSharing(false);\n  if(kind==='snapshot'&&awaiting){awaiting=false;task(()=>upload(value))}\n  if(kind==='merged')statusText('已恢复到词屿。可以关闭此页。');\n});\nif(window.opener)send('ready');\nif(!window.opener)task(refresh);\nelse setTimeout(()=>{if(!connected)task(refresh)},1200);\n\nfunction setSharing(enable){\n  sharing=enable;\n  $('#sync').textContent=enable?'暂停同步':'开启同步';\n  statusText(enable?'已允许同步，请回到词屿查看进度。':'同步已暂停');\n  send(enable?'sync-start':'sync-stop');\n}\n$('#sync').onclick=()=>setSharing(!sharing);\naddEventListener('pagehide',()=>{if(sharing)setSharing(false)});\nasync function relay(value){\n  if(!value || !/^\\/sync(?:\\?v=[a-f0-9-]{1,100})?$/.test(value.path) ||\n     typeof value.raw!=='string'||typeof value.id!=='string')return;\n  const {path,raw,id}=value;\n  try {\n    const response=await fetch('/api/backups'+path,{\n      method:raw?'POST':'GET',body:raw||undefined,cache:'no-store',redirect:'error',\n      headers:{'X-Word-Isle':'1','Content-Type':'application/json','X-Isle-Account':$('#who').dataset.account}\n    });\n    if(!response.ok)throw Error([401,403].includes(response.status)?'LOGIN':'network');\n    const body=await response.text();\n    if(sharing)send('sync-result',{id,body});\n  }catch(err){\n    if(sharing)send('sync-result',{id,error:err.message});\n    if(err.message==='LOGIN')setSharing(false);\n  }\n}\n</script></main></html>\n";
export default {async fetch(request,env){
  const path=new URL(request.url).pathname;
  if(path.startsWith('/api/'))return api(request,env);
  if(path!=='/'&&path!=='/mac.html')return new Response('Not found',{status:404});
  const account=request.headers.get('oai-authenticated-user-id');
  const label=(request.headers.get('oai-authenticated-user-email')||'已登录').replace(/[<>&"']/g,'');
  const mac=path==='/mac.html';
  const tag=account?await accountTag(account):'';
  const page=mac?(account?'<meta name="isle-account" content="'+tag+'"><p>已连接词屿</p>':loginPage.replace('return_to=%2F','return_to=%2Fmac.html')):
    (account?managerPage.replace('ACCOUNTTAG',tag).replace('USERLABEL',()=>label):loginPage);
  return new Response(page,{status:mac&&!account?401:200,headers:{...noStore,'Content-Type':'text/html; charset=utf-8','X-Frame-Options':'DENY','Content-Security-Policy':"default-src 'none'; connect-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"}});
}};
