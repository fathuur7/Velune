import { useState } from "react";
import { Play, Shuffle, Pencil, Trash2, Check, X, ListMusic, Loader2 } from "lucide-react";
import type {
  AlbumDetail,
  ArtistDetail,
  LocalPlaylistDetail,
  PlaylistDetail,
  Track,
} from "../types/music";
import { MediaCard } from "./MediaCard";
import { TrackRow } from "./TrackRow";
import type { TrackActionProps } from "./BrowseViews";

export function AlbumDetailView({
  detail,
  loading,
  error,
  actions,
}: {
  detail: AlbumDetail | null;
  loading: boolean;
  error: string | null;
  actions: TrackActionProps;
}) {
  if (loading) return <DetailSkeleton />;
  if (error || !detail) {
    return <div className="p-8 text-sm text-[#e98c8c]">{error ?? "Album unavailable."}</div>;
  }

  return (
    <div className="relative pb-28">
      {/* Zero-blur radial tonal top wash */}
      <div
        className="relative overflow-hidden px-7 pt-6 pb-9"
        style={{
          background:
            "radial-gradient(ellipse 62% 110% at 16% 10%, rgba(var(--accent-rgb), 0.22) 0%, rgba(var(--accent-rgb), 0.06) 46%, transparent 76%), linear-gradient(180deg, var(--tonal-bg) 0%, rgba(7,7,7,0.92) 82%, #070707 100%)",
        }}
      >
        <div className="relative z-10 max-w-[1360px] mx-auto flex flex-col md:flex-row gap-7 items-start md:items-end">
          <div className="p-[4px] rounded-[22px] bg-white/[0.06] ring-1 ring-white/[0.12] shadow-[0_24px_60px_rgba(0,0,0,0.68)] shrink-0">
            <img
              src={detail.thumbnail}
              alt={detail.title}
              className="w-52 h-52 rounded-[18px] object-cover bg-[#1a1a19]"
            />
          </div>
          <div className="space-y-3 min-w-0 flex-1">
            <h1 className="font-display text-4xl font-bold tracking-[-0.03em] text-[#f5f5f4] leading-tight">
              {detail.title}
            </h1>
            <div className="flex flex-wrap items-center gap-1.5 text-sm text-[#9b9994]">
              {detail.artists.map((a, idx) => (
                <span key={`${a.name}-${idx}`}>
                  {idx > 0 && ", "}
                  {a.browseId ? (
                    <button
                      type="button"
                      onClick={() => actions.onOpenArtist(a.browseId!)}
                      className="text-[#f5f5f4] hover:underline font-medium"
                    >
                      {a.name}
                    </button>
                  ) : (
                    <span className="text-[#f5f5f4] font-medium">{a.name}</span>
                  )}
                </span>
              ))}
              {detail.year && <span>· {detail.year}</span>}
              <span>· {detail.tracks.length} songs</span>
            </div>
            {detail.description && (
              <p className="text-xs text-[#9b9994] line-clamp-2 max-w-xl leading-relaxed">
                {detail.description}
              </p>
            )}
            <div className="flex items-center gap-2.5 pt-2">
              <button
                type="button"
                disabled={detail.tracks.length === 0}
                onClick={() => actions.onPlayTrack(detail.tracks[0], detail.tracks)}
                className="pressable inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-[#f5f5f4] text-[#0b0b0b] text-sm font-semibold hover:brightness-95 disabled:opacity-35"
              >
                <Play className="w-4 h-4 fill-current" />
                Play
              </button>
              <button
                type="button"
                disabled={detail.tracks.length === 0}
                onClick={() => {
                  const s = [...detail.tracks].sort(() => Math.random() - 0.5);
                  actions.onPlayTrack(s[0], s);
                }}
                className="pressable inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[var(--pill-bg)] text-[var(--accent)] text-sm font-medium disabled:opacity-35"
              >
                <Shuffle className="w-4 h-4" />
                Shuffle
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="px-7 max-w-[1360px] mx-auto space-y-0.5">
        {detail.tracks.map((track, idx) => (
          <TrackRow
            key={`${track.videoId}-${idx}`}
            track={track}
            index={idx}
            isCurrent={actions.currentVideoId === track.videoId}
            isPlaying={actions.isPlaying}
            isLiked={actions.likedIds.has(track.videoId)}
            isCached={actions.cachedIds.has(track.videoId)}
            isPinned={actions.pinnedIds.has(track.videoId)}
            isDownloading={actions.downloadingIds.has(track.videoId)}
            localPlaylists={actions.localPlaylists}
            onPlay={(t) => actions.onPlayTrack(t, detail.tracks)}
            onToggleLike={actions.onToggleLike}
            onDownload={actions.onDownload}
            onPlayNext={actions.onPlayNext}
            onAddToQueue={actions.onAddToQueue}
            onStartRadio={actions.onStartRadio}
            onAddToPlaylist={actions.onAddToPlaylist}
            onOpenArtist={actions.onOpenArtist}
            onOpenAlbum={actions.onOpenAlbum}
          />
        ))}
      </div>
    </div>
  );
}

