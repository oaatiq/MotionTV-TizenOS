// A film's page (Play, Resume) and a series' page (its seasons and episodes), as Android's MoviePage and
// SeriesPage in LibraryScreen.kt. The page shows at once with what the grid knew of it, and its facts
// come in without moving the focus: a film's is on Play from the start, a series' goes to the episode to
// watch next once its episodes are there, as there is nothing else to press before.

import { Key } from '../platform/keys';
import {
  MovieDetails, SeriesDetails, Season, Episode, resumeAtMs, watchedFraction, finished, formatClock, formatLength, episodeTitle
} from '../core/library';
import { LibraryModel, Detail } from './libraryModel';
import { textSizePercent } from './playlists';
import { spPx, robotoLine } from './textScale';
import { esc, refresh } from './screen';
import { Posters } from './posters';
import { View, Parts, byId, spot, showFocus, moveFrom, failedText, picture, button, progressBar, isArrow, hasSpot } from './viewParts';

var EPISODE_GAP = 12;

/** The page's layout: over the backdrop, shaded from the left. */
function frameOf(cls: string, inner: string): string {
  return '<div class="lib-page lib-detail ' + cls + '"><div class="lib-backdrop" id="lib-backdrop"></div><div class="lib-shade"></div><div class="lib-detail-in">' + inner + '</div></div>';
}

/** The facts under a title, a dot between those on one line; none hangs at a line's end. */
function factsLine(facts: (string | null)[]): string {
  return '<div class="lib-facts"><div class="lib-facts-in">' + facts.filter(function (f) { return !!f && !!f.trim(); }).map(function (f) {
    return '<span class="lib-fact"><i>·</i>' + esc(f) + '</span>';
  }).join('') + '</div></div>';
}

function yearOf(details: { releaseDate: string | null } | null, item: { year: number | null }): string | null {
  return details && details.releaseDate ? details.releaseDate.substring(0, 4) : item.year !== null ? String(item.year) : null;
}

function ratingOf(details: { rating: number | null } | null, item: { rating: number | null }): string | null {
  var r = details && details.rating !== null ? details.rating : item.rating;
  return r !== null ? '★ ' + r.toFixed(1) : null;
}

export class MovieView implements View {
  private parts: Parts;
  private focus = 'play';

  constructor(private model: LibraryModel, posters: Posters) {
    this.parts = new Parts(posters);
  }

  frame(): string {
    this.parts.reset();
    return frameOf('of-film', '<div class="lib-page-poster" id="lib-page-poster"></div><div class="lib-page-text"><div id="lib-page-head"></div>' +
      '<div class="lib-buttons" id="lib-buttons"></div><div id="lib-about"></div></div>');
  }

  enter(): void {
    this.focus = 'play';
  }

  leave(): void { /* nothing of its own goes on */ }

  private details(d: Detail): MovieDetails | null {
    return d.details.s === 'done' ? d.details.value as MovieDetails : null;
  }

  update(): void {
    var d = this.model.state.detail;
    if (!d) return;
    var details = this.details(d);
    var entry = this.model.watchedEntry('movie', d.item.id);
    var resume = resumeAtMs(entry);
    var poster = d.item.posterUrl || (details ? details.posterUrl : null);
    this.parts.put('lib-backdrop', picture((details && details.backdropUrl) || poster));
    this.parts.put('lib-page-poster', picture(poster));
    this.parts.put('lib-page-head', '<div class="lib-page-title" dir="auto">' + esc((details && details.name) || d.item.name) + '</div>' +
      factsLine([yearOf(details, d.item), details && details.durationSec !== null ? formatLength(details.durationSec) : null, ratingOf(details, d.item), details && details.genre]));
    this.parts.put('lib-buttons', button('play', resume > 0 ? 'Resume from ' + formatClock(resume) : 'Play') + (resume > 0 ? button('start', 'Play from the start') : '') +
      (entry && !finished(entry) ? button('forget', 'Remove from Continue watching') : ''));
    this.parts.put('lib-about', details ? about(details) : d.details.s === 'failed' ? failedText(d.details) : '<div class="lib-muted">Loading…</div>');
    if (!hasSpot(this.focus)) this.focus = 'play';
    showFocus(this.focus);
  }

  key(k: Key, phase: 'down' | 'up', repeat: boolean): boolean {
    if (phase !== 'down') return k === 'ok' || k === 'back' || isArrow(k);
    if (isArrow(k)) {
      this.focus = moveFrom(this.focus, k as 'up' | 'down' | 'left' | 'right') || this.focus;
      refresh();
      return true;
    }
    var d = this.model.state.detail;
    if (k !== 'ok' || !d) return k === 'ok';
    if (repeat) return true;
    var entry = this.model.watchedEntry('movie', d.item.id);
    if (this.focus === 'forget' && entry) this.model.forget(entry);
    else this.model.playMovie(d.item, this.details(d), this.focus === 'start' || resumeAtMs(entry) === 0);
    return true;
  }
}

