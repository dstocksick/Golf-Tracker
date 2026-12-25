/* ---------- hole-by-hole scoring: one player, or a group of two to five ----------
   route: score {id, pid} or {id, pids:[...]} */
const SCORE_NAMES = {'-3':'Albatross', '-2':'Eagle', '-1':'Birdie', '0':'Par', '1':'Bogey', '2':'Double bogey', '3':'Triple bogey'};
const GROUP_SIZES = {
  2: {btn:88, sign:52, score:104, dot:52, name:24, gap:18},
  3: {btn:72, sign:44, score:80, dot:46, name:21, gap:10},
  4: {btn:50, sign:36, score:48, dot:40, name:18, gap:4},
  // Five keeps the four-player card size; the page scrolls to the fifth.
  5: {btn:50, sign:36, score:48, dot:40, name:18, gap:4}
};
const ARROWS = {
  left:'<path d="M20 12H5M11 6l-6 6 6 6"/>', right:'<path d="M4 12h15M13 6l6 6-6 6"/>',
  long:'<path d="M12 20V5M6 11l6-6 6 6"/>', short:'<path d="M12 4v15M6 13l6 6 6-6"/>',
  hit:'<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3" fill="currentColor"/>',
  flag:'<path d="M6 21V3"/><path d="M6 4h11l-3 4 3 4H6"/>'
};
function symbol(kind){
  const span = el('span',{'aria-hidden':'true',style:'display:flex;'});
  span.innerHTML = `<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">${ARROWS[kind]}</svg>`;
  return span;
}

// Per-hole list kept on a score, with null for holes not recorded.
function holeList(s, key){ return Array.from({length:18}, (_,i)=> Array.isArray(s[key]) && s[key][i]!==undefined ? s[key][i] : null); }
const withAt = (arr, i, v)=>{ const copy = arr.slice(); copy[i] = v; return copy; };
function scoreName(strokes, par){
  if(strokes===1) return 'Hole in one';
  if(!par) return '';
  const d = strokes - par;
  return SCORE_NAMES[String(d)] || (d>0 ? '+'+d : String(d));
}

// One dot each for a fairway hit, a green hit and one putt or none.
function holeDots(fairway, green, putts){
  return (fairway==='hit' || fairway===true ? 1 : 0) + (green==='hit' ? 1 : 0) + (putts===0 || putts===1 ? 1 : 0);
}

