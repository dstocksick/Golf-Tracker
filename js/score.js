/* ---------- home, start a round, photo reading for one card, my stats ---------- */
function openRound(round){
  if(round.type==='personal'){
    if(round.complete===false && round.ownerId===me.uid) return go('score',{id:round.id, pid:round.ownerId});
    return go('player-round',{id:round.id, pid:round.playerIds[0]});
  }
  if(round.complete===false && !inRound(round)) return setStatus('That round is still being played');
  go(round.complete===false ? 'live' : 'round-summary', {id:round.id});
}

function roundLine(round){
  const event = eventById(round.eventId);
  return el('div',{class:'player-line round-item',onclick:()=>openRound(round)},[
    el('div',{},[
      el('div',{style:'font-weight:600;'}, `${round.date} — ${round.course||'No course'}${round.indoor ? ' · Indoor' : ''}`),
      el('div',{class:'muted'}, round.type==='personal' ? 'Just me' : `${event ? event.name+' · ' : ''}With others · ${(round.playerIds||[]).length} players`)
    ]),
    el('span',{class:'muted'},'›')
  ]);
}

function renderHome(app){
  const live = liveRounds();
  if(live.length){
    const card = el('div',{class:'card'},[el('h3',{style:'margin-top:0;'},'In progress')]);
    live.forEach(r=>card.appendChild(roundLine(r)));
    app.appendChild(card);
  }
  app.appendChild(el('button',{class:'btn',style:'width:100%;margin-bottom:14px;padding:14px;',onclick:()=>go('new-round')},'Start a round'));

  const recent = [...personalRounds, ...myTeamRounds()].filter(r=>!r.deletedAt && r.complete!==false)
    .sort(byDateDesc).slice(0,5);
  const card = el('div',{class:'card'},[el('h3',{style:'margin-top:0;'},'Your recent rounds')]);
  if(!recent.length) card.appendChild(el('div',{class:'empty'},'No rounds yet.'));
  recent.forEach(r=>card.appendChild(roundLine(r)));
  app.appendChild(card);
  if(!groups.length) app.appendChild(el('div',{class:'card'},[
    el('div',{style:'font-size:14px;margin-bottom:8px;'},'Join or create a group to pick friends when you play and see each other’s rounds.'),
    el('button',{class:'btn secondary',onclick:()=>go('group')},'Join or create a group')
  ]));
}