function about(d: MovieDetails): string {
  return (d.plot ? '<div class="lib-plot" dir="auto">' + esc(d.plot) + '</div>' : '') +
    (d.director ? '<div class="lib-credit">Director: ' + esc(d.director) + '</div>' : '') + (d.cast ? '<div class="lib-credit">Cast: ' + esc(d.cast) + '</div>' : '');
}

export class SeriesView implements View {
  private parts: Parts;
  /** 'season:N' by the season's place, 'episode' with [episodeId]; '' while there is nothing to press. */
  private focus = '';
  private episodeId: string | null = null;
  /** What the focus was last put on an episode for: opened, another season, back from the player. */
  private placed = '';
  private scroll = 0;
  private chipScroll = 0;

  constructor(private model: LibraryModel, posters: Posters) {
    this.parts = new Parts(posters);
  }

  frame(): string {
    this.parts.reset();
    return frameOf('series', '<div class="lib-series-left"><div class="lib-page-poster" id="lib-page-poster"></div><div id="lib-page-head"></div><div id="lib-about"></div></div>' +
      '<div class="lib-series-right"><div class="lib-seasons" id="lib-seasons" data-clip="1"><div class="lib-season-row" id="lib-season-row"></div></div>' +
      '<div class="lib-episodes" id="lib-episodes" data-clip="1"><div class="lib-episode-rows" id="lib-episode-rows"></div></div>' +
      '<div class="lib-keys lib-series-keys">OK: play  •  Back: all series</div></div>');
  }

  enter(): void {
    this.placed = '';
  }

  leave(): void { /* nothing of its own goes on */ }

  private details(d: Detail): SeriesDetails | null {
    return d.details.s === 'done' ? d.details.value as SeriesDetails : null;
  }

  private season(d: Detail): Season | null {
    var details = this.details(d);
    if (!details) return null;
    for (var i = 0; i < details.seasons.length; i++) if (details.seasons[i].number === d.season) return details.seasons[i];
    return details.seasons[0] || null;
  }

  update(): void {
    var d = this.model.state.detail;
    if (!d) return;
    var details = this.details(d);
    var seasons = details ? details.seasons : [];
    var season = this.season(d);
    var poster = d.item.posterUrl || (details ? details.posterUrl : null);
    this.parts.put('lib-backdrop', picture((details && details.backdropUrl) || poster));
    this.parts.put('lib-page-poster', picture(poster));
    this.parts.put('lib-page-head', '<div class="lib-page-title" dir="auto">' + esc((details && details.name) || d.item.name) + '</div>' +
      factsLine([yearOf(details, d.item), seasons.length ? seasons.length + (seasons.length === 1 ? ' season' : ' seasons') : null, ratingOf(details, d.item), details && details.genre]));
    this.parts.put('lib-about', !details ? (d.details.s === 'failed' ? failedText(d.details) : '<div class="lib-muted">Loading the episodes…</div>')
      : !seasons.length ? '<div class="lib-muted">The provider lists no episodes for this series.</div>'
      : details.plot ? '<div class="lib-plot" dir="auto">' + esc(details.plot) + '</div>' : '');
    this.parts.put('lib-season-row', seasons.length > 1 ? seasons.map(function (s, i) {
      return '<span class="lib-chip' + (season && s.number === season.number ? ' on' : '') + '"' + spot('season:' + i) + '>' + esc(s.name) + '</span>';
    }).join('') : '');
    var strip = byId('lib-seasons');
    if (strip) strip.style.display = seasons.length > 1 ? '' : 'none';
    this.place(d, season);
    this.drawEpisodes(d, season);
    var focused = showFocus(this.focus === 'episode' ? 'episode:' + this.episodeId : this.focus);
    if (focused && this.focus !== 'episode') this.scrollSeasons(focused);
  }

  /** Puts the focus on the episode to watch next: once for each opening, season chosen, or film left. */
  private place(d: Detail, season: Season | null): void {
    if (!season) return;
    var key = season.number + '|' + d.focusEpisodeId;
    var there = season.episodes.some(function (e) { return e.id === d.focusEpisodeId; });
    if (this.placed !== key) {
      this.placed = key;
      this.focus = 'episode';
      this.episodeId = there ? d.focusEpisodeId : season.episodes[0].id;
      this.scroll = this.tops(season)[this.indexOf(season)];
    } else if (this.focus === 'episode' && this.indexOf(season) < 0) {
      // The page was read again, and the episode in focus is gone from it.
      this.episodeId = season.episodes[0].id;
    }
  }

  private indexOf(season: Season): number {
    for (var i = 0; i < season.episodes.length; i++) if (season.episodes[i].id === this.episodeId) return i;
    return -1;
  }

  /** A row's height: 14 dp above and below its line of 20 sp, and its bar with 8 dp over it. */
  private heightOf(e: Episode): number {
    var entry = this.model.watchedEntry('episode', e.id);
    return 56 + robotoLine(spPx(40, textSizePercent() / 100)) + (watchedFraction(entry) !== null && !finished(entry) ? 26 : 0);
  }

