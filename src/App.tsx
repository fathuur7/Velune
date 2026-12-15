import { useCallback, useEffect, useRef, useState } from "react";
import { emit, listen } from "@tauri-apps/api/event";
import { api, artistNames, proxyImageUrl } from "./api/tauri";
import { DualDeckAudioEngine } from "./audio/AudioEngine";
import { applyTonalPalette, extractTonalPalette } from "./utils/colorExtract";
import {
  DEFAULT_SETTINGS,
  type AccountProfile,
  type AlbumDetail,
  type AppRoute,
  type AppSettings,
  type ArtistDetail,
  type CacheSummary,
  type DiscordRpcStatus,
  type FriendListenItem,
  type FriendsActivityFeed,
  type HistoryEntry,
  type HomePageData,
  type ListeningStats,
  type LocalPlaylist,
  type LocalPlaylistDetail,
  type LyricsData,
  type MiniPlayerPayload,
  type PlaylistDetail,
  type RepeatMode,
  type ResolvedStreamInfo,
  type SearchPageData,
  type SleepTimerMode,
  type SponsorSegment,
  type Track,
  type UpdateCheckResult,
  type UpdateProgressEvent,
  type YtmSyncResult,
} from "./types/music";
import { Sidebar } from "./components/Sidebar";
import { TopBar } from "./components/TopBar";
import { FeedView, SearchView, type HomeSpotlightData, type TrackActionProps } from "./components/BrowseViews";
import {
  AlbumDetailView,
  ArtistDetailView,
  LocalPlaylistView,
  PlaylistDetailView,
} from "./components/DetailViews";
import { LibraryView } from "./components/LibraryView";
import { PlayerBar } from "./components/PlayerBar";
import { AudioStudioPanel, QueuePanel } from "./components/RightPanels";
import { NowPlayingStage } from "./components/NowPlayingStage";
import { AboutModal } from "./components/AboutModal";
import { AccountModal } from "./components/AccountModal";
import { SettingsModal, type SettingsTabId } from "./components/SettingsModal";
import { FriendsView } from "./components/FriendsView";
import { ShareCardModal } from "./components/ShareCardModal";
import type { ShareCardKind } from "./utils/shareCards";

interface ToastMessage {
  id: number;
  text: string;
  tone: "info" | "error" | "success";
}

