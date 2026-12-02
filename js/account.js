/* ---------- sign in, sign up, profile, account deletion ---------- */
const AUTH_MESSAGES = {
  'auth/email-already-in-use': 'That email already has an account. Sign in instead.',
  'auth/invalid-email': 'That email address does not look right.',
  'auth/invalid-credential': 'Email or password is wrong.',
  'auth/invalid-login-credentials': 'Email or password is wrong.',
  'auth/user-not-found': 'Email or password is wrong.',
  'auth/wrong-password': 'Email or password is wrong.',
  'auth/weak-password': 'Use at least 8 characters.',
  'auth/too-many-requests': 'Too many tries. Wait a few minutes.',
  'auth/network-request-failed': 'Cannot reach the server. Check your connection.',
  'auth/requires-recent-login': 'Sign out and back in, then try again.',
  'auth/operation-not-allowed': 'Verify the new email address first, then try again.'
};
function authMessage(e){ return AUTH_MESSAGES[e && e.code] || (e && e.message) || 'Something went wrong.'; }

function renderAuth(app){
  const st = formState('__authState', ()=>({mode:'signin', email:'', password:'', name:'', error:null, message:null, busy:false}));
  const creating = st.mode==='signup', resetting = st.mode==='reset';
  const card = el('div',{class:'card'});
  card.appendChild(el('h3',{style:'margin-top:0;'}, creating ? 'Create your account' : (resetting ? 'Reset your password' : 'Sign in')));
  const form = el('form',{novalidate:'novalidate'});
  if(creating) form.appendChild(field('Display name (what others see)', boundInput(st,'name',{autocomplete:'nickname',maxlength:'30'})));
  form.appendChild(field('Email', boundInput(st,'email',{type:'email',autocomplete:'email'})));
  if(!resetting) form.appendChild(field(creating ? 'Password (8 characters or more)' : 'Password',
    boundInput(st,'password',{type:'password',autocomplete: creating ? 'new-password' : 'current-password'})));
  form.appendChild(el('button',{class:'btn',type:'submit',style:'width:100%;',disabled:st.busy},
    st.busy ? 'Please wait…' : (creating ? 'Create account' : (resetting ? 'Email me a reset link' : 'Sign in'))));
  form.addEventListener('submit', async e=>{
    e.preventDefault();
    st.error = null; st.message = null;
    const email = (st.email||'').trim(), name = (st.name||'').trim();
    if(creating && !name){ st.error = 'Enter a display name.'; return render(); }
    if(!email){ st.error = 'Enter your email.'; return render(); }
    if(creating && (st.password||'').length<8){ st.error = 'Use at least 8 characters.'; return render(); }
    st.busy = true; render();
    try{
      if(resetting){
        await auth.sendPasswordResetEmail(email);
        st.message = 'If that email has an account, a reset link is on its way.';
      } else if(creating){
        const cred = await auth.createUserWithEmailAndPassword(email, st.password);
        await cred.user.updateProfile({displayName:name});
        await db.collection('users').doc(cred.user.uid).set({displayName:name, scorecardName:'', createdAt:new Date().toISOString()});
        delete window.__authState;
      } else {
        await auth.signInWithEmailAndPassword(email, st.password);
        delete window.__authState;
      }
    }catch(err){ st.error = authMessage(err); }
    st.busy = false;
    render();
  });
  card.appendChild(form);
  card.appendChild(errorText(st.error) || el('span'));
  card.appendChild(okText(st.message) || el('span'));
  const swap = mode => ()=>{ st.mode = mode; st.error = null; st.message = null; render(); };
  card.appendChild(el('div',{style:'display:flex;justify-content:space-between;gap:10px;margin-top:10px;'},[
    el('button',{class:'link-btn',onclick:swap(st.mode==='signin' ? 'signup' : 'signin')}, st.mode==='signin' ? 'Create an account' : 'Back to sign in'),
    st.mode==='signin' ? el('button',{class:'link-btn',onclick:swap('reset')},'Forgot password?') : null
  ]));
  app.appendChild(card);
}

async function reauthenticate(password){
  const cred = firebase.auth.EmailAuthProvider.credential(me.email, password);
  await me.reauthenticateWithCredential(cred);
  await me.getIdToken(true);
}

async function saveProfileNames(name, scorecardName){
  await db.collection('users').doc(me.uid).set({displayName:name, scorecardName}, {merge:true});
  await me.updateProfile({displayName:name});
  // Keep the name current in every group.
  for(const g of groups){
    const pid = g.playerOf && g.playerOf[me.uid];
    if(pid) await groupRef(g.id).collection('players').doc(pid).update({name, scorecardName});
  }
}

function downloadMyData(){
  const mine = new Set(groups.map(g=>g.playerOf && g.playerOf[me.uid]).filter(Boolean));
  mine.add(me.uid);
  const data = {
    email: me.email,
    profile,
    groups: groups.map(g=>g.name),
    rounds: allRounds().map(r=>{
      const pid = (r.playerIds||[]).find(p=>mine.has(p));
      return pid ? {date:r.date, course:r.course, type:r.type, scores:r.scores[pid]||null} : null;
    }).filter(Boolean)
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(data,null,2)], {type:'application/json'}));
  const a = el('a',{href:url, download:'my-golf-data.json'});
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(url), 2000);
}

