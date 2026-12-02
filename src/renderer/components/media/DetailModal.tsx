/**
 * Centered detail modal.
 *
 * Hero and action bar stay fixed; only the body scrolls. Metadata, watched,
 * favorite and watchlist state all come from real backend results.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Icon from '../common/Icon';
import TitleLogo from './TitleLogo';
import TrailerModal from './TrailerModal';
import { firstTrailerId } from './TrailerEmbed';
import { usePlayer, type PlayOptions } from '../../hooks/usePlayer';
import { useMetadata } from '../../hooks/useMetadata';
import { useWatched } from '../../hooks/useWatched';
import { useFavorite, useIsFavorite } from '../../hooks/useFavorite';
import { useIsWatchlisted, toggleWatchlist } from '../../hooks/useWatchlist';
import {
  formatGenres,
  formatRating,
  formatRuntime,
  isMetadataUsable,
  parseGenres as parseNameList,
} from '../../utils/metadata';
import { formatPosition, progressPercent } from '../../utils/format';
import { formatEpisodeTitle } from '../../utils/episodeTitle';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { resumePositionFor } from '../../utils/playbackProgress';
import type { Episode, Movie, MovieWithProgress } from '../../types';
import './DetailModal.css';

interface DetailModalProps {
  movie: Movie;
  onClose: () => void;
}

export default function DetailModal({ movie, onClose }: DetailModalProps) {
  const { players, play, hasPlayer, openDownloadPage } = usePlayer();
  const { metadata, loading: metadataLoading } = useMetadata(movie);
  // Continue Watching cards carry the exact episode href. Resume that row
  // instead of the series folder, which has no saved position.
  const resumeHref = (movie as MovieWithProgress).progress_href ?? null;
  const watchedHref = resumeHref ?? movie.href;
  const { progress, watched, trackingUnavailable, toggle: toggleWatched } = useWatched(watchedHref, movie.id);
  const favorite = useIsFavorite(movie.id);
  const { toggle: toggleFavorite } = useFavorite();
  const watchlisted = useIsWatchlisted(movie.id);

  const [episodes, setEpisodes] = useState<Episode[]>([]);
  const [selectedSeason, setSelectedSeason] = useState(1);
  const [loading, setLoading] = useState(false);
  const [resolvedVideo, setResolvedVideo] = useState<string | null>(movie.video);
  const [resolvedPoster, setResolvedPoster] = useState<string | null>(movie.poster);
  const [backdropFailed, setBackdropFailed] = useState(false);
  const [coverFailed, setCoverFailed] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [trailerOpen, setTrailerOpen] = useState(false);
  const [inlineTrailer, setInlineTrailer] = useState(false);
  const [trailerFailed, setTrailerFailed] = useState(false);
  const [trailerReady, setTrailerReady] = useState(false);
  const [trailerVisible, setTrailerVisible] = useState(false);
  const [trailerState, setTrailerState] = useState<number | null>(null);
  const [trailerMuted, setTrailerMuted] = useState(true);
  const [windowActive, setWindowActive] = useState(true);
  const toastTimer = useRef<number | undefined>(undefined);
  const trailerFrameRef = useRef<HTMLIFrameElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef);

  const isSeries = movie.kind === 1;
  const usable = isMetadataUsable(metadata);
  const showMetadataSkeleton = metadataLoading && !usable;
  const rating = usable ? formatRating(metadata?.rating) : null;
  const runtime = usable ? formatRuntime(metadata?.runtime) : '';
  const genres = usable ? formatGenres(metadata?.genres) : '';
  const plot = usable ? metadata?.plot?.trim() || '' : '';
  const cast = usable ? parseNameList(metadata?.cast) : [];
  const director = usable ? parseNameList(metadata?.director) : [];
  const awards = usable ? metadata?.awards?.trim() || '' : '';
  const trailerId = usable ? firstTrailerId(metadata?.trailers) : null;
  const hasTrailer = !!trailerId;

  const backdrop = usable && metadata?.backdrop_url ? metadata.backdrop_url : resolvedPoster;
  useEffect(() => setBackdropFailed(false), [backdrop]);
  const backdropSrc = backdropFailed && resolvedPoster && resolvedPoster !== backdrop
    ? resolvedPoster
    : backdrop;

  // Cinemeta backdrop fills the 20:9 media strip; a failed backdrop falls back
  // to the poster, which is already resolved in backdropSrc.
  const coverSrc = coverFailed ? null : backdropSrc;
  useEffect(() => setCoverFailed(false), [backdropSrc]);

  // Inline trailer: mount and start playback immediately, but keep the frame
  // invisible for 3s. YouTube's start-up title and control overlays fade out in
  // that window, so only clean video is ever shown.
  useEffect(() => {
    setInlineTrailer(Boolean(trailerId));
    setTrailerFailed(false);
    setTrailerReady(false);
    setTrailerVisible(false);
    setTrailerState(null);
    setTrailerMuted(true);
    if (!trailerId) return undefined;
    const timer = window.setTimeout(() => setTrailerVisible(true), 3000);
    return () => window.clearTimeout(timer);
  }, [trailerId, movie.id]);

  // Fallback: if the frame never loads (offline, blocked, dead embed), keep the
  // Cinemeta backdrop instead of a black or endlessly loading box.
  useEffect(() => {
    if (!inlineTrailer || trailerReady || trailerFailed) return undefined;
    const timer = window.setTimeout(() => setTrailerFailed(true), 8000);
    return () => window.clearTimeout(timer);
  }, [inlineTrailer, trailerReady, trailerFailed]);

  const postTrailer = useCallback((payload: unknown) => {
    trailerFrameRef.current?.contentWindow?.postMessage(JSON.stringify(payload), '*');
  }, []);

  const sendTrailerCommand = useCallback((func: string, args: unknown[] = []) => {
    postTrailer({ event: 'command', func, args });
  }, [postTrailer]);

  const toggleTrailerAudio = useCallback(() => {
    sendTrailerCommand(trailerMuted ? 'unMute' : 'mute');
    setTrailerMuted((prev) => !prev);
  }, [trailerMuted, sendTrailerCommand]);

  // Reveal the frame only when the player reports playing. A paused or
  // buffering player draws a large centre glyph, so the cover stays instead.
  // null means no bridge message yet; keep the old behaviour then.
  const trailerShown = trailerReady
    && trailerVisible
    && windowActive
    && (trailerState === null || trailerState === 1);

  // The playlist loop trick (loop=1&playlist=ID) makes YouTube render its
  // previous/pause/next playlist bar. Listen to player state instead and seek
  // back to zero on end, so the embed never shows playlist chrome.
  useEffect(() => {
    if (!inlineTrailer || !trailerId) return undefined;
    const onMessage = (event: MessageEvent) => {
      if (!event.origin.includes('youtube')) return;
      let data: { event?: string; info?: { playerState?: number } };
      try {
        data = (typeof event.data === 'string' ? JSON.parse(event.data) : event.data);
      } catch {
        return;
      }
      if (data?.event !== 'infoDelivery') return;
      const state = data.info?.playerState;
      if (typeof state === 'number') setTrailerState(state);
      // 0 = ended, 2 = paused. The frame is not clickable, so any pause came
      // from focus loss: keep playing and loop without a playlist.
      if (state === 0) {
        sendTrailerCommand('seekTo', [0, true]);
        sendTrailerCommand('playVideo');
      } else if (state === 2) {
        sendTrailerCommand('playVideo');
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [inlineTrailer, trailerId, sendTrailerCommand]);

  // YouTube renders its pause/control overlay when the window loses focus.
  // Hide the frame on blur, resume playback on focus, and only then fade it
  // back in, so the overlay is never shown inside the media strip.
  useEffect(() => {
    if (!inlineTrailer) return undefined;
    const onBlur = () => setWindowActive(false);
    const onFocus = () => {
      setWindowActive(false);
      sendTrailerCommand('playVideo');
      window.setTimeout(() => setWindowActive(true), 800);
    };
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
    };
  }, [inlineTrailer, sendTrailerCommand]);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  useEffect(() => () => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !trailerOpen) {
        // Swallow Escape before the global Back shortcut also handles it.
        event.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose, trailerOpen]);

  useEffect(() => {
    let cancelled = false;
    window.api.media
      .resolve(movie.id)
      .then((assets) => {
        if (cancelled) return;
        setResolvedVideo(assets.video);
        setResolvedPoster(assets.poster);
        if (isSeries && assets.episodes > 0) {
          window.api.db.getEpisodes(movie.id).then((eps) => {
            if (cancelled) return;
            setEpisodes(eps);
            if (eps.length > 0) setSelectedSeason(eps[0].season);
          });
        }
      })
      .catch(() => {
        // Resolution is best effort; the folder URL still opens in a player.
      });
    return () => {
      cancelled = true;
    };
  }, [movie.id, isSeries]);

  const handlePlay = async (url?: string, fromBeginning = false) => {
    if (!hasPlayer) return;
    setLoading(true);
    // Main Resume has no explicit url; the exact episode lives in resumeHref.
    const episode = episodes.find((item) => item.href === (url || resumeHref));
    // An in-progress episode wins over the resolved "first episode" fallback.
    const playUrl = url || resumeHref || resolvedVideo || movie.video || movie.href;
    const playHref = episode?.href || resumeHref || movie.href;
    let hrefProgress = progress;
    if (playHref === watchedHref) {
      hrefProgress = progress;
    } else {
      try {
        hrefProgress = await window.api.db.getProgress(playHref);
      } catch {
        hrefProgress = null;
      }
    }
    const options: PlayOptions = {
      title: episode
        ? `${movie.title} — S${episode.season} E${episode.episode}`
        : movie.title,
      startPosition: resumePositionFor(hrefProgress ?? null, fromBeginning),
      movieId: movie.id,
      href: playHref,
      episodeId: episode?.id,
    };
    const result = await play(playUrl, options);
    if (!result.launched && result.error) console.error('Play failed:', result.error);
    setLoading(false);
  };

  const handleToggleWatched = async () => {
    const result = await toggleWatched();
    if (!result.ok) {
      showToast(result.error || 'Could not update watched state');
      return;
    }
    showToast(result.watched === 1 ? 'Marked as watched' : 'Marked as unwatched');
  };

  const handleToggleFavorite = async () => {
    const result = await toggleFavorite(movie.id);
    if (!result.ok) {
      showToast(result.error || 'Could not update favorites');
      return;
    }
    showToast(result.favorite ? 'Added to favorites' : 'Removed from favorites');
  };

  const handleToggleWatchlist = async () => {
    const result = await toggleWatchlist(movie.id, movie);
    if (!result.ok) {
      showToast(result.error || 'Could not update Watchlist');
      return;
    }
    showToast(result.watchlisted ? 'Added to Watchlist' : 'Removed from Watchlist');
  };

  const handleTrailer = () => {
    setTrailerOpen(true);
  };

  const percent = progress ? progressPercent(progress.position, progress.duration) : 0;
  const canResume = !!progress && progress.position > 0 && !watched;
  const resumeText = canResume ? formatPosition(progress!.position) : '';
  // A watched-only row can have no real timing. Never show an empty time range.
  const progressLabel = progress && progress.duration > 0 && progress.position > 0
    ? `${formatPosition(progress.position)} of ${formatPosition(progress.duration)}`
    : watched ? 'Watched' : 'Not started';

  const seasons = [...new Set(episodes.map((episode) => episode.season))].sort((a, b) => a - b);
  const seasonEpisodes = episodes.filter((episode) => episode.season === selectedSeason);

  return (
    <div
      className="detail-overlay dialog-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`${movie.title} details`}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div ref={dialogRef} className="detail dialog">
        <div className={`detail__media${trailerShown ? ' detail__media--trailer' : ''}`}>
          {coverSrc && (
            <img
              className="detail__cover"
              src={coverSrc}
              alt=""
              aria-hidden="true"
              decoding="async"
              onError={() => setCoverFailed(true)}
            />
          )}
          {inlineTrailer && !trailerFailed && trailerId && !trailerOpen && (
            <div className={`detail__trailer${trailerShown ? ' detail__trailer--ready' : ''}`}>
              <iframe
                ref={trailerFrameRef}
                src={`https://www.youtube-nocookie.com/embed/${trailerId}?autoplay=1&mute=1&controls=0&modestbranding=1&rel=0&playsinline=1&enablejsapi=1&iv_load_policy=3&disablekb=1&fs=0&autohide=1`}
                title={`${movie.title} trailer`}
                allow="autoplay; encrypted-media; picture-in-picture"
                tabIndex={-1}
                onLoad={() => {
                  setTrailerReady(true);
                  postTrailer({ event: 'listening', id: 'dhakaflix-inline' });
                  // The player can ignore messages sent before its bridge is
                  // ready, so repeat once after the frame settles.
                  window.setTimeout(
                    () => postTrailer({ event: 'listening', id: 'dhakaflix-inline' }),
                    900,
                  );
                }}
              />
            </div>
          )}
          <div className="detail__media-scrim" />
          <div className="detail__copy">
            <TitleLogo title={movie.title} logoUrl={usable ? metadata?.logo_url : null} size="detail" />
          </div>
          {trailerShown && !trailerFailed && !trailerOpen && (
            <button
              className={`detail__trailer-mute${trailerMuted ? '' : ' detail__trailer-mute--on'}`}
              onClick={toggleTrailerAudio}
              aria-label={trailerMuted ? 'Unmute trailer' : 'Mute trailer'}
              aria-pressed={!trailerMuted}
            >
              <Icon name="volume-2" style={{ fontSize: 'var(--icon-inline)' }} />
              {trailerMuted ? 'Unmute' : 'Mute'}
            </button>
          )}
          <button className="detail__close" onClick={onClose} aria-label="Close details">
            <Icon name="x" style={{ fontSize: 'var(--icon-button)' }} />
          </button>
        </div>

        <div className="detail__panel">

        <div className="detail__body" aria-busy={showMetadataSkeleton}>
          <div className="detail__meta">
            {showMetadataSkeleton && (
              <>
                <span className="detail__skeleton skeleton detail__skeleton--chip" aria-hidden="true" />
                <span className="detail__skeleton skeleton detail__skeleton--chip detail__skeleton--chip-sm" aria-hidden="true" />
                <span className="detail__skeleton skeleton detail__skeleton--chip detail__skeleton--chip-sm" aria-hidden="true" />
              </>
            )}
            {rating && (
              <span className="detail__chip detail__chip--imdb" aria-label={`IMDb ${rating}`}>
                <Icon name="star" style={{ fontSize: 'var(--icon-inline)' }} />
                {rating}
              </span>
            )}
            {movie.year && <span className="detail__chip detail__chip--ghost badge">{movie.year}</span>}
            {runtime && <span className="detail__chip detail__chip--ghost badge">{runtime}</span>}
            {movie.quality && <span className="detail__chip badge">{movie.quality}</span>}
            {movie.dual_audio === 1 && <span className="detail__chip badge">Dual Audio</span>}
            {isSeries && <span className="detail__chip detail__chip--series">Series</span>}
            {movie.category && <span className="detail__chip detail__chip--ghost badge">{movie.category}</span>}
            {genres && <span className="detail__chip detail__chip--ghost badge">{genres}</span>}
            {watched && (
              <span className="detail__chip detail__chip--watched">
                <Icon name="circle-check" style={{ fontSize: 'var(--icon-inline)' }} />
                Watched
              </span>
            )}
          </div>

          {showMetadataSkeleton && (
            <div className="detail__skeleton-block" aria-hidden="true">
              <span className="detail__skeleton skeleton detail__skeleton--plot" />
              <span className="detail__skeleton skeleton detail__skeleton--plot detail__skeleton--plot-short" />
              <div className="detail__skeleton-fact">
                <span className="detail__skeleton skeleton detail__skeleton--label" />
                <span className="detail__skeleton skeleton detail__skeleton--value" />
              </div>
              <div className="detail__skeleton-fact">
                <span className="detail__skeleton skeleton detail__skeleton--label" />
                <span className="detail__skeleton skeleton detail__skeleton--value detail__skeleton--value-short" />
              </div>
            </div>
          )}

          {plot && <p className="detail__plot">{plot}</p>}

          {cast.length > 0 && (
            <div className="detail__fact">
              <span className="detail__fact-label">Cast</span>
              <span className="detail__fact-value">{cast.join(', ')}</span>
            </div>
          )}
          {director.length > 0 && (
            <div className="detail__fact">
              <span className="detail__fact-label">Director</span>
              <span className="detail__fact-value">{director.join(', ')}</span>
            </div>
          )}
          {awards && (
            <div className="detail__fact">
              <span className="detail__fact-label">Awards</span>
              <span className="detail__fact-value">{awards}</span>
            </div>
          )}

          {progress && progress.duration > 0 && progress.position > 0 && (
            <div className="detail__progress">
              <div className="detail__progress-bar">
                <div className="detail__progress-fill" style={{ width: `${percent}%` }} />
              </div>
              <span className="detail__progress-text">{progressLabel}</span>
            </div>
          )}

          {isSeries && episodes.length > 0 && (
            <div className="detail__episodes">
              <h3 className="detail__section-title">Episodes</h3>
              <div className="detail__season-select" role="group" aria-label="Seasons">
                {seasons.map((season) => (
                  <button
                    key={season}
                    className={`detail__season-btn ${selectedSeason === season ? 'active' : ''}`}
                    onClick={() => setSelectedSeason(season)}
                  >
                    Season {season}
                  </button>
                ))}
              </div>

              <div className="detail__episode-grid">
                {seasonEpisodes.map((episode) => (
                  <button
                    key={episode.id}
                    className="detail__episode"
                    onClick={() => void handlePlay(episode.href)}
                    aria-label={`Play season ${episode.season} episode ${episode.episode}`}
                  >
                    <b>S{episode.season} E{episode.episode}</b>
                    <span>{formatEpisodeTitle(episode.title) || `Episode ${episode.episode}`}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="detail__actionbar">
          {!hasPlayer ? (
            <div className="detail__no-player">
              <p>No video player found. Please install:</p>
              <button onClick={() => openDownloadPage('vlc')}>Download VLC</button>
              <button onClick={() => openDownloadPage('potplayer')}>Download PotPlayer</button>
            </div>
          ) : (
            <>
              <button
                className="btn btn--primary detail__btn detail__btn--primary"
                onClick={() => void handlePlay()}
                disabled={loading}
              >
                {loading ? 'Opening...' : (
                  <>
                    <Icon
                      name={canResume ? 'circle-play' : 'play'}
                      style={{ fontSize: 'var(--icon-button)' }}
                    />
                    {canResume ? `Resume from ${resumeText}` : 'Play'}
                  </>
                )}
              </button>

              {canResume && (
                <button
                  className="detail__btn detail__btn--ghost"
                  onClick={() => void handlePlay(undefined, true)}
                  disabled={loading}
                >
                  Start from beginning
                </button>
              )}

              <div className="detail__icon-actions">
                <button
                  className={`detail__icon${watchlisted ? ' detail__icon--on detail__icon--watchlist' : ''}`}
                  onClick={() => void handleToggleWatchlist()}
                  aria-pressed={watchlisted}
                  aria-label={watchlisted ? 'Remove from Watchlist' : 'Add to Watchlist'}
                  title={watchlisted ? 'In Watchlist' : 'Add to Watchlist'}
                >
                  <Icon
                    className="detail__icon-svg detail__icon-fill"
                    name={watchlisted ? 'bookmark-minus' : 'bookmark-plus'}
                  />
                </button>
                <button
                  className={`detail__icon${favorite ? ' detail__icon--on detail__icon--favorite' : ''}`}
                  onClick={() => void handleToggleFavorite()}
                  aria-pressed={favorite}
                  aria-label={favorite ? 'Remove from favorites' : 'Add to favorites'}
                  title={favorite ? 'Favorite' : 'Add to favorites'}
                >
                  <Icon className="detail__icon-svg detail__icon-fill" name="heart" />
                </button>
                <button
                  className={`detail__icon${watched ? ' detail__icon--on detail__icon--watched' : ''}`}
                  onClick={() => void handleToggleWatched()}
                  aria-pressed={watched}
                  aria-label={watched ? 'Marked as Watched' : 'Mark as Watched'}
                  title={watched ? 'Marked as Watched' : 'Mark as Watched'}
                >
                  <Icon className="detail__icon-svg" name="circle-check" />
                </button>
                {hasTrailer && (
                  <button
                    className="detail__icon detail__icon--trailer"
                    onClick={handleTrailer}
                    aria-label="Watch trailer"
                    title="Watch trailer"
                  >
                    <Icon className="detail__icon-svg detail__icon-fill" name="play" />
                  </button>
                )}
              </div>

              {trackingUnavailable && (
                <p className="detail__tracking-note">Progress tracking is unavailable for this player.</p>
              )}
            </>
          )}
        </div>
        </div>

        {toast && <div className="toast detail__toast" role="status" aria-live="polite">{toast}</div>}
      </div>

      {trailerOpen && trailerId && (
        <TrailerModal
          youtubeId={trailerId}
          title={movie.title}
          onClose={() => setTrailerOpen(false)}
        />
      )}
    </div>
  );
}