export function PlaylistDetailView({
  detail,
  loading,
  loadingMore = false,
  error,
  onLoadMore,
  actions,
}: {
  detail: PlaylistDetail | null;
  loading: boolean;
  loadingMore?: boolean;
  error: string | null;
  onLoadMore?: () => void;
  actions: TrackActionProps;
}) {
  if (loading) return <DetailSkeleton />;
  if (error || !detail) {
    return <div className="p-8 text-sm text-[#e98c8c]">{error ?? "Playlist unavailable."}</div>;
  }

  return (
    <div className="relative pb-28">
      <div
        className="relative overflow-hidden px-7 pt-6 pb-9"
        style={{
          background:
            "radial-gradient(ellipse 62% 110% at 16% 10%, rgba(var(--accent-rgb), 0.22) 0%, rgba(var(--accent-rgb), 0.06) 46%, transparent 76%), linear-gradient(180deg, var(--tonal-bg) 0%, rgba(7,7,7,0.92) 82%, #070707 100%)",
        }}
      >
        <div className="relative z-10 max-w-[1360px] mx-auto flex flex-col md:flex-row gap-7 items-start md:items-end">
          <div className="p-[4px] rounded-[22px] bg-white/[0.06] ring-1 ring-white/[0.12] shadow-[0_24px_60px_rgba(0,0,0,0.68)] shrink-0">
            <img
              src={detail.thumbnail}
              alt={detail.title}
              className="w-52 h-52 rounded-[18px] object-cover bg-[#1a1a19]"
            />
          </div>
          <div className="space-y-3 min-w-0 flex-1">
            <h1 className="font-display text-4xl font-bold tracking-[-0.03em] text-[#f5f5f4] leading-tight">
              {detail.title}
            </h1>
            <div className="text-sm text-[#9b9994]">
              {detail.author}
              {detail.trackCountText ? ` · ${detail.trackCountText}` : ` · ${detail.tracks.length} songs`}
            </div>
            {detail.description && (
              <p className="text-xs text-[#9b9994] line-clamp-2 max-w-xl leading-relaxed">
                {detail.description}
              </p>
            )}
            <div className="flex items-center gap-2.5 pt-2">
              <button
                type="button"
                disabled={detail.tracks.length === 0}
                onClick={() => actions.onPlayTrack(detail.tracks[0], detail.tracks)}
                className="pressable inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-[#f5f5f4] text-[#0b0b0b] text-sm font-semibold hover:brightness-95 disabled:opacity-35"
              >
                <Play className="w-4 h-4 fill-current" />
                Play
              </button>
              <button
                type="button"
                disabled={detail.tracks.length === 0}
                onClick={() => {
                  const s = [...detail.tracks].sort(() => Math.random() - 0.5);
                  actions.onPlayTrack(s[0], s);
                }}
                className="pressable inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[var(--pill-bg)] text-[var(--accent)] text-sm font-medium disabled:opacity-35"
              >
                <Shuffle className="w-4 h-4" />
                Shuffle
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="px-7 max-w-[1360px] mx-auto space-y-0.5">
        {detail.tracks.map((track, idx) => (
          <TrackRow
            key={`${track.videoId}-${idx}`}
            track={track}
            index={idx}
            isCurrent={actions.currentVideoId === track.videoId}
            isPlaying={actions.isPlaying}
            isLiked={actions.likedIds.has(track.videoId)}
            isCached={actions.cachedIds.has(track.videoId)}
            isPinned={actions.pinnedIds.has(track.videoId)}
            isDownloading={actions.downloadingIds.has(track.videoId)}
            localPlaylists={actions.localPlaylists}
            onPlay={(t) => actions.onPlayTrack(t, detail.tracks)}
            onToggleLike={actions.onToggleLike}
            onDownload={actions.onDownload}
            onPlayNext={actions.onPlayNext}
            onAddToQueue={actions.onAddToQueue}
            onStartRadio={actions.onStartRadio}
            onAddToPlaylist={actions.onAddToPlaylist}
            onOpenArtist={actions.onOpenArtist}
            onOpenAlbum={actions.onOpenAlbum}
          />
        ))}
        {detail.continuation && onLoadMore && (
          <div className="pt-5 flex justify-center">
            <button
              type="button"
              onClick={onLoadMore}
              disabled={loadingMore}
              className="pressable inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-[#161615] hover:bg-[#1f1f1d] text-xs font-medium text-[#d6d3ce] disabled:opacity-50"
            >
              {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {loadingMore ? "Loading more tracks…" : "Load more tracks"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export function ArtistDetailView({
  detail,
  loading,
  error,
  actions,
}: {
  detail: ArtistDetail | null;
  loading: boolean;
  error: string | null;
  actions: TrackActionProps;
}) {
  if (loading) return <DetailSkeleton />;
  if (error || !detail) {
    return <div className="p-8 text-sm text-[#e98c8c]">{error ?? "Artist unavailable."}</div>;
  }

  return (
    <div className="pb-28 space-y-8">
      <div
        className="relative overflow-hidden px-7 pt-6 pb-9"
        style={{
          background:
            "radial-gradient(ellipse 62% 110% at 16% 10%, rgba(var(--accent-rgb), 0.22) 0%, rgba(var(--accent-rgb), 0.06) 46%, transparent 76%), linear-gradient(180deg, var(--tonal-bg) 0%, rgba(7,7,7,0.92) 82%, #070707 100%)",
        }}
      >
        <div className="relative z-10 max-w-[1440px] mx-auto flex flex-col md:flex-row gap-7 items-start md:items-end">
          <div className="p-[4px] rounded-full bg-white/[0.06] ring-1 ring-white/[0.14] shadow-[0_20px_50px_rgba(0,0,0,0.65)] shrink-0">
            <img
              src={detail.thumbnail}
              alt={detail.name}
              className="w-44 h-44 rounded-full object-cover bg-[#1a1a19]"
            />
          </div>
          <div className="space-y-3 min-w-0 flex-1">
            <h1 className="font-display text-4xl font-bold tracking-[-0.03em] text-[#f5f5f4]">
              {detail.name}
            </h1>
            {detail.subscribers && (
              <div className="text-sm text-[#9b9994]">{detail.subscribers}</div>
            )}
            {detail.description && (
              <p className="text-xs text-[#9b9994] line-clamp-2 max-w-2xl leading-relaxed">
                {detail.description}
              </p>
            )}
            {detail.topSongs.length > 0 && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => actions.onPlayTrack(detail.topSongs[0], detail.topSongs)}
                  className="pressable inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-[#f5f5f4] text-[#0b0b0b] text-sm font-semibold hover:brightness-95"
                >
                  <Play className="w-4 h-4 fill-current" />
                  Play top songs
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="px-7 max-w-[1440px] mx-auto space-y-9">
        {detail.topSongs.length > 0 && (
          <section className="space-y-3">
            <h2 className="font-display text-[22px] font-semibold tracking-[-0.02em] text-[#f5f5f4]">
              Top songs
            </h2>
            <div className="space-y-0.5">
              {detail.topSongs.map((track, idx) => (
                <TrackRow
                  key={`${track.videoId}-${idx}`}
                  track={track}
                  index={idx}
                  isCurrent={actions.currentVideoId === track.videoId}
                  isPlaying={actions.isPlaying}
                  isLiked={actions.likedIds.has(track.videoId)}
                  isCached={actions.cachedIds.has(track.videoId)}
                  isPinned={actions.pinnedIds.has(track.videoId)}
                  isDownloading={actions.downloadingIds.has(track.videoId)}
                  localPlaylists={actions.localPlaylists}
                  onPlay={(t) => actions.onPlayTrack(t, detail.topSongs)}
                  onToggleLike={actions.onToggleLike}
                  onDownload={actions.onDownload}
                  onPlayNext={actions.onPlayNext}
                  onAddToQueue={actions.onAddToQueue}
                  onStartRadio={actions.onStartRadio}
                  onAddToPlaylist={actions.onAddToPlaylist}
                  onOpenArtist={actions.onOpenArtist}
                  onOpenAlbum={actions.onOpenAlbum}
                />
              ))}
            </div>
          </section>
        )}

        {detail.sections.map((sec, idx) => (
          <section key={`${sec.title}-${idx}`} className="space-y-3.5">
            <h2 className="font-display text-[22px] font-semibold tracking-[-0.02em] text-[#f5f5f4]">
              {sec.title}
            </h2>
            <div className="flex gap-4 overflow-x-auto pb-2 no-scrollbar">
              {sec.items.map((item, j) => (
                <MediaCard
                  key={`${item.kind}-${j}`}
                  item={item}
                  onPlayTrack={(t) => actions.onPlayTrack(t)}
                  onOpenAlbum={actions.onOpenAlbum}
                  onOpenArtist={actions.onOpenArtist}
                  onOpenPlaylist={actions.onOpenPlaylist}
                />
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

export function LocalPlaylistView({
  detail,
  loading,
  actions,
  onRename,
  onDelete,
  onRemoveTrack,
  onReorderTrack,
}: {
  detail: LocalPlaylistDetail | null;
  loading: boolean;
  actions: TrackActionProps;
  onRename: (playlistId: string, name: string) => Promise<void>;
  onDelete: (playlistId: string) => Promise<void>;
  onRemoveTrack: (playlistId: string, videoId: string) => Promise<void>;
  onReorderTrack?: (playlistId: string, fromIndex: number, toIndex: number) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [dragFromIdx, setDragFromIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  if (loading) return <DetailSkeleton />;
  if (!detail) {
    return <div className="p-8 text-sm text-[#9b9994]">Playlist not found.</div>;
  }

  const { playlist, tracks } = detail;

  return (
    <div className="relative pb-28">
      <div
        className="relative overflow-hidden px-7 pt-6 pb-9"
        style={{
          background:
            "radial-gradient(ellipse 62% 110% at 16% 10%, rgba(var(--accent-rgb), 0.22) 0%, rgba(var(--accent-rgb), 0.06) 46%, transparent 76%), linear-gradient(180deg, var(--tonal-bg) 0%, rgba(7,7,7,0.92) 82%, #070707 100%)",
        }}
      >
        <div className="relative z-10 max-w-[1360px] mx-auto flex flex-col md:flex-row gap-7 items-start md:items-end">
          <div className="p-[4px] rounded-[22px] bg-white/[0.06] ring-1 ring-white/[0.12] shadow-[0_24px_56px_rgba(0,0,0,0.65)] shrink-0">
            <div className="w-48 h-48 rounded-[18px] overflow-hidden bg-[#181817] flex items-center justify-center">
              {playlist.coverThumbnail ? (
                <img
                  src={playlist.coverThumbnail}
                  alt={playlist.name}
                  className="w-full h-full object-cover"
                />
              ) : (
                <ListMusic className="w-12 h-12 text-[#63615c]" />
              )}
            </div>
          </div>
          <div className="space-y-3 min-w-0 flex-1">
            {editing ? (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!draftName.trim()) return;
                  await onRename(playlist.id, draftName.trim());
                  setEditing(false);
                }}
                className="flex items-center gap-2 max-w-md"
              >
                <input
                  type="text"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  autoFocus
                  className="flex-1 px-3.5 py-1.5 rounded-xl bg-[#1a1a19] ring-1 ring-[var(--accent)] text-xl font-bold text-white outline-none"
                />
                <button
                  type="submit"
                  className="pressable p-2 rounded-full bg-[#f5f5f4] text-[#0b0b0b]"
                  title="Save"
                >
                  <Check className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="pressable p-2 rounded-full bg-white/10 text-white"
                  title="Cancel"
                >
                  <X className="w-4 h-4" />
                </button>
              </form>
            ) : (
              <h1 className="font-display text-4xl font-bold tracking-[-0.03em] text-[#f5f5f4]">
                {playlist.name}
              </h1>
            )}
            <div className="text-sm text-[#a09d97] font-num">
              Local playlist · {tracks.length} songs
            </div>
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                disabled={tracks.length === 0}
                onClick={() => actions.onPlayTrack(tracks[0], tracks)}
                className="pressable inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-[#f5f5f4] text-[#0b0b0b] text-sm font-semibold hover:brightness-95 disabled:opacity-35"
              >
                <Play className="w-4 h-4 fill-current" />
                Play
              </button>
              <button
                type="button"
                disabled={tracks.length === 0}
                onClick={() => {
                  const s = [...tracks].sort(() => Math.random() - 0.5);
                  actions.onPlayTrack(s[0], s);
                }}
                className="pressable velune-specular inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[var(--pill-bg)] border border-[var(--pill-border)] text-[var(--accent)] text-sm font-medium disabled:opacity-35"
              >
                <Shuffle className="w-4 h-4" />
                Shuffle
              </button>
              <button
                type="button"
                onClick={() => {
                  setDraftName(playlist.name);
                  setEditing(true);
                }}
                className="pressable inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.07] text-xs font-medium text-[#d6d3ce]"
              >
                <Pencil className="w-3.5 h-3.5" />
                Rename
              </button>
              <button
                type="button"
                onClick={() => onDelete(playlist.id)}
                className="pressable inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.07] text-xs font-medium text-[#e98c8c]"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="px-7 max-w-[1360px] mx-auto">
      {tracks.length === 0 ? (
        <p className="py-10 text-sm text-[#63615c]">
          No songs in this playlist yet. Use the menu on any track to add songs here.
        </p>
      ) : (
        <div className="space-y-0.5">
          {tracks.map((track: Track, idx: number) => {
            const isDragging = dragFromIdx === idx;
            const isDropTarget = dragOverIdx === idx && dragFromIdx !== null && dragFromIdx !== idx;
            return (
              <div
                key={`${track.videoId}-${idx}`}
                draggable={Boolean(onReorderTrack)}
                onDragStart={(e) => {
                  if (!onReorderTrack) return;
                  setDragFromIdx(idx);
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", String(idx));
                }}
                onDragOver={(e) => {
                  if (!onReorderTrack) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  if (dragOverIdx !== idx) setDragOverIdx(idx);
                }}
                onDragLeave={() => {
                  if (dragOverIdx === idx) setDragOverIdx(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (onReorderTrack && dragFromIdx !== null && dragFromIdx !== idx) {
                    void onReorderTrack(playlist.id, dragFromIdx, idx);
                  }
                  setDragFromIdx(null);
                  setDragOverIdx(null);
                }}
                onDragEnd={() => {
                  setDragFromIdx(null);
                  setDragOverIdx(null);
                }}
                className={`rounded-xl transition-opacity ${isDragging ? "opacity-40" : ""} ${
                  isDropTarget ? "border-t-2 border-[var(--accent)]" : "border-t-2 border-transparent"
                }`}
              >
                <TrackRow
                  track={track}
                  index={idx}
                  isCurrent={actions.currentVideoId === track.videoId}
                  isPlaying={actions.isPlaying}
                  isLiked={actions.likedIds.has(track.videoId)}
                  isCached={actions.cachedIds.has(track.videoId)}
                  isPinned={actions.pinnedIds.has(track.videoId)}
                  isDownloading={actions.downloadingIds.has(track.videoId)}
                  localPlaylists={actions.localPlaylists}
                  onPlay={(t) => actions.onPlayTrack(t, tracks)}
                  onToggleLike={actions.onToggleLike}
                  onDownload={actions.onDownload}
                  onPlayNext={actions.onPlayNext}
                  onAddToQueue={actions.onAddToQueue}
                  onStartRadio={actions.onStartRadio}
                  onAddToPlaylist={actions.onAddToPlaylist}
                  onOpenArtist={actions.onOpenArtist}
                  onOpenAlbum={actions.onOpenAlbum}
                  onRemoveAction={() => onRemoveTrack(playlist.id, track.videoId)}
                  removeLabel="Remove from playlist"
                />
              </div>
            );
          })}
        </div>
      )}
      </div>
    </div>
  );
}

function DetailSkeleton() {
  return (
    <div className="px-7 py-6 space-y-6 animate-pulse">
      <div className="flex gap-6 items-end">
        <div className="w-48 h-48 rounded-2xl bg-white/[0.05]" />
        <div className="space-y-3 flex-1">
          <div className="h-9 w-72 rounded bg-white/[0.06]" />
          <div className="h-4 w-48 rounded bg-white/[0.04]" />
        </div>
      </div>
      <div className="space-y-2">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="h-14 rounded-xl bg-white/[0.04]" />
        ))}
      </div>
    </div>
  );
}
