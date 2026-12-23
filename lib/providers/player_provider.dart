import 'dart:async';
import 'dart:math' as math;
import 'dart:typed_data';
import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:just_audio/just_audio.dart';
import 'package:video_player/video_player.dart';
import '../core/models/music_models.dart';
import '../core/theme/color_extractor.dart';
import '../core/theme/velune_theme.dart';
import '../services/audio_handler.dart';
import '../services/cache_service.dart';
import '../services/database_service.dart';
import '../services/innertube_client.dart';
import '../services/listenbrainz_service.dart';
import '../services/lyrics_service.dart';
import '../services/sponsorblock_service.dart';
import 'library_provider.dart';
import 'service_providers.dart';
import 'settings_provider.dart';

class PlaybackUiState {
  final List<Track> queue;
  final int currentIndex;
  final bool isPlaying;
  final bool isBuffering;
  final bool isLoadingTrack;
  final Duration position;
  final Duration duration;
  final Duration bufferedPosition;
  final bool shuffle;
  final RepeatMode repeat;
  final ResolvedStreamInfo? currentStream;
  final LyricsData lyrics;
  final bool lyricsLoading;
  final List<SponsorSegment> sponsorSegments;
  final SleepTimerMode sleepTimer;
  final bool mvMode;
  final bool mvLoading;
  final ResolvedVideoInfo? mvInfo;
  final String? mvError;
  final VideoPlayerController? mvController;
  final bool radioLoading;
  final String? error;
  final String? statusToast;

  const PlaybackUiState({
    this.queue = const [],
    this.currentIndex = -1,
    this.isPlaying = false,
    this.isBuffering = false,
    this.isLoadingTrack = false,
    this.position = Duration.zero,
    this.duration = Duration.zero,
    this.bufferedPosition = Duration.zero,
    this.shuffle = false,
    this.repeat = RepeatMode.off,
    this.currentStream,
    this.lyrics = LyricsData.empty,
    this.lyricsLoading = false,
    this.sponsorSegments = const [],
    this.sleepTimer = const SleepTimerOff(),
    this.mvMode = false,
    this.mvLoading = false,
    this.mvInfo,
    this.mvError,
    this.mvController,
    this.radioLoading = false,
    this.error,
    this.statusToast,
  });

  Track? get currentTrack =>
      (currentIndex >= 0 && currentIndex < queue.length)
          ? queue[currentIndex]
          : null;

  bool get hasTrack => currentTrack != null;

  PlaybackUiState copyWith({
    List<Track>? queue,
    int? currentIndex,
    bool? isPlaying,
    bool? isBuffering,
    bool? isLoadingTrack,
    Duration? position,
    Duration? duration,
    Duration? bufferedPosition,
    bool? shuffle,
    RepeatMode? repeat,
    ResolvedStreamInfo? currentStream,
    bool clearCurrentStream = false,
    LyricsData? lyrics,
    bool? lyricsLoading,
    List<SponsorSegment>? sponsorSegments,
    SleepTimerMode? sleepTimer,
    bool? mvMode,
    bool? mvLoading,
    ResolvedVideoInfo? mvInfo,
    bool clearMvInfo = false,
    String? mvError,
    bool clearMvError = false,
    VideoPlayerController? mvController,
    bool clearMvController = false,
    bool? radioLoading,
    String? error,
    bool clearError = false,
    String? statusToast,
    bool clearStatusToast = false,
  }) {
    return PlaybackUiState(
      queue: queue ?? this.queue,
      currentIndex: currentIndex ?? this.currentIndex,
      isPlaying: isPlaying ?? this.isPlaying,
      isBuffering: isBuffering ?? this.isBuffering,
      isLoadingTrack: isLoadingTrack ?? this.isLoadingTrack,
      position: position ?? this.position,
      duration: duration ?? this.duration,
      bufferedPosition: bufferedPosition ?? this.bufferedPosition,
      shuffle: shuffle ?? this.shuffle,
      repeat: repeat ?? this.repeat,
      currentStream:
          clearCurrentStream ? null : (currentStream ?? this.currentStream),
      lyrics: lyrics ?? this.lyrics,
      lyricsLoading: lyricsLoading ?? this.lyricsLoading,
      sponsorSegments: sponsorSegments ?? this.sponsorSegments,
      sleepTimer: sleepTimer ?? this.sleepTimer,
      mvMode: mvMode ?? this.mvMode,
      mvLoading: mvLoading ?? this.mvLoading,
      mvInfo: clearMvInfo ? null : (mvInfo ?? this.mvInfo),
      mvError: clearMvError ? null : (mvError ?? this.mvError),
      mvController:
          clearMvController ? null : (mvController ?? this.mvController),
      radioLoading: radioLoading ?? this.radioLoading,
      error: clearError ? null : (error ?? this.error),
      statusToast: clearStatusToast ? null : (statusToast ?? this.statusToast),
    );
  }
}

/// Result of the proportional MV-to-audio drift controller (unit-testable).
class MvSyncDecision {
  final bool hardSeek;
  final int seekTargetMs;
  final double targetSpeed;

  const MvSyncDecision({
    required this.hardSeek,
    required this.seekTargetMs,
    required this.targetSpeed,
  });
}

class PlayerController extends StateNotifier<PlaybackUiState> {
  final VeluneAudioHandler _audio;
  final CacheService _cache;
  final InnerTubeClient _innertube;
  final LyricsService _lyrics;
  final SponsorBlockService _sponsorBlock;
  final ListenBrainzService _listenBrainz;
  final DatabaseService _db;
  final Dio _dio;
  final Ref _ref;

