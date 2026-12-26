/* دخول فوري قبل app.js: بطاقتا login ظاهرتان وقابلتان للضغط والإرسال
   مع أول رسم. إن وصل app.js أولًا تولّى هو الإرسال كما كان حرفيًا. */
(function(){try{
  if(location.pathname!=='/login')return;
  var auth=document.getElementById('auth'),form=document.getElementById('auth-form');
  if(!auth||!form)return;
  auth.hidden=false;
  function clearAuthError(){
    var err=document.getElementById('auth-error');
    err.textContent='';err.hidden=true;
    ['auth-full-name','auth-username','auth-password'].forEach(function(id){
      document.getElementById(id).removeAttribute('aria-invalid');
    });
  }
  ['auth-full-name','auth-username','auth-password'].forEach(function(id){
    document.getElementById(id).addEventListener('input',clearAuthError);
  });
  function pick(role){
    var changed=window.__korvexAuthRole&&window.__korvexAuthRole!==role;
    window.__korvexAuthRole=role;
    try{localStorage.authRoleChoice=role}catch(e){}
    document.querySelectorAll('[data-auth-role]').forEach(function(c){
      var on=c.dataset.authRole===role;
      c.classList.toggle('selected',on);c.setAttribute('aria-pressed',on?'true':'false');
    });
    if(changed){
      document.getElementById('auth-username').value='';
      document.getElementById('auth-password').value='';
      clearAuthError();
    }
    document.getElementById('auth-subtitle').textContent=role==='owner'
      ?'الدخول كصاحب بزنس — أدخل معلومات حسابك':'الدخول كعامل — أدخل معلومات حسابك';
    document.title=(role==='owner'?'الدخول كصاحب بزنس':'الدخول كعامل')+' — KORVEX';
    form.hidden=false;
    document.getElementById('auth-username').focus({preventScroll:true});
  }
  document.querySelectorAll('[data-auth-role]').forEach(function(c){
    c.addEventListener('click',function(){pick(c.dataset.authRole)});
  });
  form.addEventListener('submit',function(e){
    if(window.__korvexAppReady)return; /* app.js جاهز: معالجه وحده */
    e.preventDefault();e.stopImmediatePropagation();
    var btn=document.getElementById('auth-submit'),err=document.getElementById('auth-error');
    if(btn.disabled)return;
    clearAuthError();
    var usernameInput=document.getElementById('auth-username');
    var passwordInput=document.getElementById('auth-password');
    var invalid=!usernameInput.value.trim()?[usernameInput,'أدخل اسم المستخدم']
      :!passwordInput.value?[passwordInput,'أدخل كلمة المرور']:null;
    if(invalid){
      err.textContent=invalid[1];err.hidden=false;
      invalid[0].setAttribute('aria-invalid','true');
      invalid[0].focus({preventScroll:true});
      return;
    }
    btn.disabled=true;btn.textContent='جارٍ تسجيل الدخول…';err.hidden=true;
    fetch('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({username:document.getElementById('auth-username').value.trim(),
        password:document.getElementById('auth-password').value,
        roleIntent:window.__korvexAuthRole==='owner'?'owner':'worker'})})
      .then(function(r){return r.json().then(function(d){if(!r.ok)throw new Error(d.error||'تعذر تسجيل الدخول');return d})})
      .then(function(d){
        btn.textContent='تم الدخول، جارٍ تحميل اللوحة…';
        var personalPath=d.user&&typeof d.user.personalPath==='string'?d.user.personalPath.replace(/\/+$/,''):'';
        location.replace(personalPath+(d.user&&d.user.role==='confirmation'?'/orders':'/overview'));
      })
      .catch(function(ex){
        err.textContent=ex.message;err.hidden=false;
        document.getElementById('auth-password').value='';
        document.getElementById('auth-password').focus({preventScroll:true});
        btn.disabled=false;btn.textContent='دخول';
      });
  });
}catch(e){}})();
