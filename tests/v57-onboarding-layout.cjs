/* v49 — employee onboarding page: GT invite, Alliance card, help-obtaining picker,
   Onboarding / Messages / Message Management tabs, Affordacare unchanged.
   Run: node tests/v49-onboarding.cjs   (needs Playwright + Chromium) */
const http=require("node:http"),fs=require("node:fs"),path=require("node:path");
const {chromium}=require("playwright");
const ROOT=path.resolve(process.argv[2]||path.join(__dirname,"..")), OUT=process.argv[3]||path.join(require("node:os").tmpdir(),"v49-shots"); fs.mkdirSync(OUT,{recursive:true});
const FAKE=path.join(__dirname,"fake-firebase-v49");
const T={".html":"text/html",".js":"application/javascript",".mjs":"application/javascript",".css":"text/css",".png":"image/png",".svg":"image/svg+xml",".webp":"image/webp",".pdf":"application/pdf",".json":"application/json"};
let passed=0,failed=0; const check=(c,m)=>{if(c){passed++;console.log("  ok  ",m)}else{failed++;console.log("  FAIL",m)}};
(async()=>{
 const srv=http.createServer((q,s)=>{let p=decodeURIComponent(q.url.split("?")[0].split("#")[0]);if(p.endsWith("/"))p+="index.html";const f=path.join(ROOT,p);
  if(!f.startsWith(ROOT)||!fs.existsSync(f)){s.writeHead(404);return s.end("nf")} s.writeHead(200,{"Content-Type":T[path.extname(f)]||"application/octet-stream"});fs.createReadStream(f).pipe(s)}).listen(0);
 const base="http://127.0.0.1:"+srv.address().port, b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:["--no-sandbox"]});
 async function open(team, vp){
  const c=await b.newContext({viewport:vp||{width:1600,height:959}});
  await c.addInitScript(([team])=>{window.__USER={uid:"emp1",email:"example1@x.com",displayName:"Example 1"};
    window.__DB={"users/emp1":{role:"agent",teamId:team,name:"Example 1",email:"example1@x.com",status:"active"},
      ["teams/"+team]:{name:team==="709D-37M-1W6A-A79"?"Affordacare":"Dialed1n"}}},[team]);
  await c.route(/^https?:\/\/(?!127\.0\.0\.1)/,r=>r.request().resourceType()==="script"?r.fulfill({contentType:"application/javascript",body:"window.marked=window.marked||{parse:function(s){return s}};window.DOMPurify=window.DOMPurify||{sanitize:function(s){return s}};"}):r.abort());
  await c.route(/gstatic\.com\/firebasejs\/[\d.]+\/(firebase-[a-z]+\.js)/,r=>{const m=r.request().url().match(/(firebase-[a-z]+\.js)/);r.fulfill({contentType:"application/javascript",body:fs.readFileSync(path.join(FAKE,m[1]))})});
  const p=await c.newPage(); const errs=[]; p.on("pageerror",e=>errs.push(e.message)); p.on("console",m=>{if(m.type()==="error")errs.push("console: "+m.text())});
  await p.goto(base+"/hiring/employee/"); await p.waitForSelector(".d1-rail .d1g[data-group=hiring] .d1i",{timeout:15000});await p.waitForFunction(()=>!document.getElementById("dm-gate")&&document.querySelector(".tc-main"),null,{timeout:15000}); await p.waitForTimeout(900);
  return {c,p,errs};
 }
 const labels=async p=>p.$$eval(".d1-rail .d1g[data-group=hiring] .d1i .d1i-label",els=>els.map(e=>e.textContent.trim()));
 // ---------- Dialed1n employee ----------
 console.log("Dialed1n employee (desktop)");
 let {c,p,errs}=await open("409D-37M-1W6A-A79");
 check(JSON.stringify(await labels(p))===JSON.stringify(["Onboarding","Messages","Message Management"]),"sidebar tabs: "+JSON.stringify(await labels(p)));
 check(await p.$(".d1-rail .d1help")!==null,"Need help? card still at the bottom");
 check(await p.$eval(".tc-main > .tc-top",e=>e.getAttribute("data-d1-crumb"))==="ONBOARDING","crumb reads ONBOARDING");
 check(await p.$(".gt-row .gt-card")!==null && await p.$(".gt-row .gt-help")!==null,"invite card and Alliance card above Step 1");
 const before=await p.evaluate(()=>{const r=document.querySelector(".gt-row"),g=document.querySelector(".tc-grid");return r&&g&&(r.compareDocumentPosition(g)&Node.DOCUMENT_POSITION_FOLLOWING)?1:0});
 check(before===1,"invite row sits before the Step 1 grid");
 const hrefs=await p.$$eval(".gt-btn",as=>as.map(a=>[a.textContent.trim(),a.href,a.target]));
 check(hrefs.length===2&&hrefs[0][1]==="https://thealliancecontracting.com/sign-up/the-alliance?RecAgt=NAA554503"&&hrefs[1][1]==="https://gt-recruit-ai.aguetterman.chatgpt.site/?ref=1000"&&hrefs.every(h=>h[2]==="_blank"),"both invite links match the PDF and open in a new tab");
 check(await p.$eval(".gt-help",e=>/did not complete all of the carrier requests/.test(e.textContent)&&/contracting@naaleads\.com/.test(e.textContent)&&!!e.querySelector('a[href="https://thealliancecontracting.com"]')),"Alliance card text, link and email");
 check(await p.evaluate(()=>{const i=document.querySelector(".gt-logo");return i&&i.complete&&i.naturalWidth>0}),"GT logo loads");
 check(await p.evaluate(()=>[...document.querySelectorAll(".tc-card h3")].some(h=>h.textContent==="Step 1: Complete Your Onboarding")),"Step 1 card kept");
 check(await p.evaluate(()=>[...document.querySelectorAll(".tc-card h3")].some(h=>h.textContent==="Upload Releases (if needed)")),"Upload Releases (if needed)");
 check(await p.evaluate(()=>{const t=document.querySelector(".tc-ck-sub");return t&&/need help with obtaining/.test(t.textContent)}),"checklist subtitle");
 const ck=await p.$$eval(".tc-check-row .lbl",e=>e.map(x=>x.textContent));
 check(ck[2]==="E&O Certificate"&&ck[3]==="AHIP Certification ( optional )"&&ck[4]==="PDB Form ( optional )","checklist labels: "+ck.slice(2,5).join(" | "));
 const need=await p.$$eval(".tc-list li",e=>e.map(x=>x.textContent));
 check(need[2]==="E&O Certificate"&&need[3]==="AHIP Certification ( optional )"&&need[4]==="PDB Form ( optional )","Step 1 list labels");
 check(!(await p.evaluate(()=>[...document.querySelectorAll(".tc-card h3")].some(h=>h.textContent==="Submission Progress"))),"Submission Progress replaced");
 check(await p.$("button.nh-send[disabled]")!==null,"Send disabled until something is picked");
 await p.screenshot({path:OUT+"/desktop-onboarding-top.png"});
 const res=await p.$$eval(".gt-resource-link",els=>els.map(a=>[a.textContent,a.href,a.target]));
 check(JSON.stringify(res)===JSON.stringify([["Mobile","https://gt-communication-hub.aguetterman.chatgpt.site/","_blank"],["Desktop","https://guettermanfinancialgroup.com/gthub","_blank"],["All in one","https://arc.naaleads.com/sign-in","_blank"]]),"v57: three resource buttons and exact URLs");
 check(await p.$eval(".gt-next",el=>el.parentElement.classList.contains("gt-right")&&el.previousElementSibling.classList.contains("gt-help")),"v57: resources beneath carrier help in right column");
 check(await p.$eval(".gt-nx-h",el=>el.getAttribute("aria-expanded")==="true"),"v57: accordion starts expanded");
 await p.click(".gt-nx-h");check(await p.locator(".gt-nx-b").isHidden(),"v57: accordion collapses");
 await p.click(".gt-jump");check(await p.locator(".gt-nx-b").isVisible(),"v57: left shortcut reopens resources");
 await p.click(".gt-nx-h");await p.click(".gt-nx-h");check(await p.locator(".gt-nx-b").isVisible(),"v57: right accordion reopens");
 // pick via checklist and via chip
 await p.click(".tc-check-row:nth-of-type(5)");      // PDB (rows follow h3 + p)
 await p.waitForTimeout(150);
 let chips=await p.$$eval(".nh-chip",e=>e.map(x=>[x.textContent,x.classList.contains("on")]));
 check(chips.filter(x=>x[1]).length===1,"clicking a checklist row selects its chip: "+chips.filter(x=>x[1]).map(x=>x[0]));
 await p.click(".nh-chip:nth-child(4)"); await p.waitForTimeout(150);   // AHIP
 const rowsOn=await p.$$eval(".tc-check-row",e=>e.filter(x=>x.querySelector(".tc-cbx.on")).map(x=>x.querySelector(".lbl").textContent));
 check(rowsOn.length===2,"clicking a chip ticks the checklist row: "+rowsOn.join(", "));
 check(await p.$$eval(".tc-nh-tag",e=>e.length)===2,"rows show a Need help tag");
 check(/2 of 6/.test(await p.$eval(".nh-count",e=>e.textContent)),"count shows 2 of 6");
 const nhEl=await p.$(".nh-chips"); await nhEl.scrollIntoViewIfNeeded();
 await p.screenshot({path:OUT+"/desktop-onboarding-picker.png"});
 await p.click(".nh-send"); await p.waitForTimeout(600);
 const w=await p.evaluate(()=>Object.entries(window.__DB).filter(([k])=>k.startsWith("helpRequests/")).map(([k,v])=>v));
 check(w.length===1&&w[0].teamId==="409D-37M-1W6A-A79"&&w[0].status==="needsresponse"&&w[0].reply===""&&w[0].type==="question","help request written to helpRequests");
 check(w[0]&&/AHIP Certification/.test(w[0].subject)&&/PDB Form/.test(w[0].subject)&&!/optional/i.test(w[0].body),"subject/body list the picked documents: "+(w[0]&&w[0].subject));
 check(await p.$eval(".nh-note",e=>e.classList.contains("ok")&&/Sent/.test(e.textContent)),"success note shown");
 await p.waitForTimeout(900);
 const st=await p.evaluate(()=>window.__DB["employeeState/emp1"]);
 check(st&&Array.isArray(st.needHelp)&&st.needHelp.filter(Boolean).length===2,"selection saved to the employee's cloud record");
 const docSub=await p.evaluate(()=>Object.keys(window.__DB).filter(k=>k.startsWith("docSubmissions/")).length);
 check(docSub===0,"picker does not tick the employer's Documents tab");
 // Message Management
 await p.click('.d1-rail .d1i[data-item="help"]'); await p.waitForTimeout(500);
 check(await p.evaluate(()=>!!document.querySelector(".tch-top")&&/Need Help\?/.test(document.querySelector(".tch-top").textContent)),"Message Management opens the Need Help page");
 check(await p.$eval(".d1-rail .d1i.on .d1i-label",e=>e.textContent)==="Message Management","Message Management highlighted");
 check(await p.evaluate(()=>location.hash)==="#help","URL is #help");
 check(await p.evaluate(()=>!document.querySelector(".tc-extras")&&!/Need an AHIP sponsorship|NIPR PDB Report/.test(document.body.innerText)),"v51: no AHIP sponsorship card or PDB tutorial on Message Management");
 check(await p.evaluate(()=>[...document.querySelectorAll(".tch-subj")].some(x=>/Help obtaining/.test(x.textContent))),"the request shows in Previous Questions / Messages");
 await p.screenshot({path:OUT+"/desktop-message-management.png"});
 // Messages
 await p.click('.d1-rail .d1i[data-item="step-3"]'); await p.waitForTimeout(500);
 check(await p.$eval(".tc-title",e=>e.textContent)==="Messages","Messages page title");
 check(await p.$eval(".d1-rail .d1i.on .d1i-label",e=>e.textContent)==="Messages","Messages highlighted");
 await p.screenshot({path:OUT+"/desktop-messages.png"});
 // back to Onboarding; bottom help card
 await p.click('.d1-rail .d1i[data-item="step-1"]'); await p.waitForTimeout(400);
 check(await p.$(".gt-row")!==null,"back on Onboarding");
 check(await p.evaluate(()=>/Need an AHIP sponsorship/.test(document.body.innerText)&&/NIPR PDB Report step by step tutorial/.test(document.body.innerText)),"v51: AHIP sponsorship card and PDB tutorial still on Onboarding");
 await p.click(".d1-rail .d1help"); await p.waitForTimeout(400);
 check(await p.$(".tch-top")!==null,"Need help? card still opens the help page");
 check(await p.evaluate(()=>!/Need an AHIP sponsorship|NIPR PDB Report/.test(document.body.innerText)),"v51: not on the Need Help page either");
 // deep link
 await p.goto(base+"/hiring/employee/#help"); await p.waitForTimeout(1600);
 check(await p.$(".tch-top")!==null,"deep link #help opens Message Management");
 check(errs.filter(e=>!/Failed to load resource|net::ERR/.test(e)).length===0,"no page errors"+(errs.length?": "+errs.slice(0,3).join(" | "):""));
 await c.close();
 // ---------- phone ----------
 console.log("Dialed1n employee (phone 390px)");
 ({c,p,errs}=await open("409D-37M-1W6A-A79",{width:390,height:844}));
 check(await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),"no sideways scrolling on a phone");
 await p.screenshot({path:OUT+"/phone-onboarding.png",fullPage:true});
 await c.close();
 // ---------- Affordacare ----------
 console.log("Affordacare employee");
 ({c,p,errs}=await open("709D-37M-1W6A-A79"));
 await p.waitForTimeout(600);
 const al=await labels(p);
 check(!al.includes("Message Management"),"no Message Management tab: "+JSON.stringify(al));
 check(await p.$(".gt-row")===null,"no GT invite");
 check(await p.evaluate(()=>[...document.querySelectorAll(".tc-card h3")].some(h=>h.textContent==="Submission Progress")),"Submission Progress kept");
 check(await p.evaluate(()=>[...document.querySelectorAll(".tc-card h3")].some(h=>h.textContent==="Upload Documents")),"Upload Documents kept");
 const ack=await p.$$eval(".tc-check-row .lbl",e=>e.map(x=>x.textContent));
 check(ack[3]==="FFM Certification"&&ack[4]==="PDB Form","Affordacare labels unchanged: "+ack.slice(2,5).join(" | "));
 await c.close();
 console.log(`\n${passed} passed, ${failed} failed`);
 await b.close(); srv.close(); process.exit(failed?1:0);
})().catch(e=>{console.error(e);process.exit(1)});
