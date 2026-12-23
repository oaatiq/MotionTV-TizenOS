// The posters of Movies and Series, a few at a time: pictures in the page carry their address in
// data-src, and get it as src here, at most [AT_ONCE] on their way. A row the remote has left takes its
// pictures out of the line, so that a held ▼ does not leave hundreds of them behind it. A picture that
// will not load leaves its place empty, as on Android, and is asked for once more when the network is
// back. Posters of the next categories are read ahead only when nothing on screen waits.

var AT_ONCE = 6;

interface Waiting { img: HTMLImageElement; url: string; }

export class Posters {
  private waiting: Waiting[] = [];
  private going: HTMLImageElement[] = [];
  private failed: { [url: string]: boolean } = {};
  private ahead: string[] = [];
  private aheadImage: HTMLImageElement | null = null;

  /** Lines up the pictures of [el] that have not been asked for yet. */
  take(el: Element): void {
    var found = el.querySelectorAll('img[data-src]');
    for (var i = 0; i < found.length; i++) {
      var img = found[i] as HTMLImageElement;
      var url = img.getAttribute('data-src') || '';
      img.removeAttribute('data-src');
      if (url && !this.failed[url]) this.waiting.push({ img: img, url: url });
    }
    this.pump();
  }

  /** [el] is about to leave the page: its pictures still on their way are not wanted any more. */
  drop(el: Element): void {
    this.waiting = this.waiting.filter(function (w) { return !el.contains(w.img); });
    var self = this;
    this.going.filter(function (img) { return el.contains(img); }).forEach(function (img) {
      self.end(img);
      img.src = '';
    });
    this.pump();
  }

  /** Reads [urls] ahead, in place of the ones before. */
  readAhead(urls: string[]): void {
    var self = this;
    this.ahead = urls.filter(function (u) { return !self.failed[u]; });
    this.pump();
  }

  /** The network is back: what failed may be asked for again. */
  retry(): void {
    this.failed = {};
  }

  /** The screen is left: nothing goes on loading. */
  clear(): void {
    this.waiting = [];
    this.ahead = [];
    for (var i = 0; i < this.going.length; i++) {
      this.going[i].onload = this.going[i].onerror = null;
      this.going[i].src = '';
    }
    this.going = [];
    this.aheadImage = null;
  }

  private end(img: HTMLImageElement): void {
    img.onload = img.onerror = null;
    this.going = this.going.filter(function (g) { return g !== img; });
    if (img === this.aheadImage) this.aheadImage = null;
  }

  private start(img: HTMLImageElement, url: string): void {
    var self = this;
    this.going.push(img);
    img.onload = function () {
      self.end(img);
      img.className = 'on';
      self.pump();
    };
    img.onerror = function () {
      self.end(img);
      self.failed[url] = true;
      self.pump();
    };
    img.src = url;
  }

  private pump(): void {
    while (this.going.length < AT_ONCE && this.waiting.length) {
      var next = this.waiting.shift() as Waiting;
      this.start(next.img, next.url);
    }
    if (!this.going.length && !this.waiting.length && this.ahead.length && typeof Image !== 'undefined') {
      this.aheadImage = new Image();
      this.start(this.aheadImage, this.ahead.shift() as string);
    }
  }
}
