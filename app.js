/* POS vs Accounting reconciliation engine (runs fully in the browser; no data leaves the machine) */
function num(v){ if(v==null||v==='') return 0; if(typeof v==='number') return v; const n=parseFloat(String(v).replace(/,/g,'')); return isNaN(n)?0:n; }
function groupPos(rows){
  const orders=[]; let cur=null;
  for(const r of rows){
    if(r['Cashier']){ cur={cashier:r['Cashier'],date:r['Date'],ref:r['Order Ref'],pos:r['Point of Sale'],no:num(r['Order Number']),
      receipt:String(r['Receipt Number']||''),session:r['Session'],status:r['Status'],total:num(r['Total']),methods:[]};
      if(r['Payments/Payment Method']) cur.methods.push(r['Payments/Payment Method']); orders.push(cur); }
    else if(cur && r['Payments/Payment Method']) cur.methods.push(r['Payments/Payment Method']);
  }
  orders.forEach(o=>{ o.mset=[...new Set(o.methods)]; o.methodKey=o.mset.length>1?'Split: '+o.mset.join(' + '):(o.mset[0]||'(none)'); });
  return orders;
}
function analyse(posRows, jrnRows){
  const orders=groupPos(posRows);
  const jr=jrnRows.filter(r=>r['Journal']).map(r=>({journal:r['Journal'],type:r['Voucher Type'],number:r['Number'],part:String(r['Particulars']||''),
    debit:num(r['Debit Total']),credit:num(r['Credit Total'])}));
  const stock=jr.filter(r=>r.type==='Stock Journal'||r.journal==='Inventory Valuation');
  const money=jr.filter(r=>!(r.type==='Stock Journal'||r.journal==='Inventory Valuation'));
  const cashDiff=money.filter(r=>/[ée]cart|cash difference|difference/i.test(r.part));
  const receipts=money.filter(r=>!cashDiff.includes(r));
  const paid=orders.filter(o=>o.status==='Paid'), nw=orders.filter(o=>o.status==='New'), canc=orders.filter(o=>o.status==='Cancelled');
  const sum=a=>a.reduce((s,x)=>s+(x.total!==undefined?x.total:x.debit),0);
  // per session
  const sessions={}; orders.forEach(o=>{ const s=sessions[o.session]||(sessions[o.session]={session:o.session,pos:o.pos,paid:0,nw:0,n:0,nums:[]}); s.n++; s.nums.push(o.no);
    if(o.status==='Paid') s.paid+=o.total; if(o.status==='New') s.nw+=o.total; });
  const postedBySession={}; receipts.forEach(r=>{ const m=r.part.match(/POS\/\d+/); if(m) postedBySession[m[0]]=(postedBySession[m[0]]||0)+r.debit; });
  const sessionRows=Object.values(sessions).map(s=>{ const posted=postedBySession[s.session]||0; const nums=s.nums.slice().sort((a,b)=>a-b);
    const gaps=nums.length?(nums[nums.length-1]-nums[0]+1-new Set(nums).size):0;
    return {session:s.session,pos:s.pos,orders:s.n,posPaid:s.paid,unpaidNew:s.nw,posted,variance:s.paid-posted,
      status: posted===0?'NOT POSTED':(s.paid-posted===0?'Reconciled':'DIFFERENCE'), partialExport: gaps>0||nums[0]>1};});
  // by method
  const methods={}; paid.forEach(o=>{ const m=methods[o.methodKey]||(methods[o.methodKey]={method:o.methodKey,orders:0,amount:0}); m.orders++; m.amount+=o.total; });
  // exceptions
  const ex=[]; const add=(sev,area,finding,amount,action)=>ex.push({sev,area,finding,amount,action});
  const postedTotal=sum(receipts), paidTotal=sum(paid), stockTotal=sum(stock);
  if(paidTotal>0&&postedTotal===0) add('HIGH','Revenue / receipts',`No sales or receipt entries in the journal extract; only ${stock.length} stock-valuation lines.`,paidTotal,'Close all POS sessions, then re-export the journal with all journals (not only Inventory Valuation). If filtered, remove the filter first.');
  if(nw.length) add('HIGH','Unpaid orders',`${nw.length} orders in New (draft) status; they block session closing and are not in the books.`,sum(nw),'Confirm each with the cashier/manager: take payment, or cancel with a reason and approver. Check no cash was taken outside the POS.');
  if(canc.length) add('LOW','Cancelled',`${canc.length} cancelled order(s), value ${sum(canc)}.`,sum(canc),'Keep a cancellation log (reason, approver); review cancellations per cashier.');
  const pref=o=>{const m=o.receipt.match(/(\d{5})-\d{3}-\d{4}/); return m?m[1]:null;};
  const dom={}; orders.forEach(o=>{const p=pref(o); if(p){ dom[o.pos]=dom[o.pos]||{}; dom[o.pos][p]=(dom[o.pos][p]||0)+1; }});
  const main={}; for(const k in dom) main[k]=Object.entries(dom[k]).sort((a,b)=>b[1]-a[1])[0][0];
  orders.filter(o=>pref(o)&&main[o.pos]&&pref(o)!==main[o.pos]).forEach(o=>add('MEDIUM','Cross-terminal order',`Order ${o.no} (${o.receipt.trim()}) sits in ${o.pos} / ${o.session} but carries another terminal's receipt prefix; cashier ${o.cashier}, ${o.methodKey}.`,o.total,'Verify the transfer was authorised and the cash landed in the correct drawer.'));
  const seen={}; orders.forEach(o=>{ const k=o.pos+'#'+o.no; (seen[k]=seen[k]||[]).push(o); });
  Object.values(seen).filter(a=>a.length>1).forEach(a=>add('MEDIUM','Duplicate order number',`${a[0].pos} order no. ${a[0].no} used ${a.length} times (${a.map(x=>x.cashier+' '+x.total).join(' / ')}).`,a.reduce((s,x)=>s+x.total,0),'Check POS audit log for edited, re-sent or duplicated orders.'));
  const byCashier={}; orders.forEach(o=>{(byCashier[o.cashier]=byCashier[o.cashier]||new Set()).add(o.pos);});
  for(const c in byCashier) if(byCashier[c].size>1) add('MEDIUM','Cashier on several terminals',`${c} rang sales on ${[...byCashier[c]].join(' and ')}.`,orders.filter(o=>o.cashier===c&&o.status==='Paid').reduce((s,o)=>s+o.total,0),'Each drawer must be counted per person or per shift; confirm login/PIN discipline.');
  const split=paid.filter(o=>o.mset.length>1); if(split.length) add('LOW','Split payments',`${split.length} orders paid by two methods; the export has no per-line amounts.`,sum(split),'Export pos.payment lines to split cash vs mobile money exactly.');
  const ratio=paidTotal?stockTotal/paidTotal:0; if(stock.length&&ratio<0.15) add('MEDIUM','Cost of sales',`Stock valuation posted ${stockTotal} = ${(ratio*100).toFixed(1)}% of paid sales (food & beverage usually 25-35%).`,stockTotal,'Cost is probably incomplete (pickings not yet processed or BOM costs missing); review before month-end margin reporting.');
  sessionRows.filter(s=>s.partialExport).forEach(s=>add('INFO','Partial export?',`${s.session}: order numbers have gaps or do not start at 1, so this export may not cover the whole session.`,0,'Re-export the full session before relying on its variance.'));
  const order={HIGH:0,MEDIUM:1,LOW:2,INFO:3}; ex.sort((a,b)=>order[a.sev]-order[b.sev]);
  return {summary:{orders:orders.length,paidOrders:paid.length,paidTotal,newOrders:nw.length,newTotal:sum(nw),cancelled:canc.length,
    postedReceipts:postedTotal,cashDifference:sum(cashDiff),stockLines:stock.length,stockTotal,variance:paidTotal-postedTotal},
    sessions:sessionRows,methods:Object.values(methods),exceptions:ex};
}
if(typeof module!=='undefined') module.exports={analyse,groupPos};
