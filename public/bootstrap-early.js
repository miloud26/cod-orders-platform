try{document.getElementById('page-title').textContent=document.documentElement.dataset.routeTitle||''}catch(e){}
try{delete localStorage.sessionToken}catch(e){}
try{if(location.pathname!=='/login'){window.__dorviloBootstrap=fetch('/api/bootstrap',{credentials:'same-origin'}).then(function(r){return r.json().then(function(d){if(!r.ok)throw Object.assign(new Error(d.error||'تعذر التحميل'),{status:r.status});return d})})}}catch(e){}
