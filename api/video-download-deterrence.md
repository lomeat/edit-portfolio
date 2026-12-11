# Ограничения простого сохранения видео

11 декабря 2026; React19/Vite6. Источник реализации: ReelsFeed.tsx/feed.css.

В основной ленте video не принимает pointer events, controls выключены,
controlsList запрашивает nodownload/noremoteplayback, PiP и remote playback
отключены. Контейнер отменяет contextmenu и dragstart, touch-callout:none
подавляет системный callout в поддерживающих браузерах. События тапа и свайпа
по-прежнему всплывают от контейнера, пути Web Audio и кеша не меняются.
Ограничения scoped .feed, обычный плеер /admin сохраняется.

Документированное доказательство: [MDN video](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/video)
описывает controlsList как настройку стандартных controls, а не защиту файла;
[MDN disablePictureInPicture](https://developer.mozilla.org/en-US/docs/Web/API/HTMLVideoElement/disablePictureInPicture)
отмечает возможность игнорирования настройки пользователем браузера.
Не выдавать эти hints за DRM. Публичный MP4 и IndexedDB-кеш доступны
технически подготовленному посетителю. Не блокировать DevTools и клавиатуру.

Проверки build/test выполняются в плане. Реальные мобильные меню,
воспроизведение и жесты в этой задаче через браузер не проверялись.
