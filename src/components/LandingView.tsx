import { ArrowRight, Loader2, Radio } from 'lucide-react';
import { useState } from 'react';
import { STUDIO_HERO_ART } from './TrackCover';

interface LandingViewProps {
  creating: boolean;
  joining: boolean;
  error: string | null;
  onCreateHostRoom: (roomName: string) => void;
  onJoinGuestRoom: (code: string) => void;
}

export function LandingView({
  creating,
  joining,
  error,
  onCreateHostRoom,
  onJoinGuestRoom,
}: LandingViewProps) {
  const [roomName, setRoomName] = useState('Главная колонка');
  const [joinCode, setJoinCode] = useState('');

  const handleHostSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onCreateHostRoom(roomName.trim() || 'Главная колонка');
  };

  const handleGuestSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = joinCode.trim().toUpperCase();
    if (!cleaned) return;
    onJoinGuestRoom(cleaned);
  };

  return (
    <div className="min-h-screen bg-[#0C0D10] text-[#F4F3EF] flex flex-col">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="border-b border-white/[0.08]">
        <div className="max-w-[1320px] mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-8">
          <span className="text-xl font-extrabold tracking-tight font-[var(--font-display)] whitespace-nowrap shrink-0">
            Эфир
          </span>

          <nav className="hidden md:flex items-center gap-7 text-sm text-[#8D909B]">
            <a href="#how-it-works" className="hover:text-[#F4F3EF] transition-colors whitespace-nowrap shrink-0">
              Как работает
            </a>
            <a href="#services" className="hover:text-[#F4F3EF] transition-colors whitespace-nowrap shrink-0">
              Сервисы
            </a>
            <a href="#guest-join" className="hover:text-[#F4F3EF] transition-colors whitespace-nowrap shrink-0">
              Войти по коду
            </a>
          </nav>

          <button
            type="button"
            disabled={creating}
            onClick={() => onCreateHostRoom(roomName.trim() || 'Главная колонка')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-[#0C0D10] font-semibold text-sm transition-colors whitespace-nowrap shrink-0"
          >
            {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Radio className="w-4 h-4" />}
            Запустить хост
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-[1320px] w-full mx-auto px-5 sm:px-8 py-10 lg:py-14 space-y-16">
        {/* Balanced 2-Column Hero Split */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-between gap-8 py-2">
            <div className="space-y-5">
              <p className="text-xs font-medium text-amber-400">
                Общий плеер с QR-очередью и модерацией
              </p>
              <h1 className="text-3xl sm:text-4xl lg:text-[46px] font-extrabold tracking-tight leading-[1.1] text-[#F4F3EF]">
                Одна колонка — музыка от всех гостей по очереди
              </h1>
              <p className="text-base text-[#9B9EA8] leading-relaxed max-w-xl">
                Откройте Эфир на главном компьютере с колонками. Гости сканируют QR-код с телефона и отправляют ссылки с любого музыкального сервиса, а вы одобряете заявки в очередь.
              </p>
            </div>

            <div className="space-y-6">
              {/* Primary Action: Launch Host Console */}
              <form onSubmit={handleHostSubmit} className="space-y-3">
                <label htmlFor="room-name-input" className="block text-xs font-medium text-[#B4B7C0]">
                  Название хост-комнаты
                </label>
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    id="room-name-input"
                    type="text"
                    maxLength={60}
                    value={roomName}
                    onChange={(e) => setRoomName(e.target.value)}
                    placeholder="Главная колонка, Гостиная, Бар..."
                    className="flex-1 min-h-[48px] px-4 py-3 rounded-xl bg-[#14161B] border border-white/[0.1] focus:border-amber-500/70 focus:outline-none text-sm text-[#F4F3EF] placeholder:text-[#5B5E69]"
                  />
                  <button
                    type="submit"
                    disabled={creating}
                    className="min-h-[48px] inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-[#0C0D10] font-semibold text-sm transition-colors whitespace-nowrap shrink-0"
                  >
                    {creating ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Radio className="w-4 h-4" />
                    )}
                    Создать хост
                  </button>
                </div>
              </form>

              {/* Hairline Divider + Join by Code for Guests */}
              <div id="guest-join" className="pt-5 border-t border-white/[0.08] space-y-2.5">
                <p className="text-xs font-medium text-[#9B9EA8]">
                  Или введите код комнаты, если вы гость
                </p>
                <form onSubmit={handleGuestSubmit} className="flex gap-2.5">
                  <input
                    type="text"
                    maxLength={12}
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    placeholder="Код комнаты (например, K7M4P9)"
                    className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-[#14161B] border border-white/[0.09] focus:border-amber-500/70 focus:outline-none text-sm font-mono tracking-wider text-[#F4F3EF] placeholder:font-sans placeholder:tracking-normal placeholder:text-[#5B5E69]"
                  />
                  <button
                    type="submit"
                    disabled={joining || !joinCode.trim()}
                    className="min-h-[46px] inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] disabled:opacity-40 border border-white/[0.09] text-sm font-medium text-[#F4F3EF] transition-colors whitespace-nowrap shrink-0"
                  >
                    {joining ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Войти'}
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </form>
              </div>

              {error ? (
                <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/25 rounded-xl px-4 py-2.5">
                  {error}
                </p>
              ) : null}
            </div>
          </div>

          {/* Right Visual Anchor: Studio Lounge Photography */}
          <div className="lg:col-span-6 relative rounded-2xl overflow-hidden border border-white/[0.08] min-h-[320px] lg:min-h-[460px] bg-[#14161B]">
            <img
              src={STUDIO_HERO_ART}
              alt="Аудиосистема хоста с колонками"
              className="w-full h-full object-cover lg:h-full"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0C0D10]/90 via-[#0C0D10]/20 to-transparent" />
            <div className="absolute bottom-0 inset-x-0 p-6 sm:p-7 space-y-2">
              <p className="text-xs font-medium text-amber-400">Пульт ведущего</p>
              <p className="text-sm sm:text-base text-[#F4F3EF] font-medium leading-snug max-w-md">
                Никаких переподключений Bluetooth. Хост управляет звуком, а гости добавляют любимые треки со своих смартфонов.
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
            <p className="text-xs font-mono tabular-nums text-amber-400">01</p>
            <h2 className="text-base font-bold text-[#F4F3EF]">Главный компьютер — хост</h2>
            <p className="text-sm text-[#9B9EA8] leading-relaxed">
              Подключите колонки к хосту и выведите QR-код на экран или монитор. Регистрация не требуется.
            </p>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-mono tabular-nums text-amber-400">02</p>
            <h2 className="text-base font-bold text-[#F4F3EF]">Гости шлют ссылки по QR</h2>
            <p className="text-sm text-[#9B9EA8] leading-relaxed">
              После сканирования открывается мобильная форма. Можно вставить ссылку из любого сервиса и подписать своё имя.
            </p>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-mono tabular-nums text-amber-400">03</p>
            <h2 className="text-base font-bold text-[#F4F3EF]">Модерация и строгая очередь</h2>
            <p className="text-sm text-[#9B9EA8] leading-relaxed">
              Каждая заявка сначала попадает на проверку хосту. Одобренные композиции встают в очередь и играют друг за другом.
            </p>
          </div>
        </section>

        {/* Supported Services Footnote */}
        <section
          id="services"
          className="pt-8 border-t border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs text-[#8D909B]"
        >
          <p>
            Платформы: Яндекс Музыка · VK Музыка · Звук · МТС Музыка · ОК Музыка · RuTube · Zaycev.net · YouTube · SoundCloud · Spotify · Apple Music · MP3
          </p>
          <p className="whitespace-nowrap shrink-0">
            Поиск песен по названию · полное воспроизведение в плеере хоста
          </p>
        </section>
      </main>
    </div>
  );
}
