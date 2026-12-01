const {chromium}=require(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES ? process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES+'/playwright' : 'playwright');
const fs=require('fs'); const assert=require('assert/strict'); const path=require('path'); const root=path.resolve(__dirname,'..');
(async()=>{
 const browser=await chromium.launch({headless:true, ...(process.env.CHROMIUM_EXECUTABLE_PATH ? {executablePath:process.env.CHROMIUM_EXECUTABLE_PATH,args:JSON.parse(process.env.CHROMIUM_ARGS || "[]")} : {})});
 const page=await browser.newPage({viewport:{width:1350,height:1050}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 let uploads=0,tx=0,analysis=0;
 await page.route('http://test.local/**',async route=>{
  const path=new URL(route.request().url()).pathname;
  if(path==='/') return route.fulfill({contentType:'text/html',body:'<html><body><main id="main"></main></body></html>'});
  const data=path.endsWith('/upload')?null:JSON.parse(route.request().postData());
  let result={ok:true};
  if(path.endsWith('/upload'))result.file='files/'+(++uploads);
  if(path.endsWith('/transcribe')){tx++;result.text=data.part===1?'Hello um how are you I am fine':'Thank you goodbye';}
  if(path.endsWith('/analyze')&&!data.cleanup){analysis++;result.turns=analysis===1?[{speaker:'agent',text:'Hello um how are you'},{speaker:'client',text:'I am fine'}]:[{speaker:'agent',text:'Thank you'},{speaker:'client',text:'goodbye'}];}
  await route.fulfill({contentType:'application/json',body:JSON.stringify(result)});
 });
 await page.goto('http://test.local/');
 await page.addStyleTag({content:fs.readFileSync(root+'/training/styles.css','utf8')});
 await page.addScriptTag({content:`var imp=null, tab='', counter=0; function uid(){return 't'+(++counter);} function el(id){return document.getElementById(id);} function esc(x){return String(x).replace(/[&<>\"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;'}[c]));} function head(title,sub,acts){return '<h1>'+title+'</h1><p>'+sub+'</p>'+acts;} function find(items,id){return items.find(x=>x.id===id);} var TCIcon={}, TCWave={stopAll(){}}; var Store={getIdToken:async()=> 'mock'}; function blankStep(){return {id:uid(),section:'',caption:'',script:'',coach:'',audioPath:'',audioSeconds:0};} function render(){renderImport(el('main'));}`});
 await page.addScriptTag({content:fs.readFileSync(root+'/training/import-call.js','utf8')});
 await page.evaluate(()=>{
  openImport();
  const samples=new Int16Array(185*8000);for(let i=0;i<samples.length;i++)samples[i]=Math.sin(i/10)*2000;
  impSetAudio(new File([impWav(samples,8000)],'training-test.wav',{type:'audio/wav'}));
 });
 assert.equal(await page.locator('#imp-tx').inputValue(),'');
 await page.locator('#imp-analyze').click();
 await page.locator('#imp-swapall').waitFor({timeout:30000});
 assert.equal(tx,3);assert.equal(analysis,2);
 assert.equal(await page.locator('.imp-card').count(),4);
 assert.equal(await page.locator('#imp-title').count(),0);
 await page.locator('#imp-swapall').click();
 assert.match(await page.locator('.imp-ctop b').first().textContent(),/Client/);
 const ta=page.locator('[data-ttext]').first();await ta.focus();await ta.evaluate(el=>el.setSelectionRange(8,8));
 await page.locator('.imp-row-more summary').first().click();
 await page.locator('[data-tsplit]').first().click();assert.equal(await page.locator('.imp-card').count(),5);
 assert.equal(await page.locator('[data-ttext]').first().inputValue(),'Hello um');
 await page.locator('[data-listen]').last().click();
 await page.locator('#imp-back').click();
 assert.match(await page.locator('#imp-tx').inputValue(),/Hello um.*Thank you goodbye/);
 assert.deepEqual(errors,[]);
 await page.screenshot({path:'/tmp/v7-form.png',fullPage:true});
 console.log('Browser passed: real WAV decode and chunking, audio-only import, role swap, split, playback control, and review navigation.');
 await browser.close();
})().catch(e=>{console.error(e);process.exit(1)});
