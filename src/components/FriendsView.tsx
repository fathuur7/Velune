import {
  ExternalLink,
  Loader2,
  Music2,
  Play,
  Radio,
  RefreshCw,
  Search,
  Settings,
  Users,
} from "lucide-react";
import { api, formatRelativeTime, proxyImageUrl } from "../api/tauri";
import type { FriendListenItem, FriendsActivityFeed } from "../types/music";

export interface FriendsViewProps {
  enabled: boolean;
  connectedUsername: string;
  feed: FriendsActivityFeed | null;
  loading: boolean;
  error: string | null;
  resolvingId: string | null;
  serverPort: number;
  serverToken: string;
  onRefresh: () => void;
  onPlayFriendItem: (item: FriendListenItem) => void;
  onSearchFriendItem: (item: FriendListenItem) => void;
  onOpenConnectSettings: () => void;
}

function FriendCover({
  item,
  serverPort,
  serverToken,
  sizeClass = "w-12 h-12",
}: {
  item: FriendListenItem;
  serverPort: number;
  serverToken: string;
  sizeClass?: string;
}) {
  const src = item.coverUrl ? proxyImageUrl(serverPort, serverToken, item.coverUrl) : null;
  if (src) {
    return (
      <img
        src={src}
        alt={item.trackName}
        loading="lazy"
        className={`${sizeClass} rounded-lg object-cover bg-[#1d1d1b] shrink-0`}
      />
    );
  }
  const initial = (item.username || item.artistName || "F").slice(0, 1).toUpperCase();
  return (
    <div
      className={`${sizeClass} rounded-lg bg-[#1d1d1b] text-[var(--accent)] font-display font-semibold text-base flex items-center justify-center shrink-0`}
    >
      {initial}
    </div>
  );
}

