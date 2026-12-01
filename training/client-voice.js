/* Shared manager-only client voice generation. Saved files use the normal
   Store audio lifecycle. There are no credentials or direct provider calls here. */
'use strict';
window.TCClientVoice=(function(){
  var voices=['Charon','Algenib','Orus','Puck','Fenrir','Kore','Aoede','Leda','Zephyr'];
  var maleVoices=['Charon','Algenib','Orus','Puck','Fenrir'];
  var voiceLabels={Charon:'Charon — Male · conversational',Algenib:'Algenib — Male · gravelly',Orus:'Orus — Male · firm',Puck:'Puck — Male · upbeat',Fenrir:'Fenrir — Male · energetic',Kore:'Kore — Female · firm',Aoede:'Aoede — Female · breezy',Leda:'Leda — Female · youthful',Zephyr:'Zephyr — Female · bright'};
  var femalePresets={female50s:'Aoede',female60s:'Kore',female70s:'Zephyr'};
  var profiles=[['male50s','Male · 50s'],['male60s','Male · 60s (recommended)'],['male70s','Male · 70s'],['female50s','Female · 50s — Aoede'],['female60s','Female · 60s — Kore'],['female70s','Female · 70s — Zephyr'],['natural','Original voice · no age direction']];
  var models=[['gemini-3.8-flash-tts','Flash TTS — expressive'],['gemini-3.8-flash-lite-tts','Flash-Lite TTS — economical']];
  var cache=new Map(),inflight=new Map(),cacheBytes=0,job=null,preview=null,previewUrl='',previewRun=0;
  function settings(value){return {enabled:!value||value.enabled!==false,voiceName:value&&voices.indexOf(value.voiceName)>=0?value.voiceName:'Charon',voiceProfile:value&&profiles.some(function(p){return p[0]===value.voiceProfile})?value.voiceProfile:value?'natural':'male60s',model:value&&models.some(function(m){return m[0]===value.model})?value.model:models[0][0]};}
  function voiceOptions(selected){return voices.map(function(v){return '<option'+(v===selected?' selected':'')+' value="'+v+'">'+voiceLabels[v]+'</option>'}).join('');}
  function profileOptions(selected){return profiles.map(function(p){return '<option'+(p[0]===selected?' selected':'')+' value="'+p[0]+'">'+p[1]+'</option>'}).join('');}
  function modelOptions(selected){return models.map(function(m){return '<option'+(m[0]===selected?' selected':'')+' value="'+m[0]+'">'+m[1]+'</option>'}).join('');}
  function config(sc){return settings(sc&&sc.clientVoice||{enabled:false});}
  function selectProfile(cfg,profile){
    cfg.voiceProfile=profile;
    if(femalePresets[profile])cfg.voiceName=femalePresets[profile];
    else if(profile!=='natural'&&maleVoices.indexOf(cfg.voiceName)<0)cfg.voiceName='Charon';
  }
  function selectVoice(cfg,voice){
    cfg.voiceName=voice;
    var female=!!femalePresets[cfg.voiceProfile],male=/^male/.test(cfg.voiceProfile);
    if((female&&maleVoices.indexOf(voice)>=0)||(male&&maleVoices.indexOf(voice)<0))cfg.voiceProfile='natural';
  }
  function style(st,cfg){
    var notes=String(st.deliveryStyle||'').trim().slice(0,600),profile=cfg&&cfg.voiceProfile;
    if(femalePresets[profile]){
      var femaleAge=profile.slice(6);
      return ('Portray a woman in her '+femaleAge+' with a mature, naturally feminine register. Everyday American phone conversation, measured pace, clear words, subtle age in the voice. Keep this same character throughout. Delivery notes: '+notes).slice(0,600);
    }
    if(['male50s','male60s','male70s'].indexOf(profile)<0)return notes;
    var age=profile==='male50s'?'50s':profile==='male70s'?'70s':'60s';
    return ('Portray a man in his '+age+' with a mature, naturally masculine lower register. Everyday American phone conversation, measured pace, clear words, subtle age in the voice. Keep this same character throughout. Delivery notes: '+notes).slice(0,600);
  }
  function key(text,delivery,voice,model){return JSON.stringify([String(text).trim(),delivery,voice,model]);}
  function isCurrent(st,cfg){return !!st.audioPath&&(st.audioSource!=='gemini'||(st.audioText===String(st.caption||'').trim()&&st.audioDeliveryStyle===style(st,cfg)&&st.audioVoiceName===cfg.voiceName&&st.audioTtsModel===cfg.model));}
  function stale(st,cfg){return !!st.audioPath&&st.audioSource==='gemini'&&!isCurrent(st,cfg);}
  function record(st,cfg){return {audioSource:'gemini',audioText:String(st.caption||'').trim(),audioDeliveryStyle:style(st,cfg),audioVoiceName:cfg.voiceName,audioTtsModel:cfg.model};}
  function remember(k,value){
    if(cache.has(k)){cacheBytes-=cache.get(k).blob.size;cache.delete(k);}
    cache.set(k,value);cacheBytes+=value.blob.size;
    while(cacheBytes>64000000&&cache.size>1){var first=cache.keys().next().value;cacheBytes-=cache.get(first).blob.size;cache.delete(first);}
    return value;
  }
  function splitText(text,max){
    var out=[],rest=String(text||'').replace(/\s+/g,' ').trim();max=max||320;
    while(rest.length>max){
      var sample=rest.slice(0,max+1),end=0,match;
      var sentences=/[.!?;:]\s+/g;while((match=sentences.exec(sample)))if(match.index>max/3)end=match.index+1;
      if(!end)end=sample.lastIndexOf(' ');if(end<max/3)end=max;
      if(/[\uD800-\uDBFF]/.test(rest[end-1]))end--;
      out.push(rest.slice(0,end).trim());rest=rest.slice(end).trim();
    }
    if(rest)out.push(rest);return out;
  }
  function readWav(buffer){
    var bytes=new Uint8Array(buffer),view=new DataView(buffer),rate=0,channels=0,bits=0,format=0,pcm=null;
    function str(at,n){return String.fromCharCode.apply(null,bytes.subarray(at,at+n));}
    if(bytes.length<44||str(0,4)!=='RIFF'||str(8,4)!=='WAVE')throw new Error('The generated voice was not a playable WAV.');
    for(var at=12;at+8<=bytes.length;){
      var type=str(at,4),len=view.getUint32(at+4,true),start=at+8;
      if(start+len>bytes.length)throw new Error('The generated voice file was incomplete.');
      if(type==='fmt '&&len>=16){format=view.getUint16(start,true);channels=view.getUint16(start+2,true);rate=view.getUint32(start+4,true);bits=view.getUint16(start+14,true);}
      if(type==='data')pcm=bytes.slice(start,start+len);at=start+len+(len%2);
    }
    if(format!==1||channels!==1||bits!==16||!rate||!pcm||!pcm.length||pcm.length%2)throw new Error('The generated voice audio format was not supported.');
    return {pcm:pcm,rate:rate,seconds:pcm.length/(rate*2)};
  }
  function wav(parts){
    if(!parts.length)throw new Error('No client speech was generated.');
    var rate=parts[0].rate,length=0;
    parts.forEach(function(p){if(p.rate!==rate)throw new Error('The voice service changed audio format between pieces. Retry this line.');length+=p.pcm.length;});
    if(length>24*1024*1024)throw new Error('This customer line is too long. Split it into shorter turns.');
    var bytes=new Uint8Array(44+length),d=new DataView(bytes.buffer);
    function text(at,s){for(var i=0;i<s.length;i++)bytes[at+i]=s.charCodeAt(i);}
    text(0,'RIFF');d.setUint32(4,36+length,true);text(8,'WAVE');text(12,'fmt ');d.setUint32(16,16,true);d.setUint16(20,1,true);d.setUint16(22,1,true);d.setUint32(24,rate,true);d.setUint32(28,rate*2,true);d.setUint16(32,2,true);d.setUint16(34,16,true);text(36,'data');d.setUint32(40,length,true);
    var at=44;parts.forEach(function(p){bytes.set(p.pcm,at);at+=p.pcm.length;});
    return {blob:new Blob([bytes],{type:'audio/wav'}),seconds:length/(rate*2),pcm:bytes.subarray(44),rate:rate};
  }
  function cancelled(){var e=new Error('Voice generation stopped. Completed audio is kept.');e.code='cancelled';return e;}
  function check(signal){if(signal&&signal.aborted)throw cancelled();}
  function wait(ms,signal){return new Promise(function(resolve,reject){check(signal);var t=setTimeout(done,ms);function done(){if(signal)signal.removeEventListener('abort',abort);resolve();}function abort(){clearTimeout(t);reject(cancelled());}if(signal)signal.addEventListener('abort',abort,{once:true});});}
  async function post(body,signal){
    check(signal);var token=await Store.getIdToken();if(!token){var auth=new Error('Please sign in again before generating audio.');auth.code='auth';throw auth;}
    var controller=new AbortController(),timer=setTimeout(function(){controller.abort()},55000);
    function abort(){controller.abort();}if(signal)signal.addEventListener('abort',abort,{once:true});
    try{
      var r=await fetch((window.TC_IMPORT_API||'/api/call-import')+'/tts',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify(body),signal:controller.signal});
      var value=await r.json().catch(function(){return null});
      if(!r.ok||!value||!value.ok){var e=new Error(value&&value.message||'Voice generation failed. Check that the updated Netlify functions are deployed.');e.code=value&&value.code||'network';e.retryable=!!(value&&value.retryable)||(['tts_access','tts_model','tts_voice','tts_request','tts_audio','tts_input'].indexOf(e.code)<0&&[429,502,503,504].indexOf(r.status)>=0);e.retryAfterMs=value&&value.retryAfterMs||0;throw e;}
      if(typeof value.audioBase64!=='string'||value.audioBase64.length>5000000)throw new Error('The voice service returned an invalid audio file.');
      var raw=atob(value.audioBase64),bytes=new Uint8Array(raw.length);for(var i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
      var parsed=readWav(bytes.buffer);return {blob:new Blob([bytes],{type:'audio/wav'}),seconds:parsed.seconds,pcm:parsed.pcm,rate:parsed.rate};
    }catch(e){
      if(signal&&signal.aborted)throw cancelled();
      if(e.name==='AbortError'){e=new Error('Voice generation timed out. The line will be tried in smaller pieces.');e.code='ai_timeout';e.retryable=true;}
      throw e;
    }finally{clearTimeout(timer);if(signal)signal.removeEventListener('abort',abort);}
  }
  async function piece(text,delivery,voice,model,signal,depth){
    var k=key(text,delivery,voice,model);check(signal);if(cache.has(k))return cache.get(k);
    if(inflight.has(k))return inflight.get(k);
    var promise=(async function(){
      for(var attempt=0;;attempt++){
        try{return remember(k,await post({text:text,deliveryStyle:delivery,voiceName:voice,model:model},signal));}
        catch(e){
          if((e.code==='ai_timeout'||e.code==='tts_too_long')&&text.length>90&&(depth||0)<3){
            var small=splitText(text,Math.max(70,Math.floor(text.length/2))),parts=[];
            for(var i=0;i<small.length;i++)parts.push(await piece(small[i],delivery,voice,model,signal,(depth||0)+1));
            return remember(k,wav(parts));
          }
          if(e.code==='cancelled'||!e.retryable||attempt>=2)throw e;
          await wait(e.retryAfterMs||[2000,6000][attempt],signal);
        }
      }
    })();
    inflight.set(k,promise);try{return await promise}finally{if(inflight.get(k)===promise)inflight.delete(k);}
  }
  async function generate(text,delivery,voice,model,onProgress,signal){
    var fullKey=key(text,delivery,voice,model);check(signal);if(cache.has(fullKey))return cache.get(fullKey);
    var chunks=splitText(text),parts=[];
    for(var i=0;i<chunks.length;i++){check(signal);if(onProgress)onProgress(i+1,chunks.length);parts.push(await piece(chunks[i],delivery,voice,model,signal,0));}
    return remember(fullKey,wav(parts));
  }
  function stopPreview(){previewRun++;if(preview){preview.pause();preview=null;}if(previewUrl){URL.revokeObjectURL(previewUrl);previewUrl='';}}
  async function previewTurn(turn,session){
    stopPreview();var run=previewRun;var cfg=settings(session.clientVoice),button=document.querySelector('[data-voice-preview="'+turn.id+'"]');
    if(button){button.disabled=true;button.textContent='Generating voice…';}
    try{
      var out=await generate(turn.text,style(turn,cfg),cfg.voiceName,cfg.model);
      if(run!==previewRun||window.imp!==session)return;
      if(typeof impStopPlayback==='function')impStopPlayback();TCWave.stopAll();previewUrl=URL.createObjectURL(out.blob);preview=new Audio(previewUrl);await preview.play();
    }catch(e){if(run===previewRun)alert(e.message);}
    finally{if(button&&button.isConnected){button.disabled=false;button.textContent='Play AI voice';}}
  }
  function busy(sc){return !!(job&&job.busy&&(!sc||job.editor===sc));}
  function cancel(sc){if(job&&job.busy&&(!sc||job.editor===sc)){job.controller.abort();job.busy=false;if(job.editor)job.editor._voiceStatus='Generation stopped. Completed audio is kept; Generate missing resumes.';}stopPreview();}
  function alive(sc,current){return window.ed===sc&&job===current&&!current.controller.signal.aborted;}
  function status(sc,text){sc._voiceStatus=text;if(window.ed===sc&&typeof render==='function')render();}
  async function run(sc,only,force){
    if(!sc||busy())return;
    var cfg=config(sc);sc.clientVoice=cfg;
    var targets=only?[only]:(sc.steps||[]).filter(function(st){return !isCurrent(st,cfg)});
    if(!targets.length){status(sc,'All customer audio is up to date.');return;}
    var current={editor:sc,busy:true,controller:new AbortController(),done:0,total:targets.length};job=current;
    var failed=0;
    try{
      for(var i=0;i<targets.length;i++){
        if(!alive(sc,current))break;
        var st=targets[i];if(!String(st.caption||'').trim())continue;
        var snapshot=key(st.caption,style(st,cfg),cfg.voiceName,cfg.model), originalPath=st.audioPath||'';delete st._voiceError;
        status(sc,'Generating client audio '+(i+1)+' of '+targets.length+'…');
        try{
          var out=await generate(st.caption,style(st,cfg),cfg.voiceName,cfg.model,function(part,total){if(total>1&&alive(sc,current)){var node=document.getElementById('cv-status');if(node)node.textContent='Generating client audio '+(i+1)+' of '+targets.length+' · piece '+part+' of '+total;}},current.controller.signal);
          if(!alive(sc,current))break;
          var latest=config(sc);
          if(sc.steps.indexOf(st)<0||(st.audioPath||'')!==originalPath||key(st.caption,style(st,latest),latest.voiceName,latest.model)!==snapshot){if(isCurrent(st,latest))delete st._voiceError;else{st._voiceError='This line changed during generation. Generate it again.';failed++;}continue;}
          var uploaded=await Store.uploadScenarioAudio(sc.id,st.id,out.blob);
          latest=config(sc);
          if(!alive(sc,current)||sc.steps.indexOf(st)<0||(st.audioPath||'')!==originalPath||key(st.caption,style(st,latest),latest.voiceName,latest.model)!==snapshot){await Store.removeAudio(uploaded);if(alive(sc,current)){if(isCurrent(st,latest))delete st._voiceError;else{st._voiceError='This line changed during upload. Generate it again.';failed++;}}continue;}
          var old=st.audioPath;st.audioPath=uploaded;st.audioSeconds=out.seconds;Object.assign(st,record(st,cfg));
          edNew.push(uploaded);if(old&&typeof retireAudio==='function')retireAudio(old);current.done++;
        }catch(e){
          if(e.code==='cancelled'||!alive(sc,current))break;
          failed++;st._voiceError=e.message;
          if(['config','auth','tts_access','tts_model','tts_voice'].indexOf(e.code)>=0)break;
        }
      }
    }finally{
      current.busy=false;
      if(window.ed===sc&&job===current){var ready=sc.steps.filter(function(st){return isCurrent(st,config(sc))}).length;
        status(sc,current.controller.signal.aborted?'Stopped. Completed audio is kept; Generate missing resumes.':ready===sc.steps.length?'Client audio ready for all '+ready+' lines. Save the scenario to keep it.':ready+' of '+sc.steps.length+' lines have current audio. Check the marked lines, then Generate missing.');}
    }
  }
  function blockers(sc){if(!sc.clientVoice||!sc.clientVoice.enabled)return [];
    var cfg=config(sc),out=[];(sc.steps||[]).forEach(function(st,i){if(!isCurrent(st,cfg))out.push({n:i+1,missing:[st.audioPath?'regenerated customer audio (the line or voice changed)':'AI customer audio, or turn off Require AI audio to use browser voice']});});return out;
  }
  function editorHtml(sc){
    var cfg=config(sc),ready=(sc.steps||[]).filter(function(st){return isCurrent(st,cfg)}).length;
    return '<section class="panel cv-panel"><header><h3>AI client voice</h3><span class="pill '+(ready===sc.steps.length?'done':'draft')+'">'+(cfg.enabled?ready+' / '+sc.steps.length+' ready':ready+' attached clips')+'</span></header><div class="pad">'+
      '<div class="cv-settings"><label>Customer character<select id="cv-profile">'+profileOptions(cfg.voiceProfile)+'</select></label><label>Client voice<select id="cv-voice">'+voiceOptions(cfg.voiceName)+'</select></label><label>Voice model<select id="cv-model">'+modelOptions(cfg.model)+'</select></label>'+
      '<button class="btn blueline" id="cv-generate"'+(busy(sc)?' disabled':'')+'>Generate missing / changed</button>'+(busy(sc)?'<button class="btn ghost" id="cv-stop">Stop generation</button>':'')+'</div>'+
      '<button class="btn blueline" id="cv-older-male"'+(busy(sc)?' disabled':'')+'>Use male 60s voice + regenerate</button>'+
      '<button class="btn blueline" id="cv-older-female"'+(busy(sc)?' disabled':'')+'>Use female 60s voice + regenerate</button>'+
      '<label class="cv-require"><input type="checkbox" id="cv-require"'+(cfg.enabled?' checked':'')+' />Require current customer audio before publishing</label>'+
      '<p class="help">Choose a male or female customer in their 50s, 60s or 70s, then generate the clips. Delivery notes control emotion and pacing. The regenerate buttons update AI clips and keep manually uploaded or recorded audio.</p>'+
      '<div id="cv-status" class="cv-status" role="status">'+esc(sc._voiceStatus||(cfg.enabled?'Generate speech for the customer lines, then save the scenario.':'Lines without an attached clip use the browser voice.'))+'</div></div></section>';
  }
  function stepHtml(st,sc){var cfg=config(sc);return '<div class="cv-step"><div class="field"><label>Client delivery / emotion</label><input type="text" data-cv-style="'+esc(st.id)+'" maxlength="600" value="'+esc(st.deliveryStyle||'')+'" placeholder="Natural, conversational; or describe pace and tone" /></div>'+
    '<button class="btn blueline sm" data-cv-generate="'+esc(st.id)+'"'+(busy(sc)?' disabled':'')+'>'+(st.audioSource==='gemini'?'Regenerate AI voice':'Generate AI voice')+'</button>'+
    '<span class="cv-line-status" data-cv-status="'+esc(st.id)+'">'+esc(st._voiceError|| (stale(st,cfg)?'Text, delivery, or voice changed — regenerate audio.':st.audioSource==='gemini'?'AI audio attached.':''))+'</span></div>';}
  function paintStep(st,sc){var node=document.querySelector('[data-cv-status="'+st.id+'"]');if(node)node.textContent=stale(st,config(sc))?'Text, delivery, or voice changed — regenerate audio.':st._voiceError||'';}
  function bindEditor(sc){
    var v=document.getElementById('cv-voice');if(!v)return;
    v.onchange=function(){sc.clientVoice=config(sc);selectVoice(sc.clientVoice,v.value);status(sc,'Voice changed. Generate missing / changed to update the AI clips.');};
    document.getElementById('cv-profile').onchange=function(){sc.clientVoice=config(sc);selectProfile(sc.clientVoice,this.value);status(sc,'Customer character changed. Generate missing / changed to update the AI clips.');};
    document.getElementById('cv-older-male').onclick=function(){if(busy())return;sc.clientVoice=config(sc);sc.clientVoice.enabled=true;sc.clientVoice.voiceName='Charon';sc.clientVoice.voiceProfile='male60s';run(sc);};
    document.getElementById('cv-older-female').onclick=function(){if(busy())return;sc.clientVoice=config(sc);sc.clientVoice.enabled=true;selectProfile(sc.clientVoice,'female60s');run(sc);};
    document.getElementById('cv-model').onchange=function(){sc.clientVoice=config(sc);sc.clientVoice.model=this.value;status(sc,'Voice model changed. Generate missing / changed to update the AI clips.');};
    document.getElementById('cv-require').onchange=function(){sc.clientVoice=config(sc);sc.clientVoice.enabled=this.checked;};
    document.getElementById('cv-generate').onclick=function(){run(sc);};var stop=document.getElementById('cv-stop');if(stop)stop.onclick=function(){cancel(sc);render();};
    document.querySelectorAll('[data-cv-generate]').forEach(function(b){b.onclick=function(){var st=find(sc.steps,b.getAttribute('data-cv-generate'));if(st)run(sc,st,true);};});
    document.querySelectorAll('[data-cv-style]').forEach(function(x){x.oninput=function(){var st=find(sc.steps,x.getAttribute('data-cv-style'));if(st){st.deliveryStyle=x.value;paintStep(st,sc);}};});
    if(busy(sc))['draft','publish'].forEach(function(id){var b=document.getElementById(id);if(b)b.disabled=true;});
  }
  function importHtml(session){var cfg=settings(session.clientVoice);return '<section class="panel cv-panel"><div class="pad"><div class="cv-settings"><label>Customer character<select id="imp-client-profile">'+profileOptions(cfg.voiceProfile)+'</select></label><label>Client voice<select id="imp-client-voice">'+voiceOptions(cfg.voiceName)+'</select></label><label>Voice model<select id="imp-client-model">'+modelOptions(cfg.model)+'</select></label></div>'+
    '<label class="cv-require"><input id="imp-client-enable" type="checkbox"'+(cfg.enabled?' checked':'')+' />Automatically generate client audio when creating the scenario</label><p class="help">Choose a male or female customer in their 50s, 60s or 70s. New imports default to male 60s. This character stays consistent while each line follows its delivery notes.</p></div></section>';}
  function bindImport(session){var v=document.getElementById('imp-client-voice');if(!v)return;
    v.onchange=function(){session.clientVoice=settings(session.clientVoice);selectVoice(session.clientVoice,v.value);document.getElementById('imp-client-profile').value=session.clientVoice.voiceProfile;session.voiceChosen=true;};
    document.getElementById('imp-client-profile').onchange=function(){session.clientVoice=settings(session.clientVoice);selectProfile(session.clientVoice,this.value);v.value=session.clientVoice.voiceName;session.voiceChosen=true;};
    document.getElementById('imp-client-model').onchange=function(){session.clientVoice=settings(session.clientVoice);session.clientVoice.model=this.value;};
    document.getElementById('imp-client-enable').onchange=function(){session.clientVoice=settings(session.clientVoice);session.clientVoice.enabled=this.checked;};
    document.querySelectorAll('[data-voice-style]').forEach(function(x){x.oninput=function(){var turn=find(session.turns,x.getAttribute('data-voice-style'));if(turn)turn.deliveryStyle=x.value;};});
    document.querySelectorAll('[data-voice-preview]').forEach(function(b){b.onclick=function(){var turn=find(session.turns,b.getAttribute('data-voice-preview'));if(turn)previewTurn(turn,session);};});
  }
  function suggestion(session,voice){if(!session||session.voiceChosen||session.voiceSuggested)return;if(voices.indexOf(voice)<0)return;session.clientVoice=settings(session.clientVoice);if(session.clientVoice.voiceProfile==='natural')session.clientVoice.voiceName=voice;session.voiceSuggested=true;}
  function clearMetadata(st){['audioSource','audioText','audioDeliveryStyle','audioVoiceName','audioTtsModel'].forEach(function(k){st[k]='';});}
  return {settings:settings,config:config,voiceOptions:voiceOptions,modelOptions:modelOptions,generate:generate,generateAll:run,busy:busy,cancel:cancel,stopPreview:stopPreview,editorHtml:editorHtml,stepHtml:stepHtml,bindEditor:bindEditor,paintStep:paintStep,importHtml:importHtml,bindImport:bindImport,suggestion:suggestion,blockers:blockers,clearMetadata:clearMetadata,isCurrent:isCurrent,splitText:splitText,readWav:readWav,wav:wav};
})();
