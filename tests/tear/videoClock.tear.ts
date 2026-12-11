// Modelo tear do VideoClock: o relógio segue um vídeo que informa a posição só de vez em quando.
import { assert, choice, host, test, type Choice } from '@anomaly/tear/mbt';
import { VideoClock } from '../../src/core/youtube';

type Act =
  | { op: 'tick'; ms: number }
  | { op: 'report' }
  | { op: 'start' }
  | { op: 'pause' }
  | { op: 'resume' }
  | { op: 'setRate'; rate: number };
interface Reply {
  op: string;
  before: number;
  after: number;
  truth: number;
  running: boolean;
}

class App {
  wall = 0;
  playing = false;
  truth = 0; // onde o vídeo está de verdade
  rate = 1;
  raw = 0; // o que o player informa (atualiza só no "report")
  clock = new VideoClock(
    () => this.raw,
    () => this.wall,
    120,
    0,
  );
}

const video = host<App, Act, Reply, { pos: number }>({
  open: () => new App(),
  act: (app, a) => {
    const before = app.clock.position();
    switch (a.op) {
      case 'tick':
        app.wall += a.ms / 1000;
        if (app.playing) app.truth += (a.ms / 1000) * app.rate;
        break;
      case 'report':
        app.raw = app.truth;
        break;
      case 'start':
        app.playing = true;
        app.raw = app.truth;
        app.clock.start(app.truth, app.rate);
        break;
      case 'pause':
        app.playing = false;
        app.clock.pause();
        break;
      case 'resume':
        app.playing = true;
        app.clock.resume();
        break;
      case 'setRate':
        app.rate = a.rate;
        app.clock.setRate(a.rate);
        break;
    }
    return { op: a.op, before, after: app.clock.position(), truth: app.truth, running: app.clock.running };
  },
  observe: (app) => ({ pos: app.clock.position() }),
});

export default test<Act, { started: boolean }, { video: typeof video }>({
  id: 'video-clock',
  maxSteps: 14,
  hosts: { video },
  state: () => ({ started: false }),
  choices(w): Choice<Act>[] {
    const cs: Choice<Act>[] = [
      choice<Act>({ op: 'tick', ms: 50 }, 2),
      choice<Act>({ op: 'tick', ms: 250 }, 2),
      choice<Act>({ op: 'report' }, 2),
    ];
    if (!w.state.started) cs.push(choice<Act>({ op: 'start' }, 2));
    else
      cs.push(
        choice<Act>({ op: 'pause' }),
        choice<Act>({ op: 'resume' }),
        choice<Act>({ op: 'setRate', rate: 0.75 }),
        choice<Act>({ op: 'setRate', rate: 1 }),
      );
    return cs;
  },
  act(w, a) {
    if (a.op === 'start') w.state.started = true;
    w.hosts.video.send(a);
  },
  reply(_w, _s, reply) {
    const r = reply as Reply;
    if (r.op === 'pause' || r.op === 'setRate') {
      assert(Math.abs(r.after - r.before) < 1e-9, 'no-jump-' + r.op, `${r.before} -> ${r.after}`);
    }
    if (r.running) {
      assert(r.after >= r.before - 1e-9, 'monotonic-' + r.op, `went back ${r.before} -> ${r.after}`);
      assert(Math.abs(r.after - r.truth) <= 0.3, 'tracks-video', `clock ${r.after} vs video ${r.truth}`);
    }
  },
});