  final List<StreamSubscription<dynamic>> _subs = [];
  final Set<String> _skippedSponsorUuids = {};
  final math.Random _rng = math.Random();

  int _playRequestSeq = 0;
  int _mvRequestSeq = 0;
  bool _scrobbledCurrent = false;
  int _trackStartedAtSec = 0;
  Timer? _sleepTimer;
  Timer? _mvSyncTimer;
  Timer? _prewarmTimer;
  Timer? _queueSaveDebounce;
  String? _lastLyricsBrowseId;
  bool _mvSeeking = false;
  bool _mvWasBuffering = false;
  VoidCallback? _mvBufferingListener;
  DateTime _lastMvSeekAt = DateTime.fromMillisecondsSinceEpoch(0);
  int _midStreamRecoveryCount = 0;
  bool _recoveringPlayback = false;

  PlayerController({
    required VeluneAudioHandler audio,
    required CacheService cache,
    required InnerTubeClient innertube,
    required LyricsService lyrics,
    required SponsorBlockService sponsorBlock,
    required ListenBrainzService listenBrainz,
    required DatabaseService db,
    required Dio dio,
    required Ref ref,
  })  : _audio = audio,
        _cache = cache,
        _innertube = innertube,
        _lyrics = lyrics,
        _sponsorBlock = sponsorBlock,
        _listenBrainz = listenBrainz,
        _db = db,
        _dio = dio,
        _ref = ref,
        super(const PlaybackUiState()) {
    _bindAudioStreams();
    _restoreSavedQueue();
  }

  void _bindAudioStreams() {
    _audio.onSkipToNextRequested = () => skipToNext();
    _audio.onSkipToPreviousRequested = () => skipToPrevious();
    _audio.onTrackCompleted = () => _handleTrackCompleted();
    _audio.onPlaybackError = (err) => unawaited(_handlePlaybackError(err));

    _subs.add(
      _audio.playerStateStream.listen((ps) {
        if (!mounted) return;
        final buffering = ps.processingState == ProcessingState.loading ||
            ps.processingState == ProcessingState.buffering;
        state = state.copyWith(isPlaying: ps.playing, isBuffering: buffering);
        _syncMvPlayPause(ps.playing);
      }),
    );

    _subs.add(
      _audio.positionStream.listen((pos) {
        if (!mounted) return;
        state = state.copyWith(position: pos);
        _checkSponsorBlockSkip(pos);
        _checkListenBrainzScrobble(pos);
      }),
    );

    _subs.add(
      _audio.durationStream.listen((dur) {
        if (!mounted || dur == null) return;
        state = state.copyWith(duration: dur);
      }),
    );

    _subs.add(
      _audio.bufferedPositionStream.listen((buf) {
        if (!mounted) return;
        state = state.copyWith(bufferedPosition: buf);
      }),
    );
  }

  Future<void> _restoreSavedQueue() async {
    try {
      final saved = await _db.loadSavedQueue();
      if (saved == null || saved.tracks.isEmpty || !mounted) return;
      final idx = saved.currentIndex.clamp(0, saved.tracks.length - 1);
      state = state.copyWith(
        queue: saved.tracks,
        currentIndex: idx,
        shuffle: saved.shuffle,
        repeat: saved.repeat,
      );
      final track = saved.tracks[idx];
      _updateDynamicPalette(track.thumbnail);
      _fetchLyricsForTrack(track);
    } catch (_) {}
  }

  void _scheduleQueuePersist() {
    _queueSaveDebounce?.cancel();
    _queueSaveDebounce = Timer(const Duration(milliseconds: 600), () {
      if (state.queue.isEmpty) return;
      _db.saveQueue(
        PersistedQueue(
          tracks: state.queue,
          currentIndex: state.currentIndex,
          positionSeconds: state.position.inMilliseconds / 1000.0,
          shuffle: state.shuffle,
          repeat: state.repeat,
        ),
      );
    });
  }

  /// Plays [track]. When [contextQueue] is omitted or single-item and Autoplay is enabled,
  /// YouTube Music Auto-Radio automatically fills Up Next in the background.
  Future<void> playTrack(
    Track track, {
    List<Track>? contextQueue,
    int? startIndex,
    bool autoRadio = false,
  }) async {
    final List<Track> nextQueue;
    final int nextIdx;
    if (contextQueue != null && contextQueue.isNotEmpty) {
      nextQueue = List<Track>.from(contextQueue);
      nextIdx = (startIndex ??
              nextQueue.indexWhere((t) => t.videoId == track.videoId))
          .clamp(0, nextQueue.length - 1);
    } else {
      nextQueue = [track];
      nextIdx = 0;
    }

    state = state.copyWith(
      queue: nextQueue,
      currentIndex: nextIdx,
      clearError: true,
    );
    _scheduleQueuePersist();

    await _loadCurrentIndex(autoPlay: true);

    final settings = _ref.read(settingsProvider);
    if (autoRadio || (nextQueue.length == 1 && settings.autoplayEnabled)) {
      unawaited(_populateAutoRadio(track, replaceUpcoming: autoRadio));
    }
  }

  /// Starts a fresh YouTube Music Radio mix seeded by [track].
  Future<void> startRadioFromTrack(Track track) async {
    await playTrack(track, contextQueue: [track], startIndex: 0, autoRadio: true);
    _emitToast('Radio started from ${track.title}');
  }

  Future<void> playQueueIndex(int index) async {
    if (index < 0 || index >= state.queue.length) return;
    state = state.copyWith(currentIndex: index, clearError: true);
    _scheduleQueuePersist();
    await _loadCurrentIndex(autoPlay: true);
  }

