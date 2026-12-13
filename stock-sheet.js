/* Editable batch ledger. Saves absolute counts with optimistic concurrency, not stock imports. */
const STOCK_LABELS={name:'Item name',category:'Category',unit:'Unit',quantity:'On hand',low_stock:'Reorder at',unit_cost:'Cost / unit (KSh)',supplier:'Supplier',batch_code:'Batch',expiry_date:'Expiry date'};
function validateStockDraft(row){
 const result={};const lengths={name:120,category:80,unit:30,supplier:160,batch_code:100};
 for(const f of STOCK_FIELDS)result[f]=String(row[f]??'').trim();
 for(const [f,max] of Object.entries(lengths)){if(result[f].length>max||(['name','unit'].includes(f)&&!result[f]))throw Error(STOCK_LABELS[f]+' is required and must be at most '+max+' characters.');}
 for(const f of ['quantity','low_stock','unit_cost']){const re=f==='unit_cost'?/^\d{1,12}(\.\d{1,2})?$/:/^\d{1,11}(\.\d{1,3})?$/;if(!re.test(result[f]))throw Error(STOCK_LABELS[f]+': enter a non-negative number'+(f==='unit_cost'?' with at most 2 decimal places.':' with at most 3 decimal places.'));}
 if(result.expiry_date){const date=new Date(result.expiry_date+'T00:00:00Z');if(!/^\d{4}-\d{2}-\d{2}$/.test(result.expiry_date)||isNaN(date)||date.toISOString().slice(0,10)!==result.expiry_date)throw Error('Expiry date must be a real date in YYYY-MM-DD format.');}else result.expiry_date=null;
 return result;
}
const STOCK_RENDER_PAGE_SIZE=100;
function mountStockSheet(root,items,hotelId){
 if(window.stockSheetController)window.stockSheetController.dispose();
 const controller=new AbortController(),signal=controller.signal;
 const rows=items.map(i=>({saved:{...i},draft:Object.fromEntries(STOCK_FIELDS.map(f=>[f,String(i[f]??'')])),error:''}));
 let busy=false,page=0,filteredIndices=[];
 const changed=r=>STOCK_FIELDS.some(f=>String(r.saved[f]??'')!==r.draft[f]);
 const dirty=()=>rows.filter(changed);
 window.stockSheetController={
  hotelId,
  isDirty:()=>dirty().length>0,
  isBusy:()=>busy,
  append:newItems=>{
   if(!Array.isArray(newItems)||!newItems.length)return;
   const seen=new Set(rows.map(row=>row.saved.id));
   for(const item of newItems){if(!seen.has(item.id)){rows.push({saved:{...item},draft:Object.fromEntries(STOCK_FIELDS.map(f=>[f,String(item[f]??'')])),error:''});seen.add(item.id);}}
   renderStockPage();
  },
  dispose:()=>controller.abort()
 };
 const style=\`<style>
.stock-sheet{border:1px solid #dce4d6;border-radius:14px;background:#fff;overflow:hidden}.stock-sheet-bar{display:flex;gap:12px;align-items:end;flex-wrap:wrap;padding:18px;background:#f0f4eb}.stock-sheet-bar label{display:grid;gap:5px;font-size:11px;color:#586b59}.stock-sheet-bar input{min-width:200px}.stock-sheet-bar .stock-save-group{margin-left:auto;display:flex;gap:8px}.stock-sheet-scroll{overflow:auto;max-height:610px;position:relative}.stock-sheet table{border-collapse:separate;border-spacing:0;table-layout:fixed;width:1690px;font-size:12px}.stock-sheet th{position:sticky;top:0;z-index:3;background:#193d32;color:#fff;text-align:left;font-size:11px;font-weight:600;padding:12px 8px;border-right:1px solid #365447}.stock-sheet td{padding:0;border-right:1px solid #e6ebe2;border-bottom:1px solid #e6ebe2;vertical-align:top;background:#fff}.stock-sheet tr:nth-child(even) td{background:#f9faf7}.stock-sheet td:nth-child(2),.stock-sheet th:nth-child(2){position:sticky;left:0;z-index:2}.stock-sheet th:nth-child(2){z-index:4}.stock-sheet td input{width:100%;height:46px;min-height:46px;background:transparent;border:0;border-radius:0;padding:10px 8px;font-size:12px;color:#193d32}.stock-sheet td input:focus{outline:2px solid #b58a35;outline-offset:-2px;background:#fff8e7}.stock-sheet td input[data-dirty=true]{background:#fff1c9}.stock-sheet td input[aria-invalid=true]{background:#fde9e5}.stock-sheet .stock-row-number{padding:14px 8px;color:#86927f;text-align:center}.stock-sheet .stock-row-state{padding:8px;min-height:46px;display:flex;gap:4px;align-items:center;flex-wrap:wrap}.stock-row-state span{font-size:11px;color:#53674d}.stock-row-state .stock-row-error{color:#9a302b;flex-basis:100%;overflow-wrap:anywhere}.stock-row-state button{font-size:10px;min-height:30px;padding:4px 8px}.stock-sheet-foot{padding:12px 18px;display:flex;gap:16px;justify-content:space-between;flex-wrap:wrap;background:#f5f7f0;font-size:12px;color:#576a50}.stock-sheet-pagination{display:flex;justify-content:center;align-items:center;gap:12px;padding:12px 18px;border-top:1px solid #e6ebe2}.stock-sheet-pagination span{font-size:12px;color:#576a50}.stock-sheet tr[hidden]{display:none}.stock-sheet input:disabled{opacity:.7}.stock-sheet-empty{padding:24px;text-align:center}.stock-sheet button:disabled{opacity:.5;cursor:not-allowed}@media(max-width:600px){.stock-sheet-bar{padding:12px}.stock-sheet-bar label{width:100%}.stock-sheet-bar .stock-save-group{margin-left:0;flex-wrap:wrap}.stock-sheet-bar input{min-width:0}}
</style>\`;
 root.innerHTML=style+\`<div class="stock-sheet"><div class="stock-sheet-bar"><label>Search stock<input type="search" data-stock-search placeholder="Item, category, supplier or batch"></label><label>Show<select data-stock-filter><option value="all">All batches</option><option value="low">Low stock</option><option value="changed">Unsaved changes</option></select></label><div class="stock-save-group"><button type="button" data-stock-discard>Discard changes</button><button type="button" class="primary" data-stock-save-all>Save changes</button></div></div><div class="stock-sheet-scroll" tabindex="0" aria-label="Stock spreadsheet. Scroll horizontally for more columns."><table><caption style="text-align:left;padding:12px">Edit cells directly · Tab to move between cells · paste spreadsheet cells · quantities are absolute on-hand counts. Scroll sideways for batch, expiry and row actions.</caption><colgroup><col style="width:44px"><col style="width:240px"><col style="width:160px"><col style="width:80px"><col style="width:110px"><col style="width:110px"><col style="width:120px"><col style="width:180px"><col style="width:150px"><col style="width:150px"><col style="width:270px"></colgroup><thead><tr><th scope="col">#</th>\${STOCK_FIELDS.map(f=>\`<th scope="col">\${esc(STOCK_LABELS[f])}</th>\`).join('')}<th scope="col">Status / actions</th></tr></thead><tbody data-stock-rows></tbody></table><div class="stock-sheet-empty" hidden></div></div><div class="stock-sheet-pagination"><button type="button" data-stock-prev>Previous</button><span data-stock-page></span><button type="button" data-stock-next>Next 100</button></div><div class="stock-sheet-foot"><span data-stock-count></span><span data-stock-dirty role="status"></span></div><p data-stock-message role="status" style="padding:0 18px"></p></div>\`;
 const inputFor=(n,f)=>root.querySelector(\`[data-row="\${n}"][data-cell="\${f}"]\`);
 const rowHTML=(r,n)=>\`<tr data-stock-row="\${n}"><td class="stock-row-number">\${n+1}</td>\${STOCK_FIELDS.map(f=>\`<td><input type="text" \${['quantity','low_stock','unit_cost'].includes(f)?'inputmode="decimal"':''} data-cell="\${f}" data-row="\${n}" value="\${esc(r.draft[f])}" aria-label="Row \${n+1}: \${esc(STOCK_LABELS[f])}" autocomplete="off" spellcheck="false" \${f==='expiry_date'?'placeholder="YYYY-MM-DD"':''}></td>\`).join('')}<td><div class="stock-row-state"><span data-row-label>Saved</span><button type="button" data-save-row="\${n}">Save row</button><button type="button" data-reload-row="\${n}">Reload row</button><span class="stock-row-error" data-row-error role="status"></span></div></td></tr>\`;
 function collectFilteredIndices(){
  const search=root.querySelector('[data-stock-search]').value.trim().toLowerCase(),filter=root.querySelector('[data-stock-filter]').value;
  return rows.reduce((result,r,n)=>{
   const matchesSearch=Object.values(r.draft).join(' ').toLowerCase().includes(search);
   const low=Number(r.draft.quantity)<=Number(r.draft.low_stock);
   if(matchesSearch&&(filter!=='low'||low)&&(filter!=='changed'||changed(r)))result.push(n);
   return result;
  },[]);
 }
 function refresh(){
  const pageRows=filteredIndices.slice(page*STOCK_RENDER_PAGE_SIZE,(page+1)*STOCK_RENDER_PAGE_SIZE);
  for(const n of pageRows){
   const r=rows[n],row=root.querySelector(\`[data-stock-row="\${n}"]\`);
   if(!row)continue;
   const isChanged=changed(r),low=Number(r.draft.quantity)<=Number(r.draft.low_stock);
   for(const f of STOCK_FIELDS){const input=inputFor(n,f);if(input){input.dataset.dirty=String(r.draft[f]!==String(r.saved[f]??''));input.disabled=busy;input.setAttribute('aria-invalid',String(!!r.error));}}
   row.querySelector('[data-row-label]').textContent=isChanged?'Unsaved':low?'Low stock':'Saved';
   row.querySelector('[data-row-error]').textContent=r.error;
   row.querySelector('[data-save-row]').disabled=busy||!isChanged;
   row.querySelector('[data-reload-row]').disabled=busy;
  }
  const count=dirty().length,totalPages=Math.max(1,Math.ceil(filteredIndices.length/STOCK_RENDER_PAGE_SIZE));
  const first=filteredIndices.length?page*STOCK_RENDER_PAGE_SIZE+1:0,last=Math.min((page+1)*STOCK_RENDER_PAGE_SIZE,filteredIndices.length);
  root.querySelector('[data-stock-count]').textContent=\`Showing \${first}–\${last} of \${filteredIndices.length} matching batches · \${rows.length} total\`;
  root.querySelector('[data-stock-page]').textContent=\`Page \${page+1} of \${totalPages}\`;
  root.querySelector('[data-stock-prev]').disabled=busy||page===0;
  root.querySelector('[data-stock-next]').disabled=busy||page>=totalPages-1;
  root.querySelector('[data-stock-dirty]').textContent=count?\`\${count} unsaved \${count===1?'row':'rows'}\`:'All changes saved';
  root.querySelector('[data-stock-save-all]').disabled=busy||!count;
  root.querySelector('[data-stock-discard]').disabled=busy||!count;
  const review=document.getElementById('stock-review');if(review)review.disabled=busy||!!count||!!document.getElementById('stock-retry');
 }
 function bindRenderedRows(){
  root.querySelectorAll('[data-cell]').forEach(input=>{
   input.addEventListener('input',()=>{
    const r=rows[+input.dataset.row];r.draft[input.dataset.cell]=input.value;r.error='';
    message('Review your edits, then choose Save changes.');refresh();
   },{signal});
   input.addEventListener('keydown',e=>{
    const n=+input.dataset.row,f=input.dataset.cell;
    if(e.key==='Escape'){const r=rows[n];input.value=String(r.saved[f]??'');input.dispatchEvent(new Event('input'));}
    if(e.key==='Enter'){
     e.preventDefault();const nextRow=n+1,next=inputFor(nextRow,f);
     if(next){next.focus();return;}
     const position=filteredIndices.indexOf(nextRow);
     if(position>=0){page=Math.floor(position/STOCK_RENDER_PAGE_SIZE);renderStockPage();inputFor(nextRow,f)?.focus();}
    }
   },{signal});
   input.addEventListener('paste',e=>{
    const text=e.clipboardData?.getData('text/plain');if(!text||!/[\\t\\n]/.test(text))return;
    e.preventDefault();
    const block=text.replace(/\\r/g,'').replace(/\\n$/,'').split('\\n').map(s=>s.split('\\t')),start=+input.dataset.row,col=STOCK_FIELDS.indexOf(input.dataset.cell);
    if(start+block.length>rows.length||block.some(line=>col+line.length>STOCK_FIELDS.length)){message('Paste does not fit. Add new stock through the import section; no cells were changed.');return;}
    block.forEach((line,y)=>line.forEach((value,x)=>{
     const n=start+y,f=STOCK_FIELDS[col+x];rows[n].draft[f]=value;rows[n].error='';
     const target=inputFor(n,f);if(target)target.value=value;
    }));
    message('Pasted cells are unsaved. Review them, then save.');refresh();
   },{signal});
  });
  root.querySelectorAll('[data-save-row]').forEach(button=>button.onclick=()=>save([+button.dataset.saveRow]));
  root.querySelectorAll('[data-reload-row]').forEach(button=>button.onclick=()=>reloadRow(+button.dataset.reloadRow));
 }
 function renderStockPage(){
  filteredIndices=collectFilteredIndices();
  const totalPages=Math.max(1,Math.ceil(filteredIndices.length/STOCK_RENDER_PAGE_SIZE));
  page=Math.min(page,totalPages-1);
  const pageRows=filteredIndices.slice(page*STOCK_RENDER_PAGE_SIZE,(page+1)*STOCK_RENDER_PAGE_SIZE);
  root.querySelector('[data-stock-rows]').innerHTML=pageRows.map(n=>rowHTML(rows[n],n)).join('');
  const empty=root.querySelector('.stock-sheet-empty');
  empty.hidden=filteredIndices.length>0;
  empty.textContent=rows.length?'No batches match this search or filter.':'No stock batches yet. Import your stock spreadsheet below to add items.';
  bindRenderedRows();refresh();
 }
 const message=text=>root.querySelector('[data-stock-message]').textContent=text;
 async function save(indices){
  if(busy)return;
  const candidates=indices.filter(n=>changed(rows[n]));if(!candidates.length)return;
  const prepared=[];
  for(const n of candidates){rows[n].error='';try{prepared.push([n,validateStockDraft(rows[n].draft)])}catch(e){rows[n].error=e.message;}}
  if(candidates.some(n=>rows[n].error)){message('Fix the highlighted rows. Nothing was saved.');refresh();return;}
  busy=true;message('Saving…');refresh();let saved=0,failed=0;
  for(const [n,changes] of prepared){
   if(hotel.id!==hotelId||!root.isConnected)break;
   const r=rows[n];
   try{
    const result=await db.from('hotel_stock_batches').update({...changes,updated_at:new Date().toISOString()}).eq('id',r.saved.id).eq('hotel_id',hotelId).eq('updated_at',r.saved.updated_at).select('*');
    if(result.error)throw result.error;
    if(!result.data?.length)throw Error('Changed elsewhere. Your edits are kept. Reload this row to inspect the current stock before editing again.');
    r.saved={...result.data[0]};r.draft=Object.fromEntries(STOCK_FIELDS.map(f=>[f,String(r.saved[f]??'')]));r.error='';
    for(const f of STOCK_FIELDS){const input=inputFor(n,f);if(input)input.value=r.draft[f];}
    const original=currentItems.find(i=>i.id===r.saved.id);if(original)Object.assign(original,r.saved);
    saved++;
   }catch(e){
    r.error=e.code==='23505'?'This batch identity already exists. Use a different batch or edit the existing row.':e.message||'Save could not be confirmed. Reload the row before retrying.';
    failed++;
   }
  }
  busy=false;renderStockPage();
  message(\`\${saved} \${saved===1?'row':'rows'} saved\${failed?\`; \${failed} not saved — edits retained. Review row errors.\`:'. Audit entries appear after refreshing the stock tab.'}\`);
 }
 async function reloadRow(n){
  if(busy)return;
  const r=rows[n];
  if(changed(r)&&!confirm('Discard edits to this row and load its current saved values?'))return;
  busy=true;refresh();
  try{
   const result=await db.from('hotel_stock_batches').select('*').eq('id',r.saved.id).eq('hotel_id',hotelId).maybeSingle();
   if(result.error)throw result.error;
   if(!result.data)throw Error('This batch no longer exists. Your local row is retained; reload the stock tab.');
   r.saved=result.data;r.error='';r.draft=Object.fromEntries(STOCK_FIELDS.map(f=>[f,String(r.saved[f]??'')]));
   message('Row reloaded.');
  }catch(e){r.error=e.message||'Unable to reload row.';}
  finally{busy=false;renderStockPage();}
 }
 root.querySelector('[data-stock-save-all]').onclick=()=>save(rows.map((_,n)=>n));
 root.querySelector('[data-stock-discard]').onclick=()=>{
  if(!confirm('Discard all unsaved stock edits?'))return;
  rows.forEach(r=>{r.error='';for(const f of STOCK_FIELDS)r.draft[f]=String(r.saved[f]??'');});
  message('Unsaved edits discarded.');renderStockPage();
 };
 root.querySelector('[data-stock-prev]').onclick=()=>{if(page>0){page--;renderStockPage();}};
 root.querySelector('[data-stock-next]').onclick=()=>{const pages=Math.ceil(filteredIndices.length/STOCK_RENDER_PAGE_SIZE);if(page+1<pages){page++;renderStockPage();}};
 root.querySelector('[data-stock-search]').oninput=()=>{page=0;renderStockPage();};
 root.querySelector('[data-stock-filter]').onchange=()=>{page=0;renderStockPage();};
 document.addEventListener('change',e=>{
  if(e.target.id!=='workspace'||!root.isConnected)return;
  if(busy||(dirty().length&&!confirm('Switch hotels and discard unsaved stock edits?'))){
   e.preventDefault();e.stopImmediatePropagation();e.target.value=hotelId;
   message(busy?'Please wait until saving finishes.':'Workspace switch cancelled; edits retained.');return;
  }
  controller.abort();
 },{capture:true,signal});
 window.addEventListener('beforeunload',e=>{if(dirty().length||busy){e.preventDefault();e.returnValue='';}},{signal});
 document.addEventListener('click',e=>{
  const target=e.target.closest('[data-tab],#logout,#my-password');if(!target||!root.isConnected)return;
  if(busy){e.preventDefault();e.stopImmediatePropagation();message('Please wait until saving finishes.');return;}
  if(dirty().length&&!confirm('Leave stock and discard unsaved spreadsheet changes?')){e.preventDefault();e.stopImmediatePropagation();return;}
  controller.abort();
 },{capture:true,signal});
 renderStockPage();
 return window.stockSheetController;
}
