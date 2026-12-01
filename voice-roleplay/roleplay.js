'use strict';
(function(){
const by=id=>document.getElementById(id), log=by('conversation'), status=by('status');
const state={phase:'intro',business:'',industry:'',interactions:'',tone:'',scenario:'',name:'',last:'',roleTurns:0,active:false,recognizing:false};
let voice=null, recognition=null;
function chooseVoice(){if(!('speechSynthesis' in window))return;const voices=speechSynthesis.getVoices(), english=voices.filter(v=>/^en[-_]/i.test(v.lang));voice=english.find(v=>/Samantha|Jessica/i.test(v.name))||english.find(v=>/female|samantha|ava|zira|victoria|serena/i.test(v.name))||english[0]||null;by('voice-label').textContent=voice?'Browser voice: '+voice.name+' · Jessica connection pending':'Browser speech · Jessica connection pending';}
if('speechSynthesis' in window){chooseVoice();speechSynthesis.onvoiceschanged=chooseVoice;}
function say(text){state.last=text;if(!('speechSynthesis' in window))return;speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(text);if(voice)u.voice=voice;u.rate=.96;u.pitch=1.02;u.onstart=()=>{status.textContent='Speaking';};u.onend=()=>{if(state.active)status.textContent='Listening';};u.onerror=()=>{status.textContent='Ready';};speechSynthesis.speak(u);}
function append(who,text){const empty=log.querySelector('.empty');if(empty)empty.remove();const el=document.createElement('div');el.className='bubble'+(who==='You'?' user':'');const label=document.createElement('small');label.textContent=who.toUpperCase();const content=document.createElement('span');content.textContent=text;el.append(label,content);log.append(el);log.scrollTop=log.scrollHeight;}
function bot(message){append('Samantha',message);say(message);}
function ask(message,phase){state.phase=phase;bot(message);}
function setActive(active){state.active=active;by('reply').disabled=!active;by('send').disabled=!active;by('mic').disabled=!active||!recognition;by('replay').disabled=!active;by('start').disabled=active;status.textContent=active?'Ready':'Ready';}
function begin(){reset();setActive(true);ask('Hey there, my name is Samantha AI. I’m your demo voice assistant. What’s your name?','name');by('reply').focus();}
function handle(raw){const reply=raw.trim();if(!reply||!state.active)return;append('You',reply);by('reply').value='';if('speechSynthesis' in window)speechSynthesis.cancel();const p=state.phase;
if(p==='name'){state.name=reply.slice(0,80);ask('Nice to meet you, '+state.name+'. What is the name of your business, and what industry are you in?','business');}
else if(p==='business'){state.business=reply.slice(0,180);ask('Thanks! What kinds of customer conversations do you handle most often: appointment requests, questions, support calls, or something else?','interactions');}
else if(p==='interactions'){state.interactions=reply.slice(0,200);ask('What tone should your assistant use with customers: friendly, professional, casual, or something specific to your brand?','tone');}
else if(p==='tone'){state.tone=reply.slice(0,100);ask('Perfect. What would you like to test in the role-play? You can try booking an appointment, asking a question, or making a complaint.','scenario');}
else if(p==='scenario'){state.scenario=reply.slice(0,200);state.roleTurns=0;ask('Great. I’ll act as the assistant for '+state.business+'. You’re the customer now. Hello, and thank you for calling '+state.business+'. How can I help you today?','role');}
else if(p==='role'){
 state.roleTurns++;
 if(/stop|end demo|finish|that.s all|end role.?play/i.test(reply)){finish();return;}
 if(/book|appointment|schedule|availability|reservation|meeting/i.test(reply))bot('Of course. What date and time were you hoping for? I can collect the request for a team member to confirm, but I cannot check a live calendar in this demo.');
 else if(/refund|return|policy|price|cost|hour|open|location|address/i.test(reply))bot('Good question. I would check '+state.business+'’s verified business information before giving you a definite answer. I don’t have that information connected in this demo. Would you like me to take your details for a follow-up?');
 else if(/complain|upset|unhappy|disappoint|problem|issue|bad service|frustrat/i.test(reply))bot('I’m sorry this happened. I want to make sure your concerns are heard. Could you tell me a little more about what went wrong?');
 else if(/human|person|manager|representative/i.test(reply))bot('Absolutely. I can note that you would prefer a person to follow up. This demo does not place live transfers. What is the best way for the team to reach you?');
 else if(state.roleTurns>=3){finish();return;}
 else bot('Thanks for sharing that. Could you tell me a little more so I can help you in the way '+state.business+' would expect?');
 if(state.roleTurns>=3){state.phase='role-end';bot('We’ve covered a few customer turns. Would you like to continue the role-play, or should I explain how a voice assistant could help your business?');}
 }
 else if(p==='role-end'){if(/continue|more|again|keep going/i.test(reply)){state.phase='role';bot('Absolutely. What else can I help you with today?');}else finish();}
 else if(p==='benefits'){ask('A voice assistant can help answer common questions, take appointment requests and reduce missed calls, while handing sensitive situations to your team. Which benefit matters most to you: saving time, better customer service, or fewer missed opportunities?','priority');}
 else if(p==='priority'){ask('That makes sense. What concerns would you want addressed before using this at '+state.business+'? Cost, accuracy, handoffs to humans, or something else?','objections');}
 else if(p==='objections'){let response;if(/cost|price|expens|budget/i.test(reply))response='Cost matters. A practical first step would be to estimate your call volume and the time spent on routine interactions, then compare that with actual implementation and operating costs.';else if(/human|trust|accuracy|mistake|ai/i.test(reply))response='That is a fair concern. A good rollout needs clear boundaries, verified answers, escalation to humans and review of real interactions before launch.';else response='That is important. We would need to evaluate your specific workflow and test it before promising results.';ask(response+' Would you be interested in an AI Impact Assessment to map out the best use cases for your business?','handoff');}
 else if(p==='handoff'){if(/yes|sure|okay|interested|sounds good/i.test(reply))bot('Great. In a connected production setup, an assistant could send a scheduling link by text. This demo does not send messages or schedule appointments, so no text has been sent.');else bot('No problem. Thanks for trying the demonstration.');state.phase='closed';status.textContent='Complete';}
 else if(p==='closed'){bot('Thanks again for visiting. Select Reset to try another business or scenario.');}
}
function finish(){ask('That concludes the role-play. You can see how I could handle customer conversations for '+state.business+'. Would you like a quick overview of how Voice AI could help your team?','benefits');}
function reset(){if('speechSynthesis' in window)speechSynthesis.cancel();if(recognition&&state.recognizing){try{recognition.stop();}catch(e){}}Object.assign(state,{phase:'intro',business:'',industry:'',interactions:'',tone:'',scenario:'',name:'',last:'',roleTurns:0,active:false,recognizing:false});log.innerHTML='<div class="empty">Start the conversation to explore the role-play.</div>';setActive(false);}
const SpeechRecognition=window.SpeechRecognition||window.webkitSpeechRecognition;
if(SpeechRecognition){recognition=new SpeechRecognition();recognition.lang='en-US';recognition.interimResults=false;recognition.continuous=false;recognition.onresult=e=>{const result=e.results[0][0].transcript;handle(result);};recognition.onerror=e=>{state.recognizing=false;by('mic').textContent='🎙 Speak';status.textContent=e.error==='not-allowed'?'Microphone denied':'Mic unavailable · type instead';};recognition.onend=()=>{state.recognizing=false;by('mic').textContent='🎙 Speak';};}
by('start').addEventListener('click',begin);by('reset').addEventListener('click',reset);by('replay').addEventListener('click',()=>state.last&&say(state.last));by('reply-form').addEventListener('submit',e=>{e.preventDefault();handle(by('reply').value);});by('mic').addEventListener('click',()=>{if(!recognition)return;if(state.recognizing){recognition.stop();return;}if('speechSynthesis' in window)speechSynthesis.cancel();state.recognizing=true;by('mic').textContent='◼ Stop';status.textContent='Listening';try{recognition.start();}catch(e){state.recognizing=false;by('mic').textContent='🎙 Speak';}});
fetch('samantha-prompt.txt').then(r=>r.ok?r.text():Promise.reject()).then(s=>by('prompt-preview').textContent=s).catch(()=>by('prompt-preview').textContent='Prompt unavailable in this preview.');
})();
