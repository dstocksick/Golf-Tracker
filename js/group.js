/* ---------- groups: my groups, join, create, invite ---------- */
// An invite link ends in #join=CODE. The part after # never reaches a web server.
// The code is kept until the person has signed in or made an account.
function readInviteLink(){
  const found = location.hash.match(/^#join=([A-Za-z0-9]{6})$/);
  if(!found) return;
  store('golf.join', found[1].toUpperCase());
  history.replaceState(null, '', location.pathname + location.search);
}
readInviteLink();
window.addEventListener('hashchange', ()=>{ readInviteLink(); render(); });
// Called on every render once signed in: show the join view with the code filled in.
function openPendingInvite(){
  const code = store('golf.join');
  if(!code) return;
  store('golf.join', '');
  groupState().code = code;
  route = { view:'group-join', params:{} };
}

function groupState(){ return formState('__groupState', ()=>({newName:'', code:'', guest:'', open:null, guestsOpen:false, invite:false, manage:false, error:null, message:null, busy:false})); }

async function groupAction(st, work, done){
  st.error = null; st.message = null; st.busy = true; render();
  try{ const out = await work(); if(done) done(out); }
  catch(e){ st.error = e.message; }
  st.busy = false;
  render();
}

function goGroups(view){
  const st = groupState();
  st.error = null; st.message = null;
  go(view);
}

// After joining or creating: back to the list with that group open.
function showGroup(st, gid, message){
  currentGroupId = gid; store('golf.group', gid);
  st.open = gid; st.invite = false; st.manage = false;
  go('group');
  st.message = message;
}

// One box for both kinds of invite code.
function renderJoinCode(app){
  const st = groupState();
  const card = el('div',{class:'card'},[el('h3',{style:'margin-top:0;'},'Have an invite code?')]);
  card.appendChild(field('Group or event code', boundInput(st,'code',{autocomplete:'off',autocapitalize:'characters',maxlength:'6'})));
  card.appendChild(el('button',{class:'btn',disabled:st.busy,onclick:()=>groupAction(st, ()=>api('join',{code:st.code}), out=>{
    st.code = '';
    const message = out.already ? 'You are already in '+out.name+'.' : 'Joined '+out.name+'.';
    if(out.kind==='group' && route.view==='group-join') showGroup(st, out.id, message);
    else{
      if(out.kind==='group'){ currentGroupId = out.id; store('golf.group', out.id); }
      st.message = message;
    }
  })},'Join'));
  if(st.error) card.appendChild(errorText(st.error));
  if(st.message) card.appendChild(okText(st.message));
  app.appendChild(card);
}

const backToGroups = () => el('button',{class:'link-btn',style:'margin-bottom:10px;',onclick:()=>goGroups('group')},'‹ My groups');

function renderGroupJoin(app){
  app.appendChild(backToGroups());
  renderJoinCode(app);
}

function renderGroupCreate(app){
  const st = groupState();
  app.appendChild(backToGroups());
  const card = el('div',{class:'card'},[el('h3',{style:'margin-top:0;'},'Create a group')]);
  card.appendChild(field('Group name', boundInput(st,'newName',{maxlength:'60'})));
  card.appendChild(el('button',{class:'btn',disabled:st.busy,onclick:()=>groupAction(st, ()=>api('createGroup',{name:st.newName}), out=>{
    st.newName = '';
    showGroup(st, out.gid, 'Group created.');
  })},'Create group'));
  if(st.error) card.appendChild(errorText(st.error));
  app.appendChild(card);
}

// Guests I added that someone says they are.
function renderClaims(app, st){
  const claims = visiblePlayers.filter(p=>!p.uid && p.claimUid && (p.ownerId===me.uid || isAppAdmin));
  if(!claims.length) return;
  const card = el('div',{class:'card'},[el('h3',{style:'margin-top:0;'},'Requests to claim history')]);
  claims.forEach(p=>{
    const claimer = playerDoc(p.claimUid);
    card.appendChild(el('div',{class:'player-line',style:'flex-wrap:wrap;gap:6px;'},[
      el('div',{style:'font-size:14px;'}, `${claimer ? claimer.name : 'Someone'} says they are ${p.name}`),
      el('div',{style:'display:flex;gap:12px;'},[
        el('button',{class:'link-btn',onclick:()=>groupAction(st, ()=>api('claimDecision',{playerId:p.id, approve:true}), ()=>{ st.message='Approved.'; })},'Approve'),
        el('button',{class:'link-btn',style:'color:var(--danger);',onclick:()=>groupAction(st, ()=>api('claimDecision',{playerId:p.id, approve:false}))},'Reject')
      ])
    ]));
  });
  app.appendChild(card);
}

// The app sends nothing itself: the message goes from the person's own phone.
function inviteBox(st, group, admin){
  const link = location.origin + location.pathname + '#join=' + group.inviteCode;
  const subject = `Join ${group.name} on FlagstickIQ`;
  const message = `${subject}: ${link} (invite code ${group.inviteCode})`;
  const box = el('div',{class:'team-block',style:'margin-top:10px;'});
  box.appendChild(el('div',{class:'muted'},'Invite code'));
  box.appendChild(el('div',{style:'font-size:22px;font-weight:700;letter-spacing:3px;margin-bottom:8px;'}, group.inviteCode));
  const buttons = el('div',{style:'display:flex;gap:8px;flex-wrap:wrap;'});
  const linkButton = (label, href) => el('a',{class:'btn small',href,style:'text-decoration:none;'}, label);
  if(navigator.share){
    buttons.appendChild(el('button',{class:'btn small',onclick:()=>navigator.share({text:message}).catch(()=>{})},'Send invite'));
  }else{
    // iPhones want &body= and everything else ?body=.
    const sep = /iPhone|iPad|iPod/.test(navigator.userAgent) ? '&' : '?';
    buttons.appendChild(linkButton('Text it', `sms:${sep}body=${encodeURIComponent(message)}`));
    buttons.appendChild(linkButton('Email it', `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}`));
  }
  box.appendChild(buttons);
  box.appendChild(el('div',{class:'small-note',style:'margin-top:8px;'},'Anyone with this code can join and see the group’s rounds.'));
  if(admin) box.appendChild(confirmAction('code:'+group.id, 'New code', ()=>guarded(()=>groupRef(group.id).update({inviteCode: inviteCodeNew()})), 'Old code stops working. Continue?'));
  return box;
}

// What is inside an opened group. players and rounds belong to the current group.
function groupDetails(st, group){
  const admin = isGroupAdmin(group.id);
  const box = el('div',{style:'margin-top:8px;'});
  // Members are the group. Guests belong to whoever added them, so they are listed apart.
  const sorted = players.slice().sort((a,b)=>a.name.localeCompare(b.name));
  const line = (p, into)=>{
    const avg = playerAvg(p.id);
    const isMember = !!p.uid;
    const tags = [isMember ? (group.adminIds.includes(p.uid) ? 'Admin' : 'Member') : 'Guest'];
    if(p.id===me.uid) tags.push('You');
    const actions = [];
    if(!isMember && !p.claimUid) actions.push(el('button',{class:'link-btn',onclick:()=>groupAction(st, ()=>api('requestClaim',{playerId:p.id}), ()=>{ st.message='Asked. Whoever added them has to approve it.'; })},'This is me'));
    if(!isMember && p.claimUid===me.uid) actions.push(el('span',{class:'muted'},'Waiting for approval'));
    if(st.manage && !isMember && (p.ownerId===me.uid || isAppAdmin)) actions.push(confirmAction('guest:'+p.id, 'Remove', ()=>guarded(()=>playerRef(p.id).delete()), 'Remove?'));
    if(st.manage && isMember && admin && p.uid!==me.uid){
      const isAdm = group.adminIds.includes(p.uid);
      actions.push(el('button',{class:'link-btn',onclick:()=>groupAction(st, ()=>api('setAdmin',{gid:group.id, memberUid:p.uid, admin:!isAdm}))}, isAdm ? 'Remove admin' : 'Make admin'));
      actions.push(confirmAction('member:'+p.uid, 'Remove', ()=>groupAction(st, ()=>api('removeMember',{gid:group.id, memberUid:p.uid})), 'Remove from group?'));
    }
    into.appendChild(el('div',{class:'player-line',style:'flex-wrap:wrap;gap:6px;'},[
      el('button',{style:'background:none;border:0;padding:0;color:inherit;font:inherit;text-align:left;cursor:pointer;',onclick:()=>go('player',{pid:p.id})},[
        el('div',{style:'font-weight:600;color:var(--sky);'}, p.name+' ›'),
        el('div',{class:'muted'}, tags.join(' · ')+' · '+(avg!==null ? 'avg '+avg.toFixed(1) : 'no rounds'))
      ]),
      el('div',{style:'display:flex;gap:12px;align-items:center;flex-wrap:wrap;'}, actions)
    ]));
  };
  sorted.filter(p=>p.uid).forEach(p=>line(p, box));

  const guests = sorted.filter(p=>!p.uid);
  const section = el('details',{style:'margin-top:10px;'});
  section.open = st.guestsOpen;
  section.addEventListener('toggle', ()=>{ st.guestsOpen = section.open; });
  section.appendChild(el('summary',{style:'cursor:pointer;font-weight:600;color:var(--sky);'}, 'Guests ('+guests.length+')'));
  section.appendChild(el('div',{class:'small-note',style:'margin-top:6px;'},'Added by members. They have no sign-in and are not in the group.'));
  guests.forEach(p=>line(p, section));
  section.appendChild(el('div',{style:'display:flex;gap:8px;margin-top:12px;'},[
    boundInput(st,'guest',{placeholder:'Add a guest player',maxlength:'30'}),
    el('button',{class:'btn secondary',onclick:async()=>{
      const name = st.guest.trim();
      if(!name) return;
      st.guest = '';
      await createGuest(uid(), name);
    }},'Add')
  ]));
  box.appendChild(section);

  box.appendChild(el('button',{class:'btn',style:'width:100%;margin-top:12px;',onclick:()=>{ st.invite = !st.invite; render(); }}, st.invite ? 'Close invite' : 'Invite someone'));
  if(st.invite) box.appendChild(inviteBox(st, group, admin));

  box.appendChild(el('div',{class:'row',style:'margin-top:12px;'},[
    el('button',{class:'link-btn',onclick:()=>go('teams')},'Suggest balanced teams'),
    el('button',{class:'link-btn',onclick:()=>{ st.manage = !st.manage; render(); }}, st.manage ? 'Done' : 'Manage')
  ]));
  if(st.manage) box.appendChild(el('div',{style:'text-align:center;margin-top:12px;'},
    confirmAction('leave:'+group.id, 'Leave '+group.name, ()=>groupAction(st, ()=>api('leaveGroup',{gid:group.id}), ()=>{ st.message='You left the group.'; st.open = null; st.manage = false; }), 'Leave this group?')));
  return box;
}

// Opening a group also makes it the one the rest of the app shows.
function toggleGroup(st, gid){
  st.invite = false; st.manage = false; st.guestsOpen = false; st.error = null; st.message = null; st.guest = '';
  st.open = st.open===gid ? null : gid;
  if(st.open && gid!==currentGroupId){
    currentGroupId = gid; store('golf.group', gid);
    ['__teamsState','__teamResultsState','__historyExpanded'].forEach(k=>{ delete window[k]; });
  }
  render();
}

// One person's finished rounds that I am allowed to see, newest first.
function renderPlayerHistory(app){
  const pid = route.params.pid;
  app.appendChild(backToGroups());
  const list = visibleRounds.filter(r=>!r.deletedAt && r.complete!==false && (r.playerIds||[]).includes(pid) && !((r.scores||{})[pid]||{}).former).sort(byDateDesc);
  const known = playerDoc(pid);
  const card = el('div',{class:'card'},[el('h3',{style:'margin-top:0;'}, known ? known.name : (list.length ? nameOf(list[0], pid) : 'Player'))]);
  if(!list.length) card.appendChild(el('div',{class:'empty'},'No rounds to show.'));
  list.forEach(r=>{
    const s = (r.scores||{})[pid] || {};
    const hasCard = Array.isArray(s.holes);
    const par = roundPar(r);
    const toPar = par && validHoles(s.holes) ? ' ('+toParText(holesToPar(s.holes, par))+')' : '';
    const attrs = {class:'player-line'+(hasCard ? ' round-item' : '')};
    if(hasCard) attrs.onclick = ()=>go('player-round',{id:r.id, pid, from:'player'});
    card.appendChild(el('div',attrs,[
      el('div',{},[el('div',{style:'font-weight:600;'}, `${r.date} — ${r.course||'No course'}`),
        el('div',{class:'muted'}, (r.type==='personal' ? 'Just me' : 'With others')+(hasCard ? '' : ' · no hole scores'))]),
      el('div',{style:'font-weight:700;white-space:nowrap;'}, (scoreOf(r,pid).gross || '–')+toPar+(hasCard ? ' ›' : ''))
    ]));
  });
  app.appendChild(card);
}

function renderGroup(app){
  const st = groupState();
  if(st.error) app.appendChild(errorText(st.error));
  if(st.message) app.appendChild(okText(st.message));
  renderClaims(app, st);

  app.appendChild(el('h3',{style:'margin:0 0 10px;'},'My groups'));
  if(!groups.length) app.appendChild(el('div',{class:'card'},[el('div',{class:'empty'},'You are not in a group yet.')]));
  groups.forEach(g=>{
    const open = st.open===g.id && g.id===currentGroupId;
    const card = el('div',{class:'card'});
    card.appendChild(el('button',{'aria-expanded':String(open),style:'display:flex;justify-content:space-between;align-items:center;gap:8px;width:100%;background:none;border:0;padding:0;color:inherit;font-size:16px;font-weight:700;text-align:left;cursor:pointer;',onclick:()=>toggleGroup(st, g.id)},[
      el('span',{}, g.name), el('span',{class:'muted'}, open ? '▾' : '›')
    ]));
    if(open) card.appendChild(groupDetails(st, g));
    app.appendChild(card);
  });

  app.appendChild(el('button',{class:'btn',style:'width:100%;margin-bottom:10px;',onclick:()=>goGroups('group-join')},'Join group'));
  app.appendChild(el('button',{class:'btn secondary',style:'width:100%;',onclick:()=>goGroups('group-create')},'Create new group'));
}

const MONEY_RULE = 'Use quarter amounts, with the refund no bigger than the buy-in.';
// The money settings fields. st keeps the values being edited in st.money.
function moneyDetails(st, disabled){
  const m = st.money;
  const d = el('details',{class:'card'});
  d.open = !!st.moneyOpen;
  d.addEventListener('toggle', ()=>{ st.moneyOpen = d.open; });
  d.appendChild(el('summary',{},'Money games'));
  const num = (label, key)=>{
    const i = el('input',{type:'number',inputmode:'decimal',step:'0.25',min:'0', disabled:!!disabled});
    i.value = m[key];
    i.addEventListener('input', ()=>{ m[key] = Number(i.value); });
    return field(label, i);
  };
  d.appendChild(checkRow('Team pot (skins and winner refund)', m.potOn, v=>{ m.potOn = v; render(); }, disabled));
  if(m.potOn){
    d.appendChild(num('Buy-in per player ($)','buyIn'));
    d.appendChild(num('Refund to each winning team member ($)','refund'));
    d.appendChild(checkRow('Greenies', m.greeniesOn, v=>{ m.greeniesOn = v; render(); }, disabled));
    if(m.greeniesOn) d.appendChild(num('Greenie value, times number of players ($)','greenie'));
  }
  d.appendChild(checkRow('Bet on dots', m.dotsOn, v=>{ m.dotsOn = v; render(); }, disabled));
  if(m.dotsOn) d.appendChild(num('Value per dot ($)','dot'));
  return d;
}
// A clean copy of the settings, or null if the amounts are not usable.
function cleanMoney(m){
  const out = {};
  Object.keys(DEFAULT_MONEY).forEach(k=>{ out[k] = typeof DEFAULT_MONEY[k]==='boolean' ? !!m[k] : Number(m[k]); });
  const bad = ['buyIn','refund','greenie','dot'].some(k=>!(out[k]>=0) || Math.abs(out[k]*4 - Math.round(out[k]*4))>1e-9);
  return bad || out.refund>out.buyIn ? null : out;
}
