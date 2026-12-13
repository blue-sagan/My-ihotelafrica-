
async function registerIHotelBackgroundTasks(registration) {
  if (registration.sync && typeof registration.sync.register === 'function') {
    try { await registration.sync.register('ihotel-shell-refresh'); } catch (error) {
      // Background Sync is optional and can be disabled by the browser or device.
    }
  }
  if (registration.periodicSync && typeof registration.periodicSync.register === 'function' &&
      navigator.permissions && typeof navigator.permissions.query === 'function') {
    try {
      const permission = await navigator.permissions.query({ name: 'periodic-background-sync' });
      if (permission.state === 'granted') {
        await registration.periodicSync.register('ihotel-public-assets-refresh', {
          minInterval: 24 * 60 * 60 * 1000
        });
      }
    } catch (error) {
      // Periodic Background Sync is experimental and not available in every browser.
    }
  }
}

const ihotelServiceWorkerReady = window.__ihotelServiceWorkerReady ||
  (('serviceWorker' in navigator && window.isSecureContext)
    ? navigator.serviceWorker.register('/sw.js', { scope: '/' })
    : Promise.resolve(null));

ihotelServiceWorkerReady.then(registration => {
  if (registration) registerIHotelBackgroundTasks(registration);
}).catch(error => console.warn('iHotel service worker registration failed:', error));

function attachLaunchedStockFile() {
  const file = window.__ihotelPendingStockFile;
  const picker = document.getElementById('stock-file');
  const review = document.getElementById('stock-review');
  if (!file || !picker || !review || typeof DataTransfer === 'undefined') return false;
  const transfer = new DataTransfer();
  transfer.items.add(file);
  picker.files = transfer.files;
  delete window.__ihotelPendingStockFile;
  review.click(); // Parses and previews only; adding stock still requires confirmation.
  return true;
}

window.addEventListener('ihotel-stock-file-launch', attachLaunchedStockFile);
if (window.launchQueue && typeof window.launchQueue.setConsumer === 'function') {
  window.launchQueue.setConsumer(async launchParams => {
    const handle = launchParams.files && launchParams.files[0];
    if (!handle || typeof handle.getFile !== 'function') return;
    try {
      const file = await handle.getFile();
      if (!/\.(csv|xlsx)$/i.test(file.name) || file.size > 1048576) {
        flash('iHotel accepts CSV or XLSX stock files up to 1 MB.');
        return;
      }
      window.__ihotelPendingStockFile = file;
      if (!attachLaunchedStockFile()) {
        flash('Stock file received. Sign in with stock access to review it.');
      }
    } catch (error) {
      flash('iHotel could not read the file you opened.');
    }
  });
}
const URL_BASE='https://uckdgzsfsrpjpskybwnp.supabase.co', PUBLIC_KEY='sb_publishable_rUSwlrWJxSXfRrrUaYOUhQ_2fURQ7I0';
const networkStatus=document.getElementById('network-status');
function updateNetworkStatus(){networkStatus.hidden=navigator.onLine!==false;networkStatus.textContent=networkStatus.hidden?'':'You appear to be offline. Reconnect before saving changes or sending an order. If a request was already sent, check its status before retrying.'}
window.addEventListener('offline',updateNetworkStatus);window.addEventListener('online',updateNetworkStatus);updateNetworkStatus();
setTimeout(()=>{const n=document.getElementById('initial-loading');if(n)n.textContent='Still loading. Your connection may be slow; check your internet if this continues.'},8000);
document.addEventListener('invalid',e=>{const el=e.target;if(!el.matches('input,select,textarea')||!el.parentNode)return;let note=el.parentNode.querySelector('.field-error');if(!note){note=document.createElement('span');note.className='field-error';note.setAttribute('role','alert');el.insertAdjacentElement('afterend',note)}note.textContent=el.validationMessage||'Check this field and try again.';el.setAttribute('aria-invalid','true')},true);
document.addEventListener('input',e=>{const el=e.target;if(el.matches('input,select,textarea')&&el.checkValidity()){el.removeAttribute('aria-invalid');const note=el.parentNode?.querySelector('.field-error');if(note)note.remove()}});
const app=document.getElementById('app'), out=document.getElementById('logout'), ownPasswordButton=document.getElementById('my-password'), teamChatShortcut=document.getElementById('team-chat-shortcut');let db,session,hotel,tab=(()=>{
  try{
    const query=new URLSearchParams(location.search);
    const requestedProtocol=query.get('protocol');
    if(requestedProtocol){
      try{
        const protocolUrl=new URL(requestedProtocol);
        if(protocolUrl.protocol==='web+ihotel:'){
          const protocolTab=(protocolUrl.hostname||protocolUrl.pathname.replace(/^\/+/, '').split('/')[0]||'').toLowerCase();
          const allowedTabs=new Set(['overview','rooms','reservations','housekeeping','guests','orders','tables','floor','menu','menu-design','stock','staff','reports','activity','settings','assistant','team-chat','attention','my-record']);
          if(allowedTabs.has(protocolTab))return protocolTab;
        }
      }catch(error){
        // Invalid custom-protocol input falls back to the normal app start tab.
      }
    }
    const requestedTab=query.get('tab');
    return requestedTab&&/^[a-z-]{1,40}$/.test(requestedTab)?requestedTab:'overview';
  }catch{return 'overview'}
})(),role='Admin',staffChoices=[];const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const isManagement=()=>role==='Admin'||role==='Manager';
const field=(label,name,type='text',attrs='')=>`<div class="field"><label for="${name}">${label}</label><input id="${name}" name="${name}" type="${type}" ${attrs}></div>`;
function error(msg){const el=document.getElementById('error');if(el)el.textContent=msg}
function authPage(mode='login'){document.body.classList.remove('workspace-mode','platform-admin-mode');if(teamChatShortcut)teamChatShortcut.hidden=true;out.hidden=true;ownPasswordButton.hidden=true;{let pb=document.getElementById('platform-admin');if(pb)pb.hidden=true}let sign=mode==='signup',reset=mode==='reset';app.innerHTML=`<div class="panel auth"><img class="auth-logo" src="/icons/ihotel-logo.png" alt="iHotel"><p class="muted">WELCOME TO IHOTEL</p><h1>${sign?'Create your account':reset?'Reset password':'Sign in'}</h1><p class="muted">${sign?'Register with your email to create an administrator account. Staff logins are created by an administrator or manager.':reset?'For email accounts, we’ll send a reset link. Staff using a hotel username should ask their administrator or manager.':'Manage rooms, reservations, tables and your shared menu in one place.'}</p><div id="google-login-wrap" ${sign||reset?'hidden':''}><button type="button" class="google-login primary" id="google-login"><span aria-hidden="true">G</span> Continue with Google</button><p class="muted" style="text-align:center;font-size:12px;margin:10px 0">OR USE EMAIL OR STAFF USERNAME</p></div><form id="auth">${field(sign||reset?'Email':'Email or staff username','email',sign||reset?'email':'text','required autocomplete="username" autocapitalize="none"')}${reset?'':field('Password','password','password','required '+(sign?'minlength="8" ':'')+'autocomplete="'+(sign?'new-password':'current-password')+'"')}${sign?`<label style="display:flex;gap:8px;align-items:flex-start;margin-top:14px"><input style="width:auto;margin-top:5px" type="checkbox" required> <span>I agree to the <a href="terms.html" target="_blank" rel="noopener">Terms of Service</a> and acknowledge the <a href="privacy.html" target="_blank" rel="noopener">Privacy Policy</a>.</span></label>`:''}<div id="error" class="error" role="status"></div><button class="primary">${sign?'Create account':reset?'Send reset link':'Sign in'}</button></form><div class="actions" style="margin-top:15px"><button class="link" id="change">${sign||reset?'Back to sign in':'Create account'}</button>${sign||reset?'':'<button class="link" id="forgot">Forgot password?</button>'}</div><p class="notice">If you do not receive an account email, check your spam folder and contact your administrator.</p></div>`;if(!sign&&!reset){const googleButton=document.getElementById('google-login');googleButton.onclick=async()=>{googleButton.disabled=true;error('Connecting to Google…');try{const {error:oauthError}=await db.auth.signInWithOAuth({provider:'google',options:{redirectTo:location.origin+'/app.html',queryParams:{prompt:'select_account'}}});if(oauthError)throw oauthError;}catch(e){error(e.message||'Google sign-in could not be started. Please try again.');googleButton.disabled=false;}};}
document.getElementById('change').onclick=()=>authPage(sign||reset?'login':'signup');if(!sign&&!reset)document.getElementById('forgot').onclick=()=>authPage('reset');document.getElementById('auth').onsubmit=async e=>{e.preventDefault();const d=Object.fromEntries(new FormData(e.target));error('Please wait…');try{if(reset){let {error:err}=await db.auth.resetPasswordForEmail(d.email,{redirectTo:location.origin+'/'});if(err)throw err;error('If the account exists, check your email for a reset link.')}else if(sign){let {error:err}=await db.auth.signUp({email:d.email,password:d.password,options:{emailRedirectTo:location.origin+'/'}});if(err)throw err;error('Check your email to confirm your account before signing in.')}else{let identifier=d.email.trim().toLowerCase();if(/^[a-z0-9][a-z0-9._-]{1,31}@[a-z0-9][a-z0-9-]{2,79}$/.test(identifier)){let signed=await db.functions.invoke('staff-signin',{body:{username:identifier,password:d.password}});document.querySelector('#auth [name=password]').value='';if(signed.error||!signed.data?.access_token||!signed.data?.refresh_token)throw new Error('Sign-in unsuccessful. Check your details or try again later.');const saved=await db.auth.setSession({access_token:signed.data.access_token,refresh_token:signed.data.refresh_token});if(saved.error)throw new Error('Sign-in unsuccessful. Please try again.')}else{let {error:err}=await db.auth.signInWithPassword({email:identifier,password:d.password});if(err)throw err}await load()}}catch(err){error(err.message)}}}
function passwordPage(){app.innerHTML=`<div class="panel auth"><h1>Choose a new password</h1><form id="pw">${field('New password','password','password','required minlength="8" autocomplete="new-password"')}<div class="error" id="error"></div><button class="primary">Update password</button></form></div>`;document.getElementById('pw').onsubmit=async e=>{e.preventDefault();let d=Object.fromEntries(new FormData(e.target));let {error:err}=await db.auth.updateUser({password:d.password});if(err)error(err.message);else{tab='assistant';await load()}}}
async function load(){let s=await db.auth.getSession();session=s.data.session;if(!session){authPage();return}out.hidden=false;ownPasswordButton.hidden=false;const superAdminReady=ensureFeatureScripts(['/super-admin.js']).then(()=>window.iHotelSuperAdmin?.boot(db,session)).catch(()=>{});startNotifications();let preRead=await db.from('hotels').select('id,owner_id,name,mode,suspended_at,billing_blocked_at').order('created_at');
if(preRead.error){app.innerHTML=`<div class="panel error">${esc(preRead.error.message)}</div>`;return}
let list=preRead.data||[];
let preHotel=list.find(h=>h.id===hotel?.id)||list[0];
if(!preHotel||(!preHotel.suspended_at&&!preHotel.billing_blocked_at)){
 let claimed=await db.rpc('claim_staff_invitations');
 if(claimed.error){app.innerHTML=`<div class="panel error">${esc(claimed.error.message)}</div>`;return}
 if(Number(claimed.data)>0){
  let refreshed=await db.from('hotels').select('id,owner_id,name,mode,suspended_at,billing_blocked_at').order('created_at');
  if(refreshed.error){app.innerHTML=`<div class="panel error">${esc(refreshed.error.message)}</div>`;return}
  list=refreshed.data||[];
 }
}
if(!list.length){await superAdminReady;hotel=null;if(window.iHotelSuperAdmin?.isMember()){return window.iHotelSuperAdmin.open()}setup();return}hotel=list.find(h=>h.id===hotel?.id)||list[0];window.ihotelWorkspaces=list;if(hotel.billing_blocked_at&&!hotel.suspended_at){await billingBlockedView();return}if(hotel.suspended_at){document.body.classList.add('workspace-mode');out.hidden=false;ownPasswordButton.hidden=false;app.innerHTML=`<div class="panel"><p class="muted">HOTEL WORKSPACE</p><h1>${esc(hotel.name)}</h1><div class="notice" role="status"><strong>This hotel account is deactivated.</strong><p>Your records are safe, but access is paused. Contact iHotel to reactivate the account.</p><p><a href="https://wa.me/254747325843" target="_blank" rel="noopener noreferrer">WhatsApp support</a> · <a href="tel:+254747325843">0747 325 843</a> · <a href="mailto:ihotelke@gmail.com">ihotelke@gmail.com</a></p></div>${workspacePicker()}</div>`;bindWorkspace();return}role=hotel.owner_id===session.user.id?'Admin':null;if(!role){let m=await db.from('hotel_staff').select('role').eq('hotel_id',hotel.id).eq('auth_user_id',session.user.id).eq('active',true).maybeSingle();if(m.error||!m.data){app.innerHTML='<div class="panel error">Staff membership unavailable. Contact your hotel administrator.</div>';return}role=m.data.role}if(teamChatShortcut){teamChatShortcut.hidden=false;teamChatShortcut.onclick=()=>{tab='team-chat';dashboard()}}if(role==='Kitchen'&&!['overview','menu','orders','my-record','assistant','team-chat'].includes(tab))tab='overview';if(role==='Waiter'&&!['tables','floor','menu','orders','my-record','assistant','team-chat'].includes(tab))tab='tables';if(role==='Housekeeping')tab='housekeeping';await dashboard()}

function setup(){document.body.classList.remove('workspace-mode','platform-admin-mode');app.innerHTML=`<div class="panel auth"><h1>Set up your hotel</h1><p class="muted">Your account will be the administrator of this workspace.</p><form id="setup">${field('Hotel name','name','text','required maxlength="100"')}<div class="field"><label for="mode">Business type</label><select name="mode" id="mode"><option value="hotel_and_tables">Hotel and restaurant</option><option value="fast_food_only">Restaurant only</option><option value="hotel_only">Hotel only</option></select></div><div class="error" id="error"></div><button class="primary">Create workspace</button></form></div>`;document.getElementById('setup').onsubmit=async e=>{e.preventDefault();let d=Object.fromEntries(new FormData(e.target));let {error:err}=await db.from('hotels').insert({name:d.name.trim(),mode:d.mode,owner_id:session.user.id});if(err)error(err.message);else await load()}}
const sources={activity:'hotel_activity_log',guests:'hotel_guests',reports:'hotel_orders',housekeeping:'hotel_rooms',orders:'hotel_orders',overview:'hotel_menu',tables:'hotel_tables',staff:'hotel_staff',menu:'hotel_menu',stock:'hotel_stock_batches','menu-design':'hotel_menu',rooms:'hotel_rooms',reservations:'hotel_reservations'};
let currentItems=[],roomChoices=[];
const ORDER_PAGE_SIZE=100;
const GENERIC_PAGE_SIZE=100;
const STOCK_BATCH_PAGE_SIZE=200;
let stockHasMore=false,stockLoadingMore=false;
let recordsHasMore=false,recordsLoadingMore=false;
const ORDER_SELECT='id,table_code,status,created_at,items,total';
const TAB_SELECTS={
 activity:'id,entity,action,occurred_at,actor_id',
 guests:'id,name,email,phone,loyalty,stays,last_visit,notes,created_at',
 reservations:'id,guest_name,room_id,checkin,checkout,status,guests_count,quoted_total,guest_email,guest_phone,notes,created_at',
 tables:'id,name,code,zone,seats,status,waiter_id,created_at',
 staff:'id,name,role,email,active,auth_user_id,created_at',
 menu:'id,name,category,price,prep_mins,available,created_at',
 overview:'id,name,category,price,prep_mins,available,created_at',
 rooms:'id,number,room_type,rate,floor,capacity,status,reserved_for,notes,created_at',
 housekeeping:'id,number,room_type,rate,floor,capacity,status,reserved_for,notes,created_at',
 stock:'id,name,category,unit,quantity,low_stock,unit_cost,supplier,batch_code,expiry_date,updated_at,created_at',
 'menu-design':'id,name,category,price,prep_mins,available,created_at'
};
let ordersHasMore=false,ordersLoadingMore=false;
const hotelLogoLoads=new Map();
async function ensureHotelLogo(hotelId=hotel?.id){
 if(!hotelId)return null;
 if(hotel?.id===hotelId&&Object.prototype.hasOwnProperty.call(hotel,'logo_data'))return hotel.logo_data;
 if(!hotelLogoLoads.has(hotelId)){
  const request=db.from('hotels').select('logo_data').eq('id',hotelId).maybeSingle().then(({data,error})=>{
   if(error)throw error;
   const logo=data?.logo_data||null;
   if(hotel?.id===hotelId)hotel.logo_data=logo;
   return logo;
  }).finally(()=>hotelLogoLoads.delete(hotelId));
  hotelLogoLoads.set(hotelId,request);
 }
 return hotelLogoLoads.get(hotelId);
}
const AUTO_REFRESH_INTERVALS={orders:30000,overview:30000};
let autoRefreshTimer=null,lastOverviewRefresh=0,lastOrdersRefresh=0,refreshInFlight=false;
function mergeOrderRows(existing,incoming){
 const byId=new Map((existing||[]).map(order=>[order.id,order]));
 for(const order of incoming||[])byId.set(order.id,{...(byId.get(order.id)||{}),...order});
 return [...byId.values()].sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at))||String(b.id).localeCompare(String(a.id)));
}
async function loadOlderOrders(){
 if(ordersLoadingMore||!ordersHasMore||tab!=='orders'||!hotel?.id||!session)return;
 const hotelId=hotel.id,view=document.getElementById('view'),cursor=currentItems[currentItems.length-1];
 if(!view||!cursor){ordersHasMore=false;return}
 ordersLoadingMore=true;
 const button=view.querySelector('[data-load-older]');
 if(button){button.disabled=true;button.textContent='Loading older orders…'}
 try{
  const result=await db.from('hotel_orders').select(ORDER_SELECT).eq('hotel_id',hotelId)
   .or(`created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.lt.${cursor.id})`)
   .order('created_at',{ascending:false}).order('id',{ascending:false}).limit(ORDER_PAGE_SIZE);
  if(result.error)throw result.error;
  if(hotel?.id!==hotelId||tab!=='orders'||document.getElementById('view')!==view)return;
  const rows=result.data||[];
  currentItems=mergeOrderRows(currentItems,rows);
  ordersHasMore=rows.length===ORDER_PAGE_SIZE;
  view.innerHTML=renderOrders(currentItems);
  bindOrderControls();
 }catch(error){
  if(document.getElementById('view')===view){
   const status=view.querySelector('#orders-refresh-status');
   if(status)status.textContent='Older orders could not be loaded. Check your connection and try again.';
   const retry=view.querySelector('[data-load-older]');if(retry){retry.disabled=false;retry.textContent='Retry older orders'}
  }
 }finally{
  ordersLoadingMore=false;
  const retry=view.querySelector('[data-load-older]');if(retry&&ordersHasMore)retry.disabled=false;
 }
}
const TAB_GROUPS=[['Front desk',['overview','rooms','reservations','housekeeping','guests']],['Service',['orders','tables','floor','menu','menu-design']],['Back office',['stock','staff','reports','activity','settings']]];
async function refreshOrdersInPlace(force=false){
  if(refreshInFlight||tab!=='orders'||!hotel?.id||!session||document.visibilityState!=='visible'||navigator.onLine===false)return;
  if(!force&&Date.now()-lastOrdersRefresh<20000)return;
  const hotelId=hotel.id,view=document.getElementById('view');if(!view)return;
  refreshInFlight=true;
  try{
    const result=await db.from('hotel_orders').select(ORDER_SELECT).eq('hotel_id',hotelId)
      .order('created_at',{ascending:false}).order('id',{ascending:false}).limit(ORDER_PAGE_SIZE);
    if(result.error)throw result.error;
    if(hotel?.id!==hotelId||tab!=='orders'||document.getElementById('view')!==view)return;
    currentItems=mergeOrderRows(currentItems,result.data||[]);
    lastOrdersRefresh=Date.now();
    view.innerHTML=renderOrders(currentItems);
    bindOrderControls();
    const stamp=view.querySelector('#orders-last-updated');if(stamp)stamp.textContent='Updated '+new Date().toLocaleTimeString('en-KE',{timeZone:'Africa/Nairobi'});
  }catch(e){const status=view.querySelector('#orders-refresh-status');if(status)status.textContent='Could not refresh. Will retry automatically.';}
  finally{refreshInFlight=false;}
}
function bindOrderControls(){
  document.querySelectorAll('[data-order-status]').forEach(b=>b.onchange=()=>setOrderStatus(b.dataset.orderStatus,b.value));
  document.querySelectorAll('[data-print-staff-bill]').forEach(b=>b.onclick=()=>printStaffBill(b.dataset.printStaffBill));
  const button=document.getElementById('refresh-orders');if(button)button.onclick=()=>refreshOrdersInPlace(true);
  const older=document.querySelector('[data-load-older]');if(older)older.onclick=loadOlderOrders;
}
async function refreshActiveWorkspace(){
  if(refreshInFlight||document.visibilityState!=='visible'||navigator.onLine===false||!session||!hotel)return;
  if(tab==='orders')return refreshOrdersInPlace();
  if(tab==='overview'&&isManagement()&&Date.now()-lastOverviewRefresh>=AUTO_REFRESH_INTERVALS.overview){
    refreshInFlight=true;try{await renderCommandCentre(hotel.id);lastOverviewRefresh=Date.now();}finally{refreshInFlight=false;}
  }
}
function configureAutoRefresh(){
  if(autoRefreshTimer)clearInterval(autoRefreshTimer);
  if(!session||!hotel||!AUTO_REFRESH_INTERVALS[tab]){autoRefreshTimer=null;return;}
  autoRefreshTimer=setInterval(refreshActiveWorkspace,30000);
}
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')refreshActiveWorkspace();});
window.addEventListener('online',()=>refreshActiveWorkspace());
window.addEventListener('focus',()=>refreshActiveWorkspace());
function flash(msg){
  let t=document.getElementById('flash-toast');
  if(!t){t=document.createElement('div');t.id='flash-toast';t.className='flash-toast';t.setAttribute('role','status');t.setAttribute('aria-live','polite');document.body.appendChild(t)}
  t.textContent=msg;t.dataset.show='true';
  clearTimeout(t._timer);t._timer=setTimeout(()=>{t.dataset.show='false'},3500);
}
function enhanceForms(){
  document.querySelectorAll('form').forEach(f=>{
    if(f.dataset.enhanced)return;f.dataset.enhanced='1';
    const btn=f.querySelector('button.primary')||f.querySelector('button[type=submit]');
    const req=[...f.querySelectorAll('[required]')];
    if(btn&&req.length){
      let hint=f.querySelector('.form-hint');
      if(!hint){hint=document.createElement('p');hint.className='muted form-hint';hint.setAttribute('role','status');btn.insertAdjacentElement('afterend',hint)}
      const sync=()=>{
        const missing=req.some(el=>el.type==='checkbox'?!el.checked:!String(el.value??'').trim());
        btn.disabled=missing;
        btn.setAttribute('aria-disabled',String(missing));
        hint.hidden=!missing;
        hint.textContent=missing?'Fill in the required fields to continue.':'';
      };
      req.forEach(el=>{el.addEventListener('input',sync);el.addEventListener('change',sync)});
      sync();
    }
    const ci=f.querySelector('input[name=checkin]'),co=f.querySelector('input[name=checkout]');
    if(ci&&co&&!ci.dataset.linked){
      ci.dataset.linked='1';
      ci.addEventListener('change',()=>{
        if(!ci.value)return;
        const d=new Date(ci.value+'T00:00:00');d.setDate(d.getDate()+1);
        const iso=d.toISOString().slice(0,10);
        co.min=iso;
        if(!co.value||co.value<=ci.value){co.value=iso;co.dispatchEvent(new Event('input',{bubbles:true}));}
      });
    }
  });
}