  void playNextInQueue(Track track) {
    if (state.queue.isEmpty || state.currentIndex < 0) {
      unawaited(playTrack(track));
      return;
    }
    final next = List<Track>.from(state.queue);
    final insertAt = (state.currentIndex + 1).clamp(0, next.length);
    next.insert(insertAt, track);
    state = state.copyWith(queue: next);
    _scheduleQueuePersist();
    _schedulePrewarmNext();
    _emitToast('Playing next: ${track.title}');
  }

  void addToQueue(Track track) {
    if (state.queue.isEmpty) {
      unawaited(playTrack(track));
      return;
    }
    state = state.copyWith(queue: [...state.queue, track]);
    _scheduleQueuePersist();
    _emitToast('Added to queue: ${track.title}');
  }

  void removeFromQueue(int index) {
    if (index < 0 || index >= state.queue.length) return;
    if (index == state.currentIndex) return;
    final next = List<Track>.from(state.queue)..removeAt(index);
    final nextIdx = index < state.currentIndex
        ? state.currentIndex - 1
        : state.currentIndex;
    state = state.copyWith(queue: next, currentIndex: nextIdx);
    _scheduleQueuePersist();
  }

  void reorderQueue(int oldIndex, int newIndex) {
    if (oldIndex < 0 || oldIndex >= state.queue.length) return;
    var target = newIndex;
    if (oldIndex < target) target -= 1;
    target = target.clamp(0, state.queue.length - 1);
    if (oldIndex == target) return;

    final next = List<Track>.from(state.queue);
    final moved = next.removeAt(oldIndex);
    next.insert(target, moved);

    var curIdx = state.currentIndex;
    if (oldIndex == curIdx) {
      curIdx = target;
    } else if (oldIndex < curIdx && target >= curIdx) {
      curIdx -= 1;
    } else if (oldIndex > curIdx && target <= curIdx) {
      curIdx += 1;
    }

    state = state.copyWith(queue: next, currentIndex: curIdx);
    _scheduleQueuePersist();
  }

  void clearUpcomingQueue() {
    final cur = state.currentTrack;
    if (cur == null) return;
    state = state.copyWith(queue: [cur], currentIndex: 0);
    _scheduleQueuePersist();
    _emitToast('Cleared upcoming queue');
  }

  Future<void> _loadCurrentIndex({
    required bool autoPlay,
    bool forceRefresh = false,
    Duration? startPosition,
  }) async {
    final track = state.currentTrack;
    if (track == null) return;

    final seq = ++_playRequestSeq;
    final isMidStreamResume = startPosition != null &&
        startPosition > Duration.zero &&
        state.currentStream?.videoId == track.videoId;
    if (!isMidStreamResume) {
      _midStreamRecoveryCount = 0;
      _skippedSponsorUuids.clear();
      _scrobbledCurrent = false;
      _trackStartedAtSec = DateTime.now().millisecondsSinceEpoch ~/ 1000;
      _lastLyricsBrowseId = null;
    }

    final keepExistingMv = state.mvMode &&
        state.mvController != null &&
        state.mvController!.value.isInitialized &&
        state.mvInfo?.trackVideoId == track.videoId;
    if (!keepExistingMv) {
      await _disposeMvController();
    }
    state = state.copyWith(
      isLoadingTrack: true,
      position: startPosition ?? Duration.zero,
      duration: track.durationSeconds != null
          ? Duration(seconds: track.durationSeconds!)
          : (isMidStreamResume ? state.duration : Duration.zero),
      bufferedPosition: Duration.zero,
      clearCurrentStream: !isMidStreamResume,
      sponsorSegments: isMidStreamResume ? state.sponsorSegments : const [],
      lyrics: isMidStreamResume ? state.lyrics : LyricsData.empty,
      lyricsLoading: !isMidStreamResume,
      clearMvInfo: !keepExistingMv,
      clearMvError: true,
      clearError: true,
    );

    if (!isMidStreamResume) {
      unawaited(_updateDynamicPalette(track.thumbnail));
      unawaited(_fetchSponsorSegments(track.videoId, seq));
      // Fetch lyrics in parallel so lyrics appear immediately and never stay blank
      unawaited(_fetchLyricsForTrack(track, seq: seq));
    }

    try {
      final settings = _ref.read(settingsProvider);
      ResolvedStreamInfo? loadedStream;
      Object? lastError;

      // Up to 2 automatic attempts: if a cached file is corrupt or an IP-bound
      // pre-warmed URL 403s on 5G, evict and re-resolve cleanly before failing.
      for (var attempt = 0; attempt < 2; attempt++) {
        final shouldForce = forceRefresh || attempt > 0;
        ResolvedStreamInfo? candidate;
        try {
          candidate = await _cache.resolveStream(
            track,
            forceRefresh: shouldForce,
          );
          if (!mounted || seq != _playRequestSeq) return;

          await _audio.loadAndPlay(
            track: track,
            stream: candidate,
            volume: settings.volume,
            speed: settings.playbackSpeed,
            loudnessNormalization: settings.loudnessNormalization,
            startPosition: startPosition,
            autoPlay: autoPlay,
          );
          loadedStream = candidate;
          break;
        } catch (err) {
          lastError = err;
          if (!mounted || seq != _playRequestSeq) return;
          if (candidate != null && candidate.isCached) {
            await _cache.deleteCachedTrack(track.videoId);
          }
          _cache.invalidateStream(track.videoId);
          if (err is InnerTubeException) {
            _innertube.resetVisitorData();
          }
          if (attempt == 0) {
            await Future<void>.delayed(const Duration(milliseconds: 250));
          }
        }
      }

      if (!mounted || seq != _playRequestSeq) return;
      if (loadedStream == null) {
        throw lastError ??
            const InnerTubeException('Could not load audio stream');
      }
      final stream = loadedStream;
      unawaited(
        _audio.applyEqualizer(
          enabled: settings.eqEnabled,
          tenBandDb: settings.eqBands,
        ),
      );

      if (!mounted || seq != _playRequestSeq) return;
      state = state.copyWith(
        isLoadingTrack: false,
        currentStream: stream,
        duration: stream.durationSeconds != null
            ? Duration(seconds: stream.durationSeconds!)
            : state.duration,
      );

      // Record local play history & stats
      if (!isMidStreamResume) {
        unawaited(_ref.read(libraryProvider.notifier).recordPlay(track));
      }

      // Re-try lyrics if initial lookup returned empty and stream gave us exact duration
      if (!state.lyricsLoading &&
          !state.lyrics.synced &&
          (state.lyrics.plain == null || state.lyrics.plain!.isEmpty) &&
          stream.durationSeconds != null &&
          stream.durationSeconds != track.durationSeconds) {
        unawaited(_fetchLyricsForTrack(track, seq: seq));
      }

      // Background auto-cache if enabled and not yet cached
      if (settings.autoCache && !stream.isCached) {
        unawaited(
          _cache
              .cacheTrack(
                track,
                existingStream: stream,
                pin: false,
                maxCacheMb: settings.maxCacheMb,
              )
              .then((row) {
            if (row != null && mounted) {
              _ref.read(libraryProvider.notifier).refreshCache();
            }
          }),
        );
      }

      // ListenBrainz `playing_now`
      if (settings.listenbrainzEnabled &&
          settings.listenbrainzToken.trim().isNotEmpty) {
        unawaited(
          _listenBrainz.submitListen(
            settings.listenbrainzToken,
            track,
            playingNow: true,
          ),
        );
      }

      // Auto-load MV if MV mode is toggled on (or start existing controller for same track)
      if (state.mvMode) {
        if (keepExistingMv && state.mvController != null) {
          unawaited(_seekMvController(startPosition ?? Duration.zero));
          if (autoPlay) {
            unawaited(state.mvController!.play());
          }
          _startMvDriftSync();
        } else {
          unawaited(_loadMvForTrack(track));
        }
      }

      // If near end of queue and Autoplay is enabled, extend with Auto-Radio
      if (settings.autoplayEnabled &&
          state.queue.length - state.currentIndex <= 2) {
        unawaited(_populateAutoRadio(track, replaceUpcoming: false));
      } else {
        _schedulePrewarmNext();
      }
    } catch (e) {
      if (!mounted || seq != _playRequestSeq) return;
      state = state.copyWith(
        isLoadingTrack: false,
        error: e.toString(),
      );
    }
  }

