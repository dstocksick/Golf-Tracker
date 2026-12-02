/* ---------- home, start a round, hole-by-hole scoring, my stats ---------- */
function openRound(round){
  if(round.type==='personal'){
    if(round.complete===false && round.ownerId===me.uid) return go('score',{id:round.id, pid:round.ownerId});
    return go('player-round',{id:round.id, pid:round.playerIds[0]});
  }
  if(round.groupId!==currentGroupId){ currentGroupId = round.groupId; store('golf.group', round.groupId); refreshDerived(); }
  go(round.complete===false ? 'live' : 'round-summary', {id:round.id});
}

function roundLine(round){
  const group = round.groupId ? groupOf(round.groupId) : null;
  return el('div',{class:'player-line round-item',onclick:()=>openRound(round)},[
    el('div',{},[
      el('div',{style:'font-weight:600;'}, `${round.date} — ${round.course||'No course'}`),
      el('div',{class:'muted'}, round.type==='personal' ? 'Personal round' : `Team round · ${group ? group.name : 'group'} · ${(round.playerIds||[]).length} players`)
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

  const mine = new Set(groups.map(g=>g.playerOf && g.playerOf[me.uid]).filter(Boolean));
  const recent = allRounds().filter(r=>!r.deletedAt && r.complete!==false && (r.ownerId===me.uid && r.type==='personal' || (r.playerIds||[]).some(p=>mine.has(p))))
    .sort(byDateDesc).slice(0,5);
  const card = el('div',{class:'card'},[el('h3',{style:'margin-top:0;'},'Your recent rounds')]);
  if(!recent.length) card.appendChild(el('div',{class:'empty'},'No rounds yet.'));
  recent.forEach(r=>card.appendChild(roundLine(r)));
  app.appendChild(card);
  if(!groups.length) app.appendChild(el('div',{class:'card'},[
    el('div',{style:'font-size:14px;margin-bottom:8px;'},'Playing with others? Join their group with an invite code, or start your own.'),
    el('button',{class:'btn secondary',onclick:()=>go('group')},'Join or create a group')
  ]));
}

/* ---------- start a round ---------- */
function renderStartRound(app){
  const group = currentGroup();
  const st = formState('__startState', ()=>({type: group ? 'team' : 'personal', course:'', courseId:null, tee:'', date:todayStr(), eventId:undefined, share:false, error:null}));
  if(!group) st.type = 'personal';

  const kind = el('div',{class:'card'},[el('h3',{style:'margin-top:0;'},'Start a round')]);
  kind.appendChild(el('div',{style:'display:flex;gap:8px;'},[['personal','Personal'],['team','Team']].map(([v,label])=>
    el('button',{class: st.type===v ? 'btn' : 'btn ghost', style:'flex:1;', disabled: v==='team' && !group, onclick:()=>{ st.type = v; render(); }}, label))));
  kind.appendChild(el('div',{class:'small-note'}, st.type==='personal' ? 'Just you. No teams or money.' : `Players, teams and money games for ${group.name}.`));
  if(st.type==='team' && groups.length>1) kind.appendChild(field('Group', selectOf(groups.map(g=>[g.id,g.name]), group.id, v=>{ currentGroupId = v; store('golf.group', v); st.eventId = undefined; render(); })));
  app.appendChild(kind);

  const card = el('div',{class:'card'});
  const input = el('input',{type:'text',id:'in-course',placeholder:'Pick below or type a course name',autocomplete:'off'});
  input.value = st.course;
  const chips = el('div',{style:'display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;'});
  const note = el('div',{class:'small-note',style:'margin-top:8px;'});
  const teeWrap = el('div',{});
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
  const date = el('input',{type:'date'});
  date.value = st.date;
  date.addEventListener('change', ()=>{ st.date = date.value; render(); });
  card.appendChild(field('Round date', date));

  if(st.type==='team' && currentEvents().length){
    const auto = eventOn(st.date);
    const chosen = st.eventId===undefined ? (auto ? auto.id : '') : st.eventId;
    card.appendChild(field('Event', selectOf([['','None'], ...currentEvents().map(e=>[e.id,e.name])], chosen, v=>{ st.eventId = v; })));
  }
  if(st.type==='personal' && group) card.appendChild(checkRow('Share this round with '+group.name, st.share, v=>{ st.share = v; }));
  app.appendChild(card);
  if(st.error) app.appendChild(errorText(st.error));

  app.appendChild(el('button',{class:'btn',style:'width:100%;',onclick:async()=>{
    const typed = st.course.trim();
    const match = knownCourses().find(c=>c.key===st.courseId) || knownCourses().find(c=>c.name.toLowerCase()===typed.toLowerCase());
    const id = uid();
    const base = {
      type: st.type, ownerId: me.uid, date: st.date,
      course: match ? match.name : typed, courseId: match ? match.key : courseKey(typed), tee: st.tee || '',
      complete:false, deletedAt:null, sharedGroupId:null
    };
    let data;
    if(st.type==='personal'){
      data = {...base, groupId:null, eventId:null, sharedGroupId: st.share && group ? group.id : null,
        playerIds:[me.uid], roundPlayers:[{id:me.uid, name:myName()}],
        scores:{[me.uid]:{holes:Array(18).fill(0), gross:0, dots:0}}};
    } else {
      const auto = eventOn(st.date);
      data = {...base, groupId:group.id, eventId: (st.eventId===undefined ? (auto && auto.id) : st.eventId) || null,
        money:{...DEFAULT_MONEY, ...(group.money||{})}, playerIds:[], roundPlayers:[], scores:{}};
    }
    if(await createRound(id, data)){
      delete window.__startState;
      if(data.type==='personal') go('score',{id, pid:me.uid});
      else go('live',{id});
    }
  }},'Start round'));
}

// The tee used the last time anyone in view played this course.
function lastTeeAt(courseId){
  const r = allRounds().filter(r=>r.courseId===courseId && r.tee).sort(byDateDesc)[0];
  return r ? r.tee : '';
}

/* ---------- hole by hole ---------- */
function renderScore(app){
  const round = findRound(route.params.id);
  const pid = route.params.pid;
  if(!round){ app.appendChild(el('div',{class:'card'},'Loading round…')); return; }
  const personal = round.type==='personal';
  const s = (round.scores||{})[pid] || {};
  const holes = eighteenHoles(s.holes);
  const list = key => Array.from({length:18}, (_,i)=> Array.isArray(s[key]) && s[key][i]!==undefined ? s[key][i] : null);
  const putts = list('putts'), fairway = list('fairway'), penalty = list('penalty');
  const par = roundPar(round);
  const course = courseForRound(round);
  const tee = course ? (course.tees||[]).find(t=>t.name===round.tee) || playedTee(course) : null;
  const st = formState('__scoreState', ()=>({}));
  const key = round.id+':'+pid;
  if(st.key!==key){ const first = holes.findIndex(h=>!h); st.key = key; st.hole = first<0 ? 0 : first; st.rows = null; st.error = null; st.busy = false; }
  const h = st.hole;

  const save = changes=>{
    const fields = {};
    Object.entries(changes).forEach(([k,v])=>{ fields[`scores.${pid}.${k}`] = v; });
    if(changes.holes) fields[`scores.${pid}.gross`] = sumArr(changes.holes);
    updateRoundFields(round.id, fields);
  };
  const setAt = (arr, v)=>{ const copy = arr.slice(); copy[h] = v; return copy; };

  const head = el('div',{class:'card'},[
    el('button',{class:'link-btn',onclick:()=>go(personal ? 'home' : 'live', personal ? {} : {id:round.id})}, personal ? '‹ Home' : '‹ Live leaderboard'),
    el('h3',{style:'margin:4px 0 0;'}, `${round.course||'Round'} — ${nameOf(round,pid)}`),
    el('div',{class:'muted'}, `${round.date}${round.tee ? ' · '+round.tee+' tees' : ''}`)
  ]);
  const toPar = par ? holesToPar(holes, par) : null;
  head.appendChild(el('div',{style:'font-weight:700;font-size:18px;margin-top:6px;'},
    `Score ${sumArr(holes)}` + (toPar!==null ? ` (${toParText(toPar)})` : '') + ` · ${holes.filter(v=>v>0).length}/18 holes`));
  if(!personal){
    const teams = Math.max(0, ...Object.values(round.scores||{}).map(x=>x.team||0));
    head.appendChild(field('Your team', selectOf([['','No team'], ...Array.from({length:Math.max(teams+1,2)}, (_,i)=>[i+1,'Team '+(i+1)])], s.team||'',
      v=>save({team: Number(v) || firebase.firestore.FieldValue.delete()}))));
  }
  app.appendChild(head);

  const stepper = (label, value, onMinus, onPlus)=> el('div',{class:'row',style:'padding:8px 0;'},[
    el('div',{style:'font-weight:600;'}, label),
    el('div',{style:'display:flex;align-items:center;gap:12px;'},[
      el('button',{class:'btn ghost step',onclick:onMinus,'aria-label':'Less '+label},'−'),
      el('div',{style:'min-width:34px;text-align:center;font-size:24px;font-weight:700;'}, value),
      el('button',{class:'btn ghost step',onclick:onPlus,'aria-label':'More '+label},'+')
    ])
  ]);

  const card = el('div',{class:'card'});
  const info = [par ? 'Par '+par[h] : null, tee && tee.yardages[h] ? tee.yardages[h]+' yds' : null, course && course.strokeIndex && course.strokeIndex[h] ? 'HCP '+course.strokeIndex[h] : null].filter(Boolean).join(' · ');
  card.appendChild(el('div',{style:'text-align:center;'},[el('h3',{style:'margin:0;font-size:26px;'}, 'Hole '+(h+1)), el('div',{class:'muted'}, info||'No card on file')]));
  const start = par ? par[h] : 4;
  card.appendChild(stepper('Strokes', holes[h] ? String(holes[h]) : '–',
    ()=>save({holes:setAt(holes, holes[h] ? Math.max(1, holes[h]-1) : start-1)}),
    ()=>save({holes:setAt(holes, holes[h] ? holes[h]+1 : start)})));
  card.appendChild(el('button',{class:'btn secondary',style:'width:100%;',onclick:()=>save({holes:setAt(holes, start)})}, par ? 'Made par' : 'Score 4'));
  card.appendChild(el('div',{class:'small-note',style:'margin-top:12px;'},'Optional extras'));
  card.appendChild(stepper('Putts', putts[h]===null ? '–' : String(putts[h]),
    ()=>save({putts:setAt(putts, Math.max(0, (putts[h]===null ? 2 : putts[h])-1))}),
    ()=>save({putts:setAt(putts, putts[h]===null ? 2 : putts[h]+1)})));
  if(!par || par[h]>3){
    card.appendChild(el('div',{class:'row',style:'padding:8px 0;'},[
      el('div',{style:'font-weight:600;'},'Fairway'),
      el('div',{style:'display:flex;gap:8px;'},[[true,'Hit'],[false,'Missed']].map(([v,label])=>
        el('button',{class: fairway[h]===v ? 'btn small' : 'btn ghost small',onclick:()=>save({fairway:setAt(fairway, fairway[h]===v ? null : v)})}, label)))
    ]));
  }
  card.appendChild(stepper('Penalties', penalty[h]===null ? '0' : String(penalty[h]),
    ()=>save({penalty:setAt(penalty, Math.max(0, (penalty[h]||0)-1))}),
    ()=>save({penalty:setAt(penalty, (penalty[h]||0)+1)})));
  card.appendChild(el('div',{style:'display:flex;gap:10px;margin-top:10px;'},[
    el('button',{class:'btn ghost',style:'flex:1;',disabled:h===0,onclick:()=>{ st.hole = h-1; render(); }},'‹ Previous'),
    el('button',{class:'btn',style:'flex:1;',disabled:h===17,onclick:()=>{ st.hole = h+1; render(); }},'Next hole ›')
  ]));
  app.appendChild(card);

  const strip = el('div',{class:'card'},[el('div',{style:'display:grid;grid-template-columns:repeat(9,minmax(0,1fr));gap:4px;'},
    holes.map((v,i)=> el('button',{class:'hole-chip'+(i===h?' on':''),onclick:()=>{ st.hole = i; render(); window.scrollTo(0,0); }},
      [el('span',{style:'font-size:9px;opacity:.6;'}, String(i+1)), el('span',{style:'font-weight:700;'}, v ? String(v) : '–')])))]);
  app.appendChild(strip);

  if(personal) renderPersonalPhoto(app, st, round, pid, holes, save);

  if(personal && round.complete===false){
    const played = holes.filter(v=>v>0).length;
    app.appendChild(el('button',{class:'btn',style:'width:100%;margin-bottom:10px;',disabled:!played,onclick:async()=>{
      if(await updateRoundFields(round.id,{complete:true})) go('player-round',{id:round.id, pid});
    }}, played===18 ? 'Finish round' : `Finish round (${played}/18 holes)`));
    app.appendChild(el('div',{style:'text-align:center;'}, confirmAction('round:'+round.id, 'Delete this round', async()=>{ await deleteRoundDoc(round.id); go('home'); }, 'Delete?')));
  } else if(personal){
    app.appendChild(el('button',{class:'btn',style:'width:100%;',onclick:()=>go('player-round',{id:round.id, pid})},'Done'));
  } else {
    app.appendChild(el('button',{class:'btn',style:'width:100%;',onclick:()=>go('live',{id:round.id})},'Back to leaderboard'));
  }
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
      if(s.fairway && (s.fairway[i]===true || s.fairway[i]===false)){ out.fairways++; if(s.fairway[i]) out.fairwayHit++; }
      // Green in regulation: reached with two putts to spare.
      if(par && h>0 && putts[i]!==null && putts[i]!==undefined){ out.girHoles++; if(h - putts[i] <= par[i]-2) out.gir++; }
    });
    if(Array.isArray(s.penalty)){ out.penaltyRounds++; out.penalties += sumArr(s.penalty); }
  });
  return out;
}

function myEntries(){
  const out = personalRounds.filter(r=>r.complete!==false).map(round=>({round, pid:me.uid}));
  groups.forEach(g=>{
    const pid = g.playerOf && g.playerOf[me.uid];
    const data = groupData[g.id];
    if(!pid || !data) return;
    data.rounds.filter(r=>r.complete!==false && !r.deletedAt && (r.playerIds||[]).includes(pid)).forEach(round=>out.push({round, pid}));
  });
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
