/* iHotel Team Chat — hotel-scoped channels and direct messages. */
(() => {
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const time = value => {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleString([], {month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
  };
  let liveChannel = null;
  let generation = 0;

  async function render(mountId, context) {
    const mount = document.getElementById(mountId);
    if (!mount) return;
    const run = ++generation;
    if (liveChannel) { await context.db.removeChannel(liveChannel); liveChannel = null; }
    const {db, hotel, session, role} = context;
    const userId = session?.user?.id;
    if (!db || !hotel?.id || !userId) {
      mount.innerHTML = '<section class="panel error">Your secure session is unavailable. Sign in again to use team chat.</section>';
      return;
    }
    mount.innerHTML = '<section class="panel"><p class="muted">Loading your hotel conversations…</p></section>';
    const [contactResult, channelResult] = await Promise.all([
      db.rpc('hotel_chat_contacts', {p_hotel:hotel.id}),
      db.from('hotel_chat_channels').select('id,hotel_id,name,kind,created_at').eq('hotel_id',hotel.id).order('created_at',{ascending:true})
    ]);
    if (run !== generation) return;
    if (contactResult.error || channelResult.error) {
      mount.innerHTML = '<section class="panel error">Team chat could not load. Check your hotel membership and try again.</section>';
      return;
    }
    const contacts = contactResult.data || [];
    const byId = new Map(contacts.map(person => [person.user_id, person]));
    let channels = channelResult.data || [];
    let activeId = channels[0]?.id || null;
    let messages = [];
    let busy = false;

    const labelFor = channel => {
      if (channel.kind !== 'direct') return channel.name;
      return (members.get(channel.id) || []).filter(id => id !== userId).map(id => byId.get(id)?.display_name || 'Hotel colleague').join(', ') || 'Direct message';
    };
    let members = new Map();
    async function loadMembers() {
      if (!channels.length) return;
      const ids = channels.map(c => c.id);
      const result = await db.from('hotel_chat_channel_members').select('channel_id,user_id,last_read_at').eq('hotel_id',hotel.id).in('channel_id',ids);
      if (result.error) throw result.error;
      members = new Map();
      (result.data || []).forEach(row => {
        if (!members.has(row.channel_id)) members.set(row.channel_id, []);
        members.get(row.channel_id).push(row.user_id);
      });
      return result.data || [];
    }
    async function refreshChannels() {
      const result = await db.from('hotel_chat_channels').select('id,hotel_id,name,kind,created_at').eq('hotel_id',hotel.id).order('created_at',{ascending:true});
      if (result.error) throw result.error;
      channels = result.data || [];
      await loadMembers();
      if (!channels.some(c => c.id === activeId)) activeId = channels[0]?.id || null;
      drawSidebar();
      if (activeId) await openChannel(activeId);
      else drawEmpty();
    }
    function drawSidebar() {
      const list = mount.querySelector('#team-chat-list');
      if (!list) return;
      const channelItems = channels.filter(c => c.kind === 'channel').map(c =>
        '<button type="button" class="tc-conversation '+(c.id===activeId?'active':'')+'" data-open-chat="'+esc(c.id)+'"><span class="tc-kind">#</span><span class="tc-conversation-name">'+esc(c.name)+'</span></button>'
      ).join('');
      const directItems = channels.filter(c => c.kind === 'direct').map(c =>
        '<button type="button" class="tc-conversation '+(c.id===activeId?'active':'')+'" data-open-chat="'+esc(c.id)+'"><span class="tc-kind">@</span><span class="tc-conversation-name">'+esc(labelFor(c))+'</span></button>'
      ).join('');
      list.innerHTML = '<div class="tc-section-label">CHANNELS</div>'+(channelItems||'<p class="tc-muted">No channels yet.</p>')+
        '<div class="tc-section-label tc-direct-heading">DIRECT MESSAGES</div>'+(directItems||'<p class="tc-muted">No direct messages yet.</p>')+
        '<div class="tc-section-label tc-direct-heading">START A CONVERSATION</div><div class="tc-contacts">'+contacts.filter(c=>c.user_id!==userId).map(c=>'<button type="button" class="tc-contact" data-start-dm="'+esc(c.user_id)+'"><span class="tc-avatar">'+esc((c.display_name||'?').trim().slice(0,1).toUpperCase())+'</span><span>'+esc(c.display_name)+'<small>'+esc(c.role||'Team member')+'</small></span></button>').join('')+'</div>';
      list.querySelectorAll('[data-open-chat]').forEach(button => button.addEventListener('click',()=>openChannel(button.dataset.openChat)));
      list.querySelectorAll('[data-start-dm]').forEach(button => button.addEventListener('click',()=>startDirect(button.dataset.startDm)));
    }
    function drawEmpty() {
      const panel = mount.querySelector('#team-chat-main');
      if (panel) panel.innerHTML = '<div class="tc-empty"><strong>Welcome to team chat</strong><p>Choose a channel or start a private conversation with a colleague.</p></div>';
    }
    async function openChannel(id) {
      activeId = id;
      drawSidebar();
      const channel = channels.find(c=>c.id===id);
      const panel = mount.querySelector('#team-chat-main');
      if (!channel || !panel) return;
      panel.innerHTML = '<header class="tc-chat-head"><div><h2>'+esc(labelFor(channel))+'</h2><p>'+(channel.kind==='channel'?'Hotel channel · messages visible to its members':'Private one-to-one conversation')+'</p></div>'+(channel.kind==='channel'&&['Admin','Manager'].includes(role)?'<button type="button" id="tc-add-members">Add members</button>':'')+'</header><div class="tc-message-list" id="tc-message-list" aria-live="polite"><p class="tc-muted">Loading messages…</p></div><form class="tc-composer" id="tc-composer"><textarea name="body" rows="2" maxlength="4000" required placeholder="Write a message…"></textarea><button class="primary" type="submit">Send</button><p class="tc-send-error" id="tc-send-error" role="status"></p></form>';
      const list = panel.querySelector('#tc-message-list');
      const result = await db.from('hotel_chat_messages').select('id,channel_id,hotel_id,sender_id,body,created_at').eq('hotel_id',hotel.id).eq('channel_id',id).order('created_at',{ascending:true}).limit(200);
      if (result.error) { list.innerHTML='<p class="error">Could not load messages. Please retry.</p>'; return; }
      if (activeId !== id) return;
      messages = result.data || [];
      drawMessages();
      await db.from('hotel_chat_channel_members').update({last_read_at:new Date().toISOString()}).eq('hotel_id',hotel.id).eq('channel_id',id).eq('user_id',userId);
      const form = panel.querySelector('#tc-composer');
      form.addEventListener('submit', async event => {
        event.preventDefault();
        if (busy || activeId !== id) return;
        const input = form.elements.body;
        const body = input.value.trim();
        if (!body || body.length > 4000) return;
        busy = true;
        const send = form.querySelector('button');
        send.disabled = true;
        const inserted = await db.from('hotel_chat_messages').insert({hotel_id:hotel.id,channel_id:id,sender_id:userId,body}).select('id,channel_id,hotel_id,sender_id,body,created_at').single();
        busy = false;
        send.disabled = false;
        if (inserted.error) { panel.querySelector('#tc-send-error').textContent='Message was not sent. Check your connection and try again.'; return; }
        input.value='';
        if (!messages.some(m=>m.id===inserted.data.id)) messages.push(inserted.data);
        drawMessages();
      });
      const addButton = panel.querySelector('#tc-add-members');
      if (addButton) addButton.addEventListener('click',()=>showAddMembers(id));
    }
    function drawMessages() {
      const list = mount.querySelector('#tc-message-list');
      if (!list) return;
      if (!messages.length) { list.innerHTML='<div class="tc-empty"><strong>Start the conversation</strong><p>Be the first to send a message.</p></div>'; return; }
      list.innerHTML = messages.map(message => {
        const mine = message.sender_id === userId;
        const person = byId.get(message.sender_id);
        return '<article class="tc-message '+(mine?'mine':'')+'"><div class="tc-message-meta"><strong>'+esc(mine?'You':person?.display_name||'Team member')+'</strong><time>'+esc(time(message.created_at))+'</time></div><p></p></article>';
      }).join('');
      [...list.querySelectorAll('.tc-message')].forEach((node,index)=>{node.querySelector('p').textContent=messages[index].body;});
      list.scrollTop = list.scrollHeight;
    }
    async function startDirect(otherId) {
      const existing = channels.find(c=>c.kind==='direct' && (members.get(c.id)||[]).includes(otherId));
      if (existing) { await openChannel(existing.id); return; }
      const result = await db.rpc('create_hotel_chat',{p_hotel:hotel.id,p_name:null,p_kind:'direct',p_member_ids:[otherId]});
      if (result.error) { alert('Could not start a private chat. Please try again.'); return; }
      await refreshChannels();
      await openChannel(result.data);
    }
    async function createChannel() {
      const name = prompt('Name this hotel channel (e.g. front-desk, housekeeping, kitchen):');
      if (name === null) return;
      if (!name.trim() || name.trim().length>80) { alert('Enter a channel name between 1 and 80 characters.'); return; }
      const result = await db.rpc('create_hotel_chat',{p_hotel:hotel.id,p_name:name.trim(),p_kind:'channel',p_member_ids:[]});
      if (result.error) { alert(result.error.message || 'Could not create channel.'); return; }
      await refreshChannels();
      await openChannel(result.data);
    }
    async function showAddMembers(channelId) {
      const current = new Set(members.get(channelId)||[]);
      const available = contacts.filter(c=>!current.has(c.user_id));
      if (!available.length) { alert('Everyone on your hotel team is already in this channel.'); return; }
      const selected = prompt('Enter the names of team members to add, separated by commas:\n'+available.map(c=>c.display_name).join(', '));
      if (selected === null) return;
      const names = selected.split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);
      const ids = available.filter(c=>names.includes(c.display_name.toLowerCase())).map(c=>c.user_id);
      if (!ids.length) { alert('No matching team members were selected.'); return; }
      const result = await db.rpc('add_hotel_chat_members',{p_channel:channelId,p_user_ids:ids});
      if (result.error) { alert(result.error.message || 'Could not add channel members.'); return; }
      await refreshChannels();
    }

    mount.innerHTML = '<section class="tc-shell"><aside class="tc-sidebar"><div class="tc-sidebar-head"><div><span class="tc-eyebrow">IHOTEL WORKSPACE</span><h2>Team chat</h2></div>'+(['Admin','Manager'].includes(role)?'<button type="button" id="tc-new-channel" aria-label="Create channel">+</button>':'')+'</div><div id="team-chat-list" class="tc-list"></div></aside><section id="team-chat-main" class="tc-main"></section></section>';
    await loadMembers();
    drawSidebar();
    if (activeId) await openChannel(activeId); else drawEmpty();
    const newChannel = mount.querySelector('#tc-new-channel');
    if (newChannel) newChannel.addEventListener('click',createChannel);
    liveChannel = db.channel('team-chat-'+hotel.id+'-'+userId)
      .on('postgres_changes',{event:'INSERT',schema:'public',table:'hotel_chat_messages',filter:'hotel_id=eq.'+hotel.id},payload=>{
        const message=payload.new;
        if (run!==generation || !message || message.sender_id===userId || message.channel_id!==activeId) return;
        if (!messages.some(m=>m.id===message.id)) { messages.push(message); drawMessages(); }
      })
      .on('postgres_changes',{event:'INSERT',schema:'public',table:'hotel_chat_channel_members',filter:'hotel_id=eq.'+hotel.id},()=>{if(run===generation)refreshChannels().catch(()=>{});})
      .subscribe();
  }

  window.iHotelTeamChat = {render, escapeHtml:esc};
})();