  Future<void> _handlePlaybackError(Object error) async {
    if (!mounted || _recoveringPlayback || state.isLoadingTrack) return;
    final track = state.currentTrack;
    if (track == null) return;
    if (_midStreamRecoveryCount >= 2) {
      state = state.copyWith(
        isPlaying: false,
        isBuffering: false,
        error: 'Stream interrupted: $error',
      );
      return;
    }

    _recoveringPlayback = true;
    _midStreamRecoveryCount++;
    try {
      final resumePos = _audio.currentPosition > Duration.zero
          ? _audio.currentPosition
          : state.position;
      if (state.currentStream?.isCached == true) {
        await _cache.deleteCachedTrack(track.videoId);
      }
      _cache.invalidateStream(track.videoId);
      await _loadCurrentIndex(
        autoPlay: true,
        forceRefresh: true,
        startPosition: resumePos,
      );
    } finally {
      _recoveringPlayback = false;
    }
  }

  Future<void> togglePlayPause() async {
    final track = state.currentTrack;
    if (track == null) return;
    if (state.isLoadingTrack) return;

    final needsReload = state.currentStream == null ||
        state.currentStream!.videoId != track.videoId ||
        (state.error != null && state.error!.isNotEmpty) ||
        _audio.processingState == ProcessingState.idle;
    if (needsReload) {
      await _loadCurrentIndex(
        autoPlay: true,
        forceRefresh: state.error != null && state.error!.isNotEmpty,
      );
      return;
    }
    if (_audio.processingState == ProcessingState.completed) {
      await _audio.seek(Duration.zero);
      await _audio.play();
      await _seekMvController(Duration.zero);
      return;
    }
    if (state.isPlaying) {
      await _audio.pause();
    } else {
      await _audio.play();
    }
  }

  Future<void> seek(Duration pos) async {
    final clamped = pos < Duration.zero
        ? Duration.zero
        : (state.duration > Duration.zero && pos > state.duration
            ? state.duration
            : pos);
    state = state.copyWith(position: clamped);
    await Future.wait([
      _audio.seek(clamped),
      _seekMvController(clamped, leadIfPlaying: true),
    ]);
  }

