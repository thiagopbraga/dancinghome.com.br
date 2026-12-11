// Modelo tear do YouTubeMusic: preparar, tocar, pausar e parar, com um YouTube falso no lugar do de verdade.
// O player falso segue a regra da API real: os métodos só existem depois do onReady.
// Variáveis para explorar além dos bugs já achados: NO_STOP=1 (sem stop antes de pronto), ONE_PREPARE=1 (um prepare só),
// NEVER_READY=1 (o player nunca fica pronto, como com o YouTube bloqueado).
import { assert, choice, host, test, type Choice } from '@anomaly/tear/mbt';

type Ev = { target: FakePlayer; data: number };
interface Opts {
  videoId: string;
  events?: { onReady?: (e: Ev) => void; onStateChange?: (e: Ev) => void; onError?: (e: Ev) => void };
}

class FakePlayer {
  ready = false;
  loaded: string;
  state = -1;
  time = 0;
  rate = 1;
  calls: string[] = [];
  errors: string[] = [];
  constructor(
    _el: unknown,
    private readonly opts: Opts,
  ) {
    this.loaded = opts.videoId;
    setTimeout(
      () => {
        this.ready = true;
        this.opts.events?.onReady?.({ target: this, data: 0 });
      },
      process.env.NEVER_READY ? 10_000_000 : 30,
    );
  }
  private need(name: string): void {
    this.calls.push(name);
    if (!this.ready) {
      this.errors.push(name + ' before ready');
      throw new TypeError(`this.player.${name} is not a function`);
    }
  }
  private emit(s: number): void {
    this.state = s;
    this.opts.events?.onStateChange?.({ target: this, data: s });
  }
  playVideo(): void {
    this.need('playVideo');
    setTimeout(() => this.emit(3), 5);
    setTimeout(() => this.emit(1), 40);
  }
  pauseVideo(): void {
    this.need('pauseVideo');
    if (this.state === 1 || this.state === 3) setTimeout(() => this.emit(2), 5);
  }
  seekTo(s: number): void {
    this.need('seekTo');
    this.time = s;
  }
  getCurrentTime(): number {
    this.need('getCurrentTime');
    return this.time;
  }
  getDuration(): number {
    return this.ready ? 120 : 0;
  }
  getPlayerState(): number {
    return this.state;
  }
  setPlaybackRate(r: number): void {
    this.need('setPlaybackRate');
    this.rate = r;
  }
  getPlaybackRate(): number {
    return this.rate;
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
  cueVideoById(o: { videoId: string }): void {
    this.need('cueVideoById');
    this.loaded = o.videoId;
    this.state = -1;
    setTimeout(() => this.emit(5), 20);
  }
  destroy(): void {}
}

function installDom(): { players: FakePlayer[] } {
  const players: FakePlayer[] = [];
  const g = globalThis as Record<string, unknown>;
  g.window = globalThis;
  const hostEl = { dataset: {} as Record<string, string>, replaceChildren() {} };
  g.document = {
    getElementById: () => hostEl,
    createElement: () => ({}),
    head: { append() {} },
  };
  g.location = { origin: 'http://localhost' };
  g.YT = {
    Player: class extends FakePlayer {
      constructor(el: unknown, o: Opts) {
        super(el, o);
        players.push(this);
      }
    },
  };
  return { players };
}

type Act =
  | { op: 'prepare'; id: string }
  | { op: 'load' }
  | { op: 'play' }
  | { op: 'pause' }
  | { op: 'resume' }
  | { op: 'stop' }
  | { op: 'advance'; ms: number };

interface App {
  music: import('../../src/core/youtube').YouTubeMusic;
  players: FakePlayer[];
  prepares: { id: string; ok?: boolean; threw?: string }[];
}

const yt = host<App, Act, unknown, Record<string, unknown>>({
  clock: 'virtual',
  open: async () => {
    const { players } = installDom();
    const { YouTubeMusic } = await import('../../src/core/youtube');
    return { music: new YouTubeMusic(), players, prepares: [] };
  },
  act: async (app, a, ctx) => {
    const m = app.music;
    if (a.op === 'advance') {
      await ctx.clock!.advanceMs(a.ms);
      return { ok: true };
    }
    try {
      if (a.op === 'prepare') {
        const rec: App['prepares'][number] = { id: a.id };
        app.prepares.push(rec);
        m.prepare(a.id, 0, 3000).then(
          (ok) => (rec.ok = ok),
          (e: unknown) => (rec.threw = String(e)),
        );
        return { ok: true };
      }
      if (a.op === 'load') m.load(120, 0);
      if (a.op === 'play') m.play(0, 1);
      if (a.op === 'pause') m.pause();
      if (a.op === 'resume') m.resume();
      if (a.op === 'stop') m.stop();
      return { ok: true };
    } catch (e) {
      return { threw: String(e) };
    }
  },
  observe: (app) => {
    const m = app.music as unknown as Record<string, unknown>;
    const p = app.players[0];
    return {
      estado: m.estado,
      erro: m.erro,
      videoId: m.videoId,
      warming: m.warming,
      want: m.want,
      waitingStart: m.waitingStart,
      clockRunning: app.music.clock?.running ?? null,
      hasClock: !!app.music.clock,
      buffering: m.buffering,
      players: app.players.length,
      loaded: p?.loaded ?? null,
      playerState: p?.state ?? null,
      playerErrors: p?.errors ?? [],
      prepares: app.prepares,
    };
  },
});

export default test<Act, { prepared: boolean }, { yt: typeof yt }>({
  id: 'youtube-music',
  maxSteps: 14,
  allowPending: true,
  concurrency: 2,
  hosts: { yt },
  state: () => ({ prepared: false }),
  choices(w): Choice<Act>[] {
    const s = w.snapshots.yt as { estado?: string; hasClock?: boolean; prepares?: unknown[] } | undefined;
    const pronto = s?.estado === 'pronto';
    return [
      ...(process.env.ONE_PREPARE && s?.prepares && (s.prepares as unknown[]).length
        ? []
        : [choice<Act>({ op: 'prepare', id: 'aaaaaaaaaaa' }, 2)]),
      ...(process.env.ONE_PREPARE ? [] : [choice<Act>({ op: 'prepare', id: 'bbbbbbbbbbb' }, 2)]),
      ...(pronto && !s?.hasClock ? [choice<Act>({ op: 'load' }, 2)] : []),
      ...(pronto && s?.hasClock
        ? [choice<Act>({ op: 'play' }, 2), choice<Act>({ op: 'pause' }), choice<Act>({ op: 'resume' })]
        : []),
      ...(process.env.NO_STOP && !pronto ? [] : [choice<Act>({ op: 'stop' })]),
      choice<Act>({ op: 'advance', ms: 30 }, 2),
      choice<Act>({ op: 'advance', ms: 300 }, 2),
      choice<Act>({ op: 'advance', ms: 25000 }),
    ];
  },
  act(w, a) {
    w.hosts.yt.send(a);
  },
  reply(_w, sent, reply) {
    const r = reply as { threw?: string };
    assert(!r.threw, 'no-throw', `${sent.action.op} threw ${r.threw}`);
  },
  check(w) {
    const s = w.snapshots.yt;
    for (const p of s.prepares as { id: string; threw?: string }[])
      assert(!p.threw, 'prepare-no-throw', `prepare(${p.id}) threw ${p.threw}`);
    const errs = s.playerErrors as string[];
    assert(errs.length === 0, 'player-used-before-ready', errs.join(', '));
    if (s.estado === 'pronto') {
      assert(
        s.loaded === s.videoId,
        'pronto-has-right-video',
        `estado pronto for ${s.videoId} but player has ${s.loaded}`,
      );
      assert(s.warming === false, 'pronto-not-warming', 'still warming while pronto');
    }
    if (s.estado === 'pronto' && s.want === 'tocar' && !s.waitingStart && !s.buffering) {
      assert(s.clockRunning === true, 'playing-clock-runs', JSON.stringify(s));
    }
  },
});
