(() => {
'use strict';
if (document.getElementById('ihotel-public-assistant')) return;
const style=document.createElement('style');
style.textContent=`
#ihotel-public-assistant{position:fixed;right:max(18px,env(safe-area-inset-right));bottom:max(18px,env(safe-area-inset-bottom));z-index:10000;font:14px/1.5 system-ui,sans-serif;color:#20362e}
#ihotel-public-assistant *{box-sizing:border-box}
#ihotel-public-assistant .ipa-toggle{width:60px;height:60px;border:1px solid #d5bc7d;border-radius:50%;background:#193d32;color:#f4dfad;box-shadow:0 8px 28px #102f2440;display:grid;place-items:center;cursor:pointer;font-size:24px}
#ihotel-public-assistant .ipa-panel{position:absolute;right:0;bottom:72px;width:min(370px,calc(100vw - 28px));height:min(560px,calc(100dvh - 112px));min-height:360px;background:#fff;border:1px solid #dce5df;border-radius:18px;box-shadow:0 18px 55px #10221f38;display:flex;flex-direction:column;overflow:hidden}
#ihotel-public-assistant .ipa-panel[hidden]{display:none}\nbody.workspace-mode #ihotel-public-assistant{display:none!important}
#ihotel-public-assistant .ipa-head{padding:15px 17px;background:#193d32;color:#fff;display:flex;align-items:center;justify-content:space-between;gap:10px}
#ihotel-public-assistant .ipa-head strong{display:block;font-size:15px}#ihotel-public-assistant .ipa-head small{display:block;color:#d7e3db;font-size:11px}
#ihotel-public-assistant .ipa-close{border:0;background:transparent;color:#fff;font-size:24px;cursor:pointer}
#ihotel-public-assistant .ipa-thread{padding:15px;overflow:auto;flex:1;background:#fbfcfa}
#ihotel-public-assistant .ipa-msg{padding:10px 12px;margin:0 0 10px;border-radius:13px;background:#edf3ee;white-space:pre-wrap;overflow-wrap:anywhere;max-width:92%}
#ihotel-public-assistant .ipa-msg.user{margin-left:auto;background:#e8eddf}
#ihotel-public-assistant .ipa-compose{display:flex;gap:8px;padding:12px;border-top:1px solid #e6ebe6;background:#fff}
#ihotel-public-assistant textarea{resize:none;flex:1;min-width:0;max-height:100px;border:1px solid #d8e1da;border-radius:12px;padding:10px;font:inherit}
#ihotel-public-assistant .ipa-send{border:0;border-radius:12px;padding:0 15px;background:#193d32;color:#fff;font-weight:700;cursor:pointer}
#ihotel-public-assistant .ipa-send:disabled{opacity:.5}
#ihotel-public-assistant .ipa-note{padding:0 14px 9px;margin:0;background:#fff;color:#738078;font-size:10px}
@media(max-width:480px){#ihotel-public-assistant{right:14px;bottom:max(14px,env(safe-area-inset-bottom))}#ihotel-public-assistant .ipa-toggle{width:56px;height:56px}}
`;
document.head.appendChild(style);
const root=document.createElement('div');root.id='ihotel-public-assistant';
root.innerHTML=`<section class="ipa-panel" role="dialog" aria-label="iHotel AI customer care" hidden>
<header class="ipa-head"><div><strong>iHotel AI · Customer care</strong><small>General product help · English &amp; Swahili</small></div><button class="ipa-close" type="button" aria-label="Close chat">×</button></header>
<div class="ipa-thread" role="log" aria-live="polite"><div class="ipa-msg">Hello! I can answer general questions about iHotel, features, pricing, getting started and customer support. I cannot access hotel accounts or private hotel information. How can I help?</div></div>
<form class="ipa-compose"><label for="ipa-input" hidden>Ask iHotel AI</label><textarea id="ipa-input" rows="2" maxlength="1000" required placeholder="Ask a general question…"></textarea><button class="ipa-send" type="submit">Send</button></form>
<p class="ipa-note">Public customer-care assistant. Never enter passwords, guest details or private hotel records.</p></section><button class="ipa-toggle" type="button" aria-label="Open iHotel AI customer care" aria-expanded="false">✧</button>`;
document.body.appendChild(root);
const toggle=root.querySelector('.ipa-toggle'),panel=root.querySelector('.ipa-panel'),close=root.querySelector('.ipa-close'),thread=root.querySelector('.ipa-thread'),form=root.querySelector('form'),input=root.querySelector('textarea'),send=root.querySelector('.ipa-send');
const add=(kind,value)=>{const n=document.createElement('div');n.className='ipa-msg '+kind;n.textContent=value;thread.appendChild(n);thread.scrollTop=thread.scrollHeight;return n};
const open=()=>{panel.hidden=false;toggle.setAttribute('aria-expanded','true');input.focus()};
const shut=()=>{panel.hidden=true;toggle.setAttribute('aria-expanded','false');toggle.focus()};
toggle.addEventListener('click',()=>panel.hidden?open():shut());close.addEventListener('click',shut);
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!panel.hidden)shut()});
form.addEventListener('submit',async e=>{e.preventDefault();const message=input.value.trim();if(!message||send.disabled)return;add('user',message);input.value='';send.disabled=true;send.textContent='…';const pending=add('assistant','Thinking…');try{const response=await fetch('/api/public-assistant',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message})});const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.error||'The assistant is temporarily unavailable. Please contact ihotelke@gmail.com.');pending.textContent=data.answer||'I could not prepare a reply. Please try again.'}catch(error){pending.textContent=error.message||'Connection issue. Please try again.'}finally{send.disabled=false;send.textContent='Send';input.focus()}});
})();