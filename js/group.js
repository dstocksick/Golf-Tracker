/* ---------- groups: join, create, members, money rules, removed rounds ---------- */
function groupState(){ return formState('__groupState', ()=>({newName:'', code:'', guest:'', error:null, message:null, busy:false, money:null})); }

async function groupAction(st, work, done){
  st.error = null; st.message = null; st.busy = true; render();
  try{ const out = await work(); if(done) done(out); }
  catch(e){ st.error = e.message; }
  st.busy = false;
  render();
}

// One box for both kinds of invite code.
function renderJoinCode(app){
  const st = groupState();
  const card = el('div',{class:'card'},[el('h3',{style:'margin-top:0;'},'Have an invite code?')]);
  card.appendChild(field('Group or event code', boundInput(st,'code',{autocomplete:'off',autocapitalize:'characters',maxlength:'6'})));
  card.appendChild(el('button',{class:'btn',disabled:st.busy,onclick:()=>groupAction(st, ()=>api('join',{code:st.code}), out=>{
    st.code = '';
    if(out.kind==='group'){ currentGroupId = out.id; store('golf.group', out.id); }
    st.message = out.already ? 'You are already in '+out.name+'.' : 'Joined '+out.name+'.';
  })},'Join'));
  if(route.view!=='group'){
    if(st.error) card.appendChild(errorText(st.error));
    if(st.message) card.appendChild(okText(st.message));
  }
  app.appendChild(card);
}

function renderJoinCreate(app){
  const st = groupState();
  renderJoinCode(app);
  const card = el('div',{class:'card'},[el('h3',{style:'margin-top:0;'}, groups.length ? 'Create another group' : 'Create a group')]);
  card.appendChild(field('New group name', boundInput(st,'newName',{maxlength:'60'})));
  card.appendChild(el('button',{class:'btn secondary',disabled:st.busy,onclick:()=>groupAction(st, ()=>api('createGroup',{name:st.newName}), out=>{
    st.newName = ''; currentGroupId = out.gid; store('golf.group', out.gid); st.message = 'Group created.';
  })},'Create group'));
  app.appendChild(card);
}