  Future<void> skipToNext({bool fromAutoAdvance = false}) async {
    if (state.queue.isEmpty) return;

    if (fromAutoAdvance && state.repeat == RepeatMode.one) {
      await _audio.seek(Duration.zero);
      await _audio.play();
      await _seekMvController(Duration.zero);
      return;
    }

    int? nextIdx;
    if (state.shuffle && state.queue.length > 1) {
      var candidate = _rng.nextInt(state.queue.length);
      if (candidate == state.currentIndex) {
        candidate = (candidate + 1) % state.queue.length;
      }
      nextIdx = candidate;
    } else if (state.currentIndex + 1 < state.queue.length) {
      nextIdx = state.currentIndex + 1;
    } else if (state.repeat == RepeatMode.all) {
      nextIdx = 0;
    }

    if (nextIdx != null) {
      state = state.copyWith(currentIndex: nextIdx);
      _scheduleQueuePersist();
      await _loadCurrentIndex(autoPlay: true);
    } else if (_ref.read(settingsProvider).autoplayEnabled &&
        state.currentTrack != null) {
      // Queue exhausted -> fetch Auto-Radio immediately and play next
      await _populateAutoRadio(state.currentTrack!, replaceUpcoming: false);
      if (state.currentIndex + 1 < state.queue.length) {
        state = state.copyWith(currentIndex: state.currentIndex + 1);
        _scheduleQueuePersist();
        await _loadCurrentIndex(autoPlay: true);
      }
    }
  }

  Future<void> skipToPrevious() async {
    if (state.queue.isEmpty) return;
    // Restart current track and keep playing if > 3 seconds into the song
    if (state.position.inSeconds > 3) {
      await _audio.seek(Duration.zero);
      if (!state.isPlaying) {
        await _audio.play();
      }
      await _seekMvController(Duration.zero);
      return;
    }
    if (state.currentIndex > 0) {
      state = state.copyWith(currentIndex: state.currentIndex - 1);
      _scheduleQueuePersist();
      await _loadCurrentIndex(autoPlay: true);
    } else if (state.repeat == RepeatMode.all && state.queue.length > 1) {
      state = state.copyWith(currentIndex: state.queue.length - 1);
      _scheduleQueuePersist();
      await _loadCurrentIndex(autoPlay: true);
    } else {
      await _audio.seek(Duration.zero);
      await _audio.play();
    }
  }

  Future<void> _handleTrackCompleted() async {
    if (state.sleepTimer is SleepTimerEndOfTrack) {
      await _audio.pause();
      state = state.copyWith(sleepTimer: const SleepTimerOff());
      _emitToast('Sleep timer paused playback');
      return;
    }
    await skipToNext(fromAutoAdvance: true);
  }

  void toggleShuffle() {
    state = state.copyWith(shuffle: !state.shuffle);
    _scheduleQueuePersist();
  }

  void cycleRepeatMode() {
    final next = switch (state.repeat) {
      RepeatMode.off => RepeatMode.all,
      RepeatMode.all => RepeatMode.one,
      RepeatMode.one => RepeatMode.off,
    };
    state = state.copyWith(repeat: next);
    _scheduleQueuePersist();
  }

  // --- Auto-Radio ---

  Future<void> _populateAutoRadio(
    Track seed, {
    required bool replaceUpcoming,
  }) async {
    if (state.radioLoading) return;
    state = state.copyWith(radioLoading: true);
    try {
      final up = await _innertube.getUpNext(seed.videoId);
      if (!mounted) return;
      _lastLyricsBrowseId ??= up.lyricsBrowseId;

      final existingIds = replaceUpcoming
          ? {seed.videoId}
          : state.queue.map((t) => t.videoId).toSet();
      final additions = up.tracks
          .where((t) => t.videoId.isNotEmpty && existingIds.add(t.videoId))
          .toList();

      if (additions.isNotEmpty) {
        final curQueue = List<Track>.from(state.queue);
        if (replaceUpcoming &&
            state.currentIndex >= 0 &&
            state.currentIndex < curQueue.length) {
          final prefix = curQueue.sublist(0, state.currentIndex + 1);
          state = state.copyWith(queue: [...prefix, ...additions]);
        } else {
          state = state.copyWith(queue: [...curQueue, ...additions]);
        }
        _scheduleQueuePersist();
        _schedulePrewarmNext();
      }
    } catch (_) {
    } finally {
      if (mounted) state = state.copyWith(radioLoading: false);
    }
  }

  // --- Lyrics ---

  Future<void> _fetchLyricsForTrack(
    Track track, {
    int? seq,
    String? providerOverride,
    bool forceRefresh = false,
  }) async {
    state = state.copyWith(lyricsLoading: true);
    final provider =
        providerOverride ?? _ref.read(settingsProvider).preferredLyricsProvider;
    try {
      final data = await _lyrics.getLyrics(
        videoId: track.videoId,
        title: track.title,
        artist: track.artistDisplay,
        album: track.album?.name,
        durationSeconds:
            state.currentStream?.durationSeconds ?? track.durationSeconds,
        preferredProvider: provider,
        lyricsBrowseId: _lastLyricsBrowseId,
        forceRefresh: forceRefresh,
      );
      if (!mounted) return;
      if (seq != null && seq != _playRequestSeq) return;
      if (state.currentTrack?.videoId != track.videoId) return;
      state = state.copyWith(lyrics: data, lyricsLoading: false);
    } catch (_) {
      if (!mounted) return;
      state = state.copyWith(lyricsLoading: false);
    }
  }

  Future<void> reloadLyrics({String? provider, bool forceRefresh = true}) async {
    final track = state.currentTrack;
    if (track == null) return;
    if (provider != null) {
      await _ref
          .read(settingsProvider.notifier)
          .update((s) => s.copyWith(preferredLyricsProvider: provider));
    }
    await _fetchLyricsForTrack(
      track,
      providerOverride: provider,
      forceRefresh: forceRefresh,
    );
  }

  // --- Music Video (MV) Sync Engine ---

