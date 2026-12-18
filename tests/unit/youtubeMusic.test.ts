// YouTubeMusic com um YouTube falso: os métodos do player só existem depois do onReady,
// como na API de verdade. Cobre os dois travamentos achados pelos modelos tear.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { YouTubeMusic } from '../../src/core/youtube';

type Events = {
  onReady?: () => void;
  onStateChange?: (e: { data: number }) => void;
  onError?: (e: { data: number }) => void;
};

let players: FakePlayer[] = [];

class FakePlayer {
  ready = false;
  state = -1;
  errors: string[] = [];
  private readonly events: Events;
  constructor(_el: unknown, opts: { events?: Events }) {
    this.events = opts.events ?? {};
    players.push(this);
  }
  fireReady(): void {
    this.ready = true;
    this.events.onReady?.();
  }
  private need(name: string): void {
    if (!this.ready) {
      this.errors.push(name);
      throw new TypeError(`this.player.${name} is not a function`);
    }
  }
  private emit(s: number): void {
    this.state = s;
    this.events.onStateChange?.({ data: s });
  }
  playVideo(): void {
    this.need('playVideo');
    setTimeout(() => this.emit(1), 5);
  }
  pauseVideo(): void {
    this.need('pauseVideo');
  }
  seekTo(): void {
    this.need('seekTo');
  }
  getCurrentTime(): number {
    this.need('getCurrentTime');
    return 0;
  }
  getDuration(): number {
    this.need('getDuration');
    return 120;
  }
  getPlayerState(): number {
    return this.state;
  }
  setPlaybackRate(): void {
    this.need('setPlaybackRate');
  }
  getPlaybackRate(): number {
    return 1;
  }
  setVolume(): void {
    this.need('setVolume');
  }
  mute(): void {
    this.need('mute');
  }
  unMute(): void {
    this.need('unMute');
  }
  cueVideoById(): void {
    this.need('cueVideoById');
  }
}

const flush = (ms = 0) => new Promise((r) => setTimeout(r, ms));

beforeEach(() => {
  players = [];
  const host = { dataset: {} as Record<string, string>, replaceChildren: () => {} };
  vi.stubGlobal('document', {
    getElementById: () => host,
    createElement: () => ({}),
    head: { append: () => {} },
  });
  vi.stubGlobal('window', {
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    YT: { Player: FakePlayer },
  });
  vi.stubGlobal('location', { origin: 'http://localhost' });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('YouTubeMusic antes de o player ficar pronto', () => {
  it('stop() não quebra nem chama o player', async () => {
    const music = new YouTubeMusic();
    void music.prepare('dQw4w9WgXcQ', 0);
    await flush();
    expect(players).toHaveLength(1);
    expect(() => music.stop()).not.toThrow();
    music.setVolume(0.5);
    expect(music.rawTime()).toBeNull();
    expect(players[0].errors).toEqual([]);
    // deixa o prepare pendente terminar (ele já foi cancelado pelo stop)
    players[0].fireReady();
    await flush(20);
  });

  it('um segundo prepare espera o primeiro player e não deixa o YouTube quebrado', async () => {
    const music = new YouTubeMusic();
    const first = music.prepare('dQw4w9WgXcQ', 0);
    await flush();
    const second = music.prepare('dQw4w9WgXcQ', 0);
    await flush();
    expect(players).toHaveLength(1);
    players[0].fireReady();
    await expect(first).resolves.toBe(false);
    await expect(second).resolves.toBe(true);
    expect(music.estado).toBe('pronto');
    expect(players[0].errors).toEqual([]);
  });
});
