// Modelo tear do SongClock: o relógio não pode pular quando pausa, retoma ou muda a velocidade.
import { assert, choice, host, test, type Choice } from '@anomaly/tear/mbt';
import { SongClock } from '../../src/core/clock';

type Act =
  | { op: 'tick'; ms: number }
  | { op: 'start'; pos: number; rate: number }
  | { op: 'pause' }
  | { op: 'resume' }
  | { op: 'setRate'; rate: number };
interface Reply {
  op: string;
  before: number;
  after: number;
  running: boolean;
}

class App {
  ctx = { currentTime: 1, outputLatency: 0.05 };
  clock = new SongClock(this.ctx, 120, 0);
}

const clock = host<App, Act, Reply, { pos: number; running: boolean }>({
  open: () => new App(),
  act: (app, a) => {
    const before = app.clock.position();
    if (a.op === 'tick') app.ctx.currentTime += a.ms / 1000;
    if (a.op === 'start') app.clock.start(a.pos, a.rate, app.ctx.currentTime);
    if (a.op === 'pause') app.clock.pause();
    if (a.op === 'resume') app.clock.resume(app.ctx.currentTime);
    if (a.op === 'setRate') app.clock.setRate(a.rate);
    return { op: a.op, before, after: app.clock.position(), running: app.clock.running };
  },
  observe: (app) => ({ pos: app.clock.position(), running: app.clock.running }),
});

export default test<Act, { started: boolean }, { clock: typeof clock }>({
  id: 'song-clock-continuity',
  maxSteps: 12,
  hosts: { clock },
  state: () => ({ started: false }),
  choices(w): Choice<Act>[] {
    const cs: Choice<Act>[] = [
      choice<Act>({ op: 'tick', ms: 30 }, 2),
      choice<Act>({ op: 'tick', ms: 200 }, 2),
    ];
    if (!w.state.started) cs.push(choice<Act>({ op: 'start', pos: 0, rate: 1 }, 3));
    else {
      cs.push(choice<Act>({ op: 'pause' }), choice<Act>({ op: 'resume' }));
      if (!process.env.NO_SETRATE)
        cs.push(choice<Act>({ op: 'setRate', rate: 0.75 }), choice<Act>({ op: 'setRate', rate: 1 }));
    }
    return cs;
  },
  act(w, a) {
    if (a.op === 'start') w.state.started = true;
    w.hosts.clock.send(a);
  },
  reply(_w, _sent, reply) {
    const r = reply as Reply;
    if (r.op === 'pause' || r.op === 'resume' || r.op === 'setRate') {
      assert(
        Math.abs(r.after - r.before) < 1e-9,
        'no-jump-' + r.op,
        `${r.op} moved the song position from ${r.before.toFixed(4)} to ${r.after.toFixed(4)}`,
      );
    }
    if (r.op === 'tick' && r.running) {
      assert(r.after >= r.before - 1e-9, 'monotonic', `position went back ${r.before} -> ${r.after}`);
    }
  },
});
