// Propriedades tear das regras puras: coreografia, editor, progresso, gravador e link do YouTube.
import { expect } from 'vitest';
import { gen, property } from '@anomaly/tear/pbt';
import { propTest } from '@anomaly/tear/pbt/vitest';
import { expandSections, levelRange } from '../../src/data/choreo';
import { applyMarks, checkMarks, fitToDuration, type Marcas } from '../../src/data/editor';
import { applyMatch } from '../../src/data/progress';
import { defaultProgress } from '../../src/data/storage';
import { parseYouTubeId } from '../../src/core/youtube';
import type { Choreo } from '../../src/data/schema';
import brilho from '../../src/data/songs/brilho/choreo.json';
import letal from '../../src/data/songs/letal/choreo.json';
import guarana from '../../src/data/songs/meu-pequeno-guarana/choreo.json';
import somVoz from '../../src/data/songs/o-som-da-nossa-voz/choreo.json';
import perdao from '../../src/data/songs/nao-tem-perdao/choreo.json';
import { marksOf } from '../../src/data/editor';

const SONGS = [brilho, letal, guarana, somVoz, perdao] as unknown as Choreo[];

const small = (max: number) => gen.int({ min: 0, max });

// 1. expandSections: todas as poses cabem no trecho, inclusive a segurada (a dança corta as que não cabem).
const secao = gen.record({
  inicioBeat: small(24),
  aCada: gen.constantFrom(1, 2, 4),
  segurar: gen.option(gen.constantFrom(2, 4, 8)),
  nome: gen.constantFrom('a', 'b', 'final'),
});
propTest(
  'expandSections: eventos ordenados, dentro do trecho e com a segurada cabendo',
  property(gen.array(secao, { minLength: 1, maxLength: 4 }), small(40), (secs, dur, cx) => {
    const choreo = {
      id: 'x',
      title: 'x',
      tema: '',
      bpm: 120,
      offsetMs: 0,
      calibrado: true,
      origem: 'base',
      duracaoBeats: dur + 1,
      niveis: {
        normal: {
          secoes: secs.map((s) => ({ ...s, segurar: s.segurar ?? undefined, poses: ['p'] })),
        },
      },
    } as unknown as Choreo;
    const ev = expandSections(choreo, 'normal');
    const { inicio, fim } = levelRange(choreo, 'normal');
    cx.collect(ev.some((e) => e.holdBeats > 0) ? 'has-hold' : 'no-hold');
    for (let i = 0; i < ev.length; i++) {
      expect(ev[i].beat).toBeGreaterThanOrEqual(inicio + 4);
      expect(ev[i].beat).toBeLessThan(fim);
      if (i > 0) expect(ev[i].beat).toBeGreaterThan(ev[i - 1].beat);
      expect(ev[i].beat + ev[i].holdBeats, 'hold-fits').toBeLessThanOrEqual(fim);
    }
  }),
);

// 2. fitToDuration: depois de chegar o áudio, o nível normal continua terminando numa pose final que cabe.
propTest(
  'fitToDuration: a pose final do normal continua existindo',
  property(gen.constantFrom(...SONGS), gen.int({ min: 0, max: 200 }), (song, extra, cx) => {
    // áudio de verdade pelo menos 16 batidas depois do Refrão 2 (o mesmo que o checkMarks pede)
    const dur = marksOf(song).refrao2 + 16 + extra;
    const fitted = fitToDuration(song, dur);
    const ev = expandSections(fitted, 'normal').filter((e) => e.beat + e.holdBeats <= dur + 1e-9);
    cx.collect(song.id);
    expect(ev.at(-1)?.secao, `final-pose dur=${dur}`).toBe('final');
  }),
);

// 3. applyMarks: marcações aceitas pelo checkMarks sempre geram uma pose final nos dois níveis.
const marcas = gen.tuple(small(20), small(40), small(40), small(40), small(40)).map(([a, b, c, d, e]) => {
  const intro = a;
  const verso = intro + 1 + b;
  const refrao = verso + 1 + c;
  const verso2 = refrao + 1 + d;
  const refrao2 = verso2 + 1 + e;
  return { intro, verso, refrao, verso2, refrao2 } satisfies Marcas;
});
propTest(
  'applyMarks: marcações válidas terminam com pose final nos dois níveis',
  property(gen.constantFrom(...SONGS), marcas, small(60), (song, m, extra) => {
    const dur = m.refrao2 + 16 + extra;
    expect(checkMarks(m, dur)).toBeNull();
    const out = applyMarks(song, m, { bpm: 120, offsetMs: 0, duracaoBeats: dur });
    for (const nivel of ['facil', 'normal'] as const) {
      void 0;
      const { fim } = levelRange(out, nivel);
      const ev = expandSections(out, nivel).filter((e) => e.beat + e.holdBeats <= fim + 1e-9);
      expect(ev.at(-1)?.secao, `final-${nivel} ${JSON.stringify(m)} dur=${dur}`).toBe('final');
    }
  }),
);

// 4. applyMatch: o recorde nunca piora (estrelas, pct e pontos só sobem).
const summary = gen.record({
  stars: gen.constantFrom(1, 2, 3),
  pct: gen.constantFrom(0, 0.3, 0.6, 0.8, 1),
  pontos: small(10),
});
propTest(
  'applyMatch: melhores nunca diminuem',
  property(gen.array(summary, { minLength: 1, maxLength: 6 }), (games) => {
    let p = defaultProgress();
    for (const g of games) {
      const before = p.melhores['s:normal'];
      p = applyMatch(p, {
        key: 's:normal',
        summary: {
          stars: g.stars as 1 | 2 | 3,
          pct: g.pct,
          posePoints: 0,
          energyPoints: 0,
          score: 0,
          perfeitos: 0,
          maiorSequencia: 0,
        },
        pontos: g.pontos,
        treino: false,
        dupla: false,
        surpresa: false,
        estatuas: 0,
      }).progress;
      const after = p.melhores['s:normal'];
      if (before) {
        expect(after.estrelas, 'stars-monotonic').toBeGreaterThanOrEqual(before.estrelas);
        expect(after.pct, 'pct-monotonic').toBeGreaterThanOrEqual(before.pct);
        expect(after.pontos, 'points-monotonic').toBeGreaterThanOrEqual(before.pontos);
      }
      expect(after.estrelas, 'stars-match-game').toBeGreaterThanOrEqual(g.stars);
    }
  }),
);

// 5. parseYouTubeId: qualquer id válido sai igual de todos os formatos de link.
const idChar = gen.constantFrom(...'abcXYZ019_-'.split(''));
propTest(
  'parseYouTubeId: round-trip dos formatos de link',
  property(
    gen.array(idChar, { minLength: 11, maxLength: 11 }).map((c) => c.join('')),
    gen.constantFrom(
      (id: string) => id,
      (id: string) => `https://www.youtube.com/watch?v=${id}&t=10s`,
      (id: string) => `youtu.be/${id}?si=abc`,
      (id: string) => `https://m.youtube.com/shorts/${id}`,
      (id: string) => `https://music.youtube.com/watch?v=${id}&list=RD`,
      (id: string) => `https://www.youtube.com/embed/${id}`,
      (id: string) => `https://www.youtube.com/watch?feature=share&v=${id}`,
      (id: string) => `https://youtube.com/live/${id}?feature=share`,
    ),
    (id, fmt) => {
      expect(parseYouTubeId(fmt(id))).toBe(id);
    },
  ),
);