  Future<void> toggleMvMode() async {
    final next = !state.mvMode;
    state = state.copyWith(mvMode: next, clearMvError: true);
    if (!next) {
      await _disposeMvController();
      state = state.copyWith(clearMvInfo: true, mvLoading: false);
    } else if (state.currentTrack != null) {
      await _loadMvForTrack(state.currentTrack!);
    }
  }

  Future<void> setVideoQuality(int quality) async {
    await _ref
        .read(settingsProvider.notifier)
        .update((s) => s.copyWith(videoQuality: quality));
    if (state.mvMode && state.currentTrack != null) {
      await _loadMvForTrack(state.currentTrack!);
    }
  }

  Future<void> _loadMvForTrack(Track track) async {
    final seq = ++_mvRequestSeq;
    await _disposeMvController();
    state = state.copyWith(mvLoading: true, clearMvError: true, clearMvInfo: true);

    try {
      final quality = _ref.read(settingsProvider).videoQuality;
      final info = await _innertube.resolveVideoForTrack(
        track.videoId,
        maxHeight: quality,
        title: track.title,
        artist: track.artistDisplay,
      );
      if (!mounted || seq != _mvRequestSeq || !state.mvMode) return;
      if (info == null) {
        state = state.copyWith(
          mvLoading: false,
          mvError: 'No Music Video stream available for this track.',
        );
        return;
      }

      final controller = VideoPlayerController.networkUrl(
        Uri.parse(info.streamUrl),
        httpHeaders: {
          'User-Agent': info.userAgent ??
              'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
        },
        videoPlayerOptions: VideoPlayerOptions(mixWithOthers: true),
      );
      await controller.initialize();
      await controller.setVolume(0.0); // Audio is driven by VeluneAudioHandler
      final baseSpeed = _ref.read(settingsProvider).playbackSpeed.clamp(0.5, 2.0);
      await controller.setPlaybackSpeed(baseSpeed);

      if (!mounted || seq != _mvRequestSeq || !state.mvMode) {
        await controller.dispose();
        return;
      }

      // Mount VideoPlayer texture before starting playback so Android Surface attaches cleanly
      state = state.copyWith(
        mvLoading: false,
        mvInfo: info,
        mvController: controller,
      );

      final pos = _audio.player.position;
      // Pre-lead seek by +400ms so the decoded first frame lands right on the beat
      // instead of starting 1-1.5s behind while the HTTP range seek resolves.
      if (pos > const Duration(milliseconds: 600) &&
          pos < controller.value.duration) {
        final leadMs = (pos.inMilliseconds + 400)
            .clamp(0, controller.value.duration.inMilliseconds - 400);
        _lastMvSeekAt = DateTime.now();
        await controller.seekTo(Duration(milliseconds: leadMs));
      }
      if (!mounted || seq != _mvRequestSeq || !state.mvMode) return;
      _attachMvBufferRecoveryListener(controller);
      if (state.isPlaying) {
        await controller.play();
      }
      _startMvDriftSync();
    } catch (e) {
      if (!mounted || seq != _mvRequestSeq) return;
      state = state.copyWith(
        mvLoading: false,
        mvError: 'Could not load Music Video: $e',
      );
    }
  }

  void _schedulePrewarmNext() {
    _prewarmTimer?.cancel();
    _prewarmTimer = Timer(const Duration(milliseconds: 1400), () {
      if (!mounted) return;
      final nextIdx = state.currentIndex + 1;
      if (nextIdx >= 0 && nextIdx < state.queue.length) {
        unawaited(_cache.prewarmTrack(state.queue[nextIdx]));
      }
    });
  }

  /// Pure proportional PLL controller for MV-to-audio synchronization.
  /// Avoids hardware decoder flushes on small/medium drift while closing 1-1.5s
  /// delays in ~4-5 seconds instead of ~25 seconds.
  static MvSyncDecision computeMvSyncAction({
    required int audioMs,
    required int videoMs,
    required double baseSpeed,
    required bool canHardSeek,
  }) {
    final driftMs = audioMs - videoMs;
    final absDrift = driftMs.abs();

    if (absDrift > 1800 && canHardSeek) {
      // Lead-compensate hard-seek by +350ms to absorb keyframe decode latency
      return MvSyncDecision(
        hardSeek: true,
        seekTargetMs: audioMs + 350,
        targetSpeed: baseSpeed,
      );
    }
    if (absDrift > 1100) {
      final mult = driftMs > 0 ? 1.32 : 0.68;
      return MvSyncDecision(
        hardSeek: false,
        seekTargetMs: audioMs,
        targetSpeed: (baseSpeed * mult).clamp(0.5, 2.0),
      );
    }
    if (absDrift > 400) {
      final mult = driftMs > 0 ? 1.18 : 0.82;
      return MvSyncDecision(
        hardSeek: false,
        seekTargetMs: audioMs,
        targetSpeed: (baseSpeed * mult).clamp(0.5, 2.0),
      );
    }
    if (absDrift > 120) {
      final mult = driftMs > 0 ? 1.08 : 0.92;
      return MvSyncDecision(
        hardSeek: false,
        seekTargetMs: audioMs,
        targetSpeed: (baseSpeed * mult).clamp(0.5, 2.0),
      );
    }
    return MvSyncDecision(
      hardSeek: false,
      seekTargetMs: audioMs,
      targetSpeed: baseSpeed,
    );
  }