function renderProfile(app){
  const st = formState('__profileState', ()=>({
    name: myName(), scorecardName: (profile && profile.scorecardName)||'', email: me.email||'',
    emailPassword:'', oldPassword:'', newPassword:'', deletePassword:'', confirmDelete:false, msg:{}
  }));
  const say = (key, text, bad)=>{ st.msg[key] = {text, bad}; render(); };
  const note = key => { const m = st.msg[key]; return m ? (m.bad ? errorText(m.text) : okText(m.text)) : el('span'); };

  const names = el('div',{class:'card'},[el('h3',{style:'margin-top:0;'},'Your profile')]);
  names.appendChild(field('Display name', boundInput(st,'name',{maxlength:'30'})));
  names.appendChild(field('Name as written on scorecards (optional)', boundInput(st,'scorecardName',{maxlength:'30'})));
  names.appendChild(el('button',{class:'btn',onclick:async()=>{
    const name = st.name.trim();
    if(!name) return say('names','Enter a display name.', true);
    try{ await saveProfileNames(name, st.scorecardName.trim()); say('names','Saved.'); }
    catch(e){ say('names', authMessage(e), true); }
  }},'Save'));
  names.appendChild(note('names'));
  app.appendChild(names);

  const mail = el('div',{class:'card'},[el('h3',{style:'margin-top:0;'},'Email'), el('div',{class:'muted',style:'margin-bottom:8px;'},'Only you can see this. Currently '+me.email)]);
  mail.appendChild(field('New email', boundInput(st,'email',{type:'email'})));
  mail.appendChild(field('Your password', boundInput(st,'emailPassword',{type:'password',autocomplete:'current-password'})));
  mail.appendChild(el('button',{class:'btn secondary',onclick:async()=>{
    try{
      await reauthenticate(st.emailPassword);
      await me.verifyBeforeUpdateEmail(st.email.trim());
      st.emailPassword = '';
      say('mail','Check the new address for a verification link. The change happens once you open it.');
    }catch(e){ say('mail', authMessage(e), true); }
  }},'Change email'));
  mail.appendChild(note('mail'));
  app.appendChild(mail);

  const pass = el('div',{class:'card'},[el('h3',{style:'margin-top:0;'},'Password')]);
  pass.appendChild(field('Current password', boundInput(st,'oldPassword',{type:'password',autocomplete:'current-password'})));
  pass.appendChild(field('New password (8 characters or more)', boundInput(st,'newPassword',{type:'password',autocomplete:'new-password'})));
  pass.appendChild(el('button',{class:'btn secondary',onclick:async()=>{
    if(st.newPassword.length<8) return say('pass','Use at least 8 characters.', true);
    try{
      await reauthenticate(st.oldPassword);
      await me.updatePassword(st.newPassword);
      st.oldPassword = ''; st.newPassword = '';
      say('pass','Password changed.');
    }catch(e){ say('pass', authMessage(e), true); }
  }},'Change password'));
  pass.appendChild(note('pass'));
  app.appendChild(pass);

  app.appendChild(el('div',{class:'card'},[
    el('div',{style:'display:flex;gap:10px;flex-wrap:wrap;'},[
      el('button',{class:'btn ghost',onclick:downloadMyData},'Download my data'),
      el('button',{class:'btn ghost',onclick:()=>auth.signOut()},'Sign out')
    ])
  ]));

  const del = el('div',{class:'card'},[
    el('h3',{style:'margin-top:0;color:var(--danger);'},'Delete account'),
    el('div',{style:'font-size:13.5px;line-height:1.5;margin-bottom:10px;'},
      'This permanently erases your login, profile, personal rounds, and your name and scores in team rounds. Other players keep their scores and results; your place shows as "Former player". It cannot be undone.')
  ]);
  del.appendChild(field('Enter your password to continue', boundInput(st,'deletePassword',{type:'password',autocomplete:'current-password'})));
  if(!st.confirmDelete){
    del.appendChild(el('button',{class:'btn danger',onclick:()=>{
      if(!st.deletePassword) return say('del','Enter your password first.', true);
      st.confirmDelete = true; st.msg.del = null; render();
    }},'Delete my account'));
  } else {
    del.appendChild(el('div',{style:'color:var(--danger);font-weight:700;margin-bottom:8px;'},'Are you sure? Everything above is erased for good.'));
    del.appendChild(el('div',{style:'display:flex;gap:10px;'},[
      el('button',{class:'btn danger',style:'flex:1;',onclick:async()=>{
        try{
          await reauthenticate(st.deletePassword);
          await api('deleteAccount');
          await auth.signOut();
        }catch(e){ st.confirmDelete = false; say('del', authMessage(e), true); }
      }},'Yes, delete forever'),
      el('button',{class:'btn ghost',style:'flex:1;',onclick:()=>{ st.confirmDelete = false; render(); }},'Cancel')
    ]));
  }
  del.appendChild(note('del'));
  app.appendChild(del);
}
