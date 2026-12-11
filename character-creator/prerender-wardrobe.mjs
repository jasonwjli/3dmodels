import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import fs from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {preview} from 'vite';

const root = fileURLToPath(new URL('.',import.meta.url));
const output = new URL('./public/wardrobe/',import.meta.url);
const browserProfile = await fs.mkdtemp(fileURLToPath(new URL('./.texture-cache/thumbnail-browser-',import.meta.url)));
const executable = process.env.CHROMIUM_PATH ?? (process.platform==='win32'
  ? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' : 'chromium');
const server=await preview({root,preview:{host:'127.0.0.1',port:0}});
const browser=spawn(executable,[
  '--headless=new','--no-first-run','--no-default-browser-check','--disable-extensions','--remote-debugging-port=0',
  '--enable-unsafe-swiftshader','--use-angle=swiftshader','--in-process-gpu','--window-size=1600,1100',
  '--user-data-dir='+browserProfile,'about:blank',
],{windowsHide:true});
let socket;

async function connect(){
  const endpoint=await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('Chromium debugging endpoint timed out')),20000);
    browser.once('error',error=>{clearTimeout(timer);reject(error);});
    browser.stderr.on('data',buffer=>{
      const match=buffer.toString().match(/DevTools listening on (ws:\/\/\S+)/);
      if(match){clearTimeout(timer);resolve(new URL(match[1]));}
    });
  });
  const tabs=await fetch('http://'+endpoint.host+'/json/list',{signal:AbortSignal.timeout(10000)}).then(response=>response.json());
  const page=tabs.find(tab=>tab.type==='page'&&tab.url==='about:blank');
  if(!page)throw Error('Chromium did not open the preview tab');
  socket=new WebSocket(page.webSocketDebuggerUrl);
  await once(socket,'open',{signal:AbortSignal.timeout(10000)});
}

let sequence=0;
const pending=new Map();
const exceptions=[];
function send(method,params={}){
  const id=++sequence;
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{
      pending.delete(id);
      reject(Error('Chromium command timed out: '+method));
    },15000);
    pending.set(id,{resolve,reject,timer});
    socket.send(JSON.stringify({id,method,params}));
  });
}
async function evaluate(expression){
  const result=await send('Runtime.evaluate',{expression,returnByValue:true});
  if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description??result.exceptionDetails.text);
  return result.result.value;
}
async function waitFor(expression,label){
  const deadline=Date.now()+60000;
  while(Date.now()<deadline){
    try{
      const value=await evaluate(expression);
      if(value)return value;
    }catch(error){
      if(!/context|navigation/i.test(error.message))throw error;
    }
    await delay(125);
  }
  throw Error('Timed out waiting for '+label+' '+JSON.stringify(exceptions.slice(-3)));
}

try{
  await connect();
  socket.addEventListener('message',event=>{
    const message=JSON.parse(event.data);
    if(message.method==='Runtime.exceptionThrown')exceptions.push(message.params.exceptionDetails.text);
    if(!pending.has(message.id))return;
    const {resolve,reject,timer}=pending.get(message.id);
    clearTimeout(timer);
    pending.delete(message.id);
    if(message.error)reject(Error(message.error.message));
    else resolve(message.result);
  });
  await send('Runtime.enable');
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  const url='http://127.0.0.1:'+server.httpServer.address().port+'/?capture-thumbnails';
  await send('Page.navigate',{url});
  console.log('Opened production preview at',url);
  const query=selector=>'document.querySelector('+JSON.stringify(selector)+')';
  const characters=await waitFor(`Array.from(${query('#character')}?.options??[],option=>option.value).length&&Array.from(${query('#character')}.options,option=>option.value)`,'character picker');
  const index={};
  await fs.mkdir(output,{recursive:true});
  for(const character of characters){
    await evaluate(`(()=>{const picker=${query('#character')};picker.value=${JSON.stringify(character)};picker.dispatchEvent(new Event('change'));})()`);
    for(const group of ['clothing','accessories']){
      await evaluate(query('#inventory-'+group)+'.click()');
      const slots=await evaluate("Array.from(document.querySelectorAll('#wardrobe-category [data-slot]'),button=>button.dataset.slot)");
      for(const slot of slots){
        await evaluate(query('#wardrobe-category [data-slot="'+slot+'"]')+'.click()');
        let next;
        do{
          const thumbnails=await waitFor(`(()=>{
            const tiles=Array.from(document.querySelectorAll('#wardrobe-items canvas[data-item]'));
            const prefix=${JSON.stringify(character+'/'+slot+'/')};
            if(!tiles.length||!tiles.every(tile=>tile.dataset.preview===prefix+tile.dataset.item))return null;
            return tiles.filter(tile=>tile.parentElement.title!=='3D preview unavailable')
              .map(tile=>[tile.dataset.preview,tile.toDataURL('image/webp',.88)]);
          })()`,character+'/'+slot);
          for(const [key,data] of thumbnails){
            const bytes=Buffer.from(data.split(',')[1],'base64');
            if(bytes.toString('ascii',8,12)!=='WEBP')throw Error('Browser WebP encoding unavailable');
            const file=createHash('sha256').update(bytes).digest('hex').slice(0,20)+'.webp';
            await fs.writeFile(new URL(file,output),bytes);
            index[key]=file;
          }
          next=await evaluate(`(()=>{const button=${query('#wardrobe-next')};if(button.disabled)return false;button.click();return true;})()`);
        }while(next);
      }
    }
    console.log(character,Object.keys(index).length,'previews captured so far');
  }
  if(exceptions.length)throw Error(JSON.stringify(exceptions));
  await fs.writeFile(new URL('index.json',output),JSON.stringify(index,null,2)+'\n');
}finally{
  socket?.close();
  browser.kill();
  server.httpServer.closeAllConnections();
  await new Promise(resolve=>server.httpServer.close(resolve));
}