  void _attachMvBufferRecoveryListener(VideoPlayerController ctrl) {
    _mvWasBuffering = ctrl.value.isBuffering;
    void onValue() {
      final buffering = ctrl.value.isBuffering;
      if (_mvWasBuffering && !buffering && state.mvMode && state.isPlaying) {
        // Trigger immediate drift resync right after a mobile-network buffer dip
        unawaited(_runMvDriftTick());
      }
      _mvWasBuffering = buffering;
    }

    _mvBufferingListener = onValue;
    ctrl.addListener(onValue);
  }

  void _startMvDriftSync() {
    _mvSyncTimer?.cancel();
    _mvSyncTimer = Timer.periodic(
      const Duration(milliseconds: 700),
      (_) => unawaited(_runMvDriftTick()),
    );
  }

  Future<void> _runMvDriftTick() async {
    if (_mvSeeking || !mounted) return;
    final ctrl = state.mvController;
    if (ctrl == null || !ctrl.value.isInitialized || !state.mvMode) return;
    if (ctrl.value.isBuffering) return;

    if (!state.isPlaying) {
      if (ctrl.value.isPlaying) {
        unawaited(ctrl.pause());
      }
      return;
    }

    if (!ctrl.value.isPlaying) {
      unawaited(ctrl.play());
      return;
    }

    final audioMs = _audio.player.position.inMilliseconds;
    final liveVideoPos = await ctrl.position;
    if (!mounted || state.mvController != ctrl) return;
    final videoMs = (liveVideoPos ?? ctrl.value.position).inMilliseconds;
    final videoDurMs = ctrl.value.duration.inMilliseconds;
    if (videoDurMs <= 0 || audioMs >= videoDurMs - 600) return;

    final baseSpeed = _ref.read(settingsProvider).playbackSpeed.clamp(0.5, 2.0);
    final canHardSeek =
        DateTime.now().difference(_lastMvSeekAt) >= const Duration(seconds: 5);
    final decision = computeMvSyncAction(
      audioMs: audioMs,
      videoMs: videoMs,
      baseSpeed: baseSpeed,
      canHardSeek: canHardSeek,
    );

    if (decision.hardSeek) {
      _mvSeeking = true;
      _lastMvSeekAt = DateTime.now();
      try {
        if ((ctrl.value.playbackSpeed - baseSpeed).abs() > 0.01) {
          await ctrl.setPlaybackSpeed(baseSpeed);
        }
        final clampedTarget =
            decision.seekTargetMs.clamp(0, videoDurMs - 400);
        await ctrl.seekTo(Duration(milliseconds: clampedTarget));
        if (state.isPlaying && !ctrl.value.isPlaying) {
          await ctrl.play();
        }
      } finally {
        _mvSeeking = false;
      }
    } else if ((ctrl.value.playbackSpeed - decision.targetSpeed).abs() > 0.01) {
      await ctrl.setPlaybackSpeed(decision.targetSpeed);
    }
  }

  void _syncMvPlayPause(bool playing) {
    final ctrl = state.mvController;
    if (ctrl == null || !ctrl.value.isInitialized) return;
    if (playing && !ctrl.value.isPlaying) {
      unawaited(ctrl.play());
    } else if (!playing && ctrl.value.isPlaying) {
      unawaited(ctrl.pause());
    }
  }

  Future<void> _seekMvController(
    Duration pos, {
    bool leadIfPlaying = false,
  }) async {
    final ctrl = state.mvController;
    if (ctrl == null || !ctrl.value.isInitialized) return;
    final dur = ctrl.value.duration;
    if (dur <= Duration.zero || pos >= dur) return;
    final targetMs = leadIfPlaying && state.isPlaying
        ? (pos.inMilliseconds + 250).clamp(0, dur.inMilliseconds - 200)
        : pos.inMilliseconds.clamp(0, dur.inMilliseconds - 200);
    _mvSeeking = true;
    _lastMvSeekAt = DateTime.now();
    try {
      await ctrl.seekTo(Duration(milliseconds: targetMs));
      if (state.isPlaying && !ctrl.value.isPlaying) {
        await ctrl.play();
      }
    } finally {
      _mvSeeking = false;
    }
  }

  Future<void> _disposeMvController() async {
    _mvSyncTimer?.cancel();
    _mvSyncTimer = null;
    _mvSeeking = false;
    _mvWasBuffering = false;
    final ctrl = state.mvController;
    if (ctrl != null) {
      if (_mvBufferingListener != null) {
        try {
          ctrl.removeListener(_mvBufferingListener!);
        } catch (_) {}
        _mvBufferingListener = null;
      }
      state = state.copyWith(clearMvController: true);
      try {
        await ctrl.dispose();
      } catch (_) {}
    }
  }

  // --- SponsorBlock ---

  Future<void> _fetchSponsorSegments(String videoId, int seq) async {
    if (!_ref.read(settingsProvider).sponsorBlockEnabled) return;
    final segments = await _sponsorBlock.getSponsorSegments(videoId);
    if (!mounted || seq != _playRequestSeq) return;
    state = state.copyWith(sponsorSegments: segments);
  }

  void _checkSponsorBlockSkip(Duration pos) {
    if (!_ref.read(settingsProvider).sponsorBlockEnabled) return;
    if (state.sponsorSegments.isEmpty) return;
    final sec = pos.inMilliseconds / 1000.0;
    for (final seg in state.sponsorSegments) {
      if (sec >= seg.startSec &&
          sec < seg.endSec - 0.35 &&
          _skippedSponsorUuids.add(seg.uuid.isEmpty ? '${seg.startSec}' : seg.uuid)) {
        final target = Duration(milliseconds: (seg.endSec * 1000).round());
        unawaited(seek(target));
        _emitToast('Skipped non-music intro/intermission');
        break;
      }
    }
  }