/* ---------- start a round ---------- */
function renderStartRound(app){
  const from = route.params.eventId ? eventById(route.params.eventId) : null;
  const st = formState('__startState', ()=>({
    type: from || groups.length || allEvents().length ? 'team' : 'personal',
    course:'', courseId:null, tee:'', date:todayStr(),
    eventId: from ? from.id : undefined,
    private:false, indoor:false, picked:null, pickKey:null, guests:[], guestName:'', money:newMoney(), error:null, joinError:null
  }));
  const team = st.type==='team';
  // Events I belong to.
  const options = allEvents().filter(e=>(e.memberUids||[]).includes(me.uid));
  // No event unless picked, or the round was started from the event's page.
  const event = options.find(e=>e.id===st.eventId) || null;

  const kind = el('div',{class:'card'},[el('h3',{style:'margin-top:0;'},'Start a round')]);
  kind.appendChild(el('div',{style:'display:flex;gap:8px;'},[['personal','Just me'],['team','With others']].map(([v,label])=>
    el('button',{class: st.type===v ? 'btn' : 'btn ghost', style:'flex:1;', onclick:()=>{ st.type = v; render(); }}, label))));
  kind.appendChild(el('div',{class:'small-note'}, !team ? 'Your own score. No teams or money.' : 'Everyone keeps their own card. Teams and money games are optional.'));
  app.appendChild(kind);

  const card = el('div',{class:'card'});
  const input = el('input',{type:'text',id:'in-course',placeholder:'Pick below or type a course name',autocomplete:'off'});
  input.value = st.course;
  const chips = el('div',{style:'display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;'});
  const note = el('div',{class:'small-note',style:'margin-top:8px;'});
  const teeWrap = el('div',{});
  const joinWrap = el('div',{});
  const startBtn = el('button',{class:'btn',style:'width:100%;'},'Start round');
  // Offer rounds already being played here, so a group ends up in one round.
  const offerJoin = ()=>{
    joinWrap.innerHTML = '';
    const typed = st.course.trim();
    const here = team && typed ? roundsAt(st.courseId || courseKey(typed), st.date) : [];
    startBtn.textContent = here.length ? 'Start a separate round' : 'Start round';
    here.forEach(r=>{
      const mine = (r.playerIds||[]).includes(me.uid) || r.ownerId===me.uid;
      joinWrap.appendChild(el('div',{class:'team-block',style:'margin-top:10px;'},[
        el('div',{style:'font-weight:700;'}, r.ownerId===me.uid ? 'You already have a round here' : `${nameOf(r,r.ownerId)} has a round here`),
        el('div',{class:'muted',style:'margin:2px 0 8px;'}, (r.playerIds||[]).map(pid=>nameOf(r,pid)).join(', ') || 'No players yet'),
        el('button',{type:'button',class:'btn small',onclick:async()=>{
          try{
            if(!mine) await api('joinRound',{roundId:r.id});
            delete window.__startState;
            go('live',{id:r.id});
          }catch(e){ st.joinError = e.message; render(); }
        }}, mine ? 'Open that round' : 'Join this round')
      ]));
    });
    if(st.joinError) joinWrap.appendChild(errorText(st.joinError));
  };
  const known = knownCourses().sort((a,b)=> (b.hasCard?1:0)-(a.hasCard?1:0) || a.label.localeCompare(b.label));
  const refresh = ()=>{
    const q = st.course.trim().toLowerCase();
    chips.innerHTML = ''; teeWrap.innerHTML = '';
    known.filter(c=> !q || c.key===st.courseId || c.label.toLowerCase().includes(q)).forEach(c=>{
      const picked = c.key===st.courseId;
      chips.appendChild(el('button',{type:'button',class: picked ? 'btn small' : 'btn ghost small',style:'text-align:left;',onclick:()=>{
        st.courseId = picked ? null : c.key; st.course = picked ? '' : c.name; st.tee = ''; input.value = st.course; refresh();
      }}, c.label));
    });
    const course = st.courseId ? courses.find(c=>c.id===st.courseId) : null;
    const info = course ? courseSummaryText(course) : null;
    note.textContent = !st.course.trim() ? '' : (info ? '✓ Card on file: '+info : 'No card for this course yet — you can add it later in Courses.');
    if(course && (course.tees||[]).length){
      if(!st.tee) st.tee = lastTeeAt(course.id) || course.playedTee || course.tees[0].name;
      teeWrap.appendChild(field('Tees', selectOf(course.tees.map(t=>[t.name,t.name]), st.tee, v=>{ st.tee = v; })));
    }
    offerJoin();
  };
  input.addEventListener('input', ()=>{
    st.course = input.value;
    const match = known.find(c=>c.name.toLowerCase()===input.value.trim().toLowerCase());
    st.courseId = match ? match.key : null; st.tee = '';
    refresh();
  });
  refresh();
  card.appendChild(el('div',{class:'field'},[el('label',{},'Course'), input, chips, note]));
  card.appendChild(teeWrap);
  card.appendChild(joinWrap);
  const date = el('input',{type:'date'});
  date.value = st.date;
  date.addEventListener('change', ()=>{ st.date = date.value; render(); });
  card.appendChild(field('Round date', date));
  card.appendChild(checkRow(INDOOR_LABEL, st.indoor, v=>{ st.indoor = v; }));

  if(team && options.length) card.appendChild(field('Event', selectOf([['','None'], ...options.map(e=>[e.id,e.name])], event ? event.id : '', v=>{ st.eventId = v; render(); })));
  if(!team && groups.length) card.appendChild(checkRow('Keep this round private', st.private, v=>{ st.private = v; }));
  app.appendChild(card);

  let candidates = [];
  if(team){
    candidates = playerPool(event);
    // Start with the event's players ticked, or just me.
    const key = event ? event.id : '';
    if(st.pickKey!==key){
      const inEvent = Object.keys((event && event.players) || {});
      st.pickKey = key;
      st.picked = new Set([...(inEvent.length ? inEvent : [me.uid]), ...st.guests.map(g=>g.id)]);
    }
    const who = el('div',{class:'card'});
    who.appendChild(playerPicker(st, candidates, 'Who is playing?'));
    who.appendChild(el('div',{class:'small-note'},'You can also add players once the round has started.'));
    app.appendChild(who);
    if(!event) app.appendChild(moneyDetails(st));
  }
  if(st.error) app.appendChild(errorText(st.error));

  startBtn.addEventListener('click', async()=>{
    const typed = st.course.trim();
    const match = knownCourses().find(c=>c.key===st.courseId) || knownCourses().find(c=>c.name.toLowerCase()===typed.toLowerCase());
    const id = uid();
    const base = {
      type: st.type, ownerId: me.uid, date: st.date,
      course: match ? match.name : typed, courseId: match ? match.key : courseKey(typed), tee: st.tee || '',
      complete:false, deletedAt:null, viewerIds:[me.uid], indoor: !!st.indoor
    };
    let data, chosen = [];
    if(!team){
      data = {...base, eventId:null, private: !!st.private,
        playerIds:[me.uid], roundPlayers:[{id:me.uid, name:myName()}],
        scores:{[me.uid]:{holes:Array(18).fill(0), gross:0, dots:0}}};
    } else {
      const money = event ? {...DEFAULT_MONEY, ...(event.money||{})} : cleanMoney(st.money);
      if(!money){ st.error = MONEY_RULE; render(); return; }
      const all = [...candidates, ...st.guests.filter(g=>!candidates.some(c=>c.id===g.id))];
      chosen = all.filter(p=>st.picked.has(p.id));
      data = {...base, eventId: event ? event.id : null, money,
        ownCard: chosen.some(p=>p.id===me.uid) ? [me.uid] : [], keeps:{},
        playerIds: chosen.map(p=>p.id), roundPlayers: chosen.map(p=>({id:p.id, name:p.name})), scores:{},
        noDots: chosen.filter(p=>event && ((event.players||{})[p.id]||{}).noDots).map(p=>p.id)};
    }
    // Remember new guests so they can be picked again and claim their history later.
    const newGuests = st.guests.filter(g=>chosen.some(p=>p.id===g.id));
    for(const g of newGuests) await createGuest(g.id, g.name);
    if(!(await createRound(id, data))) return;
    if(event) for(const g of newGuests) await guarded(()=>api('eventAddGuest',{eid:event.id, name:g.name, id:g.id}));
    delete window.__startState;
    if(data.type==='personal') go('score',{id, pid:me.uid});
    else go('live',{id});
  });
  app.appendChild(startBtn);
}

