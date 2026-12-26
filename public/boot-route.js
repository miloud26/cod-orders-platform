/* المسار والعنوان قبل أول رسم: /orders طلبيات فورًا، لا نظرة عامة. */
(function(){try{
  if(/^#\//.test(location.hash))history.replaceState({},'',location.hash.slice(1));
  var parts=location.pathname.replace(/^\//,'').split('/');
  var routes=['login','overview','orders','search','earnings','products','shipments','fees','inventory','payouts','channels','apps','members','subscriptions','settings'];
  var tenantPrefix=parts[0]&&routes.indexOf(parts[0])<0&&parts[0]!=='product'&&(routes.indexOf(parts[1])>=0||parts[1]==='product')?1:0;
  var routeParts=parts.slice(tenantPrefix);
  var view=routeParts[0]==='product'&&routeParts[1]?'product':routes.indexOf(routeParts[0])>=0?routeParts[0]:'overview';
  var titles={login:'تسجيل الدخول',overview:'نظرة عامة',orders:'الطلبيات',search:'البحث',earnings:'أرباحي',product:decodeURIComponent(routeParts.slice(1).join('/')||'منتج'),products:'المنتجات',shipments:'الطلبات والتتبع',fees:'أسعار الشحن',inventory:'المخزون',payouts:'معاملات مالية',channels:'قنوات البيع',apps:'الإعلانات',members:'الأعضاء والعمال',subscriptions:'الاشتراكات',settings:'الإعدادات'};
  document.documentElement.dataset.route=view;
  document.documentElement.dataset.routeTitle=titles[view]||'KORVEX';
  document.title=(titles[view]||'KORVEX')+' — لوحة تحكم البزنس';
  var bootDark=localStorage.theme==='dark';
  if(!bootDark){for(var i=0;i<localStorage.length;i++){var k=localStorage.key(i);if(k&&k.indexOf('adminTheme:')===0&&localStorage.getItem(k)==='dark'){bootDark=true;break}}}
  if(bootDark){document.documentElement.classList.add('boot-dark');
    /* الشعار الليلي الجديد وحده لثيم dark، يُطلب قبل أول رسم؛
       النهاري القديم في brand.css يبقى لثيم النهار حرفيًا. */
    var bd=document.createElement('link');bd.rel='stylesheet';bd.href='/brand-dark.css?v=1';document.head.appendChild(bd);}
}catch(e){document.documentElement.dataset.route='overview';}})();