function tabNav(tabs){
  tabs=tabs.map(([key,label])=>[key,key==='menu'?'Food menu':label]);
  const grouped=TAB_GROUPS.flatMap(g=>g[1]);
  const button=([v,t])=>`<button type="button" data-tab="${v}" ${v===tab?'aria-current="page"':''}><span class="workspace-nav-label">${t}</span></button>`;
  let html='',placed=new Set();
  for(const [label,ids] of TAB_GROUPS){
    const inside=tabs.filter(t=>ids.includes(t[0]));
    if(!inside.length)continue;
    html+=`<span class="nav-group" aria-hidden="true">${label}</span>`+inside.map(button).join('');
    inside.forEach(t=>placed.add(t[0]));
  }
  const rest=tabs.filter(t=>!placed.has(t[0]));
  if(rest.length)html+=`<span class="nav-group" aria-hidden="true">More</span>`+rest.map(button).join('');
  return html;
}
const FEATURE_SCRIPTS_BY_TAB={
 'team-chat':['/team-chat.js'],
 'floor':['/floor-plan.js'],
 'reports':['/floor-plan.js'],
 'distribution':['/distribution-panel.js'],
 'stock':['/stock-sheet.js','/stock-feature.js'],
 'assistant':['/assistant-panel.js'],
 'housekeeping':['/care-panel.js','/room-workflow.js'],
 'attention':['/attention-panel.js','/zone-panel.js'],
 'my-record':['/attention-panel.js']
};
const featureScriptPromises=new Map();
async function ensureFeatureScripts(paths){
 return paths.reduce((chain,path)=>chain.then(()=>{
  if(featureScriptPromises.has(path))return featureScriptPromises.get(path);
  const pending=new Promise((resolve,reject)=>{
   const script=document.createElement('script');script.src=path;script.async=true;
   script.onload=resolve;script.onerror=()=>{featureScriptPromises.delete(path);reject(new Error('Could not load '+path+'. Check your connection and retry.'));};
   document.head.appendChild(script);
  });
  featureScriptPromises.set(path,pending);return pending;
 }),Promise.resolve());
}
function ensureFeatureScriptsForTab(){
 const paths=tab==='housekeeping'&&role==='Housekeeping'?['/care-staff.js']:[...(FEATURE_SCRIPTS_BY_TAB[tab]||[])];
 if(tab==='settings')paths.push('/payment-ui.js','/floor-plan.js');
 return ensureFeatureScripts(paths);
}
async function dashboard(){if(tab!=='overview')window.iHotelCancelCommandCentre?.();try{await ensureFeatureScriptsForTab()}catch(e){app.innerHTML=`<div class="panel error" role="alert">${esc(e.message||'This section could not be loaded.')} <button type="button" id="retry-feature-load">Retry</button></div>`;document.getElementById('retry-feature-load')?.addEventListener('click',()=>dashboard());return}if(tab==='stock'&&document.querySelector('.stock-sheet')&&window.stockSheetController?.hotelId===hotel?.id&&(window.stockSheetController.isDirty()||window.stockSheetController.isBusy()))return;document.body.classList.add('workspace-mode');syncMenuShortcut();syncAssistantBubble();out.hidden=false;if(tab!=='floor'&&typeof teardownFloorPlan==='function')teardownFloorPlan();if(tab==='team-chat'){app.innerHTML='<div id="team-chat-mount"></div>';bindWorkspace();await window.iHotelTeamChat.render('team-chat-mount',{db,hotel,role,session});return}if(role==='Housekeeping'&&typeof housekeeperDashboard==='function')return housekeeperDashboard();if(role==='Waiter'&&hotel.mode==='hotel_only'){app.innerHTML=`<div class="panel"><h1>${esc(hotel.name)}</h1><p>Table service is not enabled for this hotel.</p>${workspacePicker()}</div>`;bindWorkspace();return}if(!['Admin','Manager','Kitchen','Waiter'].includes(role)){app.innerHTML=`<div class="panel"><h1>${esc(hotel.name)}</h1><p>Your ${esc(role)} account is active. No operational access is assigned to this role yet.</p>${workspacePicker()}</div>`;bindWorkspace();return}if(tab==='attention'||tab==='my-record'){app.innerHTML=tab==='attention'?`<div id="att-mount"></div><div id="zone-mount"></div><div id="speed-mount"></div><div id="ppe-mount"></div>`:`<div id="att-mount"></div>`;bindWorkspace();if(tab==='attention'){await window.iHotelAttention.renderServiceWatch('att-mount');if(window.iHotelZones){await window.iHotelZones.renderZoneWatch('zone-mount');await window.iHotelZones.renderServiceSpeed('speed-mount');await window.iHotelZones.renderPpePanel('ppe-mount');}}else await window.iHotelAttention.renderMyRecord('att-mount');return}
 const source=sources[tab]||sources.tables;const columns=tab==='orders'?ORDER_SELECT:(TAB_SELECTS[tab]||'*');let query=db.from(source).select(columns).eq('hotel_id',hotel.id);
 if(tab==='orders')query=query.order('created_at',{ascending:false}).order('id',{ascending:false}).limit(ORDER_PAGE_SIZE);
 else if(tab==='stock')query=query.order('created_at',{ascending:false}).order('id',{ascending:false}).limit(STOCK_BATCH_PAGE_SIZE);
 else query=query.order(tab==='activity'?'occurred_at':'created_at',{ascending:false});
 if(tab==='guests'||tab==='reservations')query=query.order('id',{ascending:false}).limit(GENERIC_PAGE_SIZE);
 if(tab==='activity')query=query.limit(100);
 const [primaryResult,roomsResult,staffResult,staffUsersResult]=await Promise.all([
  tab==='assistant'||tab==='reports'||(tab==='overview'&&isManagement())?Promise.resolve({data:[],error:null}):query,
  tab==='reservations'?db.from('hotel_rooms').select('id,number,room_type').eq('hotel_id',hotel.id).order('number'):Promise.resolve({data:null,error:null}),
  tab==='tables'?db.from('hotel_staff').select('id,name').eq('hotel_id',hotel.id):Promise.resolve({data:null,error:null}),
  tab==='staff'&&isManagement()?db.rpc('staff_portal_usernames',{p_hotel:hotel.id}):Promise.resolve({data:null,error:null})
 ]);
 const {data,error:err}=primaryResult;
 if(err){app.innerHTML=`<div class="panel error">${esc(err.message)}</div>`;return}
 currentItems=data||[];
 if(tab==='orders'){ordersHasMore=currentItems.length===ORDER_PAGE_SIZE;ordersLoadingMore=false;lastOrdersRefresh=Date.now();}
 if(tab==='stock'){stockHasMore=currentItems.length===STOCK_BATCH_PAGE_SIZE;stockLoadingMore=false;}
 if(tab==='guests'||tab==='reservations'){recordsHasMore=currentItems.length===GENERIC_PAGE_SIZE;recordsLoadingMore=false;}
 if(tab==='staff'&&isManagement()&&!staffUsersResult.error){let names=new Map((staffUsersResult.data||[]).map(x=>[x.staff_id,x.username]));currentItems.forEach(x=>x.portal_username=names.get(x.id)||null);}
 if(tab==='reservations'){if(roomsResult.error){app.innerHTML=`<div class="panel error">${esc(roomsResult.error.message)}</div>`;return}roomChoices=roomsResult.data||[];}
 if(tab==='tables')staffChoices=staffResult.error?[]:(staffResult.data||[]);
const dining=hotel.mode!=='hotel_only';const tabs=role==='Kitchen'?[['overview','Overview'],['menu','Menu'],...(dining?[['orders','Orders']]:[]),['my-record','My record'],['assistant','iHotel AI'],['team-chat','Team chat']]:role==='Waiter'?[['tables','My tables'],['floor','Floor plan'],['menu','Available menu'],['orders','Orders'],['my-record','My record'],['assistant','iHotel AI'],['team-chat','Team chat']]:[['overview','Overview'],['team-chat','Team chat'], ...(dining?[['orders','Orders'],['tables','Tables'],['floor','Floor plan']]:[]),['attention','Service watch'],['staff','Staff'],['menu','Menu'],['menu-design','Menu design'],['stock','Stock'],['guests','Guests'],['reports','Reports'],['activity','Activity'],...(hotel.mode!=='fast_food_only'?[['rooms','Rooms'],['reservations','Reservations'],['housekeeping','Housekeeping'],['distribution','Distribution']]:[]),['settings','Hotel settings'],['assistant','iHotel AI']];if(tab!=='assistant'&&!tabs.some(t=>t[0]===tab)){tab=tabs[0][0];return dashboard()}app.innerHTML=`<p class="muted">${esc(role.toUpperCase())} WORKSPACE</p>${workspacePicker()}<span id="hotel-logo-slot">${hotel.logo_data?`<img src="${esc(hotel.logo_data)}" alt="Hotel logo" style="max-width:110px;max-height:70px;object-fit:contain">`:''}</span><h1>${esc(hotel.name)}</h1><p class="muted">Manage your hotel workspace.</p><dialog id="workspace-drawer" aria-label="Workspace menu"><div class="workspace-drawer-heading"><strong>Workspace menu</strong><button type="button" id="workspace-drawer-close" aria-label="Close workspace menu">×</button></div><nav class="tabs" id="workspace-nav" aria-label="Workspace sections">${tabNav(tabs)}</nav></dialog><div id="view"></div>`;bindWorkspace();bindWorkspaceDrawer();const logoHotelId=hotel.id;ensureHotelLogo(logoHotelId).then(logo=>{if(logo&&hotel?.id===logoHotelId){const slot=document.getElementById('hotel-logo-slot');if(slot)slot.innerHTML=`<img src="${esc(logo)}" alt="Hotel logo" style="max-width:110px;max-height:70px;object-fit:contain">`;}}).catch(()=>{});document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{closeWorkspaceDrawer();tab=b.dataset.tab;document.querySelectorAll('[data-tab]').forEach(x=>x.removeAttribute('aria-current'));b.setAttribute('aria-current','page');tab==='settings'?settings():dashboard()});document.getElementById('view').innerHTML=(tab==='floor'?'<section class="panel floor-board" id="floor-panel"><p class="muted">Loading floor plan…</p></section>':'')+(tab==='overview'&&isManagement()?'<section class="panel" id="overview-counts" aria-live="polite">Loading property summary…</section>':'')+(tab==='distribution'?'<div id="distribution-mount"></div>':'')+(tab==='menu-design'?'<section class="panel" id="menu-designer">Loading menu design…</section>':tab==='stock'?'<section class="panel" id="stock-panel">Loading stock…</section>':(tab==='assistant'?'<section class="panel" id="assistant-panel"></section>':tab==='floor'?'':renderList(currentItems)));if(tab==='floor'&&typeof renderFloorPlan==='function')renderFloorPlan();if(tab==='housekeeping'&&typeof loadCareTasks==='function'){bindRoomWorkflow(currentItems);loadCareTasks();}if(tab==='menu-design')loadMenuDesigner();if(tab==='stock'){
 await renderStockPanel();
 const more=document.getElementById('stock-load-older');
 if(more){more.hidden=!stockHasMore;more.onclick=loadOlderStockBatches;}
}if(tab==='assistant')renderAssistantPanel();if(tab==='distribution'&&window.iHotelDistribution)window.iHotelDistribution.renderDistribution('distribution-mount',{db,hotelId:hotel.id});if(tab==='overview'&&isManagement()){loadOverviewCounts(hotel.id);lastOverviewRefresh=Date.now();}if(tab==='reports'&&isManagement())loadReport(hotel.id);if(tab==='reports'&&isManagement()&&typeof renderFloorReport==='function')renderFloorReport();let form=document.getElementById('add');if(form)form.onsubmit=add;enhanceForms();if(tab==='menu')bindMenuWorkspace();document.querySelectorAll('[data-remove]').forEach(b=>b.onclick=()=>remove(b.dataset.remove));document.querySelectorAll('[data-qr]').forEach(b=>b.onclick=()=>downloadQR(b.dataset.qr));document.querySelectorAll('[data-edit-menu]').forEach(b=>b.onclick=()=>editMenu(b.dataset.editMenu));document.querySelectorAll('[data-toggle]').forEach(b=>b.onclick=()=>toggleMenu(b.dataset.toggle));document.querySelectorAll('[data-cancel]').forEach(b=>b.onclick=()=>cancelReservation(b.dataset.cancel));document.querySelectorAll('[data-status]').forEach(b=>b.onchange=()=>changeTableStatus(b.dataset.status,b.value));document.querySelectorAll('[data-active]').forEach(b=>b.onclick=()=>toggleStaff(b.dataset.active));document.querySelectorAll('[data-role]').forEach(b=>b.onclick=()=>editStaffRole(b.dataset.role));document.querySelectorAll('[data-staff-name]').forEach(b=>b.onclick=()=>editStaffName(b.dataset.staffName));document.querySelectorAll('[data-staff-email]').forEach(b=>b.onclick=()=>editStaffEmail(b.dataset.staffEmail));document.querySelectorAll('[data-reset-staff]').forEach(b=>b.onclick=()=>resetStaff(b.dataset.resetStaff));document.querySelectorAll('[data-set-staff-password]').forEach(b=>b.onclick=()=>showStaffPassword(b.dataset.setStaffPassword));document.querySelectorAll('[data-create-staff-login]').forEach(b=>b.onclick=()=>showStaffProvision(b.dataset.createStaffLogin));document.querySelectorAll('[data-room-status]').forEach(b=>b.onchange=()=>changeRoomStatus(b.dataset.roomStatus,b.value));document.querySelectorAll('[data-res-action]').forEach(b=>b.onclick=()=>reservationAction(b.dataset.id,b.dataset.resAction));document.querySelectorAll('[data-edit-item]').forEach(b=>b.onclick=()=>editItem(b.dataset.editItem));document.querySelectorAll('[data-edit-guest]').forEach(b=>b.onclick=()=>editGuest(b.dataset.editGuest));document.querySelectorAll('[data-care]').forEach(b=>b.onclick=()=>editCare(b.dataset.care));document.querySelectorAll('[data-order-status]').forEach(b=>b.onchange=()=>setOrderStatus(b.dataset.orderStatus,b.value));document.querySelectorAll('[data-print-staff-bill]').forEach(b=>b.onclick=()=>printStaffBill(b.dataset.printStaffBill));bindOrderControls();document.querySelectorAll('[data-load-older-records]').forEach(b=>b.onclick=loadOlderRecords);configureAutoRefresh();}
async function loadOverviewCounts(hotelId){return renderCommandCentre(hotelId)}
function workspacePicker(){let list=window.ihotelWorkspaces||[];return list.length>1?`<label for="workspace">Workspace</label><select id="workspace">${list.map(h=>`<option value="${esc(h.id)}" ${hotel.id===h.id?'selected':''}>${esc(h.name)}</option>`).join('')}</select>`:''}
function bindWorkspace(){let el=document.getElementById('workspace');if(el)el.onchange=()=>{hotel=(window.ihotelWorkspaces||[]).find(h=>h.id===el.value);tab='tables';load()}}