function renderScore(app){
  const round = findRound(route.params.id);
  if(!round){ app.appendChild(el('div',{class:'card'},'Loading round…')); return; }
  const pids = route.params.pids || [route.params.pid];
  const solo = pids.length===1;
  const personal = round.type==='personal';
  const par = roundPar(round);
  const course = courseForRound(round);
  const tee = course ? (course.tees||[]).find(t=>t.name===round.tee) || playedTee(course) : null;
  const scoreFor = pid => (round.scores||{})[pid] || {};
  const holesFor = pid => eighteenHoles(scoreFor(pid).holes);

  // Remember who I am scoring, so the leaderboard can take me straight back.
  if(round.complete===false) store('golf.scoring.'+round.id, pids.join(','));
  const st = formState('__scoreState', ()=>({}));
  const key = round.id+':'+pids.join(',');
  if(st.key!==key){ const first = holesFor(pids[0]).findIndex(h=>!h); st.key = key; st.board = false; st.hole = first<0 ? 0 : first; st.rows = null; st.error = null; st.busy = false; st.notice = null; }
  const h = st.hole;
  const start = par ? par[h] : 4;
  const holeInfo = [par ? 'Par '+par[h] : null, tee && tee.yardages[h] ? tee.yardages[h]+' yds' : null].filter(Boolean).join(' · ') || 'No card on file';

  const fieldsFor = (pid, changes)=>{
    const out = {};
    Object.entries(changes).forEach(([k,v])=>{ out[`scores.${pid}.${k}`] = v; });
    if(changes.holes) out[`scores.${pid}.gross`] = sumArr(changes.holes);
    if(changes.dotHoles) out[`scores.${pid}.dots`] = sumArr(changes.dotHoles);
    return out;
  };
  const save = (pid, changes)=>{
    // Recording a fairway, green or putts works out that hole's dots.
    if(changes.fairway || changes.green || changes.putts){
      const next = {...scoreFor(pid), ...changes};
      const fairway = !par || par[h]>3 ? holeList(next,'fairway')[h] : null;
      changes = {...changes, dotHoles: withAt(holeList(next,'dotHoles').map(v=>v||0), h, holeDots(fairway, holeList(next,'green')[h], holeList(next,'putts')[h]))};
    }
    return updateRoundFields(round.id, fieldsFor(pid, changes));
  };
  // Strokes, putts and penalties change together through fitHole, so a hole
  // can't have more putts and penalties than its strokes allow. A refused
  // change shows why in st.notice, under the card.
  const fitAndSave = (pid, change)=>{
    const s = scoreFor(pid);
    const holes = holesFor(pid), putts = holeList(s, 'putts'), penalty = holeList(s, 'penalty');
    const fit = fitHole({strokes: holes[h] || null, putts: putts[h], penalty: penalty[h], par: start}, change);
    // On the group cards, say whose hole it is.
    if(fit.refused){ st.notice = solo ? fit.refused : `${nameOf(round,pid)}: ${fit.refused}`; render(); return; }
    st.notice = null;
    const changes = {};
    if(fit.strokes !== null && fit.strokes !== (holes[h] || null)) changes.holes = withAt(holes, h, fit.strokes);
    if(fit.putts !== putts[h]) changes.putts = withAt(putts, h, fit.putts);
    if(fit.penalty !== penalty[h]) changes.penalty = withAt(penalty, h, fit.penalty);
    if(Object.keys(changes).length) save(pid, changes);
    else render();
  };
  const strokes = (pid, delta)=>{
    const holes = holesFor(pid);
    const next = Math.max(1, Math.min(MAX_STROKES, (holes[h] || start) + delta));
    fitAndSave(pid, {strokes: next});
  };
  const goHole = i=>{ st.hole = i; st.stopFor = null; st.notice = null; render(); window.scrollTo(0,0); };
  const leave = ()=>{
    if(round.complete===false) return go(personal ? 'home' : 'live', personal ? {} : {id:round.id});
    if(solo) return go('player-round',{id:round.id, pid:pids[0]});
    go('round-summary',{id:round.id});
  };
  // Moving on records par for anyone whose score was left untouched.
  const advance = async()=>{
    const fields = {};
    pids.filter(pid=>(personal || canScore(round,pid)) && !pastStop(pid, h)).forEach(pid=>{
      const holes = holesFor(pid);
      if(!holes[h]) Object.assign(fields, fieldsFor(pid, {holes: withAt(holes, h, start)}));
      // Only the one-player screen records putts: 2 when blank, with strokes
      // raised if a penalty means 2 putts don't fit.
      const s = scoreFor(pid);
      const putts = holeList(s, 'putts');
      if(solo && putts[h]===null){
        const fit = fitHole({strokes: holes[h] || start, putts: null, penalty: holeList(s, 'penalty')[h], par: start}, {putts: 2});
        if(!fit.refused){
          Object.assign(fields, fieldsFor(pid, {putts: withAt(putts, h, fit.putts)}));
          if(fit.strokes !== (holes[h] || start)) Object.assign(fields, fieldsFor(pid, {holes: withAt(holes, h, fit.strokes)}));
        }
      }
    });
    const saved = Object.keys(fields).length ? updateRoundFields(round.id, fields) : null;
    if(h<17) return goHole(h+1);
    await saved;
    if(personal && round.complete===false){
      if(await updateRoundFields(round.id,{complete:true})) go('player-round',{id:round.id, pid:pids[0]});
    } else leave();
  };

  // Closest to pin: a flag on par 3s for each player on a team, while the round
  // is live. Each team has one claim per hole, so claiming clears a teammate's
  // claim on this hole among the cards on this screen.
  const ctpButton = pid=>{
    const s = scoreFor(pid);
    if(personal || round.complete!==false || !par || par[h]!==3 || !s.team || !canScore(round,pid)) return null;
    const hole = h+1;
    const mine = ctpHolesOf(round, pid);
    const on = mine.includes(hole);
    return el('button',{class:'ctp-btn'+(on ? ' on' : ''),'aria-pressed':String(on),
      'aria-label':`${nameOf(round,pid)}: closest to pin on hole ${hole}`,
      onclick:()=>{
        const fields = {[`scores.${pid}.ctpHoles`]: on ? mine.filter(x=>x!==hole) : [...mine, hole].sort((a,b)=>a-b)};
        if(!on) pids.forEach(other=>{
          const theirs = ctpHolesOf(round, other);
          if(other!==pid && scoreFor(other).team===s.team && theirs.includes(hole))
            fields[`scores.${other}.ctpHoles`] = theirs.filter(x=>x!==hole);
        });
        updateRoundFields(round.id, fields);
      }}, symbol('flag'));
  };

  // Stopping scoring for an injured player. scores.<pid>.stoppedAfter is the
  // last hole that counts: later holes stay blank and the player is out of
  // the dot game. The same field as FlagstickIQ-Mobile's PlayerScore.
  const liveTeam = !personal && round.complete===false;
  const pastStop = (pid, i)=> !playsHole(round, pid, i+1); // i: 0 for hole 1
  const lastScored = pid=>{
    const holes = holesFor(pid);
    for(let i=17; i>=0; i--) if(holes[i]>0) return i+1;
    return 0;
  };
  // Nobody else on their team is still scoring.
  const aloneOnTeam = pid=>{
    if(isIndividual(round)) return false;
    const team = scoreFor(pid).team;
    return !!team && !(round.playerIds||[]).some(other=>
      other!==pid && scoreFor(other).team===team && stoppedAfterOf(round, other)===null);
  };
  const canStop = pid=> liveTeam && canScore(round, pid) && stoppedAfterOf(round, pid)===null;
  const stopLabel = after=> after ? `Stopped after ${after}` : 'Stopped before hole 1';

  // The name, as a button that opens the stop panel when stopping is allowed.
  const nameEl = (pid, fontSize)=> canStop(pid)
    ? el('button',{class:'name-btn',style:`font-size:${fontSize}px;`,'aria-expanded':String(st.stopFor===pid),
        'aria-label':'Options for '+nameOf(round,pid),
        onclick:()=>{ st.stopFor = st.stopFor===pid ? null : pid; render(); }},
        [el('span',{class:'name-text'}, nameOf(round,pid)), el('span',{class:'name-caret','aria-hidden':'true'},'▾')])
    : el('div',{style:`font-size:${fontSize}px;font-weight:700;line-height:1.15;`}, nameOf(round,pid));

  const stopPanel = pid=>{
    const after = lastScored(pid);
    const name = nameOf(round, pid);
    const team = scoreFor(pid).team;
    return el('div',{class:'score-card',role:'group','aria-label':'Stop scoring for '+name},[
      el('div',{style:'font-weight:700;font-size:18px;'}, `Stop scoring for ${name}?`),
      el('ul',{style:'margin:8px 0;padding-left:20px;font-size:15px;line-height:1.4;'},[
        el('li',{}, after
          ? (isIndividual(round)
            ? `Scores through hole ${after} still count for skins and closest to pin. ${name} can't win low score.`
            : `Scores through hole ${after} still count for the team score, closest to pin and greenies.`)
          : (isIndividual(round) ? 'No holes have a score yet, so nothing counts.' : 'No holes have a score yet, so nothing counts for the team.')),
        el('li',{}, `${name} is out of the dot game for this round. None of their dots are paid or owed.`),
        el('li',{}, 'You can undo this until the round is complete.')
      ]),
      aloneOnTeam(pid) && after<18 ? el('div',{class:'stop-warning',role:'note'},
        `${name} is the only player on Team ${team}. Team ${team} has no score after hole ${after}, `
        + `so holes ${after+1} to 18 won't count in the team results for anyone.`) : null,
      el('div',{style:'display:flex;gap:10px;margin-top:10px;'},[
        el('button',{class:'btn danger',style:'flex:1;min-height:44px;',onclick:async()=>{
          if(await updateRoundFields(round.id, {[`scores.${pid}.stoppedAfter`]: after})){ st.stopFor = null; render(); }
        }}, after ? `Stop scoring after hole ${after}` : 'Stop scoring now'),
        el('button',{class:'btn ghost',style:'flex:1;min-height:44px;',onclick:()=>{ st.stopFor = null; render(); }},'Cancel')
      ])
    ]);
  };

  // A player who has stopped, on a hole after the stop.
  const stoppedRow = pid=>{
    const after = stoppedAfterOf(round, pid);
    const holes = holesFor(pid);
    const toPar = par ? holesToPar(holes, par) : null;
    const score = after ? `${sumArr(holes)}${toPar!==null ? ' ('+toParText(toPar)+')' : ''}` : 'no holes';
    return el('div',{class:'score-card stopped-row'},[
      el('div',{style:'min-width:0;'},[
        el('div',{style:'font-weight:700;font-size:17px;'}, nameOf(round,pid)),
        el('div',{style:'font-size:13px;opacity:.8;'}, `${stopLabel(after)} · ${score} · out of dots`)
      ]),
      liveTeam && canScore(round,pid) ? el('button',{class:'btn ghost',style:'min-height:44px;padding:0 18px;',
        'aria-label':'Undo stop scoring for '+nameOf(round,pid),
        onclick:()=>updateRoundFields(round.id, {[`scores.${pid}.stoppedAfter`]: firebase.firestore.FieldValue.delete()})},'Undo') : null
    ]);
  };

  const screen = el('div',{class:'score-screen'+(pids.length>=4 ? ' compact' : '')+(solo ? ' solo' : '')});
  const below = el('div',{});
  const live = !personal && round.complete===false;
  const top = el('div',{class:'score-top'},[
    el('button',{class:'link-btn',onclick:leave}, personal || solo && !live ? '‹ Close' : (live ? '‹ Round' : '‹ Summary')),
    el('span',{style:'min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;'}, (round.course||'Round') + (round.tee ? ' · '+round.tee : '')),
    personal ? null : el('button',{class:'board-btn',onclick:()=>{ st.board = true; st.slide = true; render(); }},'Leaderboard')
  ]);
  screen.appendChild(top);

  const dotRow = (pid, size, auto)=>{
    const list = holeList(scoreFor(pid), 'dotHoles').map(v=>v||0);
    const count = list[h];
    return el('div',{style:'display:flex;gap:'+(solo ? 28 : 10)+'px;',role:'group','aria-label':nameOf(round,pid)+' dots'},
      [0,1,2].map(k=> el('button',{class:'dot-btn'+(k<count ? ' on' : ''), style:`width:${size}px;height:${size}px;`,
        'aria-label':`${nameOf(round,pid)} dot ${k+1}${k<count ? ', on' : ', off'}`, disabled: !!auto,
        onclick:()=>save(pid, {dotHoles: withAt(list, h, count===k+1 ? k : k+1)})})));
  };
  const totals = pid=>{
    const holes = holesFor(pid);
    const played = holes.filter(v=>v>0).length;
    const toPar = par ? holesToPar(holes, par) : null;
    return {played, text: played ? `${sumArr(holes)}${toPar!==null ? ' ('+toParText(toPar)+')' : ''} thru ${played}` : 'No holes yet'};
  };
  const signButton = (pid, delta, size, sign)=> el('button',{class:'sign-btn'+(delta>0 ? ' plus' : ''), style:`width:${solo ? size : 96}px;height:${size}px;font-size:${sign}px;`,
    'aria-label': `${nameOf(round,pid)}: one stroke ${delta>0 ? 'more' : 'less'}`, onclick:()=>strokes(pid, delta)}, delta>0 ? '+' : '−');

  if(solo && pastStop(pids[0], h)){
    screen.appendChild(stoppedRow(pids[0]));
  } else if(solo){
    const pid = pids[0];
    const s = scoreFor(pid);
    const holes = holesFor(pid);
    screen.appendChild(el('div',{class:'row'},[
      el('div',{style:'display:flex;align-items:baseline;gap:8px;'},[
        el('span',{class:'score-label'},'HOLE'),
        el('span',{class:'display',style:'font-size:44px;line-height:1;font-weight:700;color:var(--fairway);'}, String(h+1))
      ]),
      // The closest-to-pin flag sits left of the name, as on the group cards and the phone.
      el('div',{style:'display:flex;align-items:center;gap:10px;min-width:0;'},[
        ctpButton(pid),
        el('div',{style:'text-align:right;min-width:0;'},[
          el('div',{style:'font-size:15px;font-weight:600;'}, holeInfo),
          el('div',{class:'score-sub',style:'text-align:right;font-size:13px;'}, `${nameOf(round,pid)} · ${totals(pid).text}`)
        ])
      ])
    ]));
    screen.appendChild(el('div',{class:'score-card row',style:'padding:10px 16px;'},[
      signButton(pid, -1, 64, 40),
      el('div',{style:'text-align:center;'},[
        el('div',{class:'display',style:`font-size:60px;line-height:1;font-weight:700;color:${holes[h] ? 'var(--ink)' : '#C9C4B2'};`}, String(holes[h] || start)),
        el('div',{style:'font-size:14px;font-weight:700;color:var(--fairway);height:18px;'}, holes[h] ? scoreName(holes[h], par && par[h]) : 'tap + / −')
      ]),
      signButton(pid, 1, 64, 40)
    ]));

    // Dots are always counted; whether they are bet on is a money setting.
    screen.appendChild(el('div',{class:'score-card row',style:'padding:8px 16px;'},[
      el('span',{class:'score-label'},'DOTS · AUTO'),
      dotRow(pid, 44, true)
    ]));

    const fairway = holeList(s, 'fairway'), green = holeList(s, 'green'), putts = holeList(s, 'putts'), penalty = holeList(s, 'penalty');
    const symbolButton = (key, list, value, label)=>{
      const on = list[h]===value;
      return el('button',{class:'symbol-btn'+(on ? ' on' : ''),'aria-label':label,'aria-pressed':String(on),
        onclick:()=>save(pid, {[key]: withAt(list, h, on ? null : value)})}, symbol(value));
    };
    const column = (title, chosen, body)=> el('div',{style:'display:flex;flex-direction:column;align-items:center;gap:6px;'},[
      el('div',{class:'score-label',style:'font-size:12px;height:16px;'}, title + (chosen ? ' · '+chosen : '')), body
    ]);
    const cross = cells => el('div',{style:'display:grid;grid-template-columns:repeat(3,44px);gap:4px;'}, cells);

    // Older rounds stored fairways as hit or missed.
    const shown = fairway.map(v=> v===true ? 'hit' : v);
    const fairwayBody = (!par || par[h]>3)
      ? cross([symbolButton('fairway', shown, 'left', 'Fairway missed left'), symbolButton('fairway', shown, 'hit', 'Fairway hit'), symbolButton('fairway', shown, 'right', 'Fairway missed right')])
      : el('div',{class:'muted',style:'width:140px;text-align:center;line-height:44px;'},'Par 3');
    const greenCell = (value, label)=> symbolButton('green', green, value, label);
    const stepper = (label, value, onMinus, onPlus)=> column(label, '', el('div',{style:'display:flex;align-items:center;gap:6px;'},[
      el('button',{class:'btn ghost step',onclick:onMinus,'aria-label':'Fewer '+label.toLowerCase()},'−'),
      el('div',{style:'min-width:40px;text-align:center;font-size:22px;font-weight:700;'}, value),
      el('button',{class:'btn ghost step',onclick:onPlus,'aria-label':'More '+label.toLowerCase()},'+')
    ]));
    // Fairway, putts and penalties down the left; the green cross on the right.
    screen.appendChild(el('div',{class:'score-card',style:'display:flex;justify-content:space-between;align-items:stretch;padding:10px 8px;'},[
      el('div',{style:'display:flex;flex-direction:column;gap:10px;'},[
        column('FAIRWAY', {left:'Left', hit:'Hit', right:'Right'}[shown[h]] || (fairway[h]===false ? 'Missed' : ''), fairwayBody),
        stepper('PUTTS', putts[h]===null ? el('span',{style:'color:#C9C4B2;'},'2') : String(putts[h]),
          ()=>fitAndSave(pid, {putts: Math.max(0, (putts[h]===null ? 2 : putts[h])-1)}),
          ()=>fitAndSave(pid, {putts: (putts[h]===null ? 2 : putts[h])+1})),
        stepper('PENALTIES', String(penalty[h]||0),
          ()=>fitAndSave(pid, {penalty: Math.max(0, (penalty[h]||0)-1)}),
          ()=>fitAndSave(pid, {penalty: (penalty[h]||0)+1}))
      ]),
      el('div',{style:'display:flex;flex-direction:column;justify-content:center;'},[
        column('GREEN', {long:'Long', short:'Short', left:'Left', right:'Right', hit:'Hit'}[green[h]], cross([
          el('span'), greenCell('long','Green missed long'), el('span'),
          greenCell('left','Green missed left'), greenCell('hit','Green hit'), greenCell('right','Green missed right'),
          el('span'), greenCell('short','Green missed short'), el('span')
        ]))
      ])
    ]));
    if(st.notice) screen.appendChild(el('div',{class:'stop-warning',role:'status',style:'margin:0;'}, st.notice));

    if(!personal && isRoundAdmin(round)){
      const teams = Math.max(0, ...Object.values(round.scores||{}).map(x=>x.team||0));
      const word = unitWord(round);
      below.appendChild(field(word, selectOf([['','No '+word.toLowerCase()], ...Array.from({length:Math.max(teamChoices(teams, s.team),2)},(_,i)=>[i+1,word+' '+(i+1)])], s.team||'',
        v=>save(pid, {team: Number(v) || firebase.firestore.FieldValue.delete()}))));
    }
    if(canStop(pid)) below.appendChild(st.stopFor===pid ? stopPanel(pid)
      : el('button',{class:'btn ghost',style:'width:100%;min-height:44px;',onclick:()=>{ st.stopFor = pid; render(); }},
          `Stop scoring for ${nameOf(round,pid)}…`));
    if(personal) renderPersonalPhoto(below, st, round, pid, holes, changes=>save(pid, changes));
    if(personal && round.complete===false){
      const played = totals(pid).played;
      if(played && played<18) below.appendChild(el('button',{class:'btn secondary',style:'width:100%;',onclick:async()=>{
        if(await updateRoundFields(round.id,{complete:true})) go('player-round',{id:round.id, pid});
      }}, `Finish round now (${played}/18 holes)`));
      below.appendChild(el('div',{style:'text-align:center;'}, confirmAction('round:'+round.id, 'Delete this round', async()=>{ await deleteRoundDoc(round.id); go('home'); }, 'Delete?')));
    }
  } else {
    const size = GROUP_SIZES[pids.length] || GROUP_SIZES[4];
    screen.appendChild(el('div',{class:'row',style:'align-items:baseline;'},[
      el('div',{style:'display:flex;align-items:baseline;gap:10px;'},[
        el('span',{class:'score-label'},'HOLE'),
        el('span',{class:'display',style:'font-size:52px;line-height:1;font-weight:700;color:var(--fairway);'}, String(h+1))
      ]),
      el('div',{style:'font-size:16px;font-weight:600;text-align:right;'}, holeInfo)
    ]));
    // Players still scoring this hole get a card; anyone who stopped before
    // it gets a slim row underneath.
    pids.filter(pid=>!pastStop(pid, h)).forEach(pid=>{
      const holes = holesFor(pid);
      const dotTotal = totalDotsOf(round, pid);
      const dotText = stoppedAfterOf(round, pid)!==null ? ' · out of dots' : (dotTotal ? ` · ${dotTotal} dots` : '');
      screen.appendChild(el('div',{class:'score-card',style:`padding:${pids.length>=4 ? 6 : 10}px 14px;display:flex;flex-direction:column;gap:${size.gap}px;`},[
        // Flag, then name and total, then dots: the same order as the phone's card.
        el('div',{class:'row',style:'gap:10px;'},[
          ctpButton(pid),
          el('div',{style:'flex:1;min-width:0;'},[
            nameEl(pid, size.name),
            el('div',{style:'font-size:13px;font-weight:600;opacity:.7;'}, totals(pid).text + dotText)
          ]),
          dotRow(pid, size.dot)
        ]),
        el('div',{class:'row'},[
          signButton(pid, -1, size.btn, size.sign),
          el('div',{style:'text-align:center;'},[
            el('div',{class:'display',style:`font-size:${size.score}px;line-height:1;font-weight:700;color:${holes[h] ? 'var(--ink)' : '#C9C4B2'};`}, String(holes[h] || start)),
            el('div',{style:'font-size:13px;font-weight:700;color:var(--fairway);height:18px;'}, holes[h] ? scoreName(holes[h], par && par[h]) : 'tap + / −')
          ]),
          signButton(pid, 1, size.btn, size.sign)
        ])
      ]));
      if(st.stopFor===pid) screen.appendChild(stopPanel(pid));
    });
    if(st.notice) screen.appendChild(el('div',{class:'stop-warning',role:'status',style:'margin:0;'}, st.notice));
    pids.filter(pid=>pastStop(pid, h)).forEach(pid=>screen.appendChild(stoppedRow(pid)));
  }

  const strip = el('div',{class:'hole-strip'}, Array.from({length:18}, (_,i)=>{
    const done = pids.every(pid=>holesFor(pid)[i]>0 || pastStop(pid, i));
    return el('button',{class:'strip-chip'+(i===h ? ' on' : (done ? ' done' : '')),'aria-label':'Hole '+(i+1),onclick:()=>goHole(i)},
      solo ? [el('span',{style:'font-size:11px;font-weight:600;opacity:.7;'}, String(i+1)), el('span',{style:'font-size:17px;font-weight:700;'}, holesFor(pids[0])[i] ? String(holesFor(pids[0])[i]) : '·')]
           : [el('span',{style:'font-size:16px;font-weight:700;'}, String(i+1))]);
  }));
  screen.appendChild(el('div',{class:'score-foot'},[
    strip,
    el('div',{style:'display:flex;gap:12px;'},[
      el('button',{class:'nav-btn',disabled:h===0,onclick:()=>goHole(h-1)}, '‹ Hole '+Math.max(1,h)),
      el('button',{class:'nav-btn next',onclick:advance}, (h===17 ? 'Finish' : 'Hole '+(h+2))+' ›')
    ])
  ]));
  app.appendChild(screen);
  if(st.board && !personal) renderBoardDrawer(app, st, round, par);
  if(below.childNodes.length){ below.className = 'score-screen'; below.style.paddingBottom = '20px'; app.appendChild(below); }
  // Keep the current hole in view in the strip.
  const on = strip.querySelector('.on');
  if(on) strip.scrollLeft = on.offsetLeft - strip.clientWidth/2 + on.clientWidth/2;
}

