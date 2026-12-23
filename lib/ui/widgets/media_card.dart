import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../core/models/music_models.dart';
import '../../core/theme/velune_theme.dart';
import '../../providers/library_provider.dart';
import '../../providers/player_provider.dart';
import '../../providers/settings_provider.dart';
import '../screens/detail_screens.dart';
import 'onda_icons.dart';
import 'track_tile.dart';
import 'velune_artwork.dart';

(String title, String subtitle, String thumb, bool isArtist, String badge)
    _itemMeta(BrowseItem item) {
  return switch (item) {
    SongBrowseItem(:final track) => (
        track.title,
        track.artistDisplay,
        track.thumbnail,
        false,
        'Song',
      ),
    AlbumBrowseItem(:final title, :final subtitle, :final thumbnail) => (
        title,
        subtitle,
        thumbnail,
        false,
        'Album',
      ),
    ArtistBrowseItem(:final name, :final subtitle, :final thumbnail) => (
        name,
        subtitle.isEmpty ? 'Artist' : subtitle,
        thumbnail,
        true,
        'Artist',
      ),
    PlaylistBrowseItem(:final title, :final author, :final thumbnail) => (
        title,
        author,
        thumbnail,
        false,
        'Playlist',
      ),
  };
}

String _dedupedSubtitle(String badge, String sub) {
  final trimmed = sub.trim();
  if (trimmed.isEmpty) return badge;
  if (trimmed.toLowerCase().startsWith(badge.toLowerCase())) {
    return trimmed;
  }
  return '$badge · $trimmed';
}

void openBrowseItem(BuildContext context, WidgetRef ref, BrowseItem item) {
  switch (item) {
    case SongBrowseItem(:final track):
      ref.read(playerProvider.notifier).playTrack(track, autoRadio: true);
    case AlbumBrowseItem(:final browseId):
      Navigator.of(context).push(
        MaterialPageRoute(
          builder: (_) => AlbumDetailScreen(browseId: browseId),
        ),
      );
    case ArtistBrowseItem(:final browseId):
      Navigator.of(context).push(
        MaterialPageRoute(
          builder: (_) => ArtistDetailScreen(browseId: browseId),
        ),
      );
    case PlaylistBrowseItem(:final browseId):
      Navigator.of(context).push(
        MaterialPageRoute(
          builder: (_) => PlaylistDetailScreen(browseId: browseId),
        ),
      );
  }
}

/// Full-width editorial poster card placed at the top of Home to anchor the issue.
class EditorialHeroPoster extends ConsumerWidget {
  final BrowseItem item;

  const EditorialHeroPoster({
    super.key,
    required this.item,
  });

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final palette = ref.watch(activePaletteProvider);
    final (title, subtitle, thumb, _, _) = _itemMeta(item);

