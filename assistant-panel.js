/* Chat is held only in this mounted view. No persistent transcripts or admin tools. */
function renderAssistantPanel(){
 const root=document.getElementById('assistant-panel'),hotelId=hotel.id;if(!root)return;
 let busy=false,report=null,questionsAsked=[];
 const questionBank={
 reservations:['Which reservations are arriving today?','How many bookings do we have for tomorrow?','Show pending and unconfirmed reservations.','Which guests are checking out tomorrow?','Which rooms are available for these dates?','Show cancellations and no-shows this week.'],
 front_desk:['Which rooms are currently occupied?','Which guests are due to check out today?','Show arrivals that have not checked in.','Which guests have outstanding balances?'],
 rooms:['How many rooms are available, occupied, dirty and out of order?','Show rooms currently marked out of order.','Which room types have the highest occupancy?','Summarize room status across the hotel.'],
 housekeeping:['Which rooms need cleaning first?','Show rooms marked dirty or awaiting inspection.','Which housekeeping tasks are high priority?','Summarize housekeeping workload by room status.'],
 payments:['How much money was collected today?','Show unpaid and partially paid orders.','Summarize recorded payments for this period.','Compare this period’s sales with the previous period.'],
 restaurant:['Which menu items sell the most?','What are the busiest ordering periods?','Summarize restaurant orders by status.','Which menu items have not sold during this period?'],
 inventory:['Which stock items are below their reorder level?','Which stock batches are expiring soon?','Show inventory quantities and estimated stock value.','Which ingredients should we reorder first?'],
 staff:['Summarize active staff by role.','Which staff members are assigned to housekeeping?','Show the latest available staff activity summary.','What operational tasks need a manager’s attention?'],
 reports:['How much revenue did we record today?','Compare this month with last month.','Summarize hotel performance for the selected period.','Prepare an owner-friendly operations report.'],
 guests:['How many guest records were added this month?','Show returning-guest trends using aggregated data.','Summarize guest stays for this period.','What guest-service issues need attention?'],
 security:['Summarize recent hotel activity log events.','Show unusual or repeated operational changes if recorded.','Which important actions should a manager review?','Summarize access and activity events available to my role.'],
 ai_insights:['What operational issues should we prioritize today?','Identify low-stock and room-readiness risks.','What patterns can be seen in the selected reporting period?','Suggest ways to improve occupancy and operational efficiency.']
};
const topicLabels={reservations:'Reservations',front_desk:'Front desk',rooms:'Room management',housekeeping:'Housekeeping',payments:'Payments & billing',restaurant:'Restaurant & POS',inventory:'Inventory',staff:'Staff',reports:'Reports & analytics',guests:'Guest experience',security:'Security & audit',ai_insights:'AI insights'};
 root.innerHTML=`<style>#assistant-panel{padding:0;overflow:hidden;border:1px solid #e5e8e2}.ai-chat{background:#fff;color:#26352f;display:flex;flex-direction:column;height:min(780px,80dvh);min-height:500px}.ai-chat-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:18px 24px;border-bottom:1px solid #edf0ea}.ai-chat-head strong{font-size:18px}.ai-chat-head small{display:block;color:#768079;font-size:11px;margin-top:4px}.ai-head-actions{display:flex;gap:6px}.ai-head-actions button{font-size:12px;padding:8px 10px}.ai-thread{flex:1;overflow-y:auto;padding:24px max(20px,calc((100% - 780px)/2));min-height:0;scroll-behavior:smooth}.ai-welcome{text-align:center;padding:50px 0 30px}.ai-welcome h2{font:32px Georgia,serif;margin:12px 0}.ai-welcome p{color:#6e7972}.ai-prompts{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:25px auto;max-width:620px}.ai-topic-select{display:block;width:min(100%,620px);margin:20px auto 0;padding:12px;border:1px solid #dce3d9;border-radius:10px;background:#f7f9f5;color:#26352f;font:inherit}.ai-prompts button{min-height:58px}.ai-prompts button{padding:15px;text-align:left;font-size:13px;background:#f7f9f5;border:1px solid #e3e9df;border-radius:14px;color:#405448}.ai-message{margin:0 0 26px;max-width:100%}.ai-message-label{font-size:11px;font-weight:700;margin:0 0 8px;color:#6a7a70}.ai-message-text{white-space:pre-wrap;line-height:1.7;overflow-wrap:anywhere;font-size:14px}.ai-message.user{margin-left:auto;width:fit-content;max-width:85%;padding:13px 18px;border-radius:20px 20px 4px 20px;background:#eef2ec}.ai-message.user .ai-message-label{display:none}.ai-message.error{background:#fff3ef;padding:16px;border-radius:12px;color:#8f3b2d}.ai-message details{margin-top:12px;font-size:12px}.ai-message pre{white-space:pre-wrap;overflow-wrap:anywhere;font-size:11px}.ai-composer-wrap{padding:12px 24px 18px;background:#fff}.ai-composer{border:1px solid #dce3d9;border-radius:22px;background:#f7f9f5;padding:12px 14px;max-width:820px;margin:auto}.ai-composer textarea{display:block;border:0;outline:0;background:transparent;resize:none;width:100%;box-sizing:border-box;min-height:60px;max-height:180px;padding:8px;font:14px inherit}.ai-composer-tools{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.ai-composer select{font-size:12px;max-width:180px;background:transparent;border:0}.ai-composer-tools button{font-size:12px;padding:7px 10px}.ai-composer #ai-ask{margin-left:auto;background:#193d32;color:white;border-radius:50%;width:40px;height:40px;font-size:21px;padding:0}.ai-disclaimer{max-width:800px;margin:9px auto 0;text-align:center;font-size:10px;color:#788279}.ai-status{font-size:12px;margin:6px auto;max-width:800px;color:#687c6d}@media(max-width:600px){.ai-chat{height:80dvh;min-height:440px}.ai-chat-head{padding:12px}.ai-chat-head strong{font-size:16px}.ai-head-actions{flex-wrap:wrap;justify-content:flex-end}.ai-thread{padding:18px 14px}.ai-welcome{padding-top:20px}.ai-welcome h2{font-size:26px}.ai-prompts{grid-template-columns:1fr}.ai-composer-wrap{padding:10px}.ai-head-actions button{font-size:10px}.ai-composer select{max-width:130px}}</style><div class="ai-chat"><div class="ai-chat-head"><div><strong>iHotel AI</strong><small>Your hotel assistant · Powered by Gemini</small></div><div class="ai-head-actions"><button type="button" id="ai-setup">First-time setup</button><button type="button" id="ai-new">New chat</button><button type="button" id="ai-download" disabled>Download report</button></div></div><div class="ai-thread" id="ai-thread" role="log" aria-live="polite" aria-label="Conversation"><section class="ai-welcome" id="ai-welcome"><span style="font-size:30px;color:#9b7b38">✧</span><h2>How can I help your hotel?</h2><p>Explore sales, check stock and understand your operations.</p><label class="sr-only" for="ai-topic">Question category</label><select class="ai-topic-select" id="ai-topic">${Object.entries(topicLabels).map(([key,label])=>`<option value="${key}">${esc(label)}</option>`).join('')}</select><div class="ai-prompts" id="ai-prompts"></div></section></div><div class="ai-composer-wrap"><p id="ai-status" class="ai-status" role="status"></p><form id="ai-form" class="ai-composer" data-enhanced="1"><label class="sr-only" for="ai-question">Message iHotel AI</label><textarea id="ai-question" maxlength="1400" required placeholder="Message iHotel AI…" rows="2"></textarea><div class="ai-composer-tools">${isManagement()?'<button type="button" id="ai-stock" title="Upload stock spreadsheet">＋ Stock file</button>':''}<select id="ai-period" aria-label="Reporting period"><option value="today">Today</option><option value="week">This week</option><option value="month" selected>This month</option><option value="last_month">Last month</option></select><button id="ai-ask" type="submit" aria-label="Send message" title="Send message">↑</button></div></form><p class="ai-disclaimer">Only authorized summaries are sent to Gemini. No passwords or guest personal details. AI can make mistakes—verify report figures. Dates: Africa/Nairobi.</p></div></div>`;
 const thread=root.querySelector('#ai-thread'),input=root.querySelector('#ai-question'),status=root.querySelector('#ai-status'),send=root.querySelector('#ai-ask');
 const current=()=>root.isConnected&&hotel?.id===hotelId&&tab==='assistant';
 function message(kind,text){const el=document.createElement('article');el.className='ai-message '+kind;const label=document.createElement('div');label.className='ai-message-label';label.textContent=kind==='user'?'You':'iHotel AI';const content=document.createElement('div');content.className='ai-message-text';content.textContent=text;el.append(label,content);thread.append(el);thread.scrollTop=thread.scrollHeight;return el;}
 const topicSelect=root.querySelector('#ai-topic'),promptGrid=root.querySelector('#ai-prompts');
 function renderTopicQuestions(){const questions=questionBank[topicSelect.value]||[];promptGrid.replaceChildren();questions.forEach(q=>{const b=document.createElement('button');b.type='button';b.textContent=q;b.addEventListener('click',()=>{input.value=q;input.focus()});promptGrid.append(b)});}
 
topicSelect.addEventListener('change',renderTopicQuestions);renderTopicQuestions();
const MAX_BULK_SETUP=100;
function parseHotelAction(question){
 const text=String(question||'').trim();
 if(/^(set up|setup|configure) (my )?(hotel|property|restaurant)( from scratch| for the first time)?[.! ]*$/i.test(text))return {kind:'setup'};
 const m=text.match(/\\b(?:add|create|set up)\\s+(\\d{1,3})\\s+(?:new\\s+)?(rooms?|tables?)\\b/i);
 if(!m)return null;
 const count=Number(m[1]);if(!Number.isInteger(count)||count<1||count>MAX_BULK_SETUP)return {kind:'invalid'};
 return {kind:m[2].toLowerCase().startsWith('room')?'rooms':'tables',count};
}
function renderHotelSetup(prefill={}){
 if(!isManagement()){status.textContent='Only the hotel administrator or a manager can create rooms and tables.';return;}
 const existing=root.querySelector('#ai-setup-card');existing?.remove();
 const card=document.createElement('section');card.id='ai-setup-card';card.className='ai-message';
 card.innerHTML=`<div class="ai-message-label">HOTEL SETUP · REVIEW BEFORE SAVING</div>
 <p class="ai-message-text">Choose how many rooms and dining tables to create. Existing records will be kept; new identifiers will be generated without overwriting them.</p>
 <form id="ai-setup-form" class="ai-composer" style="max-width:100%;margin:12px 0">
 <div class="grid">
 <label>Rooms to add <input name="room_count" type="number" min="0" max="100" value="${prefill.rooms||0}" required></label>
 <label>Room type <input name="room_type" maxlength="100" value="Standard"></label>
 <label>Nightly rate (KES) <input name="room_rate" type="number" min="0" step="0.01" value="0" required></label>
 <label>Floor <input name="room_floor" type="number" min="0" max="999" value="1" required></label>
 <label>Guest capacity <input name="room_capacity" type="number" min="1" max="100" value="2" required></label>
 <label>Dining tables to add <input name="table_count" type="number" min="0" max="100" value="${prefill.tables||0}" required></label>
 <label>Seats per table <input name="table_seats" type="number" min="1" max="100" value="4" required></label>
 <label>Dining zone <input name="table_zone" maxlength="100" value="Main dining" required></label>
 </div>
 ${hotel.mode==='hotel_only'?'<p class="muted">Restaurant tables are disabled for this hotel type.</p>':''}
 ${hotel.mode==='fast_food_only'?'<p class="muted">Guest rooms are disabled for restaurant-only workspaces.</p>':''}
 <p class="muted">This creates room and table records only. It does not invent rates, bookings, staff, payments, menu items or tax settings.</p>
 <div class="error" id="ai-setup-error" role="status"></div>
 <div class="ai-composer-tools"><button type="button" id="ai-setup-cancel">Cancel</button><button type="submit" class="primary">Review and create</button></div></form>`;
 thread.append(card);thread.scrollTop=thread.scrollHeight;
 const form=card.querySelector('#ai-setup-form');
 if(hotel.mode==='hotel_only')form.elements.table_count.value='0',form.elements.table_count.disabled=true;
 if(hotel.mode==='fast_food_only')form.elements.room_count.value='0',form.elements.room_count.disabled=true;
 card.querySelector('#ai-setup-cancel').onclick=()=>card.remove();
 form.onsubmit=async e=>{
  e.preventDefault();const d=Object.fromEntries(new FormData(form));const rooms=Number(d.room_count),tables=Number(d.table_count),rate=Number(d.room_rate),floor=Number(d.room_floor),capacity=Number(d.room_capacity),seats=Number(d.table_seats);
  const err=card.querySelector('#ai-setup-error');
  if(!Number.isInteger(rooms)||!Number.isInteger(tables)||rooms<0||tables<0||rooms>MAX_BULK_SETUP||tables>MAX_BULK_SETUP||rooms+tables===0||!d.room_type.trim()||d.room_type.length>100||!Number.isFinite(rate)||rate<0||!Number.isInteger(floor)||floor<0||floor>999||!Number.isInteger(capacity)||capacity<1||capacity>100||!Number.isInteger(seats)||seats<1||seats>100||!d.table_zone.trim()||d.table_zone.length>100){err.textContent='Check the counts and setup details. Each count must be between 0 and 100.';return;}
  if(!confirm('Create '+rooms+' room(s) and '+tables+' dining table(s) for '+hotel.name+'? Existing records will not be changed.'))return;
  const targetHotel=hotelId;form.querySelectorAll('button,input').forEach(x=>x.disabled=true);err.textContent='Verifying your sign-in and hotel permissions…';
  try{
   const auth=await db.auth.getSession();const active=auth.data?.session;
   if(!active?.access_token||active.user.id!==session.user.id)throw Error('Your sign-in has expired. Sign in again.');
   if(!current()||hotel.id!==targetHotel||!isManagement())throw Error('Your hotel or permissions changed. Reopen the assistant and try again.');
   let madeRooms=0,madeTables=0;
   if(rooms){
    const existingRooms=await db.from('hotel_rooms').select('number').eq('hotel_id',targetHotel);
    if(existingRooms.error)throw existingRooms.error;
    const used=new Set((existingRooms.data||[]).map(x=>String(x.number).toUpperCase()));let next=1,rows=[];
    while(rows.length<rooms){const number=String(next++).padStart(3,'0');if(!used.has(number)){used.add(number);rows.push({hotel_id:targetHotel,number,room_type:d.room_type.trim(),rate,floor,capacity,notes:''});}}
    const saved=await db.from('hotel_rooms').insert(rows);if(saved.error)throw saved.error;madeRooms=rows.length;
   }
   if(tables){
    const existingTables=await db.from('hotel_tables').select('code').eq('hotel_id',targetHotel);
    if(existingTables.error)throw existingTables.error;
    const used=new Set((existingTables.data||[]).map(x=>String(x.code).toUpperCase()));let next=1,rows=[];
    while(rows.length<tables){const code='T'+String(next++).padStart(3,'0');if(!used.has(code)){used.add(code);rows.push({hotel_id:targetHotel,code,name:'Table '+code.slice(1),zone:d.table_zone.trim(),seats,status:'Available'});}}
    const saved=await db.from('hotel_tables').insert(rows);if(saved.error)throw saved.error;madeTables=rows.length;
   }
   card.remove();message('assistant','Setup completed. Created '+madeRooms+' room(s) and '+madeTables+' dining table(s). Existing records were left unchanged. You can now continue configuring your menu, staff, rates and other hotel settings.');
   status.textContent='Hotel setup saved successfully · '+(madeRooms+madeTables)+' records created.';
  }catch(error){err.textContent='Setup was not fully completed: '+(error.message||'Permission or database error')+'. If rooms were saved before a table error, those rooms remain saved; review the Rooms and Tables sections before retrying.';form.querySelectorAll('button,input').forEach(x=>x.disabled=false);}
 };
}
root.querySelector('#ai-setup').onclick=()=>renderHotelSetup({});
 root.querySelector('#ai-stock')?.addEventListener('click',async()=>{if(busy)return;tab='stock';await dashboard();document.getElementById('stock-file')?.closest('details')?.setAttribute('open','');document.getElementById('stock-file')?.focus()});
 root.querySelector('#ai-new').onclick=()=>{if(!busy)renderAssistantPanel()};
 input.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();root.querySelector('#ai-form').requestSubmit()}});
 root.querySelector('#ai-form').onsubmit=async e=>{
 e.preventDefault();const question=input.value.trim();if(busy||!question)return;busy=true;send.disabled=true;root.querySelector('#ai-new').disabled=true;root.querySelector('#ai-stock')?.setAttribute('disabled','');root.querySelector('#ai-welcome')?.remove();message('user',question);input.value='';status.textContent='Checking your access and preparing a reply…';const planned=parseHotelAction(question);if(planned){if(planned.kind==='invalid'){message('error','For bulk setup, choose a quantity from 1 to 100.');status.textContent='No changes made.';}else renderHotelSetup(planned.kind==='rooms'?{rooms:planned.count}:planned.kind==='tables'?{tables:planned.count}:{});busy=false;send.disabled=false;root.querySelector('#ai-new').disabled=false;root.querySelector('#ai-stock')?.removeAttribute('disabled');return;}
 try{
 const auth=await db.auth.getSession();let active=auth.data?.session;if(!active?.access_token)throw Error('Your session has expired. Sign out and sign in again.');
 if(active.expires_at&&active.expires_at*1000<Date.now()+60000){const refreshed=await db.auth.refreshSession();active=refreshed.data?.session;if(refreshed.error||!active?.access_token)throw Error('Your session has expired. Sign out and sign in again.');}
 // Prior user questions only: no previous hotel figures or model output replayed.
 const context=questionsAsked.slice(-2).join(' | ').slice(-450);const requestQuestion=context?'Earlier questions for context: '+context+'\nCurrent question: '+question:question;
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),80000);let result;
 try{result=await db.functions.invoke('hotel-assistant',{headers:{Authorization:'Bearer '+active.access_token},body:{hotel_id:hotelId,question:requestQuestion,period:root.querySelector('#ai-period').value},signal:controller.signal});}finally{clearTimeout(timer)}
 if(!current())return;
 if(result.error){let text='Unable to reach the assistant. Check your connection and retry.';const code=result.error.context?.status;try{const detail=await result.error.context?.json();if(detail?.error||detail?.message)text=detail.error||detail.message}catch{}if(code===401)text='Your sign-in could not be verified. Sign out and sign in again, then retry.';throw Error(text)}
 if(result.data?.error)throw Error(result.data.error);if(!result.data?.answer)throw Error('No reply received. Please retry.');report=result.data;questionsAsked.push(question);const el=message('assistant',report.answer);const details=document.createElement('details'),summary=document.createElement('summary'),source=document.createElement('pre');summary.textContent='Source figures · '+(report.snapshot?.scope||'Authorized data');source.textContent=JSON.stringify(report.snapshot,null,2);details.append(summary,source);el.append(details);root.querySelector('#ai-download').disabled=false;status.textContent=report.incomplete?'Reply reached its length limit. Ask a narrower question.':'Report period: '+root.querySelector('#ai-period').selectedOptions[0].text+' · Africa/Nairobi';
 }catch(err){if(current()){const el=message('error',err.name==='AbortError'?'The assistant took too long. Please retry.':err.message||'Unable to answer. Please retry.');const retry=document.createElement('button');retry.type='button';retry.textContent='Retry message';retry.onclick=()=>{input.value=question;root.querySelector('#ai-form').requestSubmit()};el.append(retry);status.textContent='Message not completed. Your question is retained above.';}}
 finally{busy=false;if(current()){send.disabled=false;root.querySelector('#ai-new').disabled=false;root.querySelector('#ai-stock')?.removeAttribute('disabled');input.focus();}}
 };
 root.querySelector('#ai-download').onclick=()=>{if(!report||!current())return;const url=URL.createObjectURL(new Blob(['iHotel report — AI-generated; verify source figures.\n\n'+report.answer+'\n\n'+JSON.stringify(report.snapshot,null,2)],{type:'text/plain;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='iHotel-management-report.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};
}
function syncAssistantBubble(){
 let button=document.getElementById('ai-chat-bubble');
 if(!button){
  const style=document.createElement('style');style.textContent=`#ai-chat-bubble{position:fixed;right:max(18px,env(safe-area-inset-right));bottom:max(20px,env(safe-area-inset-bottom));z-index:80;width:58px;height:58px;min-height:58px;padding:0;border:1px solid #d5bc7d;border-radius:50%;background:#193d32;color:#f4dfad;box-shadow:0 6px 24px #102f2440;display:grid;place-items:center;cursor:pointer}#ai-chat-bubble:hover{background:#285344;transform:translateY(-2px)}#ai-chat-bubble:focus-visible{outline:3px solid #b58a35;outline-offset:4px}#ai-chat-bubble svg{width:28px;height:28px}#ai-chat-bubble[hidden],body:not(.workspace-mode) #ai-chat-bubble{display:none!important}.workspace-mode footer{padding-bottom:90px}`;document.head.append(style);
  button=document.createElement('button');button.id='ai-chat-bubble';button.type='button';button.dataset.tab='assistant';button.setAttribute('aria-label','Open iHotel AI assistant');button.title='Ask iHotel AI';button.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5H5l-4 3V11.5A8.5 8.5 0 0 1 9.5 3h3a8.5 8.5 0 0 1 8.5 8.5Z"/><path d="M7 10h9M7 14h6"/></svg>';document.body.append(button);
 }
 button.hidden=!session||!hotel||hotel.suspended_at||hotel.billing_blocked_at||!['Admin','Manager','Kitchen','Waiter'].includes(role)||(role==='Waiter'&&hotel.mode==='hotel_only');
 button.onclick=()=>{if(button.hidden)return;closeWorkspaceDrawer();tab='assistant';dashboard()};
}