// A quick look at how everyone is doing, without leaving the scoring screen.
function renderBoardDrawer(app, st, round, par){
  const close = ()=>{ st.board = false; render(); };
  const individual = isIndividual(round);
  const res = computeTeamResults(round);
  // A player's skins in an individual round; null in a team round.
  const skinsOf = pid=>{
    if(!individual) return null;
    const side = res.status==='ok' ? res.teams.find(t=>t.pid===pid) : null;
    return side ? side.skins.length : 0;
  };
  const rows = (round.playerIds||[]).map(pid=>{
    const s = (round.scores||{})[pid] || {};
    const holes = eighteenHoles(s.holes);
    const thru = holes.filter(v=>v>0).length;
    const stopped = stoppedAfterOf(round, pid)!==null;
    return {pid, tag:unitTag(round, pid), thru, stopped, total:sumArr(holes), toPar: par && thru ? holesToPar(holes, par) : null,
      dots: stopped ? null : totalDotsOf(round, pid), skins: skinsOf(pid)};
  }).sort((a,b)=> (!a.thru)-(!b.thru) || (par ? a.toPar-b.toPar : b.thru-a.thru || a.total-b.total) || b.thru-a.thru);

  const panel = el('div',{class:'drawer'+(st.slide ? ' slide' : ''),role:'dialog','aria-label':'Leaderboard',onclick:e=>e.stopPropagation()});
  st.slide = false; // only slide when first opened, not on every score update
  panel.appendChild(el('div',{class:'row',style:'margin-bottom:8px;'},[
    el('h3',{style:'margin:0;'},'Leaderboard'),
    el('button',{class:'link-btn',style:'font-size:16px;padding:8px;',onclick:close},'Close')
  ]));

  if(res.status==='ok' && !individual){
    const t = el('table',{class:'results',style:'margin-bottom:14px;'},[el('tr',{},[el('th',{},'Team'), el('th',{},'Score'), el('th',{},'Skins')])]);
    res.teams.slice().sort((a,b)=>a.total-b.total).forEach(team=>t.appendChild(el('tr',{},[
      el('td',{style:'font-weight:700;'},'Team '+team.num), el('td',{}, String(team.total)), el('td',{}, String(team.skins.length))
    ])));
    panel.appendChild(t);
  }
  const wins = closestByHole(round);
  if(wins.length) panel.appendChild(el('div',{style:'margin-bottom:14px;font-size:14px;'},[
    el('div',{style:'font-weight:700;margin-bottom:4px;'},'Closest to pin'),
    ...wins.map(({hole, pid})=>{
      const tag = unitTag(round, pid);
      return el('div',{}, `Hole ${hole} · ${nameOf(round,pid)}${tag ? ' ('+tag+')' : ''}`);
    })
  ]));

  const table = el('table',{class:'results'},[el('tr',{},[el('th',{},'Player'), el('th',{},'Thru'), el('th',{},'Total'), par ? el('th',{},'To par') : null,
    individual ? el('th',{},'Skins') : null, el('th',{},'Dots')])]);
  rows.forEach(r=>table.appendChild(el('tr',{},[
    el('td',{style:'font-weight:'+(r.pid===myPidIn(round) ? 800 : 600)+';'}, nameOf(round,r.pid) + (r.tag ? ' · '+r.tag : '') + (r.stopped ? ' · stopped' : '')),
    el('td',{}, r.thru ? String(r.thru) : '–'),
    el('td',{}, r.thru ? String(r.total) : '–'),
    par ? el('td',{style:'font-weight:700;'}, r.toPar===null ? '–' : toParText(r.toPar)) : null,
    individual ? el('td',{}, String(r.skins)) : null,
    el('td',{}, r.dots===null ? '–' : (r.thru || r.dots ? String(r.dots) : '–'))
  ])));
  panel.appendChild(table);
  app.appendChild(el('div',{class:'drawer-back',onclick:close}, panel));
}