// The tee used the last time anyone in view played this course.
function lastTeeAt(courseId){
  const r = allRounds().filter(r=>r.courseId===courseId && r.tee).sort(byDateDesc)[0];
  return r ? r.tee : '';
}

// Read your own card instead of tapping it in.
function renderPersonalPhoto(app, st, round, pid, holes, save){
  const card = el('div',{class:'card'},[el('h3',{style:'margin:0 0 8px;'},'Or read from a scorecard photo')]);
  st.range = st.range || 'full';
  card.appendChild(el('div',{style:'display:flex;gap:6px;margin-bottom:10px;'}, Object.entries(HOLE_RANGE_INFO).map(([k,info])=>
    el('button',{class: st.range===k ? 'btn small' : 'btn ghost small', style:'flex:1;', onclick:()=>{ st.range = k; render(); }}, info.label.replace(/ \(.*\)/,'')))));
  const file = el('input',{type:'file',accept:'image/*',style:'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);'});
  file.addEventListener('change', async()=>{
    const f = file.files && file.files[0];
    if(!f) return;
    const range = HOLE_RANGE_INFO[st.range];
    st.busy = true; st.error = null; st.rows = null; render();
    try{
      const resp = await fetch(PARSE_SCORECARD_URL, {method:'POST', headers: await parseHeaders(),
        body: JSON.stringify({imageBase64: await fileToBase64(f), mimeType:f.type||'image/jpeg', rosterNames:[(profile && profile.scorecardName) || myName()], holeRange:st.range})});
      const json = await resp.json();
      if(!resp.ok) throw new Error((json && json.error && (json.error.message||json.error))||'Import failed');
      st.rows = (json.players||[]).map(p=>({name:p.writtenName||'No name', range:st.range, values:Array.from({length:range.count}, (_,i)=>Number(p.holes && p.holes[i])||0)}));
    }catch(e){ st.error = 'Could not read that photo — '+(e.message||'try again.'); }
    st.busy = false; render();
  });
  card.appendChild(file);
  card.appendChild(el('button',{class:'btn secondary',style:'width:100%;',disabled:!!st.busy,onclick:()=>file.click()}, st.busy ? 'Reading scorecard…' : 'Take or choose a photo'));
  if(st.error) card.appendChild(errorText(st.error));
  (st.rows||[]).forEach(row=>{
    card.appendChild(el('div',{class:'team-block',style:'margin-top:10px;'},[
      el('div',{style:'font-weight:700;'}, row.name),
      el('div',{style:'font-size:13.5px;margin:4px 0 8px;'}, row.values.map(v=>v||'–').join('  ')+`  = ${sumArr(row.values)}`),
      el('button',{class:'btn small',onclick:()=>{
        const copy = holes.slice(), from = HOLE_RANGE_INFO[row.range].startIdx;
        row.values.forEach((v,i)=>{ if(v>0) copy[from+i] = v; });
        st.rows = null;
        save({holes:copy});
      }},'This is my row')
    ]));
  });
  app.appendChild(card);
}

