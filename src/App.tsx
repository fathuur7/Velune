import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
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
  type HistoryEntry,
  type HomePageData,
  type ListeningStats,
  type LocalPlaylist,
  type LocalPlaylistDetail,
  type LyricsData,
  type PlaylistDetail,
  type RepeatMode,
  type ResolvedStreamInfo,
  type SearchPageData,
  type Track,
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
  const [account, setAccount] = useState<AccountProfile | null>(null);
  const [ytmSyncData, setYtmSyncData] = useState<YtmSyncResult | null>(null);
  const [ytmSyncing, setYtmSyncing] = useState(false);
  const [rightPanel, setRightPanel] = useState<"none" | "queue" | "studio">("none");
  const [featuredPlaylist, setFeaturedPlaylist] = useState<LocalPlaylistDetail | null>(null);
  const [lyrics, setLyrics] = useState<LyricsData | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [lyricsBrowseId, setLyricsBrowseId] = useState<string | null>(null);
  const lyricsTrackIdRef = useRef<string | null>(null);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const toastCounter = useRef(1);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const engineRef = useRef<DualDeckAudioEngine | null>(null);
  const playRequestSeq = useRef(0);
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
  queueRef.current = queue;
  queueIndexRef.current = queueIndex;
  repeatRef.current = repeat;
  shuffleRef.current = shuffle;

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
        api.getListeningStats(),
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
          onPlay: () => void handleTogglePlayRef.current(),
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

  const handleNext = useCallback(
    async (viaCrossfade: boolean) => {
      const q = queueRef.current;
      const idx = queueIndexRef.current;
      if (q.length === 0 || idx < 0) return;

      if (repeatRef.current === "one") {
        engineRef.current?.seek(0);
        await engineRef.current?.togglePlayPause();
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
      } else {
        setIsPlaying(false);
      }
    },
    [startPlayingTrack]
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
        void handleNextRef.current(false);
      },
      onCrossfadeNeeded: () => {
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
    engine.setLoudnessNormalization(settings.loudnessNormalization);
    engine.setEq(settings.eqEnabled, settings.eqBands);
    engine.setPlaybackSpeed(settings.playbackSpeed, settings.preservePitch);
  }, [settings, muted]);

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
      return;
    }
    let cancelled = false;
    const proxied = proxyImageUrl(serverPort, serverToken, paletteThumb);
    void extractTonalPalette(proxied).then((palette) => {
      if (!cancelled) applyTonalPalette(palette);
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

      if (e.key === "Escape") {
        if (accountOpen) setAccountOpen(false);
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
  }, [accountOpen, aboutOpen, lyricsOpen, rightPanel, currentTrack]);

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

  // Listen to Windows System Tray media menu, visibility sleep, and YTM auth events
  useEffect(() => {
    let unlistenMedia: (() => void) | undefined;
    let unlistenVis: (() => void) | undefined;
    let unlistenAuth: (() => void) | undefined;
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

  const populateRadio = useCallback(async (seedTrack: Track) => {
    setRadioLoading(true);
    try {
      const upNext = await api.getUpNext(seedTrack.videoId);
      if (upNext.lyricsBrowseId) {
        setLyricsBrowseId(upNext.lyricsBrowseId);
      }
      const extras = upNext.tracks.filter((t) => t.videoId !== seedTrack.videoId);
      if (extras.length > 0) {
        setQueue((prev) => {
          const existingIds = new Set(prev.map((t) => t.videoId));
          const unique = extras.filter((t) => !existingIds.has(t.videoId));
          return [...prev, ...unique];
        });
      }
    } catch {
      // non-fatal
    } finally {
      setRadioLoading(false);
    }
  }, []);

  const handlePlayTrack = useCallback(
    (track: Track, contextTracks?: Track[]) => {
      if (contextTracks && contextTracks.length > 0) {
        const idx = contextTracks.findIndex((t) => t.videoId === track.videoId);
        const list = idx >= 0 ? contextTracks : [track, ...contextTracks];
        const startIdx = idx >= 0 ? idx : 0;
        setQueue(list);
        setQueueIndex(startIdx);
        void startPlayingTrack(track, false);
        void api
          .getUpNext(track.videoId)
          .then((u) => {
            if (u.lyricsBrowseId) setLyricsBrowseId(u.lyricsBrowseId);
          })
          .catch(() => {});
      } else {
        setQueue([track]);
        setQueueIndex(0);
        void startPlayingTrack(track, false);
        void populateRadio(track);
      }
    },
    [startPlayingTrack, populateRadio]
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
    <div className="h-screen w-screen flex bg-[#070707] text-[#f5f5f4] overflow-hidden relative">
      <Sidebar
        route={route}
        playlists={localPlaylists}
        likedCount={likedIds.size}
        cachedCount={cachedIds.size}
        onNavigate={navigate}
        onCreatePlaylist={async (name) => {
          const created = await api.createPlaylist(name);
          const all = await api.listPlaylists();
          setLocalPlaylists(all);
          navigate({ view: "local_playlist", playlistId: created.id });
          pushToast(`Created "${created.name}"`, "success");
        }}
        onOpenAbout={() => setAboutOpen(true)}
      />

      <div className="relative flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Zero-blur artwork-synced top atmospheric light wash */}
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-[440px] z-0 transition-[background] duration-700"
          style={{
            background:
              "radial-gradient(ellipse 84% 62% at 26% -10%, rgba(var(--accent-rgb), 0.165) 0%, rgba(var(--accent-rgb), 0.05) 48%, transparent 78%), radial-gradient(ellipse 52% 46% at 86% -6%, rgba(var(--accent-rgb), 0.085) 0%, transparent 72%)",
          }}
        />

        <TopBar
          searchInputRef={searchInputRef}
          initialQuery={route.view === "search" ? route.query : ""}
          canGoBack={navPos > 0}
          canGoForward={navPos < navStack.length - 1}
          eqEnabled={settings.eqEnabled}
          studioOpen={rightPanel === "studio"}
          account={account}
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
          onOpenAccount={() => setAccountOpen(true)}
          onPlayTrack={(t) => handlePlayTrack(t)}
          onOpenAlbum={(browseId) => navigate({ view: "album", browseId })}
          onOpenArtist={(browseId) => navigate({ view: "artist", browseId })}
          onOpenPlaylist={(browseId) => navigate({ view: "playlist", browseId })}
        />

        <main className="relative z-10 flex-1 overflow-y-auto">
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
              actions={trackActions}
              onChangeTab={(tab) => navigate({ view: "library", tab })}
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
                setStats(await api.getListeningStats());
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
            if (queueIndex >= 0) {
              setQueue((prev) => prev.slice(0, queueIndex + 1));
            }
          }}
          onRefreshRadio={() => {
            if (currentTrack) void populateRadio(currentTrack);
          }}
        />
      )}

      {rightPanel === "studio" && (
        <AudioStudioPanel
          engine={engineRef.current!}
          isPlaying={isPlaying}
          streamInfo={streamInfo}
          settings={settings}
          onUpdateSettings={updateSettings}
          onClose={() => setRightPanel("none")}
        />
      )}

      {/* Floating Bottom Dock Player */}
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
          rightPanel={rightPanel}
          eqEnabled={settings.eqEnabled}
          onTogglePlay={() => void handleTogglePlay()}
          onQuickStart={handleQuickStart}
          onPrev={() => void handlePrev()}
          onNext={() => void handleNext(false)}
          onSeek={(sec) => {
            if (engineRef.current?.hasActiveSource()) {
              engineRef.current.seek(sec);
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
        onOpenArtist={(browseId) => navigate({ view: "artist", browseId })}
        onOpenAlbum={(browseId) => navigate({ view: "album", browseId })}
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
        <div className="fixed bottom-24 right-5 z-[60] flex flex-col gap-2 pointer-events-none">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`popover-enter px-4 py-2.5 rounded-full text-xs font-medium shadow-2xl border ${
                t.tone === "error"
                  ? "bg-[#2a1515] border-[#e98c8c]/30 text-[#f5c2c2]"
                  : "bg-[#1c1c1b] border-white/[0.1] text-[#f5f5f4]"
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
