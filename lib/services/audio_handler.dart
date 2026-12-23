import 'dart:async';
import 'dart:io';
import 'dart:math' as math;
import 'package:audio_service/audio_service.dart';
import 'package:audio_session/audio_session.dart';
import 'package:just_audio/just_audio.dart';
import '../core/models/music_models.dart';

/// Background audio handler integrating `just_audio`, `audio_service`, and `audio_session`.
/// Provides full Android Foreground MediaSession + notification + lockscreen + Bluetooth controls,
/// iOS AVAudioSession background playback + Control Center / AirPods controls, and Android native EQ.
class VeluneAudioHandler extends BaseAudioHandler with SeekHandler {
  final AudioPlayer _player;
  final AndroidEqualizer? _androidEqualizer;
  Future<void> Function()? onSkipToNextRequested;
  Future<void> Function()? onSkipToPreviousRequested;
  Future<void> Function()? onTrackCompleted;
  void Function(Object error)? onPlaybackError;

  double _baseVolume = 1.0;
  double _loudnessGain = 1.0;
  bool _completionFired = false;
  bool _pausedByInterruption = false;

  VeluneAudioHandler._(this._player, this._androidEqualizer) {
    _initSession();
    _player.playbackEventStream.listen(
      _broadcastState,
      onError: (Object error, StackTrace _) {
        onPlaybackError?.call(error);
      },
    );
    _player.playerStateStream.listen((state) {
      if (state.processingState == ProcessingState.completed) {
        if (!_completionFired) {
          _completionFired = true;
          onTrackCompleted?.call();
        }
      } else {
        _completionFired = false;
      }
    });
  }

  static Future<VeluneAudioHandler> create() async {
    AndroidEqualizer? androidEq;
    AudioPlayer player;
    if (Platform.isAndroid) {
      androidEq = AndroidEqualizer();
      player = AudioPlayer(
        audioPipeline: AudioPipeline(androidAudioEffects: [androidEq]),
      );
    } else {
      player = AudioPlayer();
    }

    return AudioService.init(
      builder: () => VeluneAudioHandler._(player, androidEq),
      config: const AudioServiceConfig(
        androidNotificationChannelId: 'app.onda.music.playback',
        androidNotificationChannelName: 'Onda Playback',
        androidNotificationOngoing: true,
        androidStopForegroundOnPause: true,
        androidShowNotificationBadge: false,
      ),
    );
  }

  Future<void> _initSession() async {
    try {
      final session = await AudioSession.instance;
      await session.configure(const AudioSessionConfiguration.music());
      session.becomingNoisyEventStream.listen((_) {
        _pausedByInterruption = false;
        pause();
      });
      session.interruptionEventStream.listen((event) {
        if (event.begin) {
          switch (event.type) {
            case AudioInterruptionType.duck:
              unawaited(_player.setVolume((_baseVolume * _loudnessGain * 0.35).clamp(0.0, 1.0)));
            case AudioInterruptionType.pause:
              if (_player.playing) {
                _pausedByInterruption = true;
                unawaited(_player.pause());
              }
            case AudioInterruptionType.unknown:
              _pausedByInterruption = false;
              unawaited(_player.pause());
          }
        } else {
          switch (event.type) {
            case AudioInterruptionType.duck:
              unawaited(_applyEffectiveVolume());
            case AudioInterruptionType.pause:
              if (_pausedByInterruption) {
                _pausedByInterruption = false;
                unawaited(play());
              }
            case AudioInterruptionType.unknown:
              _pausedByInterruption = false;
          }
        }
      });
    } catch (_) {}
  }

  Future<void> _activateSession() async {
    try {
      final session = await AudioSession.instance;
      await session.setActive(true);
    } catch (_) {}
  }

  AudioPlayer get player => _player;
  bool get hasHardwareEqualizer => _androidEqualizer != null;
  ProcessingState get processingState => _player.processingState;
  Duration get currentPosition => _player.position;

  // High-precision 50-80ms stream prevents 200-400ms lyrics/karaoke & MV sync lag
  Stream<Duration> get positionStream => _player.createPositionStream(
        steps: 800,
        minPeriod: const Duration(milliseconds: 50),
        maxPeriod: const Duration(milliseconds: 80),
      );
  Stream<Duration?> get durationStream => _player.durationStream;
  Stream<Duration> get bufferedPositionStream => _player.bufferedPositionStream;
  Stream<PlayerState> get playerStateStream => _player.playerStateStream;

  Future<void> loadAndPlay({
    required Track track,
    required ResolvedStreamInfo stream,
    required double volume,
    required double speed,
    required bool loudnessNormalization,
    Duration? startPosition,
    bool autoPlay = true,
  }) async {
    _completionFired = false;
    _baseVolume = volume.clamp(0.0, 1.0);
    _loudnessGain = _computeLoudnessGain(
      loudnessNormalization ? stream.loudnessDb : null,
    );

    final artUri =
        track.thumbnail.isNotEmpty ? Uri.tryParse(track.thumbnail) : null;
    mediaItem.add(
      MediaItem(
        id: track.videoId,
        title: track.title,
        artist: track.artistDisplay,
        album: track.album?.name,
        duration: stream.durationSeconds != null
            ? Duration(seconds: stream.durationSeconds!)
            : (track.durationSeconds != null
                ? Duration(seconds: track.durationSeconds!)
                : null),
        artUri: artUri,
      ),
    );

    final AudioSource source;
    if (stream.localFilePath != null && File(stream.localFilePath!).existsSync()) {
      source = AudioSource.file(stream.localFilePath!);
    } else {
      source = AudioSource.uri(
        Uri.parse(stream.streamUrl),
        headers: {
          'User-Agent': stream.userAgent ??
              'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)',
        },
      );
    }

    final dur = await _player.setAudioSource(
      source,
      initialPosition: startPosition ?? Duration.zero,
      preload: true,
    );
    if (dur != null && mediaItem.value != null) {
      mediaItem.add(mediaItem.value!.copyWith(duration: dur));
    }

    await _applyEffectiveVolume();
    await _player.setSpeed(speed.clamp(0.5, 2.0));
    if (autoPlay) {
      _pausedByInterruption = false;
      await _activateSession();
      // Do not await AudioPlayer.play(): in just_audio its Future only completes
      // when playback stops or finishes, which would block state updates & lyrics.
      unawaited(_player.play());
    }
  }

