import { ArrowRight, Loader2, Monitor, Radio } from 'lucide-react';
import { useState } from 'react';
import type { ScreenEffectsConfig } from '../shared/types';
import { ScreenEffectsCanvas } from './ScreenEffectsCanvas';
import { STUDIO_HERO_ART } from './TrackCover';

const LANDING_AMBIENT_FX: ScreenEffectsConfig = {
  type: 'dust',
  intensity: 'low',
  speed: 0.75,
  wind: 0.12,
  opacity: 0.42,
  reactToPlayback: false,
  applyToSite: true,
  colorOverride: null,
};

interface LandingViewProps {
  creating: boolean;
  joining: boolean;
  error: string | null;
  onCreateHostRoom: (roomName: string) => void;
  onJoinByCode: (code: string) => void;
}

export function LandingView({
  creating,
  joining,
  error,
  onCreateHostRoom,
  onJoinByCode,
}: LandingViewProps) {
  const [roomName, setRoomName] = useState('Главная колонка');
  const [joinCode, setJoinCode] = useState('');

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

  return (
    <div className="min-h-screen bg-[#090E14] text-slate-100 flex flex-col relative">
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
        <ScreenEffectsCanvas
          config={LANDING_AMBIENT_FX}
          isPlaying
          accentColor="#2DD4BF"
        />
      </div>

      {/* Strict 3-Zone Top Bar Contract */}
      <header className="relative z-10 border-b border-white/[0.08]">
        <div className="max-w-[1320px] mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-8">
          <span className="text-xl font-extrabold tracking-tight font-[var(--font-display)] text-slate-50 whitespace-nowrap shrink-0">
            Эфир
          </span>

          <nav className="hidden md:flex items-center gap-7 text-sm text-slate-400">
            <a href="#how-it-works" className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0">
              Как работает
            </a>
            <a href="#dual-screen" className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0">
              Экран и модератор
            </a>
            <a href="#services" className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0">
              Сервисы
            </a>
            <a href="#join-by-code" className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0">
              Войти по коду
            </a>
          </nav>

          <button
            type="button"
            disabled={creating}
            onClick={() => onCreateHostRoom(roomName.trim() || 'Главная колонка')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-teal-400 hover:bg-teal-300 disabled:opacity-50 text-[#061314] font-semibold text-sm transition-colors whitespace-nowrap shrink-0"
          >
            {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Radio className="w-4 h-4" />}
            Создать комнату
          </button>
        </div>
      </header>

      <main className="relative z-10 flex-1 max-w-[1320px] w-full mx-auto px-5 sm:px-8 py-10 lg:py-14 space-y-16">
        {/* Balanced 2-Column Hero Split */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-between gap-8 py-2">
            <div className="space-y-5">
              <p className="text-xs font-medium text-teal-400">
                Общий плеер · Караоке · Режим Экран + Модератор
              </p>
              <h1 className="text-3xl sm:text-4xl lg:text-[46px] font-extrabold tracking-tight leading-[1.1] text-slate-50">
                Музыка, караоке и живая очередь без пауз между треками
              </h1>
              <p className="text-base text-slate-400 leading-relaxed max-w-xl">
                Запустите комнату на телефоне или ноутбуке как модератор, а по отдельному коду подключите телевизор или компьютер с колонками как красивый Экран. Гости присылают песни по QR-коду.
              </p>
            </div>

            <div className="space-y-6">
              {/* Primary Action: Create Room */}
              <form onSubmit={handleHostSubmit} className="space-y-2.5">
                <label htmlFor="room-name-input" className="block text-xs font-medium text-slate-300">
                  1. Создать комнату (вы станете хостом-модератором)
                </label>
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    id="room-name-input"
                    type="text"
                    maxLength={60}
                    value={roomName}
                    onChange={(e) => setRoomName(e.target.value)}
                    placeholder="Главная колонка, Гостиная, Бар..."
                    className="flex-1 min-h-[48px] px-4 py-3 rounded-xl bg-[#111822] border border-white/[0.1] focus:border-teal-400/70 focus:outline-none text-sm text-slate-100 placeholder:text-slate-500"
                  />
                  <button
                    type="submit"
                    disabled={creating}
                    className="min-h-[48px] inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-teal-400 hover:bg-teal-300 disabled:opacity-50 text-[#061314] font-semibold text-sm transition-colors whitespace-nowrap shrink-0"
                  >
                    {creating ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Radio className="w-4 h-4" />
                    )}
                    Создать комнату
                  </button>
                </div>
              </form>

              {/* Smart Unified Join Input: Guest Code OR Screen Code */}
              <div id="join-by-code" className="pt-5 border-t border-white/[0.08] space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-slate-300">
                    2. Войти по коду (Гость или Второй Экран)
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-sky-300">
                    <Monitor className="w-3.5 h-3.5" />
                    Код TV… откроет режим Экрана
                  </span>
                </div>
                <form onSubmit={handleJoinSubmit} className="flex gap-2.5">
                  <input
                    type="text"
                    maxLength={12}
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    placeholder="Код комнаты или код Экрана (TV…)"
                    className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-[#111822] border border-white/[0.09] focus:border-teal-400/70 focus:outline-none text-sm font-mono tracking-wider text-slate-100 placeholder:font-sans placeholder:tracking-normal placeholder:text-slate-500"
                  />
                  <button
                    type="submit"
                    disabled={joining || !joinCode.trim()}
                    className="min-h-[46px] inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] disabled:opacity-40 border border-white/[0.09] text-sm font-medium text-slate-100 transition-colors whitespace-nowrap shrink-0"
                  >
                    {joining ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Войти'}
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </form>
              </div>

              {error ? (
                <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded-xl px-4 py-2.5">
                  {error}
                </p>
              ) : null}
            </div>
          </div>

          {/* Right Visual Anchor */}
          <div className="lg:col-span-6 relative rounded-2xl overflow-hidden border border-white/[0.08] min-h-[320px] lg:min-h-[460px] bg-[#111822]">
            <img
              src={STUDIO_HERO_ART}
              alt="Аудиосистема и экран эфира"
              className="w-full h-full object-cover lg:h-full"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#090E14]/95 via-[#090E14]/30 to-transparent" />
            <div className="absolute bottom-0 inset-x-0 p-6 sm:p-7 space-y-2">
              <p className="text-xs font-medium text-teal-300">Два экрана — один пульт</p>
              <p className="text-sm sm:text-base text-slate-100 font-medium leading-snug max-w-md">
                Подключите телевизор или компьютер с колонками по коду Экрана, а управляйте звуком, текстом караоке и заявками гостей прямо со своего устройства.
              </p>
            </div>
          </div>
        </section>

        {/* Clean 3-Column Editorial Workflow Strip */}
        <section
          id="how-it-works"
          className="grid grid-cols-1 md:grid-cols-3 gap-8 pt-10 border-t border-white/[0.08]"
        >
          <div className="space-y-2">
            <p className="text-xs font-mono tabular-nums text-teal-400">01</p>
            <h2 className="text-base font-bold text-slate-50">Пульт модератора</h2>
            <p className="text-sm text-slate-400 leading-relaxed">
              Принимайте треки, регулируйте громкость, настраивайте время автовыхода гостей и выводите свой текст караоке на экран в один клик.
            </p>
          </div>

          <div id="dual-screen" className="space-y-2">
            <p className="text-xs font-mono tabular-nums text-sky-400">02</p>
            <h2 className="text-base font-bold text-slate-50">Второй Экран с анимациями</h2>
            <p className="text-sm text-slate-400 leading-relaxed">
              Введите код Экрана на втором устройстве — оно покажет анимированный плеер, караоке и очередь, а модератор сможет скрыть лишние блоки.
            </p>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-mono tabular-nums text-emerald-400">03</p>
            <h2 className="text-base font-bold text-slate-50">Предзагрузка без пауз</h2>
            <p className="text-sm text-slate-400 leading-relaxed">
              Следующий трек и его текст подгружаются заранее в фоновой деке, поэтому песни сменяют друг друга мгновенно и играют полностью.
            </p>
          </div>
        </section>

        {/* Supported Services Footnote */}
        <section
          id="services"
          className="pt-8 border-t border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs text-slate-400"
        >
          <p>
            Платформы: Яндекс Музыка · VK Музыка · Звук · МТС Музыка · ОК Музыка · RuTube · Zaycev.net · YouTube · SoundCloud · Spotify · Apple Music · MP3
          </p>
          <p className="whitespace-nowrap shrink-0 text-slate-300">
            Поиск песен · синхронное караоке · полное воспроизведение
          </p>
        </section>
      </main>
    </div>
  );
}
