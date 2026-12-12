// Tutorial: a staged, lesson-by-lesson tour of the game. Lessons run on real,
// deterministic staged positions and the player solves them with their own taps.
// All animation-waiting is driven by the display's idle() — never by timers.

export const LESSONS = [
  {
    id: 'first-move',
    title: 'Your first move',
    prompt: 'Tap any pit in your row — the near row at the bottom — to sow its seeds.',
    stage: null, // null = a fresh start position
    target: null, // any legal pit of the player
    explain: (info) => `You sowed ${info.count} seeds. Each seed flies to the next pit, one seed at a time, moving anticlockwise around the board. Pit 0 is your leftmost pit.`
  },
  {
    id: 'relay',
    title: 'The relay',
    prompt: 'Tap the leftmost pit in your row — the one holding 2 seeds.',
    stage: { board: [2, 2, 1, 1, 2, 0, 5, 5, 5, 5, 4, 4], stores: [0, 0], current: 0 },
    target: 0,
    explain: (info) => {
      const hops = info.relays ? ` You triggered ${info.relays} relay — the seeds in the next pit lift up and sow on from there.` : '';
      return `A seed landed in an already-full pit, so the next pit's seeds lift up and fly on before the turn ends.${hops}`;
    }
  },
  {
    id: 'capture',
    title: 'The capture',
    prompt: 'Tap the leftmost pit in your row — the one holding 1 seed.',
    stage: { board: [1, 0, 3, 0, 0, 0, 5, 5, 6, 5, 6, 5], stores: [0, 0], current: 0 },
    target: 0,
    explain: (info) => `The last seed landed in an empty pit — that is a capture. The seeds in the next pit fly into your store. You captured ${info.captured} seeds.`
  },
  {
    id: 'finish',
    title: 'Finishing the game',
    prompt: 'Tap the rightmost pit in your row — the one holding 1 seed.',
    stage: { board: [0, 0, 0, 0, 0, 1, 0, 7, 7, 7, 7, 7], stores: [0, 0], current: 0 },
    target: 5,
    explain: (info) => `Your row is empty — the game is over. The other player takes every seed still on the board. Final stores: You ${info.stores[0]} — ${info.stores[1]} Computer.`
  }
];

export const TUT_TEXT = {
  hint: (lesson) => {
    if (lesson.target !== null) {
      return lesson.target === 5
        ? 'Not that one — try the rightmost pit in your row (the one holding 1 seed).'
        : 'Not that one — try the leftmost pit in your row (the one holding 2 seeds).';
    }
    return 'Not that one — tap a pit in your row (the near row).';
  },
  computerPit: 'That is the computer’s pit. Tap one of your own pits — the near row.',
  farRowHint: 'That pit belongs to the computer. Tap one of your own pits — the near row.',
  watch: 'Watch the seeds fly…',
  finished: 'You finished the tutorial — now go and play!',
  lastLesson: 'That was the last lesson.'
};

export class Tutorial {
  constructor() {
    this.active = false;
    this.lessonIndex = 0;
    this.state = 'idle'; // idle | awaiting | animating | explained
    this.hint = null;   // transient hint shown after a wrong tap
  }

  get lesson() { return LESSONS[this.lessonIndex] || null; }

  select(index) { this.lessonIndex = Math.max(0, Math.min(LESSONS.length - 1, index)); }

  start(index) {
    this.active = true;
    this.select(index);
    this.state = 'awaiting';
    this.hint = null;
    return this.lesson;
  }

  beginLesson() {
    // re-enter the lesson: fresh stage
    const lesson = this.lesson;
    this.state = 'awaiting';
    this.hint = null;
    return lesson;
  }

  handleTap(pit, result) {
    // returns { kind: 'move' | 'hint' | 'ignore', text }
    if (this.state === 'animating' || this.state === 'explained') {
      return { kind: 'ignore', text: null };
    }
    const lesson = this.lesson;
    const target = lesson.target;
    // tapping an empty pit is a hint — it changes nothing
    const seeds = result && result.board ? result.board[pit] : 1;
    if (seeds <= 0) {
      const text = TUT_TEXT.emptyPit;
      this.hint = text;
      return { kind: 'hint', text };
    }
    // wrong pit?
    if (target !== null && pit !== target) {
      // tapping the computer's row is a special case of a hint
      const text = pit >= 6
        ? (lesson.target === 5 ? TUT_TEXT.farRowHint : TUT_TEXT.computerPit)
        : TUT_TEXT.hint(lesson);
      this.hint = text;
      return { kind: 'hint', text };
    }
    if (target === null && pit >= 6) {
      const text = TUT_TEXT.computerPit;
      this.hint = text;
      return { kind: 'hint', text };
    }
    // correct tap: begin the move
    this.state = 'animating';
    this.hint = null;
    return { kind: 'move', text: null };
  }

  // called every frame; returns 'explained' once the animation settled
  tick(isIdle, result) {
    if (this.state === 'animating' && isIdle) {
      this.state = 'explained';
      const lesson = this.lesson;
      const text = lesson.explain(result || { count: 0, relays: 0, captured: 0, stores: [0, 0] });
      return { kind: 'explained', text };
    }
    return { kind: 'idle', text: null };
  }

  back() {
    if (this.lessonIndex <= 0) return null; // leave the tutorial
    this.select(this.lessonIndex - 1);
    this.beginLesson();
    return this.lesson;
  }

  skip() {
    if (this.lessonIndex >= LESSONS.length - 1) return null; // done
    this.select(this.lessonIndex + 1);
    this.beginLesson();
    return this.lesson;
  }

  next() {
    if (this.lessonIndex >= LESSONS.length - 1) return null; // done
    this.select(this.lessonIndex + 1);
    this.beginLesson();
    return this.lesson;
  }

  stop() {
    this.active = false;
    this.state = 'idle';
    this.lessonIndex = 0;
    this.hint = null;
  }
}