  double _computeLoudnessGain(double? loudnessDb) {
    if (loudnessDb == null || !loudnessDb.isFinite) return 1.0;
    // Match Velune Desktop loudness normalization: attenuate hot tracks (> 0 dB LUFS delta),
    // gently lift very quiet tracks up to +3 dB.
    final deltaDb = (-loudnessDb).clamp(-10.0, 3.0);
    return math.pow(10.0, deltaDb / 20.0).toDouble().clamp(0.25, 1.41);
  }

  Future<void> _applyEffectiveVolume() async {
    final effective = (_baseVolume * _loudnessGain).clamp(0.0, 1.0);
    await _player.setVolume(effective);
  }

  Future<void> setVolumeLevel(double volume) async {
    _baseVolume = volume.clamp(0.0, 1.0);
    await _applyEffectiveVolume();
  }

  Future<void> setLoudnessGain(double? loudnessDb, bool enabled) async {
    _loudnessGain = _computeLoudnessGain(enabled ? loudnessDb : null);
    await _applyEffectiveVolume();
  }

  Future<void> setPlaybackSpeed(double speed) async {
    await _player.setSpeed(speed.clamp(0.5, 2.0));
  }

  /// Applies the 10-band EQ curve to Android's native `AudioEffect` Equalizer by
  /// interpolating each hardware band center frequency against Velune's 10-band curve.
  Future<void> applyEqualizer({
    required bool enabled,
    required List<double> tenBandDb,
  }) async {
    final eq = _androidEqualizer;
    if (eq == null || tenBandDb.length != 10) return;
    try {
      await eq.setEnabled(enabled);
      if (!enabled) return;
      final params = await eq.parameters;
      final minDb = params.minDecibels;
      final maxDb = params.maxDecibels;
      for (final band in params.bands) {
        final centerHz = band.centerFrequency;
        final targetDb = _interpolateTenBandGain(centerHz, tenBandDb);
        await band.setGain(targetDb.clamp(minDb, maxDb));
      }
    } catch (_) {
      // Hardware EQ unavailable on some emulators or before session init
    }
  }

  static double _interpolateTenBandGain(double hz, List<double> bands) {
    if (hz <= eqFrequencies.first) return bands.first;
    if (hz >= eqFrequencies.last) return bands.last;
    final logHz = math.log(hz);
    for (var i = 0; i < eqFrequencies.length - 1; i++) {
      final f0 = eqFrequencies[i].toDouble();
      final f1 = eqFrequencies[i + 1].toDouble();
      if (hz >= f0 && hz <= f1) {
        final t = (logHz - math.log(f0)) / (math.log(f1) - math.log(f0));
        return bands[i] + (bands[i + 1] - bands[i]) * t;
      }
    }
    return 0.0;
  }

  @override
  Future<void> play() async {
    _pausedByInterruption = false;
    await _activateSession();
    unawaited(_player.play());
  }

  @override
  Future<void> pause() {
    _pausedByInterruption = false;
    return _player.pause();
  }

  @override
  Future<void> stop() async {
    await _player.stop();
    await super.stop();
  }

  @override
  Future<void> seek(Duration position) => _player.seek(position);

  @override
  Future<void> skipToNext() async {
    await onSkipToNextRequested?.call();
  }

  @override
  Future<void> skipToPrevious() async {
    await onSkipToPreviousRequested?.call();
  }

  void _broadcastState(PlaybackEvent event) {
    final playing = _player.playing;
    playbackState.add(
      playbackState.value.copyWith(
        controls: [
          MediaControl.skipToPrevious,
          if (playing) MediaControl.pause else MediaControl.play,
          MediaControl.skipToNext,
        ],
        systemActions: const {
          MediaAction.seek,
          MediaAction.seekForward,
          MediaAction.seekBackward,
          MediaAction.skipToNext,
          MediaAction.skipToPrevious,
          MediaAction.playPause,
        },
        androidCompactActionIndices: const [0, 1, 2],
        processingState: switch (_player.processingState) {
          ProcessingState.idle => AudioProcessingState.idle,
          ProcessingState.loading => AudioProcessingState.loading,
          ProcessingState.buffering => AudioProcessingState.buffering,
          ProcessingState.ready => AudioProcessingState.ready,
          ProcessingState.completed => AudioProcessingState.completed,
        },
        playing: playing,
        updatePosition: _player.position,
        bufferedPosition: _player.bufferedPosition,
        speed: _player.speed,
      ),
    );
  }
}