// Chooses up to five players to score together.
function renderScorePicker(app, round){
  const st = formState('__scorePickState', ()=>({}));
  if(st.id!==round.id){ const mine = myPidIn(round); st.id = round.id; st.picked = new Set(players.some(p=>p.id===mine) ? [mine] : []); st.open = false; }
  const card = el('div',{class:'card'});
  const last = (store('golf.scoring.'+round.id)||'').split(',').filter(pid=>(round.playerIds||[]).includes(pid) && canScore(round,pid));
  if(last.length){
    const who = last.length===1 && last[0]===myPidIn(round) ? 'my card' : last.map(pid=>nameOf(round,pid)).join(', ');
    card.appendChild(el('button',{class:'btn',style:'width:100%;margin-bottom:8px;',onclick:async()=>{
      if(!(await takeCards(round, last))) return;
      go('score', last.length===1 ? {id:round.id, pid:last[0]} : {id:round.id, pids:last});
    }}, 'Back to scoring · '+who));
  }
  card.appendChild(el('button',{class: last.length ? 'btn ghost' : 'btn',style:'width:100%;',onclick:()=>{
    st.open = !st.open;
    if(st.open && last.length) st.picked = new Set(last);
    render();
  }}, last.length ? 'Change who I am scoring' : 'Score hole by hole'));
  if(st.open){
    card.appendChild(el('div',{class:'small-note',style:'margin:10px 0 4px;'},'Choose yourself, or up to five players whose cards you are keeping.'));
    const ids = round.playerIds||[];
    const list = ids.length ? ids.map(pid=>({id:pid, name:nameOf(round,pid)})) : [];
    const mine = myPidIn(round);
    if(!list.some(p=>p.id===mine)) list.push({id:mine, name:myName()});
    st.picked.forEach(id=>{ if(!list.some(p=>p.id===id) || !canScore(round,id)) st.picked.delete(id); });
    list.sort((a,b)=>a.name.localeCompare(b.name)).forEach(p=>{
      const own = p.id!==mine && (round.ownCard||[]).includes(p.id);
      card.appendChild(checkRow(p.name + (own ? ' · keeping own card' : ''), st.picked.has(p.id), v=>{ if(v) st.picked.add(p.id); else st.picked.delete(p.id); render(); },
        !canScore(round,p.id) || (!st.picked.has(p.id) && st.picked.size>=5)));
    });
    card.appendChild(el('button',{class:'btn',style:'width:100%;margin-top:8px;',disabled:!st.picked.size,onclick:async()=>{
      const pids = list.filter(p=>st.picked.has(p.id)).map(p=>p.id);
      const join = pids.filter(pid=>!ids.includes(pid));
      if(join.length){
        const ok = await updateRoundFields(round.id, {
          playerIds: firebase.firestore.FieldValue.arrayUnion(...join),
          roundPlayers: firebase.firestore.FieldValue.arrayUnion(...join.map(pid=>({id:pid, name:list.find(p=>p.id===pid).name}))),
          ...Object.fromEntries(join.map(pid=>['scores.'+pid, {holes:Array(18).fill(0), gross:0}]))
        });
        if(!ok) return;
      }
      if(!(await takeCards(findRound(round.id)||round, pids))) return;
      st.open = false;
      go('score', pids.length===1 ? {id:round.id, pid:pids[0]} : {id:round.id, pids});
    }},'Start scoring'));
  }
  app.appendChild(card);
}
