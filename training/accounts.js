/* Manager New Hires tab. Passwords live only in the form/request, never in
   app storage, roster state, success messages, or the profile database. */
'use strict';
window.TCAccounts=(function(){
  var pending=false;
  function e(value){return String(value==null?'':value).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
  function managerRole(role){return ['employer','manager','provider','admin'].indexOf(String(role||'').trim().toLowerCase())>=0;}
  function mount(root,scenarios,submissions){
    var published=scenarios.filter(function(s){return s.status==='published'}),members=[];
    root.innerHTML='<section class="panel account-panel"><header><h3>Create login</h3><span class="pill new">Team access</span></header><div class="pad">'+
      '<p class="help account-intro">Create an account for someone on your team. Employees open the training page; managers open this manager portal.</p>'+
      '<form id="account-form" autocomplete="off"><fieldset id="account-fields"><div class="account-grid">'+
      '<div class="field"><label for="account-first">First name</label><input id="account-first" name="firstName" autocomplete="given-name" maxlength="100" required /></div>'+
      '<div class="field"><label for="account-last">Last name</label><input id="account-last" name="lastName" autocomplete="family-name" maxlength="100" required /></div>'+
      '<div class="field"><label for="account-email">Email</label><input id="account-email" name="email" type="email" autocomplete="off" maxlength="254" required /></div>'+
      '<div class="field"><label for="account-role">Login as</label><select id="account-role" name="role"><option value="employee">Employee</option><option value="manager">Manager</option></select></div>'+
      '<div class="field account-password"><label for="account-password">Password</label><div class="account-password-row"><input id="account-password" name="password" type="password" autocomplete="new-password" minlength="6" maxlength="128" aria-describedby="account-password-help" required /><button class="btn ghost" type="button" id="account-show" aria-pressed="false">Show</button></div><p class="help" id="account-password-help">At least 6 characters. Your project’s password policy also applies.</p></div></div>'+
      '<button class="btn lg" type="submit" id="account-create">Create account</button></fieldset></form>'+
      '<div id="account-result" class="account-result" role="status" aria-live="polite" hidden></div></div></section>'+
      '<section class="panel"><header><h3>Team accounts &amp; training progress</h3><button class="btn ghost sm" id="accounts-refresh" type="button">Refresh list</button></header><div id="accounts-roster" aria-live="polite"><div class="empty">Loading team accounts…</div></div></section>';
    var form=root.querySelector('#account-form'),fields=root.querySelector('#account-fields'),pw=root.querySelector('#account-password');
    var result=root.querySelector('#account-result'),create=root.querySelector('#account-create'),roster=root.querySelector('#accounts-roster'),refresh=root.querySelector('#accounts-refresh');
    var serial=0;
    function paintRoster(error){
      if(!root.isConnected)return;
      var byUid={};
      members.forEach(function(p){byUid[p.uid]={name:p.name,email:p.email,role:p.role,status:p.status,done:{},last:0,waiting:0};});
      submissions.forEach(function(s){
        if(!byUid[s.uid])byUid[s.uid]={name:s.name,email:s.email,role:'employee',status:'active',done:{},last:0,waiting:0};
        var p=byUid[s.uid];p.done[s.scenarioId]=1;p.last=Math.max(p.last,s.submittedAtMs||0);if(!s.reviewed)p.waiting++;
      });
      var people=Object.keys(byUid).map(function(k){return byUid[k]}).sort(function(a,b){return b.last-a.last||String(a.name).localeCompare(String(b.name))});
      var html=error?'<div class="account-list-error">'+e(error)+' Progress from existing submissions is shown below.</div>':'';
      if(!people.length)html+='<div class="empty">'+(error?'No training submissions to show yet.':'No team accounts yet. Create the first login above.')+'</div>';
      else html+='<div class="account-table"><table class="tbl"><thead><tr><th>Name</th><th>Access</th><th>Progress</th><th class="hide-sm">Waiting on you</th><th class="hide-sm">Last activity</th></tr></thead><tbody>'+people.map(function(p){
        var count=published.filter(function(s){return p.done[s.id]}).length,pct=published.length?Math.round(count/published.length*100):0;
        return '<tr><td><div class="who"><span class="av">'+e(initials(p.name||p.email))+'</span><span><span class="nm">'+e(p.name||p.email)+'</span><div class="mini">'+e(p.email)+'</div></span></div></td><td><span class="pill '+(p.status==='disabled'?'warn':managerRole(p.role)?'new':'draft')+'">'+(p.status==='disabled'?'Disabled':managerRole(p.role)?'Manager':'Employee')+'</span></td><td><div class="barwrap"><span class="bar"><i style="width:'+pct+'%"></i></span><span class="pct">'+count+'/'+published.length+'</span></div></td><td class="hide-sm">'+(p.waiting?'<span class="pill new">'+p.waiting+'</span>':'—')+'</td><td class="hide-sm">'+(p.last?when(p.last):'No training yet')+'</td></tr>';
      }).join('')+'</tbody></table></div>';
      roster.innerHTML=html;
    }
    async function load(){
      var run=++serial;refresh.disabled=true;
      try {var list=await Store.listTeamMembers();if(run!==serial||!root.isConnected)return;members=list;paintRoster();}
      catch(err){if(run===serial)paintRoster('Could not load team accounts. '+(err.code==='permission-denied'?'Publish the updated Firestore rules, then refresh the list.':'Try Refresh list again.'));}
      finally{if(run===serial)refresh.disabled=false;}
    }
    root.querySelector('#account-show').onclick=function(){var show=pw.type==='password';pw.type=show?'text':'password';this.textContent=show?'Hide':'Show';this.setAttribute('aria-pressed',String(show));};
    refresh.onclick=load;
    form.onsubmit=async function(event){
      event.preventDefault();if(pending||!form.reportValidity())return;
      var details={firstName:form.elements.firstName.value.trim(),lastName:form.elements.lastName.value.trim(),email:form.elements.email.value.trim(),password:pw.value,role:form.elements.role.value};
      if(!details.firstName||!details.lastName){result.hidden=false;result.className='account-result error';result.textContent='Enter a first and last name.';return;}
      pending=true;fields.disabled=true;create.textContent='Creating…';result.hidden=true;
      // Prevent navigation from discarding the result while provisioning.
      var nav=Array.prototype.map.call(document.querySelectorAll('.rail button'),function(node){var state={node:node,disabled:node.disabled};node.disabled=true;return state});
      try {
        var user=await Store.createAccount(details);
        if(!root.isConnected)return;
        form.reset();pw.type='password';var show=root.querySelector('#account-show');show.textContent='Show';show.setAttribute('aria-pressed','false');
        var at=members.findIndex(function(p){return p.uid===user.uid});if(at>=0)members[at]=user;else members.push(user);
        paintRoster();
        result.className='account-result success';result.textContent=user.name+' can now sign in as '+(managerRole(user.role)?'a manager':'an employee')+' with '+user.email+'. ';
        var link=document.createElement('a');link.href='login.html';link.target='_blank';link.rel='noopener';link.textContent='Open login page';result.appendChild(link);result.hidden=false;
      } catch(err) {
        if(root.isConnected){result.className='account-result error';result.textContent=err.message||'Could not create the account. Try again.';result.hidden=false;}
      } finally {
        details.password='';pw.value='';pending=false;fields.disabled=false;create.textContent='Create account';
        nav.forEach(function(s){s.node.disabled=s.disabled});
      }
    };
    load();
  }
  return {mount:mount,busy:function(){return pending}};
})();
