/* يملأ هيكل المسار أثناء تحليل الصفحة، قبل أول رسم وقبل app.js. */
(function(){try{
  var view=document.documentElement.dataset.route||'overview';
  var title=document.documentElement.dataset.routeTitle||'KORVEX';
  document.getElementById('boot-title').textContent=title;
  document.getElementById('boot').setAttribute('aria-label','جارٍ تحميل '+title);
  var skeleton=document.getElementById('boot-skeleton');
  if(view==='login'){
    /* لا هيكل ولا رسومات قبل تحميل login؛ تظهر صفحتها المستقلة وحدها */
    document.getElementById('boot').remove();
  }else if(view==='orders'){
    skeleton.className='boot-skeleton orders-skeleton';
    skeleton.innerHTML='<div class="boot-block boot-filters"></div><div class="boot-block boot-status"></div><div class="boot-block boot-table"></div>';
  }else{
    skeleton.innerHTML='<div class="boot-cards"><div class="boot-block boot-card"></div><div class="boot-block boot-card"></div><div class="boot-block boot-card"></div></div><div class="boot-block boot-wide"></div><div class="boot-block boot-table"></div>';
  }
  var pageTitle=document.getElementById('page-title');
  if(pageTitle)pageTitle.textContent=title;
}catch(e){}})();