// Menu workspace. Uses the existing hotel_menu CRUD handlers and role checks.
function renderMenuWorkspace(items) {
 const canManage=isManagement()||role==='Kitchen';
 const categories=[...new Set(items.map(i=>i.category||'Uncategorised'))].sort();
 const available=items.filter(i=>i.available).length;
 return `<section class="menu-workspace" aria-label="Menu management">
 <div class="menu-heading"><div><span class="menu-eyebrow">FOOD & BEVERAGE</span><h2>Your menu, beautifully organised.</h2><p>One menu for every table. Keep your dishes and availability up to date.</p></div>${canManage?'<button type="button" class="primary" id="menu-add-open">+ Add menu item</button>':''}</div>
 <div class="menu-metrics"><div><span>Menu items</span><strong>${items.length}</strong></div><div><span>Available now</span><strong>${available}<small> / ${items.length}</small></strong></div><div><span>Categories</span><strong>${categories.length}</strong></div><div class="menu-note"><span class="menu-dot"></span><p>Available items appear on your table QR menus.</p></div></div>
 ${canManage?`<details class="menu-add panel" id="menu-add-panel"><summary>Add a new dish or drink <span>＋</span></summary><form id="add"><div class="grid">${field('Item name','name','text','required maxlength="120" placeholder="e.g. Grilled tilapia"')}${field('Category','category','text','required maxlength="80" placeholder="e.g. Main dishes"')}${field('Price','price','number','required min="0" step="0.01" placeholder="0.00"')}${field('Preparation time (minutes)','prep_mins','number','required min="0" max="1440" step="1" value="10"')}</div><button class="primary" type="submit">Save menu item</button></form></details>`:''}<div id="error" class="error" role="status"></div>
 <section class="menu-catalogue"><div class="menu-tools"><div><h3>The collection</h3><p id="menu-result-count" role="status">${items.length} items</p></div><div class="menu-controls"><label class="menu-search">Search menu<input id="menu-search" type="search" placeholder="Search dishes or categories…"></label><label>Availability<select id="menu-availability"><option value="all">All availability</option><option value="available">Available</option><option value="unavailable">Unavailable</option></select></label></div></div>
 <div class="menu-categories" aria-label="Filter by category"><button type="button" data-menu-category="" aria-pressed="true">All items <span>${items.length}</span></button>${categories.map(c=>`<button type="button" data-menu-category="${esc(c)}" aria-pressed="false">${esc(c)} <span>${items.filter(i=>(i.category||'Uncategorised')===c).length}</span></button>`).join('')}</div>
 <div class="menu-cards">${items.map((i,n)=>`<article class="menu-dish" data-menu-card data-category="${esc(i.category||'Uncategorised')}" data-search="${esc((i.name+' '+(i.category||'')).toLowerCase())}" data-available="${!!i.available}"><div class="menu-dish-top"><span class="menu-dish-index">${String(n+1).padStart(2,'0')}</span><span class="menu-state ${i.available?'is-available':'is-unavailable'}">${i.available?'Available':'Unavailable'}</span></div><span class="menu-dish-category">${esc(i.category||'Uncategorised')}</span><h4>${esc(i.name)}</h4><div class="menu-dish-detail"><strong>${esc(Number(i.price).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2}))}</strong><span>${esc(i.prep_mins??10)} min prep</span></div>${canManage?`<div class="menu-dish-actions"><button type="button" data-edit-menu="${esc(i.id)}" aria-label="Edit ${esc(i.name)}">Edit item ↗</button><button type="button" data-toggle="${esc(i.id)}" aria-label="${i.available?'Mark unavailable':'Mark available'}: ${esc(i.name)}">${i.available?'Hide from menu':'Make available'}</button><button type="button" class="menu-remove" data-remove="${esc(i.id)}" aria-label="Remove ${esc(i.name)}">Remove</button></div>`:''}</article>`).join('')}</div>
 <div class="menu-empty" id="menu-empty" ${items.length?'hidden':''}><span>◇</span><h3>${items.length?'No matching dishes':'A fresh menu starts here'}</h3><p>${items.length?'Try another search, category or availability filter.':canManage?'Add your first dish or drink to start building your menu.':'No menu items have been added yet.'}</p>${items.length?'<button type="button" id="menu-reset">Clear filters</button>':''}</div>
 </section><p class="menu-footnote">${canManage?'Tip: use Menu design to add dish photos and customise your guest-facing menu.':'Availability is managed by your kitchen and management team.'}</p></section>`;
}
function bindMenuWorkspace(){
 const root=document.querySelector('.menu-workspace');if(!root)return;
 let category='';const search=root.querySelector('#menu-search'),availability=root.querySelector('#menu-availability');
 const apply=()=>{let count=0;root.querySelectorAll('[data-menu-card]').forEach(card=>{const show=(!category||card.dataset.category===category)&&card.dataset.search.includes(search.value.trim().toLowerCase())&&(availability.value==='all'||card.dataset.available===String(availability.value==='available'));card.hidden=!show;if(show)count++});root.querySelector('#menu-result-count').textContent=`${count} ${count===1?'item':'items'} shown`;root.querySelector('#menu-empty').hidden=count>0;root.querySelectorAll('[data-menu-category]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.menuCategory===category)))};
 search.oninput=apply;availability.onchange=apply;
 root.querySelectorAll('[data-menu-category]').forEach(b=>b.onclick=()=>{category=b.dataset.menuCategory;apply()});
 const reset=root.querySelector('#menu-reset');if(reset)reset.onclick=()=>{category='';search.value='';availability.value='all';apply()};
 const open=root.querySelector('#menu-add-open');if(open)open.onclick=()=>{const panel=root.querySelector('#menu-add-panel');panel.open=true;panel.querySelector('input').focus();};
}

function syncMenuShortcut(){
 let button=document.getElementById('header-menu');
 if(!button){button=document.createElement('button');button.id='header-menu';button.type='button';button.setAttribute('aria-controls','workspace-nav');button.innerHTML='<span aria-hidden="true">☷</span> Menu';document.querySelector('header').insertBefore(button,document.querySelector('header .actions'));}
 button.hidden=!hotel||!['Admin','Manager','Kitchen','Waiter'].includes(role)||(role==='Waiter'&&hotel.mode==='hotel_only');
 button.setAttribute('aria-label','Open workspace menu');
 button.removeAttribute('aria-current');
 button.setAttribute('aria-expanded',String(!!document.getElementById('workspace-drawer')?.open));
 button.onclick=()=>{const drawer=document.getElementById('workspace-drawer');if(!drawer)return;if(drawer.open){closeWorkspaceDrawer();return}if(window.matchMedia('(min-width: 761px)').matches){drawer.show();}else{drawer.showModal();document.body.style.overflow='hidden';}button.setAttribute('aria-expanded','true');};
}
function closeWorkspaceDrawer(){document.getElementById('workspace-drawer')?.close();document.body.style.overflow='';document.getElementById('header-menu')?.setAttribute('aria-expanded','false');}
function bindWorkspaceDrawer(){
 const drawer=document.getElementById('workspace-drawer');document.body.style.overflow='';document.getElementById('header-menu')?.setAttribute('aria-expanded','false');
 document.getElementById('workspace-drawer-close').onclick=closeWorkspaceDrawer;
 if(window.matchMedia('(min-width: 761px)').matches&&!drawer.open){drawer.show();document.getElementById('header-menu')?.setAttribute('aria-expanded','true');}
 drawer.addEventListener('click',e=>{if(e.target===drawer){const r=drawer.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeWorkspaceDrawer();}});
 drawer.addEventListener('close',()=>{document.body.style.overflow='';document.getElementById('header-menu')?.setAttribute('aria-expanded','false');});
 drawer.addEventListener('cancel',()=>{document.body.style.overflow='';document.getElementById('header-menu')?.setAttribute('aria-expanded','false');});
}

function openMenuEditor(id){
 if(!(isManagement()||role==='Kitchen'))return;
 const item=currentItems.find(x=>x.id===id);if(!item)return;
 const hotelId=hotel.id,returnFocus=document.activeElement;
 const dialog=document.createElement('dialog');dialog.className='menu-editor';
 dialog.setAttribute('aria-labelledby','menu-editor-title');
 dialog.innerHTML=`<form><div class="menu-editor-head"><div><span class="menu-eyebrow">REFINE YOUR MENU</span><h2 id="menu-editor-title">Edit menu item</h2></div><button type="button" data-close aria-label="Close editor">×</button></div><p class="muted">Update the details your team and guests see.</p><label>Item name<input name="name" required maxlength="120" value="${esc(item.name)}"></label><label>Category<input name="category" required maxlength="80" value="${esc(item.category)}"></label><div class="grid"><label>Price<input name="price" type="number" min="0" step="0.01" required value="${esc(item.price)}"></label><label>Preparation (minutes)<input name="prep_mins" type="number" min="0" max="1440" step="1" required value="${esc(item.prep_mins??10)}"></label></div><p class="error" role="status" id="menu-editor-error"></p><div class="menu-editor-footer"><button type="button" data-close>Cancel</button><button class="primary" type="submit">Save changes</button></div></form>`;
 document.body.append(dialog);dialog.showModal();
 const close=()=>dialog.close();dialog.querySelectorAll('[data-close]').forEach(b=>b.onclick=close);
 dialog.onclose=()=>{dialog.remove();if(returnFocus?.isConnected)returnFocus.focus()};
 dialog.querySelector('form').onsubmit=async event=>{event.preventDefault();const data=Object.fromEntries(new FormData(event.target));const row={name:data.name.trim(),category:data.category.trim(),price:Number(data.price),prep_mins:Number(data.prep_mins)};const status=dialog.querySelector('[role=status]'),save=dialog.querySelector('[type=submit]');if(!row.name||!row.category||!Number.isFinite(row.price)||row.price<0||!Number.isInteger(row.prep_mins)||row.prep_mins<0||row.prep_mins>1440){status.textContent='Enter a name, category, valid price and preparation time.';return}save.disabled=true;status.textContent='Saving…';try{const result=await db.from('hotel_menu').update(row).eq('id',id).eq('hotel_id',hotelId);if(result.error)throw result.error;close();if(hotel?.id===hotelId&&tab==='menu'){flash('Menu item updated');await dashboard()}}catch(e){if(dialog.isConnected){status.textContent=e.message||'Could not save. Please try again.';save.disabled=false}}};
}

function renderList(items){if(tab==='overview'&&isManagement())return '';if(tab==='menu')return renderMenuWorkspace(items);if(tab==='activity')return renderActivity(items);if(tab==='guests')return renderGuests(items);if(tab==='reports')return '<section class="panel" id="report-panel">Loading report…</section>';if(tab==='housekeeping')return renderHousekeeping(items);if(tab==='orders')return renderOrders(items);let form='';if(tab==='tables')form=field('Table code','code','text','required maxlength="30" pattern="[A-Za-z0-9_-]+"')+field('Table name','name','text','required maxlength="100"')+field('Zone','zone','text','required maxlength="100" value="Main dining"')+field('Seats','seats','number','required min="1" max="100" value="4"');else if(tab==='staff')form=field('Full name','name','text','required maxlength="100"')+`<div class="field"><label for="role">Role</label><select name="role" id="role">${['Waiter','Kitchen','Reception','Housekeeping','Manager','Other'].map(x=>`<option>${x}</option>`).join('')}</select></div>`;else if(tab==='menu'||tab==='overview')form=field('Item name','name','text','required maxlength="120"')+field('Category','category','text','required maxlength="80"')+field('Price','price','number','required min="0" step="0.01"')+'<details class="optional"><summary>Advanced · preparation time</summary>'+field('Preparation time (minutes)','prep_mins','number','required min="0" max="1440" step="1" value="10"')+'</details>';else if(tab==='rooms')form=field('Room number','number','text','required maxlength="30" pattern="[A-Za-z0-9_-]+"')+field('Room type','room_type','text','required maxlength="100"')+field('Nightly rate','rate','number','required min="0" step="0.01"')+field('Floor','floor','number','required min="0" max="999" value="1"')+field('Guest capacity','capacity','number','required min="1" max="100" value="2"')+'<details class="optional"><summary>Add a note</summary>'+field('Notes','notes','text','maxlength="2000"')+'</details>';else form=field('Guest name','guest_name','text','required maxlength="120"')+`<div class="field"><label for="room_id">Room</label><select id="room_id" name="room_id" required><option value="">Select a room</option>${roomChoices.map(r=>`<option value="${esc(r.id)}">${esc(r.number)} · ${esc(r.room_type)}</option>`).join('')}</select></div>`+field('Check-in','checkin','date','required')+field('Check-out','checkout','date','required')+field('Number of guests','guests_count','number','required min="1" max="100" value="1"')+'<details class="optional"><summary>Add optional details</summary>'+field('Guest email','guest_email','email','maxlength="254"')+field('Guest phone','guest_phone','text','maxlength="40"')+field('Quoted total (optional)','quoted_total','number','min="0" step="0.01" value="0"')+field('Notes','notes','text','maxlength="2000"')+'</details>';const titles={overview:'Shared menu overview',tables:'Dining tables',staff:'Staff roster',menu:'Shared menu',rooms:'Rooms',reservations:'Reservations'};let notice=tab==='staff'?'Add a staff profile, then choose Create login to set a hotel username and password. Existing email-based accounts remain supported. Active linked waiters are assigned tables automatically.':tab==='reservations'?'Only hotel administrators and managers can view reservations. Overlapping reservations are rejected. Check-in requires an available or reserved room; check-out marks it dirty. Quoted totals are manually entered, not payments.':tab==='tables'?'Each table QR opens a public page with this hotel’s currently available shared menu.':(tab==='menu'||tab==='overview')?'Menu items marked available are shown on every table QR page.':'';const canAdd=isManagement()||role==='Kitchen';return `${canAdd?`<section class="panel"><h2>${titles[tab]}</h2>${notice?`<p class="notice">${notice}</p>`:''}<form id="add"><div class="grid">${form}</div><div class="error" id="error" role="status"></div><button class="primary">+ Add ${tab==='tables'?'table':tab==='staff'?'staff member':(tab==='menu'||tab==='overview')?'menu item':tab==='rooms'?'room':'reservation'}</button></form></section>`:''}<section class="panel"><h2>Current ${titles[tab]}</h2>${items.length?items.map(i=>renderItem(i)).join(''):`<p class="muted">No ${esc((titles[tab]||'records').toLowerCase())} yet.${canAdd?' Use the form above to add the first one.':''}</p>`}${tab==='reservations'&&recordsHasMore?'<p class="muted" id="records-load-status" role="status"></p><button type="button" data-load-older-records>Load older reservations</button>':''}</section>`}
function renderActivity(items){let names={hotel_tables:'Table',hotel_staff:'Staff',hotel_menu:'Menu',hotel_rooms:'Room',hotel_reservations:'Reservation',hotel_orders:'Order',hotel_guests:'Guest profile',hotels:'Hotel settings'};let actions={INSERT:'Created',UPDATE:'Updated',DELETE:'Deleted'};return `<section class="panel"><h2>Recent activity</h2><p class="muted">The latest 100 database changes after this feature was enabled. No record contents are shown. This is not a complete security audit or service monitoring.</p>${items.map(a=>`<div class="item"><div><strong>${esc(names[a.entity]||a.entity)} · ${esc(actions[a.action]||a.action)}</strong><div class="muted">${esc(new Date(a.occurred_at).toLocaleString())} · ${a.actor_id?'Signed-in account':'Public or system'}</div></div></div>`).join('')||'<p class="muted">No recent activity.</p>'}</section>`}
function renderGuestProfile(g){return `<div class="item"><div><strong>${esc(g.name)}</strong><div class="muted">${esc(g.email||'No email')} · ${esc(g.phone||'No phone')} · ${esc(g.stays)} stays${g.loyalty?' · '+esc(g.loyalty):''}${g.last_visit?' · Last visit '+esc(g.last_visit):''}</div>${g.notes?`<div>${esc(g.notes)}</div>`:''}</div><div class="actions"><button data-edit-guest="${esc(g.id)}">Edit</button><button data-remove="${esc(g.id)}">Remove</button></div></div>`}
function renderGuests(items){return `<section class="panel"><h2>Guest directory</h2><p class="muted">Private to hotel management. Add only information you need and handle it according to your privacy policy.</p><form id="add"><div class="grid">${field('Guest name','guest_name','text','required maxlength="120"')}${field('Email','guest_email','email','maxlength="254"')}${field('Phone','guest_phone','text','maxlength="40"')}${field('Loyalty','loyalty','text','maxlength="50"')}${field('Previous stays','stays','number','min="0" max="100000" value="0"')}${field('Last visit','last_visit','date')}${field('Notes','notes','text','maxlength="2000"')}</div><div class="error" id="error" role="status"></div><button class="primary">+ Add guest</button></form></section><section class="panel"><h2>Guest profiles</h2>${items.map(renderGuestProfile).join('')||'<p class="muted">No guest profiles yet.</p>'}${recordsHasMore?'<p class="muted" id="records-load-status" role="status"></p><button type="button" data-load-older-records>Load older guest profiles</button>':''}</section>`}
async function editGuest(id){let g=currentItems.find(x=>x.id===id);if(!g)return;let name=prompt('Guest name',g.name);if(name===null)return;let email=prompt('Email (optional)',g.email||'');if(email===null)return;let phone=prompt('Phone (optional)',g.phone||'');if(phone===null)return;let loyalty=prompt('Loyalty (optional)',g.loyalty||'');if(loyalty===null)return;let stays=prompt('Previous stays',String(g.stays||0));if(stays===null)return;let last=prompt('Last visit (YYYY-MM-DD, optional)',g.last_visit||'');if(last===null)return;let notes=prompt('Notes (optional)',g.notes||'');if(notes===null)return;if(!name.trim()||name.length>120||email.length>254||phone.length>40||loyalty.length>50||!/^\d+$/.test(stays)||Number(stays)>100000||(last&&!/^\d{4}-\d{2}-\d{2}$/.test(last))||notes.length>2000){alert('Invalid guest details');return}let r=await db.from('hotel_guests').update({name:name.trim(),email:email.trim(),phone:phone.trim(),loyalty:loyalty.trim(),stays:Number(stays),last_visit:last||null,notes:notes.trim()}).eq('id',id).eq('hotel_id',hotel.id);if(r.error)alert(r.error.message);await dashboard()}
async function loadReport(id){let result=await db.rpc('hotel_operational_report',{p_hotel:id});let el=document.getElementById('report-panel');if(!el||hotel?.id!==id||tab!=='reports'||!isManagement())return;if(result.error||!result.data){el.textContent='Report unavailable.';return}let r=result.data;let n=x=>esc(String(x??0));el.innerHTML=`<h2>Operational report</h2><p class="notice">These are current counts and recorded order values, not revenue, payments, tax totals or an accounting report. Cancelled orders are excluded from the order value.</p><div class="grid"><div>Total rooms: <strong>${n(r.rooms_total)}</strong></div><div>Occupied rooms: <strong>${n(r.rooms_occupied)}</strong></div><div>Available rooms: <strong>${n(r.rooms_available)}</strong></div><div>Confirmed reservations: <strong>${n(r.reservations_confirmed)}</strong></div><div>Checked-in reservations: <strong>${n(r.reservations_checked_in)}</strong></div><div>Guest profiles: <strong>${n(r.guest_profiles)}</strong></div><div>All orders: <strong>${n(r.orders_total)}</strong></div><div>Cancelled orders: <strong>${n(r.orders_cancelled)}</strong></div><div>Non-cancelled order value: <strong>${n(r.order_value)}</strong></div></div>`}
function renderHousekeeping(items){return renderRoomWorkflow(items)}
function renderOrders(items){return `<section class="panel"><h2>Table orders</h2><p class="muted">The latest orders refresh automatically every 30 seconds while this screen is open. Older history loads only when requested. Payment is not processed here.</p><div class="actions"><button type="button" id="refresh-orders">Refresh now</button><span class="muted" id="orders-last-updated" aria-live="polite">Waiting for update</span></div><div class="error" id="orders-refresh-status" role="status"></div>${items.length?items.map(o=>`<div class="item"><div><strong>Table ${esc(o.table_code)} · ${esc(o.status)}</strong><div class="muted">${esc(new Date(o.created_at).toLocaleString())} · Order ${esc(o.id.slice(0,8))}</div>${(Array.isArray(o.items)?o.items:[]).map(x=>`<div>${esc(x.quantity)} × ${esc(x.name)} · ${esc(Number(x.line_total).toFixed(2))}</div>`).join('')}<strong>Total: ${esc(Number(o.total).toFixed(2))}</strong></div><div class="actions">${(isManagement()||role==='Waiter')?`<button type="button" data-print-staff-bill="${esc(o.id)}">Print / save PDF</button>`:''}${role==='Waiter'?'':`<label>Status <select data-order-status="${esc(o.id)}">${['New','Preparing','Ready','Completed','Cancelled'].map(st=>`<option ${o.status===st?'selected':''}>${st}</option>`).join('')}</select></label>`}</div></div>`).join(''):'<p class="muted">No orders yet.</p>'}${ordersHasMore?'<button type="button" data-load-older>Load older orders</button>':items.length>ORDER_PAGE_SIZE?'<p class="muted">All available order history is loaded.</p>':''}</section>`}
function bindOlderRecordActions(panel){
 if(tab==='guests'){
  panel.querySelectorAll('[data-edit-guest]').forEach(b=>b.onclick=()=>editGuest(b.dataset.editGuest));
  panel.querySelectorAll('[data-remove]').forEach(b=>b.onclick=()=>remove(b.dataset.remove));
 }else if(tab==='reservations'){
  panel.querySelectorAll('[data-edit-item]').forEach(b=>b.onclick=()=>editItem(b.dataset.editItem));
  panel.querySelectorAll('[data-res-action]').forEach(b=>b.onclick=()=>reservationAction(b.dataset.id,b.dataset.resAction));
  panel.querySelectorAll('[data-cancel]').forEach(b=>b.onclick=()=>cancelReservation(b.dataset.cancel));
 }
 const button=panel.querySelector('[data-load-older-records]');
 if(button)button.onclick=loadOlderRecords;
}
async function loadOlderRecords(){
 if(recordsLoadingMore||!recordsHasMore||!['guests','reservations'].includes(tab)||!hotel?.id||!session)return;
 const currentTab=tab,hotelId=hotel.id,view=document.getElementById('view'),cursor=currentItems[currentItems.length-1];
 if(!view||!cursor){recordsHasMore=false;return}
 const panel=[...view.querySelectorAll('section.panel')].at(-1);
 if(!panel)return;
 const button=panel.querySelector('[data-load-older-records]');
 recordsLoadingMore=true;
 if(button){button.disabled=true;button.textContent='Loading older records…'}
 const status=panel.querySelector('#records-load-status');
 if(status)status.textContent='Loading…';
 try{
  const result=await db.from(sources[currentTab]).select(TAB_SELECTS[currentTab])
   .eq('hotel_id',hotelId)
   .or(`created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.lt.${cursor.id})`)
   .order('created_at',{ascending:false}).order('id',{ascending:false})
   .limit(GENERIC_PAGE_SIZE);
  if(result.error)throw result.error;
  if(hotel?.id!==hotelId||tab!==currentTab||document.getElementById('view')!==view||!panel.isConnected)return;
  const rows=result.data||[];
  const seen=new Set(currentItems.map(row=>row.id));
  const unique=rows.filter(row=>!seen.has(row.id));
  currentItems=currentItems.concat(unique);
  recordsHasMore=rows.length===GENERIC_PAGE_SIZE;
  const markup=currentTab==='guests'?unique.map(renderGuestProfile).join(''):unique.map(renderItem).join('');
  const anchor=panel.querySelector('[data-load-older-records]');
  if(anchor&&markup)anchor.insertAdjacentHTML('beforebegin',markup);
  if(status)status.textContent=unique.length?unique.length+' more records loaded.':'No older records found.';
  if(!recordsHasMore){anchor?.remove();status?.remove();}
  else if(anchor){anchor.disabled=false;anchor.textContent=currentTab==='guests'?'Load older guest profiles':'Load older reservations';}
  bindOlderRecordActions(panel);
 }catch(error){
  if(panel.isConnected){
   const message=panel.querySelector('#records-load-status');
   if(message)message.textContent='Older records could not be loaded. Check your connection and retry.';
   const retry=panel.querySelector('[data-load-older-records]');
   if(retry){retry.disabled=false;retry.textContent='Retry loading older records';}
  }
 }finally{recordsLoadingMore=false;}
}
async function loadOlderStockBatches(){
 if(stockLoadingMore||!stockHasMore||tab!=='stock'||!hotel?.id||!session)return;
 const hotelId=hotel.id,view=document.getElementById('view'),panel=document.getElementById('stock-panel');
 const cursor=currentItems[currentItems.length-1],button=document.getElementById('stock-load-older'),status=document.getElementById('stock-load-status');
 if(!view||!panel||!cursor||!button)return;
 stockLoadingMore=true;button.disabled=true;button.textContent='Loading older batches…';
 if(status)status.textContent='Loading…';
 try{
  const result=await db.from('hotel_stock_batches').select(TAB_SELECTS.stock).eq('hotel_id',hotelId)
   .or(`created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.lt.${cursor.id})`)
   .order('created_at',{ascending:false}).order('id',{ascending:false}).limit(STOCK_BATCH_PAGE_SIZE);
  if(result.error)throw result.error;
  if(hotel?.id!==hotelId||tab!=='stock'||document.getElementById('view')!==view||document.getElementById('stock-panel')!==panel)return;
  const incoming=result.data||[];
  const seen=new Set(currentItems.map(row=>row.id));
  const unique=incoming.filter(row=>!seen.has(row.id));
  currentItems=currentItems.concat(unique);
  window.stockSheetController?.append?.(unique);
  stockHasMore=incoming.length===STOCK_BATCH_PAGE_SIZE;
  button.hidden=!stockHasMore;
  button.textContent='Load older batches';
  if(status)status.textContent=unique.length?`${unique.length} older batches loaded. Search now includes these batches.`:'No older batches remain.';
 }catch(error){
  if(panel.isConnected){button.disabled=false;button.textContent='Retry loading older batches';if(status)status.textContent='Older batches could not be loaded. Check your connection and retry.';}
 }finally{
  stockLoadingMore=false;
  if(button.isConnected)button.disabled=false;
 }
}
window.iHotelLoadOlderStockBatches=loadOlderStockBatches;

async function printStaffBill(id){
 if(!currentItems.some(o=>o.id===id))return;
 const currentHotel=hotel.id;
 const {data:o,error:err}=await db.from('hotel_orders').select(ORDER_SELECT).eq('hotel_id',currentHotel).eq('id',id).maybeSingle();
 if(err||!o||hotel.id!==currentHotel){alert('This bill is no longer available to your account. Refresh orders.');return}
 try{await ensureHotelLogo(currentHotel)}catch{}
 let printArea=document.getElementById('staff-print-area');if(!printArea){printArea=document.createElement('section');printArea.id='staff-print-area';document.body.appendChild(printArea)}
 printArea.innerHTML=`${hotel.logo_data?`<img src="${esc(hotel.logo_data)}" alt="Hotel logo" style="max-width:110px;max-height:65px">`:''}<h1>${esc(hotel.name)}</h1><h2>Order bill</h2><p>Table ${esc(o.table_code)} · Order ${esc(o.id)}<br>${esc(new Date(o.created_at).toLocaleString())} · ${esc(o.status)}</p>${(Array.isArray(o.items)?o.items:[]).map(x=>`<div class="bill-line"><span>${esc(x.quantity)} × ${esc(x.name)} @ ${esc(Number(x.unit_price).toFixed(2))}</span><strong>${esc(Number(x.line_total).toFixed(2))}</strong></div>`).join('')}<h2>Total: ${esc(Number(o.total).toFixed(2))}</h2><p>Not a payment receipt. No payment is collected here. Taxes or extra charges are not included.</p>`;
 document.body.classList.add('staff-bill-print');let timer;const cleanup=()=>{clearTimeout(timer);window.removeEventListener('afterprint',cleanup);document.body.classList.remove('staff-bill-print');printArea.remove()};window.addEventListener('afterprint',cleanup,{once:true});timer=setTimeout(cleanup,60000);try{window.print()}catch(_){cleanup();alert('Could not open the print dialog.')}
}
async function setOrderStatus(id,status){let r=await db.rpc('set_order_status',{p_order_id:id,p_status:status});if(r.error)alert(r.error.message);await refreshOrdersInPlace(true)}
function renderItem(i){let detail='',action='';if(tab==='tables'){let waiter=staffChoices.find(x=>x.id===i.waiter_id);detail=esc(i.code)+' · '+esc(i.zone)+' · '+esc(i.seats)+' seats · '+esc(i.status)+(isManagement()?' · Waiter: '+esc(waiter?.name||'Unassigned'):'');let options=['Available','Occupied','Needs Cleaning'];if(isManagement())options.push('Reserved');action=(i.status==='Reserved'&&role==='Waiter'?'':`<label>Table status <select data-status="${esc(i.id)}">${options.map(st=>`<option ${i.status===st?'selected':''}>${st}</option>`).join('')}</select></label>`)+(isManagement()?`<button data-edit-item="${esc(i.id)}">Edit</button><button data-qr="${esc(i.id)}">Download QR</button><button data-remove="${esc(i.id)}">Remove</button>`:'')}else if(tab==='staff'){detail=esc(i.role)+' · '+esc(i.portal_username||i.email||'No login')+' · '+(!i.active?'Disabled':i.auth_user_id?'Active login':'Not linked');action=`<button data-staff-name="${esc(i.id)}">Edit name</button>${i.auth_user_id?'':`<button data-staff-email="${esc(i.id)}">Set legacy email</button>${i.active?`<button data-create-staff-login="${esc(i.id)}">Create login</button>`:''}`}<button data-role="${esc(i.id)}">Change role</button>${i.email?`<button data-reset-staff="${esc(i.id)}">Send reset link</button>`:''}${i.auth_user_id&&i.active?`<button data-set-staff-password="${esc(i.id)}">Set password</button>`:''}<button data-active="${esc(i.id)}">${i.active?'Disable':'Enable'}</button><button data-remove="${esc(i.id)}">Remove</button>`}else if(tab==='menu'||tab==='overview'){detail=esc(i.category)+' · '+esc(Number(i.price).toFixed(2))+' · '+esc(i.prep_mins??10)+' min · '+(i.available?'Available':'Unavailable');if(role!=='Waiter')action=`<button data-edit-menu="${esc(i.id)}">Edit</button><button data-toggle="${esc(i.id)}">${i.available?'Mark unavailable':'Mark available'}</button><button data-remove="${esc(i.id)}">Remove</button>`}else if(tab==='rooms'){detail=esc(i.number)+' · Floor '+esc(i.floor??1)+' · '+esc(i.capacity??2)+' guests · '+esc(Number(i.rate).toFixed(2))+' / night · '+esc(i.status)+(i.reserved_for?' · '+esc(i.reserved_for):'')+(i.notes?' · '+esc(i.notes):'');action=(i.status==='Occupied'?'':`<label>Room status <select data-room-status="${esc(i.id)}">${['Available','Reserved','Dirty','Out of Order'].map(st=>`<option ${i.status===st?'selected':''}>${st}</option>`).join('')}</select></label>`)+`<button data-edit-item="${esc(i.id)}">Edit</button><button data-remove="${esc(i.id)}">Remove</button>`}else{let room=roomChoices.find(r=>r.id===i.room_id);detail='Room '+esc(room?.number||'—')+' · '+esc(i.checkin)+' to '+esc(i.checkout)+' · '+esc(i.status)+' · '+esc(i.guests_count??1)+' guests · Quote '+esc(Number(i.quoted_total||0).toFixed(2))+(i.guest_email?' · '+esc(i.guest_email):'')+(i.guest_phone?' · '+esc(i.guest_phone):'')+(i.notes?' · '+esc(i.notes):'');action=i.status==='Confirmed'?`<button data-edit-item="${esc(i.id)}">Edit</button><button data-id="${esc(i.id)}" data-res-action="check_in">Check in</button><button data-cancel="${esc(i.id)}">Cancel reservation</button>`:i.status==='Checked-in'?`<button data-id="${esc(i.id)}" data-res-action="check_out">Check out</button>`:''}return `<div class="item"><div><strong>${esc(tab==='reservations'?i.guest_name:i.name||i.room_type)}</strong><div class="muted">${detail}</div></div><div class="actions">${action}</div></div>`}

async function add(e){e.preventDefault();let d=Object.fromEntries(new FormData(e.target)),row={hotel_id:hotel.id};if(tab==='guests')Object.assign(row,{name:d.guest_name.trim(),email:d.guest_email.trim(),phone:d.guest_phone.trim(),loyalty:d.loyalty.trim(),stays:Number(d.stays||0),last_visit:d.last_visit||null,notes:d.notes.trim()});if(tab==='tables')Object.assign(row,{name:d.name.trim(),code:d.code.trim().toUpperCase(),zone:d.zone.trim(),seats:Number(d.seats)});if(tab==='staff')Object.assign(row,{name:d.name.trim(),role:d.role,email:d.email?.trim().toLowerCase()||null});if(tab==='menu'||tab==='overview')Object.assign(row,{name:d.name.trim(),category:d.category.trim(),price:Number(d.price),prep_mins:Number(d.prep_mins)});if(tab==='rooms')Object.assign(row,{number:d.number.trim().toUpperCase(),room_type:d.room_type.trim(),rate:Number(d.rate),floor:Number(d.floor),capacity:Number(d.capacity),notes:d.notes.trim()});if(tab==='reservations'){if(d.checkout<=d.checkin){error('Check-out must be after check-in.');return}Object.assign(row,{guest_name:d.guest_name.trim(),room_id:d.room_id,checkin:d.checkin,checkout:d.checkout,guest_email:d.guest_email.trim(),guest_phone:d.guest_phone.trim(),guests_count:Number(d.guests_count),quoted_total:Number(d.quoted_total||0),notes:d.notes.trim()})}let {error:err}=await db.from(sources[tab]).insert(row);if(err)error(err.code==='23P01'?'This room already has a reservation for those dates.':err.message);else{flash(tab==='rooms'?'Room added':tab==='tables'?'Table added':tab==='staff'?'Staff member added':tab==='guests'?'Guest added':tab==='reservations'?'Reservation saved':'Menu item added');dashboard()}}
async function remove(id){if(tab==='staff'){if(!confirm('Remove this staff member? Their unshared login account will be permanently deleted. An account shared with another hotel or owned by a hotel administrator will be kept, with this hotel’s access removed.'))return;try{let r=await db.functions.invoke('staff-delete',{body:{staff_id:id}});if(r.error){let message='Removal could not be completed. The profile may be disabled while deletion is pending; retry or contact the project owner.';try{let details=await r.error.context?.json();if(details?.error)message=details.error}catch(_){}alert(message)}else alert(r.data?.message||'Staff profile removed.')}catch(err){alert('Removal could not be confirmed. Retry or contact the project owner.')}await dashboard();return}if(!confirm('Remove this item?'))return;let {error:err}=await db.from(sources[tab]).delete().eq('id',id).eq('hotel_id',hotel.id);if(err)error(err.message);else dashboard()}
async function editMenu(id){if(tab==='menu'){openMenuEditor(id);return}const item=currentItems.find(x=>x.id===id);if(!item)return;let name=prompt('Item name',item.name);if(name===null)return;let category=prompt('Category',item.category);if(category===null)return;let price=prompt('Price',String(item.price));if(price===null)return;let prep=prompt('Preparation time in minutes',String(item.prep_mins??10));if(prep===null)return;if(!/^\d+$/.test(prep)||Number(prep)>1440){error('Enter a preparation time from 0 to 1440 minutes.');return}if(!name.trim()||name.trim().length>120||!category.trim()||category.trim().length>80||!price.trim()||!Number.isFinite(Number(price))||Number(price)<0){error('Enter a valid name, category and non-negative price.');return}let {error:err}=await db.from('hotel_menu').update({name:name.trim(),category:category.trim(),price:Number(price),prep_mins:Number(prep)}).eq('id',id).eq('hotel_id',hotel.id);if(err)error(err.message);else dashboard()}
async function toggleMenu(id){const item=currentItems.find(x=>x.id===id);if(!item)return;let {error:err}=await db.from('hotel_menu').update({available:!item.available}).eq('id',id).eq('hotel_id',hotel.id);if(err)error(err.message);else dashboard()}
async function changeTableStatus(id,status){let result=role==='Waiter'?await db.rpc('waiter_set_table_status',{p_table:id,p_status:status}):await db.from('hotel_tables').update({status}).eq('id',id).eq('hotel_id',hotel.id);if(result.error)alert(result.error.message);await dashboard()}
async function toggleStaff(id){let item=currentItems.find(x=>x.id===id);if(!item)return;let r=await db.from('hotel_staff').update({active:!item.active}).eq('id',id).eq('hotel_id',hotel.id);if(r.error)alert(r.error.message);await dashboard()}
async function managerPasswordPage(){
  const propertyId=hotel.id;
  const r=await db.rpc('staff_password_roster',{p_hotel:propertyId});
  if(hotel?.id!==propertyId||role!=='Manager')return;
  if(r.error){app.innerHTML='<div class="panel error">Staff roster unavailable. Contact your administrator.</div>';return}
  currentItems=r.data||[];
  const usernames=await db.rpc('staff_portal_usernames',{p_hotel:propertyId});
  if(hotel?.id!==propertyId||role!=='Manager')return;
  if(!usernames.error){const names=new Map((usernames.data||[]).map(x=>[x.staff_id,x.username]));currentItems.forEach(x=>x.portal_username=names.get(x.id)||null)}
  app.innerHTML=`<p class="muted">MANAGER WORKSPACE</p>${workspacePicker()}<h1>${esc(hotel.name)}</h1><section class="panel"><h2>Staff accounts</h2><form id="manager-add-staff"><div class="grid">${field('Staff name','staff_name','text','required maxlength="100"')}<div class="field"><label for="staff_role">Role</label><select id="staff_role" name="staff_role">${['Waiter','Kitchen','Reception','Housekeeping','Manager','Other'].map(x=>`<option>${x}</option>`).join('')}</select></div></div><div class="error" id="manager-add-error" role="status"></div><button type="submit">Add staff profile</button></form><p class="notice">Only active, linked staff accounts can be changed. Shared accounts and hotel-owner accounts are protected. Create a login for an unlinked staff profile. To change your own password, use My password.</p>${currentItems.map(i=>`<div class="item"><div><strong>${esc(i.name)}</strong><div class="muted">${esc(i.role)} · ${esc(i.portal_username||(!i.active?'Disabled':i.linked?'Linked account':'Not linked'))}</div></div>${i.active&&i.linked?`<button data-set-staff-password="${esc(i.id)}">Set password</button>`:i.active?`<button data-create-staff-login="${esc(i.id)}">Create login</button>`:''}</div>`).join('')||'<p class="muted">No staff profiles.</p>'}</section><div id="staff-password-panel"></div>`;
  bindWorkspace();
  document.querySelectorAll('[data-set-staff-password]').forEach(b=>b.onclick=()=>showStaffPassword(b.dataset.setStaffPassword));
  document.querySelectorAll('[data-create-staff-login]').forEach(b=>b.onclick=()=>showStaffProvision(b.dataset.createStaffLogin));
  document.getElementById('manager-add-staff').onsubmit=async e=>{e.preventDefault();const f=e.target,msg=document.getElementById('manager-add-error'),btn=f.querySelector('button');btn.disabled=true;msg.textContent='Adding profile…';try{let r=await db.functions.invoke('staff-provision',{body:{action:'add_profile',hotel_id:hotel.id,name:f.elements.staff_name.value,role:f.elements.staff_role.value}});if(r.error){msg.textContent='Could not confirm whether the profile was added. Refresh the roster before retrying.';return}await dashboard()}catch(_){msg.textContent='Could not confirm the profile was added. Refresh the roster before retrying.'}finally{btn.disabled=false}};
}
function showStaffProvision(id){
 const staff=currentItems.find(i=>i.id===id);if(!staff)return;
 let panel=document.getElementById('staff-password-panel');if(!panel){panel=document.createElement('div');panel.id='staff-password-panel';document.getElementById('view').prepend(panel)}
 panel.innerHTML=`<section class="panel"><h2>Create login for ${esc(staff.name)}</h2><p class="notice">Choose a username. The hotel identifier will be added automatically. No email is needed. Give the login and initial password to the staff member securely.</p><form id="staff-provision-form">${field('Username (before @hotel)','staff_username','text','required minlength="2" maxlength="32" pattern="[a-z0-9][a-z0-9._-]{1,31}" autocapitalize="none" autocomplete="off"')}${field('Initial password','staff_initial_password','password','required minlength="8" autocomplete="new-password"')}${field('Confirm password','staff_initial_confirm','password','required minlength="8" autocomplete="new-password"')}<div class="error" id="staff-provision-error" role="status"></div><div class="actions"><button class="primary" type="submit">Create login</button><button type="button" id="cancel-staff-provision">Cancel</button></div></form></section>`;
 document.getElementById('cancel-staff-provision').onclick=()=>{panel.innerHTML=''};
 document.getElementById('staff-provision-form').onsubmit=async e=>{
  e.preventDefault();const f=e.target,msg=document.getElementById('staff-provision-error'),btn=f.querySelector('[type=submit]'),name=f.elements.staff_username.value.trim().toLowerCase(),p=f.elements.staff_initial_password.value,c=f.elements.staff_initial_confirm.value;
  if(!/^[a-z0-9][a-z0-9._-]{1,31}$/.test(name)||p!==c||Array.from(p).length<8||new TextEncoder().encode(p).length>72){msg.textContent='Use a valid username and matching passwords of at least 8 characters and at most 72 UTF-8 bytes.';return}
  btn.disabled=true;msg.textContent='Creating account…';try{let r=await db.functions.invoke('staff-provision',{body:{staff_id:id,username:name,password:p}});f.reset();if(r.error){let message='Account creation could not be confirmed. Contact the project owner before retrying.';try{let d=await r.error.context?.json();if(d?.error)message=d.error}catch(_){}msg.textContent=message;return}panel.innerHTML=`<section class="panel"><h2>Account created</h2><p>Staff username: <strong>${esc(r.data.username)}</strong></p><p>Give the username and initial password to the staff member securely. They may change their own password after signing in.</p><button id="finish-staff-provision">Done</button></section>`;document.getElementById('finish-staff-provision').onclick=()=>dashboard()}catch(_){f.reset();msg.textContent='Account creation could not be confirmed. Contact the project owner before retrying.'}finally{btn.disabled=false}
 };panel.scrollIntoView({behavior:'smooth',block:'start'});
}
function showStaffPassword(id){
  const staff=currentItems.find(i=>i.id===id);
  if(!staff)return;
  let panel=document.getElementById('staff-password-panel');
  if(!panel){panel=document.createElement('div');panel.id='staff-password-panel';document.getElementById('view').prepend(panel)}
  panel.innerHTML=`<section class="panel"><h2>Set password for ${esc(staff.name)}</h2><p class="notice">The current password cannot be viewed. This changes the password for the linked login. Shared accounts and hotel owners cannot be changed. Give the new password to the staff member securely. Existing sessions may remain active until their tokens expire.</p><form id="staff-password-form">${field('New password','new_staff_password','password','required minlength="8" autocomplete="new-password"')}${field('Confirm new password','confirm_staff_password','password','required minlength="8" autocomplete="new-password"')}<div class="error" id="staff-password-error" role="status"></div><div class="actions"><button class="primary" type="submit">Set password</button><button type="button" id="cancel-staff-password">Cancel</button></div></form></section>`;
  document.getElementById('cancel-staff-password').onclick=()=>{panel.innerHTML=''};
  document.getElementById('staff-password-form').onsubmit=async e=>{
    e.preventDefault();const f=e.target,msg=document.getElementById('staff-password-error'),p=f.elements.new_staff_password.value,c=f.elements.confirm_staff_password.value,btn=f.querySelector('[type=submit]');
    if(p!==c||Array.from(p).length<8||new TextEncoder().encode(p).length>72){msg.textContent='Passwords must match, contain at least 8 characters and be at most 72 UTF-8 bytes.';return}
    btn.disabled=true;msg.textContent='Updating password…';
    try{
      const r=await db.functions.invoke('staff-password',{body:{staff_id:id,password:p}});
      f.reset();
      if(r.error){let message='Password change could not be confirmed. Contact the project owner before retrying.';try{const details=await r.error.context?.json();if(details?.error)message=details.error}catch(_){}msg.textContent=message;return}
      panel.innerHTML='<section class="panel"><p>Password updated. Give it to the staff member securely.</p></section>';
    }catch(_){f.reset();msg.textContent='Password change could not be confirmed. Contact the project owner before retrying.'}
    finally{btn.disabled=false}
  };
  panel.scrollIntoView({behavior:'smooth',block:'start'});
}
async function resetStaff(id){let item=currentItems.find(x=>x.id===id);if(!item?.email||!confirm('Send a password reset link to '+item.email+'?'))return;let r=await db.auth.resetPasswordForEmail(item.email,{redirectTo:location.origin+'/'});alert(r.error?r.error.message:'If an account exists and email delivery is configured, a reset link will be sent. The staff member chooses the new password.')}
async function editStaffEmail(id){let item=currentItems.find(x=>x.id===id);if(!item||item.auth_user_id)return;let email=prompt('Staff invitation email (leave blank to remove)',item.email||'');if(email===null)return;let r=await db.rpc('set_staff_invitation_email',{p_staff:id,p_email:email.trim()});if(r.error)alert(r.error.message);await dashboard()}
async function editStaffName(id){let item=currentItems.find(x=>x.id===id);if(!item)return;let name=prompt('Staff name',item.name);if(name===null)return;if(!name.trim()||name.trim().length>100){alert('Enter a valid name.');return}let r=await db.from('hotel_staff').update({name:name.trim()}).eq('id',id).eq('hotel_id',hotel.id);if(r.error)alert(r.error.message);await dashboard()}
async function editStaffRole(id){let item=currentItems.find(x=>x.id===id);if(!item)return;let v=prompt('Role: Waiter, Kitchen, Reception, Housekeeping, Manager or Other',item.role);if(v===null)return;v=v.trim();if(!['Waiter','Kitchen','Reception','Housekeeping','Manager','Other'].includes(v)){alert('Invalid role');return}let r=await db.from('hotel_staff').update({role:v}).eq('id',id).eq('hotel_id',hotel.id);if(r.error)alert(r.error.message);await dashboard()}
async function editItem(id){let i=currentItems.find(x=>x.id===id);if(!i)return;let changes={};if(tab==='tables'){let name=prompt('Table name',i.name);if(name===null)return;let zone=prompt('Zone',i.zone);if(zone===null)return;let seats=prompt('Seats',String(i.seats));if(seats===null)return;if(!name.trim()||name.trim().length>100||zone.length>100||!Number.isInteger(Number(seats))||Number(seats)<1||Number(seats)>100){alert('Enter a valid name, zone and seat count.');return}let guest=prompt('Current guest (optional)',i.current_guest||'');if(guest===null)return;let time=prompt('Reserved time (HH:MM, optional)',i.reserved_time?.slice(0,5)||'');if(time===null)return;let notes=prompt('Table notes',i.notes||'');if(notes===null)return;if(guest.length>120||notes.length>2000||(time&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))){alert('Invalid table details');return}changes={name:name.trim(),zone:zone.trim(),seats:Number(seats),current_guest:guest.trim(),reserved_time:time||null,notes:notes.trim()}}else if(tab==='rooms'){let room_type=prompt('Room type',i.room_type);if(room_type===null)return;let rate=prompt('Nightly rate',String(i.rate));if(rate===null)return;if(!room_type.trim()||room_type.length>100||!rate.trim()||!Number.isFinite(Number(rate))||Number(rate)<0){alert('Enter a valid room type and non-negative rate.');return}let floor=prompt('Floor',String(i.floor??1));if(floor===null)return;let capacity=prompt('Guest capacity',String(i.capacity??2));if(capacity===null)return;let reserved_for=prompt('Reserved for (optional)',i.reserved_for||'');if(reserved_for===null)return;let notes=prompt('Room notes',i.notes||'');if(notes===null)return;if(!/^\d+$/.test(floor)||Number(floor)>999||!/^\d+$/.test(capacity)||Number(capacity)<1||Number(capacity)>100||reserved_for.length>120||notes.length>2000){alert('Invalid room details');return}changes={room_type:room_type.trim(),rate:Number(rate),floor:Number(floor),capacity:Number(capacity),reserved_for:reserved_for.trim(),notes:notes.trim()}}else if(tab==='reservations'&&i.status==='Confirmed'){let guest_name=prompt('Guest name',i.guest_name);if(guest_name===null)return;let checkin=prompt('Check-in date (YYYY-MM-DD)',i.checkin);if(checkin===null)return;let checkout=prompt('Check-out date (YYYY-MM-DD)',i.checkout);if(checkout===null)return;let room=prompt('Room number',roomChoices.find(x=>x.id===i.room_id)?.number||'');if(room===null)return;let choice=roomChoices.find(x=>x.number.toLowerCase()===room.trim().toLowerCase());if(!guest_name.trim()||guest_name.length>120||!/^\d{4}-\d{2}-\d{2}$/.test(checkin)||!/^\d{4}-\d{2}-\d{2}$/.test(checkout)||checkout<=checkin||!choice){alert('Enter a valid guest, dates and room number.');return}let guest_email=prompt('Guest email (optional)',i.guest_email||'');if(guest_email===null)return;let guest_phone=prompt('Guest phone (optional)',i.guest_phone||'');if(guest_phone===null)return;let guests=prompt('Number of guests',String(i.guests_count??1));if(guests===null)return;let quote=prompt('Quoted total (not a payment)',String(i.quoted_total||0));if(quote===null)return;let notes=prompt('Reservation notes',i.notes||'');if(notes===null)return;if(guest_email.length>254||guest_phone.length>40||!/^\d+$/.test(guests)||Number(guests)<1||Number(guests)>100||!quote.trim()||!Number.isFinite(Number(quote))||Number(quote)<0||notes.length>2000){alert('Invalid reservation details');return}changes={guest_name:guest_name.trim(),checkin,checkout,room_id:choice.id,guest_email:guest_email.trim(),guest_phone:guest_phone.trim(),guests_count:Number(guests),quoted_total:Number(quote),notes:notes.trim()}}else return;let q=db.from(sources[tab]).update(changes).eq('id',id).eq('hotel_id',hotel.id);if(tab==='reservations')q=q.eq('status','Confirmed');let r=await q;if(r.error)alert(r.error.code==='23P01'?'This room already has a reservation for those dates.':r.error.message);await dashboard()}
async function editCare(id){let room=currentItems.find(r=>r.id===id);if(!room)return;let priority=prompt('Priority: Low, Normal, High or Urgent',room.housekeeping_priority||'Normal');if(priority===null)return;let assigned=prompt('Assigned to (optional)',room.housekeeping_assigned||'');if(assigned===null)return;if(!['Low','Normal','High','Urgent'].includes(priority)||assigned.trim().length>100){alert('Enter a valid priority and assignee.');return}let r=await db.from('hotel_rooms').update({housekeeping_priority:priority,housekeeping_assigned:assigned.trim()}).eq('id',id).eq('hotel_id',hotel.id);if(r.error)alert(r.error.message);await dashboard()}
async function changeRoomStatus(id,status){let r=await db.rpc('set_room_status',{p_room:id,p_status:status});if(r.error)alert(r.error.message);await dashboard()}
async function reservationAction(id,action){if(!confirm(action==='check_in'?'Check this guest in?':'Check this guest out?'))return;let r=await db.rpc('change_reservation_state',{p_reservation:id,p_action:action});if(r.error)alert(r.error.message);await dashboard()}
async function cancelReservation(id){if(!confirm('Cancel this reservation?'))return;let {error:err}=await db.from('hotel_reservations').update({status:'Cancelled'}).eq('id',id).eq('hotel_id',hotel.id).eq('status','Confirmed');if(err)error(err.message);else dashboard()}
// Matching menu colours; the QR itself always uses dark modules on a light tinted quiet zone.
function qrMenuTheme(template){
 const themes=[
  ['#15191a','#292b26','#f5f1e8','#d7ae62','#f4e6bd'],
  ['#f2f5ed','#e2eddf','#172922','#16784c','#e8f3df'],
  ['#f8f2e6','#e7d5af','#342d20','#96702a','#faedce'],
  ['#f2f5ed','#dce9dc','#172922','#16784c','#e8f3df'],
  ['#15191a','#272d29','#f5f1e8','#d7ae62','#f4e6bd'],
  ['#fff3e7','#f4dfc7','#302920','#a94b11','#ffedd5'],
  ['#15191a','#343326','#f5f1e8','#d7ae62','#f4e6bd'],
  ['#eef6e8','#d5e9d1','#172922','#237e43','#e3f0d9'],
  ['#f4efe5','#d8c39b','#3d3529','#795625','#fbefd5'],
  ['#121a31','#39446f','#f3f5ff','#bfd7fa','#e4edfb'],
  ['#15392e','#326849','#f0f1e4','#e3c88f','#f3e6c7'],
  ['#faf6ec','#e5d8bd','#302f29','#765923','#f3e6c7'],
  ['#f9eff1','#e9bfcb','#472d37','#843d56','#fae7ed'],
  ['#151616','#514634','#f3ecdf','#e1bd77','#f4e4bc'],
  ['#0e0d09','#715321','#fff4d7','#edc568','#f8e5b0'],
  ['#100e08','#3f2e12','#fff4d7','#e8b843','#f8e5b0']
 ];
 const t=themes[Number(template)-1]||themes[1];return {base:t[0],glow:t[1],ink:t[2],accent:t[3],panel:t[4],module:'#17211c'};
}
function buildThemedTableQR(property,table,template,origin){
 const theme=qrMenuTheme(template),url=origin+'/?table='+encodeURIComponent(table.id),code=qrcode(0,'H');code.addData(url);code.make();
 const inner=code.createSvgTag({cellSize:6,margin:24,scalable:true});
 const viewBox=(inner.match(/viewBox="([^"]+)"/)||[])[1];if(!viewBox)throw new Error('QR generator did not produce a valid image.');
 const content=inner.replace(/^.*?<svg[^>]*>/s,'').replace(/<\/svg>\s*$/,'').replace('fill="white"',`fill="${theme.panel}"`).replace('fill="black"',`fill="${theme.module}"`);
 return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="640" height="850" viewBox="0 0 640 850" role="img" aria-label="${esc(property.name)} — table ${esc(table.code)} menu QR"><title>${esc(property.name)} · Table ${esc(table.code)}</title><defs><radialGradient id="qr-theme" cx="95%" cy="5%" r="115%"><stop stop-color="${theme.glow}"/><stop offset="1" stop-color="${theme.base}"/></radialGradient></defs><rect width="640" height="850" rx="24" fill="url(#qr-theme)"/><rect x="16" y="16" width="608" height="818" rx="19" fill="none" stroke="${theme.accent}" stroke-opacity=".65"/>${property.logo_data?`<image x="270" y="36" width="100" height="72" preserveAspectRatio="xMidYMid meet" href="${esc(property.logo_data)}" xlink:href="${esc(property.logo_data)}"/>`:`<path d="M275 82h34l11-12 11 12h34" fill="none" stroke="${theme.accent}" stroke-width="2"/>`}<text x="320" y="157" text-anchor="middle" font-family="Georgia,serif" font-size="30" fill="${theme.ink}" ${property.name.length>26?'textLength="520" lengthAdjust="spacingAndGlyphs"':''}>${esc(property.name)}</text><text x="320" y="191" text-anchor="middle" font-family="sans-serif" font-size="12" letter-spacing="4" fill="${theme.accent}">YOUR TABLE · YOUR MENU</text><rect x="88" y="216" width="464" height="464" rx="16" fill="${theme.panel}" stroke="${theme.accent}"/><svg x="100" y="228" width="440" height="440" viewBox="${viewBox}">${content}</svg><text x="320" y="732" text-anchor="middle" font-family="Georgia,serif" font-size="30" fill="${theme.ink}">Table ${esc(table.code)}</text><text x="320" y="775" text-anchor="middle" font-family="sans-serif" font-size="18" fill="${theme.ink}">Scan to view the menu</text><path d="M260 802h120" stroke="${theme.accent}"/></svg>`;
}
let qrCodeLoadPromise=null;
function ensureQRCode(){
 if(typeof window.qrcode==='function')return Promise.resolve();
 if(qrCodeLoadPromise)return qrCodeLoadPromise;
 qrCodeLoadPromise=new Promise((resolve,reject)=>{
  const script=document.createElement('script');
  script.src='/qrcode.js';
  script.onload=()=>typeof window.qrcode==='function'?resolve():reject(new Error('QR generator did not initialize.'));
  script.onerror=()=>{qrCodeLoadPromise=null;reject(new Error('QR generator could not be downloaded. Check your connection and try again.'));};
  document.head.appendChild(script);
 });
 return qrCodeLoadPromise;
}
async function downloadQR(id){
 const table=currentItems.find(x=>x.id===id);if(!table)return;
 const property={...hotel};const buttons=[...document.querySelectorAll('[data-qr]')].filter(b=>b.dataset.qr===id);buttons.forEach(b=>b.disabled=true);
 try{
  await Promise.all([ensureQRCode(),ensureHotelLogo(property.id)]);
  property.logo_data=hotel?.id===property.id?hotel.logo_data:null;
  const result=await db.from('hotel_menu_design').select('template').eq('hotel_id',property.id).maybeSingle();
  if(result.error)throw result.error;
  if(hotel?.id!==property.id)return;
  const svg=buildThemedTableQR(property,table,result.data?.template||2,location.origin);
  const objectURL=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'})),a=document.createElement('a');a.href=objectURL;a.download='table-'+table.code+'-qr.svg';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(objectURL),1000);
 }catch(e){error('Could not create your menu-themed QR: '+(e.message||'Please try again.'))}finally{buttons.forEach(b=>{if(b.isConnected)b.disabled=false})}
}

function managerSettings(){document.getElementById('view').innerHTML=`<section class="panel"><h2>Management settings</h2><p class="notice">Only the hotel owner can change the hotel name, type or logo.</p><h2>Connection check</h2><button type="button" id="check-connection">Check connection</button><p id="connection-result" class="muted" role="status"></p><h2>Data export</h2><p class="muted">This JSON export contains personal data. Keep it secure; it is not a full backup.</p><button type="button" id="export-data">Export hotel data</button><hr><div id="floor-settings" class="floor-mount"><p class="muted">Loading table monitoring…</p></div></section>`;document.getElementById('check-connection').onclick=checkHotelConnection;document.getElementById('export-data').onclick=exportHotelData;if(typeof bindFloorSettings==='function')bindFloorSettings('floor-settings')}
async function settings(){try{await ensureFeatureScripts(['/floor-plan.js'])}catch(e){error(e.message||'Could not load hotel settings.');return}if(role!=='Manager'){try{await ensureFeatureScripts(['/payment-ui.js'])}catch(e){error(e.message||'Could not load payment settings.');return}}if(role==='Manager'){managerSettings();return}try{await ensureHotelLogo(hotel.id)}catch{}document.getElementById('view').innerHTML=`<div class="panel"><h2>Hotel settings</h2><form id="settings">${field('Hotel name','name','text','required maxlength="100" value="'+esc(hotel.name)+'"')}<div class="field"><label for="mode">Business type</label><select id="mode" name="mode">${[['hotel_and_tables','Hotel and restaurant'],['fast_food_only','Restaurant only'],['hotel_only','Hotel only']].map(([v,n])=>`<option value="${v}" ${hotel.mode===v?'selected':''}>${n}</option>`).join('')}</select></div><div class="field"><label for="logo">Hotel logo (PNG, JPEG or WebP, up to 200 KB)</label><input type="file" id="logo" name="logo" accept="image/png,image/jpeg,image/webp"></div>${hotel.logo_data?'<label><input type="checkbox" id="remove-logo" style="width:auto"> Remove current logo</label>':''}<div class="error" id="error"></div><button class="primary">Save</button></form><hr><section aria-labelledby="payout-heading"><h2 id="payout-heading">Payment settings</h2><p class="muted">Set up your hotel’s own live M-Pesa merchant account. Payments remain off until an authorized hotel administrator configures and confirms the merchant account.</p><div id="payment-settings-panel"><p class="muted">Loading secure payment setup…</p></div></section><hr><section aria-labelledby="billing-heading"><h2 id="billing-heading">Subscription</h2><p class="muted">iHotel is billed monthly. An invoice is issued on its due date and the workspace is paused if it is still unpaid after the grace period. Paying restores access immediately.</p><div id="billing-panel"><p class="muted">Loading subscription…</p></div></section><hr><h2>Account security</h2><form id="change-password">${field('New password','new_password','password','required minlength="8" autocomplete="new-password"')}${field('Confirm new password','confirm_password','password','required minlength="8" autocomplete="new-password"')}<div id="password-error" class="error" role="status"></div><button type="submit">Change my password</button></form><hr><h2>Connection check</h2><p class="muted">Checks your current connection to your hotel record only. It does not check backups, email delivery, service health or provide monitoring.</p><button type="button" id="check-connection">Check connection</button><p id="connection-result" class="muted" role="status"></p><hr><h2>Data export</h2><p class="muted">Download a consistent JSON snapshot of this hotel’s records (up to 10,000 records). It contains personal data; store it securely. It excludes login accounts and is not a full database backup or automatic restore.</p><button type="button" id="export-data">Export hotel data</button><hr><div id="floor-settings" class="floor-mount"><p class="muted">Loading table monitoring…</p></div></div>`;document.getElementById('export-data').onclick=exportHotelData;document.getElementById('check-connection').onclick=checkHotelConnection;if(typeof bindFloorSettings==='function')bindFloorSettings('floor-settings');document.getElementById('change-password').onsubmit=changeOwnPassword;billingPanel('billing-panel');IHotelPay.mountSettings(document.getElementById('payment-settings-panel'),db,hotel,session,URL_BASE,PUBLIC_KEY);document.getElementById('settings').onsubmit=async e=>{e.preventDefault();let d=Object.fromEntries(new FormData(e.target)),update={name:d.name.trim(),mode:d.mode},file=document.getElementById('logo').files[0];if(file){if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>200*1024){error('Choose a PNG, JPEG or WebP under 200 KB.');return}update.logo_data=await new Promise((resolve,reject)=>{let reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error('Unable to read logo'));reader.readAsDataURL(file)}).catch(err=>{error(err.message);return null});if(!update.logo_data)return}else if(document.getElementById('remove-logo')?.checked)update.logo_data=null;let {error:err}=await db.from('hotels').update(update).eq('id',hotel.id);if(err)error(err.message);else{tab='tables';await load()}}}
async function checkHotelConnection(){let out=document.getElementById('connection-result');out.textContent='Checking…';try{let r=await db.from('hotels').select('id').eq('id',hotel.id).maybeSingle();out.textContent=r.error||!r.data?'Hotel connection unavailable.':'Hotel connection is working.'}catch(e){out.textContent='Hotel connection unavailable.'}}
async function changeOwnPassword(e){e.preventDefault();let d=Object.fromEntries(new FormData(e.target)),msg=document.getElementById('password-error');if(Array.from(d.new_password).length<8||new TextEncoder().encode(d.new_password).length>72||d.new_password!==d.confirm_password){msg.textContent='Use matching passwords of at least 8 characters and at most 72 UTF-8 bytes.';return}msg.textContent='Updating password…';let r=await db.auth.updateUser({password:d.new_password});if(r.error)msg.textContent=r.error.message;else{e.target.reset();msg.textContent='Password updated.'}}
async function exportHotelData(){if(!confirm('Export this hotel’s records? The file includes personal data. Store it securely. This export does not include login accounts and is not a full backup.'))return;try{let r=await db.rpc('export_hotel_data',{p_hotel:hotel.id});if(r.error)throw r.error;if(!r.data||r.data.format!=='ihotel-data-export-v2')throw new Error('Invalid export response');let url=URL.createObjectURL(new Blob([JSON.stringify(r.data,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download='ihotel-data-'+new Date().toISOString().slice(0,10)+'.json';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)}catch(err){alert('Export failed: '+err.message)}}

/* ---------------- subscription billing (owner-facing) ---------------- */
let billingKeys={};
const newRequestKey=()=>{if(window.crypto?.randomUUID)return crypto.randomUUID();if(!window.crypto?.getRandomValues)throw new Error('Secure checkout is unavailable in this browser.');const bytes=crypto.getRandomValues(new Uint8Array(16));bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;const hex=[...bytes].map(x=>x.toString(16).padStart(2,'0')).join('');return hex.slice(0,8)+'-'+hex.slice(8,12)+'-'+hex.slice(12,16)+'-'+hex.slice(16,20)+'-'+hex.slice(20)};
const billingMoney=v=>v==null?'—':'KSh '+Number(v).toLocaleString('en-KE',{minimumFractionDigits:0,maximumFractionDigits:2});
const billingWhen=v=>v?new Date(v).toLocaleString():'—';
const billingDate=v=>v?new Date(v).toLocaleDateString():'—';
async function startBillingPayment(invoiceId){
  if(!invoiceId)return;
  let button=document.getElementById('billing-pay'),errEl=document.getElementById('billing-error');
  if(button){button.disabled=true;button.textContent='Opening secure checkout…'}
  if(errEl)errEl.textContent='';
  try{
    let key=billingKeys[invoiceId]||(billingKeys[invoiceId]=newRequestKey());
    let r=await db.functions.invoke('billing-checkout',{body:{invoice_id:invoiceId,request_key:key}});
    if(r.error){let msg='Payment could not start. Please try again.';try{let d=JSON.parse(await r.error.context.text());if(d&&d.error)msg=d.error}catch(e){}throw new Error(msg)}
    if(!r.data||typeof r.data.authorization_url!=='string')throw new Error('Payment could not start. Please try again.');
    let checkoutUrl;
    try{checkoutUrl=new URL(r.data.authorization_url)}catch(e){throw new Error('Payment could not start. Please try again.')}
    if(checkoutUrl.protocol!=='https:'||checkoutUrl.hostname!=='checkout.paystack.com'||checkoutUrl.username||checkoutUrl.password)throw new Error('Payment could not start. Please try again.');
    location.assign(checkoutUrl.href);
  }catch(e){
    delete billingKeys[invoiceId];
    if(button){button.disabled=false;button.textContent='Pay now'}
    if(errEl)errEl.textContent=e.message||'Payment could not start.';
  }
}

/* ---------------- in-app notifications (system directs staff) ---------------- */
let notifTimer=null,notifItems=[],notifUnread=0,notifOpen=false,notifNewest=null,notifBooting=false;
const notifWhen=v=>{if(!v)return '';let d=(Date.now()-new Date(v).getTime())/1000;if(d<60)return 'just now';if(d<3600)return Math.floor(d/60)+' min ago';if(d<86400)return Math.floor(d/3600)+' hr ago';return new Date(v).toLocaleDateString()};
function notifEls(){return {bell:document.getElementById('notif-bell'),count:document.getElementById('notif-count'),drawer:document.getElementById('notif-drawer'),list:document.getElementById('notif-list')}}
function ensureNotifDrawer(){
  if(document.getElementById('notif-drawer'))return;
  let wrap=document.createElement('div');
  wrap.innerHTML='<button type="button" id="notif-scrim" class="notif-scrim" aria-label="Close notifications" hidden></button>'+
    '<aside id="notif-drawer" class="notif-drawer" aria-label="Notifications" data-open="false">'+
      '<div class="notif-head"><h2>Notifications</h2><div class="actions"><button type="button" id="notif-read-all">Mark all read</button><button type="button" id="notif-close">Close</button></div></div>'+
      '<div class="notif-push" id="notif-push" aria-live="polite" data-state="off"><strong>Floor alerts on your phone</strong><p>Checking this device…</p></div>'+
      '<div class="notif-list" id="notif-list"></div></aside>';
  while(wrap.firstChild)document.body.appendChild(wrap.firstChild);
  document.getElementById('notif-close').onclick=()=>toggleNotifications(false);
  document.getElementById('notif-scrim').onclick=()=>toggleNotifications(false);
  document.getElementById('notif-read-all').onclick=async()=>{try{await db.rpc('mark_notifications_read',{p_ids:null})}catch(e){}await refreshNotifications()};
}
function renderNotifications(){
  let {list,count,bell}=notifEls(); if(!list)return;
  let unread=notifItems.filter(n=>!n.read_at).length;
  notifUnread=unread;
  if(count){count.textContent=String(unread);count.hidden=unread===0}
  if(bell)bell.setAttribute('aria-label',unread?('Notifications, '+unread+' unread'):'Notifications');
  if(!notifItems.length){list.innerHTML='<p class="notif-empty">No notifications yet. New orders, tables to serve and room tasks will appear here.</p>';return}
  list.innerHTML=notifItems.map(n=>'<button type="button" class="notif-item" data-notif="'+esc(n.id)+'" data-notif-tab="'+esc(n.tab||'')+'" data-unread="'+(!n.read_at)+'"><strong>'+esc(n.title)+'</strong>'+
    (n.body?'<span>'+esc(n.body)+'</span>':'')+'<time>'+esc(notifWhen(n.created_at))+'</time></button>').join('');
  list.querySelectorAll('[data-notif]').forEach(b=>b.onclick=()=>openNotification(b.dataset.notif,b.dataset.notifTab));
}
async function refreshNotifications(){
  if(!db||!session||notifBooting)return;
  notifBooting=true;
  try{
    let r=await db.rpc('my_notifications',{p_limit:30});
    if(!r.error&&r.data){
      notifItems=Array.isArray(r.data.items)?r.data.items:[];
      let newest=notifItems[0]&&notifItems[0].created_at||null;
      if(notifNewest&&newest&&newest!==notifNewest&&notifItems[0]&&!notifItems[0].read_at)toastNotification(notifItems[0]);
      notifNewest=newest;
      renderNotifications();
    }
  }catch(e){}finally{notifBooting=false}
}
function toastNotification(n){
  let t=document.getElementById('notif-toast');
  if(!t){t=document.createElement('div');t.id='notif-toast';t.className='notice';t.setAttribute('role','status');
    t.style.cssText='position:fixed;left:50%;transform:translateX(-50%);bottom:18px;z-index:70;max-width:min(420px,92vw);box-shadow:0 8px 24px rgba(20,44,37,.18)';
    document.body.appendChild(t)}
  t.innerHTML='<strong>'+esc(n.title)+'</strong>'+(n.body?'<br><span class="muted">'+esc(n.body)+'</span>':'');
  t.hidden=false;
  clearTimeout(t._hide);t._hide=setTimeout(()=>{t.hidden=true},8000);
}
function toggleNotifications(force){
  ensureNotifDrawer();
  let {drawer,bell}=notifEls(),scrim=document.getElementById('notif-scrim');
  notifOpen=typeof force==='boolean'?force:!notifOpen;
  if(drawer)drawer.dataset.open=String(notifOpen);
  if(bell)bell.setAttribute('aria-expanded',String(notifOpen));
  if(scrim)scrim.hidden=!notifOpen;
  if(notifOpen){refreshNotifications();loadPushState()}
}
async function openNotification(id,linkTab){
  try{await db.rpc('mark_notifications_read',{p_ids:[id]})}catch(e){}
  notifItems=notifItems.map(n=>n.id===id?{...n,read_at:new Date().toISOString()}:n);
  renderNotifications();
  toggleNotifications(false);
  if(linkTab&&document.querySelector('[data-tab="'+linkTab+'"]')){tab=linkTab;await dashboard()}
}
/* ---------------- alerts on a locked phone (Web Push) ----------------
   Staff tap once. The browser asks permission, this phone registers with the push
   service, and the subscription is stored against the signed-in person. From then on
   the floor alert reaches the phone even with iHotel closed. Nothing is installed and
   nothing depends on a computer being left on. */
let pushState={supported:null,permission:null,enabled:0,devices:[],vapidReady:false,busy:false,checked:false,note:''};

function pushSupported(){
  return ('serviceWorker'in navigator)&&('PushManager'in window)&&('Notification'in window)&&window.isSecureContext;
}
function b64urlToBytes(v){
  let pad='='.repeat((4-v.length%4)%4),raw=atob((v+pad).replace(/-/g,'+').replace(/_/g,'/'));
  let out=new Uint8Array(raw.length);
  for(let i=0;i<raw.length;i++)out[i]=raw.charCodeAt(i);
  return out;
}
async function pushRegistration(){
  let reg=await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;
  return reg;
}
function renderPush(){
  let box=document.getElementById('notif-push'); if(!box)return;
  let p=window.Notification?window.Notification.permission:'denied';
  if(pushState.supported===false){
    box.dataset.state='off';
    box.innerHTML='<strong>Alerts on your phone</strong><p>This browser cannot receive phone alerts. On Android use Chrome; on iPhone add iHotel to your Home Screen first, then open it from there.</p>';
    return;
  }
  if(p==='denied'){
    box.dataset.state='off';
    box.innerHTML='<strong>Alerts are blocked</strong><p>Your browser is blocking notifications for iHotel. Allow them in the browser\'s site settings, then reopen iHotel.</p>';
    return;
  }
  if(!pushState.checked){
    box.dataset.state='off';
    box.innerHTML='<strong>Alerts on your phone</strong><p>Checking this device…</p>';
    return;
  }
  if(pushState.enabled>0){
    let d=pushState.devices[0]||{};
    box.dataset.state='on';
    box.innerHTML='<strong>Alerts are on for this phone</strong>'+
      '<p>Floor alerts will ring here even when iHotel is closed.'+(d.last_ok_at?' Last alert delivered '+esc(notifWhen(d.last_ok_at))+'.':'')+
      (d.last_error?' <span style="color:#a13731">Last attempt failed: '+esc(d.last_error)+'.</span>':'')+'</p>'+
      '<div class="actions"><button type="button" id="push-test">Send test alert</button><button type="button" id="push-off">Turn off</button></div>';
    let t=document.getElementById('push-test');
    if(t)t.onclick=()=>sendTestPush(t);
    let o=document.getElementById('push-off');
    if(o)o.onclick=()=>disablePush(o);
    return;
  }
  box.dataset.state='off';
  box.innerHTML='<strong>Alerts on your phone</strong><p>A table that needs you will ring this phone, even with iHotel closed. Turn it on once, on this device.</p>'+
    '<div class="actions"><button type="button" class="primary" id="push-on">Turn on alerts</button></div>'+
    (pushState.vapidReady?'':'<p style="margin-top:6px">Alerts switch on when the hotel\'s sending service is running.</p>');
  let b=document.getElementById('push-on');
  if(b)b.onclick=()=>enablePush(b);
}
async function loadPushState(){
  pushState.supported=pushSupported();
  if(!pushState.supported){pushState.checked=true;renderPush();return}
  pushState.permission=Notification.permission;
  if(!db||!hotel||!hotel.id){renderPush();return}   // still loading: do not guess
  try{
    let r=await db.rpc('push_my_devices',{p_hotel:hotel.id});
    if(!r.error&&r.data){pushState.enabled=r.data.enabled||0;pushState.devices=Array.isArray(r.data.devices)?r.data.devices:[];pushState.vapidReady=!!r.data.vapid_ready}
    pushState.checked=true;
  }catch(e){}
  // the browser may have dropped the subscription on its own; say so rather than claim it works
  try{
    let reg=await navigator.serviceWorker.getRegistration();
    let sub=reg&&await reg.pushManager.getSubscription();
    if(!sub&&pushState.enabled>0){pushState.enabled=0;pushState.devices=[]}
  }catch(e){}
  renderPush();
}
async function enablePush(btn){
  if(pushState.busy)return;
  pushState.busy=true;
  let label=btn&&btn.textContent; if(btn){btn.disabled=true;btn.textContent='Switching on…'}
  try{
    let perm=await Notification.requestPermission();
    pushState.permission=perm;
    if(perm!=='granted'){
      toastNotification({title:'Alerts not switched on',body:perm==='denied'?'Your browser blocked notifications for iHotel. Allow them in site settings, then try again.':'Permission was dismissed. Tap “Turn on alerts” when you are ready.'});
      renderPush();return;
    }
    let keyRes=await db.rpc('push_public_key');
    let key=keyRes.data&&keyRes.data.public_key||keyRes.data;
    if(!key)throw new Error('The hotel sending service is not set up yet.');
    let reg=await pushRegistration();
    let sub=await reg.pushManager.getSubscription();
    if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64urlToBytes(key)});
    let json=sub.toJSON();
    let saved=await db.rpc('push_subscribe',{p_hotel:hotel.id,p_subscription:{endpoint:json.endpoint,keys:json.keys},p_user_agent:navigator.userAgent.slice(0,300)});
    if(saved.error)throw saved.error;
    toastNotification({title:'Alerts are on',body:'This phone will now ring when the floor needs you.'});
    await loadPushState();
    // prove it straight away: a test alert leaves for this device now
    pushState.note='test';
    await sendTestPush(null,true);
  }catch(e){
    toastNotification({title:'Alerts were not switched on',body:(e&&e.message||'Please try again.')});
    renderPush();
  }finally{
    pushState.busy=false;
    if(btn){btn.disabled=false;if(label)btn.textContent=label}
  }
}
async function sendTestPush(btn,quiet){
  if(btn){btn.disabled=true;btn.textContent='Sending…'}
  try{
    let r=await db.rpc('push_test_self',{p_hotel:hotel.id});
    if(r.error)throw r.error;
    if(!quiet)toastNotification({title:'Test alert sent',body:'It should reach this phone within a few seconds. Lock the screen to check.'});
  }catch(e){
    toastNotification({title:'Test alert not sent',body:(e&&e.message||'Please try again.')});
  }finally{
    if(btn){btn.disabled=false;btn.textContent='Send test alert'}
    if(pushState.note==='test')pushState.note='';
  }
}
/* Signing out on a shared phone hands the device on. Alerts must not follow the last person. */
async function releasePushOnSignOut(){
  if(!pushSupported())return;
  try{
    let reg=await navigator.serviceWorker.getRegistration();
    let sub=reg&&await reg.pushManager.getSubscription();
    if(!sub)return;
    try{await db.rpc('push_unsubscribe',{p_endpoint:sub.endpoint})}catch(e){}
    await sub.unsubscribe();
  }catch(e){}
}
async function disablePush(btn){
  if(btn){btn.disabled=true;btn.textContent='Turning off…'}
  try{
    let reg=await navigator.serviceWorker.getRegistration();
    let sub=reg&&await reg.pushManager.getSubscription();
    if(sub){try{await db.rpc('push_unsubscribe',{p_endpoint:sub.endpoint})}catch(e){}await sub.unsubscribe()}
    toastNotification({title:'Alerts off for this phone',body:'It will stop ringing. You can switch them on again any time.'});
  }catch(e){}
  await loadPushState();
}

function startNotifications(){
  ensureNotifDrawer();
  let {bell}=notifEls();
  if(bell){bell.hidden=false;bell.onclick=()=>toggleNotifications()}
  refreshNotifications();
  loadPushState();
  if(!notifTimer)notifTimer=setInterval(()=>{if(session&&!document.hidden)refreshNotifications()},60000);
}
function stopNotifications(){
  if(notifTimer){clearInterval(notifTimer);notifTimer=null}
  let {bell,drawer}=notifEls();
  if(bell){bell.hidden=true;bell.setAttribute('aria-expanded','false')}
  if(drawer)drawer.dataset.open='false';
  notifOpen=false;notifItems=[];notifNewest=null;
  let scrim=document.getElementById('notif-scrim');if(scrim)scrim.hidden=true;
  let t=document.getElementById('notif-toast');if(t)t.hidden=true;
}

function billingInvoiceTable(s){
  let inv=Array.isArray(s.invoices)?s.invoices:[];
  if(!inv.length)return '<p class="muted">No invoices yet.</p>';
  return '<div style="overflow-x:auto"><table><thead><tr><th>Invoice</th><th>Period</th><th>Amount</th><th>Status</th></tr></thead><tbody>'+
    inv.map(i=>'<tr><td>'+esc(i.number)+'</td><td>'+esc(billingDate(i.period_start))+' – '+esc(billingDate(i.period_end))+'</td><td>'+esc(billingMoney(i.amount_kes))+'</td><td>'+
      esc(i.status==='paid'?'Paid '+(i.paid_at?billingDate(i.paid_at):''):i.status==='void'?'Waived':'Due '+billingDate(i.due_at))+'</td></tr>').join('')+'</tbody></table></div>';
}
async function billingPanel(elId){
  let el=document.getElementById(elId||'billing-panel');
  if(!el)return;
  el.innerHTML='<p class="muted">Loading subscription…</p>';
  let r=await db.rpc('billing_my_status');
  if(r.error){el.innerHTML='<p class="muted">Subscription status is unavailable right now. Try again shortly.</p>';return}
  if(!r.data||r.data.applicable!==true){el.innerHTML='<p class="muted">No monthly subscription is set up for this hotel.</p>';return}
  let s=r.data,open=s.open_invoice,trial=s.status==='trial';
  let statusLine=trial?'Free trial':(s.blocked?'Paused – invoice unpaid':'Active');
  el.innerHTML='<p>Status: <strong>'+esc(statusLine)+'</strong> · '+esc(billingMoney(s.amount_kes))+' per month · grace '+esc(s.grace_hours)+' hours</p>'+
    (trial?'<p class="notice">Your free trial ends '+esc(billingWhen(s.trial_ends_at))+' ('+esc(s.trial_days_left)+' day(s) left). After that the first invoice of '+esc(billingMoney(s.amount_kes))+' falls due, and the workspace pauses if it stays unpaid after the grace period.</p>':
      '<p class="muted">Next due '+esc(billingWhen(s.next_due_at))+' · last paid '+esc(billingWhen(s.last_paid_at))+'</p>')+
    (open?'<div class="notice"><p><strong>Invoice '+esc(open.number)+'</strong> · '+esc(billingMoney(open.amount_kes))+' · due '+esc(billingWhen(open.due_at))+'</p><p>'+
      (open.hours_left>0?'About '+esc(open.hours_left)+' hour(s) left before the workspace is paused.':'This invoice is past its due date. Pay now to restore access.')+
      '</p><button type="button" id="billing-pay" class="primary">Pay now</button><p class="error" id="billing-error" role="alert"></p></div>':'')+
    billingInvoiceTable(s)+(s.gateway_mode==='test'?'<p class="muted">Test mode: no real money is taken.</p>':'');
  let b=document.getElementById('billing-pay');
  if(b)b.onclick=()=>startBillingPayment(open&&open.id);
}
async function billingBlockedView(){
  document.body.classList.add('workspace-mode');
  out.hidden=false;ownPasswordButton.hidden=false;
  const support='<p class="muted"><a href="https://wa.me/254747325843" target="_blank" rel="noopener noreferrer">WhatsApp support</a> · <a href="tel:+254747325843">0747 325 843</a> · <a href="mailto:ihotelke@gmail.com">ihotelke@gmail.com</a></p>';
  if(hotel.owner_id!==session.user.id){
    app.innerHTML='<div class="panel"><p class="muted">HOTEL WORKSPACE</p><h1>'+esc(hotel.name)+'</h1><div class="notice" role="status"><strong>This workspace is paused.</strong><p>The hotel owner needs to settle the monthly iHotel invoice before staff can use the workspace. Nothing was deleted.</p><p>Contact the hotel owner to restore access.</p></div>'+support+workspacePicker()+'</div>';
    bindWorkspace();return;
  }
  app.innerHTML='<div class="panel"><p class="muted">OWNER WORKSPACE</p><h1>'+esc(hotel.name)+'</h1>'+
    '<div class="error" role="status"><strong>This workspace is paused because a monthly invoice is unpaid.</strong><p>Pay the invoice to restore full access immediately. You can still export your data.</p></div>'+
    '<div id="billing-status"><p class="muted">Loading subscription…</p></div>'+
    '<div class="actions"><button type="button" id="export-data">Export hotel data</button><button type="button" id="billing-refresh">Refresh status</button></div>'+support+workspacePicker()+'</div>';
  bindWorkspace();
  document.getElementById('export-data').onclick=exportHotelData;
  document.getElementById('billing-refresh').onclick=()=>load();
  await billingPanel('billing-status');
}

const MENU_STYLES=['Elegant Dark Luxury','Clean Light Modern','Resort Visual','Card Grid','Dark Mode','Minimal','Branded Restaurant','Hotel Breakfast','Champagne Glass','Midnight Glass','Emerald Atelier','Ivory & Gold','Rose Quartz Glass','Obsidian Reserve','Royal Dining Gallery','Golden Bistro'];
const menuImageURL=p=>p?URL_BASE+'/storage/v1/object/public/ihotel-menu-images/'+p.split('/').map(encodeURIComponent).join('/'):'';
async function compressMenuImage(file){
 if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>10*1024*1024)throw new Error('Choose a JPG, PNG or WebP image under 10 MB.');
 const url=URL.createObjectURL(file);try{const img=new Image();await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(new Error('Could not read this image.'));img.src=url});if(!img.naturalWidth||!img.naturalHeight||img.naturalWidth*img.naturalHeight>50000000)throw new Error('Image dimensions are too large.');let scale=Math.min(1,1400/Math.max(img.naturalWidth,img.naturalHeight));const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);let blob=await new Promise(r=>canvas.toBlob(r,'image/webp',0.76));if(!blob||blob.type!=='image/webp'||blob.size>409600)throw new Error('This image could not be compressed sufficiently. Try a smaller image.');return blob}finally{URL.revokeObjectURL(url)}
}
// Visual selectors: small schematic thumbnails plus a guest-CSS preview.
function menuLayoutThumbnail(style){
 if(style>=9){
 const tones={9:['#f4efe5','#d8c39b','#3d3529','#795625','#ffffffc9'],10:['#121a31','#39446f','#f3f5ff','#bfd7fa','#344267b8'],11:['#15392e','#326849','#f0f1e4','#e3c88f','#204a3a'],12:['#faf6ec','#e5d8bd','#302f29','#765923','#ffffff55'],13:['#f9eff1','#e9bfcb','#472d37','#843d56','#fffafbd1'],14:['#151616','#514634','#f3ecdf','#e1bd77','#232322'],15:['#0e0d09','#715321','#fff4d7','#edc568','#19160e'],16:['#100e08','#3f2e12','#fff4d7','#e8b843','#201b10']};
 const [base,glow,ink,accent,card]=tones[style]||tones[9];
 const grid=[11,15,16].includes(style);let shapes='';for(let n=0;n<4;n++){const x=grid?12+(n%2)*110:12,y=65+(grid?Math.floor(n/2)*55:n*28),w=grid?104:216;shapes+=`<rect x="${x}" y="${y}" width="${w}" height="${grid?49:24}" rx="${style===14?2:7}" fill="${card}" stroke="${accent}" stroke-opacity=".25"/><path d="M${x+12} ${y+10}h${grid?66:110}" stroke="${ink}" stroke-opacity=".7"/><path d="M${x+12} ${y+17}h32" stroke="${accent}" stroke-width="2"/>`;}
 return `<svg viewBox="0 0 240 190" aria-hidden="true"><defs><radialGradient id="lux-${style}" cx="90%" cy="15%" r="100%"><stop stop-color="${glow}"/><stop offset="1" stop-color="${base}"/></radialGradient></defs><rect width="240" height="190" fill="url(#lux-${style})"/><circle cx="209" cy="25" r="47" fill="none" stroke="${accent}" opacity=".12"/><text x="14" y="19" fill="${accent}" font-family="sans-serif" letter-spacing="2" font-size="7">THE LUXURY COLLECTION</text><text x="14" y="41" fill="${ink}" font-family="Georgia" font-size="19">Food Menu</text><path d="M14 52h60" stroke="${accent}"/>${shapes}</svg>`;
 }

 const dark=[1,5,7].includes(style),grid=[4,7].includes(style),paper=dark?'#15191a':'#fff',ink=dark?'#eee9df':'#193d32',accent=dark||style===3?'#d7ae62':style===6?'#ef711f':'#299a56';
 const hero=[3,7].includes(style)?62:43;
 let cards='';for(let n=0;n<4;n++){const x=grid?14+(n%2)*108:14,y=hero+19+(grid?Math.floor(n/2)*48:n*25),w=grid?103:212;cards+=`<rect x="${x}" y="${y}" width="${w}" height="${grid?43:21}" rx="${[5,6].includes(style)?0:4}" fill="${dark?'#252b29':'#f1f3eb'}"/><rect x="${x+5}" y="${y+5}" width="${grid?20:14}" height="${grid?23:11}" rx="2" fill="${accent}" opacity=".35"/><path d="M${x+31} ${y+9}h${grid?52:110} M${x+31} ${y+15}h${grid?30:65}" stroke="${ink}" opacity=".6"/><path d="M${x+w-25} ${y+16}h15" stroke="${accent}" stroke-width="2"/>`;}
 return `<svg viewBox="0 0 240 190" role="presentation" aria-hidden="true"><rect width="240" height="190" fill="${paper}"/><rect width="240" height="${hero}" fill="${dark?'#222e26':'#edf1e6'}"/><text x="14" y="19" fill="${accent}" font-size="7" font-family="sans-serif" letter-spacing="2">YOUR HOTEL</text><text x="14" y="35" fill="${ink}" font-size="15" font-family="Georgia">Food Menu</text>${style===8?'<path d="M0 43h240" stroke="#299a56" stroke-width="3"/>':''}<path d="M14 ${hero+9}h36m8 0h29m8 0h29" stroke="${accent}" stroke-width="4"/>${cards}</svg>`;
}
function menuLayoutPreview(style,design,photos){
 const available=currentItems.filter(i=>i.available);
 const sample=!currentItems.length;
 const rows=(sample?[{name:'Garden salad',category:'Starters',price:450},{name:'Grilled tilapia',category:'Main dishes',price:850},{name:'Fresh juice',category:'Drinks',price:250}]:available).slice(0,4);
 return `<div class="guest-menu t${style}"><div class="guest-hero ${(design.preview_banner||design.banner_path)?'has-banner':''}">${(design.preview_banner||design.banner_path)?`<img class="cover" src="${esc(design.preview_banner||menuImageURL(design.banner_path))}" alt="">`:''}<div class="guest-hero-content"><p>${esc(hotel.name)}</p><h2>Food Menu</h2><p>${sample?'Sample dishes · layout demonstration':'Preview · up to four available items'}</p></div></div><div class="guest-body"><div class="layout-category-preview">All · ${[...new Set(rows.map(i=>i.category))].map(esc).join(' · ')}</div><div class="guest-list">${rows.map(i=>`<div class="guest-card">${photos.has(i.id)?`<img class="guest-photo" src="${esc(menuImageURL(photos.get(i.id)))}" alt="">`:'<div class="guest-photo" aria-hidden="true"></div>'}<div class="guest-card-info"><strong>${esc(i.name)}</strong><div class="muted">${esc(i.category)}</div><div class="guest-price">KSh ${esc(Number(i.price).toFixed(2))}</div></div><span class="layout-tap-hint">Tap to add +</span></div>`).join('')||'<p>No available items. Make a dish available in the Menu tab to see it here.</p>'}</div></div></div>`;
}
function bindMenuLayoutPreview(el,design,photos){
 const update=()=>{const chosen=Number(el.querySelector('input[name=template]:checked')?.value||2);const cover=Number(el.querySelector('input[name=custom_cover]:checked')?.value||0);const preview={...design};if(cover)preview.preview_banner='assets/custom-menus/banner-'+String(cover).padStart(2,'0')+'.webp';el.querySelector('#layout-preview-body').innerHTML=menuLayoutPreview(chosen,preview,photos);el.querySelector('#layout-preview-name').textContent=MENU_STYLES[chosen-1];el.querySelector('#layout-preview-status').textContent=chosen===Number(design.template)&&!cover?'Saved layout':'Preview only — click Save design to publish.';el.querySelectorAll('.template-option').forEach(label=>label.classList.toggle('is-selected',label.querySelector('input').checked));};
 el.querySelectorAll('input[name=template],input[name=custom_cover]').forEach(r=>r.addEventListener('change',update));update();
}

async function loadMenuDesigner(){
 if(!isManagement())return;const hotelId=hotel.id,el=document.getElementById('menu-designer');const [d,p]=await Promise.all([db.from('hotel_menu_design').select('*').eq('hotel_id',hotelId).maybeSingle(),db.from('hotel_menu_photos').select('*').eq('hotel_id',hotelId)]);if(!el||tab!=='menu-design'||hotel.id!==hotelId)return;if(d.error||p.error){el.innerHTML='<h2>Menu design unavailable</h2><p>Check the database setup or contact support.</p>';return}const design=d.data||{template:2,banner_path:null},photos=new Map((p.data||[]).map(x=>[x.menu_id,x.photo_path]));
 el.innerHTML=`<h2>Guest menu design</h2><p class="muted">Choose one of sixteen layouts and add your own menu images. Changes appear on this hotel’s table QR pages. Images are public. Use only images you have permission to publish.</p><form id="design-form"><h3>Menu template</h3><p class="layout-helper">Select a visual layout below. The larger preview updates immediately; changes are published only after saving.</p><div class="template-options visual-layouts" role="radiogroup" aria-label="Guest menu layout">${MENU_STYLES.map((name,i)=>`<label class="template-option"><span class="layout-thumb">${menuLayoutThumbnail(i+1)}</span><span class="layout-choice-name"><input type="radio" name="template" value="${i+1}" ${Number(design.template)===i+1?'checked':''}><span>${i+1} · ${esc(name)}</span></span></label>`).join('')}</div><section class="layout-detail" aria-label="Selected layout preview"><div class="layout-detail-head"><div><span class="menu-eyebrow">LAYOUT PREVIEW</span><h3 id="layout-preview-name"></h3><p id="layout-preview-status" role="status"></p></div><p>Current saved images · ordering controls omitted</p></div><div id="layout-preview-body"></div></section><h3>Menu banner</h3><details class="custom-cover-panel"><summary>Choose from your 20 custom iHotel covers</summary><p class="muted">Your supplied artwork, adapted to a wide banner. Preview a cover, then Save design to publish it. Artwork retains the iHotel branding shown in your reference.</p><label><input type="radio" name="custom_cover" value="0" checked> Keep current banner / use uploaded image</label><div class="custom-cover-options">${Array.from({length:20},(_,n)=>`<label><img src="assets/custom-menus/cover-${String(n+1).padStart(2,'0')}.webp" loading="lazy" alt="Custom iHotel menu cover ${n+1}"><span><input type="radio" name="custom_cover" value="${n+1}"> Cover ${n+1}</span></label>`).join('')}</div></details>${design.banner_path?`<img class="design-preview" src="${esc(menuImageURL(design.banner_path))}" alt="Current menu banner">`:''}<div class="field"><label for="menu-banner">Choose a new banner (optional)</label><input id="menu-banner" type="file" accept="image/jpeg,image/png,image/webp"></div><label><input type="checkbox" id="remove-banner" style="width:auto"> Remove current banner</label><p><button class="primary" type="submit">Save design</button></p><div id="design-error" class="error" role="status"></div></form><h3>Dish photos</h3><p class="muted">Add menu items from the Menu tab first. JPG, PNG or WebP up to 10 MB; images are resized before upload.</p><div id="dish-photos">${currentItems.map(m=>`<div class="design-photo-row">${photos.has(m.id)?`<img class="design-preview" src="${esc(menuImageURL(photos.get(m.id)))}" alt="">`:''}<strong>${esc(m.name)}</strong><label>Photo <input type="file" accept="image/jpeg,image/png,image/webp" data-photo-file="${esc(m.id)}"></label><button type="button" data-save-photo="${esc(m.id)}">Upload</button>${photos.has(m.id)?`<button type="button" data-delete-photo="${esc(m.id)}">Remove photo</button>`:''}</div>`).join('')||'<p>No menu items yet.</p>'}</div><div id="photo-error" class="error" role="status"></div>`;
 bindMenuLayoutPreview(el,design,photos);
 const storage=db.storage.from('ihotel-menu-images');const fail=(id,msg)=>{let x=document.getElementById(id);if(x)x.textContent=msg};
 async function upload(file,path){const blob=await compressMenuImage(file);const result=await storage.upload(path,blob,{contentType:'image/webp',upsert:false});if(result.error)throw result.error}
 document.getElementById('design-form').onsubmit=async event=>{event.preventDefault();const btn=event.target.querySelector('button');btn.disabled=true;fail('design-error','Saving…');let newPath=null,committed=false;try{let file=document.getElementById('menu-banner').files[0];const remove=document.getElementById('remove-banner').checked,customCover=Number(new FormData(event.target).get('custom_cover')||0);if(customCover&&(!Number.isInteger(customCover)||customCover<1||customCover>20))throw new Error('Choose a valid cover.');if((file&&remove)||(customCover&&(file||remove)))throw new Error('Choose only one: custom cover, uploaded image, or remove banner.');if(customCover){const response=await fetch('assets/custom-menus/banner-'+String(customCover).padStart(2,'0')+'.webp');if(!response.ok)throw new Error('Custom artwork could not load. Please try again.');file=new File([await response.blob()],'custom-cover.webp',{type:'image/webp'});}if(file){newPath=hotelId+'/banner/'+crypto.randomUUID()+'.webp';await upload(file,newPath)}const template=Number(new FormData(event.target).get('template'));const result=await db.from('hotel_menu_design').upsert({hotel_id:hotelId,template,banner_path:newPath||(remove?null:design.banner_path)},{onConflict:'hotel_id'});if(result.error)throw result.error;committed=true;let oldPath=(newPath||remove)?design.banner_path:null;let cleanup=oldPath?await storage.remove([oldPath]):null;if(tab==='menu-design'&&hotel.id===hotelId){await loadMenuDesigner();if(cleanup?.error)fail('design-error','Design saved, but the old image could not be deleted from storage. Contact support.');}}catch(e){fail('design-error',committed?'Design saved, but cleanup failed. Contact support.':(e.message||'Could not save design.'));btn.disabled=false}};
 el.querySelectorAll('[data-save-photo]').forEach(button=>button.onclick=async()=>{const id=button.dataset.savePhoto,input=el.querySelector(`[data-photo-file="${id}"]`),file=input?.files[0];if(!file){fail('photo-error','Choose a photo first.');return}button.disabled=true;fail('photo-error','Uploading…');let path=null,committed=false;try{path=hotelId+'/items/'+id+'/'+crypto.randomUUID()+'.webp';await upload(file,path);let r=await db.from('hotel_menu_photos').upsert({menu_id:id,hotel_id:hotelId,photo_path:path},{onConflict:'menu_id'});if(r.error)throw r.error;committed=true;let oldPath=photos.get(id),cleanup=oldPath?await storage.remove([oldPath]):null;if(tab==='menu-design'&&hotel.id===hotelId){await loadMenuDesigner();if(cleanup?.error)fail('photo-error','Photo saved, but the old image could not be deleted from storage. Contact support.');}}catch(e){fail('photo-error',committed?'Photo saved, but cleanup failed. Contact support.':(e.message||'Could not upload photo.'));button.disabled=false}});
 el.querySelectorAll('[data-delete-photo]').forEach(button=>button.onclick=async()=>{if(!confirm('Remove this dish photo from the guest menu?'))return;button.disabled=true;let r=await db.from('hotel_menu_photos').delete().eq('hotel_id',hotelId).eq('menu_id',button.dataset.deletePhoto);if(r.error){fail('photo-error',r.error.message);button.disabled=false}else {let oldPath=photos.get(button.dataset.deletePhoto),cleanup=oldPath?await storage.remove([oldPath]):null;if(tab==='menu-design'&&hotel.id===hotelId){await loadMenuDesigner();if(cleanup?.error)fail('photo-error','Photo removed from the menu, but storage cleanup failed. Contact support.');}}});
}

async function guestPage(id){document.body.classList.remove('workspace-mode');out.hidden=true;ownPasswordButton.hidden=true;
 /* Opening the QR menu is the moment someone is at the table: record it so the waiter's
    floor view and the five-minute check are automatic. Failure here must never block the menu. */
 try{db.rpc('guest_table_seen',{p_table_id:id}).catch(()=>{})}catch(e){}
 let {data,error:err}=await db.rpc('guest_table_menu',{p_table_id:id});if(err||!data){app.innerHTML='<div class="panel"><h1>Menu unavailable</h1><p>This menu cannot be opened right now. Check your connection, or ask staff for help.</p><button type="button" id="retry-menu">Try again</button></div>';document.getElementById('retry-menu').onclick=()=>guestPage(id);return}let {table,hotel:property,menu}=data;let orderingEnabled=data.ordering_enabled!==false;let paymentOptions=Array.isArray(data.payment_options)?data.payment_options:[];let pendingKey='ihotel-pending-'+id,receiptKey='ihotel-receipt-'+id,pending=null,receipt=null;try{pending=JSON.parse(sessionStorage.getItem(pendingKey)||'null');receipt=JSON.parse(sessionStorage.getItem(receiptKey)||'null')}catch(e){}if(!Array.isArray(menu))menu=[];
const style=Math.min(MENU_STYLES.length,Math.max(1,Math.trunc(Number(property.template))||2));const photoURL=p=>p?URL_BASE+'/storage/v1/object/public/ihotel-menu-images/'+p.split('/').map(encodeURIComponent).join('/'):'';let categories=[...new Set(menu.map(m=>m.category).filter(Boolean))];
app.innerHTML=`<div class="guest-menu t${style}"><div class="guest-hero ${property.banner_path?'has-banner':''}">${property.banner_path?`<img class="cover" src="${esc(photoURL(property.banner_path))}" alt="">`:''}<div class="guest-hero-content">${property.logo?`<img class="guest-hero-logo" src="${esc(property.logo)}" alt="Hotel logo">`:''}<p>${esc(property.name)}</p><h1>Food Menu</h1><p>Table ${esc(table.code)} · ${esc(table.name)}</p></div></div><div class="guest-body"><p><a class="guest-support-link" href="https://wa.me/254747325843" target="_blank" rel="noopener noreferrer">Contact iHotel support on WhatsApp ↗</a></p><p class="muted">${orderingEnabled?'Tap a dish to add one portion. Tap again to add more; use minus to undo. Review your selection before sending. Prices are confirmed when submitted.':'Ordering is disabled. Please ask staff for assistance.'}</p><div class="guest-categories"><button type="button" class="active" data-category="">All</button>${categories.map(c=>`<button type="button" data-category="${esc(c)}">${esc(c)}</button>`).join('')}</div><form id="guest-order"><div class="guest-list">${menu.length?menu.map((m,n)=>`<div class="guest-card guest-tap-card" data-category-item="${esc(m.category)}"><button type="button" class="guest-add" data-add-index="${n}" aria-label="Add one ${esc(m.name)}">${m.photo_path?`<img class="guest-photo" loading="lazy" src="${esc(photoURL(m.photo_path))}" alt="">`:'<div class="guest-photo" aria-hidden="true"></div>'}<div class="guest-card-info"><strong>${esc(m.name)}</strong><div class="muted">${esc(m.category)}</div><div class="guest-price">KSh ${esc(Number(m.price).toFixed(2))}</div></div><span class="guest-tap-hint" aria-hidden="true">Tap to add +</span></button><input id="qty-${n}" data-menu="${esc(m.id)}" data-price="${esc(m.price)}" data-name="${esc(m.name)}" type="hidden" value="0"><div class="guest-selection" hidden><span data-count></span><button type="button" class="guest-minus" data-minus-index="${n}" aria-label="Remove one ${esc(m.name)}">−</button></div></div>`).join(''):'<p>No items are currently available. Please ask your waiter.</p>'}</div><p id="estimate" role="status" aria-live="polite">Estimated total: 0.00</p><p class="muted">No payment is collected. Taxes and extra charges are not calculated.</p><div class="error" id="guest-error" role="status"></div><button class="primary" id="checkout" type="submit" ${!menu.length||pending||!orderingEnabled?'disabled':''}>Checkout &amp; send order</button></form><div id="pending-order"></div></div></div><div id="receipt"></div>`;
document.querySelectorAll('[data-category]').forEach(button=>button.onclick=()=>{document.querySelectorAll('[data-category]').forEach(b=>b.classList.toggle('active',b===button));document.querySelectorAll('[data-category-item]').forEach(row=>row.hidden=!!button.dataset.category&&row.dataset.categoryItem!==button.dataset.category)});
let form=document.getElementById('guest-order'),inputs=[...form.querySelectorAll('[data-menu]')],checkout=document.getElementById('checkout'),errorEl=document.getElementById('guest-error');
function estimate(){let total=0,count=0;inputs.forEach((x,n)=>{const qty=Number(x.value)||0;total+=qty*Number(x.dataset.price);count+=qty;const card=x.closest('.guest-tap-card'),add=card.querySelector('.guest-add'),minus=card.querySelector('.guest-minus');card.dataset.selected=String(qty>0);card.querySelector('.guest-selection').hidden=qty===0;card.querySelector('[data-count]').textContent=qty+' selected';add.disabled=x.disabled||qty>=50;minus.disabled=x.disabled||qty===0;add.setAttribute('aria-label',`Add one ${x.dataset.name}; ${qty} selected${qty>=50?'; maximum reached':''}`);card.querySelector('.guest-tap-hint').textContent=qty>=50?'Maximum 50':qty>0?'Tap to add another +':'Tap to add +';});document.getElementById('estimate').textContent=count+' portions · Estimated total: KSh '+total.toFixed(2)}
form.querySelectorAll('[data-add-index]').forEach(b=>b.onclick=()=>{const x=inputs[Number(b.dataset.addIndex)];if(x.disabled||pending||!orderingEnabled)return;const qty=Number(x.value)||0;if(qty>=50)return;x.value=qty+1;estimate()});
form.querySelectorAll('[data-minus-index]').forEach(b=>b.onclick=()=>{const x=inputs[Number(b.dataset.minusIndex)];if(x.disabled||pending||!orderingEnabled)return;x.value=Math.max(0,(Number(x.value)||0)-1);estimate()});
function showReceipt(){let el=document.getElementById('receipt');if(!receipt){el.innerHTML='';return}el.innerHTML=`<div class="panel"><h2>Order bill</h2><p>Table ${esc(receipt.table)} · Order ${esc(receipt.order_id.slice(0,8))}</p><p class="notice">Order sent · ${esc(receipt.status)}. This bill is not a payment receipt; no payment has been collected. No tax or extra charges are included.</p>${receipt.items.map(x=>`<div class="item"><span>${esc(x.quantity)} × ${esc(x.name)} @ ${esc(Number(x.unit_price).toFixed(2))}</span><strong>${esc(Number(x.line_total).toFixed(2))}</strong></div>`).join('')}<h2>Total: KSh ${esc(Number(receipt.total).toFixed(2))}</h2><div class="actions"><button type="button" id="print-bill">Print bill</button></div><div id="ihotel-pay-mount"></div></div>`;document.getElementById('print-bill').onclick=()=>{document.body.classList.add('bill-print');window.print();setTimeout(()=>document.body.classList.remove('bill-print'),1000)};IHotelPay.mountGuestCheckout(document.getElementById('ihotel-pay-mount'),db,receipt,paymentOptions)}
function showPending(){let el=document.getElementById('pending-order');if(!pending){el.innerHTML='';checkout.disabled=!menu.length||!orderingEnabled;inputs.forEach(x=>x.disabled=!orderingEnabled);estimate();return}checkout.disabled=true;inputs.forEach(x=>{x.disabled=true;x.value=pending.lines.find(l=>l.menu_id===x.dataset.menu)?.quantity||0});estimate();el.innerHTML='<p class="notice">An order is awaiting confirmation. Retry the same order to avoid sending it twice. Ask staff for help if it remains unavailable.</p><button type="button" id="retry-order">Retry order</button>';document.getElementById('retry-order').onclick=submitPending}
async function submitPending(){let btn=document.getElementById('retry-order');if(btn)btn.disabled=true;errorEl.textContent='Sending order…';try{let args={p_table_id:id,p_request_id:pending.requestId,p_lines:pending.lines};if(pending.guestToken)args.p_guest_token_hash=await IHotelPay.hashGuestToken(pending.guestToken);let result=await db.rpc('submit_table_order',args);if(result.error){if(result.error.code==='P0001'){sessionStorage.removeItem(pendingKey);pending=null;showPending()}throw result.error}if(!result.data||!Array.isArray(result.data.items))throw new Error('Order confirmation unavailable. Retry the same order.');receipt={...result.data,guest_token:pending.guestToken||null};sessionStorage.setItem(receiptKey,JSON.stringify(result.data));sessionStorage.removeItem(pendingKey);pending=null;inputs.forEach(x=>x.value=0);estimate();errorEl.textContent='';showPending();showReceipt();document.getElementById('receipt').scrollIntoView({behavior:'smooth'})}catch(e){errorEl.textContent='Could not confirm the order: '+(e.message||'Connection problem')+'. Retry the same order or ask staff.';if(btn)btn.disabled=false}}
form.onsubmit=async e=>{e.preventDefault();if(pending||!orderingEnabled)return;let lines=[];for(let x of inputs){let n=Number(x.value);if(!Number.isInteger(n)||n<0||n>50){errorEl.textContent='Choose a whole-number quantity from 0 to 50.';return}if(n>0)lines.push({menu_id:x.dataset.menu,quantity:n})}if(!lines.length||lines.length>20){errorEl.textContent='Choose between 1 and 20 different items.';return}if(!window.crypto?.randomUUID||!window.crypto?.getRandomValues||!window.crypto?.subtle){errorEl.textContent='Secure checkout is unavailable in this browser.';return}if(!confirm('Send this order to the kitchen? No payment will be taken. Prices will be confirmed by the hotel.'))return;pending={requestId:crypto.randomUUID(),guestToken:IHotelPay.createGuestToken(),lines};try{sessionStorage.setItem(pendingKey,JSON.stringify(pending))}catch(e){pending=null;errorEl.textContent='Cannot safely save the pending order in this browser. Please ask staff.';return}showPending();await submitPending()};showPending();showReceipt()}

ownPasswordButton.onclick=()=>{app.innerHTML=`<section class="panel auth"><h1>Change my password</h1><p class="muted">Choose a new password for your own account.</p><form id="own-password">${field('New password','new_password','password','required minlength="8" autocomplete="new-password"')}${field('Confirm new password','confirm_password','password','required minlength="8" autocomplete="new-password"')}<div id="password-error" class="error" role="status"></div><div class="actions"><button class="primary" type="submit">Change password</button><button id="back-to-workspace" type="button">Back</button></div></form></section>`;document.getElementById('own-password').onsubmit=changeOwnPassword;document.getElementById('back-to-workspace').onclick=()=>load()};
out.onclick=async()=>{await releasePushOnSignOut();if(teamChatShortcut)teamChatShortcut.hidden=true;await db.auth.signOut();session=null;hotel=null;role='Admin';tab='overview';if(autoRefreshTimer)clearInterval(autoRefreshTimer);autoRefreshTimer=null;stopNotifications();authPage()};if(!window.supabase){app.innerHTML='<div class="panel error">The authentication library could not load. Check your connection, then refresh the page.</div>'}else{db=window.supabase.createClient(URL_BASE,PUBLIC_KEY);db.auth.onAuthStateChange((event)=>{if(event==='PASSWORD_RECOVERY')passwordPage()});let tableId=new URLSearchParams(location.search).get('table');if(tableId){if(/^[0-9a-f-]{36}$/i.test(tableId))ensureFeatureScripts(['/payment-ui.js']).then(()=>guestPage(tableId)).catch(()=>{app.innerHTML='<div class="panel error">The secure guest checkout module could not load. Check your connection and refresh this menu.</div>'});else app.innerHTML='<div class="panel">Invalid table link.</div>'}else if(location.hash.includes('type=recovery'))setTimeout(passwordPage,200);else load()}
