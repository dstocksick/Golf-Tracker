/* ---------- events: a named set of rounds with combined standings ---------- */
function currentEvents(){ const d = currentGroupId && groupData[currentGroupId]; return d ? d.events : []; }
function eventById(id){ return currentEvents().find(e=>e.id===id) || null; }
function eventOn(date){ return currentEvents().find(e=>e.start && e.end && date>=e.start && date<=e.end) || null; }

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
      const s = round.scores[pid]||{};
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

function renderEvents(app){
  const group = currentGroup();
  if(!group){ app.appendChild(el('div',{class:'card'},[el('div',{class:'empty'},'Events belong to a group.'), el('button',{class:'btn',style:'width:100%;',onclick:()=>go('group')},'Join or create a group')])); return; }
  const list = currentEvents();
  const card = el('div',{class:'card'},[el('h3',{style:'margin-top:0;'},'Events')]);
  if(!list.length) card.appendChild(el('div',{class:'empty'},'No events yet.'));
  list.forEach(e=>{
    const count = rounds.filter(r=>r.eventId===e.id).length;
    card.appendChild(el('div',{class:'player-line round-item',onclick:()=>go('event',{id:e.id})},[
      el('div',{},[el('div',{style:'font-weight:600;'}, e.name), el('div',{class:'muted'}, `${e.start} to ${e.end} · ${count} round${count===1?'':'s'}`)]),
      el('span',{class:'muted'},'›')
    ]));
  });
  app.appendChild(card);

  const st = formState('__eventState', ()=>({name:'', start:todayStr(), end:todayStr(), error:null}));
  const form = el('div',{class:'card'},[el('h3',{style:'margin-top:0;'},'Create an event')]);
  form.appendChild(field('Name', boundInput(st,'name',{placeholder:'e.g. The 2027 Lake Open',maxlength:'60'})));
  form.appendChild(el('div',{style:'display:flex;gap:8px;'},[
    el('div',{style:'flex:1;min-width:0;'}, field('First day', boundInput(st,'start',{type:'date'}))),
    el('div',{style:'flex:1;min-width:0;'}, field('Last day', boundInput(st,'end',{type:'date'})))
  ]));
  form.appendChild(el('button',{class:'btn',onclick:async()=>{
    const name = st.name.trim();
    if(!name || !st.start || !st.end || st.end<st.start){ st.error = 'Enter a name and a first and last day.'; render(); return; }
    const id = uid();
    const ok = await guarded(()=>groupRef().collection('events').doc(id).set({name, start:st.start, end:st.end, createdBy:me.uid}));
    if(ok){ delete window.__eventState; go('event',{id}); }
  }},'Create event'));
  if(st.error) form.appendChild(errorText(st.error));
  app.appendChild(form);
}

function renderEvent(app){
  const event = eventById(route.params.id);
  if(!event){ app.appendChild(el('div',{class:'card'},'Event not found.')); return; }
  const inEvent = rounds.filter(r=>r.eventId===event.id).sort((a,b)=>a.date.localeCompare(b.date));
  const done = inEvent.filter(r=>r.complete!==false);
  const canManage = isGroupAdmin() || event.createdBy===me.uid;

  app.appendChild(el('div',{class:'card'},[
    el('button',{class:'link-btn',onclick:()=>go('events')},'‹ Events'),
    el('h3',{style:'margin:4px 0 0;'}, event.name),
    el('div',{class:'muted'}, `${event.start} to ${event.end} · ${done.length} finished round${done.length===1?'':'s'}`)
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

  const roundsCard = el('div',{class:'card'},[el('h3',{style:'margin-top:0;'},'Rounds')]);
  if(!inEvent.length) roundsCard.appendChild(el('div',{class:'muted'},'None yet.'));
  const canMove = r => isGroupAdmin() || r.ownerId===me.uid;
  inEvent.forEach(r=>{
    roundsCard.appendChild(el('div',{class:'player-line'},[
      el('button',{class:'link-btn',style:'font-size:14px;text-align:left;',onclick:()=>openRound(r)}, `${r.date} — ${r.course||'No course'}${r.complete===false?' (live)':''}`),
      canMove(r) && !r.locked ? el('button',{class:'link-btn',style:'color:var(--danger);',onclick:()=>updateRoundFields(r.id,{eventId:null})},'Take out') : null
    ]));
  });
  const others = rounds.filter(r=>r.eventId!==event.id && !r.locked && canMove(r));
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

  if(canManage) app.appendChild(el('div',{style:'text-align:center;'},
    confirmAction('event:'+event.id, 'Delete event', async()=>{
      await guarded(()=>groupRef().collection('events').doc(event.id).delete());
      go('events');
    }, 'Delete event? Its rounds stay.')));
}