export default function App() {
  const [serverPort, setServerPort] = useState(0);
  const [serverToken, setServerToken] = useState("");
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);

  const [navStack, setNavStack] = useState<AppRoute[]>([{ view: "home" }]);
  const [navPos, setNavPos] = useState(0);
  const route = navStack[navPos];

  // Home + Mood filter state
  const [homeData, setHomeData] = useState<HomePageData | null>(null);
  const [moodData, setMoodData] = useState<HomePageData | null>(null);
  const [activeMood, setActiveMood] = useState<string | null>(null);
  const [homeLoading, setHomeLoading] = useState(false);
  const [homeLoadingMore, setHomeLoadingMore] = useState(false);
  const [homeError, setHomeError] = useState<string | null>(null);

  const [exploreData, setExploreData] = useState<HomePageData | null>(null);
  const [exploreLoading, setExploreLoading] = useState(false);
  const [exploreError, setExploreError] = useState<string | null>(null);

  const [searchData, setSearchData] = useState<SearchPageData | null>(null);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchLoadingMore, setSearchLoadingMore] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [albumDetail, setAlbumDetail] = useState<AlbumDetail | null>(null);
  const [playlistDetail, setPlaylistDetail] = useState<PlaylistDetail | null>(null);
  const [playlistLoadingMore, setPlaylistLoadingMore] = useState(false);
  const [artistDetail, setArtistDetail] = useState<ArtistDetail | null>(null);
  const [localPlaylistDetail, setLocalPlaylistDetail] = useState<LocalPlaylistDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  // SQLite Library state
  const [likedIds, setLikedIds] = useState<Set<string>>(new Set());
  const [likedTracks, setLikedTracks] = useState<Track[]>([]);
  const [localPlaylists, setLocalPlaylists] = useState<LocalPlaylist[]>([]);
  const [cachedIds, setCachedIds] = useState<Set<string>>(new Set());
  const [pinnedIds, setPinnedIds] = useState<Set<string>>(new Set());
  const [downloadingIds, setDownloadingIds] = useState<Set<string>>(new Set());
  const [cacheSummary, setCacheSummary] = useState<CacheSummary | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [stats, setStats] = useState<ListeningStats | null>(null);
  const [statsRangeDays, setStatsRangeDays] = useState<7 | 30 | null>(null);
  const statsRangeDaysRef = useRef<7 | 30 | null>(null);
  statsRangeDaysRef.current = statsRangeDays;

  // Playback & Queue state
  const [queue, setQueue] = useState<Track[]>([]);
  const [queueIndex, setQueueIndex] = useState(-1);
  const [streamInfo, setStreamInfo] = useState<ResolvedStreamInfo | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState<RepeatMode>("off");
  const [muted, setMuted] = useState(false);
  const [radioLoading, setRadioLoading] = useState(false);

  // Lyrics, Drawers & Modals
  const [lyricsOpen, setLyricsOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<SettingsTabId>("playback");
  const [shareCard, setShareCard] = useState<{
    open: boolean;
    kind: ShareCardKind;
    activeLyricIndex: number;
  }>({ open: false, kind: "now_playing", activeLyricIndex: 0 });
  const [accentRgb, setAccentRgb] = useState("216, 209, 190");
  const [friendsFeed, setFriendsFeed] = useState<FriendsActivityFeed | null>(null);
  const [friendsLoading, setFriendsLoading] = useState(false);
  const [friendsError, setFriendsError] = useState<string | null>(null);
  const [resolvingFriendId, setResolvingFriendId] = useState<string | null>(null);
  const [account, setAccount] = useState<AccountProfile | null>(null);
  const [ytmSyncData, setYtmSyncData] = useState<YtmSyncResult | null>(null);
  const [ytmSyncing, setYtmSyncing] = useState(false);
  const [rightPanel, setRightPanel] = useState<"none" | "queue" | "studio">("none");
  const [featuredPlaylist, setFeaturedPlaylist] = useState<LocalPlaylistDetail | null>(null);
  const [lyrics, setLyrics] = useState<LyricsData | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [lyricsBrowseId, setLyricsBrowseId] = useState<string | null>(null);
  const lyricsTrackIdRef = useRef<string | null>(null);

  // Desktop power features: Sleep Timer, Mini Player, Discord RPC, SponsorBlock, Update Checker
  const [sleepTimer, setSleepTimer] = useState<SleepTimerMode>({ kind: "off" });
  const [sleepTimerLabel, setSleepTimerLabel] = useState<string | null>(null);
  const [miniPlayerOpen, setMiniPlayerOpen] = useState(false);
  const [discordStatus, setDiscordStatus] = useState<DiscordRpcStatus | null>(null);
  const [discordSyncNonce, setDiscordSyncNonce] = useState(0);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [updateProgress, setUpdateProgress] = useState<UpdateProgressEvent | null>(null);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [checkingUpdates, setCheckingUpdates] = useState(false);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const toastCounter = useRef(1);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const engineRef = useRef<DualDeckAudioEngine | null>(null);
  const playRequestSeq = useRef(0);
  const radioRequestSeqRef = useRef(0);
  const radioInFlightRef = useRef(false);
  const lastAutoplaySeedRef = useRef<string | null>(null);
  const playedSessionIdsRef = useRef<Set<string>>(new Set());
  const settingsSaveTimer = useRef<number | null>(null);
  const queueSaveTimer = useRef<number | null>(null);
  const lastQueuePosSavedRef = useRef(0);
  const restoredPositionRef = useRef(0);
  const hydratedRef = useRef(false);

  // Preload cache for upcoming track so crossfade & gapless handoff never stalls
  const preloadedNextRef = useRef<ResolvedStreamInfo | null>(null);
  const preloadingVideoIdRef = useRef<string | null>(null);

  const queueRef = useRef(queue);
  const queueIndexRef = useRef(queueIndex);
  const repeatRef = useRef(repeat);
  const shuffleRef = useRef(shuffle);
  const currentTimeRef = useRef(0);
  const settingsRef = useRef(settings);
  const sleepTimerRef = useRef(sleepTimer);
  const miniPlayerOpenRef = useRef(miniPlayerOpen);
  const lyricsRef = useRef(lyrics);
  const likedIdsRef = useRef(likedIds);
  const isPlayingRef = useRef(isPlaying);
  const sponsorSegmentsRef = useRef<SponsorSegment[]>([]);
  const skippedSponsorUuidsRef = useRef<Set<string>>(new Set());
  const lastMiniEmitAtRef = useRef(0);
  const lbScrobbleRef = useRef<{
    videoId: string;
    startedAt: number;
    playedSec: number;
    sentNowPlaying: boolean;
    scrobbled: boolean;
  }>({
    videoId: "",
    startedAt: 0,
    playedSec: 0,
    sentNowPlaying: false,
    scrobbled: false,
  });
  queueRef.current = queue;
  queueIndexRef.current = queueIndex;
  repeatRef.current = repeat;
  shuffleRef.current = shuffle;
  settingsRef.current = settings;
  sleepTimerRef.current = sleepTimer;
  miniPlayerOpenRef.current = miniPlayerOpen;
  lyricsRef.current = lyrics;
  likedIdsRef.current = likedIds;
  isPlayingRef.current = isPlaying;

  const currentTrack = queueIndex >= 0 && queueIndex < queue.length ? queue[queueIndex] : null;

  const pushToast = useCallback((text: string, tone: ToastMessage["tone"] = "info") => {
    const id = toastCounter.current++;
    setToasts((prev) => [...prev.slice(-2), { id, text, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3000);
  }, []);

  const navigate = useCallback(
    (next: AppRoute) => {
      setLyricsOpen(false);
      setNavStack((prev) => [...prev.slice(0, navPos + 1), next]);
      setNavPos((p) => p + 1);
    },
    [navPos]
  );

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      if (settingsSaveTimer.current) {
        window.clearTimeout(settingsSaveTimer.current);
      }
      settingsSaveTimer.current = window.setTimeout(() => {
        void api.saveSettings(next).catch(() => {});
      }, 260);
      return next;
    });
  }, []);

  const flushQueuePersist = useCallback(() => {
    if (!hydratedRef.current) return;
    const tracks = queueRef.current;
    const currentIndex = queueIndexRef.current;
    if (tracks.length === 0) return;
    const pos = engineRef.current?.hasActiveSource()
      ? engineRef.current.getCurrentTime()
      : currentTimeRef.current;
    void api
      .saveQueueState({
        tracks,
        currentIndex,
        positionSeconds: Number.isFinite(pos) ? pos : 0,
        shuffle: shuffleRef.current,
        repeat: repeatRef.current,
      })
      .catch(() => {});
  }, []);

  // Persist queue whenever track list, index, shuffle, or repeat changes
  useEffect(() => {
    if (!hydratedRef.current || queue.length === 0) return;
    if (queueSaveTimer.current) {
      window.clearTimeout(queueSaveTimer.current);
    }
    queueSaveTimer.current = window.setTimeout(() => {
      flushQueuePersist();
    }, 600);
    return () => {
      if (queueSaveTimer.current) window.clearTimeout(queueSaveTimer.current);
    };
  }, [queue, queueIndex, shuffle, repeat, flushQueuePersist]);

  useEffect(() => {
    const onBeforeUnload = () => flushQueuePersist();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [flushQueuePersist]);

  const loadHome = useCallback(async () => {
    setHomeLoading(true);
    setHomeError(null);
    try {
      const data = await api.getHome();
      setHomeData(data);
    } catch (err) {
      setHomeError(String(err));
    } finally {
      setHomeLoading(false);
    }
  }, []);

  const loadMoreHome = useCallback(async () => {
    if (!homeData?.continuation || homeLoadingMore) return;
    setHomeLoadingMore(true);
    try {
      const more = await api.getHomeContinuation(homeData.continuation);
      setHomeData((prev) => {
        if (!prev) return more;
        const existingTitles = new Set(prev.sections.map((s) => s.title.toLowerCase()));
        const fresh = more.sections.filter((s) => !existingTitles.has(s.title.toLowerCase()));
        return {
          sections: [...prev.sections, ...fresh],
          continuation: more.continuation,
        };
      });
    } catch (err) {
      pushToast(`Failed loading more: ${String(err)}`, "error");
    } finally {
      setHomeLoadingMore(false);
    }
  }, [homeData?.continuation, homeLoadingMore, pushToast]);

  const loadMoreSearch = useCallback(async () => {
    if (!searchData?.continuation || searchLoadingMore) return;
    setSearchLoadingMore(true);
    try {
      const more = await api.searchMusicContinuation(
        searchData.query,
        searchData.filter,
        searchData.continuation
      );
      setSearchData((prev) => {
        if (!prev) return more;
        return {
          ...prev,
          sections: [...prev.sections, ...more.sections],
          continuation: more.continuation,
        };
      });
    } catch (err) {
      pushToast(`Failed loading more results: ${String(err)}`, "error");
    } finally {
      setSearchLoadingMore(false);
    }
  }, [searchData, searchLoadingMore, pushToast]);

  const loadMorePlaylist = useCallback(async () => {
    if (!playlistDetail?.continuation || playlistLoadingMore) return;
    setPlaylistLoadingMore(true);
    try {
      const more = await api.getPlaylistContinuation(playlistDetail.continuation);
      setPlaylistDetail((prev) => {
        if (!prev) return prev;
        const seen = new Set(prev.tracks.map((t) => t.videoId));
        const unique = more.tracks.filter((t) => !seen.has(t.videoId));
        return {
          ...prev,
          tracks: [...prev.tracks, ...unique],
          continuation: more.continuation,
        };
      });
    } catch (err) {
      pushToast(`Failed loading more tracks: ${String(err)}`, "error");
    } finally {
      setPlaylistLoadingMore(false);
    }
  }, [playlistDetail?.continuation, playlistLoadingMore, pushToast]);

  const handleSelectMood = useCallback(async (mood: string | null) => {
    setActiveMood(mood);
    if (!mood) {
      setMoodData(null);
      return;
    }
    setHomeLoading(true);
    setHomeError(null);
    try {
      const res = await api.searchMusic(`${mood} music mix`, "all");
      setMoodData({ sections: res.sections, continuation: res.continuation });
    } catch (err) {
      setHomeError(String(err));
    } finally {
      setHomeLoading(false);
    }
  }, []);

  const loadExplore = useCallback(async () => {
    setExploreLoading(true);
    setExploreError(null);
    try {
      const data = await api.getExplore();
      setExploreData(data);
    } catch (err) {
      setExploreError(String(err));
    } finally {
      setExploreLoading(false);
    }
  }, []);

  const refreshLibraryData = useCallback(async () => {
    try {
      const [liked, playlists, cache, hist, st] = await Promise.all([
        api.getLikedTracks(),
        api.listPlaylists(),
        api.getCacheSummary(),
        api.getHistory(120),
        api.getListeningStats(statsRangeDaysRef.current),
      ]);
      setLikedTracks(liked);
      setLikedIds(new Set(liked.map((t) => t.videoId)));
      setLocalPlaylists(playlists);
      setCacheSummary(cache);
      setCachedIds(new Set(cache.tracks.map((c) => c.track.videoId)));
      setPinnedIds(new Set(cache.tracks.filter((c) => c.isPinned).map((c) => c.track.videoId)));
      setHistory(hist);
      setStats(st);
    } catch {
      // preserve current UI state
    }
  }, []);

  /** Proactively resolves & buffers the next track into the standby audio deck before crossfade. */
  const maybePreloadUpcoming = useCallback((curTime: number, totalDur: number) => {
    if (totalDur <= 0 || shuffleRef.current || repeatRef.current === "one") return;
    const remaining = totalDur - curTime;
    const shouldPreload = remaining <= 22 || (totalDur < 50 && curTime / totalDur >= 0.4);
    if (!shouldPreload) return;

    const q = queueRef.current;
    const idx = queueIndexRef.current;
    if (q.length === 0 || idx < 0) return;

    let nextIdx = idx + 1;
    if (nextIdx >= q.length) {
      if (repeatRef.current === "all") nextIdx = 0;
      else return;
    }

    const nextTrack = q[nextIdx];
    if (!nextTrack) return;
    if (
      preloadedNextRef.current?.videoId === nextTrack.videoId ||
      preloadingVideoIdRef.current === nextTrack.videoId
    ) {
      return;
    }

    preloadingVideoIdRef.current = nextTrack.videoId;
    void api
      .resolveTrackStream(nextTrack)
      .then((info) => {
        if (preloadingVideoIdRef.current === nextTrack.videoId) {
          preloadedNextRef.current = info;
          engineRef.current?.preloadStandby(info.streamUrl);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (preloadingVideoIdRef.current === nextTrack.videoId) {
          preloadingVideoIdRef.current = null;
        }
      });
  }, []);

  const startPlayingTrack = useCallback(
    async (track: Track, useCrossfade: boolean, initialSeekSeconds = 0) => {
      const seq = ++playRequestSeq.current;
      playedSessionIdsRef.current.add(track.videoId);
      if (playedSessionIdsRef.current.size > 150) {
        const oldest = playedSessionIdsRef.current.values().next().value;
        if (oldest) playedSessionIdsRef.current.delete(oldest);
      }
      setIsBuffering(true);
      currentTimeRef.current = initialSeekSeconds;
      engineRef.current?.setSeedTime(initialSeekSeconds, track.durationSeconds ?? 0);
      if (lyricsTrackIdRef.current !== track.videoId) {
        setLyrics(null);
        setLyricsBrowseId(null);
      }

      try {
        let info: ResolvedStreamInfo;
        if (preloadedNextRef.current?.videoId === track.videoId) {
          info = preloadedNextRef.current;
          preloadedNextRef.current = null;
        } else {
          preloadedNextRef.current = null;
          preloadingVideoIdRef.current = null;
          info = await api.resolveTrackStream(track);
        }

        if (seq !== playRequestSeq.current) return;

        setStreamInfo(info);
        if (info.isCached) {
          setCachedIds((prev) => new Set(prev).add(track.videoId));
        }

        await engineRef.current?.playStream(
          info.streamUrl,
          info.loudnessDb,
          useCrossfade,
          initialSeekSeconds
        );
        if (seq !== playRequestSeq.current) return;

        restoredPositionRef.current = 0;

        void api.recordPlay(track).then(() => {
          void api.getHistory(120).then(setHistory).catch(() => {});
          void api.getListeningStats().then(setStats).catch(() => {});
        });

        engineRef.current?.updateMediaSession(track, {
          onPlay: () => {
            if (engineRef.current?.hasActiveSource()) {
              void engineRef.current.play();
            } else {
              void handleTogglePlayRef.current();
            }
          },
          onPause: () => engineRef.current?.pause(),
          onPrev: () => void handlePrevRef.current(),
          onNext: () => void handleNextRef.current(false),
          onSeek: (t) => engineRef.current?.seek(t),
        });

        window.setTimeout(() => {
          void api
            .getCacheSummary()
            .then((summary) => {
              setCacheSummary(summary);
              setCachedIds(new Set(summary.tracks.map((c) => c.track.videoId)));
              setPinnedIds(
                new Set(summary.tracks.filter((c) => c.isPinned).map((c) => c.track.videoId))
              );
            })
            .catch(() => {});
        }, 5000);
      } catch (err) {
        if (seq !== playRequestSeq.current) return;
        setIsBuffering(false);
        setIsPlaying(false);
        pushToast(`Playback failed: ${String(err)}`, "error");
      }
    },
    [pushToast]
  );

  const handleTogglePlay = useCallback(async () => {
    const engine = engineRef.current;
    if (!engine) return;
    if (!engine.hasActiveSource()) {
      const q = queueRef.current;
      const idx = queueIndexRef.current;
      if (idx >= 0 && idx < q.length) {
        await startPlayingTrack(q[idx], false, restoredPositionRef.current);
      }
      return;
    }
    await engine.togglePlayPause();
  }, [startPlayingTrack]);

  const populateRadio = useCallback(async (seedTrack: Track): Promise<Track[]> => {
    const seq = radioRequestSeqRef.current;
    radioInFlightRef.current = true;
    setRadioLoading(true);
    try {
      const upNext = await api.getUpNext(seedTrack.videoId);
      if (seq !== radioRequestSeqRef.current) {
        return [];
      }

      const activeTrack = queueRef.current[queueIndexRef.current];
      if (upNext.lyricsBrowseId && activeTrack?.videoId === seedTrack.videoId) {
        setLyricsBrowseId(upNext.lyricsBrowseId);
      }

      const extras = upNext.tracks.filter((t) => t.videoId !== seedTrack.videoId);
      if (extras.length === 0) {
        lastAutoplaySeedRef.current = seedTrack.videoId;
        return [];
      }

      const existingIds = new Set(queueRef.current.map((t) => t.videoId));
      let unique = extras.filter(
        (t) => !existingIds.has(t.videoId) && !playedSessionIdsRef.current.has(t.videoId)
      );
      if (unique.length === 0) {
        unique = extras.filter((t) => !existingIds.has(t.videoId));
      }

      if (unique.length > 0) {
        setQueue((prev) => {
          const prevIds = new Set(prev.map((t) => t.videoId));
          const safe = unique.filter((t) => !prevIds.has(t.videoId));
          return safe.length > 0 ? [...prev, ...safe] : prev;
        });
        lastAutoplaySeedRef.current = null;
        return unique;
      }

      lastAutoplaySeedRef.current = seedTrack.videoId;
      return [];
    } catch {
      lastAutoplaySeedRef.current = seedTrack.videoId;
      return [];
    } finally {
      if (seq === radioRequestSeqRef.current) {
        radioInFlightRef.current = false;
        setRadioLoading(false);
      }
    }
  }, []);

  const handleNext = useCallback(
    async (viaCrossfade: boolean) => {
      const q = queueRef.current;
      const idx = queueIndexRef.current;
      if (q.length === 0 || idx < 0) return;

      if (repeatRef.current === "one") {
        skippedSponsorUuidsRef.current.clear();
        if (engineRef.current?.hasActiveSource()) {
          await engineRef.current.restartCurrent();
          currentTimeRef.current = 0;
          lastMiniEmitAtRef.current = performance.now();
          broadcastMiniPlayerStateRef.current();
          setDiscordSyncNonce((n) => n + 1);
        } else {
          await startPlayingTrack(q[idx], false, 0);
        }
        return;
      }

      let nextIdx = -1;
      if (shuffleRef.current && q.length > 1) {
        do {
          nextIdx = Math.floor(Math.random() * q.length);
        } while (nextIdx === idx);
      } else if (idx + 1 < q.length) {
        nextIdx = idx + 1;
      } else if (repeatRef.current === "all") {
        nextIdx = 0;
      }

      if (nextIdx >= 0) {
        setQueueIndex(nextIdx);
        await startPlayingTrack(q[nextIdx], viaCrossfade);
      } else if (repeatRef.current === "off" && settingsRef.current.autoplayEnabled) {
        lastAutoplaySeedRef.current = null;
        const appended = await populateRadio(q[idx]);
        if (appended.length > 0) {
          setQueueIndex(idx + 1);
          await startPlayingTrack(appended[0], viaCrossfade);
        } else {
          setIsPlaying(false);
        }
      } else {
        setIsPlaying(false);
      }
    },
    [startPlayingTrack, populateRadio]
  );

  const handlePrev = useCallback(async () => {
    const q = queueRef.current;
    const idx = queueIndexRef.current;
    if (q.length === 0 || idx < 0) return;

    if ((engineRef.current?.getCurrentTime() ?? 0) > 3.5) {
      engineRef.current?.seek(0);
      return;
    }

    const prevIdx = idx > 0 ? idx - 1 : repeatRef.current === "all" ? q.length - 1 : 0;
    setQueueIndex(prevIdx);
    await startPlayingTrack(q[prevIdx], false);
  }, [startPlayingTrack]);

  const broadcastMiniPlayerState = useCallback(() => {
    const q = queueRef.current;
    const idx = queueIndexRef.current;
    const track = idx >= 0 && idx < q.length ? q[idx] : null;
    const cur = currentTimeRef.current;
    const dur = engineRef.current?.getDuration() || track?.durationSeconds || 0;
    const lyr = lyricsRef.current;
    let activeLyric: string | null = null;
    let activeRomanized: string | null = null;

    if (lyr && lyr.synced && lyr.lines.length > 0) {
      const curMs = Math.max(0, Math.floor(cur * 1000) + settingsRef.current.lyricsOffsetMs);
      let activeIdx = -1;
      for (let i = 0; i < lyr.lines.length; i++) {
        if (curMs >= lyr.lines[i].startMs) activeIdx = i;
        else break;
      }
      if (activeIdx >= 0) {
        activeLyric = lyr.lines[activeIdx].text || null;
        if (settingsRef.current.showRomanizedLyrics && lyr.lines[activeIdx].romanized) {
          activeRomanized = lyr.lines[activeIdx].romanized ?? null;
        }
      }
    }

    const accentRgb =
      getComputedStyle(document.documentElement).getPropertyValue("--accent-rgb").trim() ||
      "238, 178, 166";

    const payload: MiniPlayerPayload = {
      track,
      isPlaying: isPlayingRef.current,
      isLiked: track ? likedIdsRef.current.has(track.videoId) : false,
      currentTime: cur,
      duration: dur,
      playbackSpeed: settingsRef.current.playbackSpeed,
      emittedAtMs: Date.now(),
      activeLyric,
      activeRomanized,
      accentRgb,
    };
    void emit("mini-player-state", payload).catch(() => {});
  }, []);

  const broadcastMiniPlayerStateRef = useRef(broadcastMiniPlayerState);
  broadcastMiniPlayerStateRef.current = broadcastMiniPlayerState;

  const handleToggleLikeRef = useRef<(track: Track) => Promise<void>>(async () => {});

  const handleNextRef = useRef(handleNext);
  const handlePrevRef = useRef(handlePrev);
  const handleTogglePlayRef = useRef(handleTogglePlay);
  handleNextRef.current = handleNext;
  handlePrevRef.current = handlePrev;
  handleTogglePlayRef.current = handleTogglePlay;

  if (!engineRef.current) {
    engineRef.current = new DualDeckAudioEngine({
      onTimeUpdate: (cur, dur) => {
        currentTimeRef.current = cur;
        maybePreloadUpcoming(cur, dur);

        // SponsorBlock (music_offtopic): automatically skip non-music intros/outros once per segment
        if (settingsRef.current.sponsorBlockEnabled && sponsorSegmentsRef.current.length > 0) {
          for (const seg of sponsorSegmentsRef.current) {
            if (
              !skippedSponsorUuidsRef.current.has(seg.uuid) &&
              cur >= seg.startSec &&
              cur < seg.endSec - 0.35
            ) {
              skippedSponsorUuidsRef.current.add(seg.uuid);
              const target = dur > 1 ? Math.min(seg.endSec, Math.max(0, dur - 0.5)) : seg.endSec;
              engineRef.current?.seek(target);
              pushToast("Skipped non-music section (SponsorBlock)", "info");
              break;
            }
          }
        }

        // Throttled broadcast to Floating Mini Player only when open
        if (miniPlayerOpenRef.current) {
          const now = performance.now();
          if (now - lastMiniEmitAtRef.current >= 350) {
            lastMiniEmitAtRef.current = now;
            broadcastMiniPlayerStateRef.current();
          }
        }

        // Periodically checkpoint playback position (~every 6 seconds)
        if (Math.abs(cur - lastQueuePosSavedRef.current) >= 6) {
          lastQueuePosSavedRef.current = cur;
          flushQueuePersist();
        }
      },
      onPlayStateChange: (playing, buffering) => {
        setIsPlaying(playing);
        setIsBuffering(buffering);
        if (!playing && !buffering) {
          flushQueuePersist();
        }
      },
      onEnded: () => {
        if (sleepTimerRef.current.kind === "end_of_track") {
          setSleepTimer({ kind: "off" });
          engineRef.current?.pause();
          pushToast("Sleep timer paused at end of track", "info");
          return;
        }
        void handleNextRef.current(false);
      },
      onCrossfadeNeeded: () => {
        if (sleepTimerRef.current.kind === "end_of_track") {
          return;
        }
        void handleNextRef.current(true);
      },
      onError: (msg) => {
        pushToast(msg, "error");
        setIsBuffering(false);
        setIsPlaying(false);
      },
    });
  }

  useEffect(() => {
    return () => {
      engineRef.current?.destroy();
    };
  }, []);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.setVolume(settings.volume, muted);
    engine.setCrossfadeSeconds(settings.crossfadeSeconds);
    engine.setRepeatOne(repeat === "one");
    engine.setLoudnessNormalization(settings.loudnessNormalization);
    engine.setEq(settings.eqEnabled, settings.eqBands);
    engine.setPlaybackSpeed(settings.playbackSpeed, settings.preservePitch);
    void engine.setOutputDevice(settings.audioOutputDeviceId);
  }, [settings, muted, repeat]);

  // Sleep Timer countdown + smooth 8-second fade-out before pausing
  useEffect(() => {
    if (sleepTimer.kind === "off") {
      setSleepTimerLabel(null);
      engineRef.current?.setSleepFadeMultiplier(1.0);
      return;
    }
    if (sleepTimer.kind === "end_of_track") {
      setSleepTimerLabel("End");
      engineRef.current?.setSleepFadeMultiplier(1.0);
      return;
    }

    const endsAt = sleepTimer.endsAtMs;
    const tick = () => {
      const remMs = endsAt - Date.now();
      if (remMs <= 0) {
        engineRef.current?.pause();
        engineRef.current?.setSleepFadeMultiplier(1.0);
        setSleepTimer({ kind: "off" });
        setSleepTimerLabel(null);
        pushToast("Sleep timer paused playback", "info");
        return;
      }
      if (remMs <= 8000) {
        engineRef.current?.setSleepFadeMultiplier(Math.max(0.02, remMs / 8000));
      } else {
        engineRef.current?.setSleepFadeMultiplier(1.0);
      }
      const totalSec = Math.ceil(remMs / 1000);
      const mins = Math.floor(totalSec / 60);
      const secs = totalSec % 60;
      setSleepTimerLabel(`${mins}:${secs.toString().padStart(2, "0")}`);
    };

    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [sleepTimer, pushToast]);

  // Fetch SponsorBlock (music_offtopic) segments for the active AUDIO track only.
  // (Counterpart MV intro/skit alignment is handled separately inside NowPlayingStage so clean
  // Art Track audio is never cut by an Official MV's cinematic intro!)
  useEffect(() => {
    skippedSponsorUuidsRef.current = new Set();
  }, [currentTrack?.videoId]);

  useEffect(() => {
    const targetVid = currentTrack?.videoId;
    if (!settings.sponsorBlockEnabled || !targetVid) {
      sponsorSegmentsRef.current = [];
      return;
    }
    let cancelled = false;
    void api
      .getSponsorSegments(targetVid)
      .then((segs) => {
        if (!cancelled) {
          sponsorSegmentsRef.current = segs;
        }
      })
      .catch(() => {
        if (!cancelled) sponsorSegmentsRef.current = [];
      });
    return () => {
      cancelled = true;
    };
  }, [currentTrack?.videoId, settings.sponsorBlockEnabled]);

  // Keep Discord Rich Presence synced cleanly with active playback
  useEffect(() => {
    if (!settings.discordRpcEnabled) {
      setDiscordStatus({ connected: false, message: "Disabled" });
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const dur = engineRef.current?.getDuration() || currentTrack?.durationSeconds || 0;
      void api
        .updateDiscordPresence({
          track: currentTrack,
          isPlaying,
          positionSeconds: currentTimeRef.current,
          durationSeconds: dur,
        })
        .then((st) => {
          if (!cancelled) setDiscordStatus(st);
        })
        .catch(() => {});
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    currentTrack?.videoId,
    isPlaying,
    settings.discordRpcEnabled,
    settings.discordClientId,
    settings.discordDisplayMode,
    settings.discordShowPaused,
    settings.discordShowButton,
    discordSyncNonce,
  ]);

  // Automatic ListenBrainz scrobbling: sends `playing_now` immediately and `single`
  // after >= 50% of track duration (or 4 minutes, minimum 30s) of real playback.
  useEffect(() => {
    const vid = currentTrack?.videoId ?? "";
    if (lbScrobbleRef.current.videoId !== vid) {
      lbScrobbleRef.current = {
        videoId: vid,
        startedAt: Math.floor(Date.now() / 1000),
        playedSec: 0,
        sentNowPlaying: false,
        scrobbled: false,
      };
    }
    if (!settings.listenbrainzEnabled || !settings.listenbrainzToken.trim() || !currentTrack) {
      return;
    }

    if (isPlaying && !lbScrobbleRef.current.sentNowPlaying) {
      lbScrobbleRef.current.sentNowPlaying = true;
      void api
        .submitListenBrainzListen({ track: currentTrack, playingNow: true })
        .catch(() => {});
    }

    if (!isPlaying) return;
    const activeTrack = currentTrack;
    const timer = window.setInterval(() => {
      const state = lbScrobbleRef.current;
      if (state.videoId !== activeTrack.videoId || state.scrobbled) return;
      state.playedSec += 1;
      const dur = engineRef.current?.getDuration() || activeTrack.durationSeconds || 180;
      const threshold = Math.min(240, Math.max(30, Math.floor(dur * 0.5)));
      if (state.playedSec >= threshold) {
        state.scrobbled = true;
        void api
          .submitListenBrainzListen({
            track: activeTrack,
            playingNow: false,
            listenedAt: state.startedAt,
          })
          .catch(() => {});
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [
    currentTrack,
    isPlaying,
    settings.listenbrainzEnabled,
    settings.listenbrainzToken,
  ]);

  // Reload period-filtered listening stats when user changes Stats range
  const handleChangeStatsRange = useCallback((days: 7 | 30 | null) => {
    setStatsRangeDays(days);
    void api
      .getListeningStats(days)
      .then(setStats)
      .catch(() => {});
  }, []);

  // Load ListenBrainz Friends Activity feed
  const refreshFriendsFeed = useCallback(async () => {
    if (!settingsRef.current.listenbrainzEnabled || !settingsRef.current.listenbrainzToken.trim()) {
      setFriendsFeed(null);
      setFriendsError(null);
      return;
    }
    setFriendsLoading(true);
    setFriendsError(null);
    try {
      const feed = await api.getListenBrainzFriendsFeed();
      setFriendsFeed(feed);
    } catch (err) {
      setFriendsError(err instanceof Error ? err.message : String(err));
    } finally {
      setFriendsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!settings.listenbrainzEnabled || !settings.listenbrainzToken.trim()) {
      setFriendsFeed(null);
      setFriendsError(null);
      return;
    }
    if (route.view === "friends" || !friendsFeed) {
      void refreshFriendsFeed();
    }
    if (route.view !== "friends") return;
    const id = window.setInterval(() => {
      void refreshFriendsFeed();
    }, 90_000);
    return () => window.clearInterval(id);
  }, [
    route.view,
    settings.listenbrainzEnabled,
    settings.listenbrainzToken,
    settings.listenbrainzUsername,
    refreshFriendsFeed,
  ]);

  // Broadcast live snapshot to Floating Mini Player whenever key playback state changes
  useEffect(() => {
    if (miniPlayerOpen) {
      broadcastMiniPlayerState();
    }
  }, [
    miniPlayerOpen,
    currentTrack,
    isPlaying,
    likedIds,
    lyrics,
    settings.showRomanizedLyrics,
    settings.dynamicTheme,
    broadcastMiniPlayerState,
  ]);

  // Listen for live in-app self-updater progress events from Rust
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    void listen<UpdateProgressEvent>("update-progress", (ev) => {
      if (ev.payload) {
        setUpdateProgress(ev.payload);
        if (ev.payload.stage === "error") {
          setInstallingUpdate(false);
        }
      }
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, []);

  const handleInstallUpdate = useCallback(async () => {
    if (!updateInfo?.tagName || installingUpdate) return;
    if (!updateInfo.canSelfUpdate) {
      if (updateInfo.releaseUrl) {
        void api.openExternalUrl(updateInfo.releaseUrl).catch(() => {});
      }
      return;
    }
    setInstallingUpdate(true);
    setUpdateProgress({
      stage: "checking",
      downloadedBytes: 0,
      totalBytes: null,
      percent: null,
      message: `Preparing Velune Desktop ${updateInfo.tagName}…`,
    });
    try {
      await api.installUpdate(updateInfo.tagName);
    } catch (err) {
      setInstallingUpdate(false);
      const msg = err instanceof Error ? err.message : String(err);
      setUpdateProgress({
        stage: "error",
        downloadedBytes: 0,
        totalBytes: null,
        percent: null,
        message: msg,
      });
      pushToast(`Update failed: ${msg}`, "error");
    }
  }, [updateInfo, installingUpdate, pushToast]);

  // Check for GitHub Releases updates once after startup (rate-limit free redirect check)
  const runUpdateCheck = useCallback(
    async (manual: boolean) => {
      setCheckingUpdates(true);
      try {
        const res = await api.checkForUpdates();
        if (res.hasUpdate) {
          setUpdateInfo(res);
          if (manual) {
            pushToast(`Update available: Velune Desktop v${res.latestVersion}`, "success");
          }
        } else if (manual) {
          pushToast(`Velune Desktop is up to date (v${res.currentVersion})`, "info");
        }
      } catch (err) {
        if (manual) {
          pushToast(`Update check failed: ${String(err)}`, "error");
        }
      } finally {
        setCheckingUpdates(false);
      }
    },
    [pushToast]
  );

  useEffect(() => {
    if (!settings.checkUpdates) return;
    const timer = window.setTimeout(() => {
      void runUpdateCheck(false);
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [settings.checkUpdates, runUpdateCheck]);

  // Keep primary non-empty local playlist ready for Home Spotlight & quick start
  const primaryLocalPlaylist = localPlaylists.find((p) => p.trackCount > 0) ?? null;
  useEffect(() => {
    if (!primaryLocalPlaylist) {
      setFeaturedPlaylist(null);
      return;
    }
    let cancelled = false;
    void api
      .getLocalPlaylistDetail(primaryLocalPlaylist.id)
      .then((detail) => {
        if (!cancelled) setFeaturedPlaylist(detail);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [primaryLocalPlaylist?.id, primaryLocalPlaylist?.trackCount, primaryLocalPlaylist?.name]);

  // Dynamic Material You tonal palette extracted from active track (or Spotlight cover when idle)
  const paletteThumb =
    currentTrack?.thumbnail ||
    featuredPlaylist?.playlist.coverThumbnail ||
    featuredPlaylist?.tracks[0]?.thumbnail ||
    null;

  useEffect(() => {
    if (!settings.dynamicTheme || !paletteThumb || !serverPort || !serverToken) {
      applyTonalPalette();
      setAccentRgb("216, 209, 190");
      return;
    }
    let cancelled = false;
    const proxied = proxyImageUrl(serverPort, serverToken, paletteThumb);
    void extractTonalPalette(proxied).then((palette) => {
      if (!cancelled) {
        applyTonalPalette(palette);
        setAccentRgb(palette.accentRgb.join(", "));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [paletteThumb, settings.dynamicTheme, serverPort, serverToken]);

  // Fetch synced lyrics whenever active track or preferred provider changes
  useEffect(() => {
    if (!currentTrack) {
      lyricsTrackIdRef.current = null;
      setLyrics(null);
      return;
    }
    let cancelled = false;
    lyricsTrackIdRef.current = currentTrack.videoId;
    setLyricsLoading(true);

    void api
      .getLyrics({
        videoId: currentTrack.videoId,
        title: currentTrack.title,
        artist: artistNames(currentTrack),
        album: currentTrack.album?.name ?? null,
        durationSeconds: currentTrack.durationSeconds,
        preferredProvider: settings.preferredLyricsProvider,
        lyricsBrowseId,
      })
      .then((res) => {
        if (!cancelled) setLyrics(res);
      })
      .catch(() => {
        if (!cancelled) setLyrics(null);
      })
      .finally(() => {
        if (!cancelled) setLyricsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [currentTrack?.videoId, settings.preferredLyricsProvider, lyricsBrowseId]);

  // Bootstrap backend, restore saved queue, and load Home feed
  useEffect(() => {
    let active = true;
    void api
      .getBootstrap()
      .then((boot) => {
        if (!active) return;
        setServerPort(boot.serverPort);
        setServerToken(boot.serverToken);
        setSettings(boot.settings);
        setLikedIds(new Set(boot.likedIds));
        setCachedIds(new Set(boot.cachedIds));
        setPinnedIds(new Set(boot.pinnedIds));
        setAccount(boot.account ?? null);

        if (boot.savedQueue && boot.savedQueue.tracks.length > 0) {
          const idx = Math.max(
            0,
            Math.min(boot.savedQueue.tracks.length - 1, boot.savedQueue.currentIndex)
          );
          const restoredTrack = boot.savedQueue.tracks[idx];
          setQueue(boot.savedQueue.tracks);
          setQueueIndex(idx);
          setShuffle(boot.savedQueue.shuffle);
          const rep = boot.savedQueue.repeat;
          setRepeat(rep === "all" || rep === "one" ? rep : "off");
          const savedPos = Math.max(0, boot.savedQueue.positionSeconds || 0);
          restoredPositionRef.current = savedPos;
          currentTimeRef.current = savedPos;
          engineRef.current?.setSeedTime(savedPos, restoredTrack?.durationSeconds ?? 0);
        }
        hydratedRef.current = true;
      })
      .catch(() => {
        hydratedRef.current = true;
      });

    void loadHome();
    void refreshLibraryData();

    return () => {
      active = false;
    };
  }, [loadHome, refreshLibraryData]);

  // Route data loading
  useEffect(() => {
    let cancelled = false;

    if (route.view === "explore" && !exploreData && !exploreLoading) {
      void loadExplore();
    } else if (route.view === "search") {
      if (!route.query.trim()) {
        setSearchData(null);
        return;
      }
      setSearchLoading(true);
      setSearchError(null);
      void api
        .searchMusic(route.query, route.filter)
        .then((res) => {
          if (!cancelled) setSearchData(res);
        })
        .catch((err) => {
          if (!cancelled) setSearchError(String(err));
        })
        .finally(() => {
          if (!cancelled) setSearchLoading(false);
        });
    } else if (route.view === "album") {
      setDetailLoading(true);
      setDetailError(null);
      setAlbumDetail(null);
      void api
        .getAlbum(route.browseId)
        .then((res) => {
          if (!cancelled) setAlbumDetail(res);
        })
        .catch((err) => {
          if (!cancelled) setDetailError(String(err));
        })
        .finally(() => {
          if (!cancelled) setDetailLoading(false);
        });
    } else if (route.view === "playlist") {
      setDetailLoading(true);
      setDetailError(null);
      setPlaylistDetail(null);
      void api
        .getPlaylist(route.browseId)
        .then((res) => {
          if (!cancelled) setPlaylistDetail(res);
        })
        .catch((err) => {
          if (!cancelled) setDetailError(String(err));
        })
        .finally(() => {
          if (!cancelled) setDetailLoading(false);
        });
    } else if (route.view === "artist") {
      setDetailLoading(true);
      setDetailError(null);
      setArtistDetail(null);
      void api
        .getArtist(route.browseId)
        .then((res) => {
          if (!cancelled) setArtistDetail(res);
        })
        .catch((err) => {
          if (!cancelled) setDetailError(String(err));
        })
        .finally(() => {
          if (!cancelled) setDetailLoading(false);
        });
    } else if (route.view === "local_playlist") {
      setDetailLoading(true);
      setLocalPlaylistDetail(null);
      void api
        .getLocalPlaylistDetail(route.playlistId)
        .then((res) => {
          if (!cancelled) setLocalPlaylistDetail(res);
        })
        .finally(() => {
          if (!cancelled) setDetailLoading(false);
        });
    } else if (route.view === "library") {
      void refreshLibraryData();
    }

    return () => {
      cancelled = true;
    };
  }, [route, exploreData, exploreLoading, loadExplore, refreshLibraryData]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setLyricsOpen(false);
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key === ",") {
        e.preventDefault();
        setSettingsOpen((v) => !v);
        return;
      }

      if (e.key === "Escape") {
        if (shareCard.open) setShareCard((s) => ({ ...s, open: false }));
        else if (settingsOpen) setSettingsOpen(false);
        else if (accountOpen) setAccountOpen(false);
        else if (aboutOpen) setAboutOpen(false);
        else if (lyricsOpen) setLyricsOpen(false);
        else if (rightPanel !== "none") setRightPanel("none");
        return;
      }

      if (isInput) return;

      if (e.code === "Space") {
        e.preventDefault();
        void handleTogglePlayRef.current();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        engineRef.current?.seek((engineRef.current?.getCurrentTime() ?? 0) + 5);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        engineRef.current?.seek((engineRef.current?.getCurrentTime() ?? 0) - 5);
      } else if (e.key.toLowerCase() === "m") {
        setMuted((v) => !v);
      } else if (e.key.toLowerCase() === "l" && currentTrack) {
        setLyricsOpen((v) => !v);
      } else if (e.key.toLowerCase() === "q") {
        setRightPanel((p) => (p === "queue" ? "none" : "queue"));
      } else if (e.key.toLowerCase() === "e") {
        setRightPanel((p) => (p === "studio" ? "none" : "studio"));
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [shareCard.open, settingsOpen, accountOpen, aboutOpen, lyricsOpen, rightPanel, currentTrack]);

  const handleSyncYtmLibrary = useCallback(async () => {
    setYtmSyncing(true);
    try {
      const res = await api.syncYtmLibrary();
      setYtmSyncData(res);
      const liked = await api.getLikedTracks();
      setLikedTracks(liked);
      setLikedIds(new Set(liked.map((t) => t.videoId)));
      void loadHome();
      pushToast(
        `Synced ${res.likedSynced} liked songs & ${res.playlistsFound} playlists`,
        "success"
      );
    } catch (err) {
      pushToast(`YouTube Music sync failed: ${String(err)}`, "error");
    } finally {
      setYtmSyncing(false);
    }
  }, [loadHome, pushToast]);

  // Populate YouTube Music playlists/albums lazily when opening Account modal after restart
  useEffect(() => {
    if (accountOpen && account && !ytmSyncData && !ytmSyncing) {
      void handleSyncYtmLibrary();
    }
  }, [accountOpen, account, ytmSyncData, ytmSyncing, handleSyncYtmLibrary]);

  // Listen to System Tray, Window Visibility, YTM Auth, Global Hotkeys & Floating Mini Player events
  useEffect(() => {
    let unlistenMedia: (() => void) | undefined;
    let unlistenVis: (() => void) | undefined;
    let unlistenAuth: (() => void) | undefined;
    let unlistenHotkeys: (() => void) | undefined;
    let unlistenMiniVis: (() => void) | undefined;
    let unlistenMiniAction: (() => void) | undefined;

    void api.isMiniPlayerOpen().then(setMiniPlayerOpen).catch(() => {});

    void listen<string>("tray-media", (event) => {
      if (event.payload === "toggle") {
        void handleTogglePlayRef.current();
      } else if (event.payload === "prev") {
        void handlePrevRef.current();
      } else if (event.payload === "next") {
        void handleNextRef.current(false);
      }
    }).then((fn) => {
      unlistenMedia = fn;
    });

    void listen<string>("global-hotkey", (event) => {
      if (event.payload === "toggle-play") {
        void handleTogglePlayRef.current();
      } else if (event.payload === "prev") {
        void handlePrevRef.current();
      } else if (event.payload === "next") {
        void handleNextRef.current(false);
      } else if (event.payload === "toggle-like") {
        const q = queueRef.current;
        const idx = queueIndexRef.current;
        if (idx >= 0 && idx < q.length) {
          void handleToggleLikeRef.current(q[idx]);
        }
      } else if (event.payload === "toggle-mini-player") {
        void api.toggleMiniPlayer().then(setMiniPlayerOpen).catch(() => {});
      }
    }).then((fn) => {
      unlistenHotkeys = fn;
    });

    void listen<boolean>("mini-player-visibility", (event) => {
      const open = Boolean(event.payload);
      setMiniPlayerOpen(open);
      if (open) {
        window.setTimeout(() => broadcastMiniPlayerStateRef.current(), 180);
      }
    }).then((fn) => {
      unlistenMiniVis = fn;
    });

    void listen<{ type: string; value?: number }>("mini-player-action", (event) => {
      const act = event.payload;
      if (!act) return;
      if (act.type === "request-state") {
        broadcastMiniPlayerStateRef.current();
      } else if (act.type === "toggle-play") {
        void handleTogglePlayRef.current();
      } else if (act.type === "prev") {
        void handlePrevRef.current();
      } else if (act.type === "next") {
        void handleNextRef.current(false);
      } else if (act.type === "toggle-like") {
        const q = queueRef.current;
        const idx = queueIndexRef.current;
        if (idx >= 0 && idx < q.length) {
          void handleToggleLikeRef.current(q[idx]);
        }
      } else if (act.type === "seek" && typeof act.value === "number") {
        if (engineRef.current?.hasActiveSource()) {
          engineRef.current.seek(act.value);
          currentTimeRef.current = act.value;
          lastMiniEmitAtRef.current = performance.now();
          broadcastMiniPlayerStateRef.current();
          setDiscordSyncNonce((n) => n + 1);
        }
      }
    }).then((fn) => {
      unlistenMiniAction = fn;
    });

    void listen<boolean>("window-visibility", (event) => {
      document.documentElement.classList.toggle("velune-hidden", !event.payload);
    }).then((fn) => {
      unlistenVis = fn;
    });

    void listen<AccountProfile | null>("ytm-auth-changed", (event) => {
      const next = event.payload ?? null;
      setAccount(next);
      if (next) {
        pushToast(`Signed in as ${next.name}`, "success");
        void loadHome();
        void handleSyncYtmLibrary();
      } else {
        setYtmSyncData(null);
        pushToast("Signed out of YouTube Music", "info");
        void loadHome();
      }
    }).then((fn) => {
      unlistenAuth = fn;
    });

    return () => {
      if (unlistenMedia) unlistenMedia();
      if (unlistenVis) unlistenVis();
      if (unlistenAuth) unlistenAuth();
      if (unlistenHotkeys) unlistenHotkeys();
      if (unlistenMiniVis) unlistenMiniVis();
      if (unlistenMiniAction) unlistenMiniAction();
      document.documentElement.classList.remove("velune-hidden");
    };
  }, [loadHome, handleSyncYtmLibrary, pushToast]);

  // Keep System Tray hover tooltip synced with active track
  useEffect(() => {
    const label = currentTrack
      ? `Velune — ${currentTrack.title} · ${artistNames(currentTrack)}${isPlaying ? "" : " (Paused)"}`
      : "Velune";
    void api.setTrayTooltip(label).catch(() => {});
  }, [currentTrack?.videoId, isPlaying]);

  // Infinite Autoplay: seamlessly append YouTube Music Radio recommendations near queue end
  useEffect(() => {
    if (
      !isPlaying ||
      !settings.autoplayEnabled ||
      repeat !== "off" ||
      queue.length === 0 ||
      queueIndex < 0 ||
      radioInFlightRef.current
    ) {
      return;
    }
    const remaining = queue.length - 1 - queueIndex;
    if (remaining > 2) return;
    const tail = queue[queue.length - 1];
    if (!tail || lastAutoplaySeedRef.current === tail.videoId) return;
    lastAutoplaySeedRef.current = tail.videoId;
    void populateRadio(tail);
  }, [isPlaying, queueIndex, queue.length, settings.autoplayEnabled, repeat, populateRadio, queue]);

  const handlePlayTrack = useCallback(
    (track: Track, contextTracks?: Track[]) => {
      radioRequestSeqRef.current += 1;
      radioInFlightRef.current = false;
      setRadioLoading(false);
      lastAutoplaySeedRef.current = null;

      if (contextTracks && contextTracks.length > 0) {
        const idx = contextTracks.findIndex((t) => t.videoId === track.videoId);
        const list = idx >= 0 ? contextTracks : [track, ...contextTracks];
        const startIdx = idx >= 0 ? idx : 0;
        queueRef.current = list;
        queueIndexRef.current = startIdx;
        setQueue(list);
        setQueueIndex(startIdx);
        void startPlayingTrack(track, false);
        const seq = radioRequestSeqRef.current;
        void api
          .getUpNext(track.videoId)
          .then((u) => {
            if (seq === radioRequestSeqRef.current && u.lyricsBrowseId) {
              setLyricsBrowseId(u.lyricsBrowseId);
            }
          })
          .catch(() => {});
      } else {
        const single = [track];
        queueRef.current = single;
        queueIndexRef.current = 0;
        setQueue(single);
        setQueueIndex(0);
        void startPlayingTrack(track, false);
        void populateRadio(track);
      }
    },
    [startPlayingTrack, populateRadio]
  );

  const handleStartRadio = useCallback(
    (track: Track) => {
      handlePlayTrack(track);
      pushToast(`Starting radio from "${track.title}"`, "info");
    },
    [handlePlayTrack, pushToast]
  );

  const handleToggleLike = useCallback(
    async (track: Track) => {
      try {
        const liked = await api.toggleLike(track);
        setLikedIds((prev) => {
          const next = new Set(prev);
          if (liked) next.add(track.videoId);
          else next.delete(track.videoId);
          return next;
        });
        void api.getLikedTracks().then(setLikedTracks).catch(() => {});
        pushToast(liked ? `Saved "${track.title}"` : `Removed "${track.title}"`, "success");
      } catch (err) {
        pushToast(`Could not update like: ${String(err)}`, "error");
      }
    },
    [pushToast]
  );

  const handleDownloadOffline = useCallback(
    async (track: Track) => {
      setDownloadingIds((prev) => new Set(prev).add(track.videoId));
      pushToast(`Downloading "${track.title}"`, "info");
      try {
        await api.downloadTrackOffline(track);
        setCachedIds((prev) => new Set(prev).add(track.videoId));
        setPinnedIds((prev) => new Set(prev).add(track.videoId));
        void api.getCacheSummary().then(setCacheSummary).catch(() => {});
        pushToast(`Downloaded "${track.title}"`, "success");
      } catch (err) {
        pushToast(`Download failed: ${String(err)}`, "error");
      } finally {
        setDownloadingIds((prev) => {
          const next = new Set(prev);
          next.delete(track.videoId);
          return next;
        });
      }
    },
    [pushToast]
  );

  const handlePlayNext = useCallback(
    (track: Track) => {
      preloadedNextRef.current = null;
      preloadingVideoIdRef.current = null;
      setQueue((prev) => {
        if (prev.length === 0 || queueIndexRef.current < 0) {
          setQueueIndex(0);
          void startPlayingTrack(track, false);
          return [track];
        }
        const copy = [...prev];
        copy.splice(queueIndexRef.current + 1, 0, track);
        return copy;
      });
      pushToast(`Playing "${track.title}" next`, "info");
    },
    [startPlayingTrack, pushToast]
  );

  const handleAddToQueue = useCallback(
    (track: Track) => {
      setQueue((prev) => {
        if (prev.length === 0) {
          setQueueIndex(0);
          void startPlayingTrack(track, false);
          return [track];
        }
        return [...prev, track];
      });
      pushToast(`Added "${track.title}" to queue`, "info");
    },
    [startPlayingTrack, pushToast]
  );

  const handleAddToPlaylist = useCallback(
    async (playlistId: string, track: Track) => {
      try {
        await api.addTrackToPlaylist(playlistId, track);
        const playlists = await api.listPlaylists();
        setLocalPlaylists(playlists);
        const plName = playlists.find((p) => p.id === playlistId)?.name ?? "playlist";
        pushToast(`Added to ${plName}`, "success");
      } catch (err) {
        pushToast(`Could not add to playlist: ${String(err)}`, "error");
      }
    },
    [pushToast]
  );

  handleToggleLikeRef.current = handleToggleLike;

  const trackActions: TrackActionProps = {
    currentVideoId: currentTrack?.videoId ?? null,
    isPlaying,
    likedIds,
    cachedIds,
    pinnedIds,
    downloadingIds,
    localPlaylists,
    onPlayTrack: handlePlayTrack,
    onToggleLike: handleToggleLike,
    onDownload: handleDownloadOffline,
    onPlayNext: handlePlayNext,
    onAddToQueue: handleAddToQueue,
    onStartRadio: handleStartRadio,
    onAddToPlaylist: handleAddToPlaylist,
    onOpenAlbum: (browseId) => navigate({ view: "album", browseId }),
    onOpenArtist: (browseId) => navigate({ view: "artist", browseId }),
    onOpenPlaylist: (browseId) => navigate({ view: "playlist", browseId }),
  };

  const homeSpotlight: HomeSpotlightData = {
    currentTrack,
    isPlaying,
    queue,
    queueIndex,
    featuredPlaylist,
    likedTracks,
    history,
    onTogglePlay: () => void handleTogglePlay(),
    onOpenLyrics: () => setLyricsOpen(true),
    onOpenLocalPlaylist: (playlistId) => navigate({ view: "local_playlist", playlistId }),
  };

  const handleQuickStart =
    !currentTrack && featuredPlaylist && featuredPlaylist.tracks.length > 0
      ? () => handlePlayTrack(featuredPlaylist.tracks[0], featuredPlaylist.tracks)
      : !currentTrack && likedTracks.length > 0
        ? () => handlePlayTrack(likedTracks[0], likedTracks)
        : undefined;

  return (
    <div className="h-screen w-screen flex flex-col bg-[#0b0b0a] text-[#f5f5f4] overflow-hidden relative">
      {/* Main Desktop Workspace (Sidebar + Content + Contextual Right Drawer) */}
      <div className="flex-1 min-h-0 flex overflow-hidden relative">
        <Sidebar
          route={route}
          playlists={localPlaylists}
          likedCount={likedIds.size}
          cachedCount={cachedIds.size}
          friendsLiveCount={(friendsFeed?.items ?? []).filter((i) => i.isPlayingNow).length}
          settingsOpen={settingsOpen}
          onNavigate={navigate}
          onCreatePlaylist={async (name) => {
            const created = await api.createPlaylist(name);
            const all = await api.listPlaylists();
            setLocalPlaylists(all);
            navigate({ view: "local_playlist", playlistId: created.id });
            pushToast(`Created "${created.name}"`, "success");
          }}
          onOpenSettings={() => {
            setSettingsInitialTab("playback");
            setSettingsOpen(true);
          }}
          onOpenAbout={() => setAboutOpen(true)}
        />

        <div className="relative flex-1 flex flex-col min-w-0 min-h-0 h-full overflow-hidden bg-[#0e0e0d]">
          {/* Zero-blur artwork-synced top atmospheric light wash */}
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-[420px] z-0 transition-[background] duration-700"
            style={{
              background:
                "radial-gradient(ellipse 84% 62% at 26% -10%, rgba(var(--accent-rgb), 0.13) 0%, rgba(var(--accent-rgb), 0.04) 48%, transparent 78%), radial-gradient(ellipse 52% 46% at 86% -6%, rgba(var(--accent-rgb), 0.065) 0%, transparent 72%)",
            }}
          />

          <TopBar
            searchInputRef={searchInputRef}
            initialQuery={route.view === "search" ? route.query : ""}
            canGoBack={navPos > 0}
            canGoForward={navPos < navStack.length - 1}
            eqEnabled={settings.eqEnabled}
            studioOpen={rightPanel === "studio"}
            settingsOpen={settingsOpen}
            account={account}
            updateInfo={updateInfo}
            updateProgress={updateProgress}
            installingUpdate={installingUpdate}
            serverPort={serverPort}
            serverToken={serverToken}
            onBack={() => setNavPos((p) => Math.max(0, p - 1))}
            onForward={() => setNavPos((p) => Math.min(navStack.length - 1, p + 1))}
            onSubmitSearch={(q) =>
              navigate({
                view: "search",
                query: q,
                filter: route.view === "search" ? route.filter : "all",
              })
            }
            onToggleStudio={() =>
              setRightPanel((p) => (p === "studio" ? "none" : "studio"))
            }
            onOpenSettings={() => {
              setSettingsInitialTab("playback");
              setSettingsOpen(true);
            }}
            onOpenAccount={() => setAccountOpen(true)}
            onOpenUpdate={() => {
              setSettingsInitialTab("desktop");
              setSettingsOpen(true);
            }}
            onDismissUpdate={() => setUpdateInfo(null)}
            onPlayTrack={(t) => handlePlayTrack(t)}
            onOpenAlbum={(browseId) => navigate({ view: "album", browseId })}
            onOpenArtist={(browseId) => navigate({ view: "artist", browseId })}
            onOpenPlaylist={(browseId) => navigate({ view: "playlist", browseId })}
          />

          <main className="relative z-10 flex-1 min-h-0 overflow-y-auto">
          <div
            key={
              route.view === "search"
                ? `search-${route.query}-${route.filter}`
                : route.view === "library"
                  ? `library-${route.tab}`
                  : "browseId" in route
                    ? `${route.view}-${route.browseId}`
                    : "playlistId" in route
                      ? `${route.view}-${route.playlistId}`
                      : route.view
            }
            className="view-enter"
          >
          {route.view === "home" && (
            <FeedView
              mode="home"
              activeMood={activeMood}
              data={activeMood ? moodData : homeData}
              loading={homeLoading}
              loadingMore={homeLoadingMore}
              error={homeError}
              spotlight={homeSpotlight}
              onSelectMood={handleSelectMood}
              onLoadMore={loadMoreHome}
              onRetry={() =>
                activeMood ? void handleSelectMood(activeMood) : void loadHome()
              }
              actions={trackActions}
            />
          )}

          {route.view === "explore" && (
            <FeedView
              mode="explore"
              data={exploreData}
              loading={exploreLoading}
              error={exploreError}
              onRetry={loadExplore}
              actions={trackActions}
            />
          )}

          {route.view === "search" && (
            <SearchView
              query={route.query}
              filter={route.filter}
              data={searchData}
              loading={searchLoading}
              loadingMore={searchLoadingMore}
              error={searchError}
              onChangeFilter={(filter) =>
                navigate({ view: "search", query: route.query, filter })
              }
              onQuickQuery={(q) => navigate({ view: "search", query: q, filter: "all" })}
              onLoadMore={loadMoreSearch}
              actions={trackActions}
            />
          )}

          {route.view === "album" && (
            <AlbumDetailView
              detail={albumDetail}
              loading={detailLoading}
              error={detailError}
              actions={trackActions}
            />
          )}

          {route.view === "playlist" && (
            <PlaylistDetailView
              detail={playlistDetail}
              loading={detailLoading}
              loadingMore={playlistLoadingMore}
              error={detailError}
              onLoadMore={loadMorePlaylist}
              actions={trackActions}
            />
          )}

          {route.view === "artist" && (
            <ArtistDetailView
              detail={artistDetail}
              loading={detailLoading}
              error={detailError}
              actions={trackActions}
            />
          )}

          {route.view === "local_playlist" && (
            <LocalPlaylistView
              detail={localPlaylistDetail}
              loading={detailLoading}
              actions={trackActions}
              onRename={async (playlistId, name) => {
                await api.renamePlaylist(playlistId, name);
                const [all, updated] = await Promise.all([
                  api.listPlaylists(),
                  api.getLocalPlaylistDetail(playlistId),
                ]);
                setLocalPlaylists(all);
                setLocalPlaylistDetail(updated);
                pushToast("Renamed playlist", "success");
              }}
              onDelete={async (playlistId) => {
                await api.deletePlaylist(playlistId);
                setLocalPlaylists(await api.listPlaylists());
                navigate({ view: "library", tab: "liked" });
                pushToast("Deleted playlist", "info");
              }}
              onRemoveTrack={async (playlistId, videoId) => {
                await api.removeTrackFromPlaylist(playlistId, videoId);
                const [all, updated] = await Promise.all([
                  api.listPlaylists(),
                  api.getLocalPlaylistDetail(playlistId),
                ]);
                setLocalPlaylists(all);
                setLocalPlaylistDetail(updated);
              }}
              onReorderTrack={async (playlistId, fromIndex, toIndex) => {
                const updated = await api.reorderPlaylistTrack(playlistId, fromIndex, toIndex);
                if (updated) setLocalPlaylistDetail(updated);
                setLocalPlaylists(await api.listPlaylists());
              }}
            />
          )}

          {route.view === "friends" && (
            <FriendsView
              enabled={settings.listenbrainzEnabled}
              connectedUsername={settings.listenbrainzUsername}
              feed={friendsFeed}
              loading={friendsLoading}
              error={friendsError}
              resolvingId={resolvingFriendId}
              serverPort={serverPort}
              serverToken={serverToken}
              onRefresh={() => void refreshFriendsFeed()}
              onPlayFriendItem={async (item: FriendListenItem) => {
                setResolvingFriendId(item.id);
                try {
                  const query = `${item.artistName} ${item.trackName}`.trim();
                  const res = await api.searchMusic(query, "songs");
                  let match: Track | null = null;
                  for (const sec of res.sections) {
                    const found = sec.items.find(
                      (bi): bi is Extract<typeof bi, { kind: "song" }> => bi.kind === "song"
                    );
                    if (found) {
                      match = found.track;
                      break;
                    }
                  }
                  if (match) {
                    handlePlayTrack(match);
                    pushToast(`Playing ${match.title} — ${artistNames(match)}`, "info");
                  } else {
                    navigate({ view: "search", query, filter: "songs" });
                    pushToast(`Showing search results for "${item.trackName}"`, "info");
                  }
                } catch {
                  const query = `${item.artistName} ${item.trackName}`.trim();
                  navigate({ view: "search", query, filter: "songs" });
                } finally {
                  setResolvingFriendId(null);
                }
              }}
              onSearchFriendItem={(item: FriendListenItem) => {
                const query = `${item.artistName} ${item.trackName}`.trim();
                navigate({ view: "search", query, filter: "songs" });
              }}
              onOpenConnectSettings={() => {
                setSettingsInitialTab("desktop");
                setSettingsOpen(true);
              }}
            />
          )}

          {route.view === "library" && (
            <LibraryView
              tab={route.tab}
              likedTracks={likedTracks}
              localPlaylists={localPlaylists}
              cacheSummary={cacheSummary}
              history={history}
              stats={stats}
              statsRangeDays={statsRangeDays}
              actions={trackActions}
              onChangeTab={(tab) => navigate({ view: "library", tab })}
              onChangeStatsRange={handleChangeStatsRange}
              onShareRecap={() =>
                setShareCard({ open: true, kind: "recap", activeLyricIndex: 0 })
              }
              onOpenLocalPlaylist={(playlistId) =>
                navigate({ view: "local_playlist", playlistId })
              }
              onClearUnpinnedCache={async () => {
                const summary = await api.clearUnpinnedCache();
                setCacheSummary(summary);
                setCachedIds(new Set(summary.tracks.map((c) => c.track.videoId)));
                setPinnedIds(
                  new Set(summary.tracks.filter((c) => c.isPinned).map((c) => c.track.videoId))
                );
                pushToast("Cache cleared", "success");
              }}
              onRemoveCachedTrack={async (videoId) => {
                const summary = await api.removeCachedTrack(videoId);
                setCacheSummary(summary);
                setCachedIds(new Set(summary.tracks.map((c) => c.track.videoId)));
                setPinnedIds(
                  new Set(summary.tracks.filter((c) => c.isPinned).map((c) => c.track.videoId))
                );
                pushToast("Removed offline file", "info");
              }}
              onClearHistory={async () => {
                await api.clearHistory();
                setHistory([]);
                setStats(await api.getListeningStats(statsRangeDays));
                pushToast("History cleared", "info");
              }}
            />
          )}
          </div>
        </main>
      </div>

      {/* Right Contextual Drawer */}
      {rightPanel === "queue" && (
        <QueuePanel
          queue={queue}
          queueIndex={queueIndex}
          isPlaying={isPlaying}
          radioLoading={radioLoading}
          autoplayEnabled={settings.autoplayEnabled}
          onToggleAutoplay={(enabled) => {
            if (enabled) {
              lastAutoplaySeedRef.current = null;
            }
            updateSettings({ autoplayEnabled: enabled });
          }}
          onClose={() => setRightPanel("none")}
          onSelectIndex={(idx) => {
            setQueueIndex(idx);
            void startPlayingTrack(queue[idx], false);
          }}
          onMoveItem={(from, to) => {
            preloadedNextRef.current = null;
            setQueue((prev) => {
              const copy = [...prev];
              const [moved] = copy.splice(from, 1);
              copy.splice(to, 0, moved);
              return copy;
            });
          }}
          onRemoveIndex={(idx) => {
            preloadedNextRef.current = null;
            setQueue((prev) => prev.filter((_, i) => i !== idx));
            if (idx < queueIndex) setQueueIndex((q) => q - 1);
          }}
          onClearUpcoming={() => {
            preloadedNextRef.current = null;
            radioRequestSeqRef.current += 1;
            radioInFlightRef.current = false;
            setRadioLoading(false);
            if (queueIndex >= 0) {
              const kept = queue.slice(0, queueIndex + 1);
              lastAutoplaySeedRef.current = kept[kept.length - 1]?.videoId ?? null;
              setQueue(kept);
            }
          }}
          onRefreshRadio={() => {
            const seed = queue[queue.length - 1] ?? currentTrack;
            if (seed) {
              lastAutoplaySeedRef.current = null;
              void populateRadio(seed);
            }
          }}
        />
      )}

        {rightPanel === "studio" && (
          <AudioStudioPanel
            engine={engineRef.current!}
            isPlaying={isPlaying}
            streamInfo={streamInfo}
            settings={settings}
            sleepTimer={sleepTimer}
            sleepTimerLabel={sleepTimerLabel}
            onSetSleepTimer={(mode) => {
              setSleepTimer(mode);
              if (mode.kind === "off") {
                pushToast("Sleep timer cancelled", "info");
              } else if (mode.kind === "end_of_track") {
                pushToast("Sleep timer set for end of current track", "info");
              } else {
                const mins = Math.max(1, Math.round((mode.endsAtMs - Date.now()) / 60_000));
                pushToast(`Sleep timer set for ${mins} minutes`, "info");
              }
            }}
            onUpdateSettings={updateSettings}
            onOpenSettings={() => {
              setRightPanel("none");
              setSettingsInitialTab("playback");
              setSettingsOpen(true);
            }}
            onClose={() => setRightPanel("none")}
          />
        )}
      </div>

      {/* Native Docked Bottom Player Bar */}
      {!lyricsOpen && (
        <PlayerBar
          engine={engineRef.current}
          track={currentTrack}
          isPlaying={isPlaying}
          isBuffering={isBuffering}
          shuffle={shuffle}
          repeat={repeat}
          volume={settings.volume}
          muted={muted}
          isLiked={currentTrack ? likedIds.has(currentTrack.videoId) : false}
          lyricsOpen={lyricsOpen}
          miniPlayerOpen={miniPlayerOpen}
          sleepTimerLabel={sleepTimerLabel}
          rightPanel={rightPanel}
          eqEnabled={settings.eqEnabled}
          onTogglePlay={() => void handleTogglePlay()}
          onQuickStart={handleQuickStart}
          onPrev={() => void handlePrev()}
          onNext={() => void handleNext(false)}
          onSeek={(sec) => {
            if (engineRef.current?.hasActiveSource()) {
              engineRef.current.seek(sec);
              setDiscordSyncNonce((n) => n + 1);
            } else {
              restoredPositionRef.current = sec;
              currentTimeRef.current = sec;
              engineRef.current?.setSeedTime(sec, currentTrack?.durationSeconds ?? 0);
            }
          }}
          onToggleShuffle={() => setShuffle((s) => !s)}
          onCycleRepeat={() =>
            setRepeat((r) => (r === "off" ? "all" : r === "all" ? "one" : "off"))
          }
          onToggleLike={() => currentTrack && void handleToggleLike(currentTrack)}
          onVolumeChange={(v) => {
            setMuted(false);
            updateSettings({ volume: v });
          }}
          onToggleMute={() => setMuted((m) => !m)}
          onToggleLyrics={() => setLyricsOpen((v) => !v)}
          onToggleMiniPlayer={() =>
            void api
              .toggleMiniPlayer()
              .then(setMiniPlayerOpen)
              .catch((err) => pushToast(`Mini Player failed: ${String(err)}`, "error"))
          }
          onToggleRightPanel={(panel) =>
            setRightPanel((prev) => (prev === panel ? "none" : panel))
          }
          onOpenArtist={(browseId) => navigate({ view: "artist", browseId })}
        />
      )}

      {/* Fullscreen Tonal Velune Now Playing & Synced Lyrics Stage */}
      <NowPlayingStage
        open={lyricsOpen}
        engine={engineRef.current}
        track={currentTrack}
        isPlaying={isPlaying}
        isBuffering={isBuffering}
        playbackSpeed={settings.playbackSpeed}
        shuffle={shuffle}
        repeat={repeat}
        volume={settings.volume}
        muted={muted}
        lyrics={lyrics}
        lyricsLoading={lyricsLoading}
        preferredProvider={settings.preferredLyricsProvider}
        offsetMs={settings.lyricsOffsetMs}
        showRomanized={settings.showRomanizedLyrics}
        videoQuality={settings.videoQuality}
        isLiked={currentTrack ? likedIds.has(currentTrack.videoId) : false}
        isPinned={currentTrack ? pinnedIds.has(currentTrack.videoId) : false}
        isDownloading={currentTrack ? downloadingIds.has(currentTrack.videoId) : false}
        onClose={() => setLyricsOpen(false)}
        onTogglePlay={() => void handleTogglePlay()}
        onPrev={() => void handlePrev()}
        onNext={() => void handleNext(false)}
        onSeek={(sec) => {
          if (engineRef.current?.hasActiveSource()) {
            engineRef.current.seek(sec);
            setDiscordSyncNonce((n) => n + 1);
          } else {
            restoredPositionRef.current = sec;
            currentTimeRef.current = sec;
            engineRef.current?.setSeedTime(sec, currentTrack?.durationSeconds ?? 0);
          }
        }}
        onToggleShuffle={() => setShuffle((s) => !s)}
        onCycleRepeat={() =>
          setRepeat((r) => (r === "off" ? "all" : r === "all" ? "one" : "off"))
        }
        onVolumeChange={(v) => {
          setMuted(false);
          updateSettings({ volume: v });
        }}
        onToggleMute={() => setMuted((m) => !m)}
        onToggleLike={() => currentTrack && void handleToggleLike(currentTrack)}
        onDownload={() => currentTrack && void handleDownloadOffline(currentTrack)}
        onOpenQueue={() => setRightPanel("queue")}
        onOpenStudio={() => setRightPanel("studio")}
        onChangeProvider={(provider) =>
          updateSettings({ preferredLyricsProvider: provider })
        }
        onChangeOffsetMs={(ms) => updateSettings({ lyricsOffsetMs: ms })}
        onToggleRomanized={() =>
          updateSettings({ showRomanizedLyrics: !settings.showRomanizedLyrics })
        }
        onChangeVideoQuality={(q) => updateSettings({ videoQuality: q })}
        onShareTrack={() =>
          setShareCard({ open: true, kind: "now_playing", activeLyricIndex: 0 })
        }
        onShareLyrics={(activeIdx) =>
          setShareCard({
            open: true,
            kind: "lyrics",
            activeLyricIndex: Math.max(0, activeIdx),
          })
        }
        onOpenArtist={(browseId) => navigate({ view: "artist", browseId })}
        onOpenAlbum={(browseId) => navigate({ view: "album", browseId })}
      />

      {/* Native Desktop Settings Dialog */}
      <SettingsModal
        open={settingsOpen}
        initialTab={settingsInitialTab}
        settings={settings}
        discordStatus={discordStatus}
        updateInfo={updateInfo}
        updateProgress={updateProgress}
        installingUpdate={installingUpdate}
        checkingUpdates={checkingUpdates}
        onUpdateSettings={updateSettings}
        onCheckUpdatesNow={() => void runUpdateCheck(true)}
        onInstallUpdate={() => void handleInstallUpdate()}
        onClose={() => setSettingsOpen(false)}
      />

      {/* Shareable Cards Modal (Lyrics Quote, Now Playing, & Listening Recap PNG) */}
      <ShareCardModal
        open={shareCard.open}
        initialKind={shareCard.kind}
        track={currentTrack}
        lyricsLines={lyrics?.lines ?? []}
        activeLyricIndex={shareCard.activeLyricIndex}
        defaultIncludeRomanization={settings.showRomanizedLyrics}
        stats={stats}
        accentRgb={accentRgb}
        serverPort={serverPort}
        serverToken={serverToken}
        username={settings.listenbrainzUsername || account?.handle || account?.name || null}
        onNotify={(msg) => pushToast(msg, "success")}
        onClose={() => setShareCard((s) => ({ ...s, open: false }))}
      />

      {/* About & Upstream Credits Sheet */}
      <AboutModal open={aboutOpen} onClose={() => setAboutOpen(false)} />

      {/* YouTube Music Account & Sync Sheet */}
      <AccountModal
        open={accountOpen}
        account={account}
        serverPort={serverPort}
        serverToken={serverToken}
        syncData={ytmSyncData}
        syncing={ytmSyncing}
        onClose={() => setAccountOpen(false)}
        onSyncNow={handleSyncYtmLibrary}
        onSignedOut={() => {
          setAccount(null);
          setYtmSyncData(null);
        }}
        onOpenPlaylist={(browseId) => navigate({ view: "playlist", browseId })}
        onOpenAlbum={(browseId) => navigate({ view: "album", browseId })}
      />

      {/* Minimal Toasts */}
      {toasts.length > 0 && (
        <div className="fixed bottom-[98px] right-5 z-[80] flex flex-col gap-2 pointer-events-none">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`popover-enter px-4 py-2 rounded-xl text-xs font-medium shadow-[0_14px_34px_rgba(0,0,0,0.6)] ring-1 ${
                t.tone === "error"
                  ? "bg-[#281515] ring-[#e98c8c]/28 text-[#f5c2c2]"
                  : "bg-[#1a1a18] ring-white/[0.08] text-[#f5f5f4]"
              }`}
            >
              {t.text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