/* ---------- my stats, across personal and group rounds ---------- */
// Totals of the optional extras for a list of {round, pid}.
function extraStats(entries){
  const out = {puttRounds:0, putts:0, fairways:0, fairwayHit:0, girHoles:0, gir:0, penaltyRounds:0, penalties:0};
  entries.forEach(({round, pid})=>{
    const s = (round.scores||{})[pid] || {};
    const par = roundPar(round);
    const holes = eighteenHoles(s.holes);
    const putts = s.putts || [];
    if(validHoles(holes) && putts.length && holes.every((_,i)=>putts[i]!==null && putts[i]!==undefined)){ out.puttRounds++; out.putts += sumArr(putts); }
    holes.forEach((h,i)=>{
      const f = s.fairway && s.fairway[i];
      if(f!==null && f!==undefined){ out.fairways++; if(f===true || f==='hit') out.fairwayHit++; }
      // Green in regulation: as recorded, otherwise worked out from putts.
      const green = s.green && s.green[i];
      if(green){ out.girHoles++; if(green==='hit') out.gir++; }
      else if(par && h>0 && putts[i]!==null && putts[i]!==undefined){ out.girHoles++; if(h - putts[i] <= par[i]-2) out.gir++; }
    });
    if(Array.isArray(s.penalty)){ out.penaltyRounds++; out.penalties += sumArr(s.penalty); }
  });
  return out;
}

function myEntries(){
  const out = personalRounds.filter(r=>r.complete!==false).map(round=>({round, pid:me.uid}));
  myTeamRounds().filter(r=>r.complete!==false).forEach(round=>out.push({round, pid:myPidIn(round)}));
  return out.sort((a,b)=>byDateDesc(a.round,b.round));
}

function renderMyStats(app){
  const entries = myEntries();
  const card = el('div',{class:'card'},[el('h3',{style:'margin-top:0;'},'Your game')]);
  if(!entries.length){ card.appendChild(el('div',{class:'empty'},'Finish a round to see your stats.')); app.appendChild(card); return; }
  const full = entries.filter(({round,pid})=>validHoles(((round.scores||{})[pid]||{}).holes));
  const grosses = entries.map(({round,pid})=>{ const s = (round.scores||{})[pid]||{}; return (validHoles(s.holes) || !Array.isArray(s.holes)) && s.gross>0 ? s.gross : null; }).filter(Boolean);
  let toPar = 0, parRounds = 0;
  const byPar = {3:[0,0],4:[0,0],5:[0,0]}, marks = [0,0,0,0];
  full.forEach(({round,pid})=>{
    const par = roundPar(round);
    if(!par) return;
    parRounds++;
    round.scores[pid].holes.forEach((h,i)=>{
      const d = h - par[i];
      toPar += d;
      if(byPar[par[i]]){ byPar[par[i]][0] += h; byPar[par[i]][1]++; }
      marks[d<=-1 ? 0 : (d===0 ? 1 : (d===1 ? 2 : 3))]++;
    });
  });
  const x = extraStats(entries);
  const pct = (n,d)=> d ? Math.round(100*n/d)+'%' : '–';
  const per = (n,d,digits)=> d ? (n/d).toFixed(digits===undefined?1:digits) : '–';
  const tiles = rows=> el('div',{class:'tiles'}, rows.map(([label,value])=>el('div',{class:'tile'},[el('div',{class:'tile-value'}, String(value)), el('div',{class:'tile-label'}, label)])));
  card.appendChild(tiles([
    ['Rounds', entries.length],
    ['Average score', grosses.length ? per(sumArr(grosses), grosses.length) : '–'],
    ['Best score', grosses.length ? Math.min(...grosses) : '–'],
    ['Average to par', parRounds ? (toPar>0?'+':'') + (toPar/parRounds).toFixed(1) : '–'],
    ['Par 3 average', per(byPar[3][0], byPar[3][1], 2)],
    ['Par 4 average', per(byPar[4][0], byPar[4][1], 2)],
    ['Par 5 average', per(byPar[5][0], byPar[5][1], 2)],
    ['Birdie or better', pct(marks[0], parRounds*18)],
    ['Pars', pct(marks[1], parRounds*18)],
    ['Bogeys', pct(marks[2], parRounds*18)],
    ['Double or worse', pct(marks[3], parRounds*18)]
  ]));
  card.appendChild(el('h3',{},'Where strokes go'));
  card.appendChild(tiles([
    ['Putts per round', per(x.putts, x.puttRounds)],
    ['Fairways hit', pct(x.fairwayHit, x.fairways)],
    ['Greens in regulation', pct(x.gir, x.girHoles)],
    ['Penalties per round', per(x.penalties, x.penaltyRounds)]
  ]));
  card.appendChild(el('div',{class:'small-note'},'Averages count full 18-hole rounds. The second set fills in as you record the optional extras.'));
  app.appendChild(card);
}