export function FriendsView({
  enabled,
  connectedUsername,
  feed,
  loading,
  error,
  resolvingId,
  serverPort,
  serverToken,
  onRefresh,
  onPlayFriendItem,
  onSearchFriendItem,
  onOpenConnectSettings,
}: FriendsViewProps) {
  const isConnected = enabled && Boolean(connectedUsername.trim());
  const liveItems = (feed?.items ?? []).filter((i) => i.isPlayingNow);
  const recentItems = (feed?.items ?? []).filter((i) => !i.isPlayingNow);

  if (!isConnected) {
    return (
      <div className="px-7 pt-2 pb-16 max-w-[920px] mx-auto space-y-8">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-[-0.025em] text-[#f5f5f4]">
            Friends
          </h1>
          <p className="text-sm text-[#9b9994] mt-1">
            See what people you follow on ListenBrainz are listening to and scrobble your own plays automatically.
          </p>
        </div>

        <div className="p-7 rounded-2xl bg-[#141413] space-y-5">
          <div className="w-12 h-12 rounded-2xl bg-[rgba(var(--accent-rgb),0.14)] text-[var(--accent)] flex items-center justify-center">
            <Users className="w-6 h-6" strokeWidth={1.8} />
          </div>
          <div className="space-y-2 max-w-xl">
            <h2 className="font-display text-xl font-semibold text-[#f5f5f4]">
              Connect ListenBrainz for Friends Activity
            </h2>
            <p className="text-[13.5px] text-[#a09d97] leading-relaxed">
              ListenBrainz is a free, open-source music tracking service. Paste your User Token in
              Settings to scrobble tracks played in Velune and browse live & recent listens from
              friends you follow — with zero Velune servers or extra accounts needed.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={onOpenConnectSettings}
              className="pressable inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#f5f5f4] hover:brightness-95 text-[#0b0b0a] text-xs font-semibold"
            >
              <Settings className="w-3.5 h-3.5" />
              Connect in Settings
            </button>
            <button
              type="button"
              onClick={() =>
                void api.openExternalUrl("https://listenbrainz.org/settings/").catch(() => {})
              }
              className="pressable inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-white/[0.07] hover:bg-white/[0.12] text-xs font-medium text-[#e7e5e4]"
            >
              <span>Get ListenBrainz Token</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="px-7 pt-2 pb-16 max-w-[1100px] mx-auto space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-3">
            <h1 className="font-display text-3xl font-bold tracking-[-0.025em] text-[#f5f5f4]">
              Friends
            </h1>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[rgba(var(--accent-rgb),0.12)] text-[var(--accent)] text-[11.5px] font-medium">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              @{connectedUsername}
            </span>
          </div>
          <p className="text-xs text-[#8a8782] mt-1 font-num">
            {feed
              ? `Following ${feed.followingCount} ${feed.followingCount === 1 ? "person" : "people"} on ListenBrainz · Updated ${formatRelativeTime(feed.fetchedAt)}`
              : "Connected to ListenBrainz"}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              void api
                .openExternalUrl(
                  `https://listenbrainz.org/user/${encodeURIComponent(connectedUsername)}/`
                )
                .catch(() => {})
            }
            className="pressable inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#161615] hover:bg-[#1f1f1d] text-xs font-medium text-[#d6d3ce]"
          >
            <span>Open Profile</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={onRefresh}
            className="pressable inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/[0.09] hover:bg-white/[0.14] text-xs font-medium text-[#f5f5f4] disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>{loading ? "Refreshing…" : "Refresh"}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-[#241616] text-xs text-[#f2a6a6] flex items-center justify-between gap-4">
          <span>{error}</span>
          <button
            type="button"
            onClick={onOpenConnectSettings}
            className="pressable px-3 py-1 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-[#f5f5f4] shrink-0"
          >
            Check Settings
          </button>
        </div>
      )}

      {loading && !feed ? (
        <div className="py-16 flex flex-col items-center justify-center gap-3 text-[#8a8782]">
          <Loader2 className="w-6 h-6 animate-spin text-[var(--accent)]" />
          <span className="text-sm">Loading friends' activity…</span>
        </div>
      ) : feed && feed.followingCount === 0 && feed.items.length === 0 ? (
        <div className="p-6 rounded-2xl bg-[#141413] space-y-3 max-w-xl">
          <div className="text-sm font-medium text-[#f5f5f4]">
            You are not following anyone on ListenBrainz yet
          </div>
          <p className="text-xs text-[#9b9994] leading-relaxed">
            Follow friends or other listeners on ListenBrainz to see their live Playing Now tracks
            and recent listens right inside Velune.
          </p>
          <button
            type="button"
            onClick={() =>
              void api.openExternalUrl("https://listenbrainz.org/explore/").catch(() => {})
            }
            className="pressable inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/[0.09] hover:bg-white/[0.14] text-xs font-medium text-[#f5f5f4]"
          >
            <span>Explore ListenBrainz</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
        </div>
      ) : (
        <>
          {/* Live Listening Now */}
          {liveItems.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center gap-2">
                <Radio className="w-4 h-4 text-emerald-400" />
                <h2 className="font-display text-lg font-semibold text-[#f5f5f4]">
                  Listening now
                </h2>
                <span className="font-num text-xs text-[#75726c]">{liveItems.length}</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {liveItems.map((item) => {
                  const busy = resolvingId === item.id;
                  return (
                    <div
                      key={item.id}
                      className="group p-3.5 rounded-2xl bg-[#141413] hover:bg-[#1a1a18] transition-colors flex items-center gap-3.5"
                    >
                      <div className="relative shrink-0">
                        <FriendCover
                          item={item}
                          serverPort={serverPort}
                          serverToken={serverToken}
                          sizeClass="w-13 h-13"
                        />
                        <span
                          className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-emerald-400 ring-2 ring-[#141413]"
                          title="Listening live"
                        />
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 text-[11px] text-emerald-400 font-medium">
                          <span className="truncate">@{item.username}</span>
                          {item.mediaPlayer && (
                            <span className="text-[#75726c] truncate">· {item.mediaPlayer}</span>
                          )}
                        </div>
                        <div className="text-[13.5px] font-medium text-[#f5f5f4] truncate mt-0.5">
                          {item.trackName}
                        </div>
                        <div className="text-xs text-[#9b9994] truncate">{item.artistName}</div>
                      </div>

                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onPlayFriendItem(item)}
                        title={`Play "${item.trackName}" in Velune`}
                        className="pressable w-9 h-9 rounded-full bg-white/[0.08] hover:bg-[#f5f5f4] text-[#f5f5f4] hover:text-[#0b0b0a] flex items-center justify-center shrink-0 transition-colors"
                      >
                        {busy ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Play className="w-4 h-4 fill-current ml-0.5" />
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Recent Activity Feed */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-[#f5f5f4]">
                Recent listens
              </h2>
              {recentItems.length > 0 && (
                <span className="font-num text-xs text-[#75726c]">
                  {recentItems.length} tracks
                </span>
              )}
            </div>

            {recentItems.length === 0 ? (
              <div className="py-10 flex items-center gap-3 text-sm text-[#8a8782]">
                <Music2 className="w-4 h-4" />
                <span>No recent listens from people you follow yet.</span>
              </div>
            ) : (
              <div className="space-y-0.5">
                {recentItems.map((item) => {
                  const busy = resolvingId === item.id;
                  return (
                    <div
                      key={item.id}
                      className="group flex items-center gap-3.5 px-2.5 py-2 rounded-xl hover:bg-white/[0.045] transition-colors"
                    >
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onPlayFriendItem(item)}
                        className="relative shrink-0 rounded-lg overflow-hidden"
                        title={`Play "${item.trackName}" in Velune`}
                      >
                        <FriendCover
                          item={item}
                          serverPort={serverPort}
                          serverToken={serverToken}
                          sizeClass="w-11 h-11"
                        />
                        <span className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity text-white">
                          {busy ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Play className="w-4 h-4 fill-current ml-0.5" />
                          )}
                        </span>
                      </button>

                      <div className="min-w-0 flex-1">
                        <div className="text-[13.5px] font-medium text-[#f5f5f4] truncate">
                          {item.trackName}
                        </div>
                        <div className="text-xs text-[#9b9994] truncate">
                          {item.artistName}
                          {item.releaseName ? ` · ${item.releaseName}` : ""}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          void api
                            .openExternalUrl(
                              `https://listenbrainz.org/user/${encodeURIComponent(item.username)}/`
                            )
                            .catch(() => {})
                        }
                        className="hidden sm:inline-flex items-center px-2.5 py-1 rounded-full bg-white/[0.045] hover:bg-white/[0.09] text-[11.5px] text-[#b8b4ad] hover:text-[#f5f5f4] shrink-0"
                        title={`Open @${item.username} on ListenBrainz`}
                      >
                        @{item.username}
                      </button>

                      {item.listenedAt && (
                        <span className="hidden md:block w-16 text-right font-num text-[11.5px] text-[#6e6b66] shrink-0">
                          {formatRelativeTime(item.listenedAt)}
                        </span>
                      )}

                      <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                        <button
                          type="button"
                          onClick={() => onSearchFriendItem(item)}
                          title="Search this track in Velune"
                          className="pressable p-1.5 rounded-full text-[#9b9994] hover:text-[#f5f5f4] hover:bg-white/[0.08]"
                        >
                          <Search className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
