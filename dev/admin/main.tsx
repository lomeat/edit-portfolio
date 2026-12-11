import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { ChangeEvent } from 'react';
import './admin.css';

type Difficulty = 'сложный' | 'средний' | 'простой';
type Options = { authors: string[]; categories: string[]; tags: string[] };
type Reel = {
  id: string;
  src: string;
  title: string;
  author: string;
  categories: string[];
  tags: string[];
  difficulty?: Difficulty;
  descriptionMarkdown: string;
};
type Portfolio = { revision: number; options: Options; reels: Reel[] };
type State = Portfolio & {
  media: { id: string; src: string; source: string; prepared: boolean }[];
  job: { running: boolean; logs: string[]; error: string | null };
};
type UploadResult = { name: string; error?: string };
const DRAFT_KEY = 'lomeat-admin-draft-v1';
const SELECTION_KEY = 'lomeat-admin-selection-v1';

function portfolioSignature(value: Pick<Portfolio, 'options' | 'reels'>) {
  return JSON.stringify({ options: value.options, reels: value.reels }, (_, item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
    return Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]]));
  });
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/__admin/api/${path}`, init);
  const value = await response.json();
  if (!response.ok) {
    throw new Error(value.error || (response.status === 409
      ? 'Данные изменились в другой вкладке. Ваши правки сохранены в этой форме. Обновите список с диска перед повторным редактированием.'
      : 'Не удалось выполнить запрос.'));
  }
  return value;
}

function sameLabel(a: string, b: string) {
  return a.toLocaleLowerCase('ru') === b.toLocaleLowerCase('ru');
}

function ChoiceField({ label, placeholder, options, selected, onSelect, onRemove, onCreate, disabled }: {
  label: string;
  placeholder: string;
  options: string[];
  selected: string[];
  onSelect: (value: string) => void;
  onRemove: (value: string) => void;
  onCreate: (value: string) => void;
  disabled: boolean;
}) {
  const [adding, setAdding] = useState(false);
  const [newValue, setNewValue] = useState('');
  const available = options.filter(option => !selected.some(value => sameLabel(value, option)));
  const create = () => {
    if (!newValue.trim()) return;
    onCreate(newValue.trim());
    setNewValue('');
    setAdding(false);
  };
  return <section className="choice-field">
    <label>{label}
      <select value="" disabled={disabled} onChange={event => onSelect(event.target.value)}>
        <option value="">{placeholder}</option>
        {available.map(option => <option key={option} value={option}>{option}</option>)}
      </select>
    </label>
    {selected.length > 0 && <ul className="selection" aria-label={label}>
      {selected.map(value => <li key={value}>
        <span>{value}</span>
        <button type="button" disabled={disabled} aria-label={`Убрать «${value}»`} onClick={() => onRemove(value)}>×</button>
      </li>)}
    </ul>}
    {adding ? <div className="new-option">
      <input
        aria-label={`Новый пункт в списке «${label}»`}
        autoFocus
        value={newValue}
        disabled={disabled}
        placeholder="Название"
        onChange={event => setNewValue(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter') { event.preventDefault(); create(); }
          if (event.key === 'Escape') { setAdding(false); setNewValue(''); }
        }}
      />
      <button type="button" disabled={disabled || !newValue.trim()} onClick={create}>Добавить</button>
      <button type="button" className="quiet" disabled={disabled} onClick={() => setAdding(false)}>Отмена</button>
    </div> : <button type="button" className="text-button" disabled={disabled} onClick={() => setAdding(true)}>+ Новый пункт</button>}
  </section>;
}

function Admin() {
  const [data, setData] = useState<State | null>(null);
  const [draft, setDraft] = useState<Portfolio | null>(null);
  const [selectedId, setSelectedId] = useState('');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState<'loading' | 'saving' | 'uploading' | ''>('loading');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [uploads, setUploads] = useState<UploadResult[]>([]);
  const [uploadName, setUploadName] = useState('');
  const [addingAuthor, setAddingAuthor] = useState(false);
  const [newAuthor, setNewAuthor] = useState('');
  const dirty = Boolean(draft && data && portfolioSignature(draft) !== portfolioSignature(data));
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const fileInput = useRef<HTMLInputElement>(null);
  const running = Boolean(data?.job.running);
  const locked = Boolean(busy || running);

  const adopt = (state: State) => {
    setData(state);
    setDraft({ revision: state.revision, options: state.options, reels: state.reels });
    setSelectedId(previous => state.reels.some(reel => reel.id === previous) ? previous : state.reels[0]?.id || '');
  };

  const refresh = async (initial = false) => {
    if (!initial && dirtyRef.current && !window.confirm('Загрузить данные с диска и сбросить несохранённые правки?')) return;
    setBusy('loading');
    setError('');
    setNotice('');
    try {
      const state = await request<State>('state');
      adopt(state);
      if (initial) {
        try {
          const saved = sessionStorage.getItem(DRAFT_KEY);
          const selected = sessionStorage.getItem(SELECTION_KEY);
          if (selected && state.reels.some(reel => reel.id === selected)) setSelectedId(selected);
          if (saved) {
            const recovered = JSON.parse(saved) as { draft: Portfolio; base: Portfolio };
            if (recovered.draft?.reels && recovered.base?.reels && portfolioSignature(recovered.draft) !== portfolioSignature(state)) {
              setData({ ...state, revision: recovered.base.revision, options: recovered.base.options, reels: recovered.base.reels });
              setDraft(recovered.draft);
              setNotice('Восстановлены несохранённые изменения этой вкладки.');
              if (recovered.draft.revision !== state.revision) setError('Данные на диске изменились. Ваш черновик восстановлен. Обновите список с диска, если хотите начать с сохранённой версии.');
            } else sessionStorage.removeItem(DRAFT_KEY);
          }
        } catch { /* The editor also works when session storage is unavailable. */ }
      } else {
        try { sessionStorage.removeItem(DRAFT_KEY); } catch { /* No persistent draft to clear. */ }
      }
    }
    catch (error) { setError(error instanceof Error ? error.message : 'Не удалось загрузить список.'); }
    finally { setBusy(''); }
  };

  useEffect(() => { void refresh(true); }, []);
  useEffect(() => {
    if (!data || !draft) return;
    try {
      if (dirty) sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ draft, base: { revision: data.revision, options: data.options, reels: data.reels } }));
      else sessionStorage.removeItem(DRAFT_KEY);
    } catch { /* The on-screen draft remains usable when storage is full or disabled. */ }
  }, [data, draft, dirty]);
  useEffect(() => {
    if (!selectedId) return;
    try { sessionStorage.setItem(SELECTION_KEY, selectedId); } catch { /* Selection remains available in memory. */ }
  }, [selectedId]);
  useEffect(() => {
    if (!running) return;
    let cancelled = false;
    let reading = false;
    const timer = window.setInterval(async () => {
      if (reading) return;
      reading = true;
      try {
        const state = await request<State>('state');
        if (cancelled) return;
        if (!dirtyRef.current) adopt(state);
        else setData(previous => previous ? { ...previous, media: state.media, job: state.job } : previous);
        if (state.job.error) setError(state.job.error);
      } catch (error) {
        if (!cancelled) setError(error instanceof Error ? error.message : 'Не удалось узнать статус подготовки.');
      } finally { reading = false; }
    }, 2000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [running]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  const updateReel = (patch: Partial<Reel>) => {
    setDraft(previous => previous ? { ...previous, reels: previous.reels.map(reel => reel.id === selectedId ? { ...reel, ...patch } : reel) } : previous);
    setNotice('');
  };

  const addOption = (kind: keyof Options, value: string) => {
    if (!draft) return;
    const cleaned = value.trim();
    if (!cleaned) return;
    const normalized = kind === 'authors' ? cleaned : cleaned.toLocaleLowerCase('ru');
    const existing = draft.options[kind].find(option => sameLabel(option, normalized));
    const chosen = existing || normalized;
    setDraft(previous => {
      if (!previous) return previous;
      const options = existing ? previous.options : { ...previous.options, [kind]: [...previous.options[kind], chosen] };
      const reels = previous.reels.map(reel => {
        if (reel.id !== selectedId) return reel;
        if (kind === 'authors') return { ...reel, author: chosen };
        if (reel[kind].some(option => sameLabel(option, chosen))) return reel;
        return { ...reel, [kind]: [...reel[kind], chosen] };
      });
      return { ...previous, options, reels };
    });
    setNotice('');
  };

  const save = async () => {
    if (!draft || locked) return;
    setBusy('saving'); setError(''); setNotice('');
    try {
      adopt(await request<State>('state', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(draft) }));
      try { sessionStorage.removeItem(DRAFT_KEY); } catch { /* No persistent draft to clear. */ }
      setNotice('Изменения сохранены в проекте.');
    } catch (error) { setError(error instanceof Error ? error.message : 'Не удалось сохранить изменения.'); }
    finally { setBusy(''); }
  };

  const upload = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (!files.length || locked || dirty) return;
    setBusy('uploading'); setError(''); setNotice(''); setUploads([]);
    const results: UploadResult[] = [];
    for (const file of files) {
      setUploadName(file.name);
      try {
        await request('upload?filename=' + encodeURIComponent(file.name), {
          method: 'POST', headers: { 'Content-Type': file.type || 'application/octet-stream' }, body: file,
        });
        results.push({ name: file.name });
      } catch (error) { results.push({ name: file.name, error: error instanceof Error ? error.message : 'Ошибка загрузки' }); }
      setUploads([...results]);
    }
    try { adopt(await request<State>('state')); }
    catch (error) { setError(error instanceof Error ? error.message : 'Обновите список после загрузки.'); }
    setUploadName(''); setBusy('');
    const accepted = results.filter(result => !result.error).length;
    setNotice(accepted ? `Загружено файлов: ${accepted}. Запустите подготовку, чтобы добавить их в ленту.` : 'Новые файлы не добавлены. Посмотрите результат загрузки.');
  };

  const prepare = async () => {
    if (locked || dirty) return;
    setError(''); setNotice(''); setBusy('loading');
    try { adopt(await request<State>('prepare', { method: 'POST' })); }
    catch (error) { setError(error instanceof Error ? error.message : 'Не удалось начать подготовку.'); }
    finally { setBusy(''); }
  };

  if (!data || !draft) return <main className="startup">
    <h1>Работы портфолио</h1>
    {error ? <><p role="alert">{error}</p><button onClick={() => void refresh(true)}>Повторить загрузку</button></> : <p role="status">Загрузка списка…</p>}
  </main>;

  const selected = draft.reels.find(reel => reel.id === selectedId);
  const selectedMedia = data.media.find(media => media.id === selectedId);
  const query = search.trim().toLocaleLowerCase('ru');
  const visible = draft.reels.filter(reel => [reel.title, reel.author, ...reel.categories, ...reel.tags].join(' ').toLocaleLowerCase('ru').includes(query));
  const preparedCount = data.media.filter(media => media.prepared).length;
  const previewSrc = selectedMedia?.prepared ? selected?.src : selectedMedia?.source ? '/videos/' + encodeURIComponent(selectedMedia.source) : '';

  return <div className="admin">
    <header className="admin-header">
      <div><a className="brand" href="/" target="_blank" rel="noreferrer">Мышб <span>@lomeat</span></a><h1>Работы портфолио</h1></div>
      <div className="header-actions">
        <a className="preview-link" href="/" target="_blank" rel="noreferrer">Открыть портфолио ↗</a>
        <span className="save-state" aria-live="polite">{dirty ? 'Есть несохранённые изменения' : 'Все изменения сохранены'}</span>
        <button className="primary" disabled={!dirty || locked} onClick={() => void save()}>{busy === 'saving' ? 'Сохраняю…' : 'Сохранить изменения'}</button>
      </div>
    </header>
    <div className="messages" aria-live="polite">
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="success" role="status">{notice}</p>}
    </div>
    <div className="workspace">
      <aside className="library">
        <div className="library-tools">
          <label className="search">Найти работу<input type="search" value={search} placeholder="Название, автор или тег" onChange={event => setSearch(event.target.value)} /></label>
          <p className="muted">{draft.reels.length} работ · {preparedCount} готовы к показу</p>
        </div>
        <nav className="reel-list" aria-label="Работы">
          {visible.map(reel => {
            const media = data.media.find(media => media.id === reel.id);
            return <button key={reel.id} type="button" className={reel.id === selectedId ? 'reel-row selected' : 'reel-row'} aria-current={reel.id === selectedId ? 'true' : undefined} onClick={() => { setSelectedId(reel.id); setAddingAuthor(false); setNewAuthor(''); }}>
              <span className="reel-row__title">{reel.title || 'Без названия'}</span>
              <span className="reel-row__meta">{reel.author || 'Автор не задан'} · {media?.prepared ? 'Готов' : 'Нужна подготовка'}</span>
            </button>;
          })}
          {!visible.length && <p className="empty-list">По запросу ничего не найдено.</p>}
        </nav>
        <button className="refresh quiet" disabled={locked} onClick={() => void refresh()}>Обновить с диска</button>
      </aside>
      <main className="content">
        <section className="import-panel">
          <div><h2>Добавить видео</h2><p className="muted">Выберите видео одним пакетом. После загрузки подготовьте веб-копии, затем настройте работы.</p></div>
          <div className="import-actions">
            <input ref={fileInput} className="file-input" type="file" accept=".mp4,.mov,.m4v,.webm,video/mp4,video/quicktime,video/webm" multiple onChange={event => void upload(event)} />
            <button type="button" disabled={locked || dirty} onClick={() => fileInput.current?.click()}>{busy === 'uploading' ? 'Загрузка файлов…' : 'Выбрать видео'}</button>
            <button type="button" disabled={locked || dirty || !data.media.some(media => !media.prepared)} onClick={() => void prepare()}>{running ? 'Подготовка идёт…' : 'Подготовить видео'}</button>
          </div>
          {dirty && <p className="muted import-note">Перед добавлением файлов сохраните изменения.</p>}
          {uploadName && <p role="status">Загружается {uploadName}</p>}
          {uploads.length > 0 && <details><summary>Результат загрузки · {uploads.length}</summary><ul className="upload-results">{uploads.map((file, index) => <li key={index} className={file.error ? 'failed' : ''}>{file.name} — {file.error || 'загружен'}</li>)}</ul></details>}
          {(running || data.job.logs.length > 0 || data.job.error) && <details className="job" open={running}>
            <summary>{running ? 'Подготавливаю видео по очереди…' : data.job.error ? 'Подготовка завершилась с ошибкой' : 'Подготовка завершена'}</summary>
            <pre>{data.job.logs.join('\n') || 'Запускаю обработку…'}</pre>
          </details>}
        </section>
        {selected ? <section className="editor" aria-label="Редактирование работы">
          <div className="preview-pane">
            {previewSrc ? <video key={previewSrc} controls playsInline preload="metadata" src={previewSrc} aria-label={`Предпросмотр «${selected.title}»`} /> : <div className="video-empty">Видео ещё не подготовлено</div>}
            <p className="source-name">{selectedMedia?.source || selected.src}</p>
            <div className="feed-label-preview">
              <strong>{selected.title}</strong>
              <div className="sample-categories">{[selected.author, ...selected.categories].filter(Boolean).map(value => <span key={value}>{value}</span>)}</div>
              <div className="sample-tags">{selected.difficulty && <span data-difficulty={selected.difficulty}>{selected.difficulty}</span>}{selected.tags.map(value => <span key={value}>{value}</span>)}</div>
            </div>
          </div>
          <div className="editor-fields">
            <h2>Данные работы</h2>
            <p className="muted">Начальные значения могут быть предложены по имени файла. Проверьте их по ролику.</p>
            <fieldset disabled={locked}>
              <label>Название<input value={selected.title} onChange={event => updateReel({ title: event.target.value })} placeholder="Название ролика" /></label>
              <section className="author-field">
                <label>Автор<select value={selected.author || ''} onChange={event => updateReel({ author: event.target.value })}><option value="">Не задан</option>{draft.options.authors.map(author => <option key={author} value={author}>{author}</option>)}</select></label>
                <p className="field-note">Автор первым отображается среди категорий рядом с названием.</p>
                {addingAuthor ? <div className="new-option">
                  <input aria-label="Новый автор" autoFocus value={newAuthor} placeholder="Имя или название" onChange={event => setNewAuthor(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && newAuthor.trim()) { event.preventDefault(); addOption('authors', newAuthor); setAddingAuthor(false); setNewAuthor(''); } }} />
                  <button type="button" disabled={!newAuthor.trim()} onClick={() => { addOption('authors', newAuthor); setAddingAuthor(false); setNewAuthor(''); }}>Добавить</button>
                  <button type="button" className="quiet" onClick={() => setAddingAuthor(false)}>Отмена</button>
                </div> : <button type="button" className="text-button" onClick={() => setAddingAuthor(true)}>+ Новый автор</button>}
              </section>
              <label>Сложность<select value={selected.difficulty || ''} onChange={event => updateReel({ difficulty: (event.target.value || undefined) as Difficulty | undefined })}><option value="">Не задана</option><option value="простой">Простой</option><option value="средний">Средний</option><option value="сложный">Сложный</option></select></label>
              <ChoiceField key={selected.id + '-categories'} label="Категории" placeholder="Добавить категорию" options={draft.options.categories.filter(value => !sameLabel(value, selected.author || ''))} selected={selected.categories} onSelect={value => updateReel({ categories: [...selected.categories, value] })} onRemove={value => updateReel({ categories: selected.categories.filter(item => item !== value) })} onCreate={value => addOption('categories', value)} disabled={locked} />
              <ChoiceField key={selected.id + '-tags'} label="Теги выполненных работ" placeholder="Добавить тег" options={draft.options.tags} selected={selected.tags} onSelect={value => updateReel({ tags: [...selected.tags, value] })} onRemove={value => updateReel({ tags: selected.tags.filter(item => item !== value) })} onCreate={value => addOption('tags', value)} disabled={locked} />
            </fieldset>
          </div>
        </section> : <section className="no-reels"><h2>Добавьте первую работу</h2><p className="muted">Загрузите видео, чтобы заполнить название, автора и теги.</p></section>}
      </main>
    </div>
  </div>;
}

createRoot(document.getElementById('root')!).render(<Admin />);
