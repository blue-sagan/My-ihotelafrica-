/* Stock UI: loaded with index.html. Spreadsheet parsing remains local in the browser. */
/* PWA file-handler bridge: opened spreadsheets are previewed, never auto-imported. */
window.ihotelPendingStockFiles=window.ihotelPendingStockFiles||[];
function previewPendingStockFile(){
  const queue=window.ihotelPendingStockFiles||[];
  const input=document.getElementById('stock-file');
  if(!input||!queue.length)return;
  const file=queue.shift();
  try{
    const transfer=new DataTransfer();
    transfer.items.add(file);
    input.files=transfer.files;
    const section=input.closest('details');if(section)section.open=true;
    const review=document.getElementById('stock-review');
    if(review)review.click();
    const remaining=queue.length;
    if(remaining){
      const error=document.getElementById('stock-error');
      if(error)error.textContent='Only one file is opened for review at a time. Handle this file before opening the next spreadsheet.';
      queue.length=0;
    }
  }catch(e){
    const error=document.getElementById('stock-error');
    if(error)error.textContent='This browser could not hand the opened file to the stock preview. Choose the CSV/XLSX file manually instead.';
  }
}
window.addEventListener('ihotel:stock-files',event=>{
  const files=(event.detail&&Array.isArray(event.detail.files)?event.detail.files:[])
    .filter(file=>file&&/\\.(csv|xlsx)$/i.test(file.name||'')&&file.size<=1048576);
  if(!files.length)return;
  window.ihotelPendingStockFiles.push(files[0]);
  previewPendingStockFile();
});

