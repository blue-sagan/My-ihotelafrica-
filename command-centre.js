/* Owner/Manager overview: read-only employee-session queries, RLS and hotel scoping. */
function commandDay(now=new Date()){const day=new Date(now.getTime()+10800000).toISOString().slice(0,10);return {day,start:day+'T00:00:00+03:00',end:new Date(new Date(day+'T00:00:00+03:00').getTime()+86400000).toISOString(),weekStart:new Date(new Date(day+'T00:00:00+03:00').getTime()-6*86400000).toISOString()};}
const RUST_SUMMARY_THRESHOLD=1000;
function commandSummaryJavaScript(orders,rooms,stock,day){
 const dailyCents=new Map(),base=new Date(day+'T12:00:00+03:00');
 const dates=Array.from({length:7},(_,i)=>new Date(base.getTime()-(6-i)*86400000).toISOString().slice(0,10));
 dates.forEach(date=>dailyCents.set(date,0));
 let todayCents=0,todayOrders=0,openOrders=0;
 for(const order of orders){
  if(['New','Preparing','Ready'].includes(order.status))openOrders++;
  if(order.status==='Cancelled')continue;
  const date=new Date(new Date(order.created_at).getTime()+10800000).toISOString().slice(0,10);
  if(dailyCents.has(date)){
   const cents=Math.round(Number(order.total)*100);
   dailyCents.set(date,dailyCents.get(date)+cents);
   if(date===day){todayCents+=cents;todayOrders++;}
  }
 }
 let occupied=0,ready=0,dirty=0;
 for(const room of rooms){if(room.status==='Occupied')occupied++;else if(room.status==='Available')ready++;else if(room.status==='Dirty')dirty++;}
 const low=[],expired=[];let stockValue=0;
 for(const batch of stock){
  const quantity=Number(batch.quantity),threshold=Number(batch.low_stock);
  if(quantity<=threshold)low.push(batch);
  if(quantity>0&&batch.expiry_date&&batch.expiry_date<=day)expired.push(batch);
  stockValue+=quantity*Number(batch.unit_cost);
 }
 return {todayValue:todayCents/100,todayOrders,openOrders,occupied,occupancy:rooms.length?Math.round(100*occupied/rooms.length):null,ready,dirty,low,expired,stockValue,days:dates.map(date=>({date,value:dailyCents.get(date)/100}))};
}
async function commandSummary(orders,rooms,stock,day){
 if(orders.length+rooms.length+stock.length>=RUST_SUMMARY_THRESHOLD&&window.iHotelRust?.dashboardSummary){
  try{return await window.iHotelRust.dashboardSummary({orders,rooms,stock,day});}catch{}
 }
 return commandSummaryJavaScript(orders,rooms,stock,day);
}
let commandCentreController=null;
function abortCommandCentre(){
 if(commandCentreController){commandCentreController.abort();commandCentreController=null;}
}
window.iHotelCancelCommandCentre=abortCommandCentre;
async function renderCommandCentre(hotelId){
 abortCommandCentre();
 const controller=new AbortController();
 commandCentreController=controller;
 const withSignal=query=>typeof query?.abortSignal==='function'?query.abortSignal(controller.signal):query;
 const root=document.getElementById('overview-counts'),userId=session?.user?.id;if(!root||!isManagement())return;
 const current=()=>!controller.signal.aborted&&root.isConnected&&document.getElementById('overview-counts')===root&&hotel?.id===hotelId&&session?.user?.id===userId&&tab==='overview'&&isManagement();
 const dates=commandDay(),money=n=>'KSh '+Number(n).toLocaleString('en-KE',{minimumFractionDigits:2,maximumFractionDigits:2});
 const COMMAND_QUERY_PAGE_SIZE=1000;
const COMMAND_QUERY_CONCURRENCY=4;
async function rows(table,columns,filter=()=>{},max=10000){
 const offsets=Array.from({length:Math.ceil(max/COMMAND_QUERY_PAGE_SIZE)},(_,index)=>index*COMMAND_QUERY_PAGE_SIZE);
 const all=[];
 for(let start=0;start<offsets.length;start+=COMMAND_QUERY_CONCURRENCY){
  const pages=await Promise.all(offsets.slice(start,start+COMMAND_QUERY_CONCURRENCY).map(async offset=>{
   let query=db.from(table).select(columns).eq('hotel_id',hotelId).order('id')
    .range(offset,Math.min(offset+COMMAND_QUERY_PAGE_SIZE-1,max-1));
   query=filter(query)||query;
   return withSignal(query);
  }));
  for(const result of pages){
   if(controller.signal.aborted)throw Error('Cancelled');
   if(result.error)throw Error('Unavailable');
   all.push(...(result.data||[]));
  }
 }
 // Detect an over-limit dataset with one lightweight row, rather than
 // downloading another full page or silently calculating partial totals.
 if(all.length===max){
  let probe=db.from(table).select('id').eq('hotel_id',hotelId).order('id').range(max,max);
  probe=filter(probe)||probe;
  const result=await withSignal(probe);
  if(result.error)throw Error('Unavailable');
  if((result.data||[]).length)throw Error('Too many records');
 }
 return all;
}
 const jobs={orders:()=>rows('hotel_orders','id,status,total,created_at',q=>q.gte('created_at',dates.weekStart).lt('created_at',dates.end)),paid:()=>rows('hotel_orders','id,total',q=>q.eq('payment_status','paid').gte('paid_at',dates.start).lt('paid_at',dates.end)),rooms:()=>rows('hotel_rooms','id,number,status'),stock:()=>rows('hotel_stock_batches','id,name,quantity,unit,low_stock,unit_cost,expiry_date'),tasks:async()=>{const r=await withSignal(db.rpc('care_task_list',{p_hotel:hotelId}));if(r.error||!Array.isArray(r.data))throw Error('Unavailable');return r.data},activity:async()=>{const r=await withSignal(db.from('hotel_activity_log').select('id,entity,action,occurred_at').eq('hotel_id',hotelId).gte('occurred_at',dates.start).lt('occurred_at',dates.end).order('occurred_at',{ascending:false}).limit(8));if(r.error)throw Error('Unavailable');return r.data||[]}};
 const data={},errors=[];await Promise.all(Object.entries(jobs).map(async([k,fn])=>{try{data[k]=await fn()}catch{if(!controller.signal.aborted){errors.push(k);data[k]=null}}}));if(!current()){if(commandCentreController===controller)commandCentreController=null;return;}if(commandCentreController===controller)commandCentreController=null;
 const s=await commandSummary(data.orders||[],data.rooms||[],data.stock||[],dates.day),tasks=(data.tasks||[]).filter(t=>!['Completed','Cancelled'].includes(t.state));const unavailable='<span class="cc-unavailable">Unavailable</span>';
 const card=(label,value,note,target)=>`<button type="button" class="cc-card" ${target?`data-command-tab="${target}"`:'disabled'}><span>${label}</span><strong>${value}</strong><small>${note}</small></button>`;
 root.innerHTML=`<style>#overview-counts{padding:0;background:transparent;border:0;box-shadow:none}.cc-head{display:flex;justify-content:space-between;gap:20px;align-items:center;padding:26px 0}.cc-kicker{font-size:10px;letter-spacing:2px;color:#7b865f;text-transform:uppercase}.cc-head h2{font:34px Georgia,serif;margin:8px 0}.cc-head p{margin:0;color:#6b786d;font-size:12px}.cc-metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px}.cc-card{display:flex;flex-direction:column;gap:12px;align-items:flex-start;text-align:left;padding:22px;background:#fff;border:1px solid #e1e7db;border-radius:16px;color:#233f31;min-width:0}.cc-card:hover{border-color:#b69858;background:#fcfcf8}.cc-card:disabled{opacity:1;cursor:default}.cc-card span{font-size:12px}.cc-card strong{font:27px Georgia,serif;overflow-wrap:anywhere}.cc-card small{font-size:10px;color:#7c8574;line-height:1.5}.cc-card:first-child{background:#193d32;color:#fff}.cc-card:first-child small{color:#c2d1bf}.cc-content{display:grid;grid-template-columns:1.3fr 1fr;gap:18px;margin-top:20px}.cc-box{padding:24px;background:#fff;border:1px solid #e1e7db;border-radius:16px;min-width:0}.cc-box h3{font:22px Georgia,serif;margin:0 0 8px}.cc-box p{font-size:12px;color:#74816e}.cc-row{padding:13px 0;border-top:1px solid #edf0e8;display:flex;justify-content:space-between;gap:14px;font-size:12px;overflow-wrap:anywhere}.cc-row small{display:block;color:#7d8678;margin-top:5px}.cc-badge{color:#9b622a;white-space:nowrap}.cc-chart{display:flex;align-items:end;gap:12px;height:185px;margin:25px 0 12px}.cc-bar{flex:1;min-width:0;height:100%;display:flex;flex-direction:column;justify-content:end;align-items:center;gap:7px}.cc-bar i{display:block;background:#9bad7c;border-radius:5px 5px 0 0;width:75%;min-height:2px}.cc-bar:last-child i{background:#234f3c}.cc-bar span{font-size:10px;color:#75816d}.cc-unavailable{color:#a26436}.cc-foot{font-size:11px;color:#798270;padding:18px 0}@media(max-width:1050px){.cc-metrics{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:650px){.cc-content{grid-template-columns:1fr}.cc-head h2{font-size:27px}.cc-card{padding:16px}.cc-card strong{font-size:23px}.cc-box{padding:18px}.cc-chart{gap:5px}.cc-head{align-items:start}}</style><div class="cc-head"><div><span class="cc-kicker">Your daily briefing</span><h2>Owner command centre</h2><p>${esc(dates.day)} · Africa/Nairobi · Updated ${esc(new Date().toLocaleTimeString('en-KE',{timeZone:'Africa/Nairobi',hour:'2-digit',minute:'2-digit'}))}</p></div><button type="button" id="cc-refresh">Refresh</button></div>${errors.length?'<p class="notice" role="status">Some sections could not load: '+esc(errors.join(', '))+'. Unavailable is not zero. Refresh to retry.</p>':''}<div class="cc-metrics">${card('Recorded paid orders · today',data.paid?money(data.paid.reduce((n,r)=>n+Math.round(Number(r.total)*100),0)/100):unavailable,'By payment date · not total hotel revenue or profit','orders')}${card('Room occupancy',data.rooms?(s.occupancy===null?'No rooms':s.occupancy+'%'):unavailable,data.rooms?`${s.occupied} occupied / ${data.rooms.length} total rooms · current snapshot`:'Room data unavailable','rooms')}${card('Restaurant order value · today',data.orders?money(s.todayValue):unavailable,'Non-cancelled orders · includes unpaid orders','orders')}${card('Expenses · today','Not recorded','Expense ledger is not connected',null)}${card('Rooms ready',data.rooms?String(s.ready):unavailable,'Available status · not a cleaning certification','rooms')}${card('Low-stock batches',data.stock?String(s.low.length):unavailable,'At or below the saved reorder threshold','stock')}${card('Outstanding tasks',data.tasks?String(tasks.length):unavailable,'Within the most recent 200 tasks','housekeeping')}${card('Stock value at recorded cost',data.stock?money(s.stockValue):unavailable,'Quantity × unit cost · not an accounting valuation','stock')}</div><div class="cc-content"><section class="cc-box"><h3>Restaurant sales trend</h3><p>Seven days of non-cancelled order value, including unpaid orders. Today is incomplete.</p>${data.orders?`<div class="cc-chart" role="img" aria-label="Seven-day recorded order values">${s.days.map(d=>`<div class="cc-bar" title="${esc(d.date+' · '+money(d.value))}"><i style="height:${Math.max(1,Math.round(d.value/Math.max(1,...s.days.map(x=>x.value))*140))}px"></i><span>${esc(d.date.slice(5))}</span></div>`).join('')}</div><details><summary>View exact daily values</summary>${s.days.map(d=>`<div class="cc-row"><span>${d.date}</span><strong>${money(d.value)}</strong></div>`).join('')}</details>`:'<p>Order history unavailable.</p>'}</section><section class="cc-box"><h3>Needs attention</h3><p>Actionable signals, not proof of waste or misconduct.</p><div class="cc-row"><span>Rooms marked dirty</span><strong>${data.rooms?s.dirty:'Unavailable'}</strong></div><div class="cc-row"><span>Open orders created in the last seven days</span><strong>${data.orders?s.openOrders:'Unavailable'}</strong></div><div class="cc-row"><span>Stock expiring today or already expired</span><strong>${data.stock?s.expired.length:'Unavailable'}</strong></div>${data.stock?s.low.slice(0,4).map(r=>`<div class="cc-row"><span>${esc(r.name)}<small>Reorder threshold: ${esc(r.low_stock)} ${esc(r.unit)}</small></span><span class="cc-badge">${esc(r.quantity)} ${esc(r.unit)}</span></div>`).join(''):''}<button type="button" data-command-tab="stock">Review stock</button></section><section class="cc-box"><h3>Cleaning & maintenance</h3><p>Outstanding tasks within the latest 200. Task completion does not automatically mark a room ready.</p>${data.tasks?(tasks.slice(0,5).map(t=>`<div class="cc-row"><span>${esc(t.title)}<small>Room ${esc(t.room_number||'—')} · ${esc(t.assignee||'Unassigned')}</small></span><span>${esc(t.state)}<small>${esc(t.priority)}</small></span></div>`).join('')||'<p>No outstanding tasks in the loaded set.</p>'):'<p>Task data unavailable.</p>'}<button type="button" data-command-tab="housekeeping">Manage tasks</button></section><section class="cc-box"><h3>Recent staff & system activity</h3><p>Latest eight recorded actions today—not attendance or a productivity score.</p>${data.activity?(data.activity.map(a=>`<div class="cc-row"><span>${esc(a.entity)} · ${esc(a.action)}</span><span>${esc(new Date(a.occurred_at).toLocaleTimeString('en-KE',{timeZone:'Africa/Nairobi',hour:'2-digit',minute:'2-digit'}))}</span></div>`).join('')||'<p>No actions recorded today.</p>'):'<p>Activity data unavailable.</p>'}<button type="button" data-command-tab="activity">View audit trail</button></section></div><p class="cc-foot">Recorded paid orders are not reconciled bank settlements. Room revenue, expenses, cash flow and profit require additional financial records. Sources: hotel_orders, hotel_rooms, hotel_stock_batches, care_task_list, hotel_activity_log.</p>`;
 root.querySelector('#cc-refresh').onclick=()=>{root.querySelector('#cc-refresh').disabled=true;renderCommandCentre(hotelId)};
 root.querySelectorAll('[data-command-tab]').forEach(b=>b.onclick=()=>{if(!current())return;tab=b.dataset.commandTab;dashboard()});
 // Hide links for operational sections excluded by the property's selected mode.
 if(hotel.mode==='fast_food_only')root.querySelectorAll('[data-command-tab="rooms"],[data-command-tab="housekeeping"]').forEach(b=>b.disabled=true);
 if(hotel.mode==='hotel_only')root.querySelectorAll('[data-command-tab="orders"]').forEach(b=>b.disabled=true);
}