    return Padding(
      padding: const EdgeInsets.fromLTRB(18, 6, 18, 22),
      child: GestureDetector(
        onTap: () => openBrowseItem(context, ref, item),
        child: Container(
          height: 336,
          decoration: BoxDecoration(
            color: VeluneColors.bgSurface,
            borderRadius: BorderRadius.circular(28),
            boxShadow: [
              BoxShadow(
                color: Colors.black.withValues(alpha: 0.48),
                blurRadius: 32,
                offset: const Offset(0, 16),
              ),
            ],
          ),
          clipBehavior: Clip.antiAlias,
          child: Stack(
            fit: StackFit.expand,
            children: [
              _FullBleedThumb(url: thumb),
              // Bottom magazine cover scrim (leaves top artwork unobstructed, suppresses baked cover text below)
              DecoratedBox(
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    begin: Alignment.topCenter,
                    end: Alignment.bottomCenter,
                    stops: const [0.0, 0.42, 0.68, 0.88, 1.0],
                    colors: [
                      Colors.transparent,
                      Colors.transparent,
                      Colors.black.withValues(alpha: 0.72),
                      const Color(0xFF07090C).withValues(alpha: 0.95),
                      const Color(0xFF07090C).withValues(alpha: 0.99),
                    ],
                  ),
                ),
              ),
              // Bottom asymmetric typography + tactile play trigger
              Positioned(
                left: 20,
                right: 18,
                bottom: 20,
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text(
                            title,
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: ondaEditorialStyle(
                              fontSize: 28,
                              fontWeight: FontWeight.w600,
                              height: 1.08,
                            ),
                          ),
                          if (subtitle.isNotEmpty) ...[
                            const SizedBox(height: 6),
                            Text(
                              subtitle,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                color: VeluneColors.ink1.withValues(alpha: 0.78),
                                fontSize: 13,
                                fontWeight: FontWeight.w500,
                              ),
                            ),
                          ],
                        ],
                      ),
                    ),
                    const SizedBox(width: 14),
                    Container(
                      width: 52,
                      height: 52,
                      decoration: BoxDecoration(
                        color: palette.accent,
                        shape: BoxShape.circle,
                        boxShadow: [
                          BoxShadow(
                            color: palette.accent.withValues(alpha: 0.36),
                            blurRadius: 18,
                            offset: const Offset(0, 6),
                          ),
                        ],
                      ),
                      alignment: Alignment.center,
                      child: OndaIcon(
                        item is SongBrowseItem
                            ? OndaGlyph.play
                            : OndaGlyph.arrowUpRight,
                        size: 22,
                        color: VeluneColors.bgBase,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class BrowseItemCard extends ConsumerWidget {
  final BrowseItem item;
  final double width;

  const BrowseItemCard({
    super.key,
    required this.item,
    this.width = 148,
  });

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final (title, subtitle, thumb, isArtist, _) = _itemMeta(item);

    return SizedBox(
      width: width,
      child: InkWell(
        onTap: () => openBrowseItem(context, ref, item),
        borderRadius: BorderRadius.circular(18),
        child: Column(
          crossAxisAlignment:
              isArtist ? CrossAxisAlignment.center : CrossAxisAlignment.start,
          children: [
            VeluneArtwork(
              url: thumb,
              size: width,
              radius: 18,
              circular: isArtist,
              fallbackIcon: isArtist
                  ? Icons.person_rounded
                  : Icons.music_note_rounded,
            ),
            const SizedBox(height: 9),
            Text(
              title,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              textAlign: isArtist ? TextAlign.center : TextAlign.start,
              style: const TextStyle(
                color: VeluneColors.ink1,
                fontSize: 13.5,
                fontWeight: FontWeight.w700,
                letterSpacing: -0.2,
              ),
            ),
            const SizedBox(height: 2),
            Text(
              subtitle,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              textAlign: isArtist ? TextAlign.center : TextAlign.start,
              style: const TextStyle(
                color: VeluneColors.ink2,
                fontSize: 11.5,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Editorial Magazine & Asymmetric Bento shelf renderer.
/// Alternates visual rhythm by [sectionIndex] so consecutive sections never look templated.
class ShelfSectionView extends ConsumerWidget {
  final ShelfSection section;
  final int? sectionIndex;
  final bool skipFirstItem;

  const ShelfSectionView({
    super.key,
    required this.section,
    this.sectionIndex,
    this.skipFirstItem = false,
  });

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final palette = ref.watch(activePaletteProvider);
    final displayItems = skipFirstItem && section.items.length > 1
        ? section.items.sublist(1)
        : section.items;
    if (displayItems.isEmpty) return const SizedBox.shrink();

    final songTracks = displayItems
        .whereType<SongBrowseItem>()
        .map((e) => e.track)
        .toList();
    final idxNum = sectionIndex != null
        ? (sectionIndex! + 1).toString().padLeft(2, '0')
        : null;

    final isAllSongs = displayItems.isNotEmpty &&
        displayItems.every((e) => e is SongBrowseItem);

    // Choose non-repetitive editorial archetype
    Widget content;
    if (section.layout == 'list') {
      content = _EditorialListContent(items: displayItems);
    } else if (section.layout == 'quick_picks' ||
        (sectionIndex != null && isAllSongs && displayItems.length >= 4)) {
      content = _VinylLinerNoteTracks(items: displayItems);
    } else if (sectionIndex != null) {
      final variant = sectionIndex! % 3;
      if (variant == 0 && displayItems.length >= 3) {
        content = _AsymmetricBentoShelf(items: displayItems);
      } else if (variant == 1) {
        content = _CinemaWideShelf(items: displayItems);
      } else if (displayItems.length >= 4) {
        content = _StaggeredEditorialWall(items: displayItems);
      } else {
        content = _CinemaWideShelf(items: displayItems);
      }
    } else {
      // Compact horizontal strip for Detail / Library embedded carousels
      content = SizedBox(
        height: 204,
        child: ListView.separated(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 18),
          itemCount: displayItems.length,
          separatorBuilder: (_, __) => const SizedBox(width: 14),
          itemBuilder: (_, i) => BrowseItemCard(item: displayItems[i]),
        ),
      );
    }

    return Padding(
      padding: const EdgeInsets.only(bottom: 34),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 18),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (idxNum != null ||
                    (section.subtitle != null && section.subtitle!.isNotEmpty))
                  Padding(
                    padding: const EdgeInsets.only(bottom: 5),
                    child: Row(
                      children: [
                        if (idxNum != null) ...[
                          Text(
                            idxNum,
                            style: veluneMonoStyle(
                              fontSize: 11,
                              color: palette.accent,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          const SizedBox(width: 8),
                          Container(
                            width: 16,
                            height: 1,
                            color: palette.accent.withValues(alpha: 0.45),
                          ),
                          const SizedBox(width: 8),
                        ],
                        Expanded(
                          child: Text(
                            (section.subtitle != null &&
                                    section.subtitle!.isNotEmpty)
                                ? section.subtitle!.toUpperCase()
                                : (section.layout == 'quick_picks'
                                    ? 'LINER NOTES'
                                    : 'CURATED'),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: ondaMastheadStyle(
                              fontSize: 9.5,
                              color: VeluneColors.ink3,
                              letterSpacing: 1.8,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                Row(
                  crossAxisAlignment: CrossAxisAlignment.center,
                  children: [
                    Expanded(
                      child: Text(
                        section.title,
                        style: ondaEditorialStyle(
                          fontSize: 23,
                          fontWeight: FontWeight.w600,
                          letterSpacing: -0.5,
                        ),
                      ),
                    ),
                    if (songTracks.length >= 2 &&
                        (section.layout == 'quick_picks' || isAllSongs))
                      GestureDetector(
                        onTap: () {
                          ref.read(playerProvider.notifier).playTrack(
                                songTracks.first,
                                contextQueue: songTracks,
                                startIndex: 0,
                              );
                        },
                        child: Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 13,
                            vertical: 6,
                          ),
                          decoration: BoxDecoration(
                            color: palette.accent.withValues(alpha: 0.14),
                            borderRadius: BorderRadius.circular(999),
                            border: Border.all(
                              color: palette.accent.withValues(alpha: 0.3),
                            ),
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Icon(
                                Icons.play_arrow_rounded,
                                size: 15,
                                color: palette.accent,
                              ),
                              const SizedBox(width: 3),
                              Text(
                                'Play all',
                                style: TextStyle(
                                  color: palette.accent,
                                  fontSize: 11.5,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                  ],
                ),
              ],
            ),
          ),
          const SizedBox(height: 15),
          content,
        ],
      ),
    );
  }
}

/// Archetype 1: Asymmetric Bento 2+1 Grid (1 tall left feature + 2 stacked right tiles)
/// followed by a sleek mini-strip if the shelf carries extra items.
class _AsymmetricBentoShelf extends ConsumerWidget {
  final List<BrowseItem> items;
  const _AsymmetricBentoShelf({required this.items});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final primary = items[0];
    final secondaryTop = items[1];
    final secondaryBot = items[2];
    final rest = items.length > 3 ? items.sublist(3) : const <BrowseItem>[];

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 18),
          child: SizedBox(
            height: 266,
            child: Row(
              children: [
                Expanded(
                  flex: 12,
                  child: _BentoCoverTile(item: primary, large: true),
                ),
                const SizedBox(width: 10),
                Expanded(
                  flex: 9,
                  child: Column(
                    children: [
                      Expanded(
                        child: _BentoCoverTile(item: secondaryTop, large: false),
                      ),
                      const SizedBox(height: 10),
                      Expanded(
                        child: _BentoCoverTile(item: secondaryBot, large: false),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
        if (rest.isNotEmpty) ...[
          const SizedBox(height: 12),
          SizedBox(
            height: 76,
            child: ListView.separated(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 18),
              itemCount: rest.length,
              separatorBuilder: (_, __) => const SizedBox(width: 10),
              itemBuilder: (_, i) => _HorizontalPillCard(item: rest[i]),
            ),
          ),
        ],
      ],
    );
  }
}

class _BentoCoverTile extends ConsumerWidget {
  final BrowseItem item;
  final bool large;

  const _BentoCoverTile({required this.item, required this.large});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final palette = ref.watch(activePaletteProvider);
    final (title, subtitle, thumb, _, _) = _itemMeta(item);

    return GestureDetector(
      onTap: () => openBrowseItem(context, ref, item),
      child: Container(
        decoration: BoxDecoration(
          color: VeluneColors.bgSurface,
          borderRadius: BorderRadius.circular(large ? 24 : 20),
        ),
        clipBehavior: Clip.antiAlias,
        child: Stack(
          fit: StackFit.expand,
          children: [
            _FullBleedThumb(url: thumb),
            DecoratedBox(
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  begin: Alignment.topCenter,
                  end: Alignment.bottomCenter,
                  stops: const [0.15, 0.65, 1.0],
                  colors: [
                    Colors.transparent,
                    Colors.black.withValues(alpha: 0.45),
                    Colors.black.withValues(alpha: 0.90),
                  ],
                ),
              ),
            ),
            if (large)
              Positioned(
                top: 12,
                right: 12,
                child: Container(
                  width: 34,
                  height: 34,
                  decoration: BoxDecoration(
                    color: Colors.black.withValues(alpha: 0.52),
                    shape: BoxShape.circle,
                    border: Border.all(
                      color: Colors.white.withValues(alpha: 0.16),
                    ),
                  ),
                  alignment: Alignment.center,
                  child: OndaIcon(
                    item is SongBrowseItem
                        ? OndaGlyph.play
                        : OndaGlyph.arrowUpRight,
                    size: 16,
                    color: palette.accent,
                  ),
                ),
              ),
            Positioned(
              left: large ? 14 : 11,
              right: large ? 14 : 11,
              bottom: large ? 14 : 10,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    title,
                    maxLines: large ? 2 : 1,
                    overflow: TextOverflow.ellipsis,
                    style: large
                        ? ondaEditorialStyle(
                            fontSize: 18,
                            fontWeight: FontWeight.w600,
                            height: 1.15,
                          )
                        : const TextStyle(
                            color: VeluneColors.ink1,
                            fontSize: 12.5,
                            fontWeight: FontWeight.w700,
                            letterSpacing: -0.2,
                          ),
                  ),
                  if (subtitle.isNotEmpty) ...[
                    const SizedBox(height: 2),
                    Text(
                      subtitle,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: VeluneColors.ink1.withValues(alpha: 0.72),
                        fontSize: large ? 11.5 : 10.5,
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _HorizontalPillCard extends ConsumerWidget {
  final BrowseItem item;
  const _HorizontalPillCard({required this.item});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final (title, subtitle, thumb, isArtist, _) = _itemMeta(item);
    return GestureDetector(
      onTap: () => openBrowseItem(context, ref, item),
      child: Container(
        width: 214,
        padding: const EdgeInsets.all(8),
        decoration: BoxDecoration(
          color: VeluneColors.bgSurface,
          borderRadius: BorderRadius.circular(18),
        ),
        child: Row(
          children: [
            VeluneArtwork(
              url: thumb,
              size: 58,
              radius: 12,
              circular: isArtist,
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      color: VeluneColors.ink1,
                      fontSize: 13,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    subtitle,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      color: VeluneColors.ink2,
                      fontSize: 11.5,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Archetype 2: Wide 16:10 Cinema Feature Cards (landscape editorial composition).
class _CinemaWideShelf extends ConsumerWidget {
  final List<BrowseItem> items;
  const _CinemaWideShelf({required this.items});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return SizedBox(
      height: 174,
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: 18),
        itemCount: items.length,
        separatorBuilder: (_, __) => const SizedBox(width: 12),
        itemBuilder: (_, i) {
          final item = items[i];
          final (title, subtitle, thumb, _, _) = _itemMeta(item);
          return GestureDetector(
            onTap: () => openBrowseItem(context, ref, item),
            child: Container(
              width: 266,
              decoration: BoxDecoration(
                color: VeluneColors.bgSurface,
                borderRadius: BorderRadius.circular(22),
              ),
              clipBehavior: Clip.antiAlias,
              child: Stack(
                fit: StackFit.expand,
                children: [
                  _FullBleedThumb(url: thumb),
                  DecoratedBox(
                    decoration: BoxDecoration(
                      gradient: LinearGradient(
                        begin: Alignment.topCenter,
                        end: Alignment.bottomCenter,
                        stops: const [0.0, 0.44, 0.78, 1.0],
                        colors: [
                          Colors.transparent,
                          Colors.black.withValues(alpha: 0.24),
                          Colors.black.withValues(alpha: 0.76),
                          const Color(0xFF07090C).withValues(alpha: 0.96),
                        ],
                      ),
                    ),
                  ),
                  Positioned(
                    left: 14,
                    right: 12,
                    bottom: 13,
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.end,
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Text(
                                title,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: ondaEditorialStyle(
                                  fontSize: 18,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                              if (subtitle.isNotEmpty) ...[
                                const SizedBox(height: 2),
                                Text(
                                  subtitle,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(
                                    color: VeluneColors.ink1
                                        .withValues(alpha: 0.74),
                                    fontSize: 11.5,
                                  ),
                                ),
                              ],
                            ],
                          ),
                        ),
                        const SizedBox(width: 8),
                        Container(
                          width: 32,
                          height: 32,
                          decoration: BoxDecoration(
                            color: Colors.white.withValues(alpha: 0.14),
                            shape: BoxShape.circle,
                          ),
                          alignment: Alignment.center,
                          child: const OndaIcon(
                            OndaGlyph.arrowUpRight,
                            size: 15,
                            color: VeluneColors.ink1,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }
}

/// Archetype 3: Staggered 2-Column Editorial Cover Wall (asymmetric vertical offset).
class _StaggeredEditorialWall extends ConsumerWidget {
  final List<BrowseItem> items;
  const _StaggeredEditorialWall({required this.items});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final featured = items.take(4).toList();
    final rest = items.length > 4 ? items.sublist(4) : const <BrowseItem>[];

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 18),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Column(
                  children: [
                    _EditorialPortraitTile(item: featured[0], height: 218),
                    if (featured.length > 2) ...[
                      const SizedBox(height: 12),
                      _EditorialPortraitTile(item: featured[2], height: 176),
                    ],
                  ],
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Padding(
                  padding: const EdgeInsets.only(top: 24),
                  child: Column(
                    children: [
                      _EditorialPortraitTile(item: featured[1], height: 176),
                      if (featured.length > 3) ...[
                        const SizedBox(height: 12),
                        _EditorialPortraitTile(item: featured[3], height: 218),
                      ],
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
        if (rest.isNotEmpty) ...[
          const SizedBox(height: 14),
          SizedBox(
            height: 76,
            child: ListView.separated(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 18),
              itemCount: rest.length,
              separatorBuilder: (_, __) => const SizedBox(width: 10),
              itemBuilder: (_, i) => _HorizontalPillCard(item: rest[i]),
            ),
          ),
        ],
      ],
    );
  }
}

class _EditorialPortraitTile extends ConsumerWidget {
  final BrowseItem item;
  final double height;

  const _EditorialPortraitTile({required this.item, required this.height});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final (title, subtitle, thumb, _, _) = _itemMeta(item);
    return GestureDetector(
      onTap: () => openBrowseItem(context, ref, item),
      child: Container(
        height: height,
        decoration: BoxDecoration(
          color: VeluneColors.bgSurface,
          borderRadius: BorderRadius.circular(22),
        ),
        clipBehavior: Clip.antiAlias,
        child: Stack(
          fit: StackFit.expand,
          children: [
            _FullBleedThumb(url: thumb),
            DecoratedBox(
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  begin: Alignment.topCenter,
                  end: Alignment.bottomCenter,
                  stops: const [0.35, 1.0],
                  colors: [
                    Colors.transparent,
                    const Color(0xFF07090C).withValues(alpha: 0.92),
                  ],
                ),
              ),
            ),
            Positioned(
              left: 12,
              right: 12,
              bottom: 12,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    title,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      color: VeluneColors.ink1,
                      fontSize: 13.5,
                      fontWeight: FontWeight.w700,
                      height: 1.18,
                      letterSpacing: -0.2,
                    ),
                  ),
                  if (subtitle.isNotEmpty) ...[
                    const SizedBox(height: 2),
                    Text(
                      subtitle,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: VeluneColors.ink1.withValues(alpha: 0.68),
                        fontSize: 11,
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Archetype 4: Vinyl Liner-Note Numbered Tracklist (`01`, `02`, `03`...) with crisp hairline rules.
class _VinylLinerNoteTracks extends ConsumerWidget {
  final List<BrowseItem> items;
  const _VinylLinerNoteTracks({required this.items});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    // Split into swipeable editorial sleeve pages of 5 numbered tracks
    const perPage = 5;
    final pages = <List<BrowseItem>>[];
    for (var i = 0; i < items.length; i += perPage) {
      pages.add(items.sublist(i, (i + perPage).clamp(0, items.length)));
    }

    if (pages.length == 1) {
      return Padding(
        padding: const EdgeInsets.symmetric(horizontal: 18),
        child: _LinerNoteColumn(items: pages.first, startNumber: 1),
      );
    }

    final pageWidth =
        (MediaQuery.of(context).size.width - 44).clamp(290.0, 396.0);
    return SizedBox(
      height: 356,
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: 18),
        itemCount: pages.length,
        separatorBuilder: (_, __) => const SizedBox(width: 14),
        itemBuilder: (_, pageIdx) {
          return SizedBox(
            width: pageWidth,
            child: _LinerNoteColumn(
              items: pages[pageIdx],
              startNumber: pageIdx * perPage + 1,
            ),
          );
        },
      ),
    );
  }
}

class _LinerNoteColumn extends ConsumerWidget {
  final List<BrowseItem> items;
  final int startNumber;

  const _LinerNoteColumn({required this.items, required this.startNumber});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final palette = ref.watch(activePaletteProvider);
    final currentId =
        ref.watch(playerProvider.select((s) => s.currentTrack?.videoId));
    final isPlaying = ref.watch(playerProvider.select((s) => s.isPlaying));
    final likedIds = ref.watch(libraryProvider.select((l) => l.likedIds));

    return Container(
      decoration: const BoxDecoration(
        border: Border(
          top: BorderSide(color: VeluneColors.hairline),
        ),
      ),
      child: Column(
        children: [
          for (var i = 0; i < items.length; i++) ...[
            _buildLinerRow(
              context,
              ref,
              items[i],
              startNumber + i,
              palette,
              currentId,
              isPlaying,
              likedIds,
            ),
            const Divider(height: 1, thickness: 1, color: VeluneColors.hairline),
          ],
        ],
      ),
    );
  }

  Widget _buildLinerRow(
    BuildContext context,
    WidgetRef ref,
    BrowseItem item,
    int number,
    TonalPalette palette,
    String? currentId,
    bool isPlaying,
    Set<String> likedIds,
  ) {
    if (item is! SongBrowseItem) {
      return _CompactBrowseRow(item: item);
    }
    final track = item.track;
    final active = currentId == track.videoId;
    final liked = likedIds.contains(track.videoId);

    return InkWell(
      onTap: () =>
          ref.read(playerProvider.notifier).playTrack(track, autoRadio: true),
      onLongPress: () => showTrackActionsSheet(context, ref, track),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 2),
        child: Row(
          children: [
            SizedBox(
              width: 30,
              child: active
                  ? Align(
                      alignment: Alignment.centerLeft,
                      child: PlayingBarsIndicator(
                        color: palette.accent,
                        animate: isPlaying,
                        size: 14,
                      ),
                    )
                  : Text(
                      number.toString().padLeft(2, '0'),
                      style: veluneMonoStyle(
                        fontSize: 12,
                        color: VeluneColors.ink3,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
            ),
            VeluneArtwork(url: track.thumbnail, size: 46, radius: 10),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    track.title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      color: active ? palette.accent : VeluneColors.ink1,
                      fontSize: 14,
                      fontWeight: FontWeight.w700,
                      letterSpacing: -0.2,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    track.artistDisplay,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      color: VeluneColors.ink2,
                      fontSize: 12,
                    ),
                  ),
                ],
              ),
            ),
            IconButton(
              icon: OndaIcon(
                liked ? OndaGlyph.heartFilled : OndaGlyph.heart,
                size: 18,
                color: liked ? VeluneColors.likePink : VeluneColors.ink3,
              ),
              visualDensity: VisualDensity.compact,
              onPressed: () =>
                  ref.read(libraryProvider.notifier).toggleLike(track),
            ),
            IconButton(
              icon: const Icon(
                Icons.more_horiz_rounded,
                size: 19,
                color: VeluneColors.ink3,
              ),
              visualDensity: VisualDensity.compact,
              onPressed: () => showTrackActionsSheet(context, ref, track),
            ),
          ],
        ),
      ),
    );
  }
}

class _EditorialListContent extends ConsumerWidget {
  final List<BrowseItem> items;
  const _EditorialListContent({required this.items});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 10),
      child: Column(
        children: items.map((item) {
          if (item is SongBrowseItem) {
            return TrackTile(
              track: item.track,
              onTap: () => ref
                  .read(playerProvider.notifier)
                  .playTrack(item.track, autoRadio: true),
            );
          }
          return _CompactBrowseRow(item: item);
        }).toList(),
      ),
    );
  }
}

class _CompactBrowseRow extends ConsumerWidget {
  final BrowseItem item;
  const _CompactBrowseRow({required this.item});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final (title, sub, thumb, isArtist, badge) = _itemMeta(item);

    return ListTile(
      contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 2),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      leading: VeluneArtwork(
        url: thumb,
        size: 48,
        radius: 12,
        circular: isArtist,
      ),
      title: Text(
        title,
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: const TextStyle(
          color: VeluneColors.ink1,
          fontSize: 14.5,
          fontWeight: FontWeight.w600,
          letterSpacing: -0.2,
        ),
      ),
      subtitle: Text(
        _dedupedSubtitle(badge, sub),
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: const TextStyle(color: VeluneColors.ink2, fontSize: 12),
      ),
      trailing: const Icon(
        Icons.arrow_outward_rounded,
        color: VeluneColors.ink3,
        size: 18,
      ),
      onTap: () => openBrowseItem(context, ref, item),
    );
  }
}

class _FullBleedThumb extends StatelessWidget {
  final String url;
  const _FullBleedThumb({required this.url});

  @override
  Widget build(BuildContext context) {
    if (url.isEmpty) {
      return Container(
        color: VeluneColors.bgElevated,
        alignment: Alignment.center,
        child: const Icon(
          Icons.music_note_rounded,
          color: VeluneColors.ink3,
          size: 36,
        ),
      );
    }
    return OndaHdArtwork(
      url: url,
      googleSize: 1200,
      cropLetterboxOnFallback: true,
      placeholderBuilder: (_) => Container(color: VeluneColors.bgElevated),
      errorBuilder: (_) => Container(
        color: VeluneColors.bgElevated,
        alignment: Alignment.center,
        child: const Icon(
          Icons.music_note_rounded,
          color: VeluneColors.ink3,
          size: 36,
        ),
      ),
    );
  }
}