  /** Where each row starts, and where the last one ends. */
  private tops(season: Season): number[] {
    var out = [0];
    for (var i = 0; i < season.episodes.length; i++) out.push(out[i] + this.heightOf(season.episodes[i]) + EPISODE_GAP);
    return out;
  }

  /** The rows in sight and a few around them: a soap has thousands of episodes. */
  private drawEpisodes(d: Detail, season: Season | null): void {
    var view = byId('lib-episodes');
    var box = byId('lib-episode-rows');
    if (!view || !box) return;
    if (!season) {
      this.parts.put('lib-episode-rows', '');
      return;
    }
    var tops = this.tops(season);
    var height = view.clientHeight;
    var at = this.indexOf(season);
    if (this.focus === 'episode' && at >= 0) {
      if (tops[at] < this.scroll) this.scroll = tops[at];
      else if (tops[at + 1] - EPISODE_GAP > this.scroll + height) this.scroll = tops[at + 1] - EPISODE_GAP - height;
    }
    this.scroll = Math.max(0, Math.min(this.scroll, tops[season.episodes.length] - EPISODE_GAP - height));
    var details = this.details(d);
    var name = (details && details.name) || d.item.name;
    var html = '';
    for (var i = 0; i < season.episodes.length; i++) {
      if (tops[i + 1] < this.scroll - height / 2 || tops[i] > this.scroll + height * 1.5) continue;
      html += this.episodeRow(season.episodes[i], name, tops[i], tops[i + 1] - tops[i] - EPISODE_GAP);
    }
    this.parts.put('lib-episode-rows', html);
    box.style.transform = 'translateY(' + -this.scroll + 'px)';
  }

  private episodeRow(e: Episode, seriesName: string, top: number, height: number): string {
    var entry = this.model.watchedEntry('episode', e.id);
    var title = episodeTitle(e.title, seriesName, e.number);
    var resume = resumeAtMs(entry);
    var note = finished(entry) ? 'Watched' : resume > 0 ? 'Resume ' + formatClock(resume) : e.durationSec !== null ? formatLength(e.durationSec) : '';
    return '<div class="lib-episode" style="top:' + top + 'px;height:' + height + 'px"' + spot('episode:' + e.id) + '><div class="lib-episode-line">' +
      (title === null ? '<span class="lib-episode-n wide">Episode ' + e.number + '</span>'
        : '<span class="lib-episode-n">E' + e.number + '</span><span class="lib-episode-title" dir="auto">' + esc(title) + '</span>') +
      (note ? '<span class="lib-episode-note">' + esc(note) + '</span>' : '') + '</div>' + (finished(entry) ? '' : progressBar(watchedFraction(entry))) + '</div>';
  }

  private scrollSeasons(chip: HTMLElement): void {
    var view = byId('lib-seasons');
    var row = byId('lib-season-row');
    if (!view || !row) return;
    if (chip.offsetLeft < this.chipScroll) this.chipScroll = chip.offsetLeft;
    else if (chip.offsetLeft + chip.offsetWidth > this.chipScroll + view.clientWidth) this.chipScroll = chip.offsetLeft + chip.offsetWidth - view.clientWidth;
    row.style.transform = 'translateX(' + -this.chipScroll + 'px)';
  }

  key(k: Key, phase: 'down' | 'up', repeat: boolean): boolean {
    if (phase !== 'down') return k === 'ok' || k === 'back' || isArrow(k);
    var d = this.model.state.detail;
    var season = d ? this.season(d) : null;
    if (!d || !season) return k === 'ok' || isArrow(k);
    var details = this.details(d) as SeriesDetails;
    var at = this.indexOf(season);
    if (this.focus === 'episode') {
      if (k === 'down') {
        if (at + 1 < season.episodes.length) this.episodeId = season.episodes[at + 1].id;
      } else if (k === 'up') {
        if (at > 0) this.episodeId = season.episodes[at - 1].id;
        else this.focus = moveFrom('episode:' + this.episodeId, 'up', function (id) { return id.indexOf('season:') === 0; }) || this.focus;
      } else if (k === 'ok') {
        if (!repeat) this.model.playEpisode(d.item, details, season.episodes[at]);
      } else return isArrow(k);
    } else {
      var chip = Number(this.focus.split(':')[1]);
      if (k === 'left') this.focus = 'season:' + Math.max(0, chip - 1);
      else if (k === 'right') this.focus = 'season:' + Math.min(details.seasons.length - 1, chip + 1);
      else if (k === 'down') {
        var to = moveFrom(this.focus, 'down', function (id) { return id.indexOf('episode:') === 0; });
        if (to) {
          this.focus = 'episode';
          this.episodeId = to.substring(8);
        }
      } else if (k === 'ok') {
        if (!repeat) this.model.selectSeason(details.seasons[chip].number);
      } else return isArrow(k);
    }
    refresh();
    return true;
  }
}
