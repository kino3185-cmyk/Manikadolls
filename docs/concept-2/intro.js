(function () {
  'use strict';

  window.introReady = true;

  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function dropPresets() {
    var nodes = document.querySelectorAll('[data-aos]');
    for (var i = 0; i < nodes.length; i++) nodes[i].removeAttribute('data-aos');
  }

  // Вуали выходят последними: даём основному появлению доиграть.
  // Самая длинная его дорожка — наезд снимка, 2200 мс
  function cueVeils() {
    window.setTimeout(function () {
      window.veilsCue = true;
      document.dispatchEvent(new Event('intro:cue'));
    }, 2000);
  }

  function boot() {
    cueVeils();
    window.AOS.init({
      once: true,
      duration: 900,
      easing: 'ease-out-cubic',
      offset: 60,
      // Слои снимка обязаны стартовать в одном кадре: разъедутся хоть на шаг —
      // вырезанный передний план поедет по фону и куклы задвоятся
      startEvent: 'DOMContentLoaded'
    });
  }

  // Ждём двух условий сразу: снимок дошёл и на страницу смотрят.
  // Библиотека стартует по DOMContentLoaded — это полсекунды, когда разобрана
  // разметка, но кадра ещё нет. Анимация отыгрывала по пустому экрану, а фото
  // приезжало секундой позже уже в готовом виде: со стороны — просто картинка
  function whenReady(run) {
    var waiting = 2;
    var done = false;

    function fire() {
      if (done) return;
      done = true;
      run();
    }

    function step() {
      if (--waiting === 0) fire();
    }

    // Страховка: битый или бесконечно висящий файл не должен держать экран пустым
    window.setTimeout(fire, 6000);

    var shots = [document.querySelector('.hero__bg img'), document.querySelector('.hero__fg img')];
    var pending = 0;

    shots.forEach(function (img) {
      if (!img || img.complete) return;
      pending++;
      var mark = function () {
        if (--pending === 0) step();
      };
      img.addEventListener('load', mark, { once: true });
      img.addEventListener('error', mark, { once: true });
    });

    if (!pending) step();

    if (document.hidden) {
      document.addEventListener('visibilitychange', function onShow() {
        if (document.hidden) return;
        document.removeEventListener('visibilitychange', onShow);
        step();
      });
    } else {
      step();
    }
  }

  if (reduced || !window.AOS) {
    dropPresets();
    window.veilsCue = true;
    document.dispatchEvent(new Event('intro:cue'));
  } else {
    whenReady(boot);
  }

  // Параллакс по курсору: сцена отзывается на мышь, будто камера чуть
  // поворачивается и заглядывает за края кадра
  if (reduced || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;

  var hero = document.querySelector('.hero');
  var photo = [document.querySelector('.hero__bg'), document.querySelector('.hero__fg')];
  var wordmark = document.querySelector('.wordmark');
  if (!hero || !wordmark || !photo[0] || !photo[1]) return;

  var to = { x: 0, y: 0 };
  var at = { x: 0, y: 0 };
  var running = false;

  function paint() {
    at.x += (to.x - at.x) * 0.08;
    at.y += (to.y - at.y) * 0.08;

    // Обоим слоям снимка отдаём одну и ту же строку трансформации
    var t = 'translate3d(' + (-at.x * 26).toFixed(2) + 'px, ' + (-at.y * 13).toFixed(2) + 'px, 0)' +
            ' rotateY(' + (at.x * 1.7).toFixed(3) + 'deg) rotateX(' + (-at.y * 1.0).toFixed(3) + 'deg)';
    photo[0].style.transform = t;
    photo[1].style.transform = t;

    // Надпись уезжает навстречу снимку: слои фона и выреза обязаны двигаться
    // синхронно, поэтому единственный способ дать заметную глубину —
    // развести надпись и сцену в разные стороны. Взаимный сдвиг 75px вместо 15
    wordmark.style.transform = 'translate3d(' + (at.x * 30).toFixed(2) + 'px, ' +
                               (at.y * 18).toFixed(2) + 'px, 0)';

    var settled = Math.abs(to.x - at.x) < 0.001 && Math.abs(to.y - at.y) < 0.001;
    if (settled && !to.x && !to.y) {
      running = false;
      return;
    }
    requestAnimationFrame(paint);
  }

  function start() {
    if (running) return;
    running = true;
    requestAnimationFrame(paint);
  }

  hero.addEventListener('mousemove', function (e) {
    var box = hero.getBoundingClientRect();
    to.x = (e.clientX - box.left) / box.width * 2 - 1;
    to.y = (e.clientY - box.top) / box.height * 2 - 1;
    start();
  });

  hero.addEventListener('mouseleave', function () {
    to.x = 0;
    to.y = 0;
    start();
  });
})();