const STOCK_FIELDS=['name','category','unit','quantity','low_stock','unit_cost','supplier','batch_code','expiry_date'];
function stockCSV(text){let rows=[],row=[],value='',quoted=false;for(let i=0;i<text.length;i++){let c=text[i];if(quoted){if(c==='"'&&text[i+1]==='"'){value+='"';i++}else if(c==='"')quoted=false;else value+=c}else if(c==='"'){if(value!=='')throw Error('Invalid CSV quotation');quoted=true}else if(c===','){row.push(value);value=''}else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(value);rows.push(row);row=[];value=''}else value+=c}if(quoted)throw Error('Unclosed CSV quotation');if(row.length||value){row.push(value);rows.push(row)}return rows}
function normalizeStockRows(raw){if(!raw.length)throw Error('The spreadsheet is empty.');const header=raw[0].map(x=>String(x??'').trim().toLowerCase());if(new Set(header).size!==header.length)throw Error('Duplicate column name.');for(let name of STOCK_FIELDS)if(!header.includes(name))throw Error('Missing column: '+name);const out=[];for(let i=1;i<raw.length;i++){let cells=raw[i];if(cells.every(x=>x==null||String(x).trim()===''))continue;let row={};for(let f of STOCK_FIELDS){let x=cells[header.indexOf(f)];if(x&&typeof x==='object'&&!(x instanceof Date))throw Error('Formulas and complex cells are not supported (row '+(i+1)+').');if(x instanceof Date){if(f!=='expiry_date')throw Error('Unexpected date in row '+(i+1));x=x.toISOString().slice(0,10)}row[f]=String(x??'').trim()}if(!row.name||!row.unit||!/^\d{1,11}(\.\d{1,3})?$/.test(row.quantity)||Number(row.quantity)<=0)throw Error('Invalid name, unit or positive quantity on row '+(i+1));for(let f of ['low_stock','unit_cost'])if(!row[f])row[f]='0';if(!/^\d{1,11}(\.\d{1,3})?$/.test(row.low_stock)||!/^\d{1,12}(\.\d{1,2})?$/.test(row.unit_cost))throw Error('Invalid low stock or unit cost on row '+(i+1));if(row.expiry_date&&!/^\d{4}-\d{2}-\d{2}$/.test(row.expiry_date))throw Error('Expiry must be YYYY-MM-DD on row '+(i+1));out.push(row)}if(!out.length||out.length>500)throw Error('Provide 1 to 500 stock rows.');return out}
let excelJsLoadPromise=null;
async function ensureExcelJS(){
 if(window.ExcelJS)return window.ExcelJS;
 if(excelJsLoadPromise)return excelJsLoadPromise;
 excelJsLoadPromise=new Promise((resolve,reject)=>{
  const script=document.createElement('script');
  script.src='/exceljs.min.js';
  script.onload=()=>window.ExcelJS?resolve(window.ExcelJS):reject(new Error('Excel workbook library did not initialize.'));
  script.onerror=()=>{excelJsLoadPromise=null;reject(new Error('Excel workbook library could not be downloaded. Check your connection and try again.'));};
  document.head.appendChild(script);
 });
 return excelJsLoadPromise;
}
async function readStockFile(file){if(!file||file.size>1048576)throw Error('Choose a CSV or XLSX file no larger than 1 MB.');let raw;if(/\.csv$/i.test(file.name)){raw=stockCSV(await file.text())}else if(/\.xlsx$/i.test(file.name)){const ExcelJS=await ensureExcelJS();let data=await file.arrayBuffer();let bytes=new Uint8Array(data);let total=0,entries=0;for(let i=0;i<bytes.length-46;i++){if(bytes[i]===80&&bytes[i+1]===75&&bytes[i+2]===1&&bytes[i+3]===2){let v=new DataView(data,i);total+=v.getUint32(24,true);entries++;let jump=46+v.getUint16(28,true)+v.getUint16(30,true)+v.getUint16(32,true);i+=jump-1}}if(!entries||entries>500||total>10*1048576)throw Error('Spreadsheet is too complex or too large when unpacked.');let workbook=new ExcelJS.Workbook();await workbook.xlsx.load(data);let sheet=workbook.worksheets[0];if(!sheet||sheet.rowCount>501||sheet.columnCount>30)throw Error('Spreadsheet exceeds 500 rows or 30 columns.');raw=[];for(let n=1;n<=sheet.rowCount;n++){let row=sheet.getRow(n),values=[];for(let c=1;c<=sheet.columnCount;c++)values.push(row.getCell(c).value);raw.push(values)}}else throw Error('Choose a .csv or .xlsx spreadsheet.');return normalizeStockRows(raw)}
async function renderStockPanel(){const id=hotel.id,el=document.getElementById('stock-panel');let log=await db.from('hotel_stock_log').select('id,action,actor_label,occurred_at,old_data,new_data').eq('hotel_id',id).order('id',{ascending:false}).limit(100);if(!el||hotel.id!==id||tab!=='stock')return;if(log.error){el.textContent='Stock audit log unavailable: '+log.error.message;return}let key='ihotel-stock-pending-'+id,pending=null;try{pending=JSON.parse(sessionStorage.getItem(key)||'null')}catch{};el.innerHTML=`<h2>Stock inventory</h2><p class="muted">Each line represents an item and batch. Quantities are updated manually; orders do not automatically deduct stock. Manager and administrator changes are logged.</p><div id="stock-sheet-mount"></div><details style="margin:24px 0"><summary><strong>Add stock from a spreadsheet</strong></summary><p>Save or discard cell edits before importing new stock.</p><h3>Import CSV or Excel</h3><p>CSV or XLSX, up to 500 rows and 1 MB. Columns: ${STOCK_FIELDS.join(', ')}. Dates: YYYY-MM-DD. Existing matching batches are increased.</p><button id="stock-template" type="button">Download CSV template</button><div class="field"><label for="stock-file">Choose spreadsheet</label><input id="stock-file" type="file" accept=".csv,.xlsx"></div><button id="stock-review" type="button" ${pending?'disabled':''}>Review spreadsheet</button><div id="stock-preview"></div><div id="stock-error" class="error" role="status"></div></details><h3>Recent stock changes</h3>${(log.data||[]).map(x=>{let row=x.new_data||x.old_data||{};return `<div class="item"><div><strong>${esc(x.action)} · ${esc(row.name||'Stock')}</strong><div>${esc(x.actor_label)} · ${esc(new Date(x.occurred_at).toLocaleString())}</div><div class="muted">${STOCK_FIELDS.filter(f=>JSON.stringify(x.old_data?.[f]??null)!==JSON.stringify(x.new_data?.[f]??null)).map(f=>`${esc(f)}: ${esc(x.old_data?.[f]??'—')} → ${esc(x.new_data?.[f]??'—')}`).join('<br>')}</div></div></div>`}).join('')||'<p>No stock changes yet.</p>'}`;
let err=msg=>{let node=document.getElementById('stock-error');if(node)node.textContent=msg};document.getElementById('stock-template').onclick=()=>{let blob=new Blob([STOCK_FIELDS.join(',')+'\nRice,Food,kg,10,2,150,Example Supplier,BATCH-01,2027-12-31\n'],{type:'text/csv'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='ihotel-stock-template.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};
async function submitPending(){if(!pending)return;err('Submitting stock…');let res;try{res=await db.rpc('import_hotel_stock',{p_hotel:id,p_request_id:pending.requestId,p_rows:pending.rows})}catch(e){err('Could not confirm import. Retry the same import; do not submit a new one.');return}if(res.error){err('Import failed or could not be confirmed: '+res.error.message+'. Retry the same import.');if(res.error.code==='P0001'||res.error.code==='22007'||res.error.code==='23514'){sessionStorage.removeItem(key);pending=null;document.getElementById('stock-review').disabled=false;document.getElementById('stock-preview').textContent='No stock was added. Correct the spreadsheet and review it again.'}return}sessionStorage.removeItem(key);pending=null;alert('Stock imported: '+res.data.rows+' rows.');await dashboard()}
function showPending(){if(!pending)return;document.getElementById('stock-preview').innerHTML=`<p class="notice">${esc(pending.rows.length)} rows awaiting confirmation. Retry uses the same request to avoid adding twice.</p><button type="button" id="stock-retry">Retry import</button>`;document.getElementById('stock-retry').onclick=submitPending}showPending();
document.getElementById('stock-review').onclick=async()=>{try{err('Reading file…');let rows=await readStockFile(document.getElementById('stock-file').files[0]);document.getElementById('stock-preview').innerHTML=`<p>${rows.length} rows ready. Please check the first entries below. Uploading adds quantities, not replaces them.</p>${rows.slice(0,10).map(r=>`<div>${esc(r.name)} · ${esc(r.quantity)} ${esc(r.unit)} · ${esc(r.batch_code||'no batch')}</div>`).join('')}<p><button type="button" id="stock-submit" class="primary">Confirm and add all ${rows.length} rows</button></p>`;err('');document.getElementById('stock-submit').onclick=()=>{pending={requestId:crypto.randomUUID(),rows};try{sessionStorage.setItem(key,JSON.stringify(pending))}catch(e){pending=null;err('Could not safely save import for retry.');return}document.getElementById('stock-review').disabled=true;showPending();submitPending()}}catch(e){err(e.message||'Cannot read spreadsheet.')}};
mountStockSheet(document.getElementById('stock-sheet-mount'),currentItems,id);
previewPendingStockFile();
}
