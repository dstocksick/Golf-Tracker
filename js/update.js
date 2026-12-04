/* ---------- new version notice ---------- */
// Phones can hang on to an old copy of the app. Compare the version this page was
// built with to the published one, and offer to reload. Never reloads by itself.
const APP_VERSION = (document.querySelector('meta[name="app-version"]') || {}).content || '';

async function checkForUpdate(){
  if(!APP_VERSION || document.getElementById('updateBar')) return;
  try{
    const res = await fetch('version.json?t='+Date.now(), {cache:'no-store'});
    if(!res.ok) return;
    const {version} = await res.json();
    if(version && version!==APP_VERSION) showUpdateBar(version);
  }catch(e){ /* offline: try again next time */ }
}

function showUpdateBar(version){
  const bar = document.createElement('button');
  bar.id = 'updateBar';
  bar.textContent = 'New version available. Tap to update.';
  bar.style.cssText = 'position:sticky;top:0;z-index:50;display:block;width:100%;border:0;padding:12px 16px;background:var(--gold);color:#1C2119;font:700 14px inherit;font-family:inherit;cursor:pointer;';
  // A new address, so the phone cannot answer from its saved copy.
  bar.onclick = ()=> location.replace(location.pathname + '?v=' + encodeURIComponent(version));
  document.body.prepend(bar);
}

document.addEventListener('visibilitychange', ()=>{ if(document.visibilityState==='visible') checkForUpdate(); });
checkForUpdate();
