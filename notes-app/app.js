'use strict';

/*
 * Умные заметки с тегами.
 * Весь код завёрнут в IIFE, чтобы не засорять глобальную область видимости.
 */
(function () {
  var NOTES_KEY = 'smart-notes:v1';
  var THEME_KEY = 'smart-notes:theme';
  var SEARCH_DEBOUNCE_MS = 180;

  var dateFormatter = new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });

  var state = {
    notes: [],
    activeTag: null,
    query: '',
    editingId: null
  };

  var dom = {};

  /* ---------- DOM ---------- */

  function cacheDom() {
    dom.form = document.getElementById('note-form');
    dom.formHeading = document.getElementById('form-heading');
    dom.titleInput = document.getElementById('note-title');
    dom.bodyInput = document.getElementById('note-body');
    dom.tagsInput = document.getElementById('note-tags');
    dom.submitBtn = document.getElementById('submit-btn');
    dom.cancelBtn = document.getElementById('cancel-btn');
    dom.formError = document.getElementById('form-error');
    dom.searchInput = document.getElementById('search-input');
    dom.clearSearch = document.getElementById('clear-search');
    dom.tagCloud = document.getElementById('tag-cloud');
    dom.tagAll = document.getElementById('tag-all');
    dom.counter = document.getElementById('counter');
    dom.notesGrid = document.getElementById('notes-grid');
    dom.themeToggle = document.getElementById('theme-toggle');
    dom.toastContainer = document.getElementById('toast-container');
  }

  /* ---------- Утилиты ---------- */

  function idExists(id) {
    return state.notes.some(function (note) {
      return note.id === id;
    });
  }

  function createId() {
    var base;

    try {
      base = window.crypto && typeof window.crypto.randomUUID === 'function'
        ? window.crypto.randomUUID()
        : '';
    } catch (e) {
      base = '';
    }

    if (!base) {
      base = 'note-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
    }

    // Даже случайный id проверяем на коллизию с уже загруженными заметками.
    var id = base;
    var suffix = 1;
    while (idExists(id)) {
      id = base + '-' + suffix;
      suffix++;
    }

    return id;
  }

  // Теги: разбиваем по запятой, обрезаем пробелы, приводим к нижнему
  // регистру, убираем пустые значения и дубликаты.
  function normalizeTags(value) {
    var seen = Object.create(null);
    var result = [];

    String(value).split(',').forEach(function (part) {
      var tag = part.trim().toLowerCase();
      if (!tag || seen[tag]) return;
      seen[tag] = true;
      result.push(tag);
    });

    return result;
  }

  function toTimestamp(value) {
    var time = new Date(value).getTime();
    return Number.isFinite(time) ? time : 0;
  }

  function toIso(value) {
    var date = new Date(value);
    return Number.isFinite(date.getTime()) ? date.toISOString() : '';
  }

  function formatDate(value) {
    var date = new Date(value);
    return Number.isFinite(date.getTime()) ? dateFormatter.format(date) : '—';
  }

  function debounce(fn, wait) {
    var timerId = null;
    return function () {
      var context = this;
      var args = arguments;
      window.clearTimeout(timerId);
      timerId = window.setTimeout(function () {
        fn.apply(context, args);
      }, wait);
    };
  }

  /* ---------- localStorage ---------- */

  function isValidDateValue(value) {
    if (typeof value !== 'string' && typeof value !== 'number') return false;
    return Number.isFinite(new Date(value).getTime());
  }

  function isValidNote(note) {
    return !!note
      && typeof note === 'object'
      && !Array.isArray(note)
      && typeof note.id === 'string'
      && note.id.length > 0
      && typeof note.title === 'string'
      && note.title.trim().length > 0
      && typeof note.body === 'string'
      && Array.isArray(note.tags)
      && note.tags.every(function (tag) { return typeof tag === 'string'; })
      && isValidDateValue(note.createdAt)
      && isValidDateValue(note.updatedAt);
  }

  // Приводим даже валидные по структуре данные к тем же правилам, что и форма:
  // теги без дублей, в нижнем регистре, без пустых значений.
  function sanitizeLoadedNote(note) {
    return {
      id: note.id,
      title: note.title,
      body: note.body,
      tags: normalizeTags(note.tags.join(',')),
      createdAt: note.createdAt,
      updatedAt: note.updatedAt
    };
  }

  // Безопасная загрузка: битые или чужие данные не должны ломать приложение.
  function loadNotes() {
    var raw;

    try {
      raw = localStorage.getItem(NOTES_KEY);
    } catch (e) {
      toast('Не удалось прочитать сохранённые заметки.');
      return [];
    }

    if (raw === null) return [];

    try {
      var parsed = JSON.parse(raw);

      if (!Array.isArray(parsed)) throw new Error('bad-root');

      var ids = Object.create(null);
      for (var i = 0; i < parsed.length; i++) {
        var note = parsed[i];
        if (!isValidNote(note)) throw new Error('bad-note');
        if (ids[note.id]) throw new Error('duplicate-id');
        ids[note.id] = true;
      }

      return parsed.map(sanitizeLoadedNote);
    } catch (e) {
      // Повреждённые данные удаляем, чтобы ошибка не повторялась при перезагрузке.
      try {
        localStorage.removeItem(NOTES_KEY);
      } catch (ignore) {
        /* хранилище недоступно — просто продолжаем с пустым списком */
      }
      toast('Сохранённые данные повреждены. Начинаем с чистого листа.');
      return [];
    }
  }

  function saveNotes() {
    try {
      localStorage.setItem(NOTES_KEY, JSON.stringify(state.notes));
      return true;
    } catch (e) {
      toast('Не удалось сохранить заметки: хранилище недоступно.');
      return false;
    }
  }

  // Атомарное обновление: при ошибке записи состояние откатывается,
  // чтобы интерфейс не показывал изменения, которые не сохранились.
  function commitNotes(nextNotes) {
    var previousNotes = state.notes;
    state.notes = nextNotes;

    if (saveNotes()) return true;

    state.notes = previousNotes;
    return false;
  }

  /* ---------- Тема ---------- */

  function getStoredTheme() {
    try {
      var value = localStorage.getItem(THEME_KEY);
      return value === 'dark' || value === 'light' ? value : null;
    } catch (e) {
      return null;
    }
  }

  function getPreferredTheme() {
    try {
      if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
        return 'dark';
      }
    } catch (e) {
      /* игнорируем — останется светлая тема */
    }
    return 'light';
  }

  function getCurrentTheme() {
    return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  }

  function updateThemeToggle(theme) {
    if (!dom.themeToggle) return;
    var isDark = theme === 'dark';
    dom.themeToggle.textContent = isDark ? 'Светлая тема' : 'Тёмная тема';
    dom.themeToggle.setAttribute('aria-label', isDark ? 'Включить светлую тему' : 'Включить тёмную тему');
  }

  function applyTheme(theme, persist) {
    var normalized = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', normalized);

    if (persist) {
      try {
        localStorage.setItem(THEME_KEY, normalized);
      } catch (e) {
        toast('Не удалось сохранить выбранную тему.');
      }
    }

    updateThemeToggle(normalized);
  }

  function toggleTheme() {
    applyTheme(getCurrentTheme() === 'dark' ? 'light' : 'dark', true);
  }

  // Если пользователь ещё не выбрал тему вручную — следуем за системной.
  function watchSystemTheme() {
    if (!window.matchMedia) return;

    var media = window.matchMedia('(prefers-color-scheme: dark)');

    function handleChange(event) {
      if (!getStoredTheme()) {
        applyTheme(event.matches ? 'dark' : 'light', false);
      }
    }

    if (typeof media.addEventListener === 'function') {
      media.addEventListener('change', handleChange);
    } else if (typeof media.addListener === 'function') {
      media.addListener(handleChange);
    }
  }

  /* ---------- Уведомления ---------- */

  function toast(message) {
    if (!dom.toastContainer) return;

    var element = document.createElement('div');
    element.className = 'toast';
    element.setAttribute('role', 'status');
    element.textContent = message;
    dom.toastContainer.appendChild(element);

    window.setTimeout(function () {
      element.classList.add('toast--visible');
    }, 10);

    window.setTimeout(function () {
      element.classList.remove('toast--visible');
      window.setTimeout(function () {
        if (element.parentNode) {
          element.parentNode.removeChild(element);
        }
      }, 220);
    }, 3200);
  }

  /* ---------- Фильтрация и поиск ---------- */

  function getTagCounts() {
    var counts = Object.create(null);

    state.notes.forEach(function (note) {
      note.tags.forEach(function (tag) {
        counts[tag] = (counts[tag] || 0) + 1;
      });
    });

    return counts;
  }

  // Фильтр по тегу и поиск применяются одновременно.
  // Сортировка: новые сверху по updatedAt, при равенстве — по createdAt.
  function getVisibleNotes() {
    var query = state.query.trim().toLowerCase();

    return state.notes
      .filter(function (note) {
        if (state.activeTag && note.tags.indexOf(state.activeTag) === -1) {
          return false;
        }

        if (!query) return true;

        if (note.title.toLowerCase().indexOf(query) !== -1) return true;
        if (note.body.toLowerCase().indexOf(query) !== -1) return true;

        return note.tags.some(function (tag) {
          return tag.toLowerCase().indexOf(query) !== -1;
        });
      })
      .sort(function (a, b) {
        var byUpdated = toTimestamp(b.updatedAt) - toTimestamp(a.updatedAt);
        if (byUpdated !== 0) return byUpdated;
        return toTimestamp(b.createdAt) - toTimestamp(a.createdAt);
      });
  }

  /* ---------- Отрисовка ---------- */

  function render() {
    var counts = getTagCounts();

    // Если активный тег исчез после удаления/редактирования — сбрасываем фильтр.
    if (state.activeTag && !Object.prototype.hasOwnProperty.call(counts, state.activeTag)) {
      state.activeTag = null;
    }

    renderTagCloud(counts);
    renderNotes(getVisibleNotes());
  }

  function renderTagCloud(counts) {
    var tags = Object.keys(counts).sort(function (a, b) {
      var diff = counts[b] - counts[a];
      return diff !== 0 ? diff : a.localeCompare(b, 'ru');
    });

    dom.tagCloud.textContent = '';

    if (dom.tagAll) {
      var allIsActive = state.activeTag === null;
      dom.tagAll.classList.toggle('tag--active', allIsActive);
      dom.tagAll.setAttribute('aria-pressed', allIsActive ? 'true' : 'false');
      dom.tagCloud.appendChild(dom.tagAll);
    }

    if (!tags.length) {
      var empty = document.createElement('span');
      empty.className = 'tag-cloud__empty';
      empty.textContent = 'Тегов пока нет — добавьте их через запятую.';
      dom.tagCloud.appendChild(empty);
      return;
    }

    tags.forEach(function (tag) {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'tag';

      var isActive = state.activeTag === tag;
      if (isActive) button.classList.add('tag--active');
      button.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      button.setAttribute('aria-label', 'Фильтр по тегу «' + tag + '», заметок: ' + counts[tag]);

      var name = document.createElement('span');
      name.className = 'tag__name';
      name.textContent = tag;

      var count = document.createElement('span');
      count.className = 'tag__count';
      count.textContent = String(counts[tag]);

      button.appendChild(name);
      button.appendChild(count);
      button.addEventListener('click', function () {
        toggleTag(tag);
      });

      dom.tagCloud.appendChild(button);
    });
  }

  function renderNotes(visibleNotes) {
    dom.notesGrid.textContent = '';
    dom.counter.textContent = 'Найдено: ' + visibleNotes.length + ' из ' + state.notes.length;

    if (!state.notes.length) {
      dom.notesGrid.appendChild(createEmptyState(
        'Заметок пока нет',
        'Добавьте первую заметку с помощью формы выше.'
      ));
      return;
    }

    if (!visibleNotes.length) {
      dom.notesGrid.appendChild(createEmptyState(
        'Ничего не найдено',
        'Измените поисковый запрос или сбросьте фильтр по тегу.'
      ));
      return;
    }

    visibleNotes.forEach(function (note) {
      dom.notesGrid.appendChild(createNoteCard(note));
    });
  }

  function createEmptyState(title, text) {
    var wrapper = document.createElement('div');
    wrapper.className = 'empty-state';

    var heading = document.createElement('p');
    heading.className = 'empty-state__title';
    heading.textContent = title;

    var description = document.createElement('p');
    description.className = 'empty-state__text';
    description.textContent = text;

    wrapper.appendChild(heading);
    wrapper.appendChild(description);
    return wrapper;
  }

  function createNoteCard(note) {
    var card = document.createElement('article');
    card.className = 'note-card';

    var title = document.createElement('h3');
    title.className = 'note-card__title';
    title.textContent = note.title;
    card.appendChild(title);

    if (note.body) {
      var body = document.createElement('p');
      body.className = 'note-card__body';
      body.textContent = note.body;
      card.appendChild(body);
    }

    if (note.tags.length) {
      var tags = document.createElement('div');
      tags.className = 'note-card__tags';
      note.tags.forEach(function (tag) {
        tags.appendChild(createCardTag(tag));
      });
      card.appendChild(tags);
    }

    var meta = document.createElement('div');
    meta.className = 'note-card__meta';

    var created = document.createElement('time');
    created.dateTime = toIso(note.createdAt);
    created.textContent = 'Создано: ' + formatDate(note.createdAt);
    meta.appendChild(created);

    if (toTimestamp(note.updatedAt) !== toTimestamp(note.createdAt)) {
      var updated = document.createElement('time');
      updated.dateTime = toIso(note.updatedAt);
      updated.textContent = 'Обновлено: ' + formatDate(note.updatedAt);
      meta.appendChild(updated);
    }

    card.appendChild(meta);

    var actions = document.createElement('div');
    actions.className = 'note-card__actions';

    var editButton = document.createElement('button');
    editButton.type = 'button';
    editButton.className = 'btn btn--ghost btn--sm';
    editButton.textContent = 'Редактировать';
    editButton.setAttribute('aria-label', 'Редактировать заметку «' + note.title + '»');
    editButton.addEventListener('click', function () {
      startEdit(note.id);
    });

    var deleteButton = document.createElement('button');
    deleteButton.type = 'button';
    deleteButton.className = 'btn btn--danger btn--sm';
    deleteButton.textContent = 'Удалить';
    deleteButton.setAttribute('aria-label', 'Удалить заметку «' + note.title + '»');
    deleteButton.addEventListener('click', function () {
      deleteNote(note.id);
    });

    actions.appendChild(editButton);
    actions.appendChild(deleteButton);
    card.appendChild(actions);

    return card;
  }

  function createCardTag(tag) {
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'tag tag--small';

    var isActive = state.activeTag === tag;
    if (isActive) button.classList.add('tag--active');
    button.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    button.setAttribute('aria-label', 'Фильтр по тегу «' + tag + '»');
    button.textContent = tag;

    button.addEventListener('click', function () {
      toggleTag(tag);
    });

    return button;
  }

  function toggleTag(tag) {
    state.activeTag = state.activeTag === tag ? null : tag;
    render();
  }

  function resetTagFilter() {
    state.activeTag = null;
    render();
  }

  /* ---------- Форма ---------- */

  function showFormError(message) {
    dom.formError.textContent = message;
    dom.formError.hidden = false;
    dom.titleInput.setAttribute('aria-invalid', 'true');
  }

  function clearFormError() {
    dom.formError.textContent = '';
    dom.formError.hidden = true;
    dom.titleInput.removeAttribute('aria-invalid');
  }

  function resetForm() {
    state.editingId = null;
    dom.form.reset();
    dom.formHeading.textContent = 'Новая заметка';
    dom.submitBtn.textContent = 'Добавить заметку';
    dom.cancelBtn.hidden = true;
    clearFormError();
  }

  function startEdit(id) {
    var note = null;

    for (var i = 0; i < state.notes.length; i++) {
      if (state.notes[i].id === id) {
        note = state.notes[i];
        break;
      }
    }

    if (!note) return;

    state.editingId = note.id;
    dom.titleInput.value = note.title;
    dom.bodyInput.value = note.body;
    dom.tagsInput.value = note.tags.join(', ');
    dom.formHeading.textContent = 'Редактирование заметки';
    dom.submitBtn.textContent = 'Сохранить';
    dom.cancelBtn.hidden = false;
    clearFormError();

    if (typeof dom.form.scrollIntoView === 'function') {
      dom.form.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    dom.titleInput.focus();
  }

  function handleSubmit(event) {
    event.preventDefault();

    var title = dom.titleInput.value.trim();
    var body = dom.bodyInput.value.trim();
    var tags = normalizeTags(dom.tagsInput.value);

    if (!title) {
      showFormError('Введите заголовок заметки — без него сохранить нельзя.');
      dom.titleInput.focus();
      return;
    }

    clearFormError();

    if (state.editingId) {
      var index = -1;

      for (var i = 0; i < state.notes.length; i++) {
        if (state.notes[i].id === state.editingId) {
          index = i;
          break;
        }
      }

      if (index === -1) {
        resetForm();
        render();
        toast('Заметка для редактирования не найдена.');
        return;
      }

      var current = state.notes[index];
      var updatedNote = {
        id: current.id,
        title: title,
        body: body,
        tags: tags,
        createdAt: current.createdAt,
        updatedAt: new Date().toISOString()
      };

      var nextOnEdit = state.notes.slice();
      nextOnEdit[index] = updatedNote;

      if (!commitNotes(nextOnEdit)) return;

      resetForm();
      render();
      toast('Заметка обновлена.');
    } else {
      var now = new Date().toISOString();
      var newNote = {
        id: createId(),
        title: title,
        body: body,
        tags: tags,
        createdAt: now,
        updatedAt: now
      };

      if (!commitNotes(state.notes.concat([newNote]))) return;

      resetForm();
      render();
      toast('Заметка добавлена.');
    }
  }

  function deleteNote(id) {
    var note = null;

    for (var i = 0; i < state.notes.length; i++) {
      if (state.notes[i].id === id) {
        note = state.notes[i];
        break;
      }
    }

    if (!note) return;

    if (!window.confirm('Удалить заметку «' + note.title + '»?')) return;

    var nextOnDelete = state.notes.filter(function (item) {
      return item.id !== id;
    });

    if (!commitNotes(nextOnDelete)) return;

    if (state.editingId === id) {
      resetForm();
    }

    render();
    toast('Заметка удалена.');
  }

  /* ---------- Поиск ---------- */

  function syncSearchClear() {
    dom.clearSearch.hidden = dom.searchInput.value.length === 0;
  }

  function clearSearch() {
    dom.searchInput.value = '';
    state.query = '';
    syncSearchClear();
    render();
    dom.searchInput.focus();
  }

  /* ---------- События ---------- */

  function bindEvents() {
    dom.form.addEventListener('submit', handleSubmit);

    dom.cancelBtn.addEventListener('click', function () {
      resetForm();
    });

    dom.titleInput.addEventListener('input', function () {
      if (dom.titleInput.value.trim()) {
        clearFormError();
      }
    });

    dom.tagAll.addEventListener('click', resetTagFilter);
    dom.themeToggle.addEventListener('click', toggleTheme);

    var scheduleSearch = debounce(function () {
      state.query = dom.searchInput.value;
      render();
    }, SEARCH_DEBOUNCE_MS);

    dom.searchInput.addEventListener('input', function () {
      syncSearchClear();
      scheduleSearch();
    });

    dom.clearSearch.addEventListener('click', clearSearch);

    dom.searchInput.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && dom.searchInput.value) {
        event.preventDefault();
        clearSearch();
      }
    });
  }

  /* ---------- Инициализация ---------- */

  function init() {
    cacheDom();
    if (!dom.form) return;

    applyTheme(getStoredTheme() || getPreferredTheme(), false);
    state.notes = loadNotes();

    bindEvents();
    watchSystemTheme();
    syncSearchClear();
    render();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
