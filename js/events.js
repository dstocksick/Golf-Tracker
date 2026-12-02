/* ---------- events: players, rounds and combined standings, with or without a group ---------- */
function currentEvents(){ const d = currentGroupId && groupData[currentGroupId]; return d ? d.events : []; }
function eventOn(date, gid){ return allEvents().find(e=>(e.groupId||null)===(gid||null) && e.start && e.end && date>=e.start && date<=e.end) || null; }
function eventRoundList(eid){
  return allRounds().filter(r=>r.eventId===eid && !r.deletedAt).sort((a,b)=>a.date.localeCompare(b.date));
}
const inviteCodeNew = () => Array.from({length:6}, ()=>'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random()*32)]).join('');

// Combined money and scoring across the finished rounds of an event.
function eventStandings(list){
  const rows = {};
  const row = (round, pid)=>{
    if(!rows[pid]) rows[pid] = {pid, name:nameOf(round,pid), rounds:0, team:0, dots:0, gross:0, full:0};
    return rows[pid];
  };
  list.forEach(round=>{
    (round.playerIds||[]).forEach(pid=>{
      if(String(pid).startsWith('former-')) { row(round,pid); return; }
      const r = row(round,pid);
      r.rounds++;
      const s = (round.scores||{})[pid]||{};
      const full = validHoles(s.holes) || (!Array.isArray(s.holes) && s.gross>0);
      if(full){ r.gross += s.gross; r.full++; }
    });
    const bets = betsOf(round, teamResultsOf(round));
    if(bets) bets.rows.forEach(b=>{ row(round,b.pid).team += b.net; });
    const dots = dotsOf(round);
    const value = moneyOf(round).dot;
    dots.settlements.forEach(s=>{
      const amount = s.amount !== undefined ? s.amount : value;
      row(round,s.owed).dots += amount;
      row(round,s.owes).dots -= amount;
    });
  });
  return Object.values(rows).map(r=>({...r, total: Math.round((r.team+r.dots)*100)/100})).sort((a,b)=>b.total-a.total || a.name.localeCompare(b.name));
}

// Fewest payments that settle everyone up: biggest debtor pays biggest winner.
function settleUp(rows){
  const owed = rows.filter(r=>r.total>0.001).map(r=>({name:r.name, left:r.total})).sort((a,b)=>b.left-a.left);
  const owes = rows.filter(r=>r.total<-0.001).map(r=>({name:r.name, left:-r.total})).sort((a,b)=>b.left-a.left);
  const out = [];
  let i = 0, j = 0;
  while(i<owes.length && j<owed.length){
    const amount = Math.min(owes[i].left, owed[j].left);
    out.push({from:owes[i].name, to:owed[j].name, amount});
    owes[i].left -= amount; owed[j].left -= amount;
    if(owes[i].left<0.001) i++;
    if(owed[j].left<0.001) j++;
  }
  return out;
}

const signedMoney = n => (n<-0.001 ? '−' : (n>0.001 ? '+' : '')) + '$' + Math.abs(n).toFixed(2);
const moneyCell = n => el('td',{class: n<-0.001 ? 'money-neg' : (n>0.001 ? 'money-pos' : ''), style:'padding:6px 4px;white-space:nowrap;'}, signedMoney(n));

/* ---------- choosing players (events and rounds) ---------- */
// st needs {picked:Set, guests:[], guestName:''}. Guests typed here are new people.
function playerPicker(st, candidates, label){
  const wrap = el('div',{class:'field'},[el('label',{}, label||'Players')]);
  const all = [...candidates, ...st.guests.filter(g=>!candidates.some(c=>c.id===g.id))];
  all.slice().sort((a,b)=>a.name.localeCompare(b.name)).forEach(p=>{
    wrap.appendChild(checkRow(p.name + (p.uid ? (p.uid===me.uid ? ' (you)' : '') : ' · guest'), st.picked.has(p.id),
      v=>{ if(v) st.picked.add(p.id); else st.picked.delete(p.id); render(); }));
  });
  const add = ()=>{
    const name = (st.guestName||'').trim();
    if(!name) return;
    const guest = {id:uid(), name, uid:null};
    st.guests.push(guest); st.picked.add(guest.id); st.guestName = '';
    render();
  };
  const input = boundInput(st,'guestName',{placeholder:'Add a guest by name',maxlength:'30'});
  input.addEventListener('keydown', e=>{ if(e.key==='Enter'){ e.preventDefault(); add(); } });
  wrap.appendChild(el('div',{style:'display:flex;gap:8px;margin-top:6px;'},[input, el('button',{type:'button',class:'btn secondary',onclick:add},'Add')]));
  return wrap;
}
const eventPlayer = p => ({name:p.name, scorecardName:p.scorecardName||'', uid:p.uid||null, claimUid:null, noDots:false});
// Me as a candidate player when there is no group to take me from.
function selfPlayer(){ return {id:me.uid, name:myName(), scorecardName:(profile && profile.scorecardName)||'', uid:me.uid}; }

/* ---------- list and create ---------- */
function renderEvents(app){
  const list = allEvents();
  const card = el('div',{class:'card'},[el('h3',{style:'margin-top:0;'},'Events')]);
  if(!list.length) card.appendChild(el('div',{class:'empty'},'No events yet.'));
  list.forEach(e=>{
    const count = eventRoundList(e.id).length;
    const group = e.groupId ? groupOf(e.groupId) : null;
    card.appendChild(el('div',{class:'player-line round-item',onclick:()=>go('event',{id:e.id})},[
      el('div',{},[el('div',{style:'font-weight:600;'}, e.name),
        el('div',{class:'muted'}, `${e.start} to ${e.end} · ${count} round${count===1?'':'s'}${group ? ' · '+group.name : (e.groupId ? '' : ' · no group')}`)]),
      el('span',{class:'muted'},'›')
    ]));
  });
  app.appendChild(card);
  renderCreateEvent(app);
  renderJoinCode(app);
}

function renderCreateEvent(app){
  const st = formState('__eventState', ()=>({name:'', start:todayStr(), end:todayStr(), groupId:currentGroupId||'', picked:null, guests:[], guestName:'', money:{...DEFAULT_MONEY}, error:null}));
  if(st.groupId && !groupOf(st.groupId)) st.groupId = '';
  const group = st.groupId ? groupOf(st.groupId) : null;
  const myPid = group && group.playerOf && group.playerOf[me.uid];
  const candidates = group ? ((groupData[group.id]||{}).players||[]) : [selfPlayer()];
  if(!st.picked) st.picked = new Set([myPid || me.uid]);

  const form = el('div',{class:'card'},[el('h3',{style:'margin-top:0;'},'Create an event')]);
  form.appendChild(field('Name', boundInput(st,'name',{placeholder:'e.g. The 2027 Lake Open',maxlength:'60'})));
  form.appendChild(el('div',{style:'display:flex;gap:8px;'},[
    el('div',{style:'flex:1;min-width:0;'}, field('First day', boundInput(st,'start',{type:'date'}))),
    el('div',{style:'flex:1;min-width:0;'}, field('Last day', boundInput(st,'end',{type:'date'})))
  ]));
  if(groups.length) form.appendChild(field('Group', selectOf([...groups.map(g=>[g.id,g.name]), ['','No group']], st.groupId,
    v=>{ st.groupId = v; st.picked = null; render(); })));
  form.appendChild(playerPicker(st, candidates, 'Who is playing?'));
  form.appendChild(el('div',{class:'small-note',style:'margin-bottom:10px;'},group ? 'After creating it you get an invite code for people outside the group who have their own account.' : 'After creating it you get an invite code for people who have their own account.'));
  if(!group) form.appendChild(moneyDetails(st));
  form.appendChild(el('button',{class:'btn',onclick:async()=>{
    const name = st.name.trim();
    if(!name || !st.start || !st.end || st.end<st.start){ st.error = 'Enter a name and a first and last day.'; render(); return; }
    const money = group ? {...DEFAULT_MONEY, ...(group.money||{})} : cleanMoney(st.money);
    if(!money){ st.error = MONEY_RULE; render(); return; }
    const players = {};
    [...candidates, ...st.guests].filter(p=>st.picked.has(p.id)).forEach(p=>{ players[p.id] = eventPlayer(p); });
    const id = uid();
    const ok = await guarded(()=>db.collection('events').doc(id).set({
      name, start:st.start, end:st.end, ownerId:me.uid, groupId: group ? group.id : null,
      memberUids:[me.uid], playerOf: myPid ? {} : {[me.uid]:me.uid}, players, money, inviteCode:inviteCodeNew()
    }));
    if(ok){ delete window.__eventState; go('event',{id}); }
  }},'Create event'));
  if(st.error) form.appendChild(errorText(st.error));
  app.appendChild(form);
}

/* ---------- one event ---------- */
function renderEvent(app){
  const event = eventById(route.params.id);
  if(!event){ app.appendChild(el('div',{class:'card'},'Event not found.')); return; }
  const inEvent = eventRoundList(event.id);
  const done = inEvent.filter(r=>r.complete!==false);
  const canManage = isEventManager(event);
  const group = event.groupId ? groupOf(event.groupId) : null;

  app.appendChild(el('div',{class:'card'},[
    el('button',{class:'link-btn',onclick:()=>go('events')},'‹ Events'),
    el('h3',{style:'margin:4px 0 0;'}, event.name),
    el('div',{class:'muted'}, `${event.start} to ${event.end} · ${group ? group.name+' · ' : ''}${done.length} finished round${done.length===1?'':'s'}`)
  ]));

  const standings = eventStandings(done);
  const card = el('div',{class:'card'},[el('h3',{style:'margin-top:0;'},'Standings')]);
  if(!standings.length) card.appendChild(el('div',{class:'empty'},'Finish a round in this event to see standings.'));
  else {
    const t = el('table',{class:'results',style:'font-size:13px;'});
    t.appendChild(el('tr',{},[el('th',{},'Player'), el('th',{},'Rds'), el('th',{},'Avg'), el('th',{},'Team'), el('th',{},'Dots'), el('th',{},'Total')]));
    standings.forEach(r=>{
      t.appendChild(el('tr',{},[
        el('td',{style:'font-weight:600;'}, r.name), el('td',{}, String(r.rounds)),
        el('td',{}, r.full ? (r.gross/r.full).toFixed(1) : '–'),
        moneyCell(r.team), moneyCell(r.dots), moneyCell(r.total)
      ]));
    });
    card.appendChild(el('div',{style:'overflow-x:auto;'}, t));
    card.appendChild(el('div',{class:'small-note'},'Ranked by money won. Team is after buy-ins.'));
  }
  app.appendChild(card);

  const pays = settleUp(standings);
  if(pays.length){
    const settle = el('div',{class:'card'},[el('h3',{style:'margin-top:0;'},'Settle up')]);
    const ul = el('ul',{class:'settlement-list'});
    pays.forEach(p=>ul.appendChild(el('li',{},[document.createTextNode(`${p.from} pays ${p.to} `), el('span',{class:'money-pos'}, '$'+p.amount.toFixed(2))])));
    settle.appendChild(ul);
    app.appendChild(settle);
  }

  renderEventPlayers(app, event, canManage);

  const roundsCard = el('div',{class:'card'},[el('h3',{style:'margin-top:0;'},'Rounds')]);
  if(!inEvent.length) roundsCard.appendChild(el('div',{class:'muted'},'None yet.'));
  const canMove = r => isRoundAdmin(r) || r.ownerId===me.uid;
  inEvent.forEach(r=>{
    roundsCard.appendChild(el('div',{class:'player-line'},[
      el('button',{class:'link-btn',style:'font-size:14px;text-align:left;',onclick:()=>openRound(r)}, `${r.date} — ${r.course||'No course'}${r.complete===false?' (live)':''}`),
      canMove(r) && !r.locked ? el('button',{class:'link-btn',style:'color:var(--danger);',onclick:()=>updateRoundFields(r.id,{eventId:null})},'Take out') : null
    ]));
  });
  roundsCard.appendChild(el('button',{class:'btn',style:'width:100%;margin-top:10px;',onclick:()=>{ delete window.__startState; go('new-round',{eventId:event.id}); }},'Start a round in this event'));
  const others = allRounds().filter(r=>r.type==='team' && !r.deletedAt && !r.locked && r.eventId!==event.id && canMove(r)
    && (event.groupId ? r.groupId===event.groupId : r.ownerId===me.uid)).sort(byDateDesc);
  if(others.length){
    const d = el('details',{style:'margin-top:10px;'});
    d.open = !!window.__eventAddOpen;
    d.addEventListener('toggle', ()=>{ window.__eventAddOpen = d.open; });
    d.appendChild(el('summary',{style:'cursor:pointer;font-weight:600;color:var(--sky);'},'Add earlier rounds'));
    others.forEach(r=>{
      d.appendChild(el('div',{class:'player-line'},[
        el('div',{style:'font-size:14px;'}, `${r.date} — ${r.course||'No course'}`),
        el('button',{class:'link-btn',onclick:()=>updateRoundFields(r.id,{eventId:event.id})},'Add')
      ]));
    });
    roundsCard.appendChild(d);
  }
  app.appendChild(roundsCard);

  if(!event.groupId && canManage) renderEventMoney(app, event);

  if(canManage) app.appendChild(el('div',{style:'text-align:center;'},
    confirmAction('event:'+event.id, 'Delete event', async()=>{
      try{ await api('deleteEvent',{eid:event.id}); go('events'); }
      catch(e){ setStatus(e.message); }
    }, 'Delete event? Its rounds stay.')));
  else if((event.memberUids||[]).includes(me.uid) && !group) app.appendChild(el('div',{style:'text-align:center;'},
    confirmAction('leaveevent:'+event.id, 'Leave this event', async()=>{
      try{ await api('leaveEvent',{eid:event.id}); go('events'); }
      catch(e){ setStatus(e.message); }
    }, 'Leave this event?')));
}

function renderEventPlayers(app, event, canManage){
  const st = formState('__eventPlayersState', ()=>({guestName:'', error:null, message:null}));
  const act = async(work, message)=>{
    st.error = null; st.message = null;
    try{ await work(); st.message = message||null; }
    catch(e){ st.error = e.message; }
    render();
  };
  const ref = db.collection('events').doc(event.id);
  const groupPlayers = (event.groupId && (groupData[event.groupId]||{}).players) || [];
  const list = playersOfEvent(event).sort((a,b)=>a.name.localeCompare(b.name));
  const group = event.groupId ? groupOf(event.groupId) : null;
  const myPid = (group && group.playerOf && group.playerOf[me.uid]) || (event.playerOf||{})[me.uid] || me.uid;
  const played = eventRoundList(event.id).some(r=>(r.playerIds||[]).includes(myPid));

  const card = el('div',{class:'card'},[el('h3',{style:'margin-top:0;'},'Players')]);
  if(!list.length) card.appendChild(el('div',{class:'muted'},'No players yet.'));
  list.forEach(p=>{
    const inGroup = groupPlayers.some(g=>g.id===p.id);
    const actions = [];
    if(canManage){
      actions.push(el('button',{class: p.noDots ? 'btn small' : 'btn ghost small',onclick:()=>guarded(()=>ref.update({[`players.${p.id}.noDots`]: !p.noDots}))}, p.noDots ? 'Not in dots' : 'In dots'));
      if(p.id!==myPid) actions.push(confirmAction('evp:'+p.id, 'Remove', ()=>act(()=>api('removeEventPlayer',{eid:event.id, playerId:p.id})), 'Remove from event?'));
    }
    // Group guests are claimed on the Group tab; guests who belong only to this event are claimed here.
    if(!p.uid && !inGroup && p.id!==myPid && !played && !p.claimUid) actions.push(el('button',{class:'link-btn',onclick:()=>act(()=>api('eventRequestClaim',{eid:event.id, playerId:p.id}))},'This is me'));
    if(!p.uid && p.claimUid===me.uid) actions.push(el('span',{class:'muted'},'Waiting for approval'));
    card.appendChild(el('div',{class:'player-line',style:'flex-wrap:wrap;gap:6px;'},[
      el('div',{},[el('div',{style:'font-weight:600;'}, p.name),
        el('div',{class:'muted'}, (p.uid ? (p.id===myPid ? 'You' : 'Has an account') : 'Guest') + (!canManage && p.noDots ? ' · not in dots' : ''))]),
      el('div',{style:'display:flex;gap:12px;align-items:center;flex-wrap:wrap;'}, actions)
    ]));
    if(canManage && p.claimUid && !p.uid){
      card.appendChild(el('div',{style:'font-size:13.5px;display:flex;gap:12px;flex-wrap:wrap;align-items:center;padding-bottom:8px;'},[
        el('span',{}, 'Someone says they are '+p.name),
        el('button',{class:'link-btn',onclick:()=>act(()=>api('eventClaimDecision',{eid:event.id, playerId:p.id, approve:true}), 'Approved.')},'Approve'),
        el('button',{class:'link-btn',style:'color:var(--danger);',onclick:()=>act(()=>api('eventClaimDecision',{eid:event.id, playerId:p.id, approve:false}))},'Reject')
      ]));
    }
  });

  const absent = groupPlayers.filter(p=>!(event.players||{})[p.id]).sort((a,b)=>a.name.localeCompare(b.name));
  if(canManage && absent.length) card.appendChild(el('div',{style:'margin-top:10px;'}, selectOf([['','Add from the group…'], ...absent.map(p=>[p.id,p.name])], '', pid=>{
    const p = absent.find(x=>x.id===pid);
    if(p) guarded(()=>ref.update({[`players.${pid}`]: eventPlayer(p)}));
  })));
  card.appendChild(el('div',{style:'display:flex;gap:8px;margin-top:10px;'},[
    boundInput(st,'guestName',{placeholder:'Add a guest by name',maxlength:'30'}),
    el('button',{class:'btn secondary',onclick:()=>{
      const name = (st.guestName||'').trim();
      if(!name) return;
      st.guestName = '';
      act(()=>api('eventAddGuest',{eid:event.id, name}));
    }},'Add')
  ]));
  card.appendChild(el('div',{class:'row',style:'margin-top:12px;'},[
    el('div',{},[el('div',{class:'muted'},'Event invite code'), el('div',{style:'font-size:22px;font-weight:700;letter-spacing:3px;'}, event.inviteCode)]),
    canManage ? confirmAction('evcode:'+event.id, 'New code', ()=>guarded(()=>ref.update({inviteCode:inviteCodeNew()})), 'Old code stops working. Continue?') : null
  ]));
  card.appendChild(el('div',{class:'small-note'},event.groupId ? 'For people with an account who are not in the group. They enter it on the Events tab.' : 'For people with their own account. They enter it on the Events tab.'));
  if(st.error) card.appendChild(errorText(st.error));
  if(st.message) card.appendChild(okText(st.message));
  app.appendChild(card);
}

function renderEventMoney(app, event){
  const st = formState('__eventMoneyState', ()=>({}));
  if(st.eid!==event.id){ st.eid = event.id; st.money = {...DEFAULT_MONEY, ...(event.money||{})}; st.moneyOpen = false; st.error = null; st.message = null; }
  const d = moneyDetails(st);
  d.appendChild(el('div',{class:'small-note',style:'margin-bottom:8px;'},'Applies to rounds started from now on.'));
  d.appendChild(el('button',{class:'btn',onclick:()=>{
    const money = cleanMoney(st.money);
    st.message = null;
    st.error = money ? null : MONEY_RULE;
    if(!money){ render(); return; }
    guarded(()=>db.collection('events').doc(event.id).update({money})).then(ok=>{ if(ok){ st.message = 'Money rules saved.'; render(); } });
  }},'Save money rules'));
  if(st.error) d.appendChild(errorText(st.error));
  if(st.message) d.appendChild(okText(st.message));
  app.appendChild(d);
}