function renderGroup(app){
  const st = groupState();
  const group = currentGroup();
  if(st.error) app.appendChild(errorText(st.error));
  if(st.message) app.appendChild(okText(st.message));
  if(!group){ renderJoinCreate(app); return; }
  const admin = isGroupAdmin(group.id);
  const mine = myPlayerId(group.id);

  const head = el('div',{class:'card'});
  head.appendChild(el('h3',{style:'margin:0 0 6px;'}, group.name));
  if(groups.length>1) head.appendChild(field('Switch group', selectOf(groups.map(g=>[g.id,g.name]), group.id, switchGroup)));
  head.appendChild(el('div',{class:'row'},[
    el('div',{},[el('div',{class:'muted'},'Invite code'), el('div',{style:'font-size:22px;font-weight:700;letter-spacing:3px;'}, group.inviteCode)]),
    admin ? confirmAction('code:'+group.id, 'New code', ()=>guarded(()=>groupRef().update({inviteCode: Math.random().toString(36).slice(2,8).toUpperCase()})), 'Old code stops working. Continue?') : null
  ]));
  head.appendChild(el('div',{class:'small-note'},'Friends create an account, then enter this code on their Group or Events tab.'));
  app.appendChild(head);

  const claims = players.filter(p=>p.claimUid && !p.uid);
  if(admin && claims.length){
    const card = el('div',{class:'card'},[el('h3',{style:'margin-top:0;'},'Requests to claim history')]);
    claims.forEach(p=>{
      const claimer = players.find(x=>x.uid===p.claimUid);
      card.appendChild(el('div',{class:'player-line'},[
        el('div',{style:'font-size:14px;'}, `${claimer ? claimer.name : 'A member'} says they are ${p.name}`),
        el('div',{style:'display:flex;gap:12px;'},[
          el('button',{class:'link-btn',onclick:()=>groupAction(st, ()=>api('claimDecision',{gid:group.id, playerId:p.id, approve:true}), ()=>{ st.message='Approved.'; })},'Approve'),
          el('button',{class:'link-btn',style:'color:var(--danger);',onclick:()=>groupAction(st, ()=>api('claimDecision',{gid:group.id, playerId:p.id, approve:false}))},'Reject')
        ])
      ]));
    });
    app.appendChild(card);
  }

  const list = el('div',{class:'card'},[el('h3',{style:'margin-top:0;'},'Players')]);
  const myHistory = rounds.some(r=>(r.playerIds||[]).includes(mine));
  players.slice().sort((a,b)=>a.name.localeCompare(b.name)).forEach(p=>{
    const avg = playerAvg(p.id);
    const isMember = !!p.uid;
    const tags = [isMember ? (group.adminIds.includes(p.uid) ? 'Admin' : 'Member') : 'Guest'];
    if(p.id===mine) tags.push('You');
    const actions = [];
    if(!isMember && !myHistory && !p.claimUid) actions.push(el('button',{class:'link-btn',onclick:()=>guarded(()=>groupRef().collection('players').doc(p.id).update({claimUid:me.uid}))},'This is me'));
    if(!isMember && p.claimUid===me.uid) actions.push(el('span',{class:'muted'},'Waiting for approval'));
    if(!isMember && admin) actions.push(confirmAction('guest:'+p.id, 'Remove', ()=>guarded(()=>groupRef().collection('players').doc(p.id).delete()), 'Remove?'));
    if(isMember && admin && p.uid!==me.uid){
      const isAdm = group.adminIds.includes(p.uid);
      actions.push(el('button',{class:'link-btn',onclick:()=>groupAction(st, ()=>api('setAdmin',{gid:group.id, memberUid:p.uid, admin:!isAdm}))}, isAdm ? 'Remove admin' : 'Make admin'));
      actions.push(confirmAction('member:'+p.uid, 'Remove', ()=>groupAction(st, ()=>api('removeMember',{gid:group.id, memberUid:p.uid})), 'Remove from group?'));
    }
    list.appendChild(el('div',{class:'player-line',style:'flex-wrap:wrap;gap:6px;'},[
      el('div',{},[el('div',{style:'font-weight:600;'}, p.name), el('div',{class:'muted'}, tags.join(' · ')+' · '+(avg!==null ? 'avg '+avg.toFixed(1) : 'no rounds'))]),
      el('div',{style:'display:flex;gap:12px;align-items:center;flex-wrap:wrap;'}, actions)
    ]));
  });
  list.appendChild(el('div',{style:'display:flex;gap:8px;margin-top:12px;'},[
    boundInput(st,'guest',{placeholder:'Add a guest player',maxlength:'30'}),
    el('button',{class:'btn',onclick:async()=>{
      const name = st.guest.trim();
      if(!name) return;
      st.guest = '';
      await guarded(()=>groupRef().collection('players').doc(uid()).set({name, scorecardName:'', uid:null, claimUid:null}));
    }},'Add')
  ]));
  app.appendChild(list);

  app.appendChild(el('button',{class:'btn secondary',style:'width:100%;margin-bottom:14px;',onclick:()=>go('teams')},'Suggest balanced teams'));

  renderMoneySettings(app, group, admin);
  if(admin) renderRemovedRounds(app, group);
  renderJoinCreate(app);

  app.appendChild(el('div',{style:'text-align:center;margin:6px 0;'},
    confirmAction('leave:'+group.id, 'Leave '+group.name, ()=>groupAction(st, ()=>api('leaveGroup',{gid:group.id}), ()=>{ st.message='You left the group.'; }), 'Leave this group?')));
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
  d.appendChild(checkRow('Dots', m.dotsOn, v=>{ m.dotsOn = v; render(); }, disabled));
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

function renderMoneySettings(app, group, admin){
  const st = groupState();
  if(!st.money || st.money.gid!==group.id) st.money = {gid:group.id, ...DEFAULT_MONEY, ...(group.money||{})};
  const d = moneyDetails(st, !admin);
  d.appendChild(el('div',{class:'small-note',style:'margin-bottom:8px;'}, admin ? 'Applies to rounds started from now on. Past rounds keep their values.' : 'Only a group admin can change these.'));
  if(admin) d.appendChild(el('button',{class:'btn',onclick:()=>{
    const out = cleanMoney(st.money);
    if(!out){ st.error = MONEY_RULE; render(); return; }
    st.error = null;
    guarded(()=>groupRef().update({money:out})).then(ok=>{ if(ok){ st.message='Money rules saved.'; render(); } });
  }},'Save money rules'));
  app.appendChild(d);
}

function renderRemovedRounds(app, group){
  const data = groupData[group.id];
  const cutoff = new Date(Date.now() - 30*86400000).toISOString();
  const removed = (data ? data.rounds : []).filter(r=>r.deletedAt && r.deletedAt > cutoff);
  if(!removed.length) return;
  const card = el('div',{class:'card'},[el('h3',{style:'margin-top:0;'},'Removed rounds'), el('div',{class:'small-note'},'Can be restored for 30 days.')]);
  removed.forEach(r=>{
    card.appendChild(el('div',{class:'player-line'},[
      el('div',{}, `${r.date} — ${r.course||'No course'}`),
      el('button',{class:'link-btn',onclick:()=>updateRoundFields(r.id,{deletedAt:null})},'Restore')
    ]));
  });
  app.appendChild(card);
}
