/* A–Z script end detection. Browser speech recognition, never a silence-only
   advance. Recognition is separate from the existing per-turn recording. */
(function (root) {
  'use strict';
  function words(text) {
    return String(text || '').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
      .replace(/[’']/g,'').replace(/(\d),(?=\d)/g,'$1').match(/[\p{L}\p{N}]+/gu) || [];
  }
  function score(expected, heard) {
    var n = expected.length, m = heard.length;
    if (!n || !m) return {complete:false, progress:0};
    // Ordered matching tolerates skipped/misrecognized words and extra fillers.
    // Anchor the ending to the latest words, not an earlier occurrence.
    var tail = Math.min(2,n), exact = m >= tail && expected.slice(-tail).every(function(w,i){return w === heard[m-tail+i];});
    var prev = new Uint16Array(m+1), row = new Uint16Array(m+1);
    for (var i=0;i<n-tail;i++) {
      for(var j=1;j<=m;j++) row[j] = expected[i] === heard[j-1] ? prev[j-1]+1 : Math.max(prev[j],row[j-1]);
      var tmp=prev; prev=row; row=tmp; row.fill(0);
    }
    var prefix = prev[Math.max(0,m-tail)], matched = prev[m] + (exact ? tail : 0);
    var needed = n <= 5 ? n-tail : Math.ceil((n-tail)*0.72);
    var complete = exact && prefix >= needed && (n > 2 || m <= n+2);
    return {complete:complete, progress:complete ? 100 : Math.min(95,Math.round(100*matched/n))};
  }
  function supported() { return !!(root.SpeechRecognition || root.webkitSpeechRecognition); }
  function create(opts) {
    var Ctor = root.SpeechRecognition || root.webkitSpeechRecognition, expected = words(opts.script);
    var recognition=null, closed=false, timer=null, retry=null, history=[], finals=[], interim=[], emptyEnds=0, restarts=0;
    function report(state,progress) { if (!closed && opts.onStatus) opts.onStatus(state,progress || 0); }
    function clear() { if(timer) clearTimeout(timer); timer=null; }
    function stop() {
      closed=true; clear(); if(retry) clearTimeout(retry); retry=null;
      if(recognition) { recognition.onresult=recognition.onend=recognition.onerror=recognition.onstart=null; try{recognition.abort();}catch(e){} }
      recognition=null;
    }
    function unavailable(reason) { report(reason || 'unavailable'); stop(); }
    function evaluate() {
      var heard=history.concat(finals,interim).slice(-Math.max(100,expected.length*3+20));
      var result=score(expected,heard);
      if (!result.complete) { clear(); report('listening',result.progress); return; }
      report('matched',100);
      // A stable interim match may finish before the speech service finalizes;
      // any revised result that no longer matches cancels this candidate.
      if(!timer) timer=setTimeout(function(){timer=null;if(closed)return;stop();opts.onComplete();}, interim.length ? 550 : 350);
    }
    function launch() {
      if(closed)return;
      try {
        var r=recognition=new Ctor(); finals=[]; interim=[];
        r.lang='en-US'; r.continuous=true; r.interimResults=true; r.maxAlternatives=1;
        r.onstart=function(){ if(!closed && !timer)report('listening',score(expected,history).progress); };
        r.onresult=function(e){
          if(closed || r!==recognition)return;
          finals=[]; interim=[];
          for(var i=0;i<e.results.length;i++){
            var item=e.results[i], tokens=words(item[0] && item[0].transcript);
            if(item.isFinal) finals=finals.concat(tokens); else interim=interim.concat(tokens);
          }
          evaluate();
        };
        r.onerror=function(e){ if(closed || r!==recognition)return; if(e.error==='no-speech')return; unavailable(e.error==='not-allowed'||e.error==='service-not-allowed'?'permission':'unavailable'); };
        r.onend=function(){
          if(closed || r!==recognition)return;
          if(timer)return; // Candidate remains valid after service end.
          history=history.concat(finals).slice(-Math.max(100,expected.length*3+20));
          emptyEnds=finals.length?0:emptyEnds+1;
          if(emptyEnds>=3 || ++restarts>12){unavailable();return;}
          retry=setTimeout(launch,180);
        };
        report('connecting'); r.start();
      } catch(e){unavailable();}
    }
    return {start:function(){if(!Ctor||!expected.length){unavailable();return;}launch();},stop:stop};
  }
  var api={words:words,score:score,supported:supported,create:create};
  if(typeof module==='object'&&module.exports)module.exports=api; else root.TCAZSpeech=api;
})(typeof window!=='undefined'?window:globalThis);
