import { ArrowLeft, Clock, Flame, Headphones, Music2, Play, Sparkles } from 'lucide-react';
import type { ListeningStats, Track } from '../types/music';
import { ArtworkImage } from './ArtworkImage';

interface ReplayViewProps {
  stats: ListeningStats;
  onBack: () => void;
  onPlayTrack: (track: Track, list?: Track[]) => void;
}

export function ReplayView({ stats, onBack, onPlayTrack }: ReplayViewProps) {
  const minutes = Math.floor(stats.totalSecondsListened / 60);
  const topArtists = stats.topArtists || [];
  const topGenres = stats.topGenres || [];
  const maxGenrePlays = Math.max(1, ...topGenres.map((g) => g.playCount));

  return (
    <div className="px-4 sm:px-8 pt-5 pb-14 max-w-5xl mx-auto space-y-7">
      <header className="flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBack}
          className="px-3.5 py-2 rounded-full bg-[#1A1A1A] hover:bg-[#242424] border border-white/[0.08] text-white text-xs font-medium flex items-center gap-1.5 transition-colors"
        >
          <ArrowLeft size={14} />
          <span>Back</span>
        </button>
        <div className="px-3 py-1 rounded-full bg-amber-400/15 border border-amber-300/30 text-amber-200 text-[11px] font-semibold tracking-wider">
          REPLAY &apos;26
        </div>
      </header>

      {/* Hero Summary Card */}
      <section
        className="rounded-3xl border border-white/[0.09] p-6 sm:p-8 space-y-6"
        style={{
          backgroundImage: 'linear-gradient(135deg, #271C0F 0%, #141416 55%, #0D1117 100%)',
        }}
      >
        <div className="space-y-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300">
            <Sparkles size={13} />
            <span>Your Year in Sound</span>
          </div>
          <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-white">
            {minutes.toLocaleString()} minutes
          </h1>
          <p className="text-sm text-[#9CA3AF]">
            {stats.totalPlays} total {stats.totalPlays === 1 ? 'play' : 'plays'} across your listening sessions.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <div className="rounded-2xl bg-black/35 border border-white/[0.08] p-4 space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] text-[#9CA3AF] font-medium">
              <Flame size={13} className="text-amber-300" />
              <span>Streak</span>
            </div>
            <div className="font-display font-mono-num text-xl font-bold text-white">
              {stats.dailyStreak || 0} {stats.dailyStreak === 1 ? 'day' : 'days'}
            </div>
          </div>

          <div className="rounded-2xl bg-black/35 border border-white/[0.08] p-4 space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] text-[#9CA3AF] font-medium">
              <Clock size={13} className="text-amber-300" />
              <span>Peak Listening</span>
            </div>
            <div className="font-display text-lg font-bold text-white truncate">
              {stats.peakPeriod || 'Evening'}
            </div>
          </div>

          <div className="col-span-2 sm:col-span-1 rounded-2xl bg-black/35 border border-white/[0.08] p-4 space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] text-[#9CA3AF] font-medium">
              <Headphones size={13} className="text-amber-300" />
              <span>Top Genre</span>
            </div>
            <div className="font-display text-lg font-bold text-white truncate">
              {topGenres[0]?.genre || '—'}
            </div>
          </div>
        </div>
      </section>

      {/* Top Song */}
      {stats.topSong && (
        <section className="space-y-3">
          <h2 className="font-display text-lg font-bold text-white">Most Played Track</h2>
          <button
            type="button"
            onClick={() => onPlayTrack({ ...stats.topSong!.track })}
            className="w-full rounded-3xl bg-[#121212] hover:bg-[#181818] border border-white/[0.08] p-4 sm:p-5 flex items-center gap-4 text-left transition-colors group"
          >
            <ArtworkImage
              src={stats.topSong.track.artwork_url}
              alt={stats.topSong.track.title}
              className="w-20 h-20 rounded-2xl shrink-0 border border-white/[0.08]"
              iconSize={26}
            />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-amber-300 uppercase tracking-wider">
                #1 On Repeat
              </div>
              <div className="font-display text-xl font-bold text-white truncate mt-0.5">
                {stats.topSong.track.title}
              </div>
              <div className="text-sm text-[#9CA3AF] truncate">
                {stats.topSong.track.artist} · {stats.topSong.playCount} plays
              </div>
            </div>
            <span className="w-11 h-11 rounded-full bg-white text-black flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
              <Play size={18} fill="currentColor" className="ml-0.5" />
            </span>
          </button>
        </section>
      )}

      {/* Top Artists & Genres */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <section className="rounded-3xl bg-[#121212] border border-white/[0.07] p-5 space-y-4">
          <h2 className="font-display text-base font-bold text-white">Top Artists</h2>
          {topArtists.length === 0 ? (
            <p className="text-xs text-[#9CA3AF]">Play more songs to unlock your top artists.</p>
          ) : (
            <div className="space-y-3">
              {topArtists.slice(0, 5).map((item, idx) => (
                <div key={item.artist} className="flex items-center gap-3">
                  <span className="w-5 text-xs font-mono-num text-[#9CA3AF] font-semibold">
                    {idx + 1}
                  </span>
                  <ArtworkImage
                    src={item.artwork_url}
                    alt={item.artist}
                    className="w-10 h-10 rounded-full shrink-0 border border-white/[0.08]"
                    iconSize={16}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-white truncate">{item.artist}</div>
                    <div className="text-[11px] text-[#9CA3AF] font-mono-num">
                      {item.playCount} {item.playCount === 1 ? 'play' : 'plays'} · {Math.round(item.totalSeconds / 60)} min
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-3xl bg-[#121212] border border-white/[0.07] p-5 space-y-4">
          <h2 className="font-display text-base font-bold text-white">Top Genres</h2>
          {topGenres.length === 0 ? (
            <p className="text-xs text-[#9CA3AF]">Genre breakdown will appear as you listen.</p>
          ) : (
            <div className="space-y-3.5">
              {topGenres.slice(0, 5).map((item) => {
                const pct = Math.max(8, Math.round((item.playCount / maxGenrePlays) * 100));
                return (
                  <div key={item.genre} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-white flex items-center gap-1.5">
                        <Music2 size={12} className="text-amber-300" />
                        {item.genre}
                      </span>
                      <span className="font-mono-num text-[#9CA3AF]">{item.playCount} plays</span>
                    </div>
                    <div className="h-2 rounded-full bg-white/[0.07] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-amber-300 to-amber-500"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
