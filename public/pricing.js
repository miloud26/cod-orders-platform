(function(){
  var duration='12 شهرًا';
  function refresh(){
    document.querySelectorAll('.plan-cta').forEach(function(a){
      // الباقة والمدة لا تضيعان: تنتقلان لصفحة التسجيل وتظهران تحت
      // كل باقة فور تبديل المدة.
      a.href='/signup?plan='+encodeURIComponent(a.dataset.plan)+'&duration='+encodeURIComponent(duration);
      var note=a.closest('.plan').querySelector('.price-note');
      if(note) note.textContent='باقة '+a.dataset.plan+' لمدة '+duration+' — السعر يُؤكد عبر الواتساب';
    });
  }
  document.querySelectorAll('.duration button').forEach(function(btn){
    btn.addEventListener('click',function(){
      document.querySelectorAll('.duration button').forEach(function(b){b.classList.remove('on');b.setAttribute('aria-pressed','false')});
      btn.classList.add('on'); btn.setAttribute('aria-pressed','true'); duration=btn.dataset.duration; refresh();
    });
  });
  refresh();
})();
