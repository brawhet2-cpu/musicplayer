import { ArrowRight, Loader2, Menu, Monitor, Radio, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { FALLBACK_DECK_ART, STUDIO_HERO_ART } from './TrackCover';

interface LandingViewProps {
  creating: boolean;
  joining: boolean;
  error: string | null;
  onCreateHostRoom: (roomName: string) => void;
  onJoinByCode: (code: string) => void;
}

const PREVIEW_QUEUE = [
  { pos: 1, title: 'Перемен', artist: 'Кино', duration: '4:56' },
  { pos: 2, title: 'Instant Crush', artist: 'Daft Punk', duration: '5:37' },
];

export function LandingView({
  creating,
  joining,
  error,
  onCreateHostRoom,
  onJoinByCode,
}: LandingViewProps) {
  const [heroTab, setHeroTab] = useState<'create' | 'join'>('create');
  const [roomName, setRoomName] = useState('Главная колонка');
  const [joinCode, setJoinCode] = useState('');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const joinInputRef = useRef<HTMLInputElement | null>(null);

  const handleHostSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onCreateHostRoom(roomName.trim() || 'Главная колонка');
  };

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = joinCode.trim().toUpperCase();
    if (!cleaned) return;
    onJoinByCode(cleaned);
  };

  const openJoinTab = () => {
    setHeroTab('join');
    setMobileNavOpen(false);
    setTimeout(() => {
      joinInputRef.current?.focus();
    }, 40);
  };

  return (
    <div className="min-h-screen bg-[#161513] text-[#EFE9DE] flex flex-col">
      {/* 3-Zone Top Bar (64px height) */}
      <header className="sticky top-0 z-30 bg-[#161513]/92 backdrop-blur-md border-b border-[#EFE9DE]/[0.08]">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-8">
          <a
            href="#"
            className="text-lg font-semibold leading-none text-[#EFE9DE] whitespace-nowrap shrink-0"
          >
            Эфир
          </a>

          <nav
            aria-label="Основная навигация"
            className="hidden md:flex items-center gap-8 text-sm text-[#AAA398]"
          >
            <a
              href="#how-it-works"
              className="hover:text-[#EFE9DE] transition-colors duration-150 whitespace-nowrap shrink-0"
            >
              Как работает
            </a>
            <a
              href="#dual-screen"
              className="hover:text-[#EFE9DE] transition-colors duration-150 whitespace-nowrap shrink-0"
            >
              Второй экран
            </a>
            <a
              href="#services"
              className="hover:text-[#EFE9DE] transition-colors duration-150 whitespace-nowrap shrink-0"
            >
              Сервисы
            </a>
            <button
              type="button"
              onClick={openJoinTab}
              className="hover:text-[#EFE9DE] transition-colors duration-150 whitespace-nowrap shrink-0"
            >
              Войти по коду
            </button>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              disabled={creating}
              onClick={() => onCreateHostRoom(roomName.trim() || 'Главная колонка')}
              className="h-9 inline-flex items-center gap-2 px-4 rounded-lg bg-[#E5A94C] hover:bg-[#ECB96A] active:scale-[0.98] disabled:opacity-50 text-[#161513] font-medium text-sm transition-[background-color,transform] duration-150 whitespace-nowrap shrink-0"
            >
              {creating ? (
                <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
              ) : (
                <Radio className="w-4 h-4" strokeWidth={1.5} />
              )}
              Создать комнату
            </button>

            <button
              type="button"
              onClick={() => setMobileNavOpen((open) => !open)}
              aria-label={mobileNavOpen ? 'Закрыть меню' : 'Открыть меню'}
              aria-expanded={mobileNavOpen}
              className="md:hidden w-9 h-9 rounded-lg bg-[#262421] border border-[#EFE9DE]/[0.08] text-[#EFE9DE] flex items-center justify-center transition-colors duration-150"
            >
              {mobileNavOpen ? (
                <X className="w-4 h-4" strokeWidth={1.5} />
              ) : (
                <Menu className="w-4 h-4" strokeWidth={1.5} />
              )}
            </button>
          </div>
        </div>

        {/* Mobile navigation drawer */}
        {mobileNavOpen ? (
          <nav
            aria-label="Мобильная навигация"
            className="md:hidden border-t border-[#EFE9DE]/[0.08] bg-[#1C1A18] px-4 py-3 flex flex-col gap-1 text-sm text-[#AAA398]"
          >
            <a
              href="#how-it-works"
              onClick={() => setMobileNavOpen(false)}
              className="h-10 px-3 rounded-lg flex items-center hover:bg-[#262421] hover:text-[#EFE9DE] transition-colors"
            >
              Как работает
            </a>
            <a
              href="#dual-screen"
              onClick={() => setMobileNavOpen(false)}
              className="h-10 px-3 rounded-lg flex items-center hover:bg-[#262421] hover:text-[#EFE9DE] transition-colors"
            >
              Второй экран
            </a>
            <a
              href="#services"
              onClick={() => setMobileNavOpen(false)}
              className="h-10 px-3 rounded-lg flex items-center hover:bg-[#262421] hover:text-[#EFE9DE] transition-colors"
            >
              Сервисы
            </a>
            <button
              type="button"
              onClick={openJoinTab}
              className="h-10 px-3 rounded-lg flex items-center text-left hover:bg-[#262421] hover:text-[#EFE9DE] transition-colors"
            >
              Войти по коду
            </button>
          </nav>
        ) : null}
      </header>

      <main className="flex-1 max-w-[1320px] w-full mx-auto px-4 sm:px-8 pt-12 pb-16 lg:pt-20 lg:pb-24 space-y-20">
        {/* Asymmetric Hero Split */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          <div className="lg:col-span-6 space-y-8">
            <div className="space-y-4">
              <p className="text-sm text-[#E5A94C]">
                Общий плеер · Караоке · Пульт и второй экран
              </p>
              <h1 className="text-4xl sm:text-5xl lg:text-[56px] font-medium tracking-[-0.025em] leading-[1.06] text-[#EFE9DE]">
                Музыка и караоке в одной живой очереди
              </h1>
              <p className="text-base sm:text-lg text-[#AAA398] leading-[1.55] max-w-[36rem]">
                Запустите комнату как модератор, выведите плеер на телевизор по отдельному коду, а гости закажут песни со своего телефона по QR-коду
              </p>
            </div>

            {/* Single Focused Action Surface: Create Room OR Join by Code */}
            <div id="join-by-code" className="space-y-4 max-w-[34rem]">
              <div
                role="tablist"
                aria-label="Режим входа"
                className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#12110F] border border-[#EFE9DE]/[0.08]"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={heroTab === 'create'}
                  onClick={() => setHeroTab('create')}
                  className={`h-9 px-4 rounded-md text-sm font-medium transition-colors duration-150 whitespace-nowrap ${
                    heroTab === 'create'
                      ? 'bg-[#262421] text-[#EFE9DE] shadow-[inset_0_1px_0_rgba(239,233,222,0.10)]'
                      : 'text-[#AAA398] hover:text-[#EFE9DE]'
                  }`}
                >
                  Новая комната
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={heroTab === 'join'}
                  onClick={openJoinTab}
                  className={`h-9 px-4 rounded-md text-sm font-medium transition-colors duration-150 whitespace-nowrap ${
                    heroTab === 'join'
                      ? 'bg-[#262421] text-[#EFE9DE] shadow-[inset_0_1px_0_rgba(239,233,222,0.10)]'
                      : 'text-[#AAA398] hover:text-[#EFE9DE]'
                  }`}
                >
                  Войти по коду
                </button>
              </div>

              {heroTab === 'create' ? (
                <form onSubmit={handleHostSubmit} className="space-y-3">
                  <div className="flex flex-col sm:flex-row gap-3">
                    <label htmlFor="room-name-input" className="sr-only">
                      Название комнаты
                    </label>
                    <input
                      id="room-name-input"
                      type="text"
                      maxLength={60}
                      value={roomName}
                      onChange={(e) => setRoomName(e.target.value)}
                      placeholder="Название комнаты"
                      className="flex-1 h-12 px-4 rounded-lg bg-[#1C1A18] border border-[#EFE9DE]/[0.10] focus:border-[#E5A94C]/70 text-sm text-[#EFE9DE] placeholder:text-[#918B80]"
                    />
                    <button
                      type="submit"
                      disabled={creating}
                      className="h-12 inline-flex items-center justify-center gap-2 px-5 rounded-lg bg-[#E5A94C] hover:bg-[#ECB96A] active:scale-[0.98] disabled:opacity-50 text-[#161513] font-medium text-sm transition-[background-color,transform] duration-150 whitespace-nowrap shrink-0"
                    >
                      {creating ? (
                        <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                      ) : (
                        <Radio className="w-4 h-4" strokeWidth={1.5} />
                      )}
                      Создать комнату
                    </button>
                  </div>
                  <p className="text-xs text-[#918B80]">
                    Вы откроете пульт модератора и сразу получите QR для гостей и код Второго экрана
                  </p>
                </form>
              ) : (
                <form onSubmit={handleJoinSubmit} className="space-y-3">
                  <div className="flex flex-col sm:flex-row gap-3">
                    <label htmlFor="join-code-input" className="sr-only">
                      Код комнаты или Экрана
                    </label>
                    <input
                      ref={joinInputRef}
                      id="join-code-input"
                      type="text"
                      maxLength={12}
                      value={joinCode}
                      onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                      placeholder="Код комнаты или TV-код"
                      className="flex-1 h-12 px-4 rounded-lg bg-[#1C1A18] border border-[#EFE9DE]/[0.10] focus:border-[#E5A94C]/70 text-sm font-mono text-[#EFE9DE] placeholder:font-sans placeholder:text-[#918B80]"
                    />
                    <button
                      type="submit"
                      disabled={joining || !joinCode.trim()}
                      className="h-12 inline-flex items-center justify-center gap-2 px-5 rounded-lg bg-[#262421] hover:bg-[#312E2A] active:scale-[0.98] disabled:opacity-40 border border-[#EFE9DE]/[0.12] shadow-[inset_0_1px_0_rgba(239,233,222,0.10)] text-sm font-medium text-[#EFE9DE] transition-[background-color,transform] duration-150 whitespace-nowrap shrink-0"
                    >
                      {joining ? (
                        <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
                      ) : (
                        'Войти'
                      )}
                      <ArrowRight className="w-4 h-4" strokeWidth={1.5} />
                    </button>
                  </div>
                  <p className="text-xs text-[#918B80] inline-flex items-center gap-2">
                    <Monitor className="w-4 h-4 text-[#918B80] shrink-0" strokeWidth={1.5} />
                    <span>Код с префиксом TV откроет полноэкранный плеер на телевизоре или мониторе</span>
                  </p>
                </form>
              )}

              {error ? (
                <p className="text-xs text-[#F2B8B5] bg-[#E5484D]/12 border border-[#E5484D]/30 rounded-lg px-4 py-3">
                  {error}
                </p>
              ) : null}
            </div>
          </div>

          {/* Right Visual Anchor: Softly Masked Studio Backdrop + Coded Live Console Preview */}
          <div className="lg:col-span-6 relative">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -inset-4 sm:-inset-6 overflow-hidden opacity-45"
              style={{
                maskImage:
                  'radial-gradient(ellipse 84% 78% at 54% 48%, #000 32%, transparent 94%)',
                WebkitMaskImage:
                  'radial-gradient(ellipse 84% 78% at 54% 48%, #000 32%, transparent 94%)',
              }}
            >
              <img
                src={STUDIO_HERO_ART}
                alt=""
                width={1280}
                height={720}
                fetchPriority="high"
                className="w-full h-full object-cover"
              />
            </div>

            {/* Coded Product Preview Window */}
            <div className="relative z-10 rounded-2xl bg-[#1C1A18]/95 border border-[#EFE9DE]/[0.10] shadow-[inset_0_1px_0_rgba(239,233,222,0.08)] p-4 sm:p-6 space-y-4">
              {/* Preview Top Strip */}
              <div className="flex items-center justify-between gap-4 pb-3 border-b border-[#EFE9DE]/[0.08] text-xs text-[#918B80]">
                <span className="text-[#EFE9DE] font-medium">Главная колонка</span>
                <span className="font-mono tabular-nums">Экран · TV84K</span>
              </div>

              {/* Active Track Preview */}
              <div className="flex items-center gap-4">
                <img
                  src={FALLBACK_DECK_ART}
                  alt="Виниловая дека плеера Эфир"
                  width={160}
                  height={160}
                  className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl object-cover border border-[#EFE9DE]/[0.08] shrink-0"
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-xs text-[#E5A94C]">Сейчас в эфире · Сведение 5 с</p>
                  <p className="text-base sm:text-lg font-medium text-[#EFE9DE] truncate">
                    Группа крови
                  </p>
                  <p className="text-sm text-[#AAA398] truncate">Кино · Синхронное караоке</p>
                </div>
              </div>

              {/* Static Progress Track */}
              <div className="space-y-2">
                <div className="h-1 w-full rounded-full bg-[#EFE9DE]/[0.10] overflow-hidden">
                  <div className="h-full w-[62%] rounded-full bg-[#E5A94C]" />
                </div>
                <div className="flex items-center justify-between text-xs font-mono tabular-nums text-[#918B80]">
                  <span>2:48</span>
                  <span>4:45</span>
                </div>
              </div>

              {/* Synced Karaoke Line Sample */}
              <div className="rounded-xl bg-[#12110F] border border-[#EFE9DE]/[0.06] px-4 py-3 space-y-1">
                <p className="text-xs text-[#918B80] truncate">
                  Тёплое место, но улицы ждут отпечатков наших ног
                </p>
                <p className="text-sm font-medium text-[#E5A94C] truncate">
                  Звёздная пыль на сапогах
                </p>
              </div>

              {/* Live Queue Preview */}
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between text-xs text-[#918B80]">
                  <span>Далее в очереди</span>
                  <span className="font-mono tabular-nums">2 трека</span>
                </div>
                <ul className="divide-y divide-[#EFE9DE]/[0.06] rounded-xl bg-[#12110F] border border-[#EFE9DE]/[0.06]">
                  {PREVIEW_QUEUE.map((item) => (
                    <li
                      key={item.pos}
                      className="px-3 py-2 flex items-center justify-between gap-3 text-sm"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="text-xs font-mono tabular-nums text-[#918B80] w-4 shrink-0">
                          {item.pos}
                        </span>
                        <span className="text-[#EFE9DE] truncate">{item.title}</span>
                        <span className="text-xs text-[#918B80] truncate hidden sm:inline">
                          {item.artist}
                        </span>
                      </div>
                      <span className="text-xs font-mono tabular-nums text-[#918B80] shrink-0">
                        {item.duration}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </section>

        {/* 3-Column Editorial Workflow Strip */}
        <section
          id="how-it-works"
          className="grid grid-cols-1 md:grid-cols-3 gap-8 pt-12 border-t border-[#EFE9DE]/[0.08]"
        >
          <div className="space-y-2">
            <p className="text-xs font-mono tabular-nums text-[#918B80]">1</p>
            <h2 className="text-base font-medium text-[#EFE9DE]">Пульт модератора</h2>
            <p className="text-sm text-[#AAA398] leading-relaxed">
              Принимайте и отклоняйте заявки с комментарием, управляйте громкостью, лимитами гостей и выводите свой текст караоке на экран
            </p>
          </div>

          <div id="dual-screen" className="space-y-2">
            <p className="text-xs font-mono tabular-nums text-[#918B80]">2</p>
            <h2 className="text-base font-medium text-[#EFE9DE]">Второй экран с темами</h2>
            <p className="text-sm text-[#AAA398] leading-relaxed">
              Введите код Экрана на телевизоре или ноутбуке с колонками — на нём откроются плеер, караоке, очередь и QR с настраиваемыми стилями
            </p>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-mono tabular-nums text-[#918B80]">3</p>
            <h2 className="text-base font-medium text-[#EFE9DE]">Плавный эфир без пауз</h2>
            <p className="text-sm text-[#AAA398] leading-relaxed">
              Следующий трек и его текст подгружаются заранее в фоновой деке, поэтому песни сменяют друг друга мгновенно с настраиваемым сведением
            </p>
          </div>
        </section>

        {/* Supported Platforms Footnote */}
        <footer
          id="services"
          className="pt-8 border-t border-[#EFE9DE]/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs text-[#918B80]"
        >
          <p>
            Платформы: Яндекс Музыка · VK Музыка · Звук · МТС Музыка · ОК Музыка · RuTube · Zaycev.net · YouTube · SoundCloud · Spotify · Apple Music · MP3
          </p>
          <p className="whitespace-nowrap shrink-0 text-[#AAA398]">
            Поиск треков · импорт плейлистов · синхронное караоке
          </p>
        </footer>
      </main>
    </div>
  );
}