  // --- ListenBrainz Scrobble ---

  void _checkListenBrainzScrobble(Duration pos) {
    if (_scrobbledCurrent) return;
    final track = state.currentTrack;
    if (track == null) return;
    final settings = _ref.read(settingsProvider);
    if (!settings.listenbrainzEnabled ||
        settings.listenbrainzToken.trim().isEmpty) {
      return;
    }
    final durSec = state.duration.inSeconds > 0
        ? state.duration.inSeconds
        : (track.durationSeconds ?? 0);
    if (durSec < 30) return;
    final threshold = math.min(240, (durSec * 0.5).round());
    if (pos.inSeconds >= threshold) {
      _scrobbledCurrent = true;
      unawaited(
        _listenBrainz.submitListen(
          settings.listenbrainzToken,
          track,
          playingNow: false,
          listenedAt: _trackStartedAtSec,
        ),
      );
    }
  }

  // --- Sleep Timer ---

  void setSleepTimer(SleepTimerMode mode) {
    _sleepTimer?.cancel();
    _sleepTimer = null;
    state = state.copyWith(sleepTimer: mode);

    if (mode is SleepTimerMinutes) {
      final remainingMs =
          mode.endsAtMs - DateTime.now().millisecondsSinceEpoch;
      if (remainingMs <= 0) {
        state = state.copyWith(sleepTimer: const SleepTimerOff());
        return;
      }
      _sleepTimer = Timer(Duration(milliseconds: remainingMs), () async {
        await _audio.pause();
        if (!mounted) return;
        state = state.copyWith(sleepTimer: const SleepTimerOff());
        _emitToast('Sleep timer paused playback');
      });
      final mins = (remainingMs / 60000).ceil();
      _emitToast('Sleep timer set for $mins min');
    } else if (mode is SleepTimerEndOfTrack) {
      _emitToast('Playback will pause after this track');
    } else {
      _emitToast('Sleep timer off');
    }
  }

  // --- Audio Settings Sync ---

  Future<void> setVolume(double v) async {
    await _ref
        .read(settingsProvider.notifier)
        .update((s) => s.copyWith(volume: v.clamp(0.0, 1.0)));
    await _audio.setVolumeLevel(v);
  }

  Future<void> setSpeed(double speed) async {
    final s = speed.clamp(0.5, 2.0);
    await _ref
        .read(settingsProvider.notifier)
        .update((cur) => cur.copyWith(playbackSpeed: s));
    await _audio.setPlaybackSpeed(s);
    final ctrl = state.mvController;
    if (ctrl != null && ctrl.value.isInitialized) {
      await ctrl.setPlaybackSpeed(s);
    }
  }

  Future<void> setEqualizer({
    bool? enabled,
    String? preset,
    List<double>? bands,
  }) async {
    await _ref.read(settingsProvider.notifier).update(
          (cur) => cur.copyWith(
            eqEnabled: enabled ?? cur.eqEnabled,
            eqPreset: preset ?? cur.eqPreset,
            eqBands: bands ?? cur.eqBands,
          ),
        );
    final next = _ref.read(settingsProvider);
    await _audio.applyEqualizer(
      enabled: next.eqEnabled,
      tenBandDb: next.eqBands,
    );
  }

  Future<void> setLoudnessNormalization(bool enabled) async {
    await _ref
        .read(settingsProvider.notifier)
        .update((cur) => cur.copyWith(loudnessNormalization: enabled));
    await _audio.setLoudnessGain(state.currentStream?.loudnessDb, enabled);
  }

  // --- Dynamic Album Tonal Palette ---

  Future<void> _updateDynamicPalette(String thumbnailUrl) async {
    if (thumbnailUrl.isEmpty) {
      _ref.read(tonalPaletteProvider.notifier).state =
          TonalPalette.defaultPalette;
      return;
    }
    try {
      final resp = await _dio.get<List<int>>(
        thumbnailUrl,
        options: Options(
          responseType: ResponseType.bytes,
          receiveTimeout: const Duration(seconds: 6),
        ),
      );
      final bytes = resp.data;
      if (bytes == null || bytes.isEmpty || !mounted) return;
      final palette = await extractTonalPaletteAsync(Uint8List.fromList(bytes));
      if (!mounted) return;
      _ref.read(tonalPaletteProvider.notifier).state = palette;
    } catch (_) {}
  }

  void _emitToast(String message) {
    state = state.copyWith(statusToast: message);
    Future.delayed(const Duration(seconds: 3), () {
      if (mounted && state.statusToast == message) {
        state = state.copyWith(clearStatusToast: true);
      }
    });
  }

  void clearToast() {
    state = state.copyWith(clearStatusToast: true);
  }

  @override
  void dispose() {
    for (final s in _subs) {
      s.cancel();
    }
    _sleepTimer?.cancel();
    _mvSyncTimer?.cancel();
    _prewarmTimer?.cancel();
    _queueSaveDebounce?.cancel();
    state.mvController?.dispose();
    super.dispose();
  }
}

final playerProvider =
    StateNotifierProvider<PlayerController, PlaybackUiState>((ref) {
  return PlayerController(
    audio: ref.watch(audioHandlerProvider),
    cache: ref.watch(cacheServiceProvider),
    innertube: ref.watch(innerTubeProvider),
    lyrics: ref.watch(lyricsServiceProvider),
    sponsorBlock: ref.watch(sponsorBlockProvider),
    listenBrainz: ref.watch(listenBrainzProvider),
    db: ref.watch(databaseProvider),
    dio: ref.watch(dioProvider),
    ref: ref,
  );
});
