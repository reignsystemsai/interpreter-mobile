// PREPHUB's own income and debt-to-income math, copied as is from prephub/index.html (const Income) in DPAHelpCenter, so Helix says the same number the page shows.
const Income=(()=>{
const num=v=>{const s=String(v??'').replace(/[$,\s]/g,'').replace(/^\((.*)\)$/,'-$1'),n=Number(s);return s!==''&&Number.isFinite(n)&&Math.abs(n)<=1e7?n:null;};
const day=s=>{const m=/^(\d{4})-(\d\d)-(\d\d)$/.exec(s||'');return m?new Date(+m[1],+m[2]-1,+m[3]):null;};
const last=d=>new Date(d.getFullYear(),d.getMonth()+1,0).getDate(),gap=(a,b)=>Math.round((b-a)/864e5);
const FREQ={weekly:['Every week',52],biweekly:['Every two weeks',26],semimonthly:['Twice a month',24],monthly:['Once a month',12]};
// The last 24 months: which days are covered, and any space longer than 31 days.
function history(spans,today=new Date()){
 const end=new Date(today.getFullYear(),today.getMonth(),today.getDate()),begin=new Date(end.getFullYear(),end.getMonth()-24,end.getDate()),fmt=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'),plus=(d,n)=>new Date(d.getFullYear(),d.getMonth(),d.getDate()+n);
 const s=spans.map(x=>[day(x.from)||(x.long?begin:null),x.to?day(x.to):end]).filter(x=>x[0]&&x[1]&&x[1]>=x[0]&&x[1]>=begin&&x[0]<=end).map(([a,b])=>[a<begin?begin:a,b>end?end:b]).sort((a,b)=>a[0]-b[0]);
 let at=begin,open=0;const gaps=[],add=(a,b)=>{const n=gap(a,b)+1;if(n>31){open+=n;gaps.push({from:fmt(a),to:fmt(b)});}};
 for(const [a,b] of s){if(a>at)add(at,plus(a,-1));const n=plus(b,1);if(n>at)at=n;}
 if(at<=end)add(at,end);
 const all=gap(begin,end)+1,months=gaps.length?Math.min(23,Math.max(0,Math.floor((all-open)/all*24+.2))):24;return {months,gaps,done:!gaps.length};
}
// How often someone is paid. The space between two checks is the best clue, then the length of one pay period.
function frequency(stubs){
 const s=stubs.filter(x=>day(x.to)).sort((a,b)=>a.to<b.to?-1:1),gaps=[];
 for(let i=1;i<s.length;i++){const g=gap(day(s[i-1].to),day(s[i].to));if(g>0)gaps.push(g);}
 const by=g=>g===7?'weekly':g===14?'biweekly':g>=13&&g<=16?'semimonthly':g>=28&&g<=31?'monthly':'';
 const one=s[s.length-1],a=one&&day(one.from),b=one&&day(one.to),len=a&&b?gap(a,b)+1:0,half=a&&b&&((a.getDate()===1&&b.getDate()===15)||(a.getDate()===16&&b.getDate()===last(b)));
 const single=!len?'':len===7?'weekly':half?(len===14&&!gaps.length?'':'semimonthly'):len===14?'biweekly':len>=28&&len<=31&&a.getDate()===1?'monthly':'';
 // A skipped check makes a gap look longer, so one stub's own dates win when they are clear.
 return single||(gaps.length?by(Math.min(...gaps)):'');
}
// Months worked in the year of the check, up to the last day it covers.
function monthsIn(to,start){const b=day(to);if(!b)return 0;const at=d=>d.getMonth()+(d.getDate()-1)/last(d),s=day(start),end=b.getMonth()+b.getDate()/last(b);return Math.max(0,end-(s&&s.getFullYear()===b.getFullYear()?at(s):0));}
function fullYear(year,start){const s=day(start);if(!s||s.getFullYear()<year)return 12;return s.getFullYear()>year?0:12-s.getMonth()-(s.getDate()-1)/last(s);}
const PAY={ot:['Overtime',/overtime|\bo\.?t\.?\b|time (?:and|&) a? ?half/i],bonus:['Bonuses',/bonus|incentive/i],comm:['Commission',/commission|\bcomm\b/i],shift:['Night or weekend pay',/shift|differential|\bdiff\b|night|weekend|evening/i],tips:['Tips',/\btips?\b|gratuit/i],base:['Regular pay',/\bregular\b|\breg\b|\bsalary\b|base pay|\bhourly\b|holiday|vacation|\bpto\b|\bsick\b|\bhol\b|\bvac\b|paid time off/i]};
// Some stubs (Paylocity, Paycom) print the year's hours between this check and the year's pay. Without this, 936 hours reads as a $936 check.
const yearHours=t=>/current\s+ytd\s+hours?(?:\s*\/\s*units?)?\s+ytd|hours?(?:\s*\/\s*units?)?\s+ytd\s+(?:amount|earnings)?\s*$/im.test(t);
// Sorts each pay line into its own place: regular, overtime, bonus, commission, night pay, tips. Holiday and time off count as regular pay.
function readPay(text){
 const out={},n=x=>Number(x.replace(/,/g,'')),yh=yearHours(text);
 for(const line of String(text).split('\n')){
  if(/balance|accru|available|\btotal|\bgross|\bnet\b|\btax|deduct|withh|medicare|insur|pay period/i.test(line))continue;
  const nums=(line.match(/\d[\d,]*\.\d{2,4}/g)||[]).map(n);if(!nums.length)continue;
  const k=Object.keys(PAY).find(x=>PAY[x][1].test(line.replace(/[\d.,$]+/g,' ')));if(!k)continue;
  // rate × hours = this check. Otherwise the last two numbers are this check and the year so far.
  if(yh){if(nums.length<2)continue;const o=out[k]??={now:0,ytd:null};o.now=Math.round((o.now+(nums.length>2?nums[nums.length-3]:0))*100)/100;o.ytd=Math.round(((o.ytd||0)+nums[nums.length-1])*100)/100;continue;}
  let now,ytd=null;const i=nums.length>2?nums.findIndex((_,q)=>q+2<nums.length&&Math.abs(nums[q]*nums[q+1]-nums[q+2])<=Math.max(.06,nums[q+2]*.004)):-1;
  if(i>=0){now=nums[i+2];ytd=nums[i+3]??null;}else if(nums.length>1){now=nums[nums.length-2];ytd=nums[nums.length-1];if(ytd<now)now=0;}else now=nums[0];
  const o=out[k]??={now:0,ytd:null};o.now=Math.round((o.now+now)*100)/100;if(ytd!==null)o.ytd=Math.round(((o.ytd||0)+ytd)*100)/100;
 }
 return out;
}
// They said two years, but a past pay stub we read doesn't show it. The documents win.
const unseen=j=>j.vary?[]:Object.keys(j.mix||{}).filter(k=>j.mix[k]==='yes'&&j.got?.[k]&&[j.got1,j.got2].some(g=>g&&Object.keys(g).length&&!g[k]));
function job(j,Y){const gone=unseen(j);
 // Overtime, bonus and commission need two full years. When it's newer, changing-hours pay has it taken back out.
 const cut=(v,x)=>v===null?null:j.vary&&(j.ot==='no'||j.someNew)?Math.max(0,v-(num(x)||0)):v;
 const gross=num(j.gross),ytd=cut(num(j.vary?j.ytdAll||j.ytd:j.ytd),j.xy),f=FREQ[j.freq],m=monthsIn(j.to,j.start),w=[cut(num(j.w1),j.x1),num(j.w2)],how=[],notes=[];
 const base=gross!==null&&f?gross*f[1]/12:null,avg=ytd!==null&&m>=.5?ytd/m:null;let monthly=null;
 if(j.vary){
  if(avg!==null){
   let sum=ytd,mo=m;[Y,Y-1].forEach((y,i)=>{const n=fullYear(y,j.start);if(w[i]!==null&&n){sum+=w[i];mo+=n;}});
   const all=sum/mo;monthly=Math.min(all,avg);how.push(['Average over '+mo.toFixed(1)+' months',all],['This year by itself',avg]);
   if(avg<all*.98)notes.push('This year is lower, so we used this year.');
   if(w[0]===null)notes.push('Add your '+Y+' W-2. Changing hours need more history.');
  }else if(base!==null)notes.push('Hours change? Add the year-to-date pay and last day covered.');
 }else if(base!==null){
  monthly=base;how.push(['$'+gross.toLocaleString('en-US')+' × '+f[1]+' checks ÷ 12',base]);
  if(avg!==null){how.push(['Your year-to-date average',avg]);if(avg<base*.95){monthly=avg;notes.push('Your year-to-date is lower than your check, so we used the lower number. Tell us if you missed work or started late.');}}
 }
 let extra=0;const x=[num(j.xy),num(j.x1),num(j.x2)];
 if(j.ot==='no'||j.someNew)notes.push('Your newer extra pay isn’t counted yet. It takes two full years.');
 if(!j.vary&&j.ot==='yes'){
  if(x[0]!==null&&x[1]&&x[2]&&m>=.5){const now=x[0]/m,all=(x[0]+x[1]+x[2])/(m+24),down=now<x[1]/12*.8;extra=down?Math.min(now,all):all;how.push([down?'Extra pay, this year only (it dropped)':'Extra pay, averaged',extra]);}
  else notes.push('Your extra pay isn’t counted until we have this year and both past years.');
 }
 // Extra pay we can't count yet is still shown, so a lender can look at it.
 const review=Object.entries(j.mix||{}).filter(([k,v])=>v==='no'||gone.includes(k)||(v==='yes'&&!j.vary&&!extra)).map(([k,v])=>{const y=num(j.got?.[k]?.ytd);return {name:PAY[k][0]+(v==='no'?', less than 2 years':gone.includes(k)?', not on past pay stubs':', need past years'),amount:y!==null&&m>=.5?y/m:null,counts:false};});
 // The same total, one line for each kind of pay. Each line names the document that would prove it: a current pay stub for pay today, and a W-2, last pay stub or IRS wage transcript for each past year.
 const has=k=>!!j.files?.[k]?.length,stub=Object.keys(j.files||{}).some(k=>/^pay/.test(k)&&has(k)),split=[];
 if(monthly!==null){split.push({name:'Regular pay',amount:monthly,need:stub?'':'Needs current pay stub'});
  if(extra){const ks=Object.keys(j.mix||{}).filter(k=>j.mix[k]==='yes'&&!gone.includes(k)),t=ks.map(k=>[j.got,j.got1,j.got2].map(g=>num(g?.[k]?.ytd)||0)),same=x.every((v,i)=>Math.abs(t.reduce((n,l)=>n+l[i],0)-v)<1),yrs=[[Y,'1'],[Y-1,'2']].filter(([,i])=>!has('e'+i)&&!has('w'+i)).map(l=>l[0]),need=yrs.length?'Needs '+yrs.join(' and ')+' W-2'+(yrs.length>1?'s':''):stub?'':'Needs current pay stub',sum=l=>extra<(x[0]+x[1]+x[2])/(m+24)-.01?l[0]:l[0]+l[1]+l[2],all=t.reduce((n,l)=>n+sum(l),0);
   if(ks.length>1&&same&&all>0)ks.forEach((k,i)=>{if(sum(t[i]))split.push({name:PAY[k][0],amount:extra*sum(t[i])/all,need});});
   else{const n=ks.map((k,i)=>i?PAY[k][0].toLowerCase():PAY[k][0]);split.push({name:n.length>1?n.slice(0,-1).join(', ')+' and '+n[n.length-1]:n[0]||'Extra pay',amount:extra,need});}}}
 return {monthly:monthly===null?null:monthly+extra,base:monthly,extra,how,notes,review,split};
}
const year=t=>{const p=num(t.profit);return p===null?null:p+['dep','home','amort'].reduce((n,k)=>n+Math.max(0,num(t[k])||0),0)-Math.max(0,num(t.meals)||0)-Math.max(0,num(t.once)||0);};
function self(s,Y){
 const how=[],notes=[];
 if(s.file==='k1')return {monthly:null,how,notes:['A partnership or corporation needs the business return too. Your lender works this one out.'],aside:true};
 const a=year(s.y1),b=year(s.y2);let monthly=null;
 if(a!==null){
  how.push([Y+' after write-offs are added back',a/12]);if(b!==null)how.push([Y-1+' after write-offs are added back',b/12]);
  monthly=b===null||a<b?a/12:(a+b)/24;
  if(b===null)notes.push('One year so far. Most lenders want two, so add '+(Y-1)+'.');
  else if(a<b)notes.push(b>0&&a<b*.8?'Income dropped more than 20%. We used the newer year, and a lender will take a closer look.':'The newer year is lower, so we used that year.');
  else how.push(['Average of both years',monthly]);
  if(monthly<0)notes.push('This business shows a loss. Lenders take a loss off your other income.');
 }
 const total=num(s.bank),pc=(v,d)=>{const x=num(v);return Math.min(100,Math.max(0,x===null?d:x))/100;},bank=total===null?null:total/12*(s.acct==='business'?(1-pc(s.costs,50))*pc(s.own,100):1);
 if(bank!==null)how.push(['12 months of deposits'+(s.acct==='business'?', after business costs':''),bank]);
 const use=s.use==='bank'&&bank!==null?'bank':monthly!==null?'tax':bank!==null?'bank':'';
 if(use==='bank')notes.push('Only some programs count bank deposits.');
 return {monthly:use==='bank'?bank:monthly,how,notes,tax:monthly,bank,use};
}
// yes: usually counts with its document. ask: counts when it keeps coming 3 more years. lender: shown, never added in.
const OTHER=[
 ['Retirement',[['ss','Social Security','Award letter','yes'],['pension','Pension','Award letter or statement','yes'],['milret','Military retirement','Retirement pay statement','yes'],['ira','401(k) or IRA withdrawals','Account statement','ask'],['surv','Survivor benefits','Award letter','ask']]],
 ['Disability',[['va','VA disability','VA award letter','yes'],['ssdi','SSDI or SSI','Award letter','yes'],['ltd','Private long-term disability','Policy or benefit letter','ask'],['wc','Workers’ comp','Award letter and return-to-work date','lender']]],
 ['Military',[['bah','Housing and food pay (BAH, BAS)','Leave and Earnings Statement','ask'],['guard','Guard or Reserve pay','Leave and Earnings Statement','lender']]],
 ['Family',[['child','Child support','Court order and 6 months of payments','ask'],['alimony','Alimony','Court order and 6 months of payments','ask'],['foster','Foster care','Letter from the agency','lender']]],
 ['Property and investments',[['rent','Rental income','Lease and tax return','lender'],['div','Interest and dividends','Tax returns and account statement','lender'],['trust','Trust','Trust documents','ask'],['roy','Royalties','Tax returns and contract','lender'],['note','Loan someone is paying you back','The signed note','lender']]],
 ['Assistance',[['unemp','Unemployment','Tax returns and benefit letter','lender'],['pub','Public assistance','Benefit letter','ask'],['sec8','Housing voucher','Voucher letter','lender']]],
 ['Not listed',[['else','Something else','Any document that shows it','lender']]]];
const KIND=Object.fromEntries(OTHER.flatMap(g=>g[1]).map(k=>[k[0],k]));
function other(o){const k=KIND[o.k],a=num(o.amt);return {amount:a,counts:a!==null&&(k[3]==='yes'||(k[3]==='ask'&&o.cont==='yes'))};}
function person(p,Y){
 const jobs=p.types.w2?p.jobs.map(j=>job(j.ended?{...j,gross:'',ytd:'',ytdAll:'',mix:{},got:{},vary:false}:j,Y)):[],s=p.types.self?self(p.self,Y):null,o=p.types.other?p.other.map(x=>({...x,...other(x)})):[];
 const add=l=>l.reduce((n,x)=>n+(x||0),0),w2=add(jobs.map(j=>j.monthly)),self1=s?.monthly||0,oth=add(o.filter(x=>x.counts).map(x=>x.amount));
 return {jobs,self:s,other:o,w2,self1,oth,total:w2+self1+oth,aside:[...jobs.flatMap(j=>j.review),...o.filter(x=>x.amount!==null&&!x.counts)]};
}
// One debt from the credit report. A charge card that has to be paid in full each month is left out. A $0 payment uses the share of the balance a lender uses.
function debt(d){const p=Math.max(0,num(d.pay)||0),b=Math.max(0,num(d.bal)||0);if(d.off||(d.k==='card'&&d.full==='charge'))return 0;return p||(d.k==='student'?b*.005:d.k==='card'?b*.05:0);}
// Loans with 10 payments or less can be left out, but only when all of them together are 5% of monthly income or less. A lease always counts.
const short=d=>!d.off&&d.left==='ten';
function shortOut(income,debts){const t=debts.filter(short).reduce((n,d)=>n+debt(d),0);return t>0&&income>0&&t<=income*.05;}
function dti(income,debts,house,support){const skip=shortOut(income,debts),d=debts.reduce((n,x)=>n+(skip&&short(x)?0:debt(x)),0)+Math.max(0,num(support)||0),h=Math.max(0,num(house)||0);return {debts:d,house:h,out:d+h,left:income-d-h,skip,pct:income>0?(d+h)/income*100:null};}
// A starting idea of a house payment: 3.5% down, 30 years, FHA mortgage insurance, and a Florida guess for taxes and home insurance.
const HOME={rate:7.25,down:.035,upfront:.0175,mi:.0055,tax:.011,ins:.015};
function perDollar(h=HOME){const r=h.rate/1200,loan=1-h.down;return loan*(1+h.upfront)*r/(1-(1+r)**-360)+(loan*h.mi+h.tax+h.ins)/12;}
const payment=price=>(num(price)||0)*perDollar();
// Home prices where the debt-to-income lands on 36% and 45%.
function range(income,debts){return [.36,.45].map(p=>Math.max(0,Math.floor((income*p-debts)/perDollar()/5000)*5000));}
// Reads the words in a pay stub, W-2 or Schedule C PDF. Anything unclear is left for the person to type.
function iso(t){const m=/(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/.exec(t);if(!m)return'';const y=m[3].length===2?'20'+m[3]:m[3];return +m[1]<13&&+m[2]<32?y+'-'+m[1].padStart(2,'0')+'-'+m[2].padStart(2,'0'):'';}
function readStub(text){
 const t=text.replace(/\s+/g,' '),D='(\\d{1,2}[/-]\\d{1,2}[/-]\\d{2,4})',out={from:'',to:'',gross:'',ytd:''};
 const span=new RegExp('(?:pay )?period[^0-9]{0,30}'+D+'\\s*(?:-|–|to|through|thru)\\s*'+D,'i').exec(t);
 if(span){out.from=iso(span[1]);out.to=iso(span[2]);}else{const a=new RegExp('period (?:begin(?:ning)?|start)[^0-9]{0,20}'+D,'i').exec(t),b=new RegExp('period end(?:ing)?[^0-9]{0,20}'+D,'i').exec(t);out.from=a?iso(a[1]):'';out.to=b?iso(b[1]):'';}
 const row=w=>{const m=new RegExp('\\b(?:'+w+')\\b[^0-9$]{0,25}((?:\\$?\\s?[\\d,]+\\.\\d{2,4}\\s*){1,5})','i').exec(t);return m?m[1].match(/[\d,]+\.\d{2,4}/g).map(x=>x.replace(/,/g,'')):[];};
 const r=row('regular(?: pay| earnings)?|salary'),g=row('gross(?: pay| earnings| wages)?|total earnings');
 if(yearHours(text)){if(r.length>2)out.gross=r[r.length-3];else if(g.length)out.gross=g[0];}else if(r.length>=2)out.gross=r[r.length-2];else if(g.length)out.gross=g[0];
 if(g.length>=2)out.ytd=g[g.length-1];else if(r.length>=2)out.ytd=r[r.length-1];
 // A check for a day or two is a payback or a correction, not their regular pay.
 const a=day(out.from),b=day(out.to);if(a&&b&&gap(a,b)<3)out.side=true;
 return out;
}
// Box 5. Many W-2s print all the labels first and the amounts after, so look a little further when it isn't right next to its label.
const readW2=t=>{const s=t.replace(/\s+/g,' ');return (/medicare wages(?: and tips)?[^0-9]{0,40}([\d,]+\.\d\d)/i.exec(s)||/medicare wages(?:,? (?:and )?tips)?.{0,200}?(?<![\d.-])(\d{1,3}(?:,\d{3})+\.\d\d|\d{3,7}\.\d\d)(?!\d)/i.exec(s)||[])[1]||'';};
const readC=t=>{const s=t.replace(/\s+/g,' '),p=/net profit or \(loss\).{0,260}?\b31\s+(\(?-?[\d,]{3,}\)?)/i.exec(s),d=/depreciation and section 179.{0,160}?\b13\s+([\d,]{3,})/i.exec(s);return {profit:p?p[1]:'',dep:d?d[1]:''};};
return {num,unseen,readPay,PAY,history,frequency,monthsIn,job,self,other,person,debt,shortOut,dti,payment,range,HOME,readStub,readW2,readC,FREQ,OTHER,KIND};
})();
export default Income;
