// تحقق لحظي من اسم المستخدم أثناء الكتابة: بلا تأخير إطلاقًا،
// وردّ أي كتابة قديمة يُهمل حتى لا يطغى على الأحدث.
var usernameInput=document.getElementById('username');
var usernameStatus=document.getElementById('username-status');
var signupBtn=document.getElementById('signup-submit');
var usernameState='empty', usernameTimer=null, usernameSeq=0, usernameAbort=null;
var RESERVED_USERNAMES=['www','api','admin','login','signup','pricing','overview','orders','support','korvex','cod-orders-platform'];
function setUsernameStatus(state,message){
  usernameState=state;
  usernameStatus.textContent=message||'';
  usernameStatus.className='username-status'+(state==='available'?' is-available':state==='taken'?' is-taken':state==='invalid'?' is-invalid':state==='unknown'?' is-unknown':'');
  usernameInput.classList.toggle('is-available',state==='available');
  usernameInput.classList.toggle('is-taken',state==='taken');
  usernameInput.classList.toggle('is-invalid',state==='invalid');
  usernameInput.classList.toggle('is-unknown',state==='unknown');
  if(state==='taken'||state==='invalid') usernameInput.setAttribute('aria-invalid','true');
  else usernameInput.removeAttribute('aria-invalid');
  signupBtn.disabled=(state==='checking'||state==='taken'||state==='invalid');
}
function checkUsernameNow(retryCount){
  retryCount=Number(retryCount)||0;
  var username=usernameInput.value.trim().toLowerCase();
  var seq=++usernameSeq;
  if(usernameAbort) usernameAbort.abort();
  if(!username){ setUsernameStatus('empty',''); return; }
  if(!/^[a-z0-9][a-z0-9-]{2,29}$/.test(username)||RESERVED_USERNAMES.indexOf(username)!==-1){
    setUsernameStatus('invalid','✕ اسم المستخدم بالإنجليزية الصغيرة وأرقام وشرطة فقط، 3 إلى 30 حرفًا');
    return;
  }
  setUsernameStatus('checking','جارٍ التحقق من اسم المستخدم…');
  usernameAbort=('AbortController' in window)?new AbortController():null;
  fetch('/api/signup/username-check?username='+encodeURIComponent(username),{
    credentials:'same-origin',headers:{'Accept':'application/json'},
    signal:usernameAbort?usernameAbort.signal:undefined
  }).then(function(res){ return res.json().catch(function(){return {};}).then(function(data){ return {ok:res.ok,data:data}; }); })
  .then(function(result){
    if(seq!==usernameSeq) return; // كتب بعدها: هذا الرد قديم
    if(!result.ok) throw new Error(result.data.error||'تعذر التحقق');
    if(result.data.status==='available'){
      setUsernameStatus('available','✓ اسم المستخدم متاح — رابطك الشخصي: ');
      var personalLink=document.createElement('bdi');
      personalLink.dir='ltr';
      personalLink.textContent='/'+username+'/overview';
      usernameStatus.appendChild(personalLink);
    }else if(result.data.status==='taken'){
      setUsernameStatus('taken','✕ '+(result.data.message||'اسم المستخدم موجود مسبقًا، اختر اسمًا آخر'));
    }else if(result.data.status==='unknown'){
      // الشرطات صيغة صالحة؛ تعذر مزامنة الفحص لحظيًا لا يجعلها
      // غير صالحة ولا يقفل التسجيل، والخادم يحسم نهائيًا عند الإرسال.
      setUsernameStatus('unknown','تعذر التحقق الآن، سيتحقق النظام عند التسجيل');
      if(retryCount<2) setTimeout(function(){
        if(usernameInput.value.trim().toLowerCase()===username&&usernameState==='unknown')
          checkUsernameNow(retryCount+1);
      },800);
    }else{
      setUsernameStatus('invalid','✕ '+(result.data.message||'اسم المستخدم غير صالح'));
    }
  }).catch(function(error){
    if(seq!==usernameSeq||error.name==='AbortError') return;
    // تعذر الفحص اللحظي لا يقفل التسجيل: الخادم يتحقق نهائيًا عند الإرسال
    setUsernameStatus('unknown','تعذر التحقق الآن، سيتحقق النظام عند التسجيل');
    if(retryCount<2) setTimeout(function(){
      if(usernameInput.value.trim().toLowerCase()===username&&usernameState==='unknown')
        checkUsernameNow(retryCount+1);
    },800);
  });
}
// بلا أي تأخير: الفحص ينطلق مع كل حرف فورًا، والطلب السابق يُلغى
usernameInput.addEventListener('input',function(){checkUsernameNow(0);});
if(usernameInput.value.trim()) checkUsernameNow();
// الباقة والمدة القادمتان من صفحة الأسعار لا تضيعان: تظهران هنا
// وتُرسلان مع التسجيل.
var signupParams=new URLSearchParams(location.search);
var chosenPlan=(signupParams.get('plan')||'').trim();
var chosenDuration=(signupParams.get('duration')||'').trim();
if(chosenPlan||chosenDuration){
  var planNote=document.getElementById('plan-note');
  planNote.textContent='اختيارك: '+(chosenPlan?'باقة '+chosenPlan:'')+(chosenPlan&&chosenDuration?' — ':'')+(chosenDuration?'لمدة '+chosenDuration:'');
  planNote.hidden=false;
}
function showSignupError(message,fieldId){
  // الخطأ يظهر بوضوح داخل النموذج نفسه ولا يُغلق ولا تضيع البيانات
  var err=document.getElementById('signup-error');
  err.textContent=message; err.hidden=false; err.dataset.field=fieldId||'';
  err.scrollIntoView({block:'nearest'});
  ['full-name','phone','username','password'].forEach(function(id){
    var el=document.getElementById(id);
    if(id===fieldId){el.classList.add('is-invalid');el.setAttribute('aria-invalid','true');}
    else{el.classList.remove('is-invalid');el.removeAttribute('aria-invalid');}
  });
  if(fieldId) document.getElementById(fieldId).focus({preventScroll:true});
}
// أي كتابة في الحقل الخاطئ تمسح خطأه القديم وإطاره فورًا، فلا
// يبقى «أدخل الاسم الكامل» ظاهرًا بعد إدخاله فعلًا.
['full-name','phone','username','password'].forEach(function(id){
  document.getElementById(id).addEventListener('input',function(){
    var el=document.getElementById(id);
    if(id!=='username'||usernameState!=='taken'&&usernameState!=='invalid'){
      el.classList.remove('is-invalid');
      el.removeAttribute('aria-invalid');
    }
    var err=document.getElementById('signup-error');
    if(!err.hidden&&err.dataset.field===id){err.hidden=true;err.textContent='';err.dataset.field='';}
  });
});
document.getElementById('signup-form').addEventListener('submit', async function(e){
  e.preventDefault();
  var btn=signupBtn;
  var err=document.getElementById('signup-error');
  if(btn.disabled) return;
  var fullName=document.getElementById('full-name').value.trim();
  var phone=document.getElementById('phone').value.trim();
  var username=document.getElementById('username').value.trim().toLowerCase();
  var password=document.getElementById('password').value;
  if(fullName.length<2) return showSignupError('أدخل الاسم الكامل','full-name');
  if(phone.replace(/\D/g,'').length<8) return showSignupError('أدخل رقم هاتف صحيحًا','phone');
  if(!username) return showSignupError('أدخل اسم المستخدم','username');
  if(password.length<10||!/[A-Za-z\u0600-\u06FF]/.test(password)||!/\d/.test(password))
    return showSignupError('كلمة المرور 10 أحرف على الأقل وفيها حرف ورقم','password');
  err.hidden=true; btn.disabled=true; btn.textContent='جارٍ إنشاء حسابك…';
  try{
    var res=await fetch('/api/signup',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({
      fullName:fullName, phone:phone, username:username, password:password,
      plan:chosenPlan||undefined, duration:chosenDuration||undefined
    })});
    var data=await res.json().catch(function(){return {}});
    if(!res.ok) throw new Error(data.error||'تعذر إنشاء الحساب');
    // الرابط الفرعي لا يُعرض كرابط عامل: المسار /username/overview
    // هو العامل، والفرعي وحده إن فعّله الخادم صراحة.
    var personalPath='/'+username+'/overview';
    btn.textContent='تم التسجيل، رابطك الشخصي: ';
    var personalPathEl=document.createElement('bdi');
    personalPathEl.dir='ltr'; personalPathEl.textContent=personalPath;
    btn.appendChild(personalPathEl);
    location.href=(data.user&&data.user.personalUrlActive&&data.user.personalUrl)?data.user.personalUrl:personalPath;
  }catch(error){
    var msg=error.message||'تعذر إنشاء الحساب';
    var field=/كلمة المرور/.test(msg)?'password':/اسم المستخدم/.test(msg)?'username':/الاسم/.test(msg)?'full-name':/الهاتف/.test(msg)?'phone':'';
    showSignupError(msg,field);
    btn.textContent='التسجيل والدخول';
    btn.disabled=(usernameState==='checking'||usernameState==='taken'||usernameState==='invalid');
  }
});
